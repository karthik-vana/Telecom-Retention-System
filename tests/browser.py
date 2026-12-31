"""Run against a fresh ephemeral local server or BASE_URL, with test data only."""

import csv
import os
from contextlib import contextmanager
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from werkzeug.serving import make_server

from app import create_app


@contextmanager
def target():
    if os.getenv("BASE_URL"):
        yield os.environ["BASE_URL"].rstrip("/")
        return
    server = make_server("127.0.0.1", 0, create_app(), threaded=True)
    worker = Thread(target=server.serve_forever, daemon=True)
    worker.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()
        worker.join()


def exercise(browser, url, engine, width):
    page = browser.new_page(
        viewport={"width": width, "height": 900}, reduced_motion="reduce"
    )
    page.set_default_timeout(30000 if url.startswith("https") else 8000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    get = page.locator

    def click(s):
        get(s).first.click()

    def act(a):
        click(f'[data-act="{a}"]')

    def nav(route):
        if get("#menu").is_visible():
            click("#menu")
        click(f'nav a[href="/{route}"]')
        expect(get("main h1")).to_be_visible()

    def check(label):
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), (
            label,
            width,
        )
        if engine == "chromium":
            failures = page.evaluate(
                """async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>[v.id,v.nodes.slice(0,3).map(n=>[n.target,n.failureSummary])])"""
            )
            if failures:
                print("axe", label, failures, flush=True)
                errors.append(label + " axe")

    def change_model(name, slug):
        click("#model")
        check("model picker")
        click(f'.choice[data-model="{slug}"]')
        expect(get("#model")).to_contain_text(name, timeout=30000)
        expect(get("dialog")).not_to_be_visible()

    def download(action):
        with page.expect_download() as item:
            act(action)
        return Path(item.value.path()).read_bytes()

    def upload(selector, data):
        get(selector).set_input_files(
            {"name": "profiles.csv", "mimeType": "text/csv", "buffer": data}
        )

    page.goto(url, wait_until="domcontentloaded")
    expect(get(".ring strong")).to_have_text("180", timeout=30000)
    if engine == "chromium":
        # Run axe in a testing context while leaving the application CSP intact.
        page.evaluate(
            Path(os.getenv("AXE_PATH", "node_modules/axe-core/axe.min.js")).read_text()
        )
    check("overview")
    if width < 1080:
        get("#menu").focus()
        page.keyboard.press("Enter")
        expect(get("#menu")).to_have_attribute("aria-expanded", "true")
        check("navigation")
        page.keyboard.press("Escape")
        expect(get("#menu")).to_be_focused()
    act("help")
    check("help")
    page.keyboard.press("Escape")
    click(".metric [data-act=assumptions]")
    get("input[name=months]").fill("3")
    click("#settings button")
    expect(get(".metric .text")).to_contain_text("3-month")
    get("#group").select_option("Contract")
    click(".column")
    expect(get(".inset")).to_contain_text("Month-to-month")
    act("resetFilters")
    get("#query").fill("missing")
    expect(get(".empty")).to_contain_text("No matches")
    get("#query").fill("DEMO-")
    get("#risk").select_option("High")
    get("#order").select_option("value")
    act("next")
    act("prev")
    get("[data-select]").nth(0).check()
    get("[data-select]").nth(1).check()
    act("compare")
    check("comparison")
    act("close")
    check("customers")
    act("export")
    data = download("csv")
    assert len(list(csv.reader(data.decode().splitlines()))) == 30
    act("export")
    pdf = download("pdf")
    assert pdf.startswith(b"%PDF") and pdf.endswith(b"%%EOF\n")
    if os.getenv("PDF_OUT"):
        Path(os.environ["PDF_OUT"]).write_bytes(pdf)
    act("profile")
    expect(get(".effect").first).to_be_visible()
    check("detail")
    act("whatif")
    get("#scenario select[name=Contract]").select_option("Two year")
    click("#scenario button")
    expect(get("#sim-result")).to_contain_text("percentage points")
    check("scenario")
    act("close")
    act("forget")
    expect(get("#f-tenure")).to_have_value("")
    act("example")
    click("#score")
    expect(get(".jumbo")).to_have_text("43.0%", timeout=30000)
    change_model("CatBoost", "cat")
    expect(get(".jumbo")).to_have_text("35.2%")
    expect(get("main")).to_contain_text("Tree SHAP")
    act("whatif")
    click("#scenario button")
    expect(get("#sim-result")).to_contain_text("0.00 percentage points", timeout=30000)
    act("close")
    change_model("Logistic regression", "lr")
    expect(get(".jumbo")).to_have_text("43.0%")
    click("main a[href='/predict']")
    act("clear")
    nav("results")
    expect(get(".empty")).to_contain_text("No active prediction")
    check("cleared")
    nav("predict")
    check("predict")
    click("#continue")
    expect(get("#f-tenure")).to_be_visible()
    get("#f-tenure").fill("24")
    get("#f-Partner").select_option("Yes")
    get("#f-Dependents").select_option("No")
    click("#continue")
    check("billing")
    get("#f-Contract").select_option("Month-to-month")
    get("#f-PaymentMethod").select_option("Electronic check")
    get("#f-MonthlyCharges").fill("65.50")
    get("#f-TotalCharges").fill("1570")
    get("#f-PaperlessBilling").select_option("Yes")
    click("#continue")
    check("services")
    get("#f-PhoneService").select_option("No")
    expect(get("#f-MultipleLines")).to_be_hidden()
    get("#f-InternetService").select_option("DSL")
    act("back")
    expect(get("#f-MonthlyCharges")).to_have_value("65.50")
    click("#continue")
    get("#f-PhoneService").select_option("Yes")
    get("#f-MultipleLines").select_option("No")
    get("#f-InternetService").select_option("Fiber optic")
    for field in (
        "OnlineSecurity",
        "OnlineBackup",
        "DeviceProtection",
        "TechSupport",
        "StreamingTV",
        "StreamingMovies",
    ):
        get("#f-" + field).select_option("Yes" if field == "OnlineBackup" else "No")
    click("#score")
    expect(get(".jumbo")).to_have_text("43.0%", timeout=30000)
    act("forget")
    act("example")
    get("#f-InternetService").select_option("No")
    expect(get("#f-OnlineBackup")).to_have_value("No internet service")
    nav("import")
    check("import")
    with page.expect_download() as item:
        click("a[download]")
    assert Path(item.value.path()).read_text().startswith("customerID,")
    profiles = download("examples")
    upload("#file", profiles.replace(b"DEMO-", b"=", 1))
    expect(get("#preview")).to_contain_text("1 invalid", timeout=30000)
    assert b"customerID" in download("errors")
    upload("#file", profiles)
    expect(get("#preview")).to_contain_text("5 valid", timeout=30000)
    check("preview")
    act("analyze")
    expect(get(".ring strong")).to_have_text("5", timeout=30000)
    change_model("Random forest", "rf")
    expect(get(".ring strong")).to_have_text("5")
    nav("monitor")
    act("ping")
    check("monitor")
    scores = download("labels").decode().splitlines()
    assert all("rf-" in line for line in scores[1:])
    labeled = "\n".join(
        [scores[0]] + [line[:-2] + f'"{n % 2}"' for n, line in enumerate(scores[1:])]
    )
    upload("#outcomes", labeled.encode())
    expect(get("#outcome-result")).to_contain_text("5 rows", timeout=30000)
    nav("about")
    click(".technical summary")
    check("model")
    # A slow background readiness probe must not block the next portfolio action.
    held_probes = []
    if url.startswith("http://127.0.0.1"):
        page.route("**/health", lambda route: held_probes.append(route))
    change_model("Logistic regression", "lr")
    nav("monitor")
    expect(get("#outcome-result")).to_contain_text("Waiting")
    nav("about")
    act("data")
    act("resetData")
    expect(get(".ring strong")).to_have_text("180", timeout=30000)
    if url.startswith("http://127.0.0.1"):
        assert held_probes
        for probe in held_probes:
            probe.continue_()
        page.unroute("**/health")
    act("band")
    expect(get("#risk")).to_have_value("Low")
    page.close()
    assert not errors, errors
    print(f"PASS {engine} {width}px", flush=True)


if __name__ == "__main__":
    with sync_playwright() as p:
        for name in os.getenv("BROWSERS", "chromium firefox webkit").split():
            exe = os.getenv("CHROME_BIN") if name == "chromium" else None
            browser = getattr(p, name).launch(executable_path=exe)
            print(name, browser.version, flush=True)
            for w in os.getenv("WIDTHS", "390 768 1440").split():
                with target() as url:
                    exercise(browser, url, name, int(w))
            browser.close()
