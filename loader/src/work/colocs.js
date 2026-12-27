// Onglet Colocs : agents IA natifs de FS Plus (roster, conversations, approbations).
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
  const KEYS = { list: 'fsp-colocs:list', chats: 'fsp-colocs:chats', selected: 'fsp-colocs:selected' };
  const WORK_BASE = 910000000;
  const TEAM_PRESETS = ['codeur', 'redacteur', 'chercheur', 'testeur', 'assistant'];
  const SHOW_PRESETS = ['codeur', 'redacteur', 'chercheur', 'testeur'];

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

  const ICONS = {
    logo: 'M12 3v3M8 6h8a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3zM9.5 11.5v2M14.5 11.5v2M9 16h6',
    plus: 'M12 5v14M5 12h14',
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M20 20l-4-4',
    undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    edit: 'M4 20h4L19 9l-4-4L4 16v4zM13 6l4 4',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    stop: 'M6 6h12v12H6z',
    send: 'M12 19V5M6 11l6-6 6 11',
    shield: 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z',
    check: 'M5 12l5 5 9-10',
    alert: 'M12 4l9 16H3zM12 10v5M12 17.5v.5',
    file: 'M7 3h7l4 4v14H7zM14 3v4h4',
    terminal: 'M3 4h18v16H3zM7 9l3 3-3 3M13 15h4',
    dot: 'M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
    close: 'M6 6l12 12M18 6L6 18',
    users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
    block: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M6 6l12 12',
  };

  function icon(name, className) {
    const NS = 'http://www.w3.org/2000/svg';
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
    const node = el('span', sizeClass ? `fsw-cl-avatar ${sizeClass}` : 'fsw-cl-avatar', profile.emoji || '🤖');
    node.dataset.tone = profile.tone || 'teal';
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
    chats: {},
    selected: '',
    filter: '',
    unread: new Set(),
    running: new Map(),
    asks: new Map(),
    streaming: new Map(),
    errors: new Map(),
    cleared: new Map(),
    modal: null,
    confirm: null,
    focusComposer: false,
  };

  let idSerial = 0;
  const newId = () => `${Date.now().toString(36)}-${++idSerial}`;

  function loadState() {
    const list = store.get(KEYS.list, []);
    const seen = new Set();
    if (Array.isArray(list)) {
      for (const raw of list) {
        if (!raw || typeof raw !== 'object' || !raw.id) continue;
        const id = String(raw.id);
        if (seen.has(id) || state.bots.length >= C.MAX_BOTS) continue;
        seen.add(id);
        const clean = C.normalizeProfile(raw);
        state.bots.push({ id, ...clean, createdAt: Number(raw.createdAt) || Date.now() });
      }
    }
    const chats = store.get(KEYS.chats, {});
    if (chats && typeof chats === 'object') {
      for (const bot of state.bots) {
        const raw = Array.isArray(chats[bot.id]) ? chats[bot.id] : [];
        state.chats[bot.id] = C.trimMessages(raw).map((m) =>
          m.role === 'tool' && m.state === 'running' ? { ...m, state: 'failed' } : m,
        );
      }
    } else {
      for (const bot of state.bots) state.chats[bot.id] = [];
    }
    const saved = store.get(KEYS.selected, '');
    state.selected = state.bots.some((b) => b.id === saved) ? saved : (state.bots[0]?.id || '');
  }

  const saveList = () =>
    store.set(
      KEYS.list,
      state.bots.map((b) => ({ id: b.id, ...C.normalizeProfile(b), createdAt: b.createdAt || Date.now() })),
    );

  const saveChats = () => {
    const out = {};
    for (const bot of state.bots) {
      const list = state.chats[bot.id];
      if (Array.isArray(list) && list.length) out[bot.id] = C.trimMessages(list);
    }
    store.set(KEYS.chats, out);
  };

  const saveSelected = () => store.set(KEYS.selected, state.selected);

  const messagesOf = (botId) => {
    if (!Array.isArray(state.chats[botId])) state.chats[botId] = [];
    return state.chats[botId];
  };
  const selectedBot = () => state.bots.find((b) => b.id === state.selected) || null;

  loadState();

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
  let composerBotId = '';
  const streamTimers = new Map();

  const TOOL_ICONS = { read: 'file', search: 'search', edit: 'edit', run: 'terminal', other: 'dot' };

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

  function modelId() {
    try {
      const value = Number(localStorage.getItem('fs.agentId'));
      if (Number.isFinite(value) && value !== 0) return value;
    } catch {
      // Stockage indisponible.
    }
    return -1002;
  }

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

  async function executeTool(bot, name, args) {
    const profile = C.normalizeProfile(bot);
    if (!C.allowedTools(profile).includes(name)) {
      return {
        output: `Refused: the ${profile.name} Coloc cannot use ${name}. Do not retry it; say what you cannot do.`,
        isError: true,
      };
    }
    if (C.needsApproval(name)) {
      const allowed = await askApproval(bot, name, args);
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

  function askApproval(bot, name, args) {
    return new Promise((resolve) => {
      state.asks.set(bot.id, { name, args, resolve: (allowed) => resolve(allowed) });
      renderMainIfSelected(bot.id, true);
    });
  }

  function resolveAsk(botId, allowed) {
    const ask = state.asks.get(botId);
    if (!ask) return;
    state.asks.delete(botId);
    try {
      ask.resolve(Boolean(allowed));
    } catch {
      // Déjà résolue.
    }
    renderMainIfSelected(botId, false);
  }

  // --- Rendu : liste des colocs -----------------------------------------------------------------

  function renderSide() {
    if (!sideList) return;
    sideList.replaceChildren();
    const query = state.filter.trim().toLowerCase();
    const bots = state.bots.filter(
      (b) => !query || b.name.toLowerCase().includes(query) || b.role.toLowerCase().includes(query),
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
      const running = state.running.has(bot.id);
      const preview = running
        ? t('Travaille…', 'Working…')
        : C.lastPreview(messagesOf(bot.id)) || t('Nouveau coloc', 'New Coloc');
      main.append(top, el('span', 'fsw-cl-item-preview', preview));
      item.append(main);
      if (running) {
        const busy = el('span', 'fsw-cl-busy');
        busy.append(el('i', 'fsw-cl-spin'));
        item.append(busy);
      } else if (state.unread.has(bot.id) && bot.id !== state.selected) {
        item.append(el('i', 'fsw-cl-unread'));
      }
      sideList.append(item);
    }
    if (sideFoot) {
      const count = state.bots.length;
      sideFoot.replaceChildren(
        el('span', '', `${count} ${count > 1 ? t('colocs', 'Colocs') : t('coloc', 'Coloc')}`),
        el('span', '', 'FranceStudent IA'),
      );
    }
  }

  // --- Rendu : conversation ---------------------------------------------------------------------

  function buildEmpty() {
    const box = el('div', 'fsw-cl-empty');
    const badge = el('span', 'fsw-cl-empty-ico');
    badge.append(icon('logo'));
    box.append(
      badge,
      el('h2', '', t('Rencontre tes Colocs', 'Meet your Colocs')),
      el(
        'p',
        '',
        t(
          "Des agents IA FranceStudent IA, chacun avec son prénom, sa personnalité, ses outils et sa propre conversation. Crée-en autant que tu veux : ils t'aident sur le code, les textes, les révisions… et te demandent ton accord avant chaque action.",
          'FranceStudent IA agents, each with its own name, personality, tools and conversation. Create as many as you want: they help with code, writing, studying… and ask your approval before each action.',
        ),
      ),
    );
    const grid = el('div', 'fsw-cl-presets');
    for (const id of SHOW_PRESETS) {
      const preset = C.PRESETS.find((p) => p.id === id);
      if (!preset) continue;
      const card = button('fsw-cl-preset', '', () => createFromPreset(preset.id));
      card.dataset.preset = preset.id;
      card.append(el('span', '', preset.emoji), el('b', '', preset.label), el('small', '', preset.hint));
      grid.append(card);
    }
    box.append(grid);
    const team = button('fsw-cl-team', '', () => createTeam());
    team.append(icon('users'), el('span', '', t("Créer l'équipe complète", 'Create the full team')));
    box.append(team);
    box.append(el('small', 'fsw-cl-credit', t("Inspiré d'OpenMausBot (open source, Apache 2.0)", 'Inspired by OpenMausBot (open source, Apache 2.0)')));
    return box;
  }

  function buildHero(bot) {
    const hero = el('div', 'fsw-cl-hero');
    hero.append(avatar(bot, 'fsw-cl-avatar-lg'));
    hero.append(el('b', '', bot.name), el('small', '', bot.role));
    hero.append(
      el('p', '', (bot.instructions || t('Pose ta question ou confie-moi une tâche.', 'Ask a question or give me a task.')).slice(0, 400)),
    );
    const suggests = el('div', 'fsw-cl-suggests');
    for (const text of [
      t('Présente-toi en une phrase', 'Introduce yourself in one sentence'),
      t('Que peux-tu faire ?', 'What can you do?'),
      t('Aide-moi sur ce projet', 'Help me with this project'),
    ]) {
      suggests.append(button('fsw-cl-suggest', text, () => sendMessage(bot, text)));
    }
    hero.append(suggests);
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

  function buildAsk(bot, ask) {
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
      button('fsw-cl-deny', t('Refuser', 'Deny'), () => resolveAsk(bot.id, false)),
      button('fsw-cl-allow', t('Autoriser', 'Allow'), () => resolveAsk(bot.id, true)),
    );
    box.append(actions);
    return box;
  }

  function buildThread(bot) {
    const thread = el('div', 'fsw-cl-thread');
    let bubble = null;
    const messages = messagesOf(bot.id);
    if (!messages.length) {
      thread.append(buildHero(bot));
      return { thread, bubble };
    }
    for (const message of messages) {
      if (!message || typeof message !== 'object') continue;
      if (message.role === 'user') {
        const row = el('div', 'fsw-cl-msg fsw-cl-msg-user');
        row.append(el('div', 'fsw-cl-bubble', message.text || ''), el('small', 'fsw-cl-time', clock(message.at)));
        thread.append(row);
      } else if (message.role === 'assistant') {
        const row = el('div', 'fsw-cl-msg fsw-cl-msg-bot');
        row.append(avatar(bot, 'fsw-cl-avatar-sm'));
        const body = el('div', 'fsw-cl-bubble fsw-cl-md');
        renderMarkdownInto(body, message.text || '');
        row.append(body);
        thread.append(row);
      } else if (message.role === 'tool') {
        thread.append(buildTool(message));
      }
    }
    const ask = state.asks.get(bot.id);
    if (ask) thread.append(buildAsk(bot, ask));
    const error = state.errors.get(bot.id);
    if (error) thread.append(el('div', 'fsw-cl-error', error));
    if (state.running.has(bot.id)) {
      const row = el('div', 'fsw-cl-msg fsw-cl-msg-bot');
      row.append(avatar(bot, 'fsw-cl-avatar-sm'));
      bubble = el('div', 'fsw-cl-bubble fsw-cl-md');
      const streaming = state.streaming.get(bot.id);
      if (streaming && streaming.text) renderMarkdownInto(bubble, streaming.text);
      else bubble.append(el('i', 'fsw-cl-spin'));
      row.append(bubble);
      thread.append(row);
    }
    return { thread, bubble };
  }

  function buildHead(bot) {
    const head = el('header', 'fsw-cl-head');
    head.append(avatar(bot));
    const info = el('div', 'fsw-cl-head-info');
    info.append(el('b', '', bot.name), el('small', '', `${bot.role} · FranceStudent IA`));
    head.append(info);
    const actions = el('div', 'fsw-cl-head-actions');
    if (state.running.has(bot.id)) {
      const stop = button('fsw-cl-stop', '', () => stopBot(bot.id), { title: t('Arrêter', 'Stop') });
      stop.append(icon('stop'), el('span', '', 'Stop'));
      actions.append(stop);
    }
    const clear = iconButton('fsw-cl-act', 'undo', t('Nouvelle conversation', 'New conversation'), () => {
      state.confirm = { kind: 'clear', botId: bot.id };
      renderModal();
    });
    clear.dataset.act = 'clear';
    const edit = iconButton('fsw-cl-act', 'edit', t('Modifier le coloc', 'Edit Coloc'), () => openEditModal(bot));
    edit.dataset.act = 'edit';
    const remove = iconButton('fsw-cl-act', 'trash', t('Supprimer le coloc', 'Delete Coloc'), () => {
      state.confirm = { kind: 'delete', botId: bot.id };
      renderModal();
    });
    remove.dataset.act = 'delete';
    actions.append(clear, edit, remove);
    head.append(actions);
    return head;
  }

  function autoResize() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(160, Math.max(34, inputEl.scrollHeight || 34))}px`;
  }

  function syncComposer() {
    if (!inputEl || !sendBtn) return;
    const running = Boolean(state.selected && state.running.has(state.selected));
    sendBtn.disabled = !inputEl.value.trim() || running;
    if (stopInline) stopInline.hidden = !running;
  }

  function submitComposer() {
    const bot = selectedBot();
    if (!bot || !inputEl) return;
    if (state.running.has(bot.id)) return;
    const text = inputEl.value;
    if (!text.trim()) return;
    inputEl.value = '';
    autoResize();
    syncComposer();
    sendMessage(bot, text);
  }

  function buildComposer(bot, draftValue) {
    const foot = el('footer', 'fsw-cl-compose');
    const box = el('div', 'fsw-cl-compose-box');
    const area = el('textarea', 'fsw-cl-input');
    area.rows = 1;
    area.value = draftValue || '';
    area.placeholder = t(`Écris à ${bot.name}…`, `Write to ${bot.name}…`);
    inputEl = area;
    area.addEventListener('input', () => {
      autoResize();
      syncComposer();
    });
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        submitComposer();
      }
    });
    const send = button('fsw-cl-send', '', () => submitComposer(), { title: t('Envoyer', 'Send') });
    send.append(icon('send'));
    const stop = button('fsw-cl-stop-inline', '', () => stopBot(bot.id), { title: t('Arrêter', 'Stop') });
    stop.append(icon('stop'));
    stop.hidden = !state.running.has(bot.id);
    sendBtn = send;
    stopInline = stop;
    box.append(area, send, stop);
    foot.append(
      box,
      el('small', 'fsw-cl-hint', t('Entrée pour envoyer · Maj+Entrée pour une nouvelle ligne', 'Enter to send · Shift+Enter for a new line')),
    );
    return foot;
  }

  function renderMain(forceScroll = false) {
    if (!mainEl) return;
    const bot = selectedBot();
    const oldThread = threadEl;
    const stick = !oldThread || oldThread.scrollHeight - oldThread.scrollTop - oldThread.clientHeight < 90;
    const prevValue = inputEl && mainEl.contains(inputEl) ? inputEl.value : '';
    const hadFocus = Boolean(inputEl && document.activeElement === inputEl);
    const sameBot = composerBotId === (bot ? bot.id : '');
    const draftValue = sameBot ? prevValue : '';
    composerBotId = bot ? bot.id : '';
    threadEl = null;
    inputEl = null;
    sendBtn = null;
    stopInline = null;
    streamBubble = null;
    mainEl.replaceChildren();
    if (!bot) {
      mainEl.append(buildEmpty());
      return;
    }
    mainEl.append(buildHead(bot));
    const built = buildThread(bot);
    threadEl = built.thread;
    streamBubble = built.bubble;
    mainEl.append(threadEl);
    mainEl.append(buildComposer(bot, draftValue));
    autoResize();
    if (forceScroll || stick) threadEl.scrollTop = threadEl.scrollHeight;
    if (state.focusComposer) {
      state.focusComposer = false;
      focusComposer();
    } else if (hadFocus && sameBot) {
      focusComposer();
    }
    syncComposer();
  }

  function renderAll(forceScroll = false) {
    if (!root) return;
    renderSide();
    renderMain(forceScroll);
  }

  function renderMainIfSelected(botId, forceScroll = false) {
    if (!state.open || !root) return;
    renderSide();
    if (state.selected === botId) renderMain(forceScroll);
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

  function scheduleStreamRender(botId) {
    if (!state.open || botId !== state.selected) return;
    if (streamTimers.has(botId)) return;
    streamTimers.set(
      botId,
      setTimeout(() => {
        streamTimers.delete(botId);
        if (!state.open || botId !== state.selected) return;
        const current = state.streaming.get(botId);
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

  // --- Modale (création, édition, confirmations) ------------------------------------------------

  function closeModal() {
    state.modal = null;
    state.confirm = null;
    renderModal();
  }

  function openCreateModal() {
    const base = C.PRESETS.find((p) => p.id === 'assistant') || C.PRESETS[0];
    state.confirm = null;
    state.modal = {
      mode: 'create',
      presetId: base.id,
      draft: {
        name: C.randomName(state.bots),
        role: base.role,
        emoji: base.emoji,
        tone: base.tone,
        instructions: base.instructions,
        tools: { edit: Boolean(base.tools?.edit), run: Boolean(base.tools?.run) },
      },
    };
    renderModal();
  }

  function openEditModal(bot) {
    state.confirm = null;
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
      },
    };
    renderModal();
  }

  function applyPreset(presetId) {
    const modal = state.modal;
    if (!modal || modal.mode !== 'create') return;
    const preset = C.PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    modal.presetId = preset.id;
    modal.draft.role = preset.role;
    modal.draft.emoji = preset.emoji;
    modal.draft.tone = preset.tone;
    modal.draft.instructions = preset.instructions;
    modal.draft.tools = { edit: Boolean(preset.tools?.edit), run: Boolean(preset.tools?.run) };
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
        Object.assign(bot, C.normalizeProfile({ ...draft, name }));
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
    state.chats[profile.id] = [];
    state.selected = profile.id;
    state.unread.delete(profile.id);
    state.errors.delete(profile.id);
    saveList();
    saveChats();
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

  function buildForm(dialog, modal) {
    FR = !readLang().startsWith('en');
    const draft = modal.draft;
    const head = el('div', 'fsw-cl-dialog-head');
    head.append(el('b', '', modal.mode === 'edit' ? t('Modifier le coloc', 'Edit Coloc') : t('Nouveau coloc', 'New Coloc')));
    head.append(iconButton('fsw-cl-x', 'close', t('Fermer', 'Close'), () => closeModal()));
    dialog.append(head);

    if (modal.mode === 'create') {
      const row = el('div', 'fsw-cl-preset-row');
      for (const preset of C.PRESETS) {
        const chip = button('fsw-cl-preset-chip', `${preset.emoji} ${preset.label}`, () => applyPreset(preset.id));
        chip.dataset.preset = preset.id;
        chip.dataset.on = String(modal.presetId === preset.id);
        row.append(chip);
      }
      dialog.append(row);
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

    const instructions = el('textarea', 'fsw-cl-f-instructions');
    instructions.value = draft.instructions || '';
    instructions.placeholder = t('Sa personnalité, sa façon de travailler…', 'Its personality, how it works…');
    instructions.addEventListener('input', () => {
      draft.instructions = instructions.value;
    });
    dialog.append(field(t('Instructions', 'Instructions'), instructions));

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
      field(t('Outils', 'Tools'), toggles, t('Lire les fichiers est toujours permis.', 'Reading files is always allowed.')),
    );

    const foot = el('div', 'fsw-cl-dialog-foot');
    foot.append(
      button('fsw-cl-btn', t('Annuler', 'Cancel'), () => closeModal()),
      button('fsw-cl-btn fsw-cl-btn-primary', modal.mode === 'edit' ? t('Enregistrer', 'Save') : t('Créer le coloc', 'Create Coloc'), () => saveForm()),
    );
    dialog.append(foot);
  }

  function buildConfirm(dialog, confirm) {
    FR = !readLang().startsWith('en');
    const bot = state.bots.find((b) => b.id === confirm.botId);
    if (!bot) {
      closeModal();
      return;
    }
    const isDelete = confirm.kind === 'delete';
    const head = el('div', 'fsw-cl-dialog-head');
    head.append(el('b', '', isDelete ? t('Supprimer le coloc ?', 'Delete the Coloc?') : t('Effacer la conversation ?', 'Clear the conversation?')));
    head.append(iconButton('fsw-cl-x', 'close', t('Fermer', 'Close'), () => closeModal()));
    dialog.append(head);
    dialog.append(
      el(
        'div',
        'fsw-cl-confirm',
        isDelete
          ? t(
              `Supprimer ${bot.name} ? Son profil et sa conversation seront effacés de ce PC.`,
              `Delete ${bot.name}? Its profile and conversation will be removed from this PC.`,
            )
          : t(`Effacer toute la conversation avec ${bot.name} ?`, `Clear the whole conversation with ${bot.name}?`),
      ),
    );
    const foot = el('div', 'fsw-cl-dialog-foot');
    foot.append(
      button('fsw-cl-btn', t('Annuler', 'Cancel'), () => closeModal()),
      button('fsw-cl-btn fsw-cl-btn-primary', t('Confirmer', 'Confirm'), () => {
        if (isDelete) deleteBot(bot.id);
        else clearConversation(bot.id);
      }),
    );
    dialog.append(foot);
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
    if (confirm) buildConfirm(dialog, confirm);
    else buildForm(dialog, modal);
    modalEl.append(dialog);
  }

  // --- Actions sur les colocs -------------------------------------------------------------------

  function selectBot(id) {
    if (!state.bots.some((b) => b.id === id)) return;
    if (state.selected !== id) {
      state.selected = id;
      state.errors.delete(id);
      state.focusComposer = true;
    }
    state.unread.delete(id);
    saveSelected();
    renderAll();
  }

  function addFromPreset(preset) {
    if (state.bots.length >= C.MAX_BOTS) {
      toast(t(`Limite de ${C.MAX_BOTS} colocs atteinte.`, `Limit of ${C.MAX_BOTS} Colocs reached.`));
      return null;
    }
    const profile = C.createProfile(
      {
        role: preset.role,
        emoji: preset.emoji,
        tone: preset.tone,
        instructions: preset.instructions,
        tools: { edit: Boolean(preset.tools?.edit), run: Boolean(preset.tools?.run) },
      },
      state.bots,
    );
    state.bots.push(profile);
    state.chats[profile.id] = [];
    saveList();
    saveChats();
    return profile;
  }

  function createFromPreset(presetId) {
    const preset = C.PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const profile = addFromPreset(preset);
    if (!profile) return;
    state.selected = profile.id;
    state.unread.delete(profile.id);
    state.errors.delete(profile.id);
    saveSelected();
    state.focusComposer = true;
    renderAll();
    toast(t(`${profile.name} a rejoint tes colocs`, `${profile.name} joined your Colocs`));
  }

  function createTeam() {
    const added = [];
    for (const id of TEAM_PRESETS) {
      if (state.bots.length >= C.MAX_BOTS) break;
      const preset = C.PRESETS.find((p) => p.id === id);
      if (!preset) continue;
      const profile = addFromPreset(preset);
      if (profile) added.push(profile);
    }
    if (!added.length) return;
    state.selected = added[0].id;
    state.unread.delete(added[0].id);
    saveSelected();
    state.focusComposer = true;
    renderAll();
    toast(t(`Équipe prête : ${added.map((p) => p.name).join(', ')}`, `Team ready: ${added.map((p) => p.name).join(', ')}`));
  }

  function stopBot(botId) {
    const run = state.running.get(botId);
    const ask = state.asks.get(botId);
    if (ask) {
      state.asks.delete(botId);
      try {
        ask.resolve(false);
      } catch {
        // Déjà résolue.
      }
    }
    if (run) {
      run.stopRequested = true;
      try {
        run.controller.abort();
      } catch {
        // Déjà arrêté.
      }
    }
    if (state.open) renderAll();
  }

  function clearConversation(botId) {
    stopBot(botId);
    state.cleared.set(botId, (state.cleared.get(botId) || 0) + 1);
    state.chats[botId] = [];
    state.errors.delete(botId);
    state.streaming.delete(botId);
    saveChats();
    closeModal();
    renderAll();
    state.focusComposer = true;
    focusComposer();
    toast(t('Conversation effacée', 'Conversation cleared'));
  }

  function deleteBot(botId) {
    stopBot(botId);
    state.cleared.set(botId, (state.cleared.get(botId) || 0) + 1);
    const index = state.bots.findIndex((b) => b.id === botId);
    if (index < 0) return;
    const [removed] = state.bots.splice(index, 1);
    delete state.chats[botId];
    state.running.delete(botId);
    state.asks.delete(botId);
    state.streaming.delete(botId);
    state.errors.delete(botId);
    state.unread.delete(botId);
    if (state.selected === botId) {
      const next = state.bots[index] || state.bots[index - 1] || state.bots[0] || null;
      state.selected = next ? next.id : '';
    }
    saveList();
    saveChats();
    saveSelected();
    closeModal();
    state.focusComposer = true;
    renderAll();
    if (removed) toast(t(`${removed.name} supprimé`, `${removed.name} deleted`));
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
    const content =
      typeof message?.content === 'string' && message.content.trim() ? message.content : text;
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

  function sendMessage(bot, rawText) {
    const text = String(rawText ?? '').trim();
    if (!text || state.running.has(bot.id)) return;
    const messages = messagesOf(bot.id);
    const history = C.historyText(messages);
    messages.push({ id: newId(), role: 'user', text, at: Date.now() });
    state.unread.delete(bot.id);
    state.errors.delete(bot.id);
    saveChats();
    const run = { controller: new AbortController(), stopRequested: false };
    state.running.set(bot.id, run);
    state.streaming.delete(bot.id);
    if (state.selected !== bot.id) {
      state.selected = bot.id;
      saveSelected();
    }
    renderAll(true);
    void runTurn(bot, run, text, history);
  }

  async function runTurn(bot, run, userText, history) {
    const botId = bot.id;
    const epoch = state.cleared.get(botId) || 0;
    const alive = () =>
      !run.stopRequested && (state.cleared.get(botId) || 0) === epoch && state.bots.some((b) => b.id === botId);
    const chatId = crypto.randomUUID();
    const model = modelId();
    const tools = C.allowedTools(bot);
    let completed = false;
    try {
      if (!projectDone) {
        ensureProject();
        await Promise.race([projectPromise.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1000))]);
      }
      const headers = await authHeaders(true);
      let request = {
        url: `${API}/chats/stream`,
        body: {
          agentId: model,
          chatId,
          enableCanvas: false,
          enableWebSearch: false,
          clientTools: tools,
          initialContent: C.buildPrompt(bot, history, userText, projectPath),
          isIncognito: false,
          isPrivate: true,
        },
      };
      for (let round = 0; round < 12; round++) {
        if (!alive()) break;
        const onDelta = (text) => {
          if (!alive()) return;
          state.streaming.set(botId, { text });
          scheduleStreamRender(botId);
        };
        const res = await fetchApi(request.url, {
          method: 'POST',
          headers,
          body: JSON.stringify(request.body),
          signal: run.controller.signal,
        });
        const { content, toolCalls } = await readStream(res, onDelta);
        if (!alive()) break;
        state.streaming.delete(botId);
        const full = String(content ?? '').trim();
        if (!toolCalls.length) {
          messagesOf(botId).push({
            id: newId(),
            role: 'assistant',
            text: full || t('(aucune réponse)', '(no answer)'),
            at: Date.now(),
          });
          saveChats();
          completed = true;
          break;
        }
        if (full) {
          messagesOf(botId).push({ id: newId(), role: 'assistant', text: full, at: Date.now() });
          saveChats();
          renderMainIfSelected(botId, true);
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
          messagesOf(botId).push(entry);
          renderMainIfSelected(botId, true);
          const outcome = await executeTool(bot, name, args);
          entry.state = outcome.denied ? 'denied' : outcome.isError ? 'failed' : 'done';
          entry.output = clipText(outcome.output ?? '', C.MAX_TOOL_OUTPUT);
          delete entry.args;
          saveChats();
          renderMainIfSelected(botId, true);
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
            clientTools: tools,
            toolResults: results,
          },
        };
      }
      if (!completed && alive() && !state.errors.has(botId)) {
        state.errors.set(botId, t('Arrêté après 12 étapes (limite).', 'Stopped after 12 steps (limit).'));
      }
    } catch (e) {
      if (run.stopRequested || e?.name === 'AbortError') {
        // Arrêt volontaire : rien à signaler.
      } else if (alive()) {
        state.errors.set(botId, String(e?.message ?? e));
      }
    } finally {
      state.streaming.delete(botId);
      const ask = state.asks.get(botId);
      if (ask) {
        state.asks.delete(botId);
        try {
          ask.resolve(false);
        } catch {
          // Déjà résolue.
        }
      }
      state.running.delete(botId);
      const stillThere = (state.cleared.get(botId) || 0) === epoch && state.bots.some((b) => b.id === botId);
      if (stillThere) {
        saveChats();
        if (state.selected !== botId) state.unread.add(botId);
      }
      void cleanupChat(chatId);
      if (state.open) renderAll();
    }
  }

  // --- Montage et visibilité --------------------------------------------------------------------

  // L'effet de verre de l'application (data-lg) ne doit pas s'appliquer au panneau Colocs.
  function stripGlass(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.hasAttribute('data-lg') || node.hasAttribute('data-lg-id') || node.hasAttribute('data-lg-key')) {
      node.removeAttribute('data-lg');
      node.removeAttribute('data-lg-id');
      node.removeAttribute('data-lg-key');
    }
    if (node.style && node.style.backdropFilter && node.style.backdropFilter.includes('url(')) {
      node.style.removeProperty('backdrop-filter');
      node.style.removeProperty('-webkit-backdrop-filter');
      if (!node.getAttribute('style')) node.removeAttribute('style');
    }
  }

  function guardGlass(el) {
    if (!el || el.__fspColocGuard) return;
    el.__fspColocGuard = true;
    stripGlass(el);
    const obs = new MutationObserver((records) => {
      for (const rec of records) {
        if (rec.type === 'attributes') {
          stripGlass(rec.target);
        } else {
          for (const n of rec.addedNodes || []) {
            if (n.nodeType !== 1) continue;
            stripGlass(n);
            for (const c of n.querySelectorAll('[data-lg],[data-lg-id],[data-lg-key], [style*="backdrop-filter"]')) stripGlass(c);
          }
        }
      }
    });
    obs.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-lg', 'data-lg-id', 'data-lg-key', 'style'] });
  }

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
    brand.append(el('b', '', 'Colocs'), el('small', '', t('Tes agents IA', 'Your AI agents')));
    const newBtn = button('fsw-cl-new', '', () => openCreateModal(), { title: t('Nouveau coloc', 'New Coloc') });
    newBtn.append(icon('plus'), el('span', '', t('Nouveau', 'New')));
    head.append(logo, brand, newBtn);
    const search = el('div', 'fsw-cl-search');
    search.append(icon('search', 'fsw-cl-search-ico'));
    searchInput = el('input', 'fsw-cl-search-input');
    searchInput.type = 'text';
    searchInput.placeholder = t('Rechercher un coloc', 'Search a Coloc');
    searchInput.value = state.filter;
    searchInput.addEventListener('input', () => {
      state.filter = searchInput.value;
      renderSide();
    });
    search.append(searchInput);
    sideList = el('div', 'fsw-cl-list');
    sideList.setAttribute('role', 'listbox');
    sideFoot = el('div', 'fsw-cl-side-foot');
    side.append(head, search, sideList, sideFoot);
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
    guardGlass(root);
    guardGlass(modalEl);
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
    state.open = false;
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
    if (e.key === 'Escape' && (state.modal || state.confirm)) {
      e.preventDefault();
      closeModal();
    }
  });

  window.fsWorkColocs = { open, close, toggle, isOpen };
})();
