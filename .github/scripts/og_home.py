#!/usr/bin/env python3
"""Draws assets/og/home.jpg, the hub's link preview: a grid of every game in the carousel.

Titles and pictures come from index.html, so run it after the cards or their pictures change:
  python3 .github/scripts/og_home.py
"""
import functools, html, http.server, pathlib, re, threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
SIZE = {"width": 1200, "height": 630}

PAGE = """<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/base.css">
<style>
  html, body {{ margin: 0; width: 1200px; height: 630px; overflow: hidden; }}
  body {{ display: flex; flex-direction: column; box-sizing: border-box; padding: 24px 30px 28px; gap: 18px; }}
  h1 {{ margin: 0; text-align: center; font: 700 46px/1 var(--font-display); letter-spacing: .06em; text-transform: uppercase; color: var(--text); }}
  ul {{ flex: 1; min-height: 0; margin: 0; padding: 0; list-style: none; display: grid; gap: 12px;
       grid-template-columns: repeat({cols}, minmax(0, 1fr)); grid-auto-rows: minmax(0, 1fr); }}
  li {{ position: relative; overflow: hidden; border-radius: 10px; border: 1px solid var(--line); background: #0c1330 center / cover; }}
  span {{ position: absolute; inset: auto 0 0; padding: 26px 10px 8px; font: 700 19px/1.1 var(--font-display); color: #fff;
         background: linear-gradient(transparent, rgba(4, 7, 20, .92) 62%); }}
</style>
<body class="circuit-bg no-circuit"><h1>Dan Does Gamedev</h1><ul>{tiles}</ul>"""


def games():
    """(title, picture or None) of each card in the carousel, in its order."""
    deck = (ROOT / "index.html").read_text(encoding="utf-8").split("<!-- games:start -->")[1].split("<!-- games:end -->")[0]
    for card in deck.split('<li class="deck-item"')[1:]:
        title = re.search(r'class="deck-title">([^<]*)<', card)
        art = re.search(r'class="deck-art" src="([^"]+)"', card)
        yield html.unescape(title[1]), art and art[1]


def main():
    tiles = [f'<li style="background-image:url({a})"><span>{html.escape(t)}</span></li>' if a else f"<li><span>{html.escape(t)}</span></li>" for t, a in games()]
    # As close to 16:9 tiles as fits, but rather full rows than gaps.
    cols = min(range(3, 8), key=lambda c: abs((1140 / c) / (520 / -(-len(tiles) // c)) - 16 / 9) + 0.6 * (-len(tiles) % c))
    page_html = PAGE.format(cols=cols, tiles="".join(tiles))

    class Handler(http.server.SimpleHTTPRequestHandler):
        def do_GET(self):
            if self.path != "/og":
                return super().do_GET()
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(page_html.encode())

        def log_message(self, *_):
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport=SIZE)
        page.goto(f"http://127.0.0.1:{server.server_port}/og", wait_until="networkidle")
        page.evaluate("document.fonts.ready")
        page.screenshot(path=str(ROOT / "assets/og/home.jpg"), type="jpeg", quality=86)
        browser.close()
    print(f"home.jpg: {len(tiles)} games, {cols} across")


if __name__ == "__main__":
    main()
