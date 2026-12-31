// Onglet Colocs : agents IA natifs de FS Plus, portage adapté d'OpenMausBot.
// S'appuie sur la logique pure de colocs-core.js (window.fsColocsCore) et sur l'API
// FranceStudent IA avec le jeton de la session. Aucun HTML dynamique : tout est construit
// avec createElement / textContent.
(() => {
  if (window.top !== window || window.__fspColocs) return;
  window.__fspColocs = true;
  const C = window.fsColocsCore;
  const L = window.fsWorkLogic || {};
  if (!C) return;

  const API = 'https://api.francestudent.org';
  const KEYS = {
    list: 'fsp-colocs:list',
    chats: 'fsp-colocs:chats',
    threads: 'fsp-colocs:threads',
    active: 'fsp-colocs:active',
    selected: 'fsp-colocs:selected',
    chief: 'fsp-colocs:chief',
    groups: 'fsp-colocs:groups',
    pins: 'fsp-colocs:pins',
    drafts: 'fsp-colocs:drafts',
    favorites: 'fsp-colocs:favorites',
    sort: 'fsp-colocs:sort',
    reactions: 'fsp-colocs:reactions',
  };
  const WORK_BASE = 910000000;

  // --- Langue et petits utilitaires -------------------------------------------------------------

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

  const clipText = (value, size) =>
    typeof L.clip === 'function'
      ? L.clip(value, size)
      : String(value ?? '').length > size
        ? `${String(value ?? '').slice(0, size)}\n…`
        : String(value ?? '');

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  function button(className, text, action, options = {}) {
    const node = el('button', className, text);
    node.type = 'button';
    if (options.title) {
      node.title = options.title;
      node.setAttribute('aria-label', options.title);
    }
    if (action) node.addEventListener('click', action);
    return node;
  }

  // Tracés de Lucide 1.97.0 (https://lucide.dev, licence ISC : vendor/lucide/LICENSE).
  const ICONS = {
    logo: 'M12 8V4H8M6 8h12a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2v-8a2 2 0 0 1 2 -2zM2 14h2M20 14h2M15 13v2M9 13v2',
    plus: 'M5 12h14M12 5v14',
    search: 'M21 21l-4.34-4.34M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0z',
    undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11',
    edit: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4',
    trash: 'M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
    stop: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z',
    send: 'M5 12l7-7 7 7M12 19V5',
    shield: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
    check: 'M20 6 9 17l-5-5',
    alert: 'M21.73 18l-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01',
    file: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5',
    terminal: 'M7 11l2-2-2-2M11 13h4M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z',
    dot: 'M11 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0zM2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0z',
    close: 'M18 6 6 18M6 6l12 12',
    users: 'M14 22v-1a3 3 0 0 0-3-3H5a3 3 0 0 0-3 3v1M22 16v-1a3 3 0 0 0-3-3h-4M13 5a3 3 0 1 0 6 0a3 3 0 1 0 -6 0zM5 11a3 3 0 1 0 6 0a3 3 0 1 0 -6 0z',
    cube: 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16ZM3.3 7l8.7 5 8.7-5M12 22V12',
    block: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0zM4.929 4.929 19.07 19.071',
    chevron: 'M6 9l6 6 6-6',
    history: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M12 7v5l4 2',
    download: 'M12 15V3M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5',
    share: 'M12 2v13M16 6l-4-4-4 4M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8',
    pin: 'M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
    archive: 'M3 3h18a1 1 0 0 1 1 1v3a1 1 0 0 1 -1 1h-18a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1zM4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4',
    paperclip: 'M16 6l-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551',
    brain: 'M12 18V5M15 13a4.17 4.17 0 0 1-3-4 4.17 4.17 0 0 1-3 4M17.707 6.294A3 3 0 1 0 12 5a3 3 0 1 0-5.707 1.294M17.996 5.125a4 4 0 0 1 2.526 5.77M18 18a4 4 0 0 0 2-7.465M19.967 17.482a4 4 0 1 1-7.967.517 4 4 0 1 1-7.967-.517M6 18a4 4 0 0 1-2-7.465M6.004 5.125a4 4 0 0 0-2.526 5.77',
    reload: 'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5',
    star: 'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.12 2.12 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.12 2.12 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.12 2.12 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.12 2.12 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.12 2.12 0 0 0 1.597-1.16z',
    copy: 'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2zM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
    up: 'M18 15l-6-6-6 6',
    down: 'M6 9l6 6 6-6',
    grip: 'M8 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0zM8 5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0zM8 19a1 1 0 1 0 2 0a1 1 0 1 0 -2 0zM14 12a1 1 0 1 0 2 0a1 1 0 1 0 -2 0zM14 5a1 1 0 1 0 2 0a1 1 0 1 0 -2 0zM14 19a1 1 0 1 0 2 0a1 1 0 1 0 -2 0z',
    enter: 'M20 4v7a4 4 0 0 1-4 4H4M9 10l-5 5 5 5',
    read: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5M10 9H8M16 13H8M16 17H8',
    tool: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z',
  };

  function icon(name, className) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', ICONS[name] || ICONS.dot);
    svg.append(path);
    return svg;
  }

  function iconButton(className, iconName, title, action) {
    const node = button(className, '', action, { title });
    node.append(icon(iconName));
    return node;
  }

  const avatar = (profile, sizeClass) => {
    const node = el('span', sizeClass ? `fsw-cl-avatar ${sizeClass}` : 'fsw-cl-avatar');
    if (C.isChief(profile)) {
      node.dataset.coordinator = '';
      node.append(icon('users'));
    } else {
      node.textContent = profile.emoji || '🤖';
      node.dataset.tone = profile.tone || 'teal';
    }
    return node;
  };

  // --- Stockage local ---------------------------------------------------------------------------

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // Stockage plein ou absent : les Colocs continuent sans garder.
      }
    },
  };

  // --- État -------------------------------------------------------------------------------------

  const state = {
    open: false,
    bots: [],
    groups: [],
    threads: {},
    active: {},
    selected: '',
    filter: '',
    unread: new Set(),
    running: new Map(),
    asks: new Map(),
    streaming: new Map(),
    errors: new Map(),
    cleared: new Map(),
    delegations: new Map(),
    queues: {}, // file d'attente par conversation : threadId -> [{ id, text, files }]
    queueEdit: null,
    modelMenu: '',
    threadsMenu: '',
    delegate: null,
    presetCat: 'all',
    modal: null,
    confirm: null,
    focusComposer: false,
    showArchived: false,
    editDraft: null,
    pins: {},
    drafts: {},
    favorites: [],
    sort: 'recent',
    reactions: {},
    find: { open: false, query: '', index: 0, hits: [] },
    memFilter: '',
  };

  // Pièces jointes en cours de rédaction et fichiers à envoyer (clé = id du message).
  let composerFiles = [];
  let composerFilesKey = '';
  const pendingFiles = new Map();

  let idSerial = 0;
  const newId = () => `${Date.now().toString(36)}-${++idSerial}`;
  let threadSerial = 0;
  const seenThreadIds = new Set();
  const newThreadId = () => `t${Date.now().toString(36)}${(++threadSerial).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

  const makeThread = () => {
    const th = { id: newThreadId(), title: '', at: Date.now(), messages: [], pinned: false, archived: false };
    seenThreadIds.add(th.id);
    return th;
  };

  function normalizeThread(raw) {
    if (!raw || typeof raw !== 'object') return null;
    let id = typeof raw.id === 'string' && raw.id ? raw.id : newThreadId();
    if (seenThreadIds.has(id)) id = newThreadId();
    seenThreadIds.add(id);
    const rawMessages = Array.isArray(raw.messages) ? raw.messages : [];
    const messages = C.trimMessages(rawMessages).map((m) =>
      (m.role === 'tool' || m.role === 'delegate' || m.role === 'group') && m.state === 'running'
        ? { ...m, state: 'failed' }
        : m,
    );
    const title = String(raw.title || '').slice(0, 80);
    const at = Number(raw.at) || (messages.length ? Number(messages[messages.length - 1].at) || Date.now() : Date.now());
    return {
      id,
      title: C.threadTitle(messages) || title,
      at,
      messages,
      pinned: Boolean(raw.pinned),
      archived: Boolean(raw.archived),
    };
  }

  function threadsOf(botId) {
    if (!Array.isArray(state.threads[botId])) state.threads[botId] = [];
    return state.threads[botId];
  }

  function activeThreadId(botId) {
    const list = threadsOf(botId);
    const want = state.active[botId];
    if (want && list.some((th) => th.id === want)) return want;
    if (!list.length) list.push(makeThread());
    state.active[botId] = list[0].id;
    return state.active[botId];
  }

  function activeThread(botId) {
    const list = threadsOf(botId);
    const id = activeThreadId(botId);
    return list.find((th) => th.id === id) || list[0];
  }

  const messagesOf = (botId) => activeThread(botId).messages;
  const threadById = (botId, threadId) => threadsOf(botId).find((th) => th.id === threadId) || null;
  const selectedBot = () => state.bots.find((b) => b.id === state.selected) || null;
  const selectedGroup = () => state.groups.find((g) => g.id === state.selected) || null;
  const selectedTarget = () => selectedBot() || selectedGroup();
  const ownerById = (id) => state.bots.find((b) => b.id === id) || state.groups.find((g) => g.id === id) || null;

  const threadHasRunningDelegate = (thread) =>
    Boolean(thread && Array.isArray(thread.messages) && thread.messages.some((m) => m && m.role === 'delegate' && m.state === 'running'));

  function botRunning(botId) {
    const list = threadsOf(botId);
    for (const th of list) {
      if (state.running.has(th.id) || threadHasRunningDelegate(th)) return true;
    }
    return false;
  }

  function saveList() {
    store.set(
      KEYS.list,
      state.bots.map((b) => ({ id: b.id, ...C.normalizeProfile(b), createdAt: b.createdAt || Date.now() })),
    );
  }

  function saveThreads() {
    const out = {};
    for (const bot of [...state.bots, ...state.groups]) {
      const list = Array.isArray(state.threads[bot.id]) ? state.threads[bot.id] : [];
      const activeId = state.active[bot.id];
      const kept = list
        .filter(
          (th) =>
            th &&
            (th.messages.length > 0 ||
              th.id === activeId ||
              th.pinned ||
              th.archived ||
              state.running.has(th.id) ||
              threadHasRunningDelegate(th)),
        )
        .map((th) => ({
          id: th.id,
          title: C.threadTitle(th.messages) || th.title || '',
          at: Number(th.at) || Date.now(),
          messages: C.trimMessages(th.messages),
          pinned: Boolean(th.pinned),
          archived: Boolean(th.archived),
        }));
      if (kept.length) out[bot.id] = kept;
    }
    store.set(KEYS.threads, out);
  }

  const saveGroups = () =>
    store.set(
      KEYS.groups,
      state.groups.map((g) => C.normalizeGroup(g)).filter((g) => g && g.id),
    );

  const saveActive = () => store.set(KEYS.active, { ...state.active });
  const saveSelected = () => store.set(KEYS.selected, state.selected);
  const savePins = () => store.set(KEYS.pins, state.pins);
  const saveDrafts = () => store.set(KEYS.drafts, state.drafts);
  const saveFavorites = () => store.set(KEYS.favorites, state.favorites);
  const saveSort = () => store.set(KEYS.sort, state.sort);
  const saveReactions = () => store.set(KEYS.reactions, state.reactions);

  function loadState() {
    let listDirty = false;
    const list = store.get(KEYS.list, []);
    if (Array.isArray(list)) {
      for (const raw of list) {
        if (!raw || typeof raw !== 'object' || !raw.id) continue;
        const id = String(raw.id);
        if (state.bots.some((b) => b.id === id) || state.bots.length >= C.MAX_BOTS) continue;
        const clean = C.normalizeProfile(raw);
        // Ancien profil du Chief of Staff (MausBot) migré vers Colocs : on le réenregistre.
        if (Boolean(raw.chief) && String(raw.name ?? '').trim() === 'MausBot') listDirty = true;
        state.bots.push({ id, ...clean, createdAt: Number(raw.createdAt) || Date.now() });
      }
    }

    // Colocs, Chief of Staff intégré : ajouté une seule fois, toujours en tête.
    const seeded = store.get(KEYS.chief, false) === true;
    if (!state.bots.some((b) => C.isChief(b)) && !seeded) {
      if (state.bots.length < C.MAX_BOTS) {
        let chief = C.createChief();
        if (state.bots.some((b) => b.id === chief.id)) chief = { ...chief, id: `chief-${Date.now().toString(36)}` };
        state.bots.unshift(chief);
        listDirty = true;
      }
      if (state.bots.some((b) => C.isChief(b))) store.set(KEYS.chief, true);
    } else if (!seeded) {
      store.set(KEYS.chief, true);
    }
    const chiefIndex = state.bots.findIndex((b) => C.isChief(b));
    if (chiefIndex > 0) {
      const [chief] = state.bots.splice(chiefIndex, 1);
      state.bots.unshift(chief);
      listDirty = true;
    }

    const rawThreads = store.get(KEYS.threads, null);
    const legacy = store.get(KEYS.chats, null);
    const rawActive = store.get(KEYS.active, {});
    state.groups = C.normalizeGroups(store.get(KEYS.groups, []));
    for (const bot of [...state.bots, ...state.groups]) {
      const arr =
        rawThreads && typeof rawThreads === 'object' && Array.isArray(rawThreads[bot.id]) ? rawThreads[bot.id] : [];
      const threads = [];
      for (const raw of arr) {
        const th = normalizeThread(raw);
        if (th) threads.push(th);
      }
      if (!threads.length) {
        const legacyMsgs = legacy && typeof legacy === 'object' && Array.isArray(legacy[bot.id]) ? legacy[bot.id] : null;
        if (legacyMsgs && legacyMsgs.length) {
          const th = normalizeThread({
            id: '',
            title: '',
            at: Number(legacyMsgs[legacyMsgs.length - 1]?.at) || Date.now(),
            messages: legacyMsgs,
          });
          if (th) threads.push(th);
        }
        if (!threads.length) threads.push(makeThread());
      }
      state.threads[bot.id] = threads;
      const want = rawActive && typeof rawActive === 'object' && typeof rawActive[bot.id] === 'string' ? rawActive[bot.id] : '';
      state.active[bot.id] = threads.some((th) => th.id === want) ? want : threads[0].id;
    }

    const saved = store.get(KEYS.selected, '');
    state.selected = ownerById(saved) ? saved : state.bots[0]?.id || state.groups[0]?.id || '';

    if (listDirty) saveList();
    saveGroups();
    saveThreads();
    saveActive();
    if (legacy !== null) {
      try {
        localStorage.removeItem(KEYS.chats);
      } catch {
        // Ancienne clé déjà absente.
      }
    }
  }

  loadState();
  state.pins = C.normalizePins(store.get(KEYS.pins, {}));
  state.drafts = C.normalizeDrafts(store.get(KEYS.drafts, {}));
  state.favorites = C.normalizeFavorites(store.get(KEYS.favorites, []));
  state.sort = C.normalizeSort(store.get(KEYS.sort, 'recent'));
  state.reactions = C.normalizeReactions(store.get(KEYS.reactions, {}));

  // --- Interface : références DOM ---------------------------------------------------------------

  let root = null;
  let sideList = null;
  let sideFoot = null;
  let searchInput = null;
  let mainEl = null;
  let modalEl = null;
  let toastsEl = null;
  let threadEl = null;
  let inputEl = null;
  let sendBtn = null;
  let stopInline = null;
  let streamBubble = null;
  let attachBar = null;
  let composerBotId = '';
  let countEl = null;
  let draftTimer = 0;
  let draftPending = null;
  const streamTimers = new Map();
  const delegateTimers = new Map();

  const TOOL_ICONS = { read: 'read', search: 'search', edit: 'edit', run: 'terminal', other: 'tool' };

  function toast(text) {
    if (!toastsEl) return;
    const node = el('div', 'fsw-cl-toast', text);
    toastsEl.append(node);
    setTimeout(() => {
      try {
        node.remove();
      } catch {
        // Déjà retiré.
      }
    }, 2600);
  }

  function clock(at) {
    try {
      const date = new Date(Number(at) || Date.now());
      return date.toLocaleTimeString(FR ? 'fr-FR' : 'en-US', { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  const providerLabel = (id) => {
    const label = C.PROVIDER_LABELS?.[id] || id || '';
    return !FR && label === 'Autres' ? 'Other' : label;
  };

  // --- Rendu Markdown sûr -----------------------------------------------------------------------

  function appendInline(node, text) {
    for (const tok of C.parseInline(text)) {
      if (tok.type === 'bold') node.append(el('strong', '', tok.text));
      else if (tok.type === 'italic') node.append(el('em', '', tok.text));
      else if (tok.type === 'code') node.append(el('code', '', tok.text));
      else if (tok.type === 'link' && /^https?:\/\//i.test(tok.href || '')) {
        const link = el('a', '', tok.text);
        link.href = tok.href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        node.append(link);
      } else node.append(document.createTextNode(tok.text ?? ''));
    }
  }

  function renderMarkdownInto(node, text) {
    node.replaceChildren();
    const blocks = C.parseMarkdown(text);
    if (!blocks.length) {
      node.append(document.createTextNode(String(text ?? '')));
      return;
    }
    for (const block of blocks) {
      if (block.type === 'code') {
        node.append(el('pre', 'fsw-cl-md-code', block.text));
      } else if (block.type === 'heading') {
        const level = Math.min(3, Math.max(1, Number(block.level) || 1));
        const head = el(`h${level}`);
        appendInline(head, block.text);
        node.append(head);
      } else if (block.type === 'list') {
        const list = el(block.ordered ? 'ol' : 'ul');
        for (const item of block.items) {
          const li = el('li');
          appendInline(li, item);
          list.append(li);
        }
        node.append(list);
      } else if (block.type === 'quote') {
        const quote = el('blockquote');
        quote.style.whiteSpace = 'pre-wrap';
        appendInline(quote, block.text);
        node.append(quote);
      } else {
        const p = el('p');
        p.style.whiteSpace = 'pre-wrap';
        appendInline(p, block.text);
        node.append(p);
      }
    }
  }

  // --- API FranceStudent IA, jeton et outils natifs ---------------------------------------------

  function fetchApi(url, options) {
    window.__fspColocCall = true;
    try {
      return window.fetch(url, options);
    } finally {
      window.__fspColocCall = false;
    }
  }

  async function authHeaders(stream = true) {
    const session = await window.__TAURI_INTERNALS__?.invoke?.('desktop_session');
    if (!session?.accessToken) throw new Error(t('Session expirée : reconnecte-toi.', 'Session expired: sign in again.'));
    const headers = {
      authorization: `Bearer ${session.accessToken}`,
      'content-type': 'application/json',
      accept: stream ? 'text/event-stream' : 'application/json',
      'francestudent-client-platform': 'web_fs_ai',
    };
    try {
      const device = localStorage.getItem('francestudent-device-id');
      if (device) headers['francestudent-device-id'] = device;
    } catch {
      // En-tête facultatif.
    }
    return headers;
  }

  function appModelId() {
    try {
      const value = Number(localStorage.getItem('fs.agentId'));
      if (C.modelById(value)) return value;
    } catch {
      // Stockage indisponible.
    }
    return C.DEFAULT_MODEL;
  }

  const effectiveModel = (bot) => C.resolveModel(bot?.model, appModelId());

  // Canal natif fsplus:work réservé à cet onglet : identifiants 910000000+.
  const bridge = window.chrome?.webview || null;
  const pendingWork = new Map();
  let workSerial = 0;
  if (bridge?.addEventListener) {
    bridge.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string' || !data.startsWith('fsplus:work:')) return;
      let message;
      try {
        message = JSON.parse(data.slice('fsplus:work:'.length));
      } catch {
        return;
      }
      if (!message || typeof message.id !== 'number' || message.id < WORK_BASE || message.id >= WORK_BASE + 1000000) return;
      const pending = pendingWork.get(message.id);
      if (!pending) return;
      pendingWork.delete(message.id);
      if (message.ok) pending.resolve(message.value ?? null);
      else pending.reject(new Error(String(message.error || 'FS Plus error.')));
    });
  }

  function workCall(op, extra = {}, timeoutMs = 30000) {
    if (!bridge?.postMessage) return Promise.reject(new Error('IPC unavailable.'));
    return new Promise((resolve, reject) => {
      const id = WORK_BASE + ++workSerial;
      const timer = setTimeout(() => {
        pendingWork.delete(id);
        reject(new Error(t('Délai dépassé.', 'Timed out.')));
      }, timeoutMs);
      pendingWork.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      try {
        bridge.postMessage('fsplus:work:' + JSON.stringify({ id, op, ...extra }));
      } catch (e) {
        clearTimeout(timer);
        pendingWork.delete(id);
        reject(e);
      }
    });
  }

  let projectPath = '';
  let projectPromise = null;
  let projectDone = false;
  function ensureProject() {
    if (projectDone || projectPromise) return projectPromise;
    projectPromise = workCall('project', {}, 5000)
      .then((value) => {
        if (value && typeof value.path === 'string') projectPath = value.path;
      })
      .catch(() => {})
      .finally(() => {
        projectDone = true;
      });
    return projectPromise;
  }

  function normalizeToolResult(raw) {
    if (typeof L.toolResult === 'function') return L.toolResult(raw);
    const isError = Boolean(raw && typeof raw === 'object' && raw.isError);
    let output = '';
    if (typeof raw === 'string') output = raw;
    else if (raw && typeof raw === 'object' && raw.output !== undefined) {
      output = typeof raw.output === 'string' ? raw.output : JSON.stringify(raw.output);
    }
    return { ok: !isError, output };
  }

  async function invokeTool(name, args) {
    if (!window.__TAURI_INTERNALS__?.invoke) throw new Error('IPC unavailable.');
    window.__fspColocCall = true;
    let pending;
    try {
      pending = window.__TAURI_INTERNALS__.invoke('desktop_tools_run', { name, arguments: args });
    } finally {
      window.__fspColocCall = false;
    }
    return pending;
  }

  async function executeTool(bot, name, args, threadId) {
    const profile = C.normalizeProfile(bot);
    if (!C.allowedTools(profile).includes(name)) {
      return {
        output: `Refused: the ${profile.name} Coloc cannot use ${name}. Do not retry it; say what you cannot do.`,
        isError: true,
      };
    }
    if (C.needsApproval(name, profile, args)) {
      const allowed = await askApproval(threadId, bot, name, args);
      if (!allowed) {
        return {
          output: 'The user denied this action. Do not retry it; continue without it or ask how to proceed.',
          isError: true,
          denied: true,
        };
      }
    }
    try {
      if (name === 'run_command') {
        const command = String(args?.command ?? '').trim();
        if (!command) return { output: 'Empty command.', isError: true };
        const timeout = Math.max(1, Math.min(600, Math.floor(Number(args?.timeout_seconds) || 0) || 120));
        const value = await workCall(
          'shell',
          { command, cwd: String(args?.cwd ?? '').trim(), timeout },
          timeout * 1000 + 20000,
        );
        return { output: String(value?.output ?? ''), isError: Boolean(value?.isError) };
      }
      const raw = await invokeTool(name, args);
      const parsed = normalizeToolResult(raw);
      return { output: String(parsed.output ?? ''), isError: !parsed.ok };
    } catch (e) {
      return { output: String(e?.message ?? e), isError: true };
    }
  }

  // --- Approbations -----------------------------------------------------------------------------

  function askText(name, args) {
    const target = C.stepTarget(name, args) || '…';
    if (name === 'run_command') return t('Lancer cette commande ?', 'Run this command?');
    if (name === 'edit_file' || name === 'write_file') {
      return t(`Modifier le fichier « ${target} » ?`, `Edit the file "${target}"?`);
    }
    return t(`Autoriser ${name} ?`, `Allow ${name}?`);
  }

  function askApproval(threadId, bot, name, args) {
    return new Promise((resolve) => {
      state.asks.set(threadId, { botId: bot.id, name, args, resolve: (allowed) => resolve(allowed) });
      renderMainIfSelected(bot.id, true, threadId);
    });
  }

  function resolveAsk(threadId, choice) {
    const ask = state.asks.get(threadId);
    if (!ask) return;
    state.asks.delete(threadId);
    let allowed = false;
    if (choice === 'always') {
      allowed = true;
      const bot = state.bots.find((b) => b.id === ask.botId);
      if (bot) {
        bot.grants = C.addGrant(bot, ask.name, ask.args);
        saveList();
        if (ask.name === 'edit_file' || ask.name === 'write_file') {
          toast(t('Modifications de fichiers toujours autorisées', 'File edits always allowed'));
        } else if (ask.name === 'run_command') {
          toast(t('Commande toujours autorisée', 'Command always allowed'));
        } else {
          toast(t('Action toujours autorisée', 'Action always allowed'));
        }
      }
    } else {
      allowed = Boolean(choice);
    }
    try {
      ask.resolve(allowed);
    } catch {
      // Déjà résolue.
    }
    const bot = state.bots.find((b) => b.id === ask.botId);
    if (bot) renderMainIfSelected(bot.id, false, threadId);
  }

  // --- Rendu : liste des colocs -----------------------------------------------------------------

  function openSearchHit(hit) {
    if (!hit || !ownerById(hit.ownerId)) return;
    if (hit.kind === 'group') selectGroup(hit.ownerId);
    else selectBot(hit.ownerId);
    if (hit.threadId && threadById(hit.ownerId, hit.threadId)) switchThread(hit.ownerId, hit.threadId);
  }

  function buildSearchResults(query) {
    const hits = C.searchColocs({
      bots: state.bots,
      groups: state.groups,
      threads: state.threads,
      query,
      limit: 40,
    });
    const box = el('div', 'fsw-cl-results');
    if (!hits.length) {
      box.append(el('div', 'fsw-cl-empty-list', t('Aucun résultat.', 'No result.')));
      return box;
    }
    box.append(el('div', 'fsw-cl-side-title', t('Résultats', 'Results')));
    for (const hit of hits) {
      const item = button('fsw-cl-result', '', () => openSearchHit(hit));
      const av = el('span', 'fsw-cl-avatar fsw-cl-result-ico', hit.emoji || '🤖');
      av.dataset.tone = 'teal';
      const main = el('span', 'fsw-cl-result-main');
      const kindLabel =
        hit.kind === 'memory'
          ? t('Mémoire', 'Memory')
          : hit.kind === 'bot'
            ? t('Coloc', 'Coloc')
            : hit.kind === 'group'
              ? t('Groupe', 'Group')
              : t('Conversation', 'Conversation');
      main.append(
        el('span', 'fsw-cl-result-top', `${hit.name} · ${kindLabel}`),
        el('span', 'fsw-cl-result-title', hit.title || ''),
        el('span', 'fsw-cl-result-snippet', hit.snippet || ''),
      );
      item.append(av, main);
      if (hit.ownerId === state.selected) item.dataset.on = 'true';
      box.append(item);
    }
    return box;
  }

  function toggleFavorite(botId) {
    const was = state.favorites.includes(botId);
    state.favorites = C.toggleFavorite(state.favorites, botId);
    saveFavorites();
    renderSide();
    toast(was ? t('Retiré des favoris', 'Removed from favorites') : t('Ajouté aux favoris', 'Added to favorites'));
  }

  function renderSideFoot() {
    if (!sideFoot) return;
    const count = state.bots.length;
    const groups = state.groups.length;
    sideFoot.replaceChildren(
      el(
        'span',
        '',
        `${count} ${count > 1 ? t('colocs', 'Colocs') : t('coloc', 'Coloc')}${groups ? ` · ${groups} ${groups > 1 ? t('groupes', 'groups') : t('groupe', 'group')}` : ''}`,
      ),
      el('span', '', 'FranceStudent IA'),
    );
  }

  function renderSide() {
    if (!sideList) return;
    sideList.replaceChildren();
    const rawQuery = state.filter.trim();
    if (rawQuery.length >= 2) {
      sideList.append(buildSearchResults(rawQuery));
      renderSideFoot();
      return;
    }
    const query = rawQuery.toLowerCase();
    const bots = C.sortColocs(
      state.bots.filter((b) => !query || b.name.toLowerCase().includes(query) || b.role.toLowerCase().includes(query)),
      state.favorites,
      state.sort,
      state.threads,
    );
    if (!bots.length) {
      sideList.append(
        el(
          'div',
          'fsw-cl-empty-list',
          state.bots.length
            ? t('Aucun coloc ne correspond.', 'No Coloc matches.')
            : t('Aucun coloc pour le moment.', 'No Coloc yet.'),
        ),
      );
    }
    for (const bot of bots) {
      const item = button('fsw-cl-item', '', () => selectBot(bot.id));
      item.dataset.on = String(bot.id === state.selected);
      item.dataset.id = bot.id;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(bot.id === state.selected));
      item.append(avatar(bot));
      const main = el('span', 'fsw-cl-item-main');
      const top = el('span', 'fsw-cl-item-top');
      top.append(el('b', 'fsw-cl-item-name', bot.name), el('span', 'fsw-cl-item-role', bot.role));
      const running = botRunning(bot.id);
      const preview = running
        ? t('Travaille…', 'Working…')
        : C.lastPreview(messagesOf(bot.id)) || t('Nouvelle conversation', 'New conversation');
      main.append(top, el('span', 'fsw-cl-item-preview', preview));
      item.append(main);
      const isFav = state.favorites.includes(bot.id);
      const fav = button(
        'fsw-cl-fav',
        '',
        (e) => {
          if (e?.stopPropagation) e.stopPropagation();
          toggleFavorite(bot.id);
        },
        {
          title: isFav
            ? t('Retirer des favoris', 'Remove from favorites')
            : t('Ajouter aux favoris', 'Add to favorites'),
        },
      );
      fav.dataset.on = String(isFav);
      fav.dataset.act = 'favorite';
      fav.setAttribute('aria-pressed', String(isFav));
      fav.append(icon('star'));
      item.append(fav);
      if (running) {
        const busy = el('span', 'fsw-cl-busy');
        busy.append(el('i', 'fsw-cl-spin'));
        item.append(busy);
      } else if (state.unread.has(bot.id) && bot.id !== state.selected) {
        item.append(el('i', 'fsw-cl-unread'));
      }
      sideList.append(item);
    }
    if (state.groups.length) {
      sideList.append(el('div', 'fsw-cl-side-title', t('Groupes', 'Groups')));
      for (const group of state.groups) {
        const count = C.groupSize(group, state.bots);
        const item = button('fsw-cl-item fsw-cl-group-item', '', () => selectGroup(group.id));
        item.dataset.on = String(group.id === state.selected);
        item.dataset.id = group.id;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(group.id === state.selected));
        const av = el('span', 'fsw-cl-avatar', group.emoji || '🫂');
        av.dataset.tone = 'sky';
        item.append(av);
        const main = el('span', 'fsw-cl-item-main');
        const top = el('span', 'fsw-cl-item-top');
        top.append(
          el('b', 'fsw-cl-item-name', C.groupTitle(group)),
          el('span', 'fsw-cl-item-role', `${count} ${count > 1 ? t('membres', 'members') : t('membre', 'member')}`),
        );
        const running = botRunning(group.id);
        const preview = running
          ? t('Le groupe travaille…', 'The group is working…')
          : C.lastPreview(messagesOf(group.id)) || t('Nouvelle conversation', 'New conversation');
        main.append(top, el('span', 'fsw-cl-item-preview', preview));
        item.append(main);
        if (running) {
          const busy = el('span', 'fsw-cl-busy');
          busy.append(el('i', 'fsw-cl-spin'));
          item.append(busy);
        } else if (state.unread.has(group.id) && group.id !== state.selected) {
          item.append(el('i', 'fsw-cl-unread'));
        }
        sideList.append(item);
      }
    }
    renderSideFoot();
  }

  // --- Conversation : brouillons, épingles, recherche, copie et réactions --------------------------

  const resetFind = () => {
    state.find.open = false;
    state.find.query = '';
    state.find.index = 0;
    state.find.hits = [];
  };

  function queueDraft(key, text) {
    draftPending = { key, text };
    if (draftTimer) clearTimeout(draftTimer);
    draftTimer = setTimeout(flushDraft, 400);
  }

  function flushDraft() {
    if (draftTimer) {
      clearTimeout(draftTimer);
      draftTimer = 0;
    }
    if (!draftPending) return;
    const { key, text } = draftPending;
    draftPending = null;
    const next = C.draftSet(state.drafts, key, text);
    if (JSON.stringify(next) === JSON.stringify(state.drafts)) return;
    state.drafts = next;
    saveDrafts();
  }

  function clearDraft(key) {
    if (draftPending && draftPending.key === key) {
      draftPending = null;
      if (draftTimer) {
        clearTimeout(draftTimer);
        draftTimer = 0;
      }
    }
    if (!C.draftGet(state.drafts, key)) return;
    state.drafts = C.draftSet(state.drafts, key, '');
    saveDrafts();
  }

  function updateCount() {
    if (!countEl) return;
    const { words, chars } = C.draftCounts(inputEl ? inputEl.value : '');
    if (!chars) {
      countEl.textContent = '';
      countEl.hidden = true;
      countEl.style.display = 'none';
      return;
    }
    countEl.hidden = false;
    countEl.style.display = '';
    countEl.textContent = t(
      `${words} ${words > 1 ? 'mots' : 'mot'} · ${chars} ${chars > 1 ? 'caractères' : 'caractère'}`,
      `${words} ${words === 1 ? 'word' : 'words'} · ${chars} ${chars === 1 ? 'character' : 'characters'}`,
    );
  }

  function fillComposer(text) {
    const value = String(text ?? '');
    if (!inputEl || !inputEl.isConnected) {
      const target = selectedTarget();
      if (target) {
        state.drafts = C.draftSet(state.drafts, `${target.id}:${activeThreadId(target.id)}`, value);
        saveDrafts();
        renderMain(false);
      }
      return;
    }
    inputEl.value = value;
    autoResize();
    syncComposer();
    updateCount();
    queueDraft(composerBotId, value);
    try {
      inputEl.focus();
      const end = inputEl.value.length;
      inputEl.setSelectionRange(end, end);
    } catch {
      // Focus impossible : rien à faire.
    }
  }

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Repli ci-dessous.
    }
    try {
      const area = el('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }

  function copyMessage(message) {
    const text = C.messageCopyText(message);
    if (!text) {
      toast(t('Rien à copier.', 'Nothing to copy.'));
      return;
    }
    copyToClipboard(text)
      .then((ok) => toast(ok ? t('Message copié', 'Message copied') : t('Copie impossible.', 'Copy failed.')))
      .catch(() => toast(t('Copie impossible.', 'Copy failed.')));
  }

  function scrollToMessage(messageId) {
    if (!threadEl || !messageId) return;
    for (const node of threadEl.querySelectorAll('[data-mid]')) {
      if (node.dataset.mid !== messageId) continue;
      try {
        node.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch {
        node.scrollIntoView();
      }
      node.classList.remove('fsw-cl-flash');
      void node.offsetWidth;
      node.classList.add('fsw-cl-flash');
      break;
    }
  }

  function togglePinMessage(threadId, messageId) {
    if (!threadId || !messageId) return;
    const was = (state.pins[threadId] || []).includes(messageId);
    const result = C.pinMessage(state.pins, threadId, messageId);
    if (result.full) {
      toast(
        t(
          `Maximum ${C.MAX_PINNED} messages épinglés par conversation.`,
          `Up to ${C.MAX_PINNED} pinned messages per conversation.`,
        ),
      );
      return;
    }
    if (!result.changed) return;
    state.pins = result.pins;
    savePins();
    toast(was ? t('Message désépinglé', 'Message unpinned') : t('Message épinglé', 'Message pinned'));
    renderMain(false);
  }

  function reactToMessage(messageId, emoji, btn) {
    if (!messageId || !btn) return;
    const result = C.toggleReaction(state.reactions, messageId, emoji);
    state.reactions = result.reactions;
    saveReactions();
    const active = result.count > 0;
    btn.dataset.on = String(active);
    btn.setAttribute('aria-pressed', String(active));
    const num = btn.querySelector('.fsw-cl-react-n');
    if (num) {
      num.textContent = active ? String(result.count) : '';
      num.hidden = !active;
      num.style.display = active ? '' : 'none';
    }
  }

  function buildReactionRow(messageId) {
    const row = el('div', 'fsw-cl-reactions');
    row.dataset.react = messageId;
    const mine = C.reactionsOf(state.reactions, messageId);
    for (const emoji of C.REACTION_EMOJIS) {
      const count = Number(mine[emoji] || 0);
      const btn = button('fsw-cl-react', '', () => reactToMessage(messageId, emoji, btn), {
        title: t(`Réagir ${emoji}`, `React ${emoji}`),
      });
      btn.dataset.emoji = emoji;
      btn.dataset.on = String(count > 0);
      btn.setAttribute('aria-pressed', String(count > 0));
      btn.append(el('span', 'fsw-cl-react-emoji', emoji));
      const num = el('span', 'fsw-cl-react-n', count > 0 ? String(count) : '');
      num.hidden = !(count > 0);
      if (!count) num.style.display = 'none';
      btn.append(num);
      row.append(btn);
    }
    return row;
  }

  function buildMsgFoot(threadId, message, opts = {}) {
    const foot = el('div', 'fsw-cl-bot-foot');
    const meta = el('div', 'fsw-cl-msg-meta');
    const pinned = (state.pins[threadId] || []).includes(message.id);
    const copy = iconButton('fsw-cl-msg-act', 'copy', t('Copier le message', 'Copy message'), () => copyMessage(message));
    copy.dataset.act = 'copy-message';
    const pin = iconButton(
      'fsw-cl-msg-act',
      'pin',
      pinned ? t('Désépingler', 'Unpin') : t('Épingler le message', 'Pin message'),
      () => togglePinMessage(threadId, message.id),
    );
    pin.dataset.act = 'pin-message';
    pin.dataset.on = String(pinned);
    meta.append(copy, pin);
    if (opts.regen) meta.append(opts.regen);
    foot.append(meta, buildReactionRow(message.id));
    return foot;
  }

  function buildPins(thread) {
    const entries = C.pinnedEntries(thread.messages, state.pins[thread.id] || []);
    if (!entries.length) return null;
    const box = el('div', 'fsw-cl-pins');
    box.dataset.pins = String(entries.length);
    for (const entry of entries) {
      const row = el('div', 'fsw-cl-pin-row');
      const go = button('fsw-cl-pin-go', '', () => scrollToMessage(entry.id), {
        title: t('Aller au message épinglé', 'Go to pinned message'),
      });
      const text = oneLine(C.messageCopyText(entry.message)).slice(0, 140);
      go.dataset.pinGo = entry.id;
      go.append(icon('pin'), el('span', 'fsw-cl-pin-text', text || t('Message épinglé', 'Pinned message')));
      const x = iconButton('fsw-cl-pin-x', 'close', t('Désépingler', 'Unpin'), () =>
        togglePinMessage(thread.id, entry.id),
      );
      x.dataset.act = 'unpin';
      row.append(go, x);
      box.append(row);
    }
    return box;
  }

  function applyFind(scroll = true) {
    if (!mainEl) return;
    const target = selectedTarget();
    if (!target) return;
    const thread = activeThread(target.id);
    const query = state.find.query;
    const hits = query.trim() ? C.searchMessages(thread.messages, query) : [];
    state.find.hits = hits;
    state.find.index = hits.length ? ((state.find.index % hits.length) + hits.length) % hits.length : 0;
    const activeId = hits.length ? thread.messages[hits[state.find.index]]?.id || '' : '';
    const hitIds = new Set(hits.map((i) => thread.messages[i]?.id).filter(Boolean));
    if (threadEl) {
      for (const node of threadEl.querySelectorAll('.fsw-cl-find-hit, .fsw-cl-find-on')) {
        node.classList.remove('fsw-cl-find-hit', 'fsw-cl-find-on');
      }
      let activeNode = null;
      for (const node of threadEl.querySelectorAll('[data-mid]')) {
        const id = node.dataset.mid;
        if (!id || !hitIds.has(id)) continue;
        node.classList.add('fsw-cl-find-hit');
        if (activeId && id === activeId) {
          node.classList.add('fsw-cl-find-on');
          activeNode = node;
        }
      }
      if (scroll && activeNode) {
        try {
          activeNode.scrollIntoView({ block: 'center', behavior: 'smooth' });
        } catch {
          activeNode.scrollIntoView();
        }
      }
    }
    const count = mainEl.querySelector('.fsw-cl-find-count');
    if (count) {
      const trimmed = query.trim();
      count.textContent = !trimmed
        ? ''
        : hits.length
          ? t(`${state.find.index + 1} sur ${hits.length}`, `${state.find.index + 1} of ${hits.length}`)
          : t('Aucun résultat', 'No result');
      count.dataset.none = String(Boolean(trimmed) && !hits.length);
    }
  }

  function stepFind(delta) {
    if (!state.find.open) return;
    if (!state.find.hits.length) {
      applyFind();
      return;
    }
    const total = state.find.hits.length;
    state.find.index = (((state.find.index + delta) % total) + total) % total;
    applyFind();
  }

  function buildFindBar() {
    const bar = el('div', 'fsw-cl-find');
    bar.setAttribute('role', 'search');
    bar.append(icon('search', 'fsw-cl-find-ico'));
    const field = el('input', 'fsw-cl-find-input');
    field.type = 'text';
    field.value = state.find.query;
    field.placeholder = t('Rechercher dans la conversation…', 'Search in this conversation…');
    field.setAttribute('aria-label', t('Rechercher dans la conversation', 'Search in the conversation'));
    const count = el('small', 'fsw-cl-find-count');
    field.addEventListener('input', () => {
      state.find.query = field.value;
      state.find.index = 0;
      applyFind();
    });
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        stepFind(e.shiftKey ? -1 : 1);
      }
    });
    const prev = iconButton('fsw-cl-find-btn', 'up', t('Résultat précédent', 'Previous result'), () => stepFind(-1));
    prev.dataset.act = 'find-prev';
    const next = iconButton('fsw-cl-find-btn', 'down', t('Résultat suivant', 'Next result'), () => stepFind(1));
    next.dataset.act = 'find-next';
    const close = iconButton('fsw-cl-find-btn', 'close', t('Fermer la recherche', 'Close search'), () => closeFind());
    close.dataset.act = 'find-close';
    bar.append(field, count, prev, next, close);
    return bar;
  }

  function toggleFind() {
    state.find.open = !state.find.open;
    if (!state.find.open) {
      state.find.query = '';
      state.find.index = 0;
      state.find.hits = [];
    }
    state.modelMenu = '';
    state.threadsMenu = '';
    renderMain(false);
    if (state.find.open && mainEl) {
      const field = mainEl.querySelector('.fsw-cl-find-input');
      if (field) {
        field.focus();
        field.select();
      }
    }
  }

  function closeFind() {
    if (!state.find.open) return;
    resetFind();
    renderMain(false);
    if (inputEl) focusComposer();
  }

  // --- Rendu : conversation ---------------------------------------------------------------------

  function buildEmpty() {
    const box = el('div', 'fsw-cl-empty');
    const badge = el('span', 'fsw-cl-empty-ico');
    badge.append(icon('logo'));
    box.append(
      badge,
      el('h2', '', t('Rencontre Colocs et tes Colocs', 'Meet Colocs and your Colocs')),
      el(
        'p',
        '',
        t(
          "Colocs, ton Chief of Staff, et tes colocs sont des agents IA FranceStudent IA adaptés d'OpenMausBot : chacun a son prénom, son rôle, sa mémoire, son modèle et ses conversations. Choisis un modèle dans la galerie pour commencer.",
          'Colocs, your Chief of Staff, and your Colocs are FranceStudent IA agents adapted from OpenMausBot: each has its own name, role, memory, model and conversations. Pick a template in the gallery to start.',
        ),
      ),
    );
    const actions = el('div', 'fsw-cl-hero-actions');
    const add = button('fsw-cl-hero-add', '', () => openCreateModal());
    add.append(icon('plus'), el('span', '', t('Ajouter un coloc', 'Add a Coloc')));
    const team = button('fsw-cl-team', '', () => createTeam());
    team.append(icon('users'), el('span', '', t("Créer l'équipe complète", 'Create the full team')));
    const roblox = button('fsw-cl-team', '', () => createTeam('roblox'));
    roblox.dataset.team = 'roblox';
    roblox.title = t('Modèle de base pour un développeur Roblox : scripts Luau, build, interface et test.', 'Basic template for a Roblox developer: Luau scripts, build, UI and testing.');
    roblox.append(icon('cube'), el('span', '', t('Équipe Roblox', 'Roblox team')));
    actions.append(add, team, roblox);
    box.append(actions);
    box.append(
      el(
        'small',
        'fsw-cl-credit',
        t("Adapté d'OpenMausBot (open source, Apache 2.0)", 'Adapted from OpenMausBot (open source, Apache 2.0)'),
      ),
    );
    return box;
  }

  function buildHero(bot) {
    const hero = el('div', 'fsw-cl-hero');
    hero.append(avatar(bot, 'fsw-cl-avatar-lg'));
    hero.append(el('h2', '', bot.name));
    hero.append(el('small', '', C.isChief(bot) ? t("Coordinateur d'équipe", 'Team coordinator') : bot.role));

    const preset = C.presetById(bot.presetId);
    let description = '';
    if (C.isChief(bot)) {
      description = t(
        "Chaque coloc garde sa mémoire, son modèle et ses consignes. Confie une tâche directement ici ou délègue-la à un spécialiste (révisions, code, rédaction, design…).",
        'Each Coloc keeps its own memory, model and instructions. Start a task here or delegate it to a specialist (study, code, writing, design…).',
      );
    } else if (preset && preset.hint) {
      description = preset.hint;
    } else {
      description = (bot.instructions || t('Pose ta question ou confie-moi une tâche.', 'Ask a question or give me a task.')).slice(0, 400);
    }
    hero.append(el('p', '', description));

    let suggestions = [];
    if (C.isChief(bot)) {
      suggestions = [
        t('Prépare un plan de révision sur mon cours', 'Build a study plan for my course'),
        t('Relis et améliore mon texte ou mon code', 'Review and improve my text or code'),
        t('Décompose mon projet en étapes concrètes', 'Break my project into concrete steps'),
      ];
    } else if (preset && Array.isArray(preset.tryAsking) && preset.tryAsking.length) {
      suggestions = preset.tryAsking
        .map((q) => (q && typeof q === 'object' ? q[FR ? 'fr' : 'en'] : String(q || '')))
        .filter(Boolean)
        .slice(0, 3);
    }
    if (!suggestions.length) {
      suggestions = [
        t('Présente-toi en une phrase', 'Introduce yourself in one sentence'),
        t('Que peux-tu faire ?', 'What can you do?'),
        t('Aide-moi sur ce projet', 'Help me with this project'),
      ];
    }
    const suggests = el('div', 'fsw-cl-suggests');
    for (const text of suggestions) {
      suggests.append(button('fsw-cl-suggest', text, () => fillComposer(text)));
    }
    hero.append(suggests);

    if (C.isChief(bot)) {
      const actions = el('div', 'fsw-cl-hero-actions');
      const add = button('fsw-cl-hero-add', '', () => openCreateModal());
      add.append(icon('plus'), el('span', '', t('Ajouter un coloc', 'Add a Coloc')));
      const team = button('fsw-cl-team', '', () => createTeam());
      team.append(icon('users'), el('span', '', t("Créer l'équipe complète", 'Create the full team')));
      const roblox = button('fsw-cl-team', '', () => createTeam('roblox'));
      roblox.dataset.team = 'roblox';
      roblox.title = t('Modèle de base pour un développeur Roblox : scripts Luau, build, interface et test.', 'Basic template for a Roblox developer: Luau scripts, build, UI and testing.');
      roblox.append(icon('cube'), el('span', '', t('Équipe Roblox', 'Roblox team')));
      actions.append(add, team, roblox);
      hero.append(actions);
      hero.append(
        el(
          'small',
          'fsw-cl-credit',
          t("Adapté d'OpenMausBot (open source, Apache 2.0)", 'Adapted from OpenMausBot (open source, Apache 2.0)'),
        ),
      );
    }
    return hero;
  }

  function buildTool(message) {
    const family = C.stepFamily(message.name);
    const stateName = ['running', 'done', 'failed', 'denied'].includes(message.state) ? message.state : 'done';
    const wrap = el('div', 'fsw-cl-tool');
    wrap.dataset.state = stateName;
    wrap.dataset.family = family;
    const line = button('fsw-cl-tool-line', '');
    line.type = 'button';
    line.append(
      icon(TOOL_ICONS[family] || TOOL_ICONS.other, 'fsw-cl-tool-ico'),
      el('span', 'fsw-cl-tool-label', message.label || C.toolLabel(message.name, message.args || {}, FR)),
    );
    if (stateName === 'running') line.append(el('i', 'fsw-cl-spin fsw-cl-tool-state'));
    else line.append(icon(stateName === 'done' ? 'check' : 'alert', 'fsw-cl-tool-state'));
    wrap.append(line);
    if (message.output) {
      const out = el('pre', 'fsw-cl-tool-out', message.output);
      out.hidden = true;
      wrap.append(out);
      line.addEventListener('click', () => {
        out.hidden = !out.hidden;
      });
    }
    return wrap;
  }

  function buildAsk(bot, ask, threadId) {
    const box = el('div', 'fsw-cl-ask');
    const head = el('div', 'fsw-cl-ask-head');
    head.append(icon('shield'), el('b', '', t('Autoriser cette action ?', 'Allow this action?')));
    box.append(head, el('div', 'fsw-cl-ask-text', askText(ask.name, ask.args)));
    const target = C.stepTarget(ask.name, ask.args);
    if (target && ['run_command', 'edit_file', 'write_file'].includes(ask.name)) {
      box.append(el('pre', 'fsw-cl-ask-code', target));
    }
    const actions = el('div', 'fsw-cl-ask-actions');
    actions.append(
      button('fsw-cl-deny', t('Refuser', 'Deny'), () => resolveAsk(threadId, false)),
      button('fsw-cl-allow', t('Autoriser', 'Allow'), () => resolveAsk(threadId, true)),
      button('fsw-cl-allow-always', t('Toujours autoriser', 'Always allow'), () => resolveAsk(threadId, 'always'), {
        title: t('Ne plus demander pour cette action', 'Never ask again for this action'),
      }),
    );
    box.append(actions);
    return box;
  }

  function stopDelegation(messageId) {
    const ctrl = state.delegations.get(messageId);
    if (!ctrl) return;
    ctrl.stopRequested = true;
    try {
      ctrl.controller.abort();
    } catch {
      // Déjà arrêtée.
    }
  }

  function buildDelegate(bot, message) {
    const stateName = ['running', 'done', 'failed'].includes(message.state) ? message.state : 'done';
    const card = el('div', 'fsw-cl-delegate');
    card.dataset.state = stateName;
    card.dataset.mid = message.id || '';
    const head = el('div', 'fsw-cl-delegate-head');
    const ico = el('span', 'fsw-cl-delegate-ico');
    ico.append(icon('users'));
    head.append(
      ico,
      el('span', 'fsw-cl-delegate-who', `${bot.name} → ${message.toEmoji || '🤖'} ${message.toName || t('Coloc', 'Coloc')}`),
      el('small', 'fsw-cl-delegate-time', clock(message.at)),
    );
    card.append(head);
    card.append(el('div', 'fsw-cl-delegate-q', message.question || ''));
    if (message.answer) {
      const answer = el('div', 'fsw-cl-delegate-a fsw-cl-md');
      renderMarkdownInto(answer, message.answer);
      card.append(answer);
    }
    if (stateName === 'running') {
      const row = el('div', 'fsw-cl-delegate-state');
      row.append(
        el('i', 'fsw-cl-spin'),
        el('span', '', t(`${message.toName || 'Le coloc'} répond…`, `${message.toName || 'The Coloc'} is replying…`)),
        button('fsw-cl-delegate-stop', t('Arrêter', 'Stop'), () => stopDelegation(message.id)),
      );
      card.append(row);
    }
    return card;
  }

  function buildFilesChips(files) {
    const box = el('div', 'fsw-cl-msg-files');
    for (const file of Array.isArray(files) ? files : []) {
      if (!file || !file.name) continue;
      const chip = el('span', 'fsw-cl-file-chip');
      chip.append(icon(file.kind === 'image' ? 'file' : 'paperclip'), el('span', '', file.name));
      box.append(chip);
    }
    return box;
  }

  function buildThread(bot) {
    const thread = activeThread(bot.id);
    const threadId = thread.id;
    const wrap = el('div', 'fsw-cl-thread');
    let bubble = null;
    const messages = thread.messages;
    if (!messages.length) {
      wrap.append(buildHero(bot));
      return { thread: wrap, bubble };
    }
    const pins = buildPins(thread);
    if (pins) wrap.append(pins);
    const idle = !state.running.has(threadId);
    for (let mi = 0; mi < messages.length; mi++) {
      const message = messages[mi];
      if (!message || typeof message !== 'object') continue;
      if (message.role === 'user') {
        const row = el('div', 'fsw-cl-msg fsw-cl-msg-user');
        row.dataset.mid = message.id || '';
        const hasFiles = Array.isArray(message.files) && message.files.length > 0;
        if (message.text || !hasFiles) row.append(el('div', 'fsw-cl-bubble', message.text || ''));
        if (hasFiles) row.append(buildFilesChips(message.files));
        const meta = el('div', 'fsw-cl-msg-meta');
        meta.append(el('small', 'fsw-cl-time', clock(message.at)));
        if (idle) {
          const pinned = (state.pins[threadId] || []).includes(message.id);
          const pin = iconButton(
            'fsw-cl-msg-act',
            'pin',
            pinned ? t('Désépingler', 'Unpin') : t('Épingler le message', 'Pin message'),
            () => togglePinMessage(threadId, message.id),
          );
          pin.dataset.act = 'pin-message';
          pin.dataset.on = String(pinned);
          meta.append(pin);
          const edit = iconButton('fsw-cl-msg-act', 'edit', t('Modifier le message', 'Edit message'), () => editMessage(bot, message.id));
          edit.dataset.act = 'edit-message';
          meta.append(edit);
        }
        row.append(meta);
        wrap.append(row);
      } else if (message.role === 'assistant') {
        const row = el('div', 'fsw-cl-msg fsw-cl-msg-bot');
        row.dataset.mid = message.id || '';
        row.append(avatar(bot, 'fsw-cl-avatar-sm'));
        const col = el('div', 'fsw-cl-bot-col');
        const body = el('div', 'fsw-cl-bubble fsw-cl-md');
        renderMarkdownInto(body, message.text || '');
        col.append(body);
        let regen = null;
        if (idle && mi === messages.length - 1) {
          regen = iconButton('fsw-cl-msg-act', 'reload', t('Régénérer la réponse', 'Regenerate answer'), () => regenerate(bot));
          regen.dataset.act = 'regenerate';
        }
        if (message.id) col.append(buildMsgFoot(threadId, message, { regen }));
        else if (regen) col.append(regen);
        row.append(col);
        wrap.append(row);
      } else if (message.role === 'tool') {
        wrap.append(buildTool(message));
      } else if (message.role === 'delegate') {
        wrap.append(buildDelegate(bot, message));
      }
    }
    const ask = state.asks.get(threadId);
    if (ask) wrap.append(buildAsk(bot, ask, threadId));
    const error = state.errors.get(threadId);
    if (error) wrap.append(el('div', 'fsw-cl-error', error));
    if (state.running.has(threadId)) {
      const row = el('div', 'fsw-cl-msg fsw-cl-msg-bot');
      row.append(avatar(bot, 'fsw-cl-avatar-sm'));
      bubble = el('div', 'fsw-cl-bubble fsw-cl-md');
      const streaming = state.streaming.get(threadId);
      if (streaming && streaming.text) renderMarkdownInto(bubble, streaming.text);
      else bubble.append(el('i', 'fsw-cl-spin'));
      row.append(bubble);
      wrap.append(row);
    }
    return { thread: wrap, bubble };
  }

  // --- Groupes : en-tête, fil, composeur ---------------------------------------------------------

  function buildGroupHead(group) {
    const head = el('header', 'fsw-cl-head');
    const av = el('span', 'fsw-cl-avatar', group.emoji || '🫂');
    av.dataset.tone = 'sky';
    head.append(av);
    const members = C.groupMembers(group, state.bots);
    const chats = C.groupChats(group);
    const info = el('div', 'fsw-cl-head-info');
    info.append(
      el('b', '', C.groupTitle(group)),
      el(
        'small',
        '',
        [...members.map((m) => `${m.emoji || '🤖'} ${m.name}`), ...chats.map((c) => `💬 ${c.title}`)].join(', ') ||
          t('Aucun membre', 'No member'),
      ),
    );
    head.append(info);
    const actions = el('div', 'fsw-cl-head-actions');
    const findBtn = iconButton('fsw-cl-act', 'search', t('Rechercher dans la conversation', 'Search in the conversation'), () => toggleFind());
    findBtn.dataset.act = 'find';
    findBtn.dataset.on = String(state.find.open);
    findBtn.setAttribute('aria-pressed', String(state.find.open));
    actions.append(findBtn);
    const threadId = activeThreadId(group.id);
    if (state.running.has(threadId)) {
      const stop = button('fsw-cl-stop', '', () => stopBot(group.id), { title: t('Arrêter', 'Stop') });
      stop.append(icon('stop'), el('span', '', 'Stop'));
      actions.append(stop);
    }
    const threads = iconButton('fsw-cl-act', 'history', t('Conversations', 'Conversations'), () => {
      state.threadsMenu = state.threadsMenu === group.id ? '' : group.id;
      state.modelMenu = '';
      renderMain();
    });
    threads.dataset.act = 'threads';
    threads.setAttribute('aria-haspopup', 'menu');
    threads.setAttribute('aria-expanded', String(state.threadsMenu === group.id));
    const fresh = iconButton('fsw-cl-act', 'plus', t('Nouvelle conversation', 'New conversation'), () => newThread(group.id));
    fresh.dataset.act = 'new';
    const edit = iconButton('fsw-cl-act', 'edit', t('Modifier le groupe', 'Edit group'), () => openGroupModal(group));
    edit.dataset.act = 'edit';
    const exportBtn = iconButton('fsw-cl-act', 'download', t('Exporter la conversation en Markdown', 'Export conversation as Markdown'), () => exportConversation(group));
    exportBtn.dataset.act = 'export';
    const remove = iconButton('fsw-cl-act', 'trash', t('Supprimer le groupe', 'Delete group'), () => {
      state.confirm = { kind: 'group', groupId: group.id };
      renderModal();
    });
    remove.dataset.act = 'delete';
    actions.append(threads, fresh, edit, exportBtn, remove);
    head.append(actions);
    if (state.threadsMenu === group.id) head.append(buildThreadsMenu(group));
    return head;
  }

  function buildGroupThread(group) {
    const thread = activeThread(group.id);
    const wrap = el('div', 'fsw-cl-thread');
    const messages = thread.messages;
    if (!messages.length) {
      const box = el('div', 'fsw-cl-empty');
      const badge = el('span', 'fsw-cl-empty-ico');
      badge.append(icon('users'));
      box.append(badge, el('h2', '', C.groupTitle(group)));
      const members = C.groupMembers(group, state.bots);
      const chats = C.groupChats(group);
      const names = [...members.map((m) => m.name), ...chats.map((c) => `💬 ${c.title}`)];
      box.append(
        el(
          'p',
          '',
          names.length
            ? t(
                `Pose une question au groupe : ${names.join(', ')}. Chaque membre répond avec son propre modèle et sa mémoire ; une conversation classique répond avec son historique.`,
                `Ask the group a question: ${names.join(', ')}. Each member answers with its own model and memory; a classic chat answers with its history.`,
              )
            : t('Ce groupe ne contient plus de membre. Modifie-le ou supprime-le.', 'This group has no member left. Edit or delete it.'),
        ),
      );
      const suggestions = el('div', 'fsw-cl-suggests');
      for (const text of C.groupSuggestions(FR)) {
        suggestions.append(button('fsw-cl-suggest', text, () => fillComposer(text)));
      }
      box.append(suggestions);
      wrap.append(box);
      return wrap;
    }
    const pins = buildPins(thread);
    if (pins) wrap.append(pins);
    const idle = !state.running.has(thread.id);
    for (const message of messages) {
      if (!message || typeof message !== 'object') continue;
      if (message.role === 'user') {
        const row = el('div', 'fsw-cl-msg fsw-cl-msg-user');
        row.dataset.mid = message.id || '';
        const hasFiles = Array.isArray(message.files) && message.files.length > 0;
        if (message.text || !hasFiles) row.append(el('div', 'fsw-cl-bubble', message.text || ''));
        if (hasFiles) row.append(buildFilesChips(message.files));
        const meta = el('div', 'fsw-cl-msg-meta');
        meta.append(el('small', 'fsw-cl-time', clock(message.at)));
        if (idle) {
          const pinned = (state.pins[thread.id] || []).includes(message.id);
          const pin = iconButton(
            'fsw-cl-msg-act',
            'pin',
            pinned ? t('Désépingler', 'Unpin') : t('Épingler le message', 'Pin message'),
            () => togglePinMessage(thread.id, message.id),
          );
          pin.dataset.act = 'pin-message';
          pin.dataset.on = String(pinned);
          meta.append(pin);
          const edit = iconButton('fsw-cl-msg-act', 'edit', t('Modifier le message', 'Edit message'), () => editMessage(group, message.id));
          edit.dataset.act = 'edit-message';
          meta.append(edit);
        }
        row.append(meta);
        wrap.append(row);
      } else if (message.role === 'group') {
        const stateName = ['running', 'done', 'failed'].includes(message.state) ? message.state : 'done';
        const card = el('div', 'fsw-cl-gmsg');
        card.dataset.state = stateName;
        card.dataset.mid = message.id || '';
        card.dataset.bot = message.botId || '';
        const isChat = String(message.botId || '').startsWith('chat:');
        const member = state.bots.find((b) => b.id === message.botId);
        const h = el('div', 'fsw-cl-gmsg-head');
        const av = el('span', 'fsw-cl-avatar fsw-cl-avatar-sm', member ? member.emoji || '🤖' : message.emoji || (isChat ? '💬' : '🤖'));
        av.dataset.tone = member ? member.tone || 'teal' : message.tone || (isChat ? 'sky' : 'teal');
        h.append(
          av,
          el('b', 'fsw-cl-gmsg-name', member ? member.name : message.name || (isChat ? t('Conversation', 'Conversation') : t('Coloc', 'Coloc'))),
          el('small', 'fsw-cl-gmsg-time', clock(message.at)),
        );
        card.append(h);
        if (message.text) {
          const body = el('div', 'fsw-cl-gmsg-body fsw-cl-md');
          renderMarkdownInto(body, message.text);
          card.append(body);
          if (message.id) card.append(buildMsgFoot(thread.id, message));
        } else if (stateName === 'running') {
          const wait = el('div', 'fsw-cl-gmsg-wait');
          wait.append(el('i', 'fsw-cl-spin'), el('span', '', t('Réfléchit…', 'Thinking…')));
          card.append(wait);
        } else {
          card.append(el('div', 'fsw-cl-gmsg-wait', t('Pas de réponse.', 'No answer.')));
        }
        wrap.append(card);
      }
    }
    const error = state.errors.get(thread.id);
    if (error) wrap.append(el('div', 'fsw-cl-error', error));
    return wrap;
  }

  function buildModelMenu(bot) {
    const menu = el('div', 'fsw-cl-model-menu');
    menu.setAttribute('role', 'menu');
    menu.append(el('div', 'fsw-cl-menu-head', t(`Modèle de ${bot.name}`, `${bot.name}'s model`)));

    const makeItem = (id, name, sub, tag, selected) => {
      const item = button('fsw-cl-model-item', '', () => setBotModel(bot, id));
      item.dataset.model = String(id);
      item.dataset.on = String(selected);
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(selected));
      item.append(el('span', 'fsw-cl-model-name', name));
      if (tag) item.append(el('span', 'fsw-cl-model-tag', tag));
      if (sub) item.append(el('span', 'fsw-cl-model-sub', sub));
      if (selected) item.append(icon('check', 'fsw-cl-model-check'));
      return item;
    };

    const defaultItem = makeItem(0, t("Modèle de l'application", 'App model'), C.modelLabel(appModelId()), '', bot.model === 0);
    defaultItem.classList.add('fsw-cl-model-default');
    menu.append(defaultItem, el('div', 'fsw-cl-model-sep'));

    for (const group of C.modelGroups()) {
      menu.append(el('div', 'fsw-cl-model-group', providerLabel(group.id)));
      for (const model of group.models) {
        menu.append(makeItem(model.id, model.label, '', providerLabel(model.provider), bot.model === model.id));
      }
    }
    return menu;
  }

  function buildThreadsMenu(owner) {
    const menu = el('div', 'fsw-cl-threads-menu');
    menu.append(el('div', 'fsw-cl-menu-head', t('Conversations', 'Conversations')));
    const activeId = activeThreadId(owner.id);
    const all = threadsOf(owner.id);
    const shown = C.sortThreads(all.filter((thread) => !thread.archived));
    const archived = all.filter((thread) => thread.archived);
    const makeItem = (thread) => {
      const item = el('div', 'fsw-cl-thread-item');
      item.dataset.on = String(thread.id === activeId);
      const open = button('fsw-cl-thread-open', '', () => switchThread(owner.id, thread.id));
      open.dataset.thread = thread.id;
      const title = C.threadTitle(thread.messages) || thread.title || t('Nouvelle conversation', 'New conversation');
      open.append(
        el('span', 'fsw-cl-thread-name', title),
        el('span', 'fsw-cl-thread-preview', C.lastPreview(thread.messages) || t('Aucun message', 'No messages')),
      );
      const pin = iconButton(
        'fsw-cl-thread-del fsw-cl-thread-btn',
        'pin',
        thread.pinned ? t('Désépingler', 'Unpin') : t('Épingler', 'Pin'),
        (e) => {
          if (e?.stopPropagation) e.stopPropagation();
          togglePin(owner.id, thread.id);
        },
      );
      pin.dataset.act = 'pin';
      pin.dataset.thread = thread.id;
      const archive = iconButton(
        'fsw-cl-thread-del fsw-cl-thread-btn',
        'archive',
        thread.archived ? t('Désarchiver', 'Unarchive') : t('Archiver', 'Archive'),
        (e) => {
          if (e?.stopPropagation) e.stopPropagation();
          toggleArchive(owner.id, thread.id);
        },
      );
      archive.dataset.act = 'archive';
      archive.dataset.thread = thread.id;
      const del = iconButton(
        'fsw-cl-thread-del',
        'trash',
        t('Supprimer la conversation', 'Delete conversation'),
        (e) => {
          if (e?.stopPropagation) e.stopPropagation();
          state.threadsMenu = '';
          state.confirm = { kind: 'thread', ownerId: owner.id, threadId: thread.id };
          renderMain();
          renderModal();
        },
      );
      del.dataset.thread = thread.id;
      item.append(open, pin, archive, del);
      return item;
    };
    if (!shown.length) menu.append(el('div', 'fsw-cl-menu-empty', t('Aucune conversation.', 'No conversation.')));
    for (const thread of shown) menu.append(makeItem(thread));
    if (archived.length || state.showArchived) {
      const more = button(
        'fsw-cl-thread-more',
        state.showArchived
          ? t('Masquer les archives', 'Hide archived')
          : t(`Afficher les archives (${archived.length})`, `Show archived (${archived.length})`),
        () => {
          state.showArchived = !state.showArchived;
          renderMain();
        },
      );
      menu.append(more);
      if (state.showArchived) for (const thread of archived) menu.append(makeItem(thread));
    }
    return menu;
  }

  function buildHead(bot) {
    const head = el('header', 'fsw-cl-head');
    head.append(avatar(bot));
    const info = el('div', 'fsw-cl-head-info');
    info.append(el('b', '', bot.name), el('small', '', `${bot.role} · FranceStudent IA`));
    head.append(info);
    const actions = el('div', 'fsw-cl-head-actions');

    const modelBtn = button('fsw-cl-model-btn', '', () => {
      state.modelMenu = state.modelMenu === bot.id ? '' : bot.id;
      state.threadsMenu = '';
      renderMain();
    }, { title: t('Choisir le modèle', 'Choose model') });
    modelBtn.dataset.act = 'model';
    modelBtn.setAttribute('aria-haspopup', 'menu');
    modelBtn.setAttribute('aria-expanded', String(state.modelMenu === bot.id));
    modelBtn.append(el('span', 'fsw-cl-model-btn-name', C.modelLabel(effectiveModel(bot))), icon('chevron', 'fsw-cl-chev'));
    actions.append(modelBtn);

    const findBtn = iconButton('fsw-cl-act', 'search', t('Rechercher dans la conversation', 'Search in the conversation'), () => toggleFind());
    findBtn.dataset.act = 'find';
    findBtn.dataset.on = String(state.find.open);
    findBtn.setAttribute('aria-pressed', String(state.find.open));
    actions.append(findBtn);

    const threadId = activeThreadId(bot.id);
    if (state.running.has(threadId)) {
      const stop = button('fsw-cl-stop', '', () => stopBot(bot.id), { title: t('Arrêter', 'Stop') });
      stop.append(icon('stop'), el('span', '', 'Stop'));
      actions.append(stop);
    }

    const threads = iconButton('fsw-cl-act', 'history', t('Conversations', 'Conversations'), () => {
      state.threadsMenu = state.threadsMenu === bot.id ? '' : bot.id;
      state.modelMenu = '';
      renderMain();
    });
    threads.dataset.act = 'threads';
    threads.setAttribute('aria-haspopup', 'menu');
    threads.setAttribute('aria-expanded', String(state.threadsMenu === bot.id));

    const fresh = iconButton('fsw-cl-act', 'plus', t('Nouvelle conversation', 'New conversation'), () => newThread(bot.id));
    fresh.dataset.act = 'new';

    const edit = iconButton('fsw-cl-act', 'edit', t('Modifier le coloc', 'Edit Coloc'), () => openEditModal(bot));
    edit.dataset.act = 'edit';

    const exportMd = iconButton(
      'fsw-cl-act',
      'download',
      t('Exporter la conversation en Markdown', 'Export conversation as Markdown'),
      () => exportConversation(bot),
    );
    exportMd.dataset.act = 'export';

    const exportProfileBtn = iconButton('fsw-cl-act', 'share', t('Exporter le profil', 'Export profile'), () => exportProfile(bot));
    exportProfileBtn.dataset.act = 'export-profile';

    const memories = iconButton('fsw-cl-act', 'brain', t('Mémoires des colocs', 'Colocs memories'), () => openMemoriesModal());
    memories.dataset.act = 'memories';

    const remove = iconButton('fsw-cl-act', 'trash', t('Supprimer le coloc', 'Delete Coloc'), () => {
      state.confirm = { kind: 'delete', botId: bot.id };
      renderModal();
    });
    remove.dataset.act = 'delete';
    remove.hidden = C.isChief(bot);
    if (C.isChief(bot)) remove.style.display = 'none';

    actions.append(threads, fresh, edit, exportMd, exportProfileBtn, memories, remove);
    head.append(actions);

    if (state.modelMenu === bot.id) head.append(buildModelMenu(bot));
    if (state.threadsMenu === bot.id) head.append(buildThreadsMenu(bot));
    return head;
  }

  function autoResize() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(160, Math.max(34, inputEl.scrollHeight || 34))}px`;
  }

  // --- File d'attente : demandes empilées pendant une réponse ------------------------------------

  const queueFor = (threadId) => (threadId && Array.isArray(state.queues[threadId]) ? state.queues[threadId] : []);
  const setQueue = (threadId, list) => {
    if (!threadId) return;
    if (Array.isArray(list) && list.length) state.queues[threadId] = list;
    else delete state.queues[threadId];
  };
  const ownerOfThread = (threadId) => {
    const bot = state.bots.find((b) => threadById(b.id, threadId));
    if (bot) return { bot };
    const group = state.groups.find((g) => threadById(g.id, threadId));
    return group ? { group } : null;
  };

  // Envoie la première demande en attente de la conversation, s'il n'y a rien en cours.
  function drainQueue(threadId) {
    if (!threadId || state.running.has(threadId)) return false;
    const list = queueFor(threadId);
    if (!list.length) return false;
    const owner = ownerOfThread(threadId);
    if (!owner) {
      setQueue(threadId, []);
      return false;
    }
    const { head, rest } = C.queueShift(list);
    setQueue(threadId, rest);
    if (!head) return false;
    if (owner.group) sendGroupMessage(owner.group, head.text, head.files || [], threadId);
    else sendMessage(owner.bot, head.text, head.files || [], threadId);
    return true;
  }

  // « Envoyer maintenant » : cette demande passe en tête et part tout de suite ; la réponse en
  // cours est coupée et la file continue ensuite.
  function sendQueuedNow(threadId, itemId) {
    const list = queueFor(threadId);
    if (!list.some((item) => item.id === itemId)) return;
    setQueue(threadId, C.queueFront(list, itemId));
    state.queueEdit = null;
    if (state.running.has(threadId)) stopThreadRuntime(threadId, true);
    else drainQueue(threadId);
    if (state.open) renderMain();
  }

  function removeQueued(threadId, itemId) {
    setQueue(threadId, C.queueRemove(queueFor(threadId), itemId));
    if (state.queueEdit && state.queueEdit.id === itemId) state.queueEdit = null;
    if (state.open) renderMain();
    focusComposer();
  }

  // Liste des demandes en attente, au-dessus du champ de saisie : glisser pour réordonner,
  // ↵ pour envoyer tout de suite, crayon pour modifier, corbeille pour retirer.
  function buildQueue(threadId) {
    const list = queueFor(threadId);
    if (!list.length) return null;
    const wrap = el('div', 'fsw-cl-queue');
    wrap.dataset.queue = threadId;
    const running = state.running.has(threadId);
    const head = el('div', 'fsw-cl-queue-head');
    head.append(
      el('span', 'fsw-cl-queue-title', t(`File d'attente (${list.length})`, `Queue (${list.length})`)),
      el(
        'small',
        'fsw-cl-queue-hint',
        running
          ? t('part après la réponse en cours', 'starts after the current reply')
          : t('en attente : ↵ pour lancer', 'waiting: ↵ to start'),
      ),
    );
    wrap.append(head);
    let dragId = '';
    const editing = state.queueEdit && state.queueEdit.threadId === threadId ? state.queueEdit.id : '';
    for (const item of list) {
      const row = el('div', 'fsw-cl-queue-row');
      row.dataset.queueId = item.id;
      row.draggable = editing !== item.id;
      row.addEventListener('dragstart', (e) => {
        dragId = item.id;
        row.classList.add('is-drag');
        try {
          e.dataTransfer.setData('text/plain', item.id);
          e.dataTransfer.effectAllowed = 'move';
        } catch (err) {
          // Glisser non disponible.
        }
      });
      row.addEventListener('dragend', () => {
        dragId = '';
        row.classList.remove('is-drag');
        for (const node of wrap.querySelectorAll('.is-over')) node.classList.remove('is-over');
      });
      row.addEventListener('dragover', (e) => {
        if (dragId && dragId !== item.id) {
          e.preventDefault();
          row.classList.add('is-over');
        }
      });
      row.addEventListener('dragleave', () => row.classList.remove('is-over'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('is-over');
        if (!dragId || dragId === item.id) return;
        setQueue(threadId, C.queueMove(queueFor(threadId), dragId, item.id));
        dragId = '';
        if (state.open) renderMain();
      });
      const grip = el('span', 'fsw-cl-q-grip', '⋮⋮');
      grip.title = t('Glisser pour réordonner', 'Drag to reorder');
      grip.setAttribute('aria-hidden', 'true');
      row.append(grip);
      if (editing === item.id) {
        const input = el('input', 'fsw-cl-q-input');
        input.type = 'text';
        input.value = item.text;
        input.maxLength = C.MAX_TEXT;
        input.setAttribute('aria-label', t('Modifier la demande en attente', 'Edit the queued prompt'));
        const save = () => {
          if (!state.queueEdit || state.queueEdit.id !== item.id) return;
          state.queueEdit = null;
          setQueue(threadId, C.queueEdit(queueFor(threadId), item.id, input.value));
          if (state.open) renderMain();
          focusComposer();
        };
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !e.isComposing) {
            e.preventDefault();
            save();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            state.queueEdit = null;
            if (state.open) renderMain();
            focusComposer();
          }
        });
        input.addEventListener('blur', save);
        row.append(input);
        setTimeout(() => {
          input.focus();
          input.select();
        }, 0);
      } else {
        const text = el('span', 'fsw-cl-q-text', item.text || t('(fichiers)', '(files)'));
        text.title = item.text || '';
        row.append(text);
      }
      const acts = el('div', 'fsw-cl-q-acts');
      const now = iconButton('fsw-cl-q-act', 'enter', t('Envoyer maintenant', 'Send now'), () => sendQueuedNow(threadId, item.id));
      now.dataset.qact = 'now';
      const edit = iconButton('fsw-cl-q-act', 'edit', t('Modifier', 'Edit'), () => {
        state.queueEdit = { threadId, id: item.id };
        if (state.open) renderMain();
      });
      edit.dataset.qact = 'edit';
      const del = iconButton('fsw-cl-q-act', 'trash', t('Retirer de la file', 'Remove from queue'), () => removeQueued(threadId, item.id));
      del.dataset.qact = 'del';
      acts.append(now, edit, del);
      row.append(acts);
      wrap.append(row);
    }
    return wrap;
  }

  function syncComposer() {
    if (!inputEl || !sendBtn) return;
    const target = selectedTarget();
    const running = Boolean(target && state.running.has(activeThreadId(target.id)));
    sendBtn.disabled = !(inputEl.value.trim() || composerFiles.length);
    sendBtn.title = running
      ? t("Empiler dans la file d'attente", 'Add to the queue')
      : t('Envoyer', 'Send');
    sendBtn.setAttribute('aria-label', sendBtn.title);
    if (stopInline) {
      stopInline.hidden = !running;
      stopInline.style.display = running ? '' : 'none';
    }
  }

  function submitComposer() {
    const bot = selectedBot();
    const group = bot ? null : selectedGroup();
    const target = bot || group;
    if (!target || !inputEl) return;
    const text = inputEl.value;
    if (!text.trim() && !composerFiles.length) return;
    const thread = activeThread(target.id);
    const running = state.running.has(thread.id);
    if (running || queueFor(thread.id).length) {
      // Une demande est en cours ou attend : celle-ci s'empile et partira à son tour.
      if (queueFor(thread.id).length >= C.MAX_QUEUE) {
        toast(t(`File d'attente pleine (${C.MAX_QUEUE} demandes).`, `Queue is full (${C.MAX_QUEUE} prompts).`));
        return;
      }
      setQueue(thread.id, C.queueAdd(queueFor(thread.id), { id: newId(), text: text.trim(), files: [...composerFiles] }));
      composerFiles = [];
      renderAttachBar();
      inputEl.value = '';
      autoResize();
      clearDraft(composerBotId);
      updateCount();
      syncComposer();
      const drained = !running && drainQueue(thread.id);
      if (state.open && !drained) renderMain();
      focusComposer();
      return;
    }
    const files = [...composerFiles];
    composerFiles = [];
    renderAttachBar();
    inputEl.value = '';
    autoResize();
    clearDraft(composerBotId);
    syncComposer();
    updateCount();
    if (group) sendGroupMessage(group, text, files);
    else sendMessage(bot, text, files);
  }

  function othersOf(bot) {
    return state.bots.filter((b) => b.id !== bot.id);
  }

  function toggleDelegate(bot) {
    if (state.delegate && state.delegate.botId === bot.id) {
      state.delegate = null;
    } else {
      const others = othersOf(bot);
      if (!others.length) return;
      const current = state.delegate && others.find((b) => b.id === state.delegate.to);
      state.delegate = { botId: bot.id, to: (current || others[0]).id };
    }
    state.focusComposer = true;
    renderMain();
  }

  function submitDelegation(fromBot) {
    const others = othersOf(fromBot);
    if (!state.delegate || state.delegate.botId !== fromBot.id) return;
    const target = others.find((b) => b.id === state.delegate.to) || others[0];
    if (!target) {
      state.delegate = null;
      renderMain();
      return;
    }
    if (!inputEl) return;
    const question = inputEl.value.trim();
    if (!question) {
      toast(t("Écris d'abord ta question.", 'Write your question first.'));
      focusComposer();
      return;
    }
    const thread = activeThread(fromBot.id);
    if (state.running.has(thread.id)) {
      toast(t('Attends la fin de la réponse en cours.', 'Wait for the current reply.'));
      focusComposer();
      return;
    }
    if (threadHasRunningDelegate(thread)) {
      toast(t('Attends la fin de la délégation en cours.', 'Wait for the current delegation.'));
      focusComposer();
      return;
    }
    inputEl.value = '';
    autoResize();
    clearDraft(composerBotId);
    syncComposer();
    updateCount();
    state.delegate = null;
    startDelegation(fromBot, target, question);
  }

  function buildComposer(bot, draftValue) {
    const foot = el('footer', 'fsw-cl-compose');
    const others = othersOf(bot);
    let showDelegate = Boolean(others.length && state.delegate && state.delegate.botId === bot.id);
    if (showDelegate) {
      const target = others.find((b) => b.id === state.delegate.to) || others[0];
      state.delegate.to = target.id;
      const bar = el('div', 'fsw-cl-delegate-bar');
      bar.append(el('span', 'fsw-cl-delegate-label', t('Déléguer à', 'Delegate to')));
      const select = el('select', 'fsw-cl-delegate-select');
      select.setAttribute('aria-label', t('Coloc à qui déléguer', 'Coloc to delegate to'));
      for (const other of others) {
        const opt = el('option', '', `${other.emoji || '🤖'} ${other.name}`);
        opt.value = other.id;
        if (other.id === target.id) opt.selected = true;
        select.append(opt);
      }
      select.addEventListener('change', () => {
        if (state.delegate && state.delegate.botId === bot.id) state.delegate.to = select.value;
      });
      const go = button('fsw-cl-delegate-go', t('Déléguer', 'Delegate'), () => submitDelegation(bot));
      const cancel = button(
        'fsw-cl-delegate-cancel',
        '',
        () => {
          state.delegate = null;
          state.focusComposer = true;
          renderMain();
        },
        { title: t('Annuler', 'Cancel') },
      );
      cancel.append(icon('close'));
      bar.append(select, go, cancel);
      foot.append(bar);
    } else {
      showDelegate = false;
    }

    const attachBox = el('div', 'fsw-cl-attach-bar');
    attachBar = attachBox;
    renderAttachBar();
    const box = el('div', 'fsw-cl-compose-box');
    const area = el('textarea', 'fsw-cl-input');
    area.rows = 1;
    area.value = draftValue || '';
    area.placeholder = t(`Écris à ${bot.name}…`, `Write to ${bot.name}…`);
    inputEl = area;
    const ownKey = composerBotId;
    area.addEventListener('input', () => {
      autoResize();
      syncComposer();
      updateCount();
      queueDraft(ownKey, area.value);
    });
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        submitComposer();
      }
    });

    const delBtn = button('fsw-cl-delegate-btn', '', () => toggleDelegate(bot), {
      title: t('Déléguer à un autre coloc', 'Delegate to another Coloc'),
    });
    delBtn.append(icon('users'));
    delBtn.dataset.on = String(showDelegate);
    delBtn.setAttribute('aria-pressed', String(showDelegate));
    if (!others.length) {
      delBtn.hidden = true;
      delBtn.style.display = 'none';
    }

    const send = button('fsw-cl-send', '', () => submitComposer(), { title: t('Envoyer', 'Send') });
    send.append(icon('send'));
    const stop = button('fsw-cl-stop-inline', '', () => stopBot(bot.id), { title: t('Arrêter', 'Stop') });
    stop.append(icon('stop'));
    const isRunning = state.running.has(activeThreadId(bot.id));
    stop.hidden = !isRunning;
    if (!isRunning) stop.style.display = 'none';
    sendBtn = send;
    stopInline = stop;
    box.append(area, buildAttachButton(), delBtn, send, stop);
    countEl = el('small', 'fsw-cl-count');
    const hintRow = el('div', 'fsw-cl-hintrow');
    hintRow.append(
      el('small', 'fsw-cl-hint', t('Entrée pour envoyer · Maj+Entrée pour une nouvelle ligne', 'Enter to send · Shift+Enter for a new line')),
      countEl,
    );
    const queueBox = buildQueue(activeThreadId(bot.id));
    if (queueBox) foot.append(queueBox);
    foot.append(attachBox, box, hintRow);
    return foot;
  }

  // --- Pièces jointes du composeur -----------------------------------------------------------------

  function buildAttachButton() {
    const wrap = el('span', 'fsw-cl-attach-wrap');
    const picker = el('input', 'fsw-cl-file-input');
    picker.type = 'file';
    picker.multiple = true;
    picker.hidden = true;
    picker.style.display = 'none';
    const btn = button('fsw-cl-attach-btn', '', () => picker.click(), { title: t('Joindre des fichiers', 'Attach files') });
    btn.append(icon('paperclip'));
    picker.addEventListener('change', () => {
      const files = [...(picker.files || [])];
      picker.value = '';
      addComposerFiles(files);
    });
    wrap.append(btn, picker);
    return wrap;
  }

  function renderAttachBar() {
    if (!attachBar) return;
    attachBar.replaceChildren();
    attachBar.hidden = !composerFiles.length;
    attachBar.style.display = composerFiles.length ? 'flex' : 'none';
    for (const item of composerFiles) {
      const chip = el('span', 'fsw-cl-attach-chip');
      chip.append(icon(item.kind === 'image' ? 'file' : 'paperclip'), el('span', 'fsw-cl-attach-name', item.name));
      const x = button(
        'fsw-cl-attach-x',
        '',
        () => {
          composerFiles = composerFiles.filter((f) => f !== item);
          renderAttachBar();
          syncComposer();
        },
        { title: t('Retirer', 'Remove') },
      );
      x.append(icon('close'));
      chip.append(x);
      attachBar.append(chip);
    }
  }

  function addComposerFiles(files) {
    for (const file of Array.isArray(files) ? files : []) {
      if (!file) continue;
      if (composerFiles.length >= C.MAX_ATTACHMENTS) {
        toast(t(`Maximum ${C.MAX_ATTACHMENTS} fichiers par message.`, `Up to ${C.MAX_ATTACHMENTS} files per message.`));
        break;
      }
      if (Number(file.size) > C.MAX_FILE_SIZE) {
        toast(t(`« ${file.name} » dépasse 25 Mo.`, `"${file.name}" is larger than 25 MB.`));
        continue;
      }
      composerFiles.push({
        file,
        name: file.name || 'fichier',
        kind: String(file.type || '').startsWith('image/') ? 'image' : 'file',
      });
    }
    renderAttachBar();
    syncComposer();
  }

  function buildGroupComposer(group, draftValue) {
    const foot = el('footer', 'fsw-cl-compose');
    const attachBox = el('div', 'fsw-cl-attach-bar');
    attachBar = attachBox;
    renderAttachBar();
    const box = el('div', 'fsw-cl-compose-box');
    const area = el('textarea', 'fsw-cl-input');
    area.rows = 1;
    area.value = draftValue || '';
    area.placeholder = t(`Écris à ${C.groupTitle(group)}…`, `Write to ${C.groupTitle(group)}…`);
    inputEl = area;
    const ownKey = composerBotId;
    area.addEventListener('input', () => {
      autoResize();
      syncComposer();
      updateCount();
      queueDraft(ownKey, area.value);
    });
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        submitComposer();
      }
    });
    const send = button('fsw-cl-send', '', () => submitComposer(), { title: t('Envoyer', 'Send') });
    send.append(icon('send'));
    const stop = button('fsw-cl-stop-inline', '', () => stopBot(group.id), { title: t('Arrêter', 'Stop') });
    stop.append(icon('stop'));
    const isRunning = state.running.has(activeThreadId(group.id));
    stop.hidden = !isRunning;
    if (!isRunning) stop.style.display = 'none';
    sendBtn = send;
    stopInline = stop;
    box.append(area, buildAttachButton(), send, stop);
    countEl = el('small', 'fsw-cl-count');
    const hintRow = el('div', 'fsw-cl-hintrow');
    hintRow.append(
      el(
        'small',
        'fsw-cl-hint',
        t(
          'Entrée pour envoyer · Maj+Entrée pour une nouvelle ligne · chaque membre répond avec son modèle',
          'Enter to send · Shift+Enter for a new line · each member answers with its own model',
        ),
      ),
      countEl,
    );
    const queueBox = buildQueue(activeThreadId(group.id));
    if (queueBox) foot.append(queueBox);
    foot.append(attachBox, box, hintRow);
    return foot;
  }

  function renderMain(forceScroll = false) {
    if (!mainEl) return;
    flushDraft();
    const bot = selectedBot();
    const group = bot ? null : selectedGroup();
    const target = bot || group;
    const oldThread = threadEl;
    const oldScroll = oldThread ? oldThread.scrollTop : 0;
    const stick = !oldThread || oldThread.scrollHeight - oldThread.scrollTop - oldThread.clientHeight < 90;
    const prevValue = inputEl && mainEl.contains(inputEl) ? inputEl.value : '';
    const hadFocus = Boolean(inputEl && document.activeElement === inputEl);
    const composerKey = target ? `${target.id}:${activeThreadId(target.id)}` : '';
    const sameBot = composerBotId === composerKey;
    let draftValue = sameBot ? prevValue : C.draftGet(state.drafts, composerKey);
    if (state.editDraft && state.editDraft.key === composerKey) {
      draftValue = state.editDraft.text;
      state.editDraft = null;
    }
    composerBotId = composerKey;
    if (composerFilesKey !== composerKey) {
      composerFilesKey = composerKey;
      composerFiles = [];
    }
    threadEl = null;
    inputEl = null;
    sendBtn = null;
    stopInline = null;
    streamBubble = null;
    attachBar = null;
    countEl = null;
    mainEl.replaceChildren();
    if (!target) {
      mainEl.append(buildEmpty());
      return;
    }
    if (group) {
      mainEl.append(buildGroupHead(group));
      if (state.find.open) mainEl.append(buildFindBar());
      threadEl = buildGroupThread(group);
      mainEl.append(threadEl);
      mainEl.append(buildGroupComposer(group, draftValue));
    } else {
      mainEl.append(buildHead(bot));
      if (state.find.open) mainEl.append(buildFindBar());
      const built = buildThread(bot);
      threadEl = built.thread;
      streamBubble = built.bubble;
      mainEl.append(threadEl);
      mainEl.append(buildComposer(bot, draftValue));
    }
    autoResize();
    if (forceScroll || stick) threadEl.scrollTop = threadEl.scrollHeight;
    else if (sameBot) threadEl.scrollTop = oldScroll;
    if (state.focusComposer) {
      state.focusComposer = false;
      focusComposer();
    } else if (hadFocus && sameBot) {
      focusComposer();
    }
    syncComposer();
    updateCount();
    if (state.find.open) applyFind(false);
  }

  function renderAll(forceScroll = false) {
    if (!root) return;
    renderSide();
    renderMain(forceScroll);
  }

  function renderMainIfSelected(botId, forceScroll = false, threadId = '') {
    if (!state.open || !root) return;
    renderSide();
    if (state.selected !== botId) return;
    if (threadId && activeThreadId(botId) !== threadId) return;
    renderMain(forceScroll);
  }

  function focusComposer() {
    if (!state.open || !inputEl || !inputEl.isConnected) return;
    try {
      inputEl.focus();
      const end = inputEl.value.length;
      inputEl.setSelectionRange(end, end);
    } catch {
      // Focus impossible : rien à faire.
    }
  }

  function scheduleStreamRender(threadId, botId) {
    if (!state.open || botId !== state.selected) return;
    if (streamTimers.has(threadId)) return;
    streamTimers.set(
      threadId,
      setTimeout(() => {
        streamTimers.delete(threadId);
        if (!state.open || botId !== state.selected || activeThreadId(botId) !== threadId) return;
        const current = state.streaming.get(threadId);
        if (!current) return;
        if (streamBubble && streamBubble.isConnected) {
          renderMarkdownInto(streamBubble, current.text);
          if (threadEl && threadEl.scrollHeight - threadEl.scrollTop - threadEl.clientHeight < 140) {
            threadEl.scrollTop = threadEl.scrollHeight;
          }
        } else {
          renderMain(false);
        }
      }, 90),
    );
  }

  function scheduleThreadRender(botId, threadId) {
    if (!state.open || botId !== state.selected || activeThreadId(botId) !== threadId) return;
    if (delegateTimers.has(threadId)) return;
    delegateTimers.set(
      threadId,
      setTimeout(() => {
        delegateTimers.delete(threadId);
        if (!state.open || botId !== state.selected || activeThreadId(botId) !== threadId) return;
        if (!threadById(botId, threadId)) return;
        renderMain(false);
      }, 100),
    );
  }

  function closePopovers() {
    state.modelMenu = '';
    state.threadsMenu = '';
    if (!mainEl) return;
    for (const node of mainEl.querySelectorAll('.fsw-cl-model-menu, .fsw-cl-threads-menu')) node.remove();
    for (const btn of mainEl.querySelectorAll('.fsw-cl-model-btn')) btn.setAttribute('aria-expanded', 'false');
    for (const btn of mainEl.querySelectorAll('.fsw-cl-act[data-act="threads"]')) btn.setAttribute('aria-expanded', 'false');
  }

  // --- Fichiers, export/import, notifications et mémoires ---------------------------------------

  const oneLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

  function fileSlug(name) {
    return (
      String(name || 'coloc')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .toLowerCase()
        .slice(0, 40) || 'coloc'
    );
  }

  function downloadText(filename, text, mime) {
    const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = el('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.append(link);
    link.click();
    setTimeout(() => {
      try {
        link.remove();
        URL.revokeObjectURL(url);
      } catch {
        // Déjà retiré.
      }
    }, 1500);
  }

  async function uploadFile(file) {
    const session = await window.__TAURI_INTERNALS__?.invoke?.('desktop_session');
    if (!session?.accessToken) throw new Error(t('Session expirée : reconnecte-toi.', 'Session expired: sign in again.'));
    const name = file?.name || 'fichier';
    const form = new FormData();
    form.append('file', file, name);
    const life = new URLSearchParams({
      'expires_after[anchor]': 'created_at',
      'expires_after[seconds]': '86400',
    });
    const res = await fetchApi(`${API}/filesv2?${life}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${session.accessToken}`, accept: 'application/json' },
      body: form,
    });
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.text()).replace(/\s+/g, ' ').slice(0, 140);
      } catch {
        // Corps illisible.
      }
      throw new Error(
        t(
          `Envoi de « ${name} » impossible (${res.status}${detail ? ` : ${detail}` : ''}).`,
          `Could not upload "${name}" (${res.status}${detail ? `: ${detail}` : ''}).`,
        ),
      );
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!data || !data.id) throw new Error(t(`Envoi de « ${name} » impossible.`, `Could not upload "${name}".`));
    return String(data.id);
  }

  function exportConversation(owner) {
    const thread = activeThread(owner.id);
    const messages = (thread?.messages || []).filter(
      (m) => m && (m.role === 'user' || m.role === 'assistant' || m.role === 'group' || m.role === 'delegate'),
    );
    if (!messages.length) {
      toast(t('Aucun message à exporter.', 'No message to export.'));
      return;
    }
    const md = C.threadToMarkdown(owner, thread.messages, FR);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadText(`coloc-${fileSlug(C.groupTitle(owner))}-${stamp}.md`, md, 'text/markdown;charset=utf-8');
    toast(t('Conversation exportée en Markdown', 'Conversation exported as Markdown'));
  }

  function exportProfile(bot) {
    const data = C.profileExport(bot);
    downloadText(`coloc-${fileSlug(bot.name)}.json`, `${JSON.stringify(data, null, 2)}\n`, 'application/json;charset=utf-8');
    toast(t(`Profil de ${bot.name} exporté`, `${bot.name}'s profile exported`));
  }

  function importErrorText(error) {
    if (error === 'json') return t('Fichier illisible : ce n’est pas du JSON valide.', 'Unreadable file: this is not valid JSON.');
    if (error === 'version') return t('Version de profil non prise en charge.', 'Unsupported profile version.');
    if (error === 'profile') return t('Profil incomplet : le prénom manque.', 'Incomplete profile: the name is missing.');
    return t("Ce fichier n'est pas un profil de Coloc FS Plus.", 'This file is not an FS Plus Coloc profile.');
  }

  async function importProfileFile(file) {
    if (!file) return;
    let raw = '';
    try {
      raw = await file.text();
    } catch {
      toast(importErrorText('json'));
      return;
    }
    const result = C.parseProfileFile(raw);
    if (!result.ok) {
      toast(importErrorText(result.error));
      return;
    }
    if (state.bots.length >= C.MAX_BOTS) {
      toast(t(`Limite de ${C.MAX_BOTS} colocs atteinte.`, `Limit of ${C.MAX_BOTS} Colocs reached.`));
      return;
    }
    const profile = C.createProfile({ ...result.profile, chief: false, grants: [] }, state.bots);
    state.bots.push(profile);
    const th = makeThread();
    state.threads[profile.id] = [th];
    state.active[profile.id] = th.id;
    state.selected = profile.id;
    state.unread.delete(profile.id);
    state.delegate = null;
    saveList();
    saveThreads();
    saveActive();
    saveSelected();
    closeModal();
    state.focusComposer = true;
    renderAll();
    toast(t(`Profil importé : ${profile.name}`, `Profile imported: ${profile.name}`));
  }

  function notifyBackground(emoji, name, body, ok) {
    try {
      const text =
        String(body || '').replace(/\s+/g, ' ').trim().slice(0, 140) ||
        (ok ? t('Réponse prête', 'Reply ready') : t('Une erreur est survenue', 'An error occurred'));
      const pending = window.__TAURI_INTERNALS__?.invoke?.('desktop_notify', {
        title: `${emoji || '🤖'} ${name || 'Colocs'}`,
        body: text,
      });
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch {
      // Notification facultative : un échec ne change rien.
    }
  }

  function dispatchReplyEvent(ok) {
    try {
      window.dispatchEvent(new CustomEvent('fsw-colocs:reply', { detail: { ok: Boolean(ok) } }));
    } catch {
      // Événement facultatif (Compagnon).
    }
  }

  function openMemoriesModal() {
    state.confirm = null;
    state.threadsMenu = '';
    state.modelMenu = '';
    state.memFilter = '';
    state.modal = { mode: 'memories' };
    renderModal();
  }

  function buildMemories(dialog) {
    FR = !readLang().startsWith('en');
    dialog.classList.add('fsw-cl-dialog-mem');
    const head = el('div', 'fsw-cl-dialog-head');
    head.append(el('b', '', t('Mémoires des colocs', 'Colocs memories')));
    head.append(iconButton('fsw-cl-x', 'close', t('Fermer', 'Close'), () => closeModal()));
    dialog.append(head);
    dialog.append(
      el(
        'p',
        'fsw-cl-mem-hint',
        t(
          'Chaque coloc garde sa propre mémoire, rappelée à chaque conversation. Modifie-la ou vide-la ici.',
          'Each Coloc keeps its own memory, recalled in every conversation. Edit or clear it here.',
        ),
      ),
    );
    const searchWrap = el('div', 'fsw-cl-mem-search');
    searchWrap.append(icon('search', 'fsw-cl-mem-search-ico'));
    const memSearch = el('input', 'fsw-cl-mem-search-input');
    memSearch.type = 'text';
    memSearch.value = state.memFilter || '';
    memSearch.placeholder = t('Filtrer les souvenirs par mot-clé…', 'Filter memories by keyword…');
    memSearch.setAttribute('aria-label', t('Filtrer les mémoires', 'Filter memories'));
    searchWrap.append(memSearch);
    dialog.append(searchWrap);
    const list = el('div', 'fsw-cl-mem-list');
    const items = [];
    const empty = el('div', 'fsw-cl-mem-empty', t('Aucun souvenir ne correspond.', 'No memory matches.'));
    const paint = () => {
      let shown = 0;
      for (const { bot, item } of items) {
        const match = C.memoryMatch(bot, state.memFilter || '');
        item.hidden = !match;
        item.style.display = match ? '' : 'none';
        if (match) shown++;
      }
      empty.hidden = shown > 0;
      empty.style.display = shown > 0 ? 'none' : '';
    };
    memSearch.addEventListener('input', () => {
      state.memFilter = memSearch.value;
      paint();
    });
    for (const bot of state.bots) {
      const item = el('div', 'fsw-cl-mem-item');
      const h = el('div', 'fsw-cl-mem-head');
      h.append(avatar(bot, 'fsw-cl-avatar-sm'), el('b', '', bot.name), el('small', '', bot.role));
      const area = el('textarea', 'fsw-cl-mem-input');
      area.value = bot.memory || '';
      area.maxLength = C.MAX_MEMORY;
      area.placeholder = t('Aucune mémoire pour le moment.', 'No memory yet.');
      const save = button('fsw-cl-btn fsw-cl-btn-primary fsw-cl-mem-save', t('Enregistrer', 'Save'), () => {
        bot.memory = area.value.slice(0, C.MAX_MEMORY);
        saveList();
        paint();
        toast(t(`Mémoire de ${bot.name} enregistrée`, `${bot.name}'s memory saved`));
      });
      const clear = button('fsw-cl-btn fsw-cl-mem-clear', t('Vider', 'Clear'), () => {
        area.value = '';
        bot.memory = '';
        saveList();
        paint();
        toast(t(`Mémoire de ${bot.name} vidée`, `${bot.name}'s memory cleared`));
      });
      const actions = el('div', 'fsw-cl-mem-actions');
      actions.append(save, clear);
      item.append(h, area, actions);
      items.push({ bot, item });
      list.append(item);
    }
    list.append(empty);
    dialog.append(list);
    paint();
    const foot = el('div', 'fsw-cl-dialog-foot');
    foot.append(button('fsw-cl-btn', t('Fermer', 'Close'), () => closeModal()));
    dialog.append(foot);
  }

  // --- Épingler, archiver, modifier et régénérer --------------------------------------------------

  function togglePin(ownerId, threadId) {
    const thread = threadById(ownerId, threadId);
    if (!thread) return;
    thread.pinned = !thread.pinned;
    saveThreads();
    renderAll();
  }

  function toggleArchive(ownerId, threadId) {
    const thread = threadById(ownerId, threadId);
    if (!thread) return;
    thread.archived = !thread.archived;
    if (thread.archived && activeThreadId(ownerId) === threadId) {
      const next = threadsOf(ownerId).find((item) => !item.archived && item.id !== threadId) || null;
      if (next) state.active[ownerId] = next.id;
      else {
        const fresh = makeThread();
        threadsOf(ownerId).unshift(fresh);
        state.active[ownerId] = fresh.id;
      }
      saveActive();
    }
    saveThreads();
    renderAll();
  }

  function editMessage(owner, messageId) {
    const thread = activeThread(owner.id);
    if (state.running.has(thread.id)) {
      toast(t('Attends la fin de la réponse en cours.', 'Wait for the current reply.'));
      return;
    }
    if (threadHasRunningDelegate(thread)) {
      toast(t('Attends la fin de la délégation en cours.', 'Wait for the current delegation.'));
      return;
    }
    const index = thread.messages.findIndex((m) => m && m.id === messageId);
    if (index < 0 || thread.messages[index].role !== 'user') return;
    const message = thread.messages[index];
    thread.messages.splice(index);
    thread.title = C.threadTitle(thread.messages) || '';
    thread.at = Date.now();
    state.errors.delete(thread.id);
    state.editDraft = { key: `${owner.id}:${thread.id}`, text: String(message.text ?? '') };
    state.focusComposer = true;
    saveThreads();
    renderAll(true);
  }

  function regenerate(bot) {
    const thread = activeThread(bot.id);
    if (state.running.has(thread.id)) return;
    const messages = thread.messages;
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return;
    let ui = -1;
    for (let i = messages.length - 2; i >= 0; i--) {
      if (messages[i] && messages[i].role === 'user') {
        ui = i;
        break;
      }
    }
    if (ui < 0) {
      toast(t('Aucun message à régénérer.', 'No message to regenerate.'));
      return;
    }
    const userMsg = messages[ui];
    const fileIds = (Array.isArray(userMsg.files) ? userMsg.files : []).map((f) => f.id).filter(Boolean);
    messages.splice(ui + 1);
    thread.title = C.threadTitle(thread.messages) || thread.title || '';
    thread.at = Date.now();
    state.errors.delete(thread.id);
    state.streaming.delete(thread.id);
    saveThreads();
    const history = C.historyText(messages.slice(0, ui));
    const run = { controller: new AbortController(), stopRequested: false };
    state.running.set(thread.id, run);
    state.delegate = null;
    state.modelMenu = '';
    state.threadsMenu = '';
    renderAll(true);
    void runTurn(bot, run, thread, String(userMsg.text || ''), history, { fileIds });
  }

  // --- Groupes : sélection, modale, suppression et envoi -----------------------------------------

  function selectGroup(id) {
    if (!state.groups.some((g) => g.id === id)) return;
    state.modelMenu = '';
    state.threadsMenu = '';
    state.editDraft = null;
    resetFind();
    if (state.selected !== id) {
      state.selected = id;
      state.focusComposer = true;
    }
    state.unread.delete(id);
    saveSelected();
    renderAll();
  }

  function openGroupModal(group = null) {
    state.confirm = null;
    state.threadsMenu = '';
    state.modelMenu = '';
    state.modal = {
      mode: 'group',
      groupId: group ? group.id : '',
      draft: {
        name: group ? C.groupTitle(group) : '',
        emoji: group ? group.emoji || '🫂' : '🫂',
        members: group ? [...group.members] : [],
        chats: group ? C.groupChats(group) : [],
      },
      chatPick: false,
      chatList: null,
      chatCursor: '',
      chatHasMore: false,
      chatLoading: false,
      chatError: '',
      chatSearch: '',
    };
    renderModal();
  }

  const flatText = (value) =>
    String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  // Charge une page de conversations classiques du compte (les plus récentes d'abord).
  async function loadChatPicker(modal, more = false) {
    if (modal.chatLoading) return;
    modal.chatLoading = true;
    modal.chatError = '';
    if (state.modal === modal && modal.chatPick) renderModal();
    try {
      const headers = await authHeaders(false);
      const cursor = more && modal.chatCursor ? `&cursor_chat_id=${encodeURIComponent(modal.chatCursor)}` : '';
      const res = await fetchApi(`${API}/chats?limit=40&sortedBy=lastMessageAt${cursor}`, { headers });
      if (!res.ok) throw new Error(`API ${res.status}`);
      const data = await res.json();
      const list = Array.isArray(data?.chats) ? data.chats : [];
      const kept = more ? [...(modal.chatList || [])] : [];
      const known = new Set(kept.map((c) => c.id));
      for (const raw of list) {
        const ref = C.normalizeChatMembers([{ id: raw?.id, title: raw?.title, agentId: raw?.agent?.id }])[0];
        if (!ref || known.has(ref.id)) continue;
        known.add(ref.id);
        kept.push({ ...ref, at: String(raw?.lastMessageAt || raw?.createdAt || '') });
      }
      modal.chatList = kept;
      modal.chatCursor = list.length ? String(list[list.length - 1]?.id || '') : '';
      modal.chatHasMore = Boolean(data?.hasMore) && Boolean(modal.chatCursor);
    } catch (e) {
      modal.chatError = String(e?.message ?? e);
    }
    modal.chatLoading = false;
    if (state.modal === modal && modal.chatPick) renderModal();
  }

  function openChatPicker(modal) {
    modal.chatPick = true;
    modal.chatError = '';
    renderModal();
    if (!Array.isArray(modal.chatList) && !modal.chatLoading) void loadChatPicker(modal, false);
  }

  function chatDate(value) {
    const time = Date.parse(String(value || ''));
    if (!Number.isFinite(time)) return '';
    try {
      return new Date(time).toLocaleDateString(FR ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      return '';
    }
  }

  // Choix d'une conversation classique du compte à ajouter au groupe.
  function buildChatPicker(dialog, modal) {
    const draft = modal.draft;
    const head = el('div', 'fsw-cl-dialog-head');
    head.append(el('b', '', t('Choisir une conversation classique', 'Pick a classic chat')));
    head.append(iconButton('fsw-cl-x', 'close', t('Fermer', 'Close'), () => closeModal()));
    dialog.append(head);
    const search = el('input', 'fsw-cl-f-name');
    search.type = 'text';
    search.placeholder = t('Rechercher une conversation', 'Search conversations');
    search.value = modal.chatSearch || '';
    dialog.append(field(t('Conversations classiques', 'Classic chats'), search));
    const list = el('div', 'fsw-cl-group-members fsw-cl-chat-pick');
    const picks = () => draft.chats;
    const chosen = (id) => picks().some((c) => c.id === id);
    const total = () => draft.members.length + picks().length;
    const countEl = el('small', 'fsw-cl-chat-count', '');
    const refreshCount = () => {
      const n = picks().length;
      countEl.textContent = t(`${n} conversation(s) choisie(s)`, `${n} chat(s) selected`);
    };
    const rows = [];
    const chats = Array.isArray(modal.chatList) ? modal.chatList : [];
    for (const chat of chats) {
      const row = button('fsw-cl-group-member fsw-cl-chat-row', '', () => {
        if (chosen(chat.id)) draft.chats = picks().filter((c) => c.id !== chat.id);
        else if (total() >= C.MAX_GROUP_MEMBERS) {
          toast(t(`Limite de ${C.MAX_GROUP_MEMBERS} membres atteinte.`, `Limit of ${C.MAX_GROUP_MEMBERS} members reached.`));
          return;
        } else {
          const ref = { id: chat.id, title: chat.title };
          if (chat.agentId) ref.agentId = chat.agentId;
          draft.chats = [...picks(), ref];
        }
        row.dataset.on = String(chosen(chat.id));
        row.setAttribute('aria-pressed', String(chosen(chat.id)));
        refreshCount();
      });
      row.dataset.id = chat.id;
      row.dataset.on = String(chosen(chat.id));
      row.setAttribute('aria-pressed', String(chosen(chat.id)));
      row.append(
        el('span', 'fsw-cl-avatar fsw-cl-avatar-sm', '💬'),
        el('span', 'fsw-cl-chat-title', chat.title),
        el('span', 'fsw-cl-group-member-role', chatDate(chat.at)),
        icon('check', 'fsw-cl-chat-check'),
      );
      rows.push({ row, title: chat.title });
      list.append(row);
    }
    if (!chats.length) {
      const note = modal.chatLoading
        ? t('Chargement des conversations…', 'Loading conversations…')
        : modal.chatError
          ? t(`Impossible de charger les conversations : ${modal.chatError}`, `Could not load conversations: ${modal.chatError}`)
          : t('Aucune conversation classique pour le moment.', 'No classic chat yet.');
      list.append(el('div', 'fsw-cl-chat-note', note));
    } else if (modal.chatError) {
      list.append(el('div', 'fsw-cl-chat-note', t(`Erreur : ${modal.chatError}`, `Error: ${modal.chatError}`)));
    }
    dialog.append(list);
    const applyFilter = () => {
      const q = flatText(String(modal.chatSearch || '').trim());
      for (const { row, title } of rows) row.hidden = Boolean(q) && !flatText(title).includes(q);
    };
    search.addEventListener('input', () => {
      modal.chatSearch = search.value;
      applyFilter();
    });
    applyFilter();
    if (modal.chatHasMore || modal.chatError) {
      const tools = el('div', 'fsw-cl-chat-tools');
      if (modal.chatHasMore) {
        const more = button('fsw-cl-btn', modal.chatLoading ? t('Chargement…', 'Loading…') : t('Charger plus', 'Load more'), () => {
          if (!modal.chatLoading) void loadChatPicker(modal, true);
        });
        more.dataset.act = 'more-chats';
        more.disabled = Boolean(modal.chatLoading);
        tools.append(more);
      }
      if (modal.chatError) {
        const retry = button('fsw-cl-btn', t('Réessayer', 'Retry'), () => {
          modal.chatList = null;
          void loadChatPicker(modal, false);
        });
        retry.dataset.act = 'retry-chats';
        tools.append(retry);
      }
      dialog.append(tools);
    }
    refreshCount();
    const foot = el('div', 'fsw-cl-dialog-foot');
    foot.append(countEl);
    foot.append(
      button('fsw-cl-btn fsw-cl-btn-primary', t('Terminé', 'Done'), () => {
        modal.chatPick = false;
        modal.chatError = '';
        renderModal();
      }),
    );
    dialog.append(foot);
  }

  function buildGroupForm(dialog, modal) {
    FR = !readLang().startsWith('en');
    const draft = modal.draft;
    const head = el('div', 'fsw-cl-dialog-head');
    head.append(el('b', '', modal.groupId ? t('Modifier le groupe', 'Edit group') : t('Nouveau groupe', 'New group')));
    head.append(iconButton('fsw-cl-x', 'close', t('Fermer', 'Close'), () => closeModal()));
    dialog.append(head);
    const nameInput = el('input', 'fsw-cl-f-name');
    nameInput.type = 'text';
    nameInput.maxLength = C.MAX_NAME;
    nameInput.value = draft.name || '';
    nameInput.placeholder = t('Nom du groupe (ex. Équipe projet)', 'Group name (e.g. Project team)');
    nameInput.addEventListener('input', () => {
      draft.name = nameInput.value;
    });
    dialog.append(field(t('Nom', 'Name'), nameInput));
    const emojiPick = el('div', 'fsw-cl-pick');
    for (const emoji of C.EMOJIS) {
      const pick = button('fsw-cl-emoji', emoji, () => {
        draft.emoji = emoji;
        renderModal();
      });
      pick.dataset.emoji = emoji;
      pick.dataset.on = String(draft.emoji === emoji);
      emojiPick.append(pick);
    }
    dialog.append(field(t('Emoji', 'Emoji'), emojiPick));
    const list = el('div', 'fsw-cl-group-members');
    const total = () => draft.members.length + draft.chats.length;
    for (const bot of state.bots) {
      const chosen = draft.members.includes(bot.id);
      const row = button('fsw-cl-group-member', '', () => {
        if (draft.members.includes(bot.id)) draft.members = draft.members.filter((id) => id !== bot.id);
        else if (total() < C.MAX_GROUP_MEMBERS) draft.members.push(bot.id);
        else toast(t(`Limite de ${C.MAX_GROUP_MEMBERS} membres atteinte.`, `Limit of ${C.MAX_GROUP_MEMBERS} members reached.`));
        renderModal();
      });
      row.dataset.on = String(chosen);
      row.dataset.id = bot.id;
      row.setAttribute('aria-pressed', String(chosen));
      row.append(
        avatar(bot, 'fsw-cl-avatar-sm'),
        el('span', 'fsw-cl-group-member-name', bot.name),
        el('span', 'fsw-cl-group-member-role', bot.role),
      );
      if (chosen) row.append(icon('check'));
      list.append(row);
    }
    dialog.append(
      field(
        t('Membres Colocs', 'Coloc members'),
        list,
        t(
          `Choisis au moins 2 membres (${C.MAX_GROUP_MEMBERS} au plus) : des colocs, des conversations classiques, ou les deux. Un coloc répond avec son modèle et sa mémoire ; une conversation répond avec son historique.`,
          `Pick at least 2 members (${C.MAX_GROUP_MEMBERS} max): Colocs, classic chats, or both. A Coloc answers with its own model and memory; a chat answers with its history.`,
        ),
      ),
    );
    const chats = C.groupChats({ chats: draft.chats });
    const chatBox = el('div', 'fsw-cl-group-members fsw-cl-group-chats');
    for (const chat of chats) {
      const row = el('div', 'fsw-cl-group-member fsw-cl-group-chat');
      row.dataset.id = chat.id;
      row.append(
        el('span', 'fsw-cl-avatar fsw-cl-avatar-sm', '💬'),
        el('span', 'fsw-cl-group-member-name fsw-cl-chat-title', chat.title),
        el('span', 'fsw-cl-group-member-role', t('conversation classique', 'classic chat')),
        iconButton('fsw-cl-group-chat-x', 'close', t('Retirer la conversation', 'Remove chat'), () => {
          draft.chats = draft.chats.filter((c) => c.id !== chat.id);
          renderModal();
        }),
      );
      chatBox.append(row);
    }
    const addChat = button('fsw-cl-btn fsw-cl-group-add-chat', '', () => openChatPicker(modal));
    addChat.dataset.act = 'pick-chat';
    addChat.append(el('span', '', '💬'), el('span', '', t('Ajouter une conversation classique', 'Add a classic chat')));
    chatBox.append(addChat);
    dialog.append(
      field(
        t('Conversations classiques', 'Classic chats'),
        chatBox,
        t(
          'Une conversation classique du compte devient membre du groupe : elle répond avec son historique et son modèle, et la suite s’ajoute dans cette conversation.',
          'A classic chat from your account becomes a group member: it answers with its history and model, and the exchange is added to that conversation.',
        ),
      ),
    );
    const foot = el('div', 'fsw-cl-dialog-foot');
    foot.append(
      button('fsw-cl-btn', t('Annuler', 'Cancel'), () => closeModal()),
      button(
        'fsw-cl-btn fsw-cl-btn-primary',
        modal.groupId ? t('Enregistrer', 'Save') : t('Créer le groupe', 'Create group'),
        () => saveGroupForm(),
      ),
    );
    dialog.append(foot);
  }

  function saveGroupForm() {
    const modal = state.modal;
    if (!modal || modal.mode !== 'group') return;
    const draft = modal.draft;
    const members = draft.members.filter((id) => state.bots.some((b) => b.id === id));
    const chats = C.normalizeChatMembers(draft.chats);
    if (members.length + chats.length < 2) {
      toast(t('Choisis au moins 2 membres pour le groupe.', 'Pick at least 2 members for the group.'));
      return;
    }
    const name = oneLine(draft.name).slice(0, C.MAX_NAME) || t('Groupe', 'Group');
    const emoji = C.EMOJIS.includes(draft.emoji) ? draft.emoji : '🫂';
    if (modal.groupId) {
      const group = state.groups.find((g) => g.id === modal.groupId);
      if (group) {
        const next = C.normalizeGroup({ ...group, name, emoji, members, chats });
        if (next) {
          Object.assign(group, next);
          if (!next.chats) delete group.chats;
          saveGroups();
          closeModal();
          renderAll();
          toast(t('Groupe enregistré', 'Group saved'));
        }
      }
      return;
    }
    if (state.groups.length >= C.MAX_GROUPS) {
      toast(t(`Limite de ${C.MAX_GROUPS} groupes atteinte.`, `Limit of ${C.MAX_GROUPS} groups reached.`));
      return;
    }
    const group = C.normalizeGroup({
      id: `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      name,
      emoji,
      members,
      chats,
      createdAt: Date.now(),
    });
    if (!group || !group.id) return;
    state.groups.push(group);
    const th = makeThread();
    state.threads[group.id] = [th];
    state.active[group.id] = th.id;
    state.selected = group.id;
    state.unread.delete(group.id);
    state.delegate = null;
    saveGroups();
    saveThreads();
    saveActive();
    saveSelected();
    closeModal();
    state.focusComposer = true;
    renderAll();
    toast(t(`Groupe créé : ${C.groupTitle(group)}`, `Group created: ${C.groupTitle(group)}`));
  }

  function deleteGroup(groupId) {
    const index = state.groups.findIndex((g) => g.id === groupId);
    if (index < 0) return;
    for (const th of [...threadsOf(groupId)]) {
      stopDelegationsInThread(th);
      stopThreadRuntime(th.id);
      state.cleared.set(th.id, (state.cleared.get(th.id) || 0) + 1);
      setQueue(th.id, []);
      state.running.delete(th.id);
      state.asks.delete(th.id);
      state.streaming.delete(th.id);
      state.errors.delete(th.id);
    }
    forgetThreads(groupId, state.threads[groupId] || []);
    state.groups.splice(index, 1);
    delete state.threads[groupId];
    delete state.active[groupId];
    state.unread.delete(groupId);
    if (state.selected === groupId) {
      const next = state.groups[index] || state.groups[index - 1] || state.bots[0] || null;
      state.selected = next ? next.id : '';
    }
    saveGroups();
    saveThreads();
    saveActive();
    saveSelected();
    state.focusComposer = true;
    closeModal();
    renderAll();
    toast(t('Groupe supprimé', 'Group deleted'));
  }

  function updateGroupMemory(member, raw) {
    const result = C.extractMemory(String(raw ?? ''));
    if (result.notes.length) {
      const before = member.memory || '';
      const next = C.appendMemory(before, result.notes);
      if (next && next !== before) {
        member.memory = next;
        saveList();
      }
    }
    return result.text;
  }

  function scheduleGroupRender(groupId, threadId) {
    if (!state.open || state.selected !== groupId || activeThreadId(groupId) !== threadId) return;
    if (delegateTimers.has(threadId)) return;
    delegateTimers.set(
      threadId,
      setTimeout(() => {
        delegateTimers.delete(threadId);
        if (!state.open || state.selected !== groupId || activeThreadId(groupId) !== threadId) return;
        if (!threadById(groupId, threadId)) return;
        renderMain(false);
      }, 100),
    );
  }

  function sendGroupMessage(group, rawText, files = [], threadId = '') {
    const text = String(rawText ?? '').trim();
    const picks = Array.isArray(files) ? files : [];
    if (!text && !picks.length) return;
    const thread = (threadId && threadById(group.id, threadId)) || activeThread(group.id);
    if (state.running.has(thread.id)) return;
    const members = C.groupMembers(group, state.bots);
    const chats = C.groupChats(group);
    if (!members.length && !chats.length) {
      toast(t("Ce groupe n'a plus de membre.", 'This group has no member left.'));
      return;
    }
    const historyMap = {};
    for (const member of members) {
      const synth = [];
      for (const m of thread.messages) {
        if (!m || typeof m !== 'object') continue;
        if (m.role === 'user') synth.push({ role: 'user', text: m.text });
        else if (m.role === 'group' && m.state === 'done') {
          if (m.botId === member.id) synth.push({ role: 'assistant', text: m.text });
          else synth.push({ role: 'delegate', toName: m.name, question: '', answer: m.text });
        }
      }
      historyMap[member.id] = C.historyText(synth);
    }
    const message = { id: newId(), role: 'user', text, at: Date.now() };
    if (picks.length) {
      message.files = picks.map((f) => ({ name: f.name, id: '', kind: f.kind }));
      pendingFiles.set(message.id, picks);
    }
    thread.messages.push(message);
    if (!thread.title) thread.title = C.threadTitle(thread.messages);
    thread.at = Date.now();
    state.unread.delete(group.id);
    state.errors.delete(thread.id);
    const entries = [];
    for (const member of members) {
      const entry = {
        id: newId(),
        role: 'group',
        botId: member.id,
        name: member.name,
        emoji: member.emoji || '🤖',
        tone: member.tone || 'teal',
        text: '',
        state: 'running',
        at: Date.now(),
      };
      entries.push(entry);
      thread.messages.push(entry);
    }
    for (const chat of chats) {
      const entry = {
        id: newId(),
        role: 'group',
        botId: `chat:${chat.id}`,
        name: chat.title,
        emoji: '💬',
        tone: 'sky',
        text: '',
        state: 'running',
        at: Date.now(),
      };
      entries.push(entry);
      thread.messages.push(entry);
    }
    saveThreads();
    const run = { group: true, controller: new AbortController(), controllers: [], stopRequested: false };
    state.running.set(thread.id, run);
    state.streaming.delete(thread.id);
    state.modelMenu = '';
    state.threadsMenu = '';
    state.delegate = null;
    renderAll(true);
    void runGroupTurn(group, members, chats, thread, entries, historyMap, text, { pendingId: message.id });
  }

  async function runGroupTurn(group, members, chats, thread, entries, historyMap, userText, opts = {}) {
    const groupId = group.id;
    const threadId = thread.id;
    const run = state.running.get(threadId);
    const alive = () =>
      Boolean(run) &&
      !run.stopRequested &&
      state.running.get(threadId) === run &&
      state.groups.some((g) => g.id === groupId) &&
      Boolean(threadById(groupId, threadId));
    let anyOk = false;
    let lastError = '';
    try {
      let fileIds = Array.isArray(opts.fileIds) ? opts.fileIds.filter(Boolean) : [];
      if (opts.pendingId && pendingFiles.has(opts.pendingId)) {
        const picks = pendingFiles.get(opts.pendingId) || [];
        const uploaded = [];
        for (const pick of picks) {
          if (!alive()) break;
          const id = await uploadFile(pick.file);
          uploaded.push({ name: pick.name, id, kind: pick.kind });
        }
        if (!alive()) return;
        const msg = thread.messages.find((m) => m && m.id === opts.pendingId);
        if (msg) {
          msg.files = uploaded;
          saveThreads();
        }
        fileIds = uploaded.map((f) => f.id).filter(Boolean);
      }
      if (!projectDone) {
        ensureProject();
        await Promise.race([projectPromise.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1000))]);
      }
      const attachNames = [];
      for (let i = thread.messages.length - 1; i >= 0; i--) {
        const m = thread.messages[i];
        if (m && m.role === 'user') {
          for (const f of Array.isArray(m.files) ? m.files : []) if (f && f.name) attachNames.push(f.name);
          break;
        }
      }
      const note = attachNames.length ? `\n\n${t('Pièces jointes', 'Attachments')} : ${attachNames.join(', ')}` : '';
      const headers = await authHeaders(true);
      const botTasks = members.map(async (member) => {
          const entry = entries.find((e) => e.botId === member.id);
          if (!entry || !run) return;
          const ctrl = new AbortController();
          run.controllers.push(ctrl);
          const chatId = crypto.randomUUID();
          try {
            if (!alive()) throw new Error('stopped');
            const res = await fetchApi(`${API}/chats/stream`, {
              method: 'POST',
              headers,
              signal: ctrl.signal,
              body: JSON.stringify({
                agentId: effectiveModel(member),
                chatId,
                enableCanvas: false,
                enableWebSearch: false,
                initialContent: C.buildPrompt(
                  member,
                  historyMap[member.id] || '',
                  `${userText}${note}`,
                  projectPath,
                  {
                    colocs: members.filter((m) => m.id !== member.id).map((m) => ({ name: m.name, role: m.role })),
                    tools: [],
                  },
                ),
                isIncognito: false,
                isPrivate: true,
                ...(fileIds.length ? { files: fileIds } : {}),
              }),
            });
            const { content } = await readStream(res, (text) => {
              if (!alive()) return;
              entry.text = text;
              scheduleGroupRender(groupId, threadId);
            });
            if (!alive()) throw new Error('stopped');
            entry.text = updateGroupMemory(member, content).trim() || t('(aucune réponse)', '(no answer)');
            entry.state = 'done';
            anyOk = true;
            thread.at = Date.now();
            saveThreads();
            scheduleGroupRender(groupId, threadId);
          } catch (e) {
            const message = String(e?.message ?? e);
            if (ctrl.signal.aborted || run.stopRequested) {
              entry.state = 'failed';
              if (!entry.text) entry.text = t('Arrêté.', 'Stopped.');
            } else {
              entry.state = 'failed';
              lastError = message;
              entry.text = entry.text ? `${entry.text}\n\n${message}` : message;
            }
            saveThreads();
            scheduleGroupRender(groupId, threadId);
          } finally {
            void cleanupChat(chatId);
          }
      });
      // Conversations classiques membres : la question continue la conversation existante
      // (POST /chats/{id}) et la réponse s'affiche dans le fil du groupe. Aucune suppression.
      const chatTasks = chats.map(async (chat) => {
        const entry = entries.find((e) => e.botId === `chat:${chat.id}`);
        if (!entry || !run) return;
        const ctrl = new AbortController();
        run.controllers.push(ctrl);
        try {
          if (!alive()) throw new Error('stopped');
          let agentId = Math.trunc(Number(chat.agentId)) || 0;
          if (!agentId) {
            const info = await fetchApi(`${API}/chats/${chat.id}`, { headers, signal: ctrl.signal });
            if (!info.ok) {
              throw new Error(
                info.status === 404
                  ? t('Conversation introuvable (supprimée ?).', 'Conversation not found (deleted?).')
                  : `API ${info.status}`,
              );
            }
            const data = await info.json().catch(() => null);
            agentId = Math.trunc(Number(data?.agent?.id)) || 0;
          }
          const body = {
            content: userText,
            enableCanvas: false,
            enableWebSearch: false,
            ...(agentId ? { agentId } : {}),
            ...(fileIds.length ? { files: fileIds } : {}),
          };
          const res = await fetchApi(`${API}/chats/${chat.id}`, {
            method: 'POST',
            headers,
            signal: ctrl.signal,
            body: JSON.stringify(body),
          });
          if (res.status === 404) {
            throw new Error(t('Conversation introuvable (supprimée ?).', 'Conversation not found (deleted?).'));
          }
          const { content } = await readStream(res, (text) => {
            if (!alive()) return;
            entry.text = text;
            scheduleGroupRender(groupId, threadId);
          });
          if (!alive()) throw new Error('stopped');
          entry.text = String(content ?? '').trim() || t('(aucune réponse)', '(no answer)');
          entry.state = 'done';
          anyOk = true;
          thread.at = Date.now();
          saveThreads();
          scheduleGroupRender(groupId, threadId);
        } catch (e) {
          const message = String(e?.message ?? e);
          if (ctrl.signal.aborted || run.stopRequested) {
            entry.state = 'failed';
            if (!entry.text) entry.text = t('Arrêté.', 'Stopped.');
          } else {
            entry.state = 'failed';
            lastError = message;
            entry.text = entry.text ? `${entry.text}\n\n${message}` : message;
          }
          saveThreads();
          scheduleGroupRender(groupId, threadId);
        }
      });
      await Promise.allSettled([...botTasks, ...chatTasks]);
    } catch (e) {
      lastError = String(e?.message ?? e);
      if (!run?.stopRequested) state.errors.set(threadId, lastError);
      for (const entry of entries) if (entry.state === 'running') entry.state = 'failed';
    } finally {
      if (run) run.controllers.length = 0;
      if (state.running.get(threadId) === run) state.running.delete(threadId);
      const stillThere = state.groups.some((g) => g.id === groupId) && Boolean(threadById(groupId, threadId));
      if (stillThere) {
        saveThreads();
        if (!run?.stopRequested) {
          const shown =
            state.open && !document.hidden && state.selected === groupId && activeThreadId(groupId) === threadId;
          if (!shown) {
            state.unread.add(groupId);
            const replyText = entries
              .map((e) => oneLine(e.text))
              .filter(Boolean)
              .join(' ')
              .slice(0, 300);
            notifyBackground(group.emoji || '🫂', C.groupTitle(group), replyText || lastError, anyOk);
          }
        }
      }
      pendingFiles.delete(opts.pendingId);
      if (!run?.stopRequested) dispatchReplyEvent(anyOk);
      if (state.open) renderAll();
      if (!run?.stopRequested || run?.forceNext) drainQueue(threadId);
    }
  }

  // --- Modale (création, édition, confirmations) ------------------------------------------------

  function closeModal() {
    state.modal = null;
    state.confirm = null;
    renderModal();
    if (state.open && root) renderAll();
  }

  function openCreateModal() {
    const base = C.presetById('assistant') || C.PRESETS[0];
    state.confirm = null;
    state.presetCat = 'all';
    state.threadsMenu = '';
    state.modelMenu = '';
    state.modal = {
      mode: 'create',
      presetId: base ? base.id : '',
      draft: {
        name: C.randomName(state.bots),
        role: base?.role || '',
        emoji: base?.emoji || '🤖',
        tone: base?.tone || 'teal',
        instructions: base?.instructions || '',
        tools: { edit: Boolean(base?.tools?.edit), run: Boolean(base?.tools?.run) },
        model: 0,
        memory: '',
        access: 'ask',
        grants: [],
        presetId: base?.id || '',
      },
    };
    renderModal();
  }

  function openEditModal(bot) {
    state.confirm = null;
    state.threadsMenu = '';
    state.modelMenu = '';
    state.modal = {
      mode: 'edit',
      botId: bot.id,
      draft: {
        name: bot.name,
        role: bot.role,
        emoji: bot.emoji,
        tone: bot.tone,
        instructions: bot.instructions || '',
        tools: { edit: Boolean(bot.tools?.edit), run: Boolean(bot.tools?.run) },
        model: C.modelById(bot.model) ? bot.model : 0,
        memory: bot.memory || '',
        access: bot.access === 'full' ? 'full' : 'ask',
        grants: [...(bot.grants || [])],
        presetId: bot.presetId || '',
      },
    };
    renderModal();
  }

  function applyPreset(presetId) {
    const modal = state.modal;
    if (!modal || modal.mode !== 'create') return;
    const preset = C.presetById(presetId);
    if (!preset) return;
    modal.presetId = preset.id;
    modal.draft.name = preset.label;
    modal.draft.role = preset.role;
    modal.draft.emoji = preset.emoji;
    modal.draft.tone = preset.tone;
    modal.draft.instructions = preset.instructions;
    modal.draft.tools = { edit: Boolean(preset.tools?.edit), run: Boolean(preset.tools?.run) };
    modal.draft.presetId = preset.id;
    renderModal();
  }

  function saveForm() {
    const modal = state.modal;
    if (!modal) return;
    const draft = modal.draft;
    if (modal.mode === 'edit') {
      const bot = state.bots.find((b) => b.id === modal.botId);
      if (bot) {
        const name = String(draft.name || '').trim() || bot.name;
        Object.assign(bot, C.normalizeProfile({ ...bot, ...draft, name }));
        saveList();
        toast(t('Coloc enregistré', 'Coloc saved'));
      }
      closeModal();
      renderAll();
      return;
    }
    if (state.bots.length >= C.MAX_BOTS) {
      toast(t(`Limite de ${C.MAX_BOTS} colocs atteinte.`, `Limit of ${C.MAX_BOTS} Colocs reached.`));
      return;
    }
    const profile = C.createProfile({ ...draft, name: String(draft.name || '').trim() }, state.bots);
    state.bots.push(profile);
    const th = makeThread();
    state.threads[profile.id] = [th];
    state.active[profile.id] = th.id;
    state.selected = profile.id;
    state.unread.delete(profile.id);
    state.delegate = null;
    saveList();
    saveThreads();
    saveActive();
    saveSelected();
    closeModal();
    state.focusComposer = true;
    renderAll();
    toast(t(`${profile.name} a rejoint tes colocs`, `${profile.name} joined your Colocs`));
  }

  function field(labelText, control, hint) {
    // div et non label : certains contrôles (cases à cocher) portent déjà leur propre label.
    const wrap = el('div', 'fsw-cl-field');
    wrap.append(el('span', '', labelText), control);
    if (hint) wrap.append(el('small', '', hint));
    return wrap;
  }

  function grantLabel(key) {
    if (key === 'edit_files') return t('Modifications de fichiers', 'File edits');
    if (key.startsWith('run:')) return t(`Commande : ${key.slice(4)}`, `Command: ${key.slice(4)}`);
    return key;
  }

  function buildForm(dialog, modal) {
    FR = !readLang().startsWith('en');
    const draft = modal.draft;
    const head = el('div', 'fsw-cl-dialog-head');
    head.append(el('b', '', modal.mode === 'edit' ? t('Modifier le coloc', 'Edit Coloc') : t('Nouveau coloc', 'New Coloc')));
    head.append(iconButton('fsw-cl-x', 'close', t('Fermer', 'Close'), () => closeModal()));
    dialog.append(head);

    if (modal.mode === 'create') {
      const cats = el('div', 'fsw-cl-preset-cats');
      const all = button('fsw-cl-preset-cat', t('Tous', 'All'), () => {
        state.presetCat = 'all';
        renderModal();
      });
      all.dataset.cat = 'all';
      all.dataset.on = String(state.presetCat === 'all');
      cats.append(all);
      for (const cat of C.CATEGORIES) {
        const chip = button('fsw-cl-preset-cat', FR ? cat.label : cat.labelEn, () => {
          state.presetCat = cat.id;
          renderModal();
        });
        chip.dataset.cat = cat.id;
        chip.dataset.on = String(state.presetCat === cat.id);
        cats.append(chip);
      }
      dialog.append(field(t('Modèles OpenMausBot', 'OpenMausBot templates'), cats, t('Choisis un bot prêt à l’emploi, adapté d’OpenMausBot, puis personnalise-le.', 'Pick a ready-made bot adapted from OpenMausBot, then customize it.')));
      const row = el('div', 'fsw-cl-preset-row');
      for (const preset of C.presetsIn(state.presetCat)) {
        const chip = button('fsw-cl-preset-chip', preset.label, () => applyPreset(preset.id), {
          title: `${preset.role} — ${preset.hint}`,
        });
        chip.dataset.preset = preset.id;
        chip.dataset.on = String(modal.presetId === preset.id);
        row.append(chip);
      }
      dialog.append(row);
      const importRow = el('div', 'fsw-cl-import-row');
      const importPicker = el('input', 'fsw-cl-import-input');
      importPicker.type = 'file';
      importPicker.accept = '.json,application/json';
      importPicker.hidden = true;
      importPicker.style.display = 'none';
      importPicker.addEventListener('change', () => {
        const file = importPicker.files && importPicker.files[0];
        importPicker.value = '';
        void importProfileFile(file);
      });
      const importBtn = button('fsw-cl-btn fsw-cl-import-btn', t('Importer un profil (.json)', 'Import a profile (.json)'), () => importPicker.click());
      importBtn.dataset.act = 'import-profile';
      importRow.append(importBtn, importPicker);
      dialog.append(importRow);
    }

    const nameInput = el('input', 'fsw-cl-f-name');
    nameInput.type = 'text';
    nameInput.maxLength = C.MAX_NAME;
    nameInput.value = draft.name;
    nameInput.autocomplete = 'off';
    nameInput.addEventListener('input', () => {
      draft.name = nameInput.value;
    });
    const dice = button('fsw-cl-dice', '🎲', () => {
      draft.name = C.randomName(state.bots);
      renderModal();
    }, { title: t('Prénom au hasard', 'Random name') });
    dice.dataset.dice = 'true';
    const nameRow = el('div', 'fsw-cl-name-row');
    nameRow.append(nameInput, dice);
    dialog.append(field(t('Prénom', 'Name'), nameRow));

    const roleInput = el('input', 'fsw-cl-f-role');
    roleInput.type = 'text';
    roleInput.maxLength = C.MAX_ROLE;
    roleInput.value = draft.role;
    roleInput.addEventListener('input', () => {
      draft.role = roleInput.value;
    });
    dialog.append(field(t('Rôle', 'Role'), roleInput));

    const emojiPick = el('div', 'fsw-cl-pick');
    for (const emoji of C.EMOJIS) {
      const pick = button('fsw-cl-emoji', emoji, () => {
        draft.emoji = emoji;
        renderModal();
      });
      pick.dataset.emoji = emoji;
      pick.dataset.on = String(draft.emoji === emoji);
      emojiPick.append(pick);
    }
    dialog.append(field(t('Emoji', 'Emoji'), emojiPick));

    const tones = el('div', 'fsw-cl-tones');
    for (const tone of C.TONES) {
      const dot = button('fsw-cl-tone-dot', '', () => {
        draft.tone = tone;
        renderModal();
      }, { title: t(`Couleur ${tone}`, `Color ${tone}`) });
      dot.dataset.tone = tone;
      dot.dataset.on = String(draft.tone === tone);
      tones.append(dot);
    }
    dialog.append(field(t('Couleur', 'Color'), tones));

    const modelSelect = el('select', 'fsw-cl-f-model');
    const appOpt = el('option', '', t(`Modèle de l'application (${C.modelLabel(appModelId())})`, `App model (${C.modelLabel(appModelId())})`));
    appOpt.value = '0';
    modelSelect.append(appOpt);
    for (const group of C.modelGroups()) {
      const og = el('optgroup');
      og.label = providerLabel(group.id);
      for (const model of group.models) {
        const opt = el('option', '', model.label);
        opt.value = String(model.id);
        og.append(opt);
      }
      modelSelect.append(og);
    }
    modelSelect.value = String(C.modelById(draft.model) ? draft.model : 0);
    modelSelect.addEventListener('change', () => {
      draft.model = Number(modelSelect.value) || 0;
    });
    dialog.append(
      field(
        t('Modèle', 'Model'),
        modelSelect,
        t("Modèle utilisé par ce coloc. « Modèle de l'application » suit le modèle choisi dans l'application.", 'Model used by this Coloc. "App model" follows the model selected in the app.'),
      ),
    );

    const instructions = el('textarea', 'fsw-cl-f-instructions');
    instructions.value = draft.instructions || '';
    instructions.placeholder = t('Sa personnalité, sa façon de travailler…', 'Its personality, how it works…');
    instructions.addEventListener('input', () => {
      draft.instructions = instructions.value;
    });
    dialog.append(field(t('Instructions', 'Instructions'), instructions));

    const memory = el('textarea', 'fsw-cl-f-memory');
    memory.value = draft.memory || '';
    memory.maxLength = C.MAX_MEMORY;
    memory.placeholder = t('Ce que ce coloc doit retenir : préférences, contexte, règles…', 'What this Coloc should remember: preferences, context, rules…');
    memory.addEventListener('input', () => {
      draft.memory = memory.value;
    });
    dialog.append(
      field(
        t('Mémoire', 'Memory'),
        memory,
        t('Gardée sur ce PC et rappelée à chaque conversation. Le coloc peut aussi y ajouter des notes utiles.', 'Kept on this PC and recalled in every conversation. The Coloc can also add useful notes to it.'),
      ),
    );

    const toggles = el('div', 'fsw-cl-toggles');
    const editToggle = el('label', 'fsw-cl-toggle');
    const editBox = el('input', 'fsw-cl-f-edit');
    editBox.type = 'checkbox';
    editBox.checked = Boolean(draft.tools.edit);
    editBox.addEventListener('change', () => {
      draft.tools.edit = editBox.checked;
    });
    editToggle.append(editBox, el('span', '', `${t('Modifier les fichiers', 'Edit files')} · ${t('après ton accord', 'with your approval')}`));
    const runToggle = el('label', 'fsw-cl-toggle');
    const runBox = el('input', 'fsw-cl-f-run');
    runBox.type = 'checkbox';
    runBox.checked = Boolean(draft.tools.run);
    runBox.addEventListener('change', () => {
      draft.tools.run = runBox.checked;
    });
    runToggle.append(runBox, el('span', '', `${t('Lancer des commandes', 'Run commands')} · ${t('après ton accord', 'with your approval')}`));
    toggles.append(editToggle, runToggle);
    dialog.append(
      field(
        t('Outils', 'Tools'),
        toggles,
        t("Lire les fichiers est toujours permis. Les modifications et commandes demandent ton accord, sauf accès complet.", 'Reading files is always allowed. Edits and commands ask for your approval, unless full access is on.'),
      ),
    );

    const accessSelect = el('select', 'fsw-cl-f-access');
    const askOpt = el('option', '', t("Demander avant d'agir", 'Ask before acting'));
    askOpt.value = 'ask';
    const fullOpt = el('option', '', t('Accès complet', 'Full access'));
    fullOpt.value = 'full';
    accessSelect.append(askOpt, fullOpt);
    accessSelect.value = draft.access === 'full' ? 'full' : 'ask';
    accessSelect.addEventListener('change', () => {
      draft.access = accessSelect.value === 'full' ? 'full' : 'ask';
    });
    dialog.append(
      field(
        t('Accès', 'Access'),
        accessSelect,
        t("« Accès complet » lance les modifications et commandes sans demander d'accord. À utiliser avec prudence.", '"Full access" runs edits and commands without asking. Use with care.'),
      ),
    );

    if (Array.isArray(draft.grants) && draft.grants.length) {
      const grants = el('div', 'fsw-cl-grants');
      const list = el('div', 'fsw-cl-grants-list');
      for (const key of draft.grants) list.append(el('span', 'fsw-cl-grants-item', grantLabel(key)));
      grants.append(list);
      const reset = button('fsw-cl-f-reset-grants', t('Réinitialiser les autorisations', 'Reset permissions'), () => {
        draft.grants = [];
        renderModal();
      });
      grants.append(reset);
      dialog.append(field(t('Autorisations mémorisées', 'Remembered permissions'), grants));
    }

    const foot = el('div', 'fsw-cl-dialog-foot');
    foot.append(
      button('fsw-cl-btn', t('Annuler', 'Cancel'), () => closeModal()),
      button('fsw-cl-btn fsw-cl-btn-primary', modal.mode === 'edit' ? t('Enregistrer', 'Save') : t('Créer le coloc', 'Create Coloc'), () => saveForm()),
    );
    dialog.append(foot);
  }

  function buildConfirm(dialog, confirm) {
    FR = !readLang().startsWith('en');
    const head = el('div', 'fsw-cl-dialog-head');
    head.append(iconButton('fsw-cl-x', 'close', t('Fermer', 'Close'), () => closeModal()));
    const foot = el('div', 'fsw-cl-dialog-foot');
    const finish = (title, text, action) => {
      head.prepend(el('b', '', title));
      dialog.append(head, el('div', 'fsw-cl-confirm', text));
      foot.append(
        button('fsw-cl-btn', t('Annuler', 'Cancel'), () => closeModal()),
        button('fsw-cl-btn fsw-cl-btn-primary', t('Confirmer', 'Confirm'), action),
      );
      dialog.append(foot);
    };
    if (confirm.kind === 'group') {
      const group = state.groups.find((g) => g.id === confirm.groupId);
      if (!group) {
        state.confirm = null;
        return;
      }
      finish(
        t('Supprimer le groupe ?', 'Delete the group?'),
        t(
          `Supprimer « ${C.groupTitle(group)} » ? Ses conversations et son historique seront effacés de ce PC. Les colocs restent.`,
          `Delete "${C.groupTitle(group)}"? Its conversations and history will be removed from this PC. The Colocs remain.`,
        ),
        () => deleteGroup(group.id),
      );
      return;
    }
    if (confirm.kind === 'thread') {
      const ownerId = String(confirm.ownerId || confirm.botId || '');
      const thread = threadById(ownerId, confirm.threadId);
      if (!thread) {
        state.confirm = null;
        return;
      }
      const threadName = C.threadTitle(thread.messages) || thread.title || t('Nouvelle conversation', 'New conversation');
      finish(
        t('Supprimer la conversation ?', 'Delete conversation?'),
        t(
          `Supprimer « ${threadName} » ? Les messages de cette conversation seront effacés de ce PC.`,
          `Delete "${threadName}"? The messages in this conversation will be removed from this PC.`,
        ),
        () => deleteThread(ownerId, thread.id),
      );
      return;
    }
    const bot = state.bots.find((b) => b.id === confirm.botId);
    if (!bot) {
      state.confirm = null;
      return;
    }
    finish(
      t('Supprimer le coloc ?', 'Delete the Coloc?'),
      t(
        `Supprimer ${bot.name} ? Son profil, sa mémoire et ses conversations seront effacés de ce PC.`,
        `Delete ${bot.name}? Its profile, memory and conversations will be removed from this PC.`,
      ),
      () => deleteBot(bot.id),
    );
  }

  function renderModal() {
    if (!modalEl) return;
    const modal = state.modal;
    const confirm = state.confirm;
    if (!modal && !confirm) {
      modalEl.hidden = true;
      modalEl.replaceChildren();
      return;
    }
    modalEl.hidden = false;
    modalEl.replaceChildren();
    const dialog = el('div', 'fsw-cl-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    if (confirm) {
      buildConfirm(dialog, confirm);
      if (!state.confirm) {
        modalEl.hidden = true;
        modalEl.replaceChildren();
        return;
      }
    } else if (modal.mode === 'group') {
      if (modal.chatPick) buildChatPicker(dialog, modal);
      else buildGroupForm(dialog, modal);
    }
    else if (modal.mode === 'memories') buildMemories(dialog);
    else buildForm(dialog, modal);
    modalEl.append(dialog);
  }

  // --- Actions sur les colocs -------------------------------------------------------------------

  function selectBot(id) {
    if (!state.bots.some((b) => b.id === id)) return;
    state.modelMenu = '';
    state.threadsMenu = '';
    state.editDraft = null;
    resetFind();
    if (state.selected !== id) {
      state.selected = id;
      state.focusComposer = true;
    }
    state.unread.delete(id);
    saveSelected();
    renderAll();
  }

  function setBotModel(bot, id) {
    const model = C.modelById(id);
    bot.model = model ? model.id : 0;
    saveList();
    state.modelMenu = '';
    state.threadsMenu = '';
    toast(t(`Modèle : ${C.modelLabel(effectiveModel(bot))}`, `Model: ${C.modelLabel(effectiveModel(bot))}`));
    renderAll();
  }

  function switchThread(botId, threadId) {
    const thread = threadById(botId, threadId);
    if (!thread) return;
    state.active[botId] = threadId;
    state.threadsMenu = '';
    state.modelMenu = '';
    resetFind();
    state.unread.delete(botId);
    state.focusComposer = true;
    saveActive();
    renderAll(true);
  }

  function newThread(botId) {
    const current = activeThread(botId);
    state.threadsMenu = '';
    state.modelMenu = '';
    resetFind();
    if (!current.messages.length && !state.running.has(current.id) && !threadHasRunningDelegate(current)) {
      state.focusComposer = true;
      renderMain(true);
      focusComposer();
      return;
    }
    const th = makeThread();
    threadsOf(botId).unshift(th);
    state.active[botId] = th.id;
    state.delegate = null;
    state.unread.delete(botId);
    state.focusComposer = true;
    saveActive();
    saveThreads();
    renderAll(true);
    focusComposer();
  }

  function stopDelegationsInThread(thread) {
    if (!thread) return;
    for (const m of thread.messages) {
      if (m && m.role === 'delegate' && m.state === 'running') stopDelegation(m.id);
    }
  }

  function stopThreadRuntime(threadId, forceNext = false) {
    const ask = state.asks.get(threadId);
    if (ask) {
      state.asks.delete(threadId);
      try {
        ask.resolve(false);
      } catch {
        // Déjà résolue.
      }
    }
    const run = state.running.get(threadId);
    if (run) {
      run.stopRequested = true;
      if (forceNext) run.forceNext = true;
      const controllers = Array.isArray(run.controllers) ? run.controllers : [run.controller];
      for (const ctrl of controllers) {
        try {
          ctrl?.abort();
        } catch {
          // Déjà arrêté.
        }
      }
    }
  }

  /// Efface ce qui se rattache à des conversations supprimées : épingles, réactions, brouillons.
  function forgetThreads(ownerId, threads) {
    let pinsChanged = false;
    let reactionsChanged = false;
    let drafts = state.drafts;
    for (const th of Array.isArray(threads) ? threads : []) {
      if (!th) continue;
      if (state.pins[th.id]) {
        delete state.pins[th.id];
        pinsChanged = true;
      }
      for (const m of Array.isArray(th.messages) ? th.messages : []) {
        if (m && m.id && state.reactions[m.id]) {
          delete state.reactions[m.id];
          reactionsChanged = true;
        }
      }
      const key = `${ownerId}:${th.id}`;
      if (C.draftGet(drafts, key)) drafts = C.draftSet(drafts, key, '');
    }
    state.drafts = drafts;
    saveDrafts();
    if (pinsChanged) savePins();
    if (reactionsChanged) saveReactions();
  }

  function deleteThread(botId, threadId) {
    const list = threadsOf(botId);
    const index = list.findIndex((th) => th.id === threadId);
    if (index < 0) return;
    const thread = list[index];
    stopDelegationsInThread(thread);
    stopThreadRuntime(threadId);
    state.cleared.set(threadId, (state.cleared.get(threadId) || 0) + 1);
    setQueue(threadId, []);
    if (state.queueEdit && state.queueEdit.threadId === threadId) state.queueEdit = null;
    forgetThreads(botId, [thread]);
    resetFind();
    list.splice(index, 1);
    if (!list.length) list.push(makeThread());
    if (state.active[botId] === threadId) state.active[botId] = list[0].id;
    state.running.delete(threadId);
    state.asks.delete(threadId);
    state.streaming.delete(threadId);
    state.errors.delete(threadId);
    const stillOpen = list.some((th) => th.id === state.active[botId]);
    if (!stillOpen) state.active[botId] = list[0].id;
    saveThreads();
    saveActive();
    state.focusComposer = true;
    closeModal();
    renderAll(true);
    toast(t('Conversation supprimée', 'Conversation deleted'));
  }

  function stopBot(botId) {
    const thread = activeThread(botId);
    if (!thread) return;
    stopDelegationsInThread(thread);
    stopThreadRuntime(thread.id);
    if (state.open) renderAll();
  }

  function addFromPreset(preset) {
    if (!preset) return null;
    if (state.bots.length >= C.MAX_BOTS) {
      toast(t(`Limite de ${C.MAX_BOTS} colocs atteinte.`, `Limit of ${C.MAX_BOTS} Colocs reached.`));
      return null;
    }
    if (preset.id && state.bots.some((b) => b.presetId === preset.id)) return null;
    const profile = C.createProfile(
      {
        name: preset.label,
        role: preset.role,
        emoji: preset.emoji,
        tone: preset.tone,
        instructions: preset.instructions,
        tools: { edit: Boolean(preset.tools?.edit), run: Boolean(preset.tools?.run) },
        presetId: preset.id,
      },
      state.bots,
    );
    state.bots.push(profile);
    const th = makeThread();
    state.threads[profile.id] = [th];
    state.active[profile.id] = th.id;
    saveList();
    saveThreads();
    saveActive();
    return profile;
  }

  function createFromPreset(presetId) {
    const preset = C.presetById(presetId);
    if (!preset) return;
    const existing = state.bots.find((b) => b.presetId === preset.id);
    if (existing) {
      selectBot(existing.id);
      return;
    }
    const profile = addFromPreset(preset);
    if (!profile) return;
    state.selected = profile.id;
    state.unread.delete(profile.id);
    state.delegate = null;
    state.focusComposer = true;
    saveSelected();
    renderAll();
    toast(t(`${profile.name} a rejoint tes colocs`, `${profile.name} joined your Colocs`));
  }

  function createTeam(templateId = 'general') {
    const template = C.teamTemplateById(templateId);
    const added = [];
    const limit = C.MAX_BOTS;
    for (const id of template.presets) {
      if (state.bots.length >= limit) break;
      const preset = C.presetById(id);
      if (!preset) continue;
      const profile = addFromPreset(preset);
      if (profile) added.push(profile);
    }
    if (!added.length) {
      const roblox = template.id === 'roblox';
      toast(
        t(
          roblox ? "L'équipe Roblox est déjà au complet." : "L'équipe est déjà au complet.",
          roblox ? 'The Roblox team is already complete.' : 'The team is already complete.',
        ),
      );
      return;
    }
    state.selected = added[0].id;
    state.unread.delete(added[0].id);
    state.delegate = null;
    state.focusComposer = true;
    saveSelected();
    renderAll();
    toast(t(`Équipe prête : ${added.map((p) => p.name).join(', ')}`, `Team ready: ${added.map((p) => p.name).join(', ')}`));
  }

  function deleteBot(botId) {
    const index = state.bots.findIndex((b) => b.id === botId);
    if (index < 0) return;
    const bot = state.bots[index];
    if (C.isChief(bot)) {
      toast(t('Colocs ne peut pas être supprimé.', 'Colocs cannot be deleted.'));
      return;
    }
    const owned = [...threadsOf(botId)];
    for (const th of owned) {
      stopDelegationsInThread(th);
      stopThreadRuntime(th.id);
      state.cleared.set(th.id, (state.cleared.get(th.id) || 0) + 1);
      setQueue(th.id, []);
      state.running.delete(th.id);
      state.asks.delete(th.id);
      state.streaming.delete(th.id);
      state.errors.delete(th.id);
    }
    forgetThreads(botId, owned);
    if (state.favorites.includes(botId)) {
      state.favorites = C.toggleFavorite(state.favorites, botId);
      saveFavorites();
    }
    state.bots.splice(index, 1);
    delete state.threads[botId];
    delete state.active[botId];
    if (state.delegate && state.delegate.botId === botId) state.delegate = null;
    state.unread.delete(botId);
    let groupsChanged = false;
    for (const group of state.groups) {
      if (!group.members.includes(botId)) continue;
      group.members = group.members.filter((id) => id !== botId);
      groupsChanged = true;
    }
    if (groupsChanged) saveGroups();
    if (state.selected === botId) {
      const next = state.bots[index] || state.bots[index - 1] || state.bots[0] || null;
      state.selected = next ? next.id : '';
    }
    saveList();
    saveThreads();
    saveActive();
    saveSelected();
    state.focusComposer = true;
    closeModal();
    renderAll();
    toast(t(`${bot.name} supprimé`, `${bot.name} deleted`));
  }

  // --- Flux SSE de l'API ------------------------------------------------------------------------

  async function readStream(res, onDelta) {
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.text()).replace(/\s+/g, ' ').slice(0, 180);
      } catch {
        // Corps illisible.
      }
      throw new Error(`API ${res.status}${detail ? ` : ${detail}` : ''}`);
    }
    let buffer = '';
    let text = '';
    let message = null;
    let failure = '';
    const handle = (block) => {
      const event = C.parseSseBlock(block);
      if (!event) return;
      const type = event.type || '';
      if (type === 'response.output_text.delta') {
        const delta = typeof event.delta === 'string' ? event.delta : '';
        if (delta) {
          text += delta;
          onDelta(text);
        }
      } else if (type === 'completed' && event.message) {
        message = event.message;
      } else if (type === 'error' || type === 'failed' || type === 'response.failed' || type === 'response.error') {
        failure = event.message || event.error?.message || 'API error';
      }
    };
    const reader = res.body?.getReader?.();
    if (!reader) {
      buffer = (await res.text()).replace(/\r\n/g, '\n');
      for (const block of buffer.split('\n\n')) handle(block);
    } else {
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
        let cut;
        while ((cut = buffer.indexOf('\n\n')) >= 0) {
          handle(buffer.slice(0, cut));
          buffer = buffer.slice(cut + 2);
        }
      }
      buffer = (buffer + decoder.decode()).replace(/\r\n/g, '\n');
      if (buffer.trim()) handle(buffer);
    }
    if (failure) throw new Error(failure);
    const content = typeof message?.content === 'string' && message.content.trim() ? message.content : text;
    return {
      content,
      toolCalls: Array.isArray(message?.toolCalls) ? message.toolCalls : [],
    };
  }

  async function cleanupChat(chatId) {
    if (!chatId) return;
    try {
      const session = await window.__TAURI_INTERNALS__?.invoke?.('desktop_session');
      if (!session?.accessToken) return;
      await fetchApi(`${API}/chats/${chatId}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${session.accessToken}`, accept: 'application/json' },
      });
    } catch {
      // Nettoyage au mieux : un échec ne change pas la réponse du coloc.
    }
  }

  // --- Tour de conversation ---------------------------------------------------------------------

  function sendMessage(bot, rawText, files = [], threadId = '') {
    const text = String(rawText ?? '').trim();
    const picks = Array.isArray(files) ? files : [];
    if (!text && !picks.length) return;
    const thread = (threadId && threadById(bot.id, threadId)) || activeThread(bot.id);
    if (state.running.has(thread.id)) return;
    const history = C.historyText(thread.messages);
    const message = { id: newId(), role: 'user', text, at: Date.now() };
    if (picks.length) {
      message.files = picks.map((f) => ({ name: f.name, id: '', kind: f.kind }));
      pendingFiles.set(message.id, picks);
    }
    thread.messages.push(message);
    if (!thread.title) thread.title = C.threadTitle(thread.messages);
    thread.at = Date.now();
    state.unread.delete(bot.id);
    state.errors.delete(thread.id);
    saveThreads();
    const run = { controller: new AbortController(), stopRequested: false };
    state.running.set(thread.id, run);
    state.streaming.delete(thread.id);
    if (state.selected !== bot.id) {
      state.selected = bot.id;
      saveSelected();
    }
    state.delegate = null;
    state.modelMenu = '';
    state.threadsMenu = '';
    renderAll(true);
    void runTurn(bot, run, thread, text, history, { pendingId: message.id });
  }

  async function runTurn(bot, run, thread, userText, history, opts = {}) {
    const botId = bot.id;
    const threadId = thread.id;
    let fileIds = Array.isArray(opts.fileIds) ? opts.fileIds.filter((id) => typeof id === 'string' && id) : [];
    const epoch = state.cleared.get(threadId) || 0;
    const alive = () =>
      !run.stopRequested &&
      (state.cleared.get(threadId) || 0) === epoch &&
      state.bots.some((b) => b.id === botId) &&
      Boolean(threadById(botId, threadId));
    const chatId = crypto.randomUUID();
    const model = effectiveModel(bot);
    const tools = C.toolsFor(bot, model);
    const colocs = state.bots.filter((b) => b.id !== botId).map((b) => ({ name: b.name, role: b.role }));
    let completed = false;
    let memoryToast = false;
    const absorb = (raw) => {
      const result = C.extractMemory(String(raw ?? ''));
      if (result.notes.length) {
        const before = bot.memory || '';
        const next = C.appendMemory(before, result.notes);
        if (next && next !== before) {
          bot.memory = next;
          saveList();
          if (!memoryToast) {
            memoryToast = true;
            toast(t('Mémoire mise à jour', 'Memory updated'));
          }
        }
      }
      return result.text;
    };
    const pushAssistant = (raw) => {
      const clean = absorb(raw).trim();
      thread.messages.push({
        id: newId(),
        role: 'assistant',
        text: clean || t('(aucune réponse)', '(no answer)'),
        at: Date.now(),
      });
      thread.at = Date.now();
      saveThreads();
    };
    try {
      if (opts.pendingId && pendingFiles.has(opts.pendingId)) {
        const picks = pendingFiles.get(opts.pendingId) || [];
        const uploaded = [];
        for (const pick of picks) {
          if (!alive()) break;
          const id = await uploadFile(pick.file);
          uploaded.push({ name: pick.name, id, kind: pick.kind });
        }
        if (!alive()) return;
        const sent = thread.messages.find((m) => m && m.id === opts.pendingId);
        if (sent) {
          sent.files = uploaded;
          saveThreads();
        }
        fileIds = uploaded.map((f) => f.id).filter(Boolean);
      }
      if (!projectDone) {
        ensureProject();
        await Promise.race([projectPromise.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1000))]);
      }
      const headers = await authHeaders(true);
      const attachNames = [];
      for (let i = thread.messages.length - 1; i >= 0; i--) {
        const m = thread.messages[i];
        if (m && m.role === 'user') {
          for (const f of Array.isArray(m.files) ? m.files : []) if (f && f.name) attachNames.push(f.name);
          break;
        }
      }
      const promptText = `${userText}${
        attachNames.length ? `\n\n${t('Pièces jointes', 'Attachments')} : ${attachNames.join(', ')}` : ''
      }`;
      let request = {
        url: `${API}/chats/stream`,
        body: {
          agentId: model,
          chatId,
          enableCanvas: false,
          enableWebSearch: false,
          ...(tools.length ? { clientTools: tools } : {}),
          ...(fileIds.length ? { files: fileIds } : {}),
          initialContent: C.buildPrompt(bot, history, promptText, projectPath, { colocs, tools }),
          isIncognito: false,
          isPrivate: true,
        },
      };
      for (let round = 0; round < 12; round++) {
        if (!alive()) break;
        const onDelta = (text) => {
          if (!alive()) return;
          state.streaming.set(threadId, { text });
          scheduleStreamRender(threadId, botId);
        };
        const res = await fetchApi(request.url, {
          method: 'POST',
          headers,
          body: JSON.stringify(request.body),
          signal: run.controller.signal,
        });
        const { content, toolCalls } = await readStream(res, onDelta);
        if (!alive()) break;
        state.streaming.delete(threadId);
        const full = String(content ?? '').trim();
        if (!toolCalls.length) {
          pushAssistant(full);
          completed = true;
          break;
        }
        if (full) {
          pushAssistant(full);
          renderMainIfSelected(botId, true, threadId);
        }
        const results = [];
        for (const call of toolCalls) {
          if (!alive()) break;
          const name = String(call?.name ?? 'inconnu');
          const args = call?.arguments && typeof call.arguments === 'object' ? call.arguments : {};
          const entry = {
            id: newId(),
            role: 'tool',
            name,
            args,
            label: C.toolLabel(name, args, FR),
            state: 'running',
            output: '',
            at: Date.now(),
          };
          thread.messages.push(entry);
          renderMainIfSelected(botId, true, threadId);
          const outcome = await executeTool(bot, name, args, threadId);
          entry.state = outcome.denied ? 'denied' : outcome.isError ? 'failed' : 'done';
          entry.output = clipText(outcome.output ?? '', C.MAX_TOOL_OUTPUT);
          delete entry.args;
          thread.at = Date.now();
          saveThreads();
          renderMainIfSelected(botId, true, threadId);
          results.push({
            callId: call.callId,
            output: clipText(String(outcome.output ?? ''), 24000),
            ...(outcome.isError ? { isError: true } : {}),
          });
          if (!alive()) break;
        }
        if (!alive()) break;
        request = {
          url: `${API}/chats/${chatId}`,
          body: {
            content: '',
            enableCanvas: false,
            enableWebSearch: false,
            agentId: model,
            ...(tools.length ? { clientTools: tools } : {}),
            ...(fileIds.length ? { files: fileIds } : {}),
            toolResults: results,
          },
        };
      }
      if (!completed && alive() && !state.errors.has(threadId)) {
        state.errors.set(threadId, t('Arrêté après 12 étapes (limite).', 'Stopped after 12 steps (limit).'));
      }
    } catch (e) {
      if (run.stopRequested || e?.name === 'AbortError') {
        // Arrêt volontaire : rien à signaler.
      } else if (alive()) {
        state.errors.set(threadId, String(e?.message ?? e));
      }
    } finally {
      state.streaming.delete(threadId);
      const ask = state.asks.get(threadId);
      if (ask) {
        state.asks.delete(threadId);
        try {
          ask.resolve(false);
        } catch {
          // Déjà résolue.
        }
      }
      if (state.running.get(threadId) === run) state.running.delete(threadId);
      const stillThere =
        (state.cleared.get(threadId) || 0) === epoch &&
        state.bots.some((b) => b.id === botId) &&
        Boolean(threadById(botId, threadId));
      const ok = completed && !run.stopRequested && !state.errors.get(threadId);
      const lastAssistant = [...thread.messages].reverse().find((m) => m && m.role === 'assistant');
      const replyText = ok ? lastAssistant?.text || '' : state.errors.get(threadId) || lastAssistant?.text || '';
      if (stillThere) {
        saveThreads();
        const shown =
          state.open && !document.hidden && state.selected === botId && activeThreadId(botId) === threadId;
        if (!shown) {
          state.unread.add(botId);
          if (!run.stopRequested) notifyBackground(bot.emoji || '🤖', bot.name, replyText, ok);
        }
      }
      pendingFiles.delete(opts.pendingId);
      if (!run.stopRequested) dispatchReplyEvent(ok);
      void cleanupChat(chatId);
      if (state.open) renderAll();
      // La file d'attente reprend après une réponse finie (ou coupée par « Envoyer maintenant »).
      if (!run.stopRequested || run.forceNext) drainQueue(threadId);
    }
  }

  // --- Délégation entre colocs ------------------------------------------------------------------

  function startDelegation(fromBot, target, question) {
    const thread = activeThread(fromBot.id);
    const entry = {
      id: newId(),
      role: 'delegate',
      to: target.id,
      toName: target.name,
      toEmoji: target.emoji || '🤖',
      question,
      answer: '',
      state: 'running',
      at: Date.now(),
    };
    thread.messages.push(entry);
    if (!thread.title) thread.title = C.threadTitle([{ role: 'user', text: question }]);
    thread.at = Date.now();
    saveThreads();
    renderAll(true);
    void runDelegation(fromBot, target, thread, entry);
  }

  async function runDelegation(fromBot, target, thread, entry) {
    const botId = fromBot.id;
    const threadId = thread.id;
    const ctrl = { controller: new AbortController(), stopRequested: false };
    state.delegations.set(entry.id, ctrl);
    const inThread = () => thread.messages.includes(entry);
    const stillAttached = () =>
      state.bots.some((b) => b.id === botId) && threadById(botId, threadId) === thread && inThread();
    const alive = () => !ctrl.stopRequested && stillAttached();
    const chatId = crypto.randomUUID();
    try {
      if (!projectDone) {
        ensureProject();
        await Promise.race([projectPromise.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1000))]);
      }
      if (!alive()) return;
      const headers = await authHeaders(true);
      const model = effectiveModel(target);
      const body = {
        agentId: model,
        chatId,
        enableCanvas: false,
        enableWebSearch: false,
        initialContent: C.buildPrompt(target, '', entry.question, projectPath, { colocs: [], tools: [], delegated: true }),
        isIncognito: false,
        isPrivate: true,
      };
      const res = await fetchApi(`${API}/chats/stream`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: ctrl.controller.signal,
      });
      const { content } = await readStream(res, (text) => {
        if (!alive()) return;
        entry.answer = text;
        scheduleThreadRender(botId, threadId);
      });
      if (!alive()) return;
      const clean = String(content ?? '').trim();
      entry.answer = clean || t('(aucune réponse)', '(no answer)');
      entry.state = 'done';
    } catch (e) {
      if (stillAttached()) {
        if (ctrl.stopRequested || e?.name === 'AbortError') {
          entry.state = 'failed';
          if (!entry.answer) entry.answer = t('Délégation arrêtée.', 'Delegation stopped.');
        } else {
          entry.state = 'failed';
          const message = String(e?.message ?? e);
          entry.answer = entry.answer ? `${entry.answer}\n\n${message}` : message;
        }
      }
    } finally {
      state.delegations.delete(entry.id);
      if (stillAttached()) {
        if (entry.state === 'running') entry.state = 'failed';
        thread.at = Date.now();
        saveThreads();
        const shown = state.open && state.selected === botId && activeThreadId(botId) === threadId;
        if (!shown) state.unread.add(botId);
      }
      void cleanupChat(chatId);
      if (state.open) renderAll();
    }
  }

  // --- Montage et visibilité --------------------------------------------------------------------

  function mountDom() {
    if (root && root.isConnected) return;
    if (!document.body) return;
    FR = !readLang().startsWith('en');
    root = el('div', 'fsw-colocs');
    root.id = 'fsw-colocs';
    const side = el('aside', 'fsw-cl-side');
    const head = el('div', 'fsw-cl-side-head');
    const logo = el('span', 'fsw-cl-logo');
    logo.append(icon('logo'));
    const brand = el('div', 'fsw-cl-brand');
    const sub = el('small', '', t('Agents IA', 'AI agents'));
    sub.title = 'Colocs · agents IA';
    brand.append(el('b', '', 'Colocs'), sub);
    const groupBtn = iconButton('fsw-cl-new-grp', 'users', t('Nouveau groupe', 'New group'), () => openGroupModal());
    groupBtn.dataset.act = 'new-group';
    const newBtn = button('fsw-cl-new', '', () => openCreateModal(), { title: t('Nouveau coloc', 'New Coloc') });
    newBtn.append(icon('plus'), el('span', '', t('Nouveau', 'New')));
    head.append(logo, brand, groupBtn, newBtn);
    const search = el('div', 'fsw-cl-search');
    search.append(icon('search', 'fsw-cl-search-ico'));
    searchInput = el('input', 'fsw-cl-search-input');
    searchInput.type = 'text';
    searchInput.placeholder = t('Rechercher un coloc, un message…', 'Search a Coloc, a message…');
    searchInput.value = state.filter;
    searchInput.addEventListener('input', () => {
      state.filter = searchInput.value;
      renderSide();
    });
    search.append(searchInput);
    const sortRow = el('div', 'fsw-cl-sortbar');
    sortRow.append(el('span', 'fsw-cl-sort-label', t('Trier', 'Sort')));
    const sortSelect = el('select', 'fsw-cl-sort');
    sortSelect.setAttribute('aria-label', t('Trier les colocs', 'Sort Colocs'));
    for (const [value, fr, en] of [
      ['recent', 'Récents', 'Recent'],
      ['name', 'Nom', 'Name'],
      ['fav', 'Favoris', 'Favorites'],
    ]) {
      const opt = el('option', '', t(fr, en));
      opt.value = value;
      sortSelect.append(opt);
    }
    sortSelect.value = state.sort;
    sortSelect.addEventListener('change', () => {
      state.sort = C.normalizeSort(sortSelect.value);
      saveSort();
      renderSide();
    });
    sortRow.append(sortSelect);
    sideList = el('div', 'fsw-cl-list');
    sideList.setAttribute('role', 'listbox');
    sideFoot = el('div', 'fsw-cl-side-foot');
    const credit = el('div', 'fsw-cl-side-credit', t("Adapté d'OpenMausBot · Apache 2.0", 'Adapted from OpenMausBot · Apache 2.0'));
    side.append(head, search, sortRow, sideList, sideFoot, credit);
    mainEl = el('section', 'fsw-cl-main');
    toastsEl = el('div', 'fsw-cl-toasts');
    toastsEl.id = 'fsw-cl-toasts';
    root.append(side, mainEl, toastsEl);
    modalEl = el('div', 'fsw-cl-modal');
    modalEl.id = 'fsw-cl-modal';
    modalEl.hidden = true;
    modalEl.addEventListener('mousedown', (e) => {
      if (e.target === modalEl) closeModal();
    });
    document.body.append(root, modalEl);
    renderAll();
    renderModal();
  }

  const isOpen = () => state.open;

  function open() {
    if (!root || !root.isConnected) mountDom();
    if (!root) return;
    state.open = true;
    document.documentElement.setAttribute('data-fsp-colocs', '');
    ensureProject();
    try {
      window.fsWorkRefresh?.();
    } catch {
      // L'application se rafraîchit elle-même.
    }
    state.focusComposer = true;
    renderAll();
  }

  function close(options = {}) {
    if (!state.open) {
      try {
        document.documentElement.removeAttribute('data-fsp-colocs');
      } catch {
        // Rien à faire.
      }
      return;
    }
    flushDraft();
    state.open = false;
    state.modelMenu = '';
    state.threadsMenu = '';
    resetFind();
    if (state.modal || state.confirm) {
      state.modal = null;
      state.confirm = null;
      renderModal();
    }
    document.documentElement.removeAttribute('data-fsp-colocs');
    if (!options || options.silent !== true) {
      try {
        window.fsWorkRefresh?.();
      } catch {
        // L'application se rafraîchit elle-même.
      }
    }
  }

  function toggle() {
    if (state.open) close();
    else open();
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.modal || state.confirm) {
        e.preventDefault();
        closeModal();
        return;
      }
      if (state.open && state.find.open) {
        e.preventDefault();
        closeFind();
        return;
      }
      if (state.modelMenu || state.threadsMenu) {
        e.preventDefault();
        closePopovers();
      }
      return;
    }
    if (
      e.key.toLowerCase() === 'f' &&
      (e.ctrlKey || e.metaKey) &&
      !e.altKey &&
      state.open &&
      !(state.modal || state.confirm)
    ) {
      e.preventDefault();
      if (!state.find.open) {
        toggleFind();
      } else if (mainEl) {
        const field = mainEl.querySelector('.fsw-cl-find-input');
        if (field) {
          field.focus();
          field.select();
        }
      }
    }
  });

  window.addEventListener('beforeunload', () => flushDraft());

  document.addEventListener('mousedown', (e) => {
    if (!state.modelMenu && !state.threadsMenu) return;
    const target = e.target;
    if (target && target.closest && target.closest('.fsw-cl-model-menu, .fsw-cl-model-btn, .fsw-cl-threads-menu, [data-act="threads"]')) return;
    closePopovers();
  });

  window.fsWorkColocs = { open, close, toggle, isOpen };
})();
