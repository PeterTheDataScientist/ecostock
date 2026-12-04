/**
 * API contracts shared by the server and the React app. Validating every
 * request body with zod at the edge means the rest of the code can trust its
 * inputs (the "parse, don't validate" pattern).
 */
import { z } from "zod";
import { ADJUSTMENT_REASONS, EXPENSE_CATEGORIES, PAYMENT_METHODS } from "./catalog";

export const parseSalesRequest = z.object({
  text: z.string().trim().min(2, "Type what happened in the shop").max(500, "Keep it under 500 characters"),
});

export const saleItem = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive().max(1000),
});

const paymentMethod = z.enum(PAYMENT_METHODS);
const quantity = z.number().int().positive().max(1000);
const cents = z.number().int().positive().max(1_000_000);

/** One line of a business record: a sale, a purchase, an expense or a stock adjustment. */
export const recordEntry = z.discriminatedUnion("type", [
  z.object({ type: z.literal("sale"), productId: z.string().min(1), quantity, paymentMethod: paymentMethod.default("cash") }),
  z.object({
    type: z.literal("purchase"),
    productId: z.string().min(1),
    quantity,
    unitCostCents: cents,
    paymentMethod: paymentMethod.default("cash"),
    supplierName: z.string().max(60).optional(),
  }),
  z.object({
    type: z.literal("expense"),
    category: z.enum(EXPENSE_CATEGORIES),
    amountCents: cents,
    paymentMethod: paymentMethod.default("cash"),
    note: z.string().max(120).default(""),
  }),
  z.object({ type: z.literal("adjustment"), productId: z.string().min(1), quantity, reason: z.enum(ADJUSTMENT_REASONS) }),
]);

export const confirmRecordsRequest = z.object({
  /** Client-generated id so a double tap, a retry or an offline re-sync cannot record twice. */
  batchId: z.string().uuid(),
  rawText: z.string().max(500).default(""),
  source: z.enum(["caimex", "fallback", "manual", "receipt", "offline"]),
  entries: z.array(recordEntry).min(1).max(30),
});

/** v1 contract, kept so older clients and the original tests still work. */
export const confirmSalesRequest = z.object({
  batchId: z.string().uuid(),
  rawText: z.string().max(500).default(""),
  source: z.enum(["caimex", "fallback", "manual"]),
  items: z.array(saleItem).min(1).max(20),
});

export const voiceRequest = z.object({
  audioBase64: z.string().min(100).max(3_000_000, "Voice note is too long; keep it under a minute."),
  mimeType: z.string().regex(/^audio\/[a-z0-9.+-]+(;.*)?$/i, "Unsupported audio type"),
});

export const scanRequest = z.object({
  imageDataUrl: z
    .string()
    .max(4_000_000, "Photo is too large; try again closer to the receipt.")
    .regex(/^data:image\/(png|jpe?g|webp);base64,/, "Upload a JPG, PNG or WebP photo"),
});

export const compareRequest = z.object({
  items: z.array(saleItem).min(1).max(30),
});

export const budgetRequest = z.object({
  budgetCents: z.number().int().min(0).max(1_000_000),
  supplierId: z.string().optional(),
});

export const orderRequest = z.object({
  supplierId: z.string().min(1),
  items: z.array(saleItem).min(1).max(30),
  financingId: z.number().int().positive().optional(),
});

export const receiveRequest = z.object({
  items: z.array(z.object({ productId: z.string().min(1), quantity: z.number().int().min(0).max(1000) })).optional(),
  rating: z.number().int().min(1).max(5).optional(),
  feedback: z.string().max(300).optional(),
});

export const financingRequest = z.object({
  orderTotalCents: z.number().int().positive().max(500000),
  ownContributionCents: z.number().int().min(0),
  existingDebtWeeklyCents: z.number().int().min(0).max(500000).default(0),
  consent: z.boolean(),
  includeEcocash: z.boolean().default(false),
  language: z.enum(["en", "sn"]).default("en"),
});

export const submitFinancingRequest = z.object({
  agreeTerms: z.literal(true, { message: "Please confirm you have read the costs and repayment dates." }),
});

export const helpRequest = z.object({
  message: z.string().trim().min(5, "Tell us a little more").max(500),
});

export const consentRequest = z.object({
  scope: z.enum(["ecocash_history", "share_profile_with_lender"]),
  granted: z.boolean(),
});

/** Ask for the CAIMEx wording of an assessment; the language defaults to the one chosen when assessing. */
export const financingExplainRequest = z.object({
  language: z.enum(["en", "sn"]).optional(),
});

export const explainRequest = z.object({
  term: z.string().trim().min(2).max(80),
  language: z.enum(["en", "sn"]).default("en"),
});

/** What CAIMEx must return for a business statement. Anything else is rejected. */
export const caimexRecordsOutput = z.object({
  entries: z
    .array(
      z.object({
        type: z.enum(["sale", "purchase", "expense", "adjustment"]),
        productId: z.string().optional(),
        quantity: z.coerce.number().int().positive().max(1000).optional(),
        unitCostCents: z.coerce.number().int().positive().max(1_000_000).optional(),
        amountCents: z.coerce.number().int().positive().max(1_000_000).optional(),
        category: z.string().optional(),
        reason: z.string().optional(),
        paymentMethod: z.string().optional(),
        supplierName: z.string().max(60).optional(),
      }),
    )
    .max(30),
  unmatched: z.array(z.string()).max(20).default([]),
  language: z.string().optional(),
});

/** v1 sales-only output, still accepted. */
export const caimexSalesOutput = z.object({
  items: z
    .array(z.object({ productId: z.string(), quantity: z.coerce.number().int().positive().max(1000) }))
    .max(20),
  unmatched: z.array(z.string()).max(20).default([]),
  language: z.string().optional(),
});

export type RecordEntryInput = z.infer<typeof recordEntry>;
export type ConfirmRecordsRequest = z.infer<typeof confirmRecordsRequest>;
export type ConfirmSalesRequest = z.infer<typeof confirmSalesRequest>;
export type FinancingRequest = z.infer<typeof financingRequest>;
