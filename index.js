/* Home carousel: DESIGN.md §9.1. Upgrades the static card grid (§10) in place: no markup is
   injected, cards are only positioned. Layout comes from index.css (html.js, set by shell.js).
   Keys (§8.2): ←/→ switch instantly, Enter opens the focused card. They stand down while the
   nav menu is open or the search box has text, so they never fight shell.js. */
/* Game filters: one shared state for the carousel and the games menu.
   Cards carry data-genre and data-caps (platforms marked "yes"); build-games.mjs writes them.
   Each `mount(el)` fills el with a bar; every bar and listener follows the one state. */
(() => {
  const all = [...document.querySelectorAll('.deck-item')];
  if (!all.length) return;
  const state = { genre: '', caps: new Set() };
  const CAPS = [['browser', 'Browser'], ['mobile', 'Mobile'], ['download', 'Download']];
  const genres = [...new Map(all.map(it => it.dataset.genre).filter(Boolean).map(g => [g.toLowerCase(), g])).values()]
    .sort((a, b) => a.localeCompare(b));
  const match = it => (!state.genre || (it.dataset.genre || '').toLowerCase() === state.genre.toLowerCase())
    && [...state.caps].every(c => (it.dataset.caps || '').split(' ').includes(c));
  const bars = [];
  const count = () => all.filter(match).length;
  const sync = () => {
    const n = count();
    for (const b of bars) {
      b.sel.value = state.genre;
      b.chips.forEach(([c, btn]) => btn.setAttribute('aria-pressed', String(state.caps.has(c))));
      b.out.textContent = `${n} of ${all.length}`;
      b.clear.hidden = !state.genre && !state.caps.size;
    }
    document.dispatchEvent(new CustomEvent('ddgd-filter'));
  };
  const reset = () => { state.genre = ''; state.caps.clear(); sync(); };
  function mount(host) {
    const el = document.createElement('div');
    el.className = 'gd-filters';
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Filter games');
    const sel = document.createElement('select');
    sel.className = 'gd-filter-genre';
    sel.setAttribute('aria-label', 'Genre');
    sel.append(new Option('All genres', ''), ...genres.map(g => new Option(g, g)));
    sel.addEventListener('change', () => { state.genre = sel.value; sync(); });
    el.append(sel);
    const chips = CAPS.map(([c, label]) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gd-chip';
      btn.textContent = label;
      btn.addEventListener('click', () => { state.caps.has(c) ? state.caps.delete(c) : state.caps.add(c); sync(); });
      el.append(btn);
      return [c, btn];
    });
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'gd-chip gd-chip-clear';
    clear.textContent = 'Clear';
    clear.addEventListener('click', reset);
    const out = document.createElement('span');
    out.className = 'gd-filter-count';
    out.setAttribute('aria-live', 'polite');
    el.append(clear, out);
    host.append(el);
    bars.push({ sel, chips, clear, out });
    sync();
  }
  window.ddgdFilter = { match, mount, reset };
})();

