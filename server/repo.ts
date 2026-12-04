/**
 * Data access and the write-side business rules (the "imperative shell"
 * around the pure rules in shared/). Reads return plain objects; every write
 * that touches stock runs inside one database transaction, so stock, sales,
 * purchases and adjustments can never disagree.
 */
import { and, asc, desc, eq, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { CATALOG_BY_ID, SUPPLIERS, SUPPLIERS_BY_ID } from "../shared/catalog";
import { forecastProduct, toDailySeries, weekdayFactors, type ForecastResult } from "../shared/forecast";
import { financedOrderProblem, financedOrderSplit, PAID_BY_BANK, POLICY } from "../shared/financing";
import { buildHealthProfile, type HealthProfile } from "../shared/health";
import { econetValue, repaymentRecord } from "../shared/partner";
import { analysePerformance, type Performance } from "../shared/performance";
import type { ConfirmRecordsRequest } from "../shared/schemas";
import { quoteSupplier, supplierPerformance, type BasketItem, type DeliveryRecord, type SupplierPerformance } from "../shared/suppliers";
import { weekdayOf, daysBetween } from "../shared/dates";
import { addDays, shopDate } from "./clock";
import type { Db } from "./db/client";
import {
  adjustments,
  consents,
  ecocashReceipts,
  expenses,
  financingRequests,
  helpRequests,
  orders,
  products,
  purchases,
  saleBatches,
  sales,
} from "./db/schema";
import { AppError } from "./errors";

export type ProductRow = typeof products.$inferSelect;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function listProducts(db: Db | Tx): Promise<ProductRow[]> {
  return db.select().from(products).orderBy(products.name);
}

/** Daily units sold per product for the last `days` days, ending today (zero-filled). */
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
    list.push({ date: r.date, quantity: Math.max(0, Number(r.quantity)) });
    byProduct.set(r.productId, list);
  }
  const result = new Map<string, number[]>();
  for (const p of await listProducts(db)) result.set(p.id, toDailySeries(byProduct.get(p.id) ?? [], today, days));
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
  costCents: number;
}

export async function forecastAll(db: Db, now: Date): Promise<ProductForecast[]> {
  const today = shopDate(now);
  // 29 days ending today. Today is still in progress, so it is dropped: the
  // last 14 complete days drive the average, all 28 drive the weekday pattern.
  const series = await dailySalesByProduct(db, today, 29);
  const yesterday = addDays(today, -1);
  const rows = await listProducts(db);
  return rows.map((p) => {
    const complete = (series.get(p.id) ?? []).slice(0, -1);
    return {
      productId: p.id,
      name: p.name,
      unit: p.unit,
      stockQty: p.stockQty,
      packSize: p.packSize,
      leadTimeDays: p.leadTimeDays,
      priceCents: p.priceCents,
      costCents: p.costCents,
      ...forecastProduct({
        dailySales: complete,
        currentStock: p.stockQty,
        leadTimeDays: p.leadTimeDays,
        packSize: p.packSize,
        coverDays: CATALOG_BY_ID.get(p.id)?.coverDays ?? 7,
        windowDays: 14,
        weekdayFactors: weekdayFactors(complete, yesterday),
        todayWeekday: weekdayOf(today),
      }),
    };
  });
}

/* ------------------------------------------------------------------ records */

export interface ActivityItem {
  kind: "sale" | "purchase" | "expense" | "adjustment";
  id: number;
  date: string;
  label: string;
  quantity: number | null;
  amountCents: number;
  paymentMethod: string | null;
  source: string;
  createdAt: Date;
}

const ADJUSTMENT_LABEL: Record<string, string> = { damaged: "Damaged", expired: "Expired", returned: "Customer return", count: "Stock count" };

/** Latest records of every kind, newest first: the shop's day book. */
export async function recentActivity(db: Db, limit: number): Promise<ActivityItem[]> {
  const [s, p, e, a] = await Promise.all([
    db
      .select({ id: sales.id, date: sales.soldOn, name: products.name, quantity: sales.quantity, total: sales.totalCents, pay: sales.paymentMethod, source: sales.source, createdAt: sales.createdAt })
      .from(sales)
      .innerJoin(products, eq(products.id, sales.productId))
      .orderBy(desc(sales.createdAt), desc(sales.id))
      .limit(limit),
    db
      .select({ id: purchases.id, date: purchases.purchasedOn, name: products.name, quantity: purchases.quantity, total: purchases.totalCents, pay: purchases.paymentMethod, source: purchases.source, createdAt: purchases.createdAt })
      .from(purchases)
      .innerJoin(products, eq(products.id, purchases.productId))
      .orderBy(desc(purchases.createdAt), desc(purchases.id))
      .limit(limit),
    db.select().from(expenses).orderBy(desc(expenses.createdAt), desc(expenses.id)).limit(limit),
    db
      .select({ id: adjustments.id, date: adjustments.adjustedOn, name: products.name, quantity: adjustments.quantity, reason: adjustments.reason, source: adjustments.source, createdAt: adjustments.createdAt, cost: products.costCents })
      .from(adjustments)
      .innerJoin(products, eq(products.id, adjustments.productId))
      .orderBy(desc(adjustments.createdAt), desc(adjustments.id))
      .limit(limit),
  ]);
  const items: ActivityItem[] = [
    ...s.map((r) => ({
      kind: "sale" as const,
      id: r.id,
      date: r.date,
      label: r.quantity < 0 ? `Refund: ${r.name}` : r.name,
      quantity: r.quantity,
      amountCents: r.total,
      paymentMethod: r.pay,
      source: r.source,
      createdAt: r.createdAt,
    })),
    ...p.map((r) => ({ kind: "purchase" as const, id: r.id, date: r.date, label: r.name, quantity: r.quantity, amountCents: r.total, paymentMethod: r.pay, source: r.source, createdAt: r.createdAt })),
    ...e.map((r) => ({
      kind: "expense" as const,
      id: r.id,
      date: r.spentOn,
      label: `${r.category.charAt(0).toUpperCase()}${r.category.slice(1)}${r.note ? `: ${r.note}` : ""}`,
      quantity: null,
      amountCents: r.amountCents,
      paymentMethod: r.paymentMethod,
      source: r.source,
      createdAt: r.createdAt,
    })),
    ...a.map((r) => ({
      kind: "adjustment" as const,
      id: r.id,
      date: r.date,
      label: `${ADJUSTMENT_LABEL[r.reason] ?? r.reason}: ${r.name}`,
      quantity: r.quantity,
      amountCents: r.reason === "returned" ? 0 : Math.abs(r.quantity) * r.cost,
      paymentMethod: null,
      source: r.source,
      createdAt: r.createdAt,
    })),
  ];
  return items.sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime() || y.id - x.id).slice(0, limit);
}

