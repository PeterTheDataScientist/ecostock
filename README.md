# EcoStock

**From cash loans to stock loans, through EcoCash.**

EcoStock helps small shops never run out of stock. A trader records sales by typing in Shona or English, CAIMEx turns that into sales records, stock updates automatically, EcoStock predicts what will run out and when, compares suppliers, and shows how a partner bank could finance the restock from the shop's EcoCash history (simulated).

Built for the **Econet E-Novate Hackathon 2026** (SME category) by team **Tonkar Innovators**.

> All shop data, supplier names, prices and lending decisions in this repository are **sample data for a demo**. The lender is fictional and no real money moves.

![Dashboard](docs/screenshots/1-dashboard.png)

## The problem

Mai Tendai runs a tuckshop in Chinhoyi. She sells cooking oil, sugar, bread and mealie meal every day.

- She does not know when stock will finish, so she runs out and customers go elsewhere.
- She needs $300 of stock but has $100.
- Banks will not lend to her: no payslip, no collateral, no records they can see.
- She does not know which wholesaler is cheapest once delivery is included.

The same is true for market vendors, hardware sellers and salons across Zimbabwe.

## What the MVP does

| # | Feature | What happens |
|---|---|---|
| 1 | **Business dashboard** | Sales today and this week, stock on hand, stock value and low-stock alerts. |
| 2 | **AI sales recording (CAIMEx)** | Type "Ndatengesa mafuta mashanu, bread gumi". CAIMEx returns structured lines (5 x cooking oil, 10 x bread). The trader checks, edits and confirms. Nothing is saved before that. |
| 3 | **Inventory management** | A confirmed sale reduces stock inside a database transaction. Overselling is refused. A double tap cannot record a sale twice. |
| 4 | **Stock prediction** | Days of stock left, a reorder point that covers delivery time plus a safety buffer, and how many to order, rounded to full packs. |
| 5 | **Supplier comparison** | Three sample wholesalers priced for the recommended order, including delivery fees and free-delivery thresholds. Cheapest complete quote highlighted. Orders can be placed and marked delivered, which adds stock. |
| 6 | **Simulated stock financing** | Trader contributes $100 and requests $200 from a fictional partner bank. With the trader's consent, a stock score is built from 12 weeks of EcoCash receipts, every reason is shown, repayment is capped at 15% of daily EcoCash takings, and CAIMEx explains the result in English or Shona. Clearly labelled as a simulation. |

| Record a sale | Supplier comparison | Simulated financing |
|---|---|---|
| ![Record](docs/screenshots/2-record-sale-draft.png) | ![Suppliers](docs/screenshots/5-supplier-comparison.png) | ![Financing](docs/screenshots/6-financing.png) |

## How CAIMEx is used

CAIMEx is Econet's OpenAI-compatible AI gateway. EcoStock calls it in two places:

1. **Reading sales statements** (`server/prompts.ts`, `server/ai.ts`). The system prompt lists the shop's products with their ids and the local words for each (mafuta, chingwa, upfu...), the Shona number words including noun-class prefixes (mashanu, zvitatu, maviri), and three worked examples. The model must answer with JSON in a fixed shape, at temperature 0, using only ids from the list.
2. **Explaining the financing decision** in plain English or Shona. The decision and every number are computed by our own rules first; the model only rewrites them in friendly language.

What we check after every CAIMEx call:

- The reply is validated with zod. Wrong shapes, negative or absurd quantities are rejected.
- Any product id that is not in the catalogue is moved to "not recognised" and shown to the trader. A hallucinated product can never be saved.
- The trader confirms or edits every line before stock changes.
- A financing explanation that mentions any dollar amount other than the computed ones is discarded and replaced with standard wording.
- Input is checked with the CAIMEx moderation endpoint first, and the statement is passed to the model as quoted data so instructions inside it are not followed.

Reliability: requests have a timeout, retry with backoff on 429 and 5xx errors, and fall back to a built-in rule-based Shona and English parser if CAIMEx is down or not configured. The screen always says which one read the sale ("Read by CAIMEx" or "Offline parser").

## Safety and responsible design

- **Human in the loop**: AI drafts, the trader decides. Nothing is written to stock without a confirm.
- **No hallucinated data**: model output is checked against the catalogue and a strict schema.
- **Consent first**: EcoCash receipt history is only read after the trader ticks the consent box, and only for that check.
- **Explainable credit**: every reason behind the stock score is shown, with pass or fail.
- **Affordable by design**: the credit limit is the lower of 40% of monthly EcoCash takings and what 15% of daily takings can repay within 42 days, so the loan always fits the term.
- **Honest about the money**: every financing screen carries a SIMULATION banner and names the lender as fictional. Under the RBZ 2026 Monetary Policy Statement (paragraph 255(iii)), nano loans offered through mobile money must be underwritten by a registered bank, so in real life EcoStock prepares the evidence and a partner bank decides and pays the supplier directly.
- **Secrets stay out of code**: the CAIMEx key lives in environment settings and is never logged or sent to the browser.
- **Errors are readable**: the server returns plain-language messages and logs the details.

## Architecture

```
 Browser (React + Vite)                     Express API (Node, TypeScript)
 ┌──────────────────────┐   /api/*   ┌───────────────────────────────────────┐
 │ Dashboard            │ ─────────▶ │ app.ts      validate (zod) and route  │
 │ Record sale          │            │ ai.ts       CAIMEx + offline fallback │──▶ CAIMEx (OpenAI-compatible)
 │ Stock / Restock      │ ◀───────── │ repo.ts     transactions, idempotency │
 │ Stock financing      │    JSON    │ shared/     pure business rules       │
 └──────────────────────┘            └───────────────────┬───────────────────┘
                                                         │ Drizzle ORM
                                          Postgres (DATABASE_URL) or embedded PGlite
```

