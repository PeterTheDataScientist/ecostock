/**
 * Database schema (Drizzle ORM, PostgreSQL dialect). The same schema runs on a
 * hosted Postgres in production or on embedded PGlite (Postgres compiled to
 * WebAssembly) for local development, tests and a zero-setup demo.
 *
 * Money is stored as integer cents. Sale dates are stored as YYYY-MM-DD in the
 * shop's time zone (Africa/Harare) so "today's sales" means the shop's today.
 */
import { sql } from "drizzle-orm";
import { boolean, integer, jsonb, pgTable, serial, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const products = pgTable("products", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  unit: text("unit").notNull(),
  priceCents: integer("price_cents").notNull(),
  stockQty: integer("stock_qty").notNull(),
  packSize: integer("pack_size").notNull(),
  leadTimeDays: integer("lead_time_days").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** One row per confirmed sales statement. Its id doubles as an idempotency key. */
export const saleBatches = pgTable("sale_batches", {
  id: uuid("id").primaryKey(),
  rawText: text("raw_text").notNull(),
  source: text("source").notNull(), // caimex | fallback | manual
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

export const sales = pgTable("sales", {
  id: serial("id").primaryKey(),
  batchId: uuid("batch_id").references(() => saleBatches.id), // null for seeded history
  productId: text("product_id").notNull().references(() => products.id),
  quantity: integer("quantity").notNull(),
  unitPriceCents: integer("unit_price_cents").notNull(),
  totalCents: integer("total_cents").notNull(),
  soldOn: text("sold_on").notNull(),
  source: text("source").notNull(), // caimex | fallback | manual | seed
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** Daily EcoCash takings (SAMPLE DATA in the demo) used by the simulated stock score. */
export const ecocashReceipts = pgTable("ecocash_receipts", {
  id: serial("id").primaryKey(),
  receivedOn: text("received_on").notNull(),
  amountCents: integer("amount_cents").notNull(),
});

export const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  supplierId: text("supplier_id").notNull(),
  items: jsonb("items").$type<{ productId: string; quantity: number; unitCostCents: number }[]>().notNull(),
  subtotalCents: integer("subtotal_cents").notNull(),
  deliveryCents: integer("delivery_cents").notNull(),
  totalCents: integer("total_cents").notNull(),
  financingId: integer("financing_id"),
  status: text("status").notNull().default("placed"), // placed | received
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
  receivedAt: timestamp("received_at", { withTimezone: true }),
});

export const financingRequests = pgTable("financing_requests", {
  id: serial("id").primaryKey(),
  orderTotalCents: integer("order_total_cents").notNull(),
  ownContributionCents: integer("own_contribution_cents").notNull(),
  requestedCents: integer("requested_cents").notNull(),
  approvedCents: integer("approved_cents").notNull(),
  decision: text("decision").notNull(),
  score: integer("score"),
  consent: boolean("consent").notNull(),
  result: jsonb("result").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});