/** Stock change of one entry: sales and losses take stock out, purchases and returns put it back. */
function stockDelta(e: ConfirmRecordsRequest["entries"][number]): number {
  if (e.type === "sale") return -e.quantity;
  if (e.type === "purchase") return e.quantity;
  if (e.type === "adjustment") return e.reason === "returned" ? e.quantity : -e.quantity;
  return 0;
}

/**
 * Weighted average cost: when new stock arrives at a different price, the
 * cost of every unit on the shelf becomes the average of old and new. This is
 * the standard way small retailers value stock and keeps profit honest.
 */
export function weightedCost(stockQty: number, oldCostCents: number, addQty: number, addUnitCostCents: number): number {
  const onShelf = Math.max(0, stockQty);
  if (onShelf + addQty <= 0) return addUnitCostCents;
  return Math.round((onShelf * oldCostCents + addQty * addUnitCostCents) / (onShelf + addQty));
}

async function batchSummary(tx: Db | Tx, batchId: string) {
  const [s, p, e, a] = await Promise.all([
    tx.select().from(sales).where(eq(sales.batchId, batchId)),
    tx.select().from(purchases).where(eq(purchases.batchId, batchId)),
    tx.select().from(expenses).where(eq(expenses.batchId, batchId)),
    tx.select().from(adjustments).where(eq(adjustments.batchId, batchId)),
  ]);
  const realSales = s.filter((r) => r.quantity > 0);
  return {
    counts: { sales: realSales.length, purchases: p.length, expenses: e.length, adjustments: a.length },
    totals: {
      salesCents: s.reduce((acc, r) => acc + r.totalCents, 0),
      purchasesCents: p.reduce((acc, r) => acc + r.totalCents, 0),
      expensesCents: e.reduce((acc, r) => acc + r.amountCents, 0),
    },
  };
}

/**
 * Save a confirmed set of records. Idempotent on batchId: repeating the same
 * request (a double tap, a retry after a dropped connection, an offline queue
 * syncing twice) returns the original result instead of recording twice.
 */
