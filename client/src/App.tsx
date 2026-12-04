import { useEffect, useState, type ReactNode } from "react";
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

/** Small line icons, drawn inline so the app needs no icon library. */
const ICONS: Record<string, ReactNode> = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </>
  ),
  record: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16v4z" />
      <path d="M14 6l4 4" />
    </>
  ),
  stock: (
    <>
      <path d="M3 7l9-4 9 4-9 4-9-4z" />
      <path d="M3 7v10l9 4 9-4V7" />
      <path d="M12 11v10" />
    </>
  ),
  restock: (
    <>
      <path d="M2 6h12v10H2z" />
      <path d="M14 10h4l4 3v3h-8" />
      <circle cx="6.5" cy="18" r="2" />
      <circle cx="17.5" cy="18" r="2" />
    </>
  ),
  finance: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.6" />
      <path d="M6 9.5v5M18 9.5v5" />
    </>
  ),
  money: (
    <>
      <path d="M4 20h16" />
      <path d="M5 15l4.5-4.5 3 3L18 8" />
      <path d="M14.5 8H18v3.5" />
    </>
  ),
  partner: (
    <>
      <path d="M3 10l9-6 9 6" />
      <path d="M5.5 10v7.5M10 10v7.5M14 10v7.5M18.5 10v7.5" />
      <path d="M3 20.5h18" />
    </>
  ),
  learn: (
    <>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15z" />
      <path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20" />
    </>
  ),
  data: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1.7" fill="currentColor" />
      <circle cx="12" cy="12" r="1.7" fill="currentColor" />
      <circle cx="19" cy="12" r="1.7" fill="currentColor" />
    </>
  ),
};

function Icon({ name }: { name: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {ICONS[name]}
    </svg>
  );
}

/** Five main screens, then a small "More" group. Ids are the hash routes, kept from earlier versions. */
const MAIN = [
  { id: "dashboard", label: "Dashboard" },
  { id: "record", label: "Record" },
  { id: "stock", label: "Stock" },
  { id: "restock", label: "Suppliers" },
  { id: "finance", label: "Financing" },
] as const;
const MORE = [
  { id: "money", label: "Profit" },
  { id: "partner", label: "Partner view" },
  { id: "learn", label: "Learn" },
  { id: "data", label: "My data" },
] as const;
const PAGES = [...MAIN, ...MORE];

export type PageId = (typeof PAGES)[number]["id"];

/** Old and friendly links still land on the right screen. */
const ALIASES: Record<string, PageId> = { sell: "record", suppliers: "restock", profit: "money", financing: "finance", performance: "money" };

function pageFromHash(): PageId {
  const id = window.location.hash.replace(/^#\/?/, "").split("?")[0] ?? "";
  return ALIASES[id] ?? ((PAGES.find((p) => p.id === id)?.id ?? "dashboard") as PageId);
}

export function App() {
  const [page, setPage] = useState<PageId>(pageFromHash);
  const [health, setHealth] = useState<Health | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [financeTotal, setFinanceTotal] = useState<number | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(queued().length);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    const onHash = () => {
      setPage(pageFromHash());
      setMoreOpen(false);
    };
    const onNet = () => setOnline(navigator.onLine);
    const onOutbox = () => setPending(queued().length);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMoreOpen(false);
    window.addEventListener("hashchange", onHash);
    window.addEventListener("online", onNet);
    window.addEventListener("offline", onNet);
    window.addEventListener("ecostock-outbox", onOutbox);
    window.addEventListener("keydown", onKey);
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
      window.removeEventListener("keydown", onKey);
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

  const title = PAGES.find((p) => p.id === page)?.label ?? "EcoStock";
  const link = (p: { id: PageId; label: string }) => (
    <a key={p.id} href={`#/${p.id}`} className={page === p.id ? "active" : ""} aria-current={page === p.id ? "page" : undefined}>
      <Icon name={p.id} />
      <span>{p.label}</span>
    </a>
  );

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="side-brand">
          <span className="logo" aria-hidden="true"><Icon name="stock" /></span>
          <div>
            <strong>EcoStock</strong>
            <span>Mai Tendai's Tuckshop (sample)</span>
          </div>
        </div>
        <nav className="nav" aria-label="Main">
          <div className="nav-main">{MAIN.map(link)}</div>
          <button className="more-toggle" aria-expanded={moreOpen} aria-controls="nav-more" onClick={() => setMoreOpen((o) => !o)}>
            <Icon name="more" />
            <span>More</span>
          </button>
          <div id="nav-more" className={`nav-more ${moreOpen ? "open" : ""}`}>
            <span className="nav-group-label">More</span>
            <span className="sheet-title">More</span>
            {MORE.map(link)}
          </div>
        </nav>
        <div className="side-foot">Sample data. Financing is simulated.</div>
      </aside>

      <div className="main">
        <header className="page-head">
          <div>
            <div className="mobile-brand">
              <span className="logo" aria-hidden="true"><Icon name="stock" /></span>
              <strong>EcoStock</strong>
            </div>
            <h1>{title}</h1>
          </div>
          {health && (
            <span className={`badge ${health.caimex.configured ? "badge-ai" : "badge-offline"}`} title={`Model: ${health.caimex.model}. Prompts ${health.promptVersion}.`}>
              {health.caimex.configured ? "CAIMEx connected" : "CAIMEx not connected: offline reader"}
            </span>
          )}
        </header>

        {(!online || pending > 0 || syncNote) && (
          <div className="offline-bar" role="status">
            <span>
              {!online ? "You are offline. Records wait on this phone. " : ""}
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
          <span>Sample data for the Econet E-Novate Hackathon 2026. Team Tonkar Innovators. Financing is a simulation.</span>
          <button className="btn btn-small btn-ghost" onClick={() => void reset()}>
            Reset demo data
          </button>
        </footer>
      </div>
    </div>
  );
}
