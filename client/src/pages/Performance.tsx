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
            <p className="muted small">{p.from} to {p.to}. Estimated from your records.</p>
            <div className="stats">
              <Stat label="Sales" value={usd(p.revenueCents)} />
              <Stat label="Profit on goods" value={usd(p.grossProfitCents)} hint={`${p.grossMarginPct}% margin`} />
              <Stat label="Costs" value={usd(p.expensesCents + p.stockLossCents)} hint="Running costs and damaged stock" />
              <Stat label="Estimated profit" value={usd(p.netProfitCents)} tone={p.netProfitCents > 0 ? "good" : "warn"} />
            </div>
          </>
        )}
      </Card>

      {p && (
        <>
          {p.warnings.length > 0 && <div className="alert alert-warn">{p.warnings.map((w) => <div key={w}>{w}</div>)}</div>}

          {p.savings && (
            <Card title="Savings suggestion">
              <p className="big">Put aside {usd(p.savings.weeklyAmountCents)} a week</p>
              <p className="muted small">{p.savings.reason} In 6 weeks: {usd(p.savings.weeklyAmountCents * 6)} for stock, with no fees.</p>
              <button className="link-btn small" onClick={() => go("learn")}>Why keep shop money separate?</button>
            </Card>
          )}

          <details className="block">
            <summary>How each product is doing</summary>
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
                      <td className="num" style={r.daysOfCover !== null && r.daysOfCover > 21 ? { color: "var(--warn)", fontWeight: 700 } : undefined}>{r.daysOfCover ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {p.slowMovers.length > 0 && <p className="small">Slow movers: {p.slowMovers.join(", ")}. Order less of these.</p>}
          </details>

          <details className="block">
            <summary>Costs and cash</summary>
            <dl className="kv">
              <dt>Cash in: cash</dt><dd>{usd(p.byPayment.cash)}</dd>
              <dt>Cash in: EcoCash</dt><dd>{usd(p.byPayment.ecocash)}</dd>
              {Object.entries(p.expensesByCategory).sort((a, b) => b[1] - a[1]).map(([c, v]) => (
                <span key={c} style={{ display: "contents" }}><dt style={{ textTransform: "capitalize" }}>{c}</dt><dd>{usd(v)}</dd></span>
              ))}
              <dt>Damaged or expired (at cost)</dt><dd>{usd(p.stockLossCents)}</dd>
              <dt>Stock bought</dt><dd>{usd(p.stockPurchasesCents)}</dd>
              <dt>Cash left after buying stock</dt><dd>{usd(p.cashFlowCents)}</dd>
            </dl>
          </details>
        </>
      )}
    </div>
  );
}
