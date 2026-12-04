/**
 * The browser's offline outbox (client/src/offline.ts) when the session ends:
 * records are kept on the phone, and sent once the trader signs in again.
 * Runs the real client code against a stand-in browser (storage, events,
 * fetch) and a stand-in server that answers 401 until signed in.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const store = new Map<string, string>();
const signedOutEvents: string[] = [];
let signedIn = false;
let online = true;
const received: string[] = [];

beforeAll(() => {
  const win = new EventTarget() as EventTarget & { location: { reload: () => void } };
  win.location = { reload: () => undefined };
  win.addEventListener("ecostock-signed-out", () => signedOutEvents.push("signed-out"));
  vi.stubGlobal("window", win);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.stubGlobal("navigator", { get onLine() { return online; } });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (!online) throw new TypeError("Failed to fetch");
    if (url === "/api/records/confirm") {
      if (!signedIn) return new Response(JSON.stringify({ error: "Please sign in to the demo shop first.", signInRequired: true }), { status: 401 });
      const body = JSON.parse(String(init?.body)) as { batchId: string };
      const duplicate = received.includes(body.batchId);
      if (!duplicate) received.push(body.batchId);
      return new Response(JSON.stringify({ batchId: body.batchId, duplicate, counts: { sales: 1, purchases: 0, expenses: 0, adjustments: 0 }, stock: [] }), { status: duplicate ? 200 : 201 });
    }
    return new Response("{}", { status: 404 });
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
});
beforeEach(() => {
  store.clear();
  signedOutEvents.length = 0;
  received.length = 0;
  signedIn = false;
  online = true;
});

const batch = () => ({ batchId: randomUUID(), rawText: "sold 2 salt", source: "offline", entries: [{ type: "sale" as const, productId: "salt-1kg", quantity: 2, paymentMethod: "cash" as const }] });

describe("offline outbox and sign in", () => {
  it("keeps queued records when the session has ended, and sends them after signing in again", async () => {
    const { queued, failed, saveRecords, syncOutbox } = await import("../client/src/offline");
    // Recorded with no connection: queued on the phone.
    online = false;
    const a = batch();
    expect(await saveRecords(a)).toEqual({ status: "queued", reason: "offline" });
    online = true;
    // Back online, but the 12 hours have passed: nothing is lost or parked as rejected.
    expect(await syncOutbox()).toEqual({ sent: 0, failed: 0, signedOut: true });
    expect(queued().map((b) => b.batchId)).toEqual([a.batchId]);
    expect(failed()).toEqual([]);
    expect(signedOutEvents).toContain("signed-out");
    // Signed in again: the same batch goes, once.
    signedIn = true;
    expect(await syncOutbox()).toEqual({ sent: 1, failed: 0 });
    expect(queued()).toEqual([]);
    expect(received).toEqual([a.batchId]);
    expect(await syncOutbox()).toEqual({ sent: 0, failed: 0 });
  });

  it("queues a record saved while signed out instead of losing it", async () => {
    const { queued, saveRecords, syncOutbox } = await import("../client/src/offline");
    const b = batch();
    expect(await saveRecords(b)).toEqual({ status: "queued", reason: "signed-out" });
    expect(queued().map((x) => x.batchId)).toEqual([b.batchId]);
    expect(received).toEqual([]);
    signedIn = true;
    expect((await syncOutbox()).sent).toBe(1);
    expect(received).toEqual([b.batchId]);
  });

  it("keeps the order: a 401 stops the sync, so later records wait too", async () => {
    const { queued, saveRecords, syncOutbox } = await import("../client/src/offline");
    online = false;
    const first = batch();
    const second = batch();
    await saveRecords(first);
    await saveRecords(second);
    online = true;
    await syncOutbox();
    expect(queued().map((x) => x.batchId)).toEqual([first.batchId, second.batchId]);
    signedIn = true;
    expect((await syncOutbox()).sent).toBe(2);
    expect(received).toEqual([first.batchId, second.batchId]);
  });
});
