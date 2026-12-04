/**
 * Token-bucket rate limiter for the AI endpoints. The public demo is open to
 * anyone, and every CAIMEx call costs money, so each visitor gets a small
 * allowance that refills over time. In memory is enough for one server.
 */
import type { NextFunction, Request, Response } from "express";
import { AppError } from "./errors";

/**
 * Who is the visitor? Render sits behind Cloudflare, so req.ip can be a proxy
 * address shared by everyone. Prefer the visitor address the edge reports.
 * These headers can be faked, which is acceptable here: this limiter protects
 * the AI budget on a demo, it is not a security boundary.
 */
export function visitorKey(req: Pick<Request, "headers" | "ip">): string {
  const h = req.headers;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.split(",")[0]?.trim();
  return first(h["cf-connecting-ip"]) || first(h["true-client-ip"]) || first(h["x-forwarded-for"]) || req.ip || "unknown";
}

export function rateLimit({ capacity, refillPerMinute, now = () => Date.now() }: { capacity: number; refillPerMinute: number; now?: () => number }) {
  const buckets = new Map<string, { tokens: number; at: number }>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = visitorKey(req);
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

/**
 * Counts failed attempts per visitor (for example a wrong team code) and stops
 * a visitor after `capacity` failures until the allowance refills. Successful
 * attempts cost nothing, so other people's mistakes on shared expo Wi-Fi do not
 * lock the team out unless someone keeps guessing.
 */
export function failureLimit({ capacity, refillPerMinute, now = () => Date.now() }: { capacity: number; refillPerMinute: number; now?: () => number }) {
  const buckets = new Map<string, { tokens: number; at: number }>();
  const bucket = (req: Pick<Request, "headers" | "ip">) => {
    const key = visitorKey(req);
    const t = now();
    const b = buckets.get(key) ?? { tokens: capacity, at: t };
    b.tokens = Math.min(capacity, b.tokens + ((t - b.at) / 60000) * refillPerMinute);
    b.at = t;
    buckets.set(key, b);
    if (buckets.size > 5000) buckets.clear();
    return b;
  };
  return {
    blocked: (req: Pick<Request, "headers" | "ip">) => bucket(req).tokens < 1,
    failed: (req: Pick<Request, "headers" | "ip">) => {
      bucket(req).tokens -= 1;
    },
  };
}
