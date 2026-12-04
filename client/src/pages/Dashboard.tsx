import { api, usd } from "../api";
import type { PageId } from "../App";
import { Bars, Card, ErrorBox, KindBadge, Loading, Stat, StatusPill, useLoad, weekdayShort } from "../components";

export function DashboardPage({ go }: { go: (id: PageId) => void }) {
  const { data, error, loading, reload } = useLoad(api.dashboard);
  if (loading && !data) return <Loading label="Loading your shop" />;
  if (error || !data) return <ErrorBox message={error ?? "No data"} onRetry={reload} />;

  const pay = data.weekByPayment;
  const payTotal = Math.max(1, pay.cash + pay.ecocash + pay.other);

  return (
    <div className="stack">
      <div className="cta">
        <div>
          <strong>Record today's business</strong>
          <p>Type or speak in Shona or English: sales, stock bought, costs, damaged goods. Or scan a receipt.</p>
        </div>
        <button className="btn" onClick={() => go("record")}>
          Record now
        </button>
      </div>

      {data.financing && (
        <div className="alert alert-warn" role="status">
          <strong>Simulated stock loan:</strong> balance {usd(data.financing.balanceCents)}
          {data.financing.nextDue && `, next instalment ${usd(data.financing.nextDue.amountCents)} due ${data.financing.nextDue.dueOn}`}.
          {data.financing.reminders.map((r) => (
            <div key={r}>{r}</div>
          ))}
          <button className="btn btn-small" style={{ marginLeft: 8 }} onClick={() => go("finance")}>
            View
          </button>
        </div>
      )}

      <div className="stats">
        <Stat label="Sales today" value={usd(data.todayRevenueCents)} hint={`${data.todayUnits} items`} />
        <Stat label="Sales, last 7 days" value={usd(data.weekRevenueCents)} />
        <Stat
          label="Estimated profit, 7 days"
          value={usd(data.weekNetProfitCents)}
          hint={`${usd(data.weekGrossProfitCents)} on goods, less ${usd(data.weekExpensesCents)} costs and losses`}
          tone={data.weekNetProfitCents > 0 ? "good" : "warn"}
        />
        <Stat label="Stock on the shelf" value={usd(data.stockValueCents)} hint={`${usd(data.stockValueAtCostCents)} at cost`} />
        <Stat label="Need ordering" value={String(data.alerts.length)} hint="products" tone={data.alerts.length ? "warn" : "good"} />
      </div>

      <div className="grid-2">
        <Card title="Sales, last 7 days">
          <Bars values={data.last7Days.map((d) => d.revenueCents)} labels={data.last7Days.map((d) => weekdayShort(d.date))} format={(c) => `$${Math.round(c / 100)}`} />
          <p className="small muted">How customers paid this week</p>
          <div className="split" aria-hidden="true">
            <div className="split-cash" style={{ width: `${(pay.cash / payTotal) * 100}%` }} />
            <div className="split-ecocash" style={{ width: `${(pay.ecocash / payTotal) * 100}%` }} />
            <div className="split-other" style={{ width: `${(pay.other / payTotal) * 100}%` }} />
          </div>
          <div className="legend">
            <span><i className="split-cash" />Cash {usd(pay.cash)}</span>
            <span><i className="split-ecocash" />EcoCash {usd(pay.ecocash)}</span>
            {pay.other > 0 && <span><i className="split-other" />Other {usd(pay.other)}</span>}
          </div>
        </Card>

        <Card title="Order soon" action={<button className="btn btn-small" onClick={() => go("restock")}>Compare suppliers</button>}>
          {data.alerts.length === 0 ? (
            <p className="muted">All stock is fine for now.</p>
          ) : (
            <ul className="alert-list">
              {data.alerts.map((a) => (
                <li key={a.productId}>
                  <div>
                    <strong>{a.name}</strong> <StatusPill status={a.status} />
                    <div className="small muted">{a.explanation}</div>
                  </div>
                  <span className="alert-days">{a.daysRemaining === null ? "" : `${a.daysRemaining} d`}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Latest records" action={<button className="btn btn-small" onClick={() => go("record")}>See all</button>}>
        <div className="table-wrap">
          <table className="table compact">
            <thead>
              <tr>
                <th>Type</th>
                <th>Item</th>
                <th className="num">Qty</th>
                <th className="num">Amount</th>
                <th className="hide-sm">Paid by</th>
                <th className="hide-sm">Date</th>
              </tr>
            </thead>
            <tbody>
              {data.recentActivity.map((r) => (
                <tr key={`${r.kind}-${r.id}`}>
                  <td><KindBadge kind={r.kind} /></td>
                  <td>{r.label}</td>
                  <td className="num">{r.quantity ?? ""}</td>
                  <td className="num">{usd(r.amountCents)}</td>
                  <td className="hide-sm">{r.paymentMethod === "ecocash" ? "EcoCash" : r.paymentMethod === "cash" ? "Cash" : r.paymentMethod ?? ""}</td>
                  <td className="small muted hide-sm">{r.date}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
