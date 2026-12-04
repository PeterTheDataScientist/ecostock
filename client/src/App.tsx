import { useEffect, useState } from "react";
import { api, ApiError, SIGNED_OUT_EVENT, type Account, type Health } from "./api";
import { Icon } from "./icons";
import { queued, startAutoSync, syncOutbox } from "./offline";
import { DashboardPage } from "./pages/Dashboard";
import { FinancingPage } from "./pages/Financing";
import { LandingPage } from "./pages/Landing";
import { LearnPage } from "./pages/Learn";
import { MyDataPage } from "./pages/MyData";
import { PartnerPage } from "./pages/Partner";
import { PerformancePage } from "./pages/Performance";
import { RecordPage } from "./pages/Record";
import { RestockPage } from "./pages/Restock";
import { SignInPage } from "./pages/SignIn";
import { StockPage } from "./pages/Stock";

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

const toPage = (id: string | null | undefined): PageId | null => (id ? (ALIASES[id] ?? PAGES.find((p) => p.id === id)?.id ?? null) : null);

/**
 * Hash routes. No hash is the landing page; #/signin is sign in; every other
 * route is a screen of the shop (unknown ones open the Dashboard, as before).
 */
type Route = { kind: "landing" } | { kind: "signin"; next: PageId | null } | { kind: "page"; page: PageId };

function routeFromHash(): Route {
  const [id = "", query = ""] = window.location.hash.replace(/^#\/?/, "").split("?");
  if (!id) return { kind: "landing" };
  if (id === "signin" || id === "login") return { kind: "signin", next: toPage(new URLSearchParams(query).get("next")) };
  return { kind: "page", page: toPage(id) ?? "dashboard" };
}

type AuthState = { status: "checking" } | { status: "in"; account: Account | null } | { status: "out" };

export function App() {
  const [route, setRoute] = useState<Route>(routeFromHash);
  const [auth, setAuth] = useState<AuthState>({ status: "checking" });

  useEffect(() => {
    const onHash = () => setRoute(routeFromHash());
    const onSignedOut = () => setAuth({ status: "out" });
    window.addEventListener("hashchange", onHash);
    window.addEventListener(SIGNED_OUT_EVENT, onSignedOut);
    api
      .me()
      .then((r) => setAuth(r.signedIn ? { status: "in", account: r.account } : { status: "out" }))
      // Offline or the server is waking up: open the shop anyway, so offline recording works.
      // Only a clear "not signed in" from the server sends the trader to sign in.
      .catch((e) => setAuth(e instanceof ApiError && e.status === 401 ? { status: "out" } : { status: "in", account: null }));
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener(SIGNED_OUT_EVENT, onSignedOut);
    };
  }, []);

  // A shop screen without a session goes to sign in, and comes back to the same screen after.
  const needsSignIn = route.kind === "page" && auth.status === "out";
  useEffect(() => {
    if (needsSignIn) window.location.replace(`#/signin?next=${route.page}`);
  }, [needsSignIn, route]);
  // Already signed in: the sign-in screen moves straight on to the shop.
  const alreadyIn = route.kind === "signin" && auth.status === "in";
  useEffect(() => {
    if (alreadyIn) window.location.replace(`#/${route.next ?? "dashboard"}`);
  }, [alreadyIn, route]);

  if (route.kind === "landing") return <LandingPage />;
  if (route.kind === "signin") {
    return (
      <SignInPage
        onSignedIn={(account) => {
          setAuth({ status: "in", account });
          window.location.hash = `/${route.next ?? "dashboard"}`;
        }}
      />
    );
  }
  if (auth.status !== "in") {
    return (
      <div className="opening" role="status">
        Opening EcoStock...
      </div>
    );
  }
  return (
    <Shop
      page={route.page}
      account={auth.account}
      onSignOut={async () => {
        await api.logout().catch(() => undefined);
        setAuth({ status: "out" });
        window.location.hash = "";
      }}
    />
  );
}

function Shop({ page, account, onSignOut }: { page: PageId; account: Account | null; onSignOut: () => Promise<void> }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [financeTotal, setFinanceTotal] = useState<number | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [pending, setPending] = useState(queued().length);
  const [syncNote, setSyncNote] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => setMoreOpen(false), [page]);

  useEffect(() => {
    const onNet = () => setOnline(navigator.onLine);
    const onOutbox = () => setPending(queued().length);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMoreOpen(false);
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
            <span>{account?.shop ?? "Mai Tendai's Tuckshop (sample)"}</span>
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
            <button className="signout signout-sheet" onClick={() => void onSignOut()}>
              <Icon name="signout" />
              <span>Sign out</span>
            </button>
          </div>
        </nav>
        <div className="side-foot">
          {account && <p className="signed-in">Signed in as {account.name} (demo)</p>}
          <button className="signout" onClick={() => void onSignOut()}>
            <Icon name="signout" />
            <span>Sign out</span>
          </button>
          <p>Sample data. Financing is simulated.</p>
        </div>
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
