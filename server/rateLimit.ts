/**
 * Token-bucket rate limiter for the AI endpoints. The public demo is open to
 * anyone, and every CAIMEx call costs money, so each visitor gets a small
 * allowance that refills over time. In memory is enough for one server.
 */
import type { NextFunction, Request, Response } from "express";
import { AppError } from "./errors";

export function rateLimit({ capacity, refillPerMinute, now = () => Date.now() }: { capacity: number; refillPerMinute: number; now?: () => number }) {
  const buckets = new Map<string, { tokens: number; at: number }>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = req.ip ?? "unknown";
    const t = now();
    const b = buckets.get(key) ?? { tokens: capacity, at: t };
    b.tokens = Math.min(capacity, b.tokens + ((t - b.at) / 60000) * refillPerMinute);
    b.at = t;
    if (b.tokens < 1) {
      buckets.set(key, b);
      return next(new AppError(429, "Too many AI requests from this device. Please wait a minute, or type records with the offline reader."));
    }
    b.tokens -= 1;
    buckets.set(key, b);
    // Keep memory bounded on a long-running public demo.
    if (buckets.size > 5000) buckets.clear();
    next();
  };
}
