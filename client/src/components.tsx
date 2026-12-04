import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { StockStatus } from "../../shared/forecast";

/** Load data with loading and error state, plus a reload function. */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await loader());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, error, loading, reload, setData };
}

export function Card({ title, children, action }: { title?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="card">
      {(title || action) && (
        <header className="card-head">
          {title && <h2>{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "warn" | "good" }) {
  return (
    <div className={`stat ${tone ?? ""}`}>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  );
}

const STATUS_LABEL: Record<StockStatus, string> = {
  out: "Out of stock",
  reorder_now: "Order now",
  reorder_soon: "Order soon",
  ok: "OK",
  no_sales: "No recent sales",
};

export function StatusPill({ status }: { status: StockStatus }) {
  return <span className={`pill pill-${status}`}>{STATUS_LABEL[status]}</span>;
}

export function SourceBadge({ source }: { source: "caimex" | "fallback" | "template" | string }) {
  if (source === "caimex") return <span className="badge badge-ai">Read by CAIMEx</span>;
  if (source === "template") return <span className="badge">Standard wording</span>;
  return <span className="badge badge-offline">Offline parser</span>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="alert alert-error" role="alert">
      <span>{message}</span>
      {onRetry && (
        <button className="btn btn-small" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return (
    <div className="loading" aria-busy="true">
      <span className="spinner" /> {label}...
    </div>
  );
}

/** Where a Business Health Profile component comes from: verified by a third party, or typed by the trader. */
export function EvidenceTag({ evidence, source }: { evidence: "verified" | "self-reported"; source: string }) {
  return (
    <span className={`badge ${evidence === "verified" ? "tag-verified" : "tag-self"}`} title={source}>
      {evidence === "verified" ? "Verified" : "Self-reported"}
    </span>
  );
}

export function SimulatedBanner({ children }: { children: ReactNode }) {
  return (
    <div className="banner-sim" role="note">
      <strong>SIMULATION</strong>
      <span>{children}</span>
    </div>
  );
}

/** Simple accessible bar chart: one bar per value, labels underneath. */
export function Bars({ values, labels, format }: { values: number[]; labels: string[]; format: (n: number) => string }) {
  const max = Math.max(1, ...values);
  return (
    <div className="bars" role="img" aria-label={labels.map((l, i) => `${l}: ${format(values[i] ?? 0)}`).join(", ")}>
      {values.map((v, i) => (
        <div className="bar-col" key={labels[i] ?? i}>
          <span className="bar-value">{format(v)}</span>
          <div className="bar" style={{ height: `${Math.max(4, (v / max) * 100)}%` }} />
          <span className="bar-label">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

export function weekdayShort(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" });
}

const KIND_LABEL: Record<string, string> = { sale: "Sale", purchase: "Purchase", expense: "Expense", adjustment: "Stock change" };

export function KindBadge({ kind }: { kind: string }) {
  return <span className={`kind kind-${kind}`}>{KIND_LABEL[kind] ?? kind}</span>;
}

/** Horizontal meter from 0 to 100 with a colour band: green good, amber middling, red weak. */
export function Meter({ value, label, progress = false }: { value: number; label?: string; progress?: boolean }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  // A progress bar (such as "repaid so far") is always green: more is simply further along.
  const tone = progress || v >= 75 ? "good" : v >= 50 ? "mid" : "weak";
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={label}>
      <div className={`meter-fill meter-${tone}`} style={{ width: `${v}%` }} />
    </div>
  );
}

export function Stars({ value }: { value: number | null }) {
  if (value === null) return <span className="muted small">No ratings yet</span>;
  const full = Math.round(value);
  return (
    <span className="stars" aria-label={`${value.toFixed(1)} out of 5`}>
      {"★".repeat(full)}
      <span className="stars-off">{"☆".repeat(5 - full)}</span> <span className="small muted">{value.toFixed(1)}</span>
    </span>
  );
}

export function SourceTag({ source }: { source: string }) {
  const map: Record<string, [string, string]> = {
    caimex: ["Read by CAIMEx", "badge-ai"],
    receipt: ["Read from receipt by CAIMEx", "badge-ai"],
    fallback: ["Offline reader", "badge-offline"],
    offline: ["On-phone reader (offline)", "badge-offline"],
    template: ["Standard wording", ""],
    glossary: ["EcoStock glossary", ""],
    manual: ["Typed by hand", ""],
  };
  const [label, cls] = map[source] ?? [source, ""];
  return <span className={`badge ${cls}`}>{label}</span>;
}

export const pct = (n: number | null | undefined) => (n === null || n === undefined ? "n/a" : `${Math.round(n * 100)}%`);
