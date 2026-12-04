/**
 * Time helpers. The shop works on Harare time, so "today" is computed in
 * Africa/Harare regardless of where the server runs (Replit and AWS run on UTC).
 * The clock is injected everywhere so tests can freeze time.
 */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

export const SHOP_TIME_ZONE = "Africa/Harare";

/** YYYY-MM-DD for the given instant in the shop's time zone. */
export function shopDate(instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: SHOP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
  return parts; // en-CA formats as YYYY-MM-DD
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Minutes after midnight for the given instant, in the shop's time zone. */
export function shopMinute(instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: SHOP_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(instant);
  const value = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return value("hour") * 60 + value("minute");
}

/** The instant of a shop-local date and minute. Harare is UTC+2 all year, with no daylight saving. */
export function shopInstant(date: string, minute: number): Date {
  const hh = String(Math.floor(minute / 60)).padStart(2, "0");
  const mm = String(minute % 60).padStart(2, "0");
  return new Date(`${date}T${hh}:${mm}:00+02:00`);
}
