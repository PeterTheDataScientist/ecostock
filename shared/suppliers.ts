/**
 * Supplier comparison: price a basket at each supplier, including delivery,
 * and rank them by total landed cost. Pure function, no I/O.
 */
import { CATALOG_BY_ID, type Supplier } from "./catalog";

export interface BasketItem {
  productId: string;
  quantity: number;
}

export interface SupplierQuoteLine {
  productId: string;
  name: string;
  quantity: number;
  unitCostCents: number;
  lineTotalCents: number;
}

export interface SupplierQuote {
  supplierId: string;
  supplierName: string;
  area: string;
  leadTimeDays: number;
  lines: SupplierQuoteLine[];
  /** Products in the basket this supplier does not stock. */
  missing: string[];
  subtotalCents: number;
  deliveryCents: number;
  totalCents: number;
  /** True only when every basket item is available here. */
  complete: boolean;
  verified: boolean;
  profile: string;
  performance: SupplierPerformance | null;
  /** 0 to 100, higher is better. Weighs total cost, reliability and delivery speed. */
  valueScore: number | null;
  /** Plain-language points for and against this supplier. */
  notes: string[];
}

export interface DeliveryRecord {
  supplierId: string;
  expectedOn: string;
  receivedOn: string | null;
  ordered: { productId: string; quantity: number }[];
  received: { productId: string; quantity: number }[] | null;
  rating: number | null;
}

export interface SupplierPerformance {
  supplierId: string;
  deliveries: number;
  /** Share of deliveries that arrived on or before the promised day. */
  onTimeRate: number | null;
  /** Share of ordered units that actually arrived. */
  fillRate: number | null;
  averageRating: number | null;
  late: number;
  /** 0 to 100. Neutral 70 until there is history. */
  reliability: number;
}

/** Turn completed deliveries into on-time rate, fill rate, rating and a reliability score. */
export function supplierPerformance(records: DeliveryRecord[], supplierIds: string[]): Map<string, SupplierPerformance> {
  const result = new Map<string, SupplierPerformance>();
  for (const id of supplierIds) {
    const done = records.filter((r) => r.supplierId === id && r.receivedOn && r.received);
    if (done.length === 0) {
      result.set(id, { supplierId: id, deliveries: 0, onTimeRate: null, fillRate: null, averageRating: null, late: 0, reliability: 70 });
      continue;
    }
    const onTime = done.filter((r) => r.receivedOn! <= r.expectedOn).length;
    const ordered = done.reduce((a, r) => a + r.ordered.reduce((x, i) => x + i.quantity, 0), 0);
    const received = done.reduce(
      (a, r) => a + r.received!.reduce((x, i) => x + Math.min(i.quantity, r.ordered.find((o) => o.productId === i.productId)?.quantity ?? 0), 0),
      0,
    );
    const ratings = done.map((r) => r.rating).filter((x): x is number => x !== null);
    const onTimeRate = onTime / done.length;
    const fillRate = ordered > 0 ? received / ordered : 1;
    const averageRating = ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;
    const reliability = Math.round(100 * (0.5 * onTimeRate + 0.3 * fillRate + 0.2 * ((averageRating ?? 3.5) / 5)));
    result.set(id, {
      supplierId: id,
      deliveries: done.length,
      onTimeRate: Math.round(onTimeRate * 100) / 100,
      fillRate: Math.round(fillRate * 100) / 100,
      averageRating: averageRating === null ? null : Math.round(averageRating * 10) / 10,
      late: done.length - onTime,
      reliability,
    });
  }
  return result;
}

export interface SupplierComparison {
  quotes: SupplierQuote[];
  /** Cheapest supplier that can fill the whole basket, if any. */
  bestSupplierId: string | null;
  /** Best overall once reliability and delivery time are counted. May differ from the cheapest. */
  bestValueSupplierId: string | null;
  /** Saving of the best complete quote versus the dearest complete quote. */
  savingCents: number;
}

