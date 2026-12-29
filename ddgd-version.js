// Tiny "Title v1.0" badge, bottom-right, on every DDGD game page.
// Reads title and version from the game's own ddgd.json (served beside its index.html).
// Add to a game's index.html:  <script src="/ddgd-version.js" defer></script>
// Clear of a fixed element:     :root { --ddgd-version-bottom: 40px; }
// Clear of a bottom bar:        <div id="hud" data-ddgd-bottom-bar> (tracks its height)
(async () => {
  if (document.getElementById('ddgd-version') || window.__ddgdVersion) return; // script tag included twice: one badge only
  window.__ddgdVersion = true;
  try {
    const res = await fetch(new URL('ddgd.json', document.baseURI), { cache: 'no-cache' });
    if (!res.ok) return;
    const m = await res.json();
    if (!m.version) return;
    const el = document.createElement('div');
    el.id = 'ddgd-version';
    // Same rule as .github/scripts/stage.mjs: only 1.0.0+ (three numbers) is a full release.
      const v = String(m.version);
      const shown = /^[1-9]\d*\.\d+\.\d+$/.test(v) || v.startsWith('0.') ? v : `0.${v}`;
      el.textContent = `${m.title} v${shown}`;
    el.style.cssText = [
      'position:fixed',
      'right:calc(6px + env(safe-area-inset-right, 0px))',
      'bottom:calc(var(--ddgd-version-bottom, 4px) + env(safe-area-inset-bottom, 0px))',
      'z-index:2147483647',
      'font:10px/1 ui-monospace, SFMono-Regular, Menlo, monospace',
      'color:#fff',
      'opacity:.55',
      'text-shadow:0 0 2px #000, 0 0 2px #000',
      'pointer-events:none',
      'user-select:none',
      'white-space:nowrap',
    ].join(';');
    document.body.appendChild(el);
    // Bottom bar whose height changes (wraps on phones): mark it data-ddgd-bottom-bar and the badge rides above it.
    const bar = document.querySelector('[data-ddgd-bottom-bar]');
    if (bar && window.ResizeObserver) {
      new ResizeObserver(() => { el.style.bottom = bar.offsetHeight ? `${bar.offsetHeight + 4}px` : ''; }).observe(bar);
    }
  } catch { /* no badge is fine */ }
})();