export async function confirmRecords(db: Db, req: ConfirmRecordsRequest, now: Date) {
  const today = shopDate(now);
  return db.transaction(async (tx) => {
    // Claim the idempotency key first. If two copies of the same batch arrive at
    // the same moment (double tap, offline resync), the second INSERT waits on the
    // unique key until the first commits, then inserts nothing and is answered as a
    // duplicate. If the first fails and rolls back, the second goes ahead normally.
    const claimed = await tx
      .insert(saleBatches)
      .values({ id: req.batchId, rawText: req.rawText, source: req.source, createdAt: now })
      .onConflictDoNothing()
      .returning({ id: saleBatches.id });
    if (claimed.length === 0) {
      return { batchId: req.batchId, duplicate: true, ...(await batchSummary(tx, req.batchId)), stock: [] as { productId: string; name: string; stockAfter: number }[] };
    }

    const productIds = [...new Set(req.entries.flatMap((e) => ("productId" in e ? [e.productId] : [])))];
    const rows = productIds.length ? await tx.select().from(products).where(inArray(products.id, productIds)) : [];
    const byId = new Map(rows.map((r) => [r.id, r]));
    const problems: string[] = [];
    const delta = new Map<string, number>();
    for (const e of req.entries) {
      if (e.type === "adjustment" && e.reason === "count") problems.push("Use the stock count on the Stock page to correct a shelf count.");
      if (!("productId" in e)) continue;
      if (!byId.has(e.productId)) problems.push(`Unknown product: ${e.productId}`);
      delta.set(e.productId, (delta.get(e.productId) ?? 0) + stockDelta(e));
    }
    for (const [productId, d] of delta) {
      const p = byId.get(productId);
      if (p && p.stockQty + d < 0) problems.push(`Only ${p.stockQty} ${p.name} in stock, so these records would leave ${p.stockQty + d}.`);
    }
    if (problems.length) throw new AppError(409, [...new Set(problems)].join(" "), { problems: [...new Set(problems)] });


    // Running cost per product, so several purchases in one batch average correctly.
    const cost = new Map(rows.map((r) => [r.id, { stock: r.stockQty, cost: r.costCents }]));
    for (const e of req.entries) {
      if (e.type === "sale") {
        const p = byId.get(e.productId)!;
        await tx.insert(sales).values({
          batchId: req.batchId,
          productId: e.productId,
          quantity: e.quantity,
          unitPriceCents: p.priceCents,
          totalCents: e.quantity * p.priceCents,
          soldOn: today,
          source: req.source,
          paymentMethod: e.paymentMethod,
          createdAt: now,
        });
      } else if (e.type === "purchase") {
        const c = cost.get(e.productId)!;
        c.cost = weightedCost(c.stock, c.cost, e.quantity, e.unitCostCents);
        c.stock += e.quantity;
        const supplier = e.supplierName ? SUPPLIERS.find((s) => s.name.toLowerCase().includes(e.supplierName!.toLowerCase().split(" ")[0]!)) : undefined;
        await tx.insert(purchases).values({
          batchId: req.batchId,
          productId: e.productId,
          quantity: e.quantity,
          unitCostCents: e.unitCostCents,
          totalCents: e.quantity * e.unitCostCents,
          supplierId: supplier?.id ?? null,
          paymentMethod: e.paymentMethod,
          purchasedOn: today,
          source: req.source,
          createdAt: now,
        });
      } else if (e.type === "expense") {
        await tx.insert(expenses).values({
          batchId: req.batchId,
          category: e.category,
          amountCents: e.amountCents,
          paymentMethod: e.paymentMethod,
          spentOn: today,
          note: e.note,
          source: req.source,
          createdAt: now,
        });
      } else {
        const p = byId.get(e.productId)!;
        await tx.insert(adjustments).values({
          batchId: req.batchId,
          productId: e.productId,
          quantity: stockDelta(e),
          reason: e.reason,
          adjustedOn: today,
          source: req.source,
          createdAt: now,
        });
        if (e.reason === "returned") {
          // A customer return is a refund: a negative sale, so revenue and units sold stay true.
          await tx.insert(sales).values({
            batchId: req.batchId,
            productId: e.productId,
            quantity: -e.quantity,
            unitPriceCents: p.priceCents,
            totalCents: -e.quantity * p.priceCents,
            soldOn: today,
            source: req.source,
            paymentMethod: "cash",
            createdAt: now,
          });
        }
      }
    }

    const stock: { productId: string; name: string; stockAfter: number }[] = [];
    for (const [productId, d] of delta) {
      const p = byId.get(productId)!;
      const newCost = cost.get(productId)!.cost;
      // Guarded update: the WHERE clause re-checks stock inside the transaction.
      const updated = await tx
        .update(products)
        .set({ stockQty: sql`${products.stockQty} + ${d}`, costCents: newCost, updatedAt: now })
        .where(and(eq(products.id, productId), gte(sql`${products.stockQty} + ${d}`, 0)))
        .returning({ stockQty: products.stockQty });
      if (updated.length === 0) throw new AppError(409, `Stock for ${p.name} changed, please try again.`);
      stock.push({ productId, name: p.name, stockAfter: updated[0]!.stockQty });
    }
    return { batchId: req.batchId, duplicate: false, ...(await batchSummary(tx, req.batchId)), stock };
  });
}

/** Stock take: set the shelf count and record the difference as an adjustment. */
export async function countStock(db: Db, productId: string, countedQty: number, now: Date) {
  return db.transaction(async (tx) => {
    const [p] = await tx.select().from(products).where(eq(products.id, productId));
    if (!p) throw new AppError(404, "Unknown product");
    const difference = countedQty - p.stockQty;
    if (difference !== 0) {
      await tx.insert(adjustments).values({
        productId,
        quantity: difference,
        reason: "count",
        adjustedOn: shopDate(now),
        note: `Counted ${countedQty}, records said ${p.stockQty}`,
        source: "manual",
        createdAt: now,
      });
      await tx.update(products).set({ stockQty: countedQty, updatedAt: now }).where(eq(products.id, productId));
    }
    return { productId, name: p.name, before: p.stockQty, after: countedQty, difference };
  });
}

/* ------------------------------------------------------------- performance */

export async function performance(db: Db, now: Date, days: number, opts: { endYesterday?: boolean } = {}): Promise<Performance> {
  const today = shopDate(now);
  const to = opts.endYesterday ? addDays(today, -1) : today;
  const from = addDays(to, -(days - 1));
  const [s, p, e, a, prods] = await Promise.all([
    db.select().from(sales).where(and(gte(sales.soldOn, from), lte(sales.soldOn, to))),
    db.select().from(purchases).where(and(gte(purchases.purchasedOn, from), lte(purchases.purchasedOn, to))),
    db.select().from(expenses).where(and(gte(expenses.spentOn, from), lte(expenses.spentOn, to))),
    db.select().from(adjustments).where(and(gte(adjustments.adjustedOn, from), lte(adjustments.adjustedOn, to))),
    listProducts(db),
  ]);
  return analysePerformance({
    days,
    from,
    to,
    sales: s.map((r) => ({ date: r.soldOn, productId: r.productId, quantity: r.quantity, totalCents: r.totalCents, paymentMethod: r.paymentMethod })),
    purchases: p.map((r) => ({ date: r.purchasedOn, productId: r.productId, quantity: r.quantity, totalCents: r.totalCents })),
    expenses: e.map((r) => ({ date: r.spentOn, category: r.category, amountCents: r.amountCents })),
    adjustments: a.map((r) => ({ date: r.adjustedOn, productId: r.productId, quantity: r.quantity, reason: r.reason })),
    products: prods.map((r) => ({ id: r.id, name: r.name, priceCents: r.priceCents, costCents: r.costCents, stockQty: r.stockQty })),
  });
}

