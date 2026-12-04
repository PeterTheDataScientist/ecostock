import { useEffect } from "react";
import { Icon } from "../icons";

const POINTS = [
  { icon: "speech", title: "Record sales in Shona or English", text: "Type or say your day the way you talk. EcoStock turns it into sales, stock and costs." },
  { icon: "restock", title: "Know what to order and from whom", text: "See what will run out, how much to order, and which supplier gives the best value." },
  { icon: "finance", title: "Stock loans, not cash loans (simulated)", text: "Check if a loan fits your week first. The bank pays the supplier directly." },
];

/** The first thing a visitor sees at /. Everything else lives behind "Open the demo shop". */
export function LandingPage() {
  useEffect(() => {
    document.title = "EcoStock: smart stock and stock loans for small shops";
    return () => {
      document.title = "EcoStock";
    };
  }, []);

  return (
    <div className="landing">
      <header className="hero">
        <div className="hero-inner">
          <div className="hero-brand">
            <span className="logo" aria-hidden="true">
              <Icon name="stock" />
            </span>
            <strong>EcoStock</strong>
          </div>
          <div className="hero-grid">
            <div className="hero-copy">
              <h1>
                <span>Smart Stock.</span> <span>Smarter Finance.</span> <span>Stronger Businesses.</span>
              </h1>
              <p className="hero-lead">For small shops in Zimbabwe: tuckshops and corner shops that sell for cash and EcoCash every day.</p>
              <ul className="hero-points">
                {POINTS.map((p) => (
                  <li key={p.icon}>
                    <span className="hero-icon" aria-hidden="true">
                      <Icon name={p.icon} />
                    </span>
                    <span>
                      <strong>{p.title}</strong>
                      <span>{p.text}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <a className="btn btn-hero" href="#/signin">
                Open the demo shop
              </a>
              <p className="hero-note">One tap: the demo number and PIN are filled in for you.</p>
            </div>
            <figure className="hero-shot">
              <img
                src="/landing-dashboard.jpg"
                width={1200}
                height={750}
                alt="The EcoStock dashboard for the sample shop: sales today, profit this week, items to order, the last 7 days of sales and what to order soon."
              />
            </figure>
          </div>
        </div>
      </header>
      <footer className="landing-foot">
        <span>Built on CAIMEx</span>
        <span>Econet E-Novate Hackathon 2026</span>
        <span>Team Tonkar Innovators</span>
        <span>Sample data</span>
        <span>Financing is simulated</span>
      </footer>
    </div>
  );
}
