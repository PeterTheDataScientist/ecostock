# EcoStock

**Smart Stock. Smarter Finance. Stronger Businesses.**

EcoStock is a business assistant for small shops. A trader records the whole day (sales, stock bought, running costs, damaged goods) by typing or speaking in Shona or English, or by photographing a supplier's receipt. CAIMEx turns that into records, stock updates automatically, EcoStock predicts what will run out and how much to reorder, compares suppliers on total cost and reliability, shows real profit, and checks responsibly whether a stock loan from a partner bank would be affordable (simulated).

Built for the **Econet E-Novate Hackathon 2026** (SME category) by team **Tonkar Innovators**.

> All shop data, supplier names, prices and lending decisions in this repository are **sample data for a demo**. The lender is fictional and no real money moves. EcoStock never lends.

**Live demo:** https://ecostock-9hbu.onrender.com (free hosting; outside 06:00 to 21:00 Harare time the first visit can take up to a minute to wake the server). Press **Open the demo shop**, then **Sign in**: the demo account (number **0771 234 567**, PIN **2468**) is filled in for you.

![Landing page](docs/screenshots/0-landing.png)

![Dashboard](docs/screenshots/1-dashboard.png)

## The problem

Mai Tendai runs a tuckshop in Chinhoyi. She sells cooking oil, sugar, bread and mealie meal every day.

- She does not know when stock will finish, so she runs out and customers go elsewhere.
- She keeps no records, so she cannot tell whether she is making a profit or which products earn the most.
- She needs $300 of stock but has $100, and banks will not lend without records they can see.
- She does not know which wholesaler is cheapest once delivery is included, or which one delivers on time.
- Half her customers pay cash, half pay with EcoCash, so EcoCash history alone does not show her real business.

## What EcoStock does

Our seven hackathon priorities, in order:

| # | Feature | What happens |
|---|---|---|
| 1 | **Business dashboard** | Sales today and this week, estimated profit, cash and EcoCash split, stock value, items to order, the latest records and any loan reminders. |
| 2 | **AI recording by text, voice or receipt (CAIMEx)** | "Ndatengesa mafuta mashanu, bread gumi neEcoCash, transport $4, chingwa zviviri zvakaora" becomes two sales (one by EcoCash), an expense and a damaged-stock line. A voice note is transcribed by CAIMEx speech to text; a receipt photo is read by a CAIMEx vision model. The trader checks and edits every line and confirms. Nothing is saved before that. |
| 3 | **Inventory auto-update** | Confirmed records change stock in one database transaction: sales and damage take stock out, purchases and customer returns put it back. Stock can never go below zero, a double tap or an offline re-sync cannot record twice, and purchases update the cost price by weighted average. A stock count corrects the shelf and records the difference. |
| 4 | **Stock predictions** | Days of stock left, when to order and how much, rounded to full packs. It learns which weekdays are busy (Friday and Saturday in the sample shop) and explains every number behind a "Why?" button. |
| 5 | **Supplier comparison** | Three sample wholesalers priced for the recommended order, with delivery fees, free-delivery thresholds, missing items and delivery time. Reliability comes from the trader's own deliveries: on time, complete, and her star rating. EcoStock shows the cheapest and the best value (price, reliability and speed together), and flags suppliers that are not verified. A purchasing budget buys the most urgent items first when money is short. Deliveries record what actually arrived, and sell-through shows how fast each delivery sold. |
| 6 | **Responsible stock financing (simulated)** | A Business Health Profile built from the shop's own records (works for cash-only traders; EcoCash history is optional). With consent, EcoStock shows the fee, the total to repay, the true cost per month and per year, and every dated weekly instalment. It counts existing debts and running costs, and recommends a smaller loan, saving first, or not borrowing when that is safer. The trader confirms she has read the costs before anything is sent. A fictional partner bank then approves, approves a smaller amount, or refers to a person. After acceptance the trader sends her restock order with the loan and **the bank pays the supplier directly** (stock loans, not cash loans): one order per loan, costing at most the approved amount plus her own contribution. Then: balance, next instalment, reminders, repayments and a help or dispute form. No automatic deductions, no stacked loans. Every profile component is labelled **verified** (EcoCash receipts, supplier-confirmed deliveries) or **self-reported** (typed records), and the profile tells the bank to weigh verified data more. |
| 7 | **Business performance** | Sales, profit on goods and margin, running costs by category, damaged stock, estimated net profit, cash left after buying stock, profit, turnover and days of cover for each product, slow movers, and a weekly savings suggestion. |

