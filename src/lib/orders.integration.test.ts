import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { OrderError, cancelOrderByToken, changeOrderStatus, createOrder, priceCart, usedInSlot } from "@/lib/orders";

// Runs against the demo database (seeded). Times are injected through `now`, far in the future, so the real clock never interferes.
const NOW = new Date("2030-06-03T06:00:00.000Z"); // Monday 06:00
const TUE = "2030-06-04"; // Tuesday, open 07:30-17:00 in the demo
const SUN = "2030-06-09"; // closed
const emailDomain = "@coffeenow-test.example";
const id: Record<string, string> = {};
const opt: Record<string, string> = {};
let settingsBackup: { hours: string; cutoffMin: number; prepMin: number; capacityPerSlot: number };

const flat = (o: { size?: string; milk?: string; extras?: string[]; quantity?: number } = {}) => ({
  itemId: id.flatWhite, options: [o.size ?? opt.small, o.milk ?? opt.whole, ...(o.extras ?? [])], quantity: o.quantity ?? 1,
});
const base = (over: Record<string, unknown> = {}) => ({ cart: [flat()], customerName: "Test Guest", customerEmail: `guest${emailDomain}`, date: TUE, minutes: 9 * 60, locale: "en" as const, ...over });
const cleanup = async () => {
  const orders = await db.order.findMany({ where: { customerEmail: { endsWith: emailDomain } }, select: { id: true } });
  await db.order.deleteMany({ where: { id: { in: orders.map((o) => o.id) } } });
};

beforeAll(async () => {
  id.flatWhite = (await db.menuItem.findUniqueOrThrow({ where: { slug: "flat-white" } })).id;
  id.croissant = (await db.menuItem.findUniqueOrThrow({ where: { slug: "croissant" } })).id;
  const flatOpt = async (nameEn: string) => (await db.modifierOption.findFirstOrThrow({ where: { nameEn, group: { itemId: id.flatWhite } } })).id;
  opt.small = await flatOpt("Small");
  opt.large = await flatOpt("Large");
  opt.whole = await flatOpt("Whole milk");
  opt.oat = await flatOpt("Oat milk");
  opt.soy = await flatOpt("Soy milk");
  opt.shot = await flatOpt("Extra shot");
  opt.vanilla = await flatOpt("Vanilla syrup");
  opt.caramel = await flatOpt("Caramel syrup");
  const s = await db.setting.findUniqueOrThrow({ where: { id: 1 } });
  settingsBackup = { hours: s.hours, cutoffMin: s.cutoffMin, prepMin: s.prepMin, capacityPerSlot: s.capacityPerSlot };
  await cleanup();
});
afterAll(async () => {
  await cleanup();
  await db.setting.update({ where: { id: 1 }, data: settingsBackup });
  await db.$disconnect();
});

describe("server-side price calculation", () => {
  it("prices a large oat flat white with an extra shot: 350 + 100 + 40 + 60", async () => {
    const q = await priceCart([flat({ size: opt.large, milk: opt.oat, extras: [opt.shot], quantity: 2 })]);
    expect(q.totalCents).toBe(550 * 2);
    expect(q.itemCount).toBe(2);
  });
  it("rejects missing size or milk, unavailable milk, too many extras and unknown options", async () => {
    const bad = (options: string[]) => priceCart([{ itemId: id.flatWhite, options, quantity: 1 }]);
    await expect(bad([opt.whole])).rejects.toMatchObject({ code: "BAD_OPTIONS" }); // no size
    await expect(bad([opt.small, opt.soy])).rejects.toMatchObject({ code: "BAD_OPTIONS" }); // soy sold out
    await expect(bad([opt.small, opt.whole, opt.shot, opt.vanilla, opt.caramel])).rejects.toMatchObject({ code: "BAD_OPTIONS" }); // max 2 extras
    await expect(bad([opt.small, opt.whole, "nope"])).rejects.toMatchObject({ code: "BAD_OPTIONS" });
  });
  it("ignores client supplied prices", async () => {
    const o = await createOrder({ ...base({ unitPriceCents: 1, totalCents: 1 }) }, NOW);
    expect(o.totalCents).toBe(350);
  });
  it("does not sell unavailable items", async () => {
    await db.menuItem.update({ where: { id: id.croissant }, data: { available: false } });
    await expect(priceCart([{ itemId: id.croissant, options: [], quantity: 1 }])).rejects.toMatchObject({ code: "UNAVAILABLE" });
    await db.menuItem.update({ where: { id: id.croissant }, data: { available: true } });
  });
});

