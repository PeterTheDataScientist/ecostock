import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import {
  DEMO_ACCOUNT,
  hashPin,
  normalisePhone,
  readSession,
  SESSION_COOKIE,
  SESSION_HOURS,
  sessionSecretFromEnv,
  signSession,
  SIGN_IN_REQUIRED,
  TOO_MANY_PINS,
  verifyPin,
  WRONG_PIN,
} from "../server/auth";
import { ACCESS_COOKIE } from "../server/access";
import { createDb, type DbHandle } from "../server/db/client";
import { resetAndSeed } from "../server/db/seed";
import { FakeLlm, FIXED_NOW, sessionCookie, TEST_AUTH } from "./helpers";

let dbHandle: DbHandle;
const llm = new FakeLlm();

beforeAll(async () => {
  dbHandle = await createDb({ dataDir: "memory://" });
  await resetAndSeed(dbHandle.db, FIXED_NOW);
});
afterAll(async () => {
  await dbHandle.close();
});

/** The bare app: nothing is signed in unless the test signs in. */
const build = (extra: Partial<Parameters<typeof createApp>[0]> = {}) =>
  createApp({ dbHandle, llm, clock: () => FIXED_NOW, aiRateLimit: { capacity: 1000, refillPerMinute: 1000 }, auth: TEST_AUTH, ...extra });
const login = (app: ReturnType<typeof build>, phone: string = DEMO_ACCOUNT.phone, pin: string = DEMO_ACCOUNT.pin, ip = "41.1.1.1") =>
  request(app).post("/api/auth/login").set("x-forwarded-for", ip).send({ phone, pin });
const setCookies = (res: request.Response) => ([] as string[]).concat(res.headers["set-cookie"] ?? []);
const sessionFrom = (res: request.Response) => setCookies(res).find((c) => c.startsWith(`${SESSION_COOKIE}=`));
const cookiePair = (setCookie: string) => setCookie.split(";")[0]!;

describe("signing in to the demo shop", () => {
  it("signs in with the demo number and PIN and sets a signed 12-hour session cookie", async () => {
    const app = build();
    const res = await login(app).expect(200);
    expect(res.body).toEqual({ signedIn: true, account: { id: "demo-shop", name: "Mai Tendai", shop: "Mai Tendai's Tuckshop (sample)", phone: "0771 234 567" } });
    expect(res.headers["cache-control"]).toBe("no-store");
    const cookie = sessionFrom(res)!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).toMatch(new RegExp(`Max-Age=${SESSION_HOURS * 3600}`));
    expect(cookie).not.toMatch(/Secure/i);
    // The cookie never holds the PIN, only a signed session.
    expect(cookie).not.toContain(DEMO_ACCOUNT.pin);
    const me = await request(app).get("/api/auth/me").set("Cookie", cookiePair(cookie)).expect(200);
    expect(me.body.account.name).toBe("Mai Tendai");
    await request(app).get("/api/dashboard").set("Cookie", cookiePair(cookie)).expect(200);
  });

  it("accepts the number in any usual Zimbabwe form", async () => {
    const app = build();
    for (const phone of ["0771234567", "771 234 567", "263771234567", "+263 77 123 4567", "00263771234567"]) await login(app, phone).expect(200);
    expect(normalisePhone("+263 77 123 4567")).toBe("263771234567");
    expect(normalisePhone("0771 234 567")).toBe("263771234567");
  });

  it("marks the cookie Secure in production", async () => {
    const res = await login(build({ auth: { ...TEST_AUTH, secureCookies: true } })).expect(200);
    expect(sessionFrom(res)).toMatch(/Secure/i);
  });

  it("refuses a wrong PIN or an unknown number with the same answer, and sets no cookie", async () => {
    const app = build();
    const wrong = await login(app, DEMO_ACCOUNT.phone, "1111").expect(401);
    expect(wrong.body.error).toBe(WRONG_PIN);
    expect(sessionFrom(wrong)).toBeUndefined();
    const unknown = await login(app, "0772 000 000", DEMO_ACCOUNT.pin).expect(401);
    expect(unknown.body.error).toBe(WRONG_PIN);
    expect((await login(app, DEMO_ACCOUNT.phone, "12").expect(400)).body.error).toBe("The PIN is 4 digits.");
    expect((await request(app).post("/api/auth/login").send({}).expect(400)).body.error).toBeTruthy();
  });

  it("limits wrong PINs per device: ten, then a short wait, never a long lock-out", async () => {
    let t = 1_000_000;
    const app = build({ auth: { ...TEST_AUTH, now: () => t } });
    for (let i = 0; i < 10; i++) await login(app, DEMO_ACCOUNT.phone, "0000").expect(401);
    // Even the right PIN waits now, from this device only.
    expect((await login(app).expect(429)).body.error).toBe(TOO_MANY_PINS);
    await login(app, DEMO_ACCOUNT.phone, DEMO_ACCOUNT.pin, "41.2.2.2").expect(200);
    // Ten seconds later the device can try again.
    t += 10_000;
    await login(app).expect(200);
  });

  it("keeps only a hash of the PIN, and checks it in constant time", async () => {
    const stored = hashPin("2468");
    expect(stored).toMatch(/^scrypt\$[\w-]+\$[\w-]+$/);
    expect(stored).not.toContain("2468");
    expect(hashPin("2468")).not.toBe(stored); // a fresh salt each time
    expect(await verifyPin("2468", stored)).toBe(true);
    expect(await verifyPin("2469", stored)).toBe(false);
    expect(await verifyPin("2468", "plain$text")).toBe(false);
  });
});

