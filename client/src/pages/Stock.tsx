import { api, usd } from "../api";
import { Card, ErrorBox, Loading, StatusPill, useLoad } from "../components";

export function StockPage({ go }: { go: (page: string) => void }) {
  const { data, error, loading, reload } = useLoad(() => api.forecast());
  if (loading && !data) return <Loading label="Working out your stock" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;
  const needOrder = data.filter((f) => f.recommendedOrderQty > 0);

  return (
    <div className="stack">
      <Card
        title="Stock and predictions"
        action={needOrder.length > 0 && <button className="btn btn-primary btn-small" onClick={() => go("restock")}>Restock {needOrder.length} items</button>}
      >
        <p className="muted">
          Days left uses your average daily sales over the last 14 days. The reorder point covers the delivery time plus a safety buffer for busy days.
        </p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Product</th>
                <th className="num">In stock</th>
                <th className="num">Sells a day</th>
                <th className="num">Days left</th>
                <th className="num">Reorder at</th>
                <th>Status</th>
                <th className="num">Order</th>
              </tr>
            </thead>
            <tbody>
              {data.map((f) => (
                <tr key={f.productId}>
                  <td>
                    <strong>{f.name}</strong>
                    <div className="muted small">{f.explanation}</div>
                  </td>
                  <td className="num">{f.stockQty}</td>
                  <td className="num">{f.averageDailySales}</td>
                  <td className="num">{f.daysRemaining ?? "-"}</td>
                  <td className="num">{Math.ceil(f.reorderPoint)}</td>
                  <td>
                    <StatusPill status={f.status} />
                  </td>
                  <td className="num">
                    {f.recommendedOrderQty > 0 ? (
                      <span title={`Packs of ${f.packSize}`}>
                        {f.recommendedOrderQty} <span className="muted small">(~{usd(f.recommendedOrderQty * f.priceCents)} retail)</span>
                      </span>
                    ) : (
                      "-"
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
