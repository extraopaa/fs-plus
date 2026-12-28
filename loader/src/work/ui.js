// Briques d'interface du mode Work : éléments, icônes vectorielles, différences, code,
// états vides et notifications. Aucun contenu dynamique n'est posé en HTML.
(() => {
  const NS = 'http://www.w3.org/2000/svg';

  const ICONS = {
    chat: 'M21 12a8 8 0 0 1-8 8H5l-2 2V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8z',
    work: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
    folder: 'M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    chevron: 'M6 9l6 6 6-6',
    changes: 'M14 3H6v18h12v-6M14 3l5 5h-5M9 12h5M9 16h4M16 15v6M13 18h6',
    files: 'M8 3h7l4 4v10H8zM15 3v4h4M8 7H4v14h11v-4',
    actions: 'M4 6h2M9 6h11M4 12h2M9 12h11M4 18h2M9 18h11',
    users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
    terminal: 'M3 4h18v16H3zM7 9l3 3-3 3M13 15h4',
    browse: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18',
    back: 'M19 12H5M11 6l-6 6 6 6',
    forward: 'M5 12h14M13 6l6 6-6 6',
    reload: 'M20 12a8 8 0 1 1-2.5-5.8M20 3v5h-5',
    close: 'M6 6l12 12M18 6L6 18',
    plus: 'M12 5v14M5 12h14',
    copy: 'M9 9h11v11H9zM5 15V4h11',
    external: 'M14 4h6v6M20 4l-9 9M10 5H5v14h14v-5',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M20 20l-4-4',
    undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    stop: 'M6 6h12v12H6z',
    panel: 'M4 5h16v14H4zM14 5v14',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    check: 'M5 12l5 5 9-10',
    alert: 'M12 4l9 16H3zM12 10v5M12 17.5v.5',
    block: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M6 6l12 12',
    play: 'M8 5l11 7-11 7z',
    dot: 'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
    file: 'M7 3h7l4 4v14H7zM14 3v4h4',
    info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v6M12 7.5v.5',
    snowflake: 'M12 2v20M3.3 7l17.4 10M20.7 7L3.3 17M12 5L10 3.2M12 5l2-1.8M12 19l-2 1.8M12 19l2 1.8M5.9 9.4L4.2 7.3M5.9 9.4L3.3 8.2M18.1 14.6l1.7 2.1M18.1 14.6l2.6 1.2M18.1 9.4l1.7-2.1M18.1 9.4l2.6-1.2M5.9 14.6l-1.7 2.1M5.9 14.6l-2.6 1.2',
    pet: 'M5 11a2 2 0 1 0 0 4 2 2 0 0 0 0-4M9.5 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4M14.5 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4M19 11a2 2 0 1 0 0 4 2 2 0 0 0 0-4M12 13c-3 0-5 2.2-5 4.6 0 1.5 1.2 2.4 2.6 2.4 1 0 1.6-.4 2.4-.4s1.4.4 2.4.4c1.4 0 2.6-.9 2.6-2.4 0-2.4-2-4.6-5-4.6z',
    download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
    upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
    activity: 'M3 12h4l2.5 7 4.5-14 2.5 7H21',
    branch: 'M6 3v12M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6M18 9a9 9 0 0 1-9 9',
    expand: 'M8 9l4-4 4 4M8 15l4 4 4-4',
    collapse: 'M8 4l4 4 4-4M8 20l4-4 4 4',
  };

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  /// Bouton qui ne répond qu'à un vrai clic de la personne.
  const button = (text, className, action, options = {}) => {
    const node = el('button', className, text);
    node.type = 'button';
    if (options.title) node.title = options.title;
    if (options.label) node.setAttribute('aria-label', options.label);
    if (options.disabled) node.disabled = true;
    if (action) node.addEventListener('click', (e) => e.isTrusted && action(e));
    return node;
  };

  const icon = (name, className) => {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', ICONS[name] ?? ICONS.dot);
    svg.append(path);
    return svg;
  };

  const iconButton = (name, title, action, className) => {
    const node = button('', `fsw-icon ${className ?? ''}`.trim(), action, { title, label: title });
    node.append(icon(name));
    return node;
  };

  const empty = (iconName, title, hint) => {
    const box = el('div', 'fsw-empty');
    const badge = el('span', 'fsw-empty-icon');
    badge.append(icon(iconName));
    box.append(badge, el('b', '', title));
    if (hint) box.append(el('p', '', hint));
    return box;
  };

  const note = (text, problem) => el('p', problem ? 'fsw-note fsw-problem' : 'fsw-note', text);

  const plusMinus = (added, removed) => {
    const box = el('span', 'fsw-counts');
    box.append(el('i', 'fsw-plus', `+${added ?? 0}`), el('i', 'fsw-minus', `−${removed ?? 0}`));
    return box;
  };

  /// Différence colorée avec numéros de ligne. `lines` : `[' ', '-' ou '+', texte]`.
  const diffView = (lines, labels) => {
    const box = el('div', 'fsw-diff');
    box.setAttribute('role', 'table');
    if (!lines || !lines.length) {
      box.append(el('div', 'fsw-drow fsw-ctx', labels?.empty ?? 'Aucune différence.'));
      return box;
    }
    const limit = 1200;
    let before = 1;
    let after = 1;
    for (const [sign, text] of lines.slice(0, limit)) {
      const row = el('div', `fsw-drow ${sign === '+' ? 'fsw-add' : sign === '-' ? 'fsw-del' : 'fsw-ctx'}`);
      row.setAttribute('role', 'row');
      const left = sign === '+' ? '' : String(before++);
      const right = sign === '-' ? '' : String(after++);
      row.append(el('span', 'fsw-ln', left), el('span', 'fsw-ln', right));
      row.append(el('span', 'fsw-sign', sign === ' ' ? '' : sign));
      row.append(el('code', 'fsw-code-line', text === '' ? ' ' : text));
      box.append(row);
    }
    if (lines.length > limit) {
      box.append(el('div', 'fsw-drow fsw-more', (labels?.hidden ?? '… {n} lignes masquées').replace('{n}', lines.length - limit)));
    }
    return box;
  };

  /// Aperçu de fichier avec numéros de ligne.
  const codeView = (text, labels) => {
    const box = el('div', 'fsw-code');
    const lines = String(text ?? '').split(/\r?\n/);
    const limit = 1500;
    for (let i = 0; i < Math.min(lines.length, limit); i++) {
      const row = el('div', 'fsw-cline');
      row.append(el('span', 'fsw-ln', String(i + 1)), el('code', '', lines[i] === '' ? ' ' : lines[i]));
      box.append(row);
    }
    if (lines.length > limit) {
      box.append(el('div', 'fsw-cline fsw-more', (labels?.hidden ?? '… {n} lignes masquées').replace('{n}', lines.length - limit)));
    }
    return box;
  };

  /// Notifications : 4 cartes au plus, avec icône selon le genre, croix de fermeture et barre de
  /// temps restant. Le délai dépend du genre et de la longueur du texte ; il se met en pause au
  /// survol ou au focus. Un message identique déjà affiché relance son délai au lieu de se doubler.
  /// Les erreurs restent plus longtemps (role alert), le reste est discret (role status).
  const toastState = new WeakMap();
  const TOAST_MAX = 4;
  const TOAST_ICONS = { ok: 'check', error: 'alert', info: 'info' };

  const calmMotion = () => {
    try {
      return matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  };

  const toastBar = (item) => {
    if (!item.bar || typeof item.bar.animate !== 'function') return;
    if (item.anim) item.anim.cancel();
    item.anim = item.bar.animate(
      [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
      { duration: item.duration, easing: 'linear', fill: 'forwards' },
    );
  };

  const toastArm = (item) => {
    if (item.closed) return;
    clearTimeout(item.timer);
    item.deadline = performance.now() + item.remaining;
    item.timer = setTimeout(() => toastDismiss(item, true), item.remaining);
  };

  const toastPause = (item) => {
    if (item.closed || !item.timer) return;
    clearTimeout(item.timer);
    item.timer = 0;
    item.remaining = Math.max(0, item.deadline - performance.now());
    if (item.anim && item.anim.playState === 'running') item.anim.pause();
  };

  const toastResume = (item) => {
    if (item.closed || item.timer) return;
    if (item.anim && item.anim.playState === 'paused') item.anim.play();
    toastArm(item);
  };

  const toastRestart = (item) => {
    if (item.closed) return;
    item.remaining = item.duration;
    toastBar(item);
    toastArm(item);
    item.node.classList.remove('fsw-toast-pulse');
    void item.node.offsetWidth;
    item.node.classList.add('fsw-toast-pulse');
  };

  const toastDismiss = (item, animate) => {
    if (item.closed) return;
    item.closed = true;
    clearTimeout(item.timer);
    item.timer = 0;
    if (item.anim) item.anim.cancel();
    const state = toastState.get(item.host);
    if (state) state.items = state.items.filter((it) => it !== item);
    if (animate && !calmMotion()) {
      item.node.classList.remove('fsw-toast-pulse');
      item.node.classList.add('fsw-toast-out');
      setTimeout(() => item.node.remove(), 170);
    } else {
      item.node.remove();
    }
  };

  const toast = (host, text, kind, options = {}) => {
    if (!host) return;
    const message = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (!message) return;
    const type = kind === 'error' ? 'error' : kind === 'ok' || kind === 'success' ? 'ok' : 'info';
    let state = toastState.get(host);
    if (!state) {
      state = { items: [] };
      toastState.set(host, state);
    }
    const twin = state.items.find((it) => it.type === type && it.text === message);
    if (twin) {
      toastRestart(twin);
      return;
    }
    if (state.items.length >= TOAST_MAX) toastDismiss(state.items[0], true);

    const node = el('div', `fsw-toast fsw-toast-${type}`);
    node.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const badge = el('span', 'fsw-toast-icon');
    badge.append(icon(TOAST_ICONS[type]));
    const body = el('span', 'fsw-toast-text', message);
    const closeLabel = options.closeLabel || 'Fermer la notification';
    const close = button('', 'fsw-toast-close', () => toastDismiss(item, true), {
      title: closeLabel,
      label: closeLabel,
    });
    close.append(icon('close'));
    node.append(badge, body, close);
    const item = {
      type,
      text: message,
      host,
      node,
      close,
      timer: 0,
      remaining: 0,
      deadline: 0,
      duration: 0,
      bar: null,
      anim: null,
      closed: false,
    };
    const base = type === 'error' ? 6000 : 3200;
    const perChar = type === 'error' ? 30 : 20;
    const cap = type === 'error' ? 10000 : 6000;
    item.duration = Math.min(cap, base + message.length * perChar);
    item.remaining = item.duration;
    if (!calmMotion()) {
      item.bar = el('i', 'fsw-toast-bar');
      node.append(item.bar);
    }
    host.append(node);
    state.items.push(item);
    node.addEventListener('mouseenter', () => toastPause(item));
    node.addEventListener('mouseleave', () => toastResume(item));
    node.addEventListener('focusin', () => toastPause(item));
    node.addEventListener('focusout', (e) => {
      if (!node.contains(e.relatedTarget)) toastResume(item);
    });
    toastBar(item);
    toastArm(item);
  };

  window.fsWorkUi = { el, button, icon, iconButton, empty, note, plusMinus, diffView, codeView, toast };
})();
