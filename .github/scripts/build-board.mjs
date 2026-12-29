// Builds board/board.json: every open issue across DanDoesGamedev, grouped by game.
// Sources: the hub repo (games grouped by their "Game: <name>" label) and every public,
// non-archived, non-template DanDoesGamedev repo (one repo = one game, titled from ddgd.json).
// Columns: a game in the hub carousel (repo ddgd.json status "live", or a games.static.json entry)
// is Full release or Beta by its version (stage.mjs); a "wip" one is Alpha. Every other game takes
// its epic's "Status: ..." label (else the first status found); no label or Active means Planned.
// Games listed in games.static.json with an itch.io link are flagged `itch` (red on the board).
// Run: GITHUB_TOKEN=... node .github/scripts/build-board.mjs
// Local testing without org access: LOCAL_GH=1 BOARD_REPOS=a.io,b.io node ...  (uses the gh CLI)
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { isFullRelease, isPlaceholder } from './stage.mjs';

const ORG = 'DanDoesGamedev';
const HUB = `${ORG.toLowerCase()}.github.io`;
// Columns, left to right (board/index.html has the same list).
const STATUSES = ['Meta', 'Full release', 'Beta', 'Alpha', 'Planned', 'Pending', 'Not planned'];
// Repos that are tools, not games: kept off the board.
const EXCLUDE = new Set(['godot-offscreen-indicator-manager', 'Godot-Prototyping-Framework', 'godot-stat-manager']);
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'ddgd-board-sync' };
if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function api(path) {
  if (process.env.LOCAL_GH) {
    try { return JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', maxBuffer: 1 << 26 })); }
    catch { return null; }
  }
  const res = await fetch(`https://api.github.com${path}`, { headers });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${res.status} ${path}`);
  return res.json();
}

async function paged(path) {
  const out = [];
  for (let page = 1; ; page++) {
    const batch = await api(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
    if (!batch) return out;
    out.push(...batch);
    if (batch.length < 100) return out;
  }
}

async function repos() {
  if (process.env.BOARD_REPOS) return [HUB, ...process.env.BOARD_REPOS.split(',')].map(name => ({ name }));
  return (await paged(`/orgs/${ORG}/repos?type=public`))
    .filter(r => !r.archived && !r.is_template && r.has_issues && !EXCLUDE.has(r.name));
}

async function manifest(repo) {
  const file = await api(`/repos/${ORG}/${repo}/contents/ddgd.json`);
  if (!file) return null; // no ddgd.json = not a game repo yet: its issues stay hub-style (not orange)
  try { return JSON.parse(Buffer.from(file.content, 'base64').toString('utf8')); } catch { return { title: repo }; }
}

// Match board names to games.static.json titles: "Gobz (Mazeing Puckman)" ~ "Gobz",
// "Great Train Defence" ~ "The Great Train Defence".
const norm = t => t.toLowerCase().replace(/\(.*?\)/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');
const statics = existsSync('games.static.json') ? JSON.parse(readFileSync('games.static.json', 'utf8')) : [];
const staticByKey = new Map(statics.map(g => [norm(g.title), g]));
const manifests = new Map(); // repo name -> ddgd.json, for live and wip games
// Plain-text preview for hover popups: drop HTML comments and migration footers, cap length.
const excerpt = (body = '') => (body || '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/\n---\n_Migrated from[\s\S]*$/, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim().replace(/^([\s\S]{900})[\s\S]+$/, (_, k) => k.replace(/\s+\S*$/, '') + ' …');

const statusOf = labels => {
  const l = labels.find(n => n.startsWith('Status: '));
  if (!l) return null;
  const s = l.slice(8);
  return STATUSES.find(x => x.toLowerCase() === s.toLowerCase()) || s;
};

const games = new Map();
const game = (key, init) => games.get(key) || games.set(key, { ...init, epic: null, issues: [] }).get(key);

for (const r of await repos()) {
  const issues = (await paged(`/repos/${ORG}/${r.name}/issues?state=open`)).filter(i => !i.pull_request);
  const m = r.name.toLowerCase() === HUB ? null : await manifest(r.name);
  if (isPlaceholder(m)) continue;
  const listed = m?.status === 'live' || m?.status === 'wip';
  if (!issues.length && !listed) continue;
  const name = m ? m.title || r.name : null;
  if (listed) {
    manifests.set(r.name, m);
    game(r.name, { name, repo: r.name, home: 'repo' }); // on the board even with no open issues
  }
  for (const i of issues) {
    const labels = i.labels.map(l => l.name);
    const gameLabel = labels.find(n => n.startsWith('Game: '));
    // Hub issues with neither a Game nor a Hub label stand alone (e.g. the parked-ideas list);
    // Hub-labelled issues are site work.
    const loneEpic = !name && !gameLabel && !labels.includes('Hub');
    const g = name
      ? game(r.name, { name, repo: r.name, home: 'repo' })
      : loneEpic
        ? game(`hub:#${i.number}`, { name: i.title.replace(/^\[[^\]]+\]\s*/, ''), repo: r.name, home: 'hub' })
        : game(`hub:${gameLabel || 'Hub'}`, { name: gameLabel ? gameLabel.slice(6) : 'Hub (site work)', repo: r.name, home: 'hub' });
    const item = { n: i.number, title: i.title, url: i.html_url, status: statusOf(labels),
      epic: labels.includes('Epic'), updated: i.updated_at, repo: r.name,
      labels: labels.filter(n => !n.startsWith('Status: ') && !n.startsWith('Game: ')),
      body: excerpt(i.body) };
    if (item.epic && !g.epic) g.epic = item; else g.issues.push(item);
  }
}

// itch.io / static games with no open issues still belong on the board (they're in the carousel).
const have = new Set([...games.values()].map(g => norm(g.name)));
for (const s of statics) if (!have.has(norm(s.title))) game(`static:${s.title}`, { name: s.title, repo: HUB, home: 'hub' });

const out = [...games.values()].map(g => {
  const fixed = staticByKey.get(norm(g.name));
  const listed = fixed || (g.home === 'repo' && manifests.get(g.repo));
  const labelled = g.epic?.status || g.issues.find(i => i.status)?.status || 'Planned';
  const status = !listed ? (labelled === 'Active' ? 'Planned' : labelled)
    : listed.status === 'wip' ? 'Alpha'
    : isFullRelease(listed.version) ? 'Full release' : 'Beta';
  // "Status: Active" is no longer a column, so don't tag issues with it.
  for (const i of [g.epic, ...g.issues]) if (i?.status === 'Active') i.status = null;
  return { ...g, status, itch: /itch\.io/.test(fixed?.url || ''), issues: g.issues.sort((a, b) => a.n - b.n) };
}).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })); // alphabetical

mkdirSync('board', { recursive: true });
const total = out.reduce((n, g) => n + g.issues.length + (g.epic ? 1 : 0), 0);
writeFileSync('board/board.json', JSON.stringify({ updated: new Date().toISOString(), total, games: out }, null, 1) + '\n');
console.log(`board.json: ${out.length} games, ${total} open issues`);