describe("every API route needs a session, except health and sign in", () => {
  it("answers 401 with signInRequired, so the app goes back to sign in", async () => {
    const app = build();
    for (const path of ["/api/dashboard", "/api/products", "/api/forecast", "/api/records", "/api/export", "/api/partner-view", "/api/nope"]) {
      const res = await request(app).get(path).expect(401);
      expect(res.body).toEqual({ error: SIGN_IN_REQUIRED, signInRequired: true });
      expect(res.headers["cache-control"]).toBe("no-store");
    }
    await request(app).post("/api/records/parse").send({ text: "chingwa 1" }).expect(401);
    await request(app).post("/api/demo/reset").expect(401);
    expect((await request(app).get("/api/auth/me").expect(200)).body).toEqual({ signedIn: false });
    // Open: the health check (keep-warm job and Render) and sign in itself.
    await request(app).get("/api/health").expect(200);
    await request(app).head("/api/health").expect(200);
  });

  it("refuses a forged, tampered or expired session", async () => {
    const app = build();
    const forged = `${SESSION_COOKIE}=${signSession("not-the-secret", DEMO_ACCOUNT.id, Date.now())}`;
    await request(app).get("/api/dashboard").set("Cookie", forged).expect(401);
    const good = signSession(TEST_AUTH.secret, DEMO_ACCOUNT.id, Date.now());
    const [payload, sig] = good.split(".");
    const otherPayload = Buffer.from(JSON.stringify({ sub: "someone-else", iat: 0, exp: Date.now() + 3_600_000 })).toString("base64url");
    await request(app).get("/api/dashboard").set("Cookie", `${SESSION_COOKIE}=${otherPayload}.${sig}`).expect(401);
    await request(app).get("/api/dashboard").set("Cookie", `${SESSION_COOKIE}=${payload}.${sig}`).expect(200);
    await request(app).get("/api/dashboard").set("Cookie", `${SESSION_COOKIE}=rubbish`).expect(401);
    const old = signSession(TEST_AUTH.secret, DEMO_ACCOUNT.id, Date.now() - (SESSION_HOURS * 3_600_000 + 1000));
    await request(app).get("/api/dashboard").set("Cookie", `${SESSION_COOKIE}=${old}`).expect(401);
    expect(readSession(TEST_AUTH.secret, old, Date.now())).toBeNull();
    expect(readSession(TEST_AUTH.secret, good, Date.now())).toMatchObject({ sub: "demo-shop" });
  });

  it("signs out: the cookie is cleared and the API answers 401 again", async () => {
    const app = build();
    const cookie = cookiePair(sessionFrom(await login(app).expect(200))!);
    await request(app).get("/api/dashboard").set("Cookie", cookie).expect(200);
    const out = await request(app).post("/api/auth/logout").set("Cookie", cookie).expect(200);
    expect(out.body).toEqual({ signedIn: false });
    const cleared = sessionFrom(out)!;
    expect(cleared).toMatch(new RegExp(`^${SESSION_COOKIE}=;`));
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
    // The browser drops the cookie, so its next calls carry none.
    await request(app).get("/api/dashboard").expect(401);
    expect((await request(app).get("/api/auth/me").expect(200)).body).toEqual({ signedIn: false });
  });
});

