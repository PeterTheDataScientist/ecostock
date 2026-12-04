/**
 * HTTP layer. Thin by design: validate the request, call the domain or the
 * repository, return JSON. Dependencies (database, CAIMEx client, clock) are
 * passed in, so tests can build the app with an in-memory database and a fake
 * CAIMEx (dependency injection).
 */
import fs from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";
import { CATALOG_BY_ID, SUPPLIERS } from "../shared/catalog";
import { assessFinancing } from "../shared/financing";
import { compareRequest, confirmSalesRequest, financingRequest, orderRequest, parseSalesRequest } from "../shared/schemas";
import { compareSuppliers } from "../shared/suppliers";
import { explainFinancing, parseSales, type DraftLine } from "./ai";
import type { LlmClient } from "./caimex";
import { systemClock, type Clock } from "./clock";
import type { DbHandle } from "./db/client";
import { resetAndSeed } from "./db/seed";
import { AppError } from "./errors";
import { PROMPT_VERSION } from "./prompts";
import * as repo from "./repo";

export interface AppDeps {
  dbHandle: DbHandle;
  llm: LlmClient;
  clock?: Clock;
  staticDir?: string;
}

export function createApp({ dbHandle, llm, clock = systemClock, staticDir }: AppDeps) {
  const db = dbHandle.db;
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "50kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      database: dbHandle.kind,
      caimex: { configured: llm.configured, model: llm.model },
      promptVersion: PROMPT_VERSION,
    });
  });

  app.get("/api/products", async (_req, res) => {
    res.json(await repo.listProducts(db));
  });

  // 1. Business dashboard
  app.get("/api/dashboard", async (_req, res) => {
    res.json(await repo.dashboard(db, clock()));
  });

  // 2. AI sales recording: parse only. Nothing is saved until the trader confirms.
  app.post("/api/sales/parse", async (req, res) => {
    const { text } = parseSalesRequest.parse(req.body);
    const draft = await parseSales(text, llm);
    const products = new Map((await repo.listProducts(db)).map((p) => [p.id, p]));
    const lines: DraftLine[] = draft.items.map((item) => {
      const p = products.get(item.productId)!;
      return {
        productId: p.id,
        name: p.name,
        unit: p.unit,
        quantity: item.quantity,
        unitPriceCents: p.priceCents,
        lineTotalCents: p.priceCents * item.quantity,
        stockQty: p.stockQty,
        stockAfter: p.stockQty - item.quantity,
        enoughStock: p.stockQty >= item.quantity,
      };
    });
    res.json({
      text,
      source: draft.source,
      lines,
      totalCents: lines.reduce((a, l) => a + l.lineTotalCents, 0),
      unmatched: draft.unmatched,
      warnings: draft.warnings,
      moderation: draft.moderation,
    });
  });

  // 3. Inventory: confirming a sale reduces stock in the same transaction.
  app.post("/api/sales/confirm", async (req, res) => {
    const body = confirmSalesRequest.parse(req.body);
    const result = await repo.confirmSales(db, body, clock());
    res.status(result.duplicate ? 200 : 201).json(result);
  });

  app.get("/api/sales", async (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20) || 20));
    res.json(await repo.recentSales(db, limit));
  });

  // 4. Stock prediction
  app.get("/api/forecast", async (_req, res) => {
    res.json(await repo.forecastAll(db, clock()));
  });

  // 5. Supplier comparison. Without a body it prices the recommended reorder.
  app.get("/api/suppliers", (_req, res) => {
    res.json(SUPPLIERS);
  });

  app.get("/api/suppliers/recommended", async (_req, res) => {
    const forecasts = await repo.forecastAll(db, clock());
    const basket = forecasts
      .filter((f) => f.recommendedOrderQty > 0)
      .map((f) => ({ productId: f.productId, quantity: f.recommendedOrderQty }));
    res.json({ basket, comparison: basket.length ? compareSuppliers(SUPPLIERS, basket) : null });
  });

  app.post("/api/suppliers/compare", (req, res) => {
    const { items } = compareRequest.parse(req.body);
    const unknown = items.filter((i) => !CATALOG_BY_ID.has(i.productId)).map((i) => i.productId);
    if (unknown.length) throw new AppError(400, `Unknown products: ${unknown.join(", ")}`);
    res.json(compareSuppliers(SUPPLIERS, items));
  });

  app.get("/api/orders", async (_req, res) => {
    res.json(await repo.listOrders(db));
  });

  app.post("/api/orders", async (req, res) => {
    const body = orderRequest.parse(req.body);
    res.status(201).json(await repo.placeOrder(db, body.supplierId, body.items, body.financingId));
  });

  app.post("/api/orders/:id/receive", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw new AppError(400, "Invalid order id");
    res.json(await repo.receiveOrder(db, id, clock()));
  });

  // 6. Simulated stock financing
  app.get("/api/financing/profile", async (_req, res) => {
    const daily = await repo.receiptsSeries(db, clock(), 84);
    const weeks = Array.from({ length: 12 }, (_, w) => daily.slice(w * 7, w * 7 + 7).reduce((a, b) => a + b, 0));
    res.json({ simulated: true, weeklyReceiptsCents: weeks, days: daily.length });
  });

  app.post("/api/financing/simulate", async (req, res) => {
    const body = financingRequest.parse(req.body);
    // Receipts are only read after the trader has given consent.
    const daily = body.consent ? await repo.receiptsSeries(db, clock(), 84) : [];
    const result = assessFinancing({
      dailyReceiptsCents: daily,
      orderTotalCents: body.orderTotalCents,
      ownContributionCents: body.ownContributionCents,
      consent: body.consent,
    });
    const explanation = await explainFinancing(result, body.language, llm);
    const saved = await repo.saveFinancing(db, {
      orderTotalCents: body.orderTotalCents,
      ownContributionCents: body.ownContributionCents,
      requestedCents: result.requestedCents,
      approvedCents: result.approvedCents,
      decision: result.decision,
      score: result.score,
      consent: body.consent,
      result: { ...result, explanation },
    });
    res.json({ id: saved.id, ...result, explanation });
  });

  app.post("/api/demo/reset", async (_req, res) => {
    await resetAndSeed(db, clock());
    res.json({ ok: true });
  });

  app.use("/api", (_req, _res, next) => next(new AppError(404, "Not found")));

  // Serve the built React app in production, with a fallback to index.html for client routes.
  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.use((req, res, next) => {
      if (req.method !== "GET") return next();
      res.sendFile(path.join(staticDir, "index.html"));
    });
  }

  // One error handler: user-safe messages out, details to the server log only.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: "Please check the details you entered.", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
      return;
    }
    if (err instanceof AppError) {
      res.status(err.status).json({ error: err.message, details: err.details });
      return;
    }
    if (err instanceof SyntaxError && "body" in (err as object)) {
      res.status(400).json({ error: "Request body is not valid JSON." });
      return;
    }
    console.error(JSON.stringify({ event: "unhandled_error", message: (err as Error)?.message, stack: (err as Error)?.stack }));
    res.status(500).json({ error: "Something went wrong on our side. Please try again." });
  });

  return app;
}