describe("opening hours and cut-off", () => {
  it("rejects Sundays, times outside hours, after the cut-off, off-grid and too soon", async () => {
    await expect(createOrder(base({ date: SUN }), NOW)).rejects.toMatchObject({ code: "CLOSED" });
    await expect(createOrder(base({ minutes: 7 * 60 }), NOW)).rejects.toMatchObject({ code: "OUTSIDE_HOURS" });
    await expect(createOrder(base({ minutes: 17 * 60 }), NOW)).rejects.toMatchObject({ code: "CUTOFF" }); // closes 17:00, cut-off 15 min: 16:45 is the last slot
    await createOrder(base({ minutes: 16 * 60 + 45, customerName: "Last slot" }), NOW);
    await expect(createOrder(base({ minutes: 9 * 60 + 5 }), NOW)).rejects.toMatchObject({ code: "BAD_SLOT" });
    await expect(createOrder(base({ minutes: 9 * 60 }), new Date("2030-06-04T08:55:00.000Z"))).rejects.toMatchObject({ code: "TOO_SOON" });
  });
});

describe("pickup slot capacity", () => {
  it("capacity decreases as items are ordered and the slot rejects orders that do not fit", async () => {
    await db.setting.update({ where: { id: 1 }, data: { capacityPerSlot: 4 } });
    expect(await usedInSlot(TUE, 10 * 60)).toBe(0);
    const first = await createOrder(base({ minutes: 10 * 60, cart: [flat({ quantity: 3 })], customerName: "Cap A" }), NOW);
    expect(await usedInSlot(TUE, 10 * 60)).toBe(3); // remaining capacity is now 1
    await expect(createOrder(base({ minutes: 10 * 60, cart: [flat({ quantity: 2 })], customerName: "Cap B" }), NOW)).rejects.toMatchObject({ code: "SLOT_FULL" });
    await createOrder(base({ minutes: 10 * 60, cart: [flat({ quantity: 1 })], customerName: "Cap C" }), NOW); // exactly fills the slot
    await expect(createOrder(base({ minutes: 10 * 60, customerName: "Cap D" }), NOW)).rejects.toMatchObject({ code: "SLOT_FULL" });
    await createOrder(base({ minutes: 10 * 60 + 15, customerName: "Cap E" }), NOW); // next slot is free
    await cancelOrderByToken(first.token); // cancelling frees the items again
    expect(await usedInSlot(TUE, 10 * 60)).toBe(1);
    await createOrder(base({ minutes: 10 * 60, cart: [flat({ quantity: 3 })], customerName: "Cap F" }), NOW);
    await db.setting.update({ where: { id: 1 }, data: { capacityPerSlot: settingsBackup.capacityPerSlot } });
  });
  it("never exceeds the capacity under simultaneous orders", async () => {
    await db.setting.update({ where: { id: 1 }, data: { capacityPerSlot: 2 } });
    const results = await Promise.allSettled([1, 2, 3, 4].map((i) => createOrder(base({ minutes: 11 * 60, customerName: `Racer ${i}` }), NOW)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(failed.every((f) => f.reason instanceof OrderError && f.reason.code === "SLOT_FULL")).toBe(true);
    expect(await usedInSlot(TUE, 11 * 60)).toBe(2);
    await db.setting.update({ where: { id: 1 }, data: { capacityPerSlot: settingsBackup.capacityPerSlot } });
  });
});

describe("barista workflow", () => {
  it("received -> preparing -> ready -> collected, with measured timestamps; skipping is rejected", async () => {
    const o = await createOrder(base({ minutes: 12 * 60, customerName: "Flow One" }), NOW);
    await expect(changeOrderStatus(o.id, "READY", "test")).rejects.toMatchObject({ code: "BAD_TRANSITION" });
    for (const s of ["PREPARING", "READY", "COLLECTED"] as const) expect((await changeOrderStatus(o.id, s, "test")).status).toBe(s);
    const done = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    expect(done.readyAt && done.collectedAt).toBeTruthy();
  });
  it("cannot cancel once preparing", async () => {
    const o = await createOrder(base({ minutes: 13 * 60, customerName: "Flow Two" }), NOW);
    await changeOrderStatus(o.id, "PREPARING", "test");
    await expect(changeOrderStatus(o.id, "CANCELLED", "test")).rejects.toMatchObject({ code: "BAD_TRANSITION" });
  });
});
