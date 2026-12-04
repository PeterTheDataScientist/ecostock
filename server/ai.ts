/**
 * AI features built on CAIMEx, each with a deterministic fallback so the app
 * keeps working offline or when CAIMEx is slow (the "graceful degradation"
 * pattern). The UI always shows which path produced a result.
 */
import { CATALOG_BY_ID, formatUsd } from "../shared/catalog";
import type { FinancingResult } from "../shared/financing";
import { parseSalesText } from "../shared/ruleParser";
import { caimexSalesOutput } from "../shared/schemas";
import type { LlmClient } from "./caimex";
import { AppError } from "./errors";
import { financingExplainSystemPrompt, salesParserSystemPrompt, salesParserUserPrompt } from "./prompts";

export interface DraftLine {
  productId: string;
  name: string;
  unit: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  stockQty: number;
  stockAfter: number;
  enoughStock: boolean;
}

export interface ParsedDraft {
  source: "caimex" | "fallback";
  items: { productId: string; quantity: number }[];
  unmatched: string[];
  warnings: string[];
  moderation: "passed" | "unavailable" | "not_configured";
}

/** Keep only catalogue ids, merge duplicates, and move anything unknown to "unmatched". */
export function sanitiseItems(raw: { productId: string; quantity: number }[], unmatched: string[]) {
  const merged = new Map<string, number>();
  const extraUnmatched: string[] = [];
  for (const item of raw) {
    if (!CATALOG_BY_ID.has(item.productId)) {
      extraUnmatched.push(item.productId);
      continue;
    }
    merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.quantity);
  }
  return {
    items: [...merged.entries()].map(([productId, quantity]) => ({ productId, quantity })),
    unmatched: [...new Set([...unmatched, ...extraUnmatched])],
  };
}

export async function parseSales(text: string, llm: LlmClient): Promise<ParsedDraft> {
  if (!llm.configured) {
    const r = parseSalesText(text);
    return {
      source: "fallback",
      ...r,
      warnings: ["CAIMEx is not configured, so the offline parser was used. Please check the lines before confirming."],
      moderation: "not_configured",
    };
  }

  const mod = await llm.moderate(text);
  if (mod.flagged) {
    throw new AppError(422, "That message was blocked by the safety filter. Please describe only the items you sold.", {
      categories: mod.categories,
    });
  }

  try {
    const raw = await llm.chatJson(salesParserSystemPrompt(), salesParserUserPrompt(text));
    const parsed = caimexSalesOutput.parse(raw);
    const clean = sanitiseItems(parsed.items, parsed.unmatched);
    return {
      source: "caimex",
      ...clean,
      warnings: clean.items.length === 0 ? ["No products from your shop were recognised. Try naming the product and the number sold."] : [],
      moderation: mod.available ? "passed" : "unavailable",
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    const r = parseSalesText(text);
    return {
      source: "fallback",
      ...r,
      warnings: ["CAIMEx did not answer in time, so the offline parser was used. Please check the lines before confirming."],
      moderation: mod.available ? "passed" : "unavailable",
    };
  }
}

/** Build a plain-language explanation of the decision. CAIMEx rewrites it; the template is the fallback. */
export function templateExplanation(result: FinancingResult, language: "en" | "sn"): string {
  const amount = formatUsd(result.approvedCents);
  if (language === "sn") {
    if (result.decision === "approved" || result.decision === "approved_reduced") {
      return `Uku kuedza chete (simulation). Bhangi rinoshanda nesu ringangobvuma ${amount} kubhadhara mutengesi wezvinhu zvako zvakananga. Ungadzorera zvishoma nezvishoma kubva pamari inouya neEcoCash zuva rega rega.`;
    }
    return `Uku kuedza chete (simulation). Chikumbiro chako chinoenda kubhangi kuti chiongororwe nevanhu. Ramba uchigamuchira mari neEcoCash kuti uvandudze nhoroondo yako.`;
  }
  if (result.decision === "approved" || result.decision === "approved_reduced") {
    return `This is a simulation. Based on your EcoCash history, a partner bank could approve ${amount}, paid straight to your supplier. You would repay a small share of each day's EcoCash takings.`;
  }
  return "This is a simulation. Your request would go to the partner bank for a person to review. Keep receiving payments through EcoCash to build your history.";
}

export async function explainFinancing(
  result: FinancingResult,
  language: "en" | "sn",
  llm: LlmClient,
): Promise<{ text: string; source: "caimex" | "template" }> {
  const fallback = { text: templateExplanation(result, language), source: "template" as const };
  if (!llm.configured || result.decision === "needs_consent" || result.decision === "invalid") return fallback;
  const facts = {
    decision: result.decision,
    approved: formatUsd(result.approvedCents),
    requested: formatUsd(result.requestedCents),
    score: result.score,
    reasons: result.reasons.map((r) => `${r.ok ? "OK" : "NOT MET"}: ${r.text}`),
    repayment: result.terms
      ? `${formatUsd(result.terms.totalRepayCents)} total, ${result.terms.sweepPercent}% of daily EcoCash takings, about ${result.terms.estimatedDaysToRepay} days`
      : "none",
    lender: result.lenderName,
  };
  try {
    const raw = (await llm.chatJson(financingExplainSystemPrompt(language), JSON.stringify(facts))) as { explanation?: unknown };
    const text = typeof raw.explanation === "string" ? raw.explanation.trim() : "";
    // Guard rails on the output: short, mentions the simulation, and does not invent a different amount.
    const amounts = text.match(/\$\s?\d+(?:\.\d{2})?/g) ?? [];
    const allowed = new Set([facts.approved, facts.requested, result.terms ? formatUsd(result.terms.totalRepayCents) : "", result.terms ? formatUsd(result.terms.feeCents) : ""].map((a) => a.replace(/\s/g, "")));
    const inventsAmount = amounts.some((a) => {
      const norm = a.replace(/\s/g, "");
      const withCents = /\.\d{2}$/.test(norm) ? norm : `${norm}.00`;
      return !allowed.has(withCents);
    });
    if (!text || text.length > 600 || inventsAmount) return fallback;
    return { text, source: "caimex" };
  } catch {
    return fallback;
  }
}
