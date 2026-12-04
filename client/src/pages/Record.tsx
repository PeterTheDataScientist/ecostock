import { useEffect, useRef, useState } from "react";
import { ADJUSTMENT_REASONS, EXPENSE_CATEGORIES, type AdjustmentReason, type ExpenseCategory, type PaymentMethod } from "../../../shared/catalog";
import type { RecordEntry } from "../../../shared/records";
import { ApiError, api, usd, type ActivityItem, type Draft, type Product } from "../api";
import { Card, ErrorBox, KindBadge, Loading, SourceTag, useLoad } from "../components";
import { describeEntries, loadProducts, readRecords, saveRecords } from "../offline";

const EXAMPLES = [
  "Ndatengesa mafuta mashanu, bread gumi neEcoCash",
  "Ndatenga shuga 20 pa $2.25 each kubva kuMutapa, transport $4",
  "chingwa zviviri zvakaora, 1 rice returned",
  "sold 3 sugar cash, zesa $10 neEcoCash",
];

const REASON_LABEL: Record<AdjustmentReason, string> = { damaged: "Damaged", expired: "Expired", returned: "Customer return", count: "Stock count" };
type Mode = "speak" | "scan" | "hand";

/** Shrink a photo in the browser before upload: faster on slow networks and cheaper on data. */
async function shrinkImage(file: File, maxSide = 1600): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("That file is not a photo we can read."));
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Could not read the recording."));
    r.readAsDataURL(blob);
  });
}

