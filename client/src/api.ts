/**
 * Typed API client. Every call goes through `request`, which turns server
 * errors into readable messages for the UI. Types come from shared/, so the
 * browser and the server can never disagree about a shape.
 */
import type { BudgetPlan } from "../../shared/budget";
import type { Application, Instalment, LenderResponse, Recommendation } from "../../shared/financing";
import type { ForecastResult } from "../../shared/forecast";
import type { HealthProfile } from "../../shared/health";
import type { Lesson } from "../../shared/lessons";
import type { Performance } from "../../shared/performance";
import type { RecordEntry } from "../../shared/records";
import type { SupplierComparison, SupplierPerformance } from "../../shared/suppliers";
import type { Supplier } from "../../shared/catalog";

export type { Application, BudgetPlan, ForecastResult, HealthProfile, Instalment, LenderResponse, Performance, Recommendation, RecordEntry, SupplierComparison };

export interface Health {
  ok: boolean;
  database: "pglite" | "postgres";
  /** voiceAvailable: null until the first voice note, false when the CAIMEx plan has no speech to text. */
  caimex: { configured: boolean; model: string; voiceAvailable: boolean | null };
  promptVersion: string;
  /** resetNeedsCode: the public demo asks for the team code before "Reset demo data". */
  demo?: { resetNeedsCode: boolean; accessCodeRequired?: boolean };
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

export interface ActivityItem {
  kind: "sale" | "purchase" | "expense" | "adjustment";
  id: number;
  date: string;
  label: string;
  quantity: number | null;
  amountCents: number;
  paymentMethod: string | null;
  source: string;
  createdAt: string;
}

export interface Dashboard {
  today: string;
  todayRevenueCents: number;
  todayUnits: number;
  weekRevenueCents: number;
  weekGrossProfitCents: number;
  weekNetProfitCents: number;
  weekExpensesCents: number;
  weekByPayment: { cash: number; ecocash: number; other: number };
  stockValueCents: number;
  stockValueAtCostCents: number;
  last7Days: { date: string; revenueCents: number; units: number }[];
  stock: ProductForecast[];
  alerts: ProductForecast[];
  recentActivity: ActivityItem[];
  financing: { balanceCents: number; nextDue: Instalment | null; reminders: string[] } | null;
}

export type DraftLine = RecordEntry & {
  label: string;
  unit?: string;
  amountCents: number;
  stockQty?: number;
  stockAfter?: number;
  enoughStock?: boolean;
};

export interface Draft {
  text: string;
  source: "caimex" | "fallback" | "receipt" | "offline" | "manual";
  lines: DraftLine[];
  totals: { salesCents: number; purchasesCents: number; expensesCents: number };
  unmatched: string[];
  warnings: string[];
  moderation: string;
  /** Which safety check cleared the text (missing for receipts, offline and hand-typed drafts). */
  safety?: "caimex_moderation" | "ecostock" | null;
}

export interface ConfirmResult {
  batchId: string;
  duplicate: boolean;
  counts: { sales: number; purchases: number; expenses: number; adjustments: number };
  totals: { salesCents: number; purchasesCents: number; expensesCents: number };
  stock: { productId: string; name: string; stockAfter: number }[];
}

export interface Product {
  id: string;
  name: string;
  unit: string;
  priceCents: number;
  costCents: number;
  stockQty: number;
  packSize: number;
  leadTimeDays: number;
}

export interface Order {
  id: number;
  supplierId: string;
  supplierName: string;
  items: { productId: string; quantity: number; unitCostCents: number }[];
  subtotalCents: number;
  deliveryCents: number;
  totalCents: number;
  status: "placed" | "received";
  orderedOn: string;
  expectedOn: string;
  receivedOn: string | null;
  receivedItems: { productId: string; quantity: number }[] | null;
  rating: number | null;
  feedback: string | null;
  onTime: boolean | null;
  daysLate: number | null;
  overdue: boolean;
  fillRatePct: number | null;
  sellThroughPct: number | null;
  createdAt: string;
  financingId: number | null;
  payment: OrderPayment;
}

/** A stock-loan order is paid to the supplier by the bank (simulated), topped up by the trader. */
export interface OrderPayment {
  paidBy: "bank" | "trader";
  note: string | null;
  bankPaysCents: number;
  traderPaysCents: number;
}

export type SupplierWithPerformance = Supplier & { performance: SupplierPerformance | null };

export interface ProfileResponse extends HealthProfile {
  simulated: true;
  weeklyNetCashFlowCents: number;
  existingDebtWeeklyCents: number;
  activeLoanWeeklyCents: number;
  savings: { weeklyAmountCents: number; reason: string } | null;
}

export interface Assessment {
  id: number;
  status: string;
  application: Application;
  profile: HealthProfile;
  explanation: { text: string; source: "caimex" | "template" };
  /** True when CAIMEx wording can be fetched to replace the standard wording. */
  explanationPending?: boolean;
}

export interface ActiveLoan {
  id: number;
  simulated: true;
  approvedCents: number;
  ownContributionCents: number;
  /** The most one order bought with this loan may cost. */
  maxOrderCents: number;
  order: { id: number; supplierName: string; totalCents: number; status: "placed" | "received"; expectedOn: string; receivedOn: string | null; payment: OrderPayment } | null;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  schedule: (Instalment & { paid: boolean; overdue: boolean })[];
  nextDue: Instalment | null;
  reminders: string[];
  payments: { number: number; paidOn: string; amountCents: number }[];
}

export interface RepaymentRecord {
  made: number;
  onTime: number;
  late: number;
  overdue: number;
  upcoming: number;
}

/** What the partner bank receives (only with consent), and the value to Econet. One sample shop, simulated. */
export interface PartnerView {
  simulated: true;
  lenderName: string;
  scope: "one sample shop";
  consented: boolean;
  ecocashHistoryShared: boolean;
  consentHistory: { scope: string; granted: boolean; createdAt: string }[];
  profile: HealthProfile | null;
  application: {
    id: number;
    status: string;
    preparedOn: string;
    orderTotalCents: number;
    ownContributionCents: number;
    requestedCents: number;
    approvedCents: number;
    decision: string;
    profileScoreAtApplication: number | null;
    totalRepayCents: number;
    weeks: number;
  } | null;
  repayment: (RepaymentRecord & {
    approvedCents: number;
    totalCents: number;
    paidCents: number;
    balanceCents: number;
    nextDue: Instalment | null;
    order: ActiveLoan["order"];
  }) | null;
  econet: {
    ecocashSharePct: number;
    ecocashPerWeekCents: number;
    takingsPerWeekCents: number;
    stockFinancedCents: number;
    financedOrders: number;
    repaymentsMade: number;
    repaymentsOnTime: number;
  } | null;
}

export interface Consents {
  ecocash_history: boolean;
  share_profile_with_lender: boolean;
  history: { id: number; scope: string; granted: boolean; createdAt: string }[];
}

/** The signed-in account (the demo has one: the sample trader). */
export interface Account {
  id: string;
  name: string;
  shop: string;
  phone: string;
}

/** Fired when the server says the session is missing or has expired. The app goes back to sign in. */
export const SIGNED_OUT_EVENT = "ecostock-signed-out";

export class ApiError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  } catch {
    throw new ApiError("Cannot reach the EcoStock server. Check your connection and try again.", 0);
  }
  const data = await res.json().catch(() => ({}));
  // The team access cookie is missing or expired: reload, and the server shows the code screen.
  if (res.status === 401 && (data as { accessRequired?: boolean }).accessRequired) window.location.reload();
  // No session (never signed in, signed out, or 12 hours passed): back to sign in. Nothing is lost.
  if (res.status === 401 && (data as { signInRequired?: boolean }).signInRequired) window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
  if (!res.ok) {
    const issues = (data as { issues?: { message: string }[] }).issues;
    const message = (data as { error?: string }).error ?? issues?.map((i) => i.message).join(". ");
    throw new ApiError(message ?? `Request failed (${res.status})`, res.status);
  }
  return data as T;
}

