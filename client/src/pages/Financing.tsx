import { useEffect, useState } from "react";
import { api, usd, type FinancingResponse } from "../api";
import { Bars, Card, ErrorBox, SimulatedBanner, SourceBadge, useLoad } from "../components";

const DECISION_TEXT: Record<string, string> = {
  approved: "Approved (simulated)",
  approved_reduced: "Approved for a smaller amount (simulated)",
  referred: "Sent to the bank for review (simulated)",
  needs_consent: "Consent needed",
  invalid: "Check the amounts",
};

export function FinancingPage({ presetTotalCents }: { presetTotalCents: number | null }) {
  const [orderTotal, setOrderTotal] = useState(300);
  const [own, setOwn] = useState(100);
  const [consent, setConsent] = useState(false);
  const [language, setLanguage] = useState<"en" | "sn">("en");
  const [result, setResult] = useState<FinancingResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const profile = useLoad(() => api.financingProfile());

  useEffect(() => {
    if (presetTotalCents) setOrderTotal(Math.ceil(presetTotalCents / 100));
  }, [presetTotalCents]);

  const requested = Math.max(0, orderTotal - own);

  async function check() {
    setBusy(true);
    setError(null);
    try {
      setResult(
        await api.simulateFinancing({
          orderTotalCents: Math.round(orderTotal * 100),
          ownContributionCents: Math.round(own * 100),
          consent,
          language,
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <SimulatedBanner>
        No real money moves and the partner bank is fictional. In real life a registered bank would underwrite the loan (RBZ 2026 Monetary
        Policy Statement, paragraph 255(iii)) and pay the supplier directly. EcoStock only prepares the evidence.
      </SimulatedBanner>

      <div className="flow" aria-label="How stock financing works">
        <div className="flow-step"><strong>1</strong> Trader pays {usd(own * 100)}</div>
        <div className="flow-step"><strong>2</strong> Bank pays supplier {usd(requested * 100)}</div>
        <div className="flow-step"><strong>3</strong> Stock delivered to the shop</div>
        <div className="flow-step"><strong>4</strong> Small share of daily EcoCash takings repays</div>
      </div>

      <div className="grid-2">
        <Card title="Stock financing request">
          <div className="form">
            <label className="label" htmlFor="order-total">Stock order total (US$)</label>
            <input id="order-total" type="number" min={1} value={orderTotal} onChange={(e) => setOrderTotal(Math.max(0, Number(e.target.value) || 0))} />
            <label className="label" htmlFor="own">I will pay myself (US$)</label>
            <input id="own" type="number" min={0} value={own} onChange={(e) => setOwn(Math.max(0, Number(e.target.value) || 0))} />
            <p className="requested">
              Requesting from partner bank: <strong>{usd(requested * 100)}</strong>
            </p>
            <fieldset className="lang">
              <legend className="label">Explain the result in</legend>
              <label><input type="radio" name="lang" checked={language === "en"} onChange={() => setLanguage("en")} /> English</label>
              <label><input type="radio" name="lang" checked={language === "sn"} onChange={() => setLanguage("sn")} /> Shona</label>
            </fieldset>
            <label className="consent">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>I agree to let the partner bank see my EcoCash receipt history for this check only.</span>
            </label>
            <button className="btn btn-primary" disabled={busy || requested <= 0} onClick={check}>
              {busy ? "Checking..." : "Check eligibility"}
            </button>
          </div>
        </Card>

        <Card title="EcoCash receipts, last 12 weeks (sample)">
          {profile.data ? (
            <Bars
              values={profile.data.weeklyReceiptsCents}
              labels={profile.data.weeklyReceiptsCents.map((_, i) => `W${i + 1}`)}
              format={(c) => `$${Math.round(c / 100)}`}
            />
          ) : profile.error ? (
            <ErrorBox message={profile.error} />
          ) : null}
          <p className="muted small">Banks cannot see how a tuckshop is doing. Regular EcoCash takings show a real, active business.</p>
        </Card>
      </div>

      {error && <ErrorBox message={error} />}

      {result && (
        <Card title="Result" action={<span className={`decision decision-${result.decision}`}>{DECISION_TEXT[result.decision]}</span>}>
          <div aria-live="polite">
            {result.score !== null && (
              <div className="score">
                <span>Stock score</span>
                <div className="score-bar"><div style={{ width: `${result.score}%` }} /></div>
                <strong>{result.score}/100</strong>
              </div>
            )}
            {result.approvedCents > 0 && (
              <p className="big">
                {usd(result.approvedCents)} paid straight to the supplier by {result.lenderName}
              </p>
            )}
            <ul className="reasons">
              {result.reasons.map((r) => (
                <li key={r.text} className={r.ok ? "ok" : "no"}>
                  <span aria-hidden="true">{r.ok ? "✓" : "✗"}</span> {r.text}
                </li>
              ))}
            </ul>
            {result.terms && (
              <dl className="kv terms">
                <dt>Fee (simulated)</dt>
                <dd>{usd(result.terms.feeCents)}</dd>
                <dt>Total to repay</dt>
                <dd>{usd(result.terms.totalRepayCents)}</dd>
                <dt>Repayment</dt>
                <dd>{result.terms.sweepPercent}% of each day's EcoCash takings</dd>
                <dt>Expected to clear in</dt>
                <dd>about {result.terms.estimatedDaysToRepay} days (term {result.terms.termDays} days)</dd>
              </dl>
            )}
            <div className="explain">
              <SourceBadge source={result.explanation.source} />
              <p>{result.explanation.text}</p>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