Also included:

- **Simple to use.** Five main screens in a blue sidebar (a bottom bar on phones), with Profit, Partner view, Learn and My data under More. Each screen shows the essentials; the rest is one tap away behind "More details" links.
- **Works offline and on low data.** The app installs to the home screen and opens with no connection. Records are read on the phone by the same rule-based reader the server uses, saved in an outbox, and sent when the connection returns. Photos are shrunk before upload and voice notes are capped at 45 seconds.
- **Business education.** Six short lessons (margin, turnover, reordering, separating shop money, pricing, borrowing safely), each with a Shona line, and "explain a word" answered by CAIMEx in English or Shona, with a glossary when offline.
- **Partner view (simulated).** What the partner bank would receive, and only with consent: the Business Health Profile with its evidence labels, the application, consent history and repayment status. A "Value to Econet" panel, computed from the records of one sample shop (no other traders are invented), shows the EcoCash share of takings, EcoCash takings per week, stock financed and repayments made on time.
- **Privacy control.** Consent switches with a full history, and a download of everything recorded (CSV for Excel, or JSON). Withdrawing consent on My data empties the Partner view at once.

| Record by text or voice | Supplier comparison | Responsible financing |
|---|---|---|
| ![Record](docs/screenshots/2-record-draft.png) | ![Suppliers](docs/screenshots/5-supplier-comparison.png) | ![Financing](docs/screenshots/7-financing-check.png) |

| Order paid by the bank | Loan tracker | Partner view |
|---|---|---|
| ![Order with my stock loan](docs/screenshots/8-financed-order.png) | ![Loan tracker](docs/screenshots/8-financing-tracker.png) | ![Partner view](docs/screenshots/8-partner-view.png) |

| Stock predictions | Business performance | Offline outbox |
|---|---|---|
| ![Stock](docs/screenshots/4-stock-prediction.png) | ![Performance](docs/screenshots/6-performance.png) | ![Offline](docs/screenshots/11-offline.png) |

| On a phone: the landing page | On a phone: sign in | On a phone: Record | On a phone: the More sheet |
|---|---|---|---|
| ![Landing page on a phone](docs/screenshots/m-0-landing.png) | ![Sign in on a phone](docs/screenshots/m-0-sign-in.png) | ![Record on a phone](docs/screenshots/13-mobile-record.png) | ![More sheet on a phone](docs/screenshots/14-mobile-more.png) |

Screenshots are what a visitor sees on screen: 1440x900 on a laptop and 390x844 on a phone, each scrolled to the part worth showing. `scripts/e2e_smoke.py` takes them on every run (into `screenshots/`).

## How CAIMEx is used

CAIMEx is Econet's OpenAI-compatible AI gateway. EcoStock uses it in five places, all through `server/caimex.ts`, with prompts versioned in `server/prompts.ts`:

1. **Reading business records** (chat, `caimex/auto`). The system prompt lists the shop's products with ids, local words (mafuta, chingwa, upfu) and usual cost, the four record types, Shona number words with noun-class prefixes (mashanu, zvitatu, maviri), payment methods, and worked examples, including an unknown product. JSON only, temperature 0, ids from the list only.
2. **Voice notes** (`/v1/audio/transcriptions`, `auto-stt`). The request carries the shop's product words as a hint so they are spelled consistently, then the transcript goes through step 1. Plainly: this is not proven yet. On our CAIMEx free tier the speech model answers 403 ("not available on the free tier"), and it has not been tested on real Shona voice notes. Typing stays the main way to record; voice is an extra once the account has credits and passes the live check below. When CAIMEx refuses speech to text (402 or 403), the app answers "Voice notes are not switched on for this CAIMEx plan yet. Type it instead; it works the same.", remembers it for an hour, reports `voiceAvailable: false` in `/api/health` (null until the first voice note), and hides the Speak button.
3. **Receipt photos** (chat with an `image_url` part, routed to a vision model). Purchases only; every line is checked against the catalogue.
4. **Financing explanations** in plain English or Shona. Our rules compute every number first; the model only rewrites the advice.
5. **Explaining business words** for the Learn page.

