import { useState } from "react";
import { api, usd, type DraftLine, type ParseResponse, type Product } from "../api";
import { Card, ErrorBox, SourceBadge, useLoad } from "../components";

const EXAMPLES = [
  "Ndatengesa mafuta mashanu, bread gumi",
  "sold 3 sugar and 2 bread",
  "chingwa zvitatu nesipo imwe",
  "upfu maviri, munyu 1",
];

interface EditableLine extends DraftLine {
  key: string;
}

export function RecordSalePage({ onRecorded }: { onRecorded: () => void }) {
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<ParseResponse | null>(null);
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [batchId, setBatchId] = useState<string>(() => crypto.randomUUID());
  const [busy, setBusy] = useState<"parse" | "confirm" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const products = useLoad(() => api.products());

  async function read() {
    setBusy("parse");
    setError(null);
    setDone(null);
    try {
      const res = await api.parseSale(text);
      setDraft(res);
      setLines(res.lines.map((l) => ({ ...l, key: l.productId })));
      setBatchId(crypto.randomUUID()); // a fresh idempotency key for this draft
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  function setQty(key: string, quantity: number) {
    setLines((ls) =>
      ls.map((l) =>
        l.key === key
          ? { ...l, quantity, lineTotalCents: quantity * l.unitPriceCents, stockAfter: l.stockQty - quantity, enoughStock: l.stockQty >= quantity }
          : l,
      ),
    );
  }

  function addProduct(p: Product) {
    if (lines.some((l) => l.productId === p.id)) return;
    setLines((ls) => [
      ...ls,
      {
        key: p.id,
        productId: p.id,
        name: p.name,
        unit: p.unit,
        quantity: 1,
        unitPriceCents: p.priceCents,
        lineTotalCents: p.priceCents,
        stockQty: p.stockQty,
        stockAfter: p.stockQty - 1,
        enoughStock: p.stockQty >= 1,
      },
    ]);
  }

  async function confirm() {
    setBusy("confirm");
    setError(null);
    try {
      const valid = lines.filter((l) => l.quantity > 0);
      const res = await api.confirmSale({
        batchId,
        rawText: draft?.text ?? text,
        source: draft ? (lines.every((l) => draft.lines.some((d) => d.productId === l.productId && d.quantity === l.quantity)) ? draft.source : "manual") : "manual",
        items: valid.map((l) => ({ productId: l.productId, quantity: l.quantity })),
      });
      const summary = valid.map((l) => `${l.quantity} x ${l.name}`).join(", ");
      setDone(res.duplicate ? `Already recorded: ${summary}.` : `Recorded: ${summary}. Stock updated.`);
      setDraft(null);
      setLines([]);
      setText("");
      void products.reload();
      onRecorded();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const total = lines.reduce((a, l) => a + l.lineTotalCents, 0);
  const canConfirm = lines.length > 0 && lines.every((l) => l.quantity > 0 && l.enoughStock) && busy === null;

  return (
    <div className="stack">
      <Card title="Record a sale">
        <p className="muted">Type what you sold, in Shona or English. EcoStock reads it, and nothing is saved until you confirm.</p>
        <label htmlFor="sale-text" className="label">What did you sell?</label>
        <textarea
          id="sale-text"
          value={text}
          maxLength={500}
          rows={3}
          placeholder="e.g. Ndatengesa mafuta mashanu, bread gumi"
          onChange={(e) => setText(e.target.value)}
        />
        <div className="chips" aria-label="Examples">
          {EXAMPLES.map((ex) => (
            <button key={ex} className="chip" onClick={() => setText(ex)}>
              {ex}
            </button>
          ))}
        </div>
        <div className="row">
          <button className="btn btn-primary" disabled={text.trim().length < 2 || busy !== null} onClick={read}>
            {busy === "parse" ? "Reading..." : "Read my sale"}
          </button>
        </div>
      </Card>

      {error && <ErrorBox message={error} />}
      {done && (
        <div className="alert alert-success" role="status">
          {done}
        </div>
      )}

      {(draft || lines.length > 0) && (
        <Card title="Check and confirm" action={draft && <SourceBadge source={draft.source} />}>
          {draft?.warnings.map((w) => (
            <p key={w} className="alert alert-warn">{w}</p>
          ))}
          {draft && draft.unmatched.length > 0 && (
            <p className="alert alert-warn">
              Not recognised as products in your shop: <strong>{draft.unmatched.join(", ")}</strong>. Add them below if they were sales.
            </p>
          )}
          {lines.length > 0 ? (
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Qty</th>
                  <th className="num">Price</th>
                  <th className="num">Total</th>
                  <th className="num">Stock after</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.key} className={l.enoughStock ? "" : "row-error"}>
                    <td>{l.name}</td>
                    <td className="num">
                      <input
                        aria-label={`Quantity of ${l.name}`}
                        className="qty"
                        type="number"
                        min={1}
                        max={1000}
                        value={l.quantity}
                        onChange={(e) => setQty(l.key, Math.max(0, Math.floor(Number(e.target.value) || 0)))}
                      />
                    </td>
                    <td className="num">{usd(l.unitPriceCents)}</td>
                    <td className="num">{usd(l.lineTotalCents)}</td>
                    <td className="num">{l.enoughStock ? l.stockAfter : `only ${l.stockQty}`}</td>
                    <td>
                      <button className="btn btn-small btn-ghost" aria-label={`Remove ${l.name}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Total</td>
                  <td className="num">
                    <strong>{usd(total)}</strong>
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          ) : (
            <p className="muted">No products recognised yet. Add one below.</p>
          )}
          {products.data && (
            <div className="row">
              <label className="label" htmlFor="add-product">Add a product</label>
              <select
                id="add-product"
                value=""
                onChange={(e) => {
                  const p = products.data!.find((x) => x.id === e.target.value);
                  if (p) addProduct(p);
                }}
              >
                <option value="">Choose...</option>
                {products.data.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.stockQty} in stock)
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="row">
            <button className="btn btn-primary" disabled={!canConfirm} onClick={confirm}>
              {busy === "confirm" ? "Saving..." : "Confirm sale"}
            </button>
            <button className="btn btn-ghost" onClick={() => { setDraft(null); setLines([]); }}>
              Cancel
            </button>
          </div>
        </Card>
      )}
    </div>
  );
}