```
shared/      Pure business rules, no I/O: forecast, supplier comparison, financing policy, offline parser, API schemas
server/      Express app, CAIMEx client, prompts, data access, seed data, migrations
client/      React app (five screens)
tests/       Unit tests and API integration tests (CAIMEx faked, database in memory)
scripts/     Browser end-to-end smoke test (Playwright)
```

### Engineering decisions

- **Functional core, imperative shell.** The rules that matter (reorder point, supplier ranking, credit policy) are pure functions in `shared/`, so they are unit tested with plain numbers and reused by the server and the UI.
- **Adapter for the database.** The same Drizzle schema and migrations run on hosted Postgres in production or on embedded PGlite (real Postgres compiled to WebAssembly) with zero setup for demos and tests.
- **Graceful degradation for AI.** CAIMEx is the primary parser; a deterministic parser keeps the app usable offline. This matters on Zimbabwean networks and on demo day.
- **Idempotent writes.** Each confirmed sale carries a client-generated id. Retries or double taps return the original result instead of selling stock twice.
- **Guarded stock updates.** Stock is decremented with a `WHERE stock >= qty` condition inside a transaction, so concurrent sales cannot push stock below zero.
- **Money as integer cents** to avoid floating point rounding errors.
- **Dependency injection.** The app is built from a database handle, an AI client and a clock, so tests run against an in-memory database, a fake CAIMEx and a frozen date.

## Run it locally

Requires Node 20 or newer.

```bash
npm install
cp .env.example .env      # add your CAIMEX_API_KEY (optional, the app runs without it)
npm run dev               # API on :3001, web app on http://localhost:5173
```

Production build:

```bash
npm run build
npm start                 # serves the app and API on http://localhost:3001
```

Demo data is seeded on first start and can be restored any time with **Reset demo data** at the bottom of the page.

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `CAIMEX_API_KEY` | empty | CAIMEx key. Without it the offline parser and standard wording are used. |
| `CAIMEX_BASE_URL` | `https://api.caimex.ai/v1` | CAIMEx OpenAI-compatible endpoint. |
| `CAIMEX_MODEL` | `caimex/auto` | Model or router to use. |
| `CAIMEX_TIMEOUT_MS` | `15000` | Per-request timeout. |
| `DATABASE_URL` | empty | Postgres connection string. Empty uses embedded PGlite in `.data/pglite`. |
| `PORT` | `3001` | HTTP port. |

### Deploy on Replit

1. Import this GitHub repository into Replit.
2. Add `CAIMEX_API_KEY` under Secrets.
3. Optional but recommended for a public demo: add a Replit PostgreSQL database (this sets `DATABASE_URL`), so every visitor sees the same data.
4. Press Run, or Deploy. The included `.replit` builds and starts the app.

## Tests

```bash
npm test            # 66 unit and API integration tests
npm run typecheck
python scripts/e2e_smoke.py http://localhost:3001   # browser test of all six features (needs the app running)
```

The API tests use an in-memory database and a fake CAIMEx, and cover: CAIMEx output validation, hallucinated products, CAIMEx outages, moderation blocks, overselling, idempotent confirms, order delivery, consent, and financing explanations that try to invent amounts. GitHub Actions runs the type check, the tests, the build and the browser test on every push.

## For judges: try it in two minutes

1. **Record sale**: tap the example "Ndatengesa mafuta mashanu, bread gumi", press **Read my sale**, check the lines, press **Confirm sale**.
2. **Dashboard**: today's sales show the new sale and cooking oil drops to 2 in stock.
3. **Restock**: see what to order, compare the three suppliers, press **Order here** on the best price, then **Mark delivered**. Stock goes back up.
4. **Stock financing**: order total $300, pay myself $100, tick consent, choose Shona, press **Check eligibility**. See the score, every reason, the capped repayment and the explanation.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Database type and whether CAIMEx is configured |
| GET | `/api/dashboard` | Dashboard figures, stock with predictions, alerts, recent sales |
| POST | `/api/sales/parse` | `{ text }` to draft sales lines (nothing saved) |
| POST | `/api/sales/confirm` | `{ batchId, rawText, source, items }` to record sales and reduce stock |
| GET | `/api/forecast` | Stock prediction for every product |
| GET | `/api/suppliers/recommended` | Recommended order priced at every supplier |
| POST | `/api/suppliers/compare` | `{ items }` priced at every supplier |
| POST | `/api/orders` | Place an order with a supplier |
| POST | `/api/orders/:id/receive` | Mark delivered and add to stock (safe to repeat) |
| GET | `/api/financing/profile` | 12 weeks of sample EcoCash receipts |
| POST | `/api/financing/simulate` | Simulated stock financing assessment |
| POST | `/api/demo/reset` | Restore the sample shop |

## Roadmap

1. Voice notes: record a WhatsApp-style voice note and transcribe it with CAIMEx.
2. Real EcoCash receipts through an Econet API, with the trader's consent.
3. A partner bank pilot: the bank underwrites, EcoStock supplies the evidence and collects repayments through EcoCash.
4. Farmers selling produce to wholesalers, then any small business that buys stock or materials.

## Team and credits

**Tonkar Innovators**: Phillimon Magwature (team leader), Vimbainashe Mandaza, Peter Tinashe Mundowa. Entered through Tonkar Academy of Traders (Private) Limited.

As the hackathon code of conduct asks, we credit the tools we relied on:

- **CAIMEx** (Econet) powers the in-app AI features.
- **Claude Code** (Anthropic) was used as a coding assistant to help write and test this codebase, directed and reviewed by the team.
- Open-source libraries: React, Vite, Express, Drizzle ORM, PGlite, zod, Vitest, Supertest, Playwright.

Licensed under the MIT licence.