What we check around every call:

- **EcoStock's own safety check** (`shared/safety.ts`) runs first on every message and word, with or without CAIMEx: it blocks obvious abuse and threats in English and Shona, and flags phrases that try to instruct the AI ("ignore your rules", "system prompt"), so the trader is warned and the message is still read only as shop records.
- Then the CAIMEx **moderation** endpoint, when the account includes it. On the free tier it answers 403 ("not available on the free tier"), so after a 401, 402 or 403 the app stops asking for an hour (circuit breaker) instead of paying the wait on every message. The Record screen says which check cleared the text: "Safety check: CAIMEx moderation" or "Safety check: EcoStock". User text is always passed as quoted data so instructions inside it are not followed.
- Every reply is validated with zod. Unknown products, unknown expense types and impossible amounts go to "not recognised" and are shown to the trader. A hallucinated product can never be saved.
- A financing explanation that mentions any dollar amount other than the computed ones is discarded and replaced with standard wording. The assessment returns the standard wording at once; the screen then asks `POST /api/financing/:id/explain` for the CAIMEx wording and swaps it in when it arrives, because a Shona explanation can take 10 to 30 seconds.
- The trader confirms or edits every line before anything is saved.

Reliability: timeouts (15 seconds for reading records, 30 for the financing explanation and explaining a word), retries with backoff on 429 and 5xx, one **Idempotency-Key** per logical request so a retry is never billed twice, and a deterministic fallback for every feature (rule-based reader, standard wording, glossary). The screen always says which path produced a result. AI endpoints are rate limited per visitor (token bucket) so the public demo cannot run up the key.

### Live check against the real CAIMEx

`npx tsx scripts/caimex_live_check.ts` sends 15 realistic shop messages (Shona, English and mixed; number words with prefixes such as mashanu, zvitatu and gumi nembiri; EcoCash and cash; purchases priced each and as a total; transport, ZESA, rent and airtime; damaged and returned goods; an unknown product; an injection attempt), then moderation, both financing explanations, explaining a word in Shona, a receipt drawn with Pillow, and any voice notes in `scripts/voice-samples/`. Everything goes through the same code the app uses, and each case prints what was expected, what came back, pass or fail, and the time taken. It needs `CAIMEX_API_KEY` and uses real credit, so it is not part of `npm test`. Behind an HTTPS proxy, run it with `NODE_USE_ENV_PROXY=1`, because Node's built-in fetch ignores `HTTPS_PROXY` otherwise.

With `--save-fixtures` the passing replies are saved to `tests/fixtures/caimex/`, and `tests/caimexFixtures.test.ts` replays them offline through the same validation, so the tests stay free. Two real replies that the guard rail rejected are kept in `tests/fixtures/caimex/rejected/` to prove the checks were tightened in the prompt, not loosened in the code.

Latest run: 4 December 2026, prompts `2026-12-04.3`, CAIMEx free tier.

| Feature | Result |
|---|---|
| Reading records | 15 of 15 in three runs in a row; the injection attempt added nothing |
| Receipt photo | Passed: both lines, unit prices and supplier read correctly, VAT not taken as stock |
| Financing explanation, English and Shona | Passed after a prompt fix (the first run quoted a savings amount the guard rail does not allow, so standard wording was shown) |
| Explaining a word in Shona | Passed |
| Moderation | Not available on the free tier (403) |
| Speech to text | Not available on the free tier (403); not yet tested on real Shona voice notes |

Typical times: 2 to 4 seconds to read a message (up to 7.6 for the long whole-day message) and 3.3 to 3.8 seconds for a receipt. A Shona financing explanation took 11.6 to 14.8 seconds when it answered first time; once it hit the 15 second timeout twice and the retry returned the finished reply, because the Idempotency-Key let CAIMEx replay it. The Shona replies were checked by script for simple signals only, so a fluent speaker should still read them.

## Safety and responsible design

