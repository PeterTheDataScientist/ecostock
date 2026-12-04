/**
 * Data access and the write-side business rules. Reads return plain objects;
 * writes that touch stock run inside a transaction so stock and sales can never
 * disagree (for example if two sales arrive at once).
 */
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { CATALOG_BY_ID, SUPPLIERS_BY_ID } from "../shared/catalog";
import { forecastProduct, toDailySeries, type ForecastResult } from "../shared/forecast";
import { quoteSupplier, type BasketItem } from "../shared/suppliers";
import type { ConfirmSalesRequest } from "../shared/schemas";
import { addDays, shopDate } from "./clock";
import type { Db } from "./db/client";
import { ecocashReceipts, financingRequests, orders, products, saleBatches, sales } from "./db/schema";
import { AppError } from "./errors";

export type ProductRow = typeof products.$inferSelect;

export async function listProducts(db: Db): Promise<ProductRow[]> {
  return db.select().from(products).orderBy(products.name);
}

/** Daily units sold per product for the last `days` days, ending today. */
export async function dailySalesByProduct(db: Db, today: string, days: number): Promise<Map<string, number[]>> {
  const from = addDays(today, -(days - 1));
  const rows = await db
    .select({ productId: sales.productId, date: sales.soldOn, quantity: sql<number>`sum(${sales.quantity})::int` })
    .from(sales)
    .where(gte(sales.soldOn, from))
    .groupBy(sales.productId, sales.soldOn);
  const byProduct = new Map<string, { date: string; quantity: number }[]>();
  for (const r of rows) {
    const list = byProduct.get(r.productId) ?? [];
    list.push({ date: r.date, quantity: Number(r.quantity) });
    byProduct.set(r.productId, list);
  }
  const result = new Map<string, number[]>();
  for (const p of await listProducts(db)) {
    result.set(p.id, toDailySeries(byProduct.get(p.id) ?? [], today, days));
  }
  return result;
}

export interface ProductForecast extends ForecastResult {
  productId: string;
  name: string;
  unit: string;
  stockQty: number;
  packSize: number;
  leadTimeDays: number;
  priceCents: number;
}

export async function forecastAll(db: Db, now: Date): Promise<ProductForecast[]> {
  const today = shopDate(now);
  // 15 days ending today; today is still in progress, so it is dropped below.
  const series = await dailySalesByProduct(db, today, 15);
  const rows = await listProducts(db);
  return rows.map((p) => ({
    productId: p.id,
    name: p.name,
    unit: p.unit,
    stockQty: p.stockQty,
    packSize: p.packSize,
    leadTimeDays: p.leadTimeDays,
    priceCents: p.priceCents,
    ...forecastProduct({
      dailySales: (series.get(p.id) ?? []).slice(0, -1),
      currentStock: p.stockQty,
      leadTimeDays: p.leadTimeDays,
      packSize: p.packSize,
      coverDays: CATALOG_BY_ID.get(p.id)?.coverDays ?? 7,
      windowDays: 14,
    }),
  }));
}

export async function dashboard(db: Db, now: Date) {
  const today = shopDate(now);
  const from = addDays(today, -6);
  const byDay = await db
    .select({
      date: sales.soldOn,
      revenueCents: sql<number>`sum(${sales.totalCents})::int`,
      units: sql<number>`sum(${sales.quantity})::int`,
    })
    .from(sales)
    .where(gte(sales.soldOn, from))
    .groupBy(sales.soldOn);
  const map = new Map(byDay.map((r) => [r.date, r]));
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(from, i);
    const r = map.get(date);
    return { date, revenueCents: Number(r?.revenueCents ?? 0), units: Number(r?.units ?? 0) };
  });
  const forecasts = await forecastAll(db, now);
  const alerts = forecasts
    .filter((f) => f.status === "out" || f.status === "reorder_now" || f.status === "reorder_soon")
    .sort((a, b) => (a.daysRemaining ?? 0) - (b.daysRemaining ?? 0));
  const todayRow = last7Days[last7Days.length - 1]!;
  return {
    today,
    todayRevenueCents: todayRow.revenueCents,
    todayUnits: todayRow.units,
    weekRevenueCents: last7Days.reduce((a, d) => a + d.revenueCents, 0),
    stockValueCents: forecasts.reduce((a, f) => a + f.stockQty * f.priceCents, 0),
    last7Days,
    stock: forecasts,
    alerts,
    recentSales: await recentSales(db, 8),
  };
}

export async function recentSales(db: Db, limit: number) {
  const rows = await db
    .select({
      id: sales.id,
      productId: sales.productId,
      name: products.name,
      quantity: sales.quantity,
      totalCents: sales.totalCents,
      soldOn: sales.soldOn,
      source: sales.source,
      createdAt: sales.createdAt,
    })
    .from(sales)
    .innerJoin(products, eq(products.id, sales.productId))
    .orderBy(desc(sales.createdAt), desc(sales.id))
    .limit(limit);
  return rows;
}

