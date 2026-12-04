import { useState } from "react";
import { api, usd, type ActiveLoan, type Assessment, type LenderResponse, type Recommendation } from "../api";
import type { PageId } from "../App";
import { Card, ErrorBox, EvidenceTag, Loading, Meter, SimulatedBanner, SourceTag, useLoad } from "../components";

const REC_LABEL: Record<Recommendation, string> = {
  apply: "Affordable: you can apply",
  apply_smaller: "Borrow less: a smaller amount is safer",
  increase_contribution: "Put in more of your own money first",
  save_first: "Save first: borrowing now is risky",
  do_not_borrow: "Do not borrow right now",
  needs_consent: "Consent needed",
  invalid: "No need to borrow",
};

const DECISION_LABEL: Record<LenderResponse["decision"], string> = {
  approved: "Approved (simulated)",
  approved_smaller: "Approved for a smaller amount (simulated)",
  referred: "Referred to a person at the bank (simulated)",
};

export function FinancingPage({ presetTotalCents, go }: { presetTotalCents: number | null; go: (id: PageId) => void }) {
  const profile = useLoad(() => api.healthProfile());
  const active = useLoad(() => api.activeFinancing());
  const [total, setTotal] = useState(presetTotalCents ? (presetTotalCents / 100).toFixed(2) : "300");
  const [own, setOwn] = useState(presetTotalCents ? String(Math.ceil(presetTotalCents / 300)) : "100");
  const [debt, setDebt] = useState("0");
  const [consent, setConsent] = useState(false);
  const [includeEcocash, setIncludeEcocash] = useState(false);
  const [language, setLanguage] = useState<"en" | "sn">("en");
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [lender, setLender] = useState<LenderResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Assessment id whose CAIMEx wording is still on its way. */
  const [rewordingId, setRewordingId] = useState<number | null>(null);

  async function assess() {
    setBusy("Checking what you can afford");
    setError(null);
    setLender(null);
    setAgreed(false);
    try {
      const a = await api.assessFinancing({
        orderTotalCents: Math.round(Number(total) * 100),
        ownContributionCents: Math.round(Number(own) * 100),
        existingDebtWeeklyCents: Math.round(Number(debt) * 100),
        consent,
        includeEcocash,
        language,
      });
      setAssessment(a);
      void profile.reload();
      if (a.explanationPending) {
        // The standard wording shows at once; the CAIMEx wording replaces it when it arrives.
        setRewordingId(a.id);
        api
          .explainFinancing(a.id, language)
          .then((r) => setAssessment((prev) => (prev && prev.id === a.id ? { ...prev, explanation: r.explanation } : prev)))
          .catch(() => undefined)
          .finally(() => setRewordingId((id) => (id === a.id ? null : id)));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function submit() {
    if (!assessment) return;
    setBusy("Sending to the partner bank (simulated)");
    setError(null);
    try {
      setLender((await api.submitFinancing(assessment.id)).lender);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function accept() {
    if (!assessment) return;
    setError(null);
    try {
      await api.acceptFinancing(assessment.id);
      setAssessment(null);
      setLender(null);
      void active.reload();
      void profile.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function decline() {
    if (!assessment) return;
    await api.withdrawFinancing(assessment.id).catch(() => undefined);
    setAssessment(null);
    setLender(null);
  }

  const a = assessment?.application;
  const p = profile.data;

  return (
    <div className="stack">
      <SimulatedBanner>
        EcoStock never lends. A registered bank decides (RBZ 2026 Monetary Policy Statement, paragraph 255(iii)). Demo Partner Bank is fictional.
      </SimulatedBanner>

      {active.data && <LoanTracker loan={active.data} go={go} onChanged={() => { void active.reload(); void profile.reload(); }} />}

      <Card title="1. Your Business Health Profile">
        {profile.loading && !p ? <Loading /> : profile.error || !p ? <ErrorBox message={profile.error ?? "No profile"} onRetry={profile.reload} /> : (
          <>
            <div className="row" style={{ marginTop: 0 }}>
              <span className="score-big">{p.score}</span>
              <span className="muted">/ 100</span>
              <span className={`band band-${p.band}`}>{p.band}</span>
            </div>
            <p className="small"><strong>{p.verifiedWeightPct}%</strong> of the score rests on verified data. {p.summary}</p>
            <details className="more">
              <summary>What the score is made of</summary>
              <ul className="components">
                {p.components.map((c) => (
                  <li key={c.key}>
                    <span className="small"><strong>{c.label}</strong> <EvidenceTag evidence={c.evidence} source={c.source} /></span>
                    <Meter value={c.score} label={c.label} />
                    <span className="small num">{c.score}</span>
                    <span className="detail">{c.detail} Source: {c.source}.</span>
                  </li>
                ))}
              </ul>
              <p className="small muted">{p.ecocashIncluded ? "EcoCash history included, as you allowed." : "Built from your records only. EcoCash history is optional."} {p.disclaimer}</p>
            </details>
          </>
        )}
      </Card>

      <Card title="2. Check a stock loan">
        <div className="inputs-3">
          <div>
            <label className="label" htmlFor="f-total">Stock order total ($)</label>
            <input id="f-total" type="number" min={1} step={1} value={total} onChange={(e) => setTotal(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="f-own">Your own money towards it ($)</label>
            <input id="f-own" type="number" min={0} step={1} value={own} onChange={(e) => setOwn(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="f-debt">Other debts you repay a week ($)</label>
            <input id="f-debt" type="number" min={0} step={1} value={debt} onChange={(e) => setDebt(e.target.value)} />
          </div>
        </div>
        <p className="small muted">Borrowing {usd(Math.max(0, Math.round((Number(total) - Number(own)) * 100)))} over 6 weeks. Fee 5% plus $1 (illustrative).</p>
        <label className="consent">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>I agree to share my Business Health Profile with the partner bank. I can withdraw this on My data.</span>
        </label>
        <fieldset className="lang">
          <legend className="small muted">Explain in</legend>
          <label><input type="radio" name="lang" checked={language === "en"} onChange={() => setLanguage("en")} /> English</label>
          <label><input type="radio" name="lang" checked={language === "sn"} onChange={() => setLanguage("sn")} /> Shona</label>
        </fieldset>
        <details className="more">
          <summary>More options</summary>
          <label className="consent" style={{ marginTop: 0 }}>
            <input type="checkbox" checked={includeEcocash} onChange={(e) => setIncludeEcocash(e.target.checked)} />
            <span>Also use my EcoCash payment history as evidence (sample data in this demo).</span>
          </label>
        </details>
        <div className="row">
          <button className="btn btn-primary" disabled={!!busy} onClick={() => void assess()}>Check affordability</button>
        </div>
      </Card>

      {busy && <Loading label={busy} />}
      {error && <ErrorBox message={error} />}

      {a && assessment && (
        <Card title="3. Result" action={<SourceTag source={assessment.explanation.source} />}>
          <span className={`rec rec-${a.recommendation}`}>{REC_LABEL[a.recommendation]}</span>
          <div className="explain"><p style={{ margin: 0 }}>{assessment.explanation.text}</p></div>
          {rewordingId === assessment.id && <p className="small muted" style={{ marginTop: 6 }}>CAIMEx is rewording this. It will replace the text above.</p>}

          {a.requestedCents > 0 && a.recommendation !== "needs_consent" && (
            <div className="kpis">
              <div className="kpi"><span>Borrowing</span><strong>{usd(a.requestedCents)}</strong></div>
              <div className="kpi"><span>Weekly instalment</span><strong>{usd(a.weeklyInstalmentCents)}</strong></div>
              <div className="kpi"><span>Total to repay</span><strong>{usd(a.totalRepayCents)}</strong></div>
              <div className="kpi"><span>True cost per month</span><strong>{a.monthlyRateEquivalentPct}%</strong></div>
            </div>
          )}

          <details className="more">
            <summary>Repayment dates and checks</summary>
            {a.requestedCents > 0 && a.recommendation !== "needs_consent" && (
              <div className="grid-2">
                <div>
                  <h3>Repayment dates</h3>
                  <table className="table compact">
                    <thead><tr><th>#</th><th>Due</th><th className="num">Amount</th></tr></thead>
                    <tbody>
                      {a.schedule.map((i) => <tr key={i.number}><td>{i.number}</td><td>{i.dueOn}</td><td className="num">{usd(i.amountCents)}</td></tr>)}
                    </tbody>
                  </table>
                  <p className="small muted">{a.repaymentMethod}</p>
                </div>
                <div>
                  <h3>What it costs</h3>
                  <dl className="kv">
                    <dt>Fee (5%)</dt><dd>{usd(a.feeCents)}</dd>
                    <dt>Admin fee</dt><dd>{usd(a.adminFeeCents)}</dd>
                    <dt>True cost per year</dt><dd>{a.annualRatePct}%</dd>
                    <dt>Your spare cash a week</dt><dd>{usd(a.availableWeeklyCents)}</dd>
                    {a.affordabilityPct !== null && (<><dt>Instalment share of spare cash</dt><dd>{a.affordabilityPct}% (safe limit 35%)</dd></>)}
                  </dl>
                  <p className="small muted">5% looks small, but you repay weekly, so the true cost is about {a.monthlyRateEquivalentPct}% a month.</p>
                </div>
              </div>
            )}
            <ul className="reasons">
              {a.checks.map((c) => <li key={c.text} className={c.ok ? "ok" : "no"}><span>{c.ok ? "✓" : "✗"}</span> {c.text}</li>)}
            </ul>
            {a.alternatives.length > 0 && (
              <>
                <h3>Other options</h3>
                <ul className="small">{a.alternatives.map((t) => <li key={t}>{t}</li>)}</ul>
              </>
            )}
          </details>

          {(a.recommendation === "apply" || a.recommendation === "apply_smaller") && !lender && (
            <>
              <label className="consent">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                <span>I have read the total cost and the repayment dates. The bank decides, and nothing is taken automatically.</span>
              </label>
              <button className="btn btn-primary" disabled={!agreed || !!busy} onClick={() => void submit()}>Send to {a.lenderName}</button>
            </>
          )}
          {(a.recommendation === "save_first" || a.recommendation === "do_not_borrow") && (
            <div className="row">
              <button className="btn" onClick={() => go("money")}>See my savings plan</button>
              <button className="btn" onClick={() => go("restock")}>Use the purchasing budget</button>
            </div>
          )}

          {lender && (
            <div className="card" style={{ marginTop: 12, background: "var(--bg)" }}>
              <h3>{DECISION_LABEL[lender.decision]}</h3>
              <p className="small">{lender.note}</p>
              {lender.approvedCents > 0 && (
                <>
                  <p>Approved <strong>{usd(lender.approvedCents)}</strong>. Repay <strong>{usd(lender.totalRepayCents)}</strong> in {lender.schedule.length} weekly instalments from {lender.schedule[0]?.dueOn}.</p>
                  <div className="row">
                    <button className="btn btn-primary" onClick={() => void accept()}>Accept this offer</button>
                    <button className="btn" onClick={() => void decline()}>No thanks</button>
                  </div>
                </>
              )}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function LoanTracker({ loan, go, onChanged }: { loan: ActiveLoan; go: (id: PageId) => void; onChanged: () => void }) {
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const paidPct = loan.totalCents ? (loan.paidCents / loan.totalCents) * 100 : 0;

  async function repay() {
    try {
      await api.repay(loan.id);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function help() {
    try {
      const r = await api.help(loan.id, message);
      setReply(`Reference ${r.reference}. ${r.message}`);
      setMessage("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Card title="Your stock loan (simulated)">
      {loan.reminders.map((r) => <div key={r} className="alert alert-warn" style={{ marginBottom: 8 }}>{r}</div>)}
      <div className="stats">
        <div className="stat"><span className="stat-label">Still to repay</span><strong className="stat-value">{usd(loan.balanceCents)}</strong><span className="stat-hint">of {usd(loan.totalCents)}</span></div>
        <div className="stat"><span className="stat-label">Next instalment</span><strong className="stat-value">{loan.nextDue ? usd(loan.nextDue.amountCents) : "Paid"}</strong><span className="stat-hint">{loan.nextDue ? `due ${loan.nextDue.dueOn}` : "All done"}</span></div>
      </div>
      <div className="card" style={{ margin: "10px 0", background: "var(--bg)" }}>
        {loan.order ? (
          <>
            <h3>Stock bought with this loan</h3>
            <p style={{ margin: "4px 0" }}>
              Order #{loan.order.id} from {loan.order.supplierName}, {usd(loan.order.totalCents)}.{" "}
              {loan.order.status === "received" ? `Delivered on ${loan.order.receivedOn}.` : `Due ${loan.order.expectedOn}. Mark it received on Suppliers.`}
            </p>
            <p className="paid-bank" style={{ margin: "4px 0" }}>
              {loan.order.payment.note}: the bank paid {usd(loan.order.payment.bankPaysCents)}
              {loan.order.payment.traderPaysCents > 0 ? ` and you added ${usd(loan.order.payment.traderPaysCents)}` : ""}.
            </p>
          </>
        ) : (
          <>
            <h3>Use your stock loan</h3>
            <p className="small" style={{ margin: "4px 0 8px" }}>
              Stock, not cash: the bank pays your supplier for one order up to {usd(loan.maxOrderCents)} ({usd(loan.approvedCents)} from the bank plus your {usd(loan.ownContributionCents)}).
            </p>
            <button className="btn btn-primary" onClick={() => go("restock")}>Send my order to the supplier, paid by the bank</button>
          </>
        )}
      </div>
      <div style={{ margin: "10px 0" }}><Meter value={paidPct} label="Repaid so far" progress /></div>
      <table className="table compact">
        <thead><tr><th>#</th><th>Due</th><th className="num">Amount</th><th>Status</th></tr></thead>
        <tbody>
          {loan.schedule.map((i) => (
            <tr key={i.number} className={i.paid ? "paid" : i.overdue ? "overdue" : ""}>
              <td>{i.number}</td><td>{i.dueOn}</td><td className="num">{usd(i.amountCents)}</td><td>{i.paid ? "Paid" : i.overdue ? "Overdue" : "Upcoming"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {loan.nextDue && (
        <div className="row">
          <button className="btn btn-primary btn-small" onClick={() => void repay()}>Record a repayment (simulation)</button>
          <span className="small muted">Really paid by EcoCash or bank transfer. No automatic deductions.</span>
        </div>
      )}
      <details className="more">
        <summary>Problem with a repayment or a charge?</summary>
        <label className="label" htmlFor="help">Describe the problem</label>
        <textarea id="help" rows={2} maxLength={500} value={message} placeholder="For example: I paid week 1 but it shows unpaid." onChange={(e) => setMessage(e.target.value)} />
        <div className="row">
          <button className="btn btn-small" disabled={message.trim().length < 5} onClick={() => void help()}>Ask for help or dispute</button>
        </div>
        {reply && <div className="alert alert-success" style={{ marginTop: 8 }}>{reply}</div>}
      </details>
      {error && <ErrorBox message={error} />}
    </Card>
  );
}