(() => {
  const deck = document.querySelector('.deck');
  if (!deck) return;
  if (window.ddgdFilter) {
    const host = document.createElement('div');
    host.className = 'deck-filters';
    deck.before(host);
    window.ddgdFilter.mount(host);
    const none = document.createElement('p');
    none.className = 'deck-none';
    none.textContent = 'No games match these filters.';
    deck.append(none);
  }

  const root = document.documentElement;
  const allItems = [...deck.querySelectorAll('.deck-item')];
  let items = allItems;        // the cards passing the filter (index.js filter module); all by default
  let cards = items.map(it => it.querySelector('.deck-card'));
  let N = items.length;
  const autoBox = deck.querySelector('.deck-auto input');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const STEP_RATIO = 1.1;      // = --step / --cw in index.css
  const EDGE = 0.1;            // autoscroll zone: left/right 10% of the window
  const AUTO_MIN = 0.3;        // cards/s at the inner edge of the zone
  const AUTO_MAX = 3;          // cards/s at the window edge
  const SPRING_K = 180;        // settle spring: "drag, then flick" into the centre
  const SPRING_C = 22;

  let pos = 0;                 // continuous, unbounded; card i is centred when pos ≡ i (mod N)
  let vel = 0;                 // cards/s
  let target = 0;
  let mode = 'idle';           // idle | spring | auto
  let focus = -1;
  let step = 1;                // px per card
  let raf = 0;
  let last = 0;

  const mod = (a, n) => ((a % n) + n) % n;
  const wrap = o => mod(o + N / 2, N) - N / 2;  // offset in [-N/2, N/2)
  // Remembers the focused card (by link) across visits; storage can throw or be absent
  const store = {
    key: 'ddgd-hub-card',
    get() { try { return localStorage.getItem(this.key); } catch (_) { return null; } },
    set(v) { try { localStorage.setItem(this.key, v); } catch (_) { /* private mode etc. */ } },
  };
  const navOpen = () => !!document.querySelector('.shell-nav[open]');
  const searching = () => root.classList.contains('shell-searching');

  function measure() {
    if (!N) return;
    step = cards[0].offsetWidth * STEP_RATIO || 1;
  }

  function render() {
    if (!N) return;
    items.forEach((it, i) => {
      const o = wrap(i - pos);
      const d = Math.abs(o);
      // Fade with distance; reaches 0 at 2 cards out, where a card wraps to the other side
      const a = d <= 1 ? 1 - 0.45 * d : Math.max(0, 0.55 * (2 - d));
      it.style.setProperty('--o', o.toFixed(4));
      it.style.setProperty('--d', d.toFixed(4));
      it.style.setProperty('--a', a.toFixed(3));
      it.style.zIndex = String(100 - Math.round(d * 10));
      it.style.pointerEvents = a < 0.05 ? 'none' : '';
    });
    const f = mod(Math.round(pos), N);
    if (f !== focus) setFocus(f);
    deck.classList.toggle('is-off-centre', Math.abs(pos - Math.round(pos)) > 0.12);
  }

  /* Backdrop: one layer per gameplay frame per card (else a hue gradient); the focused card's
     current frame fades in. Cards with several frames crossfade every SHOT_MS while focused. */
  const SHOT_MS = 4500;
  const backdrop = document.querySelector('.backdrop');
  const allArts = allItems.map(it => [...it.querySelectorAll('.deck-art')]);
  let arts = allArts;
  const allLayers = allItems.map((it, i) => {
    const srcs = allArts[i].map(a => a.getAttribute('src'));
    const bgs = srcs.length ? srcs.map(src => `url("${src}")`)
      : [`linear-gradient(135deg, hsl(${(i * 67 + 200) % 360} 55% 28%), var(--bg-2))`];
    return bgs.map(bg => {
      const el = document.createElement('div');
      el.className = 'backdrop-layer' + (bgs.length > 1 ? ' is-shot' : '');
      el.style.backgroundImage = bg;
      if (backdrop) backdrop.appendChild(el);
      return el;
    });
  });
  let layers = allLayers;
  let shot = 0, shotTimer = 0;
  function showShot(f, k) {
    shot = k;
    layers.forEach((ls, i) => ls.forEach((l, j) => l.classList.toggle('on', i === f && j === k)));
    arts[f].forEach((a, j) => { if (j) a.classList.toggle('is-shown', j === k); });
  }
  function startShots(f) {
    clearInterval(shotTimer);
    arts.forEach((as, i) => { if (i !== f) as.forEach(a => a.classList.remove('is-shown')); });
    showShot(f, 0);
    if (layers[f].length < 2 || reduce.matches) return;
    shotTimer = setInterval(() => {
      if (document.hidden || focus !== f) return;
      arts[f].forEach(a => { if (a.loading === 'lazy') a.loading = 'eager'; });
      showShot(f, (shot + 1) % layers[f].length);
    }, SHOT_MS);
  }

  function setFocus(f) {
    focus = f;
    store.set(cards[f].getAttribute('href'));
    startShots(f);
    items.forEach((it, i) => {
      const on = i === f;
      it.classList.toggle('is-focus', on);
      cards[i].classList.toggle('ring-signature', on); // signature ring: focused card only
      it.setAttribute('aria-label', `${i + 1} of ${N}`);
    });
  }

  /* ---------- Motion ---------- */
  function stop() {
    mode = 'idle';
    vel = 0;
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (mode === 'spring') {
      vel += (SPRING_K * (target - pos) - SPRING_C * vel) * dt;
      pos += vel * dt;
      if (Math.abs(target - pos) < 0.001 && Math.abs(vel) < 0.02) {
        pos = target;
        stop();
      }
    } else if (mode === 'auto') {
      const want = autoSpeed();
      if (want === 0) {
        settle();
      } else {
        vel += (want - vel) * Math.min(1, dt * 8); // ease into the ramp, no jolt
        pos += vel * dt;
      }
    }
    render();
    raf = mode === 'idle' ? 0 : requestAnimationFrame(tick);
  }

  function run() {
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function springTo(t) {
    target = t;
    if (reduce.matches) {
      pos = t;
      stop();
      render();
      return;
    }
    mode = 'spring';
    run();
  }

  // Off-centre: carry current momentum (capped at one extra card), then spring into the middle
  // `from`: where a drag started; a deliberate drag (> 20% of a card) always moves on one card
  // unless the release flicks back against it.
  function settle(from) {
    const push = Math.max(-0.6, Math.min(0.6, vel * 0.2));
    let t = Math.round(pos + push);
    if (from !== undefined) {
      const moved = pos - from;
      const home = Math.round(from);
      if (t === home && Math.abs(moved) > 0.2 && vel * moved >= 0) t = home + Math.sign(moved);
    }
    springTo(t);
  }

  // Shortest way round to card i
  function goTo(i) {
    const base = Math.round(pos);
    springTo(base + wrap(i - base));
  }

  // ←/→: instant switch
  function jump(dir) {
    const base = mode === 'spring' ? target : Math.round(pos);
    pos = base + dir;
    stop();
    render();
  }

  function jumpTo(i) {
    const base = Math.round(pos);
    pos = base + wrap(i - base);
    stop();
    render();
  }

  /* ---------- Drag / swipe (pointer events; touch-action: pan-y keeps vertical scroll) ---------- */
  let drag = null;
  let dragged = false;

  deck.addEventListener('pointerdown', e => {
    if (e.button !== 0 || navOpen() || e.target.closest('.deck-auto')) return;
    dragged = false;
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, pos0: pos, lastX: e.clientX, lastT: e.timeStamp, v: 0, on: false };
  });

  deck.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0;
    if (!drag.on) {
      if (Math.abs(dx) < 6) return;
      if (Math.abs(e.clientY - drag.y0) > Math.abs(dx)) { drag = null; return; }
      drag.on = dragged = true;
      drag.pos0 = pos; // catch the carousel where it is
      stop();
      deck.classList.add('is-dragging');
      try { deck.setPointerCapture(e.pointerId); } catch (_) { /* pointer already gone */ }
      return;
    }
    pos = drag.pos0 - (e.clientX - drag.x0) / step;
    const dt = (e.timeStamp - drag.lastT) / 1000;
    if (dt > 0) drag.v = drag.v * 0.5 + (-(e.clientX - drag.lastX) / step / dt) * 0.5;
    drag.lastX = e.clientX;
    drag.lastT = e.timeStamp;
    render();
  });

  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (!d.on) return;
    deck.classList.remove('is-dragging');
    vel = e.timeStamp - d.lastT > 80 ? 0 : d.v; // paused before release = no flick
    settle(d.pos0);
  }
  deck.addEventListener('pointerup', endDrag);
  deck.addEventListener('pointercancel', endDrag);
  deck.addEventListener('dragstart', e => e.preventDefault()); // no native link/image drag
  // Mouse presses don't move focus to a card, so search keeps focus and ←/→/Enter keep working
  deck.addEventListener('mousedown', e => {
    if (!e.target.closest('.deck-auto')) e.preventDefault();
  });

  // Click: after a drag, swallow it; on a side card, bring it to the centre instead of opening it
  deck.addEventListener('click', e => {
    if (dragged) {
      dragged = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const it = e.target.closest('.deck-item');
    if (!it || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    const i = items.indexOf(it);
    if (i !== focus) {
      e.preventDefault();
      goTo(i);
    }
  }, true);

  /* ---------- Wheel / touchpad = controlled scroll ---------- */
  let wheelTimer = 0;
  let wheelV = 0;
  let wheelT = 0;
  deck.addEventListener('wheel', e => {
    // Mouse wheel (vertical) and touchpad (horizontal) both scroll the carousel
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (!d) return;
    e.preventDefault(); // also stops browser back/forward swipe
    const px = e.deltaMode === 1 ? d * 16 : d;
    const dc = px / step;
    const dt = (e.timeStamp - wheelT) / 1000;
    wheelV = dt > 0 && dt < 0.1 ? dc / dt : 0;
    wheelT = e.timeStamp;
    if (mode !== 'idle') stop();
    pos += dc;
    render();
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => { vel = wheelV * 0.5; settle(); }, 120);
  }, { passive: false });

  /* ---------- Autoscroll (toggle; mouse only) ---------- */
  let cursor = null;

  function autoSpeed() {
    if (!autoBox || !autoBox.checked || !cursor || drag || reduce.matches || navOpen() || searching()) return 0;
    const r = deck.getBoundingClientRect();
    if (!N) return 0;
    const top = r.top + items[0].offsetTop + cards[0].offsetTop; // card band (layout, not transformed)
    if (cursor.y < top || cursor.y > top + cards[0].offsetHeight) return 0;
    const w = window.innerWidth;
    const zone = w * EDGE;
    let t;
    let dir;
    if (cursor.x < zone) { t = 1 - cursor.x / zone; dir = -1; }
    else if (cursor.x > w - zone) { t = 1 - (w - cursor.x) / zone; dir = 1; }
    else return 0;
    return dir * (AUTO_MIN + (AUTO_MAX - AUTO_MIN) * t ** 3); // only fast right at the edge
  }

  function maybeAuto() {
    if (mode !== 'auto' && autoSpeed() !== 0) {
      mode = 'auto';
      run();
    }
  }

  document.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    cursor = { x: e.clientX, y: e.clientY };
    maybeAuto();
  }, { passive: true });
  document.addEventListener('mouseleave', () => { cursor = null; });
  window.addEventListener('blur', () => { cursor = null; });

  if (autoBox) {
    autoBox.checked = new URLSearchParams(location.search).get('autoscroll') === 'true';
    autoBox.addEventListener('change', maybeAuto);
  }

  /* ---------- Keyboard ---------- */
  const t0 = e => e.target;
  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const vert = e.key === 'ArrowUp' || e.key === 'ArrowDown';
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Enter' && !vert) return;
    if (navOpen() || searching() || !N) return;
    // ↑ from the carousel goes to the HOME button; ↓ from it comes back to the focused card
    if (vert) {
      const home = document.querySelector('.gd-home');
      if (!home) return;
      if (e.key === 'ArrowUp' && t0(e) !== home) { e.preventDefault(); home.focus(); }
      else if (e.key === 'ArrowDown' && t0(e) === home) { e.preventDefault(); cards[focus].focus({ preventScroll: true }); }
      return;
    }
    const t = e.target;
    if (t.closest && t.closest('.gd-bar')) return;           // on the bar: ←/→/Enter stay native
    const inSearch = t.matches && t.matches('.shell-search input');
    if (inSearch && t.value) return;                       // typing a query: arrows move the caret
    const onPage = t === document.body || t === root;
    const inDeck = t.closest && t.closest('.deck');
    if (!inSearch && !onPage) {
      if (e.key === 'Enter' || !inDeck) return;            // links/buttons keep native Enter
    }
    e.preventDefault();
    if (e.key === 'Enter') {
      location.href = cards[focus].href;
      return;
    }
    jump(e.key === 'ArrowRight' ? 1 : -1);
    if (t.closest && t.closest('.deck-card')) cards[focus].focus({ preventScroll: true });
  });

  // Tabbing onto a card centres it
  deck.addEventListener('focusin', e => {
    const card = e.target.closest('.deck-card');
    if (!card || !card.matches(':focus-visible')) return;
    const i = cards.indexOf(card);
    if (i !== focus) jumpTo(i);
  });

  window.addEventListener('resize', () => { measure(); render(); });

  // Filter: keep the matching cards, hide the rest, stay on the focused card if it still matches
  function applyFilter() {
    const cur = cards[focus] && cards[focus].getAttribute('href');
    items = allItems.filter(window.ddgdFilter.match);
    cards = items.map(it => it.querySelector('.deck-card'));
    N = items.length;
    arts = items.map(it => allArts[allItems.indexOf(it)]);
    layers = items.map(it => allLayers[allItems.indexOf(it)]);
    allItems.forEach(it => it.classList.toggle('is-filtered', !items.includes(it)));
    deck.classList.toggle('is-empty', !N);
    stop();
    clearInterval(shotTimer);
    focus = -1;
    allLayers.forEach(ls => ls.forEach(l => l.classList.remove('on')));
    if (!N) return;
    pos = target = Math.max(0, cards.findIndex(c => c.getAttribute('href') === cur));
    measure();
    render();
  }
  document.addEventListener('ddgd-filter', applyFilter);

  // Back on the hub: start on the card you last looked at (or launched from the menu)
  const saved = cards.findIndex(c => c.getAttribute('href') === store.get());

  // Links to one game: /#thesnowmen or /?carousel=thesnowmen. Matches the title or the last part of
  // the game's address (minus .io), ignoring case, spaces and punctuation. Unknown name = no effect.
  const key = s => s.toLowerCase().replace(/%20|[^a-z0-9]/g, '');
  function linkedCard(name) {
    const want = key(name || '');
    if (!want) return -1;
    const byTitle = cards.findIndex(c => key(c.querySelector('.deck-title').textContent) === want);
    if (byTitle >= 0) return byTitle;
    return cards.findIndex(c => key(c.pathname.split('/').filter(Boolean).pop().replace(/\.io$/, '')) === want);
  }
  const linked = linkedCard(new URLSearchParams(location.search).get('carousel') || location.hash.slice(1));
  // A link beats the remembered card, except on browser Back: that returns to where you were
  const nav = performance.getEntriesByType('navigation')[0];
  const wentBack = !!nav && nav.type === 'back_forward' && saved >= 0;
  const start = linked >= 0 && !wentBack ? linked : saved;
  if (start > 0) pos = target = start;

  // The # changed while the page is open. Filters could be hiding the game, so clear them first
  window.addEventListener('hashchange', () => {
    const name = location.hash.slice(1);
    if (linkedCard(name) < 0 && N < allItems.length) window.ddgdFilter.reset();
    const i = linkedCard(name);
    if (i >= 0) goTo(i);
  });

  measure();
  render();
  deck.classList.add('is-ready');
})();

