import { useState } from "react";
import { api } from "../api";
import { Card, ErrorBox, Loading, SourceTag, useLoad } from "../components";

export function LearnPage() {
  const { data, error, loading, reload } = useLoad(() => api.learn());
  const [term, setTerm] = useState("");
  const [language, setLanguage] = useState<"en" | "sn">("en");
  const [answer, setAnswer] = useState<{ term: string; text: string; source: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);

  async function ask(t = term) {
    if (t.trim().length < 2) return;
    setBusy(true);
    setAskError(null);
    try {
      setAnswer(await api.explain(t.trim(), language));
    } catch (e) {
      setAskError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) return <Loading label="Loading lessons" />;
  if (error || !data) return <ErrorBox message={error ?? "No lessons"} onRetry={reload} />;

  return (
    <div className="stack">
      <Card title="Explain a business word">
        <p className="muted small">Ask about any money or business word, in English or Shona. CAIMEx answers in plain language; the EcoStock glossary answers when offline.</p>
        <div className="form-grid">
          <div style={{ gridColumn: "span 2" }}>
            <label className="label" htmlFor="term">Word or phrase</label>
            <input id="term" type="text" maxLength={80} value={term} placeholder="e.g. margin, cash flow, interest" onChange={(e) => setTerm(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void ask()} />
          </div>
          <div>
            <label className="label" htmlFor="term-lang">Answer in</label>
            <select id="term-lang" value={language} onChange={(e) => setLanguage(e.target.value as "en" | "sn")}>
              <option value="en">English</option>
              <option value="sn">Shona</option>
            </select>
          </div>
          <div><button className="btn btn-primary" disabled={busy} onClick={() => void ask()}>Explain</button></div>
        </div>
        <div className="chips">
          {data.glossary.slice(0, 10).map((g) => <button key={g} className="chip" onClick={() => { setTerm(g); void ask(g); }}>{g}</button>)}
        </div>
        {busy && <Loading label="Thinking" />}
        {askError && <ErrorBox message={askError} />}
        {answer && (
          <div className="explain">
            <div className="row" style={{ marginTop: 0, justifyContent: "space-between" }}><strong>{answer.term}</strong><SourceTag source={answer.source} /></div>
            <p>{answer.text}</p>
          </div>
        )}
      </Card>

      <div className="grid-2">
        {data.lessons.map((l) => (
          <div key={l.id} className="lesson">
            <h3>{l.title}</h3>
            <span className="small muted">{l.minutes} minute read</span>
            <ul>{l.points.map((p) => <li key={p}>{p}</li>)}</ul>
            <p className="small"><strong>Example:</strong> {l.example}</p>
            <p className="small shona">{l.shona}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
