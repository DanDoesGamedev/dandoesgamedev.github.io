# dandoesathing.github.io
Public root for newwby github hosted games - also see https://dandoesathing.itch.io/

## Theme

| File | Source |
|---|---|
| `tokens.css`, `base.css`, `assets/fonts/`, `assets/circuit.svg` | Synced from newwby/newwby.github.io every 15 min by the `Sync site theme` workflow (also runs manually) |
| `index.css`, `index.js` | Carousel, copied once from newwby.github.io; local on purpose |
| `site.css` | This site's top bar (HOME + placeholder) and empty footer |

## Link previews

`assets/og/*.jpg` are 1200×630 screenshots used by each page's Open Graph tags. `home.jpg` is a grid of every game in the carousel: `python3 .github/scripts/og_home.py` (needs Playwright) redraws it from `index.html`. *Capture gameplay shots* runs it whenever it has new frames.

## Games

Each browser game lives in its own repo, built from the [DDGD.io template](https://github.com/DanDoesGamedev/DDGD.io), and deploys to `https://dandoesgamedev.github.io/<repo>/`.

| Game | Repo | URL |
|---|---|---|
| Bullet In The Dark | [bulletinthedark.io](https://github.com/DanDoesGamedev/bulletinthedark.io) | https://dandoesgamedev.github.io/bulletinthedark.io/ |
| Tumbits | [tumbits.io](https://github.com/DanDoesGamedev/tumbits.io) | https://dandoesgamedev.github.io/tumbits.io/ |

The old `/bullet-in-the-dark/` and `/tumbits/` paths redirect to the new ones.

## Game cards (automatic)

| File | Role |
|---|---|
| `.github/workflows/sync-games.yml` | Hourly (and on demand): rebuilds the cards in `index.html` |
| `.github/scripts/build-games.mjs` | Lists public, non-archived, non-template DanDoesGamedev repos and reads each one's `ddgd.json` |
| `genres.json` | Maps each game's subgenre (first part of its `tag`) to a genre. The hub filters by genre only. A `"genre"` in a game's `ddgd.json` overrides it; unmapped = Other |
| `games.static.json` | Games hosted elsewhere (itch.io). Each entry needs `title`, `tag`, `detail`, `url` and `version` |

Cards sit between `<!-- games:start -->` and `<!-- games:end -->` in `index.html`; don't hand-edit inside those markers. `ddgd.json` with `"status": "hidden"` keeps a repo off the page.

## Platform support icons

Three small icons under the focused card: **Mobile**, **Playable in browser**, **Downloadable**. Plain = supported, amber `?` = partial, red `x` = not supported. Hover (or tap, which fades after 2s) shows the note. Set in `ddgd.json` (game repos) or `games.static.json` (itch.io games):

```
"support": {
  "mobile":   { "status": "partial", "note": "Works on some devices." },
  "browser":  { "status": "yes",     "note": "Plays in your browser." },
  "download": { "status": "no",      "note": "No download." }
}
```

`status` is `yes`, `partial` or `no`. Any entry left out defaults to: mobile `partial` ("not confirmed yet"), browser `yes` for games hosted here (`no` for itch.io), download `no`.

## Version badge

`ddgd-version.js` draws tiny `Title v1.0` text bottom-right on every game page, from the game's own `ddgd.json` `version`. Games load it with `<script src="/ddgd-version.js" defer></script>` (in the DDGD.io template). Capture-shots hides it so it never lands in carousel art. Options for games: DDGD.io README, "Version badge".

## Pause menu (standard for web games)

`ddgd-menu.js`: games load `<script src="/ddgd-menu.js"></script>` and call `DDGDMenu.setup({ playing })`. ☰ (or Esc) during play opens Resume / Settings / Return to title / Quit game, and freezes the frame loop and audio. Title screens carry `<a class="ddgd-quit" href="/">Quit game</a>`. Options are listed at the top of the file.

## Carousel and screenshots

- **Carousel:** games with `"status": "live"` (plus `games.static.json`). `wip` games appear in the scrolling **Upcoming games** strip at the foot of the page; `hidden` games appear nowhere.
- **Release stage:** a `version` with three numbers, `1.0.0` or above, is a full release and shows as stored. Any other version is beta or below and shows with `0.` in front (`1.1` as `0.1.1`), on the cards and the in-game tag.
- **Gameplay frames:** `.github/workflows/capture-shots.yml` opens each live game that has a `shots` block in its `ddgd.json`, starts a level and saves `assets/games/<slug>-1.jpg` … They crossfade on the card and backdrop while the card is focused. A game is re-captured only when its repo has a new commit (`assets/games/shots.json` records the last one). Run it by hand with **force** to re-capture everything. That machine has no graphics card: a game too heavy for it ships its own pictures and lists them as `"shots": { "files": [...] }`.
- **Missing frames:** `Sync games` logs a warning for any live game without them. Format of the `shots` block: DDGD.io README, *Gameplay screenshots*.

## Link to one game

Open the hub with the carousel already on a game:

- `https://dandoesgamedev.github.io/#thesnowmen`
- `https://dandoesgamedev.github.io/?carousel=thesnowmen`

The name is the game's title or the last part of its address without `.io`; case, spaces and punctuation don't matter. Only games in the carousel (`live`) can be linked. An unknown name is ignored.

## itch.io pages

Every game page on itch.io starts its description with this line (paste it in the description editor's HTML view, `<>`):

```html
<p>If you like this game please check out my other games hosted at <a href="https://dandoesgamedev.github.io/">https://dandoesgamedev.github.io/</a>!</p>
```

## Issues and board

Game ideas not yet started live here as issues: one **Epic** per game plus feature issues, labelled `Game: <name>` and `Status: Meta | Active | Planned | Pending | Not planned` (templates in `.github/ISSUE_TEMPLATE/`, same shape as DDGD.io's).

When a game gets its own repo, move its issues there (recreate + close here with a "Moved to" link; GitHub's transfer is GraphQL-only).

**Board:** https://dandoesgamedev.github.io/board/ shows every open issue, from here and from every game repo, in columns grouped by game. **Full release**, **Beta** and **Alpha** follow each game's settings (not its labels); the rest follow the `Status:` label. Column buttons show or hide columns; Meta starts hidden.

| File | Role |
|---|---|
| `.github/workflows/sync-board.yml` | Every 15 min, on hub issue changes, and on demand: rebuilds `board/board.json` |
| `.github/scripts/build-board.mjs` | Reads open issues from the hub + every public game repo |
| `board/index.html` | The board page (reads `board.json`) |
