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
}

export interface SupplierComparison {
  quotes: SupplierQuote[];
  /** Cheapest supplier that can fill the whole basket, if any. */
  bestSupplierId: string | null;
  /** Saving of the best complete quote versus the dearest complete quote. */
  savingCents: number;
}

export function quoteSupplier(supplier: Supplier, basket: BasketItem[]): SupplierQuote {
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
  };
}

export function compareSuppliers(suppliers: Supplier[], basket: BasketItem[]): SupplierComparison {
  const quotes = suppliers.map((s) => quoteSupplier(s, basket));
  // Complete quotes first, then cheapest total, then fastest delivery.
  quotes.sort((a, b) => {
    if (a.complete !== b.complete) return a.complete ? -1 : 1;
    if (a.totalCents !== b.totalCents) return a.totalCents - b.totalCents;
    return a.leadTimeDays - b.leadTimeDays;
  });
  const complete = quotes.filter((q) => q.complete);
  const best = complete[0] ?? null;
  const dearest = complete[complete.length - 1] ?? null;
  return {
    quotes,
    bestSupplierId: best?.supplierId ?? null,
    savingCents: best && dearest ? dearest.totalCents - best.totalCents : 0,
  };
}
