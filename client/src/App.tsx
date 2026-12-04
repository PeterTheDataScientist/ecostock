import { useEffect, useState } from "react";
import { api, type Health } from "./api";
import { DashboardPage } from "./pages/Dashboard";
import { FinancingPage } from "./pages/Financing";
import { RecordSalePage } from "./pages/RecordSale";
import { RestockPage } from "./pages/Restock";
import { StockPage } from "./pages/Stock";

const PAGES = [
  { id: "dashboard", label: "Dashboard" },
  { id: "sell", label: "Record sale" },
  { id: "stock", label: "Stock" },
  { id: "restock", label: "Restock" },
  { id: "finance", label: "Stock financing" },
] as const;

type PageId = (typeof PAGES)[number]["id"];

function pageFromHash(): PageId {
  const id = window.location.hash.replace(/^#\/?/, "");
  return (PAGES.find((p) => p.id === id)?.id ?? "dashboard") as PageId;
}

export function App() {
  const [page, setPage] = useState<PageId>(pageFromHash);
  const [health, setHealth] = useState<Health | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [financeTotal, setFinanceTotal] = useState<number | null>(null);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener("hashchange", onHash);
    api.health().then(setHealth).catch(() => setHealth(null));
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = (id: string) => {
    window.location.hash = `/${id}`;
    window.scrollTo({ top: 0 });
  };

  async function reset() {
    if (!window.confirm("Reset all demo data? This restores the sample shop.")) return;
    await api.resetDemo();
    setRefreshKey((k) => k + 1);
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
          <span className={`badge ${health.caimex.configured ? "badge-ai" : "badge-offline"}`} title={`Model: ${health.caimex.model}`}>
            {health.caimex.configured ? "CAIMEx connected" : "CAIMEx offline: using offline parser"}
          </span>
        )}
      </header>

      <nav className="tabs" aria-label="Main">
        {PAGES.map((p) => (
          <a key={p.id} href={`#/${p.id}`} className={page === p.id ? "active" : ""} aria-current={page === p.id ? "page" : undefined}>
            {p.label}
          </a>
        ))}
      </nav>

      <main key={refreshKey}>
        {page === "dashboard" && <DashboardPage go={go} />}
        {page === "sell" && <RecordSalePage onRecorded={() => undefined} />}
        {page === "stock" && <StockPage go={go} />}
        {page === "restock" && (
          <RestockPage
            onFinance={(total) => {
              setFinanceTotal(total);
              go("finance");
            }}
            onStockChanged={() => undefined}
          />
        )}
        {page === "finance" && <FinancingPage presetTotalCents={financeTotal} />}
      </main>

      <footer className="footer">
        <span>Sample data for the Econet E-Novate Hackathon 2026 demo. Team Tonkar Innovators.</span>
        <button className="btn btn-small btn-ghost" onClick={() => void reset()}>
          Reset demo data
        </button>
      </footer>
    </div>
  );
}
