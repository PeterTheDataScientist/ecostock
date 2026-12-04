/**
 * Optional site-wide access code for the public demo (DEMO_ACCESS_CODE).
 *
 * While the code is set, every page and API route except GET /api/health (the
 * keep-warm job and Render's health check) needs a cookie that proves the
 * visitor entered the code. A link ending in ?code=... works too, so the team
 * can share one link. The cookie holds a keyed hash of a fixed label, never the
 * code itself, so changing the code signs everyone out. When the variable is
 * not set, none of this runs and the site is fully open.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import express, { type Request, type Response } from "express";
import { failureLimit } from "./rateLimit";

export const ACCESS_COOKIE = "ecostock_access";
export const ACCESS_WRONG = "That code did not work. Please check it with the EcoStock team.";
export const ACCESS_TOO_MANY = "Too many wrong codes from this device. Please wait a few minutes and try again.";
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/** Compare a typed secret with the real one without leaking, through timing, how much of it was right. */
export function sameSecret(given: string | undefined, expected: string): boolean {
  if (!given) return false;
  const digest = (v: string) => createHash("sha256").update(v).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

const passFor = (code: string) => createHmac("sha256", code).update("ecostock-demo-access-v1").digest("base64url");

function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return undefined;
}

/** Only ever send people back to a page on this site. */
function safeNext(raw: unknown): string {
  const next = typeof raw === "string" ? raw : "/";
  return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/";
}

/** The same address without the code, so it does not stay in the address bar. */
function withoutCode(originalUrl: string): string {
  const url = new URL(originalUrl, "http://local");
  url.searchParams.delete("code");
  return safeNext(url.pathname + url.search);
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function gatePage(next: string, error: string | null): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>EcoStock: team access</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f4f6f5; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #1c2a24; }
  main { box-sizing: border-box; width: min(360px, calc(100vw - 32px)); background: #fff; border: 1px solid #dfe6e2; border-radius: 14px; padding: 24px; box-shadow: 0 4px 18px rgba(0,0,0,0.05); }
  .brand { display: flex; align-items: center; gap: 10px; font-size: 1.1rem; color: #0f6b4a; }
  .logo { display: inline-grid; place-items: center; width: 34px; height: 34px; border-radius: 9px; background: #0f6b4a; color: #f2d36b; }
  h1 { font-size: 1.15rem; margin: 18px 0 6px; }
  p { margin: 0 0 14px; color: #5d6b65; font-size: 0.92rem; line-height: 1.45; }
  .error { color: #a3261e; background: #fbeceb; border-radius: 8px; padding: 8px 10px; }
  label { display: block; font-weight: 600; font-size: 0.9rem; margin-bottom: 6px; }
  input { box-sizing: border-box; width: 100%; padding: 10px 12px; font-size: 1rem; border: 1px solid #c9d3ce; border-radius: 9px; }
  button { margin-top: 12px; width: 100%; padding: 11px; font-size: 1rem; font-weight: 600; color: #fff; background: #0f6b4a; border: 0; border-radius: 9px; cursor: pointer; }
</style>
</head>
<body>
<main>
  <div class="brand"><span class="logo" aria-hidden="true">&#9636;</span><strong>EcoStock</strong></div>
  <h1>Enter team access code</h1>
  <p>For now this demo is open to the EcoStock team and the people we have invited.</p>
  ${error ? `<p class="error" role="alert">${escapeHtml(error)}</p>` : ""}
  <form method="post" action="/access">
    <input type="hidden" name="next" value="${escapeHtml(next)}">
    <label for="code">Team access code</label>
    <input id="code" name="code" type="password" autocomplete="off" required autofocus>
    <button type="submit">Open EcoStock</button>
  </form>
</main>
</body>
</html>`;
}

export function accessGate(code: string, opts: { now?: () => number } = {}) {
  const pass = passFor(code);
  // Five wrong codes per device, then one more try every two minutes.
  const guesses = failureLimit({ capacity: 5, refillPerMinute: 0.5, now: opts.now });
  const router = express.Router();

  const hasPass = (req: Request) => {
    const given = readCookie(req, ACCESS_COOKIE);
    return given !== undefined && sameSecret(given, pass);
  };
  const grant = (req: Request, res: Response) =>
    res.cookie(ACCESS_COOKIE, pass, { httpOnly: true, sameSite: "lax", secure: req.secure, maxAge: THIRTY_DAYS_MS, path: "/" });
  const showGate = (res: Response, status: number, next: string, error: string | null) =>
    res.status(status).set("Cache-Control", "no-store").type("html").send(gatePage(next, error));

  router.post("/access", express.urlencoded({ extended: false, limit: "2kb" }), (req, res) => {
    const next = safeNext(req.body?.next);
    if (guesses.blocked(req)) return void showGate(res, 429, next, ACCESS_TOO_MANY);
    if (!sameSecret(String(req.body?.code ?? "").trim(), code)) {
      guesses.failed(req);
      return void showGate(res, 401, next, ACCESS_WRONG);
    }
    grant(req, res);
    res.redirect(303, next);
  });

  router.use((req, res, next) => {
    if ((req.method === "GET" || req.method === "HEAD") && req.path === "/api/health") return next();
    if (hasPass(req)) return next();

    const linkCode = req.query.code;
    if (req.method === "GET" && typeof linkCode === "string") {
      const target = withoutCode(req.originalUrl);
      if (guesses.blocked(req)) return void showGate(res, 429, target, ACCESS_TOO_MANY);
      if (sameSecret(linkCode.trim(), code)) {
        grant(req, res);
        return void res.redirect(303, target);
      }
      guesses.failed(req);
      return void showGate(res, 401, target, ACCESS_WRONG);
    }

    // A browser opening a page gets the code screen; the app's own API calls get JSON and reload into it.
    if (req.method === "GET" && req.accepts(["json", "html"]) === "html") return void showGate(res, 401, safeNext(req.originalUrl), null);
    res.status(401).set("Cache-Control", "no-store").json({ error: "Enter the team access code first.", accessRequired: true });
  });

  return router;
}
