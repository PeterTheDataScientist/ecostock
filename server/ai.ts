/**
 * AI features built on CAIMEx. Each one validates the model's output before
 * using it, and each has a deterministic fallback or a clear message, so the
 * app keeps working offline or when CAIMEx is slow (graceful degradation).
 * The UI always shows which path produced a result.
 */
import { ADJUSTMENT_REASONS, CATALOG_BY_ID, EXPENSE_CATEGORIES, formatUsd, type PaymentMethod } from "../shared/catalog";
import type { Application } from "../shared/financing";
import { glossaryLookup } from "../shared/lessons";
import { parseRecordsText, type RecordEntry } from "../shared/records";
import { checkMessage, INJECTION_WARNING, SAFETY_BLOCK_MESSAGE } from "../shared/safety";
import { caimexRecordsOutput } from "../shared/schemas";
import { CaimexError, type LlmClient } from "./caimex";
import { AppError } from "./errors";
import {
  explainTermSystemPrompt,
  financingExplainSystemPrompt,
  receiptSystemPrompt,
  recordsParserSystemPrompt,
  userDataPrompt,
  voicePrompt,
} from "./prompts";

export interface ParsedRecords {
  source: "caimex" | "fallback" | "receipt";
  entries: RecordEntry[];
  unmatched: string[];
  warnings: string[];
  moderation: "passed" | "unavailable" | "not_configured";
  /** Which safety check cleared the text: CAIMEx moderation when it ran, otherwise EcoStock's own. */
  safety?: SafetyBy;
}

export type SafetyBy = "caimex_moderation" | "ecostock";

/** Explanations are long and slow in Shona (11 to 15 seconds in live tests), so they get longer than record reading. */
export const EXPLAIN_TIMEOUT_MS = 30_000;

export const VOICE_NOT_ON_PLAN = "Voice notes are not switched on for this CAIMEx plan yet. Type it instead; it works the same.";

type RawEntry = {
  type: "sale" | "purchase" | "expense" | "adjustment";
  productId?: string;
  quantity?: number;
  unitCostCents?: number;
  amountCents?: number;
  category?: string;
  reason?: string;
  paymentMethod?: string;
  supplierName?: string;
};

const payment = (p?: string): PaymentMethod => (p && /eco/i.test(p) ? "ecocash" : p && /other|card|bank/i.test(p) ? "other" : "cash");

/**
 * Keep only entries that make sense for this shop: known product ids, known
 * expense categories and reasons, positive amounts. Everything else is reported
 * back as "not recognised" instead of being guessed. Same-product, same-type
 * lines are merged.
 */
export function normaliseEntries(raw: RawEntry[], unmatched: string[]): { entries: RecordEntry[]; unmatched: string[] } {
  const out: RecordEntry[] = [];
  const extra: string[] = [];
  for (const r of raw) {
    if (r.type === "expense") {
      const category = EXPENSE_CATEGORIES.find((c) => c === r.category?.toLowerCase()) ?? (r.category ? "other" : undefined);
      if (!category || !r.amountCents) {
        extra.push(r.category ?? "expense without an amount");
        continue;
      }
      out.push({ type: "expense", category, amountCents: r.amountCents, paymentMethod: payment(r.paymentMethod), note: r.category ?? "" });
      continue;
    }
    const product = r.productId ? CATALOG_BY_ID.get(r.productId) : undefined;
    if (!product || !r.quantity) {
      extra.push(r.productId ?? "unknown item");
      continue;
    }
    if (r.type === "sale") {
      const existing = out.find((e) => e.type === "sale" && e.productId === product.id && e.paymentMethod === payment(r.paymentMethod));
      if (existing && existing.type === "sale") existing.quantity += r.quantity;
      else out.push({ type: "sale", productId: product.id, quantity: r.quantity, paymentMethod: payment(r.paymentMethod) });
    } else if (r.type === "purchase") {
      out.push({
        type: "purchase",
        productId: product.id,
        quantity: r.quantity,
        unitCostCents: r.unitCostCents && r.unitCostCents > 0 ? r.unitCostCents : product.costCents,
        paymentMethod: payment(r.paymentMethod),
        supplierName: r.supplierName,
      });
    } else {
      const reason = ADJUSTMENT_REASONS.find((x) => x === r.reason) ?? "damaged";
      out.push({ type: "adjustment", productId: product.id, quantity: r.quantity, reason });
    }
  }
  return { entries: out, unmatched: [...new Set([...unmatched, ...extra])] };
}