export async function dashboard(db: Db, now: Date) {
  const today = shopDate(now);
  const from = addDays(today, -6);
  const byDay = await db
    .select({ date: sales.soldOn, revenueCents: sql<number>`sum(${sales.totalCents})::int`, units: sql<number>`sum(${sales.quantity})::int` })
    .from(sales)
    .where(gte(sales.soldOn, from))
    .groupBy(sales.soldOn);
  const map = new Map(byDay.map((r) => [r.date, r]));
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(from, i);
    const r = map.get(date);
    return { date, revenueCents: Number(r?.revenueCents ?? 0), units: Number(r?.units ?? 0) };
  });
  const [forecasts, week, activity, loan] = await Promise.all([forecastAll(db, now), performance(db, now, 7), recentActivity(db, 8), activeFinancing(db, now)]);
  const alerts = forecasts
    .filter((f) => f.status === "out" || f.status === "reorder_now" || f.status === "reorder_soon")
    .sort((a, b) => (a.daysRemaining ?? 0) - (b.daysRemaining ?? 0));
  const todayRow = last7Days[last7Days.length - 1]!;
  return {
    today,
    todayRevenueCents: todayRow.revenueCents,
    todayUnits: todayRow.units,
    weekRevenueCents: week.revenueCents,
    weekGrossProfitCents: week.grossProfitCents,
    weekNetProfitCents: week.netProfitCents,
    weekExpensesCents: week.expensesCents,
    weekByPayment: week.byPayment,
    stockValueCents: forecasts.reduce((a, f) => a + f.stockQty * f.priceCents, 0),
    stockValueAtCostCents: forecasts.reduce((a, f) => a + f.stockQty * f.costCents, 0),
    last7Days,
    stock: forecasts,
    alerts,
    recentActivity: activity,
    financing: loan ? { balanceCents: loan.balanceCents, nextDue: loan.nextDue, reminders: loan.reminders } : null,
  };
}

/* ------------------------------------------------------- orders, suppliers */

export async function deliveryHistory(db: Db): Promise<Map<string, SupplierPerformance>> {
  const rows = await db.select().from(orders).where(eq(orders.status, "received"));
  const records: DeliveryRecord[] = rows.map((o) => ({
    supplierId: o.supplierId,
    expectedOn: o.expectedOn,
    receivedOn: o.receivedOn,
    ordered: o.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    received: o.receivedItems,
    rating: o.rating,
  }));
  return supplierPerformance(records, SUPPLIERS.map((s) => s.id));
}

/** How an order was paid. A stock-loan order is paid to the supplier by the bank, topped up by the trader. */
export type OrderPayment = { paidBy: "bank" | "trader"; note: string | null; bankPaysCents: number; traderPaysCents: number };

function orderPayment(totalCents: number, loanApprovedCents: number | null): OrderPayment {
  if (loanApprovedCents === null) return { paidBy: "trader", note: null, bankPaysCents: 0, traderPaysCents: totalCents };
  return { paidBy: "bank", note: PAID_BY_BANK, ...financedOrderSplit(totalCents, loanApprovedCents) };
}

export async function placeOrder(db: Db, supplierId: string, basket: BasketItem[], now: Date, financingId?: number) {
  const supplier = SUPPLIERS_BY_ID.get(supplierId);
  if (!supplier) throw new AppError(404, "Unknown supplier");
  const quote = quoteSupplier(supplier, basket);
  if (!quote.complete) {
    throw new AppError(422, `${supplier.name} does not stock: ${quote.missing.map((id) => CATALOG_BY_ID.get(id)?.name ?? id).join(", ")}`);
  }
  const today = shopDate(now);
  const values = {
    supplierId,
    items: quote.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitCostCents: l.unitCostCents })),
    subtotalCents: quote.subtotalCents,
    deliveryCents: quote.deliveryCents,
    totalCents: quote.totalCents,
    orderedOn: today,
    expectedOn: addDays(today, supplier.leadTimeDays),
    createdAt: now,
  };
  if (!financingId) {
    const [order] = await db.insert(orders).values({ ...values, financingId: null }).returning();
    return { ...order!, supplierName: supplier.name, payment: orderPayment(order!.totalCents, null) };
  }
  return db.transaction(async (tx) => {
    // Lock the loan, so two taps on "Order with my stock loan" cannot both spend it.
    const [loan] = await tx.select().from(financingRequests).where(eq(financingRequests.id, financingId)).for("update");
    if (!loan) throw new AppError(422, "That financing offer has not been accepted.");
    const [placed] = await tx.select({ n: sql<number>`count(*)::int` }).from(orders).where(eq(orders.financingId, financingId));
    const problem = financedOrderProblem({
      loanStatus: loan.status,
      orderTotalCents: quote.totalCents,
      approvedCents: loan.approvedCents,
      ownContributionCents: loan.ownContributionCents,
      ordersAlreadyPlaced: Number(placed?.n ?? 0),
    });
    if (problem) throw new AppError(problem.status, problem.message);
    const [order] = await tx.insert(orders).values({ ...values, financingId }).returning();
    return { ...order!, supplierName: supplier.name, payment: orderPayment(order!.totalCents, loan.approvedCents) };
  });
}

