import { useState, type FormEvent } from "react";
import { DEMO_ACCOUNT } from "../../../shared/demoAccount";
import { api, type Account } from "../api";
import { Icon } from "../icons";

/**
 * Sign in to the demo shop. The sample trader's number and PIN are filled in
 * and shown on screen (they are not a secret), so one tap signs a judge in.
 */
export function SignInPage({ onSignedIn }: { onSignedIn: (account: Account) => void }) {
  const [phone, setPhone] = useState<string>(DEMO_ACCOUNT.phone);
  const [pin, setPin] = useState<string>(DEMO_ACCOUNT.pin);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.login(phone, pin);
      onSignedIn(res.account);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <main className="auth-card">
        <div className="auth-top">
          <a className="auth-brand" href="#/">
            <span className="logo" aria-hidden="true">
              <Icon name="stock" />
            </span>
            <strong>EcoStock</strong>
          </a>
          <span className="badge badge-demo">Demo account</span>
        </div>
        <h1>Sign in</h1>
        <p className="muted">{DEMO_ACCOUNT.shop}. The demo number and PIN are already filled in: just press Sign in.</p>
        <form onSubmit={(e) => void submit(e)} className="auth-form">
          <label htmlFor="phone">Phone number</label>
          <input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="username" value={phone} onChange={(e) => setPhone(e.target.value)} required />
          <label htmlFor="pin">PIN (4 digits)</label>
          <input
            id="pin"
            name="pin"
            type="password"
            inputMode="numeric"
            autoComplete="current-password"
            pattern="[0-9]{4}"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
            required
          />
          {error && (
            <p className="auth-error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? "Signing in..." : "Sign in"}
          </button>
        </form>
        <p className="demo-creds">
          Demo number <strong>{DEMO_ACCOUNT.phone}</strong>, demo PIN <strong>{DEMO_ACCOUNT.pin}</strong>. This is a sample shop, so the PIN is not a secret.
        </p>
        <p className="small muted">In a real shop you would sign in with your own phone number and a one-time code sent by SMS, and see only your own shop's data.</p>
      </main>
      <a className="auth-back" href="#/">
        Back to the EcoStock home page
      </a>
    </div>
  );
}