- **Human in the loop**: AI drafts, the trader decides. Nothing changes stock without a confirm.
- **Inclusive**: the Business Health Profile works for cash-only shops; EcoCash history is optional supporting evidence, only with consent.
- **Informs, never decides**: the profile helps a licensed lender understand the business. It does not approve or decline anyone.
- **Affordable by design**: the weekly instalment must stay under 35% of the cash left each week after running costs and existing debts (including any active EcoStock-arranged loan). Otherwise EcoStock suggests a smaller amount, saving first, or not borrowing.
- **Honest cost of credit**: a flat 5% fee repaid weekly over 6 weeks is about 7% a month in true terms, and EcoStock shows that figure, not just "5%".
- **No automatic deductions**: repayments are fixed weekly amounts through authorised channels (an EcoCash merchant payment or a bank transfer).
- **Stock, not cash**: a stock loan pays the supplier directly for one restock order, capped at the approved amount plus the trader's own contribution, so the money cannot leak into other spending. The order and the tracker say "Paid to supplier by Demo Partner Bank (simulated)".
- **Verified versus self-reported**: every part of the Business Health Profile says where its evidence comes from, and the profile shows how much of the score rests on verified data. A bank should weigh EcoCash receipts and supplier-confirmed deliveries more than typed records.
- **Clearly simulated**: every financing screen and the Partner view carry a SIMULATION banner and names the lender as fictional. Under the RBZ 2026 Monetary Policy Statement (paragraph 255(iii)), nano loans offered through mobile money must be underwritten by a registered bank. In a real launch EcoStock prepares the evidence and a partner bank decides and pays the supplier directly.
- **Consent first and recorded**: every consent change is a new row, visible on My data, and nothing is shared without it.
- **Your data is yours**: one tap downloads everything. Spreadsheet formulas in exports are neutralised (CSV injection).
- **Secrets stay out of code**: the CAIMEx key lives in environment settings, is never logged and never reaches the browser.
- **Real sign in that is never a barrier**: the demo has one account, the sample trader's, with the phone number **0771 234 567** and PIN **2468** filled in and shown on the sign-in screen (it is a sample shop, so the PIN is not a secret), so a judge signs in with one tap. Sign in is still real: the PIN is checked against a scrypt hash in constant time; a good sign in sets an HttpOnly, SameSite=Lax session cookie (Secure in production) that lasts 12 hours and is a stateless token signed with HMAC-SHA256 using `SESSION_SECRET`; ten wrong PINs from one device then mean one more try every ten seconds, a brake on guessing but never a long lock-out; and every API route except `/api/health` and `/api/auth/*` answers 401 without a session, which sends the app back to sign in. Records saved offline, or while signed out, stay in the phone's outbox until the trader signs in again, then send once (each batch keeps its id). Only the team can reset the demo (`DEMO_RESET_CODE`), and until we submit, a temporary team access code (`DEMO_ACCESS_CODE`) keeps the whole site to the team and the people we invite. In production each trader would sign in with her own phone number and a one-time SMS code (never an EcoCash PIN), and each shop sees only its own data. Every record belongs to one shop, and the partner bank sees only the Business Health Profile the trader consented to share (and, for a loan it made, that application and its repayments), which she can withdraw on My data.

## Architecture

```
 Browser (React + Vite, installable PWA)        Express API (Node, TypeScript)
 ┌────────────────────────────┐   /api/*   ┌──────────────────────────────────────────┐
 │ Dashboard  Record  Stock   │ ─────────▶ │ app.ts     validate (zod), route, limit   │
 │ Suppliers  Financing       │            │ ai.ts      CAIMEx features + fallbacks    │──▶ CAIMEx: chat, vision,
 │ More: Profit, Partner view,│ ◀───────── │ repo.ts    transactions, idempotency      │    speech to text, moderation
 │ Learn, My data; offline.ts │    JSON    │ shared/    pure business rules            │
 └────────────────────────────┘            └────────────────────┬─────────────────────┘
          shared/ rules run in both                              │ Drizzle ORM
                                              Postgres (Neon, DATABASE_URL) or embedded PGlite
```

```
shared/      Pure business rules, no I/O: record reader, forecast, suppliers, budget, performance,
             health profile, financing policy, lessons, API schemas
server/      Express app, CAIMEx client, prompts, data access, seed data, migrations, rate limiter
client/      React app (eight screens), offline outbox, service worker and manifest
tests/       Unit tests and API integration tests (CAIMEx faked, database in memory)
scripts/     Browser end-to-end smoke test (Playwright) and the live CAIMEx check
```

### Engineering decisions