export interface ReceiveInput {
  items?: { productId: string; quantity: number }[];
  rating?: number;
  feedback?: string;
}

/**
 * Mark an order delivered. What actually arrived goes into stock and into
 * purchases (at the order's unit cost); the delivery fee is a transport
 * expense. Shortfalls and lateness feed the supplier's reliability score.
 * Safe to call twice.
 */
export async function receiveOrder(db: Db, orderId: number, input: ReceiveInput, now: Date) {
  const today = shopDate(now);
  return db.transaction(async (tx) => {
    // Lock the order row, so two people marking the same delivery at once cannot add the stock twice.
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!order) throw new AppError(404, "Order not found");
    if (order.status === "received") return { order, alreadyReceived: true, onTime: order.receivedOn! <= order.expectedOn, fillRatePct: fillPct(order) };

    const ordered = new Map(order.items.map((i) => [i.productId, i]));
    const received = (input.items ?? order.items.map((i) => ({ productId: i.productId, quantity: i.quantity }))).filter((r) => ordered.has(r.productId));
    for (const r of received) {
      if (r.quantity > ordered.get(r.productId)!.quantity * 2) throw new AppError(422, "Received quantity is far above what was ordered. Please check the numbers.");
    }
    const prods = await tx.select().from(products).where(inArray(products.id, received.map((r) => r.productId)));
    const byId = new Map(prods.map((p) => [p.id, p]));
    const supplier = SUPPLIERS_BY_ID.get(order.supplierId);
    for (const r of received) {
      if (r.quantity <= 0) continue;
      const line = ordered.get(r.productId)!;
      const p = byId.get(r.productId)!;
      await tx
        .update(products)
        .set({
          stockQty: sql`${products.stockQty} + ${r.quantity}`,
          costCents: weightedCost(p.stockQty, p.costCents, r.quantity, line.unitCostCents),
          updatedAt: now,
        })
        .where(eq(products.id, r.productId));
      await tx.insert(purchases).values({
        productId: r.productId,
        quantity: r.quantity,
        unitCostCents: line.unitCostCents,
        totalCents: r.quantity * line.unitCostCents,
        supplierId: order.supplierId,
        orderId: order.id,
        paymentMethod: order.financingId ? "other" : "cash",
        purchasedOn: today,
        source: "order",
        createdAt: now,
      });
    }
    if (order.deliveryCents > 0) {
      await tx.insert(expenses).values({
        category: "transport",
        amountCents: order.deliveryCents,
        paymentMethod: order.financingId ? "other" : "cash",
        spentOn: today,
        note: `Delivery from ${supplier?.name ?? order.supplierId}`,
        source: "order",
        createdAt: now,
      });
    }
    const [updated] = await tx
      .update(orders)
      .set({ status: "received", receivedAt: now, receivedOn: today, receivedItems: received, rating: input.rating ?? null, feedback: input.feedback ?? null })
      .where(eq(orders.id, orderId))
      .returning();
    return { order: updated!, alreadyReceived: false, onTime: today <= order.expectedOn, fillRatePct: fillPct(updated!) };
  });
}

function fillPct(o: typeof orders.$inferSelect): number | null {
  if (!o.receivedItems) return null;
  const ordered = o.items.reduce((a, i) => a + i.quantity, 0);
  const got = o.receivedItems.reduce((a, i) => a + Math.min(i.quantity, o.items.find((x) => x.productId === i.productId)?.quantity ?? 0), 0);
  return ordered ? Math.round((got / ordered) * 100) : null;
}

/**
 * Orders with post-delivery tracking: on time or late, how much of the order
 * arrived, and sell-through (share of the delivered units sold since).
 */
export async function listOrders(db: Db, now: Date) {
  const rows = await db.select().from(orders).orderBy(desc(orders.createdAt), desc(orders.id)).limit(20);
  const loanIds = [...new Set(rows.map((o) => o.financingId).filter((id): id is number => id !== null))];
  const loans = loanIds.length ? await db.select({ id: financingRequests.id, approvedCents: financingRequests.approvedCents }).from(financingRequests).where(inArray(financingRequests.id, loanIds)) : [];
  const approvedByLoan = new Map(loans.map((l) => [l.id, l.approvedCents]));
  // Sell-through counts the units sold after the delivery arrived (by time, so sales
  // earlier on the delivery day are not credited to it).
  const arrivedAt = (o: (typeof rows)[number]) => o.receivedAt ?? new Date(`${o.receivedOn}T00:00:00+02:00`);
  const received = rows.filter((o) => o.receivedOn);
  const earliest = received.map(arrivedAt).sort((a, b) => a.getTime() - b.getTime())[0];
  const soldRows = earliest
    ? await db
        .select({ productId: sales.productId, at: sales.createdAt, quantity: sales.quantity })
        .from(sales)
        .where(gte(sales.createdAt, earliest))
    : [];
  const today = shopDate(now);
  return rows.map((o) => {
    const supplier = SUPPLIERS_BY_ID.get(o.supplierId);
    let sellThroughPct: number | null = null;
    if (o.receivedOn && o.receivedItems) {
      const delivered = o.receivedItems.reduce((a, i) => a + i.quantity, 0);
      const sold = o.receivedItems.reduce((a, i) => {
        const from = arrivedAt(o).getTime();
        const units = soldRows.filter((r) => r.productId === i.productId && r.at.getTime() >= from).reduce((s, r) => s + Number(r.quantity), 0);
        return a + Math.min(i.quantity, Math.max(0, units));
      }, 0);
      sellThroughPct = delivered ? Math.round((sold / delivered) * 100) : null;
    }
    return {
      ...o,
      supplierName: supplier?.name ?? o.supplierId,
      onTime: o.receivedOn ? o.receivedOn <= o.expectedOn : null,
      daysLate: o.receivedOn ? Math.max(0, daysBetween(o.expectedOn, o.receivedOn)) : null,
      overdue: !o.receivedOn && o.expectedOn !== "" && today > o.expectedOn,
      fillRatePct: fillPct(o),
      sellThroughPct,
      payment: orderPayment(o.totalCents, o.financingId === null ? null : (approvedByLoan.get(o.financingId) ?? 0)),
    };
  });
}

