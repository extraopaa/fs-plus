// Page du Compagnon de bureau : un personnage de l'application (feuilles pets-v2 3×3)
// posé sur le bureau, qui suit l'activité de l'IA. Parle au Rust (companion.rs) en JSON.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const petEl = $('pet');
  const petBody = $('pet-body');
  const baseEl = $('pet-base');
  const reactEl = $('pet-react');
  const bubbleEl = $('bubble');
  const bubbleText = $('bubble-text');
  const menuEl = $('menu');

  const STATES = ['idle', 'reflexion', 'travail', 'termine', 'erreur'];
  // Feuille directions : 0 haut-gauche, 1 haut, 2 haut-droite, 3 gauche, 4 centre, 5 droite,
  // 6 bas-gauche, 7 bas, 8 bas-droite. Feuille reactions : 0 clignement, 1 cœur, 2 étincelles,
  // 3 surpris, 4 clin d'œil, 5 timide, 6 endormi, 7 étourdi, 8 ravi.
  const DIR = { upLeft: 0, up: 1, upRight: 2, left: 3, center: 4, right: 5, downLeft: 6, down: 7, downRight: 8 };
  const BOOP_FRAMES = [1, 2, 8];

  const cfg = { pet: 'bear', size: 120, bubbles: true, lang: 'fr', state: 'idle', bubble: '', tone: 'info' };
  const sheets = new Map(); // pet -> { directions, reactions } (base64 webp)
  const shown = { pet: '' }; // pet dont les feuilles sont affichées
  let dirFrame = DIR.center;
  let pulseFrame = null;
  let pulseTimer = 0;
  let boopFrame = null;
  let boopTimers = [];
  let boopCount = 0;
  let boopAt = 0;
  let idleExprFrame = null;
  let idleExprEnd = 0;
  let idleTimer = 0;
  let menuOpen = false;
  let dragging = false;
  let dragMoved = false;
  let dragId = null;
  let downX = 0;
  let downY = 0;
  let lastX = 0;
  let lastY = 0;
  let regionPending = false;
  let lastRegion = '';

  function post(obj) {
    try {
      if (window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === 'function') {
        window.chrome.webview.postMessage(JSON.stringify(obj));
      }
    } catch (_) {
      // Rien à faire.
    }
  }

  function log(msg) {
    post({ t: 'log', msg: String(msg).slice(0, 400) });
  }

  function clampSize(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 120;
    return Math.min(280, Math.max(64, Math.round(n)));
  }

  // --- Feuilles et affichage du personnage -------------------------------------------------

  function sheetFor(pet) {
    const s = sheets.get(pet);
    return s && s.directions && s.reactions ? s : null;
  }

  function spriteVisible() {
    return Boolean(shown.pet) && Boolean(sheetFor(shown.pet));
  }

  function setFrame(el, index) {
    const col = index % 3;
    const row = Math.floor(index / 3);
    el.style.backgroundPosition = `${col * 50}% ${row * 50}%`;
  }

  function applySheets() {
    const next = sheetFor(cfg.pet);
    if (next && shown.pet !== cfg.pet) {
      baseEl.style.backgroundImage = `url(data:image/webp;base64,${next.directions})`;
      reactEl.style.backgroundImage = `url(data:image/webp;base64,${next.reactions})`;
      shown.pet = cfg.pet;
    }
    if (!sheetFor(shown.pet)) shown.pet = '';
    render();
    scheduleRegion();
  }

  function render() {
    const visible = spriteVisible();
    petEl.style.visibility = visible ? 'visible' : 'hidden';
    let react = null;
    if (visible) {
      if (pulseFrame !== null) react = pulseFrame;
      else if (boopFrame !== null) react = boopFrame;
      else if (cfg.state === 'reflexion') react = 2;
      else if (cfg.state === 'travail') react = 5;
      else if (cfg.state === 'termine') react = 8;
      else if (cfg.state === 'erreur') react = 3;
      else if (idleExprFrame !== null) react = idleExprFrame;
    }
    baseEl.style.opacity = react === null ? '1' : '0';
    reactEl.style.opacity = react === null ? '0' : '1';
    setFrame(baseEl, dirFrame);
    if (react !== null) setFrame(reactEl, react);
  }

  // --- Animations -----------------------------------------------------------------------------

  function animateBoop() {
    try {
      if (typeof petBody.animate === 'function') {
        petBody.animate(
          [
            { transform: 'scale(1, 1)', easing: 'ease-in' },
            { transform: 'scale(1.10, 0.86)', offset: 0.18, easing: 'ease-out' },
            { transform: 'scale(0.95, 1.08)', offset: 0.45, easing: 'ease-in-out' },
            { transform: 'scale(1.03, 0.97)', offset: 0.72, easing: 'ease-in-out' },
            { transform: 'scale(1, 1)' },
          ],
          { duration: 420, easing: 'linear' },
        );
      }
    } catch (_) {
      // Animation facultative.
    }
  }

  // --- États ----------------------------------------------------------------------------------

  function stopIdleExpr() {
    idleExprFrame = null;
    clearTimeout(idleExprEnd);
    idleExprEnd = 0;
  }

  function playIdleExpr() {
    const pool = [0, 4, 6, 8];
    const frame = pool[Math.floor(Math.random() * pool.length)];
    stopIdleExpr();
    idleExprFrame = frame;
    idleExprEnd = setTimeout(() => {
      idleExprFrame = null;
      idleExprEnd = 0;
      render();
    }, frame === 0 ? 200 : 1100);
    render();
  }

  function scheduleIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = 0;
      if (cfg.state === 'idle' && pulseFrame === null && boopFrame === null && !dragging && idleExprFrame === null) {
        playIdleExpr();
      }
      scheduleIdle();
    }, 18000 + Math.random() * 17000);
  }

  function applyState(prev) {
    const st = STATES.includes(cfg.state) ? cfg.state : 'idle';
    if (st !== 'idle') {
      stopIdleExpr();
      dirFrame = DIR.center;
    }
    petBody.className = `state-${st}`;
    if (st !== prev && (st === 'termine' || st === 'erreur')) {
      // Relance l'animation une fois même si la classe était déjà posée.
      petBody.style.animation = 'none';
      void petBody.offsetWidth;
      petBody.style.animation = '';
    }
    if (st === 'idle' && prev !== 'idle') {
      scheduleIdle();
    }
    render();
  }

  function setState(msg) {
    const prev = cfg.state;
    if (typeof msg.state === 'string' && STATES.includes(msg.state)) cfg.state = msg.state;
    if (typeof msg.bubble === 'string') cfg.bubble = msg.bubble;
    if (typeof msg.tone === 'string') cfg.tone = msg.tone;
    applyState(prev);
    applyBubble();
    render();
    scheduleRegion();
  }

  function pulse(frame) {
    const n = Number(frame);
    if (n !== 1 && n !== 4) return;
    stopIdleExpr();
    pulseFrame = n;
    clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => {
      pulseFrame = null;
      pulseTimer = 0;
      render();
    }, 1100);
    animateBoop();
    render();
  }

  function boop() {
    if (!spriteVisible()) return;
    stopIdleExpr();
    closeMenu();
    for (const t of boopTimers) clearTimeout(t);
    boopTimers = [];
    const now = Date.now();
    boopCount = now - boopAt < 1600 ? boopCount + 1 : 1;
    boopAt = now;
    animateBoop();
    if (boopCount >= 4) {
      boopCount = 0;
      boopFrame = 7;
      boopTimers.push(setTimeout(() => {
        boopFrame = null;
        render();
      }, 1600));
      render();
      return;
    }
    boopFrame = 0;
    render();
    const frame = BOOP_FRAMES[(boopCount - 1) % BOOP_FRAMES.length];
    boopTimers.push(setTimeout(() => {
      boopFrame = frame;
      render();
    }, 120));
    boopTimers.push(setTimeout(() => {
      boopFrame = null;
      render();
    }, 560));
  }

  // --- Bulle ----------------------------------------------------------------------------------

  function positionBubble() {
    bubbleEl.style.bottom = `${14 + cfg.size + 12}px`;
  }

  function applyBubble() {
    const text = String(cfg.bubble || '');
    const show = Boolean(cfg.bubbles && text);
    if (show && bubbleText.textContent !== text) bubbleText.textContent = text;
    bubbleEl.dataset.tone = cfg.tone || 'info';
    bubbleEl.hidden = !show;
    positionBubble();
    scheduleRegion();
  }

  // --- Configuration --------------------------------------------------------------------------

  function applyConfig(c) {
    const prevState = cfg.state;
    const prevLang = cfg.lang;
    const prevPet = cfg.pet;
    const prevSize = cfg.size;
    const prevBubbles = cfg.bubbles;
    if (typeof c.pet === 'string' && c.pet) cfg.pet = c.pet;
    if (c.size !== undefined) cfg.size = clampSize(c.size);
    if (c.bubbles !== undefined) cfg.bubbles = c.bubbles !== false;
    if (c.lang === 'en' || c.lang === 'fr') cfg.lang = c.lang;
    if (typeof c.state === 'string' && STATES.includes(c.state)) cfg.state = c.state;
    if (typeof c.bubble === 'string') cfg.bubble = c.bubble;
    if (typeof c.tone === 'string') cfg.tone = c.tone;
    if (cfg.lang !== document.documentElement.lang) document.documentElement.lang = cfg.lang;
    if (cfg.lang !== prevLang || cfg.size !== prevSize || cfg.pet !== prevPet || cfg.bubbles !== prevBubbles) closeMenu();
    petEl.style.width = `${cfg.size}px`;
    petEl.style.height = `${cfg.size}px`;
    positionBubble();
    applySheets();
    applyState(prevState);
    applyBubble();
    render();
    scheduleRegion();
  }

  // --- Regard vers le pointeur ---------------------------------------------------------------

  function lookAt(x, y) {
    if (cfg.state !== 'idle' || dragging || menuOpen || pulseFrame !== null || boopFrame !== null || idleExprFrame !== null) return;
    const r = petEl.getBoundingClientRect();
    if (r.width <= 0) return;
    const dx = x - (r.left + r.width / 2);
    const dy = y - (r.top + r.height * 0.62);
    let next;
    if (Math.hypot(dx, dy) < 26) next = DIR.center;
    else {
      const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (deg >= -22.5 && deg < 22.5) next = DIR.right;
      else if (deg >= 22.5 && deg < 67.5) next = DIR.downRight;
      else if (deg >= 67.5 && deg < 112.5) next = DIR.down;
      else if (deg >= 112.5 && deg < 157.5) next = DIR.downLeft;
      else if (deg >= 157.5 || deg < -157.5) next = DIR.left;
      else if (deg >= -157.5 && deg < -112.5) next = DIR.upLeft;
      else if (deg >= -112.5 && deg < -67.5) next = DIR.up;
      else next = DIR.upRight;
    }
    if (next !== dirFrame) {
      dirFrame = next;
      render();
    }
  }

  function lookCenter() {
    if (cfg.state === 'idle' && dirFrame !== DIR.center) {
      dirFrame = DIR.center;
      render();
    }
  }

  // --- Région cliquable (le reste de la fenêtre est transparent aux clics) ---------------------

  function scheduleRegion() {
    if (regionPending) return;
    regionPending = true;
    // Pas requestAnimationFrame : tant que la fenêtre est cachée, Chromium le suspend et la
    // région qui doit la montrer n'arriverait jamais. Un minuteur court marche même caché.
    setTimeout(() => {
      regionPending = false;
      sendRegion();
    }, 16);
  }

  function sendRegion() {
    try {
      const dpr = window.devicePixelRatio || 1;
      const rects = [];
      const add = (rect, pad) => {
        if (!rect || rect.width <= 0 || rect.height <= 0) return;
        const x = Math.floor((rect.left - pad) * dpr);
        const y = Math.floor((rect.top - pad) * dpr);
        const w = Math.ceil((rect.width + pad * 2) * dpr);
        const h = Math.ceil((rect.height + pad * 2) * dpr);
        rects.push([x, y, w, h]);
      };
      if (spriteVisible()) add(petEl.getBoundingClientRect(), 18);
      if (cfg.bubbles && cfg.bubble && !bubbleEl.hidden) add(bubbleEl.getBoundingClientRect(), 10);
      if (menuOpen) add(menuEl.getBoundingClientRect(), 8);
      const json = JSON.stringify(rects);
      if (json === lastRegion) return;
      lastRegion = json;
      post({ t: 'region', rects });
    } catch (err) {
      log('region: ' + ((err && err.stack) || err));
    }
  }

  // --- Menu du clic droit ---------------------------------------------------------------------

  function menuText() {
    const fr = cfg.lang !== 'en';
    return {
      pick: fr ? 'Choisir un personnage…' : 'Choose a character…',
      hide: fr ? 'Masquer le compagnon' : 'Hide companion',
      credit: fr ? "Projet d'origine (leo51500)" : 'Original project (leo51500)',
      footer: fr ? 'Inspiré du Compagnon de leo51500' : "Inspired by leo51500's Compagnon",
    };
  }

  function buildMenu() {
    const tr = menuText();
    menuEl.textContent = '';
    menuEl.setAttribute('aria-label', cfg.lang === 'en' ? 'Companion menu' : 'Menu du compagnon');
    const item = (label, action) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'comp-menu-item';
      b.setAttribute('role', 'menuitem');
      b.textContent = label;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        closeMenu();
        post({ t: action });
      });
      return b;
    };
    menuEl.append(item(tr.pick, 'openSettings'), item(tr.hide, 'hide'));
    const sep = document.createElement('div');
    sep.className = 'comp-menu-sep';
    sep.setAttribute('role', 'separator');
    menuEl.append(sep, item(tr.credit, 'credit'));
    const foot = document.createElement('div');
    foot.className = 'comp-menu-credit';
    foot.textContent = tr.footer;
    menuEl.append(foot);
  }

  function openMenu(x, y) {
    buildMenu();
    menuEl.hidden = false;
    menuOpen = true;
    const w = menuEl.offsetWidth || 216;
    const h = menuEl.offsetHeight || 160;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(8, window.innerHeight - h - 8);
    menuEl.style.left = `${Math.min(Math.max(8, Math.round(x)), maxX)}px`;
    menuEl.style.top = `${Math.min(Math.max(8, Math.round(y)), maxY)}px`;
    scheduleRegion();
  }

  function closeMenu() {
    if (!menuOpen) return;
    menuOpen = false;
    menuEl.hidden = true;
    scheduleRegion();
  }

  // --- Événements souris ----------------------------------------------------------------------

  petEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || dragId !== null) return;
    closeMenu();
    dragId = e.pointerId;
    downX = e.clientX;
    downY = e.clientY;
    lastX = e.clientX;
    lastY = e.clientY;
    dragMoved = false;
    try {
      petEl.setPointerCapture(e.pointerId);
    } catch (_) {
      // Rien à faire.
    }
    e.preventDefault();
  });

  petEl.addEventListener('pointermove', (e) => {
    if (dragId !== e.pointerId) return;
    if (!dragMoved && Math.hypot(e.clientX - downX, e.clientY - downY) > 4) {
      dragMoved = true;
      dragging = true;
      petEl.classList.add('is-dragging');
      stopIdleExpr();
      pulseFrame = null;
      clearTimeout(pulseTimer);
      pulseTimer = 0;
      render();
    }
    if (dragMoved) {
      const dpr = window.devicePixelRatio || 1;
      const dx = Math.round((e.clientX - lastX) * dpr);
      const dy = Math.round((e.clientY - lastY) * dpr);
      lastX = e.clientX;
      lastY = e.clientY;
      if (dx !== 0 || dy !== 0) post({ t: 'drag', dx, dy });
    }
  });

  function endDrag(e) {
    if (dragId !== e.pointerId) return;
    const moved = dragMoved;
    dragId = null;
    dragMoved = false;
    dragging = false;
    petEl.classList.remove('is-dragging');
    try {
      petEl.releasePointerCapture(e.pointerId);
    } catch (_) {
      // Rien à faire.
    }
    if (moved) post({ t: 'dragEnd' });
    else boop();
  }

  petEl.addEventListener('pointerup', endDrag);
  petEl.addEventListener('pointercancel', endDrag);

  petEl.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (dragging) return;
    openMenu(e.clientX, e.clientY);
  });

  menuEl.addEventListener('contextmenu', (e) => e.preventDefault());

  document.addEventListener(
    'pointerdown',
    (e) => {
      if (menuOpen && !menuEl.contains(e.target)) closeMenu();
    },
    true,
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menuOpen) {
      e.preventDefault();
      closeMenu();
    }
  });

  window.addEventListener('pointermove', (e) => lookAt(e.clientX, e.clientY), { passive: true });
  document.addEventListener('mouseleave', lookCenter);
  document.documentElement?.addEventListener('mouseleave', lookCenter);
  window.addEventListener('resize', () => {
    positionBubble();
    scheduleRegion();
  });

  // --- Messages du composant natif ------------------------------------------------------------

  function onSheet(msg) {
    const pet = typeof msg.pet === 'string' ? msg.pet : '';
    const kind = msg.kind === 'directions' || msg.kind === 'reactions' ? msg.kind : '';
    let data = typeof msg.data === 'string' ? msg.data : '';
    if (!pet || !kind || !data) return;
    const comma = data.indexOf(',');
    if (data.startsWith('data:') && comma > 0) data = data.slice(comma + 1);
    const entry = sheets.get(pet) || { directions: '', reactions: '' };
    entry[kind] = data;
    sheets.set(pet, entry);
    applySheets();
  }

  window.chrome?.webview?.addEventListener('message', (e) => {
    try {
      const msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'config') applyConfig(msg);
      else if (msg.t === 'sheet') onSheet(msg);
      else if (msg.t === 'state') setState(msg);
      else if (msg.t === 'pulse') pulse(msg.frame);
    } catch (err) {
      log('message: ' + ((err && err.stack) || err));
    }
  });

  window.addEventListener('error', (e) => log('erreur: ' + (e.message || e)));
  window.addEventListener('unhandledrejection', (e) => log('promesse: ' + (e.reason || e)));

  // --- Départ --------------------------------------------------------------------------------

  positionBubble();
  applyState('idle');
  scheduleIdle();
  render();
  post({ t: 'ready' });
  scheduleRegion();
})();
