/**
 * API contracts shared by the server and the React app. Validating every
 * request body with zod at the edge means the rest of the code can trust its
 * inputs (the "parse, don't validate" pattern).
 */
import { z } from "zod";

export const parseSalesRequest = z.object({
  text: z.string().trim().min(2, "Type what you sold").max(500, "Keep it under 500 characters"),
});

export const saleItem = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive().max(1000),
});

export const confirmSalesRequest = z.object({
  /** Client-generated id so a double tap on Confirm cannot record the sale twice. */
  batchId: z.string().uuid(),
  rawText: z.string().max(500).default(""),
  source: z.enum(["caimex", "fallback", "manual"]),
  items: z.array(saleItem).min(1).max(20),
});

export const compareRequest = z.object({
  items: z.array(saleItem).min(1).max(30),
});

export const orderRequest = z.object({
  supplierId: z.string().min(1),
  items: z.array(saleItem).min(1).max(30),
  financingId: z.number().int().positive().optional(),
});

export const financingRequest = z.object({
  orderTotalCents: z.number().int().positive().max(500000),
  ownContributionCents: z.number().int().min(0),
  consent: z.boolean(),
  language: z.enum(["en", "sn"]).default("en"),
});

/** What CAIMEx must return for a sales statement. Anything else is rejected. */
export const caimexSalesOutput = z.object({
  items: z
    .array(
      z.object({
        productId: z.string(),
        quantity: z.coerce.number().int().positive().max(1000),
      }),
    )
    .max(20),
  unmatched: z.array(z.string()).max(20).default([]),
  language: z.string().optional(),
});

export type ParseSalesRequest = z.infer<typeof parseSalesRequest>;
export type ConfirmSalesRequest = z.infer<typeof confirmSalesRequest>;
export type FinancingRequest = z.infer<typeof financingRequest>;