- **Functional core, imperative shell.** Every rule that matters (reorder point, weekday pattern, supplier value score, budget plan, profit, health profile, affordability, true cost of credit) is a pure function in `shared/`, unit tested with plain numbers and reused by the server and the browser.
- **Same reader online and offline.** The rule-based reader in `shared/records.ts` is the server's fallback and the phone's offline reader, so behaviour is identical.
- **Outbox pattern with idempotent sync.** Each confirmed batch carries a client-generated id. The offline outbox can retry safely because the server returns the original result for a repeated id.
- **Guarded stock updates.** Stock changes run inside a transaction with a `WHERE stock + change >= 0` condition, so concurrent records cannot push stock below zero.
- **Weighted average cost** for stock valuation, so profit stays honest when supplier prices change.
- **Adapter for the database.** The same Drizzle schema and migrations run on hosted Postgres or embedded PGlite (real Postgres compiled to WebAssembly).
- **Graceful degradation for AI**, with the source of every result shown on screen.
- **Money as integer cents**, dates as shop-local days (Africa/Harare).
- **Dependency injection.** The app is built from a database handle, an AI client and a clock, so tests use an in-memory database, a fake CAIMEx and a frozen date.

## Run it locally

Requires Node 20.12 or newer.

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

Demo data is seeded on first start and can be restored any time with **Reset demo data**.

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `CAIMEX_API_KEY` | empty | CAIMEx key. Without it the offline reader, standard wording and glossary are used; voice and receipt scanning explain that they need CAIMEx. |
| `CAIMEX_BASE_URL` | `https://api.caimex.ai/v1` | CAIMEx OpenAI-compatible endpoint. |
| `CAIMEX_MODEL` | `caimex/auto` | Chat model or router. |
| `CAIMEX_STT_MODEL` | `auto-stt` | Speech-to-text model. |
| `CAIMEX_TIMEOUT_MS` | `15000` | Per-request timeout for reading records and receipts. Explanations always get 30 seconds. |
| `DATABASE_URL` | empty | Postgres connection string (for example Neon). Empty uses embedded PGlite in `.data/pglite`. |
| `DEMO_ACCESS_CODE` | empty | Temporary team access code for the whole site. When set, every page and API route except `GET /api/health` shows an "Enter team access code" screen; the right code sets an httpOnly, SameSite=Lax cookie for 30 days, and a link ending in `?code=...` works too, so the team can share one link. A wrong code gets a friendly message and no hint (five wrong tries per device, then a pause). Empty: the site is fully open, as in local runs, tests and after we submit. |
| `DEMO_RESET_CODE` | empty | Team code for **Reset demo data** on a public demo. When set, the button asks for it and the API answers 403 "Only the EcoStock team can reset the demo." to a missing or wrong code (five wrong tries per device, then a pause). Empty: anyone can reset, as in local runs and tests. The nightly refresh never needs it. |
| `DEMO_DAILY_REFRESH` | `true` | Keep the sample shop live: rebuild it once a new day starts, so a long-running demo always has fresh history, and add today's sample sales hour by hour from opening (06:30 Harare) to the current time, closing at 20:00. Each hour is added once under a fixed id, stock goes down to match (never below zero), and nothing a person recorded is touched. Set to `false` for real use. |
| `SESSION_SECRET` | random per run | Signs the 12-hour sign-in cookie. Set a long random value in production (`render.yaml` asks Render to generate one), so sessions survive a restart. Unset, the server makes a random one at start and logs a warning; everyone then signs in again after a restart, which takes one tap. |
| `PORT` | `3001` | HTTP port. |

### Deploy for free (Render + Neon)

No paid services are needed.

