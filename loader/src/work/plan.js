// Onglet Planifier : tâches planifiées exécutées par Colocs, séparées des
// conversations des bots. Chaque tâche envoie une consigne à Colocs à une heure choisie
// (une fois, chaque jour, chaque semaine ou chaque mois). Le planificateur tourne tant que
// l'application est ouverte. S'appuie sur la logique pure de plan-core.js (window.fsPlanCore)
// et appelle l'API FranceStudent IA directement. Aucun HTML dynamique : createElement/textContent.
(() => {
  if (window.top !== window || window.__fspPlan) return;
  window.__fspPlan = true;
  const C = window.fsPlanCore;
  if (!C) return;

  const KEYS = {
    tasks: 'fsp-plan:tasks',
    pinned: 'fsp-plan:pinned',
    status: 'fsp-plan:status',
    sort: 'fsp-plan:sort',
    legacyPlans: 'fsp-plan:plans',
    legacySelected: 'fsp-plan:selected',
  };
  const API = 'https://api.francestudent.org';
  const DEFAULT_MODEL = -1002;
  const TICK_MS = 15000;
  const RUN_PREVIEW = 600;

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
  const refreshLang = () => {
    FR = !readLang().startsWith('en');
  };
  const t = (fr, en) => (FR ? fr : en);

  const pad2 = (n) => String(n).padStart(2, '0');
  const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  };
  const isDateKey = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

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
    if (options.disabled) node.disabled = true;
    if (options.dataset) {
      for (const [key, value] of Object.entries(options.dataset)) node.dataset[key] = String(value);
    }
    if (action) node.addEventListener('click', action);
    return node;
  }

  // Tracés de Lucide 1.97.0 (https://lucide.dev, licence ISC : vendor/lucide/LICENSE).
  const ICONS = {
    clock: 'M2 12a10 10 0 1 0 20 0a10 10 0 1 0 -20 0zM12 6v6l4 2',
    plus: 'M5 12h14M12 5v14',
    edit: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4',
    trash: 'M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
    check: 'M20 6 9 17l-5-5',
    close: 'M18 6 6 18M6 6l12 12',
    play: 'M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z',
    pause: 'M15 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1zM6 3h3a1 1 0 0 1 1 1v16a1 1 0 0 1 -1 1h-3a1 1 0 0 1 -1 -1v-16a1 1 0 0 1 1 -1z',
    arrowLeft: 'M12 19l-7-7 7-7M19 12H5',
    arrowRight: 'M5 12h14M12 5l7 7-7 7',
    calendar: 'M8 2v3M16 2v3M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2zM3 9h18',
    bolt: 'M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z',
    refresh: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8M21 3v5h-5M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16M8 16H3v5',
    stop: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z',
    duplicate: 'M15 12L15 18M12 15L18 15M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2zM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
    download: 'M12 15V3M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5',
    upload: 'M12 3v12M17 8l-5-5-5 5M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4',
    pin: 'M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z',
    copy: 'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2zM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
    search: 'M21 21l-4.34-4.34M3 11a8 8 0 1 0 16 0a8 8 0 1 0 -16 0z',
    briefcase: 'M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-16a2 2 0 0 1 -2 -2v-10a2 2 0 0 1 2 -2z',
    book: 'M12 5v16M20.001 19A2 2 0 0 0 22 17V5a2 2 0 0 0-1.999-2L16 3.002A5 5 0 0 0 12 5a5 5 0 0 0-4-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 1.999 2H8a5 5 0 0 1 4 2 5 5 0 0 1 4-2z',
    heart: 'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5',
  };
  const CATEGORY_ICONS = { veille: 'search', quotidien: 'calendar', etudes: 'book', travail: 'briefcase', perso: 'heart' };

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
    path.setAttribute('d', ICONS[name] || ICONS.calendar);
    svg.append(path);
    return svg;
  }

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
        // Stockage plein ou absent : les tâches continuent sans être gardées.
      }
    },
  };

  // --- État -------------------------------------------------------------------------------------

  const state = {
    open: false,
    loaded: false,
    tasks: [],
    selected: '',
    modal: null,
    confirm: null,
    category: 'all',
    expandedRuns: new Set(),
    query: '',
    status: 'all',
    sort: 'next',
    pinned: [],
    dayFilter: '',
  };
  const running = new Set();
  const controllers = new Map();
  const stopRequested = new Set();

  let root = null;
  let sideEl = null;
  let mainEl = null;
  let modalEl = null;
  let toastsEl = null;
  let lastMainKey = '';

  function saveTasks() {
    store.set(KEYS.tasks, state.tasks);
  }

  function replaceTask(task) {
    if (!task || !task.id) return;
    const index = state.tasks.findIndex((item) => item.id === task.id);
    if (index >= 0) state.tasks[index] = task;
    else state.tasks.unshift(task);
    saveTasks();
  }

  function loadState() {
    const now = new Date();
    state.tasks = C.syncTasks(C.normalizeTasks(store.get(KEYS.tasks, []), now), now);
    const pinned = store.get(KEYS.pinned, []);
    state.pinned = (Array.isArray(pinned) ? pinned : []).filter(
      (id) => typeof id === 'string' && state.tasks.some((task) => task.id === id),
    );
    const status = store.get(KEYS.status, 'all');
    state.status = C.TASK_STATUSES.includes(status) ? status : 'all';
    const sort = store.get(KEYS.sort, 'next');
    state.sort = C.TASK_SORTS.includes(sort) ? sort : 'next';
    saveTasks();
    try {
      localStorage.removeItem(KEYS.legacyPlans);
      localStorage.removeItem(KEYS.legacySelected);
    } catch {
      // Anciennes clés déjà absentes.
    }
    if (state.selected && !state.tasks.some((task) => task.id === state.selected)) state.selected = '';
    state.loaded = true;
  }

  // --- Toasts internes --------------------------------------------------------------------------

  function toast(text, kind = 'ok', action = null) {
    if (!toastsEl || !text) return;
    const type = kind === 'error' ? 'error' : kind === 'info' ? 'info' : 'ok';
    const node = el('div', 'fsw-pl-toast', text);
    node.dataset.kind = type;
    node.setAttribute('role', type === 'error' ? 'alert' : 'status');
    if (typeof action === 'function') {
      node.classList.add('is-clickable');
      node.setAttribute('role', 'button');
      node.tabIndex = 0;
      node.title = t('Ouvrir la tâche', 'Open the task');
      const run = () => {
        try {
          node.remove();
        } catch {
          // Déjà retiré.
        }
        action();
      };
      node.addEventListener('click', run);
      node.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          run();
        }
      });
    }
    toastsEl.append(node);
    while (toastsEl.children.length > 4) toastsEl.firstElementChild.remove();
    setTimeout(() => node.remove(), typeof action === 'function' ? 5200 : 3200);
  }

  // --- Tri et états -----------------------------------------------------------------------------

  const isDoneOnce = (task) => Boolean(task && task.frequency === 'once' && !task.enabled && !task.nextAt);

  // Tâches affichées dans la barre latérale : tri, puis épinglées en tête.
  function sortedTasks() {
    const list = C.sortTasks(state.tasks, state.sort, running);
    if (!state.pinned.length) return list;
    const pinned = [];
    const rest = [];
    for (const task of list) (state.pinned.includes(task.id) ? pinned : rest).push(task);
    return pinned.concat(rest);
  }

  // Tâches visibles après recherche, filtre de statut et filtre de jour.
  function visibleTasks() {
    let list = sortedTasks();
    list = C.searchTasks(list, state.query);
    list = C.filterByStatus(list, state.status);
    if (state.dayFilter) list = C.filterByDay(list, state.dayFilter);
    return list;
  }

  function togglePin(taskId) {
    if (!state.tasks.some((task) => task.id === taskId)) return;
    const had = state.pinned.includes(taskId);
    state.pinned = had
      ? state.pinned.filter((id) => id !== taskId)
      : [taskId, ...state.pinned.filter((id) => id !== taskId)];
    store.set(KEYS.pinned, state.pinned);
    renderAll();
    toast(had ? t('Tâche désépinglée', 'Task unpinned') : t('Tâche épinglée en haut', 'Task pinned to top'), 'info');
  }

  function taskBadge(task) {
    if (running.has(task.id)) return { kind: 'running', label: t('En cours…', 'Running…') };
    if (!task.enabled) {
      if (isDoneOnce(task)) return { kind: 'done', label: t('Terminée', 'Done') };
      return { kind: 'paused', label: t('En pause', 'Paused') };
    }
    return { kind: 'on', label: t('Planifiée', 'Scheduled') };
  }

  // --- Appel direct à Colocs, séparé des bots ---------------------------------------------------

  function appModelId() {
    try {
      const value = Number(localStorage.getItem('fs.agentId'));
      const core = window.fsColocsCore;
      if (core && typeof core.modelById === 'function') {
        return core.modelById(value) ? value : DEFAULT_MODEL;
      }
      if (Number.isInteger(value) && value < 0) return value;
    } catch {
      // Stockage indisponible : modèle par défaut.
    }
    return DEFAULT_MODEL;
  }

  // Liste de secours des modèles FranceStudent IA (si colocs-core n'est pas chargé).
  const FALLBACK_MODELS = [
    {
      id: 'openai',
      label: 'OpenAI',
      models: [
        { id: -1002, label: 'GPT 6 Luna' },
        { id: -1001, label: 'GPT 6 Sol' },
        { id: -1003, label: 'GPT 6.1 Sol' },
        { id: -1004, label: 'GPT-6 Astra' },
        { id: -1005, label: 'GPT-6.1 Terra' },
        { id: -1006, label: 'GPT-6.2 Astra' },
        { id: -1007, label: 'GPT-6.2 Sol' },
        { id: -1008, label: 'GPT-6.3 Astra' },
      ],
    },
    {
      id: 'anthropic',
      label: 'Anthropic',
      models: [
        { id: -2002, label: 'Claude Haiku 5.5' },
        { id: -2001, label: 'Claude Opus 5.5' },
        { id: -2004, label: 'Claude Opus 5.6' },
        { id: -2003, label: 'Claude Sonnet 5.5' },
        { id: -2005, label: 'Claude Sonnet 5.6' },
      ],
    },
    {
      id: 'autres',
      label: 'Autres',
      models: [{ id: -4003, label: 'Ministral 3 14B' }],
    },
  ];

  function modelGroups() {
    const core = window.fsColocsCore;
    if (core && typeof core.modelGroups === 'function') {
      try {
        const groups = core.modelGroups();
        if (Array.isArray(groups) && groups.length) {
          return groups
            .map((group) => ({
              label: String(group?.label || group?.id || ''),
              models: (Array.isArray(group?.models) ? group.models : [])
                .filter((m) => m && Number.isFinite(Number(m.id)))
                .map((m) => ({ id: Number(m.id), label: String(m.label || `Modèle ${m.id}`) })),
            }))
            .filter((group) => group.models.length);
        }
      } catch {
        // Repli sur la liste locale.
      }
    }
    return FALLBACK_MODELS;
  }

  function rawModelLabel(id) {
    const n = Number(id);
    const core = window.fsColocsCore;
    if (core && typeof core.modelLabel === 'function') {
      try {
        const label = core.modelLabel(n);
        if (label) return String(label);
      } catch {
        // Repli sur la liste locale.
      }
    }
    for (const group of FALLBACK_MODELS) {
      const found = group.models.find((m) => m.id === n);
      if (found) return found.label;
    }
    return `Modèle ${n}`;
  }

  function modelOptionLabel(id) {
    if (!Number(id)) return t("Modèle de l'application", 'App model');
    return rawModelLabel(id);
  }

  function modelDisplay(task) {
    const id = Number(task?.model);
    if (!id) return `${t("Modèle de l'application", 'App model')} (${rawModelLabel(appModelId())})`;
    return rawModelLabel(id);
  }

  function taskModelId(task) {
    const n = Number(task?.model);
    if (Number.isInteger(n) && n < 0) {
      const core = window.fsColocsCore;
      if (!core || typeof core.modelById !== 'function' || core.modelById(n)) return n;
    }
    return appModelId();
  }

  async function runAiTask(task, outerSignal = null) {
    const session = await window.__TAURI_INTERNALS__?.invoke?.('desktop_session');
    if (!session?.accessToken) {
      throw new Error(t('Session expirée : reconnecte-toi.', 'Session expired: sign in again.'));
    }
    const headers = {
      authorization: `Bearer ${session.accessToken}`,
      'content-type': 'application/json',
      accept: 'text/event-stream',
      'francestudent-client-platform': 'web_fs_ai',
    };
    try {
      const device = localStorage.getItem('francestudent-device-id');
      if (device) headers['francestudent-device-id'] = device;
    } catch {
      // En-tête facultatif.
    }
    const chatId = crypto.randomUUID();
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 180000);
    const stopFromOutside = () => controller.abort();
    if (outerSignal) {
      if (outerSignal.aborted) controller.abort();
      else outerSignal.addEventListener('abort', stopFromOutside, { once: true });
    }
    const prompt =
      "You are Colocs, the user's AI assistant in FS Plus. " +
      'Scheduled task requested by the user, running automatically in the background. ' +
      "Reply in the user's language with the finished result, ready to read. " +
      'Do not ask the user questions; if information is missing, make reasonable assumptions and state them briefly.\n\n' +
      `Task:\n${task.prompt}`;
    try {
      const res = await window.fetch(`${API}/chats/stream`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          agentId: taskModelId(task),
          chatId,
          enableCanvas: false,
          enableWebSearch: false,
          initialContent: prompt,
          isIncognito: false,
          isPrivate: true,
        }),
        signal: controller.signal,
      });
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
      let finalContent = '';
      let failure = '';
      const handle = (block) => {
        let data = '';
        for (const line of block.split('\n')) {
          const trimmed = line.trim();
          if (trimmed.startsWith('data:')) data += trimmed.slice(5).trim();
        }
        if (!data || data === '[DONE]') return;
        let ev;
        try {
          ev = JSON.parse(data);
        } catch {
          return;
        }
        const type = ev?.type || '';
        if (type === 'response.output_text.delta' && typeof ev.delta === 'string') {
          text += ev.delta;
        } else if (type === 'completed' && ev.message) {
          if (typeof ev.message.content === 'string' && ev.message.content.trim()) {
            finalContent = ev.message.content;
          }
        } else if (
          type === 'error' ||
          type === 'failed' ||
          type === 'response.failed' ||
          type === 'response.error'
        ) {
          failure = ev.message || ev.error?.message || 'API error';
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
      const content = String(finalContent || text || '').trim();
      if (!content) throw new Error(t('Réponse vide.', 'Empty answer.'));
      return content;
    } catch (e) {
      if (e?.name === 'AbortError') {
        if (outerSignal?.aborted) throw new Error(t('Tâche arrêtée.', 'Task stopped.'));
        if (timedOut) throw new Error(t('Délai dépassé.', 'Timed out.'));
      }
      throw e;
    } finally {
      clearTimeout(timer);
      outerSignal?.removeEventListener?.('abort', stopFromOutside);
      try {
        await window.fetch(`${API}/chats/${chatId}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${session.accessToken}`, accept: 'application/json' },
        });
      } catch {
        // Nettoyage silencieux du chat serveur.
      }
    }
  }

  // --- Planificateur ----------------------------------------------------------------------------

  async function executeTask(taskInput, { auto } = {}) {
    if (!taskInput || !taskInput.id || running.has(taskInput.id)) return null;
    let task = state.tasks.find((item) => item.id === taskInput.id) || taskInput;
    const controller = new AbortController();
    running.add(task.id);
    controllers.set(task.id, controller);
    if (auto || task.frequency === 'once') {
      task = C.advanceAfterRun(task, new Date());
      replaceTask(task);
    }
    if (state.open) renderAll();
    let run;
    let stopped = false;
    try {
      const text = await runAiTask(task, controller.signal);
      run = { id: C.newId('run'), at: Date.now(), ok: true, text, error: '' };
    } catch (e) {
      stopped = stopRequested.has(task.id) || (controller.signal.aborted && !auto);
      run = {
        id: C.newId('run'),
        at: Date.now(),
        ok: false,
        text: '',
        error: stopped ? t('Tâche arrêtée par toi.', 'Task stopped by you.') : String(e?.message || e || 'Erreur'),
      };
    }
    const current = state.tasks.find((item) => item.id === task.id);
    if (current) replaceTask(C.addRun(current, run));
    controllers.delete(task.id);
    stopRequested.delete(task.id);
    running.delete(task.id);
    if (state.open) {
      renderAll();
      if (stopped) toast(t(`Tâche arrêtée : ${task.name}`, `Task stopped: ${task.name}`), 'info', () => selectTaskById(task.id));
      else if (run.ok) toast(t(`Tâche terminée : ${task.name}`, `Task done: ${task.name}`), 'ok', () => selectTaskById(task.id));
      else toast(t(`Échec de la tâche : ${task.name}`, `Task failed: ${task.name}`), 'error', () => selectTaskById(task.id));
    }
    if (auto) {
      try {
        const body = run.ok
          ? C.clipText(String(run.text || '').replace(/\s+/g, ' ').trim(), 160)
          : C.clipText(String(run.error || '').replace(/\s+/g, ' ').trim(), 160);
        const title = run.ok
          ? task.name
          : t(`Échec : ${task.name}`, `Failed: ${task.name}`);
        const pending = window.__TAURI_INTERNALS__?.invoke?.('desktop_notify', { title, body });
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch {
        // Notification native facultative : un échec ne change rien à la tâche.
      }
    }
    try {
      window.dispatchEvent(new CustomEvent('fsw-plan:run', { detail: { taskId: task.id, ok: run.ok } }));
    } catch {
      // Événement facultatif.
    }
    return run;
  }

  async function tick() {
    const now = new Date();
    const synced = C.syncTasks(state.tasks, now);
    let changed = synced.length !== state.tasks.length;
    if (!changed) {
      for (let i = 0; i < state.tasks.length; i++) {
        if (synced[i].nextAt !== state.tasks[i].nextAt) {
          changed = true;
          break;
        }
      }
    }
    if (changed) {
      state.tasks = synced;
      saveTasks();
      if (state.open) renderAll();
    }
    const due = C.dueTasks(state.tasks, now.getTime());
    for (const task of due) void executeTask(task, { auto: true });
  }

  // --- Rendu : barre latérale -------------------------------------------------------------------

  function renderSide() {
    if (!sideEl) return;
    const active = document.activeElement;
    const keepSearch = Boolean(active && active.classList && active.classList.contains('fsw-pl-search-input'));
    let caret = null;
    if (keepSearch) {
      try {
        caret = [active.selectionStart, active.selectionEnd];
      } catch {
        caret = null;
      }
    }
    sideEl.replaceChildren();

    const head = el('div', 'fsw-pl-side-head');
    const logo = el('span', 'fsw-pl-logo');
    logo.append(icon('clock'));
    const brand = button('fsw-pl-brand', '', () => goHome(), {
      title: t('Voir toutes les tâches', 'View all tasks'),
    });
    brand.setAttribute('aria-label', t('Planifier : toutes les tâches', 'Plan: all tasks'));
    brand.append(el('b', '', 'Planifier'), el('small', '', t('Tâches de Colocs', 'Colocs tasks')));
    const newBtn = button('fsw-pl-new', '', () => openTaskModal(null, null), {
      title: t('Planifier une tâche', 'Schedule a task'),
    });
    newBtn.append(icon('plus'), el('span', '', t('Nouvelle', 'New')));
    head.append(logo, brand, newBtn);
    sideEl.append(head);

    const counts = C.taskStats(state.tasks);
    const bulk = el('div', 'fsw-pl-bulk');
    const pauseAllBtn = button('fsw-pl-bulk-btn', t('Tout mettre en pause', 'Pause all'), () => pauseAll(), {
      title: t('Mettre toutes les tâches en pause', 'Pause all tasks'),
      disabled: counts.active === 0,
    });
    const resumeAllBtn = button('fsw-pl-bulk-btn', t('Tout réactiver', 'Resume all'), () => resumeAll(), {
      title: t('Réactiver toutes les tâches en pause', 'Resume all paused tasks'),
      disabled: counts.paused === 0,
    });
    bulk.append(pauseAllBtn, resumeAllBtn);
    sideEl.append(bulk);

    // Recherche, filtres de statut et tri.
    const tools = el('div', 'fsw-pl-side-tools');
    const search = el('div', 'fsw-pl-search');
    const searchIco = el('span', 'fsw-pl-search-ico');
    searchIco.append(icon('search'));
    const searchInput = el('input', 'fsw-pl-search-input');
    searchInput.type = 'search';
    searchInput.placeholder = t('Rechercher une tâche…', 'Search a task…');
    searchInput.value = state.query;
    searchInput.setAttribute('aria-label', t('Rechercher une tâche', 'Search a task'));
    searchInput.addEventListener('input', () => {
      state.query = searchInput.value;
      renderSide();
    });
    search.append(searchIco, searchInput);
    tools.append(search);

    const filters = el('div', 'fsw-pl-filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', t('Filtrer par statut', 'Filter by status'));
    const statuses = [
      ['all', t('Toutes', 'All')],
      ['active', t('Actives', 'Active')],
      ['paused', t('En pause', 'Paused')],
      ['done', t('Terminées', 'Done')],
    ];
    for (const [id, label] of statuses) {
      const on = state.status === id;
      const chip = button(
        'fsw-pl-filter',
        label,
        () => {
          state.status = id;
          store.set(KEYS.status, id);
          renderAll();
        },
        { dataset: { on: String(on) }, title: t(`Afficher : ${label}`, `Show: ${label}`) },
      );
      chip.setAttribute('aria-pressed', String(on));
      filters.append(chip);
    }
    tools.append(filters);

    const sortWrap = el('label', 'fsw-pl-sort');
    sortWrap.append(el('span', 'fsw-pl-sort-label', t('Tri', 'Sort')));
    const sortSelect = el('select', 'fsw-pl-sort-select');
    for (const [id, label] of [
      ['next', t('Prochaine exécution', 'Next run')],
      ['name', t('Nom', 'Name')],
      ['recent', t('Dernière activité', 'Last run')],
    ]) {
      const opt = el('option', '', label);
      opt.value = id;
      sortSelect.append(opt);
    }
    sortSelect.value = state.sort;
    sortSelect.setAttribute('aria-label', t('Trier les tâches', 'Sort tasks'));
    sortSelect.addEventListener('change', () => {
      state.sort = C.TASK_SORTS.includes(sortSelect.value) ? sortSelect.value : 'next';
      store.set(KEYS.sort, state.sort);
      renderAll();
    });
    sortWrap.append(sortSelect);
    tools.append(sortWrap);
    sideEl.append(tools);

    // Frise des 7 prochains jours : nombre de tâches dues, clic pour filtrer ce jour.
    const week = el('div', 'fsw-pl-week');
    week.setAttribute('role', 'group');
    week.setAttribute('aria-label', t('Tâches des 7 prochains jours', 'Tasks for the next 7 days'));
    for (const day of C.weekOverview(state.tasks, new Date())) {
      const date = C.parseDay(day.key);
      const selectedDay = state.dayFilter === day.key;
      const cell = button(
        'fsw-pl-day',
        '',
        () => {
          state.dayFilter = state.dayFilter === day.key ? '' : day.key;
          renderAll();
        },
        {
          title: t(
            `Tâches du ${C.weekdayLabel(day.weekday, FR)} ${date.getDate()} (${day.count})`,
            `Tasks on ${C.weekdayLabel(day.weekday, FR)} ${date.getDate()} (${day.count})`,
          ),
          dataset: { on: String(selectedDay), today: String(day.today), empty: String(day.count === 0) },
        },
      );
      cell.setAttribute('aria-pressed', String(selectedDay));
      cell.append(
        el('span', 'fsw-pl-day-name', C.weekdayLabel(day.weekday, FR, true).replace(/\./g, '')),
        el('span', 'fsw-pl-day-num', String(date.getDate())),
        el('span', 'fsw-pl-day-count', day.count ? String(day.count) : '·'),
      );
      week.append(cell);
    }
    sideEl.append(week);

    if (state.dayFilter) {
      const date = C.parseDay(state.dayFilter);
      if (date) {
        const banner = el('div', 'fsw-pl-dayfilter');
        banner.append(
          el(
            'span',
            'fsw-pl-dayfilter-text',
            t(
              `Dues le ${C.weekdayLabel(date.getDay(), FR).toLowerCase()} ${date.getDate()}`,
              `Due on ${C.weekdayLabel(date.getDay(), FR, true)} ${date.getDate()}`,
            ),
          ),
        );
        const clear = button(
          'fsw-pl-dayfilter-clear',
          '',
          () => {
            state.dayFilter = '';
            renderAll();
          },
          { title: t('Enlever le filtre de jour', 'Remove day filter') },
        );
        clear.append(icon('close'));
        banner.append(clear);
        sideEl.append(banner);
      }
    }

    const list = el('div', 'fsw-pl-list');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', t('Tâches planifiées', 'Scheduled tasks'));
    const tasks = visibleTasks();
    if (!tasks.length) {
      const filtered = state.tasks.length > 0;
      const empty = el(
        'div',
        'fsw-pl-empty-list',
        filtered
          ? t('Aucune tâche ne correspond.', 'No matching task.')
          : t('Aucune tâche planifiée pour le moment.', 'No scheduled task yet.'),
      );
      if (filtered) {
        const reset = button('fsw-pl-empty-reset', t('Effacer les filtres', 'Clear filters'), () => {
          state.query = '';
          state.status = 'all';
          state.dayFilter = '';
          store.set(KEYS.status, 'all');
          renderAll();
        });
        empty.append(reset);
      }
      list.append(empty);
    }
    for (const task of tasks) {
      const isRunning = running.has(task.id);
      const on = state.selected === task.id;
      const pinned = state.pinned.includes(task.id);
      const select = () => {
        state.selected = task.id;
        state.expandedRuns.clear();
        renderAll();
      };
      const item = el('div', 'fsw-pl-item');
      item.dataset.on = String(on);
      item.dataset.state = isRunning ? 'running' : task.enabled ? 'on' : 'paused';
      item.dataset.pinned = String(pinned);
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(on));
      item.tabIndex = 0;
      item.addEventListener('click', select);
      item.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          select();
        }
      });
      item.append(icon('clock', 'fsw-pl-item-emoji'));

      const main = el('span', 'fsw-pl-item-main');
      const top = el('span', 'fsw-pl-item-top');
      top.append(el('b', 'fsw-pl-item-name', task.name));
      const badge = taskBadge(task);
      if (badge.kind !== 'on') {
        const badgeEl = el('span', 'fsw-pl-item-badge', badge.label);
        badgeEl.dataset.state = badge.kind;
        top.append(badgeEl);
      }
      const meta = el('span', 'fsw-pl-item-meta', C.shortSchedule(task, FR));
      main.append(top, meta);
      item.append(main);

      const pinBtn = button(
        'fsw-pl-pin',
        '',
        (e) => {
          e.stopPropagation();
          togglePin(task.id);
        },
        {
          title: pinned ? t('Désépingler', 'Unpin') : t('Épingler en haut', 'Pin to top'),
          dataset: { on: String(pinned) },
        },
      );
      pinBtn.setAttribute('aria-pressed', String(pinned));
      pinBtn.setAttribute('aria-label', pinned ? t('Désépingler', 'Unpin') : t('Épingler en haut', 'Pin to top'));
      pinBtn.append(icon('pin'));
      pinBtn.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
      });
      item.append(pinBtn);
      list.append(item);
    }
    sideEl.append(list);

    // Export et import de toutes les tâches.
    const transfer = el('div', 'fsw-pl-transfer');
    const exportAll = button('fsw-pl-transfer-btn', '', () => exportAllTasks(), {
      title: t('Exporter toutes les tâches en JSON', 'Export all tasks as JSON'),
      dataset: { action: 'export' },
    });
    exportAll.append(icon('download'), el('span', '', t('Exporter', 'Export')));
    const fileInput = el('input', 'fsw-pl-file');
    fileInput.type = 'file';
    fileInput.accept = 'application/json,.json';
    fileInput.hidden = true;
    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (file) void importTasksFile(file);
    });
    const importAll = button('fsw-pl-transfer-btn', '', () => fileInput.click(), {
      title: t('Importer des tâches depuis un fichier JSON', 'Import tasks from a JSON file'),
      dataset: { action: 'import' },
    });
    importAll.append(icon('upload'), el('span', '', t('Importer', 'Import')));
    transfer.append(exportAll, importAll, fileInput);
    sideEl.append(transfer);

    const stats = C.taskStats(state.tasks);
    const runs = C.runStats(state.tasks);
    const foot = el('div', 'fsw-pl-side-foot');
    const parts = [
      t(`${stats.active} active${stats.active > 1 ? 's' : ''}`, `${stats.active} active`),
      t(`${stats.paused} en pause`, `${stats.paused} paused`),
    ];
    foot.append(el('div', 'fsw-pl-side-counts', parts.join(' · ')));
    foot.append(
      el(
        'div',
        'fsw-pl-side-runs',
        t(
          `${runs.total} exécution${runs.total > 1 ? 's' : ''} · ${runs.ok} réussie${runs.ok > 1 ? 's' : ''} · ${runs.failed} échec${runs.failed > 1 ? 's' : ''}`,
          `${runs.total} run${runs.total > 1 ? 's' : ''} · ${runs.ok} ok · ${runs.failed} failed`,
        ),
      ),
    );
    const note = el(
      'div',
      'fsw-pl-side-note',
      t("Heure du PC · l'app doit être ouverte", 'PC time · the app must be open'),
    );
    sideEl.append(foot, note);

    if (keepSearch) {
      searchInput.focus();
      if (caret) {
        try {
          searchInput.setSelectionRange(caret[0], caret[1]);
        } catch {
          // Champ sans sélection : rien à faire.
        }
      }
    }
  }

  // --- Rendu : accueil et galerie de modèles ----------------------------------------------------

  function renderHome() {
    const wrap = el('div', 'fsw-pl-main-inner fsw-pl-home');

    const hero = el('section', 'fsw-pl-hero');
    const heroMain = el('div', 'fsw-pl-hero-main');
    heroMain.append(
      el('h1', 'fsw-pl-hero-title', t('Planifier', 'Planner')),
      el(
        'p',
        'fsw-pl-hero-text',
        t(
          'Programme des tâches pour Colocs et retrouve leurs résultats dans l’historique.',
          'Schedule tasks for Colocs and find their results in the history.',
        ),
      ),
    );
    const heroActions = el('div', 'fsw-pl-hero-actions');
    const primary = button(
      'fsw-pl-btn is-primary',
      '',
      () => openTaskModal(null, null),
      {},
    );
    primary.append(icon('plus'), el('span', '', t('Planifier une tâche', 'Schedule a task')));
    heroActions.append(primary);
    heroMain.append(heroActions);
    hero.append(heroMain);
    wrap.append(hero);

    const note = el('div', 'fsw-pl-note');
    note.append(icon('bolt'));
    note.append(
      el(
        'span',
        '',
        t(
          "Colocs utilise le modèle choisi pour la tâche (ou celui de l'application par défaut). L'application FranceStudent IA doit être ouverte à l'heure prévue. Une tâche manquée démarre au prochain lancement, puis reprend son rythme.",
          'Colocs uses the model chosen for the task (or the app model by default). The FranceStudent IA app must be open at the scheduled time. A missed task starts at the next launch, then keeps its rhythm.',
        ),
      ),
    );
    wrap.append(note);

    const section = el('section', 'fsw-pl-tpl-section');
    const sectionHead = el('div', 'fsw-pl-tpl-head');
    sectionHead.append(el('h2', 'fsw-pl-tpl-title', t('Idées prêtes à planifier', 'Ready-made ideas to schedule')));
    const cats = el('div', 'fsw-pl-cats');
    cats.setAttribute('role', 'tablist');
    for (const cat of C.CATEGORIES) {
      const chip = button(
        'fsw-pl-cat',
        FR ? cat.label : cat.en || cat.label,
        () => {
          state.category = cat.id;
          renderMain();
        },
        { dataset: { on: String(state.category === cat.id) } },
      );
      chip.setAttribute('role', 'tab');
      chip.setAttribute('aria-selected', String(state.category === cat.id));
      cats.append(chip);
    }
    sectionHead.append(cats);
    section.append(sectionHead);

    const grid = el('div', 'fsw-pl-tpl-grid');
    const templates = C.templatesIn(state.category);
    for (const tpl of templates) {
      const draft = C.templateDraft(tpl.id, new Date());
      const card = el('div', 'fsw-pl-tpl');
      card.setAttribute('role', 'button');
      card.tabIndex = 0;
      const openDraft = () => openTaskModal(null, C.templateDraft(tpl.id, new Date()));
      card.addEventListener('click', openDraft);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openDraft();
        }
      });
      const copy = el('span', 'fsw-pl-tpl-copy');
      copy.append(el('b', 'fsw-pl-tpl-name', tpl.label));
      copy.append(el('span', 'fsw-pl-tpl-hint', tpl.hint || ''));
      const schedule = draft ? C.scheduleLabel(draft, FR) : '';
      if (schedule) copy.append(el('span', 'fsw-pl-tpl-meta', schedule));
      const quick = button('fsw-pl-tpl-quick', t('+ Activer', '+ Enable'), (e) => {
        e.stopPropagation();
        const ready = C.templateDraft(tpl.id, new Date());
        const created = ready ? C.makeTask(ready, new Date()) : null;
        if (!created) return openDraft();
        state.tasks.unshift(created);
        saveTasks();
        state.selected = created.id;
        state.expandedRuns.clear();
        renderAll();
        toast(t(`Tâche « ${created.name} » activée`, `Task “${created.name}” enabled`), 'ok');
      }, { title: t('Activer tout de suite sans ouvrir le formulaire', 'Enable right away without opening the form') });
      card.append(icon(CATEGORY_ICONS[tpl.category] || 'clock', 'fsw-pl-tpl-icon'), copy, quick);
      grid.append(card);
    }
    if (!templates.length) {
      grid.append(el('div', 'fsw-pl-tpl-empty', t('Aucun modèle dans cette catégorie.', 'No template in this category.')));
    }
    section.append(grid);
    wrap.append(section);

    return wrap;
  }

  // --- Rendu : détail d'une tâche ---------------------------------------------------------------

  // Petit rendu Markdown sûr (titres, gras, code, liens, listes, paragraphes) pour les réponses de Colocs.
  function appendInline(node, text) {
    const src = String(text ?? '');
    let buffer = '';
    const flush = () => {
      if (buffer) {
        node.append(document.createTextNode(buffer));
        buffer = '';
      }
    };
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '`') {
        const end = src.indexOf('`', i + 1);
        if (end > i + 1) {
          flush();
          node.append(el('code', 'fsw-pl-md-code', src.slice(i + 1, end)));
          i = end + 1;
          continue;
        }
      }
      if (ch === '*' && src[i + 1] === '*') {
        const end = src.indexOf('**', i + 2);
        if (end > i + 2) {
          flush();
          const strong = el('strong');
          appendInline(strong, src.slice(i + 2, end));
          node.append(strong);
          i = end + 2;
          continue;
        }
      }
      if (ch === '[') {
        const link = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/.exec(src.slice(i));
        if (link) {
          flush();
          const a = el('a', 'fsw-pl-md-link', link[1]);
          a.href = link[2];
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          node.append(a);
          i += link[0].length;
          continue;
        }
      }
      buffer += ch;
      i++;
    }
    flush();
  }

  function renderRichInto(node, text) {
    node.replaceChildren();
    const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
    const listRe = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/;
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (/^```/.test(line)) {
        const code = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
        if (i < lines.length) i++;
        node.append(el('pre', 'fsw-pl-md-pre', code.join('\n')));
        continue;
      }
      if (!line.trim()) {
        i++;
        continue;
      }
      const heading = /^(#{1,6})\s+(.*)$/.exec(line);
      if (heading) {
        const head = el(heading[1].length <= 2 ? 'h3' : 'h4', 'fsw-pl-md-h');
        appendInline(head, heading[2].trim());
        node.append(head);
        i++;
        continue;
      }
      const item = listRe.exec(line);
      if (item) {
        const ordered = Boolean(item[2]);
        const list = el(ordered ? 'ol' : 'ul', 'fsw-pl-md-list');
        while (i < lines.length) {
          const m = listRe.exec(lines[i]);
          if (!m || Boolean(m[2]) !== ordered) break;
          const li = el('li');
          appendInline(li, m[3]);
          list.append(li);
          i++;
        }
        node.append(list);
        continue;
      }
      const parts = [line.trim()];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^```/.test(lines[i]) &&
        !/^#{1,6}\s+/.test(lines[i]) &&
        !listRe.test(lines[i])
      ) {
        parts.push(lines[i].trim());
        i++;
      }
      const p = el('p', 'fsw-pl-md-p');
      appendInline(p, parts.join('\n'));
      node.append(p);
    }
  }

  function buildRun(run) {
    const expanded = state.expandedRuns.has(run.id);
    const card = el('article', 'fsw-pl-run');
    card.dataset.ok = String(Boolean(run.ok));

    const head = el('div', 'fsw-pl-run-head');
    const statusIco = el('span', 'fsw-pl-run-ico');
    statusIco.dataset.ok = String(Boolean(run.ok));
    statusIco.append(icon(run.ok ? 'check' : 'close'));
    head.append(statusIco);

    const info = el('div', 'fsw-pl-run-info');
    info.append(el('span', 'fsw-pl-run-time', C.runTimeLabel(run.at, FR)));
    head.append(info);

    const badge = el('span', 'fsw-pl-run-badge', run.ok ? t('Terminé', 'Done') : t('Échec', 'Failed'));
    badge.dataset.kind = run.ok ? 'ok' : 'error';
    head.append(badge);
    const copyBtn = button('fsw-pl-run-copy', '', () => void copyRun(run), {
      title: t('Copier le résultat', 'Copy result'),
    });
    copyBtn.setAttribute('aria-label', t('Copier le résultat', 'Copy result'));
    copyBtn.append(icon('copy'));
    head.append(copyBtn);
    card.append(head);

    if (run.ok) {
      const full = String(run.text || '');
      const isLong = full.length > RUN_PREVIEW;
      const text = el('div', 'fsw-pl-run-text');
      renderRichInto(text, isLong && !expanded ? `${full.slice(0, RUN_PREVIEW).trimEnd()}…` : full);
      card.append(text);
      if (isLong) {
        const more = button(
          'fsw-pl-run-more',
          expanded ? t('Réduire', 'Show less') : t('Afficher tout', 'Show all'),
          () => {
            if (state.expandedRuns.has(run.id)) state.expandedRuns.delete(run.id);
            else state.expandedRuns.add(run.id);
            renderAll();
          },
        );
        card.append(more);
      }
    } else {
      card.append(el('div', 'fsw-pl-run-error', run.error || t('La tâche a échoué.', 'The task failed.')));
    }
    return card;
  }

  function renderTask(task) {
    const isRunning = running.has(task.id);
    const badge = taskBadge(task);
    const wrap = el('div', 'fsw-pl-main-inner fsw-pl-detail');

    const back = button('fsw-pl-back', '', () => goHome(), {});
    back.append(icon('arrowLeft'), el('span', '', t('Toutes les tâches', 'All tasks')));
    wrap.append(back);

    const card = el('article', 'fsw-pl-card');
    const head = el('div', 'fsw-pl-card-head');
    head.append(icon('clock', 'fsw-pl-card-emoji'));
    const titleWrap = el('div', 'fsw-pl-card-title');
    titleWrap.append(el('h2', 'fsw-pl-card-name', task.name));
    titleWrap.append(el('div', 'fsw-pl-card-sched', C.scheduleLabel(task, FR)));
    head.append(titleWrap);
    const badgeEl = el('span', 'fsw-pl-badge', badge.label);
    badgeEl.dataset.state = badge.kind;
    head.append(badgeEl);
    const pinned = state.pinned.includes(task.id);
    const pinBtn = button('fsw-pl-card-pin', '', () => togglePin(task.id), {
      title: pinned ? t('Désépingler', 'Unpin') : t('Épingler en haut', 'Pin to top'),
      dataset: { on: String(pinned) },
    });
    pinBtn.setAttribute('aria-pressed', String(pinned));
    pinBtn.setAttribute('aria-label', pinned ? t('Désépingler', 'Unpin') : t('Épingler en haut', 'Pin to top'));
    pinBtn.append(icon('pin'));
    head.append(pinBtn);
    card.append(head);

    const meta = el('dl', 'fsw-pl-meta-grid');
    const addMeta = (label, value) => {
      const row = el('div', 'fsw-pl-meta-row');
      row.append(el('dt', '', label), el('dd', '', value));
      meta.append(row);
    };
    addMeta(t('Modèle', 'Model'), modelDisplay(task));
    addMeta(
      t('Prochaine exécution', 'Next run'),
      isRunning
        ? t("En cours d'exécution…", 'Running now…')
        : !task.enabled
          ? isDoneOnce(task)
            ? t('Terminée', 'Finished')
            : t('En pause', 'Paused')
          : C.nextRunLabel(task.nextAt, FR),
    );
    addMeta(
      t('Dernière exécution', 'Last run'),
      task.lastRunAt ? C.runTimeLabel(task.lastRunAt, FR) : t('Jamais', 'Never'),
    );
    card.append(meta);

    // Report rapide : décale seulement la prochaine exécution (tâche active uniquement).
    const canSnooze = task.enabled && Number(task.nextAt) > 0 && !isRunning;
    const snooze = el('div', 'fsw-pl-snooze');
    snooze.append(el('span', 'fsw-pl-snooze-label', t('Reporter la prochaine exécution', 'Snooze the next run')));
    for (const [ms, label, title] of [
      [3600000, '+1 h', t("Reporter d'une heure", 'Snooze for an hour')],
      [86400000, '+1 jour', t("Reporter d'un jour", 'Snooze for a day')],
    ]) {
      const snoozeBtn = button('fsw-pl-btn is-soft is-snooze', '', () => snoozeTaskBy(task, ms), {
        title,
        disabled: !canSnooze,
        dataset: { snooze: ms === 3600000 ? 'hour' : 'day' },
      });
      snoozeBtn.append(el('span', '', label));
      snooze.append(snoozeBtn);
    }
    card.append(snooze);

    card.append(el('div', 'fsw-pl-prompt-label', t('Consignes données à Colocs', 'Instructions given to Colocs')));
    card.append(el('div', 'fsw-pl-prompt', task.prompt));

    const actions = el('div', 'fsw-pl-actions');
    const runBtn = button(
      'fsw-pl-btn is-primary',
      '',
      () => {
        void executeTask(task, { auto: false });
      },
      { disabled: isRunning },
    );
    if (isRunning) {
      const spin = el('span', 'fsw-pl-spin');
      spin.setAttribute('aria-hidden', 'true');
      runBtn.append(spin, el('span', '', t('En cours…', 'Running…')));
    } else {
      runBtn.append(icon('play'), el('span', '', t('Exécuter maintenant', 'Run now')));
    }
    actions.append(runBtn);

    if (isRunning) {
      const stopBtn = button('fsw-pl-btn is-danger', '', () => stopTask(task.id), {
        title: t('Arrêter cette exécution', 'Stop this run'),
      });
      stopBtn.append(icon('stop'), el('span', '', t('Arrêter', 'Stop')));
      actions.append(stopBtn);
    }

    const toggleBtn = button(
      'fsw-pl-btn is-soft',
      '',
      () => toggleTask(task),
      { disabled: isRunning },
    );
    toggleBtn.append(
      icon(task.enabled ? 'pause' : 'play'),
      el('span', '', task.enabled ? t('Mettre en pause', 'Pause') : t('Réactiver', 'Resume')),
    );
    actions.append(toggleBtn);

    const editBtn = button(
      'fsw-pl-btn is-soft',
      '',
      () => openTaskModal(task, null),
      { disabled: isRunning },
    );
    editBtn.append(icon('edit'), el('span', '', t('Modifier', 'Edit')));
    actions.append(editBtn);

    const dupBtn = button('fsw-pl-btn is-soft', '', () => duplicateTask(task), {
      title: t('Créer une copie de cette tâche', 'Create a copy of this task'),
    });
    dupBtn.append(icon('duplicate'), el('span', '', t('Dupliquer', 'Duplicate')));
    actions.append(dupBtn);

    const delBtn = button(
      'fsw-pl-btn is-danger',
      '',
      () => {
        state.modal = { kind: 'confirm', taskId: task.id };
        state.confirm = state.modal;
        renderModal();
      },
      { disabled: isRunning },
    );
    delBtn.append(icon('trash'), el('span', '', t('Supprimer', 'Delete')));
    actions.append(delBtn);
    card.append(actions);
    wrap.append(card);

    const runsSection = el('section', 'fsw-pl-runs');
    const runsHead = el('div', 'fsw-pl-runs-head');
    runsHead.append(el('h3', 'fsw-pl-runs-title', t('Historique des exécutions', 'Run history')));
    runsHead.append(el('span', 'fsw-pl-runs-count', String(task.runs.length)));
    const exportBtn = button('fsw-pl-runs-export', '', () => exportTaskMarkdown(task), {
      title: t('Exporter la tâche et son historique en Markdown', 'Export task and history as Markdown'),
    });
    exportBtn.setAttribute('aria-label', t('Exporter en Markdown', 'Export as Markdown'));
    exportBtn.append(icon('download'));
    runsHead.append(exportBtn);
    runsSection.append(runsHead);

    if (!task.runs.length) {
      const empty = el('div', 'fsw-pl-runs-empty');
      empty.append(el('div', '', t('Aucune exécution pour le moment.', 'No run yet.')));
      if (task.enabled && task.nextAt) {
        empty.append(
          el(
            'div',
            'fsw-pl-runs-next',
            t(
              `Première exécution prévue : ${C.nextRunLabel(task.nextAt, FR)}`,
              `First run planned: ${C.nextRunLabel(task.nextAt, FR)}`,
            ),
          ),
        );
      }
      runsSection.append(empty);
    } else {
      const list = el('div', 'fsw-pl-run-list');
      for (const run of task.runs) list.append(buildRun(run));
      runsSection.append(list);
    }
    wrap.append(runsSection);
    return wrap;
  }

  function renderMain() {
    if (!mainEl) return;
    const prevScroll = mainEl.scrollTop;
    const valid = state.selected && state.tasks.some((task) => task.id === state.selected);
    if (!valid) state.selected = '';
    const key = state.selected || '__home__';
    const task = state.selected ? state.tasks.find((item) => item.id === state.selected) : null;
    const node = task ? renderTask(task) : renderHome();
    mainEl.replaceChildren(node);
    if (key === lastMainKey) mainEl.scrollTop = prevScroll;
    else mainEl.scrollTop = 0;
    lastMainKey = key;
  }

  function renderAll() {
    if (!root) return;
    if (state.selected && !state.tasks.some((task) => task.id === state.selected)) state.selected = '';
    renderSide();
    renderMain();
  }

  function goHome() {
    state.selected = '';
    state.expandedRuns.clear();
    renderAll();
  }

  function selectTaskById(taskId) {
    if (!taskId || !state.tasks.some((task) => task.id === taskId)) return;
    if (!state.open) open();
    state.selected = taskId;
    state.expandedRuns.clear();
    renderAll();
  }

  const slugText = (value) =>
    String(value ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'tache';

  // Télécharge un texte comme fichier, sans appel réseau.
  function downloadText(text, filename, type) {
    const blob = new Blob([text], { type });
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
        // Déjà nettoyé.
      }
    }, 1500);
  }

  function exportTaskMarkdown(task) {
    const markdown = C.taskToMarkdown ? C.taskToMarkdown(task, FR) : '';
    if (!markdown) return;
    downloadText(markdown, `tache-${slugText(task.name)}-${todayKey()}.md`, 'text/markdown;charset=utf-8');
    toast(t('Tâche et historique exportés en Markdown', 'Task and history exported as Markdown'), 'ok');
  }

  // --- Échange JSON, report, copie et épingles --------------------------------------------------

  function exportAllTasks() {
    if (!state.tasks.length) {
      toast(t('Aucune tâche à exporter.', 'No task to export.'), 'info');
      return;
    }
    const json = C.tasksToJson(state.tasks, Date.now());
    downloadText(json, C.planFilename(), 'application/json;charset=utf-8');
    const n = state.tasks.length;
    toast(t(`${n} tâche${n > 1 ? 's' : ''} exportée${n > 1 ? 's' : ''}`, `${n} task${n > 1 ? 's' : ''} exported`), 'ok');
  }

  async function importTasksFile(file) {
    let text = '';
    try {
      text = await file.text();
    } catch {
      toast(t('Fichier illisible.', 'Unreadable file.'), 'error');
      return;
    }
    const parsed = C.parseTasksFile(text, new Date());
    if (!parsed.ok) {
      const messages = {
        'invalid-json': t("Ce fichier n'est pas un JSON valide.", 'This file is not valid JSON.'),
        'invalid-format': t('Ce fichier ne contient pas une liste de tâches.', 'This file contains no task list.'),
        'invalid-app': t("Ce fichier n'est pas une sauvegarde de tâches FS Plus.", 'This file is not an FS Plus task backup.'),
        'invalid-version': t('Version de fichier non reconnue.', 'Unknown file version.'),
        'too-recent': t("Ce fichier vient d'une version plus récente de FS Plus.", 'This file comes from a newer FS Plus version.'),
        'invalid-tasks': t('Ce fichier ne contient pas de liste de tâches.', 'This file contains no task list.'),
        empty: t('Aucune tâche valide dans ce fichier.', 'No valid task in this file.'),
      };
      toast(messages[parsed.error] || t('Fichier non reconnu.', 'Unrecognized file.'), 'error');
      return;
    }
    state.modal = { kind: 'import', tasks: parsed.tasks };
    state.confirm = state.modal;
    renderModal();
  }

  function confirmImport() {
    const imported = Array.isArray(state.modal?.tasks) ? state.modal.tasks : [];
    const result = C.mergeTasks(state.tasks, imported, new Date());
    state.tasks = result.tasks;
    saveTasks();
    closeModal();
    renderAll();
    if (result.added) {
      const extra = result.skipped ? ` · ${result.skipped} ${t('ignorée', 'skipped')}${result.skipped > 1 ? 's' : ''}` : '';
      toast(
        t(
          `${result.added} tâche${result.added > 1 ? 's' : ''} importée${result.added > 1 ? 's' : ''}${extra}`,
          `${result.added} task${result.added > 1 ? 's' : ''} imported${extra}`,
        ),
        'ok',
      );
    } else {
      toast(
        t(
          `Aucune nouvelle tâche (${result.skipped} ignorée${result.skipped > 1 ? 's' : ''}).`,
          `No new task (${result.skipped} skipped).`,
        ),
        'info',
      );
    }
  }

  function buildImportDialog() {
    const tasks = Array.isArray(state.modal?.tasks) ? state.modal.tasks : [];
    const dialog = el('div', 'fsw-pl-dialog fsw-pl-confirm');
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.append(modalHead(t('Importer ces tâches ?', 'Import these tasks?'), closeModal));
    dialog.append(
      el(
        'p',
        'fsw-pl-confirm-text',
        t(
          `${tasks.length} tâche${tasks.length > 1 ? 's' : ''} trouvée${tasks.length > 1 ? 's' : ''}. Elles s'ajoutent à tes tâches actuelles ; les doublons et la limite de ${C.MAX_TASKS} tâches sont ignorés.`,
          `${tasks.length} task${tasks.length > 1 ? 's' : ''} found. They are added to your current tasks; duplicates and the ${C.MAX_TASKS}-task limit are skipped.`,
        ),
      ),
    );
    const foot = el('div', 'fsw-pl-modal-foot');
    foot.append(
      button('fsw-pl-btn is-soft', t('Annuler', 'Cancel'), closeModal),
      button('fsw-pl-btn is-primary', t('Importer', 'Import'), () => confirmImport()),
    );
    dialog.append(foot);
    return dialog;
  }

  function snoozeTaskBy(task, ms) {
    const result = C.snoozeTask(task, ms, new Date());
    if (!result.ok) {
      toast(
        result.reason === 'inactive'
          ? t('Tâche en pause ou terminée : réactive-la pour la reporter.', 'Paused or finished task: resume it to snooze it.')
          : t('Impossible de reporter cette tâche.', 'Could not snooze this task.'),
        'info',
      );
      return;
    }
    replaceTask(result.task);
    renderAll();
    toast(t(`Reportée : ${C.nextRunLabel(result.task.nextAt, FR)}`, `Snoozed: ${C.nextRunLabel(result.task.nextAt, FR)}`), 'ok');
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Repli ci-dessous.
    }
    try {
      const area = el('textarea', 'fsw-pl-copy-area');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return Boolean(ok);
    } catch {
      return false;
    }
  }

  async function copyRun(run) {
    const body = String(run.ok ? run.text || '' : run.error || run.text || '').trim();
    if (!body) {
      toast(t('Rien à copier.', 'Nothing to copy.'), 'info');
      return;
    }
    const ok = await copyText(body);
    toast(ok ? t('Résultat copié', 'Result copied') : t('Copie impossible.', 'Copy failed.'), ok ? 'ok' : 'error');
  }

  // --- Actions sur les tâches -------------------------------------------------------------------

  function stopTask(taskId) {
    const controller = controllers.get(taskId);
    if (!controller) return;
    stopRequested.add(taskId);
    controller.abort();
    toast(t('Arrêt de la tâche…', 'Stopping task…'), 'info');
  }

  function pauseAll() {
    const now = new Date();
    if (!state.tasks.some((task) => task.enabled)) return;
    state.tasks = C.setAllEnabled(state.tasks, false, now);
    saveTasks();
    renderAll();
    toast(t('Toutes les tâches sont en pause', 'All tasks are paused'), 'info');
  }

  function resumeAll() {
    const now = new Date();
    if (!state.tasks.some((task) => !task.enabled)) return;
    state.tasks = C.setAllEnabled(state.tasks, true, now);
    saveTasks();
    renderAll();
    const active = state.tasks.filter((task) => task.enabled).length;
    toast(
      active
        ? t(`${active} tâche${active > 1 ? 's' : ''} réactivée${active > 1 ? 's' : ''}`, `${active} task${active > 1 ? 's' : ''} resumed`)
        : t('Aucune tâche à réactiver (dates passées).', 'No task to resume (dates are past).'),
      active ? 'ok' : 'info',
    );
  }

  function duplicateTask(task) {
    const copy = C.duplicateTask(task, new Date());
    if (!copy) {
      toast(t('Impossible de dupliquer la tâche.', 'Could not duplicate the task.'), 'error');
      return;
    }
    state.tasks.unshift(copy);
    saveTasks();
    state.selected = copy.id;
    state.expandedRuns.clear();
    renderAll();
    toast(t('Tâche dupliquée', 'Task duplicated'), 'ok');
  }

  function toggleTask(task) {
    if (running.has(task.id)) return;
    if (!task.enabled) {
      const probe = { ...task, enabled: true };
      const next = C.computeNextRun(probe, new Date());
      if (task.frequency === 'once' && !next) {
        toast(t('La date est passée : choisis une nouvelle date.', 'The date has passed: pick a new date.'), 'info');
        openTaskModal(task, null);
        return;
      }
      const updated = C.updateTask(task, { enabled: true }, new Date());
      if (updated) replaceTask(updated);
      toast(t('Tâche réactivée', 'Task resumed'), 'ok');
    } else {
      const updated = C.updateTask(task, { enabled: false }, new Date());
      if (updated) replaceTask(updated);
      toast(t('Tâche mise en pause', 'Task paused'), 'info');
    }
    renderAll();
  }

  function confirmDelete(taskId) {
    const task = state.tasks.find((item) => item.id === taskId);
    state.tasks = state.tasks.filter((item) => item.id !== taskId);
    if (state.pinned.includes(taskId)) {
      state.pinned = state.pinned.filter((id) => id !== taskId);
      store.set(KEYS.pinned, state.pinned);
    }
    saveTasks();
    if (state.selected === taskId) state.selected = '';
    closeModal();
    renderAll();
    toast(
      task ? t(`Tâche supprimée : ${task.name}`, `Task deleted: ${task.name}`) : t('Tâche supprimée', 'Task deleted'),
      'ok',
    );
  }

  // --- Modale : création, édition, confirmation -------------------------------------------------

  function modalHead(titleText, onClose) {
    const head = el('div', 'fsw-pl-modal-head');
    head.append(el('h2', 'fsw-pl-modal-title', titleText));
    const closeBtn = button('fsw-pl-modal-close', '', onClose, { title: t('Fermer', 'Close') });
    closeBtn.append(icon('close'));
    head.append(closeBtn);
    return head;
  }

  function field(labelText, control, hint) {
    const wrap = el('div', 'fsw-pl-field');
    const label = el('label', 'fsw-pl-label', labelText);
    wrap.append(label, control);
    if (hint) wrap.append(el('div', 'fsw-pl-hint', hint));
    return wrap;
  }

  function buildTaskForm() {
    const modal = state.modal || {};
    const editing = modal.taskId ? state.tasks.find((task) => task.id === modal.taskId) || null : null;
    const draft = modal.draft || {};
    const now = new Date();
    const initial = editing
      ? {
          name: editing.name,
          prompt: editing.prompt,
          frequency: editing.frequency,
          time: editing.time,
          weekday: editing.weekday,
          weekdays: C.readWeekdays(editing),
          day: editing.day,
          date: editing.date,
          emoji: editing.emoji,
          model: Number.isInteger(editing.model) ? editing.model : 0,
        }
      : {
          name: draft.name || '',
          prompt: draft.prompt || '',
          model: Number.isInteger(draft.model) ? draft.model : 0,
          frequency: C.FREQUENCIES.includes(draft.frequency) ? draft.frequency : 'weekly',
          time: draft.time || '09:00',
          weekday: Number.isInteger(draft.weekday) ? draft.weekday : now.getDay(),
          weekdays: C.cleanWeekdays(
            Array.isArray(draft.weekdays) && draft.weekdays.length
              ? draft.weekdays
              : Number.isInteger(draft.weekday)
                ? draft.weekday
                : now.getDay(),
            now.getDay(),
          ),
          day: Number.isInteger(draft.day) ? draft.day : 1,
          date: isDateKey(draft.date) ? draft.date : todayKey(),
          emoji: draft.emoji || '⏰',
        };

    const dialog = el('div', 'fsw-pl-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.append(
      modalHead(
        editing ? t('Modifier la tâche', 'Edit task') : t('Nouvelle tâche planifiée', 'New scheduled task'),
        closeModal,
      ),
    );

    const form = el('form', 'fsw-pl-form');
    form.noValidate = true;

    // Nom
    const nameInput = el('input', 'fsw-pl-input fsw-pl-f-name');
    nameInput.type = 'text';
    nameInput.maxLength = C.MAX_NAME;
    nameInput.placeholder = t("Ex : Veille d'info hebdo", 'E.g. Weekly news watch');
    nameInput.value = initial.name || '';
    form.append(field(t('Nom de la tâche', 'Task name'), nameInput));

    // Modèle d'IA
    const modelSelect = el('select', 'fsw-pl-input fsw-pl-select fsw-pl-f-model');
    const defaultOpt = el('option', '', `${modelOptionLabel(0)} (${rawModelLabel(appModelId())})`);
    defaultOpt.value = '0';
    modelSelect.append(defaultOpt);
    const groups = modelGroups();
    let modelListed = initial.model === 0;
    for (const group of groups) {
      const optgroup = el('optgroup');
      optgroup.label = group.label;
      for (const model of group.models) {
        const opt = el('option', '', model.label);
        opt.value = String(model.id);
        optgroup.append(opt);
        if (Number(initial.model) === model.id) modelListed = true;
      }
      modelSelect.append(optgroup);
    }
    if (!modelListed) {
      const extra = el('option', '', rawModelLabel(initial.model));
      extra.value = String(initial.model);
      modelSelect.append(extra);
    }
    modelSelect.value = String(initial.model || 0);
    form.append(
      field(
        t("Modèle d'IA", 'AI model'),
        modelSelect,
        t(
          'Choisis le modèle FranceStudent IA qui exécute la tâche.',
          'Pick the FranceStudent IA model that runs the task.',
        ),
      ),
    );

    // Prompt
    const promptInput = el('textarea', 'fsw-pl-input fsw-pl-textarea fsw-pl-f-prompt');
    promptInput.rows = 5;
    promptInput.maxLength = C.MAX_PROMPT;
    promptInput.placeholder = t(
      "Ex : Fais une veille d'info sur l'IA et résume les 5 actualités les plus importantes.",
      'E.g. Watch AI news and summarize the 5 most important stories.',
    );
    promptInput.value = initial.prompt || '';
    form.append(
      field(
        t('Ce que Colocs doit faire', 'What Colocs must do'),
        promptInput,
        t('Écris comme une consigne à Colocs.', 'Write it like an instruction to Colocs.'),
      ),
    );

    // Fréquence
    const freqSelect = el('select', 'fsw-pl-input fsw-pl-select fsw-pl-f-freq');
    const freqLabels = {
      once: t('Une seule fois', 'Once'),
      daily: t('Tous les jours', 'Every day'),
      weekly: t('Chaque semaine', 'Every week'),
      monthly: t('Chaque mois', 'Every month'),
    };
    for (const value of C.FREQUENCIES) {
      const opt = el('option', '', freqLabels[value] || value);
      opt.value = value;
      freqSelect.append(opt);
    }
    freqSelect.value = initial.frequency;
    form.append(field(t('Fréquence', 'Frequency'), freqSelect));

    // Champs conditionnels (jour de semaine, jour du mois, date)
    const condValues = {
      weekday: String(initial.weekday),
      weekdays: Array.isArray(initial.weekdays) && initial.weekdays.length ? initial.weekdays.slice() : [Number(initial.weekday) || 0],
      day: String(initial.day),
      date: isDateKey(initial.date) ? initial.date : todayKey(),
    };
    function readCondValues() {
      if (!condEl) return;
      const chips = [...condEl.querySelectorAll('.fsw-pl-weekday-chip')];
      if (chips.length) {
        const picked = chips.filter((chip) => chip.dataset.on === 'true').map((chip) => Number(chip.dataset.day));
        condValues.weekdays = C.cleanWeekdays(picked, 1);
      }
      const d = condEl.querySelector('.fsw-pl-f-day');
      const dt = condEl.querySelector('.fsw-pl-f-date');
      if (d) condValues.day = d.value;
      if (dt) condValues.date = dt.value;
    }
    function buildCond() {
      const zone = el('div', 'fsw-pl-cond');
      const freq = freqSelect.value;
      if (freq === 'weekly') {
        const picked = C.cleanWeekdays(condValues.weekdays, 1);
        condValues.weekdays = picked;
        const chips = el('div', 'fsw-pl-weekdays');
        chips.setAttribute('role', 'group');
        chips.setAttribute('aria-label', t('Jours de la semaine', 'Days of the week'));
        const paint = () => {
          for (const chip of chips.querySelectorAll('.fsw-pl-weekday-chip')) {
            const on = condValues.weekdays.includes(Number(chip.dataset.day));
            chip.dataset.on = String(on);
            chip.setAttribute('aria-pressed', String(on));
          }
        };
        for (const day of C.WEEKDAYS) {
          const on = picked.includes(day.value);
          const chip = button(
            'fsw-pl-weekday-chip',
            FR ? day.short : day.enShort,
            () => {
              const current = condValues.weekdays;
              if (current.includes(day.value)) {
                if (current.length === 1) return;
                condValues.weekdays = current.filter((value) => value !== day.value);
              } else {
                condValues.weekdays = C.cleanWeekdays([...current, day.value], 1);
              }
              condValues.weekday = String(C.primaryWeekday(condValues.weekdays));
              paint();
            },
            { title: FR ? day.label : day.en, dataset: { day: String(day.value), on: String(on) } },
          );
          chip.setAttribute('aria-pressed', String(on));
          chips.append(chip);
        }
        paint();
        zone.append(
          field(
            t('Jours de la semaine', 'Days of the week'),
            chips,
            t('Choisis un ou plusieurs jours.', 'Pick one or more days.'),
          ),
        );
      } else if (freq === 'monthly') {
        const input = el('input', 'fsw-pl-input fsw-pl-f-day');
        input.type = 'number';
        input.min = '1';
        input.max = '31';
        input.step = '1';
        input.value = condValues.day;
        zone.append(field(t('Jour du mois', 'Day of the month'), input));
      } else if (freq === 'once') {
        const input = el('input', 'fsw-pl-input fsw-pl-f-date');
        input.type = 'date';
        input.value = condValues.date;
        zone.append(field(t('Date', 'Date'), input));
      }
      return zone;
    }
    let condEl = buildCond();
    form.append(condEl);
    freqSelect.addEventListener('change', () => {
      readCondValues();
      const nextZone = buildCond();
      condEl.replaceWith(nextZone);
      condEl = nextZone;
    });

    // Heure
    const timeInput = el('input', 'fsw-pl-input fsw-pl-f-time');
    timeInput.type = 'time';
    timeInput.value = initial.time || '09:00';
    form.append(field(t('Heure', 'Time'), timeInput));

    form.append(
      el(
        'div',
        'fsw-pl-form-note',
        t(
          "Colocs utilise le modèle choisi. Heure du PC. Si l'application est fermée à l'heure prévue, la tâche démarre au prochain lancement.",
          'Colocs uses the chosen model. PC time. If the app is closed at the scheduled time, the task starts at the next launch.',
        ),
      ),
    );

    const foot = el('div', 'fsw-pl-modal-foot');
    foot.append(button('fsw-pl-btn is-soft', t('Annuler', 'Cancel'), closeModal));
    const submit = button(
      'fsw-pl-btn is-primary',
      editing ? t('Enregistrer', 'Save') : t('Planifier la tâche', 'Schedule task'),
      null,
    );
    submit.type = 'submit';
    foot.append(submit);
    form.append(foot);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      readCondValues();
      submitTaskForm(form, editing, condValues);
    });
    dialog.append(form);
    return dialog;
  }

  function submitTaskForm(form, editing, condValues) {
    const val = (selector) => {
      const node = form.querySelector(selector);
      return node ? String(node.value ?? '') : '';
    };
    const prompt = val('.fsw-pl-f-prompt').trim();
    if (!prompt) {
      toast(t('Écris ce que Colocs doit faire.', 'Write what Colocs must do.'), 'error');
      const target = form.querySelector('.fsw-pl-f-prompt');
      if (target) target.focus();
      return;
    }
    const frequency = val('.fsw-pl-f-freq');
    const freq = C.FREQUENCIES.includes(frequency) ? frequency : 'daily';
    const date = val('.fsw-pl-f-date') || condValues.date || '';
    if (freq === 'once' && !isDateKey(date)) {
      toast(t('Choisis une date.', 'Pick a date.'), 'error');
      const target = form.querySelector('.fsw-pl-f-date');
      if (target) target.focus();
      return;
    }
    const pickedDays =
      Array.isArray(condValues.weekdays) && condValues.weekdays.length
        ? C.cleanWeekdays(condValues.weekdays, 1)
        : C.cleanWeekdays(Number(condValues.weekday), 1);
    const weekday = C.primaryWeekday(pickedDays);
    let day = Number(val('.fsw-pl-f-day') || condValues.day);
    if (!Number.isFinite(day)) day = 1;
    day = Math.min(31, Math.max(1, Math.trunc(day)));
    const draft = state.modal?.draft || {};
    let enabled = editing ? editing.enabled : true;
    if (editing && !editing.enabled && editing.frequency === 'once' && editing.date !== date) enabled = true;
    const input = {
      name: val('.fsw-pl-f-name').trim(),
      emoji: editing ? editing.emoji || '⏰' : draft.emoji || '⏰',
      prompt,
      model: Number(val('.fsw-pl-f-model')) || 0,
      frequency: freq,
      time: val('.fsw-pl-f-time') || '09:00',
      weekday,
      weekdays: pickedDays,
      day,
      date: freq === 'once' ? date : '',
      enabled,
      templateId: draft.templateId || editing?.templateId || '',
    };
    if (editing) {
      const updated = C.updateTask(editing, input, new Date());
      if (!updated) {
        toast(t('Impossible de modifier la tâche.', 'Could not update the task.'), 'error');
        return;
      }
      replaceTask(updated);
      state.selected = updated.id;
      closeModal();
      renderAll();
      toast(t('Tâche modifiée', 'Task updated'), 'ok');
      return;
    }
    const created = C.makeTask(input, new Date());
    if (!created) {
      toast(t('Impossible de créer la tâche.', 'Could not create the task.'), 'error');
      return;
    }
    state.tasks.unshift(created);
    saveTasks();
    state.selected = created.id;
    state.expandedRuns.clear();
    closeModal();
    renderAll();
    toast(t('Tâche planifiée', 'Task scheduled'), 'ok');
  }

  function buildConfirmDialog() {
    const taskId = state.modal?.taskId || '';
    const task = state.tasks.find((item) => item.id === taskId);
    const dialog = el('div', 'fsw-pl-dialog fsw-pl-confirm');
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.append(modalHead(t('Supprimer cette tâche planifiée ?', 'Delete this scheduled task?'), closeModal));
    dialog.append(
      el(
        'p',
        'fsw-pl-confirm-text',
        task
          ? t(
              `La tâche « ${task.name} » et son historique seront supprimés.`,
              `The task "${task.name}" and its history will be deleted.`,
            )
          : t('Cette tâche sera supprimée.', 'This task will be deleted.'),
      ),
    );
    const foot = el('div', 'fsw-pl-modal-foot');
    foot.append(
      button('fsw-pl-btn is-soft', t('Annuler', 'Cancel'), closeModal),
      button('fsw-pl-btn is-danger-solid', t('Supprimer', 'Delete'), () => confirmDelete(taskId)),
    );
    dialog.append(foot);
    return dialog;
  }

  function closeModal() {
    state.modal = null;
    state.confirm = null;
    renderModal();
  }

  function openTaskModal(task, draft) {
    state.modal = { kind: 'task', taskId: task?.id || '', draft: draft || null };
    state.confirm = null;
    renderModal();
    focusModal();
  }

  function focusModal() {
    requestAnimationFrame(() => {
      if (!modalEl || modalEl.hidden) return;
      const name = modalEl.querySelector('.fsw-pl-f-name');
      const prompt = modalEl.querySelector('.fsw-pl-f-prompt');
      const target = name && !name.value ? name : prompt || name;
      if (target && typeof target.focus === 'function') {
        try {
          target.focus();
          if (target.setSelectionRange) target.setSelectionRange(target.value.length, target.value.length);
        } catch {
          // Champ sans sélection : rien à faire.
        }
      }
    });
  }

  function renderModal() {
    if (!modalEl) return;
    modalEl.replaceChildren();
    if (!state.modal) {
      modalEl.hidden = true;
      return;
    }
    modalEl.hidden = false;
    if (state.modal.kind === 'confirm') {
      modalEl.append(buildConfirmDialog());
      return;
    }
    if (state.modal.kind === 'import') {
      modalEl.append(buildImportDialog());
      return;
    }
    modalEl.append(buildTaskForm());
  }

  // --- Montage et visibilité --------------------------------------------------------------------

  function mountDom() {
    if (root && root.isConnected) return;
    if (!document.body) return;
    refreshLang();
    root = el('div', 'fsw-pl');
    root.id = 'fsw-plan';
    sideEl = el('aside', 'fsw-pl-side');
    mainEl = el('section', 'fsw-pl-main');
    modalEl = el('div', 'fsw-pl-modal');
    modalEl.hidden = true;
    modalEl.addEventListener('mousedown', (e) => {
      if (e.target === modalEl) closeModal();
    });
    toastsEl = el('div', 'fsw-pl-toasts');
    root.append(sideEl, mainEl, modalEl, toastsEl);
    document.body.append(root);
    if (!state.loaded) loadState();
    renderAll();
    renderModal();
  }

  const isOpen = () => state.open;

  function open() {
    if (!root || !root.isConnected) mountDom();
    if (!root) return;
    refreshLang();
    loadState();
    state.open = true;
    lastMainKey = '';
    document.documentElement.setAttribute('data-fsp-plan', '');
    try {
      window.fsWorkRefresh?.();
    } catch {
      // L'application se rafraîchit elle-même.
    }
    renderAll();
    renderModal();
    void tick();
  }

  function close(options = {}) {
    if (!state.open) {
      try {
        document.documentElement.removeAttribute('data-fsp-plan');
      } catch {
        // Rien à faire.
      }
      return;
    }
    state.open = false;
    state.modal = null;
    state.confirm = null;
    state.expandedRuns.clear();
    if (modalEl) {
      modalEl.hidden = true;
      modalEl.replaceChildren();
    }
    document.documentElement.removeAttribute('data-fsp-plan');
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
    if (!state.open) return;
    if (e.key === 'Escape' && state.modal) {
      e.preventDefault();
      closeModal();
    }
  });

  // --- Démarrage : chargement et planificateur permanent ----------------------------------------

  loadState();
  setInterval(() => {
    void tick();
  }, TICK_MS);
  setTimeout(() => {
    void tick();
  }, 4000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void tick();
  });

  window.fsWorkPlan = { open, close, toggle, isOpen };
})();