/* ---------------------------------------------- health profile, financing */

export async function latestConsents(db: Db) {
  const rows = await db.select().from(consents).orderBy(desc(consents.createdAt), desc(consents.id));
  const latest = (scope: string) => rows.find((r) => r.scope === scope)?.granted ?? false;
  return { ecocash_history: latest("ecocash_history"), share_profile_with_lender: latest("share_profile_with_lender"), history: rows.slice(0, 20) };
}

export async function setConsent(db: Db, scope: string, granted: boolean, now: Date) {
  const current = await latestConsents(db);
  if ((current as Record<string, unknown>)[scope] !== granted) await db.insert(consents).values({ scope, granted, createdAt: now });
  return latestConsents(db);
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
  return Array.from({ length: days }, (_, i) => map.get(addDays(from, i)) ?? 0);
}

export interface ProfileContext {
  profile: HealthProfile;
  perf: Performance;
  weeklyNetCashFlowCents: number;
  existingDebtWeeklyCents: number;
  activeLoanWeeklyCents: number;
}

/**
 * Business Health Profile from the last four complete weeks of records.
 * EcoCash history is only read when the trader has switched that consent on.
 */
export async function healthProfile(db: Db, now: Date, declaredDebtWeeklyCents = 0): Promise<ProfileContext> {
  const perf = await performance(db, now, 28, { endYesterday: true });
  const today = shopDate(now);
  const from = addDays(today, -28);
  const weekly = await db
    .select({ date: sales.soldOn, cents: sql<number>`sum(${sales.totalCents})::int` })
    .from(sales)
    .where(and(gte(sales.soldOn, from), lte(sales.soldOn, addDays(today, -1))))
    .groupBy(sales.soldOn);
  const weeklySalesCents = [0, 1, 2, 3].map((w) =>
    weekly.filter((r) => {
      const d = daysBetween(from, r.date);
      return d >= w * 7 && d < w * 7 + 7;
    }).reduce((a, r) => a + Number(r.cents), 0),
  );
  const prods = await listProducts(db);
  const stockAtCost = prods.reduce((a, p) => a + p.stockQty * p.costCents, 0);
  const consent = await latestConsents(db);
  let ecocashWeeklyCents: number[] | null = null;
  if (consent.ecocash_history) {
    const daily = await receiptsSeries(db, now, 84);
    ecocashWeeklyCents = Array.from({ length: 12 }, (_, w) => daily.slice(w * 7, w * 7 + 7).reduce((a, b) => a + b, 0));
  }
  // Stock bought in the same window, and the part that arrived through supplier orders (verified evidence).
  const [bought] = await db
    .select({
      totalCents: sql<number>`coalesce(sum(${purchases.totalCents}), 0)::int`,
      confirmedCents: sql<number>`coalesce(sum(case when ${purchases.orderId} is not null then ${purchases.totalCents} else 0 end), 0)::int`,
    })
    .from(purchases)
    .where(and(gte(purchases.purchasedOn, from), lte(purchases.purchasedOn, addDays(today, -1))));
  const loan = await activeFinancing(db, now);
  const activeLoanWeeklyCents = loan && loan.balanceCents > 0 ? (loan.nextDue?.amountCents ?? 0) : 0;
  const existingDebtWeeklyCents = declaredDebtWeeklyCents + activeLoanWeeklyCents;
  const weeklyNetCashFlowCents = Math.round((perf.cashFlowCents / 28) * 7);
  const profile = buildHealthProfile({
    weeklySalesCents,
    recordDays: perf.recordDays,
    grossMarginPct: perf.grossMarginPct,
    netProfitCents: perf.netProfitCents,
    monthlyTurnover: stockAtCost > 0 ? Math.round((perf.costOfSalesCents / stockAtCost) * 10) / 10 : 0,
    weeklyNetCashFlowCents,
    existingDebtWeeklyCents,
    ecocashWeeklyCents,
    purchases: { totalCents: Number(bought?.totalCents ?? 0), confirmedCents: Number(bought?.confirmedCents ?? 0) },
  });
  return { profile, perf, weeklyNetCashFlowCents, existingDebtWeeklyCents, activeLoanWeeklyCents };
}

export async function saveFinancing(db: Db, row: typeof financingRequests.$inferInsert) {
  const [saved] = await db.insert(financingRequests).values(row).returning();
  return saved!;
}

