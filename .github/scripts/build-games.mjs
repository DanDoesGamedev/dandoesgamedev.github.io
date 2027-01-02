// Builds the landing page's game cards.
// Sources: every public, non-archived, non-template DanDoesGamedev repo with a ddgd.json at its root,
// plus games.static.json (games hosted elsewhere, e.g. itch.io).
// Writes the cards between <!-- games:start --> and <!-- games:end --> in index.html.
// Run: GITHUB_TOKEN=... node .github/scripts/build-games.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { isFullRelease, shownVersion, isPlaceholder } from './stage.mjs';

const ORG = 'DanDoesGamedev';
const SITE = `${ORG.toLowerCase()}.github.io`;
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'ddgd-hub-sync' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function api(path) {
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return res.json();
}

async function listRepos() {
  const repos = [];
  for (let page = 1; ; page++) {
    const batch = await api(`/orgs/${ORG}/repos?type=public&per_page=100&page=${page}`);
    repos.push(...batch);
    if (batch.length < 100) return repos;
  }
}

async function manifest(repo) {
  const file = await api(`/repos/${ORG}/${repo}/contents/ddgd.json`);
  if (!file) return null;
  try {
    return JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'));
  } catch {
    console.warn(`${repo}: ddgd.json is not valid JSON, skipped`);
    return null;
  }
}

const site = url => new URL(url).hostname.split('.').slice(-2).join('.'); // dandoesathing.itch.io -> itch.io
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Every shown game needs a version like "1.0" or "0.2.1" (same rule as DDGD.io's validate-manifest.mjs).
const hasVersion = m => typeof m.version === 'string' && /^\d+\.\d+(\.\d+)?$/.test(m.version);

const games = [];
for (const r of await listRepos()) {
  if (r.archived || r.is_template || r.name.toLowerCase() === SITE) continue;
  const m = await manifest(r.name);
  if (!m || m.status === 'hidden' || !m.title || isPlaceholder(m)) continue;
  if (!hasVersion(m)) console.log(`::warning::${r.name}: ddgd.json has no valid "version" (e.g. "1.0"). Every game needs one.`);
  else if (m.status === 'live' && parseInt(m.version, 10) < 1) console.log(`::warning::${r.name} is live at v${m.version}. Live games must be 1.0 or above.`);
  games.push({ ...m, href: m.url || `/${r.name}/`, where: m.url ? site(m.url) : `/${r.name}/` });
}
for (const m of JSON.parse(readFileSync('games.static.json', 'utf8'))) {
  if (!hasVersion(m)) throw new Error(`games.static.json: "${m.title}" has no valid "version" (e.g. "1.0"). Every game needs one.`);
  if ((m.status || 'live') === 'live' && parseInt(m.version, 10) < 1) throw new Error(`games.static.json: "${m.title}" is live at v${m.version}. Live games must be 1.0 or above.`);
  games.push({ ...m, status: m.status || 'live', href: m.url, where: site(m.url) });
}
// Alphabetical (numbers sort naturally, so Gobz 1 comes before Gobz 2). The carousel, the ☰ games menu and the Upcoming games strip all follow this order; `order` in ddgd.json is no longer used.
games.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));

// Gameplay frames from capture_shots.py (assets/games/<slug>-1.jpg ...), else the single legacy image.
const shotsFor = g => {
  if (g.image) return [g.image];
  const base = slug(g.title), out = [];
  for (let k = 1; existsSync(`assets/games/${base}-${k}.jpg`); k++) out.push(`/assets/games/${base}-${k}.jpg`);
  if (!out.length && existsSync(`assets/games/${base}.jpg`)) out.push(`/assets/games/${base}.jpg`);
  return out;
};
const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const live = games.filter(g => g.status !== 'wip');
// Live games hosted here should have gameplay frames; flag any that don't (see DDGD.io README, "Gameplay screenshots").
for (const g of live) if (!/^https?:/.test(g.href) && !shotsFor(g).some(src => /-\d+\.jpg$/.test(src)))
  console.log(`::warning::${g.title} is live but has no gameplay screenshots. Add a "shots" block to its ddgd.json.`);
