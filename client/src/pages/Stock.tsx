import { useState } from "react";
import { api, usd, type ProductForecast } from "../api";
import type { PageId } from "../App";
import { Card, ErrorBox, Loading, StatusPill, useLoad } from "../components";

export function StockPage({ go }: { go: (id: PageId) => void }) {
  const { data, error, loading, reload } = useLoad(() => api.forecast());
  const [counting, setCounting] = useState<string | null>(null);
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [countError, setCountError] = useState<string | null>(null);
  if (loading && !data) return <Loading label="Working out your stock" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;
  const needOrder = data.filter((f) => f.recommendedOrderQty > 0);

  async function saveCount(f: ProductForecast) {
    const n = Number(counted);
    if (!Number.isInteger(n) || n < 0) return setCountError("Enter the number on the shelf.");
    try {
      const r = await api.countStock(f.productId, n);
      setNote(r.difference === 0 ? `${r.name}: the count matches your records.` : `${r.name}: records said ${r.before}, you counted ${r.after}. A difference of ${r.difference} is recorded as a stock count.`);
      setCounting(null);
      setCounted("");
      setCountError(null);
      void reload();
    } catch (e) {
      setCountError((e as Error).message);
    }
  }

  return (
    <div className="stack">
      <Card
        title="Stock and predictions"
        action={needOrder.length > 0 && <button className="btn btn-primary btn-small" onClick={() => go("restock")}>Restock {needOrder.length} items</button>}
      >
        <p className="muted">
          Days left uses average daily sales over the last 14 days, shaped by which days of the week are busy. The reorder point covers the delivery time plus a
          safety buffer for busy days. Open "Why?" to see the numbers.
        </p>
        {note && <div className="alert alert-success" role="status">{note}</div>}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Product</th>
                <th className="num">In stock</th>
                <th className="num">Sells a day</th>
                <th className="num">Days left</th>
                <th>Status</th>
                <th className="num">Order</th>
                <th>Count</th>
              </tr>
            </thead>
            <tbody>
              {data.map((f) => (
                <tr key={f.productId}>
                  <td>
                    <strong>{f.name}</strong>
                    <div className="muted small">{f.explanation}</div>
                    {f.patternNote && <div className="small" style={{ color: "var(--green-dark)" }}>{f.patternNote}</div>}
                    {f.why && (
                      <details className="why">
                        <summary>Why?</summary>
                        <dl className="kv small">
                          <dt>Average sold a day (last 14 days)</dt>
                          <dd>{f.averageDailySales}</dd>
                          <dt>Expected sales while waiting {f.why.leadTimeDays} day(s) for delivery</dt>
                          <dd>{f.why.leadTimeDemand}</dd>
                          <dt>Safety buffer for busy days</dt>
                          <dd>{f.safetyStock}</dd>
                          <dt>Reorder when stock reaches</dt>
                          <dd>{Math.ceil(f.reorderPoint)}</dd>
                          <dt>Stock to have after ordering (delivery time plus {f.why.coverDays} days)</dt>
                          <dd>{Math.ceil(f.why.targetStock)}</dd>
                          <dt>Order rounded up to packs of</dt>
                          <dd>{f.packSize}</dd>
                        </dl>
                      </details>
                    )}
                  </td>
                  <td className="num">{f.stockQty}</td>
                  <td className="num">{f.averageDailySales}</td>
                  <td className="num">{f.daysRemaining ?? "-"}</td>
                  <td><StatusPill status={f.status} /></td>
                  <td className="num">
                    {f.recommendedOrderQty > 0 ? (
                      <span title={`Packs of ${f.packSize}`}>
                        {f.recommendedOrderQty} <span className="muted small">(about {usd(f.recommendedOrderQty * f.costCents)} at cost)</span>
                      </span>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td>
                    {counting === f.productId ? (
                      <div>
                        <input className="qty" type="number" min={0} value={counted} autoFocus aria-label={`Counted ${f.name}`} onChange={(e) => setCounted(e.target.value)} />
                        <div className="row" style={{ marginTop: 4 }}>
                          <button className="btn btn-small btn-primary" onClick={() => void saveCount(f)}>Save</button>
                          <button className="btn btn-small" onClick={() => setCounting(null)}>Cancel</button>
                        </div>
                        {countError && <div className="small" style={{ color: "var(--red)" }}>{countError}</div>}
                      </div>
                    ) : (
                      <button className="btn btn-small" onClick={() => { setCounting(f.productId); setCounted(String(f.stockQty)); setCountError(null); }}>
                        Count
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
