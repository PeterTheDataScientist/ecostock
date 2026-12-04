import { api, usd } from "../api";
import type { PageId } from "../App";
import { Bars, Card, ErrorBox, KindBadge, Loading, Stat, StatusPill, useLoad, weekdayShort } from "../components";

export function DashboardPage({ go }: { go: (id: PageId) => void }) {
  const { data, error, loading, reload } = useLoad(api.dashboard);
  if (loading && !data) return <Loading label="Loading your shop" />;
  if (error || !data) return <ErrorBox message={error ?? "No data"} onRetry={reload} />;

  const pay = data.weekByPayment;
  const payTotal = pay.cash + pay.ecocash + pay.other;
  const loan = data.financing;

  return (
    <div className="stack">
      {loan && loan.reminders.length > 0 && (
        <div className="alert alert-warn" role="status">
          {loan.reminders.map((r) => <div key={r}>{r}</div>)}
        </div>
      )}

      <div className="stats">
        <Stat label="Sales today" value={usd(data.todayRevenueCents)} hint={`${data.todayUnits} items sold`} />
        <Stat label="Profit this week" value={usd(data.weekNetProfitCents)} hint="Estimated, after costs" tone={data.weekNetProfitCents > 0 ? "good" : "warn"} />
        <Stat label="Items to order" value={String(data.alerts.length)} hint={data.alerts.length ? "Running low" : "All fine"} tone={data.alerts.length ? "warn" : "good"} />
        <Stat
          label="Loan balance"
          value={loan ? usd(loan.balanceCents) : "No loan"}
          hint={loan?.nextDue ? `Next ${usd(loan.nextDue.amountCents)} on ${loan.nextDue.dueOn}` : loan ? "All repaid" : "Simulated stock loans"}
        />
      </div>

      <div className="grid-2">
        <Card title="Sales, last 7 days">
          <Bars values={data.last7Days.map((d) => d.revenueCents)} labels={data.last7Days.map((d) => weekdayShort(d.date))} format={(c) => `$${Math.round(c / 100)}`} />
          {payTotal > 0 && (
            <p className="split-line">
              EcoCash {usd(pay.ecocash)} ({Math.round((pay.ecocash / payTotal) * 100)}%), cash {usd(pay.cash)}
            </p>
          )}
        </Card>

        <Card title="Order soon" action={<button className="btn btn-small" onClick={() => go("restock")}>Compare suppliers</button>}>
          {data.alerts.length === 0 ? (
            <p className="muted">All stock is fine for now.</p>
          ) : (
            <ul className="alert-list">
              {data.alerts.map((a) => (
                <li key={a.productId}>
                  <span>
                    <strong>{a.name}</strong> <StatusPill status={a.status} />
                  </span>
                  <span className="alert-days">{a.daysRemaining === null ? "" : `${a.daysRemaining} days left`}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Latest records" action={<button className="btn btn-small" onClick={() => go("record")}>Show all</button>}>
        <ul className="alert-list">
          {data.recentActivity.slice(0, 5).map((r) => (
            <li key={`${r.kind}-${r.id}`}>
              <span>
                <KindBadge kind={r.kind} /> {r.quantity ? `${r.quantity} x ` : ""}
                {r.label}
              </span>
              <span>{usd(r.amountCents)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