/* Games menu (☰ in the top bar): a scrollable grid of the carousel's games.
   <details> does open/close natively; this fills the grid and adds Close, Esc and click-outside. */
(() => {
  const nav = document.querySelector('.gd-nav');
  const grid = nav && nav.querySelector('.gd-drop-grid');
  if (!grid) return;
  const summary = nav.querySelector('summary');
  const empty = document.createElement('p');
  empty.className = 'gd-empty';
  empty.textContent = 'No games match these filters.';
  empty.hidden = true;
  if (window.ddgdFilter) {
    window.ddgdFilter.mount(grid.parentNode.insertBefore(document.createElement('div'), grid));
    grid.after(empty);
  }

  for (const item of document.querySelectorAll('.deck .deck-item')) {
    const card = item.querySelector('.deck-card');
    const art = item.querySelector('.deck-art');
    const tag = item.querySelector('.deck-tag');
    const ext = item.querySelector('.deck-ext');
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.className = 'gd-pick';
    a.href = card.getAttribute('href');
    if (art) {
      const img = document.createElement('img');
      img.className = 'gd-pick-art';
      img.src = art.getAttribute('src');
      img.alt = '';
      img.loading = 'lazy';
      a.append(img);
    } else {
      const ph = document.createElement('span');
      ph.className = 'gd-pick-art';
      a.append(ph);
    }
    const title = document.createElement('span');
    title.className = 'gd-pick-title';
    title.textContent = card.querySelector('.deck-title').textContent;
    a.append(title);
    if (tag) {
      const t = document.createElement('span');
      t.className = 'gd-pick-tag';
      t.textContent = tag.textContent;
      a.append(t);
    }
    if (ext) a.append(ext.cloneNode(true));
    // Launching from the menu also becomes the carousel's remembered position
    a.addEventListener('click', () => {
      try { localStorage.setItem('ddgd-hub-card', a.getAttribute('href')); } catch (_) { /* ignore */ }
    });
    li.append(a);
    li._item = item;
    grid.append(li);
  }
  const showMatches = () => {
    let n = 0;
    for (const li of grid.children) { li.hidden = !window.ddgdFilter.match(li._item); if (!li.hidden) n++; }
    empty.hidden = n > 0;
    grid.hidden = n === 0;
  };
  if (window.ddgdFilter) document.addEventListener('ddgd-filter', showMatches);

  const close = refocus => {
    nav.open = false;
    if (refocus) summary.focus();
  };
  nav.querySelector('.gd-drop-close').addEventListener('click', () => close(true));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && nav.open) { e.preventDefault(); close(true); }
  });
  document.addEventListener('pointerdown', e => {
    if (nav.open && !nav.contains(e.target)) close(false);
  });
  nav.addEventListener('toggle', () => { if (nav.open) grid.scrollTop = 0; });
})();