/** EcoStock's own check runs first and always; it needs no network and costs nothing. */
function safetyOrThrow(text: string) {
  const result = checkMessage(text);
  if (result.blocked) throw new AppError(422, SAFETY_BLOCK_MESSAGE, { by: "ecostock", reason: result.reason });
  return result;
}

async function moderateOrThrow(text: string, llm: LlmClient) {
  const mod = await llm.moderate(text);
  if (mod.flagged) {
    throw new AppError(422, SAFETY_BLOCK_MESSAGE, { by: "caimex_moderation", categories: mod.categories });
  }
  return mod.available ? ("passed" as const) : ("unavailable" as const);
}

export async function parseRecords(text: string, llm: LlmClient): Promise<ParsedRecords> {
  const safety = safetyOrThrow(text);
  const flagged = safety.injection ? [INJECTION_WARNING] : [];
  if (!llm.configured) {
    return {
      source: "fallback",
      ...parseRecordsText(text),
      warnings: [...flagged, "CAIMEx is not configured, so the offline reader was used. Please check the lines before confirming."],
      moderation: "not_configured",
      safety: "ecostock",
    };
  }
  const moderation = await moderateOrThrow(text, llm);
  const safetyBy: SafetyBy = moderation === "passed" ? "caimex_moderation" : "ecostock";
  try {
    const raw = await llm.chatJson(recordsParserSystemPrompt(), userDataPrompt("Message", text));
    const parsed = caimexRecordsOutput.parse(raw);
    const clean = normaliseEntries(parsed.entries as RawEntry[], parsed.unmatched);
    return {
      source: "caimex",
      ...clean,
      warnings: [...flagged, ...(clean.entries.length === 0 ? ["Nothing from your shop was recognised. Try naming the product and the number."] : [])],
      moderation,
      safety: safetyBy,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    return {
      source: "fallback",
      ...parseRecordsText(text),
      warnings: [...flagged, "CAIMEx did not answer in time, so the offline reader was used. Please check the lines before confirming."],
      moderation,
      safety: safetyBy,
    };
  }
}

export async function scanReceipt(imageDataUrl: string, llm: LlmClient): Promise<ParsedRecords> {
  if (!llm.configured) {
    throw new AppError(503, "Receipt scanning needs CAIMEx, which is not connected. Type the purchase instead, for example: ndatenga shuga 20 pa $2.25.");
  }
  let raw: unknown;
  try {
    raw = await llm.chatJson(receiptSystemPrompt(), "Read this receipt and list the stock bought.", imageDataUrl);
  } catch {
    throw new AppError(502, "CAIMEx could not read the receipt just now. Try again, or type the purchase instead.");
  }
  const parsed = caimexRecordsOutput.safeParse(raw);
  if (!parsed.success) throw new AppError(502, "The receipt could not be read clearly. Try a sharper photo, or type the purchase instead.");
  const purchasesOnly = (parsed.data.entries as RawEntry[]).filter((e) => e.type === "purchase");
  const clean = normaliseEntries(purchasesOnly, parsed.data.unmatched);
  return {
    source: "receipt",
    ...clean,
    warnings: ["Read from a photo. Check every quantity and price against the receipt before confirming."],
    moderation: "unavailable",
  };
}

export async function transcribeVoice(audio: Uint8Array, mimeType: string, llm: LlmClient): Promise<string> {
  if (!llm.configured) {
    throw new AppError(503, "Voice notes need CAIMEx, which is not connected. Type what you sold instead.");
  }
  try {
    const text = await llm.transcribe(audio, mimeType, voicePrompt());
    if (!text) throw new Error("empty");
    return text.slice(0, 500);
  } catch (err) {
    if (err instanceof CaimexError && (err.status === 402 || err.status === 403)) throw new AppError(503, VOICE_NOT_ON_PLAN);
    throw new AppError(502, "The voice note could not be understood. Try again in a quieter spot, or type it.");
  }
}

/** Template wording used when CAIMEx is unavailable or its explanation fails the checks. */
export function templateAdvice(app: Application, language: "en" | "sn"): string {
  if (language === "sn") {
    const map: Record<string, string> = {
      apply: `Uku kuedza chete (simulation). Kubhadhara ${formatUsd(app.weeklyInstalmentCents)} pavhiki kunokwanisika nemari yako. Bhangi ndiro rinosarudza.`,
      apply_smaller: `Uku kuedza chete (simulation). ${formatUsd(app.requestedCents)} yakawandisa pamari yako yepavhiki. Kukwereta ${formatUsd(app.maxAffordablePrincipalCents)} kwakachengeteka.`,
      save_first: "Uku kuedza chete (simulation). Kukwereta izvozvi kwakaoma pamari yako. Kuchengetedza mari zvishoma nezvishoma kwakanaka.",
      do_not_borrow: "Uku kuedza chete (simulation). Hatikurudziri kukwereta izvozvi. Tanga nekuderedza mari yaunoshandisa.",
      increase_contribution: "Uku kuedza chete (simulation). Isa mari yako yakawanda pakutanga.",
    };
    return map[app.recommendation] ?? app.advice;
  }
  return `This is a simulation. ${app.advice}`;
}

export async function explainAdvice(app: Application, language: "en" | "sn", llm: LlmClient): Promise<{ text: string; source: "caimex" | "template" }> {
  const fallback = { text: templateAdvice(app, language), source: "template" as const };
  if (!llm.configured || app.recommendation === "needs_consent" || app.recommendation === "invalid") return fallback;
  const facts = {
    recommendation: app.recommendation,
    advice: app.advice,
    requested: formatUsd(app.requestedCents),
    weeklyInstalment: formatUsd(app.weeklyInstalmentCents),
    totalRepay: formatUsd(app.totalRepayCents),
    fee: formatUsd(app.feeCents + app.adminFeeCents),
    firstDue: app.schedule[0]?.dueOn ?? null,
    trueCostPerMonthPct: app.monthlyRateEquivalentPct,
    alternatives: app.alternatives,
    lender: app.lenderName,
  };
  try {
    const raw = (await llm.chatJson(financingExplainSystemPrompt(language), JSON.stringify(facts), undefined, { timeoutMs: EXPLAIN_TIMEOUT_MS })) as {
      explanation?: unknown;
    };
    const text = typeof raw.explanation === "string" ? raw.explanation.trim() : "";
    // Guard rail: short, and no dollar amount that our rules did not compute.
    const allowed = new Set(
      [app.requestedCents, app.weeklyInstalmentCents, app.totalRepayCents, app.feeCents, app.adminFeeCents, app.feeCents + app.adminFeeCents, app.maxAffordablePrincipalCents, app.ownContributionCents, app.orderTotalCents]
        .map((c) => formatUsd(c)),
    );
    const amounts = (text.match(/\$\s?\d+(?:\.\d{1,2})?/g) ?? []).map((a) => {
      const n = a.replace(/[$\s]/g, "");
      return `$${Number(n).toFixed(2)}`;
    });
    const inventsAmount = amounts.some((a) => !allowed.has(a));
    if (!text || text.length > 600 || inventsAmount) return fallback;
    return { text, source: "caimex" };
  } catch {
    return fallback;
  }
}

export async function explainTerm(term: string, language: "en" | "sn", llm: LlmClient): Promise<{ text: string; source: "caimex" | "glossary" | "none" }> {
  const glossary = glossaryLookup(term);
  // A "word" that tries to instruct the AI is not a business word: answer from the glossary only.
  const safety = safetyOrThrow(term);
  if (llm.configured && !safety.injection) {
    await moderateOrThrow(term, llm);
    try {
      const raw = (await llm.chatJson(explainTermSystemPrompt(language), userDataPrompt("Word", term), undefined, { timeoutMs: EXPLAIN_TIMEOUT_MS })) as {
        explanation?: unknown;
      };
      const text = typeof raw.explanation === "string" ? raw.explanation.trim() : "";
      if (text && text.length <= 700) return { text, source: "caimex" };
    } catch {
      // fall through to the glossary
    }
  }
  if (glossary) return { text: glossary, source: "glossary" };
  return { text: "That word is not in the EcoStock glossary yet. Try words like margin, cash flow, turnover or interest.", source: "none" };
}
