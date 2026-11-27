"use server";

import { db } from "@/lib/db";
import { OrderError, cancelOrderByToken, createOrder, getSettings, priceCart } from "@/lib/orders";
import { checkModifiers, checkPickupTime, parseHours, slotRemaining, slotsFor } from "@/lib/rules";
import { pick, type Lang } from "@/lib/site";

type Line = { itemId: string; options: string[]; quantity: number };
const keyOf = (l: { itemId: string; options: string[] }) => `${l.itemId}|${[...l.options].sort().join(",")}`;

/** Cart lines with current names and prices. Lines that can no longer be ordered are reported so the client can drop them. */
export async function cartDetails(lang: Lang, lines: Line[]) {
  const items = await db.menuItem.findMany({ where: { id: { in: lines.map((l) => l.itemId).slice(0, 30) } }, include: { groups: { include: { options: true } } } });
  const out: { key: string; itemId: string; options: string[]; quantity: number; name: string; optionNames: string[]; unitPriceCents: number; hue: number }[] = [];
  const gone: string[] = [];
  for (const l of lines) {
    const item = items.find((i) => i.id === l.itemId);
    const check = item ? checkModifiers(item.groups, l.options) : null;
    if (!item || !item.available || !check || !check.ok) {
      gone.push(keyOf(l));
      continue;
    }
    const chosen = item.groups.flatMap((g) => g.options).filter((o) => l.options.includes(o.id));
    out.push({ key: keyOf(l), itemId: l.itemId, options: l.options, quantity: l.quantity, name: pick(item, "name", lang), optionNames: chosen.map((o) => pick(o, "name", lang)), unitPriceCents: item.priceCents + check.deltaCents, hue: item.hue });
  }
  return { lines: out, gone };
}

/** Pickup slots for a date with the remaining capacity (in items) of each. Only slots that can still be chosen are listed. */
export async function daySlots(date: string) {
  const s = await getSettings();
  const hours = parseHours(s.hours);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { slots: [] as { minutes: number; remaining: number }[] };
  const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  const now = new Date();
  const dayStart = new Date(`${date}T00:00:00.000Z`);
  const used = await db.order.groupBy({ by: ["pickupAt"], where: { pickupAt: { gte: dayStart, lt: new Date(dayStart.getTime() + 86_400_000) }, status: { not: "CANCELLED" } }, _sum: { itemCount: true } });
  const slots = slotsFor(hours, weekday, s.cutoffMin)
    .filter((m) => checkPickupTime({ date, minutes: m }, { hours, cutoffMin: s.cutoffMin, prepMin: s.prepMin }, now) === "OK")
    .map((m) => {
      const at = dayStart.getTime() + m * 60_000;
      return { minutes: m, remaining: slotRemaining(s.capacityPerSlot, used.find((u) => u.pickupAt.getTime() === at)?._sum.itemCount ?? 0) };
    });
  return { slots };
}

export async function quote(lines: Line[]) {
  try {
    const q = await priceCart(lines);
    return { ok: true as const, totalCents: q.totalCents, itemCount: q.itemCount };
  } catch (e) {
    return { ok: false as const, code: e instanceof OrderError ? e.code : "INVALID" };
  }
}

export type PlaceError = "unavailable" | "options" | "closed" | "outside" | "cutoff" | "tooSoon" | "tooFar" | "time" | "slotFull" | "empty" | "name" | "email" | "generic";
export type PlaceResult = { ok: true; token: string } | { ok: false; error: PlaceError };

export async function placeOrder(input: Record<string, unknown>): Promise<PlaceResult> {
  try {
    const o = await createOrder(input);
    return { ok: true, token: o.token };
  } catch (e) {
    if (e instanceof OrderError) {
      const map: Record<string, PlaceError> = {
        UNAVAILABLE: "unavailable", BAD_OPTIONS: "options", CLOSED: "closed", OUTSIDE_HOURS: "outside", CUTOFF: "cutoff", TOO_SOON: "tooSoon", TOO_FAR: "tooFar", BAD_SLOT: "time", SLOT_FULL: "slotFull", EMPTY_CART: "empty",
      };
      if (map[e.code]) return { ok: false, error: map[e.code] };
      if (e.code === "INVALID") {
        if (String(input.customerName ?? "").trim().length < 2) return { ok: false, error: "name" };
        return { ok: false, error: "email" };
      }
    }
    console.error("placeOrder failed", e);
    return { ok: false, error: "generic" };
  }
}

export async function cancelOrder(token: string) {
  try {
    await cancelOrderByToken(token);
    return { ok: true as const };
  } catch {
    return { ok: false as const };
  }
}
