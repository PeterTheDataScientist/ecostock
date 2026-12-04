/**
 * Business performance: is the shop actually making money? Pure function.
 *
 * Gross profit uses the cost of what was sold (units sold x cost price), not
 * what was spent on stock this period, because stock bought today is sold over
 * the coming weeks. Cash flow is reported separately for that reason.
 * Every figure is an estimate when records are missing, and the result says so.
 */
import { CATALOG_BY_ID, type ExpenseCategory, type PaymentMethod } from "./catalog";

export interface PerfSale { date: string; productId: string; quantity: number; totalCents: number; paymentMethod: PaymentMethod | string }
export interface PerfPurchase { date: string; productId: string; quantity: number; totalCents: number }
export interface PerfExpense { date: string; category: ExpenseCategory | string; amountCents: number }
export interface PerfAdjustment { date: string; productId: string; quantity: number; reason: string }
export interface PerfProduct { id: string; name: string; priceCents: number; costCents: number; stockQty: number }

export interface ProductPerformance {
  productId: string;
  name: string;
  unitsSold: number;
  revenueCents: number;
  grossProfitCents: number;
  marginPct: number;
  /** Times the shelf was sold through in the period (units sold / units on hand). */
  turnover: number;
  /** Days the current stock lasts at this period's sales rate. */
  daysOfCover: number | null;
  costEstimated: boolean;
}

export interface Performance {
  days: number;
  from: string;
  to: string;
  revenueCents: number;
  byPayment: { cash: number; ecocash: number; other: number };
  costOfSalesCents: number;
  grossProfitCents: number;
  grossMarginPct: number;
  stockLossCents: number;
  expensesCents: number;
  expensesByCategory: Record<string, number>;
  netProfitCents: number;
  stockPurchasesCents: number;
  cashFlowCents: number;
  products: ProductPerformance[];
  slowMovers: string[];
  recordDays: number;
  warnings: string[];
  savings: { weeklyAmountCents: number; reason: string } | null;
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);

export function analysePerformance(input: {
  days: number;
  from: string;
  to: string;
  sales: PerfSale[];
  purchases: PerfPurchase[];
  expenses: PerfExpense[];
  adjustments: PerfAdjustment[];
  products: PerfProduct[];
}): Performance {
  const { sales, purchases, expenses, adjustments, products, days } = input;
  const byId = new Map(products.map((p) => [p.id, p]));
  const purchasedIds = new Set(purchases.map((p) => p.productId));

  const revenueCents = sales.reduce((a, s) => a + s.totalCents, 0);
  const byPayment = { cash: 0, ecocash: 0, other: 0 };
  for (const s of sales) {
    const key = s.paymentMethod === "ecocash" ? "ecocash" : s.paymentMethod === "cash" ? "cash" : "other";
    byPayment[key] += s.totalCents;
  }

  const productRows: ProductPerformance[] = products.map((p) => {
    const sold = sales.filter((s) => s.productId === p.id);
    const unitsSold = sold.reduce((a, s) => a + s.quantity, 0);
    const revenue = sold.reduce((a, s) => a + s.totalCents, 0);
    const cost = (p.costCents || CATALOG_BY_ID.get(p.id)?.costCents || 0) * unitsSold;
    const gross = revenue - cost;
    const perDay = unitsSold / days;
    return {
      productId: p.id,
      name: p.name,
      unitsSold,
      revenueCents: revenue,
      grossProfitCents: gross,
      marginPct: pct(gross, revenue),
      turnover: p.stockQty > 0 ? Math.round((unitsSold / p.stockQty) * 10) / 10 : unitsSold > 0 ? unitsSold : 0,
      daysOfCover: perDay > 0 ? Math.round((p.stockQty / perDay) * 10) / 10 : null,
      costEstimated: !purchasedIds.has(p.id),
    };
  });

  const costOfSalesCents = productRows.reduce((a, r) => a + (r.revenueCents - r.grossProfitCents), 0);
  const grossProfitCents = revenueCents - costOfSalesCents;
  const stockLossCents = adjustments
    .filter((a) => a.reason === "damaged" || a.reason === "expired")
    .reduce((acc, a) => acc + Math.abs(a.quantity) * (byId.get(a.productId)?.costCents ?? 0), 0);
  const expensesByCategory: Record<string, number> = {};
  for (const e of expenses) expensesByCategory[e.category] = (expensesByCategory[e.category] ?? 0) + e.amountCents;
  const expensesCents = expenses.reduce((a, e) => a + e.amountCents, 0);
  const netProfitCents = grossProfitCents - stockLossCents - expensesCents;
  const stockPurchasesCents = purchases.reduce((a, p) => a + p.totalCents, 0);
  const cashFlowCents = revenueCents - stockPurchasesCents - expensesCents;

  const recordDates = new Set([...sales.map((s) => s.date), ...purchases.map((p) => p.date), ...expenses.map((e) => e.date)]);
  const warnings: string[] = [];
  if (expenses.length === 0) warnings.push("No expenses recorded in this period, so profit is probably overstated. Record transport, rent and other costs.");
  if (productRows.some((r) => r.costEstimated && r.unitsSold > 0)) {
    warnings.push("Some cost prices are typical wholesale prices because no purchase was recorded for those products yet.");
  }
  if (recordDates.size < days * 0.6) warnings.push(`Records on ${recordDates.size} of ${days} days. Daily records make these figures more accurate.`);

  const slowMovers = productRows.filter((r) => r.daysOfCover !== null && r.daysOfCover > 21).map((r) => r.name);

  const weeklyNet = (netProfitCents / days) * 7;
  const savings =
    weeklyNet > 0
      ? {
          weeklyAmountCents: Math.max(100, Math.round((weeklyNet * 0.25) / 100) * 100),
          reason: "About a quarter of your estimated weekly profit. Kept aside, it builds a stock fund so you borrow less often.",
        }
      : null;

  return {
    days,
    from: input.from,
    to: input.to,
    revenueCents,
    byPayment,
    costOfSalesCents,
    grossProfitCents,
    grossMarginPct: pct(grossProfitCents, revenueCents),
    stockLossCents,
    expensesCents,
    expensesByCategory,
    netProfitCents,
    stockPurchasesCents,
    cashFlowCents,
    products: productRows.sort((a, b) => b.grossProfitCents - a.grossProfitCents),
    slowMovers,
    recordDays: recordDates.size,
    warnings,
    savings,
  };
}
