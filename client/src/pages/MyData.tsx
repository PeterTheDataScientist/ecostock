import { useState } from "react";
import { api } from "../api";
import { Card, ErrorBox, Loading, useLoad } from "../components";
import { clearFailed, failed, queued, syncOutbox } from "../offline";

export function MyDataPage({ onReset }: { onReset: () => void }) {
  const consents = useLoad(() => api.consents());
  const [outbox, setOutbox] = useState(queued());
  const [rejected, setRejected] = useState(failed());
  const [error, setError] = useState<string | null>(null);

  async function toggle(scope: "ecocash_history" | "share_profile_with_lender", granted: boolean) {
    setError(null);
    try {
      consents.setData(await api.setConsent(scope, granted));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function sync() {
    await syncOutbox();
    setOutbox(queued());
    setRejected(failed());
  }

  return (
    <div className="stack">
      <Card title="Your consent">
        <p className="muted small">You decide what is shared. Changes apply straight away and every change is kept in the history below.</p>
        {consents.loading && !consents.data ? <Loading /> : consents.error || !consents.data ? <ErrorBox message={consents.error ?? "Unavailable"} onRetry={consents.reload} /> : (
          <>
            <label className="toggle">
              <input type="checkbox" checked={consents.data.share_profile_with_lender} onChange={(e) => void toggle("share_profile_with_lender", e.target.checked)} />
              <span><strong>Share my Business Health Profile with the partner bank</strong><br /><span className="small muted">Only a summary (sales, costs, profit, record keeping) goes to the bank, and only when you send an application.</span></span>
            </label>
            <label className="toggle">
              <input type="checkbox" checked={consents.data.ecocash_history} onChange={(e) => void toggle("ecocash_history", e.target.checked)} />
              <span><strong>Use my EcoCash payment history</strong><br /><span className="small muted">Optional supporting evidence. EcoStock works fully without it, including for cash-only shops.</span></span>
            </label>
            {consents.data.history.length > 0 && (
              <details className="why">
                <summary>Consent history ({consents.data.history.length})</summary>
                <ul className="small">
                  {consents.data.history.map((h) => (
                    <li key={h.id}>{new Date(h.createdAt).toLocaleString("en-GB")}: {h.scope === "ecocash_history" ? "EcoCash history" : "Share profile with bank"} {h.granted ? "allowed" : "withdrawn"}</li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
        {error && <ErrorBox message={error} />}
      </Card>

      <Card title="Download your records">
        <p className="muted small">Everything EcoStock holds about your shop belongs to you. Download it any time, for your own files, an accountant or a bank.</p>
        <div className="row">
          <a className="btn btn-primary" href="/api/export?format=csv" download>Day book (CSV, opens in Excel)</a>
          <a className="btn" href="/api/export" download>Everything (JSON)</a>
        </div>
      </Card>

      <Card title="Records saved on this phone">
        {outbox.length === 0 && rejected.length === 0 ? (
          <p className="muted">Nothing waiting. Records you confirm while offline are kept here and sent automatically when the connection returns.</p>
        ) : (
          <>
            {outbox.length > 0 && (
              <>
                <p>{outbox.length} waiting to send.</p>
                <ul className="small">{outbox.map((b) => <li key={b.batchId}>{new Date(b.savedAt).toLocaleString("en-GB")}: {b.entries.length} line(s){b.rawText ? `, "${b.rawText}"` : ""}</li>)}</ul>
                <button className="btn btn-small btn-primary" onClick={() => void sync()}>Send now</button>
              </>
            )}
            {rejected.length > 0 && (
              <>
                <p style={{ color: "var(--red)" }}>{rejected.length} could not be saved and need checking:</p>
                <ul className="small">{rejected.map((b) => <li key={b.batchId}>{b.rawText || `${b.entries.length} line(s)`}: {b.error}</li>)}</ul>
                <button className="btn btn-small" onClick={() => { clearFailed(); setRejected([]); }}>Clear this list</button>
              </>
            )}
          </>
        )}
      </Card>

      <Card title="What EcoStock stores and why">
        <ul className="small">
          <li>Your sales, purchases, costs and stock changes, to work out stock, profit and predictions.</li>
          <li>Supplier orders and your delivery ratings, to compare suppliers fairly.</li>
          <li>Financing checks and your consent choices, so you can see exactly what was shared.</li>
          <li>Text and voice notes are read by CAIMEx to understand them. EcoStock does not keep voice recordings.</li>
          <li>No passwords or EcoCash PINs are ever asked for or stored.</li>
        </ul>
        <p className="small muted">This is a demo with sample data. Resetting deletes every record and restores the sample shop.</p>
        <button className="btn btn-small" onClick={onReset}>Reset demo data</button>
      </Card>
    </div>
  );
}
