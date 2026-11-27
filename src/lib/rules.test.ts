import { describe, expect, it } from "vitest";
import { canTransition, checkModifiers, checkPickupTime, nextStatus, parseHours, slotRemaining, slotsFor } from "./rules";

const hours = parseHours("1:07:30-17:00,6:08:00-16:00"); // Monday and Saturday
const s = { hours, cutoffMin: 15, prepMin: 10 };

describe("opening hours and slots", () => {
  it("parses weekday ranges and ignores invalid parts", () => {
    expect(hours[1]).toEqual({ open: 450, close: 1020 });
    expect(hours[0]).toBeUndefined();
    expect(parseHours("nope")).toEqual({});
  });
  it("lists 15-minute slots up to closing minus cut-off", () => {
    const slots = slotsFor(hours, 1, 15);
    expect(slots[0]).toBe(450);
    expect(slots[slots.length - 1]).toBe(1005); // 16:45
    expect(slotsFor(hours, 0, 15)).toEqual([]);
  });
});

describe("pickup time validation", () => {
  const mon = new Date("2030-01-07T07:00:00.000Z"); // Monday 07:00
  it("rejects Sundays, times outside hours, after the cut-off and off-grid times", () => {
    expect(checkPickupTime({ date: "2030-01-13", minutes: 9 * 60 }, s, mon)).toBe("CLOSED"); // Sunday
    expect(checkPickupTime({ date: "2030-01-07", minutes: 7 * 60 }, s, mon)).toBe("OUTSIDE_HOURS");
    expect(checkPickupTime({ date: "2030-01-07", minutes: 16 * 60 + 50 }, s, mon)).toBe("BAD_SLOT"); // not on the grid
    expect(checkPickupTime({ date: "2030-01-07", minutes: 16 * 60 + 45 }, s, new Date("2030-01-07T08:00:00.000Z"))).toBe("OK");
    expect(checkPickupTime({ date: "2030-01-07", minutes: 17 * 60 }, s, new Date("2030-01-07T08:00:00.000Z"))).toBe("CUTOFF");
  });
  it("enforces minimum preparation time", () => {
    const at = new Date("2030-01-07T09:00:00.000Z");
    expect(checkPickupTime({ date: "2030-01-07", minutes: 9 * 60 }, s, at)).toBe("TOO_SOON");
    expect(checkPickupTime({ date: "2030-01-07", minutes: 9 * 60 + 15 }, s, at)).toBe("OK");
  });
  it("rejects dates beyond the horizon", () => expect(checkPickupTime({ date: "2030-02-11", minutes: 9 * 60 }, s, mon)).toBe("TOO_FAR"));
});

describe("slot capacity", () => {
  it("never reports negative remaining capacity", () => {
    expect(slotRemaining(10, 4)).toBe(6);
    expect(slotRemaining(10, 12)).toBe(0);
  });
});

describe("modifier validation (size, milk, extras)", () => {
  const groups = [
    { id: "size", minSelect: 1, maxSelect: 1, options: [{ id: "s", priceDeltaCents: 0, available: true }, { id: "l", priceDeltaCents: 100, available: true }] },
    { id: "milk", minSelect: 1, maxSelect: 1, options: [{ id: "whole", priceDeltaCents: 0, available: true }, { id: "oat", priceDeltaCents: 50, available: true }, { id: "soy", priceDeltaCents: 50, available: false }] },
    { id: "extra", minSelect: 0, maxSelect: 2, options: [{ id: "shot", priceDeltaCents: 60, available: true }, { id: "syrup", priceDeltaCents: 40, available: true }, { id: "cream", priceDeltaCents: 30, available: true }] },
  ];
  it("sums deltas for valid selections", () => expect(checkModifiers(groups, ["l", "oat", "shot"])).toEqual({ ok: true, deltaCents: 210 }));
  it("requires size and milk", () => expect(checkModifiers(groups, ["l"])).toEqual({ ok: false, reason: "TOO_FEW" }));
  it("rejects too many extras, unavailable and unknown options", () => {
    expect(checkModifiers(groups, ["s", "whole", "shot", "syrup", "cream"])).toEqual({ ok: false, reason: "TOO_MANY" });
    expect(checkModifiers(groups, ["s", "soy"])).toEqual({ ok: false, reason: "UNAVAILABLE_OPTION" });
    expect(checkModifiers(groups, ["s", "whole", "x"])).toEqual({ ok: false, reason: "UNKNOWN_OPTION" });
  });
});

describe("order workflow", () => {
  it("received -> preparing -> ready -> collected", () => {
    expect(nextStatus("RECEIVED")).toBe("PREPARING");
    expect(nextStatus("PREPARING")).toBe("READY");
    expect(nextStatus("READY")).toBe("COLLECTED");
    expect(nextStatus("COLLECTED")).toBeNull();
  });
  it("cannot skip steps and can only cancel before preparation", () => {
    expect(canTransition("RECEIVED", "READY")).toBe(false);
    expect(canTransition("RECEIVED", "CANCELLED")).toBe(true);
    expect(canTransition("PREPARING", "CANCELLED")).toBe(false);
    expect(canTransition("COLLECTED", "RECEIVED")).toBe(false);
  });
});
