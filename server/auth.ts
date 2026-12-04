/**
 * Sign in for the demo shop: a phone number and a 4-digit PIN.
 *
 * The demo has one account, the sample trader's, and its number and PIN are
 * shown on the sign-in screen: they are not a secret, so a judge signs in with
 * one tap. Sign in is still real:
 *
 *  - the PIN is checked against a scrypt hash (node:crypto, no new dependency),
 *    in constant time;
 *  - a good sign in sets a stateless session: an HttpOnly, SameSite=Lax cookie
 *    holding the account, an expiry 12 hours ahead and an HMAC-SHA256
 *    signature made with SESSION_SECRET (Secure in production);
 *  - wrong PINs are limited per device (visitorKey), with a short wait rather
 *    than a long lock-out, so a mistyped PIN never shuts anyone out for long;
 *  - every /api route except /api/health and /api/auth/* needs the session and
 *    answers 401 without it.
 *
 * In production a trader would sign in with her phone number and a one-time
 * SMS code, and every record would belong to her shop only (see README).
 */
import { createHmac, randomBytes, scrypt as scryptCb, scryptSync, timingSafeEqual, type BinaryLike, type ScryptOptions } from "node:crypto";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { AppError } from "./errors";
import { DEMO_ACCOUNT } from "../shared/demoAccount";
import { failureLimit } from "./rateLimit";

export { DEMO_ACCOUNT };

export const SESSION_COOKIE = "ecostock_session";
export const SESSION_HOURS = 12;
export const SIGN_IN_REQUIRED = "Please sign in to the demo shop first.";
export const WRONG_PIN = "That phone number and PIN do not match. The demo PIN is shown on the screen.";
export const TOO_MANY_PINS = "Too many wrong PINs from this device. Please wait a few seconds and try again.";

export interface Account {
  id: string;
  name: string;
  shop: string;
  phone: string;
}

const scrypt = (password: BinaryLike, salt: BinaryLike, keylen: number, options: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) => scryptCb(password, salt, keylen, options, (err, key) => (err ? reject(err) : resolve(key))));
const SCRYPT = { N: 16384, r: 8, p: 1 } as const;

