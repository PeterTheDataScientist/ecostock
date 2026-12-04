import { useState } from "react";
import { api, usd } from "../api";
import type { PageId } from "../App";
import { Card, ErrorBox, Loading, Stat, useLoad } from "../components";

export function PerformancePage({ go }: { go: (id: PageId) => void }) {
  const [days, setDays] = useState<7 | 28>(7);
  const { data: p, error, loading, reload } = useLoad(() => api.performance(days), [days]);

  return (
    <div className="stack">
      <Card
        title="Business performance"
        action={
          <div className="segmented" role="tablist" aria-label="Period">
            <button role="tab" aria-selected={days === 7} className={days === 7 ? "on" : ""} onClick={() => setDays(7)}>Last 7 days</button>
            <button role="tab" aria-selected={days === 28} className={days === 28 ? "on" : ""} onClick={() => setDays(28)}>Last 4 weeks</button>
          </div>
        }
      >
        {loading && !p ? <Loading label="Adding up your records" /> : error || !p ? <ErrorBox message={error ?? "No data"} onRetry={reload} /> : (
          <>
            <p className="muted small">{p.from} to {p.to}. Profit is an estimate from your records: sales minus the cost of the goods sold, damaged stock and running costs.</p>
            <div className="stats">
              <Stat label="Sales" value={usd(p.revenueCents)} hint={`Cash ${usd(p.byPayment.cash)}, EcoCash ${usd(p.byPayment.ecocash)}`} />
              <Stat label="Profit on goods" value={usd(p.grossProfitCents)} hint={`${p.grossMarginPct}% margin`} tone="good" />
              <Stat label="Running costs" value={usd(p.expensesCents)} />
              <Stat label="Damaged or expired" value={usd(p.stockLossCents)} tone={p.stockLossCents > 0 ? "warn" : undefined} />
              <Stat label="Estimated profit" value={usd(p.netProfitCents)} tone={p.netProfitCents > 0 ? "good" : "warn"} />
              <Stat label="Cash left after buying stock" value={usd(p.cashFlowCents)} hint={`Stock bought ${usd(p.stockPurchasesCents)}`} tone={p.cashFlowCents >= 0 ? undefined : "warn"} />
            </div>
          </>
        )}
      </Card>

      {p && (
        <>
          {p.warnings.length > 0 && (
            <div className="alert alert-warn">
              {p.warnings.map((w) => <div key={w}>{w}</div>)}
            </div>
          )}
          <div className="grid-2">
            {p.savings && (
              <Card title="Savings suggestion">
                <p className="big">Put aside {usd(p.savings.weeklyAmountCents)} a week</p>
                <p className="muted">{p.savings.reason}</p>
                <p className="small">After 6 weeks that is {usd(p.savings.weeklyAmountCents * 6)} of your own money for stock, with no fees to pay.</p>
                <button className="btn btn-small" onClick={() => go("learn")}>Why separate shop money?</button>
              </Card>
            )}
            <Card title="Where the money went">
              {Object.keys(p.expensesByCategory).length === 0 ? (
                <p className="muted">No running costs recorded in this period.</p>
              ) : (
                <table className="table compact">
                  <tbody>
                    {Object.entries(p.expensesByCategory).sort((a, b) => b[1] - a[1]).map(([c, v]) => (
                      <tr key={c}><td style={{ textTransform: "capitalize" }}>{c}</td><td className="num">{usd(v)}</td></tr>
                    ))}
                    {p.stockLossCents > 0 && <tr><td>Damaged or expired stock (at cost)</td><td className="num">{usd(p.stockLossCents)}</td></tr>}
                  </tbody>
                </table>
              )}
            </Card>
          </div>

          <Card title="How each product is doing">
            <p className="muted small">Sorted by profit. Turnover is how many times the current stock sold in the period. Days of cover above 21 means money is sitting on the shelf.</p>
            <div className="table-wrap">
              <table className="table compact">
                <thead>
                  <tr><th>Product</th><th className="num">Sold</th><th className="num">Sales</th><th className="num">Profit</th><th className="num">Margin</th><th className="num">Turnover</th><th className="num">Days of cover</th></tr>
                </thead>
                <tbody>
                  {p.products.map((r) => (
                    <tr key={r.productId}>
                      <td>{r.name}{r.costEstimated && r.unitsSold > 0 && <span className="small muted"> (typical cost)</span>}</td>
                      <td className="num">{r.unitsSold}</td>
                      <td className="num">{usd(r.revenueCents)}</td>
                      <td className="num">{usd(r.grossProfitCents)}</td>
                      <td className="num">{r.marginPct}%</td>
                      <td className="num">{r.turnover}</td>
                      <td className="num" style={r.daysOfCover !== null && r.daysOfCover > 21 ? { color: "#b7791f", fontWeight: 700 } : undefined}>{r.daysOfCover ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {p.slowMovers.length > 0 && <p className="small">Slow movers: {p.slowMovers.join(", ")}. Order less of these next time.</p>}
          </Card>
        </>
      )}
    </div>
  );
}
