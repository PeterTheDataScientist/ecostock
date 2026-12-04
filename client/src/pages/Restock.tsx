import { useEffect, useState } from "react";
import { api, usd, type BudgetPlan, type Order, type Product, type SupplierComparison } from "../api";
import { Card, ErrorBox, Loading, Stars, pct, useLoad } from "../components";

type Basket = { productId: string; quantity: number }[];

export function RestockPage({ onFinance }: { onFinance: (totalCents: number) => void }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [basket, setBasket] = useState<Basket>([]);
  const [comparison, setComparison] = useState<SupplierComparison | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const orders = useLoad(() => api.orders());
  const loan = useLoad(() => api.activeFinancing());
  // An accepted stock loan that has not paid for an order yet is ready to use here.
  const usable = loan.data && !loan.data.order ? loan.data : null;
  const name = (id: string) => products.find((p) => p.id === id)?.name ?? id;

  async function loadRecommended() {
    setLoading(true);
    setError(null);
    try {
      const [rec, prods] = await Promise.all([api.recommended(), api.products()]);
      setProducts(prods);
      setBasket(rec.basket);
      setComparison(rec.comparison);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadRecommended();
  }, []);

  async function recompare(next: Basket) {
    setBasket(next);
    const items = next.filter((b) => b.quantity > 0);
    if (!items.length) return setComparison(null);
    try {
      setComparison(await api.compare(items));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function order(supplierId: string) {
    try {
      const o = await api.placeOrder(supplierId, basket.filter((b) => b.quantity > 0));
      setNote(`Order #${o.id} placed with ${o.supplierName ?? supplierId} for ${usd(o.totalCents)}. Expected on ${o.expectedOn}. Mark it received below when it arrives.`);
      void orders.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function orderWithLoan(supplierId: string) {
    if (!usable) return;
    try {
      const o = await api.placeOrder(supplierId, basket.filter((b) => b.quantity > 0), usable.id);
      const split = `the bank pays ${usd(o.payment.bankPaysCents)}${o.payment.traderPaysCents > 0 ? ` and you add ${usd(o.payment.traderPaysCents)}` : ""}`;
      setNote(`Order #${o.id} placed with ${o.supplierName} for ${usd(o.totalCents)}. ${o.payment.note}: ${split}. Expected on ${o.expectedOn}. Mark it received below when it arrives.`);
      void orders.reload();
      void loan.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (loading) return <Loading label="Working out what to reorder" />;

  return (
    <div className="stack">
      {error && <ErrorBox message={error} onRetry={() => void loadRecommended()} />}
      {note && <div className="alert alert-success" role="status">{note}</div>}
      {usable && (
        <div className="alert alert-info" role="note">
          <strong>Paying with your stock loan (simulated).</strong> One order of up to {usd(usable.maxOrderCents)}: {usd(usable.approvedCents)} from Demo Partner Bank plus your own{" "}
          {usd(usable.ownContributionCents)}. Pick a supplier below and press "Order with my stock loan". The bank pays the supplier directly, so the loan is stock, never cash.
        </div>
      )}

      <Card title="What to reorder">
        {basket.length === 0 ? (
          <p className="muted">Nothing needs ordering right now.</p>
        ) : (
          <>
            <p className="muted small">From the stock predictions. Change any number and the supplier prices update.</p>
            <div className="table-wrap">
              <table className="table compact">
                <thead>
                  <tr><th>Product</th><th className="num">Quantity</th></tr>
                </thead>
                <tbody>
                  {basket.map((b, i) => (
                    <tr key={b.productId}>
                      <td>{name(b.productId)}</td>
                      <td className="num">
                        <input className="qty" type="number" min={0} max={1000} value={b.quantity} aria-label={`Quantity of ${name(b.productId)}`}
                          onChange={(e) => void recompare(basket.map((x, j) => (j === i ? { ...x, quantity: Math.max(0, Math.min(1000, Number(e.target.value) || 0)) } : x)))} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      {comparison && (
        <Card title="Compare 3 sample suppliers">
          <p className="muted small">
            Total cost includes delivery. "Best value" also weighs reliability from your past deliveries (on time, complete, your rating) and delivery speed.
            {comparison.savingCents > 0 && <> Choosing the cheapest saves <strong>{usd(comparison.savingCents)}</strong> on this order.</>}
          </p>
          <div className="quotes">
            {comparison.quotes.map((q) => {
              const isBest = q.supplierId === comparison.bestSupplierId;
              const isValue = q.supplierId === comparison.bestValueSupplierId;
              const p = q.performance;
              return (
                <div key={q.supplierId} className={`quote ${isBest || isValue ? "quote-best" : ""} ${q.complete ? "" : "quote-incomplete"}`}>
                  <h3>{q.supplierName}</h3>
                  <div className="tag-row">
                    {isBest && <span className="badge tag-best">Cheapest</span>}
                    {isValue && <span className="badge tag-value">Best value</span>}
                    <span className={`badge ${q.verified ? "tag-verified" : "tag-unverified"}`}>{q.verified ? "Verified business" : "Not verified"}</span>
                  </div>
                  <p className="small muted">{q.profile}</p>
                  <dl className="kv">
                    <dt>Goods</dt><dd>{usd(q.subtotalCents)}</dd>
                    <dt>Delivery</dt><dd>{q.deliveryCents === 0 ? "Free" : usd(q.deliveryCents)}</dd>
                    <dt><strong>Total</strong></dt><dd><strong>{usd(q.totalCents)}</strong></dd>
                    <dt>Arrives in</dt><dd>{q.leadTimeDays} day{q.leadTimeDays === 1 ? "" : "s"}</dd>
                    <dt>On time</dt><dd>{p && p.deliveries ? `${pct(p.onTimeRate)} of ${p.deliveries}` : "No history"}</dd>
                    <dt>Order complete</dt><dd>{p && p.deliveries ? pct(p.fillRate) : "No history"}</dd>
                    <dt>Your rating</dt><dd><Stars value={p?.averageRating ?? null} /></dd>
                    {q.valueScore !== null && (<><dt>Value score</dt><dd>{q.valueScore}/100</dd></>)}
                  </dl>
                  {!q.complete && <p className="small" style={{ color: "var(--red)" }}>Does not stock: {q.missing.map(name).join(", ")}</p>}
                  <ul className="notes">{q.notes.map((n) => <li key={n}>{n}</li>)}</ul>
                  {usable ? (
                    <>
                      <div className="row">
                        <button className="btn btn-primary btn-small" disabled={!q.complete || q.totalCents > usable.maxOrderCents} onClick={() => void orderWithLoan(q.supplierId)}>
                          Order with my stock loan
                        </button>
                        <button className="btn btn-small" disabled={!q.complete} onClick={() => void order(q.supplierId)}>Order with my money</button>
                      </div>
                      {q.complete && q.totalCents > usable.maxOrderCents && (
                        <p className="small" style={{ color: "var(--red)" }}>{usd(q.totalCents - usable.maxOrderCents)} over the loan limit. Lower a quantity above.</p>
                      )}
                    </>
                  ) : (
                    <div className="row">
                      <button className="btn btn-primary btn-small" disabled={!q.complete} onClick={() => void order(q.supplierId)}>Order with my money</button>
                      <button className="btn btn-small" disabled={!q.complete} onClick={() => onFinance(q.totalCents)}>Need help paying?</button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <BudgetCard name={name} />

      <Card title="Orders and deliveries" action={<button className="btn btn-small" onClick={() => void orders.reload()}>Refresh</button>}>
        {orders.loading && !orders.data ? <Loading /> : orders.error ? <ErrorBox message={orders.error} onRetry={orders.reload} /> : <OrdersTable orders={orders.data ?? []} name={name} onChanged={() => { void orders.reload(); void loadRecommended(); }} />}
      </Card>
    </div>
  );
}

function BudgetCard({ name }: { name: (id: string) => string }) {
  const [budget, setBudget] = useState("100");
  const [supplierId, setSupplierId] = useState("supplier-a");
  const [plan, setPlan] = useState<(BudgetPlan & { supplierId: string | null }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setError(null);
    try {
      setPlan(await api.budgetPlan(Math.round(Number(budget) * 100), supplierId || undefined));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Card title="Purchasing budget">
      <p className="muted small">Only have a fixed amount? EcoStock buys the items that will run out first and earn the most, in whole packs, and tells you what to leave for later.</p>
      <div className="form-grid">
        <div>
          <label className="label" htmlFor="budget">Money available ($)</label>
          <input id="budget" type="number" min={0} step={1} value={budget} onChange={(e) => setBudget(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="budget-supplier">Supplier prices</label>
          <select id="budget-supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
            <option value="supplier-a">Mutapa Wholesale (sample)</option>
            <option value="supplier-b">Hunyani Cash and Carry (sample)</option>
            <option value="supplier-c">Zambezi Bulk Traders (sample)</option>
            <option value="">My usual cost prices</option>
          </select>
        </div>
        <div>
          <button className="btn btn-primary" onClick={() => void run()}>Plan my buying</button>
        </div>
      </div>
      {error && <ErrorBox message={error} />}
      {plan && (
        <div style={{ marginTop: 12 }}>
          {plan.lines.length === 0 ? (
            <p className="muted">That budget does not cover a full pack of the most urgent item yet.</p>
          ) : (
            <table className="table compact">
              <thead><tr><th>Buy now</th><th className="num">Qty</th><th className="num">Cost</th><th>Why</th></tr></thead>
              <tbody>
                {plan.lines.map((l) => (
                  <tr key={l.productId}><td>{l.name}</td><td className="num">{l.quantity}</td><td className="num">{usd(l.costCents)}</td><td className="small muted">{l.reason}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><td>Total</td><td /><td className="num">{usd(plan.totalCents)}</td><td className="small">{usd(plan.leftoverCents)} left over</td></tr></tfoot>
            </table>
          )}
          {plan.deferred.length > 0 && (
            <p className="small muted">Leave for later: {plan.deferred.map((d) => `${d.quantity} ${name(d.productId)}`).join(", ")}.</p>
          )}
        </div>
      )}
    </Card>
  );
}

function OrdersTable({ orders, name, onChanged }: { orders: Order[]; name: (id: string) => string; onChanged: () => void }) {
  const [receiving, setReceiving] = useState<number | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [rating, setRating] = useState(5);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!orders.length) return <p className="muted">No orders yet.</p>;

  function open(o: Order) {
    setReceiving(o.id);
    setQty(Object.fromEntries(o.items.map((i) => [i.productId, i.quantity])));
    setRating(5);
    setFeedback("");
    setError(null);
  }

  async function receive(o: Order) {
    try {
      await api.receiveOrder(o.id, { items: o.items.map((i) => ({ productId: i.productId, quantity: qty[i.productId] ?? i.quantity })), rating, feedback: feedback || undefined });
      setReceiving(null);
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="table-wrap">
      <table className="table compact">
        <thead>
          <tr><th>Order</th><th>Supplier</th><th className="num">Total</th><th>Delivery</th><th className="num">Complete</th><th className="num">Sold since</th><th>Rating</th></tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td>#{o.id}<div className="small muted">{o.orderedOn}</div></td>
              <td>{o.supplierName}<div className="small muted">{o.items.map((i) => `${i.quantity} ${name(i.productId)}`).join(", ")}</div></td>
              <td className="num">
                {usd(o.totalCents)}
                {o.payment.paidBy === "bank" && <div className="small paid-bank">{o.payment.note}</div>}
              </td>
              <td>
                {o.status === "received" ? (
                  <span className={`pill ${o.onTime ? "pill-ok" : "pill-reorder_soon"}`}>{o.onTime ? "On time" : `${o.daysLate} day${o.daysLate === 1 ? "" : "s"} late`}</span>
                ) : receiving === o.id ? (
                  <div style={{ minWidth: 240 }}>
                    {o.items.map((i) => (
                      <div key={i.productId} className="row" style={{ marginTop: 4 }}>
                        <span className="small" style={{ flex: 1 }}>{name(i.productId)} (ordered {i.quantity})</span>
                        <input className="qty" type="number" min={0} value={qty[i.productId] ?? i.quantity} aria-label={`Received ${name(i.productId)}`} onChange={(e) => setQty({ ...qty, [i.productId]: Math.max(0, Number(e.target.value) || 0) })} />
                      </div>
                    ))}
                    <label className="label" htmlFor={`rate-${o.id}`}>How was this delivery?</label>
                    <select id={`rate-${o.id}`} value={rating} onChange={(e) => setRating(Number(e.target.value))}>
                      {[5, 4, 3, 2, 1].map((r) => <option key={r} value={r}>{"★".repeat(r)} ({r})</option>)}
                    </select>
                    <input type="text" placeholder="Comment (optional)" maxLength={300} value={feedback} onChange={(e) => setFeedback(e.target.value)} style={{ marginTop: 6 }} />
                    <div className="row">
                      <button className="btn btn-primary btn-small" onClick={() => void receive(o)}>Save delivery</button>
                      <button className="btn btn-small" onClick={() => setReceiving(null)}>Cancel</button>
                    </div>
                    {error && <div className="small" style={{ color: "var(--red)" }}>{error}</div>}
                  </div>
                ) : (
                  <>
                    <span className={`pill ${o.overdue ? "pill-reorder_now" : "pill-no_sales"}`}>{o.overdue ? "Overdue" : `Due ${o.expectedOn}`}</span>{" "}
                    <button className="btn btn-small" onClick={() => open(o)}>Mark received</button>
                  </>
                )}
              </td>
              <td className="num">{o.fillRatePct === null ? "" : `${o.fillRatePct}%`}</td>
              <td className="num">{o.sellThroughPct === null ? "" : `${o.sellThroughPct}%`}</td>
              <td>{o.rating ? <Stars value={o.rating} /> : ""}{o.feedback && <div className="small muted">{o.feedback}</div>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">"Complete" is how much of the order arrived. "Sold since" is the share of the delivered stock already sold (sell-through).</p>
    </div>
  );
}
