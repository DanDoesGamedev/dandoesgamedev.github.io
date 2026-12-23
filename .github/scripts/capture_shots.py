#!/usr/bin/env python3
"""Capture gameplay screenshots for the hub carousel.

For every public DanDoesGamedev repo whose ddgd.json is "live" and has a "shots" block,
open the deployed game in headless Chromium, run its steps (start a level), and save
frames to assets/games/<slug>-1.jpg, -2.jpg ... A repo is re-captured only when its latest
commit differs from the one recorded in assets/games/shots.json (and is at least
MIN_AGE_MIN old, so GitHub Pages has had time to deploy it).

ddgd.json "shots" block (every field optional except steps or files):
  "shots": {
    "steps":  [ {"click": "#btnSolo"}, {"text": "First steps"}, {"wait": 1500},
                {"down": "ArrowRight"}, {"up": "ArrowRight"}, {"press": "Enter"},
                {"mouse": [640, 360]} ],
    "count":  3,        # frames to save
    "every":  2500,     # ms between frames
    "between": [ ... ], # steps run between frames (e.g. move the player)
    "clip":   "canvas"  # optional: capture only this element instead of the whole page
  }
or, for a game too heavy to play without a graphics card, pictures it ships itself (JPEG, 16:9):
  "shots": { "files": ["assets/shots/1.jpg", "assets/shots/2.jpg"] }

Usage:
  GITHUB_TOKEN=... python3 .github/scripts/capture_shots.py           # CI
  python3 capture_shots.py --check                                   # print repos needing capture, no browser
  python3 capture_shots.py --local tumbits.io=http://localhost:8771/ --force
"""
import base64, json, os, re, sys, urllib.request, urllib.error, urllib.parse
from datetime import datetime, timezone

ORG = "DanDoesGamedev"
SITE = "https://dandoesgamedev.github.io"
OUT = "assets/games"
STATE = f"{OUT}/shots.json"
MIN_AGE_MIN = 10
VIEW = {"width": 1280, "height": 720}


def api(path):
    req = urllib.request.Request(f"https://api.github.com{path}", headers={
        "Accept": "application/vnd.github+json", "User-Agent": "ddgd-shots",
        **({"Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}"} if os.environ.get("GITHUB_TOKEN") else {})})
    try:
        with urllib.request.urlopen(req) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def slug(t):
    return re.sub(r"^-|-$", "", re.sub(r"[^a-z0-9]+", "-", t.lower()))


def candidates(only=None):
    repos, page = [], 1
    # Local testing: named repos only, manifests read from $MANIFEST_DIR/<repo>/ddgd.json.
    if only:
        repos, page = [{"name": n, "archived": False, "is_template": False} for n in only], None
    while page:
        batch = api(f"/orgs/{ORG}/repos?type=public&per_page=100&page={page}") or []
        repos += batch
        if len(batch) < 100:
            break
        page += 1
    for r in repos:
        if r["archived"] or r["is_template"] or (only and r["name"] not in only):
            continue
        try:
            if os.environ.get("MANIFEST_DIR"):
                m = json.load(open(os.path.join(os.environ["MANIFEST_DIR"], r["name"], "ddgd.json")))
            else:
                f = api(f"/repos/{ORG}/{r['name']}/contents/ddgd.json")
                if not f:
                    continue
                m = json.loads(base64.b64decode(f["content"]))
        except (ValueError, OSError):
            continue
        if m.get("status") != "live" or not m.get("shots") or m.get("url"):
            continue
        c = (api(f"/repos/{ORG}/{r['name']}/commits?per_page=1") or [{}])[0]
        when = c.get("commit", {}).get("committer", {}).get("date")
        yield r["name"], m, c.get("sha"), when


def run_steps(page, steps):
    for s in steps or []:
        if "click" in s:
            page.click(s["click"], timeout=8000)
        elif "text" in s:
            page.get_by_text(s["text"], exact=False).first.click(timeout=8000)
        elif "wait" in s:
            page.wait_for_timeout(s["wait"])
        elif "down" in s:
            page.keyboard.down(s["down"])
        elif "up" in s:
            page.keyboard.up(s["up"])
        elif "press" in s:
            page.keyboard.press(s["press"])
        elif "mouse" in s:
            page.mouse.move(*s["mouse"])


def drop_extra(base, n):
    """Remove stale frames if the count went down."""
    for i in range(n + 1, 10):
        old = f"{OUT}/{base}-{i}.jpg"
        if os.path.exists(old):
            os.remove(old)


def copy_files(m, url):
    base, frames = slug(m["title"]), []
    for f in m["shots"]["files"][:9]:
        with urllib.request.urlopen(urllib.parse.urljoin(url, f)) as r:
            frames.append(r.read())
        if not frames[-1].startswith(b"\xff\xd8"):
            raise ValueError(f"{f} is not a JPEG")
    paths = [f"{OUT}/{base}-{i}.jpg" for i in range(1, len(frames) + 1)]
    for p, data in zip(paths, frames):  # only once every file has arrived
        with open(p, "wb") as out:
            out.write(data)
    drop_extra(base, len(paths))
    return paths


def capture(browser, repo, m, url):
    cfg = m["shots"]
    if cfg.get("files"):
        return copy_files(m, url)
    page = browser.new_page(viewport=VIEW)
    page.goto(url, wait_until="networkidle")
    page.add_style_tag(content="#ddgd-version,#ddgd-menu-btn{display:none!important}")  # keep the version badge out of carousel art
    page.wait_for_timeout(800)
    run_steps(page, cfg.get("steps"))
    base, n = slug(m["title"]), int(cfg.get("count", 3))
    paths = []
    for i in range(1, n + 1):
        if i > 1:
            run_steps(page, cfg.get("between"))
            page.wait_for_timeout(int(cfg.get("every", 2500)))
        p = f"{OUT}/{base}-{i}.jpg"
        if cfg.get("clip"):  # just the game area, e.g. "canvas"
            page.locator(cfg["clip"]).first.screenshot(path=p, type="jpeg", quality=78)
        else:
            page.screenshot(path=p, type="jpeg", quality=78)
        paths.append(p)
    drop_extra(base, n)
    page.close()
    return paths


def main():
    args = sys.argv[1:]
    force, check = "--force" in args, "--check" in args
    local = dict(a.split("=", 1) for a in args if "=" in a and not a.startswith("--"))
    state = json.load(open(STATE)) if os.path.exists(STATE) else {}
    todo = []
    now = datetime.now(timezone.utc)
    for repo, m, sha, when in candidates(set(local) or None):
        fresh = when and (now - datetime.fromisoformat(when.replace("Z", "+00:00"))).total_seconds() < MIN_AGE_MIN * 60
        if not force and (state.get(repo) == sha or fresh):
            continue
        todo.append((repo, m, sha))
    print("needs capture:", ", ".join(r for r, _, _ in todo) or "none")
    if check:
        if os.environ.get("GITHUB_OUTPUT"):
            with open(os.environ["GITHUB_OUTPUT"], "a") as f:
                f.write(f"todo={len(todo)}\n")
        return
    if not todo:
        return
    from playwright.sync_api import sync_playwright
    os.makedirs(OUT, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for repo, m, sha in todo:
            url = local.get(repo, f"{SITE}/{repo}/")
            try:
                print(repo, "->", capture(browser, repo, m, url))
                state[repo] = sha
            except Exception as e:  # one broken game must not block the others
                print(f"::warning::{repo}: capture failed: {e}")
        browser.close()
    with open(STATE, "w") as f:
        json.dump(state, f, indent=1, sort_keys=True)
        f.write("\n")


if __name__ == "__main__":
    main()
