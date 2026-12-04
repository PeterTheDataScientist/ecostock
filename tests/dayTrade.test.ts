import { describe, expect, it } from "vitest";
import { CATALOG } from "../shared/catalog";
import { CLOSE_MINUTE, DAY_MAX_CENTS, DAY_MIN_CENTS, daySlots, OPEN_MINUTE, planDay, scaleToBand, slotKey, slotsDue, type ProductRate } from "../shared/dayTrade";

const hm = (h: number, m = 0) => h * 60 + m;
// The sample shop's usual products at about their recent daily units.
const RATES: ProductRate[] = scaleToBand(CATALOG.map((p) => ({ id: p.id, priceCents: p.priceCents, unitsPerDay: p.typicalDailySales * 1.05 })));
const dates = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10));
const revenue = (plan: ReturnType<typeof planDay>, from = 0, to = 24 * 60) =>
  plan.filter((s) => s.minute >= from && s.minute < to).reduce((a, s) => a + s.quantity * RATES.find((r) => r.id === s.productId)!.priceCents, 0);

describe("hour slots of a trading day", () => {
  it("runs from 06:30 to 20:00 with one fixed key per hour", () => {
    const slots = daySlots("2026-12-05");
    expect(slots).toHaveLength(14);
    expect(slots[0]).toEqual({ hour: 6, key: "seed-2026-12-05-06", startMinute: OPEN_MINUTE, endMinute: hm(7) });
    expect(slots.at(-1)).toEqual({ hour: 19, key: "seed-2026-12-05-19", startMinute: hm(19), endMinute: CLOSE_MINUTE });
    expect(slotKey("2026-12-05", 14)).toBe("seed-2026-12-05-14");
    expect(new Set(slots.map((s) => s.key)).size).toBe(14);
  });

  it("adds nothing before opening and nothing for an hour that has not finished", () => {
    expect(slotsDue("2026-12-05", hm(5))).toEqual([]);
    expect(slotsDue("2026-12-05", hm(6, 59))).toEqual([]);
    expect(slotsDue("2026-12-05", hm(7)).map((s) => s.hour)).toEqual([6]);
    expect(slotsDue("2026-12-05", hm(10, 30)).map((s) => s.hour)).toEqual([6, 7, 8, 9]);
  });

  it("adds nothing after closing, however late it is", () => {
    expect(slotsDue("2026-12-05", hm(19, 59))).toHaveLength(13);
    expect(slotsDue("2026-12-05", hm(20))).toHaveLength(14);
    expect(slotsDue("2026-12-05", hm(23, 59))).toHaveLength(14);
    expect(Math.max(...slotsDue("2026-12-05", hm(23, 59)).map((s) => s.endMinute))).toBe(CLOSE_MINUTE);
  });
});

describe("planning a day of sales", () => {
  it("gives the same day the same sales, and another day different ones", () => {
    expect(planDay("2026-12-05", RATES)).toEqual(planDay("2026-12-05", RATES));
    expect(planDay("2026-12-06", RATES)).not.toEqual(planDay("2026-12-05", RATES));
  });

  it("keeps every sale inside its own hour, between opening and closing", () => {
    for (const date of dates) {
      const slots = new Map(daySlots(date).map((s) => [s.key, s]));
      for (const s of planDay(date, RATES)) {
        const slot = slots.get(s.slotKey)!;
        expect(s.minute).toBeGreaterThanOrEqual(slot.startMinute);
        expect(s.minute).toBeLessThan(slot.endMinute);
        expect(s.minute).toBeGreaterThanOrEqual(OPEN_MINUTE);
        expect(s.minute).toBeLessThan(CLOSE_MINUTE);
        expect(s.quantity).toBeGreaterThan(0);
      }
    }
  });

  it("lands a full day near the recent daily average ($85 to $130)", () => {
    for (const date of dates) {
      const r = revenue(planDay(date, RATES));
      expect(r).toBeGreaterThanOrEqual(DAY_MIN_CENTS);
      expect(r).toBeLessThanOrEqual(DAY_MAX_CENTS);
    }
  });

  it("sells in small baskets of 1 to 3 different items, each paid one way", () => {
    const plan = planDay("2026-12-05", RATES);
    const baskets = new Map<number, typeof plan>();
    for (const s of plan) baskets.set(s.basket, [...(baskets.get(s.basket) ?? []), s]);
    expect(baskets.size).toBeGreaterThan(15);
    for (const lines of baskets.values()) {
      expect(lines.length).toBeGreaterThanOrEqual(1);
      expect(lines.length).toBeLessThanOrEqual(3);
      expect(new Set(lines.map((l) => l.productId)).size).toBe(lines.length);
      expect(new Set(lines.map((l) => l.paymentMethod)).size).toBe(1);
      expect(new Set(lines.map((l) => l.minute)).size).toBe(1);
    }
    expect(new Set(plan.map((s) => s.productId))).toEqual(new Set(CATALOG.map((p) => p.id)));
  });

  it("takes about 60% of the money by EcoCash", () => {
    let eco = 0;
    let all = 0;
    for (const date of dates) {
      const plan = planDay(date, RATES);
      const dayEco = revenue(plan.filter((s) => s.paymentMethod === "ecocash"));
      const day = revenue(plan);
      expect(dayEco / day).toBeGreaterThan(0.4);
      expect(dayEco / day).toBeLessThan(0.8);
      eco += dayEco;
      all += day;
    }
    expect(eco / all).toBeGreaterThan(0.55);
    expect(eco / all).toBeLessThan(0.65);
  });

  it("follows a tuckshop day: bread rush, quiet mid-morning, lunch bump, busy evening", () => {
    let bread = { rush: 0, midMorning: 0 };
    let money = { midMorning: 0, lunch: 0, evening: 0, perHour: [] as number[] };
    for (const date of dates) {
      const plan = planDay(date, RATES);
      const breadUnits = (from: number, to: number) => plan.filter((s) => s.productId === "bread-loaf" && s.minute >= from && s.minute < to).reduce((a, s) => a + s.quantity, 0);
      bread.rush += breadUnits(OPEN_MINUTE, hm(9));
      bread.midMorning += breadUnits(hm(9), hm(12));
      money.midMorning += revenue(plan, hm(9), hm(12)) / 3;
      money.lunch += revenue(plan, hm(12), hm(14)) / 2;
      money.evening += revenue(plan, hm(16, 30), hm(19, 30)) / 3;
    }
    expect(bread.rush).toBeGreaterThan(2 * bread.midMorning);
    expect(money.lunch).toBeGreaterThan(money.midMorning);
    expect(money.evening).toBeGreaterThan(money.lunch);
  });

  it("scales recent sales into the band, and leaves a day already inside it alone", () => {
    const tiny = scaleToBand([{ id: "x", priceCents: 100, unitsPerDay: 10 }]);
    expect(tiny[0]!.unitsPerDay * 100).toBeCloseTo(9600);
    const huge = scaleToBand([{ id: "x", priceCents: 100, unitsPerDay: 500 }]);
    expect(huge[0]!.unitsPerDay * 100).toBeCloseTo(11900);
    expect(scaleToBand([{ id: "x", priceCents: 100, unitsPerDay: 100 }])[0]!.unitsPerDay).toBe(100);
    expect(scaleToBand([])).toEqual([]);
  });
});
