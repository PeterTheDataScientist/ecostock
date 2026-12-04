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
  /** Latest known cost price in cents, used for profit and margin estimates. */
  costCents: integer("cost_cents").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/**
 * One row per confirmed record batch (a statement that may hold sales,
 * purchases, expenses and stock adjustments). Its id doubles as an idempotency
 * key. The table name is kept from v1 for migration simplicity.
 */
export const saleBatches = pgTable("sale_batches", {
  id: uuid("id").primaryKey(),
  rawText: text("raw_text").notNull(),
  source: text("source").notNull(), // caimex | fallback | manual | receipt | offline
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
  paymentMethod: text("payment_method").notNull().default("cash"), // cash | ecocash | other
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** Stock bought, from a supplier order, a scanned receipt or a typed record. */
export const purchases = pgTable("purchases", {
  id: serial("id").primaryKey(),
  batchId: uuid("batch_id").references(() => saleBatches.id),
  productId: text("product_id").notNull().references(() => products.id),
  quantity: integer("quantity").notNull(),
  unitCostCents: integer("unit_cost_cents").notNull(),
  totalCents: integer("total_cents").notNull(),
  supplierId: text("supplier_id"),
  orderId: integer("order_id"),
  paymentMethod: text("payment_method").notNull().default("cash"),
  purchasedOn: text("purchased_on").notNull(),
  source: text("source").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** Business running costs: transport, rent, electricity, airtime and so on. */
export const expenses = pgTable("expenses", {
  id: serial("id").primaryKey(),
  batchId: uuid("batch_id").references(() => saleBatches.id),
  category: text("category").notNull(),
  amountCents: integer("amount_cents").notNull(),
  paymentMethod: text("payment_method").notNull().default("cash"),
  spentOn: text("spent_on").notNull(),
  note: text("note").notNull().default(""),
  source: text("source").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** Stock changes that are not sales or purchases: damaged, expired, customer returns, counts. */
export const adjustments = pgTable("adjustments", {
  id: serial("id").primaryKey(),
  batchId: uuid("batch_id").references(() => saleBatches.id),
  productId: text("product_id").notNull().references(() => products.id),
  /** Signed: negative removes stock (damaged), positive adds it back (customer return). */
  quantity: integer("quantity").notNull(),
  reason: text("reason").notNull(), // damaged | expired | returned | count
  adjustedOn: text("adjusted_on").notNull(),
  note: text("note").notNull().default(""),
  source: text("source").notNull(),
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
  orderedOn: text("ordered_on").notNull().default(""),
  expectedOn: text("expected_on").notNull().default(""),
  receivedOn: text("received_on"),
  /** What actually arrived, per product. Shortfalls lower the supplier's fill rate. */
  receivedItems: jsonb("received_items").$type<{ productId: string; quantity: number }[]>(),
  rating: integer("rating"), // 1 to 5, the trader's view of the delivery
  feedback: text("feedback"),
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
  /** assessed -> submitted -> accepted | withdrawn (all simulated). */
  status: text("status").notNull().default("assessed"),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** Every consent change is a new row, so there is a full history of what the trader agreed to. */
export const consents = pgTable("consents", {
  id: serial("id").primaryKey(),
  scope: text("scope").notNull(), // ecocash_history | share_profile_with_lender
  granted: boolean("granted").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});

/** Requests for help or disputes about simulated financing. */
export const helpRequests = pgTable("help_requests", {
  id: serial("id").primaryKey(),
  financingId: integer("financing_id"),
  message: text("message").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().default(sql`now()`),
});
