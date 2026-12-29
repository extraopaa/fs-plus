// Quota d'usage FS Plus : pastille globale dans la barre du haut (#fsw-topbar) avec le budget
// chat quotidien FranceStudent IA, et panneau déroulant (#fsw-quota-pop) pour le détail : autres
// limites, boosts et fraîcheur des données. S'appuie sur window.fsWorkQuotaCore (quota-core.js)
// et sur les styles .fsw-quota* de quota.css. Aucun HTML dynamique : createElement / textContent.
(() => {
  if (window.top !== window || window.__fspQuota) return;
  window.__fspQuota = true;
  const C = window.fsWorkQuotaCore;
  if (!C) return;

  const NS = 'http://www.w3.org/2000/svg';
  const RING_R = 7;
  const RING_C = 2 * Math.PI * RING_R;
  const FALLBACK_PATHS = {
    reload: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5',
    close: 'M6 6l12 12M18 6L6 18',
  };

  const readLang = () => {
    try {
      const html = document.documentElement;
      return ((html && html.getAttribute('lang')) || navigator.language || '').toLowerCase();
    } catch {
      return '';
    }
  };
  let FR = !readLang().startsWith('en');
  const t = (fr, en) => (FR ? fr : en);
  const currentLang = () => {
    FR = !readLang().startsWith('en');
    return FR ? 'fr' : 'en';
  };

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  /// Icône vectorielle : celle de ui.js si elle existe, sinon un tracé local minimal.
  function icon(name) {
    try {
      if (window.fsWorkUi?.icon) {
        const node = window.fsWorkUi.icon(name);
        if (node) return node;
      }
    } catch {
      // Icône de repli ci-dessous.
    }
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', FALLBACK_PATHS[name] || FALLBACK_PATHS.reload);
    svg.append(path);
    return svg;
  }

  // --- État -------------------------------------------------------------------------------------

  const state = {
    usage: null,
    credits: null,
    at: 0,
    error: null,
    loaded: false,
    inFlight: false,
    lastAttempt: 0,
    open: false,
  };
  let btn = null;
  let pop = null;
  let popBody = null;
  let popTitle = null;
  let popUpdated = null;
  let popSettings = null;
  let refreshBtn = null;
  let tick = null;

  function parseCache() {
    try {
      const raw = localStorage.getItem(C.CACHE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object' || !Number.isFinite(Number(data.at))) return;
      const usage = C.normalizeUsage(data.usage);
      const credits = C.normalizeCredits(data.credits, Date.now());
      if (!usage) return;
      state.usage = usage;
      state.credits = credits || null;
      state.at = Number(data.at);
    } catch {
      // Cache illisible : ignoré.
    }
  }

  function saveCache(rawUsage, rawCredits) {
    try {
      localStorage.setItem(C.CACHE_KEY, JSON.stringify({ at: state.at, usage: rawUsage, credits: rawCredits }));
    } catch {
      // Stockage refusé : le cache est simplement ignoré.
    }
  }

  // --- Chargement -------------------------------------------------------------------------------

  async function fetchJson(path, token) {
    const res = await fetch(C.API + path, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  function setBusy(busy) {
    if (!refreshBtn) return;
    refreshBtn.classList.toggle('is-spinning', busy);
    refreshBtn.disabled = busy;
    if (busy) refreshBtn.setAttribute('aria-busy', 'true');
    else refreshBtn.removeAttribute('aria-busy');
  }

  /// Lit GET /user/usage (obligatoire) et GET /user/rate-limit-credits (facultatif).
  async function load() {
    if (state.inFlight) return;
    state.inFlight = true;
    state.lastAttempt = Date.now();
    setBusy(true);
    try {
      const session = await window.__TAURI_INTERNALS__?.invoke?.('desktop_session');
      const token = session?.accessToken;
      if (!token) throw new Error('no-session');
      const rawUsage = await fetchJson('/user/usage', token);
      const usage = C.normalizeUsage(rawUsage);
      if (!usage) throw new Error('usage');
      let rawCredits = null;
      let credits = state.credits;
      try {
        rawCredits = await fetchJson('/user/rate-limit-credits', token);
        credits = C.normalizeCredits(rawCredits, Date.now());
      } catch {
        // Crédits facultatifs : on garde les derniers connus.
      }
      state.usage = usage;
      state.credits = credits || null;
      state.at = Date.now();
      state.error = null;
      state.loaded = true;
      saveCache(rawUsage, rawCredits);
    } catch (e) {
      state.error = (e && e.message) || 'error';
    } finally {
      state.inFlight = false;
      setBusy(false);
      renderPill();
      if (state.open) renderPopover();
    }
  }

  function maybeRefresh(maxAgeSeconds) {
    if (state.inFlight) return;
    if (Date.now() - state.lastAttempt > maxAgeSeconds * 1000) load();
  }

  function manualRefresh() {
    if (state.inFlight) return;
    if (Date.now() - state.lastAttempt < 5000) return;
    load();
  }

  // --- Pastille dans la barre du haut -----------------------------------------------------------

  function ringCircle(className) {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('class', className);
    c.setAttribute('cx', '9');
    c.setAttribute('cy', '9');
    c.setAttribute('r', String(RING_R));
    c.setAttribute('fill', 'none');
    c.setAttribute('stroke-width', '2');
    return c;
  }

  function buildPill() {
    const b = el('button', 'fsw-quota');
    b.type = 'button';
    b.id = 'fsw-quota-btn';
    b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-controls', 'fsw-quota-pop');
    b.dataset.state = 'loading';
    b.dataset.level = 'ok';

    const ring = el('span', 'fsw-quota-ring');
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 18 18');
    svg.setAttribute('aria-hidden', 'true');
    const arc = ringCircle('fsw-quota-arc');
    arc.style.strokeDasharray = String(RING_C);
    arc.style.strokeDashoffset = String(RING_C);
    svg.append(ringCircle('fsw-quota-track'), arc);
    ring.append(svg);

    const text = el('span', 'fsw-quota-text');
    text.append(el('span', 'fsw-quota-label', t('Quota', 'Quota')), el('span', 'fsw-quota-value', '—'));
    b.append(ring, text);
    b.addEventListener('click', (e) => {
      e.preventDefault();
      togglePop();
    });
    return b;
  }

  function ensureMounted() {
    if (btn && btn.isConnected) return true;
    const topbar = document.getElementById('fsw-topbar');
    if (!topbar) return false;
    if (!btn) btn = buildPill();
    const winter = document.getElementById('fsw-winter-toggle');
    if (winter && winter.parentNode === topbar) {
      topbar.insertBefore(btn, winter);
    } else {
      const palette = document.getElementById('fsw-ex-palette-btn');
      if (palette && palette.parentNode === topbar) topbar.insertBefore(btn, palette);
      else topbar.append(btn);
    }
    renderPill();
    return true;
  }

  function renderPill() {
    if (!btn) return;
    const lang = currentLang();
    const value = btn.querySelector('.fsw-quota-value');
    const label = btn.querySelector('.fsw-quota-label');
    const arc = btn.querySelector('.fsw-quota-arc');
    if (label) label.textContent = t('Quota', 'Quota');
    const status = state.usage ? C.quotaStatus(state.usage, lang) : null;
    const view = state.usage ? C.buildView(state.usage, state.credits, Date.now(), lang) : null;
    if (status) {
      btn.dataset.state = 'ready';
      btn.dataset.level = status.level || 'ok';
      if (value) value.textContent = status.text || '—';
      if (arc) arc.style.strokeDashoffset = String(RING_C * (1 - C.clampPercent(status.percent) / 100));
      btn.title =
        view && view.chatTitle
          ? `${view.chatTitle} : ${view.chatPercentText}${view.chatReset ? ' · ' + view.chatReset : ''}`
          : t("Quota d'usage", 'Usage quota');
    } else {
      btn.dataset.level = 'ok';
      btn.dataset.state = state.error ? 'error' : state.loaded ? 'empty' : 'loading';
      if (value) value.textContent = '—';
      if (arc) arc.style.strokeDashoffset = String(RING_C);
      btn.title = state.error ? t('Quota indisponible', 'Quota unavailable') : t("Quota d'usage", 'Usage quota');
    }
  }

  // --- Panneau déroulant ------------------------------------------------------------------------

  function ensurePop() {
    if (pop && pop.isConnected) return pop;
    pop = el('div', 'fsw-quota-pop');
    pop.id = 'fsw-quota-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', t('Utilisation et limites', 'Usage and limits'));
    pop.hidden = true;

    const head = el('div', 'fsw-quota-head');
    popTitle = el('h3', 'fsw-quota-title', t('Utilisation et limites', 'Usage and limits'));
    const actions = el('div', 'fsw-quota-actions');

    refreshBtn = el('button', 'fsw-quota-refresh');
    refreshBtn.type = 'button';
    refreshBtn.id = 'fsw-quota-refresh';
    refreshBtn.title = t('Actualiser le quota', 'Refresh quota');
    refreshBtn.setAttribute('aria-label', refreshBtn.title);
    refreshBtn.append(icon('reload'));
    refreshBtn.addEventListener('click', (e) => {
      e.preventDefault();
      manualRefresh();
    });

    const closeBtn = el('button', 'fsw-quota-close');
    closeBtn.type = 'button';
    closeBtn.id = 'fsw-quota-close';
    closeBtn.title = t('Fermer', 'Close');
    closeBtn.setAttribute('aria-label', closeBtn.title);
    closeBtn.append(icon('close'));
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      closePop(true);
    });

    actions.append(refreshBtn, closeBtn);
    head.append(popTitle, actions);

    popBody = el('div', 'fsw-quota-body');

    const foot = el('div', 'fsw-quota-foot');
    popUpdated = el('span', 'fsw-quota-updated');
    popSettings = el('button', 'fsw-quota-settings', t('Réglages', 'Settings'));
    popSettings.type = 'button';
    popSettings.id = 'fsw-quota-settings';
    popSettings.addEventListener('click', (e) => {
      e.preventDefault();
      openSettings();
    });
    foot.append(popUpdated, popSettings);

    pop.append(head, popBody, foot);
    document.body.append(pop);
    return pop;
  }

  function bar(percent, level) {
    const box = el('div', 'fsw-quota-bar');
    box.dataset.level = level || 'ok';
    const fill = el('span', 'fsw-quota-fill');
    fill.style.width = C.clampPercent(percent) + '%';
    box.append(fill);
    return box;
  }

  function updatedText(now, lang) {
    if (!state.at) return '';
    const en = /^en/i.test(String(lang || ''));
    const age = Math.max(0, now - state.at);
    if (age < 20000) return en ? 'Updated just now' : "Mis à jour à l'instant";
    const dur = C.formatDuration(age, lang);
    if (!dur) return '';
    return en ? `Updated ${dur} ago` : `Mis à jour il y a ${dur}`;
  }

  function renderPopover() {
    if (!state.open) return;
    ensurePop();
    const lang = currentLang();
    const now = Date.now();
    const view = state.usage ? C.buildView(state.usage, state.credits, now, lang) : null;

    popTitle.textContent = t('Utilisation et limites', 'Usage and limits');
    pop.setAttribute('aria-label', popTitle.textContent);
    popSettings.textContent = t('Réglages', 'Settings');
    popUpdated.textContent = updatedText(now, lang);
    if (refreshBtn) {
      refreshBtn.title = t('Actualiser le quota', 'Refresh quota');
      refreshBtn.setAttribute('aria-label', refreshBtn.title);
    }

    const parts = [];
    if (state.error && !view) {
      parts.push(
        el(
          'p',
          'fsw-quota-error',
          t(
            'Impossible de charger le quota. Vérifie ta connexion puis réessaie.',
            'Could not load the quota. Check your connection and try again.'
          )
        )
      );
    } else if (!view) {
      parts.push(el('p', 'fsw-quota-loading', t('Chargement du quota…', 'Loading quota…')));
    }

    if (view) {
      if (view.chatTitle) {
        const block = el('div', 'fsw-quota-block fsw-quota-chat');
        block.append(el('p', 'fsw-quota-sub', view.chatTitle));
        const row = el('div', 'fsw-quota-row');
        row.append(el('span', 'fsw-quota-used', view.chatPercentText));
        if (view.chatReset) row.append(el('span', 'fsw-quota-reset', view.chatReset));
        block.append(row, bar(view.chatPercent, view.chatLevel));
        if (view.chatEstimated && view.chatEstimatedText) block.append(el('p', 'fsw-quota-note', view.chatEstimatedText));
        if (view.notice) block.append(el('p', 'fsw-quota-notice', view.notice));
        parts.push(block);
      } else if (view.notice) {
        parts.push(el('p', 'fsw-quota-notice', view.notice));
      }

      if (view.othersTitle) {
        parts.push(el('p', 'fsw-quota-section', view.othersTitle));
        for (const item of view.others || []) {
          const box = el('div', 'fsw-quota-limit');
          const top = el('div', 'fsw-quota-limit-top');
          top.append(el('span', 'fsw-quota-limit-label', item.label), el('span', 'fsw-quota-limit-value', item.value));
          box.append(top, bar(item.percent, item.level));
          const hint = [item.hint, item.reset].filter(Boolean).join(' · ');
          if (hint) box.append(el('p', 'fsw-quota-limit-hint', hint));
          parts.push(box);
        }
      }

      const notes = [view.boostUntil, view.creditsText].filter(Boolean).join(' · ');
      if (notes) parts.push(el('p', 'fsw-quota-foot-note', notes));
    }

    popBody.replaceChildren(...parts);
  }

  function positionPop() {
    if (!pop || !btn || pop.hidden) return;
    const r = btn.getBoundingClientRect();
    pop.style.top = Math.round(r.bottom + 8) + 'px';
    const width = pop.offsetWidth || 340;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    pop.style.left = Math.round(left) + 'px';
  }

  function openPop() {
    if (!btn || state.open) return;
    ensurePop();
    state.open = true;
    pop.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    renderPopover();
    positionPop();
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    if (tick) clearInterval(tick);
    tick = setInterval(() => {
      if (state.open) renderPopover();
    }, 30000);
    maybeRefresh(15);
  }

  function closePop(restoreFocus) {
    const was = state.open;
    state.open = false;
    if (pop) pop.hidden = true;
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      if (restoreFocus && was) {
        try {
          btn.focus();
        } catch {
          // Focus facultatif.
        }
      }
    }
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    if (tick) {
      clearInterval(tick);
      tick = null;
    }
  }

  function togglePop() {
    if (state.open) closePop(false);
    else openPop();
  }

  function onOutside(e) {
    const target = e.target;
    if (pop && target instanceof Node && pop.contains(target)) return;
    if (btn && target instanceof Node && btn.contains(target)) return;
    closePop(false);
  }

  function onKey(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    closePop(true);
  }

  function onResize() {
    closePop(false);
  }

  // --- Bouton Réglages : ouvre les paramètres de l'application, puis Utilisation (best-effort) ---

  function openSettings() {
    closePop(false);
    const findEntry = () => document.querySelector('[data-testid="user-nav-item-settings"]');
    const afterOpen = () => {
      // Le dialogue de réglages se monte en quelques centaines de ms : on réessaie un peu.
      const tryClick = (left) => {
        try {
          const nodes = document.querySelectorAll(
            '[role="dialog"] button, [role="dialog"] [role="tab"], [role="dialog"] a, [role="dialog"] [role="menuitem"]'
          );
          for (const node of nodes) {
            const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
            // Le libellé peut porter un badge collé (« UsageNouveau ») ou une description.
            // Regex sensible à la casse : la majuscule du badge suivant ne compte pas comme
            // une lettre du mot (« Usages » ne correspond pas, « UsageNouveau » oui).
            if (/^(?:[Uu]tilisation|[Uu]sage)(?![a-zà-ÿ])/.test(text)) {
              node.click();
              return true;
            }
          }
        } catch {
          // Le panneau Utilisation reste accessible à la main.
        }
        if (left > 1) setTimeout(() => tryClick(left - 1), 300);
        return false;
      };
      setTimeout(() => tryClick(8), 500);
    };
    const direct = findEntry();
    if (direct) {
      try {
        direct.click();
      } catch {
        // Rien.
      }
      afterOpen();
      return;
    }
    const trigger = document.querySelector('[data-testid="user-nav-button"]');
    if (!trigger) return;
    try {
      trigger.click();
    } catch {
      return;
    }
    setTimeout(() => {
      const item = findEntry();
      if (!item) return;
      item.click();
      afterOpen();
    }, 250);
  }

  // --- Démarrage --------------------------------------------------------------------------------

  function init() {
    FR = !readLang().startsWith('en');
    parseCache();
    ensureMounted();
    const mountTimer = setInterval(() => {
      if (ensureMounted()) clearInterval(mountTimer);
    }, 400);
    setTimeout(() => clearInterval(mountTimer), 15000);
    try {
      const observer = new MutationObserver(() => ensureMounted());
      observer.observe(document.documentElement, { childList: true, subtree: true });
    } catch {
      // Observation facultative.
    }
    setTimeout(ensureMounted, 1200);
    setTimeout(ensureMounted, 4000);

    load();
    setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, 60000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') maybeRefresh(15);
    });
    window.addEventListener('focus', () => maybeRefresh(15));
    // Les réponses Colocs et les tâches Planifier consomment aussi le budget.
    window.addEventListener('fsw-colocs:reply', () => setTimeout(load, 2500));
    window.addEventListener('fsw-plan:run', () => setTimeout(load, 2500));
    window.addEventListener('fsw-quota:refresh', () => load());
  }

  window.fsWorkQuota = {
    refresh: load,
    open: openPop,
    close: closePop,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
