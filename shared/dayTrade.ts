/**
 * A tuckshop's trading day, for the live demo. Pure rules: the caller passes
 * the date, the time of day and the shop's recent sales; nothing here reads a
 * clock or a database.
 *
 * The shop opens at 06:30 and closes at 20:00 Harare time. The day is cut into
 * hour slots (the first is the half hour 06:30 to 07:00) and follows a real
 * tuckshop: a bread rush 06:30 to 09:00, quieter mid-morning, a lunch bump
 * 12:00 to 14:00, and the busiest stretch 16:30 to 19:30.
 *
 * A full day is planned at once from a seed made of the date, so the same day
 * always gets the same sales, whenever (and however often) it is computed.
 * Each slot is then added once its hour has passed, under one fixed key per
 * slot, which keeps the hourly top-up idempotent.
 */

export const OPEN_MINUTE = 6 * 60 + 30; // 06:30
export const CLOSE_MINUTE = 20 * 60; // 20:00

/** A full day lands in this band, close to the sample shop's recent daily average. */
export const DAY_MIN_CENTS = 8500;
export const DAY_MAX_CENTS = 13000;
/**
 * The plan aims inside the band. Rounding each product's day to whole units
 * moves the total by at most half the sum of the prices ($10.50 for the sample
 * catalogue), so the day always stays within the band.
 */
const AIM_MIN_CENTS = 9600;
const AIM_MAX_CENTS = 11900;
export const ECOCASH_SHARE = 0.6;

/** How busy each hour is for most products. 16:00 to 16:30 is calm; it picks up from 16:30. */
const HOUR_WEIGHT: Record<number, number> = { 6: 6, 7: 11, 8: 9, 9: 4, 10: 3, 11: 3, 12: 6, 13: 6, 14: 3.5, 15: 3.5, 16: 7, 17: 13, 18: 14, 19: 7 };
/** Bread sells mostly in the morning rush, and again on the way home. */
const BREAD_HOUR_WEIGHT: Record<number, number> = { 6: 12, 7: 18, 8: 14, 9: 4, 10: 3, 11: 3, 12: 5, 13: 5, 14: 3, 15: 3, 16: 6, 17: 10, 18: 10, 19: 4 };

export interface Slot {
  hour: number;
  /** "seed-2026-12-05-14": one fixed key per hour slot. */
  key: string;
  startMinute: number;
  endMinute: number;
}

export interface PlannedSale {
  slotKey: string;
  productId: string;
  quantity: number;
  paymentMethod: "cash" | "ecocash";
  /** Minutes after midnight, Harare time. */
  minute: number;
  /** Which customer's basket this line belongs to (counted through the day). */
  basket: number;
}

export interface ProductRate {
  id: string;
  priceCents: number;
  /** Units sold on an average recent day. */
  unitsPerDay: number;
}

export function slotKey(date: string, hour: number): string {
  return `seed-${date}-${String(hour).padStart(2, "0")}`;
}

export function daySlots(date: string): Slot[] {
  return Object.keys(HOUR_WEIGHT)
    .map(Number)
    .sort((a, b) => a - b)
    .map((hour) => ({
      hour,
      key: slotKey(date, hour),
      startMinute: Math.max(hour * 60, OPEN_MINUTE),
      endMinute: Math.min((hour + 1) * 60, CLOSE_MINUTE),
    }));
}

/** Slots whose hour has fully passed by `minuteNow`. Nothing ever comes after closing. */
export function slotsDue(date: string, minuteNow: number): Slot[] {
  return daySlots(date).filter((s) => s.endMinute <= minuteNow);
}

/** Scale recent daily units so a full day's takings fall inside the band. */
export function scaleToBand(products: ProductRate[], minCents = AIM_MIN_CENTS, maxCents = AIM_MAX_CENTS): ProductRate[] {
  const day = products.reduce((a, p) => a + p.unitsPerDay * p.priceCents, 0);
  if (day <= 0) return products;
  const target = Math.min(maxCents, Math.max(minCents, day));
  const factor = target / day;
  return products.map((p) => ({ ...p, unitsPerDay: p.unitsPerDay * factor }));
}

/** mulberry32 seeded from a string: the same date always gives the same day. */
function rng(seedText: string) {
  let a = 0;
  for (const ch of seedText) a = (Math.imul(a, 31) + ch.charCodeAt(0)) | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Plan every sale of the day. Each product sells its recent units per day
 * (rounded to whole units, so a full day stays inside the band), and each unit
 * is placed in an hour by the hour weights. Units are grouped into small
 * baskets of 1 to 3 items, each paid by EcoCash or cash, so that about 60% of
 * the day's takings come by EcoCash.
 */
export function planDay(date: string, products: ProductRate[]): PlannedSale[] {
  const rand = rng(date);
  const slots = daySlots(date);
  const plan: PlannedSale[] = [];
  let basketNo = 0;
  let takenCents = 0;
  let ecoCents = 0;
  const priceOf = new Map(products.map((p) => [p.id, p.priceCents]));

  // Units of each product in each hour.
  const perSlot = new Map<string, number[]>();
  for (const p of products) {
    const weights = slots.map((s) => (p.id === "bread-loaf" ? BREAD_HOUR_WEIGHT : HOUR_WEIGHT)[s.hour]!);
    const total = weights.reduce((a, b) => a + b, 0);
    const counts = slots.map(() => 0);
    for (let u = 0; u < Math.round(p.unitsPerDay); u++) {
      let pick = rand() * total;
      let i = 0;
      while (i < weights.length - 1 && pick >= weights[i]!) pick -= weights[i++]!;
      counts[i]!++;
    }
    perSlot.set(p.id, counts);
  }

  slots.forEach((slot, slotIndex) => {
    const units: { productId: string; quantity: number }[] = [];
    for (const p of products) {
      let n = perSlot.get(p.id)![slotIndex]!;
      while (n > 0) {
        // Bread often goes two loaves at a time.
        const q = p.id === "bread-loaf" && n >= 2 && rand() < 0.3 ? 2 : 1;
        units.push({ productId: p.id, quantity: q });
        n -= q;
      }
    }
    // Shuffle, then cut into baskets of 1 to 3 different items.
    for (let i = units.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [units[i], units[j]] = [units[j]!, units[i]!];
    }
    while (units.length) {
      const size = Math.min(units.length, rand() < 0.55 ? 1 : rand() < 0.67 ? 2 : 3);
      const basket: typeof units = [];
      for (let k = 0; k < units.length && basket.length < size; ) {
        if (basket.some((b) => b.productId === units[k]!.productId)) k++;
        else basket.push(units.splice(k, 1)[0]!);
      }
      const minute = slot.startMinute + Math.floor(rand() * (slot.endMinute - slot.startMinute));
      // About 60% of takings by EcoCash: lean towards whichever method is behind its share today.
      const basketCents = basket.reduce((a, b) => a + b.quantity * (priceOf.get(b.productId) ?? 0), 0);
      const behind = takenCents === 0 || ecoCents / takenCents < ECOCASH_SHARE;
      const paymentMethod = rand() < (behind ? 0.85 : 0.35) ? "ecocash" : "cash";
      takenCents += basketCents;
      if (paymentMethod === "ecocash") ecoCents += basketCents;
      basketNo++;
      for (const b of basket) plan.push({ slotKey: slot.key, productId: b.productId, quantity: b.quantity, paymentMethod, minute, basket: basketNo });
    }
  });
  return plan.sort((a, b) => a.minute - b.minute || a.basket - b.basket);
}