describe("the offline outbox keeps its records until the trader signs in again", () => {
  let app: ReturnType<typeof build>;
  beforeEach(async () => {
    app = build();
    await request(app).post("/api/demo/reset").set("Cookie", sessionCookie()).expect(200);
  });

  it("a batch sent without a session records nothing; after signing in the same batch records once", async () => {
    const batch = { batchId: randomUUID(), rawText: "sold 2 salt", source: "offline", entries: [{ type: "sale", productId: "salt-1kg", quantity: 2, paymentMethod: "cash" }] };
    const before = (await request(app).get("/api/export").set("Cookie", sessionCookie()).expect(200)).body.sales.length;
    await request(app).post("/api/records/confirm").send(batch).expect(401);
    expect((await request(app).get("/api/export").set("Cookie", sessionCookie()).expect(200)).body.sales.length).toBe(before);
    const cookie = cookiePair(sessionFrom(await login(app).expect(200))!);
    const sent = await request(app).post("/api/records/confirm").set("Cookie", cookie).send(batch).expect(201);
    expect(sent.body.duplicate).toBeFalsy();
    const again = await request(app).post("/api/records/confirm").set("Cookie", cookie).send(batch).expect(200);
    expect(again.body.duplicate).toBe(true);
    expect((await request(app).get("/api/export").set("Cookie", cookie).expect(200)).body.sales.length).toBe(before + 1);
  });
});

describe("team codes keep working with sign in", () => {
  it("asks for the team access code first, then for sign in", async () => {
    const app = build({ accessCode: "kanjiva-2026" });
    expect((await request(app).get("/api/dashboard").expect(401)).body.accessRequired).toBe(true);
    expect((await login(app).expect(401)).body.accessRequired).toBe(true);
    const pass = setCookies(await request(app).get("/?code=kanjiva-2026").expect(303)).find((c) => c.startsWith(`${ACCESS_COOKIE}=`))!;
    const access = cookiePair(pass);
    expect((await request(app).get("/api/dashboard").set("Cookie", access).expect(401)).body.signInRequired).toBe(true);
    const session = cookiePair(sessionFrom(await request(app).post("/api/auth/login").set("Cookie", access).send({ phone: DEMO_ACCOUNT.phone, pin: DEMO_ACCOUNT.pin }).expect(200))!);
    await request(app).get("/api/dashboard").set("Cookie", `${access}; ${session}`).expect(200);
  });

  it("still asks for the team reset code when signed in", async () => {
    const app = build({ resetCode: "tonkar-4821" });
    await request(app).post("/api/demo/reset").set("Cookie", sessionCookie()).expect(403);
    await request(app).post("/api/demo/reset").set("Cookie", sessionCookie()).set("x-reset-code", "tonkar-4821").expect(200);
  });
});

describe("the session secret", () => {
  it("comes from SESSION_SECRET, or is random for this run with a warning", () => {
    const logs: string[] = [];
    expect(sessionSecretFromEnv({ SESSION_SECRET: " from-env " }, (l) => logs.push(l))).toBe("from-env");
    expect(logs).toHaveLength(0);
    const a = sessionSecretFromEnv({}, (l) => logs.push(l));
    const b = sessionSecretFromEnv({}, (l) => logs.push(l));
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(40);
    expect(logs[0]).toMatch(/session_secret_generated/);
    expect(logs.join(" ")).not.toContain(a);
  });
});
