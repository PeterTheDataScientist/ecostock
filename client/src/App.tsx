import { useEffect, useState } from "react";
import { api, type Health } from "./api";
import { queued, startAutoSync, syncOutbox } from "./offline";
import { DashboardPage } from "./pages/Dashboard";
import { FinancingPage } from "./pages/Financing";
import { LearnPage } from "./pages/Learn";
import { MyDataPage } from "./pages/MyData";
import { PartnerPage } from "./pages/Partner";
import { PerformancePage } from "./pages/Performance";
import { RecordPage } from "./pages/Record";
import { RestockPage } from "./pages/Restock";
import { StockPage } from "./pages/Stock";

const PAGES = [
  { id: "dashboard", label: "Dashboard" },
  { id: "record", label: "Record" },
  { id: "stock", label: "Stock" },
  { id: "restock", label: "Restock" },
  { id: "money", label: "Profit" },
  { id: "finance", label: "Financing" },
  { id: "partner", label: "Partner view" },
  { id: "learn", label: "Learn" },
  { id: "data", label: "My data" },
] as const;

export type PageId = (typeof PAGES)[number]["id"];

function pageFromHash(): PageId {
  const id = window.location.hash.replace(/^#\/?/, "").split("?")[0];
  // Old links from v1 still land somewhere sensible.
  if (id === "sell") return "record";
  return (PAGES.find((p) => p.id === id)?.id ?? "dashboard") as PageId;
}

export function App() {
  const [page, setPage] = useState<PageId>(pageFromHash);
  const [health, setHealth] = useState<Health | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [financeTotal, setFinanceTotal] = useState<number | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(queued().length);
  const [syncNote, setSyncNote] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    const onNet = () => setOnline(navigator.onLine);
    const onOutbox = () => setPending(queued().length);
    window.addEventListener("hashchange", onHash);
    window.addEventListener("online", onNet);
    window.addEventListener("offline", onNet);
    window.addEventListener("ecostock-outbox", onOutbox);
    api.health().then(setHealth).catch(() => setHealth(null));
    const stop = startAutoSync((r) => {
      setSyncNote(`Sent ${r.sent} saved record${r.sent === 1 ? "" : "s"} from this phone${r.failed ? `; ${r.failed} need checking on My data` : ""}.`);
      setRefreshKey((k) => k + 1);
    });
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("online", onNet);
      window.removeEventListener("offline", onNet);
      window.removeEventListener("ecostock-outbox", onOutbox);
      stop();
    };
  }, []);

  const go = (id: PageId) => {
    window.location.hash = `/${id}`;
    window.scrollTo({ top: 0 });
  };

  async function reset() {
    if (!window.confirm("Reset all demo data? This restores the sample shop.")) return;
    let code: string | undefined;
    if (health?.demo?.resetNeedsCode) {
      const entered = window.prompt("Team code to reset the demo:");
      if (!entered?.trim()) return;
      code = entered.trim();
    }
    try {
      await api.resetDemo(code);
      setRefreshKey((k) => k + 1);
    } catch (e) {
      window.alert((e as Error).message);
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden="true">▤</span>
          <div>
            <strong>EcoStock</strong>
            <span className="shop">Mai Tendai's Tuckshop, Chinhoyi (sample shop)</span>
          </div>
        </div>
        {health && (
          <span className={`badge ${health.caimex.configured ? "badge-ai" : "badge-offline"}`} title={`Model: ${health.caimex.model}. Prompts ${health.promptVersion}.`}>
            {health.caimex.configured ? "CAIMEx connected" : "CAIMEx not connected: offline reader in use"}
          </span>
        )}
      </header>

      {(!online || pending > 0 || syncNote) && (
        <div className="offline-bar" role="status">
          <span>
            {!online ? "You are offline. You can still record; records wait on this phone. " : ""}
            {pending > 0 ? `${pending} record${pending === 1 ? "" : "s"} waiting to send.` : ""}
            {online && !pending && syncNote ? syncNote : ""}
          </span>
          {online && pending > 0 && (
            <button className="btn btn-small" onClick={() => void syncOutbox().then(() => setRefreshKey((k) => k + 1))}>
              Send now
            </button>
          )}
          {syncNote && !pending && (
            <button className="btn btn-small" onClick={() => setSyncNote(null)}>
              OK
            </button>
          )}
        </div>
      )}

      <nav className="tabs" aria-label="Main">
        {PAGES.map((p) => (
          <a key={p.id} href={`#/${p.id}`} className={page === p.id ? "active" : ""} aria-current={page === p.id ? "page" : undefined}>
            {p.label}
          </a>
        ))}
      </nav>

      <main key={refreshKey}>
        {page === "dashboard" && <DashboardPage go={go} />}
        {page === "record" && <RecordPage />}
        {page === "stock" && <StockPage go={go} />}
        {page === "restock" && (
          <RestockPage
            onFinance={(total) => {
              setFinanceTotal(total);
              go("finance");
            }}
          />
        )}
        {page === "money" && <PerformancePage go={go} />}
        {page === "finance" && <FinancingPage presetTotalCents={financeTotal} go={go} />}
        {page === "partner" && <PartnerPage go={go} />}
        {page === "learn" && <LearnPage />}
        {page === "data" && <MyDataPage onReset={() => void reset()} />}
      </main>

      <footer className="footer">
        <span>Sample data for the Econet E-Novate Hackathon 2026 demo. Team Tonkar Innovators. Financing is a simulation.</span>
        <button className="btn btn-small btn-ghost" onClick={() => void reset()}>
          Reset demo data
        </button>
      </footer>
    </div>
  );
}
