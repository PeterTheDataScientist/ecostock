/**
 * HTTP layer. Thin by design: validate the request with zod, call the domain
 * rules or the repository, return JSON. Dependencies (database, CAIMEx client,
 * clock) are passed in, so tests can build the app with an in-memory database
 * and a fake CAIMEx (dependency injection).
 */
import fs from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { z, ZodError } from "zod";
import { planWithinBudget } from "../shared/budget";
import { CATALOG_BY_ID, SUPPLIERS, SUPPLIERS_BY_ID } from "../shared/catalog";
import { assessApplication, POLICY, simulateLenderResponse, type Application, type LenderResponse } from "../shared/financing";
import { GLOSSARY, LESSONS } from "../shared/lessons";
import type { RecordEntry } from "../shared/records";
import {
  budgetRequest,
  compareRequest,
  confirmRecordsRequest,
  consentRequest,
  explainRequest,
  financingExplainRequest,
  financingRequest,
  helpRequest,
  orderRequest,
  parseSalesRequest,
  receiveRequest,
  scanRequest,
  submitFinancingRequest,
  voiceRequest,
} from "../shared/schemas";
import { compareSuppliers } from "../shared/suppliers";
import { explainAdvice, explainTerm, parseRecords, scanReceipt, templateAdvice, transcribeVoice, type ParsedRecords } from "./ai";
import type { LlmClient } from "./caimex";
import { shopDate, systemClock, type Clock } from "./clock";
import type { DbHandle } from "./db/client";
import { resetAndSeed } from "./db/seed";
import { accessGate, sameSecret } from "./access";
import { AppError } from "./errors";
import { createAuth } from "./auth";
import { PROMPT_VERSION } from "./prompts";
import { failureLimit, rateLimit } from "./rateLimit";
import * as repo from "./repo";

export interface AppDeps {
  dbHandle: DbHandle;
  llm: LlmClient;
  clock?: Clock;
  staticDir?: string;
  /** AI calls allowed per visitor before waiting (token bucket). */
  aiRateLimit?: { capacity: number; refillPerMinute: number };
  /** DEMO_RESET_CODE: when set, only someone with this code can reset the public demo. */
  resetCode?: string;
  /** DEMO_ACCESS_CODE: when set, the whole site except GET /api/health needs the team access code. */
  accessCode?: string;
  /** Sign in: SESSION_SECRET signs the session cookie; secureCookies in production. */
  auth: { secret: string; secureCookies?: boolean; now?: () => number };
}

export const RESET_FORBIDDEN = "Only the EcoStock team can reset the demo.";


const positiveId = (raw: string | string[] | undefined) => {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new AppError(400, "Invalid id");
  return id;
};