export async function getFinancing(db: Db, id: number) {
  const [row] = await db.select().from(financingRequests).where(eq(financingRequests.id, id));
  if (!row) throw new AppError(404, "Financing request not found");
  return row;
}

export async function updateFinancing(db: Db, id: number, set: Partial<typeof financingRequests.$inferInsert>) {
  const [row] = await db.update(financingRequests).set(set).where(eq(financingRequests.id, id)).returning();
  return row!;
}

/**
 * Merge keys into the stored result in one statement. The CAIMEx wording can
 * arrive after the trader has already sent the application, so a read, change
 * and write here could wipe out the lender's decision.
 */
export async function mergeFinancingResult(db: Db, id: number, patch: Record<string, unknown>) {
  const [row] = await db
    .update(financingRequests)
    .set({ result: sql`${financingRequests.result} || ${JSON.stringify(patch)}::jsonb` })
    .where(eq(financingRequests.id, id))
    .returning();
  if (!row) throw new AppError(404, "Financing request not found");
  return row;
}

type StoredResult = {
  lender?: { schedule: { number: number; dueOn: string; amountCents: number }[]; totalRepayCents: number; approvedCents: number };
  payments?: { number: number; paidOn: string; amountCents: number }[];
};

/** The accepted (simulated) loan, with balance, next instalment and reminders. */
export async function activeFinancing(db: Db, now: Date) {
  const rows = await db
    .select()
    .from(financingRequests)
    .where(and(eq(financingRequests.status, "accepted"), isNotNull(financingRequests.acceptedAt)))
    .orderBy(desc(financingRequests.acceptedAt))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  const result = row.result as StoredResult;
  const schedule = result.lender?.schedule ?? [];
  const payments = result.payments ?? [];
  const paidNumbers = new Set(payments.map((p) => p.number));
  const paidCents = payments.reduce((a, p) => a + p.amountCents, 0);
  const totalCents = result.lender?.totalRepayCents ?? 0;
  const today = shopDate(now);
  const unpaid = schedule.filter((i) => !paidNumbers.has(i.number));
  const nextDue = unpaid[0] ?? null;
  const [placed] = await db.select().from(orders).where(eq(orders.financingId, row.id)).orderBy(desc(orders.id)).limit(1);
  const reminders: string[] = [];
  for (const i of unpaid) {
    const d = daysBetween(today, i.dueOn);
    if (d < 0) reminders.push(`Instalment ${i.number} of $${(i.amountCents / 100).toFixed(2)} was due on ${i.dueOn}. Pay it or ask for help.`);
    else if (d <= 2) reminders.push(`Instalment ${i.number} of $${(i.amountCents / 100).toFixed(2)} is due ${d === 0 ? "today" : d === 1 ? "tomorrow" : `on ${i.dueOn}`}.`);
  }
  return {
    id: row.id,
    simulated: true as const,
    approvedCents: row.approvedCents,
    ownContributionCents: row.ownContributionCents,
    /** The most one order bought with this loan may cost: the bank's part plus the trader's own money. */
    maxOrderCents: row.approvedCents + row.ownContributionCents,
    order: placed
      ? {
          id: placed.id,
          supplierName: SUPPLIERS_BY_ID.get(placed.supplierId)?.name ?? placed.supplierId,
          totalCents: placed.totalCents,
          status: placed.status,
          expectedOn: placed.expectedOn,
          receivedOn: placed.receivedOn,
          payment: orderPayment(placed.totalCents, row.approvedCents),
        }
      : null,
    totalCents,
    paidCents,
    balanceCents: Math.max(0, totalCents - paidCents),
    schedule: schedule.map((i) => ({ ...i, paid: paidNumbers.has(i.number), overdue: !paidNumbers.has(i.number) && i.dueOn < today })),
    nextDue,
    reminders,
    payments,
  };
}

export async function recordRepayment(db: Db, id: number, now: Date) {
  const row = await getFinancing(db, id);
  if (row.status !== "accepted") throw new AppError(422, "Only an accepted offer has repayments.");
  const result = row.result as StoredResult & Record<string, unknown>;
  const schedule = result.lender?.schedule ?? [];
  const payments = result.payments ?? [];
  const next = schedule.find((i) => !payments.some((p) => p.number === i.number));
  if (!next) throw new AppError(422, "This simulated loan is already fully repaid.");
  await updateFinancing(db, id, { result: { ...result, payments: [...payments, { number: next.number, paidOn: shopDate(now), amountCents: next.amountCents }] } });
  return activeFinancing(db, now);
}

/**
 * What the partner bank receives, and only with the trader's consent to share
 * the Business Health Profile. Without it the bank sees nothing but the fact
 * that consent was not given. Everything describes this one sample shop.
 */