const wip = games.filter(g => g.status === 'wip');
// Platform support icons under each card. Config (ddgd.json or games.static.json):
//   "support": { "mobile" | "browser" | "download": { "status": "yes" | "partial" | "no", "note": "hover text" } }
// A missing entry falls back to DEFAULTS (games hosted on this site are assumed to play in the browser).
const KINDS = [['mobile', 'Mobile'], ['browser', 'Playable in browser'], ['download', 'Downloadable']];
const ICONS = {
  mobile: '<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>',
  browser: '<rect x="3" y="4.5" width="18" height="15" rx="2.2"/><path d="M3 9h18M6.5 6.8h.01M9 6.8h.01"/>',
  download: '<path d="M12 3.5v11M7.5 10.5 12 15l4.5-4.5M5 20h14"/>',
};
const DEFAULTS = hosted => ({
  mobile: { status: 'partial', note: 'Mobile support not confirmed yet.' },
  browser: hosted ? { status: 'yes', note: 'Playable in your browser.' } : { status: 'no', note: 'Not playable in the browser.' },
  download: { status: 'no', note: 'No download.' },
});
const STATES = { yes: 'supported', partial: 'partly supported', no: 'not supported' };
const entry = (g, k, def) => {
  const e = { ...def[k], ...(g.support && g.support[k]) };
  if (!STATES[e.status]) e.status = def[k].status;
  return e;
};
// Filter data on each card (index.js): genre = first part of the tag; caps = supported ("yes") platforms.
// Genre (filtered) vs subgenre (the first part of the tag, shown on the card, not filtered).
// genres.json maps subgenre -> genre; a "genre" in a game's own ddgd.json wins; unmapped = "Other".
const GENRES = existsSync('genres.json') ? JSON.parse(readFileSync('genres.json', 'utf8')) : {};
const genreOf = g => g.genre || GENRES[String(g.tag || '').split('·')[0].trim().toLowerCase()] || 'Other';
const capsOf = g => { const def = DEFAULTS(!/^https?:/.test(g.href)); return KINDS.filter(([k]) => entry(g, k, def).status === 'yes').map(([k]) => k).join(' '); };
const supportList = g => {
  const def = DEFAULTS(!/^https?:/.test(g.href));
  const items = KINDS.map(([k, label]) => {
    const e = entry(g, k, def);
    const tip = `${label}: ${e.note}`, aria = `${label} ${STATES[e.status]}. ${e.note}`;
    const mark = e.status === 'no' ? '<path d="M18.3 18.3l3.4 3.4M21.7 18.3l-3.4 3.4" class="sup-x"/>' : e.status === 'partial' ? '<text x="20" y="22.7" class="sup-q" text-anchor="middle">?</text>' : '';
    return `<li><button type="button" class="sup" data-s="${e.status}" data-tip="${esc(tip)}" aria-label="${esc(aria)}"><svg viewBox="0 0 24 24" aria-hidden="true"><g class="sup-ic">${ICONS[k]}</g>${e.status === 'yes' ? '' : '<circle cx="20" cy="20" r="4.6" class="sup-dot"/>'}${mark}</svg></button></li>`;
  });
  return `<ul class="deck-support" aria-label="Platform support">${items.join('')}</ul>`;
};
const cards = live.map((g, i) => {
  const ext = /^https?:/.test(g.href);                       // leaves the site: gets the "opens elsewhere" icon
  const shots = shotsFor(g);
  // First frame is the card art; extra frames crossfade in while the card stays focused (index.js).
  const art = shots.map((src, k) => `\n          <img class="deck-art${k ? ' is-alt' : ''}" src="${esc(src)}" alt="" loading="lazy" draggable="false">`).join('');
  const out = ext ? `\n          <span class="deck-ext" title="Opens on ${esc(g.where)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="sr-only">Opens on ${esc(g.where)}</span></span>` : '';
  const tag = g.tag;
  const version = hasVersion(g) ? `\n          <p class="deck-ver">v${shownVersion(g.version)} (${isFullRelease(g.version) ? 'full-release' : 'indev-beta'})</p>` : '';
  return `      <li class="deck-item" data-genre="${esc(genreOf(g))}" data-caps="${capsOf(g)}">
        <a class="deck-card card${ext ? ' is-ext' : ''}" href="${esc(g.href)}" draggable="false">${art}${out}
          <h2 class="deck-title">${esc(g.title)}</h2>
        </a>
        <div class="deck-info">
          <p class="deck-tag">${esc(tag)}</p>${version}
          <p class="deck-detail">${esc(g.detail)}</p>
          ${supportList(g)}
        </div>
      </li>`;
}).join('\n');

// Upcoming (wip) games: a scrolling strip at the foot of the page, not the carousel.
const strip = wip.map(g => `        <li class="wip-item"><a href="${esc(g.href)}"><span class="wip-title">${esc(g.title)}</span><span class="wip-tag">${esc(g.tag)}</span></a></li>`).join('\n');

const html = readFileSync('index.html', 'utf8');
const out = html
  .replace(/(<!-- games:start -->\n)[\s\S]*?(\n\s*<!-- games:end -->)/, `$1${cards}$2`)
  .replace(/(<!-- wip:start -->)[\s\S]*?(<!-- wip:end -->)/, `$1\n${strip}${strip ? '\n' : ''}      $2`);
if (out === html) {
  console.log(`No change (${live.length} live, ${wip.length} wip).`);
} else {
  writeFileSync('index.html', out);
  console.log(`Wrote ${live.length} cards (${live.map(g => g.title).join(', ')}) and ${wip.length} upcoming (${wip.map(g => g.title).join(', ')})`);
}
