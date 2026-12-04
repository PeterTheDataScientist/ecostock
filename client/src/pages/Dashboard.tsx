import { api, usd } from "../api";
import { Bars, Card, ErrorBox, Loading, Stat, StatusPill, useLoad, weekdayShort } from "../components";

const SOURCE_LABEL: Record<string, string> = {
  seed: "Sample history",
  caimex: "CAIMEx",
  fallback: "Offline parser",
  manual: "Typed by hand",
};

export function DashboardPage({ go }: { go: (page: string) => void }) {
  const { data, error, loading, reload } = useLoad(() => api.dashboard());
  if (loading && !data) return <Loading label="Loading your shop" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <div className="stack">
      <div className="stats">
        <Stat label="Sales today" value={usd(data.todayRevenueCents)} hint={`${data.todayUnits} items`} />
        <Stat label="Last 7 days" value={usd(data.weekRevenueCents)} />
        <Stat label="Stock value" value={usd(data.stockValueCents)} hint="at selling price" />
        <Stat
          label="Low-stock alerts"
          value={String(data.alerts.length)}
          hint={data.alerts.length ? "needs attention" : "all good"}
          tone={data.alerts.length ? "warn" : "good"}
        />
      </div>

      {data.alerts.length > 0 && (
        <Card title="Running low" action={<button className="btn btn-primary btn-small" onClick={() => go("restock")}>Plan restock</button>}>
          <ul className="alert-list">
            {data.alerts.map((a) => (
              <li key={a.productId}>
                <div>
                  <strong>{a.name}</strong> <StatusPill status={a.status} />
                  <p className="muted">{a.explanation}</p>
                </div>
                <span className="alert-days">
                  {a.daysRemaining !== null ? `${a.daysRemaining} days left` : "Out"}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid-2">
        <Card title="Sales, last 7 days">
          <Bars
            values={data.last7Days.map((d) => d.revenueCents)}
            labels={data.last7Days.map((d) => weekdayShort(d.date))}
            format={(c) => `$${Math.round(c / 100)}`}
          />
        </Card>
        <Card title="Stock on hand" action={<button className="btn btn-small" onClick={() => go("stock")}>All stock</button>}>
          <table className="table compact">
            <thead>
              <tr>
                <th>Product</th>
                <th className="num">In stock</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.stock.map((s) => (
                <tr key={s.productId}>
                  <td>{s.name}</td>
                  <td className="num">{s.stockQty}</td>
                  <td>
                    <StatusPill status={s.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <Card title="Recent sales" action={<button className="btn btn-primary btn-small" onClick={() => go("sell")}>Record a sale</button>}>
        {data.recentSales.length === 0 ? (
          <p className="muted">No sales yet.</p>
        ) : (
          <table className="table compact">
            <thead>
              <tr>
                <th>Day</th>
                <th>Product</th>
                <th className="num">Qty</th>
                <th className="num">Total</th>
                <th>Recorded by</th>
              </tr>
            </thead>
            <tbody>
              {data.recentSales.map((s) => (
                <tr key={s.id}>
                  <td>{s.soldOn === data.today ? "Today" : weekdayShort(s.soldOn)}</td>
                  <td>{s.name}</td>
                  <td className="num">{s.quantity}</td>
                  <td className="num">{usd(s.totalCents)}</td>
                  <td className="muted">{SOURCE_LABEL[s.source] ?? s.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