export async function partnerView(db: Db, now: Date) {
  const today = shopDate(now);
  const consent = await latestConsents(db);
  const base = {
    simulated: true as const,
    lenderName: POLICY.lenderName,
    scope: "one sample shop" as const,
    consented: consent.share_profile_with_lender,
    ecocashHistoryShared: consent.ecocash_history,
    consentHistory: consent.history.map((c) => ({ scope: c.scope, granted: c.granted, createdAt: c.createdAt })),
  };
  if (!consent.share_profile_with_lender) return { ...base, profile: null, application: null, repayment: null, econet: null };

  const { profile } = await healthProfile(db, now);
  const loans = await db.select().from(financingRequests).orderBy(desc(financingRequests.createdAt), desc(financingRequests.id));
  type Stored = StoredResult & { application?: { weeklyInstalmentCents: number; schedule: unknown[]; recommendation: string; totalRepayCents: number } };
  // The application the bank actually received: the latest one sent with consent.
  const sent = loans.find((l) => l.consent && (l.status === "submitted" || l.status === "accepted"));
  const sentResult = sent ? (sent.result as Stored & { lender?: { note?: string; decision?: string } }) : null;
  const application = sent
    ? {
        id: sent.id,
        status: sent.status,
        preparedOn: shopDate(sent.createdAt),
        orderTotalCents: sent.orderTotalCents,
        ownContributionCents: sent.ownContributionCents,
        requestedCents: sent.requestedCents,
        approvedCents: sent.approvedCents,
        decision: sent.decision,
        profileScoreAtApplication: sent.score,
        totalRepayCents: sentResult?.lender?.totalRepayCents ?? sentResult?.application?.totalRepayCents ?? 0,
        weeks: sentResult?.lender?.schedule.length ?? 0,
      }
    : null;

  const accepted = loans.filter((l) => l.status === "accepted");
  const records = accepted.map((l) => {
    const r = l.result as StoredResult;
    return repaymentRecord(r.lender?.schedule ?? [], r.payments ?? [], today);
  });
  const active = await activeFinancing(db, now);
  const activeRecord = active ? repaymentRecord(active.schedule, active.payments, today) : null;
  const repayment = active
    ? { approvedCents: active.approvedCents, totalCents: active.totalCents, paidCents: active.paidCents, balanceCents: active.balanceCents, nextDue: active.nextDue, ...activeRecord!, order: active.order }
    : null;

  const financed = await db.select({ totalCents: orders.totalCents, financingId: orders.financingId }).from(orders).where(isNotNull(orders.financingId));
  const approvedByLoan = new Map(loans.map((l) => [l.id, l.approvedCents]));
  const to = addDays(today, -1);
  const salesRows = await db
    .select({ paymentMethod: sales.paymentMethod, totalCents: sql<number>`sum(${sales.totalCents})::int` })
    .from(sales)
    .where(and(gte(sales.soldOn, addDays(to, -27)), lte(sales.soldOn, to)))
    .groupBy(sales.paymentMethod);
  const econet = econetValue({
    sales: salesRows.map((r) => ({ paymentMethod: r.paymentMethod, totalCents: Number(r.totalCents) })),
    days: 28,
    financedOrders: financed.map((o) => financedOrderSplit(o.totalCents, approvedByLoan.get(o.financingId!) ?? 0)),
    repayments: records,
  });
  return { ...base, profile, application, repayment, econet };
}

export async function saveHelpRequest(db: Db, financingId: number | null, message: string, now: Date) {
  const [row] = await db.insert(helpRequests).values({ financingId, message, createdAt: now }).returning();
  return row!;
}

/* ---------------------------------------------------------------- export */

/** Everything recorded about this shop, for the trader to download and keep. */
export async function exportAll(db: Db) {
  const [p, s, pu, e, a, o, f, c, h] = await Promise.all([
    listProducts(db),
    db.select().from(sales).orderBy(asc(sales.soldOn), asc(sales.id)),
    db.select().from(purchases).orderBy(asc(purchases.purchasedOn), asc(purchases.id)),
    db.select().from(expenses).orderBy(asc(expenses.spentOn), asc(expenses.id)),
    db.select().from(adjustments).orderBy(asc(adjustments.adjustedOn), asc(adjustments.id)),
    db.select().from(orders).orderBy(asc(orders.id)),
    db.select().from(financingRequests).orderBy(asc(financingRequests.id)),
    db.select().from(consents).orderBy(asc(consents.id)),
    db.select().from(helpRequests).orderBy(asc(helpRequests.id)),
  ]);
  return { products: p, sales: s, purchases: pu, expenses: e, adjustments: a, orders: o, financing: f, consents: c, helpRequests: h };
}

/** One flat CSV of the day book, easy to open in Excel or Google Sheets. */
export function toCsv(data: Awaited<ReturnType<typeof exportAll>>): string {
  const names = new Map(data.products.map((p) => [p.id, p.name]));
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    // Quote, and neutralise spreadsheet formulas (CSV injection).
    const safe = /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const usd = (c: number) => (c / 100).toFixed(2);
  const lines = [["date", "type", "item", "quantity", "amount_usd", "payment", "note", "source"].join(",")];
  for (const r of data.sales) lines.push([r.soldOn, r.quantity < 0 ? "refund" : "sale", names.get(r.productId), r.quantity, usd(r.totalCents), r.paymentMethod, "", r.source].map(esc).join(","));
  for (const r of data.purchases) lines.push([r.purchasedOn, "purchase", names.get(r.productId), r.quantity, usd(r.totalCents), r.paymentMethod, r.supplierId ?? "", r.source].map(esc).join(","));
  for (const r of data.expenses) lines.push([r.spentOn, "expense", r.category, "", usd(r.amountCents), r.paymentMethod, r.note, r.source].map(esc).join(","));
  for (const r of data.adjustments) lines.push([r.adjustedOn, `adjustment:${r.reason}`, names.get(r.productId), r.quantity, "", "", r.note, r.source].map(esc).join(","));
  const header = lines.shift()!;
  return [header, ...lines.sort()].join("\n") + "\n";
}
