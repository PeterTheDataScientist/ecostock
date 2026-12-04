import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FakeLlm, makeTestApp } from "./helpers";

let ctx: Awaited<ReturnType<typeof makeTestApp>>;
let llm: FakeLlm;

beforeAll(async () => {
  llm = new FakeLlm();
  ctx = await makeTestApp(llm);
});
afterAll(async () => {
  await ctx.dbHandle.close();
});
beforeEach(async () => {
  llm.fail = false;
  llm.flagged = false;
  llm.configured = true;
  llm.calls = [];
  await request(ctx.app).post("/api/demo/reset").expect(200);
});

const stockOf = async (id: string) => {
  const res = await request(ctx.app).get("/api/products").expect(200);
  return (res.body as { id: string; stockQty: number }[]).find((p) => p.id === id)!.stockQty;
};

describe("health and dashboard", () => {
  it("reports database and CAIMEx status without exposing the key", async () => {
    const res = await request(ctx.app).get("/api/health").expect(200);
    expect(res.body).toMatchObject({ ok: true, database: "pglite", caimex: { configured: true } });
    expect(JSON.stringify(res.body)).not.toMatch(/key/i);
  });

  it("shows sales, stock and low-stock alerts", async () => {
    const res = await request(ctx.app).get("/api/dashboard").expect(200);
    expect(res.body.today).toBe("2026-12-04");
    expect(res.body.last7Days).toHaveLength(7);
    expect(res.body.weekRevenueCents).toBeGreaterThan(0);
    expect(res.body.stock).toHaveLength(7);
    const alertIds = res.body.alerts.map((a: { productId: string }) => a.productId);
    expect(alertIds).toContain("cooking-oil-2l");
    expect(alertIds).toContain("mealie-meal-10kg");
  });
});

describe("AI sales recording", () => {
  it("uses CAIMEx output and prices each line from the database", async () => {
    llm.reply = { items: [{ productId: "cooking-oil-2l", quantity: 5 }, { productId: "bread-loaf", quantity: 10 }], unmatched: [] };
    const res = await request(ctx.app).post("/api/sales/parse").send({ text: "Ndatengesa mafuta mashanu, bread gumi" }).expect(200);
    expect(res.body.source).toBe("caimex");
    expect(res.body.lines).toHaveLength(2);
    expect(res.body.totalCents).toBe(5 * 450 + 10 * 120);
    expect(res.body.moderation).toBe("passed");
    // The statement is sent as quoted data, and the catalogue ids are in the system prompt.
    expect(llm.calls[0]!.user).toContain('"""Ndatengesa mafuta mashanu, bread gumi"""');
    expect(llm.calls[0]!.system).toContain("cooking-oil-2l");
  });

  it("never lets a hallucinated product through", async () => {
    llm.reply = { items: [{ productId: "tomatoes", quantity: 4 }, { productId: "sugar-2kg", quantity: 1 }], unmatched: [] };
    const res = await request(ctx.app).post("/api/sales/parse").send({ text: "sold tomatoes and sugar" }).expect(200);
    expect(res.body.lines.map((l: { productId: string }) => l.productId)).toEqual(["sugar-2kg"]);
    expect(res.body.unmatched).toContain("tomatoes");
  });

  it("rejects malformed CAIMEx output and falls back to the offline parser", async () => {
    llm.reply = { items: [{ productId: "sugar-2kg", quantity: -3 }] };
    const res = await request(ctx.app).post("/api/sales/parse").send({ text: "shuga 2" }).expect(200);
    expect(res.body.source).toBe("fallback");
    expect(res.body.lines[0]).toMatchObject({ productId: "sugar-2kg", quantity: 2 });
  });

  it("falls back to the offline parser when CAIMEx is down", async () => {
    llm.fail = true;
    const res = await request(ctx.app).post("/api/sales/parse").send({ text: "Ndatengesa mafuta mashanu, bread gumi" }).expect(200);
    expect(res.body.source).toBe("fallback");
    expect(res.body.warnings[0]).toMatch(/offline parser/);
    expect(res.body.lines).toHaveLength(2);
  });

  it("works with no CAIMEx key at all", async () => {
    llm.configured = false;
    const res = await request(ctx.app).post("/api/sales/parse").send({ text: "chingwa zvitatu" }).expect(200);
    expect(res.body.source).toBe("fallback");
    expect(res.body.moderation).toBe("not_configured");
    expect(llm.calls).toHaveLength(0);
  });

  it("blocks messages flagged by moderation before they reach the model", async () => {
    llm.flagged = true;
    const res = await request(ctx.app).post("/api/sales/parse").send({ text: "something abusive" }).expect(422);
    expect(res.body.error).toMatch(/safety filter/);
    expect(llm.calls).toHaveLength(0);
  });

  it("validates input", async () => {
    await request(ctx.app).post("/api/sales/parse").send({ text: "" }).expect(400);
    await request(ctx.app).post("/api/sales/parse").send({ text: "x".repeat(501) }).expect(400);
    await request(ctx.app).post("/api/sales/parse").set("content-type", "application/json").send("{bad json").expect(400);
  });
});