/**
 * Record a confirmed sale. Idempotent on batchId: repeating the same request
 * (a double tap, a retry after a dropped connection) returns the original
 * result instead of selling the stock twice.
 */
export async function confirmSales(db: Db, req: ConfirmSalesRequest, now: Date) {
  const today = shopDate(now);
  // Merge duplicate lines ("bread 2 ... bread 3") before touching stock.
  const merged = new Map<string, number>();
  for (const item of req.items) merged.set(item.productId, (merged.get(item.productId) ?? 0) + item.quantity);

  return db.transaction(async (tx) => {
    const existing = await tx.select().from(saleBatches).where(eq(saleBatches.id, req.batchId));
    if (existing.length > 0) {
      const lines = await tx.select().from(sales).where(eq(sales.batchId, req.batchId));
      return { batchId: req.batchId, duplicate: true, lines };
    }

    const ids = [...merged.keys()];
    const rows = await tx.select().from(products).where(inArray(products.id, ids));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const problems: string[] = [];
    for (const [productId, qty] of merged) {
      const p = byId.get(productId);
      if (!p) problems.push(`Unknown product: ${productId}`);
      else if (p.stockQty < qty) problems.push(`Only ${p.stockQty} ${p.name} in stock, cannot sell ${qty}.`);
    }
    if (problems.length) throw new AppError(409, problems.join(" "), { problems });

    await tx.insert(saleBatches).values({ id: req.batchId, rawText: req.rawText, source: req.source });
    const inserted = [];
    for (const [productId, qty] of merged) {
      const p = byId.get(productId)!;
      // Guarded decrement: the WHERE clause re-checks stock inside the transaction.
      const updated = await tx
        .update(products)
        .set({ stockQty: sql`${products.stockQty} - ${qty}`, updatedAt: now })
        .where(and(eq(products.id, productId), gte(products.stockQty, qty)))
        .returning({ stockQty: products.stockQty });
      if (updated.length === 0) throw new AppError(409, `Stock for ${p.name} changed, please try again.`);
      const [line] = await tx
        .insert(sales)
        .values({
          batchId: req.batchId,
          productId,
          quantity: qty,
          unitPriceCents: p.priceCents,
          totalCents: qty * p.priceCents,
          soldOn: today,
          source: req.source,
          createdAt: now,
        })
        .returning();
      inserted.push({ ...line!, stockAfter: updated[0]!.stockQty });
    }
    return { batchId: req.batchId, duplicate: false, lines: inserted };
  });
}

export async function receiptsSeries(db: Db, now: Date, days: number): Promise<number[]> {
  const today = shopDate(now);
  const from = addDays(today, -days);
  const rows = await db
    .select({ date: ecocashReceipts.receivedOn, cents: sql<number>`sum(${ecocashReceipts.amountCents})::int` })
    .from(ecocashReceipts)
    .where(gte(ecocashReceipts.receivedOn, from))
    .groupBy(ecocashReceipts.receivedOn);
  const map = new Map(rows.map((r) => [r.date, Number(r.cents)]));
  // Complete days only: from `days` days ago up to yesterday.
  return Array.from({ length: days }, (_, i) => map.get(addDays(from, i)) ?? 0);
}

export async function placeOrder(db: Db, supplierId: string, basket: BasketItem[], financingId?: number) {
  const supplier = SUPPLIERS_BY_ID.get(supplierId);
  if (!supplier) throw new AppError(404, "Unknown supplier");
  const quote = quoteSupplier(supplier, basket);
  if (!quote.complete) {
    throw new AppError(422, `${supplier.name} does not stock: ${quote.missing.map((id) => CATALOG_BY_ID.get(id)?.name ?? id).join(", ")}`);
  }
  const [order] = await db
    .insert(orders)
    .values({
      supplierId,
      items: quote.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitCostCents: l.unitCostCents })),
      subtotalCents: quote.subtotalCents,
      deliveryCents: quote.deliveryCents,
      totalCents: quote.totalCents,
      financingId: financingId ?? null,
    })
    .returning();
  return order!;
}

/** Mark an order delivered and add its items to stock. Safe to call twice. */
export async function receiveOrder(db: Db, orderId: number, now: Date) {
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId));
    if (!order) throw new AppError(404, "Order not found");
    if (order.status === "received") return { order, alreadyReceived: true };
    for (const item of order.items) {
      await tx
        .update(products)
        .set({ stockQty: sql`${products.stockQty} + ${item.quantity}`, updatedAt: now })
        .where(eq(products.id, item.productId));
    }
    const [updated] = await tx
      .update(orders)
      .set({ status: "received", receivedAt: now })
      .where(eq(orders.id, orderId))
      .returning();
    return { order: updated!, alreadyReceived: false };
  });
}

export async function listOrders(db: Db) {
  return db.select().from(orders).orderBy(desc(orders.createdAt)).limit(20);
}

export async function saveFinancing(db: Db, row: typeof financingRequests.$inferInsert) {
  const [saved] = await db.insert(financingRequests).values(row).returning();
  return saved!;
}
