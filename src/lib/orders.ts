import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import { canTransition, checkModifiers, checkPickupTime, parseHours, slotRemaining, type OrderStatus } from "@/lib/rules";

export class OrderError extends Error {
  constructor(
    public code: "INVALID" | "EMPTY_CART" | "UNAVAILABLE" | "BAD_OPTIONS" | "CLOSED" | "OUTSIDE_HOURS" | "CUTOFF" | "TOO_SOON" | "TOO_FAR" | "BAD_SLOT" | "SLOT_FULL" | "NOT_FOUND" | "BAD_TRANSITION",
    public detail?: string,
  ) {
    super(code);
  }
}

export const cartLine = z.object({ itemId: z.string().min(1), options: z.array(z.string()).max(30).default([]), quantity: z.number().int().min(1).max(20) });
export type CartLine = z.infer<typeof cartLine>;

export async function getSettings() {
  return (await db.setting.findUnique({ where: { id: 1 } })) ?? { id: 1, hours: "1:07:30-17:00,2:07:30-17:00,3:07:30-17:00,4:07:30-17:00,5:07:30-17:00,6:08:00-16:00", cutoffMin: 15, prepMin: 10, capacityPerSlot: 10 };
}

/** Prices every line from the database (base price + chosen modifier deltas). Client-side prices are never trusted. */
export async function priceCart(cart: unknown) {
  const parsed = z.array(cartLine).min(1).max(30).safeParse(cart);
  if (!parsed.success) throw new OrderError(Array.isArray(cart) && cart.length === 0 ? "EMPTY_CART" : "INVALID");
  const items = await db.menuItem.findMany({ where: { id: { in: [...new Set(parsed.data.map((l) => l.itemId))] } }, include: { groups: { include: { options: true } } } });
  const lines = parsed.data.map((l) => {
    const item = items.find((i) => i.id === l.itemId);
    if (!item || !item.available) throw new OrderError("UNAVAILABLE", l.itemId);
    const check = checkModifiers(item.groups, l.options);
    if (!check.ok) throw new OrderError("BAD_OPTIONS", `${l.itemId}:${check.reason}`);
    const chosen = item.groups.flatMap((g) => g.options).filter((o) => l.options.includes(o.id));
    return { item, quantity: l.quantity, options: chosen, unitPriceCents: item.priceCents + check.deltaCents };
  });
  const totalCents = lines.reduce((s, l) => s + l.unitPriceCents * l.quantity, 0);
  const itemCount = lines.reduce((s, l) => s + l.quantity, 0);
  return { lines, totalCents, itemCount };
}

const pickupAtOf = (date: string, minutes: number) => new Date(new Date(`${date}T00:00:00.000Z`).getTime() + minutes * 60_000);

/** Items already ordered for a pickup slot (cancelled orders do not count). */
export async function usedInSlot(date: string, minutes: number) {
  const agg = await db.order.aggregate({ where: { pickupAt: pickupAtOf(date, minutes), status: { not: "CANCELLED" } }, _sum: { itemCount: true } });
  return agg._sum.itemCount ?? 0;
}

export const orderInput = z.object({
  cart: z.array(cartLine).min(1).max(30),
  customerName: z.string().trim().min(2).max(80),
  customerEmail: z.string().trim().email().max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  minutes: z.number().int().min(0).max(24 * 60),
  notes: z.string().trim().max(200).optional(),
  locale: z.enum(["en", "nl", "fr"]).default("en"),
});

export async function createOrder(raw: unknown, now = new Date()) {
  const parsed = orderInput.safeParse(raw);
  if (!parsed.success) throw new OrderError("INVALID");
  const input = parsed.data;

  const settings = await getSettings();
  const slot = checkPickupTime({ date: input.date, minutes: input.minutes }, { hours: parseHours(settings.hours), cutoffMin: settings.cutoffMin, prepMin: settings.prepMin }, now);
  if (slot !== "OK") throw new OrderError(slot);

  const priced = await priceCart(input.cart);
  const pickupAt = pickupAtOf(input.date, input.minutes);
  const token = randomBytes(18).toString("base64url");

  return db.$transaction(async (tx) => {
    // Serialize orders for the same day so the per-slot capacity can never be exceeded.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"coffeenow:" + input.date}))`;
    const agg = await tx.order.aggregate({ where: { pickupAt, status: { not: "CANCELLED" } }, _sum: { itemCount: true } });
    if (slotRemaining(settings.capacityPerSlot, agg._sum.itemCount ?? 0) < priced.itemCount) throw new OrderError("SLOT_FULL");

    const order = await tx.order.create({
      data: {
        token, customerName: input.customerName, customerEmail: input.customerEmail.toLowerCase(), pickupAt, notes: input.notes || null,
        itemCount: priced.itemCount, totalCents: priced.totalCents, locale: input.locale,
        items: {
          create: priced.lines.map((l) => ({
            itemId: l.item.id, name: l.item.nameEn, unitPriceCents: l.unitPriceCents, quantity: l.quantity,
            modifiers: { create: l.options.map((o) => ({ optionId: o.id, name: o.nameEn, deltaCents: o.priceDeltaCents })) },
          })),
        },
      },
    });
    await tx.activityLog.create({ data: { actor: "customer", action: "order.received", entity: "Order", entityId: order.id, detail: `#${order.orderNo} ${input.date} ${input.minutes} x${priced.itemCount}` } });
    return order;
  });
}

export async function changeOrderStatus(orderId: string, to: OrderStatus, actor: string) {
  return db.$transaction(async (tx) => {
    const o = await tx.order.findUnique({ where: { id: orderId } });
    if (!o) throw new OrderError("NOT_FOUND");
    if (!canTransition(o.status as OrderStatus, to)) throw new OrderError("BAD_TRANSITION");
    const now = new Date();
    const stamp = to === "READY" ? { readyAt: now } : to === "COLLECTED" ? { collectedAt: now } : {};
    const updated = await tx.order.update({ where: { id: orderId }, data: { status: to, ...stamp } });
    await tx.activityLog.create({ data: { actor, action: `order.${to.toLowerCase()}`, entity: "Order", entityId: orderId, detail: `#${o.orderNo} ${o.status} -> ${to}` } });
    return updated;
  });
}

export async function cancelOrderByToken(token: string) {
  const o = await db.order.findUnique({ where: { token } });
  if (!o) throw new OrderError("NOT_FOUND");
  if (o.status === "CANCELLED") return o;
  return changeOrderStatus(o.id, "CANCELLED", "customer");
}