const post = <T>(path: string, body: unknown = {}) => request<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  health: () => request<Health>("/api/health"),
  me: () => request<{ signedIn: true; account: Account } | { signedIn: false }>("/api/auth/me"),
  login: (phone: string, pin: string) => post<{ signedIn: true; account: Account }>("/api/auth/login", { phone, pin }),
  logout: () => post<{ signedIn: false }>("/api/auth/logout"),
  dashboard: () => request<Dashboard>("/api/dashboard"),
  products: () => request<Product[]>("/api/products"),
  forecast: () => request<ProductForecast[]>("/api/forecast"),
  records: (limit = 30) => request<ActivityItem[]>(`/api/records?limit=${limit}`),
  parseRecords: (text: string) => post<Draft>("/api/records/parse", { text }),
  voice: (audioBase64: string, mimeType: string) => post<{ transcript: string; draft: Draft }>("/api/voice/transcribe", { audioBase64, mimeType }),
  scanReceipt: (imageDataUrl: string) => post<Draft>("/api/purchases/scan", { imageDataUrl }),
  confirmRecords: (body: { batchId: string; rawText: string; source: string; entries: RecordEntry[] }) => post<ConfirmResult>("/api/records/confirm", body),
  countStock: (productId: string, countedQty: number) =>
    post<{ productId: string; name: string; before: number; after: number; difference: number }>("/api/stock/count", { productId, countedQty }),
  suppliers: () => request<SupplierWithPerformance[]>("/api/suppliers"),
  recommended: () => request<{ basket: { productId: string; quantity: number }[]; comparison: SupplierComparison | null }>("/api/suppliers/recommended"),
  compare: (items: { productId: string; quantity: number }[]) => post<SupplierComparison>("/api/suppliers/compare", { items }),
  budgetPlan: (budgetCents: number, supplierId?: string) => post<BudgetPlan & { supplierId: string | null }>("/api/restock/plan", { budgetCents, supplierId }),
  orders: () => request<Order[]>("/api/orders"),
  placeOrder: (supplierId: string, items: { productId: string; quantity: number }[], financingId?: number) =>
    post<Order>("/api/orders", { supplierId, items, financingId }),
  partnerView: () => request<PartnerView>("/api/partner-view"),
  receiveOrder: (id: number, body: { items?: { productId: string; quantity: number }[]; rating?: number; feedback?: string }) =>
    post<{ order: Order; alreadyReceived: boolean; onTime: boolean; fillRatePct: number | null }>(`/api/orders/${id}/receive`, body),
  performance: (days: 7 | 28) => request<Performance>(`/api/performance?days=${days}`),
  healthProfile: (debtWeeklyCents = 0) => request<ProfileResponse>(`/api/health-profile?debtWeeklyCents=${debtWeeklyCents}`),
  assessFinancing: (body: { orderTotalCents: number; ownContributionCents: number; existingDebtWeeklyCents: number; consent: boolean; includeEcocash: boolean; language: "en" | "sn" }) =>
    post<Assessment>("/api/financing/assess", body),
  explainFinancing: (id: number, language: "en" | "sn") =>
    post<{ id: number; explanation: Assessment["explanation"] }>(`/api/financing/${id}/explain`, { language }),
  submitFinancing: (id: number) => post<{ id: number; status: string; lender: LenderResponse }>(`/api/financing/${id}/submit`, { agreeTerms: true }),
  acceptFinancing: (id: number) => post<ActiveLoan>(`/api/financing/${id}/accept`),
  withdrawFinancing: (id: number) => post<unknown>(`/api/financing/${id}/withdraw`),
  activeFinancing: () => request<ActiveLoan | null>("/api/financing/active"),
  repay: (id: number) => post<ActiveLoan>(`/api/financing/${id}/repay`),
  help: (id: number, message: string) => post<{ reference: string; message: string }>(`/api/financing/${id}/help`, { message }),
  consents: () => request<Consents>("/api/consents"),
  setConsent: (scope: "ecocash_history" | "share_profile_with_lender", granted: boolean) => post<Consents>("/api/consents", { scope, granted }),
  learn: () => request<{ lessons: Lesson[]; glossary: string[] }>("/api/learn"),
  explain: (term: string, language: "en" | "sn") => post<{ term: string; text: string; source: "caimex" | "glossary" | "none" }>("/api/learn/explain", { term, language }),
  resetDemo: (code?: string) =>
    request<{ ok: true }>("/api/demo/reset", { method: "POST", body: "{}", headers: code ? { "x-reset-code": code } : {} }),
};

export const usd = (cents: number) => `${cents < 0 ? "-" : ""}$${(Math.abs(cents) / 100).toFixed(2)}`;
