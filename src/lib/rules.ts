// Pure cafe rules (no database access). Times are shop-local wall-clock treated as UTC (documented simplification).

export type OrderStatus = "RECEIVED" | "PREPARING" | "READY" | "COLLECTED" | "CANCELLED";

export type Hours = Record<number, { open: number; close: number }>; // minutes from midnight, weekday 0 = Sunday

/** "1:07:30-17:00,6:08:00-16:00" -> { 1: {open: 450, close: 1020}, 6: {...} } */
export function parseHours(s: string): Hours {
  const out: Hours = {};
  for (const part of s.split(",").map((p) => p.trim()).filter(Boolean)) {
    const m = /^([0-6]):(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(part);
    if (!m) continue;
    out[Number(m[1])] = { open: Number(m[2]) * 60 + Number(m[3]), close: Number(m[4]) * 60 + Number(m[5]) };
  }
  return out;
}

export const SLOT_MIN = 15;

/** Pickup slots (minutes) for a weekday: from opening to (closing - cutoff), every 15 minutes. */
export function slotsFor(hours: Hours, weekday: number, cutoffMin: number): number[] {
  const h = hours[weekday];
  if (!h) return [];
  const out: number[] = [];
  for (let t = h.open; t <= h.close - cutoffMin; t += SLOT_MIN) out.push(t);
  return out;
}

export type SlotCheck = "OK" | "CLOSED" | "OUTSIDE_HOURS" | "CUTOFF" | "TOO_SOON" | "TOO_FAR" | "BAD_SLOT";

/** Validates a requested pickup date + time against opening hours, cut-off, minimum preparation time and a 7 day horizon. */
export function checkPickupTime(req: { date: string; minutes: number }, s: { hours: Hours; cutoffMin: number; prepMin: number }, now: Date, horizonDays = 7): SlotCheck {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(req.date) || !Number.isInteger(req.minutes) || req.minutes % SLOT_MIN !== 0) return "BAD_SLOT";
  const pickupAt = new Date(new Date(`${req.date}T00:00:00.000Z`).getTime() + req.minutes * 60_000);
  const h = s.hours[pickupAt.getUTCDay()];
  if (!h) return "CLOSED";
  if (req.minutes < h.open || req.minutes > h.close) return "OUTSIDE_HOURS";
  if (req.minutes > h.close - s.cutoffMin) return "CUTOFF";
  if (pickupAt.getTime() < now.getTime() + s.prepMin * 60_000) return "TOO_SOON";
  if (pickupAt.getTime() > now.getTime() + horizonDays * 86_400_000) return "TOO_FAR";
  return "OK";
}

/** Items still available in a pickup slot. */
export const slotRemaining = (capacity: number, used: number) => Math.max(0, capacity - used);

export type Group = { id: string; minSelect: number; maxSelect: number; options: { id: string; priceDeltaCents: number; available: boolean }[] };
export type ModifierCheck = { ok: true; deltaCents: number } | { ok: false; reason: "UNKNOWN_OPTION" | "UNAVAILABLE_OPTION" | "TOO_FEW" | "TOO_MANY" };

/** Checks selected option ids against the item's modifier groups (min/max per group, availability) and sums price deltas. */
export function checkModifiers(groups: Group[], selected: string[]): ModifierCheck {
  const ids = new Set(selected);
  if (ids.size !== selected.length) return { ok: false, reason: "UNKNOWN_OPTION" };
  const known = new Map<string, { groupId: string; delta: number; available: boolean }>();
  for (const g of groups) for (const o of g.options) known.set(o.id, { groupId: g.id, delta: o.priceDeltaCents, available: o.available });
  let delta = 0;
  const perGroup = new Map<string, number>();
  for (const id of selected) {
    const o = known.get(id);
    if (!o) return { ok: false, reason: "UNKNOWN_OPTION" };
    if (!o.available) return { ok: false, reason: "UNAVAILABLE_OPTION" };
    perGroup.set(o.groupId, (perGroup.get(o.groupId) ?? 0) + 1);
    delta += o.delta;
  }
  for (const g of groups) {
    const n = perGroup.get(g.id) ?? 0;
    if (n < g.minSelect) return { ok: false, reason: "TOO_FEW" };
    if (n > g.maxSelect) return { ok: false, reason: "TOO_MANY" };
  }
  return { ok: true, deltaCents: delta };
}

export function nextStatus(s: OrderStatus): OrderStatus | null {
  switch (s) {
    case "RECEIVED": return "PREPARING";
    case "PREPARING": return "READY";
    case "READY": return "COLLECTED";
    default: return null;
  }
}

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  if (to === "CANCELLED") return from === "RECEIVED"; // not once the barista has started
  return nextStatus(from) === to;
}
