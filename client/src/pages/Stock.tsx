import { useState } from "react";
import { api, usd, type ProductForecast } from "../api";
import type { PageId } from "../App";
import { Card, ErrorBox, Loading, StatusPill, useLoad } from "../components";

export function StockPage({ go }: { go: (id: PageId) => void }) {
  const { data, error, loading, reload } = useLoad(() => api.forecast());
  const [note, setNote] = useState<string | null>(null);
  if (loading && !data) return <Loading label="Working out your stock" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;
  const needOrder = data.filter((f) => f.recommendedOrderQty > 0);

  return (
    <div className="stack">
      <Card
        title="Stock and predictions"
        action={needOrder.length > 0 && <button className="btn btn-primary btn-small" onClick={() => go("restock")}>Order {needOrder.length} items</button>}
      >
        <p className="muted small">Days left come from recent sales and busy weekdays. Open "Why?" for the numbers.</p>
        {note && <div className="alert alert-success" role="status">{note}</div>}
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Product</th>
                <th className="num">In stock</th>
                <th className="num">Days left</th>
                <th>Status</th>
                <th className="num">Order</th>
              </tr>
            </thead>
            <tbody>
              {data.map((f) => (
                <tr key={f.productId}>
                  <td>
                    <strong>{f.name}</strong>
                    {f.why && <Why f={f} onCounted={(msg) => { setNote(msg); void reload(); }} />}
                  </td>
                  <td className="num">{f.stockQty}</td>
                  <td className="num">{f.daysRemaining ?? "-"}</td>
                  <td><StatusPill status={f.status} /></td>
                  <td className="num">{f.recommendedOrderQty > 0 ? f.recommendedOrderQty : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

/** The numbers behind one prediction, and a shelf count to correct the stock. */
function Why({ f, onCounted }: { f: ProductForecast; onCounted: (message: string) => void }) {
  const [counted, setCounted] = useState(String(f.stockQty));
  const [error, setError] = useState<string | null>(null);
  const why = f.why!;

  async function saveCount() {
    const n = Number(counted);
    if (!Number.isInteger(n) || n < 0) return setError("Enter the number on the shelf.");
    try {
      const r = await api.countStock(f.productId, n);
      onCounted(r.difference === 0 ? `${r.name}: the count matches your records.` : `${r.name}: records said ${r.before}, you counted ${r.after}. Difference of ${r.difference} recorded.`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <details className="why">
      <summary>Why?</summary>
      <p className="small muted" style={{ margin: "6px 0 0" }}>{f.explanation}</p>
      {f.patternNote && <p className="small" style={{ margin: "2px 0 0" }}>{f.patternNote}</p>}
      <dl className="kv small">
        <dt>Sells a day (last 14 days)</dt>
        <dd>{f.averageDailySales}</dd>
        <dt>Sales while waiting {why.leadTimeDays} day(s) for delivery</dt>
        <dd>{why.leadTimeDemand}</dd>
        <dt>Safety buffer for busy days</dt>
        <dd>{f.safetyStock}</dd>
        <dt>Order when stock reaches</dt>
        <dd>{Math.ceil(f.reorderPoint)}</dd>
        <dt>Stock after ordering (delivery plus {why.coverDays} days)</dt>
        <dd>{Math.ceil(why.targetStock)}</dd>
        <dt>Packs of</dt>
        <dd>{f.packSize}</dd>
        {f.recommendedOrderQty > 0 && (
          <>
            <dt>Order cost, about</dt>
            <dd>{usd(f.recommendedOrderQty * f.costCents)}</dd>
          </>
        )}
      </dl>
      <div className="row" style={{ marginTop: 6 }}>
        <label className="small" htmlFor={`count-${f.productId}`}>Shelf count</label>
        <input id={`count-${f.productId}`} className="qty" type="number" min={0} value={counted} onChange={(e) => setCounted(e.target.value)} />
        <button className="btn btn-small" onClick={() => void saveCount()}>Save count</button>
      </div>
      {error && <div className="small error-text">{error}</div>}
    </details>
  );
}