describe("inventory updates on confirmed sales", () => {
  it("reduces stock and records the sale", async () => {
    const before = await stockOf("bread-loaf");
    const batchId = randomUUID();
    const res = await request(ctx.app)
      .post("/api/sales/confirm")
      .send({ batchId, rawText: "bread 3", source: "caimex", items: [{ productId: "bread-loaf", quantity: 3 }] })
      .expect(201);
    expect(res.body.lines[0].stockAfter).toBe(before - 3);
    expect(await stockOf("bread-loaf")).toBe(before - 3);
    const dash = await request(ctx.app).get("/api/dashboard").expect(200);
    expect(dash.body.todayRevenueCents).toBe(3 * 120);
  });

  it("is idempotent: confirming the same batch twice sells once", async () => {
    const before = await stockOf("sugar-2kg");
    const body = { batchId: randomUUID(), rawText: "shuga 2", source: "fallback", items: [{ productId: "sugar-2kg", quantity: 2 }] };
    await request(ctx.app).post("/api/sales/confirm").send(body).expect(201);
    const again = await request(ctx.app).post("/api/sales/confirm").send(body).expect(200);
    expect(again.body.duplicate).toBe(true);
    expect(await stockOf("sugar-2kg")).toBe(before - 2);
  });

  it("refuses to sell more than is in stock and changes nothing", async () => {
    const oil = await stockOf("cooking-oil-2l");
    const bread = await stockOf("bread-loaf");
    const res = await request(ctx.app)
      .post("/api/sales/confirm")
      .send({
        batchId: randomUUID(),
        rawText: "",
        source: "manual",
        items: [{ productId: "bread-loaf", quantity: 1 }, { productId: "cooking-oil-2l", quantity: oil + 1 }],
      })
      .expect(409);
    expect(res.body.error).toMatch(/Only/);
    expect(await stockOf("cooking-oil-2l")).toBe(oil);
    expect(await stockOf("bread-loaf")).toBe(bread);
  });

  it("merges duplicate lines before checking stock", async () => {
    const before = await stockOf("salt-1kg");
    await request(ctx.app)
      .post("/api/sales/confirm")
      .send({ batchId: randomUUID(), rawText: "", source: "manual", items: [{ productId: "salt-1kg", quantity: 1 }, { productId: "salt-1kg", quantity: 2 }] })
      .expect(201);
    expect(await stockOf("salt-1kg")).toBe(before - 3);
  });

  it("rejects bad confirm requests", async () => {
    await request(ctx.app).post("/api/sales/confirm").send({ batchId: "not-a-uuid", source: "manual", items: [] }).expect(400);
    await request(ctx.app)
      .post("/api/sales/confirm")
      .send({ batchId: randomUUID(), source: "manual", items: [{ productId: "unicorn", quantity: 1 }] })
      .expect(409);
  });
});