export function createApp({ dbHandle, llm, clock = systemClock, staticDir, aiRateLimit = { capacity: 60, refillPerMinute: 20 }, resetCode, accessCode, auth }: AppDeps) {
  const db = dbHandle.db;
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1); // behind Render's proxy, so req.ip is the visitor
  // Temporary team access code for the whole site (pages, assets and API), when set.
  if (accessCode) app.use(accessGate(accessCode));
  // Small bodies everywhere, except voice notes and receipt photos.
  const small = express.json({ limit: "64kb" });
  const large = express.json({ limit: "6mb" });
  const LARGE = new Set(["/api/voice/transcribe", "/api/purchases/scan"]);
  app.use((req, res, next) => (LARGE.has(req.path) ? large(req, res, next) : small(req, res, next)));
  // Sign in (/api/auth/*), then a session for every other /api route except /api/health.
  const signIn = createAuth(auth);
  app.use(signIn.router);
  app.use(signIn.requireSession);
  const aiLimit = rateLimit(aiRateLimit);
  // Five wrong team codes per device, then one more try every two minutes.
  const resetGuesses = failureLimit({ capacity: 5, refillPerMinute: 0.5 });

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      database: dbHandle.kind,
      // voiceAvailable: null until the first voice note, false when the CAIMEx plan refuses speech to text.
      caimex: { configured: llm.configured, model: llm.model, voiceAvailable: llm.voiceAvailable },
      promptVersion: PROMPT_VERSION,
      demo: { resetNeedsCode: Boolean(resetCode), accessCodeRequired: Boolean(accessCode) },
    });
  });

  app.get("/api/products", async (_req, res) => {
    res.json(await repo.listProducts(db));
  });

  // 1. Business dashboard
  app.get("/api/dashboard", async (_req, res) => {
    res.json(await repo.dashboard(db, clock()));
  });

  // 2. Record the whole business by text, voice or receipt photo. Parsing never saves:
  //    the trader checks the lines and confirms (human in the loop).
  const draftResponse = async (text: string, draft: ParsedRecords) => {
    const products = new Map((await repo.listProducts(db)).map((p) => [p.id, p]));
    const projected = new Map<string, number>();
    const lines = draft.entries.map((e: RecordEntry) => {
      if (e.type === "expense") return { ...e, label: e.note || e.category, amountCents: e.amountCents };
      const p = products.get(e.productId)!;
      const before = projected.get(p.id) ?? p.stockQty;
      const delta = e.type === "sale" ? -e.quantity : e.type === "purchase" ? e.quantity : e.reason === "returned" ? e.quantity : -e.quantity;
      projected.set(p.id, before + delta);
      const amountCents =
        e.type === "sale" ? e.quantity * p.priceCents : e.type === "purchase" ? e.quantity * e.unitCostCents : e.reason === "returned" ? -e.quantity * p.priceCents : e.quantity * p.costCents;
      return { ...e, label: p.name, unit: p.unit, amountCents, stockQty: p.stockQty, stockAfter: before + delta, enoughStock: before + delta >= 0 };
    });
    const sum = (t: string) => lines.filter((l) => l.type === t).reduce((a, l) => a + l.amountCents, 0);
    return {
      text,
      source: draft.source,
      lines,
      totals: { salesCents: sum("sale"), purchasesCents: sum("purchase"), expensesCents: sum("expense") },
      unmatched: draft.unmatched,
      warnings: draft.warnings,
      moderation: draft.moderation,
      safety: draft.safety ?? null,
    };
  };

  app.post("/api/records/parse", aiLimit, async (req, res) => {
    const { text } = parseSalesRequest.parse(req.body);
    res.json(await draftResponse(text, await parseRecords(text, llm)));
  });

  app.post("/api/voice/transcribe", aiLimit, async (req, res) => {
    const { audioBase64, mimeType } = voiceRequest.parse(req.body);
    const transcript = await transcribeVoice(Buffer.from(audioBase64, "base64"), mimeType, llm);
    res.json({ transcript, draft: await draftResponse(transcript, await parseRecords(transcript, llm)) });
  });

  app.post("/api/purchases/scan", aiLimit, async (req, res) => {
    const { imageDataUrl } = scanRequest.parse(req.body);
    res.json(await draftResponse("Receipt photo", await scanReceipt(imageDataUrl, llm)));
  });

  // 3. Inventory auto-update: confirming records changes stock in one transaction.
  app.post("/api/records/confirm", async (req, res) => {
    const body = confirmRecordsRequest.parse(req.body);
    const result = await repo.confirmRecords(db, body, clock());
    res.status(result.duplicate ? 200 : 201).json(result);
  });

  app.get("/api/records", async (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30) || 30));
    res.json(await repo.recentActivity(db, limit));
  });

  app.post("/api/stock/count", async (req, res) => {
    const body = z.object({ productId: z.string().min(1), countedQty: z.number().int().min(0).max(100000) }).parse(req.body);
    res.json(await repo.countStock(db, body.productId, body.countedQty, clock()));
  });

  // 4. Stock prediction, with weekday patterns and the "why" behind each number.
  app.get("/api/forecast", async (_req, res) => {
    res.json(await repo.forecastAll(db, clock()));
  });

  // 5. Supplier comparison: total cost, delivery, availability, speed and track record.
  app.get("/api/suppliers", async (_req, res) => {
    const perf = await repo.deliveryHistory(db);
    res.json(SUPPLIERS.map((s) => ({ ...s, performance: perf.get(s.id) ?? null })));
  });

  app.get("/api/suppliers/recommended", async (_req, res) => {
    const [forecasts, perf] = await Promise.all([repo.forecastAll(db, clock()), repo.deliveryHistory(db)]);
    const basket = forecasts.filter((f) => f.recommendedOrderQty > 0).map((f) => ({ productId: f.productId, quantity: f.recommendedOrderQty }));
    res.json({ basket, comparison: basket.length ? compareSuppliers(SUPPLIERS, basket, perf) : null });
  });

  app.post("/api/suppliers/compare", async (req, res) => {
    const { items } = compareRequest.parse(req.body);
    const unknown = items.filter((i) => !CATALOG_BY_ID.has(i.productId)).map((i) => i.productId);
    if (unknown.length) throw new AppError(400, `Unknown products: ${unknown.join(", ")}`);
    res.json(compareSuppliers(SUPPLIERS, items, await repo.deliveryHistory(db)));
  });

  // Purchasing budget: the most urgent stock first, within the money available.
  app.post("/api/restock/plan", async (req, res) => {
    const { budgetCents, supplierId } = budgetRequest.parse(req.body);
    const supplier = supplierId ? SUPPLIERS_BY_ID.get(supplierId) : undefined;
    if (supplierId && !supplier) throw new AppError(404, "Unknown supplier");
    const forecasts = await repo.forecastAll(db, clock());
    const candidates = forecasts
      .filter((f) => f.recommendedOrderQty > 0 && (!supplier || supplier.unitCostCents[f.productId] !== undefined))
      .map((f) => ({
        productId: f.productId,
        name: f.name,
        status: f.status,
        recommendedOrderQty: f.recommendedOrderQty,
        packSize: f.packSize,
        daysRemaining: f.daysRemaining,
        leadTimeDays: f.leadTimeDays,
        averageDailySales: f.averageDailySales,
        priceCents: f.priceCents,
        unitCostCents: supplier?.unitCostCents[f.productId] ?? f.costCents,
      }));
    res.json({ supplierId: supplier?.id ?? null, ...planWithinBudget(candidates, budgetCents) });
  });

  app.get("/api/orders", async (_req, res) => {
    res.json(await repo.listOrders(db, clock()));
  });

  app.post("/api/orders", async (req, res) => {
    const body = orderRequest.parse(req.body);
    res.status(201).json(await repo.placeOrder(db, body.supplierId, body.items, clock(), body.financingId));
  });

  app.post("/api/orders/:id/receive", async (req, res) => {
    const body = receiveRequest.parse(req.body ?? {});
    res.json(await repo.receiveOrder(db, positiveId(req.params.id), body, clock()));
  });

  // 7. Business performance: sales, purchases, profit, losses, cash flow, stock performance.
  app.get("/api/performance", async (req, res) => {
    const days = req.query.days === "28" ? 28 : 7;
    res.json(await repo.performance(db, clock(), days));
  });

  // 6. Responsible financing (SIMULATED). The Business Health Profile informs a lender; it decides nothing.
  app.get("/api/health-profile", async (req, res) => {
    const debt = Math.max(0, Math.min(500000, Number(req.query.debtWeeklyCents ?? 0) || 0));
    const ctx = await repo.healthProfile(db, clock(), debt);
    res.json({
      simulated: true,
      ...ctx.profile,
      weeklyNetCashFlowCents: ctx.weeklyNetCashFlowCents,
      existingDebtWeeklyCents: ctx.existingDebtWeeklyCents,
      activeLoanWeeklyCents: ctx.activeLoanWeeklyCents,
      savings: ctx.perf.savings,
    });
  });

  app.get("/api/financing/policy", (_req, res) => {
    res.json({ simulated: true, ...POLICY });
  });

  app.post("/api/financing/assess", async (req, res) => {
    const body = financingRequest.parse(req.body);
    const now = clock();
    // Consent is recorded as given in the form; EcoCash history is only read when switched on.
    await repo.setConsent(db, "share_profile_with_lender", body.consent, now);
    await repo.setConsent(db, "ecocash_history", body.includeEcocash, now);
    const ctx = await repo.healthProfile(db, now, body.existingDebtWeeklyCents);
    const application = assessApplication({
      orderTotalCents: body.orderTotalCents,
      ownContributionCents: Math.min(body.ownContributionCents, body.orderTotalCents),
      weeklyNetCashFlowCents: ctx.weeklyNetCashFlowCents,
      existingDebtWeeklyCents: ctx.existingDebtWeeklyCents,
      consentShareProfile: body.consent,
      profileScore: ctx.profile.score,
      startDate: shopDate(now),
      weeklySavingCents: ctx.perf.savings?.weeklyAmountCents ?? null,
    });
    // Standard wording at once; the CAIMEx wording can take 10 to 30 seconds in Shona, so the
    // screen asks for it separately (POST /api/financing/:id/explain) and swaps it in when ready.
    const explanation = { text: templateAdvice(application, body.language), source: "template" as const };
    const explanationPending = llm.configured && application.recommendation !== "needs_consent" && application.recommendation !== "invalid";
    const saved = await repo.saveFinancing(db, {
      orderTotalCents: body.orderTotalCents,
      ownContributionCents: application.ownContributionCents,
      requestedCents: application.requestedCents,
      approvedCents: 0,
      decision: application.recommendation,
      score: ctx.profile.score,
      consent: body.consent,
      result: { application, profile: ctx.profile, explanation, language: body.language },
      status: "assessed",
      createdAt: now,
    });
    res.json({ id: saved.id, status: saved.status, application, profile: ctx.profile, explanation, explanationPending });
  });

  app.post("/api/financing/:id/explain", aiLimit, async (req, res) => {
    const id = positiveId(req.params.id);
    const body = financingExplainRequest.parse(req.body ?? {});
    const row = await repo.getFinancing(db, id);
    const result = row.result as { application: Application; explanation?: { text: string; source: string }; language?: "en" | "sn" };
    const language = body.language ?? result.language ?? "en";
    // Asking again for the same language does not call CAIMEx a second time.
    if (result.explanation?.source === "caimex" && (result.language ?? "en") === language) {
      res.json({ id, explanation: result.explanation });
      return;
    }
    const explanation = await explainAdvice(result.application, language, llm);
    if (explanation.source === "caimex") {
      // CAIMEx can take up to 30 seconds. If the demo was reset meanwhile, the application is gone:
      // there is nothing to store it on, but the wording is still right for the screen that asked.
      await repo.mergeFinancingResult(db, id, { explanation, language }).catch((e: unknown) => {
        if (!(e instanceof AppError && e.status === 404)) throw e;
      });
    }
    res.json({ id, explanation });
  });

  app.post("/api/financing/:id/submit", async (req, res) => {
    submitFinancingRequest.parse(req.body ?? {});
    const id = positiveId(req.params.id);
    const row = await repo.getFinancing(db, id);
    const result = row.result as { application: Application; lender?: LenderResponse };
    if (row.status !== "assessed") throw new AppError(409, "This application was already sent.");
    if (!row.consent) throw new AppError(422, "Nothing is sent without your consent to share the Business Health Profile.");
    if (result.application.recommendation !== "apply" && result.application.recommendation !== "apply_smaller") {
      throw new AppError(422, "EcoStock does not advise sending this application. See the safer options shown.");
    }
    const lender = simulateLenderResponse(result.application, row.score ?? 0, shopDate(clock()));
    const updated = await repo.updateFinancing(db, id, { status: "submitted", decision: lender.decision, approvedCents: lender.approvedCents, result: { ...result, lender } });
    res.json({ id, status: updated.status, lender });
  });

  app.post("/api/financing/:id/accept", async (req, res) => {
    const id = positiveId(req.params.id);
    const row = await repo.getFinancing(db, id);
    if (row.status !== "submitted" || (row.decision !== "approved" && row.decision !== "approved_smaller")) {
      throw new AppError(409, "Only an approved offer can be accepted.");
    }
    const active = await repo.activeFinancing(db, clock());
    if (active && active.balanceCents > 0) throw new AppError(409, "Finish repaying your current simulated loan first. EcoStock never stacks loans.");
    await repo.updateFinancing(db, id, { status: "accepted", acceptedAt: clock() });
    res.json(await repo.activeFinancing(db, clock()));
  });

  app.post("/api/financing/:id/withdraw", async (req, res) => {
    const id = positiveId(req.params.id);
    const row = await repo.getFinancing(db, id);
    if (row.status === "accepted") throw new AppError(409, "An accepted offer cannot be withdrawn here. Ask for help instead.");
    res.json(await repo.updateFinancing(db, id, { status: "withdrawn" }));
  });

  // What the partner bank would receive with consent, plus the value to Econet (one sample shop, simulated).
  app.get("/api/partner-view", async (_req, res) => {
    res.json(await repo.partnerView(db, clock()));
  });

  app.get("/api/financing/active", async (_req, res) => {
    res.json(await repo.activeFinancing(db, clock()));
  });

  app.post("/api/financing/:id/repay", async (req, res) => {
    res.json(await repo.recordRepayment(db, positiveId(req.params.id), clock()));
  });

  app.post("/api/financing/:id/help", async (req, res) => {
    const id = positiveId(req.params.id);
    await repo.getFinancing(db, id);
    const { message } = helpRequest.parse(req.body);
    const saved = await repo.saveHelpRequest(db, id, message, clock());
    res.status(201).json({
      reference: `HELP-${saved.id}`,
      message:
        "Received (simulation). In the real service this goes to the partner bank's customer care desk, with a reply within two working days. You can also complain to the bank directly or to the Reserve Bank of Zimbabwe if it is not resolved.",
    });
  });

  // Privacy: consents with history, and a full download of everything recorded.
  app.get("/api/consents", async (_req, res) => {
    res.json(await repo.latestConsents(db));
  });

  app.post("/api/consents", async (req, res) => {
    const body = consentRequest.parse(req.body);
    res.json(await repo.setConsent(db, body.scope, body.granted, clock()));
  });

  app.get("/api/export", async (req, res) => {
    const data = await repo.exportAll(db);
    const date = shopDate(clock());
    if (req.query.format === "csv") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="ecostock-records-${date}.csv"`);
      res.send(repo.toCsv(data));
      return;
    }
    res.setHeader("Content-Disposition", `attachment; filename="ecostock-data-${date}.json"`);
    res.json({ exportedAt: clock().toISOString(), note: "Everything EcoStock holds about this shop.", ...data });
  });

  // Business education: short lessons, plus plain explanations of money words.
  app.get("/api/learn", (_req, res) => {
    res.json({ lessons: LESSONS, glossary: Object.keys(GLOSSARY) });
  });

  app.post("/api/learn/explain", aiLimit, async (req, res) => {
    const { term, language } = explainRequest.parse(req.body);
    res.json({ term, ...(await explainTerm(term, language, llm)) });
  });

  app.post("/api/demo/reset", async (req, res) => {
    // The nightly refresh runs inside the server (server/index.ts) and never needs the code.
    if (resetCode) {
      if (resetGuesses.blocked(req)) throw new AppError(429, "Too many wrong team codes from this device. Please wait a few minutes.");
      if (!sameSecret(req.get("x-reset-code")?.trim(), resetCode)) {
        resetGuesses.failed(req);
        throw new AppError(403, RESET_FORBIDDEN);
      }
    }
    await resetAndSeed(db, clock());
    res.json({ ok: true });
  });

  app.use("/api", (_req, _res, next) => next(new AppError(404, "Not found")));

  // Serve the built React app in production, with a fallback to index.html for client routes.
  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir, { index: false, maxAge: "1h", setHeaders: (res, file) => {
      // The service worker and the page must never be cached, so new versions arrive.
      if (file.endsWith("sw.js") || file.endsWith("index.html")) res.setHeader("Cache-Control", "no-cache");
    } }));
    app.use((req, res, next) => {
      if (req.method !== "GET") return next();
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(staticDir, "index.html"));
    });
  }

  // One error handler: user-safe messages out, details to the server log only.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: err.issues[0]?.message && err.issues.length === 1 ? err.issues[0].message : "Please check the details you entered.", issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })) });
      return;
    }
    if (err instanceof AppError) {
      res.status(err.status).json({ error: err.message, details: err.details });
      return;
    }
    const e = err as { type?: string; status?: number; message?: string; stack?: string };
    if (e?.type === "entity.too.large") {
      res.status(413).json({ error: "That upload is too large. Try a shorter voice note or a smaller photo." });
      return;
    }
    if (e?.type === "entity.parse.failed" || (err instanceof SyntaxError && "body" in (err as object))) {
      res.status(400).json({ error: "Request body is not valid JSON." });
      return;
    }
    console.error(JSON.stringify({ event: "unhandled_error", message: e?.message, stack: e?.stack }));
    res.status(500).json({ error: "Something went wrong on our side. Please try again." });
  });

  return app;
}
