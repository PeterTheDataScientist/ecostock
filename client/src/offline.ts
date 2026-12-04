/**
 * Offline and low-data support.
 *
 *  - Products are cached in localStorage whenever they load, so records can be
 *    read and priced with no connection.
 *  - With no connection, the rule-based reader from shared/records.ts runs in
 *    the browser (the same code the server uses as its fallback).
 *  - Confirmed records that cannot be sent are queued (an "outbox") and sent
 *    when the connection returns. Each queued batch keeps its batchId, and the
 *    server treats a repeated batchId as already recorded, so a retry can
 *    never record a sale twice (idempotent sync).
 *  - If the session has ended (401), records are kept in the outbox too, and
 *    sent once the trader signs in again.
 */
import { parseRecordsText, type RecordEntry } from "../../shared/records";
import { ApiError, api, type ConfirmResult, type Draft, type DraftLine, type Product } from "./api";

const PRODUCTS_KEY = "ecostock.products.v1";
const QUEUE_KEY = "ecostock.outbox.v1";
const FAILED_KEY = "ecostock.outbox-failed.v1";

export interface QueuedBatch {
  batchId: string;
  rawText: string;
  source: string;
  entries: RecordEntry[];
  savedAt: string;
}

export interface FailedBatch extends QueuedBatch {
  error: string;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked (private mode): offline support degrades, the app still works online.
  }
  window.dispatchEvent(new Event("ecostock-outbox"));
}

export async function loadProducts(): Promise<Product[]> {
  try {
    const products = await api.products();
    write(PRODUCTS_KEY, products);
    return products;
  } catch (e) {
    const cached = read<Product[]>(PRODUCTS_KEY, []);
    if (cached.length) return cached;
    throw e;
  }
}

export const cachedProducts = () => read<Product[]>(PRODUCTS_KEY, []);
export const queued = () => read<QueuedBatch[]>(QUEUE_KEY, []);
export const failed = () => read<FailedBatch[]>(FAILED_KEY, []);
export const clearFailed = () => write(FAILED_KEY, []);

/** Price and label draft entries from the product list (used for offline drafts and manual edits). */
export function describeEntries(entries: RecordEntry[], products: Product[]): DraftLine[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const projected = new Map<string, number>();
  return entries.map((e) => {
    if (e.type === "expense") return { ...e, label: e.note || e.category, amountCents: e.amountCents };
    const p = byId.get(e.productId);
    const before = projected.get(e.productId) ?? p?.stockQty ?? 0;
    const delta = e.type === "sale" ? -e.quantity : e.type === "purchase" ? e.quantity : e.reason === "returned" ? e.quantity : -e.quantity;
    projected.set(e.productId, before + delta);
    const price = p?.priceCents ?? 0;
    const amountCents =
      e.type === "sale" ? e.quantity * price : e.type === "purchase" ? e.quantity * e.unitCostCents : e.reason === "returned" ? -e.quantity * price : e.quantity * (p?.costCents ?? 0);
    return { ...e, label: p?.name ?? e.productId, unit: p?.unit, amountCents, stockQty: p?.stockQty, stockAfter: before + delta, enoughStock: before + delta >= 0 };
  });
}

export function offlineDraft(text: string): Draft {
  const parsed = parseRecordsText(text);
  const lines = describeEntries(parsed.entries, cachedProducts());
  const sum = (t: string) => lines.filter((l) => l.type === t).reduce((a, l) => a + l.amountCents, 0);
  return {
    text,
    source: "offline",
    lines,
    totals: { salesCents: sum("sale"), purchasesCents: sum("purchase"), expensesCents: sum("expense") },
    unmatched: parsed.unmatched,
    warnings: ["You are offline, so the reader on this phone was used. Records will be sent when you are back online."],
    moderation: "offline",
  };
}

/** Read records: CAIMEx through the server when online, the on-phone reader when not. */
export async function readRecords(text: string): Promise<Draft> {
  if (!navigator.onLine) return offlineDraft(text);
  try {
    return await api.parseRecords(text);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 0 || e.status === 429)) return offlineDraft(text);
    throw e;
  }
}

export type SaveOutcome = { status: "saved"; result: ConfirmResult } | { status: "queued"; reason: "offline" | "signed-out" };

const isSignedOut = (e: unknown) => e instanceof ApiError && e.status === 401;

/** Save confirmed records, or keep them in the outbox when there is no connection. */
export async function saveRecords(batch: Omit<QueuedBatch, "savedAt">): Promise<SaveOutcome> {
  try {
    if (!navigator.onLine) throw new ApiError("offline", 0);
    return { status: "saved", result: await api.confirmRecords(batch) };
  } catch (e) {
    if ((e instanceof ApiError && e.status === 0) || isSignedOut(e)) {
      write(QUEUE_KEY, [...queued(), { ...batch, source: batch.source === "manual" ? "manual" : "offline", savedAt: new Date().toISOString() }]);
      return { status: "queued", reason: isSignedOut(e) ? "signed-out" : "offline" };
    }
    throw e;
  }
}

let syncing = false;

/**
 * Send queued batches in order. Stops at the first network failure, or when the
 * session has ended (401): those batches stay queued until the trader signs in
 * again. Parks batches the server rejects for review.
 */
export async function syncOutbox(): Promise<{ sent: number; failed: number; signedOut?: boolean }> {
  if (syncing || !navigator.onLine) return { sent: 0, failed: 0 };
  syncing = true;
  let sent = 0;
  let rejected = 0;
  let signedOut = false;
  try {
    for (const batch of queued()) {
      try {
        await api.confirmRecords(batch);
        sent += 1;
      } catch (e) {
        if (e instanceof ApiError && e.status === 0) break;
        if (isSignedOut(e)) {
          signedOut = true;
          break;
        }
        // Rejected by the server (for example, not enough stock any more): keep it for the trader to see.
        write(FAILED_KEY, [...failed(), { ...batch, error: (e as Error).message }]);
        rejected += 1;
      }
      write(QUEUE_KEY, queued().filter((b) => b.batchId !== batch.batchId));
    }
  } finally {
    syncing = false;
  }
  return signedOut ? { sent, failed: rejected, signedOut } : { sent, failed: rejected };
}

export function startAutoSync(onSynced: (r: { sent: number; failed: number }) => void) {
  const run = () => void syncOutbox().then((r) => (r.sent || r.failed ? onSynced(r) : undefined));
  window.addEventListener("online", run);
  const timer = window.setInterval(run, 30000);
  run();
  return () => {
    window.removeEventListener("online", run);
    window.clearInterval(timer);
  };
}
