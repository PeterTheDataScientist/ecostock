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