/** A PIN stored as "scrypt$salt$hash" (base64url). Run once at start, so it may block briefly. */
export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(pin, salt, 32, SCRYPT);
  return `scrypt$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const key = await scrypt(pin, Buffer.from(salt, "base64url"), expected.length, SCRYPT);
  return timingSafeEqual(key, expected);
}

/**
 * Zimbabwe mobile numbers in any usual form (0771 234 567, 771234567,
 * 263771234567, +263 77 123 4567, 00263771234567) become 263771234567.
 * Anything else stays as its digits and simply never matches.
 */
export function normalisePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("00263")) return digits.slice(2);
  if (digits.startsWith("263")) return digits;
  if (digits.startsWith("0") && digits.length === 10) return `263${digits.slice(1)}`;
  if (digits.length === 9 && digits.startsWith("7")) return `263${digits}`;
  return digits;
}

/** The session token: base64url(JSON payload) + "." + HMAC-SHA256 signature. No server-side store. */
export function signSession(secret: string, accountId: string, nowMs: number): string {
  const payload = Buffer.from(JSON.stringify({ sub: accountId, iat: nowMs, exp: nowMs + SESSION_HOURS * 3_600_000 })).toString("base64url");
  return `${payload}.${createHmac("sha256", secret).update(payload).digest("base64url")}`;
}

export function readSession(secret: string, token: string | undefined, nowMs: number): { sub: string; exp: number } | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: unknown; exp?: unknown };
    if (typeof data.sub !== "string" || typeof data.exp !== "number" || data.exp <= nowMs) return null;
    return { sub: data.sub, exp: data.exp };
  } catch {
    return null;
  }
}

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** SESSION_SECRET, or a random one for this run (sessions then end when the server restarts). */
export function sessionSecretFromEnv(env: NodeJS.ProcessEnv = process.env, log: (line: string) => void = console.warn): string {
  const fromEnv = env.SESSION_SECRET?.trim();
  if (fromEnv) return fromEnv;
  log(JSON.stringify({ event: "session_secret_generated", message: "SESSION_SECRET is not set: using a random secret, so everyone signs in again after a restart." }));
  return randomBytes(32).toString("base64url");
}

const loginRequest = z.object({
  phone: z.string().trim().min(1, "Enter the phone number.").max(30),
  pin: z.string().trim().regex(/^\d{4}$/, "The PIN is 4 digits."),
});

export interface AuthOptions {
  secret: string;
  /** Secure cookies: always on in production (HTTPS). Also on whenever the request came over HTTPS. */
  secureCookies?: boolean;
  now?: () => number;
}

declare module "express-serve-static-core" {
  interface Request {
    account?: Account;
  }
}

export function createAuth({ secret, secureCookies = false, now = () => Date.now() }: AuthOptions) {
  const accounts = new Map<string, { account: Account; pinHash: string }>([
    [
      normalisePhone(DEMO_ACCOUNT.phone),
      {
        account: { id: DEMO_ACCOUNT.id, name: DEMO_ACCOUNT.name, shop: DEMO_ACCOUNT.shop, phone: DEMO_ACCOUNT.phone },
        pinHash: hashPin(DEMO_ACCOUNT.pin),
      },
    ],
  ]);
  const byId = new Map([...accounts.values()].map((a) => [a.account.id, a.account]));
  // Ten wrong PINs per device, then one more try every ten seconds: a brake on guessing, never a long lock-out.
  const guesses = failureLimit({ capacity: 10, refillPerMinute: 6, now });
  // A fixed hash to check against when the number is unknown, so both answers take the same time.
  const decoy = hashPin("0000");

  const cookieOptions = (req: Request) => ({ httpOnly: true, sameSite: "lax" as const, secure: secureCookies || req.secure, path: "/" });
  const accountOf = (req: Request): Account | null => {
    const session = readSession(secret, readCookie(req, SESSION_COOKIE), now());
    return session ? (byId.get(session.sub) ?? null) : null;
  };

  const router = express.Router();
  router.post("/api/auth/login", async (req, res) => {
    if (guesses.blocked(req)) throw new AppError(429, TOO_MANY_PINS);
    const { phone, pin } = loginRequest.parse(req.body ?? {});
    const found = accounts.get(normalisePhone(phone));
    const ok = await verifyPin(pin, found?.pinHash ?? decoy);
    if (!found || !ok) {
      guesses.failed(req);
      throw new AppError(401, WRONG_PIN);
    }
    res.cookie(SESSION_COOKIE, signSession(secret, found.account.id, now()), { ...cookieOptions(req), maxAge: SESSION_HOURS * 3_600_000 });
    res.set("Cache-Control", "no-store").json({ signedIn: true, account: found.account });
  });

  router.post("/api/auth/logout", (req, res) => {
    res.clearCookie(SESSION_COOKIE, cookieOptions(req));
    res.set("Cache-Control", "no-store").json({ signedIn: false });
  });

  // "Am I signed in?" is a question, not a protected route: it answers 200 either way, so a
  // first visit does not log an error in the browser.
  router.get("/api/auth/me", (req, res) => {
    const account = accountOf(req);
    res.set("Cache-Control", "no-store").json(account ? { signedIn: true, account } : { signedIn: false });
  });

  /** Every /api route except /api/health and /api/auth/* needs a session. */
  const requireSession = (req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith("/api/") && req.path !== "/api") return next();
    if (req.path === "/api/health" || req.path.startsWith("/api/auth/")) return next();
    const account = accountOf(req);
    if (!account) return void res.status(401).set("Cache-Control", "no-store").json({ error: SIGN_IN_REQUIRED, signInRequired: true });
    req.account = account;
    next();
  };

  return { router, requireSession };
}
