# EcoStock expo demo script

The three-minute story of Mai Tendai, for the Econet E-Novate Hackathon 2026 expo. Live site: **https://ecostock-9hbu.onrender.com**

**About the "Proves" lines.** We could not find the official 2026 judging rubric when this was written. The headings used here follow the questions on the Devpost form and the 2025 E-Novate page ("Problem Understanding", use of Econet tools): Problem understanding, Use of CAIMEx, Econet ecosystem fit, Working product, Responsible design, and Business model. If the official rubric uses other words, swap them in before the expo; the moments stay the same.

## Before every demo (two minutes)

1. Open the site on the demo laptop **and** on a phone at least two minutes early, using the **team link** (it ends in `?code=...`). While `DEMO_ACCESS_CODE` is set, the site asks for the team access code; the link fills it in and the device then stays signed in for 30 days. Give judges the same link (or a QR code of it). Outside 06:00 to 21:00 Harare time the free server sleeps, and the first visit can take up to a minute to wake it.
2. The link opens the landing page. Press **Open the demo shop**, then **Sign in**: the demo number **0771 234 567** and PIN **2468** are filled in, so it is one tap. A device stays signed in for 12 hours; after that, or after a server restart, it asks again, still one tap. Records saved on the phone in the meantime wait in its outbox and send after signing in.
3. Press **Reset demo data** (bottom of any page), confirm, and type the **team code** when asked. Visitors cannot reset the shop without it. The code is never written in the repository; ask Peter.
4. Check the badge at the top right says **CAIMEx connected**. If it says "CAIMEx not connected", the demo still works on the offline reader; use the fallback lines below.
5. Leave the laptop on the **Dashboard**. If a judge wants to start from the beginning, the landing page is at the bare address, and **Sign out** is at the bottom of the sidebar (on a phone, under **More**).

Dollar amounts change a little from day to day, because the sample shop is rebuilt every night, and through the day, because sample customers are added every hour from 06:30 to 20:00 Harare time. Read the figures off the screen; never quote them from memory.

## The three-minute version

### 0:00 to 0:20 Meet Mai Tendai (Dashboard)

- **Click:** nothing. The Dashboard is already open.
- **Say:** "This is Mai Tendai. She runs a tuckshop in Chinhoyi, selling about $700 a week in cash and EcoCash, with her books in a notebook. She runs out of stock without warning, cannot see her profit, and no bank will lend to her without records. EcoStock fixes all three."
- **Proves:** Problem understanding.

### 0:20 to 0:50 She records her day in Shona (Record)

- **Click:** **Record** in the blue sidebar (on a phone, the bottom bar), then the example chip **"Ndatengesa mafuta mashanu, bread gumi neEcoCash"**. It reads straight away.
- **Point at:** the lines it drafted (5 cooking oil sold for cash, 10 bread sold by EcoCash, with stock before and after), the badge **Read by CAIMEx**, and the line **Safety check: EcoStock**.
- **Click:** **Confirm and save**.
- **Say:** "She types or speaks the way she talks, Shona and English mixed. CAIMEx turns it into sales, with the payment method, and nothing is saved until she checks every line. We tested this on 15 real messages against the live CAIMEx: all 15 were read correctly in every one of four runs, and an injection attempt added nothing."
- **If CAIMEx is slow (more than about 5 seconds):** "If the network or CAIMEx is slow, the offline reader takes over, here it is." Point at the **Offline reader** badge and the same lines. The reader is the one the phone uses offline, so she is never stuck.
- **Proves:** Use of CAIMEx, Working product.

### 0:50 to 1:15 What to order and from whom (Stock, Suppliers)

- **Click:** **Stock**. On **Cooking oil 2L**, open **Why?**
- **Say:** "Cooking oil runs out within a couple of days, and EcoStock shows why: normal sales, the weekend rush, delivery time and a safety buffer."
- **Click:** **Suppliers**. Point at the three supplier cards: total, delivery days, stars and the badges.
- **Say:** "Three wholesalers priced for her order, delivery included. Cheapest is not best value: Hunyani was late and short before, Mutapa is always on time and delivers next day, and Zambezi is not verified."
- Read the names off the **Cheapest** and **Best value** tags; they come from the day's prices.
- **Proves:** Working product, Problem understanding.

### 1:15 to 2:05 A stock loan she can afford (Financing)

