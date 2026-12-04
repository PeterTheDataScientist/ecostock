"""
Browser smoke test: drives the built app like a trader would, through all six
MVP features, and saves a screenshot of each screen to ./screenshots.

Usage (with the app running, e.g. `npm run build && npm start`):
    pip install playwright && python -m playwright install chromium
    python scripts/e2e_smoke.py http://localhost:3001
"""
import os
import sys

from playwright.sync_api import expect, sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:3001"
OUT = "screenshots"
os.makedirs(OUT, exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch()
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))

    # 1. Dashboard
    page.goto(f"{BASE}/#/dashboard")
    expect(page.get_by_text("Sales today")).to_be_visible()
    expect(page.get_by_text("Running low")).to_be_visible()
    page.screenshot(path=f"{OUT}/1-dashboard.png", full_page=True)

    # 2 + 3. Record a sale in Shona/English, confirm, stock goes down
    page.get_by_role("link", name="Record sale").click()
    page.get_by_label("What did you sell?").fill("Ndatengesa mafuta mashanu, bread gumi")
    page.get_by_role("button", name="Read my sale").click()
    expect(page.get_by_text("Check and confirm")).to_be_visible()
    expect(page.get_by_label("Quantity of Cooking oil 2L")).to_have_value("5")
    expect(page.get_by_label("Quantity of Bread loaf")).to_have_value("10")
    page.screenshot(path=f"{OUT}/2-record-sale-draft.png", full_page=True)
    page.get_by_role("button", name="Confirm sale").click()
    expect(page.get_by_text("Recorded: 5 x Cooking oil 2L, 10 x Bread loaf. Stock updated.")).to_be_visible()
    page.screenshot(path=f"{OUT}/3-sale-recorded.png", full_page=True)

    # 4. Stock prediction
    page.get_by_role("link", name="Stock", exact=True).click()
    expect(page.get_by_text("Stock and predictions")).to_be_visible()
    expect(page.get_by_text("Order now").first).to_be_visible()
    page.screenshot(path=f"{OUT}/4-stock-prediction.png", full_page=True)

    # 5. Supplier comparison, order, delivery
    page.get_by_role("link", name="Restock").click()
    expect(page.get_by_text("Compare suppliers")).to_be_visible()
    expect(page.get_by_text("Best price")).to_be_visible()
    page.screenshot(path=f"{OUT}/5-supplier-comparison.png", full_page=True)
    page.locator(".quote-best").get_by_role("button", name="Order here").click()
    expect(page.get_by_text("placed with")).to_be_visible()
    page.get_by_role("button", name="Mark delivered").first.click()
    expect(page.get_by_text("delivered. Stock updated.")).to_be_visible()

    # 6. Simulated financing, from the dashboard demo numbers ($100 own + $200 requested)
    page.get_by_role("link", name="Stock financing").click()
    expect(page.get_by_text("SIMULATION", exact=True)).to_be_visible()
    page.get_by_label("Stock order total (US$)").fill("300")
    page.get_by_label("I will pay myself (US$)").fill("100")
    expect(page.get_by_text("Requesting from partner bank:")).to_contain_text("$200.00")
    page.get_by_role("button", name="Check eligibility").click()
    expect(page.get_by_text("Consent needed")).to_be_visible()
    page.get_by_label("I agree to let the partner bank see my EcoCash receipt history for this check only.").check()
    page.get_by_label("Shona").check()
    page.get_by_role("button", name="Check eligibility").click()
    expect(page.get_by_text("Approved (simulated)")).to_be_visible()
    page.screenshot(path=f"{OUT}/6-financing.png", full_page=True)

    # Mobile view of the dashboard
    mobile = browser.new_page(viewport={"width": 390, "height": 844})
    mobile.goto(f"{BASE}/#/dashboard")
    expect(mobile.get_by_text("Sales today")).to_be_visible()
    mobile.screenshot(path=f"{OUT}/7-mobile-dashboard.png", full_page=True)

    browser.close()
    if errors:
        print("Console errors:", errors)
        sys.exit(1)
    print("E2E smoke passed: all six features exercised")
