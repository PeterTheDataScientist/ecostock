import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACCESS_COOKIE, ACCESS_TOO_MANY, ACCESS_WRONG } from "../server/access";
import { createApp } from "../server/app";
import { createDb, type DbHandle } from "../server/db/client";
import { resetAndSeed } from "../server/db/seed";
import { FakeLlm, FIXED_NOW, signedIn, TEST_AUTH } from "./helpers";

const CODE = "kanjiva-2026";
let dbHandle: DbHandle;
let staticDir: string;
const llm = new FakeLlm();

beforeAll(async () => {
  dbHandle = await createDb({ dataDir: "memory://" });
  await resetAndSeed(dbHandle.db, FIXED_NOW);
  staticDir = mkdtempSync(path.join(tmpdir(), "ecostock-static-"));
  writeFileSync(path.join(staticDir, "index.html"), "<!doctype html><title>EcoStock</title><div id=root>EcoStock app</div>");
});
afterAll(async () => {
  await dbHandle.close();
});

const bareApp = (extra: Partial<Parameters<typeof createApp>[0]> = {}) =>
  createApp({ dbHandle, llm, clock: () => FIXED_NOW, staticDir, aiRateLimit: { capacity: 1000, refillPerMinute: 1000 }, auth: TEST_AUTH, ...extra });
// Signed in to the demo shop, so these tests are only about the team access code.
const build = (extra: Partial<Parameters<typeof createApp>[0]> = {}) => signedIn(bareApp(extra));
const page = (app: ReturnType<typeof build>, url: string) => request(app).get(url).set("Accept", "text/html,application/xhtml+xml");
const cookieFrom = (res: request.Response) => ([] as string[]).concat(res.headers["set-cookie"] ?? []).find((c) => c.startsWith(`${ACCESS_COOKIE}=`));

describe("site fully open when DEMO_ACCESS_CODE is not set", () => {
  it("serves pages and the API with no code", async () => {
    const app = build();
    expect((await page(app, "/").expect(200)).text).toContain("EcoStock app");
    await request(app).get("/api/dashboard").expect(200);
    expect((await request(app).get("/api/health").expect(200)).body.demo).toMatchObject({ accessCodeRequired: false });
  });
});

describe("temporary team access code (DEMO_ACCESS_CODE)", () => {
  it("keeps /api/health open for the keep-warm job and Render's health check", async () => {
    const app = build({ accessCode: CODE });
    expect((await request(app).get("/api/health").expect(200)).body.demo).toMatchObject({ accessCodeRequired: true });
    await request(app).head("/api/health").expect(200);
  });

  it("shows the code screen for pages, and 401 JSON for the app's API calls", async () => {
    const app = build({ accessCode: CODE });
    const gate = await page(app, "/").expect(401);
    expect(gate.text).toContain("Enter team access code");
    expect(gate.text).not.toContain(CODE);
    expect(gate.headers["cache-control"]).toBe("no-store");
    expect((await page(app, "/api/dashboard").expect(401)).text).toContain("Enter team access code");
    const api = await request(app).get("/api/dashboard").expect(401);
    expect(api.body).toEqual({ error: "Enter the team access code first.", accessRequired: true });
    await request(app).post("/api/records/parse").send({ text: "chingwa 1" }).expect(401);
    await request(app).get("/assets/index.js").expect(401);
  });

  it("refuses a wrong code with a friendly message and no hint", async () => {
    const app = build({ accessCode: CODE });
    const res = await request(app).post("/access").type("form").send({ code: "kanjiva-2025", next: "/" }).expect(401);
    expect(res.text).toContain(ACCESS_WRONG);
    expect(res.text).not.toContain(CODE);
    expect(res.text).not.toMatch(/characters|digits|close|almost/i);
    expect(cookieFrom(res)).toBeUndefined();
  });

  it("sets an httpOnly, SameSite=Lax cookie for 30 days that holds no code, and opens the site", async () => {
    const app = build({ accessCode: CODE });
    const res = await request(app).post("/access").type("form").send({ code: ` ${CODE} `, next: "/#ignored" }).expect(303);
    expect(res.headers.location).toBe("/#ignored");
    const cookie = cookieFrom(res)!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Max-Age=2592000/);
    expect(cookie).toMatch(/Path=\//);
    expect(cookie).not.toContain(CODE);
    const pass = cookie.split(";")[0]!;
    expect((await page(app, "/").set("Cookie", pass).expect(200)).text).toContain("EcoStock app");
    await request(app).get("/api/dashboard").set("Cookie", pass).expect(200);
  });

  it("marks the cookie Secure when the site is reached over HTTPS", async () => {
    const res = await request(build({ accessCode: CODE })).post("/access").set("X-Forwarded-Proto", "https").type("form").send({ code: CODE }).expect(303);
    expect(cookieFrom(res)).toMatch(/Secure/);
  });

  it("opens from one shared link with ?code=, and drops the code from the address", async () => {
    const app = build({ accessCode: CODE });
    const res = await page(app, `/?code=${CODE}`).expect(303);
    expect(res.headers.location).toBe("/");
    expect(cookieFrom(res)).toBeDefined();
    const deep = await request(app).get(`/api/dashboard?code=${CODE}&x=1`).expect(303);
    expect(deep.headers.location).toBe("/api/dashboard?x=1");
    const wrong = await page(app, "/?code=nope").expect(401);
    expect(wrong.text).toContain(ACCESS_WRONG);
  });

  it("rejects a forged cookie, and a cookie made for a different code", async () => {
    const app = build({ accessCode: CODE });
    await request(app).get("/api/dashboard").set("Cookie", `${ACCESS_COOKIE}=${CODE}`).expect(401);
    const other = await request(build({ accessCode: "another-code" })).post("/access").type("form").send({ code: "another-code" }).expect(303);
    await request(app).get("/api/dashboard").set("Cookie", cookieFrom(other)!.split(";")[0]!).expect(401);
  });

  it("only ever sends people back to a page on this site", async () => {
    const app = build({ accessCode: CODE });
    for (const next of ["//evil.example/x", "https://evil.example", "/\\evil.example"]) {
      expect((await request(app).post("/access").type("form").send({ code: CODE, next }).expect(303)).headers.location).toBe("/");
    }
    const gate = await request(app).post("/access").type("form").send({ code: "x", next: '/"><script>alert(1)</script>' }).expect(401);
    expect(gate.text).not.toContain("<script>alert(1)</script>");
  });

  it("stops a device after five wrong codes, without affecting other devices", async () => {
    const app = build({ accessCode: CODE });
    for (let i = 0; i < 5; i++) await request(app).post("/access").type("form").send({ code: `guess-${i}` }).expect(401);
    expect((await request(app).post("/access").type("form").send({ code: CODE }).expect(429)).text).toContain(ACCESS_TOO_MANY);
    await request(app).post("/access").set("X-Forwarded-For", "41.7.7.7").type("form").send({ code: CODE }).expect(303);
  });

  it("works together with the team reset code", async () => {
    const app = build({ accessCode: CODE, resetCode: "reset-99" });
    const pass = cookieFrom(await request(app).post("/access").type("form").send({ code: CODE }).expect(303))!.split(";")[0]!;
    await request(app).post("/api/demo/reset").set("x-reset-code", "reset-99").expect(401);
    await request(app).post("/api/demo/reset").set("Cookie", pass).expect(403);
    await request(app).post("/api/demo/reset").set("Cookie", pass).set("x-reset-code", "reset-99").expect(200);
  });
});
