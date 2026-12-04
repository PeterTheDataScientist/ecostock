/**
 * Typed API client. Every call goes through `request`, which turns server
 * errors into readable messages for the UI.
 */
import type { FinancingResult, Reason } from "../../shared/financing";
import type { ForecastResult } from "../../shared/forecast";
import type { SupplierComparison } from "../../shared/suppliers";

export type { FinancingResult, Reason, ForecastResult, SupplierComparison };

export interface Health {
  ok: boolean;
  database: "pglite" | "postgres";
  caimex: { configured: boolean; model: string };
  promptVersion: string;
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

export interface SaleRow {
  id: number;
  productId: string;
  name: string;
  quantity: number;
  totalCents: number;
  soldOn: string;
  source: string;
  createdAt: string;
}

export interface Dashboard {
  today: string;
  todayRevenueCents: number;
  todayUnits: number;
  weekRevenueCents: number;
  stockValueCents: number;
  last7Days: { date: string; revenueCents: number; units: number }[];
  stock: ProductForecast[];
  alerts: ProductForecast[];
  recentSales: SaleRow[];
}

export interface DraftLine {
  productId: string;
  name: string;
  unit: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  stockQty: number;
  stockAfter: number;
  enoughStock: boolean;
}

export interface ParseResponse {
  text: string;
  source: "caimex" | "fallback";
  lines: DraftLine[];
  totalCents: number;
  unmatched: string[];
  warnings: string[];
  moderation: string;
}

export interface Product {
  id: string;
  name: string;
  unit: string;
  priceCents: number;
  stockQty: number;
  packSize: number;
  leadTimeDays: number;
}

export interface Order {
  id: number;
  supplierId: string;
  items: { productId: string; quantity: number; unitCostCents: number }[];
  subtotalCents: number;
  deliveryCents: number;
  totalCents: number;
  status: "placed" | "received";
  createdAt: string;
}

export interface FinancingResponse extends FinancingResult {
  id: number;
  explanation: { text: string; source: "caimex" | "template" };
}

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError("Cannot reach the EcoStock server. Check your connection and try again.", 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const issues = (data as { issues?: { message: string }[] }).issues;
    const message = issues?.length ? issues.map((i) => i.message).join(". ") : (data as { error?: string }).error;
    throw new ApiError(message ?? `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  health: () => request<Health>("/api/health"),
  dashboard: () => request<Dashboard>("/api/dashboard"),
  products: () => request<Product[]>("/api/products"),
  forecast: () => request<ProductForecast[]>("/api/forecast"),
  parseSale: (text: string) => post<ParseResponse>("/api/sales/parse", { text }),
  confirmSale: (body: { batchId: string; rawText: string; source: string; items: { productId: string; quantity: number }[] }) =>
    post<{ batchId: string; duplicate: boolean; lines: (SaleRow & { stockAfter: number })[] }>("/api/sales/confirm", body),
  recommended: () =>
    request<{ basket: { productId: string; quantity: number }[]; comparison: SupplierComparison | null }>("/api/suppliers/recommended"),
  compare: (items: { productId: string; quantity: number }[]) => post<SupplierComparison>("/api/suppliers/compare", { items }),
  orders: () => request<Order[]>("/api/orders"),
  placeOrder: (supplierId: string, items: { productId: string; quantity: number }[]) => post<Order>("/api/orders", { supplierId, items }),
  receiveOrder: (id: number) => post<{ order: Order; alreadyReceived: boolean }>(`/api/orders/${id}/receive`, {}),
  financingProfile: () => request<{ simulated: true; weeklyReceiptsCents: number[] }>("/api/financing/profile"),
  simulateFinancing: (body: { orderTotalCents: number; ownContributionCents: number; consent: boolean; language: "en" | "sn" }) =>
    post<FinancingResponse>("/api/financing/simulate", body),
  resetDemo: () => post<{ ok: true }>("/api/demo/reset", {}),
};

export const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
