import { useEffect, useState } from "react";
import { api, usd, type SupplierComparison } from "../api";
import { Card, ErrorBox, Loading, useLoad } from "../components";
import { CATALOG_BY_ID, SUPPLIERS_BY_ID } from "../../../shared/catalog";

interface BasketLine {
  productId: string;
  quantity: number;
}

export function RestockPage({ onFinance, onStockChanged }: { onFinance: (totalCents: number) => void; onStockChanged: () => void }) {
  const rec = useLoad(() => api.recommended());
  const orders = useLoad(() => api.orders());
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [comparison, setComparison] = useState<SupplierComparison | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (rec.data) {
      setBasket(rec.data.basket);
      setComparison(rec.data.comparison);
    }
  }, [rec.data]);

  async function reprice(next: BasketLine[]) {
    setBasket(next);
    const items = next.filter((b) => b.quantity > 0);
    if (items.length === 0) {
      setComparison(null);
      return;
    }
    try {
      setComparison(await api.compare(items));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function order(supplierId: string) {
    setBusy(true);
    setError(null);
    try {
      const o = await api.placeOrder(supplierId, basket.filter((b) => b.quantity > 0));
      setMessage(`Order #${o.id} placed with ${SUPPLIERS_BY_ID.get(supplierId)?.name} for ${usd(o.totalCents)}.`);
      void orders.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function receive(id: number) {
    setError(null);
    try {
      await api.receiveOrder(id);
      setMessage(`Order #${id} delivered. Stock updated.`);
      void orders.reload();
      void rec.reload();
      onStockChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (rec.loading && !rec.data) return <Loading label="Working out what to order" />;
  if (rec.error) return <ErrorBox message={rec.error} onRetry={rec.reload} />;

  const best = comparison?.quotes.find((q) => q.supplierId === comparison.bestSupplierId) ?? null;

  return (
    <div className="stack">
      {error && <ErrorBox message={error} />}
      {message && <div className="alert alert-success" role="status">{message}</div>}

      <Card title="What to order">
        {basket.length === 0 ? (
          <p className="muted">Nothing needs ordering right now. Your stock covers the coming days.</p>
        ) : (
          <>
            <p className="muted">Suggested from your sales and delivery times, rounded up to full packs. Change any quantity to re-price.</p>
            <table className="table compact">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Quantity</th>
                  <th className="num">Pack size</th>
                </tr>
              </thead>
              <tbody>
                {basket.map((b) => {
                  const p = CATALOG_BY_ID.get(b.productId);
                  return (
                    <tr key={b.productId}>
                      <td>{p?.name ?? b.productId}</td>
                      <td className="num">
                        <input
                          className="qty"
                          type="number"
                          min={0}
                          step={p?.packSize ?? 1}
                          aria-label={`Order quantity for ${p?.name}`}
                          value={b.quantity}
                          onChange={(e) =>
                            void reprice(basket.map((x) => (x.productId === b.productId ? { ...x, quantity: Math.max(0, Math.floor(Number(e.target.value) || 0)) } : x)))
                          }
                        />
                      </td>
                      <td className="num">{p?.packSize}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </Card>

      {comparison && (
        <Card title="Compare suppliers">
          {best && comparison.savingCents > 0 && (
            <p className="alert alert-success">
              <strong>{best.supplierName}</strong> is cheapest for the full order, saving {usd(comparison.savingCents)} against the dearest option.
            </p>
          )}
          <div className="quotes">
            {comparison.quotes.map((q) => (
              <div key={q.supplierId} className={`quote ${q.supplierId === comparison.bestSupplierId ? "quote-best" : ""} ${q.complete ? "" : "quote-incomplete"}`}>
                {q.supplierId === comparison.bestSupplierId && <span className="badge badge-ai">Best price</span>}
                <h3>{q.supplierName}</h3>
                <p className="muted small">{q.area} · delivery in {q.leadTimeDays} {q.leadTimeDays === 1 ? "day" : "days"}</p>
                <dl className="kv">
                  <dt>Goods</dt>
                  <dd>{usd(q.subtotalCents)}</dd>
                  <dt>Delivery</dt>
                  <dd>{q.deliveryCents === 0 ? "Free" : usd(q.deliveryCents)}</dd>
                  <dt>Total</dt>
                  <dd><strong>{usd(q.totalCents)}</strong></dd>
                </dl>
                {q.missing.length > 0 && (
                  <p className="alert alert-warn small">Does not stock: {q.missing.map((m) => CATALOG_BY_ID.get(m)?.name ?? m).join(", ")}</p>
                )}
                <div className="row">
                  <button className="btn btn-primary btn-small" disabled={!q.complete || busy} onClick={() => void order(q.supplierId)}>
                    Order here
                  </button>
                  <button className="btn btn-small" disabled={!q.complete} onClick={() => onFinance(q.totalCents)}>
                    Finance this
                  </button>
                </div>
              </div>
            ))}
          </div>
          <p className="muted small">Supplier names and prices are sample data for the demo.</p>
        </Card>
      )}

      <Card title="Orders">
        {orders.data && orders.data.length > 0 ? (
          <table className="table compact">
            <thead>
              <tr>
                <th>#</th>
                <th>Supplier</th>
                <th className="num">Total</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {orders.data.map((o) => (
                <tr key={o.id}>
                  <td>{o.id}</td>
                  <td>{SUPPLIERS_BY_ID.get(o.supplierId)?.name ?? o.supplierId}</td>
                  <td className="num">{usd(o.totalCents)}</td>
                  <td>{o.status === "received" ? "Delivered" : "On the way"}</td>
                  <td>
                    {o.status === "placed" && (
                      <button className="btn btn-small" onClick={() => void receive(o.id)}>
                        Mark delivered
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">No orders yet.</p>
        )}
      </Card>
    </div>
  );
}
