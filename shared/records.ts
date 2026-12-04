/**
 * Whole-business records: sales, purchases, expenses and stock adjustments.
 *
 * This file holds the record types shared by the server and the browser, and
 * the rule-based parser that is used when CAIMEx is unavailable, including in
 * the browser when the trader is offline. CAIMEx is the primary reader; this
 * parser is the predictable safety net.
 */
import {
  CATALOG_BY_ID,
  EXPENSE_CATEGORIES,
  type AdjustmentReason,
  type ExpenseCategory,
  type PaymentMethod,
} from "./catalog";
import { parseSalesText } from "./ruleParser";

export type RecordEntry =
  | { type: "sale"; productId: string; quantity: number; paymentMethod: PaymentMethod }
  | { type: "purchase"; productId: string; quantity: number; unitCostCents: number; paymentMethod: PaymentMethod; supplierName?: string }
  | { type: "expense"; category: ExpenseCategory; amountCents: number; paymentMethod: PaymentMethod; note: string }
  | { type: "adjustment"; productId: string; quantity: number; reason: AdjustmentReason };

export interface RecordsParse {
  entries: RecordEntry[];
  unmatched: string[];
}

type Kind = "sale" | "purchase" | "expense" | "damaged" | "expired" | "returned";

const KIND_WORDS: [Kind, RegExp][] = [
  ["returned", /\b(returned|return|dzoserwa|yadzoserwa|akadzosa|vakadzosa|dzosera)\b/],
  ["expired", /\b(expired|zvapera\s+nguva|yapera\s+nguva)\b/],
  ["damaged", /\b(damaged|broken|spoilt|spoiled|stale|dzaora|yaora|zvaora|zvakaora|rakaora|dzakaora|zvatsemuka)\b/],
  ["purchase", /\b(ndatenga|tatenga|ndakatenga|takatenga|bought|buy|purchased|restocked|restock)\b/],
  ["sale", /\b(ndatengesa|tatengesa|ndakatengesa|takatengesa|sold|sell|sales)\b/],
];

const EXPENSE_WORDS: [ExpenseCategory, RegExp][] = [
  ["transport", /\b(transport|kombi|fare|fuel|petrol|mari\s+yekufamba|taxi|delivery\s+fee)\b/],
  ["rent", /\b(rent|rendi|rent\s+yeshop)\b/],
  ["electricity", /\b(zesa|electricity|magetsi|power)\b/],
  ["airtime", /\b(airtime|data|bundle|bundles)\b/],
  ["wages", /\b(wages|wage|salary|mubhadharo|kubhadhara\s+mushandi)\b/],
  ["licence", /\b(licence|license|rezinesi|council)\b/],
];

const MONEY = /\$\s?(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s?(?:dollars|usd|us\$|madhora)\b/;

export function paymentMethodOf(clause: string): PaymentMethod | null {
  if (/eco\s?cash/.test(clause)) return "ecocash";
  if (/\b(cash|mari\s+yemaoko|nemari\s+yemaoko)\b/.test(clause)) return "cash";
  return null;
}

function moneyCents(clause: string): number | null {
  const m = clause.match(MONEY);
  if (!m) return null;
  return Math.round(parseFloat((m[1] ?? m[2])!) * 100);
}

function supplierName(clause: string): string | undefined {
  const m = clause.match(/\b(?:kubva\s+ku|from)\s+([a-z][a-z ]{2,30})/);
  return m ? m[1]!.trim().replace(/\s+(?:pa|at|for|ne)\b.*$/, "") : undefined;
}

function splitClauses(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[,;\n]|\.(?!\d)|\bthen\b|\bfuthi\b/)
    .map((c) => c.trim())
    .filter(Boolean);
}

export function parseRecordsText(text: string): RecordsParse {
  const entries: RecordEntry[] = [];
  const unmatched: string[] = [];
  let currentKind: Kind = "sale";
  let currentPayment: PaymentMethod = "cash";

  for (const clause of splitClauses(text)) {
    const kind = KIND_WORDS.find(([, re]) => re.test(clause))?.[0];
    const expense = EXPENSE_WORDS.find(([, re]) => re.test(clause))?.[0];
    const payment = paymentMethodOf(clause);
    if (payment) currentPayment = payment;

    if (expense && !kind) {
      const amount = moneyCents(clause);
      if (amount && amount > 0) {
        entries.push({ type: "expense", category: expense, amountCents: amount, paymentMethod: payment ?? "cash", note: "" });
      } else {
        unmatched.push(clause);
      }
      continue;
    }
    if (kind) currentKind = kind;

    // Money is removed before reading quantities so "$3.50" is not taken as 3 items.
    const money = moneyCents(clause);
    const withoutMoney = clause.replace(new RegExp(MONEY.source, "g"), " ");
    const { items, unmatched: words } = parseSalesText(withoutMoney);
    // Words that only say what kind of record this is (sold, bought, stale, transport...) are not "unrecognised".
    const isKindWord = (w: string) => KIND_WORDS.some(([, re]) => re.test(w)) || EXPENSE_WORDS.some(([, re]) => re.test(w));
    const leftovers = words.filter((w) => !/^(ecocash|neecocash|cash|kubva|from|each|imwe|neimwe|per|pa|at|for|total|and|ne|na)$/.test(w) && !isKindWord(w));

    if (items.length === 0) {
      if (leftovers.length) unmatched.push(...leftovers);
      continue;
    }
    for (const item of items) {
      if (currentKind === "sale") {
        entries.push({ type: "sale", productId: item.productId, quantity: item.quantity, paymentMethod: payment ?? currentPayment });
      } else if (currentKind === "purchase") {
        const product = CATALOG_BY_ID.get(item.productId)!;
        // "$42 for 12" is a total; "$3.50 each" is a unit price. Without a hint, a figure far
        // above the usual cost is treated as the total for the line.
        let unit = product.costCents;
        if (money !== null && items.length === 1) {
          const saysEach = /\b(each|per|imwe\s+neimwe|pa\s*imwe)\b/.test(clause);
          const saysTotal = /\b(total|zvese|altogether|for\s+all)\b/.test(clause);
          unit = saysEach ? money : saysTotal || money > product.costCents * 3 ? Math.round(money / item.quantity) : money;
        }
        entries.push({
          type: "purchase",
          productId: item.productId,
          quantity: item.quantity,
          unitCostCents: unit,
          paymentMethod: payment ?? "cash",
          supplierName: supplierName(clause),
        });
      } else {
        entries.push({ type: "adjustment", productId: item.productId, quantity: item.quantity, reason: currentKind as AdjustmentReason });
      }
    }
    if (leftovers.length) unmatched.push(...leftovers);
  }
  return { entries, unmatched: [...new Set(unmatched)] };
}

export const EXPENSE_LABEL: Record<ExpenseCategory, string> = Object.fromEntries(
  EXPENSE_CATEGORIES.map((c) => [c, c.charAt(0).toUpperCase() + c.slice(1)]),
) as Record<ExpenseCategory, string>;