- **Click:** **Need help paying?** on the **Best value** card. Financing opens with that order total, and a third of it as her own money.
- **Point at:** step 1, the Business Health Profile score and the line saying how much of it rests on verified data. Open **What the score is made of** to show each part labelled **Verified** or **Self-reported**.
- **Say:** "Her records become a Business Health Profile. It is honest about its evidence: typed records are self-reported, EcoCash receipts and supplier-confirmed deliveries are verified, and it tells the bank to weigh verified data more."
- **Click:** in step 2, tick **I agree to share my Business Health Profile...**, choose **Shona**, press **Check affordability**.
- **Point at:** step 3: **Affordable: you can apply**, then the four numbers (borrowing, weekly instalment, total to repay, **true cost per month**, about 7%). Open **Repayment dates and checks** to show every dated repayment and that the instalment stays under 35% of her spare cash. The Shona explanation from CAIMEx replaces the standard wording a few seconds later; keep talking, there is no need to wait.
- **Say:** "Before anything is sent she sees the true cost, not just '5%', every repayment date, and whether it fits her week. If it does not, EcoStock says borrow less, save first, or do not borrow."
- **Click:** tick **I have read the total cost and the repayment dates...**, press **Send to Demo Partner Bank (fictional, simulated)**, then **Accept this offer**.
- **Say:** "EcoStock never lends. The bank decides; here it is simulated, as the SIMULATION banner says. Under the Reserve Bank's 2026 Monetary Policy Statement, paragraph 255(iii), a registered bank must underwrite these loans."
- **Proves:** Responsible design.

### 2:05 to 2:30 Stock loans, not cash loans (Financing, Suppliers)

- **Click:** **Send my order to the supplier, paid by the bank**. Suppliers opens with the loan ready. Press **Order with my stock loan** on the same **Best value** card.
- **Point at:** the green note: **Paid to supplier by Demo Partner Bank (simulated)**, with the bank's share and hers.
- **Say:** "This is the heart of Vimbai's idea. The loan never becomes cash in her hand. The bank pays the supplier directly for this one order, capped at the approved amount plus her own money. The stock arrives, she sells it, and repays weekly through EcoCash. No automatic deductions."
- **Proves:** Econet ecosystem fit, Responsible design.

### 2:30 to 2:50 What the bank and Econet see (Partner view)

- **Click:** **Partner view** (in the sidebar under More; on a phone, **More** then **Partner view**).
- **Point at:** the SIMULATION banner, the profile and its verified share, the application, the consent history, then the **Value to Econet (one sample shop)** panel.
- **Say:** "This is what the bank receives, only because she agreed; withdraw consent on My data and it empties. For Econet: about 60% of her takings already arrive by EcoCash, and every supplier payment and repayment is another EcoCash transaction. One sample shop; we invent no others."
- **Proves:** Econet ecosystem fit, Business model.

### 2:50 to 3:00 Close

- **Say:** "Smart stock, smarter finance, stronger businesses. EcoStock: records in her own words, stock she never runs out of, and stock loans a bank can trust. Thank you."

## The 30-second version

Use this when a judge has half a minute, or as the opening of a longer talk.

> "Mai Tendai keeps her tuckshop's books in her head. With EcoStock she says what she sold, in Shona or English, and CAIMEx turns it into records. EcoStock tells her what will run out, which supplier is best value, and whether a stock loan fits her week. If it does, the partner bank pays the supplier directly: stock, never cash. The bank sees a profile that says which parts are verified, and only with her consent."

If there is a screen: **Record** (tap the first example chip), then **Partner view**.

## Hard questions, and our answers

### 1. Does EcoStock need a lending licence? What about RBZ 2026 MPS paragraph 255(iii)?

EcoStock never lends and never holds money. Under the Reserve Bank of Zimbabwe's 2026 Monetary Policy Statement, paragraph 255(iii), nano loans offered through mobile money must be underwritten by a registered bank. That is exactly our model: EcoStock prepares the evidence (the records, the Business Health Profile, the affordability check) and the trader's application, with her consent. A registered partner bank decides, pays the supplier directly and collects fixed weekly repayments through an authorised channel such as an EcoCash merchant payment. In this demo the bank is fictional and every decision is simulated, which every financing screen says.

### 2. Can a trader game the score by typing fake sales?

It is hard, and the bank can see how much to trust it.
- Every part of the profile is labelled **verified** (EcoCash receipts, supplier-confirmed deliveries) or **self-reported** (typed records), and the profile shows the verified share. The disclaimer tells the bank to weigh verified data more.
- Records must add up. Stock can never go below zero, so inventing sales means inventing stock purchases too, which cost money in the books and lower profit.
- The loan pays the supplier, not the trader, for one order capped at the approved amount plus her own money, so there is no cash to divert.
- Affordability is checked against cash left after costs and existing debts, and the profile never approves anyone by itself; a bank decides.

### 3. What about data protection and consent?

