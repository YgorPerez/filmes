"""Capture both vhosts on loopback. See .github/workflows/nginx.yml for setup."""

import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

from test_admission import Admission, CLICK, OK


def capture(browser, output, source, revision, mobile):
    server = Admission()
    server.source = source
    try:
        server.setUp()
        page = browser.new_page(
            viewport={"width": 390, "height": 844} if mobile else {"width": 1280, "height": 768},
            is_mobile=mobile,
            has_touch=mobile,
        )
        server.addCleanup(page.close)
        requests = []
        page.on("request", lambda request: requests.append(request.url))
        # Older vhosts held two clicks. Saturate the revision being captured.
        slots = int(re.search(r"limit_conn finder_catalog (\d+);", source)[1])
        held = [server.hold("/nome/hold", CLICK) for _ in range(slots)]
        url = f"http://127.0.0.1:{server.port}/filme/teste?q=um%20dois&tag=1&tag=2"
        response = page.goto(url)
        assert response.status == 429
        device = "mobile" if mobile else "desktop"
        page.screenshot(path=output / f"{revision}-{device}.png")
        if revision == "before":
            return
        assert response.headers["retry-after"] == "5"
        assert page.evaluate("""() => document.documentElement.scrollWidth <= innerWidth
            && document.documentElement.scrollHeight <= innerHeight""")
        link = page.get_by_role("link", name="Tentar novamente")
        page.keyboard.press("Tab")
        assert link.evaluate("a => a === document.activeElement && getComputedStyle(a).outlineStyle === 'solid'")
        assert link.bounding_box()["height"] >= 44
        assert requests == [url]
        server.release.set()
        for request in held:
            assert request.result() == OK
        with page.expect_response(url) as retry:
            if mobile:
                link.tap()
            else:
                page.keyboard.press("Enter")
        assert retry.value.status == 200
        assert requests == [url, url]
    finally:
        server.doCleanups()


if __name__ == "__main__":
    base, output = map(Path, sys.argv[1:])
    output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        for revision, source in [("before", base.read_text()), ("after", Admission.source)]:
            for mobile in [False, True]:
                capture(browser, output, source, revision, mobile)
        browser.close()