1. **Database (optional, recommended):** create a free project at [neon.tech](https://neon.tech) and copy its connection string. Without it the app uses embedded PGlite, which resets when the server restarts.
2. **App:** in [Render](https://render.com), choose **New > Blueprint** and pick this repository. `render.yaml` creates one free web service and generates a `SESSION_SECRET` (on a service created earlier, add `SESSION_SECRET` by hand: any long random string). When asked, paste your `CAIMEX_API_KEY`, optionally a temporary `DEMO_ACCESS_CODE` (remove it when the site should be public), a team `DEMO_RESET_CODE` (so visitors cannot reset the shop in the middle of a demo) and, if you made one, the Neon `DATABASE_URL`.
3. Render builds and starts the app and checks `/api/health`. Every push to `main` redeploys.
4. Free Render services sleep after about 15 idle minutes. `.github/workflows/keep-warm.yml` pings the health check every 10 minutes from 06:00 to 21:00 Harare time, so judges never wait for a cold start, while staying inside Render's 750 free hours a month. Set the repository variable `DEMO_URL` if your service URL differs from `https://ecostock-9hbu.onrender.com`.

## Tests

```bash
npm test            # 250 unit, API integration and recorded CAIMEx reply tests
npm run typecheck
python scripts/e2e_smoke.py http://localhost:3001   # browser test (needs the app running)
```

The API tests use an in-memory database and a fake CAIMEx, and cover: CAIMEx output validation, hallucinated products, outages and missing keys, moderation blocks, voice and receipt paths, stock never below zero, idempotent and offline-safe confirms, weighted cost, returns and refunds, stock counts, supplier reliability, deliveries with shortfalls, budgets, profit, the health profile with and without EcoCash, consent, the full financing journey (terms, simulated decision, accept, reminders, repayment, help, no stacking), invented amounts in explanations, CSV injection, rate limiting, sign in (good and wrong PINs, the PIN limit, forged and expired sessions, sign out, 401 on every protected route, the outbox keeping records until the trader signs in again), the daily demo refresh and the hourly sample trading day (idempotent per hour, nothing after the current time or after closing, stock never below zero, records people made left alone). Real CAIMEx replies recorded by the live check (`tests/fixtures/caimex/`) are replayed offline through the same validation, including two real replies the guard rail must keep rejecting. The browser test starts at the landing page, signs in with one tap and drives all seven priorities plus learning, privacy, recording offline then syncing, and signing out, on a desktop and on a phone; it passes with no key (as in CI) and with a live CAIMEx key. GitHub Actions runs everything on every push.

## For judges: try it in three minutes

(For the team: the expo script with answers to the hardest judge questions is in [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md), and a plain-words tour for Phillimon and Vimbai is in [docs/TEAM_GUIDE.md](docs/TEAM_GUIDE.md).)

Open https://ecostock-9hbu.onrender.com (if it asks for a team access code, use the link we sent you, which ends in `?code=`). On the landing page press **Open the demo shop**, then **Sign in**: the demo number **0771 234 567** and PIN **2468** are already filled in. Use the blue sidebar (on a phone, the bottom bar; Profit, Partner view, Learn and My data are under **More**). Extra detail sits behind blue links such as **More details** and **Why?**. The whole story, from a sale to a bank-paid stock order, takes about three minutes:

1. **Record**: tap the example "Ndatengesa mafuta mashanu, bread gumi neEcoCash", check the lines (note "Safety check: EcoStock"), **Confirm and save**. Try "Ndatenga shuga 20 pa $2.25 each kubva kuMutapa, transport $4" too, or **Scan a receipt** under **Other ways to record**. (Voice notes need a CAIMEx tier with speech to text; see How CAIMEx is used.)
2. **Dashboard**: today's sales and profit move, and the payment split shows EcoCash.
3. **Stock**: open **Why?** on cooking oil to see every number behind the advice.
4. **Suppliers**: compare the three cards (cheapest is not always best value; open **Details** on a card), and under **More details** try a $100 **purchasing budget**. Then press **Need help paying?** on the **Best value** card: Financing opens with that order total and a third of it as your own money.
5. **Financing**, in three steps: (1) the profile score and its verified share (open **What the score is made of** to see each part marked **Verified** or **Self-reported**); (2) tick consent, choose Shona, **Check affordability**; (3) the advice, weekly instalment, total to repay and true cost per month, with **Repayment dates and checks** one click away. Standard wording appears at once and the CAIMEx Shona wording replaces it when ready. Confirm you have read the costs, send, and accept the simulated offer.
6. **Stock loans, not cash loans**: press **Send my order to the supplier, paid by the bank**, then **Order with my stock loan** on the same Best value card. The order shows "Paid to supplier by Demo Partner Bank (simulated)" with the bank's share and yours. **Mark received** when it arrives, and record a repayment on the tracker.
7. **Partner view**: what the bank receives with consent (profile, application, consent history, repayment status) and the value to Econet for this one sample shop. Withdraw consent on **My data** and the Partner view empties.
8. **Profit** (under More): switch to the last 4 weeks to see margins, costs and a savings suggestion. On Financing, try "other debts" of $80 a week to see EcoStock advise a smaller loan.

## API

Every route except `/api/health` and `/api/auth/*` needs the sign-in session and answers 401 `{ signInRequired: true }` without it.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Database type, CAIMEx status (including `voiceAvailable`), prompt version. Open without signing in |
| POST | `/api/auth/login` | `{ phone, pin }`: sign in to the demo shop and set the 12-hour session cookie. 401 for a wrong PIN, 429 after ten wrong PINs from one device |
| POST | `/api/auth/logout` | Sign out (clears the cookie) |
| GET | `/api/auth/me` | `{ signedIn: true, account }` or `{ signedIn: false }` |
| GET | `/api/dashboard` | Dashboard figures, predictions, alerts, recent activity, loan reminders |
| POST | `/api/records/parse` | `{ text }` to draft records (nothing saved) |
| POST | `/api/voice/transcribe` | `{ audioBase64, mimeType }` to transcribe and draft |
| POST | `/api/purchases/scan` | `{ imageDataUrl }` to read a receipt into purchases |
| POST | `/api/records/confirm` | `{ batchId, rawText, source, entries }` to save records and update stock (idempotent) |
| GET | `/api/records` | The day book |
| POST | `/api/stock/count` | Correct the shelf count |
| GET | `/api/forecast` | Stock prediction for every product |
| GET | `/api/suppliers`, `/api/suppliers/recommended` | Suppliers with reliability; recommended order priced at each |
| POST | `/api/suppliers/compare`, `/api/restock/plan` | Price any basket; plan within a budget |
| GET / POST | `/api/orders`, `/api/orders/:id/receive` | Orders with delivery tracking and how each was paid; receive with quantities and rating. `POST /api/orders` with `financingId` pays with an accepted stock loan: at most the approved amount plus own contribution, one order per loan |
| GET | `/api/performance?days=7\|28` | Business performance |
| GET | `/api/health-profile` | Business Health Profile, each part labelled verified or self-reported |
| POST | `/api/financing/assess`, `/:id/submit`, `/:id/accept`, `/:id/withdraw`, `/:id/repay`, `/:id/help` | Simulated financing journey |
| POST | `/api/financing/:id/explain` | CAIMEx wording for an assessment (`{ language? }`), replacing the standard wording |
| GET | `/api/financing/active` | Active simulated loan with reminders, the order limit and the order it paid for |
| GET | `/api/partner-view` | What the partner bank receives with consent, and the value to Econet (one sample shop, simulated) |
| GET / POST | `/api/consents` | Consent state and history |
| GET | `/api/export?format=csv` | Download all records |
| GET / POST | `/api/learn`, `/api/learn/explain` | Lessons and word explanations |
| POST | `/api/demo/reset` | Restore the sample shop. Needs the `x-reset-code` header when `DEMO_RESET_CODE` is set |
| POST | `/access` | The team access code form (only when `DEMO_ACCESS_CODE` is set). Every other route then needs its cookie, except `GET /api/health` |

## Roadmap

1. A partner bank pilot: the bank underwrites, EcoStock supplies the evidence and repayments go through EcoCash merchant payments.
2. Real EcoCash transaction history through an Econet API, with the trader's consent.
3. Group purchasing: nearby traders combine orders for bulk prices and shared delivery.
4. Several branches under one owner.
5. USSD and WhatsApp access for basic phones.
6. Other sectors: market vendors, hardware, salons, and farmers selling to wholesalers.

## Team and credits

**Tonkar Innovators**: Phillimon Magwature (team leader, data analyst and AI developer, who shaped the product improvements), Vimbainashe Mandaza (data analyst, who came up with the EcoStock idea) and Peter Tinashe Mundowa (data scientist). Entered through Tonkar Academy of Traders (Private) Limited.

As the hackathon code of conduct asks, we credit the tools we relied on:

- **CAIMEx** (Econet) powers the in-app AI features.
- **Claude Code** (Anthropic) was used as a coding assistant to help write and test this codebase, directed and reviewed by the team.
- Open-source libraries: React, Vite, Express, Drizzle ORM, PGlite, zod, Vitest, Supertest, Playwright.

Licensed under the MIT licence.
