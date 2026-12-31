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
  let preview = null;
  let previewTimer = 0;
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
    const gauge = el('span', 'fsw-quota-gauge');
    gauge.append(icon('gauge'));
    b.append(ring, gauge, text);
    b.addEventListener('click', (e) => {
      e.preventDefault();
      hidePreview();
      togglePop();
    });
    b.addEventListener('mouseenter', schedulePreview);
    b.addEventListener('mouseleave', hidePreview);
    b.addEventListener('focus', schedulePreview);
    b.addEventListener('blur', hidePreview);
    return b;
  }

  let model = null;

  /// Bouton du modèle dans la zone de saisie (même repère que syncComposerModes dans app.js).
  function findModel() {
    if (model && model.isConnected && model.closest('.app-composer-bar, .app-composer, main')) return model;
    model =
      [...document.querySelectorAll('.app-composer-bar button, .app-composer button, main button')].find((b) =>
        [b.getAttribute('aria-label'), b.title].some((label) => /^(?:modèles?|models?)\s*:/i.test(label ?? ''))
      ) || null;
    return model;
  }

  const isNonChatPage = () =>
    /^\/(skills|media|storage|library|mediatheque|open-source|opensource|projects|projets|search|recherche|import|suggestions)(\/|$)/i.test(
      location.pathname || ''
    );

  /// Petite jauge à droite du nom du modèle ; barre du haut seulement sur les pages sans zone de saisie.
  function ensureMounted() {
    const anchor = findModel();
    if (anchor) {
      if (!btn) btn = buildPill();
      if (anchor.nextElementSibling !== btn) {
        btn.dataset.place = 'model';
        anchor.after(btn);
        renderPill();
      }
      return true;
    }
    if (!isNonChatPage()) {
      if (btn && btn.isConnected && btn.dataset.place === 'top') btn.remove();
      return false;
    }
    if (btn && btn.isConnected) return true;
    const topbar = document.getElementById('fsw-topbar');
    if (!topbar) return false;
    if (!btn) btn = buildPill();
    btn.dataset.place = 'top';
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
      const pct = C.clampPercent(status.percent);
      btn.dataset.state = 'ready';
      btn.dataset.level = status.level || (pct >= 90 ? 'danger' : pct >= 80 ? 'warn' : 'ok');
      btn.dataset.warn = pct >= 80 ? 'true' : 'false';
      btn.style.setProperty('--fsw-q-pct', `${Math.round(pct)}%`);
      if (value) value.textContent = status.text || '—';
      if (arc) arc.style.strokeDashoffset = String(RING_C * (1 - pct / 100));
      const aria =
        view && view.chatTitle
          ? `${view.chatTitle} : ${view.chatPercentText}${view.chatReset ? ' · ' + view.chatReset : ''}`
          : t("Quota d'usage", 'Usage quota');
      btn.removeAttribute('title');
      btn.setAttribute('aria-label', aria);
      if (pct >= 85) {
        const warnKey = `${view?.chatReset || 'now'}:${Math.floor(pct / 5) * 5}`;
        if (state.warnedKey !== warnKey) {
          state.warnedKey = warnKey;
          window.dispatchEvent(new CustomEvent('fsw-quota:warn', { detail: { pct: Math.round(pct), percent: Math.round(pct), reset: view?.chatReset || '' } }));
        }
      }
    } else {
      btn.dataset.level = 'ok';
      btn.dataset.warn = 'false';
      btn.dataset.state = state.error ? 'error' : state.loaded ? 'empty' : 'loading';
      btn.style.setProperty('--fsw-q-pct', '0%');
      if (value) value.textContent = '—';
      if (arc) arc.style.strokeDashoffset = String(RING_C);
      btn.removeAttribute('title');
      btn.setAttribute('aria-label', state.error ? t('Quota indisponible', 'Quota unavailable') : t("Quota d'usage", 'Usage quota'));
    }
    if (preview && !preview.hidden) renderPreview();
  }

  // --- Petit aperçu au survol (le clic ouvre le grand panneau) ----------------------------------

  function ensurePreview() {
    if (preview && preview.isConnected) return preview;
    preview = el('div', 'fsw-quota-preview');
    preview.id = 'fsw-quota-preview';
    preview.setAttribute('role', 'tooltip');
    preview.hidden = true;
    document.body.append(preview);
    return preview;
  }

  function renderPreview() {
    ensurePreview();
    const lang = currentLang();
    const status = state.usage ? C.quotaStatus(state.usage, lang) : null;
    const view = state.usage ? C.buildView(state.usage, state.credits, Date.now(), lang) : null;
    preview.textContent = '';
    if (!status) {
      preview.append(el('span', 'fsw-quota-preview-sub', state.error ? t('Quota indisponible', 'Quota unavailable') : t('Chargement du quota…', 'Loading quota…')));
      return;
    }
    const pct = C.clampPercent(status.percent);
    const left = Math.max(0, Math.round(100 - pct));
    preview.style.setProperty('--fsw-q-pct', `${Math.round(pct)}%`);
    const top = el('div', 'fsw-quota-preview-top');
    top.append(
      el('span', 'fsw-quota-preview-title', t('Quota restant', 'Quota left')),
      el('strong', 'fsw-quota-preview-val', `${left} %`),
    );
    const track = el('div', 'fsw-quota-preview-bar');
    const fill = el('span', 'fsw-quota-preview-fill');
    fill.style.width = `${left}%`;
    track.append(fill);
    const subParts = [];
    if (view?.chatReset) subParts.push(view.chatReset);
    subParts.push(t('Cliquer pour le détail', 'Click for details'));
    preview.append(top, track, el('div', 'fsw-quota-preview-sub', subParts.join(' · ')));
  }

  function positionPreview() {
    if (!preview || !btn || preview.hidden) return;
    const r = btn.getBoundingClientRect();
    const above = r.top > window.innerHeight / 2;
    preview.style.top = above ? 'auto' : Math.round(r.bottom + 6) + 'px';
    preview.style.bottom = above ? Math.round(window.innerHeight - r.top + 6) + 'px' : 'auto';
    const width = preview.offsetWidth || 190;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - width / 2, window.innerWidth - width - 8));
    preview.style.left = Math.round(left) + 'px';
  }

  function showPreview() {
    if (!btn || state.open) return;
    ensurePreview();
    renderPreview();
    preview.hidden = false;
    positionPreview();
  }

  function schedulePreview() {
    if (state.open) return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(showPreview, 110);
  }

  function hidePreview() {
    clearTimeout(previewTimer);
    previewTimer = 0;
    if (preview) preview.hidden = true;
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
        if (C.clampPercent(view.chatPercent) >= 80) {
          const alert = el('p', 'fsw-quota-alert', t(`Quota élevé (${Math.round(view.chatPercent)} %) — passe sur un modèle plus léger pour économiser ton quota${view.chatReset ? ' (' + view.chatReset + ')' : ''}.`, `High usage (${Math.round(view.chatPercent)}%) — switch to a lighter model to stretch your quota${view.chatReset ? ' (' + view.chatReset + ')' : ''}.`));
          block.append(alert);
        }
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
    // Bouton dans la moitié basse (zone de saisie) : le panneau s'ouvre vers le haut.
    const above = r.top > window.innerHeight / 2;
    pop.style.top = above ? 'auto' : Math.round(r.bottom + 8) + 'px';
    pop.style.bottom = above ? Math.round(window.innerHeight - r.top + 8) + 'px' : 'auto';
    pop.style.maxHeight = Math.max(160, Math.round(above ? r.top - 16 : window.innerHeight - r.bottom - 16)) + 'px';
    const width = pop.offsetWidth || 340;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    pop.style.left = Math.round(left) + 'px';
  }

  function openPop() {
    if (!btn || state.open) return;
    hidePreview();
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

  // --- Fenêtre « contexte » de l'application : même contenu, présenté plus simplement ------------

  const isContext = (node) => {
    const text = node.textContent || '';
    return text.length < 3000 && /Caractères du message|Message characters|Characters in message/i.test(text) && /jetons|tokens/i.test(text);
  };

  /// Texte d'origine, une ligne par élément, sans notre propre bloc.
  function contextText(panel) {
    const lines = [];
    let last = null;
    const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement;
      if (!parent || parent.closest('.fsw-ctx')) continue;
      if (parent === last) lines[lines.length - 1] += node.data;
      else lines.push(node.data);
      last = parent;
    }
    return lines.map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  }

  function drawContext(panel, box) {
    const view = C.contextView(C.parseContext(contextText(panel)), currentLang());
    // Contenu non reconnu : la fenêtre d'origine reste affichée telle quelle.
    if (!view) {
      panel.removeAttribute('data-fsw-ctx');
      box.remove();
      return;
    }
    const head = el('div', 'fsw-ctx-head');
    head.append(el('b', '', view.title), el('span', 'fsw-ctx-percent', view.percentText));
    head.dataset.level = view.level;
    const track = el('div', 'fsw-ctx-bar');
    for (const g of view.groups) {
      const part = el('span', 'fsw-ctx-part');
      part.dataset.key = g.key;
      part.style.width = `${g.percent}%`;
      track.append(part);
    }
    if (view.compactPercent !== null) {
      const mark = el('i', 'fsw-ctx-mark');
      mark.style.left = `${view.compactPercent}%`;
      track.append(mark);
    }
    const list = el('div', 'fsw-ctx-list');
    for (const g of view.groups) {
      const row = el('div', 'fsw-ctx-row');
      const dot = el('i', 'fsw-ctx-dot');
      dot.dataset.key = g.key;
      const label = el('span', 'fsw-ctx-label', g.label);
      label.append(el('small', '', g.hint));
      row.append(dot, label, el('span', 'fsw-ctx-value', g.text));
      list.append(row);
    }
    const parts = [head, el('p', 'fsw-ctx-total', view.totalText), track, list];
    if (view.compactText) parts.push(el('p', 'fsw-ctx-note', view.compactText));
    if (view.charsText) parts.push(el('p', 'fsw-ctx-note', view.charsText));
    box.replaceChildren(...parts);
    if (box.parentElement !== panel) panel.append(box);
    panel.setAttribute('data-fsw-ctx', '');
  }

  function adoptContext(node) {
    if (!isContext(node)) return;
    let panel = node;
    for (let next = panel; next; next = [...panel.children].find(isContext)) panel = next;
    if (panel.hasAttribute('data-fsw-ctx') || panel.closest('[data-testid^="message-"]')) return;
    const box = el('div', 'fsw-ctx');
    drawContext(panel, box);
    if (!box.isConnected) return;
    // Les chiffres changent pendant une réponse : on relit la fenêtre d'origine, masquée.
    let queued = false;
    const watch = new MutationObserver((records) => {
      if (!panel.isConnected) return watch.disconnect();
      if (queued || records.every((r) => box.contains(r.target) || [...r.addedNodes, ...r.removedNodes].includes(box))) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (panel.isConnected) drawContext(panel, box);
      });
    });
    watch.observe(panel, { childList: true, characterData: true, subtree: true });
  }

  function onMutations(records) {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1 || !node.isConnected || node.closest('.fsw-ctx')) continue;
 try {
          adoptContext(node);
        } catch {
          // La fenêtre d'origine reste utilisable.
 }
      }
    }
    if (mountQueued) return;
    mountQueued = true;
    const run = () => {
      mountQueued = false;
      ensureMounted();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 0);
  }
  let mountQueued = false;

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
      const observer = new MutationObserver(onMutations);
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
