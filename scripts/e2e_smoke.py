"""
Browser smoke test: drives the built app like a trader would, through the
seven hackathon priorities plus the extras (offline records, learning, privacy),
and saves a screenshot of each screen to ./screenshots.

Each run starts where a visitor starts: the landing page, then sign in with the
demo account (number and PIN already filled in, one tap), then the full journey.
The journey runs twice: on a 1440x900 desktop and on a 390x844 phone.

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
# The demo account shown on the sign-in screen (shared/demoAccount.ts). Not a secret.
DEMO_PHONE = "0771 234 567"
DEMO_PIN = "2468"
# On a phone these live in the More sheet; the other five are in the bottom bar.
IN_MORE = {"Profit", "Partner view", "Learn", "My data"}

errors = []


def watch(page):
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    # Name the request behind any "Failed to load resource" error, so a failure says which call it was.
    page.on("response", lambda r: errors.append(f"HTTP {r.status} {r.request.method} {r.url}") if r.status >= 400 and "/api/" in r.url else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    # Accept the reset confirmation; answer the team code prompt when the server asks for one.
    page.on("dialog", lambda d: d.accept(RESET_CODE) if d.type == "prompt" else d.accept())


def is_phone(page):
    return page.viewport_size["width"] < 768


def shot(page, name, focus=None):
    """
    A normal viewport capture (1440x900 on desktop, 390x844 on a phone), never a
    full-page one: full-page captures draw the fixed sidebar and bottom bar in
    the middle of tall pages. Pass `focus` to scroll the part worth showing to
    the top of the screen; otherwise the page is shown from the top.
    """
    if focus is None:
        page.evaluate("window.scrollTo(0, 0)")
    else:
        focus.first.evaluate("el => window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - 24))")
    page.wait_for_timeout(150)
    page.screenshot(path=f"{OUT}/{'m-' if is_phone(page) else ''}{name}.png")


def go(page, name):
    """Open a screen from the sidebar, or from the bottom bar and More sheet on a phone."""
    if is_phone(page) and name in IN_MORE:
        page.get_by_role("button", name="More").click()
    page.get_by_role("link", name=name, exact=True).click()


def open_site(page):
    """The team access code, when the server has one, then the landing page."""
    if ACCESS_CODE:
        # A wrong code is refused without a hint; the right one opens the site.
        page.goto(f"{BASE}/")
        expect(page.get_by_role("heading", name="Enter team access code")).to_be_visible()
        page.get_by_label("Team access code").fill("not-the-team-code")
        page.get_by_role("button", name="Open EcoStock").click()
        expect(page.get_by_text("That code did not work. Please check it with the EcoStock team.")).to_be_visible()
        page.get_by_label("Team access code").fill(ACCESS_CODE)
        page.get_by_role("button", name="Open EcoStock").click()
        # The code screen answers 401 on purpose; those responses are not app errors.
        expect(page.get_by_role("link", name="Open the demo shop")).to_be_visible()
        errors[:] = [e for e in errors if "status of 401" not in e]
    page.goto(f"{BASE}/")


def landing_and_sign_in(page):
    """The first thing a visitor sees, then one tap to sign in."""
    expect(page.get_by_role("heading", name="Smart Stock. Smarter Finance. Stronger Businesses.")).to_be_visible()
    expect(page.get_by_text("For small shops in Zimbabwe")).to_be_visible()
    for point in ["Record sales in Shona or English", "Know what to order and from whom", "Stock loans, not cash loans (simulated)"]:
        expect(page.get_by_text(point, exact=True)).to_be_visible()
    for line in ["Built on CAIMEx", "Econet E-Novate Hackathon 2026", "Team Tonkar Innovators", "Sample data", "Financing is simulated"]:
        expect(page.locator(".landing-foot").get_by_text(line, exact=True)).to_be_visible()
    preview = page.get_by_role("img", name=re.compile("The EcoStock dashboard"))
    expect(preview).to_be_visible()
    # Over a real network the image can still be downloading when it first shows, so wait for it.
    preview.evaluate("img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; })")
    assert preview.evaluate("img => img.complete && img.naturalWidth > 0"), "the dashboard preview should load"
    # Nothing sticks out sideways at this width.
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "the landing page should not scroll sideways"
    shot(page, "0-landing")
    page.get_by_role("link", name="Open the demo shop").click()

    expect(page.get_by_role("heading", name="Sign in")).to_be_visible()
    expect(page.get_by_text("Demo account", exact=True)).to_be_visible()
    expect(page.get_by_label("Phone number")).to_have_value(DEMO_PHONE)
    expect(page.get_by_label("PIN (4 digits)")).to_have_value(DEMO_PIN)
    expect(page.locator(".demo-creds")).to_contain_text(f"demo PIN {DEMO_PIN}")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "the sign-in page should not scroll sideways"
    shot(page, "0-sign-in")
    # One tap.
    page.get_by_role("button", name="Sign in").click()
    expect(page.get_by_text("Sales today")).to_be_visible()


def reset_demo(page):
    page.goto(f"{BASE}/#/dashboard")
    # Wait for the reset to finish: on the live site it takes a few seconds, and the app
    # re-renders when it completes, which would wipe anything typed in the meantime.
    with page.expect_response(lambda r: "/api/demo/reset" in r.url, timeout=60000):
        page.get_by_role("button", name="Reset demo data").first.click()
    expect(page.get_by_text("Sales today")).to_be_visible()


def journey(page):
    # Start from the sample shop every run.
    reset_demo(page)

    # 1. Dashboard
    page.goto(f"{BASE}/#/dashboard")
    expect(page.get_by_text("Sales today")).to_be_visible()
    expect(page.get_by_text("Profit this week")).to_be_visible()
    expect(page.get_by_text("Items to order")).to_be_visible()
    expect(page.get_by_text("Loan balance")).to_be_visible()
    expect(page.get_by_role("heading", name="Order soon")).to_be_visible()
    shot(page, "1-dashboard")

    # 2 + 3. Record the whole business in Shona and English, confirm, stock updates
    go(page, "Record")
    page.get_by_label("What happened in the shop?").fill(
        "Ndatengesa mafuta mashanu, bread gumi neEcoCash, transport $4, chingwa zviviri zvakaora"
    )
    page.get_by_role("button", name="Read my records").click()
    expect(page.get_by_text("Check before saving")).to_be_visible(timeout=AI_WAIT_MS)
    expect(page.get_by_text(re.compile(r"^Safety check: (EcoStock|CAIMEx moderation)$"))).to_be_visible()
    expect(page.get_by_label("Quantity of Cooking oil 2L")).to_have_value("5")
    expect(page.get_by_label("Quantity of Bread loaf").first).to_have_value("10")
    shot(page, "2-record-draft", page.locator(".card", has_text="Check before saving"))
    page.get_by_role("button", name="Confirm and save").click()
    expect(page.get_by_text("Recorded 2 sales, 1 expense, 1 stock change.")).to_be_visible()
    shot(page, "3-recorded", page.get_by_text("Recorded 2 sales, 1 expense, 1 stock change."))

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
    go(page, "Stock")
    expect(page.get_by_text("Stock and predictions")).to_be_visible()
    expect(page.get_by_text("Order now").first).to_be_visible()
    # The reasons behind the cooking oil advice, as in the demo script.
    page.locator("tr", has_text="Cooking oil 2L").locator("summary", has_text="Why?").click()
    expect(page.locator("tr", has_text="Cooking oil 2L").get_by_text("Safety buffer for busy days")).to_be_visible()
    shot(page, "4-stock-prediction", page.locator("details[open]"))

    # 5. Supplier comparison, budget, order, delivery with rating
    go(page, "Suppliers")
    expect(page.get_by_text("Compare suppliers")).to_be_visible()
    expect(page.get_by_text("Cheapest", exact=True)).to_be_visible()
    expect(page.get_by_text("Best value", exact=True)).to_be_visible()
    shot(page, "5-supplier-comparison", page.locator(".card", has_text="Compare suppliers"))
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
    go(page, "Profit")
    expect(page.get_by_text("Business performance")).to_be_visible()
    expect(page.get_by_text("How each product is doing")).to_be_visible()
    page.get_by_role("tab", name="Last 4 weeks").click()
    expect(page.get_by_text("Savings suggestion")).to_be_visible()
    shot(page, "6-performance")

    # 6. Responsible financing for the rest of the restock order: "Need help paying?" fills in the order total
    go(page, "Suppliers")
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
    shot(page, "7-financing-check", page.locator(".card", has_text="Affordable: you can apply").last)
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
    shot(page, "8-financed-order", page.locator(".card", has=page.locator(".paid-bank")).last)
    page.get_by_role("button", name="Mark received").first.click()
    page.get_by_role("button", name="Save delivery").click()
    expect(page.get_by_role("button", name="Mark received")).to_have_count(0)
    go(page, "Financing")
    expect(page.get_by_text("Stock bought with this loan")).to_be_visible()
    expect(page.get_by_text("Paid to supplier by Demo Partner Bank (simulated): the bank paid")).to_be_visible()
    shot(page, "8-financing-tracker", page.locator(".card", has_text="Your stock loan (simulated)").last)

    # Partner view: what the bank receives with consent, and the value to Econet
    go(page, "Partner view")
    expect(page.get_by_text("SIMULATION", exact=True)).to_be_visible()
    expect(page.get_by_text("What the bank receives")).to_be_visible()
    expect(page.get_by_text("Value to Econet (one sample shop)")).to_be_visible()
    expect(page.get_by_text("EcoCash share of takings")).to_be_visible()
    expect(page.get_by_text("Offer accepted by the trader")).to_be_visible()
    expect(page.get_by_text("1 of 1")).to_be_visible()
    expect(page.get_by_text("of the score rests on verified data")).to_be_visible()
    expect(page.get_by_text("Paid to supplier by Demo Partner Bank (simulated).")).to_be_visible()
    shot(page, "8-partner-view")

    # Learn
    go(page, "Learn")
    expect(page.get_by_text("Know your profit on each item")).to_be_visible()
    page.get_by_label("Word or phrase").fill("margin")
    page.get_by_role("button", name="Explain").click()
    expect(page.locator(".explain")).to_be_visible(timeout=AI_WAIT_MS)
    shot(page, "9-learn", page.locator(".card", has=page.locator(".explain")).last)

    # Privacy and data download
    go(page, "My data")
    expect(page.get_by_role("heading", name="Your consent")).to_be_visible()
    expect(page.get_by_role("link", name="Day book (CSV, opens in Excel)")).to_be_visible()
    shot(page, "10-my-data")

    # Offline: record with no connection, it waits on the phone, then syncs
    go(page, "Record")
    expect(page.get_by_role("heading", name="Record your business")).to_be_visible()
    page.context.set_offline(True)
    page.get_by_label("What happened in the shop?").fill("sold 2 salt")
    page.get_by_role("button", name="Read my records").click()
    expect(page.get_by_text("On-phone reader (offline)")).to_be_visible()
    page.get_by_role("button", name="Confirm and save").click()
    expect(page.get_by_text("Saved on this phone.")).to_be_visible()
    expect(page.get_by_text("1 record waiting to send.")).to_be_visible()
    shot(page, "11-offline")
    page.context.set_offline(False)
    page.evaluate("window.dispatchEvent(new Event('online'))")
    expect(page.get_by_text("Sent 1 saved record")).to_be_visible(timeout=15000)
    # The offline network errors above are expected; ignore them.
    errors[:] = [e for e in errors if "Failed to fetch" not in e and "ERR_INTERNET_DISCONNECTED" not in e]


def sign_out_and_back(page):
    """Sign out from the sidebar (the More sheet on a phone); a direct link then asks to sign in and comes back."""
    if is_phone(page):
        page.get_by_role("button", name="More").click()
    page.get_by_role("button", name=re.compile("^Sign out")).click()
    expect(page.get_by_role("link", name="Open the demo shop")).to_be_visible()
    page.goto(f"{BASE}/#/stock")
    expect(page.get_by_role("heading", name="Sign in")).to_be_visible()
    if not is_phone(page):
        # A wrong PIN says so, and the demo PIN is right there on the screen.
        page.get_by_label("PIN (4 digits)").fill("1111")
        page.get_by_role("button", name="Sign in").click()
        expect(page.get_by_role("alert")).to_contain_text("That phone number and PIN do not match")
        page.get_by_label("PIN (4 digits)").fill(DEMO_PIN)
        # The refused sign in answers 401 on purpose; that is not an app error.
        errors[:] = [e for e in errors if "status of 401" not in e and not e.startswith("HTTP 401 POST") ]
    page.get_by_role("button", name="Sign in").click()
    expect(page.get_by_text("Stock and predictions")).to_be_visible()


with sync_playwright() as p:
    browser = p.chromium.launch()

    # Desktop
    desktop = browser.new_context(viewport={"width": 1440, "height": 900})
    page = desktop.new_page()
    watch(page)
    open_site(page)
    landing_and_sign_in(page)
    journey(page)
    sign_out_and_back(page)

    # Phone: a new browser, so it starts at the landing page and signs in too
    phone = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    mobile = phone.new_page()
    watch(mobile)
    open_site(mobile)
    landing_and_sign_in(mobile)
    # The phone screenshots show the sample shop, not what the desktop run recorded.
    reset_demo(mobile)
    mobile.screenshot(path=f"{OUT}/12-mobile-dashboard.png")
    # Phones: five screens in the bottom bar, the rest in the More sheet
    for name in ["Dashboard", "Record", "Stock", "Suppliers", "Financing"]:
        expect(mobile.get_by_role("link", name=name, exact=True)).to_be_visible()
    expect(mobile.get_by_role("link", name="Partner view")).to_have_count(0)
    mobile.get_by_role("button", name="More").click()
    expect(mobile.get_by_role("button", name="Sign out")).to_be_visible()
    mobile.screenshot(path=f"{OUT}/14-mobile-more.png")
    mobile.get_by_role("link", name="Partner view").click()
    expect(mobile.get_by_text("What the bank receives")).to_be_visible()
    expect(mobile.get_by_role("link", name="Partner view")).to_have_count(0)
    # Old links still land on the right screen
    mobile.goto(f"{BASE}/#/restock")
    expect(mobile.get_by_role("heading", name="Suppliers")).to_be_visible()
    mobile.goto(f"{BASE}/#/sell")
    expect(mobile.get_by_role("heading", name="Record your business")).to_be_visible()
    # Let the health check answer first: the Speak button appears once CAIMEx is confirmed.
    mobile.wait_for_load_state("networkidle")
    mobile.screenshot(path=f"{OUT}/13-mobile-record.png")
    # The full journey on the phone too
    journey(mobile)
    sign_out_and_back(mobile)

    browser.close()
    if errors:
        print("Console errors:", errors)
        sys.exit(1)
    print("E2E smoke passed on desktop and phone: landing, sign in, all seven priorities plus the financed order, the Partner view, offline, learning, privacy and sign out")