describe("stock prediction and supplier comparison", () => {
  it("forecasts every product with days remaining and a reorder suggestion", async () => {
    const res = await request(ctx.app).get("/api/forecast").expect(200);
    const oil = res.body.find((f: { productId: string }) => f.productId === "cooking-oil-2l");
    expect(oil.status).toBe("reorder_now");
    expect(oil.daysRemaining).toBeGreaterThan(0);
    expect(oil.recommendedOrderQty % oil.packSize).toBe(0);
    expect(oil.explanation).toMatch(/Order/);
  });

  it("prices the recommended reorder at three suppliers", async () => {
    const res = await request(ctx.app).get("/api/suppliers/recommended").expect(200);
    expect(res.body.basket.length).toBeGreaterThan(0);
    expect(res.body.comparison.quotes).toHaveLength(3);
    expect(res.body.comparison.bestSupplierId).toBeTruthy();
  });

  it("rejects unknown products in a comparison", async () => {
    await request(ctx.app).post("/api/suppliers/compare").send({ items: [{ productId: "unicorn", quantity: 1 }] }).expect(400);
  });

  it("places an order and adds stock once when it is received", async () => {
    const before = await stockOf("cooking-oil-2l");
    const order = await request(ctx.app)
      .post("/api/orders")
      .send({ supplierId: "supplier-b", items: [{ productId: "cooking-oil-2l", quantity: 12 }] })
      .expect(201);
    expect(order.body.totalCents).toBe(12 * 345 + 300);
    await request(ctx.app).post(`/api/orders/${order.body.id}/receive`).expect(200);
    const again = await request(ctx.app).post(`/api/orders/${order.body.id}/receive`).expect(200);
    expect(again.body.alreadyReceived).toBe(true);
    expect(await stockOf("cooking-oil-2l")).toBe(before + 12);
  });

  it("will not order from a supplier that lacks an item", async () => {
    await request(ctx.app)
      .post("/api/orders")
      .send({ supplierId: "supplier-c", items: [{ productId: "bread-loaf", quantity: 10 }] })
      .expect(422);
  });
});

describe("simulated stock financing", () => {
  it("does nothing without consent", async () => {
    const res = await request(ctx.app)
      .post("/api/financing/simulate")
      .send({ orderTotalCents: 30000, ownContributionCents: 10000, consent: false })
      .expect(200);
    expect(res.body.decision).toBe("needs_consent");
    expect(res.body.simulated).toBe(true);
    expect(llm.calls).toHaveLength(0);
  });

  it("assesses the $100 + $200 demo case and explains it via CAIMEx", async () => {
    llm.reply = { explanation: "This is a simulation. A partner bank could approve $200.00 for your stock." };
    const res = await request(ctx.app)
      .post("/api/financing/simulate")
      .send({ orderTotalCents: 30000, ownContributionCents: 10000, consent: true, language: "en" })
      .expect(200);
    expect(res.body.requestedCents).toBe(20000);
    expect(res.body.decision).toBe("approved");
    expect(res.body.lenderName).toMatch(/fictional/i);
    expect(res.body.explanation.source).toBe("caimex");
    expect(res.body.terms.estimatedDaysToRepay).toBeLessThanOrEqual(res.body.terms.termDays);
  });

  it("discards a CAIMEx explanation that invents an amount", async () => {
    llm.reply = { explanation: "Great news, you are approved for $5000!" };
    const res = await request(ctx.app)
      .post("/api/financing/simulate")
      .send({ orderTotalCents: 30000, ownContributionCents: 10000, consent: true, language: "en" })
      .expect(200);
    expect(res.body.explanation.source).toBe("template");
    expect(res.body.explanation.text).not.toMatch(/5000/);
  });

  it("explains in Shona when asked", async () => {
    llm.fail = true;
    const res = await request(ctx.app)
      .post("/api/financing/simulate")
      .send({ orderTotalCents: 30000, ownContributionCents: 10000, consent: true, language: "sn" })
      .expect(200);
    expect(res.body.explanation.text).toMatch(/simulation/);
    expect(res.body.explanation.text).toMatch(/Bhangi|bhangi/);
  });

  it("returns 12 weeks of sample EcoCash receipts", async () => {
    const res = await request(ctx.app).get("/api/financing/profile").expect(200);
    expect(res.body.weeklyReceiptsCents).toHaveLength(12);
    expect(res.body.simulated).toBe(true);
  });
});

describe("routing", () => {
  it("returns JSON 404 for unknown API routes", async () => {
    const res = await request(ctx.app).get("/api/nope").expect(404);
    expect(res.body.error).toBe("Not found");
  });
});