Nothing is shared without the trader's consent, and every consent change is kept with its date, so she and the bank can see exactly what was agreed. Sharing the profile and sharing EcoCash history are separate choices. She can withdraw consent on My data at any time, and the Partner view then shows nothing. She can download everything EcoStock holds about her shop in one tap. The bank gets a summary profile, not every sale. The CAIMEx key stays on the server and never reaches the browser. A real launch would follow Zimbabwe's Cyber and Data Protection Act.

### 4. Why not just use EcoCash data?

Because a tuckshop's EcoCash history is only part of the picture. In the sample shop about 40% of takings are cash, which EcoCash never sees. EcoCash shows money coming in, but not stock, costs, margin or debts, and some receipts are personal transfers, not sales. EcoStock records the whole business, works for cash-only traders, and adds EcoCash history as verified supporting evidence when the trader agrees.

### 5. What are the CAIMEx free-tier limits, and how do you handle them?

We tested every feature against the live CAIMEx on 4 December 2026. Chat (reading records, explaining in Shona) and vision (receipt photos) work on the free tier. Moderation and speech to text answer 403 ("not available on the free tier"). So EcoStock runs its own safety check before every CAIMEx call, pauses moderation for an hour after a refusal instead of asking every time, hides the Speak button when voice is not on the plan, and keeps typing as the main way to record. Every AI feature has a deterministic fallback, and the screen always says which one produced the result. With credits, voice and moderation switch on without a code change.

### 6. How does it make money?

*Proposed model, to agree as a team before the expo.* The app stays free for traders. Revenue would come from:
- **Partner banks:** a fee per funded stock loan, for the evidence, the affordability check and lower losses, since the loan pays a supplier directly.
- **Suppliers:** a small fee per order routed to a verified wholesaler.
- **Econet:** a share of the extra EcoCash merchant payments (supplier payments and weekly repayments), plus a pipeline of better-documented SMEs.

### 7. What happens offline?

The app installs to the phone's home screen and opens with no connection. Records are read on the phone by the same rule-based reader the server uses, saved in an outbox, and sent when the connection returns. Each batch has its own id, so a retry can never record a sale twice. Financing and the CAIMEx features need a connection, and the screen says so.

### 8. How is this different from Wasoko, MarketForce and EcoCash Plus?

- **Wasoko** is a distributor: it sells stock to shops and gives inventory credit for buying from Wasoko, financed from its own balance sheet. EcoStock is neutral: it compares several suppliers, never lends, and a registered bank underwrites.
- **MarketForce** ran RejaReja, a B2B marketplace with buy-now-pay-later stock financing, and wound it down in 2024; earlier reporting described repayment difficulties among its shopkeepers. The lesson we took: lending on thin data from your own balance sheet is risky. EcoStock checks affordability first, labels its evidence, and leaves the lending to a bank.
- **EcoCash Plus**, launched in July 2025, is an EcoCash wallet for SMEs that lets them order stock from big companies and builds a financial trail for future credit. EcoStock is complementary: it records the whole business, including cash sales and costs, predicts what to order, and turns all of that into the evidence a bank needs. Stock-loan payments and repayments would flow through EcoCash, so EcoStock brings more traffic to EcoCash Plus, not less.

### 9. How does sign in work? Why is the PIN on the screen?

The demo has one account, the sample trader's: number **0771 234 567**, PIN **2468**. They are filled in and printed on the sign-in screen on purpose, because it is a sample shop and judges should never be locked out. The sign in itself is real: the server keeps only a scrypt hash of the PIN, a good sign in gives a signed session cookie that lasts 12 hours, wrong PINs from one device are slowed down, and every part of the API refuses a visitor who has not signed in. The team access code screen you may have seen is a separate, temporary gate for the whole demo until we submit. In production each trader would sign in with her own phone number and a one-time SMS code (never an EcoCash PIN), and each shop sees only its own data. The partner bank sees only the Business Health Profile the trader consented to share (and, for a loan it made, that application and its repayments, as the Partner view shows), and she can withdraw that consent on My data.

## Sources for the competitor answers

- MarketForce winding down its B2B arm: [TechCrunch, 19 April 2024](https://techcrunch.com/2024/04/19/marketforce-winds-down-its-b2b-e-commerce-arm/)
- MarketForce stock financing: [TechCrunch, 21 February 2022](https://techcrunch.com/2022/02/21/marketforce-raises-40-million-series-a-introduces-bnpl-merchant-stock-financing/)
- Wasoko and B2B inventory credit: [All Business Africa market report](https://allbusiness.africa/insights/b2b-marketplace-embedded-finance-africa-2026)
- EcoCash Plus launch: [Business Times](https://businesstimes.co.zw/ecocash-launches-smes-informal-sector-wallet/)

Check these again the week of the expo; companies change quickly.