/* In-development strip: clone the items once so the scroll can wrap without a gap.
   Clones are hidden from assistive tech and the tab order.
   Auto-advances ~40px/s (not with reduced motion); pauses on hover, focus and drag.
   Mouse drag, horizontal wheel/touchpad and touch swipe all scroll it. */
(() => {
  const win = document.querySelector('.wip-window');
  const track = document.querySelector('.wip-track');
  if (!win || !track || !track.children.length) return;
  for (const li of [...track.children]) {
    const c = li.cloneNode(true);
    c.setAttribute('aria-hidden', 'true');
    c.querySelectorAll('a').forEach(a => a.setAttribute('tabindex', '-1'));
    track.appendChild(c);
  }
  const SPEED = 40; // px per second
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const half = () => track.scrollWidth / 2;
  let x = 0;          // fractional position (scrollLeft rounds to whole pixels)
  let hover = false;
  let drag = null;
  let dragged = false;

  // Keep the position inside the first copy of the list so it loops both ways
  win.addEventListener('scroll', () => {
    const h = half();
    if (h > 0 && win.scrollLeft >= h) win.scrollLeft -= h;
    else if (h > 0 && win.scrollLeft <= 0 && drag) win.scrollLeft += h;
    if (!drag) x = win.scrollLeft;
  }, { passive: true });

  win.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hover = true; });
  win.addEventListener('pointerleave', () => { hover = false; });

  // Mouse drag (touch uses the browser's own swipe scrolling)
  win.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    drag = { id: e.pointerId, lastX: e.clientX, on: false, x0: e.clientX };
    dragged = false;
  });
  win.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.on) {
      if (Math.abs(e.clientX - drag.x0) < 4) return;
      drag.on = dragged = true;
      win.classList.add('is-dragging');
      try { win.setPointerCapture(e.pointerId); } catch (_) { /* pointer already gone */ }
    }
    win.scrollLeft -= e.clientX - drag.lastX; // relative moves survive the wrap
    drag.lastX = e.clientX;
  });
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    win.classList.remove('is-dragging');
    x = win.scrollLeft;
  };
  win.addEventListener('pointerup', endDrag);
  win.addEventListener('pointercancel', endDrag);
  win.addEventListener('dragstart', e => e.preventDefault()); // no native link drag
  win.addEventListener('click', e => {
    if (!dragged) return;
    dragged = false;
    e.preventDefault();
    e.stopPropagation();
  }, true);

  let last = 0;
  const tick = t => {
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
    last = t;
    if (!still.matches && !hover && !drag && !win.querySelector(':focus-visible')) { // keyboard focus pauses; mouse focus doesn't
      x += SPEED * dt;
      if (x >= half()) x -= half();
      win.scrollLeft = x;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})();

