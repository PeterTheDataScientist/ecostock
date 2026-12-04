"""
Browser smoke test: drives the built app like a trader would, through the
seven hackathon priorities plus the extras (offline records, learning, privacy),
and saves a screenshot of each screen to ./screenshots.

Usage (with the app running, e.g. `npm run build && npm start`):
    pip install playwright && python -m playwright install chromium
    python scripts/e2e_smoke.py http://localhost:3001

If the server has DEMO_ACCESS_CODE or DEMO_RESET_CODE set (the public demo), set
the same variables for this script, so it can open the site and answer the
"Team code" prompt of Reset demo data:
    DEMO_ACCESS_CODE=... DEMO_RESET_CODE=... python scripts/e2e_smoke.py https://ecostock-9hbu.onrender.com
"""
import os
import re
import sys

from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3001"
RESET_CODE = os.environ.get("DEMO_RESET_CODE", "")
ACCESS_CODE = os.environ.get("DEMO_ACCESS_CODE", "")
OUT = "screenshots"
os.makedirs(OUT, exist_ok=True)
# Steps that wait on CAIMEx when a key is set. A live reply takes 2 to 15 seconds, and the
# client may retry after its 15 second timeout, so allow a minute instead of the 5 second default.
AI_WAIT_MS = 60000

with sync_playwright() as p:
    browser = p.chromium.launch()
    context = browser.new_context(viewport={"width": 1440, "height": 900})
    page = context.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    # Accept the reset confirmation; answer the team code prompt when the server asks for one.
    page.on("dialog", lambda d: d.accept(RESET_CODE) if d.type == "prompt" else d.accept())

    if ACCESS_CODE:
        # The whole site is behind the team access code: a wrong code is refused without a hint, the right one opens it.
        page.goto(f"{BASE}/#/dashboard")
        expect(page.get_by_role("heading", name="Enter team access code")).to_be_visible()
        page.get_by_label("Team access code").fill("not-the-team-code")
        page.get_by_role("button", name="Open EcoStock").click()
        expect(page.get_by_text("That code did not work. Please check it with the EcoStock team.")).to_be_visible()
        page.get_by_label("Team access code").fill(ACCESS_CODE)
        page.get_by_role("button", name="Open EcoStock").click()
        expect(page.get_by_text("Sales today")).to_be_visible()
        # The code screen answers 401 on purpose; those two responses are not app errors.
        errors.clear()

    # Start from the sample shop every run.
    page.goto(f"{BASE}/#/dashboard")
    # Wait for the reset to finish: on the live site it takes a few seconds, and the app
    # re-renders when it completes, which would wipe anything typed in the meantime.
    with page.expect_response(lambda r: "/api/demo/reset" in r.url, timeout=60000):
        page.get_by_role("button", name="Reset demo data").first.click()

    # 1. Dashboard
    page.goto(f"{BASE}/#/dashboard")
    expect(page.get_by_text("Sales today")).to_be_visible()
    expect(page.get_by_text("Profit this week")).to_be_visible()
    expect(page.get_by_text("Items to order")).to_be_visible()
    expect(page.get_by_text("Loan balance")).to_be_visible()
    expect(page.get_by_text("Order soon")).to_be_visible()
    page.screenshot(path=f"{OUT}/1-dashboard.png", full_page=True)

    # 2 + 3. Record the whole business in Shona and English, confirm, stock updates
    page.get_by_role("link", name="Record", exact=True).click()
    page.get_by_label("What happened in the shop?").fill(
        "Ndatengesa mafuta mashanu, bread gumi neEcoCash, transport $4, chingwa zviviri zvakaora"
    )
    page.get_by_role("button", name="Read my records").click()
    expect(page.get_by_text("Check before saving")).to_be_visible(timeout=AI_WAIT_MS)
    expect(page.get_by_text(re.compile(r"^Safety check: (EcoStock|CAIMEx moderation)$"))).to_be_visible()
    expect(page.get_by_label("Quantity of Cooking oil 2L")).to_have_value("5")
    expect(page.get_by_label("Quantity of Bread loaf").first).to_have_value("10")
    page.screenshot(path=f"{OUT}/2-record-draft.png", full_page=True)
    page.get_by_role("button", name="Confirm and save").click()
    expect(page.get_by_text("Recorded 2 sales, 1 expense, 1 stock change.")).to_be_visible()
    page.screenshot(path=f"{OUT}/3-recorded.png", full_page=True)

    # Add a purchase by hand (under "Other ways to record")
    page.get_by_text("Other ways to record").click()
    page.get_by_role("tab", name="Add by hand").click()
    page.get_by_label("Type").select_option("purchase")
    page.get_by_label("Product").select_option(label="Sugar 2kg")
    page.get_by_label("Quantity", exact=True).fill("10")
    page.get_by_role("button", name="Add line").click()
    page.get_by_role("button", name="Confirm and save").click()
    expect(page.get_by_text("Recorded 1 purchase.")).to_be_visible()

    # 4. Stock prediction with the reasons
    page.get_by_role("link", name="Stock", exact=True).click()
    expect(page.get_by_text("Stock and predictions")).to_be_visible()
    expect(page.get_by_text("Order now").first).to_be_visible()
    page.locator("summary", has_text="Why?").first.click()
    expect(page.get_by_text("Safety buffer for busy days").first).to_be_visible()
    page.screenshot(path=f"{OUT}/4-stock-prediction.png", full_page=True)

    # 5. Supplier comparison, budget, order, delivery with rating
    page.get_by_role("link", name="Suppliers").click()
    expect(page.get_by_text("Compare suppliers")).to_be_visible()
    expect(page.get_by_text("Cheapest", exact=True)).to_be_visible()
    expect(page.get_by_text("Best value", exact=True)).to_be_visible()
    page.screenshot(path=f"{OUT}/5-supplier-comparison.png", full_page=True)
    page.get_by_text("More details: purchasing budget and past orders").click()
    page.get_by_role("button", name="Plan my buying").click()
    expect(page.get_by_text("Buy now")).to_be_visible()
    # Buy the first item (bread) with her own money today; the rest waits for the stock loan below.
    page.get_by_text("Change quantities").click()
    boxes = page.locator("input[aria-label^='Quantity of ']").all()
    assert len(boxes) >= 2, "the sample shop should need at least two products restocked"
    for box in boxes[1:-1]:
        box.fill("0")
    with page.expect_response(lambda r: "/api/suppliers/compare" in r.url):
        boxes[-1].fill("0")
    page.locator(".quote").filter(has=page.locator(".tag-best")).get_by_role("button", name="Order with my money").click()
    expect(page.get_by_text("placed with")).to_be_visible()
    page.get_by_role("button", name="Mark received").first.click()
    page.get_by_role("button", name="Save delivery").click()
    expect(page.get_by_text("received on time")).to_be_visible()

    # 7. Business performance
    page.get_by_role("link", name="Profit").click()
    expect(page.get_by_text("Business performance")).to_be_visible()
    expect(page.get_by_text("How each product is doing")).to_be_visible()
    page.get_by_role("tab", name="Last 4 weeks").click()
    expect(page.get_by_text("Savings suggestion")).to_be_visible()
    page.screenshot(path=f"{OUT}/6-performance.png", full_page=True)

    # 6. Responsible financing for the rest of the restock order: "Need help paying?" fills in the order total
    page.get_by_role("link", name="Suppliers").click()
    expect(page.get_by_text("Compare suppliers")).to_be_visible()
    page.locator(".quote").filter(has=page.locator(".tag-value")).get_by_role("button", name="Need help paying?").click()
    expect(page.get_by_text("SIMULATION", exact=True)).to_be_visible()
    expect(page.get_by_text("1. Your Business Health Profile")).to_be_visible()
    expect(page.get_by_text("of the score rests on verified data")).to_be_visible()
    page.get_by_text("What the score is made of").click()
    expect(page.get_by_text("Verified", exact=True).first).to_be_visible()
    expect(page.get_by_text("Self-reported", exact=True).first).to_be_visible()
    page.get_by_role("button", name="Check affordability").click()
    expect(page.get_by_text("Consent needed")).to_be_visible()
    page.get_by_label("I agree to share my Business Health Profile").check()
    page.get_by_label("Shona").check()
    page.get_by_role("button", name="Check affordability").click()
    expect(page.get_by_text("Affordable: you can apply")).to_be_visible(timeout=AI_WAIT_MS)
    expect(page.get_by_text("Weekly instalment", exact=True)).to_be_visible()
    expect(page.get_by_text("True cost per month", exact=True)).to_be_visible()
    page.screenshot(path=f"{OUT}/7-financing-check.png", full_page=True)
    page.get_by_text("Repayment dates and checks").click()
    expect(page.get_by_role("heading", name="Repayment dates")).to_be_visible()
    page.get_by_label("I have read the total cost and the repayment dates").check()
    page.get_by_role("button", name="Send to Demo Partner Bank").click()
    expect(page.get_by_text("Approved (simulated)")).to_be_visible()
    page.get_by_role("button", name="Accept this offer").click()
    expect(page.get_by_text("Your stock loan (simulated)")).to_be_visible()
    page.get_by_role("button", name="Record a repayment (simulation)").click()
    expect(page.get_by_text("Paid", exact=True).first).to_be_visible()

    # Stock loans, not cash loans: the bank pays the supplier for the restock order
    page.get_by_role("button", name="Send my order to the supplier, paid by the bank").click()
    expect(page.get_by_text("Paying with your stock loan (simulated).")).to_be_visible()
    page.locator(".quote").filter(has=page.locator(".tag-value")).get_by_role("button", name="Order with my stock loan").click()
    expect(page.get_by_role("status").filter(has_text="Paid to supplier by Demo Partner Bank (simulated)")).to_be_visible()
    expect(page.locator(".paid-bank").first).to_have_text("Paid to supplier by Demo Partner Bank (simulated)")
    page.screenshot(path=f"{OUT}/8-financed-order.png", full_page=True)
    page.get_by_role("button", name="Mark received").first.click()
    page.get_by_role("button", name="Save delivery").click()
    expect(page.get_by_role("button", name="Mark received")).to_have_count(0)
    page.get_by_role("link", name="Financing").click()
    expect(page.get_by_text("Stock bought with this loan")).to_be_visible()
    expect(page.get_by_text("Paid to supplier by Demo Partner Bank (simulated): the bank paid")).to_be_visible()
    page.screenshot(path=f"{OUT}/8-financing-tracker.png", full_page=True)

    # Partner view: what the bank receives with consent, and the value to Econet
    page.get_by_role("link", name="Partner view").click()
    expect(page.get_by_text("SIMULATION", exact=True)).to_be_visible()
    expect(page.get_by_text("What the bank receives")).to_be_visible()
    expect(page.get_by_text("Value to Econet (one sample shop)")).to_be_visible()
    expect(page.get_by_text("EcoCash share of takings")).to_be_visible()
    expect(page.get_by_text("Offer accepted by the trader")).to_be_visible()
    expect(page.get_by_text("1 of 1")).to_be_visible()
    expect(page.get_by_text("of the score rests on verified data")).to_be_visible()
    expect(page.get_by_text("Paid to supplier by Demo Partner Bank (simulated).")).to_be_visible()
    page.screenshot(path=f"{OUT}/8-partner-view.png", full_page=True)

    # Learn
    page.get_by_role("link", name="Learn").click()
    expect(page.get_by_text("Know your profit on each item")).to_be_visible()
    page.get_by_label("Word or phrase").fill("margin")
    page.get_by_role("button", name="Explain").click()
    expect(page.locator(".explain")).to_be_visible(timeout=AI_WAIT_MS)
    page.screenshot(path=f"{OUT}/9-learn.png", full_page=True)

    # Privacy and data download
    page.get_by_role("link", name="My data").click()
    expect(page.get_by_role("heading", name="Your consent")).to_be_visible()
    expect(page.get_by_role("link", name="Day book (CSV, opens in Excel)")).to_be_visible()
    page.screenshot(path=f"{OUT}/10-my-data.png", full_page=True)

    # Offline: record with no connection, it waits on the phone, then syncs
    page.get_by_role("link", name="Record", exact=True).click()
    expect(page.get_by_role("heading", name="Record your business")).to_be_visible()
    context.set_offline(True)
    page.get_by_label("What happened in the shop?").fill("sold 2 salt")
    page.get_by_role("button", name="Read my records").click()
    expect(page.get_by_text("On-phone reader (offline)")).to_be_visible()
    page.get_by_role("button", name="Confirm and save").click()
    expect(page.get_by_text("Saved on this phone.")).to_be_visible()
    expect(page.get_by_text("1 record waiting to send.")).to_be_visible()
    page.screenshot(path=f"{OUT}/11-offline.png", full_page=True)
    context.set_offline(False)
    page.evaluate("window.dispatchEvent(new Event('online'))")
    expect(page.get_by_text("Sent 1 saved record")).to_be_visible(timeout=15000)
    # The offline network errors above are expected; ignore them.
    errors = [e for e in errors if "Failed to fetch" not in e and "ERR_INTERNET_DISCONNECTED" not in e]

    # Mobile view of the dashboard and record screen
    mobile = browser.new_page(viewport={"width": 390, "height": 844})
    if ACCESS_CODE:
        # A new browser has no cookie yet: the shared team link opens it.
        mobile.goto(f"{BASE}/?code={ACCESS_CODE}")
        expect(mobile.get_by_text("Sales today")).to_be_visible()
    mobile.goto(f"{BASE}/#/dashboard")
    expect(mobile.get_by_text("Sales today")).to_be_visible()
    mobile.screenshot(path=f"{OUT}/12-mobile-dashboard.png", full_page=True)
    mobile.goto(f"{BASE}/#/record")
    expect(mobile.get_by_role("heading", name="Record your business")).to_be_visible()
    mobile.screenshot(path=f"{OUT}/13-mobile-record.png")
    # Phones: five screens in the bottom bar, the rest in the More sheet
    for name in ["Dashboard", "Record", "Stock", "Suppliers", "Financing"]:
        expect(mobile.get_by_role("link", name=name, exact=True)).to_be_visible()
    expect(mobile.get_by_role("link", name="Partner view")).to_have_count(0)
    mobile.get_by_role("button", name="More").click()
    mobile.screenshot(path=f"{OUT}/14-mobile-more.png")
    mobile.get_by_role("link", name="Partner view").click()
    expect(mobile.get_by_text("What the bank receives")).to_be_visible()
    expect(mobile.get_by_role("link", name="Partner view")).to_have_count(0)
    # Old links still land on the right screen
    mobile.goto(f"{BASE}/#/restock")
    expect(mobile.get_by_role("heading", name="Suppliers")).to_be_visible()
    mobile.goto(f"{BASE}/#/sell")
    expect(mobile.get_by_role("heading", name="Record your business")).to_be_visible()

    browser.close()
    if errors:
        print("Console errors:", errors)
        sys.exit(1)
    print("E2E smoke passed: all seven priorities plus the financed order, the Partner view, offline, learning and privacy exercised")
