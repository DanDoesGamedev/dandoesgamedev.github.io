// Standard pause menu for every DDGD web game: a ☰ button during play (or Esc) opens
// Resume / Settings / Return to title / Quit game.
//
// Load it in <head>, before the game's scripts (it has to wrap the frame loop first):
//   <script src="/ddgd-menu.js"></script>
// Then tell it when the player is in gameplay:
//   window.DDGDMenu?.setup({ playing: () => state === 'play' });
// Title screens keep their own Quit link: <a class="ddgd-quit" href="/">Quit game</a>
//
// setup() options:
//   playing     () => bool. Required. The ☰ button shows only while true.
//   pausable    false for online games that cannot freeze (default true).
//   toTitle     how to get back to the title screen, if reloading the page doesn't (default: reload).
//   onPause, onResume   extra work a game needs (e.g. stop a wall-clock timer).
//   settings    [{ label: () => 'Sound: on', click: () => {}, close: false }]
//               close: true shuts the menu first (to open the game's own settings screen).
//   title       { text, blurb } for a game with no title screen of its own.
// The button sits top-left; move it with :root { --ddgd-menu-top / -left / -right }.
(() => {
  if (window.DDGDMenu) return;
  let opts = null, open = false, frozen = false, titleUp = false, view = 'main';
  let btn = null, layer = null;

  // --- freezing: hold animation frames and suspend audio while frozen ---
  const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window);
  const held = new Map(); // id -> callback waiting for resume
  const live = new Map(); // our id -> browser id
  let nextId = 1;
  const schedule = (id, cb) => live.set(id, raf(t => {
    live.delete(id);
    if (frozen) held.set(id, cb); else cb(t);
  }));
  window.requestAnimationFrame = cb => {
    const id = nextId++;
    if (frozen) held.set(id, cb); else schedule(id, cb);
    return id;
  };
  window.cancelAnimationFrame = id => {
    held.delete(id);
    if (live.has(id)) { caf(live.get(id)); live.delete(id); }
  };

  const audio = [], slept = new Set();
  for (const name of ['AudioContext', 'webkitAudioContext']) {
    const Real = window[name];
    if (Real) window[name] = class extends Real { constructor(...a) { super(...a); audio.push(this); } };
  }

  function freeze(on) {
    if (frozen === on) return;
    frozen = on;
    if (on) {
      for (const a of audio) if (a.state === 'running') { slept.add(a); a.suspend(); }
    } else {
      for (const a of slept) a.resume();
      slept.clear();
      for (const [id, cb] of held) schedule(id, cb);
      held.clear();
    }
  }

  // --- menu ---
  const css = `
.ddgd-quit{display:inline-block;box-sizing:border-box;min-width:120px;min-height:44px;padding:12px 20px;margin:8px 4px 0;
  font:600 15px/18px system-ui,sans-serif;text-align:center;text-decoration:none;color:inherit;border:1px solid currentColor;border-radius:8px;opacity:.85}
.ddgd-quit:hover,.ddgd-quit:focus-visible{opacity:1}
#ddgd-menu-btn{position:fixed;z-index:2147483000;width:44px;height:44px;padding:0;border:1px solid #22d3ee;border-radius:8px;
  top:calc(var(--ddgd-menu-top,10px) + env(safe-area-inset-top,0px));
  left:var(--ddgd-menu-left,calc(10px + env(safe-area-inset-left,0px)));right:var(--ddgd-menu-right,auto);
  background:#070b18cc;color:#22d3ee;font:22px/1 system-ui,sans-serif;cursor:pointer;touch-action:manipulation}
#ddgd-menu{position:fixed;inset:0;z-index:2147483001;display:flex;overflow:auto;padding:16px;background:#070b18e6;
  font:16px/1.4 system-ui,sans-serif;color:#e6ecff;text-align:center}
#ddgd-menu-btn[hidden],#ddgd-menu[hidden]{display:none}
#ddgd-menu .box{margin:auto;width:min(300px,100%);display:flex;flex-direction:column;gap:10px}
#ddgd-menu h2{margin:0 0 6px;font-size:24px;color:#e6ecff}
#ddgd-menu p{margin:0 0 6px;color:#aab4d4}
#ddgd-menu button,#ddgd-menu a{box-sizing:border-box;width:100%;min-height:48px;margin:0;padding:12px;border:1px solid #22d3ee;border-radius:8px;
  background:#0e1630;color:#e6ecff;font:600 16px/22px system-ui,sans-serif;text-align:center;text-decoration:none;cursor:pointer;opacity:1}
#ddgd-menu button:hover,#ddgd-menu a:hover,#ddgd-menu button:focus-visible,#ddgd-menu a:focus-visible{background:#16244a;outline:2px solid #22d3ee}`;

  function el(tag, text, onClick) {
    const e = document.createElement(tag);
    e.textContent = text;
    if (tag === 'button') e.type = 'button';
    if (onClick) e.addEventListener('click', onClick);
    return e;
  }

  function quitLink() {
    const a = el('a', 'Quit game');
    a.href = '/';
    return a;
  }

  function settingsItems() {
    const items = [...(opts.settings || [])];
    if (document.fullscreenEnabled) items.push({
      label: () => `Fullscreen: ${document.fullscreenElement ? 'on' : 'off'}`,
      click: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()),
    });
    return items;
  }

  function render() {
    const box = el('div', '');
    box.className = 'box';
    if (titleUp) {
      box.append(el('h2', opts.title.text || document.title));
      if (opts.title.blurb) box.append(el('p', opts.title.blurb));
      box.append(el('button', 'Play', play), quitLink());
    } else if (view === 'settings') {
      box.append(el('h2', 'Settings'));
      const items = settingsItems();
      if (!items.length) box.append(el('p', 'Nothing to change on this device.'));
      for (const item of items) {
        const b = el('button', item.label(), async () => {
          if (item.close) close();
          await item.click();
          if (!item.close) b.textContent = item.label();
        });
        box.append(b);
      }
      box.append(el('button', 'Back', () => { view = 'main'; render(); }));
    } else {
      box.append(el('h2', opts.pausable === false ? 'Menu' : 'Paused'));
      if (opts.pausable === false) box.append(el('p', 'The match carries on.'));
      box.append(
        el('button', 'Resume', close),
        el('button', 'Settings', () => { view = 'settings'; render(); }),
        el('button', 'Return to title', () => {
          if (!opts.toTitle) return location.assign(location.pathname);
          close();
          opts.toTitle();
        }),
        quitLink(),
      );
    }
    layer.replaceChildren(box);
    box.querySelector('button').focus({ preventScroll: true });
  }

  function show() {
    if (!opts || open || titleUp || !opts.playing()) return;
    open = true; view = 'main';
    if (opts.pausable !== false) { opts.onPause?.(); freeze(true); }
    layer.hidden = false; btn.hidden = true;
    render();
  }

  function close() {
    if (!open) return;
    open = false;
    layer.hidden = true;
    document.activeElement?.blur();
    if (opts.pausable !== false) { freeze(false); opts.onResume?.(); }
    sync();
  }

  function play() {
    titleUp = false;
    layer.hidden = true;
    document.activeElement?.blur();
    freeze(false);
    opts.onResume?.();
    sync();
  }

  function sync() {
    if (btn) btn.hidden = open || titleUp || !opts.playing();
  }

  // Registered before the game's own listeners, so an open menu swallows keys (keyup still passes).
  addEventListener('keydown', e => {
    if (!opts) return;
    if (open || titleUp) {
      e.stopImmediatePropagation();
      if (e.key === 'Escape' && open) { e.preventDefault(); close(); }
    } else if (e.key === 'Escape' && opts.playing()) {
      e.preventDefault();
      e.stopImmediatePropagation();
      show();
    }
  }, true);

  function mount() {
    const style = el('style', css);
    document.head.prepend(style); // first, so a game can restyle .ddgd-quit
  }
  if (document.head) mount();

  window.DDGDMenu = {
    setup(o) {
      const start = () => {
        opts = o;
        btn = el('button', '☰', show);
        btn.id = 'ddgd-menu-btn';
        btn.setAttribute('aria-label', 'Menu');
        layer = el('div', '');
        layer.id = 'ddgd-menu';
        layer.hidden = true;
        layer.setAttribute('role', 'dialog');
        layer.setAttribute('aria-modal', 'true');
        // Taps in the menu must not reach the game's window-level listeners.
        for (const type of ['pointerdown', 'mousedown', 'touchstart', 'click']) {
          layer.addEventListener(type, e => e.stopPropagation(), { passive: true });
          btn.addEventListener(type, e => { if (type !== 'click') e.stopPropagation(); }, { passive: true });
        }
        document.body.append(btn, layer);
        if (o.title) {
          titleUp = true;
          layer.hidden = false;
          freeze(true);
          o.onPause?.();
          render();
        }
        sync();
        setInterval(sync, 200);
      };
      if (document.body) start(); else addEventListener('DOMContentLoaded', start);
    },
    open: show,
    close,
    get isOpen() { return open || titleUp; },
  };
})();