/* Platform support icons: one shared tooltip. Mouse/keyboard: shows while hovered/focused.
   Touch/pen: tap shows it, fades after 2s. */
(() => {
  const btns = [...document.querySelectorAll('.deck-support .sup')];
  if (!btns.length) return;
  const tip = document.createElement('div');
  tip.className = 'sup-tip';
  tip.setAttribute('aria-hidden', 'true'); // buttons already carry the text as aria-label
  document.body.append(tip);
  let timer = 0;
  const hide = () => { clearTimeout(timer); tip.classList.remove('on'); };
  const show = b => {
    clearTimeout(timer);
    tip.textContent = b.dataset.tip;
    const r = b.getBoundingClientRect();
    const w = tip.offsetWidth;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    tip.style.top = r.bottom + 6 + 'px';
    tip.classList.add('on');
  };
  for (const b of btns) {
    b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') show(b); });
    b.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) show(b); });
    b.addEventListener('blur', hide);
    b.addEventListener('click', e => {
      e.stopPropagation();
      if (e.detail === 0 && b.matches(':focus-visible')) return; // keyboard: focus already showed it
      show(b);
      if (!matchMedia('(hover: hover)').matches || e.pointerType === 'touch') timer = setTimeout(hide, 2000);
    });
  }
  addEventListener('scroll', hide, { passive: true });
  addEventListener('resize', hide);
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.sup')) hide(); });
})();
