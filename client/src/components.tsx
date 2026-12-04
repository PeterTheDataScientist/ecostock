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