export function quoteSupplier(supplier: Supplier, basket: BasketItem[], performance: SupplierPerformance | null = null): SupplierQuote {
  const lines: SupplierQuoteLine[] = [];
  const missing: string[] = [];
  for (const item of basket) {
    if (item.quantity <= 0) continue;
    const cost = supplier.unitCostCents[item.productId];
    const product = CATALOG_BY_ID.get(item.productId);
    if (cost === undefined || !product) {
      missing.push(item.productId);
      continue;
    }
    lines.push({
      productId: item.productId,
      name: product.name,
      quantity: item.quantity,
      unitCostCents: cost,
      lineTotalCents: cost * item.quantity,
    });
  }
  const subtotalCents = lines.reduce((acc, l) => acc + l.lineTotalCents, 0);
  const freeDelivery =
    supplier.freeDeliveryOverCents !== null && subtotalCents >= supplier.freeDeliveryOverCents;
  const deliveryCents = subtotalCents === 0 || freeDelivery ? 0 : supplier.deliveryFeeCents;
  return {
    supplierId: supplier.id,
    supplierName: supplier.name,
    area: supplier.area,
    leadTimeDays: supplier.leadTimeDays,
    lines,
    missing,
    subtotalCents,
    deliveryCents,
    totalCents: subtotalCents + deliveryCents,
    complete: missing.length === 0 && lines.length > 0,
    verified: supplier.verified,
    profile: supplier.profile,
    performance,
    valueScore: null,
    notes: [],
  };
}

const usd = (c: number) => `$${(c / 100).toFixed(2)}`;

export function compareSuppliers(
  suppliers: Supplier[],
  basket: BasketItem[],
  performance: Map<string, SupplierPerformance> = new Map(),
): SupplierComparison {
  const quotes = suppliers.map((s) => quoteSupplier(s, basket, performance.get(s.id) ?? null));
  // Complete quotes first, then cheapest total, then fastest delivery.
  quotes.sort((a, b) => {
    if (a.complete !== b.complete) return a.complete ? -1 : 1;
    if (a.totalCents !== b.totalCents) return a.totalCents - b.totalCents;
    return a.leadTimeDays - b.leadTimeDays;
  });
  const complete = quotes.filter((q) => q.complete);
  const best = complete[0] ?? null;
  const dearest = complete[complete.length - 1] ?? null;

  // Value score: 60% price, 25% reliability, 15% speed. An unverified supplier loses 10 points.
  const cheapest = best?.totalCents ?? 0;
  const fastest = complete.length ? Math.min(...complete.map((q) => q.leadTimeDays)) : 1;
  for (const q of quotes) {
    if (!q.complete) {
      q.notes.push(`Cannot supply everything (missing ${q.missing.length} item${q.missing.length === 1 ? "" : "s"}).`);
      continue;
    }
    const reliability = q.performance?.reliability ?? 70;
    const priceScore = cheapest > 0 ? cheapest / q.totalCents : 1;
    const speedScore = Math.max(1, fastest) / Math.max(1, q.leadTimeDays);
    q.valueScore = Math.round(100 * (0.6 * priceScore + 0.25 * (reliability / 100) + 0.15 * speedScore) - (q.verified ? 0 : 10));
    if (q.supplierId === best?.supplierId) q.notes.push("Lowest total cost, including delivery.");
    else q.notes.push(`${usd(q.totalCents - cheapest)} more than the cheapest.`);
    if (q.deliveryCents === 0) q.notes.push("Free delivery on this order.");
    const p = q.performance;
    if (p && p.deliveries > 0) {
      if (p.late > 0) q.notes.push(`Late on ${p.late} of ${p.deliveries} deliveries.`);
      else q.notes.push(`On time on all ${p.deliveries} deliveries.`);
      if (p.fillRate !== null && p.fillRate < 0.95) q.notes.push(`Delivered ${Math.round(p.fillRate * 100)}% of what was ordered.`);
      if (p.averageRating !== null) q.notes.push(`Rated ${p.averageRating}/5 by you.`);
    } else {
      q.notes.push("No delivery history yet.");
    }
    if (!q.verified) q.notes.push("Not a verified business yet.");
  }
  const bestValue = [...complete].sort((a, b) => (b.valueScore ?? 0) - (a.valueScore ?? 0))[0] ?? null;

  return {
    quotes,
    bestSupplierId: best?.supplierId ?? null,
    bestValueSupplierId: bestValue?.supplierId ?? null,
    savingCents: best && dearest ? dearest.totalCents - best.totalCents : 0,
  };
}
