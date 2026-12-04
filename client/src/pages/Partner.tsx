import { api, usd, type PartnerView } from "../api";
import type { PageId } from "../App";
import { Card, ErrorBox, EvidenceTag, Loading, Meter, SimulatedBanner, Stat, useLoad } from "../components";

const SCOPE_LABEL: Record<string, string> = {
  share_profile_with_lender: "Share Business Health Profile with the partner bank",
  ecocash_history: "Include EcoCash history in the profile",
};

const DECISION_LABEL: Record<string, string> = {
  approved: "Approved (simulated)",
  approved_smaller: "Approved for a smaller amount (simulated)",
  referred: "Referred for a conversation (simulated)",
};

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

/**
 * Vimbai's fifth screen: what the partner bank receives, and only with the
 * trader's consent, plus the value to Econet. One sample shop, simulated.
 */
export function PartnerPage({ go }: { go: (id: PageId) => void }) {
  const view = useLoad(() => api.partnerView());

  if (view.loading && !view.data) return <Loading label="Preparing the partner view" />;
  if (view.error || !view.data) return <ErrorBox message={view.error ?? "Partner view unavailable"} onRetry={view.reload} />;
  const v = view.data;

  return (
    <div className="stack">
      <SimulatedBanner>
        This is what {v.lenderName} would receive from EcoStock, and only with the trader's consent. The bank is fictional, every decision is simulated, and all figures
        come from one sample shop. EcoStock never lends.
      </SimulatedBanner>

      <Card title="Partner view: what the bank receives">
        {v.consented ? (
          <p style={{ margin: 0 }}>
            Mai Tendai agreed to share her Business Health Profile{v.ecocashHistoryShared ? ", including her EcoCash history" : " (her EcoCash history is not included)"}. She can
            withdraw consent at any time on My data, and the bank then receives nothing new.
          </p>
        ) : (
          <>
            <p style={{ margin: 0 }}>
              <strong>Nothing is shared.</strong> Mai Tendai has not agreed to share her Business Health Profile, so the partner bank receives nothing at all.
            </p>
            <div className="row">
              <button className="btn" onClick={() => go("finance")}>Go to Financing</button>
              <button className="btn" onClick={() => go("data")}>See my consent on My data</button>
            </div>
          </>
        )}
      </Card>

      {v.consented && (
        <>
          <div className="grid-2">
            <ProfileCard profile={v.profile} />
            <ApplicationCard application={v.application} />
          </div>
          <div className="grid-2">
            <RepaymentCard repayment={v.repayment} />
            <Card title="Consent history">
              <table className="table compact">
                <thead><tr><th>When</th><th>What</th><th>Choice</th></tr></thead>
                <tbody>
                  {v.consentHistory.map((c, i) => (
                    <tr key={`${c.createdAt}-${i}`}>
                      <td className="small">{when(c.createdAt)}</td>
                      <td className="small">{SCOPE_LABEL[c.scope] ?? c.scope}</td>
                      <td>{c.granted ? "Allowed" : "Withdrawn"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="small muted">Every change is kept, so the bank can see exactly what the trader agreed to and when.</p>
            </Card>
          </div>
          {v.econet && (
            <Card title="Value to Econet (one sample shop)">
              <div className="stats">
                <Stat label="EcoCash share of takings" value={`${v.econet.ecocashSharePct}%`} hint="last 4 complete weeks" />
                <Stat label="EcoCash takings per week" value={usd(v.econet.ecocashPerWeekCents)} hint={`of ${usd(v.econet.takingsPerWeekCents)} total takings a week`} />
                <Stat
                  label="Stock financed"
                  value={usd(v.econet.stockFinancedCents)}
                  hint={v.econet.financedOrders ? `${v.econet.financedOrders} order${v.econet.financedOrders === 1 ? "" : "s"} paid to suppliers by the bank` : "no stock loan order yet"}
                />
                <Stat
                  label="Repayments on time"
                  value={v.econet.repaymentsMade ? `${v.econet.repaymentsOnTime} of ${v.econet.repaymentsMade}` : "None due yet"}
                  hint="paid on or before the due date"
                  tone={v.econet.repaymentsMade && v.econet.repaymentsOnTime === v.econet.repaymentsMade ? "good" : undefined}
                />
              </div>
              <p className="econet-note">
                Computed from this one sample shop's own records. No other traders are shown or invented. More EcoCash takings, stock paid to suppliers through EcoCash
                channels and repayments made on time are the value to Econet; in a real launch these figures would be reported only for shops that consent.
              </p>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function ProfileCard({ profile }: { profile: PartnerView["profile"] }) {
  if (!profile) return <Card title="Business Health Profile"><p className="muted">Not available.</p></Card>;
  return (
    <Card title="Business Health Profile">
      <div className="row" style={{ marginTop: 0 }}>
        <span className="score-big">{profile.score}</span>
        <span className="muted">/ 100</span>
        <span className={`band band-${profile.band}`}>{profile.band}</span>
      </div>
      <p className="small"><strong>{profile.verifiedWeightPct}%</strong> of this score rests on verified data; the rest is self-reported by the trader.</p>
      <ul className="components">
        {profile.components.map((c) => (
          <li key={c.key}>
            <span className="small"><strong>{c.label}</strong> <EvidenceTag evidence={c.evidence} source={c.source} /></span>
            <Meter value={c.score} label={c.label} />
            <span className="small num">{c.score}</span>
            <span className="detail">{c.detail} Source: {c.source}.</span>
          </li>
        ))}
      </ul>
      <p className="small muted">{profile.disclaimer}</p>
    </Card>
  );
}

function ApplicationCard({ application: a }: { application: PartnerView["application"] }) {
  return (
    <Card title="Application">
      {!a ? (
        <p className="muted">No application has been sent to the bank yet.</p>
      ) : (
        <dl className="kv">
          <dt>Prepared on</dt><dd>{a.preparedOn}</dd>
          <dt>Stock order</dt><dd>{usd(a.orderTotalCents)}</dd>
          <dt>Trader's own money</dt><dd>{usd(a.ownContributionCents)}</dd>
          <dt>Asked for</dt><dd>{usd(a.requestedCents)}</dd>
          <dt>Decision</dt><dd>{DECISION_LABEL[a.decision] ?? a.decision}</dd>
          <dt>Approved</dt><dd>{usd(a.approvedCents)}</dd>
          <dt>Total to repay</dt><dd>{usd(a.totalRepayCents)} over {a.weeks} weeks</dd>
          <dt>Profile score when sent</dt><dd>{a.profileScoreAtApplication ?? "n/a"}/100</dd>
          <dt>Status</dt><dd>{a.status === "accepted" ? "Offer accepted by the trader" : "Sent, waiting for the trader"}</dd>
        </dl>
      )}
    </Card>
  );
}

function RepaymentCard({ repayment: r }: { repayment: PartnerView["repayment"] }) {
  return (
    <Card title="Repayment status">
      {!r ? (
        <p className="muted">No accepted stock loan yet.</p>
      ) : (
        <>
          <dl className="kv">
            <dt>Repaid so far</dt><dd>{usd(r.paidCents)} of {usd(r.totalCents)}</dd>
            <dt>Still to repay</dt><dd>{usd(r.balanceCents)}</dd>
            <dt>Instalments paid</dt><dd>{r.made} ({r.onTime} on time{r.late ? `, ${r.late} late` : ""})</dd>
            <dt>Overdue</dt><dd>{r.overdue}</dd>
            <dt>Next due</dt><dd>{r.nextDue ? `${usd(r.nextDue.amountCents)} on ${r.nextDue.dueOn}` : "All paid"}</dd>
          </dl>
          {r.order ? (
            <p className="small" style={{ marginBottom: 0 }}>
              Stock bought: order #{r.order.id} from {r.order.supplierName}, {usd(r.order.totalCents)}.{" "}
              <span className="paid-bank">{r.order.payment.note}.</span>
            </p>
          ) : (
            <p className="small muted" style={{ marginBottom: 0 }}>The loan has not paid for an order yet.</p>
          )}
        </>
      )}
    </Card>
  );
}