export function RecordPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [mode, setMode] = useState<Mode>("speak");
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [entries, setEntries] = useState<RecordEntry[]>([]);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stopTimer = useRef<number | null>(null);
  const activity = useLoad(() => api.records(30));
  const [voiceReady, setVoiceReady] = useState(false);
  const canRecord = voiceReady && typeof window !== "undefined" && "MediaRecorder" in window && !!navigator.mediaDevices?.getUserMedia;

  useEffect(() => {
    loadProducts().then(setProducts).catch(() => setProducts([]));
    // Voice notes need CAIMEx speech to text; hide the button when it is not connected or not on the plan.
    api.health().then((h) => setVoiceReady(h.caimex.configured && h.caimex.voiceAvailable !== false)).catch(() => setVoiceReady(false));
  }, []);

  const lines = describeEntries(entries, products);
  const startDraft = (d: Draft) => {
    setDraft(d);
    // Drop the display-only fields; an expense keeps its amount, which is real data.
    setEntries(
      d.lines.map(({ label: _l, unit: _u, amountCents, stockQty: _s, stockAfter: _sa, enoughStock: _e, ...e }) =>
        (e.type === "expense" ? { ...e, amountCents } : e) as RecordEntry,
      ),
    );
    setDone(null);
  };

  async function read(source?: string) {
    const t = (source ?? text).trim();
    if (t.length < 2) return setError("Type what happened in the shop first.");
    setBusy("Reading your records");
    setError(null);
    setTranscript(null);
    try {
      startDraft(await readRecords(t));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function startVoice() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
        if (blob.size < 1000) return setError("That recording was too short. Hold the button and speak for a few seconds.");
        setBusy("Listening to your voice note");
        try {
          const res = await api.voice(await blobToBase64(blob), blob.type || "audio/webm");
          setTranscript(res.transcript);
          setText(res.transcript);
          startDraft(res.draft);
        } catch (e) {
          // 503: voice is not available (no CAIMEx, or not on this plan), so stop offering it.
          if (e instanceof ApiError && e.status === 503) setVoiceReady(false);
          setError(e instanceof ApiError && e.status === 0 ? "Voice notes need a connection. Type it instead; that works offline." : (e as Error).message);
        } finally {
          setBusy(null);
        }
      };
      recorder.current = rec;
      rec.start();
      setRecording(true);
      // Keep voice notes short: cheaper on data and easier to check.
      stopTimer.current = window.setTimeout(() => rec.state === "recording" && rec.stop(), 45000);
    } catch {
      setError("The microphone is not available. Allow microphone access, or type instead.");
    }
  }

  function stopVoice() {
    if (stopTimer.current) window.clearTimeout(stopTimer.current);
    if (recorder.current?.state === "recording") recorder.current.stop();
  }

  async function scan(file: File | undefined) {
    if (!file) return;
    setBusy("Reading the receipt");
    setError(null);
    try {
      startDraft(await api.scanReceipt(await shrinkImage(file)));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function update(i: number, patch: Partial<RecordEntry>) {
    setEntries((list) => list.map((e, j) => (j === i ? ({ ...e, ...patch } as RecordEntry) : e)));
  }

  async function confirm() {
    if (!entries.length) return;
    setBusy("Saving");
    setError(null);
    try {
      const out = await saveRecords({ batchId: crypto.randomUUID(), rawText: text.slice(0, 500), source: draft?.source ?? "manual", entries });
      if (out.status === "queued") {
        setDone("Saved on this phone. It will be sent automatically when you are back online.");
      } else {
        const c = out.result.counts;
        const parts = [c.sales && `${c.sales} sale${c.sales > 1 ? "s" : ""}`, c.purchases && `${c.purchases} purchase${c.purchases > 1 ? "s" : ""}`, c.expenses && `${c.expenses} expense${c.expenses > 1 ? "s" : ""}`, c.adjustments && `${c.adjustments} stock change${c.adjustments > 1 ? "s" : ""}`].filter(Boolean);
        const stock = out.result.stock.map((s) => `${s.name} now ${s.stockAfter}`).join(", ");
        setDone(`Recorded ${parts.join(", ")}. ${stock ? `Stock updated: ${stock}.` : ""}`);
        void activity.reload();
        loadProducts().then(setProducts).catch(() => undefined);
      }
      setDraft(null);
      setEntries([]);
      setText("");
      setTranscript(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const totals = {
    sales: lines.filter((l) => l.type === "sale").reduce((a, l) => a + l.amountCents, 0),
    purchases: lines.filter((l) => l.type === "purchase").reduce((a, l) => a + l.amountCents, 0),
    expenses: lines.filter((l) => l.type === "expense").reduce((a, l) => a + l.amountCents, 0),
  };
  const shortStock = lines.some((l) => l.enoughStock === false);

  return (
    <div className="stack">
      <Card title="Record your business">
        <div className="segmented" role="tablist" aria-label="How to record">
          {(["speak", "scan", "hand"] as Mode[]).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>
              {m === "speak" ? "Type or speak" : m === "scan" ? "Scan a receipt" : "Add by hand"}
            </button>
          ))}
        </div>

        {mode === "speak" && (
          <>
            <label className="label" htmlFor="record-text">
              What happened in the shop? (Shona or English)
            </label>
            <textarea
              id="record-text"
              rows={3}
              maxLength={500}
              value={text}
              placeholder="e.g. Ndatengesa mafuta mashanu, bread gumi neEcoCash. Ndatenga shuga 20 pa $2.25. Transport $4."
              onChange={(e) => setText(e.target.value)}
            />
            <div className="chips" aria-label="Examples">
              {EXAMPLES.map((ex) => (
                <button key={ex} className="chip" onClick={() => { setText(ex); void read(ex); }}>
                  {ex}
                </button>
              ))}
            </div>
            <div className="row">
              <button className="btn btn-primary" disabled={!!busy || recording} onClick={() => void read()}>
                Read my records
              </button>
              {canRecord && (
                <button className={`btn mic ${recording ? "recording" : ""}`} disabled={!!busy && !recording} onClick={() => (recording ? stopVoice() : void startVoice())} aria-pressed={recording}>
                  {recording ? "■ Stop and read" : "● Speak a voice note"}
                </button>
              )}
            </div>
            {transcript && <p className="transcript">Heard: "{transcript}"</p>}
          </>
        )}

        {mode === "scan" && (
          <>
            <p className="muted">Take a clear photo of a supplier's receipt or invoice. CAIMEx lists the stock you bought, and you check every line before it is saved.</p>
            <label className="label" htmlFor="receipt">Receipt photo</label>
            <input id="receipt" type="file" accept="image/*" capture="environment" disabled={!!busy} onChange={(e) => void scan(e.target.files?.[0])} />
          </>
        )}

        {mode === "hand" && <ManualEntry products={products} onAdd={(e) => { setEntries((l) => [...l, e]); setDraft((d) => d ?? { text: "", source: "manual", lines: [], totals: { salesCents: 0, purchasesCents: 0, expensesCents: 0 }, unmatched: [], warnings: [], moderation: "manual" }); setDone(null); }} />}

        {busy && <Loading label={busy} />}
        {error && <div style={{ marginTop: 10 }}><ErrorBox message={error} /></div>}
        {done && <div className="alert alert-success" style={{ marginTop: 10 }} role="status">{done}</div>}
      </Card>

      {draft && (
        <Card title="Check before saving" action={<SourceTag source={draft.source} />}>
          {draft.safety && (
            <p className="small muted" style={{ margin: "0 0 8px" }}>
              Safety check: {draft.safety === "caimex_moderation" ? "CAIMEx moderation" : "EcoStock"}
            </p>
          )}
          {draft.warnings.map((w) => (
            <div key={w} className="alert alert-warn" style={{ marginBottom: 8 }}>{w}</div>
          ))}
          {entries.length === 0 ? (
            <p className="muted">Nothing recognised yet. Try naming the product and the number, or add a line by hand.</p>
          ) : (
            <div className="table-wrap">
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Item</th>
                    <th className="num">Qty</th>
                    <th className="num">Price / amount</th>
                    <th>Paid by</th>
                    <th className="num">Total</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i} className={l.enoughStock === false ? "row-error" : ""}>
                      <td><KindBadge kind={l.type} /></td>
                      <td>
                        {l.type === "expense" ? (
                          <select className="inline" value={l.category} onChange={(e) => update(i, { category: e.target.value as ExpenseCategory })} aria-label="Expense type">
                            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        ) : (
                          <>
                            {l.label}
                            {l.type === "adjustment" && <span className="small muted"> ({REASON_LABEL[l.reason]})</span>}
                            {l.stockAfter !== undefined && <div className="small muted">Stock {l.stockQty} → {l.stockAfter}{l.enoughStock === false ? " (not enough)" : ""}</div>}
                          </>
                        )}
                      </td>
                      <td className="num">
                        {l.type !== "expense" && (
                          <input className="qty" type="number" min={1} max={1000} value={l.quantity} aria-label={`Quantity of ${l.label}`} onChange={(e) => update(i, { quantity: Math.max(1, Math.min(1000, Number(e.target.value) || 1)) })} />
                        )}
                      </td>
                      <td className="num">
                        {l.type === "purchase" ? (
                          <input className="money" type="number" min={0.01} step={0.01} value={(l.unitCostCents / 100).toFixed(2)} aria-label="Cost each in dollars" onChange={(e) => update(i, { unitCostCents: Math.max(1, Math.round(Number(e.target.value) * 100)) })} />
                        ) : l.type === "expense" ? (
                          <input className="money" type="number" min={0.01} step={0.01} value={(l.amountCents / 100).toFixed(2)} aria-label="Amount in dollars" onChange={(e) => update(i, { amountCents: Math.max(1, Math.round(Number(e.target.value) * 100)) })} />
                        ) : (
                          <span className="small muted">{l.type === "sale" ? "shelf price" : ""}</span>
                        )}
                      </td>
                      <td>
                        {l.type !== "adjustment" && (
                          <select className="inline" value={l.paymentMethod} aria-label="Paid by" onChange={(e) => update(i, { paymentMethod: e.target.value as PaymentMethod })}>
                            <option value="cash">Cash</option>
                            <option value="ecocash">EcoCash</option>
                            <option value="other">Other</option>
                          </select>
                        )}
                      </td>
                      <td className="num">{usd(l.amountCents)}</td>
                      <td>
                        <button className="btn btn-small btn-ghost" aria-label={`Remove ${l.label}`} onClick={() => setEntries((list) => list.filter((_, j) => j !== i))}>
                          ✕
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {draft.unmatched.length > 0 && <p className="small muted">Not recognised: {draft.unmatched.join(", ")}. Add it by hand if it matters.</p>}
          <div className="row">
            <span className="small">
              Sales <strong>{usd(totals.sales)}</strong> · Bought <strong>{usd(totals.purchases)}</strong> · Costs <strong>{usd(totals.expenses)}</strong>
            </span>
          </div>
          <div className="row">
            <button className="btn btn-primary" disabled={!entries.length || shortStock || !!busy} onClick={() => void confirm()}>
              Confirm and save
            </button>
            <button className="btn" onClick={() => { setDraft(null); setEntries([]); }}>
              Cancel
            </button>
            {shortStock && <span className="small" style={{ color: "var(--red)" }}>A line would take stock below zero. Fix the number, or record the purchase first.</span>}
          </div>
        </Card>
      )}

      <Card title="Day book" action={<button className="btn btn-small" onClick={() => void activity.reload()}>Refresh</button>}>
        {activity.loading && !activity.data ? <Loading /> : activity.error ? <ErrorBox message={activity.error} onRetry={activity.reload} /> : <ActivityTable rows={activity.data ?? []} />}
      </Card>
    </div>
  );
}

function ActivityTable({ rows }: { rows: ActivityItem[] }) {
  return (
    <div className="table-wrap">
      <table className="table compact">
        <thead>
          <tr>
            <th className="hide-sm">Date</th>
            <th>Type</th>
            <th>Item</th>
            <th className="num">Qty</th>
            <th className="num">Amount</th>
            <th className="hide-sm">How recorded</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.kind}-${r.id}`}>
              <td className="small hide-sm">{r.date}</td>
              <td><KindBadge kind={r.kind} /></td>
              <td>{r.label}<div className="small muted">{r.date}</div></td>
              <td className="num">{r.quantity ?? ""}</td>
              <td className="num">{usd(r.amountCents)}</td>
              <td className="small muted hide-sm">{r.source === "seed" ? "sample history" : r.source}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ManualEntry({ products, onAdd }: { products: Product[]; onAdd: (e: RecordEntry) => void }) {
  const [type, setType] = useState<RecordEntry["type"]>("sale");
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [money, setMoney] = useState("");
  const [payment, setPayment] = useState<PaymentMethod>("cash");
  const [category, setCategory] = useState<ExpenseCategory>("transport");
  const [reason, setReason] = useState<AdjustmentReason>("damaged");
  const pid = productId || products[0]?.id || "";
  const product = products.find((p) => p.id === pid);

  function add() {
    const cents = Math.round(Number(money) * 100);
    if (type === "sale") onAdd({ type, productId: pid, quantity, paymentMethod: payment });
    else if (type === "purchase") onAdd({ type, productId: pid, quantity, unitCostCents: cents > 0 ? cents : product?.costCents ?? 1, paymentMethod: payment });
    else if (type === "expense") {
      if (!(cents > 0)) return;
      onAdd({ type, category, amountCents: cents, paymentMethod: payment, note: "" });
    } else onAdd({ type, productId: pid, quantity, reason });
    setMoney("");
    setQuantity(1);
  }

  return (
    <div className="form-grid" style={{ marginTop: 12 }}>
      <div>
        <label className="label" htmlFor="m-type">Type</label>
        <select id="m-type" value={type} onChange={(e) => setType(e.target.value as RecordEntry["type"])}>
          <option value="sale">Sale</option>
          <option value="purchase">Stock bought</option>
          <option value="expense">Expense</option>
          <option value="adjustment">Damaged, expired or returned</option>
        </select>
      </div>
      {type === "expense" ? (
        <div>
          <label className="label" htmlFor="m-cat">Expense</label>
          <select id="m-cat" value={category} onChange={(e) => setCategory(e.target.value as ExpenseCategory)}>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      ) : (
        <>
          <div>
            <label className="label" htmlFor="m-product">Product</label>
            <select id="m-product" value={pid} onChange={(e) => setProductId(e.target.value)}>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="m-qty">Quantity</label>
            <input id="m-qty" type="number" min={1} max={1000} value={quantity} onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))} />
          </div>
        </>
      )}
      {(type === "purchase" || type === "expense") && (
        <div>
          <label className="label" htmlFor="m-money">{type === "purchase" ? "Cost each ($)" : "Amount ($)"}</label>
          <input id="m-money" type="number" min={0.01} step={0.01} value={money} placeholder={type === "purchase" && product ? (product.costCents / 100).toFixed(2) : "0.00"} onChange={(e) => setMoney(e.target.value)} />
        </div>
      )}
      {type === "adjustment" ? (
        <div>
          <label className="label" htmlFor="m-reason">Reason</label>
          <select id="m-reason" value={reason} onChange={(e) => setReason(e.target.value as AdjustmentReason)}>
            {ADJUSTMENT_REASONS.filter((r) => r !== "count").map((r) => <option key={r} value={r}>{REASON_LABEL[r]}</option>)}
          </select>
        </div>
      ) : (
        <div>
          <label className="label" htmlFor="m-pay">Paid by</label>
          <select id="m-pay" value={payment} onChange={(e) => setPayment(e.target.value as PaymentMethod)}>
            <option value="cash">Cash</option>
            <option value="ecocash">EcoCash</option>
            <option value="other">Other</option>
          </select>
        </div>
      )}
      <div>
        <button className="btn btn-primary" onClick={add} disabled={type !== "expense" && !pid}>
          Add line
        </button>
      </div>
    </div>
  );
}
