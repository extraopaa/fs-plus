// Mode Work de FS Plus : espace de travail intégré (agents, changes, files, actions,
// terminal, sessions). S'appuie sur la logique pure de logic.js, les briques de ui.js
// et le composant natif (fsplus:work / fsplus:browse).
(() => {
  if (window.top !== window || window.__fspWork) return;
  window.__fspWork = true;
  const L = window.fsWorkLogic;
  const U = window.fsWorkUi;
  if (!L || !U) return;

  // Le script peut tourner avant que <html> existe : ne jamais toucher au DOM ici.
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
  const IS_MAC = /mac/i.test(navigator.platform || '') || /mac/i.test(navigator.userAgent || '');
  const CHAT_ID = /[0-9a-f]{8}-[0-9a-f-]{27}/;
  const LIMIT = 100;
  const MAX_FILES = 5000;
  const FS_API = 'https://api.francestudent.org';

  // --- Stockage local --------------------------------------------------------------------------

  const store = {
    get(key, fallback) {
      try {
        const raw = localStorage.getItem(`fsp-work:${key}`);
        return raw === null ? fallback : JSON.parse(raw);
      } catch {
        return fallback;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(`fsp-work:${key}`, JSON.stringify(value));
      } catch {
        // Stockage plein ou absent : Work continue sans garder.
      }
    },
  };
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

  // --- État -------------------------------------------------------------------------------------

  const state = {
    mode: 'off',
    last: 'build',
    role: 'orchestrateur',
    stopped: false,
    toolsMissing: false,
    steps: [],
    project: null,
    tabs: [],
    home: '/',
    winter: store.get('winter', true) !== false,
    dockOpen: store.get('ui', {}).dockOpen !== false,
    dockTab: store.get('ui', {}).dockTab || 'activity',
    dockWidth: clamp(Number(store.get('ui', {}).dockWidth) || 400, 340, 560),
    filesCache: null,
    filesAt: 0,
    changes: [],
    browse: { url: '', title: '', back: false, forward: false, loading: false },
  };
  // Les états enregistrés par les versions alpha.8/alpha.9 défectueuses sont remis à zéro une fois.
  if (store.get('v', 0) < 2) {
    store.set('v', 2);
    store.set('mode', 'off');
    store.set('ui', { dockOpen: true, dockTab: 'activity', dockWidth: 400 });
  }
  const savedMode = store.get('mode', 'off');
  if (savedMode === 'off' || Object.hasOwn(L.AGENTS, savedMode)) state.mode = savedMode;
  const savedLast = store.get('last', 'build');
  if (Object.hasOwn(L.AGENTS, savedLast)) state.last = savedLast;
  if (!state.mode) state.mode = 'off';
  const validTabs = ['activity', 'changes', 'files', 'actions', 'agents', 'terminal'].concat(IS_MAC ? [] : ['browse']);
  if (!validTabs.includes(state.dockTab)) state.dockTab = 'activity';

  (function loadSteps() {
    const list = store.get('steps', []);
    if (!Array.isArray(list)) return;
    state.steps = list
      .filter((s) => s && typeof s.name === 'string' && s.args && typeof s.args === 'object')
      .slice(-LIMIT)
      .map((s) => ({
        ...s,
        old: true,
        output: String(s.output ?? ''),
        state: s.state === 'running' ? 'failed' : s.state,
      }));
  })();
  (function loadTabs() {
    const list = store.get('tabs', []);
    if (!Array.isArray(list)) return;
    state.tabs = list.filter((x) => x && typeof x.path === 'string' && x.path.startsWith('/') && !x.path.startsWith('//'));
  })();

  function saveMode() {
    store.set('mode', state.mode);
    store.set('last', state.last);
  }
  function saveUi() {
    store.set('ui', { dockOpen: state.dockOpen, dockTab: state.dockTab, dockWidth: state.dockWidth });
  }
  function saveTabs() {
    store.set('tabs', state.tabs);
  }
  function saveSteps() {
    const list = state.steps.slice(-LIMIT).map((s) => ({
      id: s.id,
      name: s.name,
      args: Object.fromEntries(
        Object.entries(s.args ?? {}).map(([k, v]) => [k, typeof v === 'string' ? L.clip(v, 4000) : v]),
      ),
      agent: s.agent,
      state: s.state === 'running' ? 'failed' : s.state,
      output: L.clip(s.output ?? '', 1500),
      snap: s.snap ?? null,
      existed: s.existed,
      before: typeof s.before === 'string' ? L.clip(s.before, 4000) : undefined,
      problem: s.problem ?? '',
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      old: Boolean(s.old),
    }));
    store.set('steps', list);
  }

  let yielded = false;
  const report = (e) => {
    if (yielded) return;
    yielded = true;
    try {
      window.chrome?.webview?.postMessage?.(`fsplus:report:mode Work : ${e?.stack ?? e}`);
    } catch {
      // Rien à faire.
    }
  };

  // --- Pont natif ------------------------------------------------------------------------------

  let serial = 0;
  const waiting = new Map();
  const runs = new Map();
  const gitRuns = new Map();

  const hasBridge = () =>
    Boolean(window.chrome && window.chrome.webview && typeof window.chrome.webview.postMessage === 'function');

  function native(op, data = {}, channel = 'work', fixedId = null, timeout = 20000) {
    if (!hasBridge()) {
      return Promise.reject(new Error(t('Pont FS Plus indisponible.', 'FS Plus bridge unavailable.')));
    }
    return new Promise((resolve, reject) => {
      const id = fixedId ?? ++serial;
      const timer = setTimeout(() => {
        if (waiting.delete(id)) reject(new Error(t('Pas de réponse de FS Plus.', 'No answer from FS Plus.')));
      }, timeout);
      waiting.set(id, { resolve, reject, timer });
      try {
        window.chrome.webview.postMessage(`fsplus:${channel}:${JSON.stringify({ ...data, id, op })}`);
      } catch (e) {
        clearTimeout(timer);
        waiting.delete(id);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  /// Message sans réponse attendue (position du navigateur intégré).
  function postFire(op, data = {}, channel = 'work') {
    if (!hasBridge()) return;
    try {
      window.chrome.webview.postMessage(`fsplus:${channel}:${JSON.stringify({ ...data, op })}`);
    } catch {
      // Rien à faire.
    }
  }

  function onBridgeMessage(event) {
    const data = event?.data;
    if (typeof data !== 'string') return;
    if (data.startsWith('fsplus:companion:')) {
      let comp;
      try {
        comp = JSON.parse(data.slice('fsplus:companion:'.length));
      } catch {
        return;
      }
      window.fsWorkCompanion?.onMessage(comp);
      return;
    }
    let body;
    if (data.startsWith('fsplus:work:')) body = data.slice('fsplus:work:'.length);
    else if (data.startsWith('fsplus:browse:')) body = data.slice('fsplus:browse:'.length);
    else if (data.startsWith('fsplus:mcpcfg:')) body = data.slice('fsplus:mcpcfg:'.length);
    else if (data.startsWith('fsplus:github:')) body = data.slice('fsplus:github:'.length);
    else if (data.startsWith('fsplus:oauth:')) body = data.slice('fsplus:oauth:'.length);
    else return;
    let msg;
    try {
      msg = JSON.parse(body);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    if (msg.browse && typeof msg.browse === 'object') {
      onBrowseState(msg.browse);
      return;
    }
    if (msg.run !== undefined && msg.run !== null) {
      onRunEvent(msg);
      return;
    }
    if (msg.id !== undefined) {
      const request = waiting.get(msg.id);
      if (!request) return;
      clearTimeout(request.timer);
      waiting.delete(msg.id);
      if (msg.ok) request.resolve(msg.value);
      else request.reject(new Error(msg.error || t('Erreur FS Plus.', 'FS Plus error.')));
    }
  }

  if (hasBridge() && typeof window.chrome.webview.addEventListener === 'function') {
    window.chrome.webview.addEventListener('message', onBridgeMessage);
  } else if (typeof window.addEventListener === 'function') {
    // Le pont de macOS relaie les messages par MessageEvent sur window.
    window.addEventListener('message', onBridgeMessage);
  }

  // --- Petites aides ---------------------------------------------------------------------------

  const here = () => location.pathname + location.search + location.hash;
  const projectName = () => state.project?.name ?? '';
  const projectPath = () => state.project?.path ?? '';
  const isWork = () => state.mode !== 'off';
  // Onglet Colocs : surface autonome par-dessus la zone principale (module colocs.js).
  const colocsOpen = () => Boolean(window.fsWorkColocs?.isOpen?.());
  const leaveColocs = () => {
    if (colocsOpen()) window.fsWorkColocs?.close?.({ silent: true });
  };
  function openColocs() {
    if (!window.fsWorkColocs?.open) return;
    leavePlan();
    window.fsWorkColocs.open();
    refresh();
  }
  // Onglet Planifier : surface autonome par-dessus la zone principale (module plan.js).
  const planOpen = () => Boolean(window.fsWorkPlan?.isOpen?.());
  const leavePlan = () => {
    if (planOpen()) window.fsWorkPlan?.close?.({ silent: true });
  };
  function openPlan() {
    if (!window.fsWorkPlan?.open) return;
    leaveColocs();
    window.fsWorkPlan.open();
    refresh();
  }
  // Navigation depuis la palette de commandes (module extras.js) : Chat et Work.
  window.fsWorkNav = {
    chat: () => {
      leaveColocs();
      leavePlan();
      setMode('off');
      refresh();
    },
    work: () => {
      leaveColocs();
      leavePlan();
      activateWork();
      refresh();
    },
  };
  const isHome = () => {
    const p = location.pathname || '/';
    return p === '/' || p === '/new';
  };
  const recentSteps = () => state.steps.filter((s) => !s.old);
  const isRunning = () => state.steps.some((s) => s.state === 'running');
  const undoable = (step) => step.state === 'done' && Boolean(step.snap);

  function agentName() {
    return L.agentLabel(state.mode, state.role);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      toast(t('Copié', 'Copied'), 'ok');
      return true;
    } catch {
      try {
        const area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.append(area);
        area.select();
        const ok = document.execCommand('copy');
        area.remove();
        toast(ok ? t('Copié', 'Copied') : t('Copie impossible', 'Copy failed'), ok ? 'ok' : 'error');
        return ok;
      } catch {
        toast(t('Copie impossible', 'Copy failed'), 'error');
        return false;
      }
    }
  }

  /// Champ de filtre avec bouton × pour effacer (affiché seulement quand le champ a du texte).
  function filterField(placeholder, onInput) {
    const wrap = U.el('div', 'fsw-filter-wrap');
    const input = U.el('input', 'fsw-input fsw-filter');
    input.type = 'text';
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    input.spellcheck = false;
    input.autocomplete = 'off';
    const clearLabel = t('Effacer le filtre', 'Clear filter');
    const clear = U.button('', 'fsw-filter-clear', () => {
      input.value = '';
      clear.hidden = true;
      onInput('');
      input.focus();
    }, { title: clearLabel, label: clearLabel });
    clear.append(U.icon('close'));
    clear.hidden = true;
    input.addEventListener('input', () => {
      clear.hidden = !input.value;
      onInput(input.value);
    });
    wrap.append(input, clear);
    return { wrap, input, clear };
  }

  /// Vrai si le focus est dans un champ de saisie (les raccourcis clavier y sont ignorés).
  function typingTarget(target) {
    return Boolean(
      target &&
        typeof target.closest === 'function' &&
        target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'),
    );
  }

  /// Petit bouton « Copier le chemin » (relatif au projet) posé à côté d'un fichier ou d'un dossier.
  /// Le clic n'ouvre pas le dossier : il ne doit pas basculer le `<summary>` qui le contient.
  function copyPathButton(path, className) {
    const label = t('Copier le chemin', 'Copy path');
    const btn = U.button('', className, (e) => {
      e.preventDefault();
      e.stopPropagation();
      copyText(path);
    }, { title: label, label });
    btn.append(U.icon('copy'));
    return btn;
  }

  // --- Interface : éléments principaux ----------------------------------------------------------

  let ui = null;
  let mounted = false;

  function toast(text, kind) {
    if (!ui) return;
    placeToasts();
    U.toast(ui.toasts, text, kind, { closeLabel: t('Fermer la notification', 'Dismiss notification') });
  }

  // Les notifications se posent au-dessus de la zone de saisie quand elle est collée en bas.
  function placeToasts() {
    if (!ui) return;
    let lift = 0;
    const wrap = document.querySelector('.app-composer-bar');
    if (wrap) {
      const box = wrap.getBoundingClientRect();
      if (box.height > 0 && window.innerHeight - box.bottom < 96) {
        lift = Math.round(window.innerHeight - box.top + 12);
      }
    }
    ui.toasts.style.setProperty('--fsw-toasts-bottom', `${Math.max(22, lift)}px`);
  }

  function labelOfStep(name) {
    const labels = {
      list_directory: t('Liste', 'List'),
      read_file: t('Lecture', 'Read'),
      search_files: t('Recherche', 'Search'),
      edit_file: t('Modification', 'Edit'),
      write_file: t('Écriture', 'Write'),
      run_command: t('Commande', 'Command'),
      role: t('Rôle', 'Role'),
      agent: t('Sous-agent', 'Sub-agent'),
      work: 'Work',
      browse: t('Navigateur', 'Browser'),
    };
    return labels[name] ?? name;
  }

  // --- Menus (agents, projet, / et @) ----------------------------------------------------------

  let menu = null;

  function closeMenu() {
    if (menu) {
      menu.node.remove();
      menu = null;
    }
  }

  function markMenu() {
    if (!menu) return;
    [...menu.node.children].forEach((n, i) => {
      const on = i === menu.index;
      n.setAttribute('aria-selected', String(on));
      if (on) n.scrollIntoView({ block: 'nearest' });
    });
  }

  function openMenu(items, kind, anchor) {
    closeMenu();
    if (!items.length || !document.body) return;
    const node = U.el('div', 'fsw-menu');
    node.id = 'fsw-menu';
    node.setAttribute('role', 'listbox');
    for (const item of items) {
      const line = U.button('', 'fsw-menu-item', () => pick(item));
      line.setAttribute('role', 'option');
      if (item.active) line.dataset.active = 'true';
      line.append(U.el('b', '', item.label));
      if (item.hint) line.append(U.el('span', '', item.hint));
      if (item.active) line.append(U.icon('check', 'fsw-menu-check'));
      line.addEventListener('mousedown', (e) => e.preventDefault()); // le curseur reste dans le champ
      node.append(line);
    }
    document.body.append(node);
    const rect = anchor?.getBoundingClientRect ? anchor.getBoundingClientRect() : null;
    const width = node.offsetWidth || 340;
    const height = node.offsetHeight || 300;
    if (kind === 'type') {
      const box = ui?.composer?.getBoundingClientRect?.() ?? rect;
      if (box) {
        node.style.left = `${clamp(box.left + 14, 8, Math.max(8, innerWidth - width - 8))}px`;
        node.style.bottom = `${clamp(innerHeight - box.top + 8, 8, innerHeight - 120)}px`;
        node.style.maxHeight = `${clamp(box.top - 70, 140, 340)}px`;
      }
    } else if (rect) {
      node.style.left = `${clamp(rect.left, 8, Math.max(8, innerWidth - width - 8))}px`;
      const below = rect.bottom + 6;
      if (below + height > innerHeight - 8 && rect.top - height - 6 > 8) node.style.top = `${rect.top - height - 6}px`;
      else node.style.top = `${below}px`;
    }
    menu = { node, items, kind, index: 0, anchor };
    markMenu();
  }

  function toggleMenu(items, kind, anchor) {
    if (menu && menu.kind === kind && menu.anchor === anchor) closeMenu();
    else openMenu(items, kind, anchor);
  }

  function pick(item) {
    closeMenu();
    item.run();
  }

  function menusKeys(e) {
    if (!menu || e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const step = e.key === 'ArrowDown' ? 1 : -1;
      menu.index = (menu.index + step + menu.items.length) % menu.items.length;
      markMenu();
    } else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
      if (!e.isTrusted) return;
      pick(menu.items[menu.index]);
    } else if (e.key === 'Escape') {
      closeMenu();
    } else {
      return;
    }
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function agentItems() {
    return L.AGENT_ORDER.map((id) => ({
      label: L.AGENTS[id].label,
      hint: FR ? L.AGENTS[id].hintFr : L.AGENTS[id].hintEn,
      active: state.mode === id,
      run: () => setMode(id),
    }));
  }

  function projectItems() {
    const items = [
      {
        label: t('Changer de dossier…', 'Change folder…'),
        hint: projectPath() || t('Aucun dossier choisi', 'No folder chosen'),
        run: () => pickFolder(),
      },
    ];
    if (state.project) {
      items.push(
        { label: t("Afficher dans l'explorateur", 'Show in file manager'), hint: t('Dossier du projet', 'Project folder'), run: () => revealPath('.') },
        { label: t('Copier le chemin', 'Copy path'), hint: projectPath(), run: () => copyText(projectPath()) },
        {
          label: t('Actualiser le projet', 'Refresh project'),
          hint: t('Relire le dossier et ses changements', 'Reload folder and changes'),
          run: () => refreshProject(true),
        },
      );
    }
    return items;
  }

  // --- Barre supérieure : posée dans l'en-tête natif de 40 px, sans fond propre -----------------

  function buildTopbar() {
    const bar = U.el('header', 'fsw-topbar');
    bar.id = 'fsw-topbar';
    bar.setAttribute('aria-label', t('Barre FS Plus', 'FS Plus bar'));

    const sw = U.el('div', 'fsw-switch');
    sw.setAttribute('role', 'group');
    sw.setAttribute('aria-label', t('Chat, Work, Colocs ou Planifier', 'Chat, Work, Colocs or Planifier'));
    const chatBtn = U.button('Chat', 'fsw-switch-btn', () => {
      leaveColocs();
      leavePlan();
      setMode('off');
    });
    chatBtn.id = 'fsw-mode-chat';
    const workBtn = U.button('Work', 'fsw-switch-btn', () => {
      leaveColocs();
      leavePlan();
      activateWork();
    });
    workBtn.id = 'fsw-mode-work';
    const colocsBtn = U.button('Colocs', 'fsw-switch-btn', () => openColocs());
    colocsBtn.id = 'fsw-mode-colocs';
    const planBtn = U.button('Planifier', 'fsw-switch-btn', () => openPlan());
    planBtn.id = 'fsw-mode-plan';
    sw.append(chatBtn, workBtn, colocsBtn, planBtn);

    const winterBtn = U.iconButton('snowflake', t('Effet hiver', 'Winter effect'), () => toggleWinter(), 'fsw-winter-toggle');
    winterBtn.id = 'fsw-winter-toggle';

    let compBtn = null;
    if (!IS_MAC) {
      compBtn = U.iconButton('pet', t('Compagnon sur le bureau', 'Desktop companion'), () => window.fsWorkCompanion?.open(), 'fsw-comp-toggle');
      compBtn.id = 'fsw-comp-toggle';
    }

    const exportBtn = U.iconButton(
      'download',
      t('Exporter la conversation en Markdown', 'Export conversation as Markdown'),
      () => exportConversation(),
      'fsw-export'
    );
    exportBtn.id = 'fsw-export';
    exportBtn.hidden = true;

    const project = U.button('', 'fsw-chip fsw-project', () => toggleMenu(projectItems(), 'project', project));
    project.setAttribute('aria-haspopup', 'listbox');
    project.title = t("Dossier de travail de l'IA", "AI working folder");
    const folderIcon = U.icon('folder');
    const projectLabel = U.el('span', 'fsw-chip-label');
    const caret = U.icon('chevron', 'fsw-caret');
    project.append(folderIcon, projectLabel, caret);

    const agent = U.button('', 'fsw-chip fsw-agent', () => toggleMenu(agentItems(), 'agent', agent));
    agent.setAttribute('aria-haspopup', 'listbox');
    agent.title = t("Choisir l'agent", 'Choose the agent');
    const agentLabel = U.el('span', 'fsw-chip-label');
    const agentCaret = U.icon('chevron', 'fsw-caret');
    agent.append(agentLabel, agentCaret);

    const tabs = U.el('div', 'fsw-tabs');
    tabs.id = 'fsw-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', t('Sessions Work', 'Work sessions'));

    const status = U.el('div', 'fsw-status');
    status.setAttribute('role', 'status');
    const statusDot = U.el('i', 'fsw-status-dot');
    const statusText = U.el('span', 'fsw-status-text');
    status.append(statusDot, statusText);

    const gitChip = U.button('', 'fsw-chip fsw-git-chip', () => setDock(true, 'changes'));
    gitChip.hidden = true;
    gitChip.title = t('Branche Git et fichiers modifiés — ouvrir Changes', 'Git branch and changed files — open Changes');
    const gitIcon = U.icon('branch');
    const gitLabel = U.el('span', 'fsw-chip-label');
    gitChip.append(gitIcon, gitLabel);

    const stop = U.button('Stop', 'fsw-stop', () => toggleStop());
    stop.id = 'fsw-stop';

    const dockBtn = U.iconButton('panel', t('Afficher ou masquer le panneau', 'Show or hide the panel'), () => setDock(!state.dockOpen), 'fsw-dock-toggle');
    dockBtn.id = 'fsw-dock-toggle';
    dockBtn.setAttribute('aria-controls', 'fsw-dock');

    bar.append(sw, winterBtn, ...(compBtn ? [compBtn] : []), exportBtn, project, agent, tabs, gitChip, status, stop, dockBtn);
    return { bar, chatBtn, workBtn, colocsBtn, planBtn, winter: winterBtn, comp: compBtn, export: exportBtn, project, projectLabel, agent, agentLabel, tabs, git: gitChip, gitLabel, status, statusDot, statusText, stop, dockBtn };
  }

  function drawTabs() {
    if (!ui) return;
    const path = here();
    const sidebar = document.querySelector('[data-sidebar=sidebar]');
    const linkFor = (id) => (id ? sidebar?.querySelector(`a[href*="${id}"]`) : null);
    const nodes = state.tabs.map((tab) => {
      const title = linkFor(CHAT_ID.exec(tab.path)?.[0])?.textContent?.trim();
      if (title) tab.title = title;
      const box = U.el('div', 'fsw-tab');
      box.dataset.on = String(tab.path === path);
      const open = U.button(tab.title || t('Session', 'Session'), 'fsw-tab-open', () => go(tab.path));
      open.title = tab.title || tab.path;
      const close = U.button('×', 'fsw-tab-close', () => {
        state.tabs = state.tabs.filter((x) => x !== tab);
        saveTabs();
        drawTabs();
      });
      close.setAttribute('aria-label', t("Fermer l'onglet (la conversation est gardée)", 'Close tab (conversation is kept)'));
      close.title = close.getAttribute('aria-label');
      box.append(open, close);
      return box;
    });
    const add = U.button('+', 'fsw-tab-new', () => go(state.home));
    add.title = t('Nouvelle session', 'New session');
    add.setAttribute('aria-label', add.title);
    ui.top.tabs.replaceChildren(...nodes, add);
  }

  let lastHref = '';
  function visit() {
    const href = location.href;
    if (href === lastHref) return;
    lastHref = href;
    if (!isWork()) return;
    const path = here();
    if (!CHAT_ID.test(path)) state.home = path;
    else if (!state.tabs.some((x) => x.path === path)) {
      state.tabs = [...state.tabs, { path, title: '' }].slice(-8);
      saveTabs();
    }
    drawTabs();
    clearTimeout(visit.timer);
    visit.timer = setTimeout(() => isWork() && drawTabs(), 3000);
  }

  function go(path) {
    if (path === here()) return;
    const id = CHAT_ID.exec(path)?.[0];
    const sidebar = document.querySelector('[data-sidebar=sidebar]');
    const link = id
      ? sidebar?.querySelector(`a[href*="${id}"]`)
      : sidebar?.querySelector(`a[href="${CSS.escape(path)}"]`);
    if (link) link.click();
    else location.assign(path);
  }

  // --- Panneau latéral -------------------------------------------------------------------------

  function tabDefs() {
    const defs = [
      { id: 'activity', label: 'Activity', icon: 'activity', title: t("Activité de l'IA et des sous-agents", 'AI and sub-agent activity') },
      { id: 'changes', label: 'Changes', icon: 'changes', title: t('Fichiers modifiés', 'Modified files') },
      { id: 'files', label: 'Files', icon: 'files', title: t('Fichiers du projet', 'Project files') },
      { id: 'actions', label: 'Actions', icon: 'actions', title: t("Actions de l'IA", 'AI actions') },
      { id: 'agents', label: 'Agents', icon: 'users', title: t('Sous-agents', 'Sub-agents') },
      { id: 'terminal', label: 'Terminal', icon: 'terminal', title: t('Commandes du projet', 'Project commands') },
    ];
    if (!IS_MAC) defs.push({ id: 'browse', label: 'Browse', icon: 'browse', title: t('Navigateur intégré', 'Built-in browser') });
    return defs;
  }

  /// Onglets visibles du panneau, dans l'ordre, pour les raccourcis Alt+1 … Alt+N.
  function dockTabOrder() {
    return tabDefs().filter((def) => def.id !== 'agents' || state.mode === 'equipe');
  }

  /// Infobulles des onglets avec leur raccourci (Alt+1, Alt+2…).
  function applyDockShortcuts() {
    if (!ui) return;
    const order = dockTabOrder();
    for (const btn of ui.dock.tabs.querySelectorAll('.fsw-dtab')) {
      const index = order.findIndex((def) => def.id === btn.dataset.tab);
      const base = btn.dataset.title || '';
      btn.title = index >= 0 ? `${base} (Alt+${index + 1})` : base;
    }
  }

  function buildDock() {
    const dock = U.el('aside', 'fsw-dock');
    dock.id = 'fsw-dock';
    dock.hidden = true;
    dock.setAttribute('aria-label', t('Panneau Work', 'Work panel'));

    const grip = U.el('div', 'fsw-grip');
    grip.id = 'fsw-grip';
    grip.title = t('Glisser pour élargir le panneau', 'Drag to resize the panel');
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'vertical');
    grip.setAttribute('aria-label', t('Largeur du panneau', 'Panel width'));
    grip.tabIndex = 0;
    grip.addEventListener('pointerdown', (e) => {
      if (!e.isTrusted || e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startW = state.dockWidth;
      const move = (ev) => {
        const next = clamp(startW + (startX - ev.clientX), 340, 560);
        state.dockWidth = next;
        applyDockWidth();
        applyHome();
      };
      const up = (ev) => {
        grip.releasePointerCapture?.(ev.pointerId);
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        applyHome();
        saveUi();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
    grip.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (!e.isTrusted) return;
      state.dockWidth = clamp(state.dockWidth + (e.key === 'ArrowLeft' ? 20 : -20), 340, 560);
      applyDockWidth();
      applyHome();
      saveUi();
      e.preventDefault();
    });

    const head = U.el('div', 'fsw-dock-head');
    const tabs = U.el('div', 'fsw-dock-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', t('Panneau Work', 'Work panel'));
    for (const def of tabDefs()) {
      const btn = U.button('', 'fsw-dtab', () => setDock(true, def.id), { title: def.title });
      btn.dataset.tab = def.id;
      btn.dataset.title = def.title;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', 'false');
      btn.append(U.icon(def.icon), U.el('span', '', def.label));
      const count = U.el('i', 'fsw-tab-count');
      count.hidden = true;
      btn.append(count);
      tabs.append(btn);
    }
    const close = U.iconButton('close', t('Fermer le panneau', 'Close panel'), () => setDock(false));
    head.append(tabs, close);

    const body = U.el('div', 'fsw-dock-body');
    const views = {};
    for (const def of tabDefs()) {
      const view = U.el('section', 'fsw-view');
      view.id = `fsw-view-${def.id}`;
      view.dataset.view = def.id;
      view.setAttribute('role', 'tabpanel');
      view.setAttribute('aria-label', def.title);
      view.hidden = true;
      views[def.id] = view;
      body.append(view);
    }

    dock.append(grip, head, body);
    return { dock, head, tabs, views, grip, body };
  }

  function applyDockWidth() {
    document.documentElement.style.setProperty('--fsw-dock-w', `${state.dockWidth}px`);
  }

  // --- Changes ---------------------------------------------------------------------------------

  let changesTurn = 0;
  let changesLoading = false;
  const gitInfo = { path: '', branch: '', turn: 0 };

  function aiEdits() {
    const found = new Map();
    for (const step of state.steps) {
      if (step.state !== 'done' || !L.EDITORS.has(step.name)) continue;
      const path = String(step.args.path ?? '').replaceAll('\\', '/');
      if (!path) continue;
      const lines = diffOfStep(step) ?? [];
      const stats = L.diffStats(lines);
      const item = found.get(path) ?? {
        path,
        state: step.existed === false ? 'U' : 'M',
        added: 0,
        removed: 0,
        lines: [],
        ai: true,
      };
      item.added += stats.added;
      item.removed += stats.removed;
      item.lines.push(...lines);
      found.set(path, item);
    }
    return [...found.values()].map((item) => ({
      ...item,
      load: async () => ({ lines: item.lines }),
    }));
  }

  function diffOfStep(step) {
    if (step.name === 'edit_file') {
      return L.diffLines(String(step.args.old_text ?? ''), String(step.args.new_text ?? ''));
    }
    if (step.name === 'write_file') {
      if (step.existed !== false && typeof step.before !== 'string') return null;
      return L.diffLines(typeof step.before === 'string' ? step.before : '', String(step.args.content ?? ''));
    }
    return null;
  }

  function stateLabel(code) {
    const map = { M: t('modifié', 'modified'), U: t('nouveau', 'new'), A: t('ajouté', 'added'), D: t('supprimé', 'deleted'), R: t('renommé', 'renamed'), C: t('copié', 'copied') };
    return map[code] ?? code;
  }

  function updateChangeBadges() {
    if (!ui) return;
    const act = ui.dock.tabs.querySelector('.fsw-dtab[data-tab=activity]');
    if (act) act.dataset.busy = String(activityBusy());
    const btn = ui.dock.tabs.querySelector('.fsw-dtab[data-tab=changes] .fsw-tab-count');
    if (btn) {
      btn.textContent = state.changes.length ? String(state.changes.length) : '';
      btn.hidden = !state.changes.length;
    }
    const abtn = ui.dock.tabs.querySelector('.fsw-dtab[data-tab=actions] .fsw-tab-count');
    if (abtn) {
      const n = recentSteps().length;
      abtn.textContent = n ? String(n) : '';
      abtn.hidden = !n;
    }
    const gtn = ui.dock.tabs.querySelector('.fsw-dtab[data-tab=agents] .fsw-tab-count');
    if (gtn) {
      const n = teamRunning();
      gtn.textContent = n ? String(n) : '';
      gtn.hidden = !n;
    }
    updateGitChip();
  }

  /// Indicateur Git de la barre du haut : branche et nombre de fichiers modifiés.
  function updateGitChip() {
    if (!ui || !ui.top.git) return;
    const work = isWork() && !colocsOpen() && !planOpen();
    const name = state.project && gitInfo.path === state.project.path ? gitInfo.branch : '';
    const n = state.changes.length;
    const count = n ? (n > 1 ? t(`${n} fichiers`, `${n} files`) : t('1 fichier', '1 file')) : '';
    const text = name ? (count ? `${name} · ${count}` : name) : '';
    ui.top.git.hidden = !work || !text;
    ui.top.gitLabel.textContent = text;
    ui.top.git.title = text
      ? t(`Git : ${text}. Cliquer pour ouvrir l'onglet Changes.`, `Git: ${text}. Click to open the Changes tab.`)
      : t('Branche Git et fichiers modifiés — ouvrir Changes', 'Git branch and changed files — open Changes');
    ui.top.git.setAttribute('aria-label', ui.top.git.title);
  }

  // --- Git : commit, push et pull request depuis l'onglet Changes --------------------------------

  function gitCapture(command, timeoutMs = 90000) {
    return new Promise((resolve) => {
      if (!hasBridge()) {
        resolve({ ok: false, code: null, output: '', error: t('Pont FS Plus indisponible.', 'FS Plus bridge unavailable.') });
        return;
      }
      const id = ++serial;
      const timer = setTimeout(() => {
        if (!gitRuns.delete(id)) return;
        resolve({ ok: false, code: null, output: '', error: t('Délai dépassé.', 'Timed out.') });
      }, timeoutMs);
      gitRuns.set(id, { output: '', resolve, timer });
      native('run', { command }, 'work', id, 60000).catch((e) => {
        const job = gitRuns.get(id);
        if (!job) return;
        gitRuns.delete(id);
        clearTimeout(job.timer);
        resolve({ ok: false, code: null, output: job.output, error: e.message });
      });
    });
  }

  function openExternalUrl(url) {
    if (!/^https:\/\//i.test(url) || !hasBridge()) return;
    const command = IS_MAC ? `open "${url}"` : `start "" "${url}"`;
    native('run', { command }, 'work', null, 60000).catch(() => {});
  }

  function gitBusy(bar, busy) {
    bar.dataset.busy = busy ? '1' : '0';
    for (const btn of bar.querySelectorAll('button')) btn.disabled = busy ? true : btn.dataset.off === '1';
  }

  function gitShow(bar, text, warn) {
    const out = bar.querySelector('.fsw-git-out');
    if (!out) return;
    const clean = L.clip(String(text ?? '').replace(/\r\n?/g, '\n').trim(), 1400);
    out.textContent = clean;
    out.hidden = !clean;
    out.classList.toggle('fsw-problem', Boolean(warn));
  }

  function buildGitBar(hasChanges) {
    const bar = U.el('div', 'fsw-git-bar');
    bar.dataset.busy = '0';
    const input = U.el('input', 'fsw-git-input');
    input.type = 'text';
    input.placeholder = t('Message du commit', 'Commit message');
    input.setAttribute('aria-label', t('Message du commit', 'Commit message'));
    input.maxLength = 200;
    input.spellcheck = false;
    const commit = U.button(t('Commit', 'Commit'), 'fsw-btn fsw-git-btn', () => gitCommit(bar, input));
    commit.dataset.off = hasChanges ? '0' : '1';
    commit.disabled = !hasChanges;
    if (!hasChanges) input.disabled = true;
    const push = U.button('Push', 'fsw-btn fsw-git-btn', () => gitPush(bar));
    const pr = U.button(t('Créer une PR', 'Create PR'), 'fsw-btn fsw-git-btn', () => gitPullRequest(bar));
    const out = U.el('pre', 'fsw-git-out');
    out.hidden = true;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && !commit.disabled) {
        e.preventDefault();
        gitCommit(bar, input);
      }
    });
    bar.append(input, commit, push, pr, out);
    return bar;
  }

  async function gitCommit(bar, input) {
    if (bar.dataset.busy === '1') return;
    gitBusy(bar, true);
    gitShow(bar, t('Commit en cours…', 'Committing…'));
    const message = L.gitCommitMessage(input.value, t('Mise à jour depuis FS Plus', 'Update from FS Plus'));
    const res = await gitCapture(`git add -A && git commit -m "${message}"`);
    gitBusy(bar, false);
    if (res.ok) {
      input.value = '';
      toast(t('Commit créé', 'Commit created'), 'ok');
      gitShow(bar, res.output || t('Commit créé.', 'Commit created.'));
      showChanges();
    } else {
      toast(t('Le commit a échoué.', 'Commit failed.'), 'error');
      gitShow(bar, res.error || res.output || t('Le commit a échoué.', 'Commit failed.'), true);
    }
  }

  async function gitPush(bar) {
    if (bar.dataset.busy === '1') return;
    gitBusy(bar, true);
    gitShow(bar, t('Envoi vers le dépôt distant…', 'Pushing to remote…'));
    const res = await gitCapture('git push');
    gitBusy(bar, false);
    if (res.ok) {
      toast(t('Envoyé sur le dépôt distant', 'Pushed to remote'), 'ok');
      gitShow(bar, res.output || t('Envoyé.', 'Pushed.'));
    } else {
      toast(t("L'envoi a échoué.", 'Push failed.'), 'error');
      gitShow(bar, res.error || res.output || t("L'envoi a échoué.", 'Push failed.'), true);
    }
  }

  async function gitPullRequest(bar) {
    if (bar.dataset.busy === '1') return;
    gitBusy(bar, true);
    gitShow(bar, t('Préparation de la pull request…', 'Preparing pull request…'));
    const [remote, head] = await Promise.all([
      gitCapture('git remote get-url origin'),
      gitCapture('git rev-parse --abbrev-ref HEAD'),
    ]);
    const repo = remote.ok ? L.githubRepoFromRemote(remote.output) : '';
    const branch = head.ok ? head.output.trim().split('\n').pop().trim() : '';
    gitBusy(bar, false);
    if (!repo) {
      const error = t(
        "Aucun dépôt GitHub « origin » trouvé dans ce projet.",
        'No GitHub "origin" remote found in this project.'
      );
      toast(error, 'error');
      gitShow(bar, error, true);
      return;
    }
    if (!branch || branch === 'HEAD') {
      const error = t('Impossible de trouver la branche actuelle.', 'Could not find the current branch.');
      toast(error, 'error');
      gitShow(bar, error, true);
      return;
    }
    const url = L.compareUrl(remote.output, branch);
    if (!url) {
      const error = t('Impossible de préparer la pull request.', 'Could not prepare the pull request.');
      toast(error, 'error');
      gitShow(bar, error, true);
      return;
    }
    openExternalUrl(url);
    gitShow(bar, url);
    toast(t('Pull request ouverte dans le navigateur', 'Pull request opened in the browser'), 'ok');
  }

  async function showChanges() {
    const view = ui?.views.changes;
    if (!view) return;
    if (!state.project) {
      view.replaceChildren(
        U.empty('changes', t('Aucun dossier de travail', 'No working folder'), t('Choisis un dossier de projet pour voir les fichiers modifiés.', 'Choose a project folder to see modified files.')),
      );
      state.changes = [];
      updateChangeBadges();
      return;
    }
    const mine = ++changesTurn;
    changesLoading = true;
    let items;
    let warning = '';
    try {
      const res = await native('changes');
      const list = Array.isArray(res) ? res : res && Array.isArray(res.files) ? res.files : null;
      if (!list) throw new Error(res?.error || t('Réponse inattendue.', 'Unexpected answer.'));
      items = list.map((i) => ({
        path: String(i.path ?? ''),
        state: L.stateFromChange(i.state),
        added: Number.isFinite(i.added) ? i.added : 0,
        removed: Number.isFinite(i.removed) ? i.removed : 0,
        load: async () => {
          const d = await native('diff', { path: i.path });
          if (d && d.binary) return { binary: true };
          let lines = null;
          if (d && typeof d.diff === 'string') lines = L.patchLines(d.diff) ?? L.diffLines('', d.diff);
          else if (typeof d === 'string') lines = L.patchLines(d) ?? L.diffLines('', d);
          else if (d && (typeof d.before === 'string' || typeof d.after === 'string' || d.before === null || d.after === null)) {
            lines = L.diffLines(d.before ?? '', d.after ?? '');
          }
          if (!lines) lines = L.diffLines('', '');
          return { lines, truncated: Boolean(d?.truncated) };
        },
      }));
    } catch (e) {
      const notGit = /not a git repository/i.test(String(e?.message ?? ''));
      warning = notGit
        ? t(
            "Ce dossier n'est pas un dépôt Git. Seules les modifications de l'IA sont listées.",
            'This folder is not a Git repository. Only AI edits are listed.',
          )
        : t(
            `Git indisponible (${e.message}). Seules les modifications de l'IA sont listées.`,
            `Git unavailable (${e.message}). Only AI edits are listed.`,
          );
      items = aiEdits();
    }
    if (!ui || mine !== changesTurn) return;
    changesLoading = false;
    state.changes = items.map((i) => ({ path: i.path, state: i.state, added: i.added, removed: i.removed }));
    updateChangeBadges();
    if (state.dockTab === 'files' && state.filesCache) showFiles();
    const opened = new Set([...view.querySelectorAll('details[open]')].map((d) => d.dataset.path));
    const total = (key) => items.reduce((sum, i) => sum + (i[key] || 0), 0);
    const countLabel = (shown, query) =>
      query.trim()
        ? t(`${shown} fichier${shown > 1 ? 's' : ''} sur ${items.length}`, `${shown} file${shown > 1 ? 's' : ''} of ${items.length}`)
        : t(`${shown} fichier${shown > 1 ? 's' : ''}`, `${shown} file${shown > 1 ? 's' : ''}`);
    const head = U.el('div', 'fsw-view-head');
    const title = U.el('b', '', countLabel(items.length, ''));
    head.append(title, U.plusMinus(total('added'), total('removed')));
    if (items.length) {
      head.append(
        U.iconButton('copy', t('Copier la liste des fichiers modifiés', 'Copy changed file list'), () => {
          const text = L.changesListText(items);
          if (text) copyText(text);
        }, 'fsw-collapse'),
      );
    }
    head.append(U.iconButton('reload', t('Actualiser', 'Refresh'), () => showChanges(), 'fsw-collapse'));
    const frag = document.createDocumentFragment();
    frag.append(head);
    if (warning) frag.append(U.note(warning));
    else frag.append(buildGitBar(items.length > 0));
    if (!items.length) {
      frag.append(
        warning
          ? U.empty('changes', t("Aucune modification de l'IA", 'No AI edits yet'), t('Les modifications apparaîtront ici.', 'Edits will appear here.'))
          : U.empty('changes', t('Aucun changement', 'No changes'), t('Le projet correspond au dernier commit.', 'The project matches the last commit.')),
      );
      view.replaceChildren(frag);
      return;
    }
    const boxes = [];
    for (const item of items) {
      const box = U.el('details', 'fsw-change');
      box.dataset.path = item.path;
      const headLine = U.el('summary', 'fsw-change-head');
      const badge = U.el('span', 'fsw-badge', item.state);
      badge.dataset.state = item.state;
      badge.title = stateLabel(item.state);
      const name = item.path.slice(item.path.lastIndexOf('/') + 1);
      const dir = item.path.slice(0, item.path.lastIndexOf('/') + 1);
      headLine.append(badge, U.el('b', '', name), U.el('span', 'fsw-muted fsw-change-dir', dir), U.plusMinus(item.added, item.removed));
      if (item.ai) headLine.append(U.el('em', 'fsw-chip-mini', t('IA', 'AI')));
      headLine.title = item.path;
      box.append(headLine);
      const bodyBox = U.el('div', 'fsw-diff-wrap');
      box.append(bodyBox);
      box.addEventListener('toggle', async () => {
        if (!box.open) return;
        if (box.dataset.loaded === '1' || box.dataset.loading === '1') return;
        box.dataset.loading = '1';
        bodyBox.append(U.note(t('Chargement…', 'Loading…')));
        try {
          const result = await item.load();
          bodyBox.replaceChildren();
          if (result?.binary) bodyBox.append(U.note(t('Fichier binaire : aperçu impossible.', 'Binary file: no preview.')));
          else {
            const lines = result?.lines ?? [];
            const patch = L.patchText(item.path, lines);
            if (patch) {
              const meta = U.el('div', 'fsw-diff-meta');
              meta.append(U.button(t('Copier le diff', 'Copy diff'), 'fsw-btn fsw-mini', () => copyText(patch)));
              bodyBox.append(meta);
            }
            bodyBox.append(
              U.diffView(lines, {
                empty: t('Aucune différence.', 'No difference.'),
                hidden: t('… {n} lignes masquées', '… {n} lines hidden'),
              }),
            );
            if (result?.truncated) bodyBox.append(U.note(t('Fichier tronqué : seule une partie est affichée.', 'File truncated: only a part is shown.')));
          }
          box.dataset.loaded = '1';
        } catch (e) {
          bodyBox.replaceChildren(U.note(e.message, true));
        }
        box.dataset.loading = '0';
      });
      if (opened.has(item.path)) box.open = true;
      boxes.push({ box, path: item.path });
    }
    const tools = U.el('div', 'fsw-list-tools');
    const empty = U.note(t('Aucun fichier ne correspond au filtre.', 'No file matches the filter.'));
    empty.hidden = true;
    let field = null;
    const applyFilter = () => {
      const query = field ? field.input.value : '';
      let shown = 0;
      for (const entry of boxes) {
        const hit = L.matchesQuery(entry.path, query);
        entry.box.hidden = !hit;
        if (hit) shown++;
      }
      empty.hidden = shown > 0;
      title.textContent = countLabel(shown, query);
    };
    field = filterField(t('Filtrer les fichiers modifiés…', 'Filter changed files…'), applyFilter);
    const setOpen = (open) => {
      for (const entry of boxes) {
        if (open && entry.box.hidden) continue;
        if (entry.box.open !== open) entry.box.open = open;
      }
    };
    tools.append(
      field.wrap,
      U.iconButton('expand', t('Tout déplier', 'Expand all'), () => setOpen(true), 'fsw-collapse'),
      U.iconButton('collapse', t('Tout replier', 'Collapse all'), () => setOpen(false), 'fsw-collapse'),
    );
    frag.append(tools, empty);
    view.replaceChildren(frag);
    applyFilter();
  }

  // --- Files -----------------------------------------------------------------------------------

  async function loadFiles(force) {
    if (!state.project) return [];
    if (!force && state.filesCache && Date.now() - state.filesAt < 30000) return state.filesCache;
    const list = await native('files');
    const paths = Array.isArray(list) ? list.filter((p) => typeof p === 'string') : [];
    state.filesCache = paths;
    state.filesAt = Date.now();
    return paths;
  }

  function buildTree(paths) {
    const root = { folders: new Map(), files: [] };
    for (const path of paths) {
      let at = root;
      const parts = path.split('/');
      for (let i = 0; i < parts.length - 1; i++) {
        if (!at.folders.has(parts[i])) at.folders.set(parts[i], { folders: new Map(), files: [] });
        at = at.folders.get(parts[i]);
      }
      at.files.push(path);
    }
    return root;
  }

  /// Ligne de fichier : bouton d'ouverture + bouton « Copier le chemin ». `pad` : retrait en px.
  function fileRow(path, label, pad) {
    const row = U.el('div', 'fsw-file-row');
    const line = U.button('', 'fsw-file', () => openFile(path));
    if (Number.isFinite(pad)) line.style.paddingLeft = `${pad + 14}px`;
    line.title = path;
    line.append(U.icon('file', 'fsw-file-icon'), U.el('span', '', label));
    const info = state.changes.find((c) => c.path === path);
    if (info) {
      const badge = U.el('em', '', info.state);
      badge.dataset.state = info.state;
      badge.title = stateLabel(info.state);
      line.append(badge);
    }
    row.append(line, copyPathButton(path, 'fsw-copy-path fsw-file-copy'));
    return row;
  }

  function branch(tree, depth, prefix = '') {
    const nodes = [];
    const pad = 8 + depth * 14;
    for (const [name, child] of [...tree.folders].sort((a, b) => a[0].localeCompare(b[0]))) {
      const path = prefix ? `${prefix}/${name}` : name;
      const box = U.el('details', 'fsw-folder');
      const head = U.el('summary', '');
      head.style.paddingLeft = `${pad}px`;
      head.append(U.el('span', 'fsw-folder-name', name), copyPathButton(path, 'fsw-copy-path fsw-folder-copy'));
      box.append(head);
      box.addEventListener('toggle', () => {
        if (box.open && box.children.length === 1) box.append(...branch(child, depth + 1, path));
      });
      nodes.push(box);
    }
    for (const path of tree.files) {
      nodes.push(fileRow(path, path.slice(path.lastIndexOf('/') + 1), pad));
    }
    return nodes;
  }

  async function showFiles() {
    const view = ui?.views.files;
    if (!view) return;
    if (!state.project) {
      view.replaceChildren(U.empty('files', t('Aucun dossier de travail', 'No working folder'), t('Choisis un dossier pour parcourir ses fichiers.', 'Choose a folder to browse its files.')));
      return;
    }
    const head = U.el('div', 'fsw-view-head');
    head.append(U.el('b', '', state.project.name));
    head.append(U.iconButton('reload', t('Actualiser', 'Refresh'), () => showFiles(), 'fsw-collapse'));
    const listBox = U.el('div', 'fsw-file-list');
    let draw = () => {};
    const field = filterField(t('Filtrer les fichiers…', 'Filter files…'), () => draw());
    view.replaceChildren(head, field.wrap, listBox);
    listBox.append(U.note(t('Chargement…', 'Loading…')));
    let paths;
    try {
      paths = await loadFiles(false);
    } catch (e) {
      listBox.replaceChildren(U.note(e.message, true));
      return;
    }
    if (!view.isConnected) return;
    const tree = buildTree(paths);
    draw = () => {
      const query = field.input.value;
      if (query.trim()) {
        const hits = L.filterPaths(paths, query);
        if (!hits.length) {
          listBox.replaceChildren(U.note(t('Aucun fichier ne correspond.', 'No file matches.')));
          return;
        }
        listBox.replaceChildren(...hits.map((path) => fileRow(path, path)));
        listBox.append(
          U.note(
            t(
              `${hits.length} fichier${hits.length > 1 ? 's' : ''} trouvé${hits.length > 1 ? 's' : ''}`,
              `${hits.length} file${hits.length > 1 ? 's' : ''} found`,
            ),
          ),
        );
      } else {
        const nodes = branch(tree, 0, '');
        if (!nodes.length) listBox.replaceChildren(U.empty('files', t('Dossier vide', 'Empty folder'), t('Aucun fichier lisible ici.', 'No readable file here.')));
        else listBox.replaceChildren(...nodes);
        if (paths.length >= MAX_FILES) listBox.append(U.note(t('Projet très grand : 5 000 fichiers affichés au plus.', 'Very large project: at most 5,000 files shown.')));
      }
    };
    draw();
  }

  async function openFile(path) {
    const view = ui?.views.files;
    if (!view) return;
    const head = U.el('div', 'fsw-view-head fsw-file-preview-head');
    const back = U.iconButton('back', t('Retour aux fichiers', 'Back to files'), () => showFiles(), 'fsw-collapse');
    const title = U.el('b', 'fsw-path', path);
    title.title = path;
    head.append(back, title);
    head.append(U.iconButton('copy', t('Copier le chemin', 'Copy path'), () => copyText(path), 'fsw-collapse'));
    head.append(U.iconButton('external', t("Afficher dans l'explorateur", 'Show in file manager'), () => revealPath(path), 'fsw-collapse'));
    const content = U.el('div', 'fsw-file-content');
    view.replaceChildren(head, content);
    content.append(U.note(t('Chargement…', 'Loading…')));
    try {
      const answer = await native('read', { path });
      let text = null;
      let binary = false;
      let truncated = false;
      if (typeof answer === 'string') text = answer;
      else if (answer && typeof answer === 'object') {
        text = typeof answer.text === 'string' ? answer.text : null;
        binary = Boolean(answer.binary);
        truncated = Boolean(answer.truncated);
      }
      if (binary || text === null) {
        content.replaceChildren(
          U.empty('file', t('Aperçu impossible', 'Cannot preview'), t("Ce fichier n'est pas du texte ou il est trop gros.", 'This file is not text or is too large.')),
        );
        return;
      }
      content.replaceChildren(
        U.codeView(text, { hidden: t('… {n} lignes masquées', '… {n} lines hidden') }),
      );
      if (truncated) content.append(U.note(t('Fichier tronqué : seule une partie est affichée.', 'File truncated: only a part is shown.')));
    } catch (e) {
      content.replaceChildren(U.note(e.message, true));
    }
  }

  function revealPath(path) {
    if (!state.project) {
      toast(t('Aucun dossier de travail.', 'No working folder.'), 'error');
      return;
    }
    native('reveal', { path }).catch((e) => toast(e.message, 'error'));
  }

  // --- Actions ---------------------------------------------------------------------------------

  let actionFilter = 'all';
  const openSteps = new Set();
  const openActivity = new Set();
  const stepLines = new Map();

  function renderActions() {
    const view = ui?.views.actions;
    if (!view) return;
    const list = U.el('div', 'fsw-actions-list');
    const recent = recentSteps();
    const all = state.steps;
    const shown = all.filter((step) => {
      if (actionFilter === 'files') return L.EDITORS.has(step.name);
      if (actionFilter === 'ok') return step.state === 'done';
      if (actionFilter === 'failed') return step.state === 'failed' || step.state === 'blocked';
      if (actionFilter === 'problems') return ['failed', 'blocked'].includes(step.state) || Boolean(step.problem);
      return true;
    });
    for (const step of [...shown].reverse()) {
      const box = U.el('details', 'fsw-step');
      box.dataset.state = step.state;
      if (step.old) box.dataset.old = 'true';
      if (openSteps.has(step.id)) box.open = true;
      const head = U.el('summary', 'fsw-step-head');
      head.append(U.icon(stepIcon(step), `fsw-step-icon fsw-icon-${step.state}`));
      head.append(U.el('b', '', labelOfStep(step.name)));
      const target = String(step.args?.command ?? step.args?.path ?? step.args?.query ?? step.args?.role ?? step.args?.text ?? '');
      if (target) head.append(U.el('span', 'fsw-step-target', L.clip(target, 160)));
      head.append(U.el('em', 'fsw-chip-mini', step.agent || 'Work'));
      if (step.startedAt && step.endedAt) head.append(U.el('small', 'fsw-muted', L.formatDuration(step.endedAt - step.startedAt)));
      box.append(head);
      const body = U.el('div', 'fsw-step-body');
      box.append(body);
      if (step.problem) body.append(U.note(step.problem, true));
      const lines = stepLines.get(step.id) ?? diffOfStep(step) ?? null;
      if (lines) {
        const stats = L.diffStats(lines);
        const bar = U.el('div', 'fsw-step-meta');
        bar.append(U.plusMinus(stats.added, stats.removed));
        body.append(bar, U.diffView(lines, { empty: t('Aucune différence.', 'No difference.'), hidden: t('… {n} lignes masquées', '… {n} lines hidden') }));
      } else if (L.EDITORS.has(step.name) && step.name === 'write_file') {
        body.append(U.note(t('Contenu écrit (ancienne version non disponible).', 'Content written (previous version unavailable).')));
      }
      if (step.output) {
        body.append(U.el('pre', 'fsw-output', L.clip(step.output, 6000)));
        body.append(
          U.button(t('Copier la sortie', 'Copy output'), 'fsw-btn fsw-mini fsw-copy-out', () => copyText(step.output)),
        );
      }
      if (undoable(step)) {
        const label = step.existed === false ? t('Annuler (supprime ce nouveau fichier)', 'Undo (deletes this new file)') : t('Annuler cette modification', 'Undo this edit');
        const undoBtn = U.button(label, 'fsw-btn fsw-undo', () => undoStep(step));
        body.append(undoBtn);
      }
      box.addEventListener('toggle', () => {
        if (box.open) openSteps.add(step.id);
        else openSteps.delete(step.id);
      });
      list.append(box);
    }
    const head = U.el('div', 'fsw-view-head');
    head.append(U.el('b', '', t(`Actions (${recent.length})`, `Actions (${recent.length})`)));
    const undoAllBtn = U.button(t('Tout annuler', 'Undo all'), 'fsw-btn fsw-undo-all', () => undoAll());
    undoAllBtn.disabled = !all.some(undoable);
    undoAllBtn.title = t("Remet tous les fichiers modifiés par l'IA dans leur état d'avant", "Restore every file edited by the AI to its previous state");
    head.append(undoAllBtn);
    const clear = U.iconButton('trash', t('Tout effacer', 'Clear all'), () => {
      state.steps = state.steps.filter((s) => s.state === 'running');
      stepLines.clear();
      saveSteps();
      renderActions();
      refresh();
    }, 'fsw-collapse');
    clear.disabled = !all.some((s) => s.state !== 'running');
    head.append(clear);
    const filters = U.el('div', 'fsw-filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', t('Filtrer les actions', 'Filter actions'));
    for (const [id, label] of [
      ['all', t('Tout', 'All')],
      ['files', t('Fichiers', 'Files')],
      ['ok', t('Réussies', 'Succeeded')],
      ['failed', t('Échouées', 'Failed')],
      ['problems', t('Problèmes', 'Problems')],
    ]) {
      const btn = U.button(label, 'fsw-filter-btn', () => {
        actionFilter = id;
        renderActions();
      });
      btn.setAttribute('aria-pressed', String(actionFilter === id));
      btn.dataset.on = String(actionFilter === id);
      filters.append(btn);
    }
    if (!shown.length) {
      view.replaceChildren(
        head,
        filters,
        U.empty(
          'actions',
          all.length ? t('Aucune action pour ce filtre', 'No action for this filter') : t("Aucune action pour l'instant", 'No action yet'),
          t("Les actions de l'IA (lectures, modifications, commandes) s'afficheront ici.", "The AI's actions (reads, edits, commands) will appear here."),
        ),
      );
      return;
    }
    view.replaceChildren(head, filters, list);
  }

  function stepIcon(step) {
    if (step.state === 'done') return 'check';
    if (step.state === 'failed') return 'alert';
    if (step.state === 'blocked') return 'block';
    if (step.state === 'undone') return 'undo';
    return 'dot';
  }

  async function undoStep(step) {
    if (!undoable(step)) return;
    try {
      await native('undo', { snap: step.snap });
      step.state = 'undone';
      step.snap = null;
      step.problem = '';
      toast(t('Modification annulée', 'Edit undone'), 'ok');
      saveSteps();
      renderActions();
      refresh();
      if (state.dockOpen && state.dockTab === 'changes') showChanges();
      if (state.dockOpen && state.dockTab === 'files') showFiles();
      if (state.dockOpen && state.dockTab === 'activity') renderActivity();
    } catch (e) {
      step.problem = e.message;
      renderActions();
    }
  }

  function undoLast() {
    const step = [...state.steps].reverse().find(undoable);
    if (!step) {
      toast(t('Rien à annuler.', 'Nothing to undo.'));
      return;
    }
    if (!state.dockOpen) setDock(true, 'actions');
    undoStep(step);
  }

  // Remet d'un coup tous les fichiers encore annulables dans leur état d'avant l'action de l'IA.
  async function undoAll() {
    const steps = [...state.steps].reverse().filter(undoable);
    if (!steps.length) {
      toast(t('Rien à annuler.', 'Nothing to undo.'));
      return;
    }
    let done = 0;
    let failed = 0;
    for (const step of steps) {
      try {
        await native('undo', { snap: step.snap });
        step.state = 'undone';
        step.snap = null;
        step.problem = '';
        done++;
      } catch (e) {
        step.problem = e.message;
        failed++;
      }
    }
    saveSteps();
    renderActions();
    refresh();
    if (state.dockOpen && state.dockTab === 'changes') showChanges();
    if (state.dockOpen && state.dockTab === 'files') showFiles();
    if (state.dockOpen && state.dockTab === 'activity') renderActivity();
    if (failed) {
      toast(
        t(`${done} modification(s) annulée(s), ${failed} impossible(s).`, `${done} edit(s) undone, ${failed} failed.`),
        'error'
      );
    } else {
      toast(t(`${done} modification(s) annulée(s).`, `${done} edit(s) undone.`), 'ok');
    }
  }

  // --- Terminal (lanceur de commandes) ---------------------------------------------------------

  const term = {
    out: null,
    input: null,
    prompt: null,
    stopBtn: null,
    clearBtn: null,
    headerPath: null,
    running: null,
    blocks: new Map(),
    history: store.get('term-history', []) || [],
    histIndex: null,
  };
  if (!Array.isArray(term.history)) term.history = [];
  term.history = term.history.filter((x) => typeof x === 'string').slice(-100);

  function buildTerminalView() {
    const view = U.el('div', 'fsw-term');
    const toolbar = U.el('div', 'fsw-view-head fsw-term-toolbar');
    const cwd = U.el('span', 'fsw-muted fsw-term-cwd', projectName() || t('Aucun dossier', 'No folder'));
    cwd.title = projectPath();
    term.headerPath = cwd;
    const copyOut = U.iconButton('copy', t('Copier la sortie', 'Copy output'), () => copyTerminal(), 'fsw-collapse');
    const clear = U.iconButton('trash', t('Effacer la sortie', 'Clear output'), () => clearTerminal(), 'fsw-collapse');
    const stop = U.button(t('Stop', 'Stop'), 'fsw-btn fsw-term-stop', () => stopRun());
    stop.disabled = true;
    term.clearBtn = clear;
    term.stopBtn = stop;
    toolbar.append(cwd, copyOut, clear, stop);
    const out = U.el('div', 'fsw-term-out');
    out.tabIndex = 0;
    out.setAttribute('role', 'log');
    out.setAttribute('aria-live', 'polite');
    out.dataset.empty = t("Tape une commande ci-dessous. La sortie s'affichera ici.", 'Type a command below. Output will appear here.');
    const row = U.el('div', 'fsw-term-row');
    const prompt = U.el('span', 'fsw-term-prompt', `${projectName() || 'projet'} ›`);
    const input = U.el('input', 'fsw-term-input');
    input.placeholder = t('Tape une commande, puis Entrée', 'Type a command, then Enter');
    input.setAttribute('aria-label', t('Commande', 'Command'));
    input.spellcheck = false;
    input.autocomplete = 'off';
    row.append(prompt, input);
    view.append(toolbar, out, row);
    term.out = out;
    term.input = input;
    term.prompt = prompt;
    input.addEventListener('keydown', (e) => {
      if (!e.isTrusted || e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        const command = input.value.trim();
        if (!command) return;
        input.value = '';
        term.histIndex = null;
        startRun(command);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        if (!term.history.length) return;
        e.preventDefault();
        if (e.key === 'ArrowUp') term.histIndex = term.histIndex === null ? term.history.length - 1 : Math.max(0, term.histIndex - 1);
        else term.histIndex = term.histIndex === null ? term.history.length : Math.min(term.history.length, term.histIndex + 1);
        input.value = term.histIndex !== null && term.histIndex < term.history.length ? term.history[term.histIndex] : '';
      } else if (e.key === 'c' && e.ctrlKey && term.running) {
        e.preventDefault();
        stopRun();
      } else if (e.key === 'l' && e.ctrlKey) {
        e.preventDefault();
        clearTerminal();
      }
    });
    return view;
  }

  function terminalFocus() {
    term.input?.focus();
  }

  function updateTerminalControls() {
    if (!term.stopBtn) return;
    term.stopBtn.disabled = !term.running;
    term.stopBtn.textContent = term.running ? t('Arrêter', 'Stop') : t('Stop', 'Stop');
    if (term.headerPath) {
      term.headerPath.textContent = projectName() || t('Aucun dossier', 'No folder');
      term.headerPath.title = projectPath();
    }
    if (term.prompt) term.prompt.textContent = `${projectName() || 'projet'} ›`;
  }

  function clearTerminal() {
    term.blocks.clear();
    term.out?.replaceChildren();
  }

  function copyTerminal() {
    const text = term.out ? (term.out.innerText || term.out.textContent || '').trim() : '';
    if (!text) {
      toast(t('Rien à copier : la sortie est vide.', 'Nothing to copy: output is empty.'), 'info');
      return;
    }
    copyText(text);
  }

  function appendBlock(command, id) {
    const out = term.out;
    if (!out) return null;
    const block = U.el('div', 'fsw-term-block');
    block.dataset.state = 'running';
    const head = U.el('div', 'fsw-term-cmd');
    head.append(U.el('span', 'fsw-term-prompt', `${projectName() || 'projet'} ›`), U.el('code', '', command));
    head.append(
      U.iconButton('play', t('Relancer cette commande', 'Run this command again'), () => startRun(command), 'fsw-collapse fsw-term-again'),
    );
    const pre = U.el('pre', 'fsw-term-text');
    const foot = U.el('div', 'fsw-term-foot', t('En cours…', 'Running…'));
    block.append(head, pre, foot);
    out.append(block);
    // Garde la sortie bornée : on retire les plus anciens blocs terminés.
    while (out.children.length > 40) {
      const first = out.firstElementChild;
      if (!first || first === block) break;
      const oldId = first.dataset.run;
      first.remove();
      if (oldId) term.blocks.delete(oldId);
      if (out.textContent.length <= 120000) break;
    }
    const entry = { command, text: '', node: block, pre, foot, id };
    term.blocks.set(id, entry);
    const nearBottom = out.scrollHeight - out.scrollTop - out.clientHeight < 60;
    if (nearBottom) out.scrollTop = out.scrollHeight;
    return entry;
  }

  function startRun(command) {
    if (term.running) {
      toast(t('Une commande tourne déjà : arrête-la d\'abord.', 'A command is already running: stop it first.'), 'error');
      return;
    }
    if (!state.project) {
      toast(t("Choisis d'abord un dossier de travail.", 'Choose a working folder first.'), 'error');
      return;
    }
    if (!hasBridge()) {
      toast(t('Pont FS Plus indisponible.', 'FS Plus bridge unavailable.'), 'error');
      return;
    }
    const id = ++serial;
    term.history = [...term.history, command].slice(-100);
    store.set('term-history', term.history);
    const entry = appendBlock(command, id);
    if (!entry) return;
    entry.node.dataset.run = String(id);
    term.running = id;
    updateTerminalControls();
    runs.set(id, { entry, done: false });
    native('run', { command }, 'work', id, 60000).catch((e) => {
      finishRun(id, { code: null, killed: false, error: e.message });
    });
  }

  function appendRun(id, data) {
    const run = runs.get(id);
    if (!run) return;
    const text = L.cleanAnsi(data);
    if (!text) return;
    run.entry.text = L.clip(run.entry.text + text, 200000);
    run.entry.pre.textContent = run.entry.text;
    const out = term.out;
    if (out && out.scrollHeight - out.scrollTop - out.clientHeight < 80) out.scrollTop = out.scrollHeight;
  }

  function finishRun(id, info) {
    const run = runs.get(id);
    if (!run || run.done) return;
    run.done = true;
    runs.delete(id);
    const entry = run.entry;
    const killed = Boolean(info.killed);
    const code = info.code;
    let failed = false;
    if (info.error) {
      entry.foot.textContent = info.error;
      entry.foot.className = 'fsw-term-foot fsw-problem';
      entry.node.dataset.state = 'failed';
      failed = true;
    } else if (killed) {
      entry.foot.textContent = t('Arrêtée', 'Stopped');
      entry.node.dataset.state = 'stopped';
    } else if (code === 0) {
      entry.foot.textContent = `${t('Terminé', 'Done')} · ${L.formatDuration(info.duration_ms)}`;
      entry.node.dataset.state = 'done';
    } else {
      entry.foot.textContent = `${t('Code', 'Exit code')} ${code ?? '?'}${info.duration_ms ? ` · ${L.formatDuration(info.duration_ms)}` : ''}`;
      entry.node.dataset.state = 'failed';
      entry.foot.classList.add('fsw-problem');
      failed = true;
    }
    if (term.running === id) term.running = null;
    updateTerminalControls();
    if (failed) toast(t('La commande a échoué.', 'Command failed.'), 'error');
  }

  function onRunEvent(msg) {
    const id = msg.run;
    const git = gitRuns.get(id);
    if (git) {
      if (msg.done === true) {
        gitRuns.delete(id);
        clearTimeout(git.timer);
        git.resolve({
          ok: !msg.killed && msg.code === 0,
          code: msg.code,
          killed: Boolean(msg.killed),
          output: git.output,
          error: '',
        });
      } else if (typeof msg.data === 'string') {
        git.output = L.clip(git.output + L.cleanAnsi(msg.data), 200000);
      }
      return;
    }
    if (msg.done === true) finishRun(id, msg);
    else if (typeof msg.data === 'string') appendRun(id, msg.data);
  }

  function stopRun() {
    if (!term.running) return;
    const id = term.running;
    native('kill', { run: id }).catch((e) => toast(e.message, 'error'));
  }

  // --- Browse (Windows seulement) --------------------------------------------------------------

  let browseUi = null;
  const browse = { placed: '', last: 0 };

  function buildBrowseView() {
    if (IS_MAC) return null;
    const view = U.el('div', 'fsw-browse');
    const bar = U.el('div', 'fsw-address');
    const back = U.iconButton('back', t('Page précédente', 'Previous page'), () => browseAsk('back'), 'fsw-collapse');
    const forward = U.iconButton('forward', t('Page suivante', 'Next page'), () => browseAsk('forward'), 'fsw-collapse');
    const reload = U.iconButton('reload', t('Recharger', 'Reload'), () => browseAsk('reload'), 'fsw-collapse');
    const address = U.el('input', 'fsw-input fsw-address-input');
    address.placeholder = t('Rechercher ou saisir une adresse', 'Search or type an address');
    address.setAttribute('aria-label', t('Adresse', 'Address'));
    address.spellcheck = false;
    const problem = U.note('', true);
    problem.hidden = true;
    const page = U.el('div', 'fsw-browse-page');
    page.id = 'fsw-browse-page';
    page.append(U.note(t("Les sites s'affichent ici, avec un profil séparé de FranceStudent.", 'Websites appear here, with a profile separate from FranceStudent.')));
    bar.append(back, forward, reload, address);
    view.append(bar, problem, page);
    back.disabled = true;
    forward.disabled = true;
    reload.disabled = true;
    address.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || !e.isTrusted || e.isComposing) return;
      const raw = address.value.trim();
      if (!raw) return;
      browseAsk('open', { url: toUrl(raw) });
      address.blur();
    });
    browseUi = { view, back, forward, reload, address, problem, page };
    return view;
  }

  function toUrl(text) {
    if (/^https?:\/\//i.test(text)) return text;
    if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(text)) return `http://${text}`;
    if (/^[^\s/]+\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(text)) return `https://${text}`;
    return `https://duckduckgo.com/?q=${encodeURIComponent(text)}`;
  }

  function onBrowseState(next) {
    state.browse = {
      url: typeof next.url === 'string' ? next.url : state.browse.url,
      title: typeof next.title === 'string' ? next.title : state.browse.title,
      back: Boolean(next.back),
      forward: Boolean(next.forward),
      loading: Boolean(next.loading),
    };
    if (!browseUi) return;
    if (document.activeElement !== browseUi.address) {
      browseUi.address.value = state.browse.url === 'about:blank' ? '' : state.browse.url;
    }
    browseUi.address.title = state.browse.title || '';
    browseUi.back.disabled = !state.browse.back;
    browseUi.forward.disabled = !state.browse.forward;
    browseUi.reload.disabled = false;
    browseUi.reload.dataset.busy = String(state.browse.loading);
  }

  async function browseAsk(op, data = {}) {
    if (!browseUi) return;
    browseUi.problem.hidden = true;
    try {
      await native(op, data, 'browse');
      return await native('read', {}, 'browse').catch(() => null);
    } catch (e) {
      browseUi.problem.textContent = e.message;
      browseUi.problem.hidden = false;
      throw e;
    }
  }

  async function readPage() {
    const { url, title, text, items } = await native('read', {}, 'browse');
    return [`URL: ${url}`, `Title: ${title}`, '', String(text ?? ''), '', 'Elements:', ...(items ?? [])].join('\n');
  }

  const pause = (ms) => new Promise((done) => setTimeout(done, ms));

  async function useBrowser(parsed) {
    if (!browseUi) throw new Error('The built-in browser is not available.');
    if (parsed.op === 'help') return parsed.text;
    if (state.dockTab !== 'browse' || !state.dockOpen) setDock(true, 'browse');
    const map = {
      open: () => ({ op: 'open', data: { url: parsed.url } }),
      read: () => ({ op: 'read', data: {} }),
      click: () => ({ op: 'click', data: { index: parsed.index } }),
      type: () => ({ op: 'type', data: { index: parsed.index, text: parsed.text } }),
      scroll: () => ({ op: 'scroll', data: { up: parsed.up } }),
      back: () => ({ op: 'back', data: {} }),
      forward: () => ({ op: 'forward', data: {} }),
      reload: () => ({ op: 'reload', data: {} }),
    };
    const chosen = map[parsed.op]?.();
    if (!chosen) return L.BROWSE_HELP;
    await browseAsk(chosen.op, chosen.data);
    await pause(chosen.op === 'open' ? 900 : 700);
    return readPage();
  }

  const BROWSE_HIDDEN = JSON.stringify({ x: 0, y: 0, w: 0, h: 0, shown: false });

  function placeBrowse() {
    if (!browseUi) return;
    const active =
      isWork() && state.dockOpen && state.dockTab === 'browse' && !document.querySelector('[role=dialog]') && !menu;
    // Déjà caché et rien à mesurer : c'est le cas de tous les passages de l'intervalle.
    if (!active && browse.placed === BROWSE_HIDDEN) return;
    const rect = browseUi.page.getBoundingClientRect();
    const k = window.devicePixelRatio || 1;
    const shown = active && rect.width > 8 && rect.height > 8;
    const data = shown
      ? { x: Math.round(rect.left * k), y: Math.round(rect.top * k), w: Math.round(rect.width * k), h: Math.round(rect.height * k), shown: true }
      : { x: 0, y: 0, w: 0, h: 0, shown: false };
    const key = JSON.stringify(data);
    if (key !== browse.placed) {
      browse.placed = key;
      postFire('place', data, 'browse');
    }
  }

  // --- Zone de saisie : barre intégrée, / et @ --------------------------------------------------

  const FIELDS = 'textarea,[contenteditable=true]';

  function findComposer() {
    const fields = [...document.querySelectorAll(FIELDS)].filter((f) => !f.closest('[role=dialog]'));
    const field = fields.find((f) => f.closest('.app-composer-bar')) ?? fields[0];
    if (!field) return null;
    let box = field.parentElement;
    for (let i = 0; box && i < 6; i++, box = box.parentElement) {
      if (parseFloat(getComputedStyle(box).borderTopLeftRadius) >= 16) return box;
    }
    return null;
  }

  function field() {
    return ui?.composer?.querySelector(FIELDS) ?? null;
  }

  function textBefore(f) {
    if (f instanceof HTMLTextAreaElement) return f.value.slice(0, f.selectionStart ?? 0);
    const selection = getSelection();
    if (!selection || !selection.isCollapsed || !f.contains(selection.anchorNode)) return '';
    return (selection.anchorNode?.textContent ?? '').slice(0, selection.anchorOffset);
  }

  function typeText(removed, text) {
    const f = field();
    if (!f) return;
    f.focus();
    if (removed) {
      if (f instanceof HTMLTextAreaElement) {
        f.setSelectionRange(Math.max(0, (f.selectionStart ?? 0) - removed), f.selectionStart);
      } else {
        const selection = getSelection();
        if (selection && selection.anchorNode) {
          selection.setBaseAndExtent(selection.anchorNode, Math.max(0, selection.anchorOffset - removed), selection.anchorNode, selection.anchorOffset);
        }
      }
    }
    if (text) document.execCommand('insertText', false, text);
    else if (removed) document.execCommand('delete');
  }

  const COMMANDS = [
    { id: 'dossier', hintFr: 'Changer de dossier de travail', hintEn: 'Change working folder', run: () => pickFolder() },
    { id: 'changes', hintFr: 'Voir les fichiers modifiés', hintEn: 'See modified files', run: () => setDock(true, 'changes') },
    { id: 'files', hintFr: 'Voir les fichiers du projet', hintEn: 'See project files', run: () => setDock(true, 'files') },
    { id: 'actions', hintFr: "Voir les actions de l'IA", hintEn: 'See AI actions', run: () => setDock(true, 'actions') },
    { id: 'terminal', hintFr: 'Ouvrir le terminal du projet', hintEn: 'Open project terminal', run: () => setDock(true, 'terminal') },
    { id: 'browse', hintFr: 'Ouvrir le navigateur intégré', hintEn: 'Open built-in browser', mac: false, run: () => setDock(true, 'browse') },
    { id: 'annuler', hintFr: 'Annuler la dernière modification', hintEn: 'Undo the last edit', run: () => undoLast() },
    { id: 'nouveau', hintFr: 'Nouvelle session', hintEn: 'New session', run: () => go(state.home) },
    { id: 'commit', hintFr: 'Demander un commit', hintEn: 'Ask for a commit', text: 'Regarde les changements Git, propose un message, puis crée le commit après mon accord.' },
    { id: 'tests', hintFr: 'Demander les tests', hintEn: 'Ask for tests', text: 'Lance les tests du projet et explique les échecs.' },
    { id: 'explique', hintFr: 'Demander une présentation du projet', hintEn: 'Ask for a project overview', text: 'Explique la structure de ce projet et par où commencer.' },
  ];

  async function suggest() {
    if (!ui || !isWork()) return;
    const f = field();
    if (!f || document.activeElement !== f) {
      if (menu?.kind === 'type') closeMenu();
      return;
    }
    const text = textBefore(f);
    const command = /^\/([\p{L}]*)$/u.exec(text);
    if (command) {
      const wanted = command[1].toLowerCase();
      const items = [
        ...L.AGENT_ORDER.map((id) => ({
          id,
          hint: FR ? L.AGENTS[id].hintFr : L.AGENTS[id].hintEn,
          run: () => setMode(id),
        })),
        ...COMMANDS.filter((c) => c.mac !== false || !IS_MAC),
      ]
        .filter((c) => c.id.startsWith(wanted))
        .map((c) => ({
          label: `/${c.id}`,
          hint: c.hint ?? (c.hintFr ? (FR ? c.hintFr : c.hintEn) : ''),
          run: () => {
            typeText(text.length, c.text ?? '');
            c.run?.();
          },
        }));
      return openMenu(items, 'type');
    }
    const mention = /(?:^|\s)@([^\s@]*)$/.exec(text);
    if (!mention) {
      if (menu?.kind === 'type') closeMenu();
      return;
    }
    if (!state.project) return;
    const wanted = mention[1].toLowerCase();
    let all = [];
    try {
      all = await loadFiles(false);
    } catch {
      return;
    }
    if (!field() || textBefore(field()) !== text) return; // la personne a continué à taper
    const name = (p) => p.slice(p.lastIndexOf('/') + 1).toLowerCase();
    const items = all
      .filter((p) => p.toLowerCase().includes(wanted))
      .sort((a, b) => Number(name(b).startsWith(wanted)) - Number(name(a).startsWith(wanted)) || a.length - b.length)
      .slice(0, 30)
      .map((p) => ({ label: name(p), hint: p, run: () => typeText(mention[1].length + 1, `\`${p}\` `) }));
    if (!items.length) return openMenu([{ label: t('Aucun fichier ne correspond', 'No file matches'), hint: '', run: () => {} }], 'type');
    return openMenu(items, 'type');
  }

  function buildComposerBar() {
    const bar = U.el('div', 'fsw-composer-bar');
    bar.id = 'fsw-composer-bar';
    const agent = U.button('', 'fsw-cb-chip fsw-cb-agent', () => toggleMenu(agentItems(), 'agent', agent));
    agent.title = t("Changer d'agent", 'Change agent');
    const changed = U.button('', 'fsw-cb-chip', () => setDock(true, 'changes'));
    changed.id = 'fsw-cb-changed';
    const undo = U.button('', 'fsw-cb-chip', () => undoLast());
    undo.id = 'fsw-cb-undo';
    const hint = U.el('span', 'fsw-cb-hint', t('/ commandes · @ fichiers', '/ commands · @ files'));
    bar.append(agent, changed, undo, hint);
    return { bar, agent, changed, undo };
  }

  function syncComposer() {
    if (!ui) return;
    // Les commandes Work restent dans la barre supérieure : la zone de saisie de l'application
    // n'est jamais modifiée, donc rien ne peut se chevaucher.
    if (ui.composerBar?.isConnected) ui.composerBar.remove();
    ui.composer = null;
  }

  // --- État global de l'interface --------------------------------------------------------------

  function changedCount() {
    const changed = new Set(
      recentSteps()
        .filter((s) => s.state === 'done' && L.EDITORS.has(s.name))
        .map((s) => s.args?.path)
        .filter(Boolean),
    );
    return changed.size;
  }

  function statusInfo() {
    const recent = recentSteps();
    if (state.stopped) return { text: t('Arrêté : les prochaines actions sont refusées.', 'Stopped: further actions are refused.'), kind: 'stopped' };
    if (state.toolsMissing) return { text: t('Outils absents : Paramètres > Ordinateur.', 'Tools missing: Settings > Computer.'), kind: 'warn' };
    if (activityWorking()) {
      const duration = L.formatElapsed(Date.now() - (turn.startedAt || Date.now()));
      const active = teamRunning();
      const sub = active
        ? t(` · ${active} sous-agent${active > 1 ? 's' : ''}`, ` · ${active} sub-agent${active > 1 ? 's' : ''}`)
        : '';
      return {
        text: t(`Travaille depuis ${duration}${sub}`, `Working for ${duration}${sub}`),
        kind: 'running',
      };
    }
    if (recent.some((s) => s.state === 'running')) return { text: t("En cours ou en attente de ton accord…", 'Running or waiting for your approval…'), kind: 'running' };
    const running = teamRunning();
    if (running) {
      return {
        text: t(`${running} sous-agent${running > 1 ? 's' : ''} en cours…`, `${running} sub-agent${running > 1 ? 's' : ''} running…`),
        kind: 'running',
      };
    }
    const n = changedCount();
    if (n) return { text: t(`${n} fichier${n > 1 ? 's' : ''} modifié${n > 1 ? 's' : ''}`, `${n} file${n > 1 ? 's' : ''} changed`), kind: 'done' };
    return { text: '', kind: '' };
  }

  function applyStatus() {
    if (!ui) return;
    const st = statusInfo();
    ui.top.statusDot.dataset.kind = st.kind;
    ui.top.statusDot.hidden = !st.text;
    ui.top.statusText.textContent = st.text;
    ui.top.status.hidden = !isWork() || colocsOpen() || planOpen() || !st.text;
  }

  function applyDockState() {
    const root = document.documentElement;
    const open = isWork() && !colocsOpen() && !planOpen() && state.dockOpen;
    if (open) root.setAttribute('data-fsp-dock', 'open');
    else root.removeAttribute('data-fsp-dock');
    if (!ui) return;
    ui.dock.dock.hidden = !open;
    if (open) {
      for (const btn of ui.dock.tabs.querySelectorAll('.fsw-dtab')) {
        const on = btn.dataset.tab === state.dockTab;
        btn.setAttribute('aria-selected', String(on));
        btn.dataset.on = String(on);
      }
      for (const [id, view] of Object.entries(ui.dock.views)) view.hidden = id !== state.dockTab;
    }
  }

  /// La barre FS Plus se pose dans l'en-tête de 40 px de la colonne de contenu : mêmes bord gauche,
  /// marge haute et marge droite que main, mesures à chaque changement de taille.
  function applyLeft() {
    const main = document.querySelector('main');
    if (!main) return;
    const box = main.getBoundingClientRect();
    const next = [
      Math.max(0, Math.round(box.left)),
      Math.max(0, Math.round(box.top)),
      Math.max(0, Math.round(window.innerWidth - box.right)),
    ];
    const prev = applyLeft.last;
    if (prev && prev[0] === next[0] && prev[1] === next[1] && prev[2] === next[2]) return;
    applyLeft.last = next;
    const style = document.documentElement.style;
    style.setProperty('--fsw-left', `${next[0]}px`);
    style.setProperty('--fsw-top-offset', `${next[1]}px`);
    style.setProperty('--fsw-right', `${next[2]}px`);
  }

  /// Nouvelle conversation : la zone de saisie de l'application passe au milieu de l'écran,
  /// juste sous le message d'accueil, comme dans ChatGPT. Aucune fonction n'est retiree :
  /// seule la position verticale du bloc d'origine change (translateY).
  function applyHome() {
    const root = document.documentElement;
    if (colocsOpen() || planOpen()) {
      root.removeAttribute('data-fsp-home');
      return;
    }
    const home = isHome();
    if (home) root.setAttribute('data-fsp-home', '');
    else root.removeAttribute('data-fsp-home');
    const wrap = document.querySelector('.app-composer-bar');
    if (!wrap) {
      applyWinter();
      return;
    }
    if (!home) {
      if (wrap.style.transform) wrap.style.transform = '';
      applyWinter();
      return;
    }
    const scroller = wrap.parentElement;
    if (!scroller) {
      applyWinter();
      return;
    }
    // Le bloc d'accueil est le plus haut conteneur « max-w-4xl » de la zone (pas la barre).
    const greet = [...scroller.querySelectorAll('.max-w-4xl')]
      .filter((el) => el !== wrap && !el.contains(wrap) && !wrap.contains(el))
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter((x) => x.box.height > 80 && x.box.width > 200)
      .sort((a, b) => b.box.bottom - a.box.bottom)[0];
    if (!greet) {
      applyWinter();
      return;
    }
    const base = scroller.getBoundingClientRect().bottom - wrap.offsetHeight;
    const target = greet.box.bottom + 24;
    const delta = Math.round(target - base);
    const next = delta < -4 ? `translateY(${delta}px)` : '';
    if (wrap.style.transform !== next) wrap.style.transform = next;
    winterWatch(wrap);
    // La scène suit le panneau une fois la transformation posée (et pendant sa transition).
    applyWinter();
  }

  function refresh() {
    if (!ui) return;
    applyLeft();
    applyHome();
    const root = document.documentElement;
    if (isWork()) root.setAttribute('data-fsp-work', 'work');
    else root.removeAttribute('data-fsp-work');
    const colocs = colocsOpen();
    const plan = planOpen();
    if (colocs) root.setAttribute('data-fsp-colocs', '');
    else root.removeAttribute('data-fsp-colocs');
    if (plan) root.setAttribute('data-fsp-plan', '');
    else root.removeAttribute('data-fsp-plan');
    applyDockWidth();
    applyDockState();
    const agentsTab = ui.dock.tabs.querySelector('.fsw-dtab[data-tab=agents]');
    if (agentsTab) agentsTab.hidden = state.mode !== 'equipe';

    const work = isWork() && !colocs && !plan;
    ui.top.chatBtn.setAttribute('aria-pressed', String(!work && !colocs && !plan));
    ui.top.workBtn.setAttribute('aria-pressed', String(work));
    ui.top.colocsBtn.setAttribute('aria-pressed', String(colocs));
    ui.top.planBtn.setAttribute('aria-pressed', String(plan));
    ui.top.chatBtn.dataset.on = String(!work && !colocs && !plan);
    ui.top.workBtn.dataset.on = String(work);
    ui.top.colocsBtn.dataset.on = String(colocs);
    ui.top.planBtn.dataset.on = String(plan);
    ui.top.project.hidden = !work;
    ui.top.agent.hidden = !work;
    ui.top.tabs.hidden = !work;
    ui.top.projectLabel.textContent = state.project ? state.project.name : t('Choisir un dossier', 'Choose folder');
    ui.top.project.title = state.project ? state.project.path : t("Dossier de travail de l'IA", 'AI working folder');
    const team = state.mode === 'equipe' && state.role !== 'orchestrateur' ? ` · ${L.ROLES[state.role]?.label ?? state.role}` : '';
    const label = work ? `${agentName()}${team}` : '';
    ui.top.agentLabel.textContent = work ? `${label} ▾` : '';
    ui.top.agent.setAttribute('aria-label', t(`Agent : ${label}`, `Agent: ${label}`));
    ui.top.dockBtn.hidden = !work;
    ui.top.dockBtn.setAttribute('aria-pressed', String(work && state.dockOpen));

    ui.top.winter.dataset.on = String(state.winter);
    ui.top.winter.setAttribute('aria-pressed', String(state.winter));
    const winterTitle = state.winter
      ? t('Effet hiver activé (cliquer pour couper)', 'Winter effect on (click to turn off)')
      : t('Effet hiver désactivé (cliquer pour activer)', 'Winter effect off (click to turn on)');
    ui.top.winter.title = winterTitle;
    ui.top.winter.setAttribute('aria-label', winterTitle);

    applyStatus();

    const recent = recentSteps();
    ui.top.stop.hidden = !work || !(state.stopped || recent.some((s) => s.state === 'running') || teamRunning() > 0);
    ui.top.stop.textContent = state.stopped ? t('Reprendre', 'Resume') : 'Stop';
    ui.top.stop.dataset.stopped = String(state.stopped);

    const parts = ui.composerParts;
    if (parts) {
      parts.agent.textContent = label;
      const count = changedCount();
      parts.changed.textContent = count
        ? t(`${count} fichier${count > 1 ? 's' : ''} modifié${count > 1 ? 's' : ''}`, `${count} file${count > 1 ? 's' : ''} changed`)
        : t('Aucun fichier modifié', 'No file changed');
      parts.changed.disabled = !count;
      const canUndo = state.steps.some(undoable);
      parts.undo.textContent = t('Annuler la dernière', 'Undo last');
      parts.undo.disabled = !canUndo;
    }
    updateChangeBadges();
    applyDockShortcuts();
    if (work) drawTabs();
    else closeMenu();
    exportRefresh();
  }

  // Le module Colocs (colocs.js) rappelle refresh() à l'ouverture et à la fermeture.
  window.fsWorkRefresh = () => {
    try {
      refresh();
    } catch (e) {
      report(e);
    }
  };

  function setMode(value) {
    if (window.fsWorkColocs?.isOpen?.()) window.fsWorkColocs.close?.({ silent: true });
    if (window.fsWorkPlan?.isOpen?.()) window.fsWorkPlan.close?.({ silent: true });
    state.mode = value;
    if (value !== 'equipe') {
      stopTeam();
      if (state.dockTab === 'agents') state.dockTab = 'activity';
    }
    if (value !== 'off') state.last = value;
    state.role = 'orchestrateur';
    state.stopped = false;
    state.toolsMissing = false;
    saveMode();
    closeMenu();
    syncComposer();
    refresh();
    if (value === 'off') {
      stopActivityTicker();
      if (activity.grace) {
        clearTimeout(activity.grace);
        activity.grace = 0;
      }
    } else {
      wakeActivity();
    }
    if (isWork()) {
      refreshProject(false);
      if (state.dockOpen) activateDockTab();
      visit();
    }
  }

  function activateWork() {
    setMode(Object.hasOwn(L.AGENTS, state.last) ? state.last : 'build');
  }

  function toggleStop() {
    state.stopped = !state.stopped;
    if (state.stopped) stopTeam();
    refresh();
    if (state.stopped) toast(t('Arrêt demandé : les prochaines actions seront refusées.', 'Stop requested: further actions will be refused.'));
  }

  function setDock(open, tab) {
    if (tab && validTabs.includes(tab)) state.dockTab = tab;
    state.dockOpen = open;
    saveUi();
    refresh();
    if (open && isWork()) activateDockTab();
  }

  function activateDockTab() {
    if (!ui) return;
    const tab = state.dockTab;
    if (tab === 'activity') {
      renderActivity();
      if (ui.views.activity) ui.views.activity.scrollTop = ui.views.activity.scrollHeight;
    } else if (tab === 'changes') showChanges();
    else if (tab === 'files') showFiles();
    else if (tab === 'actions') renderActions();
    else if (tab === 'agents') renderTeam();
    else if (tab === 'terminal') updateTerminalControls();
    else if (tab === 'browse') browse.placed = ''; // force la nouvelle géométrie
  }

  // --- Projet ----------------------------------------------------------------------------------

  let projectTurn = 0;

  async function refreshProject(notify) {
    const mine = ++projectTurn;
    let project = null;
    try {
      const value = await native('project');
      if (value && typeof value === 'object' && typeof value.path === 'string') project = value;
    } catch {
      project = null;
    }
    if (mine !== projectTurn) return;
    const moved = (project?.path ?? '') !== (state.project?.path ?? '');
    state.project = project;
    if (moved) {
      state.filesCache = null;
      state.filesAt = 0;
      state.changes = [];
      gitInfo.path = '';
      gitInfo.branch = '';
      gitInfo.turn++;
      if (term.running) stopRun();
      clearTerminal();
      updateTerminalControls();
    }
    refresh();
    if (isWork() && state.dockOpen) activateDockTab();
    if (isWork()) refreshGitInfo();
    if (notify) toast(project ? t(`Dossier : ${project.name}`, `Folder: ${project.name}`) : t('Aucun dossier de travail choisi.', 'No working folder chosen.'));
  }

  /// Lit la branche Git du projet pour l'indicateur de la barre du haut, puis charge les
  /// changements (compteur de fichiers) si besoin.
  async function refreshGitInfo() {
    const path = state.project?.path ?? '';
    const mine = ++gitInfo.turn;
    if (!path) {
      gitInfo.path = '';
      gitInfo.branch = '';
      updateGitChip();
      return;
    }
    const res = await gitCapture('git rev-parse --abbrev-ref HEAD', 15000);
    if (mine !== gitInfo.turn || (state.project?.path ?? '') !== path) return;
    const raw = res.ok ? res.output.trim().split('\n').pop().trim() : '';
    gitInfo.path = path;
    gitInfo.branch = raw && raw !== 'HEAD' ? raw : '';
    updateGitChip();
    if (gitInfo.branch && !changesLoading && !state.changes.length && isWork() && !colocsOpen() && !planOpen()) {
      showChanges();
    }
  }

  async function pickFolder() {
    if (isRunning()) {
      toast(t("Attends la fin de l'action en cours.", 'Wait for the current action to finish.'), 'error');
      return;
    }
    try {
      await window.__TAURI_INTERNALS__.invoke('desktop_tools_pick_workspace');
    } catch (e) {
      toast(t('Choix impossible ici : Paramètres > Ordinateur.', 'Cannot choose here: Settings > Computer.'), 'error');
      try {
        window.chrome?.webview?.postMessage?.(`fsplus:report:choix du dossier : ${e?.message ?? e}`);
      } catch {
        // Rien à faire.
      }
    }
    await refreshProject(true);
  }

  // --- Actions de l'IA : enregistrement, outils, messages ---------------------------------------

  let stepSerial = 0;
  let autoShown = false;
  const newStepId = () => `${Date.now().toString(36)}-${++stepSerial}`;

  function record(name, args, who, agentKey) {
    const step = {
      id: newStepId(),
      name,
      args: args && typeof args === 'object' ? args : {},
      agent: who || agentName(),
      agentId: agentKey,
      state: 'running',
      output: '',
      startedAt: Date.now(),
    };
    state.steps.push(step);
    if (state.steps.length > LIMIT) state.steps.shift();
    refresh();
    if (ui && state.dockOpen && state.dockTab === 'actions') renderActions();
    wakeActivity();
    return step;
  }

  function finish(step, status, output) {
    step.state = status;
    step.output = L.clip(output ?? '', 6000);
    step.endedAt = Date.now();
    saveSteps();
    wakeActivity();
    if (ui) {
      refresh();
      if (state.dockOpen) {
        if (state.dockTab === 'actions') renderActions();
        else if (state.dockTab === 'changes' && status !== 'blocked' && !L.READERS.has(step.name)) showChanges();
        else if (state.dockTab === 'files' && status === 'done' && L.EDITORS.has(step.name)) showFiles();
      }
      if (status === 'done' && L.EDITORS.has(step.name)) {
        if (!autoShown) {
          autoShown = true;
          setDock(true, 'changes');
        } else if (state.dockOpen && state.dockTab === 'changes') {
          showChanges();
        }
      }
    }
  }

  const reply = (output, isError) =>
    new Response(JSON.stringify({ output, isError }), {
      status: 200,
      headers: { 'content-type': 'application/json', 'Tauri-Response': 'ok' },
    });

  function refuse(step, reason) {
    finish(step, 'blocked', reason);
    return reply(reason, true);
  }

  // Commandes de l'IA (run_command) hors fswork : exécutées en arrière-plan par le composant
  // natif (op « shell » du canal work), sans fenêtre de terminal, dans le dossier du projet.
  async function shellCommand(args) {
    const command = String(args?.command ?? '').trim();
    if (!command) return { output: 'Empty command.', isError: true };
    const timeout = Math.max(1, Math.min(600, Math.floor(Number(args?.timeout_seconds) || 0) || 120));
    const cwd = String(args?.cwd ?? '').trim();
    const base = state.project?.path || '';
    try {
      const result = await native('shell', { command, cwd, base, timeout }, 'work', null, timeout * 1000 + 20000);
      return { output: String(result?.output ?? ''), isError: Boolean(result?.isError) };
    } catch (e) {
      return { output: String(e?.message ?? e), isError: true };
    }
  }

  async function handleTool(input, options) {
    const { name, args } = L.readCall(options);
    const command = name === 'run_command' ? String(args.command ?? '').trim() : '';

    if (L.isFswork(command)) {
      const parsed = L.parseFswork(command, { browse: !IS_MAC });
      if (!parsed) return reply('Unknown fswork command. See: fswork help', true);
      if (parsed.kind === 'agent') return handleAgentCommand(parsed, command);
      if (parsed.kind === 'help') {
        const step = record('role', { role: 'help' });
        if (state.stopped) return refuse(step, L.STOP_MESSAGE);
        finish(step, 'done', '');
        return reply(parsed.text, false);
      }
      if (parsed.kind === 'role') {
        const step = record('role', { role: parsed.role });
        if (state.stopped) return refuse(step, L.STOP_MESSAGE);
        if (state.mode !== 'equipe' || !Object.hasOwn(L.ROLES, parsed.role)) {
          return refuse(step, `Roles exist only in Équipe mode: ${Object.keys(L.ROLES).join(', ')}.`);
        }
        state.role = parsed.role;
        finish(step, 'done', '');
        refresh();
        return reply(L.ROLES[parsed.role].instruction, false);
      }
      if (parsed.kind === 'refuse') {
        const step = record('browse', { command: command.replace(/^fswork\s+browse\s*/i, '') });
        return refuse(step, parsed.message);
      }
      if (parsed.kind === 'browse') {
        const step = record('browse', { command: command.replace(/^fswork\s+browse\s*/i, '') });
        if (state.stopped) return refuse(step, L.STOP_MESSAGE);
        if (!L.allowed(state.mode, state.role, 'run_command')) {
          return refuse(step, L.refusal(state.mode, state.role, 'run_command'));
        }
        if (parsed.op === 'help') {
          finish(step, 'done', '');
          return reply(parsed.text, false);
        }
        try {
          const output = await useBrowser(parsed);
          finish(step, 'done', output);
          return reply(output, false);
        } catch (e) {
          finish(step, 'failed', e.message);
          return reply(e.message, true);
        }
      }
      const step = record('role', { role: command });
      if (state.stopped) return refuse(step, L.STOP_MESSAGE);
      return refuse(step, parsed.message || 'Unknown fswork command. See: fswork help');
    }

    const step = record(name, args);
    if (state.stopped) return refuse(step, L.STOP_MESSAGE);
    if (!L.allowed(state.mode, state.role, name)) {
      return refuse(step, L.refusal(state.mode, state.role, name));
    }

    // `fsplus` (contrôle du PC) et `fsmcp` (MCP locaux) gardent leur interception dédiée
    // dans pc.js et mcp.js ; les autres commandes tournent en arrière-plan, sans terminal.
    if (name === 'run_command' && !/^(fsplus|fsmcp)(\s|$)/i.test(command)) {
      const result = await shellCommand(args);
      if (state.stopped) return refuse(step, L.STOP_MESSAGE);
      finish(step, result.isError ? 'failed' : 'done', result.output);
      return reply(result.output, result.isError);
    }

    let snap = null;
    if (L.EDITORS.has(name) && typeof args.path === 'string') {
      try {
        const copy = await native('before', { path: args.path });
        if (copy && typeof copy.snap === 'string') {
          snap = copy.snap;
          step.snap = snap;
          step.existed = copy.existed;
          if (name === 'write_file' && typeof copy.text === 'string') step.before = copy.text;
        }
      } catch (e) {
        // Sans sauvegarde, l'action reste possible mais ne pourra pas être annulée.
        step.problem = t(`Sauvegarde impossible : ${e.message}`, `Snapshot failed: ${e.message}`);
      }
      if (state.stopped) return refuse(step, L.STOP_MESSAGE);
    }

    try {
      const response = await prevFetch.call(window, input, options);
      response
        .clone()
        .json()
        .then(async (result) => {
          const parsed = L.toolResult(result);
          const ok = response.ok && response.headers.get('Tauri-Response') !== 'error' && parsed.ok;
          if (ok && snap) {
            try {
              await native('after', { snap });
            } catch {
              step.snap = null;
            }
          }
          finish(step, ok ? 'done' : 'failed', parsed.output);
        })
        .catch(() => finish(step, response.ok ? 'done' : 'failed', ''));
      return response;
    } catch (e) {
      finish(step, 'failed', String(e?.message ?? e));
      throw e;
    }
  }

  const told = new Map();

  function prepareChat(options, target) {
    const body = JSON.parse(options.body);
    if (Number.isFinite(body?.agentId)) team.lastAgentId = body.agentId;
    if (Array.isArray(body.toolResults) && body.toolResults.length) return options;
    const fieldName = target.field;
    if (typeof body[fieldName] !== 'string' || !body[fieldName]) return options;
    // Nouveau message de la personne : la tâche reprend, le rôle repart de l'orchestrateur.
    if (teamRunning() > 0) stopTeam();
    state.stopped = false;
    state.role = 'orchestrateur';
    state.toolsMissing = L.toolsMissingFor(state.mode, body);
    if (isWork()) refreshProject(false);
    refresh();
    const previous = told.get(target.key) ?? 'off';
    if (!L.shouldInject(state.mode, previous, state.toolsMissing)) return options;
    told.set(target.key, state.mode);
    body[fieldName] += L.NOTES[state.mode];
    return { ...options, body: JSON.stringify(body) };
  }

  // --- Activité : chrono de travail et fil en direct --------------------------------------------

  const activity = { grace: 0, ticker: 0, idleAt: 0 };
  const turn = { startedAt: 0, endedAt: 0 };
  let chatPending = 0;
  const activityBusy = () => isRunning() || teamRunning() > 0 || chatPending > 0;
  // Travail encore affiché pendant la courte pause qui précède la fin du tour.
  const activityWorking = () => activityBusy() || Boolean(activity.grace && turn.startedAt && !turn.endedAt);

  function stopActivityTicker() {
    if (activity.ticker) {
      clearInterval(activity.ticker);
      activity.ticker = 0;
    }
  }

  function startActivityTicker() {
    if (activity.ticker) return;
    activity.ticker = setInterval(() => {
      if (!isWork()) {
        stopActivityTicker();
        return;
      }
      refreshActivityChrome();
    }, 1000);
  }

  function refreshActivityChrome() {
    if (!ui || !isWork()) return;
    applyStatus();
    updateChangeBadges();
    if (state.dockOpen && state.dockTab === 'activity') renderActivity();
  }

  function beginTurn() {
    turn.startedAt = Date.now();
    turn.endedAt = 0;
    if (activity.grace) {
      clearTimeout(activity.grace);
      activity.grace = 0;
    }
  }

  function touchTurn() {
    if (!turn.startedAt || turn.endedAt) beginTurn();
  }

  /// Démarre ou termine le tour de travail : occupé tant qu'une étape tourne, qu'un sous-agent
  /// travaille ou qu'une réponse de l'API coule encore ; le tour se clôt après 1,5 s sans activité.
  function wakeActivity() {
    if (!isWork()) return;
    if (activityBusy()) {
      if (activity.grace) {
        clearTimeout(activity.grace);
        activity.grace = 0;
      }
      if (!turn.startedAt || turn.endedAt) {
        turn.startedAt = Date.now();
        turn.endedAt = 0;
      }
      activity.idleAt = 0;
      startActivityTicker();
    } else if (turn.startedAt && !turn.endedAt && !activity.grace) {
      activity.idleAt = Date.now();
      activity.grace = setTimeout(() => {
        activity.grace = 0;
        if (!isWork() || activityBusy()) {
          wakeActivity();
          return;
        }
        turn.endedAt = activity.idleAt || Date.now();
        activity.idleAt = 0;
        stopActivityTicker();
        refreshActivityChrome();
      }, 1500);
    }
    refreshActivityChrome();
  }

  /// Message de conversation en Work : suit le début du tour et la fin du flux de réponse.
  function sendChat(input, options, target) {
    if (!isWork()) return prevFetch.call(window, input, options);
    let body = null;
    try {
      body = JSON.parse(options.body);
    } catch {
      body = null;
    }
    const text = String(body?.[target.field] ?? '').trim();
    if (target.field === 'initialContent' && text) beginTurn();
    else touchTurn();
    chatPending++;
    wakeActivity();
    let settled = false;
    const settle = () => {
      if (settled) return;
      settled = true;
      chatPending = Math.max(0, chatPending - 1);
      wakeActivity();
    };
    let answer;
    try {
      answer = prevFetch.call(window, input, options);
    } catch (e) {
      settle();
      throw e;
    }
    answer.then((res) => {
      try {
        const copy = res.clone();
        const reader = copy.body?.getReader?.();
        if (reader) {
          (async () => {
            for (;;) {
              const { done } = await reader.read();
              if (done) break;
            }
          })().then(settle, settle);
        } else {
          copy.text().then(settle, settle);
        }
      } catch {
        settle();
      }
    }, settle);
    return answer;
  }

  // --- Interception des appels de l'application ------------------------------------------------

  const prevFetch = window.fetch;
  window.fetch = function (input, options) {
    // Appels des Colocs (API FranceStudent IA, outils) : hors des interceptions Work.
    if (window.__fspColocCall) return prevFetch.apply(window, arguments);
    const url = typeof input === 'string' ? input : (input?.href ?? input?.url ?? '');
    if (options?.method === 'POST') {
      if (isWork() && L.isToolsUrl(url)) {
        // Les sous-agents exécutent leurs outils avec leurs propres droits, hors handleTool.
        if (subToolCall) return prevFetch.call(window, input, options);
        return handleTool(input, options);
      }
      if (typeof options.body === 'string') {
        const target = L.chatTarget(url);
        if (target) {
          let sent = options;
          try {
            sent = prepareChat(options, target);
          } catch {
            // Le message d'origine part tel quel.
          }
          return sendChat(input, sent, target);
        }
      }
    }
    return prevFetch.apply(window, arguments);
  };

  // --- Multi-agent : sous-agents de l'équipe ---------------------------------------------------
  // En mode Équipe, l'orchestrateur lance des sous-agents (fswork agent) qui travaillent en
  // parallèle, chacun avec sa propre conversation et les droits de son rôle. Les appels au
  // modèle passent par l'API de l'application (jeton de la session) ; la conversation temporaire
  // de chaque sous-agent est supprimée dès qu'il a fini.

  const team = { list: [], serial: 0, lastAgentId: 0, timer: 0, ticker: 0 };
  const openReports = new Set();
  let subToolCall = false;

  const teamRunning = () => team.list.filter((a) => a.status === 'running').length;
  const teamStatusLabel = (status) =>
    status === 'done'
      ? t('Terminé', 'Done')
      : status === 'failed'
        ? t('Échec', 'Failed')
        : status === 'stopped'
          ? t('Arrêté', 'Stopped')
          : t('En cours', 'Running');

  /// Prévient l'interface (au plus une fois toutes les 150 ms) sans bloquer le moteur.
  function teamChanged(now) {
    if (now) {
      if (team.timer) {
        clearTimeout(team.timer);
        team.timer = 0;
      }
      try {
        wakeActivity();
        if (state.dockOpen && state.dockTab === 'agents') renderTeam();
        else if (state.dockOpen && state.dockTab === 'activity') renderActivity();
        refresh();
      } catch (e) {
        report(e);
      }
      return;
    }
    if (team.timer) return;
    team.timer = setTimeout(() => {
      team.timer = 0;
      try {
        wakeActivity();
        if (state.dockOpen && state.dockTab === 'agents') renderTeam();
        else if (state.dockOpen && state.dockTab === 'activity') renderActivity();
        refresh();
      } catch (e) {
        report(e);
      }
    }, 150);
  }

  /// Onglet Agents : cartes des sous-agents (état, tâche, activité, rapport).
  function renderTeam() {
    const view = ui?.views.agents;
    if (!view) return;
    const total = team.list.length;
    const running = teamRunning();
    const head = U.el('div', 'fsw-view-head');
    head.append(U.el('b', '', t(`Sous-agents (${total})`, `Sub-agents (${total})`)));
    if (running) head.append(U.el('em', 'fsw-chip-mini', t(`${running} en cours`, `${running} running`)));
    const frag = document.createDocumentFragment();
    frag.append(head);
    if (!total) {
      frag.append(
        U.empty(
          'users',
          t('Aucun sous-agent', 'No sub-agents yet'),
          t(
            "En mode Équipe, l'orchestrateur peut lancer plusieurs sous-agents en parallèle avec fswork agent <rôle> <tâche>. Leurs rapports arrivent ici.",
            'In Équipe mode, the orchestrator can start several sub-agents in parallel with fswork agent <role> <task>. Their reports appear here.',
          ),
        ),
      );
      view.replaceChildren(frag);
      return;
    }
    const list = U.el('div', 'fsw-actions-list');
    for (const agent of [...team.list].reverse()) {
      const box = U.el('div', 'fsw-step fsw-team-card');
      box.dataset.state = agent.status;
      box.dataset.tone = L.activityTone(agent.id);
      const line = U.el('div', 'fsw-step-head fsw-team-head');
      const icon = agent.status === 'done' ? 'check' : agent.status === 'failed' ? 'alert' : agent.status === 'stopped' ? 'stop' : 'dot';
      const kind = agent.status === 'done' ? 'done' : agent.status === 'failed' ? 'failed' : agent.status === 'stopped' ? 'blocked' : 'running';
      line.append(U.icon(icon, `fsw-step-icon fsw-icon-${kind}`), U.el('b', '', agent.label));
      line.append(U.el('em', 'fsw-chip-mini', teamStatusLabel(agent.status)));
      const span = (agent.endedAt || Date.now()) - agent.startedAt;
      line.append(U.el('small', 'fsw-muted', L.formatDuration(span)));
      const body = U.el('div', 'fsw-step-body');
      body.append(U.el('p', 'fsw-team-task', agent.task));
      if (agent.status === 'running') {
        if (agent.activity) body.append(U.el('div', 'fsw-team-live', L.clip(agent.activity, 200)));
        body.append(U.button(t('Arrêter', 'Stop'), 'fsw-btn fsw-undo', () => stopAgent(agent)));
      } else if (agent.report) {
        const det = U.el('details', 'fsw-team-report');
        if (openReports.has(agent.id)) det.open = true;
        det.append(U.el('summary', '', t('Rapport', 'Report')));
        det.append(U.el('pre', 'fsw-output', L.clip(agent.report, 4000)));
        det.addEventListener('toggle', () => {
          if (det.open) openReports.add(agent.id);
          else openReports.delete(agent.id);
        });
        body.append(det);
      } else if (agent.error) {
        body.append(U.note(agent.error, true));
      }
      box.append(line, body);
      list.append(box);
    }
    frag.append(list);
    frag.append(
      U.note(
        t(
          'Chaque sous-agent a son propre contexte et les droits de son rôle. Sa conversation temporaire est supprimée une fois terminé.',
          "Each sub-agent has its own context and its role's permissions. Its temporary chat is deleted when it ends.",
        ),
      ),
    );
    view.replaceChildren(frag);
  }

  // --- Activité : fil en direct (actions de l'IA et sous-agents) --------------------------------

  const ACT_ICONS = { read: 'file', search: 'search', edit: 'changes', run: 'terminal', browse: 'browse', other: 'dot' };

  function activityPlural(family) {
    const map = {
      read: t('lecture de fichiers', 'read files'),
      search: t('recherche dans les fichiers', 'searched files'),
      edit: t('fichiers modifiés', 'edited files'),
      run: t('commandes exécutées', 'ran commands'),
      browse: t('navigateur', 'browser'),
      other: t('outils', 'tools'),
    };
    return map[family] ?? map.other;
  }

  function activityPluralList(families) {
    const text = families.map(activityPlural).join(', ');
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function activitySingleLabel(step) {
    const name = String(step?.name ?? '');
    const target = L.clip(String(step?.target ?? '').trim(), 90) || '…';
    switch (name) {
      case 'read_file':
        return t(`Lecture de ${target}`, `Read ${target}`);
      case 'list_directory':
        return t(`Liste ${target}`, `Listed ${target}`);
      case 'search_files':
        return t(`Recherche « ${target} »`, `Searched "${target}"`);
      case 'edit_file':
        return t(`Modification de ${target}`, `Edited ${target}`);
      case 'write_file':
        return t(`Écriture de ${target}`, `Wrote ${target}`);
      case 'run_command':
        return t(`Commande : ${target}`, `Ran: ${target}`);
      case 'browse':
        return t(`Navigateur : ${target}`, `Browser: ${target}`);
      default:
        return `${labelOfStep(name)} ${target}`.trim();
    }
  }

  function activityIcon(family) {
    const ico = U.icon(ACT_ICONS[family] ?? ACT_ICONS.other, 'fsw-act-ico');
    ico.dataset.family = family || 'other';
    return ico;
  }

  function activityStepState(item) {
    if (item.state === 'running') return U.icon('dot', 'fsw-act-state fsw-icon-running');
    if (item.state === 'failed') return U.icon('alert', 'fsw-act-state');
    if (item.state === 'blocked') return U.icon('block', 'fsw-act-state');
    return U.icon('check', 'fsw-act-state');
  }

  function activityStepsList(steps) {
    const box = U.el('div', 'fsw-act-steps');
    for (const item of steps) {
      const row = U.el('div', 'fsw-act-sub');
      row.dataset.state = item.state || 'done';
      const label = activitySingleLabel(item);
      row.title = label;
      row.append(activityIcon(item.family), U.el('span', 'fsw-act-sub-text', label), activityStepState(item));
      box.append(row);
    }
    return box;
  }

  function activityMore(key, steps) {
    const det = U.el('details', 'fsw-act-more');
    det.open = openActivity.has(key);
    det.append(U.el('summary', '', t(`Actions (${steps.length})`, `Actions (${steps.length})`)));
    const body = U.el('div', 'fsw-act-body');
    body.append(activityStepsList(steps));
    det.append(body);
    det.addEventListener('toggle', () => {
      if (det.open) openActivity.add(key);
      else openActivity.delete(key);
    });
    return det;
  }

  /// Onglet Activity : fil chronologique des actions de l'IA et des sous-agents, avec chrono.
  function renderActivity() {
    const view = ui?.views.activity;
    if (!view) return;
    const recent = recentSteps();
    const entries = L.activityTimeline(recent, team.list);
    const byId = new Map(recent.map((s) => [s.id, s]));
    const working = activityWorking();
    const keepBottom = view.scrollHeight - view.scrollTop - view.clientHeight < 60;
    const frag = document.createDocumentFragment();
    const bar = U.el('div', 'fsw-view-head fsw-act-top');
    bar.append(U.el('b', '', t('Activité', 'Activity')));
    const copyBtn = U.iconButton(
      'copy',
      t("Copier le résumé de l'activité", 'Copy activity summary'),
      () => {
        copyText(
          L.activitySummary(recentSteps(), team.list, {
            fr: FR,
            startedAt: turn.startedAt,
            endedAt: turn.endedAt,
            working: activityWorking(),
            now: Date.now(),
          }),
        );
      },
      'fsw-collapse',
    );
    copyBtn.disabled = !entries.length;
    bar.append(copyBtn);
    frag.append(bar);
    const showTimer = working || Boolean(turn.startedAt && turn.endedAt && turn.endedAt - turn.startedAt >= 1000);
    if (showTimer) {
      const head = U.el('div', 'fsw-act-head');
      head.dataset.busy = String(working);
      if (working) head.append(U.el('i', 'fsw-act-spin'));
      let text;
      if (working) {
        text = turn.startedAt
          ? t(`Travaille depuis ${L.formatElapsed(Date.now() - turn.startedAt)}`, `Working for ${L.formatElapsed(Date.now() - turn.startedAt)}`)
          : t('Travaille…', 'Working…');
      } else {
        text = t(`A travaillé pendant ${L.formatElapsed(turn.endedAt - turn.startedAt)}`, `Worked for ${L.formatElapsed(turn.endedAt - turn.startedAt)}`);
      }
      head.append(U.el('span', 'fsw-act-head-text', text));
      const running = teamRunning();
      if (working && running) {
        head.append(
          U.el(
            'span',
            'fsw-act-head-sub',
            t(`${running} sous-agent${running > 1 ? 's' : ''} en cours`, `${running} sub-agent${running > 1 ? 's' : ''} running`),
          ),
        );
      }
      frag.append(head);
    }
    if (!entries.length) {
      frag.append(
        U.empty(
          'activity',
          t('Aucune activité', 'No activity yet'),
          t("Les actions de l'IA et des sous-agents s'affichent ici en direct.", 'AI and sub-agent actions show here live.'),
        ),
      );
      view.replaceChildren(frag);
      return;
    }
    const list = U.el('div', 'fsw-act-list');
    for (const entry of entries) {
      if (entry.kind === 'tools') {
        const det = U.el('details', 'fsw-act-item fsw-act-tools');
        det.open = openActivity.has(entry.id);
        det.dataset.state = entry.running ? 'running' : entry.failed ? 'failed' : 'done';
        const line = U.el('summary', 'fsw-act-line');
        const families = entry.single ? [entry.steps[0].family] : entry.families;
        for (const family of families) line.append(activityIcon(family));
        const title = entry.single ? activitySingleLabel(entry.steps[0]) : activityPluralList(entry.families);
        line.append(U.el('span', 'fsw-act-title', title));
        if (entry.running) line.append(U.el('i', 'fsw-act-spin'));
        else if (entry.failed) line.append(U.icon('alert', 'fsw-act-bad'));
        det.append(line);
        const body = U.el('div', 'fsw-act-body');
        if (entry.single) {
          const raw = byId.get(entry.steps[0].id);
          if (raw?.problem) body.append(U.note(raw.problem, true));
          if (raw?.output) body.append(U.el('pre', 'fsw-output', L.clip(raw.output, 2000)));
          if (raw && undoable(raw)) {
            const label =
              raw.existed === false
                ? t('Annuler (supprime ce nouveau fichier)', 'Undo (deletes this new file)')
                : t('Annuler cette modification', 'Undo this edit');
            body.append(U.button(label, 'fsw-btn fsw-undo', () => undoStep(raw)));
          }
          if (!raw?.output && !raw?.problem && !(raw && undoable(raw))) body.append(U.note(t('Aucune sortie.', 'No output.')));
        } else {
          body.append(activityStepsList(entry.steps));
        }
        det.append(body);
        det.addEventListener('toggle', () => {
          if (det.open) openActivity.add(entry.id);
          else openActivity.delete(entry.id);
        });
        list.append(det);
      } else if (entry.kind === 'agent-start') {
        const box = U.el('div', 'fsw-act-item fsw-act-start');
        const line = U.el('div', 'fsw-act-line');
        entry.agents.forEach((agent, index) => {
          if (index) line.append(U.el('span', 'fsw-act-join', index === entry.agents.length - 1 ? t(' et ', ' and ') : ', '));
          const badge = U.el('span', 'fsw-act-badge');
          badge.dataset.tone = agent.tone;
          badge.append(U.icon('users'));
          const name = U.el('b', 'fsw-act-agent', agent.label);
          name.dataset.tone = agent.tone;
          line.append(badge, name);
        });
        line.append(
          U.el(
            'span',
            'fsw-act-text',
            entry.agents.length > 1 ? t('ont commencé à travailler', 'started working') : t('a commencé à travailler', 'started working'),
          ),
        );
        box.append(line);
        for (const agent of entry.agents) {
          if (agent.status !== 'running') continue;
          const live = U.el('div', 'fsw-act-live');
          live.dataset.tone = agent.tone;
          const name = U.el('b', 'fsw-act-agent', agent.label);
          name.dataset.tone = agent.tone;
          live.append(U.el('i', 'fsw-act-dot'), name, U.el('span', 'fsw-act-live-text', ` · ${agent.activity || t('Travaille…', 'Working…')}`));
          box.append(live);
          if (agent.steps.length) box.append(activityMore('agent-' + agent.id, agent.steps));
        }
        list.append(box);
      } else if (entry.kind === 'agent-end') {
        const agent = entry.agent;
        const hasSteps = agent.steps.length > 0;
        const box = U.el(hasSteps ? 'details' : 'div', 'fsw-act-item fsw-act-end');
        box.dataset.state = agent.status;
        if (hasSteps) {
          box.open = openActivity.has(entry.id);
          box.addEventListener('toggle', () => {
            if (box.open) openActivity.add(entry.id);
            else openActivity.delete(entry.id);
          });
        }
        const line = U.el(hasSteps ? 'summary' : 'div', 'fsw-act-line');
        const badge = U.el('span', 'fsw-act-badge');
        badge.dataset.tone = agent.tone;
        badge.append(U.icon(agent.status === 'done' ? 'check' : agent.status === 'stopped' ? 'stop' : 'alert'));
        const name = U.el('b', 'fsw-act-agent', agent.label);
        name.dataset.tone = agent.tone;
        const verb =
          agent.status === 'done'
            ? t('a terminé', 'finished')
            : agent.status === 'stopped'
              ? t('a été arrêté', 'stopped')
              : t('a échoué', 'failed');
        line.append(badge, name, U.el('span', 'fsw-act-text', verb));
        if (agent.endedAt > agent.startedAt) {
          line.append(U.el('span', 'fsw-act-dur', ` · ${L.formatElapsed(agent.endedAt - agent.startedAt)}`));
        }
        box.append(line);
        if (hasSteps) {
          const body = U.el('div', 'fsw-act-body');
          body.append(activityStepsList(agent.steps));
          box.append(body);
        }
        list.append(box);
      }
    }
    frag.append(list);
    view.replaceChildren(frag);
    if (keepBottom) view.scrollTop = view.scrollHeight;
  }

  function teamListText() {
    if (!team.list.length) return 'No sub-agent yet. Start one with: fswork agent <role> <task>';
    return team.list
      .map((a) => {
        const status =
          a.status === 'running'
            ? `running: ${a.activity || '...'}`
            : a.status === 'done'
              ? 'done'
              : a.status === 'failed'
                ? `failed: ${L.clip(a.error, 120)}`
                : 'stopped';
        return `#${a.id} ${a.label} — ${status} — task: ${L.clip(a.task.replace(/\s+/g, ' '), 120)}`;
      })
      .join('\n');
  }

  function teamReports(agents) {
    return agents
      .map((a) => {
        const secs = Math.round(((a.endedAt || Date.now()) - a.startedAt) / 1000);
        const head = `=== Sub-agent ${a.id} — ${a.label} — ${a.status} (${secs} s) ===`;
        const task = `Task: ${L.clip(a.task.replace(/\s+/g, ' '), 400)}`;
        if (a.status === 'done') return `${head}\n${task}\nReport:\n${L.clip(a.report || '(empty report)', L.SUB_REPORT)}`;
        if (a.status === 'failed') return `${head}\n${task}\nFailed: ${L.clip(a.error || 'unknown error', 800)}`;
        if (a.status === 'stopped') return `${head}\n${task}\nStopped before the end.`;
        return `${head}\n${task}\nStill running: ${a.activity || ''}`;
      })
      .join('\n\n');
  }

  function pickAgents(target) {
    if (target === 'all') {
      return team.list.length
        ? { list: [...team.list] }
        : { error: 'No sub-agent yet. Start one with: fswork agent <role> <task>' };
    }
    const agent = team.list.find((a) => a.id === target);
    return agent ? { list: [agent] } : { error: `Unknown sub-agent: ${target}. See: fswork agent list` };
  }

  /// Arrête un sous-agent : l'attente de l'orchestrateur se termine tout de suite, la
  /// conversation temporaire est supprimée et l'outil natif en cours (commande) finit sans suite.
  function haltAgent(agent) {
    agent.stopRequested = true;
    agent.status = 'stopped';
    agent.endedAt = agent.endedAt || Date.now();
    try {
      agent.abort?.abort();
    } catch {
      // Rien à faire.
    }
    cleanupAgentChat(agent);
    agent.settle?.();
  }

  function stopAgent(agent) {
    if (!agent || agent.status !== 'running') return false;
    haltAgent(agent);
    teamChanged();
    return true;
  }

  /// Arrête tous les sous-agents en cours (Stop, changement de mode, nouveau message).
  function stopTeam() {
    let changed = false;
    for (const agent of team.list) {
      if (agent.status !== 'running') continue;
      haltAgent(agent);
      changed = true;
    }
    if (changed) teamChanged();
  }

  const subToken = async () => {
    const session = await window.__TAURI_INTERNALS__?.invoke?.('desktop_session');
    if (!session?.accessToken) throw new Error(t('Session expirée : reconnecte-toi.', 'Session expired: sign in again.'));
    return session.accessToken;
  };

  /// Même modèle que la conversation en cours (dernier agentId vu), sinon le choix enregistré.
  const subAgentId = () => {
    if (team.lastAgentId) return team.lastAgentId;
    try {
      const saved = Number(localStorage.getItem('fs.agentId'));
      if (Number.isFinite(saved) && saved !== 0) return saved;
    } catch {
      // Stockage indisponible.
    }
    return -1002;
  };

  const subHeaders = async (stream) => {
    const token = await subToken();
    const headers = {
      authorization: `Bearer ${token}`,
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
  };

  /// Lit le flux SSE de l'API : texte écrit au fil de l'eau et message final (`completed`).
  async function readAgentStream(agent, res) {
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
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('\n');
      if (!data) return;
      let event;
      try {
        event = JSON.parse(data);
      } catch {
        return;
      }
      const type = event?.type ?? '';
      if (type === 'response.output_text.delta') {
        text += event.delta ?? '';
        agent.activity = `${t('Écrit', 'Writing')} : ${L.clip(text.replace(/\s+/g, ' ').trim(), 160)}`;
        teamChanged();
      } else if (type === 'completed' && event.message) {
        message = event.message;
      } else if (type === 'error' || type === 'failed' || type === 'response.failed' || type === 'response.error') {
        failure = event.message || event.error?.message || 'API error';
      }
    };
    const reader = res.body?.getReader?.();
    if (!reader) {
      buffer = await res.text();
      for (const block of buffer.split(/\r?\n\r?\n/)) handle(block);
    } else {
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let cut;
        while ((cut = buffer.indexOf('\n\n')) >= 0) {
          handle(buffer.slice(0, cut));
          buffer = buffer.slice(cut + 2);
        }
      }
      if (buffer.trim()) handle(buffer);
    }
    if (failure) throw new Error(failure);
    if (!message) throw new Error(t('Flux interrompu sans réponse finale.', 'Stream ended without a final message.'));
    return { message, text };
  }

  const agentFetch = (agent, url, headers, body) =>
    prevFetch.call(window, url, { method: 'POST', headers, body: JSON.stringify(body), signal: agent.abort.signal });

  /// Boucle d'un sous-agent : demandes au modèle, exécution de ses outils, rapport final.
  async function runAgent(agent) {
    const model = subAgentId();
    const tools = L.subTools(agent.role);
    const headers = await subHeaders(true);
    let request = {
      url: `${FS_API}/chats/stream`,
      body: {
        agentId: model,
        chatId: agent.chatId,
        enableCanvas: false,
        enableWebSearch: false,
        clientTools: tools,
        initialContent: L.subPrompt(agent.role, agent.task, state.project?.path || ''),
        isIncognito: false,
        isPrivate: true,
      },
    };
    for (let round = 0; round < L.SUB_ROUNDS; round++) {
      if (agent.stopRequested || state.stopped) {
        agent.status = 'stopped';
        return;
      }
      agent.activity = round === 0 ? t('Lecture de la tâche…', 'Reading the task…') : t('Réflexion…', 'Thinking…');
      teamChanged();
      const result = await readAgentStream(agent, await agentFetch(agent, request.url, headers, request.body));
      const message = result.message ?? {};
      const calls = Array.isArray(message.toolCalls) ? message.toolCalls : [];
      const content = typeof message.content === 'string' ? message.content : '';
      if (!calls.length) {
        agent.report = content.trim() || result.text.trim() || t('(aucune réponse)', '(no answer)');
        agent.status = 'done';
        return;
      }
      const results = [];
      for (const call of calls) {
        if (agent.stopRequested || state.stopped) {
          results.push({ callId: call.callId, output: L.STOP_MESSAGE, isError: true });
          continue;
        }
        const name = String(call.name ?? 'inconnu');
        const args = call.arguments && typeof call.arguments === 'object' ? call.arguments : {};
        const target = args.command ?? args.path ?? args.query ?? '';
        agent.activity = activitySingleLabel({ name, target: String(target).replace(/\s+/g, ' ').trim() });
        teamChanged();
        const outcome = await agentTool(agent, name, args);
        const entry = { callId: call.callId, output: L.clip(String(outcome?.output ?? ''), 24000) };
        if (outcome?.isError) entry.isError = true;
        results.push(entry);
      }
      if (agent.stopRequested || state.stopped) {
        agent.status = 'stopped';
        return;
      }
      request = {
        url: `${FS_API}/chats/${agent.chatId}`,
        body: { content: '', enableCanvas: false, enableWebSearch: false, agentId: model, clientTools: tools, toolResults: results },
      };
    }
    throw new Error(t(`Arrêté après ${L.SUB_ROUNDS} étapes (limite).`, `Stopped after ${L.SUB_ROUNDS} steps (limit).`));
  }

  /// Supprime la conversation temporaire du sous-agent dans le compte (au mieux, une seule fois).
  function cleanupAgentChat(agent) {
    if (!agent.chatId) return agent.cleaning ?? Promise.resolve();
    const chatId = agent.chatId;
    agent.chatId = '';
    agent.cleaning = (async () => {
      try {
        const token = await subToken();
        await prevFetch.call(window, `${FS_API}/chats/${chatId}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
        });
      } catch {
        // Nettoyage au mieux : un échec ne change pas le résultat du sous-agent.
      }
    })();
    return agent.cleaning;
  }

  function startAgent(role, task) {
    const id = ++team.serial;
    const agent = {
      id,
      role,
      label: L.subLabel(role, id),
      task: String(task ?? '').trim(),
      status: 'running',
      activity: '',
      report: '',
      error: '',
      chatId: crypto.randomUUID(),
      abort: new AbortController(),
      stopRequested: false,
      startedAt: Date.now(),
      endedAt: 0,
    };
    let settle;
    agent.done = new Promise((resolve) => {
      settle = resolve;
    });
    agent.settle = () => settle();
    team.list.push(agent);
    while (team.list.length > 16) team.list.shift();
    if (!team.ticker) {
      team.ticker = setInterval(() => {
        if (!teamRunning()) {
          clearInterval(team.ticker);
          team.ticker = 0;
        }
        if (state.dockOpen && state.dockTab === 'agents') {
          try {
            renderTeam();
          } catch {
            // Rendu au mieux.
          }
        }
      }, 1000);
    }
    teamChanged(true);
    (async () => {
      try {
        await runAgent(agent);
        if (agent.status === 'running') agent.status = 'done';
      } catch (e) {
        if (agent.stopRequested || state.stopped || e?.name === 'AbortError') agent.status = 'stopped';
        else {
          agent.status = 'failed';
          agent.error = String(e?.message ?? e);
        }
      } finally {
        agent.endedAt = agent.endedAt || Date.now();
        agent.abort = null;
        await cleanupAgentChat(agent);
        teamChanged(true);
        settle();
      }
    })();
    return agent;
  }

  async function blockedAgentStep(agent, name, args, reason) {
    const step = record(name, args, agent.label, agent.id);
    finish(step, 'blocked', reason);
    return { output: reason, isError: true };
  }

  /// Outils dans `run_command` d'un sous-agent : fswork reste local, le reste suit ses droits.
  async function agentTool(agent, name, args) {
    const command = name === 'run_command' ? String(args?.command ?? '').trim() : '';
    if (L.isFswork(command)) {
      const parsed = L.parseFswork(command, { browse: !IS_MAC });
      if (!parsed) return blockedAgentStep(agent, 'role', { command }, 'Unknown fswork command. See: fswork help');
      if (parsed.kind === 'help') {
        const step = record('role', { role: 'help' }, agent.label, agent.id);
        finish(step, 'done', '');
        return { output: parsed.text, isError: false };
      }
      if (parsed.kind === 'role') {
        return blockedAgentStep(agent, 'role', { role: parsed.role }, 'Refused: sub-agents keep their role. Do not retry; finish with a report.');
      }
      if (parsed.kind === 'agent') {
        return blockedAgentStep(agent, 'agent', { command: L.clip(command, 300) }, 'Refused: only the orchestrator can start or manage sub-agents.');
      }
      if (parsed.kind === 'refuse') return blockedAgentStep(agent, 'browse', { command: L.clip(command, 300) }, parsed.message);
      if (parsed.kind === 'browse') {
        const step = record('browse', { command: command.replace(/^fswork\s+browse\s*/i, '') }, agent.label, agent.id);
        if (!L.allowed('equipe', agent.role, 'run_command')) {
          const reason = L.subRefusal(agent.role, 'run_command');
          finish(step, 'blocked', reason);
          return { output: reason, isError: true };
        }
        if (parsed.op === 'help') {
          finish(step, 'done', '');
          return { output: parsed.text, isError: false };
        }
        try {
          const output = await useBrowser(parsed);
          if (agent.stopRequested || state.stopped) {
            finish(step, 'blocked', L.STOP_MESSAGE);
            return { output: L.STOP_MESSAGE, isError: true };
          }
          finish(step, 'done', output);
          return { output, isError: false };
        } catch (e) {
          finish(step, 'failed', e.message);
          return { output: e.message, isError: true };
        }
      }
      return blockedAgentStep(agent, 'role', { command: L.clip(command, 300) }, 'Unknown fswork command. See: fswork help');
    }
    return runAgentTool(agent, name, args);
  }

  /// Appelle l'outil de l'application (IPC Tauri) sans passer par handleTool.
  async function invokeTool(name, args) {
    if (!window.__TAURI_INTERNALS__?.invoke) throw new Error('IPC unavailable.');
    subToolCall = true;
    let pending;
    try {
      pending = window.__TAURI_INTERNALS__.invoke('desktop_tools_run', { name, arguments: args });
    } finally {
      subToolCall = false;
    }
    return pending;
  }

  async function runAgentTool(agent, name, args) {
    const step = record(name, args, agent.label, agent.id);
    if (agent.stopRequested || state.stopped) {
      finish(step, 'blocked', L.STOP_MESSAGE);
      return { output: L.STOP_MESSAGE, isError: true };
    }
    if (!L.allowed('equipe', agent.role, name)) {
      const reason = L.subRefusal(agent.role, name);
      finish(step, 'blocked', reason);
      return { output: reason, isError: true };
    }
    if (name === 'run_command' && !/^(fsplus|fsmcp)(\s|$)/i.test(String(args?.command ?? '').trim())) {
      const result = await shellCommand(args);
      if (agent.stopRequested || state.stopped) {
        finish(step, 'blocked', L.STOP_MESSAGE);
        return { output: L.STOP_MESSAGE, isError: true };
      }
      finish(step, result.isError ? 'failed' : 'done', result.output);
      return { output: result.output, isError: result.isError };
    }
    let snap = null;
    if (L.EDITORS.has(name) && typeof args.path === 'string') {
      try {
        const copy = await native('before', { path: args.path });
        if (copy && typeof copy.snap === 'string') {
          snap = copy.snap;
          step.snap = snap;
          step.existed = copy.existed;
          if (name === 'write_file' && typeof copy.text === 'string') step.before = copy.text;
        }
      } catch (e) {
        step.problem = t(`Sauvegarde impossible : ${e.message}`, `Snapshot failed: ${e.message}`);
      }
      if (agent.stopRequested || state.stopped) {
        finish(step, 'blocked', L.STOP_MESSAGE);
        return { output: L.STOP_MESSAGE, isError: true };
      }
    }
    let ok = false;
    let output = '';
    try {
      const raw = await invokeTool(name, args);
      const parsed = L.toolResult(raw);
      ok = parsed.ok;
      output = parsed.output;
    } catch (e) {
      output = String(e?.message ?? e);
    }
    if (agent.stopRequested || state.stopped) {
      finish(step, 'blocked', L.STOP_MESSAGE);
      return { output: L.STOP_MESSAGE, isError: true };
    }
    if (ok && snap) {
      try {
        await native('after', { snap });
      } catch {
        step.snap = null;
      }
    }
    finish(step, ok ? 'done' : 'failed', output);
    return { output, isError: !ok };
  }

  /// Commandes `fswork agent ...` de l'orchestrateur (Équipe).
  async function handleAgentCommand(parsed, command) {
    const short = command.replace(/^fswork\s+agent\s*/i, '');
    const step = record('agent', { command: L.clip(short, 1000) });
    if (state.stopped) return refuse(step, L.STOP_MESSAGE);
    if (parsed.op === 'help') {
      finish(step, 'done', '');
      return reply(parsed.text, false);
    }
    if (state.mode !== 'equipe') {
      return refuse(step, 'Sub-agents work only in Équipe mode. Switch the Work agent to Équipe to start sub-agents.');
    }
    if (parsed.op === 'refuse') return refuse(step, parsed.message);
    if (parsed.op === 'list') {
      finish(step, 'done', '');
      return reply(teamListText(), false);
    }
    if (parsed.op === 'start') {
      if (teamRunning() >= L.SUB_MAX) {
        return refuse(step, `Too many sub-agents are running (${L.SUB_MAX} max). Wait for one with: fswork agent wait all`);
      }
      const agent = startAgent(parsed.role, parsed.task);
      finish(step, 'done', `#${agent.id} ${agent.label}`);
      return reply(L.agentStarted(agent.id, parsed.role), false);
    }
    const pick = pickAgents(parsed.target);
    if (pick.error) return refuse(step, pick.error);
    if (parsed.op === 'stop') {
      const stopped = pick.list.filter((a) => stopAgent(a)).map((a) => `#${a.id} ${a.label}`);
      finish(step, 'done', '');
      return reply(stopped.length ? `Stopped: ${stopped.join(', ')}.` : 'No sub-agent was running.', false);
    }
    if (parsed.op === 'wait') {
      const pending = pick.list.filter((a) => a.status === 'running');
      if (pending.length) {
        let timer;
        await Promise.race([
          Promise.all(pending.map((a) => a.done)),
          new Promise((resolve) => {
            timer = setTimeout(resolve, 20 * 60 * 1000);
          }),
        ]);
        clearTimeout(timer);
      }
      if (state.stopped) {
        finish(step, 'blocked', L.STOP_MESSAGE);
        return reply(L.STOP_MESSAGE, true);
      }
      const text = teamReports(pick.list);
      finish(step, 'done', '');
      return reply(text, false);
    }
    return refuse(step, 'Unknown fswork agent command. See: fswork agent help');
  }

  // --- Effet hiver : petit bac à neige jouable sur une nouvelle conversation ---------------------
  // Neige douce dans le fond du chat (derrière l'interface), congère arrondie posée sur le bord du champ de saisie et bonshommes de neige.
  // On attrape la boule libre à la souris : on peut la lever, la lâcher (elle s'écrase en un petit
  // monticule) ou la faire rouler sur la congère. En roulant, elle grossit, creuse un sillon, mange
  // les monticules et renverse les bonshommes sur son passage. Un clic sur un bonhomme le fait
  // s'effondrer en morceaux et laisse un tas ; un clic sur la congère y fait naître une petite
  // boule. Quand tout est tombé, les bonshommes se reconstruisent tout seuls au bout d'un moment.
  // L'accueil classique (logo, message, saisie) reste intact et le calque laisse passer la souris.

  let winter = null;
  let winterMotionBound = false;
  let winterWatchWrap = null;
  let winterResizeObserver = null;

  const WINTER_W = 864;
  const WINTER_H = 240;
  const WINTER_DRIFT_Y = 174; // haut du bloc congère dans la scène (66 px de haut, collé au champ)
  const WINTER_DRIFT_K = 66 / 80;
  const WINTER_BALL_HOME = { x: 198, r: 22 };
  const WINTER_BALL_NEW_R = 18;
  const WINTER_BALL_GROW_R = 44;
  const WINTER_BALL_MAX_R = 52;

  const WINTER_DEFS =
    '<svg width="0" height="0" aria-hidden="true" style="position:absolute"><defs>' +
    '<radialGradient id="fsw-snow-grad" cx="36%" cy="28%" r="82%">' +
    '<stop offset="0" stop-color="#ffffff"/><stop offset=".68" stop-color="#f4f6fa"/><stop offset="1" stop-color="#cbd4e3"/>' +
    '</radialGradient>' +
    '<linearGradient id="fsw-drift-grad" gradientUnits="userSpaceOnUse" x1="0" y1="20" x2="0" y2="112">' +
    '<stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#f1f4f9"/><stop offset="1" stop-color="#d5dce9"/>' +
    '</linearGradient></defs></svg>';

  const WINTER_BALL =
    '<svg viewBox="0 0 54 54" aria-hidden="true">' +
    '<circle cx="27" cy="27" r="26" fill="url(#fsw-snow-grad)"/>' +
    '<path d="M12 38C20 44 34 44 42 38" fill="none" stroke="#c6d0e2" stroke-width="2" opacity=".6"/>' +
    '<path d="M18 16C22 12 30 11 36 14" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" opacity=".8"/>' +
    '</svg>';

  const WINTER_SNOWMEN = [
    {
      name: 'left',
      cls: 'fsw-sm-left',
      fr: 'Faire tomber le bonhomme',
      en: 'Knock the snowman down',
      cx: 107,
      w: 78,
      h: 97,
      dir: -1,
      r: 24,
      pileAmp: 9,
      pileSigma: 24,
      svg:
        '<svg viewBox="0 0 90 112" aria-hidden="true">' +
        '<circle cx="45" cy="83" r="26" fill="url(#fsw-snow-grad)"/>' +
        '<circle cx="45" cy="40" r="19" fill="url(#fsw-snow-grad)"/>' +
        '<circle cx="38.5" cy="36" r="2.4" fill="#23252b"/><circle cx="51.5" cy="36" r="2.4" fill="#23252b"/>' +
        '<path d="M45 40L62 43.5L45 47Z" fill="#ef8a4b"/>' +
        '<circle cx="34" cy="46" r="3.4" fill="#f1b3a8" opacity=".55"/><circle cx="56" cy="46" r="3.4" fill="#f1b3a8" opacity=".55"/>' +
        '<circle cx="45" cy="72" r="2.7" fill="#2a2c33"/><circle cx="45" cy="84" r="2.7" fill="#2a2c33"/>' +
        '<g class="fsw-arm fsw-arm-right" fill="none" stroke="#7a5136" stroke-width="3" stroke-linecap="round">' +
        '<path d="M67 76C76 72 81 66 84 58M76 69l7-2M80 64l2-6"/></g>' +
        '<g class="fsw-arm" fill="none" stroke="#7a5136" stroke-width="3" stroke-linecap="round">' +
        '<path d="M23 76C14 72 9 66 6 58M14 69l-7-2M10 64l-2-6"/></g>' +
        '</svg>',
    },
    {
      name: 'big',
      cls: 'fsw-sm-big',
      fr: 'Faire tomber le bonhomme',
      en: 'Knock the snowman down',
      cx: 680,
      w: 92,
      h: 115,
      dir: -1,
      r: 32,
      pileAmp: 12,
      pileSigma: 30,
      svg:
        '<svg viewBox="0 0 120 150" aria-hidden="true">' +
        '<circle cx="60" cy="118" r="31" fill="url(#fsw-snow-grad)"/>' +
        '<circle cx="60" cy="86" r="27" fill="url(#fsw-snow-grad)"/>' +
        '<circle cx="60" cy="42" r="24" fill="url(#fsw-snow-grad)"/>' +
        '<circle cx="51" cy="38" r="3.2" fill="#23252b"/><circle cx="69" cy="38" r="3.2" fill="#23252b"/>' +
        '<circle cx="52" cy="37" r="1" fill="#fff"/><circle cx="70" cy="37" r="1" fill="#fff"/>' +
        '<path d="M60 43L84 47.5L60 52Z" fill="#ef8a4b"/>' +
        '<circle cx="43" cy="49" r="4.2" fill="#f1b3a8" opacity=".55"/><circle cx="77" cy="49" r="4.2" fill="#f1b3a8" opacity=".55"/>' +
        '<circle cx="60" cy="74" r="3.1" fill="#2a2c33"/><circle cx="60" cy="88" r="3.1" fill="#2a2c33"/><circle cx="60" cy="102" r="3.1" fill="#2a2c33"/>' +
        '<g class="fsw-arm fsw-arm-right" fill="none" stroke="#7a5136" stroke-width="3.4" stroke-linecap="round">' +
        '<path d="M85 78C97 73 103 65 107 54M96 70l8-2M101 64l3-7"/></g>' +
        '<g class="fsw-arm" fill="none" stroke="#7a5136" stroke-width="3.4" stroke-linecap="round">' +
        '<path d="M35 78C23 73 17 65 13 54M24 70l-8-2M19 64l-3-7"/></g>' +
        '</svg>',
    },
    {
      name: 'scarf',
      cls: 'fsw-sm-scarf',
      fr: 'Faire tomber le bonhomme',
      en: 'Knock the snowman down',
      cx: 772,
      w: 52,
      h: 71,
      dir: 1,
      r: 17,
      pileAmp: 8,
      pileSigma: 19,
      svg:
        '<svg viewBox="0 0 70 96" aria-hidden="true">' +
        '<circle cx="35" cy="68" r="22" fill="url(#fsw-snow-grad)"/>' +
        '<circle cx="35" cy="30" r="15" fill="url(#fsw-snow-grad)"/>' +
        '<circle cx="29.5" cy="27" r="2.1" fill="#23252b"/><circle cx="40.5" cy="27" r="2.1" fill="#23252b"/>' +
        '<path d="M35 30L48 32.8L35 35.6Z" fill="#ef8a4b"/>' +
        '<path d="M21 43C27 48 43 48 49 43L49 49C43 53 27 53 21 49Z" fill="#c8463a"/>' +
        '<path d="M43 49L48 50L46 68L40 67Z" fill="#c8463a"/>' +
        '<path d="M41 67v4M43 67v4M45 67v4" fill="none" stroke="#c8463a" stroke-width="1.6" stroke-linecap="round"/>' +
        '<circle cx="35" cy="60" r="2.2" fill="#2a2c33"/><circle cx="35" cy="71" r="2.2" fill="#2a2c33"/>' +
        '<g class="fsw-arm fsw-arm-right" fill="none" stroke="#7a5136" stroke-width="2.6" stroke-linecap="round">' +
        '<path d="M55 62C62 58 66 53 68 45M62 55l5-1M65 51l1-5"/></g>' +
        '</svg>',
    },
    {
      name: 'tiny',
      cls: 'fsw-sm-tiny',
      fr: 'Faire tomber le bonhomme',
      en: 'Knock the snowman down',
      cx: 825,
      w: 38,
      h: 54,
      dir: 1,
      r: 12,
      pileAmp: 6,
      pileSigma: 15,
      svg:
        '<svg viewBox="0 0 48 68" aria-hidden="true">' +
        '<circle cx="24" cy="49" r="16" fill="url(#fsw-snow-grad)"/>' +
        '<circle cx="24" cy="22" r="10.5" fill="url(#fsw-snow-grad)"/>' +
        '<circle cx="20.5" cy="20" r="1.6" fill="#23252b"/><circle cx="27.5" cy="20" r="1.6" fill="#23252b"/>' +
        '<path d="M24 22L34 24L24 26Z" fill="#ef8a4b"/>' +
        '<circle cx="24" cy="41" r="1.8" fill="#2a2c33"/><circle cx="24" cy="49" r="1.8" fill="#2a2c33"/>' +
        '<path d="M9 45C4 42 2 38 1 33M39 45C44 42 46 38 47 33" fill="none" stroke="#7a5136" stroke-width="2.2" stroke-linecap="round"/>' +
        '</svg>',
    },
  ];

  function winterBase(x) {
    const raw = 46 + 9 * Math.sin(x / 86 + 0.4) + 4.5 * Math.sin(x / 34 + 1.2);
    // Les extrémités s'affinent en douceur (comme les coins arrondis du champ de saisie).
    const edge = Math.min(1, Math.min(x, WINTER_W - x) / 30);
    const w = edge * edge * (3 - 2 * edge);
    return 60 - (60 - raw) * w;
  }

  // Somme des tas (positifs) et des creux (négatifs) à l'abscisse x.
  function winterPile(x) {
    let sum = 0;
    for (const p of winter.piles) {
      const dx = x - p.x;
      sum += p.amp * Math.exp(-(dx * dx) / (2 * p.sigma * p.sigma));
    }
    return sum;
  }

  function winterSurfaceSvg(x) {
    return Math.max(20, Math.min(72, winterBase(x) - winterPile(x)));
  }

  // Dessus de la neige (coordonnée de la scène) à l'abscisse x.
  function winterSurfaceY(x) {
    return WINTER_DRIFT_Y + winterSurfaceSvg(x) * WINTER_DRIFT_K;
  }

  // Congère : bord ondulé, coins bas arrondis comme ceux du champ de saisie, tas et sillons.
  function winterDrawDrift() {
    if (!winter || !winter.driftFill) return;
    let top = `M0 ${winterSurfaceSvg(0).toFixed(1)}`;
    for (let x = 6; x <= WINTER_W; x += 6) top += `L${x} ${winterSurfaceSvg(x).toFixed(1)}`;
    winter.driftLine.setAttribute('d', top);
    winter.driftFill.setAttribute('d', `${top}L${WINTER_W} 62Q${WINTER_W} 80 846 80L18 80Q0 80 0 62Z`);
  }

  // hold > 0 : le tas (ou le creux) tient quelques secondes puis se comble tout seul.
  function winterAddPile(x, amp, sigma, hold) {
    winter.piles.push({ x, amp: 0, target: amp, sigma, hold: hold || 0 });
    winter.dirty = true;
  }

  // Sillon creusé par la boule qui roule : creux négatif, et les monticules traversés sont mangés.
  function winterTrench(x, r) {
    if (!winter) return;
    for (const p of winter.piles) {
      if (p.target > 0 && Math.abs(p.x - x) < r * 1.15) p.target = 0;
    }
    if (winter.piles.length > 84) {
      const idx = winter.piles.findIndex((p) => p.target < 0 || p.amp < 0);
      if (idx >= 0) winter.piles.splice(idx, 1);
    }
    const depth = 2.2 + r * 0.09;
    winter.piles.push({ x, amp: 0, target: -depth, sigma: Math.max(9, r * 0.8), hold: 2.8 });
    winter.dirty = true;
  }

  function buildWinter() {
    const layer = U.el('div', 'fsw-winter');
    layer.id = 'fsw-winter';
    layer.hidden = true;
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = WINTER_DEFS;

    const stage = U.el('div', 'fsw-winter-stage');
    const inner = U.el('div', 'fsw-winter-inner');

    const drift = U.el('div', 'fsw-winter-drift');
    drift.innerHTML =
      '<svg viewBox="0 0 864 80" preserveAspectRatio="none" aria-hidden="true">' +
      '<path class="fsw-drift-fill" fill="url(#fsw-drift-grad)"/>' +
      // Bords de la congère qui retombent sur les coins du champ de saisie, comme un drap de neige.
      '<path d="M0 58C12 54 28 58 34 72C38 84 34 98 25 108C19 115 9 113 5 102C1 92 0 76 0 58Z" fill="url(#fsw-drift-grad)"/>' +
      '<path d="M864 58C852 54 836 58 830 72C826 84 830 98 839 108C845 115 855 113 859 102C863 92 864 76 864 58Z" fill="url(#fsw-drift-grad)"/>' +
      '<path class="fsw-drift-line" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" opacity=".92"/>' +
      '</svg>';

    // Zone cliquable sur la bande de la congère : un clic y fait naître une petite boule.
    const shelf = U.el('div', 'fsw-winter-shelf');
    shelf.style.position = 'absolute';
    shelf.style.left = '0';
    shelf.style.top = `${WINTER_DRIFT_Y}px`;
    shelf.style.width = `${WINTER_W}px`;
    shelf.style.height = `${WINTER_H - WINTER_DRIFT_Y}px`;
    shelf.style.zIndex = '1';
    shelf.style.background = 'transparent';
    shelf.style.pointerEvents = 'auto';
    shelf.style.touchAction = 'none';
    shelf.style.cursor = 'pointer';

    const snowmen = [];
    for (const sm of WINTER_SNOWMEN) {
      const node = U.el('div', `fsw-snowman ${sm.cls}`);
      node.title = t(sm.fr, sm.en);
      node.innerHTML = sm.svg;
      node.style.zIndex = '3';
      const item = { ...sm, el: node, alive: true, hideTimer: 0, rebornTimer: 0, hopTimer: 0, knockTimer: 0, anim: null };
      node.addEventListener('dragstart', (e) => e.preventDefault());
      node.addEventListener('click', (e) => {
        if (!e.isTrusted || !winter || !winter.visible || !item.alive) return;
        // Effondrement immédiat en morceaux ; le bonhomme à écharpe laisse des bribes rouges.
        winterKnock(item, 0);
      });
      snowmen.push(item);
    }

    const ball = U.el('div', 'fsw-winter-ball');
    ball.title = t('Attraper la boule de neige', 'Grab the snowball');
    ball.innerHTML = WINTER_BALL;
    ball.style.zIndex = '4';
    ball.style.touchAction = 'none';
    if (ball.firstElementChild) ball.firstElementChild.style.transformOrigin = '50% 50%';
    ball.addEventListener('dragstart', (e) => e.preventDefault());

    inner.append(drift, shelf, ...snowmen.map((s) => s.el), ball);
    stage.append(inner);

    const canvas = document.createElement('canvas');
    canvas.className = 'fsw-winter-snow';
    layer.append(stage, canvas);

    winter = {
      layer,
      stage,
      inner,
      canvas,
      ctx: null,
      flakes: [],
      sprite: null,
      holes: [],
      holesAt: 0,
      bursts: [],
      piles: [],
      snowmen,
      driftFill: drift.querySelector('.fsw-drift-fill'),
      driftLine: drift.querySelector('.fsw-drift-line'),
      shelf,
      ball,
      ballSvg: ball.firstElementChild,
      free: {
        x: WINTER_BALL_HOME.x,
        y: 0,
        r: WINTER_BALL_HOME.r,
        spin: 0,
        tx: WINTER_BALL_HOME.x,
        ty: 0,
        air: false,
        dragging: false,
        falling: false,
        grounded: true,
        vy: 0,
        dir: 0,
        trenchAcc: 0,
        pointerId: -1,
      },
      raf: 0,
      last: 0,
      drawnAt: 0,
      applied: '',
      w: 0,
      h: 0,
      dpr: 1,
      left: 0,
      top: 0,
      anchorX: 0,
      anchorY: 0,
      scale: 1,
      visible: false,
      reduce: false,
      resetTimer: 0,
      dirty: true,
    };

    // --- Attraper, lever, lâcher la boule libre ---------------------------------------------
    ball.addEventListener('pointerdown', (e) => {
      if (!e.isTrusted || e.button !== 0 || !winter || !winter.visible) return;
      e.preventDefault();
      const f = winter.free;
      f.dragging = true;
      f.falling = false;
      f.vy = 0;
      f.grounded = false;
      f.pointerId = e.pointerId;
      f.dir = 0;
      f.trenchAcc = 0;
      ball.hidden = false;
      ball.classList.remove('is-returned');
      ball.classList.add('is-dragging');
      try {
        ball.setPointerCapture(e.pointerId);
      } catch (err) {}
      const p = winterPointer(e);
      winterAim(p.x, p.y);
    });
    ball.addEventListener('pointermove', (e) => {
      if (!winter || !winter.visible || !winter.free.dragging || e.pointerId !== winter.free.pointerId) return;
      const p = winterPointer(e);
      winterAim(p.x, p.y);
    });
    const endDrag = (e) => {
      if (!winter || !winter.free.dragging) return;
      const f = winter.free;
      if (e && e.pointerId !== undefined && e.pointerId !== f.pointerId) return;
      f.dragging = false;
      f.pointerId = -1;
      ball.classList.remove('is-dragging');
      if (e && ball.hasPointerCapture?.(e.pointerId)) {
        try {
          ball.releasePointerCapture(e.pointerId);
        } catch (err) {}
      }
      const surf = winterSurfaceY(f.x);
      if (f.air || f.y < surf - f.r - 2) {
        // Lâchée en l'air : elle tombe et s'écrase sur la congère.
        f.air = true;
        f.falling = true;
        f.grounded = false;
        f.vy = 0;
        f.tx = f.x;
        f.ty = f.y;
      } else {
        // Lâchée au sol : elle reste posée là où elle est.
        f.air = false;
        f.falling = false;
        f.grounded = true;
        f.tx = f.x;
        f.ty = surf - f.r + 4;
      }
    };
    ball.addEventListener('pointerup', endDrag);
    ball.addEventListener('pointercancel', endDrag);

    // Un clic sur la congère y fait apparaître (ou replacer) une petite boule.
    shelf.addEventListener('pointerdown', (e) => {
      if (!e.isTrusted || e.button !== 0 || !winter || !winter.visible) return;
      e.preventDefault();
      const p = winterPointer(e);
      winterDropBall(p.x);
    });

    winterFreeReset();
    winterDrawDrift();
    return winter;
  }

  // Coordonnées client → scène (864 x 240, avant mise à l'échelle).
  function winterPointer(e) {
    const r = winter.inner.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / Math.max(1, r.width)) * WINTER_W,
      y: ((e.clientY - r.top) / Math.max(1, r.height)) * WINTER_H,
    };
  }

  // Positionne la boule libre (styles inline : left/top/width/height dans la scène).
  function winterPlaceFree() {
    if (!winter || !winter.ball) return;
    const f = winter.free;
    const b = winter.ball;
    b.style.left = `${(f.x - f.r).toFixed(1)}px`;
    b.style.top = `${(f.y - f.r).toFixed(1)}px`;
    b.style.width = `${(f.r * 2).toFixed(1)}px`;
    b.style.height = `${(f.r * 2).toFixed(1)}px`;
    if (winter.ballSvg) winter.ballSvg.style.transform = `rotate(${f.spin.toFixed(1)}deg)`;
  }

  // Cible de la boule quand on la promène : en l'air si le pointeur est au-dessus de la congère,
  // sinon elle roule sur la surface.
  function winterAim(px, py) {
    if (!winter) return;
    const f = winter.free;
    f.tx = clamp(px, f.r, WINTER_W - f.r);
    const surf = winterSurfaceY(f.tx);
    if (py < surf - 8) {
      f.air = true;
      f.ty = clamp(py, f.r, surf - f.r - 8);
    } else {
      f.air = false;
      f.ty = surf - f.r + 4;
    }
  }

  // Un clic sur la congère : petite boule qui sort de la neige sous le pointeur.
  function winterDropBall(px) {
    if (!winter) return;
    const f = winter.free;
    const b = winter.ball;
    if (f.dragging) {
      if (b.hasPointerCapture?.(f.pointerId)) {
        try {
          b.releasePointerCapture(f.pointerId);
        } catch (err) {}
      }
    }
    f.dragging = false;
    f.pointerId = -1;
    b.classList.remove('is-dragging', 'is-returned');
    f.r = WINTER_BALL_NEW_R;
    f.x = clamp(px, f.r, WINTER_W - f.r);
    f.y = winterSurfaceY(f.x) - f.r + 4;
    f.tx = f.x;
    f.ty = f.y;
    f.spin = 0;
    f.air = false;
    f.falling = false;
    f.vy = 0;
    f.grounded = true;
    f.dir = 0;
    f.trenchAcc = 0;
    b.hidden = false;
    winterPlaceFree();
    winterPuffAt(f.x, winterSurfaceY(f.x) - 4, 10, 0.8);
    winterPulse(b);
  }

  // Remet la boule libre à sa position de départ.
  function winterFreeReset() {
    if (!winter) return;
    const f = winter.free;
    const b = winter.ball;
    if (f.dragging && b.hasPointerCapture?.(f.pointerId)) {
      try {
        b.releasePointerCapture(f.pointerId);
      } catch (err) {}
    }
    f.x = WINTER_BALL_HOME.x;
    f.r = WINTER_BALL_HOME.r;
    f.y = winterSurfaceY(f.x) - f.r + 4;
    f.tx = f.x;
    f.ty = f.y;
    f.spin = 0;
    f.air = false;
    f.dragging = false;
    f.falling = false;
    f.grounded = true;
    f.vy = 0;
    f.dir = 0;
    f.trenchAcc = 0;
    f.pointerId = -1;
    b.hidden = false;
    b.classList.remove('is-dragging', 'is-returned');
    winterPlaceFree();
  }

  // Gerbe de neige à des coordonnées de la scène (864 x 240, avant mise à l'échelle).
  // biasX décale la gerbe sur le côté (par exemple dans le sens de la boule qui percute).
  function winterPuffAt(ix, iy, count, power, biasX, color) {
    if (!winter || !winter.ctx || !winter.visible || winter.reduce) return;
    const cx = winter.anchorX + (ix - WINTER_W / 2) * winter.scale - winter.left;
    const cy = winter.anchorY - (WINTER_H - iy) * winter.scale - winter.top;
    const bias = biasX || 0;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = (30 + Math.random() * 95) * power;
      winter.bursts.push({
        x: cx,
        y: cy,
        vx: Math.cos(a) * speed + bias * (0.55 + Math.random() * 0.6),
        vy: Math.sin(a) * speed - 45 * power,
        r: 1.5 + Math.random() * 2.6,
        life: 0.5 + Math.random() * 0.45,
        age: 0,
        color: color || '#ffffff',
      });
    }
  }

  // Bascule d'un bonhomme percuté par la boule : il part dans le sens de la boule, tourne,
  // rebondit une fois puis s'affaisse. Passe par l'API Web Animations pour ne pas dépendre
  // des styles ; si elle manque, la classe .is-down fait la chute simple.
  function winterTumble(sm, push) {
    const svg = sm.el.firstElementChild;
    if (!svg || !svg.animate || winter.reduce) return 0;
    if (sm.anim) sm.anim.cancel();
    svg.style.animation = 'none';
    const dx = push * sm.w;
    const tilt = push * (sm.w > 60 ? 74 : 86);
    const hop = Math.max(8, Math.round(sm.h * 0.12));
    const drop = Math.max(6, Math.round(sm.h * 0.16));
    sm.anim = svg.animate([
      { transform: 'translate(0, 0) rotate(0deg) scale(1, 1)', opacity: 1, offset: 0 },
      { transform: `translate(${(dx * 0.28).toFixed(1)}px, ${-hop}px) rotate(${(tilt * 0.32).toFixed(1)}deg) scale(1.05, 0.95)`, opacity: 1, offset: 0.24 },
      { transform: `translate(${(dx * 0.62).toFixed(1)}px, 0px) rotate(${(tilt * 0.7).toFixed(1)}deg) scale(1.04, 0.88)`, opacity: 1, offset: 0.52 },
      { transform: `translate(${(dx * 0.8).toFixed(1)}px, ${-hop * 0.3}px) rotate(${(tilt * 0.88).toFixed(1)}deg) scale(1.02, 0.92)`, opacity: 1, offset: 0.68 },
      { transform: `translate(${dx.toFixed(1)}px, ${drop}px) rotate(${tilt.toFixed(1)}deg) scale(1, 0.72)`, opacity: 0.92, offset: 0.86 },
      { transform: `translate(${(dx * 1.06).toFixed(1)}px, ${drop + 3}px) rotate(${(tilt * 1.08).toFixed(1)}deg) scale(0.86, 0.3)`, opacity: 0, offset: 1 },
    ], { duration: 520, easing: 'cubic-bezier(.24, .62, .32, 1)', fill: 'forwards' });
    return 520;
  }

  // Petit écrasement de la boule au moment de l'impact.
  function winterPulse(node) {
    const svg = node && node.firstElementChild;
    if (!svg || !svg.animate || winter.reduce) return;
    svg.animate([
      { transform: 'scale(1.16, 0.86)' },
      { transform: 'scale(0.97, 1.03)', offset: 0.55 },
      { transform: 'scale(1, 1)' },
    ], { duration: 280, easing: 'ease-out' });
  }

  // Remet un bonhomme à neuf : annule timers et animation de chute en cours.
  function winterHeal(sm) {
    clearTimeout(sm.hideTimer);
    clearTimeout(sm.rebornTimer);
    clearTimeout(sm.hopTimer);
    clearTimeout(sm.knockTimer);
    if (sm.anim) {
      sm.anim.cancel();
      sm.anim = null;
    }
    const svg = sm.el.firstElementChild;
    if (svg) {
      svg.style.animation = '';
      svg.style.transform = '';
      svg.style.opacity = '';
    }
    sm.alive = true;
    sm.el.hidden = false;
    sm.el.classList.remove('is-down', 'is-hop', 'is-reborn');
  }

  // push : sens de la poussée (0 pour un clic, +1/-1 pour la boule qui percute).
  function winterKnock(sm, push) {
    if (!winter || !sm.alive) return;
    sm.alive = false;
    clearTimeout(sm.hideTimer);
    clearTimeout(sm.hopTimer);
    sm.el.classList.remove('is-hop', 'is-reborn');
    sm.el.classList.add('is-down');
    const tumble = push ? winterTumble(sm, push) : 0;
    sm.hideTimer = setTimeout(() => {
      if (!sm.alive) sm.el.hidden = true;
    }, tumble || 360);
    winterAddPile(sm.cx, sm.pileAmp, sm.pileSigma);
    const y = winterSurfaceY(sm.cx) - sm.h * 0.5;
    winterPuffAt(sm.cx, y, push ? 20 : 16, push ? 1.3 : 1.05, push ? push * 110 : 0);
    if (sm.name === 'scarf') winterPuffAt(sm.cx, y + 4, 7, 0.85, push ? push * 60 : 0, '#c8463a');
    winterCheckClear();
  }

  // La boule qui roule (ou qui atterrit) percute les bonshommes qu'elle chevauche.
  function winterBallHit(dir) {
    if (!winter) return;
    const f = winter.free;
    const surf = winterSurfaceY(f.x);
    if (f.y + f.r < surf - 16) return; // trop haut dans les airs
    for (const sm of winter.snowmen) {
      if (!sm.alive) continue;
      if (Math.abs(f.x - sm.cx) < f.r + sm.w * 0.32) {
        const push = Math.sign(sm.cx - f.x) || dir || 1;
        winterKnock(sm, push);
        winterPuffAt(sm.cx - push * sm.w * 0.12, winterSurfaceY(sm.cx) - sm.h * 0.55, 20, 1.45, push * 160);
        f.r = Math.min(WINTER_BALL_MAX_R, f.r + 3);
        if (!f.air && !f.falling) f.y = winterSurfaceY(f.x) - f.r + 4;
        winterPulse(winter.ball);
        winterPlaceFree();
      }
    }
  }

  function winterCheckClear() {
    if (!winter || !winter.visible || winter.resetTimer) return;
    if (!winter.snowmen.every((s) => !s.alive)) return;
    // Tout est tombé : les bonshommes se reconstruisent après un petit temps.
    winter.resetTimer = setTimeout(() => {
      if (!winter) return;
      winter.resetTimer = 0;
      winterResetSnowmen();
    }, 2200);
  }

  function winterResetSnowmen() {
    if (!winter || !winter.visible) return;
    for (const n of winter.inner.querySelectorAll('.fsw-roller')) n.remove();
    for (const p of winter.piles) p.target = 0;
    winterFreeReset();
    winter.ball.classList.add('is-returned');
    winter.snowmen.forEach((sm, i) => {
      clearTimeout(sm.rebornTimer);
      sm.rebornTimer = setTimeout(() => {
        if (!winter || !winter.visible) return;
        winterHeal(sm);
        sm.el.classList.add('is-reborn');
        sm.hideTimer = setTimeout(() => sm.el.classList.remove('is-reborn'), 640);
        winterPuffAt(sm.cx, winterSurfaceY(sm.cx) - sm.h * 0.4, 8, 0.6);
      }, 160 + i * 160);
    });
  }

  // Remet la scène à zéro (quand on quitte l'accueil ou qu'on coupe l'effet).
  function winterClear() {
    if (!winter) return;
    clearTimeout(winter.resetTimer);
    winter.resetTimer = 0;
    for (const n of winter.inner.querySelectorAll('.fsw-roller')) n.remove();
    winter.piles = [];
    winter.bursts = [];
    winter.dirty = true;
    for (const sm of winter.snowmen) winterHeal(sm);
    winterFreeReset();
    winterDrawDrift();
  }

  // Le réglage système peut changer en cours de route : on écoute le média une seule fois.
  function winterBindMotion() {
    if (winterMotionBound || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!mq || !mq.addEventListener) return;
    winterMotionBound = true;
    mq.addEventListener('change', (e) => {
      if (!winter) return;
      winter.reduce = e.matches;
      winter.applied = '';
      if (e.matches) {
        winterStop();
        winterDraw(0);
      } else if (winter.visible) {
        winterStart();
      }
    });
  }

  // Le panneau de saisie bouge (transition, verre, panneau Work) : on replace la scène hiver.
  function winterWatch(wrap) {
    if (!wrap || winterWatchWrap === wrap) return;
    winterWatchWrap = wrap;
    wrap.addEventListener('transitionend', (e) => {
      if (winter && e.target === wrap && (e.propertyName === 'transform' || e.propertyName === 'translate')) {
        applyWinter();
      }
    });
    if (window.ResizeObserver) {
      if (winterResizeObserver) winterResizeObserver.disconnect();
      winterResizeObserver = new ResizeObserver(() => {
        if (winter) applyWinter();
      });
      winterResizeObserver.observe(wrap);
    }
  }

  // Sprite de flocon doux (dégradé radial blanc → transparent), créé une seule fois.
  function winterSprite() {
    if (winter.sprite) return winter.sprite;
    const sprite = document.createElement('canvas');
    sprite.width = 64;
    sprite.height = 64;
    const g = sprite.getContext('2d');
    if (!g) return null;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.72, 'rgba(255,255,255,0.32)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    winter.sprite = sprite;
    return sprite;
  }

  // Zones d'interface devant lesquelles la neige ne tombe pas : bande du haut (barre FS Plus,
  // boutons de fenêtre, en-tête), barre latérale (dépliée ou repliée), bloc d'accueil (logo,
  // bonjour, sous-titre, réseaux) et champ de saisie. Les flocons ne restent visibles que dans
  // le fond du chat : le texte et les champs restent propres.
  function winterHoles() {
    const holes = [];
    const add = (rect, pad) => {
      if (!rect) return;
      const x = Math.max(0, Math.floor(rect.left - pad));
      const y = Math.max(0, Math.floor(rect.top - pad));
      const right = Math.min(window.innerWidth, Math.ceil(rect.right + pad));
      const bottom = Math.min(window.innerHeight, Math.ceil(rect.bottom + pad));
      if (right - x >= 2 && bottom - y >= 2) holes.push({ x, y, w: right - x, h: bottom - y });
    };
    add({ left: 0, top: 0, right: window.innerWidth, bottom: 54 }, 0);
    const side = document.querySelector('[data-sidebar="sidebar"]');
    if (side) {
      let box = side;
      for (let p = side.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
        const r = p.getBoundingClientRect();
        if (r.width >= 40 && r.width <= 320 && r.height >= 300) box = p;
        else break;
      }
      add(box.getBoundingClientRect(), 4);
    }
    const greet = [...document.querySelectorAll('div,p,h1,h2,h3')].find(
      (e) => e.children.length === 0 && /^(Bonjour|Bonsoir|Hello)\b/.test((e.textContent || '').trim())
    );
    const welcome = greet?.closest('[class*="max-w-3xl"]');
    if (welcome) add(welcome.getBoundingClientRect(), 12);
    const bar = document.querySelector('.app-composer-bar');
    if (bar) add(bar.getBoundingClientRect(), 8);
    return holes;
  }

  function winterDraw(dt) {
    if (!winter || !winter.ctx) return;
    const { ctx, w, h } = winter;
    ctx.clearRect(0, 0, w, h);
    if (!winter.reduce) {
      // Flocons ronds et flous (sprite en dégradé radial) : ils tombent doucement dans le fond
      // du chat. Les trous de winter.holes découpent le canvas pour que la neige passe derrière
      // l'interface (barre du haut, barre latérale, bloc d'accueil, champ de saisie).
      const sprite = winterSprite();
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      for (const r of winter.holes) ctx.rect(r.x, r.y, r.w, r.h);
      ctx.clip('evenodd');
      ctx.fillStyle = '#ffffff';
      for (const f of winter.flakes) {
        f.y += f.vy * dt;
        f.x += f.vx * dt;
        f.phase += f.spin * dt;
        if (f.y > h + f.r + 6) {
          f.y = -10 - f.r;
          f.x = Math.random() * w;
        }
        if (f.x < -44) f.x = w + 40;
        else if (f.x > w + 44) f.x = -40;
        const x = f.x + Math.sin(f.phase) * f.sway;
        ctx.globalAlpha = f.alpha;
        if (sprite) {
          ctx.drawImage(sprite, x - f.r, f.y - f.r, f.r * 2, f.r * 2);
        } else {
          ctx.beginPath();
          ctx.arc(x, f.y, f.r * 0.55, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    for (let i = winter.bursts.length - 1; i >= 0; i--) {
      const p = winter.bursts[i];
      p.age += dt;
      if (p.age >= p.life) {
        winter.bursts.splice(i, 1);
        continue;
      }
      p.vy += 90 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      ctx.globalAlpha = Math.max(0, 1 - p.age / p.life) * 0.9;
      ctx.fillStyle = p.color || '#ffffff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // La neige est lente : ~24 images par seconde suffisent pour rester douce et coûtent moins cher
  // que 60. Les trous de l'interface sont recalculés par applyWinter (quand la mise en page
  // change), plus par la boucle d'animation.
  const WINTER_FRAME = 1000 / 24;

  function winterTick(now) {
    if (!winter) return;
    winter.raf = requestAnimationFrame(winterTick);
    if (!winter.visible || winter.reduce) return;
    const gap = now - winter.drawnAt;
    if (gap < WINTER_FRAME - 2) return;
    winter.drawnAt = now;
    const dt = Math.min(0.05, Math.max(0.001, gap / 1000));
    winter.last = now;
    const f = winter.free;

    // Les tas et les creux poussent, se comblent ou fondent en douceur ; la congère suit.
    for (let i = winter.piles.length - 1; i >= 0; i--) {
      const p = winter.piles[i];
      if (p.hold > 0) {
        p.hold -= dt;
        if (p.hold <= 0) {
          p.hold = 0;
          p.target = 0;
        }
      }
      if (p.amp !== p.target) {
        const k = p.target < 0 || p.amp < 0 ? Math.min(1, dt * 10) : Math.min(1, dt * 7);
        p.amp += (p.target - p.amp) * k;
        if (Math.abs(p.target - p.amp) < 0.06) p.amp = p.target;
        winter.dirty = true;
      }
      if (p.amp === 0 && p.target === 0) winter.piles.splice(i, 1);
    }

    // Boule libre : glisser, tomber, ou simplement posée sur la congère.
    if (f.dragging) {
      const k = winter.reduce ? 1 : Math.min(1, dt * 16);
      const prevX = f.x;
      f.x += (f.tx - f.x) * k;
      f.y += (f.ty - f.y) * k;
      f.x = clamp(f.x, f.r, WINTER_W - f.r);
      if (f.air) {
        f.y = Math.max(f.r, f.y);
      } else {
        // Elle roule sur la congère : rotation, croissance, sillon et percussions.
        const d = f.x - prevX;
        if (Math.abs(d) > 0.02) {
          f.spin += (d / f.r) * 57.3;
          f.dir = Math.sign(d);
          if (f.r < WINTER_BALL_GROW_R) f.r = Math.min(WINTER_BALL_GROW_R, f.r + Math.abs(d) / 16);
          f.trenchAcc += Math.abs(d);
          if (f.trenchAcc > 9) {
            f.trenchAcc = 0;
            winterTrench((prevX + f.x) / 2, f.r);
          }
        }
        f.y = winterSurfaceY(f.x) - f.r + 4;
        winterBallHit(f.dir);
      }
      winterPlaceFree();
    } else if (f.falling) {
      f.vy += 1500 * dt;
      f.y += f.vy * dt;
      const surf = winterSurfaceY(f.x);
      if (f.y >= surf - f.r + 4) {
        // Atterrissage : petit monticule et gerbe, puis la boule reste libre.
        f.y = surf - f.r + 4;
        f.falling = false;
        f.air = false;
        f.grounded = true;
        winterAddPile(f.x, Math.min(9, 2 + f.r * 0.16), Math.max(14, f.r * 1.25), 3.2);
        winterPuffAt(f.x, surf - 4, Math.round(6 + f.r * 0.35), 0.85, f.dir * 40);
        winterPulse(winter.ball);
        winterBallHit(f.dir);
        winterPlaceFree();
      } else {
        winterPlaceFree();
      }
    } else {
      // Posée : elle suit la surface de la congère quand les tas poussent ou fondent.
      const target = winterSurfaceY(f.x) - f.r + 4;
      if (Math.abs(target - f.y) > 0.05) {
        f.y += (target - f.y) * Math.min(1, dt * 9);
        winterPlaceFree();
      }
    }

    if (winter.dirty) {
      winterDrawDrift();
      winter.dirty = false;
    }
    winterDraw(dt);
  }

  function winterStart() {
    if (!winter || winter.raf) return;
    winter.last = performance.now();
    winter.drawnAt = 0;
    winter.raf = requestAnimationFrame(winterTick);
  }

  function winterStop() {
    if (!winter) return;
    if (winter.raf) cancelAnimationFrame(winter.raf);
    winter.raf = 0;
    if (winter.ctx) winter.ctx.clearRect(0, 0, winter.w, winter.h);
  }

  function applyWinter() {
    if (!winter || !ui) return;
    const off = () => {
      if (winter.visible) {
        winterClear();
        winterStop();
      }
      winter.layer.hidden = true;
      winter.visible = false;
      winter.applied = '';
    };
    if (!state.winter || !isHome()) {
      off();
      return;
    }
    const wrap = document.querySelector('.app-composer-bar');
    if (!wrap) {
      off();
      return;
    }
    winterBindMotion();
    const reduce = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
    // Rien n'a bougé (fenêtre, panneau de saisie, barre latérale, réduction des animations) :
    // pas de nouvelle mesure ni de nouveau découpage du canvas.
    const wr = wrap.getBoundingClientRect();
    const main = document.querySelector('main');
    const side = document.querySelector('[data-sidebar="sidebar"]');
    const sig = [
      window.innerWidth,
      window.innerHeight,
      Math.round(wr.left),
      Math.round(wr.top),
      Math.round(wr.width),
      Math.round(wr.height),
      main ? Math.round(main.getBoundingClientRect().left) : 0,
      side ? Math.round(side.getBoundingClientRect().width) : 0,
      reduce ? 1 : 0,
    ].join(',');
    if (winter.visible && winter.applied === sig) return;
    winter.applied = sig;
    winter.reduce = reduce;
    // Le vrai panneau de saisie (enfant le plus large de la barre sticky), pas ses marges.
    let pr = null;
    let area = 0;
    let owner = null;
    const input = wrap.querySelector('textarea, input, [contenteditable="true"]');
    for (const child of wrap.children) {
      const r = child.getBoundingClientRect();
      if (r.width < wr.width * 0.5 || r.height < 36) continue;
      const a = r.width * r.height;
      if (a > area) {
        area = a;
        pr = r;
      }
      if (input && child.contains(input)) owner = r;
    }
    // Si le plus grand enfant ne contient pas le champ (plaque de verre), prends son panneau.
    if (input && owner && pr) {
      const fr = input.getBoundingClientRect();
      if (fr.left < pr.left - 4 || fr.right > pr.right + 4 || fr.top < pr.top - 4 || fr.bottom > pr.bottom + 4) {
        pr = owner;
      }
    } else if (input && owner && !pr) {
      pr = owner;
    }
    if (!pr) {
      pr = {
        left: wr.left + 16,
        top: wr.top,
        right: wr.right - 16,
        bottom: wr.bottom,
        width: Math.max(1, wr.width - 32),
        height: wr.height,
      };
    }
    if (pr.width < 40 || pr.top < 20) {
      off();
      return;
    }
    const scale = Math.min(1, pr.width / WINTER_W);
    winter.anchorX = pr.left + pr.width / 2;
    // Congère posée sur le bord supérieur du panneau : elle déborde un peu du champ de saisie
    // et ses bords retombent sur ses coins, comme un drap de neige.
    winter.anchorY = pr.top + 4;
    winter.scale = scale;
    winterWatch(wrap);
    winter.stage.style.left = `${Math.round(winter.anchorX)}px`;
    winter.stage.style.top = `${Math.round(winter.anchorY)}px`;
    winter.inner.style.transform = `scale(${scale.toFixed(3)})`;
    winter.layer.hidden = false;
    winter.visible = true;

    // La neige tombe dans le fond du chat, derrière l'interface (voir winterHoles).
    winter.holes = winterHoles();
    winter.holesAt = performance.now();
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    // Flocons doux et flous : le canvas est calculé en 0,75× puis étiré par le CSS (et non en 2×
    // sur écran haute densité comme avant), soit environ 7 fois moins de pixels à effacer et
    // redessiner à chaque image.
    const dpr = 0.75;
    const resized = winter.w !== width || winter.h !== height || winter.dpr !== dpr || !winter.ctx;
    winter.left = 0;
    winter.top = 0;
    if (resized) {
      winter.w = width;
      winter.h = height;
      winter.dpr = dpr;
      const canvas = winter.canvas;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.left = '0px';
      canvas.style.top = '0px';
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const ctx = canvas.getContext('2d');
      winter.ctx = ctx;
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Trois familles de flocons doux (7 lointains, 2 moyens, 1 proche flou sur 10).
      const count = winter.reduce ? 0 : clamp(Math.round((width * height) / 36000), 36, 52);
      const between = (min, max) => min + Math.random() * (max - min);
      winter.flakes = Array.from({ length: count }, (_, i) => {
        const near = i % 10 === 9;
        const mid = i % 10 === 7 || i % 10 === 8;
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          r: near ? between(5.5, 8.5) : mid ? between(3.2, 4.6) : between(2.0, 3.4),
          vy: near ? between(18, 30) : mid ? between(14, 24) : between(9, 18),
          vx: near ? between(-6, 9) : mid ? between(-5, 8) : between(-4, 6),
          sway: near ? between(14, 26) : mid ? between(10, 18) : between(5, 12),
          phase: Math.random() * Math.PI * 2,
          spin: near ? between(0.2, 0.5) : mid ? between(0.25, 0.6) : between(0.3, 0.8),
          alpha: near ? between(0.1, 0.2) : mid ? between(0.25, 0.45) : between(0.5, 0.85),
        };
      });
    }
    if (winter.reduce) {
      winterStop();
      winterDraw(0);
    } else {
      winterStart();
    }
  }

  function toggleWinter() {
    state.winter = !state.winter;
    store.set('winter', state.winter);
    refresh();
    if (!state.winter) toast(t('Flocons coupés.', 'Snow off.'));
    else if (isHome()) toast(t('Que la neige tombe !', 'Let it snow!'));
    else toast(t('Flocons activés : ils apparaissent sur une nouvelle conversation.', 'Snow on: it shows on a new conversation.'));
  }

  // --- Export de la conversation en Markdown ---------------------------------------------------
  // Le bouton de la barre du haut (visible dès qu'une conversation est affichée) fabrique un
  // fichier Markdown propre à partir des messages affichés : titres, paragraphes, listes, cases à
  // cocher, citations, liens, tableaux, blocs de code (avec leur langue) et formules mathématiques.
  // Rien n'est envoyé sur le réseau : le texte est reconstruit dans la page puis téléchargé.

  const MD_SKIP = { button: 1, svg: 1, script: 1, style: 1, noscript: 1, input: 1, select: 1, textarea: 1, template: 1 };
  const MD_TAGS = new Set([
    'p', 'div', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'blockquote', 'table',
    'thead', 'tbody', 'tr', 'section', 'article', 'aside', 'header', 'footer', 'figure', 'figcaption',
    'details', 'summary', 'dl', 'dt', 'dd', 'hr', 'form', 'fieldset', 'address', 'main', 'nav',
  ]);
  const MD_BLOCK_SELECTOR =
    'p,div,ul,ol,h1,h2,h3,h4,h5,h6,pre,blockquote,table,hr,section,article,aside,figure,details,summary,dl,figcaption,.katex-display';

  function mdIsBlock(el) {
    return el.nodeType === 1 && (MD_TAGS.has(el.tagName.toLowerCase()) || el.classList.contains('katex-display'));
  }

  function mdCodeSpan(text) {
    const runs = text.match(/`+/g) || [];
    const fence = '`'.repeat(runs.reduce((n, r) => Math.max(n, r.length), 0) + 1);
    const pad = /^`|`$/.test(text) ? ' ' : '';
    return `${fence}${pad}${text}${pad}${fence}`;
  }

  function mdMath(el, display) {
    const texEl = el.querySelector('annotation');
    const tex = (texEl ? texEl.textContent : el.textContent || '').trim();
    if (!tex) return '';
    return display ? `$$\n${tex}\n$$\n\n` : `$${tex}$`;
  }

  function mdWrap(mark, inner) {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner || '');
    if (!m || !m[2].trim()) return inner || '';
    return `${m[1]}${mark}${m[2]}${mark}${m[3]}`;
  }

  // Texte d'un élément en ligne (gras, italique, code, lien, image…).
  function mdInline(node) {
    if (!node) return '';
    if (node.nodeType === 3) return (node.nodeValue || '').replace(/\s+/g, ' ');
    if (node.nodeType !== 1) return '';
    const tag = node.tagName.toLowerCase();
    if (MD_SKIP[tag]) return '';
    if (node.classList.contains('katex')) {
      return node.classList.contains('katex-display') ? mdMath(node, true) : mdMath(node, false);
    }
    if (node.getAttribute('aria-hidden') === 'true') return '';
    if (tag === 'br') return '  \n';
    if (tag === 'code') return mdCodeSpan(node.textContent || '');
    if (tag === 'strong' || tag === 'b') return mdWrap('**', mdInlineChildren(node));
    if (tag === 'em' || tag === 'i') return mdWrap('*', mdInlineChildren(node));
    if (tag === 'del' || tag === 's' || tag === 'strike') return mdWrap('~~', mdInlineChildren(node));
    if (tag === 'a') {
      const href = node.getAttribute('href') || '';
      const inner = mdInlineChildren(node).trim();
      if (!href || href.startsWith('javascript:')) return inner;
      return `[${inner || href}](${href})`;
    }
    if (tag === 'img') {
      const alt = (node.getAttribute('alt') || '').trim();
      const src = node.getAttribute('src') || '';
      if (!src || src.startsWith('data:')) return `![${alt || 'Image'}]`;
      return `![${alt}](${src})`;
    }
    return mdInlineChildren(node);
  }

  function mdInlineChildren(node) {
    let out = '';
    for (const child of node.childNodes) {
      if (child.nodeType === 1 && mdIsBlock(child)) {
        const piece = mdBlock(child).trim();
        if (piece) out += (out && !out.endsWith('\n') ? '\n\n' : '') + piece + '\n\n';
      } else {
        out += mdInline(child);
      }
    }
    return out;
  }

  function mdBlocks(node) {
    let out = '';
    let inline = '';
    const flush = () => {
      const text = inline.trim();
      if (text) out += text + '\n\n';
      inline = '';
    };
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        inline += (child.nodeValue || '').replace(/\s+/g, ' ');
      } else if (child.nodeType === 1) {
        if (mdIsBlock(child)) {
          flush();
          out += mdBlock(child);
        } else {
          inline += mdInline(child);
        }
      }
    }
    flush();
    return out;
  }

  function mdCodeBlock(pre) {
    const wrap = pre.closest('[data-streamdown="code-block"]');
    let lang = (wrap && wrap.getAttribute('data-language')) || pre.getAttribute('data-language') || '';
    const code = pre.querySelector('code') || pre;
    if (!lang) {
      const m = /language-([\w+#.-]+)/.exec(code.getAttribute('class') || '');
      if (m) lang = m[1];
    }
    const text = (code.textContent || '').replace(/\n+$/, '');
    if (!text) return '';
    const runs = text.match(/`{3,}/g) || [];
    const fence = '`'.repeat(runs.reduce((n, r) => Math.max(n, r.length), 2) + 1);
    return `${fence}${lang}\n${text}\n${fence}\n\n`;
  }

  function mdTable(table) {
    const rows = [...table.querySelectorAll('tr')];
    if (!rows.length) return '';
    const grid = rows
      .map((row) => [...row.children]
        .filter((c) => /^(th|td)$/i.test(c.tagName))
        .map((cell) => mdInlineChildren(cell).replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')))
      .filter((cells) => cells.length);
    if (!grid.length) return '';
    const cols = grid.reduce((n, cells) => Math.max(n, cells.length), 0);
    const line = (cells) => `| ${Array.from({ length: cols }, (_, i) => cells[i] || '').join(' | ')} |`;
    let out = line(grid[0]) + '\n| ' + Array(cols).fill('---').join(' | ') + ' |\n';
    for (let i = 1; i < grid.length; i++) out += line(grid[i]) + '\n';
    return out + '\n';
  }

  function mdList(list) {
    const ordered = list.tagName.toLowerCase() === 'ol';
    let out = '';
    const start = parseInt(list.getAttribute('start') || '1', 10);
    let index = Number.isFinite(start) && start > 0 ? start - 1 : 0;
    for (const child of list.children) {
      if (child.tagName.toLowerCase() !== 'li') continue;
      if (ordered) index++;
      const box = child.querySelector(':scope > input[type="checkbox"], :scope > p:first-child > input[type="checkbox"]');
      const task = box ? (box.checked || box.hasAttribute('checked') ? '[x] ' : '[ ] ') : '';
      let body = '';
      let nested = '';
      let inline = '';
      const flush = () => {
        const text = inline.trim();
        if (text) body += (body ? '\n' : '') + text;
        inline = '';
      };
      for (const node of child.childNodes) {
        if (node.nodeType === 3) {
          inline += (node.nodeValue || '').replace(/\s+/g, ' ');
          continue;
        }
        if (node.nodeType !== 1) continue;
        const tag = node.tagName.toLowerCase();
        if (tag === 'ul' || tag === 'ol') {
          flush();
          nested += mdList(node);
        } else if (tag === 'input') {
          // case à cocher déjà prise en compte
        } else if (mdIsBlock(node)) {
          flush();
          const piece = mdBlock(node).trim();
          if (piece) body += (body ? '\n' : '') + piece;
        } else {
          inline += mdInline(node);
        }
      }
      flush();
      const mark = ordered ? `${index}. ` : '- ';
      const pad = ' '.repeat(mark.length);
      const lines = (body.trim() || '').split('\n');
      let item = `${mark}${task}${lines[0]}`;
      for (let i = 1; i < lines.length; i++) item += `\n${pad}${lines[i]}`;
      if (nested) {
        const sub = nested.replace(/\n+$/, '').split('\n').map((l) => (l ? pad + l : l)).join('\n');
        item += '\n' + sub;
      }
      out += item + '\n';
    }
    return out ? out + '\n' : '';
  }

  // Bloc Markdown (titre, paragraphe, liste, citation, tableau, code…).
  function mdBlock(el) {
    if (!el || el.nodeType !== 1) return '';
    const tag = el.tagName.toLowerCase();
    if (MD_SKIP[tag]) return '';
    if (el.classList.contains('katex-display')) return mdMath(el, true);
    if (el.getAttribute('aria-hidden') === 'true') return '';
    if (tag.length === 2 && tag[0] === 'h' && tag[1] >= '1' && tag[1] <= '6') {
      // Les titres des messages sont décalés sous « ## Vous » / « ## Assistant ».
      const inner = mdInlineChildren(el).replace(/\s+/g, ' ').trim();
      return inner ? `${'#'.repeat(Math.min(6, Number(tag[1]) + 2))} ${inner}\n\n` : '';
    }
    if (tag === 'p') {
      const inner = mdInlineChildren(el).trim();
      return inner ? `${inner}\n\n` : '';
    }
    if (tag === 'pre') return mdCodeBlock(el);
    if (tag === 'ul' || tag === 'ol') return mdList(el);
    if (tag === 'blockquote') {
      const inner = mdBlocks(el).trim();
      if (!inner) return '';
      return `${inner.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n')}\n\n`;
    }
    if (tag === 'table') return mdTable(el);
    if (tag === 'hr') return '---\n\n';
    const stream = el.getAttribute('data-streamdown');
    if (stream === 'code-block-header' || stream === 'code-block-actions') return '';
    if (el.querySelector(MD_BLOCK_SELECTOR)) return mdBlocks(el);
    const inner = mdInlineChildren(el).trim();
    return inner ? `${inner}\n\n` : '';
  }

  // Texte Markdown de la conversation affichée (messages de la personne et de l'IA).
  function conversationMarkdown() {
    const messages = [...document.querySelectorAll('[data-testid^="message-"][data-role]')];
    const chunks = [];
    for (const msg of messages) {
      const role = msg.getAttribute('data-role');
      if (role !== 'user' && role !== 'assistant') continue;
      let body = '';
      for (const content of msg.querySelectorAll('[data-testid="message-content"]')) {
        if (content.closest('[data-testid^="message-"][data-role]') !== msg) continue;
        const part = mdBlocks(content).trim();
        if (part) body += (body ? '\n\n' : '') + part;
      }
      if (!body) continue;
      const who = role === 'user' ? t('Vous', 'You') : t('Assistant', 'Assistant');
      chunks.push(`## ${who}\n\n${body}`);
    }
    if (!chunks.length) return '';
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const day = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()}`;
    const time = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    const title = t('Conversation FranceStudent IA', 'FranceStudent IA conversation');
    const date = t(`Exportée le ${day} à ${time}`, `Exported on ${day} at ${time}`);
    return `# ${title}\n\n_${date}_\n\n${chunks.join('\n\n---\n\n')}\n`;
  }

  function exportConversation() {
    let md = '';
    try {
      md = conversationMarkdown();
    } catch (e) {
      report(e);
    }
    if (!md) {
      toast(t('Aucune conversation à exporter.', 'No conversation to export.'), 'error');
      return;
    }
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
    try {
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `conversation-${stamp}.md`;
      link.style.display = 'none';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast(t('Conversation exportée en Markdown.', 'Conversation exported as Markdown.'), 'ok');
    } catch (e) {
      report(e);
      toast(t("L'export a échoué.", 'Export failed.'), 'error');
    }
  }

  // Le bouton d'export n'apparaît que lorsqu'une conversation est affichée.
  let exportShown = null;

  function exportRefresh() {
    if (!ui || !ui.top || !ui.top.export) return;
    const show = Boolean(document.querySelector('[data-testid^="message-"][data-role] [data-testid="message-content"]'));
    if (show === exportShown) return;
    exportShown = show;
    ui.top.export.hidden = !show;
  }

  // --- Photo de profil : remplacer l'avatar généré par sa propre image -----------------------
  // L'application dessine l'avatar à partir de l'identifiant du compte (un identicon SVG en
  // data URL). On retient cette adresse, on la remplace par la photo choisie dans toutes les
  // images de la page, et on ajoute deux entrées au menu du compte (en bas à gauche) :
  // « Modifier la photo de profil » et « Retirer la photo de profil ». La photo est recadrée en
  // carré (256 px) et gardée dans le stockage local de l'application.

  const AVATAR_ICONS = {
    camera:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/></svg>',
    trash:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>',
  };
  const AVATAR_SIZE = 256;

  const avatar = {
    orig: '',
    custom: String(store.get('avatar', '') || ''),
    input: null,
    timer: 0,
    observer: null,
  };

  // Applique la photo choisie à toutes les images de l'utilisateur (avatar d'origine retrouvé
  // sur le bouton du compte), ou remet l'avatar d'origine quand la photo est retirée.
  function avatarApply() {
    const nav = document.querySelectorAll(
      '[data-testid="user-nav-button"] img:not([data-fsw-avatar]), [data-testid="user-nav-menu"] img:not([data-fsw-avatar])'
    );
    for (const img of nav) {
      const s = img.getAttribute('src') || '';
      if (s.startsWith('data:image/svg+xml')) {
        avatar.orig = s;
        break;
      }
    }
    for (const img of document.images) {
      const s = img.getAttribute('src') || '';
      if (img.hasAttribute('data-fsw-avatar')) {
        if (avatar.custom) {
          if (s !== avatar.custom) img.setAttribute('src', avatar.custom);
        } else {
          img.removeAttribute('data-fsw-avatar');
          if (avatar.orig && s !== avatar.orig) img.setAttribute('src', avatar.orig);
        }
      } else if (avatar.custom && avatar.orig && s === avatar.orig) {
        img.setAttribute('data-fsw-avatar', '');
        img.setAttribute('src', avatar.custom);
      }
    }
  }

  // Entrée de menu copiée sur « Paramètres » pour garder exactement le style de l'application.
  function avatarMenuItem(ref, id, iconName, label, action) {
    const item = ref.cloneNode(true);
    item.classList.add('fsw-avatar-item');
    item.removeAttribute('id');
    item.removeAttribute('data-index');
    item.setAttribute('data-testid', id);
    item.setAttribute('aria-label', label);
    item.setAttribute('title', label);
    const spans = item.querySelectorAll(':scope > span');
    if (spans[0]) spans[0].innerHTML = AVATAR_ICONS[iconName];
    if (spans[1]) spans[1].textContent = label;
    item.addEventListener('click', (e) => {
      if (e.isTrusted) action();
    });
    return item;
  }

  // Le menu du compte est positionné par l'application pour ses propres entrées. Avec les
  // entrées photo de profil, il est plus haut et son bas sort de la fenêtre : on le remonte
  // juste ce qu'il faut pour garder 8 px de marge en bas (et sans dépasser 8 px en haut).
  // On passe par margin-top : le transform inline du menu (Radix) n'est pas touché.
  function avatarFitMenu(panel) {
    panel.style.marginTop = '';
    const box = panel.getBoundingClientRect();
    const overflow = Math.round(box.bottom - (innerHeight - 8));
    if (overflow > 0) {
      const lift = Math.min(overflow, Math.max(0, Math.round(box.top - 8)));
      panel.style.marginTop = `-${lift}px`;
    }
  }

  function avatarMenu() {
    for (const panel of document.querySelectorAll('[data-testid="user-nav-menu"]')) {
      const ref = panel.querySelector('[data-testid="user-nav-item-settings"]');
      if (!ref || !ref.parentNode) continue;
      let change = panel.querySelector('[data-testid="fsw-avatar-change"]');
      if (!change) {
        change = avatarMenuItem(
          ref,
          'fsw-avatar-change',
          'camera',
          t('Modifier la photo de profil', 'Change profile photo'),
          avatarPick
        );
        ref.parentNode.insertBefore(change, ref);
      }
      const remove = panel.querySelector('[data-testid="fsw-avatar-remove"]');
      if (avatar.custom && !remove) {
        const item = avatarMenuItem(
          ref,
          'fsw-avatar-remove',
          'trash',
          t('Retirer la photo de profil', 'Remove profile photo'),
          avatarRemove
        );
        change.insertAdjacentElement('afterend', item);
      } else if (!avatar.custom && remove) {
        remove.remove();
      }
      avatarFitMenu(panel);
    }
  }

  function avatarSchedule() {
    if (avatar.timer) return;
    avatar.timer = setTimeout(() => {
      avatar.timer = 0;
      avatarApply();
      avatarMenu();
      exportRefresh();
    }, 250);
  }

  // Le menu du compte est refermé par Échap (même gestion que la touche Échap du clavier).
  function avatarCloseMenu() {
    const panel = document.querySelector('[data-testid="user-nav-menu"]');
    if (panel) {
      panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }
  }

  function avatarPick() {
    if (!ui) return;
    avatarCloseMenu();
    if (!avatar.input) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.style.display = 'none';
      input.setAttribute('data-fsw-avatar-input', '');
      input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (file) avatarLoad(file);
      });
      document.body.append(input);
      avatar.input = input;
    }
    avatar.input.click();
  }

  // Recadre l'image au centre en carré et la garde en mémoire dans la page.
  function avatarLoad(file) {
    if (!file || !/^image\//i.test(file.type || '')) {
      toast(t('Choisis une image.', 'Choose an image.'), 'error');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      toast(t('Image trop lourde (20 Mo maximum).', 'Image too large (20 MB maximum).'), 'error');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    const fail = () => {
      URL.revokeObjectURL(url);
      toast(t('Impossible de lire cette image.', 'Could not read this image.'), 'error');
    };
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) throw new Error('image vide');
        const canvas = document.createElement('canvas');
        canvas.width = AVATAR_SIZE;
        canvas.height = AVATAR_SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas');
        const side = Math.min(w, h);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
        const data = canvas.toDataURL('image/png');
        store.set('avatar', data);
        if (String(store.get('avatar', '') || '') !== data) {
          toast(t("L'image est trop lourde à enregistrer.", 'The image is too large to save.'), 'error');
          return;
        }
        avatar.custom = data;
        avatarApply();
        avatarSchedule();
        toast(t('Photo de profil mise à jour.', 'Profile photo updated.'), 'ok');
      } catch {
        toast(t('Impossible de lire cette image.', 'Could not read this image.'), 'error');
      }
    };
    img.onerror = fail;
    img.src = url;
  }

  function avatarRemove() {
    avatarCloseMenu();
    avatar.custom = '';
    store.set('avatar', '');
    avatarApply();
    avatarSchedule();
    toast(t('Photo de profil retirée.', 'Profile photo removed.'), 'ok');
  }

  function avatarWatch() {
    if (avatar.observer || !document.documentElement) return;
    avatar.observer = new MutationObserver(avatarSchedule);
    avatar.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src'],
    });
    window.addEventListener('resize', () => avatarSchedule());
    avatarSchedule();
  }
  // --- Réglages MCP : serveurs locaux (menu dans Paramètres > MCP) -----------------------------
  // L'onglet « MCP » des réglages de l'application liste les serveurs personnalisés (distants).
  // Juste en dessous, ce bloc liste les serveurs MCP locaux de FS Plus (<données FS Plus>/mcp.json)
  // et permet d'en ajouter un à la main (commande locale ou URL HTTP locale) ou d'en retirer un.
  // Tout passe par le pont natif `fsplus:mcpcfg` (opérations list, add, remove) ; le natif écrit
  // le fichier mcp.json et renvoie la liste à jour (`{ servers: [...] }`).

  const mcpCfg = {
    servers: null, // null tant que la liste n'est pas chargée
    loading: false,
    node: null, // section injectée sous « Serveurs personnalisés »
    confirm: '', // serveur en attente de confirmation de retrait
    confirmTimer: 0,
    dialog: null, // dialogue « Ajouter un serveur local »
    observer: null,
    timer: 0,
    roblox: null, // carte Roblox Studio : { installed, configured, connected, ready, studios, detail }
    robloxBusy: '', // '' | 'check' | 'connect'
    robloxTimer: 0, // sondage de la connexion tant que les réglages MCP sont ouverts
    robloxSeq: 0, // change quand Roblox Studio est retiré : ignore un ancien sondage
  };

  // Section officielle « Serveurs personnalisés » du panneau MCP (libellé français ou anglais).
  function mcpCfgOfficial() {
    for (const section of document.querySelectorAll('[role="dialog"] section')) {
      if (section.hasAttribute('data-fsw-mcp-local')) continue;
      const head = section.querySelector('h3');
      const label = (head?.textContent || '').trim().toLowerCase();
      if (label === 'serveurs personnalisés' || label === 'serveurs personnalises' || label === 'custom servers') {
        return section;
      }
      const button = section.querySelector('button[aria-label], button[title]');
      const name = (button?.getAttribute('aria-label') || button?.getAttribute('title') || '').toLowerCase();
      if (name.includes('serveur personnalis') || name.includes('custom server')) return section;
    }
    return null;
  }

  // Message d'erreur lisible (les erreurs du natif sont en anglais).
  function mcpCfgError(text) {
    const raw = String(text || '').trim();
    const low = raw.toLowerCase();
    if (low.includes('already exists')) return t('Ce nom est déjà utilisé.', 'This name is already used.');
    if (low.includes('local address')) {
      return t("L'adresse doit être locale (127.0.0.1, localhost ou ::1).", 'The address must be local (127.0.0.1, localhost or ::1).');
    }
    if (low.includes('invalid name')) {
      return t(
        'Le nom doit contenir seulement des lettres, des chiffres, _ ou - (40 caractères maximum).',
        'The name must contain only letters, digits, _ or - (40 characters maximum).'
      );
    }
    if (low.includes('is required')) return t('Indique la commande du serveur.', 'Enter the server command.');
    if (low.includes('no local server')) return t("Ce serveur local n'existe plus.", 'This local server no longer exists.');
    if (low.includes('roblox studio not found') || low.includes('mcp.bat or studiomcp')) {
      return t(
        'Roblox Studio est introuvable. Installe-le ou mets-le à jour, puis rouvre-le.',
        'Roblox Studio was not found. Install or update it, then open it again.'
      );
    }
    if (low.includes('fs plus folder')) return t('Dossier FS Plus introuvable.', 'FS Plus folder not found.');
    if (low.includes('internal error')) return t('Erreur interne de FS Plus.', 'Internal FS Plus error.');
    if (low.includes('mcp.json')) {
      return t('Le fichier mcp.json est illisible. Corrige-le puis réessaie.', 'The mcp.json file is not valid. Fix it and try again.');
    }
    return raw || t('Erreur FS Plus.', 'FS Plus error.');
  }

  function mcpCfgSetServers(value) {
    if (value && Array.isArray(value.servers)) mcpCfg.servers = value.servers;
    if (mcpCfg.servers && mcpCfg.roblox) {
      const present = mcpCfg.servers.some((server) => server && server.name === ROBLOX_SERVER);
      if (!present) {
        mcpCfg.roblox.configured = false;
        mcpCfg.roblox.connected = false;
        mcpCfg.roblox.ready = false;
        mcpCfg.roblox.studios = [];
        mcpCfg.roblox.detail = '';
        mcpCfg.robloxSeq += 1;
        if (mcpCfg.confirm === ROBLOX_SERVER) mcpCfgConfirmClear();
      }
    }
    mcpCfgRender();
    ghReload();
    oaReload();
  }

  function mcpCfgLoad() {
    if (mcpCfg.loading) return;
    mcpCfg.loading = true;
    native('list', {}, 'mcpcfg')
      .then((value) => {
        if (value && Array.isArray(value.servers)) mcpCfg.servers = value.servers;
        else if (!mcpCfg.servers) mcpCfg.servers = [];
        mcpCfgRender();
      })
      .catch((e) => {
        if (!mcpCfg.servers) mcpCfg.servers = [];
        mcpCfgRender();
        toast(mcpCfgError(e?.message || ''), 'error');
      })
      .finally(() => {
        mcpCfg.loading = false;
      });
  }

  function mcpCfgConfirmClear() {
    if (mcpCfg.confirmTimer) clearTimeout(mcpCfg.confirmTimer);
    mcpCfg.confirmTimer = 0;
    mcpCfg.confirm = '';
  }

  // Nom lisible d'un serveur local : « Roblox_Studio » -> « Roblox Studio », « github » -> « GitHub ».
  function mcpCfgLabel(name) {
    const raw = String(name || '').trim();
    if (!raw) return '';
    if (/^github$/i.test(raw)) return 'GitHub';
    return raw
      .split(/[_-]+/)
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  }

  // --- Roblox Studio : carte de connexion simplifiée -------------------------------------------
  // Roblox Studio expose son propre serveur MCP local (mcp.bat sous Windows, StudioMCP sous macOS,
  // entrée « Roblox_Studio » de mcp.json). La carte remplace la fiche technique : un bouton
  // Connecter enregistre le serveur, puis l'état est vérifié en direct avec l'outil
  // list_roblox_studios (connecté avec le nom du projet, Studio ouvert sans projet, en attente).

  const ROBLOX_SERVER = 'Roblox_Studio';

  function mcpCfgRobloxVisible() {
    const r = mcpCfg.roblox;
    return Boolean(r && (r.installed || r.configured));
  }

  function mcpCfgRobloxSet(value) {
    const before = mcpCfgRobloxVisible();
    if (value && typeof value === 'object' && typeof value.configured === 'boolean') {
      mcpCfg.roblox = {
        installed: Boolean(value.installed),
        configured: Boolean(value.configured),
        connected: Boolean(value.connected),
        ready: Boolean(value.ready),
        studios: Array.isArray(value.studios) ? value.studios.filter((s) => s && typeof s === 'object') : [],
        detail: String(value.detail || ''),
      };
    } else if (!mcpCfg.roblox) {
      mcpCfg.roblox = { installed: false, configured: false, connected: false, ready: false, studios: [], detail: '' };
    }
    // La liste des autres serveurs n'est refaite que si la carte Roblox apparaît ou disparaît.
    if (mcpCfg.node && mcpCfgRobloxVisible() !== before) mcpCfgRender();
    else mcpCfgRobloxPaint();
  }

  function mcpCfgRobloxCheck() {
    if (mcpCfg.robloxBusy || !hasBridge()) return;
    mcpCfg.robloxBusy = 'check';
    const seq = mcpCfg.robloxSeq;
    native('roblox_check', {}, 'mcpcfg', null, 30000)
      .then((value) => {
        if (seq === mcpCfg.robloxSeq && value && value.roblox) mcpCfgRobloxSet(value.roblox);
      })
      .catch(() => {
        if (seq === mcpCfg.robloxSeq && !mcpCfg.roblox) mcpCfgRobloxSet(null);
      })
      .finally(() => {
        if (mcpCfg.robloxBusy === 'check') mcpCfg.robloxBusy = '';
      });
  }

  // Sondage pendant que le panneau MCP est ouvert : 3 s en attente, 8 s une fois connecté.
  function mcpCfgRobloxWatch() {
    if (mcpCfg.robloxTimer) return;
    const tick = () => {
      mcpCfg.robloxTimer = 0;
      if (!mcpCfg.node || !mcpCfg.node.isConnected) return;
      mcpCfgRobloxCheck();
      mcpCfg.robloxTimer = setTimeout(tick, mcpCfg.roblox?.ready ? 8000 : 3000);
    };
    mcpCfg.robloxTimer = setTimeout(tick, 3000);
  }

  function mcpCfgRobloxStop() {
    if (mcpCfg.robloxTimer) clearTimeout(mcpCfg.robloxTimer);
    mcpCfg.robloxTimer = 0;
  }

  function mcpCfgRobloxConnect() {
    if (mcpCfg.robloxBusy || !hasBridge()) return;
    mcpCfg.robloxBusy = 'connect';
    mcpCfgRobloxPaint();
    native('roblox_connect', {}, 'mcpcfg', null, 60000)
      .then((value) => {
        mcpCfg.robloxBusy = '';
        if (value && Array.isArray(value.servers)) mcpCfg.servers = value.servers;
        if (value && value.roblox) mcpCfgRobloxSet(value.roblox);
        else mcpCfgRobloxSet(null);
        mcpCfgRender();
        const r = mcpCfg.roblox;
        if (r?.ready) toast(t('Roblox Studio connecté.', 'Roblox Studio connected.'), 'ok');
        else if (r?.connected) {
          toast(
            t('Roblox Studio connecté. Ouvre un projet dans Studio.', 'Roblox Studio connected. Open a place in Studio.'),
            'ok'
          );
        } else {
          toast(
            t('Roblox Studio enregistré. Termine la connexion dans Studio.', 'Roblox Studio set up. Finish the connection in Studio.'),
            'ok'
          );
        }
      })
      .catch((e) => {
        mcpCfg.robloxBusy = '';
        toast(mcpCfgError(e?.message || ''), 'error');
        mcpCfgRobloxCheck();
        mcpCfgRobloxPaint();
      });
  }

  // Carte Roblox Studio : état, explications et boutons (Connecter, Retirer avec confirmation).
  function mcpCfgRobloxCard() {
    const card = U.el('div', 'fsw-mcp-roblox');
    card.setAttribute('data-fsw-roblox-card', '');
    card.hidden = true;
    return card;
  }

  function mcpCfgRobloxPaint() {
    if (!mcpCfg.node) return;
    const card = mcpCfg.node.querySelector('[data-fsw-roblox-card]');
    if (!card) return;
    const r = mcpCfg.roblox;
    const show = mcpCfgRobloxVisible();
    card.hidden = !show;
    if (!show) {
      card.dataset.key = '';
      return;
    }
    const confirm = mcpCfg.confirm === ROBLOX_SERVER;
    const busy = mcpCfg.robloxBusy === 'connect';
    const names = (r.studios || [])
      .filter(
        (s) =>
          s &&
          s.name &&
          !/not open/i.test(String(s.state || '')) &&
          !/unavailable/i.test(String(s.mode || ''))
      )
      .map((s) => String(s.name).trim())
      .filter(Boolean);
    const key = [r.installed, r.configured, r.connected, r.ready, r.detail, names.join(','), confirm, busy].join('|');
    if (card.dataset.key === key) return;
    card.dataset.key = key;

    let mode = 'off';
    if (!r.configured) mode = r.installed ? 'new' : 'off';
    else if (!r.installed) mode = 'missing';
    else if (r.ready) mode = 'on';
    else if (r.connected) mode = 'open';
    else mode = 'wait';
    card.dataset.mode = mode;
    card.textContent = '';

    const main = U.el('div', 'fsw-mcp-roblox-main');
    const top = U.el('div', 'fsw-mcp-top');
    top.append(U.el('span', 'fsw-mcp-name', 'Roblox Studio'), U.el('span', 'fsw-mcp-tag', 'FS PLUS'));
    const state = U.el('span', 'fsw-mcp-roblox-state');
    state.setAttribute('data-state', mode);
    const stateText =
      mode === 'on'
        ? t('Connecté', 'Connected') + (names.length ? ` · ${names[0]}` : '')
        : mode === 'open'
          ? t('Studio ouvert · aucun projet', 'Studio open · no place')
          : mode === 'wait'
            ? t('En attente de Roblox Studio', 'Waiting for Roblox Studio')
            : mode === 'missing'
              ? t('Roblox Studio introuvable', 'Roblox Studio not found')
              : t('Pas encore connecté', 'Not connected yet');
    if (mode === 'on') state.append(U.icon('check', 'size-3'));
    state.append(U.el('span', '', stateText));
    top.append(state);
    main.append(
      top,
      U.el(
        'p',
        'fsw-mcp-roblox-desc',
        t("L'IA lit et modifie le projet ouvert dans Roblox Studio.", 'The AI reads and edits the place open in Roblox Studio.')
      )
    );
    if (mode === 'new') {
      main.append(
        U.el(
          'p',
          'fsw-mcp-roblox-hint',
          t("Clique sur Connecter pour relier Roblox Studio à l'IA.", 'Click Connect to link Roblox Studio to the AI.')
        )
      );
    } else if (mode === 'open') {
      main.append(
        U.el(
          'p',
          'fsw-mcp-roblox-hint',
          t(
            "Ouvre un projet dans Studio, ou demande à l'IA d'en ouvrir un.",
            'Open a place in Studio, or ask the AI to open one.'
          )
        )
      );
    } else if (mode === 'missing') {
      main.append(
        U.el(
          'p',
          'fsw-mcp-roblox-hint',
          t(
            'Le serveur MCP de Roblox Studio est introuvable (mcp.bat). Mets à jour Roblox Studio, puis rouvre-le.',
            "Roblox Studio's MCP server (mcp.bat) is missing. Update Roblox Studio, then open it again."
          )
        )
      );
    } else if (mode === 'wait') {
      const steps = U.el('ol', 'fsw-mcp-roblox-steps');
      steps.append(
        U.el('li', '', t('Ouvre Roblox Studio.', 'Open Roblox Studio.')),
        U.el(
          'li',
          '',
          t(
            'En haut à droite, clique sur Assistant, puis sur … > Manage MCP Servers (ou Settings > MCP Servers).',
            'At the top right, click Assistant, then … > Manage MCP Servers (or Settings > MCP Servers).'
          )
        ),
        U.el('li', '', t('Active « Enable Studio as MCP server ».', 'Turn on “Enable Studio as MCP server”.'))
      );
      main.append(
        steps,
        U.el(
          'p',
          'fsw-mcp-roblox-hint',
          t("FS Plus se connecte tout seul dès que c'est activé.", 'FS Plus connects by itself as soon as it is on.')
        )
      );
    }
    if (r.detail && (mode === 'wait' || mode === 'missing')) {
      const detail = U.el('p', 'fsw-mcp-roblox-detail', r.detail);
      detail.title = r.detail;
      main.append(detail);
    }

    const actions = U.el('div', 'fsw-mcp-roblox-actions');
    if (confirm) {
      const ask = U.el('div', 'fsw-mcp-confirm');
      ask.append(U.el('span', 'fsw-mcp-ask', t('Retirer ce serveur ?', 'Remove this server?')));
      const cancel = U.el('button', 'fsw-mcp-mini', t('Annuler', 'Cancel'));
      cancel.type = 'button';
      cancel.addEventListener('click', () => {
        mcpCfgConfirmClear();
        mcpCfgRobloxPaint();
      });
      const yes = U.el('button', 'fsw-mcp-mini fsw-mcp-danger', t('Retirer', 'Remove'));
      yes.type = 'button';
      yes.addEventListener('click', () => mcpCfgRemove(ROBLOX_SERVER));
      ask.append(cancel, yes);
      actions.append(ask);
    } else {
      if (r.installed && !r.connected) {
        const connect = U.el(
          'button',
          'fsw-mcp-roblox-btn fsw-mcp-roblox-primary',
          busy ? t('Connexion…', 'Connecting…') : t('Connecter', 'Connect')
        );
        connect.type = 'button';
        connect.disabled = busy;
        connect.addEventListener('click', () => mcpCfgRobloxConnect());
        actions.append(connect);
      }
      if (r.configured) {
        const remove = U.el('button', 'fsw-mcp-roblox-btn', t('Retirer', 'Remove'));
        remove.type = 'button';
        remove.addEventListener('click', () => {
          mcpCfgConfirmClear();
          mcpCfg.confirm = ROBLOX_SERVER;
          mcpCfg.confirmTimer = setTimeout(() => {
            mcpCfg.confirmTimer = 0;
            if (mcpCfg.confirm === ROBLOX_SERVER) {
              mcpCfg.confirm = '';
              mcpCfgRobloxPaint();
            }
          }, 4000);
          mcpCfgRobloxPaint();
        });
        actions.append(remove);
      }
    }
    card.append(main, actions);
  }

  // Carte d'un serveur local : nom lisible, type, badge éventuel, détail (commande ou URL), retrait.
  function mcpCfgCard(server) {
    const card = U.el('div', 'fsw-mcp-card');
    const info = U.el('div', 'fsw-mcp-info');
    const top = U.el('div', 'fsw-mcp-top');
    const rawName = String(server.name || '');
    const nameEl = U.el('span', 'fsw-mcp-name', mcpCfgLabel(rawName));
    if (rawName && nameEl.textContent !== rawName) nameEl.title = rawName;
    top.append(nameEl);
    top.append(U.el('span', 'fsw-mcp-tag', server.kind === 'url' ? 'URL' : t('Commande', 'Command')));
    if (server.disabled) {
      top.append(
        U.el(
          'span',
          'bg-muted text-muted-foreground ring-border rounded-full px-2 py-0.5 text-[10px] leading-none font-medium uppercase ring-1',
          t('Désactivé', 'Disabled')
        )
      );
    }
    info.append(top);
    const detail = String(server.detail || server.command || server.url || '');
    if (detail) {
      const line = U.el('code', 'fsw-mcp-detail', detail);
      line.title = detail;
      info.append(line);
    }
    if (mcpCfg.confirm === server.name) {
      const ask = U.el('div', 'fsw-mcp-confirm');
      ask.append(U.el('span', 'fsw-mcp-ask', t('Retirer ce serveur ?', 'Remove this server?')));
      const cancel = U.el('button', 'fsw-mcp-mini', t('Annuler', 'Cancel'));
      cancel.type = 'button';
      cancel.addEventListener('click', () => {
        mcpCfgConfirmClear();
        mcpCfgRender();
      });
      const yes = U.el('button', 'fsw-mcp-mini fsw-mcp-danger', t('Retirer', 'Remove'));
      yes.type = 'button';
      yes.addEventListener('click', () => mcpCfgRemove(server.name));
      ask.append(cancel, yes);
      info.append(ask);
    }
    const remove = U.el('button', 'fsw-mcp-trash');
    remove.type = 'button';
    const label = t(`Retirer ${server.name}`, `Remove ${server.name}`);
    remove.setAttribute('aria-label', label);
    remove.title = label;
    remove.append(U.icon('trash', 'fsw-mcp-icon'));
    remove.addEventListener('click', () => {
      mcpCfgConfirmClear();
      mcpCfg.confirm = server.name;
      mcpCfg.confirmTimer = setTimeout(() => {
        mcpCfg.confirmTimer = 0;
        if (mcpCfg.confirm === server.name) {
          mcpCfg.confirm = '';
          mcpCfgRender();
        }
      }, 4000);
      mcpCfgRender();
    });
    const test = U.el('button', 'fsw-mcp-test', t('Tester', 'Test'));
    test.type = 'button';
    test.title = t(`Tester ${server.name}`, `Test ${server.name}`);
    test.addEventListener('click', () => {
      if (test.dataset.busy === '1') return;
      if (!window.fsMcp?.testServer) {
        toast(t('Pont FS Plus indisponible.', 'FS Plus bridge unavailable.'), 'error');
        return;
      }
      test.dataset.busy = '1';
      test.disabled = true;
      window.fsMcp
        .testServer(server.name)
        .then((res) => {
          const label = mcpCfgLabel(server.name);
          if (res?.ok) toast(t(`${label} répond.`, `${label} answers.`), 'ok');
          else {
            toast(
              t(`${label} ne répond pas : ${L.clip(res?.output || '', 120)}`, `${label} did not answer: ${L.clip(res?.output || '', 120)}`),
              'error'
            );
          }
        })
        .catch((e) => toast(e?.message || t('Erreur FS Plus.', 'FS Plus error.'), 'error'))
        .finally(() => {
          delete test.dataset.busy;
          test.disabled = false;
        });
    });
    card.append(info, test, remove);
    return card;
  }

  // Journal local des derniers appels fsmcp (rempli par mcp.js), affiché sous les serveurs.
  function mcpCfgRenderJournal() {
    if (!mcpCfg.node) return;
    const box = mcpCfg.node.querySelector('[data-fsw-mcp-journal]');
    if (!box) return;
    box.textContent = '';
    const entries = window.fsMcp?.journal ? window.fsMcp.journal() : [];
    const head = U.el('div', 'fsw-mcp-journal-head');
    head.append(U.el('span', 'fsw-mcp-journal-title', t('Journal des appels', 'Call log')));
    if (entries.length) {
      const clear = U.el('button', 'fsw-mcp-mini', t('Vider', 'Clear'));
      clear.type = 'button';
      clear.addEventListener('click', () => window.fsMcp?.clearJournal?.());
      head.append(clear);
    }
    box.append(head);
    if (!entries.length) {
      box.append(
        U.el(
          'p',
          'fsw-mcp-journal-empty',
          t(
            "Aucun appel MCP pour l'instant. Les derniers appels de l'IA apparaîtront ici.",
            'No MCP call yet. The latest AI calls will appear here.'
          )
        )
      );
      return;
    }
    const list = U.el('div', 'fsw-mcp-journal-list');
    for (const entry of entries.slice(0, 8)) {
      if (!entry || typeof entry !== 'object') continue;
      const row = U.el('div', 'fsw-mcp-journal-row');
      row.dataset.ok = String(Boolean(entry.ok));
      let time = '';
      try {
        time = new Date(Number(entry.at) || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      } catch {
        time = '';
      }
      row.append(
        U.el('span', 'fsw-mcp-journal-time', time),
        U.el('span', 'fsw-mcp-journal-state', entry.ok ? 'OK' : t('Échec', 'Failed')),
        U.el('code', 'fsw-mcp-journal-cmd', String(entry.command || '').slice(0, 90)),
      );
      row.querySelector('.fsw-mcp-journal-cmd').title = String(entry.command || '');
      if (entry.output) {
        const out = U.el('span', 'fsw-mcp-journal-out', String(entry.output).slice(0, 120));
        out.title = String(entry.output);
        row.append(out);
      }
      list.append(row);
    }
    box.append(list);
  }

  function mcpCfgRender() {
    if (!mcpCfg.node) return;
    mcpCfgRenderJournal();
    mcpCfgRobloxPaint();
    const list = mcpCfg.node.querySelector('[data-fsw-mcp-list]');
    if (!list) return;
    list.textContent = '';
    const servers = mcpCfg.servers;
    if (!servers) {
      const box = U.el('div', 'border-border rounded-lg border border-dashed px-4 py-6 text-center');
      box.append(U.el('p', 'text-muted-foreground text-sm', t('Chargement…', 'Loading…')));
      list.append(box);
      return;
    }
    // Roblox Studio a sa propre carte au-dessus de la liste : les autres serveurs restent ici.
    const others = servers.filter((server) => server && server.name !== ROBLOX_SERVER);
    if (!others.length) {
      if (!mcpCfgRobloxVisible()) {
        const box = U.el('div', 'border-border rounded-lg border border-dashed px-4 py-6 text-center');
        box.append(
          U.el(
            'p',
            'text-muted-foreground text-sm',
            t(
              'Aucun serveur local. Ajoute un serveur MCP installé sur cet ordinateur (Blender, Roblox Studio, etc.).',
              'No local server. Add an MCP server installed on this computer (Blender, Roblox Studio, etc.).'
            )
          )
        );
        list.append(box);
      }
      return;
    }
    const cards = U.el('div', 'fsw-mcp-cards');
    for (const server of others) cards.append(mcpCfgCard(server));
    list.append(cards);
  }

  function mcpCfgRemove(name) {
    mcpCfgConfirmClear();
    native('remove', { name }, 'mcpcfg')
      .then((value) => {
        mcpCfgSetServers(value);
        mcpCfgRobloxCheck();
        toast(t('Serveur local retiré.', 'Local server removed.'), 'ok');
      })
      .catch((e) => {
        mcpCfgRender();
        toast(mcpCfgError(e?.message || ''), 'error');
      });
  }

  // Bloc « Serveurs locaux » inséré sous la section officielle « Serveurs personnalisés ».
  function mcpCfgBuild() {
    const section = U.el('section', 'space-y-2 fsw-mcp-local');
    section.setAttribute('data-fsw-mcp-local', '');
    const head = U.el('div', 'flex items-center justify-between gap-3');
    const left = U.el('div', 'fsw-mcp-heading');
    left.append(
      U.el('h3', 'text-muted-foreground text-xs font-semibold tracking-wide uppercase', t('Serveurs locaux', 'Local servers')),
      U.el(
        'span',
        'bg-muted text-muted-foreground ring-border rounded-full px-2 py-0.5 text-[10px] leading-none font-medium uppercase ring-1',
        'FS PLUS'
      )
    );
    const add = U.el(
      'button',
      'fsw-mcp-add inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 hover:bg-accent hover:text-accent-foreground size-8'
    );
    add.type = 'button';
    add.setAttribute('aria-label', t('Ajouter un serveur local', 'Add a local server'));
    add.title = t('Ajouter un serveur local', 'Add a local server');
    add.append(U.icon('plus', 'fsw-mcp-icon'));
    add.addEventListener('click', () => {
      if (!mcpCfg.dialog) mcpCfgDialogOpen();
    });
    head.append(left, add);
    const list = U.el('div', 'fsw-mcp-list');
    list.setAttribute('data-fsw-mcp-list', '');
    const journal = U.el('div', 'fsw-mcp-journal');
    journal.setAttribute('data-fsw-mcp-journal', '');
    const roblox = mcpCfgRobloxCard();
    section.append(head, roblox, list, journal);
    mcpCfgRenderJournal();
    return section;
  }

  function mcpCfgPlace() {
    const official = mcpCfgOfficial();
    if (!official) {
      // Réglages fermés (ou autre onglet) : retire le bloc et le dialogue éventuel.
      if (mcpCfg.dialog) mcpCfgDialogClose();
      mcpCfgRobloxStop();
      if (mcpCfg.node) {
        const node = mcpCfg.node;
        mcpCfg.node = null;
        if (node.isConnected) node.remove();
      }
      return;
    }
    if (mcpCfg.node && mcpCfg.node.isConnected) return;
    mcpCfg.node = mcpCfgBuild();
    official.insertAdjacentElement('afterend', mcpCfg.node);
    mcpCfgRender();
    mcpCfgLoad();
    mcpCfgRobloxCheck();
    mcpCfgRobloxWatch();
  }

  function mcpCfgSchedule() {
    if (mcpCfg.timer) return;
    mcpCfg.timer = setTimeout(() => {
      mcpCfg.timer = 0;
      // Pendant une réponse, aucun dialogue de réglages n'est ouvert : ces trois placements
      // n'ont rien à faire (ils ne servent que dans Paramètres). Le bloc Skills, lui, vit aussi
      // dans la page Skills et reste toujours vérifié.
      if (document.querySelector('[role="dialog"]') || mcpCfg.node || mcpCfg.dialog) {
        try {
          mcpCfgPlace();
          ghPlace();
          oaPlace();
        } catch (e) {
          report(e);
        }
      }
      try {
        skPlace();
      } catch (e) {
        report(e);
      }
    }, 250);
  }

  function mcpCfgDialogClose() {
    const dlg = mcpCfg.dialog;
    if (!dlg) return;
    mcpCfg.dialog = null;
    window.removeEventListener('keydown', dlg.key, true);
    dlg.overlay.remove();
  }

  // Dialogue « Ajouter un serveur local » : nom, type (commande ou URL), champs, validation.
  function mcpCfgDialogOpen() {
    if (mcpCfg.dialog) return;
    const overlay = U.el('div', 'fsw-mcp-overlay');
    overlay.setAttribute('data-fsw-mcp-dialog', '');
    const form = U.el('form', 'fsw-mcp-dialog');
    form.setAttribute('role', 'dialog');
    form.setAttribute('aria-modal', 'true');
    form.setAttribute('aria-labelledby', 'fsw-mcp-title');
    form.setAttribute('novalidate', '');

    const head = U.el('div', 'fsw-mcp-dialog-head');
    const title = U.el('h2', 'fsw-mcp-title', t('Ajouter un serveur local', 'Add a local server'));
    title.id = 'fsw-mcp-title';
    const closeBtn = U.el('button', 'fsw-mcp-x');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', t('Fermer', 'Close'));
    closeBtn.title = t('Fermer', 'Close');
    closeBtn.append(U.icon('close', 'fsw-mcp-icon'));
    head.append(title, closeBtn);

    const lead = U.el(
      'p',
      'fsw-mcp-lead',
      t(
        "Un serveur MCP qui tourne sur cet ordinateur. FS Plus le lance pour l'IA.",
        'An MCP server running on this computer. FS Plus starts it for the AI.'
      )
    );

    const field = (labelText, input) => {
      const label = U.el('label', 'fsw-mcp-field');
      label.append(U.el('span', 'fsw-mcp-label', labelText), input);
      return label;
    };

    const nameInput = U.el('input', 'fsw-mcp-input');
    nameInput.name = 'name';
    nameInput.type = 'text';
    nameInput.placeholder = t('Exemple : blender', 'Example: blender');
    nameInput.autocomplete = 'off';
    nameInput.spellcheck = false;
    nameInput.maxLength = 40;
    const nameHint = U.el(
      'p',
      'fsw-mcp-hint',
      t('Lettres, chiffres, underscores et tirets uniquement.', 'Letters, digits, underscores and hyphens only.')
    );

    let kind = 'command';
    const kinds = U.el('div', 'fsw-mcp-kinds');
    kinds.setAttribute('role', 'tablist');
    const kindCmd = U.el('button', 'fsw-mcp-kind', t('Commande locale', 'Local command'));
    kindCmd.type = 'button';
    kindCmd.setAttribute('role', 'tab');
    const kindUrl = U.el('button', 'fsw-mcp-kind', t('URL locale', 'Local URL'));
    kindUrl.type = 'button';
    kindUrl.setAttribute('role', 'tab');
    kinds.append(kindCmd, kindUrl);

    const cmdPane = U.el('div', 'fsw-mcp-pane');
    const cmdInput = U.el('input', 'fsw-mcp-input');
    cmdInput.name = 'command';
    cmdInput.type = 'text';
    cmdInput.placeholder = 'npx';
    cmdInput.autocomplete = 'off';
    cmdInput.spellcheck = false;
    const argsInput = U.el('textarea', 'fsw-mcp-input fsw-mcp-area');
    argsInput.name = 'args';
    argsInput.rows = 3;
    argsInput.placeholder = t(
      'Un argument par ligne, par exemple :\n-y\n@modelcontextprotocol/server-filesystem\nC:\\Documents',
      'One argument per line, for example:\n-y\n@modelcontextprotocol/server-filesystem\nC:\\Documents'
    );
    argsInput.spellcheck = false;
    cmdPane.append(
      field(t('Commande', 'Command'), cmdInput),
      field(t('Arguments (optionnel)', 'Arguments (optional)'), argsInput)
    );

    const urlPane = U.el('div', 'fsw-mcp-pane');
    urlPane.hidden = true;
    const urlInput = U.el('input', 'fsw-mcp-input');
    urlInput.name = 'url';
    urlInput.type = 'text';
    urlInput.placeholder = 'http://127.0.0.1:8080/mcp';
    urlInput.autocomplete = 'off';
    urlInput.spellcheck = false;
    urlPane.append(
      field(t('URL du serveur', 'Server URL'), urlInput),
      U.el('p', 'fsw-mcp-hint', t('Adresse locale uniquement : 127.0.0.1, localhost ou ::1.', 'Local address only: 127.0.0.1, localhost or ::1.'))
    );

    const error = U.el('p', 'fsw-mcp-error', '');
    error.setAttribute('role', 'alert');
    error.hidden = true;

    const actions = U.el('div', 'fsw-mcp-actions');
    const cancel = U.el('button', 'fsw-mcp-btn', t('Annuler', 'Cancel'));
    cancel.type = 'button';
    const submit = U.el('button', 'fsw-mcp-btn fsw-mcp-primary', t('Ajouter', 'Add'));
    submit.type = 'submit';
    actions.append(cancel, submit);

    form.append(head, lead, field(t('Nom', 'Name'), nameInput), nameHint, kinds, cmdPane, urlPane, error, actions);
    overlay.append(form);

    const dlg = { overlay, busy: false, key: null };
    const showError = (text) => {
      error.textContent = text;
      error.hidden = !text;
    };
    const setBusy = (busy) => {
      dlg.busy = busy;
      submit.disabled = busy;
      submit.textContent = busy ? t('Ajout…', 'Adding…') : t('Ajouter', 'Add');
    };
    const setKind = (value) => {
      kind = value;
      kindCmd.classList.toggle('is-active', kind === 'command');
      kindUrl.classList.toggle('is-active', kind === 'url');
      kindCmd.setAttribute('aria-selected', kind === 'command' ? 'true' : 'false');
      kindUrl.setAttribute('aria-selected', kind === 'url' ? 'true' : 'false');
      cmdPane.hidden = kind !== 'command';
      urlPane.hidden = kind !== 'url';
      showError('');
    };
    kindCmd.addEventListener('click', () => setKind('command'));
    kindUrl.addEventListener('click', () => setKind('url'));
    closeBtn.addEventListener('click', () => mcpCfgDialogClose());
    cancel.addEventListener('click', () => mcpCfgDialogClose());
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) mcpCfgDialogClose();
    });
    dlg.key = (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      mcpCfgDialogClose();
    };
    window.addEventListener('keydown', dlg.key, true);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (dlg.busy) return;
      const name = nameInput.value.trim();
      const command = cmdInput.value.trim();
      const url = urlInput.value.trim();
      const args = argsInput.value
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      if (!name) {
        showError(t('Indique un nom pour le serveur.', 'Enter a name for the server.'));
        nameInput.focus();
        return;
      }
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) {
        showError(
          t(
            'Le nom doit contenir seulement des lettres, des chiffres, _ ou - (40 caractères maximum).',
            'The name must contain only letters, digits, _ or - (40 characters maximum).'
          )
        );
        nameInput.focus();
        return;
      }
      if (kind === 'command' && !command) {
        showError(t('Indique la commande du serveur.', 'Enter the server command.'));
        cmdInput.focus();
        return;
      }
      if (kind === 'command' && /[\r\n]/.test(command)) {
        showError(t('La commande doit tenir sur une seule ligne.', 'The command must fit on one line.'));
        return;
      }
      if (kind === 'url') {
        if (!url) {
          showError(t("Indique l'URL du serveur.", 'Enter the server URL.'));
          urlInput.focus();
          return;
        }
        if (!/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?(?:\/.*)?$/i.test(url)) {
          showError(t("L'adresse doit être locale (127.0.0.1, localhost ou ::1).", 'The address must be local (127.0.0.1, localhost or ::1).'));
          urlInput.focus();
          return;
        }
      }
      showError('');
      setBusy(true);
      const payload =
        kind === 'command'
          ? { name, kind: 'command', command, args, url: '' }
          : { name, kind: 'url', command: '', args: [], url };
      native('add', payload, 'mcpcfg')
        .then((value) => {
          if (!mcpCfg.dialog) return;
          mcpCfgSetServers(value);
          mcpCfgDialogClose();
          toast(t('Serveur local ajouté.', 'Local server added.'), 'ok');
        })
        .catch((err) => {
          if (mcpCfg.dialog) {
            setBusy(false);
            showError(mcpCfgError(err?.message || ''));
          }
        });
    });

    // Le dialogue vit dans le dialogue officiel des réglages (même portail, même piège de focus).
    const host =
      (mcpCfg.node && mcpCfg.node.closest('[role="dialog"]')) || document.querySelector('[role="dialog"]') || document.body;
    host.append(overlay);
    mcpCfg.dialog = dlg;
    setKind('command');
    setTimeout(() => {
      try {
        nameInput.focus();
      } catch {
        // Rien à faire.
      }
    }, 0);
  }

  function mcpCfgWatch() {
    if (mcpCfg.observer || !document.documentElement) return;
    window.addEventListener('fsw-mcp:journal', () => {
      try {
        mcpCfgRenderJournal();
      } catch (e) {
        report(e);
      }
    });
    mcpCfg.observer = new MutationObserver(mcpCfgSchedule);
    mcpCfg.observer.observe(document.documentElement, { childList: true, subtree: true });
    mcpCfgSchedule();
  }

  // --- Réglages MCP : GitHub (serveur MCP officiel, installé et lancé par FS Plus) --------------
  // Dans l'onglet MCP de l'application, la ligne GitHub de la section Apps affiche un badge
  // « Prochainement » et un bouton « Connecter » désactivé. FS Plus remplace ce bouton : il
  // installe le serveur MCP GitHub officiel dans <données FS Plus>/mcp/github, l'ajoute à
  // mcp.json (serveur « github », sans jeton) et lance la connexion OAuth : le navigateur
  // s'ouvre pour autoriser GitHub. FS Plus garde les jetons (github.json) et les rafraîchit ;
  // tout passe par le pont natif `github`
  // (opérations status, connect, disconnect).

  const gh = {
    status: null, // { connected, login, live } — null tant que l'état n'est pas chargé
    loading: false,
    busy: false,
  };

  // Ligne GitHub de la section Apps du panneau MCP officiel.
  function ghRow() {
    for (const section of document.querySelectorAll('[role="dialog"] section')) {
      if (section.hasAttribute('data-fsw-mcp-local')) continue;
      const label = section.querySelector('p');
      if (!label || (label.textContent || '').trim().toLowerCase() !== 'apps') continue;
      for (const title of section.querySelectorAll('p')) {
        if ((title.textContent || '').trim() !== 'GitHub') continue;
        let flex = title.parentElement;
        while (flex && flex !== section && !flex.querySelector(':scope > button')) flex = flex.parentElement;
        if (flex && flex !== section) return { title, flex };
      }
    }
    return null;
  }

  function ghSetStatus(value) {
    if (value && typeof value.connected === 'boolean') {
      gh.status = {
        connected: Boolean(value.connected),
        login: String(value.login || ''),
        live: Boolean(value.live),
      };
    } else if (!gh.status) {
      gh.status = { connected: false, login: '', live: false };
    }
    ghPaint();
  }

  function ghReload() {
    if (gh.loading) return;
    if (!hasBridge()) return;
    gh.loading = true;
    native('status', {}, 'github')
      .then((value) => ghSetStatus(value))
      .catch(() => ghSetStatus(null))
      .finally(() => {
        gh.loading = false;
      });
  }

  // Remplace le badge « Prochainement » et le bouton officiel désactivé par ceux de FS Plus.
  function ghPaint() {
    const found = ghRow();
    if (!found) return;
    const { title, flex } = found;
    const connected = Boolean(gh.status?.connected);
    const live = connected && Boolean(gh.status?.live);
    const pending = gh.busy && !live;
    const line = title.parentElement;
    if (line) {
      for (const span of line.querySelectorAll(':scope > span')) {
        if (!span.hasAttribute('data-fsw-gh-badge') && !span.hasAttribute('data-fsw-gh-state')) {
          span.setAttribute('data-fsw-gh-hide', '');
        }
      }
      if (!line.querySelector('[data-fsw-gh-badge]')) {
        const badge = U.el(
          'span',
          'bg-muted text-muted-foreground ring-border rounded-full px-2 py-0.5 text-[10px] leading-none font-medium uppercase ring-1',
          'FS PLUS'
        );
        badge.setAttribute('data-fsw-gh-badge', '');
        line.append(badge);
      }
      let state = line.querySelector('[data-fsw-gh-state]');
      const want = pending ? 'wait' : live ? 'on' : connected ? 'stale' : '';
      if (want && !state) {
        state = U.el('span', 'inline-flex items-center gap-1 text-xs');
        state.setAttribute('data-fsw-gh-state', '');
        line.append(state);
      }
      if (state && !want) state.remove();
      if (state && state.dataset.mode !== want) {
        state.dataset.mode = want;
        state.className = {
          on: 'inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400',
          stale: 'inline-flex items-center gap-1 text-xs text-amber-600 dark:text-amber-400',
          wait: 'inline-flex items-center gap-1 text-xs text-muted-foreground',
        }[want];
        state.textContent = '';
        if (want === 'on') state.append(U.icon('check', 'size-3'));
      }
      if (state) {
        const text =
          want === 'on'
            ? t('Connecté', 'Connected') + (gh.status?.login ? ` · @${gh.status.login}` : '')
            : want === 'stale'
              ? t('À reconnecter', 'Reconnect') + (gh.status?.login ? ` · @${gh.status.login}` : '')
              : t('Autorise GitHub dans ton navigateur…', 'Authorize GitHub in your browser…');
        let label = state.querySelector('[data-fsw-gh-login]');
        if (!label) {
          label = U.el('span', '', text);
          label.setAttribute('data-fsw-gh-login', '');
          state.append(label);
        } else if (label.textContent !== text) {
          label.textContent = text;
        }
      }
    }
    for (const button of flex.querySelectorAll(':scope > button')) button.setAttribute('data-fsw-gh-hide', '');
    let box = flex.querySelector(':scope > [data-fsw-gh-actions]');
    if (!box) {
      box = U.el('div', 'fsw-gh-actions');
      box.setAttribute('data-fsw-gh-actions', '');
      flex.append(box);
    }
    const mode = gh.status === null ? 'loading' : live ? 'on' : connected ? 'stale' : 'off';
    const key = `${mode}|${gh.status?.login || ''}|${gh.busy ? '1' : '0'}`;
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.textContent = '';
    const make = (label, handler) => {
      const button = U.el('button', 'fsw-gh-btn', label);
      button.type = 'button';
      button.addEventListener('click', handler);
      return button;
    };
    if (mode === 'on') {
      const off = make(t('Déconnecter', 'Disconnect'), () => ghDisconnect());
      off.disabled = gh.busy;
      box.append(off);
    } else if (mode === 'stale') {
      const again = make(
        gh.busy ? t('Connexion…', 'Connecting…') : t('Reconnecter', 'Reconnect'),
        () => ghConnect()
      );
      again.disabled = gh.busy;
      const off = make(t('Déconnecter', 'Disconnect'), () => ghDisconnect());
      off.disabled = gh.busy;
      box.append(again, off);
    } else {
      const on = make(
        gh.busy ? t('Connexion…', 'Connecting…') : t('Connecter', 'Connect'),
        () => ghConnect()
      );
      on.disabled = gh.busy || mode === 'loading';
      box.append(on);
    }
  }

  function ghPlace() {
    if (!ghRow()) return;
    ghPaint();
    if (gh.status === null && !gh.loading) ghReload();
  }

  function ghError(text) {
    const raw = String(text || '').trim();
    const low = raw.toLowerCase();
    if (low.includes('github browser')) {
      return t(
        "Impossible d'ouvrir le navigateur. Ouvre-le puis réessaie.",
        'Could not open the browser. Open it and try again.'
      );
    }
    if (low.includes('github denied')) {
      return t(
        'Autorisation GitHub refusée. Réessaie et autorise GitHub dans le navigateur.',
        'GitHub authorization was denied. Try again and authorize GitHub in the browser.'
      );
    }
    if (low.includes('timeout') || low.includes('no answer') || low.includes('pas de réponse')) {
      return t(
        "GitHub n'a pas reçu d'autorisation à temps. Réessaie et autorise GitHub dans le navigateur.",
        'GitHub did not get authorization in time. Try again and authorize GitHub in the browser.'
      );
    }
    if (low.includes('github sign in')) {
      return t('La connexion à GitHub a échoué. Réessaie.', 'GitHub sign in failed. Try again.');
    }
    if (low.includes('network') || low.includes('réseau')) {
      return t('Impossible de joindre GitHub. Vérifie ta connexion Internet.', 'Cannot reach GitHub. Check your Internet connection.');
    }
    if (low.includes('download')) {
      return t('Téléchargement du serveur MCP GitHub impossible.', 'Could not download the GitHub MCP server.');
    }
    if (low.includes('extract') || low.includes('archive') || low.includes('install')) {
      return t('Installation du serveur MCP GitHub impossible.', 'Could not install the GitHub MCP server.');
    }
    if (low.includes('fs plus folder')) return t('Dossier FS Plus introuvable.', 'FS Plus folder not found.');
    if (low.includes('internal error')) return t('Erreur interne de FS Plus.', 'Internal FS Plus error.');
    if (low.includes('mcp.json')) {
      return t('Le fichier mcp.json est illisible. Corrige-le puis réessaie.', 'The mcp.json file is not valid. Fix it and try again.');
    }
    return raw || t('Erreur FS Plus.', 'FS Plus error.');
  }

  function ghDisconnect() {
    if (gh.busy) return;
    gh.busy = true;
    ghPaint();
    native('disconnect', {}, 'github')
      .then((value) => {
        gh.busy = false;
        ghSetStatus(value);
        mcpCfgLoad();
        toast(t('GitHub déconnecté.', 'GitHub disconnected.'), 'ok');
      })
      .catch((e) => {
        gh.busy = false;
        ghPaint();
        toast(ghError(e?.message || ''), 'error');
      });
  }

  // Connexion OAuth : le natif installe le serveur, l'ajoute à mcp.json sans jeton, ouvre le
  // navigateur pour autoriser GitHub, puis garde le compte et les jetons (github.json) pour
  // rester connecté aux lancements suivants.
  function ghConnect() {
    if (gh.busy || !hasBridge()) return;
    gh.busy = true;
    ghPaint();
    native('connect', {}, 'github', null, 300000)
      .then((value) => {
        gh.busy = false;
        ghSetStatus(value);
        mcpCfgLoad();
        toast(t('GitHub connecté.', 'GitHub connected.'), 'ok');
      })
      .catch((e) => {
        gh.busy = false;
        ghPaint();
        ghReload();
        toast(ghError(e?.message || ''), 'error');
      });
  }

  // --- Réglages MCP : catalogue d'apps OAuth (Canva, Notion, Figma, Sentry, Stripe, Atlassian,
  // GitLab, Cloudflare, ... ; la liste et les adresses sont dans work-core/src/oauth.rs) -
  // La section Apps du panneau MCP officiel est complétée par FS Plus : pour chaque app du
  // catalogue, une ligne (ou la ligne Notion de l'application, reprise comme GitHub) affiche un
  // badge FS PLUS et un bouton Connecter. Le pont natif `oauth` fait toute la connexion : il
  // découvre le serveur MCP de l'app, inscrit FS Plus, ouvre le navigateur pour l'autorisation
  // (OAuth avec PKCE), enregistre le jeton dans <données FS Plus>/oauth et ajoute le serveur à
  // mcp.json. Les boutons et l'état passent par les mêmes styles que GitHub (.fsw-gh-*).

  const OA_APPS = [
    {
      id: 'canva',
      cat: 'create',
      name: 'Canva',
      fr: 'Crée et modifie des designs, présentations et documents Canva.',
      en: 'Create and edit Canva designs, presentations and documents.',
      icon: ["M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zM6.962 7.68c.754 0 1.337.549 1.405 1.2.069.583-.171 1.097-.822 1.406-.343.171-.48.172-.549.069-.034-.069 0-.137.069-.206.617-.514.617-.926.548-1.508-.034-.378-.308-.618-.583-.618-1.2 0-2.914 2.674-2.674 4.629.103.754.549 1.646 1.509 1.646.308 0 .65-.103.96-.24.5-.264.799-.47 1.097-.8-.073-.885.704-2.046 1.851-2.046.515 0 .926.205.96.583.068.514-.377.582-.514.582s-.378-.034-.378-.17c-.034-.138.309-.07.275-.378-.035-.206-.24-.274-.446-.274-.72 0-1.131.994-1.029 1.611.035.275.172.549.447.549.205 0 .514-.31.617-.755.068-.308.343-.514.583-.514.102 0 .17.034.205.171v.138c-.034.137-.137.548-.102.651 0 .069.034.171.17.171.092 0 .436-.18.777-.459.117-.59.253-1.298.253-1.357.034-.24.137-.48.617-.48.103 0 .171.034.205.171v.138l-.136.617c.445-.583 1.097-.994 1.508-.994.172 0 .309.102.309.274 0 .103 0 .274-.069.446-.137.377-.309.96-.412 1.474 0 .137.035.274.207.274.171 0 .685-.206 1.096-.754l.007-.004c-.002-.068-.007-.134-.007-.202 0-.411.035-.754.104-.994.068-.274.411-.514.617-.514.103 0 .205.069.205.171 0 .035 0 .103-.034.137-.137.446-.24.857-.24 1.269 0 .24.034.582.102.788 0 .034.035.069.07.069.068 0 .548-.445.89-1.028-.308-.206-.48-.549-.48-.96 0-.72.446-1.097.858-1.097.343 0 .617.24.617.72 0 .308-.103.65-.274.96h.102a.77.77 0 0 0 .584-.24.293.293 0 0 1 .134-.117c.335-.425.83-.74 1.41-.74.48 0 .924.205.959.582.068.515-.378.618-.515.618l-.002-.002c-.138 0-.377-.035-.377-.172 0-.137.309-.068.274-.376-.034-.206-.24-.275-.446-.275-.686 0-1.13.891-1.028 1.611.034.275.171.583.445.583.206 0 .515-.308.652-.754.068-.274.343-.514.583-.514.103 0 .17.034.205.171 0 .069 0 .206-.137.652-.17.308-.171.48-.137.617.034.274.171.48.309.583.034.034.068.102.068.102 0 .069-.034.138-.137.138-.034 0-.068 0-.103-.035-.514-.205-.72-.548-.789-.891-.205.24-.445.377-.72.377-.445 0-.89-.411-.96-.926a1.609 1.609 0 0 1 .075-.649c-.203.13-.422.203-.623.203h-.17c-.447.652-.927 1.098-1.27 1.303a.896.896 0 0 1-.377.104c-.068 0-.171-.035-.205-.104-.095-.152-.156-.392-.193-.667-.481.527-1.145.805-1.453.805-.343 0-.548-.206-.582-.55v-.376c.102-.754.377-1.2.377-1.337a.074.074 0 0 0-.069-.07c-.24 0-1.028.824-1.166 1.373l-.103.445c-.068.309-.377.515-.582.515-.103 0-.172-.035-.206-.172v-.137l.046-.233c-.435.31-.87.508-1.075.508-.308 0-.48-.172-.514-.412-.206.274-.445.412-.754.412-.352 0-.696-.24-.862-.593-.244.275-.523.553-.852.764-.48.309-1.028.549-1.68.549-.582 0-1.097-.309-1.371-.583-.412-.377-.651-.96-.686-1.509-.205-1.68.823-3.84 2.4-4.8.378-.205.755-.343 1.132-.343zm9.77 3.291c-.104 0-.172.172-.172.343 0 .274.137.583.309.755a1.74 1.74 0 0 0 .102-.583c0-.343-.137-.515-.24-.515z"],
    },
    {
      id: 'linear',
      cat: 'work',
      name: 'Linear',
      fr: 'Gère tes projets et tickets Linear.',
      en: 'Manage your Linear projects and issues.',
      icon: ["M2.886 4.18A11.982 11.982 0 0 1 11.99 0C18.624 0 24 5.376 24 12.009c0 3.64-1.62 6.903-4.18 9.105L2.887 4.18ZM1.817 5.626l16.556 16.556c-.524.33-1.075.62-1.65.866L.951 7.277c.247-.575.537-1.126.866-1.65ZM.322 9.163l14.515 14.515c-.71.172-1.443.282-2.195.322L0 11.358a12 12 0 0 1 .322-2.195Zm-.17 4.862 9.823 9.824a12.02 12.02 0 0 1-9.824-9.824Z"],
    },
    {
      id: 'clickup',
      cat: 'work',
      name: 'ClickUp',
      fr: 'Gère tes tâches et espaces ClickUp.',
      en: 'Manage your ClickUp tasks and spaces.',
      icon: ["M2 18.439l3.69-2.828c1.961 2.56 4.044 3.739 6.363 3.739 2.307 0 4.33-1.166 6.203-3.704L22 18.405C19.298 22.065 15.941 24 12.053 24 8.178 24 4.788 22.078 2 18.439zM12.04 6.15l-6.568 5.66-3.036-3.52L12.055 0l9.543 8.296-3.05 3.509z"],
    },
    {
      id: 'airtable',
      cat: 'work',
      name: 'Airtable',
      fr: 'Lis et modifie tes bases Airtable.',
      en: 'Read and edit your Airtable bases.',
      icon: ["M11.992 1.966c-.434 0-.87.086-1.28.257L1.779 5.917c-.503.208-.49.908.012 1.116l8.982 3.558a3.266 3.266 0 0 0 2.454 0l8.982-3.558c.503-.196.503-.908.012-1.116l-8.957-3.694a3.255 3.255 0 0 0-1.272-.257zM23.4 8.056a.589.589 0 0 0-.222.045l-10.012 3.877a.612.612 0 0 0-.38.564v8.896a.6.6 0 0 0 .821.552L23.62 18.1a.583.583 0 0 0 .38-.551V8.653a.6.6 0 0 0-.6-.596zM.676 8.095a.644.644 0 0 0-.48.19C.086 8.396 0 8.53 0 8.69v8.355c0 .442.515.737.908.54l6.27-3.006.307-.147 2.969-1.436c.466-.22.43-.908-.061-1.092L.883 8.138a.57.57 0 0 0-.207-.044z"],
    },
    {
      id: 'supabase',
      cat: 'dev',
      name: 'Supabase',
      fr: 'Gère tes projets et bases Supabase.',
      en: 'Manage your Supabase projects and databases.',
      icon: ["M11.9 1.036c-.015-.986-1.26-1.41-1.874-.637L.764 12.05C-.33 13.427.65 15.455 2.409 15.455h9.579l.113 7.51c.014.985 1.259 1.408 1.873.636l9.262-11.653c1.093-1.375.113-3.403-1.645-3.403h-9.642z"],
    },
    {
      id: 'figma',
      cat: 'create',
      name: 'Figma',
      fr: 'Lis et modifie tes maquettes et fichiers Figma.',
      en: 'Read and edit your Figma designs and files.',
      icon: ["M15.852 8.981h-4.588V0h4.588c2.476 0 4.49 2.014 4.49 4.49s-2.014 4.491-4.49 4.491zM12.735 7.51h3.117c1.665 0 3.019-1.355 3.019-3.019s-1.355-3.019-3.019-3.019h-3.117V7.51zm0 1.471H8.148c-2.476 0-4.49-2.014-4.49-4.49S5.672 0 8.148 0h4.588v8.981zm-4.587-7.51c-1.665 0-3.019 1.355-3.019 3.019s1.354 3.02 3.019 3.02h3.117V1.471H8.148zm4.587 15.019H8.148c-2.476 0-4.49-2.014-4.49-4.49s2.014-4.49 4.49-4.49h4.588v8.98zM8.148 8.981c-1.665 0-3.019 1.355-3.019 3.019s1.355 3.019 3.019 3.019h3.117V8.981H8.148zM8.172 24c-2.489 0-4.515-2.014-4.515-4.49s2.014-4.49 4.49-4.49h4.588v4.441c0 2.503-2.047 4.539-4.563 4.539zm-.024-7.51a3.023 3.023 0 0 0-3.019 3.019c0 1.665 1.365 3.019 3.044 3.019 1.705 0 3.093-1.376 3.093-3.068v-2.97H8.148zm7.704 0h-.098c-2.476 0-4.49-2.014-4.49-4.49s2.014-4.49 4.49-4.49h.098c2.476 0 4.49 2.014 4.49 4.49s-2.014 4.49-4.49 4.49zm-.097-7.509c-1.665 0-3.019 1.355-3.019 3.019s1.355 3.019 3.019 3.019h.098c1.665 0 3.019-1.355 3.019-3.019s-1.355-3.019-3.019-3.019h-.098z"],
    },
    {
      id: 'sentry',
      cat: 'dev',
      name: 'Sentry',
      fr: 'Consulte tes erreurs et performances Sentry.',
      en: 'Check your Sentry errors and performance.',
      icon: ["M13.91 2.505c-.873-1.448-2.972-1.448-3.844 0L6.904 7.92a15.478 15.478 0 0 1 8.53 12.811h-2.221A13.301 13.301 0 0 0 5.784 9.814l-2.926 5.06a7.65 7.65 0 0 1 4.435 5.848H2.194a.365.365 0 0 1-.298-.534l1.413-2.402a5.16 5.16 0 0 0-1.614-.913L.296 19.275a2.182 2.182 0 0 0 .812 2.999 2.24 2.24 0 0 0 1.086.288h6.983a9.322 9.322 0 0 0-3.845-8.318l1.11-1.922a11.47 11.47 0 0 1 4.95 10.24h5.915a17.242 17.242 0 0 0-7.885-15.28l2.244-3.845a.37.37 0 0 1 .504-.13c.255.14 9.75 16.708 9.928 16.9a.365.365 0 0 1-.327.543h-2.287c.029.612.029 1.223 0 1.831h2.297a2.206 2.206 0 0 0 1.922-3.31z"],
    },
    {
      id: 'stripe',
      cat: 'finance',
      name: 'Stripe',
      fr: 'Gère tes paiements, clients et factures Stripe.',
      en: 'Manage your Stripe payments, customers and invoices.',
      icon: ["M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z"],
    },
    {
      id: 'atlassian',
      cat: 'work',
      name: 'Atlassian',
      fr: 'Gère tes tickets Jira et pages Confluence.',
      en: 'Manage your Jira issues and Confluence pages.',
      icon: ["M7.12 11.084a.683.683 0 00-1.16.126L.075 22.974a.703.703 0 00.63 1.018h8.19a.678.678 0 00.63-.39c1.767-3.65.696-9.203-2.406-12.52zM11.434.386a15.515 15.515 0 00-.906 15.317l3.95 7.9a.703.703 0 00.628.388h8.19a.703.703 0 00.63-1.017L12.63.38a.664.664 0 00-1.196.006z"],
    },
    {
      id: 'gitlab',
      cat: 'dev',
      name: 'GitLab',
      fr: 'Gère tes dépôts, merge requests et tickets GitLab.',
      en: 'Manage your GitLab repositories, merge requests and issues.',
      icon: ["m23.6004 9.5927-.0337-.0862L20.3.9814a.851.851 0 0 0-.3362-.405.8748.8748 0 0 0-.9997.0539.8748.8748 0 0 0-.29.4399l-2.2055 6.748H7.5375l-2.2057-6.748a.8573.8573 0 0 0-.29-.4412.8748.8748 0 0 0-.9997-.0537.8585.8585 0 0 0-.3362.4049L.4332 9.5015l-.0325.0862a6.0657 6.0657 0 0 0 2.0119 7.0105l.0113.0087.03.0213 4.976 3.7264 2.462 1.8633 1.4995 1.1321a1.0085 1.0085 0 0 0 1.2197 0l1.4995-1.1321 2.4619-1.8633 5.006-3.7489.0125-.01a6.0682 6.0682 0 0 0 2.0094-7.003z"],
    },
    {
      id: 'cloudflare',
      cat: 'dev',
      name: 'Cloudflare',
      fr: 'Gère tes sites, DNS et services Cloudflare.',
      en: 'Manage your Cloudflare sites, DNS and services.',
      icon: ["M16.5088 16.8447c.1475-.5068.0908-.9707-.1553-1.3154-.2246-.3164-.6045-.499-1.0615-.5205l-8.6592-.1123a.1559.1559 0 0 1-.1333-.0713c-.0283-.042-.0351-.0986-.021-.1553.0278-.084.1123-.1484.2036-.1562l8.7359-.1123c1.0351-.0489 2.1601-.8868 2.5537-1.9136l.499-1.3013c.0215-.0561.0293-.1128.0147-.168-.5625-2.5463-2.835-4.4453-5.5499-4.4453-2.5039 0-4.6284 1.6177-5.3876 3.8614-.4927-.3658-1.1187-.5625-1.794-.499-1.2026.119-2.1665 1.083-2.2861 2.2856-.0283.31-.0069.6128.0635.894C1.5683 13.171 0 14.7754 0 16.752c0 .1748.0142.3515.0352.5273.0141.083.0844.1475.1689.1475h15.9814c.0909 0 .1758-.0645.2032-.1553l.12-.4268zm2.7568-5.5634c-.0771 0-.1611 0-.2383.0112-.0566 0-.1054.0415-.127.0976l-.3378 1.1744c-.1475.5068-.0918.9707.1543 1.3164.2256.3164.6055.498 1.0625.5195l1.8437.1133c.0557 0 .1055.0263.1329.0703.0283.043.0351.1074.0214.1562-.0283.084-.1132.1485-.204.1553l-1.921.1123c-1.041.0488-2.1582.8867-2.5527 1.914l-.1406.3585c-.0283.0713.0215.1416.0986.1416h6.5977c.0771 0 .1474-.0489.169-.126.1122-.4082.1757-.837.1757-1.2803 0-2.6025-2.125-4.727-4.7344-4.727"],
    },
    {
      id: 'vercel',
      cat: 'dev',
      name: 'Vercel',
      fr: 'Gère tes projets et déploiements Vercel.',
      en: 'Manage your Vercel projects and deployments.',
      icon: ["m12 1.608 12 20.784H0Z"],
    },
    {
      id: 'neon',
      cat: 'dev',
      name: 'Neon',
      fr: 'Gère tes bases PostgreSQL Neon.',
      en: 'Manage your Neon PostgreSQL databases.',
      icon: ["M24 0V24l-9.365-8.045V24H0V0ZM2.942 21.087h8.751V9.563l9.365 8.204V2.919L2.942 2.914Z"],
    },
    {
      id: 'netlify',
      cat: 'dev',
      name: 'Netlify',
      fr: 'Gère tes sites et déploiements Netlify.',
      en: 'Manage your Netlify sites and deployments.',
      icon: ["m9.793 12.405 10.299 3.13c.347.106.561.053.775-.161l2.943-2.916a.616.616 0 0 0 0-.91l-2.943-2.915c-.214-.214-.428-.268-.776-.161l-10.298 3.13c-.428.133-.428.668 0 .802m-1.846 1.391L7.92 19.36c0 .562.107.855.374 1.123l3.29 3.316c.268.268.589.268.83 0l2.835-2.835c.268-.267.268-.562 0-.83l-6.607-6.606c-.294-.295-.695-.134-.695.267m0-3.585c-.027.402.401.562.696.268l6.607-6.607c.267-.268.267-.589 0-.83L12.415.18c-.24-.24-.562-.24-.83 0l-3.29 3.317c-.267.267-.374.481-.374.83zm-4.092 5.03c-.268.268-.562.268-.83 0L.19 12.405c-.267-.24-.267-.562 0-.83L3.025 8.74c.268-.267.562-.267.83 0l2.835 2.835c.267.268.267.589 0 .83z"],
    },
    {
      id: 'postman',
      cat: 'dev',
      name: 'Postman',
      fr: 'Consulte et exécute tes collections Postman.',
      en: 'Browse and run your Postman collections.',
      icon: ["M13.527.099C6.955-.744.942 3.9.099 10.473c-.843 6.572 3.8 12.584 10.373 13.428 6.573.843 12.587-3.801 13.428-10.374C24.744 6.955 20.101.943 13.527.099zm2.471 7.485a.855.855 0 0 0-.593.25l-4.453 4.453-.307-.307-.643-.643c4.389-4.376 5.18-4.418 5.996-3.753zm-4.863 4.861l4.44-4.44a.62.62 0 1 1 .847.903l-4.699 4.125-.588-.588zm.33.694l-1.1.238a.06.06 0 0 1-.067-.032.06.06 0 0 1 .01-.073l.645-.645.512.512zm-2.803-.459l1.172-1.172.879.878-1.979.426a.074.074 0 0 1-.085-.039.072.072 0 0 1 .013-.093zm-3.646 6.058a.076.076 0 0 1-.069-.083.077.077 0 0 1 .022-.046h.002l.946-.946 1.222 1.222-2.123-.147zm2.425-1.256a.228.228 0 0 0-.117.256l.203.865a.125.125 0 0 1-.211.117h-.003l-.934-.934-.294-.295 3.762-3.758 1.82-.393.874.874c-1.255 1.102-2.971 2.201-5.1 3.268zm5.279-3.428h-.002l-.839-.839 4.699-4.125a.952.952 0 0 0 .119-.127c-.148 1.345-2.029 3.245-3.977 5.091zm3.657-6.46l-.003-.002a1.822 1.822 0 0 1 2.459-2.684l-1.61 1.613a.119.119 0 0 0 0 .169l1.247 1.247a1.817 1.817 0 0 1-2.093-.343zm2.578 0a1.714 1.714 0 0 1-.271.218h-.001l-1.207-1.207 1.533-1.533c.661.72.637 1.832-.054 2.522zM18.855 6.05a.143.143 0 0 0-.053.157.416.416 0 0 1-.053.45.14.14 0 0 0 .023.197.141.141 0 0 0 .084.03.14.14 0 0 0 .106-.05.691.691 0 0 0 .087-.751.138.138 0 0 0-.194-.033z"],
    },
    {
      id: 'datadog',
      cat: 'dev',
      name: 'Datadog',
      fr: 'Consulte tes métriques, logs et incidents Datadog.',
      en: 'Check your Datadog metrics, logs and incidents.',
      icon: ["M19.57 17.04l-1.997-1.316-1.665 2.782-1.937-.567-1.706 2.604.087.82 9.274-1.71-.538-5.794zm-8.649-2.498l1.488-.204c.241.108.409.15.697.223.45.117.97.23 1.741-.16.18-.088.553-.43.704-.625l6.096-1.106.622 7.527-10.444 1.882zm11.325-2.712l-.602.115L20.488 0 .789 2.285l2.427 19.693 2.306-.334c-.184-.263-.471-.581-.96-.989-.68-.564-.44-1.522-.039-2.127.53-1.022 3.26-2.322 3.106-3.956-.056-.594-.15-1.368-.702-1.898-.02.22.017.432.017.432s-.227-.289-.34-.683c-.112-.15-.2-.199-.319-.4-.085.233-.073.503-.073.503s-.186-.437-.216-.807c-.11.166-.137.48-.137.48s-.241-.69-.186-1.062c-.11-.323-.436-.965-.343-2.424.6.421 1.924.321 2.44-.439.171-.251.288-.939-.086-2.293-.24-.868-.835-2.16-1.066-2.651l-.028.02c.122.395.374 1.223.47 1.625.293 1.218.372 1.642.234 2.204-.116.488-.397.808-1.107 1.165-.71.358-1.653-.514-1.713-.562-.69-.55-1.224-1.447-1.284-1.883-.062-.477.275-.763.445-1.153-.243.07-.514.192-.514.192s.323-.334.722-.624c.165-.109.262-.178.436-.323a9.762 9.762 0 0 0-.456.003s.42-.227.855-.392c-.318-.014-.623-.003-.623-.003s.937-.419 1.678-.727c.509-.208 1.006-.147 1.286.257.367.53.752.817 1.569.996.501-.223.653-.337 1.284-.509.554-.61.99-.688.99-.688s-.216.198-.274.51c.314-.249.66-.455.66-.455s-.134.164-.259.426l.03.043c.366-.22.797-.394.797-.394s-.123.156-.268.358c.277-.002.838.012 1.056.037 1.285.028 1.552-1.374 2.045-1.55.618-.22.894-.353 1.947.68.903.888 1.609 2.477 1.259 2.833-.294.295-.874-.115-1.516-.916a3.466 3.466 0 0 1-.716-1.562 1.533 1.533 0 0 0-.497-.85s.23.51.23.96c0 .246.03 1.165.424 1.68-.039.076-.057.374-.1.43-.458-.554-1.443-.95-1.604-1.067.544.445 1.793 1.468 2.273 2.449.453.927.186 1.777.416 1.997.065.063.976 1.197 1.15 1.767.306.994.019 2.038-.381 2.685l-1.117.174c-.163-.045-.273-.068-.42-.153.08-.143.241-.5.243-.572l-.063-.111c-.348.492-.93.97-1.414 1.245-.633.359-1.363.304-1.838.156-1.348-.415-2.623-1.327-2.93-1.566 0 0-.01.191.048.234.34.383 1.119 1.077 1.872 1.56l-1.605.177.759 5.908c-.337.048-.39.071-.757.124-.325-1.147-.946-1.895-1.624-2.332-.599-.384-1.424-.47-2.214-.314l-.05.059a2.851 2.851 0 0 1 1.863.444c.654.413 1.181 1.481 1.375 2.124.248.822.42 1.7-.248 2.632-.476.662-1.864 1.028-2.986.237.3.481.705.876 1.25.95.809.11 1.577-.03 2.106-.574.452-.464.69-1.434.628-2.456l.714-.104.258 1.834 11.827-1.424zM15.05 6.848c-.034.075-.085.125-.007.37l.004.014.013.032.032.073c.14.287.295.558.552.696.067-.011.136-.019.207-.023.242-.01.395.028.492.08.009-.048.01-.119.005-.222-.018-.364.072-.982-.626-1.308-.264-.122-.634-.084-.757.068a.302.302 0 0 1 .058.013c.186.066.06.13.027.207m1.958 3.392c-.092-.05-.52-.03-.821.005-.574.068-1.193.267-1.328.372-.247.191-.135.523.047.66.511.382.96.638 1.432.575.29-.038.546-.497.728-.914.124-.288.124-.598-.058-.698m-5.077-2.942c.162-.154-.805-.355-1.556.156-.554.378-.571 1.187-.041 1.646.053.046.096.078.137.104a4.77 4.77 0 0 1 1.396-.412c.113-.125.243-.345.21-.745-.044-.542-.455-.456-.146-.749"],
    },
    {
      id: 'grafana',
      cat: 'dev',
      name: 'Grafana',
      fr: 'Consulte tes tableaux de bord et métriques Grafana.',
      en: 'Check your Grafana dashboards and metrics.',
      icon: ["M23.02 10.59a8.578 8.578 0 0 0-.862-3.034 8.911 8.911 0 0 0-1.789-2.445c.337-1.342-.413-2.505-.413-2.505-1.292-.08-2.113.4-2.416.62-.052-.02-.102-.044-.154-.064-.22-.089-.446-.172-.677-.247-.231-.073-.47-.14-.711-.197a9.867 9.867 0 0 0-.875-.161C14.557.753 12.94 0 12.94 0c-1.804 1.145-2.147 2.744-2.147 2.744l-.018.093c-.098.029-.2.057-.298.088-.138.042-.275.094-.413.143-.138.055-.275.107-.41.166a8.869 8.869 0 0 0-1.557.87l-.063-.029c-2.497-.955-4.716.195-4.716.195-.203 2.658.996 4.33 1.235 4.636a11.608 11.608 0 0 0-.607 2.635C1.636 12.677.953 15.014.953 15.014c1.926 2.214 4.171 2.351 4.171 2.351.003-.002.006-.002.006-.005.285.509.615.994.986 1.446.156.19.32.371.488.548-.704 2.009.099 3.68.099 3.68 2.144.08 3.553-.937 3.849-1.173a9.784 9.784 0 0 0 3.164.501h.08l.055-.003.107-.002.103-.005.003.002c1.01 1.44 2.788 1.646 2.788 1.646 1.264-1.332 1.337-2.653 1.337-2.94v-.058c0-.02-.003-.039-.003-.06.265-.187.52-.387.758-.6a7.875 7.875 0 0 0 1.415-1.7c1.43.083 2.437-.885 2.437-.885-.236-1.49-1.085-2.216-1.264-2.354l-.018-.013-.016-.013a.217.217 0 0 1-.031-.02c.008-.092.016-.18.02-.27.011-.162.016-.323.016-.48v-.253l-.005-.098-.008-.135a1.891 1.891 0 0 0-.01-.13c-.003-.042-.008-.083-.013-.125l-.016-.124-.018-.122a6.215 6.215 0 0 0-2.032-3.73 6.015 6.015 0 0 0-3.222-1.46 6.292 6.292 0 0 0-.85-.048l-.107.002h-.063l-.044.003-.104.008a4.777 4.777 0 0 0-3.335 1.695c-.332.4-.592.84-.768 1.297a4.594 4.594 0 0 0-.312 1.817l.003.091c.005.055.007.11.013.164a3.615 3.615 0 0 0 .698 1.82 3.53 3.53 0 0 0 1.827 1.282c.33.098.66.14.971.137.039 0 .078 0 .114-.002l.063-.003c.02 0 .041-.003.062-.003.034-.002.065-.007.099-.01.007 0 .018-.003.028-.003l.031-.005.06-.008a1.18 1.18 0 0 0 .112-.02c.036-.008.072-.013.109-.024a2.634 2.634 0 0 0 .914-.415c.028-.02.056-.041.085-.065a.248.248 0 0 0 .039-.35.244.244 0 0 0-.309-.06l-.078.042c-.09.044-.184.083-.283.116a2.476 2.476 0 0 1-.475.096c-.028.003-.054.006-.083.006l-.083.002c-.026 0-.054 0-.08-.002l-.102-.006h-.012l-.024.006c-.016-.003-.031-.003-.044-.006-.031-.002-.06-.007-.091-.01a2.59 2.59 0 0 1-.724-.213 2.557 2.557 0 0 1-.667-.438 2.52 2.52 0 0 1-.805-1.475 2.306 2.306 0 0 1-.029-.444l.006-.122v-.023l.002-.031c.003-.021.003-.04.005-.06a3.163 3.163 0 0 1 1.352-2.29 3.12 3.12 0 0 1 .937-.43 2.946 2.946 0 0 1 .776-.101h.06l.07.002.045.003h.026l.07.005a4.041 4.041 0 0 1 1.635.49 3.94 3.94 0 0 1 1.602 1.662 3.77 3.77 0 0 1 .397 1.414l.005.076.003.075c.002.026.002.05.002.075 0 .024.003.052 0 .07v.065l-.002.073-.008.174a6.195 6.195 0 0 1-.08.639 5.1 5.1 0 0 1-.267.927 5.31 5.31 0 0 1-.624 1.13 5.052 5.052 0 0 1-3.237 2.014 4.82 4.82 0 0 1-.649.066l-.039.003h-.287a6.607 6.607 0 0 1-1.716-.265 6.776 6.776 0 0 1-3.4-2.274 6.75 6.75 0 0 1-.746-1.15 6.616 6.616 0 0 1-.714-2.596l-.005-.083-.002-.02v-.056l-.003-.073v-.096l-.003-.104v-.07l.003-.163c.008-.22.026-.45.054-.678a8.707 8.707 0 0 1 .28-1.355c.128-.444.286-.872.473-1.277a7.04 7.04 0 0 1 1.456-2.1 5.925 5.925 0 0 1 .953-.763c.169-.111.343-.213.524-.306.089-.05.182-.091.273-.135.047-.02.093-.042.138-.062a7.177 7.177 0 0 1 .714-.267l.145-.045c.049-.015.098-.026.148-.041.098-.029.197-.052.296-.076.049-.013.1-.02.15-.033l.15-.032.151-.028.076-.013.075-.01.153-.024c.057-.01.114-.013.171-.023l.169-.021c.036-.003.073-.008.106-.01l.073-.008.036-.003.042-.002c.057-.003.114-.008.171-.01l.086-.006h.023l.037-.003.145-.007a7.999 7.999 0 0 1 1.708.125 7.917 7.917 0 0 1 2.048.68 8.253 8.253 0 0 1 1.672 1.09l.09.077.089.078c.06.052.114.107.171.159.057.052.112.106.166.16.052.055.107.107.159.164a8.671 8.671 0 0 1 1.41 1.978c.012.026.028.052.04.078l.04.078.075.156c.023.051.05.1.07.153l.065.15a8.848 8.848 0 0 1 .45 1.34.19.19 0 0 0 .201.142.186.186 0 0 0 .172-.184c.01-.246.002-.532-.024-.856z"],
    },
    {
      id: 'todoist',
      cat: 'work',
      name: 'Todoist',
      fr: 'Gère tes tâches et projets Todoist.',
      en: 'Manage your Todoist tasks and projects.',
      icon: ["M21 0H3C1.35 0 0 1.35 0 3v3.858s3.854 2.24 4.098 2.38c.31.18.694.177 1.004 0 .26-.147 8.02-4.608 8.136-4.675.279-.161.58-.107.748-.01.164.097.606.348.84.48.232.134.221.502.013.622l-9.712 5.59c-.346.2-.69.204-1.048.002C3.478 10.907.998 9.463 0 8.882v2.02l4.098 2.38c.31.18.694.177 1.004 0 .26-.147 8.02-4.609 8.136-4.676.279-.16.58-.106.748-.008.164.096.606.347.84.48.232.133.221.5.013.62-.208.121-9.288 5.346-9.712 5.59-.346.2-.69.205-1.048.002C3.478 14.951.998 13.506 0 12.926v2.02l4.098 2.38c.31.18.694.177 1.004 0 .26-.147 8.02-4.609 8.136-4.676.279-.16.58-.106.748-.009.164.097.606.348.84.48.232.133.221.502.013.622l-9.712 5.59c-.346.199-.69.204-1.048.001C3.478 18.994.998 17.55 0 16.97V21c0 1.65 1.35 3 3 3h18c1.65 0 3-1.35 3-3V3c0-1.65-1.35-3-3-3z"],
    },
    {
      id: 'monday',
      cat: 'work',
      name: 'monday.com',
      fr: 'Gère tes tableaux et tâches monday.com.',
      en: 'Manage your monday.com boards and tasks.',
      viewBox: '0 0 256 156',
      icon: [
        "M31.8458633,153.488694 C20.3244423,153.513586 9.68073708,147.337265 3.98575204,137.321731 C-1.62714067,127.367831 -1.29055839,115.129325 4.86093879,105.498969 L62.2342919,15.4033556 C68.2125882,5.54538256 79.032489,-0.333585033 90.5563073,0.0146553508 C102.071737,0.290611552 112.546041,6.74705604 117.96667,16.9106216 C123.315033,27.0238906 122.646488,39.1914174 116.240607,48.6847625 L58.9037201,138.780375 C52.9943022,147.988884 42.7873202,153.537154 31.8458633,153.488694 L31.8458633,153.488694 Z",
        "M130.25575,153.488484 C118.683837,153.488484 108.035731,147.301291 102.444261,137.358197 C96.8438154,127.431292 97.1804475,115.223704 103.319447,105.620522 L160.583402,15.7315506 C166.47539,5.73210989 177.327374,-0.284878136 188.929728,0.0146553508 C200.598885,0.269918151 211.174058,6.7973526 216.522421,17.0078646 C221.834319,27.2183766 221.056375,39.4588356 214.456008,48.9278699 L157.204209,138.816842 C151.313487,147.985468 141.153618,153.5168 130.25575,153.488484 Z",
      ],
    },
    {
      id: 'miro',
      cat: 'create',
      name: 'Miro',
      fr: 'Lis et modifie tes tableaux Miro.',
      en: 'Read and edit your Miro boards.',
      icon: ["M17.392 0H13.9L17 4.808 10.444 0H6.949l3.102 6.3L3.494 0H0l3.05 8.131L0 24h3.494L10.05 6.985 6.949 24h3.494L17 5.494 13.899 24h3.493L24 3.672 17.392 0z"],
    },
    {
      id: 'dropbox',
      cat: 'work',
      name: 'Dropbox',
      fr: 'Recherche et consulte tes fichiers Dropbox.',
      en: 'Search and browse your Dropbox files.',
      icon: ["M6 1.807L0 5.629l6 3.822 6.001-3.822L6 1.807zM18 1.807l-6 3.822 6 3.822 6-3.822-6-3.822zM0 13.274l6 3.822 6.001-3.822L6 9.452l-6 3.822zM18 9.452l-6 3.822 6 3.822 6-3.822-6-3.822zM6 18.371l6.001 3.822 6-3.822-6-3.822L6 18.371z"],
    },
    {
      id: 'gamma',
      cat: 'create',
      name: 'Gamma',
      fr: 'Crée et modifie tes présentations Gamma.',
      en: 'Create and edit your Gamma presentations.',
      icon: ["M12 2c.4 4.8 2.2 7.6 8 8-5.8.4-7.6 3.2-8 8-.4-4.8-2.2-7.6-8-8 5.8-.4 7.6-3.2 8-8zM19 15c.15 1.8.7 2.6 2.5 2.75-1.8.15-2.35.95-2.5 2.75-.15-1.8-.7-2.6-2.5-2.75 1.8-.15 2.35-.95 2.5-2.75z"],
    },
    {
      id: 'granola',
      cat: 'work',
      name: 'Granola',
      fr: 'Consulte tes notes de réunion Granola.',
      en: 'Read your Granola meeting notes.',
      icon: ["M3 10.5h2.2v3H3zM7.45 7.5h2.2v9h-2.2zM11.9 4.5h2.2v15h-2.2zM16.35 7.5h2.2v9h-2.2zM20.8 10.5H23v3h-2.2z"],
    },
    {
      id: 'zapier',
      cat: 'work',
      name: 'Zapier',
      fr: 'Pilote tes automatisations et apps Zapier.',
      en: 'Run your Zapier automations and apps.',
      icon: ["M4.157 0A4.151 4.151 0 0 0 0 4.161v15.678A4.151 4.151 0 0 0 4.157 24h15.682A4.152 4.152 0 0 0 24 19.839V4.161A4.152 4.152 0 0 0 19.839 0H4.157Zm10.61 8.761h.03a.577.577 0 0 1 .23.038.585.585 0 0 1 .201.124.63.63 0 0 1 .162.431.612.612 0 0 1-.162.435.58.58 0 0 1-.201.128.58.58 0 0 1-.23.042.529.529 0 0 1-.235-.042.585.585 0 0 1-.332-.328.559.559 0 0 1-.038-.235.613.613 0 0 1 .17-.431.59.59 0 0 1 .405-.162Zm2.853 1.572c.03.004.061.004.095.004.325-.011.646.064.937.219.238.144.431.355.552.609.128.279.189.582.185.888v.193a2 2 0 0 1 0 .219h-2.498c.003.227.075.45.204.642a.78.78 0 0 0 .646.265.714.714 0 0 0 .484-.136.642.642 0 0 0 .23-.318l.915.257a1.398 1.398 0 0 1-.28.537c-.14.159-.321.284-.521.355a2.234 2.234 0 0 1-.836.136 1.923 1.923 0 0 1-1.001-.245 1.618 1.618 0 0 1-.665-.703 2.221 2.221 0 0 1-.227-1.036 1.95 1.95 0 0 1 .48-1.398 1.9 1.9 0 0 1 1.3-.488Zm-9.607.023c.162.004.325.026.48.079.207.065.4.174.563.314.26.302.393.692.366 1.088v2.276H8.53l-.109-.711h-.065c-.064.163-.155.31-.272.439a1.122 1.122 0 0 1-.374.264 1.023 1.023 0 0 1-.453.083 1.334 1.334 0 0 1-.866-.264.965.965 0 0 1-.329-.801.993.993 0 0 1 .076-.431 1.02 1.02 0 0 1 .242-.363 1.478 1.478 0 0 1 1.043-.303h.952v-.181a.696.696 0 0 0-.136-.454.553.553 0 0 0-.438-.154.695.695 0 0 0-.378.086.48.48 0 0 0-.193.254l-.99-.144a1.26 1.26 0 0 1 .257-.563c.14-.174.321-.302.533-.378.261-.091.54-.136.82-.129.053-.003.106-.007.163-.007Zm4.384.007c.174 0 .347.038.506.114.182.083.34.211.458.374.257.423.377.911.351 1.406a2.53 2.53 0 0 1-.355 1.448 1.148 1.148 0 0 1-1.009.517c-.204 0-.401-.045-.582-.136a1.052 1.052 0 0 1-.48-.457 1.298 1.298 0 0 1-.114-.234h-.045l.004 1.784h-1.059v-4.713h.904l.117.805h.057c.068-.208.177-.401.328-.56a1.129 1.129 0 0 1 .843-.344h.076v-.004Zm7.559.084h.903l.113.805h.053a1.37 1.37 0 0 1 .235-.484.813.813 0 0 1 .313-.242.82.82 0 0 1 .39-.076h.234v1.051h-.401a.662.662 0 0 0-.313.008.623.623 0 0 0-.272.155.663.663 0 0 0-.174.26.683.683 0 0 0-.027.314v1.875h-1.054v-3.666Zm-17.515.003h3.262v.896L3.73 13.104l.034.113h1.973l.042.9H2.4v-.9l1.931-1.754-.045-.117H2.441v-.896Zm11.815 0h1.055v3.659h-1.055V10.45Zm3.443.684.019.016a.69.69 0 0 0-.351.045.756.756 0 0 0-.287.204c-.11.155-.174.336-.189.522h1.545c-.034-.526-.257-.787-.74-.787h.003Zm-5.718.163c-.026 0-.057 0-.083.004a.78.78 0 0 0-.31.053.746.746 0 0 0-.257.189 1.016 1.016 0 0 0-.204.695v.064c-.015.257.057.507.204.711a.634.634 0 0 0 .253.196.638.638 0 0 0 .314.061.644.644 0 0 0 .578-.265c.14-.223.204-.48.189-.74a1.216 1.216 0 0 0-.181-.711.677.677 0 0 0-.503-.257Zm-4.509 1.266a.464.464 0 0 0-.268.102.373.373 0 0 0-.114.276c0 .053.008.106.027.155a.375.375 0 0 0 .087.132.576.576 0 0 0 .397.11v.004a.863.863 0 0 0 .563-.182.573.573 0 0 0 .211-.457v-.14h-.903Z"],
    },
    {
      id: 'intercom',
      cat: 'work',
      name: 'Intercom',
      fr: 'Gère tes conversations et contacts Intercom.',
      en: 'Manage your Intercom conversations and contacts.',
      icon: ["M21 0H3C1.343 0 0 1.343 0 3v18c0 1.658 1.343 3 3 3h18c1.658 0 3-1.342 3-3V3c0-1.657-1.342-3-3-3zm-5.801 4.399c0-.44.36-.8.802-.8.44 0 .8.36.8.8v10.688c0 .442-.36.801-.8.801-.443 0-.802-.359-.802-.801V4.399zM11.2 3.994c0-.44.357-.799.8-.799s.8.359.8.799v11.602c0 .44-.357.8-.8.8s-.8-.36-.8-.8V3.994zm-4 .405c0-.44.359-.8.799-.8.443 0 .802.36.802.8v10.688c0 .442-.36.801-.802.801-.44 0-.799-.359-.799-.801V4.399zM3.199 6c0-.442.36-.8.802-.8.44 0 .799.358.799.8v7.195c0 .441-.359.8-.799.8-.443 0-.802-.36-.802-.8V6zM20.52 18.202c-.123.105-3.086 2.593-8.52 2.593-5.433 0-8.397-2.486-8.521-2.593-.335-.288-.375-.792-.086-1.128.285-.334.79-.375 1.125-.09.047.041 2.693 2.211 7.481 2.211 4.848 0 7.456-2.186 7.479-2.207.334-.289.839-.25 1.128.086.289.336.25.84-.086 1.128zm.281-5.007c0 .441-.36.8-.801.8-.441 0-.801-.36-.801-.8V6c0-.442.361-.8.801-.8.441 0 .801.357.801.8v7.195z"],
    },
    {
      id: 'posthog',
      cat: 'dev',
      name: 'PostHog',
      fr: 'Consulte tes analyses et événements PostHog.',
      en: 'Check your PostHog analytics and events.',
      icon: ["M9.854 14.5 5 9.647.854 5.5A.5.5 0 0 0 0 5.854V8.44a.5.5 0 0 0 .146.353L5 13.647l.147.146L9.854 18.5l.146.147v-.049c.065.03.134.049.207.049h2.586a.5.5 0 0 0 .353-.854L9.854 14.5zm0-5-4-4a.487.487 0 0 0-.409-.144.515.515 0 0 0-.356.21.493.493 0 0 0-.089.288V8.44a.5.5 0 0 0 .147.353l9 9a.5.5 0 0 0 .853-.354v-2.585a.5.5 0 0 0-.146-.354l-5-5zm1-4a.5.5 0 0 0-.854.354V8.44a.5.5 0 0 0 .147.353l4 4a.5.5 0 0 0 .853-.354V9.854a.5.5 0 0 0-.146-.354l-4-4zm12.647 11.515a3.863 3.863 0 0 1-2.232-1.1l-4.708-4.707a.5.5 0 0 0-.854.354v6.585a.5.5 0 0 0 .5.5H23.5a.5.5 0 0 0 .5-.5v-.6c0-.276-.225-.497-.499-.532zm-5.394.032a.8.8 0 1 1 0-1.6.8.8 0 0 1 0 1.6zM.854 15.5a.5.5 0 0 0-.854.354v2.293a.5.5 0 0 0 .5.5h2.293c.222 0 .39-.135.462-.309a.493.493 0 0 0-.109-.545L.854 15.501zM5 14.647.854 10.5a.5.5 0 0 0-.854.353v2.586a.5.5 0 0 0 .146.353L4.854 18.5l.146.147h2.793a.5.5 0 0 0 .353-.854L5 14.647z"],
    },
    {
      id: 'resend',
      cat: 'dev',
      name: 'Resend',
      fr: 'Envoie et gère tes e-mails Resend.',
      en: 'Send and manage your Resend emails.',
      icon: ["M14.679 0c4.648 0 7.413 2.765 7.413 6.434s-2.765 6.434-7.413 6.434H12.33L24 24h-8.245l-8.88-8.44c-.636-.588-.93-1.273-.93-1.86 0-.831.587-1.565 1.713-1.883l4.574-1.224c1.737-.465 2.936-1.81 2.936-3.572 0-2.153-1.761-3.4-3.939-3.4H0V0z"],
    },
    {
      id: 'paypal',
      cat: 'finance',
      name: 'PayPal',
      fr: 'Consulte tes paiements et factures PayPal.',
      en: 'Check your PayPal payments and invoices.',
      icon: ["M15.607 4.653H8.941L6.645 19.251H1.82L4.862 0h7.995c3.754 0 6.375 2.294 6.473 5.513-.648-.478-2.105-.86-3.722-.86m6.57 5.546c0 3.41-3.01 6.853-6.958 6.853h-2.493L11.595 24H6.74l1.845-11.538h3.592c4.208 0 7.346-3.634 7.153-6.949a5.24 5.24 0 0 1 2.848 4.686M9.653 5.546h6.408c.907 0 1.942.222 2.363.541-.195 2.741-2.655 5.483-6.441 5.483H8.714Z"],
    },
    {
      id: 'webflow',
      cat: 'create',
      name: 'Webflow',
      fr: 'Gère tes sites et collections Webflow.',
      en: 'Manage your Webflow sites and collections.',
      icon: ["m24 4.515-7.658 14.97H9.149l3.205-6.204h-.144C9.566 16.713 5.621 18.973 0 19.485v-6.118s3.596-.213 5.71-2.435H0V4.515h6.417v5.278l.144-.001 2.622-5.277h4.854v5.244h.144l2.72-5.244H24Z"],
    },
    {
      id: 'exa',
      cat: 'finance',
      name: 'Exa',
      fr: 'Cherche sur le web avec la recherche IA Exa.',
      en: 'Search the web with Exa AI search.',
      viewBox: '0 0 256 311',
      icon: ["M256,22.390191 C256,23.0313157 255.776276,23.6528104 255.369725,24.1496453 L148.041309,155.163179 L255.369725,286.173826 C255.776276,286.669386 256,287.292444 256,287.932342 L256,307.543043 C256,309.080241 254.749072,310.326358 253.204657,310.326358 L2.79474144,310.326358 C1.2512455,310.326358 0,309.080241 0,307.543043 L0,2.78319441 C0,1.24607339 1.25124309,0 2.79471739,0 L253.204657,0 C254.749072,0 256,1.2460782 256,2.78319441 L256,22.390191 Z M45.7945479,279.97211 L210.954806,279.97211 L128.37167,179.17017 L45.7945479,279.97211 Z M30.4791001,250.647472 L96.5682701,169.978255 L30.4791001,169.978255 L30.4791001,250.647472 Z M30.4791001,139.62497 L95.9760038,139.62497 L30.4791001,59.6750369 L30.4791001,139.62497 Z M128.37167,131.153301 L210.954806,30.3532857 L45.7945479,30.3532857 L128.37167,131.153301 Z"],
    },
    {
      id: 'tavily',
      cat: 'finance',
      name: 'Tavily',
      fr: 'Cherche sur le web avec la recherche IA Tavily.',
      en: 'Search the web with Tavily AI search.',
      viewBox: '0 0 256 256',
      icon: ["M180.642927,0 C207.02627,0 220.217942,0 230.276475,5.10155322 C239.097878,9.62713106 246.354703,16.7857459 250.887876,25.6724276 C256,35.7108022 256,48.8762219 256,75.2068267 L256,180.282195 C256,206.6128 256,219.77822 250.887876,229.816594 C246.354703,238.622059 239.179915,245.862477 230.276475,250.388617 C220.217942,255.489022 207.02627,255.489022 180.642927,255.489022 L75.3573074,255.489022 C48.973964,255.489022 35.7822923,255.489022 25.7237598,250.388617 C16.9017708,245.862477 9.64637477,238.704096 5.11174935,229.816594 C-2.13162821e-14,219.77822 -2.13162821e-14,206.6128 -2.13162821e-14,180.282195 L-2.13162821e-14,75.2068267 C-2.13162821e-14,48.8762219 -2.13162821e-14,35.7108022 5.11174935,25.6724276 C9.64637477,16.8680415 16.8193345,9.62713106 25.7237598,5.10155322 C35.7822923,0 48.973964,0 75.3573074,0 L180.642927,0 Z M108.831057,141.197766 C107.429383,141.197766 106.110216,141.444582 104.791049,142.020722 C103.471882,142.514355 102.317728,143.337076 101.328352,144.324577 L81.2110531,164.483832 L75.8518779,159.135439 C71.8943764,155.185907 65.216034,157.160673 63.9793734,162.591338 L56.31189,196.492153 C56.0643703,197.643963 56.0643703,198.87828 56.3941621,200.030325 C56.7239539,201.182135 57.3012654,202.251907 58.2081342,203.074629 C59.0324965,203.897585 60.1043784,204.555762 61.2587669,204.88485 C62.4129209,205.213939 63.6495816,205.213939 64.80397,204.967123 L98.6075116,197.314875 C104.048959,196.080558 105.945203,189.333304 102.070208,185.383772 L96.7112674,180.035379 L116.828332,159.876123 C118.807083,157.901357 119.878965,155.185907 119.878965,152.388419 C119.878965,149.590698 118.807083,146.875248 116.828332,144.900482 L116.581047,144.653665 L116.333762,144.406849 C115.344386,143.419348 114.189998,142.678899 112.870831,142.102994 C111.551664,141.609127 110.232496,141.280038 108.831057,141.280038 L108.831057,141.197766 Z M181.549796,128.526214 C176.850439,125.563947 170.749173,128.937574 170.749173,134.532784 L170.749173,142.102994 L127.546683,142.102994 C128.948122,144.900482 129.772719,148.027292 129.772719,151.318647 C129.772719,156.173407 128.041253,160.5343 125.23814,163.990199 L170.666667,163.990199 L170.666667,171.560175 C170.666667,177.155619 176.767932,180.529012 181.549796,177.56698 L210.901265,159.053167 C213.127301,157.654306 214.199183,155.350451 214.199183,153.046597 C214.199183,150.742742 213.127301,148.438653 210.901265,147.039792 L181.549796,128.526214 Z M109.902705,47.4773609 C108.748551,47.4773609 107.51189,47.8064495 106.522515,48.3823546 C105.450633,48.958494 104.626036,49.7812156 103.966452,50.8509879 L85.4158399,80.2261312 C82.4477137,84.9161127 85.8281382,91.0874618 91.3520921,91.0874618 L98.9373034,91.0874618 L98.9373034,134.697328 C102.070208,132.64029 105.862931,131.406208 109.902705,131.406208 C113.942713,131.406208 117.735436,132.64029 120.86834,134.697328 L120.86834,91.0874618 L128.453552,91.0874618 C134.060012,91.0874618 137.440437,84.9161127 134.389804,80.2261312 L115.838957,50.8509879 C114.437518,48.6294054 112.128975,47.559633 109.902705,47.559633 L109.902705,47.4773609 Z"],
    },
    {
      id: 'notion',
      cat: 'work',
      name: 'Notion',
      fr: 'Recherche et consulte le contenu de ton workspace.',
      en: 'Search and read your workspace content.',
      icon: ["M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047-.28-.046-.326L17.86 1.968c-.42-.326-.981-.7-2.055-.607L3.01 2.295c-.466.046-.56.28-.374.466zm.793 3.08v13.904c0 .747.373 1.027 1.214.98l14.523-.84c.841-.046.935-.56.935-1.167V6.354c0-.606-.233-.933-.748-.887l-15.177.887c-.56.047-.747.327-.747.933zm14.337.745c.093.42 0 .84-.42.888l-.7.14v10.264c-.608.327-1.168.514-1.635.514-.748 0-.935-.234-1.495-.933l-4.577-7.186v6.952L12.21 19s0 .84-1.168.84l-3.222.186c-.093-.186 0-.653.327-.746l.84-.233V9.854L7.822 9.76c-.094-.42.14-1.026.793-1.073l3.456-.233 4.764 7.279v-6.44l-1.215-.139c-.093-.514.28-.887.747-.933zM1.936 1.035l13.31-.98c1.634-.14 2.055-.047 3.082.7l4.249 2.986c.7.513.934.653.934 1.213v16.378c0 1.026-.373 1.634-1.68 1.726l-15.458.934c-.98.047-1.448-.093-1.962-.747l-3.129-4.06c-.56-.747-.793-1.306-.793-1.96V2.667c0-.839.374-1.54 1.447-1.632z"],
      existing: true, // ligne déjà présente dans la section Apps de l'application
    },
    {
      id: 'elevenlabs',
      cat: 'create',
      name: 'ElevenLabs',
      fr: 'Génère voix et audio et gère tes agents ElevenLabs.',
      en: 'Generate speech and audio and manage your ElevenLabs agents.',
      icon: ["M4.6035 0v24h4.9317V0zm9.8613 0v24h4.9317V0z"],
    },
  ];

  const oa = {
    apps: null, // [{ id, name, connected }] — null tant que l'état n'est pas chargé
    loading: false,
    busy: {}, // id -> true pendant la connexion ou la déconnexion
    rows: new Map(), // id -> { row, top, actions } lignes injectées par FS Plus
    query: '', // recherche dans la grille Apps
    filter: 'all', // all | on | work | dev | create | finance
  };

  const OA_BADGE =
    'bg-muted text-muted-foreground ring-border rounded-full px-2 py-0.5 text-[10px] leading-none font-medium uppercase ring-1';
  const OA_STATE = 'inline-flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400';

  function oaApp(id) {
    return OA_APPS.find((app) => app.id === id) || null;
  }

  function oaConnected(id) {
    return Boolean(oa.apps && oa.apps.some((item) => item.id === id && item.connected));
  }

  // Section Apps du panneau : le libellé <p> vaut « Apps », le conteneur des lignes suit.
  function oaSection() {
    for (const section of document.querySelectorAll('[role="dialog"] section')) {
      if (section.hasAttribute('data-fsw-mcp-local')) continue;
      const label = section.querySelector('p');
      if (!label || (label.textContent || '').trim().toLowerCase() !== 'apps') continue;
      const list = section.children[1];
      if (list && list.children.length) return { section, list };
    }
    return null;
  }

  // Ligne déjà dessinée par l'application (Notion) : repérée par son titre, comme GitHub.
  function oaRowExisting(app) {
    for (const section of document.querySelectorAll('[role="dialog"] section')) {
      if (section.hasAttribute('data-fsw-mcp-local')) continue;
      const label = section.querySelector('p');
      if (!label || (label.textContent || '').trim().toLowerCase() !== 'apps') continue;
      for (const title of section.querySelectorAll('p')) {
        if ((title.textContent || '').trim() !== app.name) continue;
        let flex = title.parentElement;
        while (flex && flex !== section && !flex.querySelector(':scope > button')) flex = flex.parentElement;
        if (flex && flex !== section) return { title, flex };
      }
    }
    return null;
  }

  // Catégories de la grille Apps : clé, libellé français, libellé anglais.
  const OA_FILTERS = [
    ['all', 'Toutes', 'All'],
    ['on', 'Connectées', 'Connected'],
    ['work', 'Travail', 'Work'],
    ['dev', 'Développement', 'Development'],
    ['create', 'Création', 'Creation'],
    ['finance', 'Finance & web', 'Finance & web'],
  ];

  // Minuscules sans accents, pour la recherche (skFold est déclaré plus bas).
  const oaFold = (value) =>
    String(value || '')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();

  function oaCatLabel(cat) {
    const found = OA_FILTERS.find((item) => item[0] === cat);
    return found ? t(found[1], found[2]) : '';
  }

  // Ce que la grille sait d'une ligne Apps : ligne FS Plus (data-fsw-oa-row) ou ligne officielle.
  function oaMeta(row) {
    const id = row.getAttribute('data-fsw-oa-row');
    if (id) {
      const app = oaApp(id);
      if (!app) return null;
      return {
        id,
        name: app.name,
        desc: t(app.fr, app.en),
        cat: app.cat || 'work',
        connected: oaConnected(id),
        off: false,
      };
    }
    const title = (row.querySelector('p')?.textContent || '').trim();
    if (title === 'GitHub') {
      return {
        id: 'github',
        name: 'GitHub',
        desc: t('Accède aux dépôts, tickets et pull requests GitHub.', 'Access GitHub repositories, issues and pull requests.'),
        cat: 'dev',
        connected: Boolean(gh.status?.connected),
        off: false,
      };
    }
    if (title === 'Notion') {
      const app = oaApp('notion');
      return {
        id: 'notion',
        name: 'Notion',
        desc: app ? t(app.fr, app.en) : '',
        cat: app?.cat || 'work',
        connected: oaConnected('notion'),
        off: false,
      };
    }
    // Lignes officielles « Prochainement » : Microsoft 365 et l'ancienne ligne Atlassian en double.
    return {
      id: '',
      name: title,
      desc: '',
      cat: '',
      connected: false,
      off: title === 'Microsoft 365' || title === 'Atlassian',
    };
  }

  // Barre de la section Apps : recherche, compteur et filtres par catégorie.
  function oaBuildBar() {
    const bar = U.el('div', 'fsw-mcp-bar');
    bar.setAttribute('data-fsw-mcp-bar', '');
    const top = U.el('div', 'fsw-mcp-bar-row');
    const search = U.el('label', 'fsw-mcp-search');
    search.append(U.icon('search', 'fsw-mcp-search-icon'));
    const input = U.el('input', 'fsw-mcp-search-input');
    input.type = 'search';
    input.placeholder = t('Rechercher une app…', 'Search for an app…');
    input.setAttribute('aria-label', t('Rechercher une app', 'Search for an app'));
    input.value = oa.query;
    input.addEventListener('input', () => {
      oa.query = input.value;
      oaApplyFilter();
    });
    search.append(input);
    const meta = U.el('div', 'fsw-mcp-meta');
    meta.append(U.el('span', `${OA_BADGE} fsw-mcp-fslegend`, 'FS PLUS'));
    const count = U.el('span', 'fsw-mcp-count');
    count.setAttribute('data-fsw-mcp-count', '');
    meta.append(count);
    top.append(search, meta);
    const chips = U.el('div', 'fsw-mcp-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', t('Filtrer les apps', 'Filter apps'));
    for (const [id, fr, en] of OA_FILTERS) {
      const chip = U.el('button', 'fsw-mcp-chip', t(fr, en));
      chip.type = 'button';
      chip.setAttribute('data-fsw-mcp-chip', id);
      chip.setAttribute('aria-pressed', oa.filter === id ? 'true' : 'false');
      chip.classList.toggle('is-active', oa.filter === id);
      chip.addEventListener('click', () => {
        if (oa.filter === id) return;
        oa.filter = id;
        oaApplyFilter();
      });
      chips.append(chip);
    }
    bar.append(top, chips);
    return bar;
  }

  // Applique la recherche, le filtre et le tri (apps connectées en premier) à la grille Apps.
  function oaApplyFilter() {
    const section = oaSection();
    if (!section) return;
    const bar = section.section.querySelector(':scope > [data-fsw-mcp-bar]');
    if (!bar) return;
    for (const chip of bar.querySelectorAll('[data-fsw-mcp-chip]')) {
      const on = chip.getAttribute('data-fsw-mcp-chip') === oa.filter;
      chip.classList.toggle('is-active', on);
      const pressed = on ? 'true' : 'false';
      if (chip.getAttribute('aria-pressed') !== pressed) chip.setAttribute('aria-pressed', pressed);
    }
    const list = section.list;
    const rows = [...list.children].filter((node) => node.nodeType === 1);
    const q = oaFold(oa.query.trim());
    let shown = 0;
    let connected = 0;
    rows.forEach((row, index) => {
      if (!row.hasAttribute('data-fsw-mcp-card')) row.setAttribute('data-fsw-mcp-card', '');
      const meta = oaMeta(row);
      if (!meta || meta.off) {
        if (!row.hasAttribute('data-fsw-mcp-off')) row.setAttribute('data-fsw-mcp-off', '');
        if (row.style.order) row.style.order = '';
        return;
      }
      if (row.hasAttribute('data-fsw-mcp-off')) row.removeAttribute('data-fsw-mcp-off');
      if (row.getAttribute('data-fsw-mcp-cat') !== meta.cat) row.setAttribute('data-fsw-mcp-cat', meta.cat);
      const hay = oaFold([meta.name, meta.desc, oaCatLabel(meta.cat), meta.id].join(' '));
      const okQuery = !q || hay.includes(q);
      const okFilter =
        oa.filter === 'all' ? true : oa.filter === 'on' ? meta.connected : meta.cat === oa.filter;
      const visible = okQuery && okFilter;
      if (visible) {
        if (row.hasAttribute('data-fsw-mcp-out')) row.removeAttribute('data-fsw-mcp-out');
        shown++;
      } else if (!row.hasAttribute('data-fsw-mcp-out')) {
        row.setAttribute('data-fsw-mcp-out', '');
      }
      if (meta.connected) connected++;
      const order = meta.connected ? String(index) : String(1000 + index);
      if (row.style.order !== order) row.style.order = order;
    });
    const count = bar.querySelector('[data-fsw-mcp-count]');
    if (count) {
      let text;
      if (!q && oa.filter === 'all') {
        const c = t(`${connected} connectée${connected > 1 ? 's' : ''}`, `${connected} connected`);
        text = `${shown} app${shown > 1 ? 's' : ''} · ${c}`;
      } else {
        text = `${shown} app${shown > 1 ? 's' : ''}`;
      }
      if (count.textContent !== text) count.textContent = text;
    }
    const empty = section.section.querySelector(':scope > [data-fsw-mcp-empty]');
    if (empty) {
      const hide = shown > 0;
      if (empty.hidden !== hide) empty.hidden = hide;
    }
  }

  function oaSvg(app) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('width', '24');
    svg.setAttribute('height', '24');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('viewBox', app.viewBox || '0 0 24 24');
    svg.setAttribute('class', 'size-4');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of app.icon) {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', d);
      svg.append(path);
    }
    return svg;
  }

  function oaBuildRow(app) {
    const row = U.el('div', 'px-3 py-3');
    row.setAttribute('data-fsw-oa-row', app.id);
    const flex = U.el('div', 'flex items-center gap-3');
    const iconBox = U.el(
      'span',
      'bg-background text-muted-foreground ring-border flex size-8 shrink-0 items-center justify-center rounded-md shadow-sm ring-1'
    );
    iconBox.append(oaSvg(app));
    const info = U.el('div', 'min-w-0 flex-1');
    const top = U.el('div', 'flex flex-wrap items-center gap-2');
    const own = U.el('span', OA_BADGE, 'FS PLUS');
    own.setAttribute('data-fsw-mcp-fsbadge', '');
    top.append(U.el('p', 'text-sm font-medium', app.name), own);
    info.append(top, U.el('p', 'text-muted-foreground mt-1 text-xs leading-5', t(app.fr, app.en)));
    const actions = U.el('div', 'fsw-gh-actions');
    actions.setAttribute('data-fsw-oa-actions', '');
    flex.append(iconBox, info, actions);
    row.append(flex);
    return { row, top, actions };
  }

  // État « Connecté » (coche verte) dans la ligne de titre.
  function oaPaintState(line, app, attr) {
    let state = line.querySelector('[' + attr + ']');
    if (oaConnected(app.id)) {
      if (!state) {
        state = U.el('span', OA_STATE);
        state.setAttribute(attr, '');
        state.append(U.icon('check', 'size-3'), U.el('span', '', t('Connecté', 'Connected')));
        line.append(state);
      }
    } else if (state) {
      state.remove();
    }
  }

  // Boutons Connecter / Connexion… / Déconnecter du bloc d'actions.
  function oaFillActions(app, box) {
    box.setAttribute('data-fsw-oa-actions', '');
    const connected = oaConnected(app.id);
    const busy = Boolean(oa.busy[app.id]);
    const mode = oa.apps === null ? 'loading' : connected ? 'on' : 'off';
    const key = mode + '|' + (busy ? '1' : '0');
    if (box.dataset.key === key) return;
    box.dataset.key = key;
    box.textContent = '';
    const make = (label, handler) => {
      const button = U.el('button', 'fsw-gh-btn', label);
      button.type = 'button';
      button.addEventListener('click', handler);
      return button;
    };
    if (connected) {
      const off = make(t('Déconnecter', 'Disconnect'), () => oaDisconnect(app.id));
      off.disabled = busy;
      box.append(off);
    } else {
      const on = make(
        busy ? t('Connexion…', 'Connecting…') : t('Connecter', 'Connect'),
        () => oaConnect(app.id)
      );
      on.disabled = busy || mode === 'loading';
      box.append(on);
    }
  }

  function oaPaintRow(app, refs) {
    oaPaintState(refs.top, app, 'data-fsw-oa-state');
    oaFillActions(app, refs.actions);
  }

  // Ligne Notion de l'application : badge et bouton officiels masqués, remplacés par FS Plus.
  function oaPaintExisting(app) {
    const found = oaRowExisting(app);
    if (!found) return;
    const { title, flex } = found;
    const line = title.parentElement;
    if (line) {
      for (const span of line.querySelectorAll(':scope > span')) {
        if (!span.hasAttribute('data-fsw-oa-badge') && !span.hasAttribute('data-fsw-oa-state')) {
          span.setAttribute('data-fsw-gh-hide', '');
        }
      }
      if (!line.querySelector('[data-fsw-oa-badge]')) {
        const badge = U.el('span', OA_BADGE, 'FS PLUS');
        badge.setAttribute('data-fsw-oa-badge', '');
        line.append(badge);
      }
      oaPaintState(line, app, 'data-fsw-oa-state');
    }
    for (const button of flex.querySelectorAll(':scope > button')) button.setAttribute('data-fsw-gh-hide', '');
    let box = flex.querySelector(':scope > [data-fsw-oa-actions]');
    if (!box) {
      box = U.el('div', 'fsw-gh-actions');
      box.setAttribute('data-fsw-oa-actions', '');
      flex.append(box);
    }
    oaFillActions(app, box);
  }

  function oaPaint() {
    for (const app of OA_APPS) {
      if (app.existing) {
        oaPaintExisting(app);
        continue;
      }
      const refs = oa.rows.get(app.id);
      if (refs && !refs.row.isConnected) refs.row.remove();
      if (refs) oaPaintRow(app, refs);
    }
    if (oaSection()) oaApplyFilter();
  }

  function oaSetStatus(value) {
    if (value && Array.isArray(value.apps)) {
      oa.apps = value.apps
        .filter((item) => item && typeof item.id === 'string')
        .map((item) => ({ id: item.id, name: String(item.name || ''), connected: Boolean(item.connected) }));
    } else if (!oa.apps) {
      oa.apps = OA_APPS.map((app) => ({ id: app.id, name: app.name, connected: false }));
    }
    oaPaint();
  }

  function oaReload() {
    if (oa.loading || !hasBridge()) return;
    oa.loading = true;
    native('status', {}, 'oauth')
      .then((value) => oaSetStatus(value))
      .catch(() => oaSetStatus(null))
      .finally(() => {
        oa.loading = false;
      });
  }

  // Lignes propres à FS Plus ajoutées à la fin de la liste Apps (Canva, Linear, ClickUp,
  // Airtable, Supabase, Figma, Sentry, Stripe, Atlassian, GitLab, Cloudflare, ...). Notion est
  // repris sur la ligne existante.
  function oaPlace() {
    const section = oaSection();
    if (!section) {
      for (const refs of oa.rows.values()) {
        if (refs.row.isConnected) refs.row.remove();
      }
      oa.rows.clear();
      if (oa.query || oa.filter !== 'all') {
        oa.query = '';
        oa.filter = 'all';
      }
      return;
    }
    if (!section.section.hasAttribute('data-fsw-mcp-apps')) section.section.setAttribute('data-fsw-mcp-apps', '');
    if (!section.list.hasAttribute('data-fsw-mcp-apps-list')) section.list.setAttribute('data-fsw-mcp-apps-list', '');
    for (const app of OA_APPS) {
      if (app.existing) continue;
      let refs = oa.rows.get(app.id);
      if (!refs || !refs.row.isConnected) {
        refs = oaBuildRow(app);
        oa.rows.set(app.id, refs);
      }
      if (refs.row.parentElement !== section.list) section.list.append(refs.row);
      oaPaintRow(app, refs);
    }
    for (const app of OA_APPS) {
      if (app.existing) oaPaintExisting(app);
    }
    if (!section.section.querySelector(':scope > [data-fsw-mcp-bar]')) {
      section.section.append(oaBuildBar());
    }
    if (!section.section.querySelector(':scope > [data-fsw-mcp-empty]')) {
      const empty = U.el('div', 'fsw-mcp-empty', t('Aucune app ne correspond.', 'No app matches.'));
      empty.setAttribute('data-fsw-mcp-empty', '');
      empty.hidden = true;
      section.section.append(empty);
    }
    oaApplyFilter();
    if (oa.apps === null && !oa.loading) oaReload();
  }

  function oaError(name, text) {
    const raw = String(text || '').trim();
    const low = raw.toLowerCase();
    if (low.includes('oauth timeout')) {
      return t(
        name + " n'a pas reçu d'autorisation à temps. Réessaie et autorise " + name + ' dans le navigateur.',
        name + ' did not get authorization in time. Try again and authorize ' + name + ' in the browser.'
      );
    }
    if (low.includes('oauth denied')) return t('Autorisation refusée.', 'Authorization denied.');
    if (low.includes('oauth browser')) {
      return t("Impossible d'ouvrir le navigateur. Ouvre-le puis réessaie.", 'Could not open the browser. Open it and try again.');
    }
    if (low.includes('oauth discover') || low.includes('oauth register')) {
      return t(
        name + " n'accepte pas la connexion automatique pour le moment.",
        name + ' does not accept automatic sign-in right now.'
      );
    }
    if (low.includes('oauth network')) {
      return t(
        'Impossible de joindre ' + name + '. Vérifie ta connexion Internet.',
        'Cannot reach ' + name + '. Check your Internet connection.'
      );
    }
    if (low.includes('oauth refresh')) {
      return t(
        'La connexion à ' + name + ' a expiré. Reconnecte-le.',
        'The ' + name + ' connection expired. Reconnect it.'
      );
    }
    if (low.includes('fs plus folder')) return t('Dossier FS Plus introuvable.', 'FS Plus folder not found.');
    if (low.includes('internal error')) return t('Erreur interne de FS Plus.', 'Internal FS Plus error.');
    if (low.includes('mcp.json')) {
      return t('Le fichier mcp.json est illisible. Corrige-le puis réessaie.', 'The mcp.json file is not valid. Fix it and try again.');
    }
    return raw || t('Erreur FS Plus.', 'FS Plus error.');
  }

  function oaDisconnect(id) {
    const app = oaApp(id);
    if (!app || oa.busy[id] || !hasBridge()) return;
    oa.busy[id] = true;
    oaPaint();
    native('disconnect', { app: id }, 'oauth')
      .then((value) => {
        delete oa.busy[id];
        oaSetStatus(value);
        mcpCfgLoad();
        toast(t(app.name + ' déconnecté.', app.name + ' disconnected.'), 'ok');
      })
      .catch((e) => {
        delete oa.busy[id];
        oaPaint();
        toast(oaError(app.name, e?.message || ''), 'error');
      });
  }

  // Connexion OAuth : le natif découvre le serveur MCP de l'app, inscrit FS Plus, ouvre le
  // navigateur pour autoriser l'app (PKCE) puis enregistre le jeton et le serveur dans mcp.json.
  function oaConnect(id) {
    const app = oaApp(id);
    if (!app || oa.busy[id] || !hasBridge()) return;
    oa.busy[id] = true;
    oaPaint();
    native('connect', { app: id }, 'oauth', null, 300000)
      .then((value) => {
        delete oa.busy[id];
        oaSetStatus(value);
        mcpCfgLoad();
        toast(t(app.name + ' connecté.', app.name + ' connected.'), 'ok');
      })
      .catch((e) => {
        delete oa.busy[id];
        oaPaint();
        oaReload();
        toast(oaError(app.name, e?.message || ''), 'error');
      });
  }

  // --- Skills : marketplace FS Plus dans la page Skills de l'application ----------------------
  // La page Skills de l'application liste les skills du compte FranceStudent (API /skills). FS
  // Plus ajoute, juste sous les onglets, un marketplace de skills prêts à l'emploi (catalogue
  // `loader/src/work/skills.js`). « Ajouter » crée le skill dans le compte avec la session de
  // l'application : SKILL.md (en-tête name/description puis la méthode) envoyé en multipart sur
  // POST /skills, comme l'import de l'application. Le skill arrive dans « Mes skills » (la liste
  // de l'application, gérée par SWR, est rafraîchie par l'événement focus) et l'IA l'utilise dans
  // le chat (mention $Nom-du-skill).

  const SK_API = 'https://api.francestudent.org';
  const SK_ICONS = {
    Révisions: 'files',
    Rédaction: 'file',
    Méthode: 'info',
    Langues: 'chat',
    Sciences: 'play',
    Organisation: 'actions',
  };
  // Marketplaces personnalisés enregistrés (dépôts GitHub au format marketplace Claude Code).
  // Forme : { id: 'custom:<repo minuscule>[@<ref>]', repo, ref, label }.
  function skCustoms() {
    const raw = store.get('markets', []);
    const list = [];
    const seen = new Set();
    for (const entry of Array.isArray(raw) ? raw : []) {
      if (!entry || typeof entry !== 'object' || typeof entry.repo !== 'string') continue;
      const repo = entry.repo.trim();
      if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) continue;
      const ref = typeof entry.ref === 'string' && entry.ref.trim() ? entry.ref.trim() : null;
      const id = `custom:${repo.toLowerCase()}${ref ? `@${ref}` : ''}`;
      if (entry.id !== id || seen.has(id)) continue;
      seen.add(id);
      list.push({ id, repo, ref, label: typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim() : repo });
    }
    return list;
  }

  // Marketplaces Anthropic fournis par le moteur (loader/src/work/market.js).
  function skPresets() {
    const raw = Array.isArray(window.fsWorkMarket?.PRESETS) ? window.fsWorkMarket.PRESETS : [];
    const list = [];
    for (const p of raw) {
      if (!p || typeof p.id !== 'string' || typeof p.repo !== 'string') continue;
      if (p.id === 'fsplus' || list.some((x) => x.id === p.id)) continue;
      list.push({ id: p.id, label: String(p.label || p.repo), repo: p.repo, ref: p.ref || null, note: String(p.note || '') });
    }
    return list;
  }

  const sk = {
    catalog: Array.isArray(window.fsWorkSkills?.catalog) ? window.fsWorkSkills.catalog : [],
    node: null,
    parts: null,
    installed: null, // Set des skills déjà présents dans Mes skills (null tant que la liste n'est pas lue)
    loading: false,
    loaded: false,
    error: '',
    busy: {}, // identifiant (ou « market:id » pour un marketplace externe) -> true pendant l'ajout
    filter: '*',
    open: store.get('market', true) !== false,
    market: store.get('marketplace', 'fsplus'), // marketplace sélectionné
    customs: skCustoms(), // marketplaces ajoutés par la personne
    ext: {}, // id -> { loading, loaded, error, progress, data }
    extPlugin: '*', // filtre par plugin du marketplace externe
    extQuery: '', // recherche dans un marketplace externe
    form: { open: false, value: '', busy: false, error: '' }, // ajout d'un marketplace
    favs: [], // clés des skills favoris (fsp-work:mk:fav)
    favsLoaded: false,
    sortMode: ['name', 'plugin', 'fav'].includes(store.get('mksort', 'name')) ? store.get('mksort', 'name') : 'name',
    favOnly: false, // n'afficher que les favoris
  };

  const skSlug = (name) =>
    String(name || '')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');

  const skKey = (item) => skSlug(item?.name) || String(item?.id || '');

  function skMarkets() {
    return [
      { id: 'fsplus', label: 'FS Plus', repo: '', ref: null, note: '' },
      ...skPresets(),
      ...sk.customs.map((m) => ({ ...m, custom: true })),
    ];
  }

  function skMarket() {
    const list = skMarkets();
    return list.find((m) => m.id === sk.market) || list[0];
  }
  if (!skMarkets().some((m) => m.id === sk.market)) sk.market = 'fsplus';

  function skExtState(id) {
    if (!sk.ext[id]) sk.ext[id] = { loading: false, loaded: false, error: '', progress: '', data: null };
    return sk.ext[id];
  }

  // Moteur des marketplaces (loader/src/work/market.js) : favoris, tri, filtre et cache.
  function skMarketEngine() {
    return window.fsWorkMarket || {};
  }

  function skFavs() {
    if (!sk.favsLoaded) {
      const engine = skMarketEngine();
      sk.favs = typeof engine.readFavs === 'function' ? engine.readFavs() : [];
      sk.favsLoaded = true;
    }
    return sk.favs;
  }

  function skToggleFav(item) {
    const engine = skMarketEngine();
    if (!item || typeof engine.toggleFav !== 'function') return;
    sk.favs = engine.toggleFav(skFavs(), item);
    sk.favsLoaded = true;
    if (typeof engine.saveFavs === 'function') engine.saveFavs(localStorage, sk.favs);
    skPaint();
  }

  function skCopy(text, okText) {
    const done = () => toast(okText, 'ok');
    const fail = () => toast(t('Copie impossible.', 'Could not copy.'), 'error');
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(done, fail);
      return;
    }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      if (ok) done();
      else fail();
    } catch {
      fail();
    }
  }

  // Minuscules sans accents, pour la recherche dans les titres et descriptions.
  const skFold = (value) =>
    String(value || '')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();

  function skCategories() {
    const list = [];
    for (const item of sk.catalog) {
      if (item.category && !list.includes(item.category)) list.push(item.category);
    }
    return list;
  }

  // Jeton de session de l'application (comme loader/src/mcp.js pour les fichiers).
  async function skToken() {
    if (!window.__TAURI_INTERNALS__?.invoke) {
      throw new Error(t('Pont FS Plus indisponible.', 'FS Plus bridge unavailable.'));
    }
    let session = null;
    try {
      session = await window.__TAURI_INTERNALS__.invoke('desktop_session');
    } catch {
      session = null;
    }
    if (!session?.accessToken) {
      throw new Error(
        t('Session FranceStudent expirée : reconnecte-toi puis réessaie.', 'FranceStudent session expired: sign in again and retry.')
      );
    }
    return session.accessToken;
  }

  async function skProblem(response) {
    let text = '';
    try {
      text = await response.text();
    } catch {
      text = '';
    }
    let detail = '';
    try {
      const body = JSON.parse(text);
      detail = String(body?.message || body?.error?.message || body?.error || body?.detail || '');
    } catch {
      detail = '';
    }
    const low = `${detail} ${text}`.toLowerCase();
    if (response.status === 401 || low.includes('session') || low.includes('unauthorized')) {
      return t('Session FranceStudent expirée : reconnecte-toi puis réessaie.', 'FranceStudent session expired: sign in again and retry.');
    }
    if (response.status === 409 || low.includes('already exists') || low.includes('existe déjà')) {
      return t('Un skill porte déjà ce nom dans ton compte.', 'A skill with this name already exists in your account.');
    }
    if (response.status === 413 || low.includes('too large')) {
      return t('Le skill est trop lourd pour FranceStudent.', 'The skill is too large for FranceStudent.');
    }
    if (low.includes('skill.md') || low.includes('skillmd')) {
      return t("FranceStudent n'a pas reconnu le skill envoyé.", 'FranceStudent did not recognize the uploaded skill.');
    }
    return detail || t(`L'ajout a échoué (code ${response.status}).`, `Adding failed (code ${response.status}).`);
  }

  // La politique de sécurité (CSP) de l'application interdit les requêtes de la page vers
  // GitHub : les marketplaces passent par le composant natif (fsplus:github, op « fetch »),
  // limité à raw.githubusercontent.com et api.github.com. Réponse au format Response.
  async function skFetch(url) {
    const value = await native('fetch', { url: String(url) }, 'github', null, 60000);
    const binary = atob(String(value?.body || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Response(bytes, { status: Number(value?.status) || 502 });
  }

  // SKILL.md du skill : en-tête name/description (comme le constructeur de l'application) puis la méthode.
  function skMarkdown(item) {
    const body = String(item.content || '')
      .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '')
      .trim();
    const description = JSON.stringify(String(item.description || '').trim());
    return `---\nname: ${item.name}\ndescription: ${description}\n---\n\n${body}\n`;
  }

  async function skLoad() {
    if (sk.loading) return;
    sk.loading = true;
    sk.error = '';
    skPaint();
    try {
      const token = await skToken();
      const headers = { authorization: `Bearer ${token}` };
      const [own, shared] = await Promise.all([
        fetch(`${SK_API}/skills?limit=100`, { headers, cache: 'no-store' }),
        fetch(`${SK_API}/skills/shared`, { headers, cache: 'no-store' }).catch(() => null),
      ]);
      if (!own.ok) throw new Error(await skProblem(own));
      const found = new Set();
      const collect = (body) => {
        for (const skill of Array.isArray(body?.data) ? body.data : []) {
          const slug = skSlug(skill?.name);
          if (slug) found.add(slug);
        }
      };
      collect(await own.json().catch(() => null));
      if (shared && shared.ok) collect(await shared.json().catch(() => null));
      sk.installed = found;
      sk.loaded = true;
    } catch (e) {
      sk.error = e?.message || t('Impossible de charger tes skills FranceStudent.', 'Could not load your FranceStudent skills.');
    } finally {
      sk.loading = false;
      skPaint();
    }
  }

  // La liste « Mes skills » de l'application (SWR) se recharge quand la fenêtre reçoit focus.
  // Le serveur peut mettre une seconde avant de lister le nouveau skill : on attend qu'il y soit.
  async function skWake(key) {
    const fire = () => {
      try {
        window.dispatchEvent(new Event('focus'));
      } catch {
        // Rien à faire.
      }
    };
    let token = '';
    try {
      token = await skToken();
    } catch {
      token = '';
    }
    for (let i = 0; token && i < 12; i++) {
      await new Promise((resolve) => setTimeout(resolve, 350));
      try {
        const response = await fetch(`${SK_API}/skills?limit=100`, {
          headers: { authorization: `Bearer ${token}` },
          cache: 'no-store',
        });
        if (!response.ok) continue;
        const body = await response.json();
        if ((body?.data || []).some((skill) => skSlug(skill?.name) === key)) break;
      } catch {
        // Nouvel essai au tour suivant.
      }
    }
    fire();
    setTimeout(fire, 2400);
  }

  async function skAdd(item) {
    const key = skKey(item);
    if (!item || sk.busy[key]) return;
    sk.busy[key] = true;
    skPaint();
    try {
      const token = await skToken();
      const form = new FormData();
      form.append('files', new File([skMarkdown(item)], 'SKILL.md', { type: 'text/markdown' }));
      const response = await fetch(`${SK_API}/skills`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: form,
      });
      if (!response.ok) throw new Error(await skProblem(response));
      await response.json().catch(() => null);
      delete sk.busy[key];
      if (!sk.installed) sk.installed = new Set();
      sk.installed.add(key);
      sk.error = '';
      skPaint();
      toast(t(`« ${item.name} » ajouté à Mes skills.`, `“${item.name}” added to My skills.`), 'ok');
      skWake(key);
    } catch (e) {
      delete sk.busy[key];
      skPaint();
      toast(e?.message || t("L'ajout a échoué. Réessaie.", 'Adding failed. Try again.'), 'error');
    }
  }

  function skCard(item, marketId) {
    const external = Boolean(marketId);
    const key = external ? String(item.id) : skKey(item);
    const busy = Boolean(sk.busy[external ? `${marketId}:${key}` : key]);
    const title = external ? item.title || item.name || key : item.name;
    const desc = item.description || '';
    const category = external ? item.pluginTitle || '' : item.category || '';
    const card = U.el('article', 'fsw-sk-card');
    card.setAttribute('data-fsw-sk-id', key);
    if (external) {
      card.setAttribute('data-fsw-sk-market', marketId);
      card.setAttribute('data-fsw-sk-plugin', category);
      card.setAttribute('data-fsw-sk-q', skFold(`${title} ${desc} ${category}`));
    }
    const cat = U.el('span', 'fsw-sk-cat');
    cat.append(U.icon(SK_ICONS[category] || 'info', 'fsw-sk-cat-icon'), U.el('span', '', category));
    const name = U.el('h3', 'fsw-sk-card-name', title);
    const descEl = U.el('p', 'fsw-sk-card-desc', desc);
    const foot = U.el('div', 'fsw-sk-foot');
    if (busy) {
      const wait = U.el('button', 'fsw-sk-add', t('Ajout…', 'Adding…'));
      wait.type = 'button';
      wait.disabled = true;
      foot.append(wait);
    } else if (sk.installed && sk.installed.has(key)) {
      const done = U.el('span', 'fsw-sk-done');
      done.append(U.icon('check', 'fsw-sk-done-icon'), U.el('span', '', t('Ajouté', 'Added')));
      foot.append(done);
    } else {
      const add = U.el('button', 'fsw-sk-add', t('Ajouter', 'Add'));
      add.type = 'button';
      add.setAttribute('data-fsw-sk-act', 'add');
      if (external) add.setAttribute('data-market', marketId);
      add.setAttribute('data-id', item.id);
      add.setAttribute('aria-label', t(`Ajouter le skill ${title}`, `Add the ${title} skill`));
      foot.append(add);
    }
    const engine = skMarketEngine();
    if (typeof engine.isFav === 'function') {
      const fav = Boolean(engine.isFav(skFavs(), item));
      const star = U.el('button', 'fsw-sk-fav', fav ? '★' : '☆');
      star.type = 'button';
      star.setAttribute('data-fsw-sk-act', 'fav');
      star.setAttribute('data-id', String(item.id || key));
      if (external) star.setAttribute('data-market', marketId);
      star.setAttribute('aria-pressed', String(fav));
      star.setAttribute('aria-label', fav ? t('Retirer des favoris', 'Remove from favorites') : t('Ajouter aux favoris', 'Add to favorites'));
      star.title = star.getAttribute('aria-label');
      card.classList.toggle('is-fav', fav);
      card.append(star);
    }
    card.append(cat, name, descEl, foot);
    return card;
  }

  // Champs du formulaire d'ajout d'un marketplace (mis à jour sans reconstruire le formulaire,
  // pour ne pas perdre le focus pendant la saisie).
  function skFormPaint() {
    if (!sk.parts) return;
    const { formBox, formInput, formSubmit, formErr } = sk.parts;
    formBox.hidden = !sk.form.open;
    formSubmit.disabled = sk.form.busy;
    formSubmit.textContent = sk.form.busy ? t('Vérification…', 'Checking…') : t('Ajouter', 'Add');
    formInput.disabled = sk.form.busy;
    formErr.textContent = sk.form.error || '';
    formErr.hidden = !sk.form.error;
  }

  function skSelectMarket(id) {
    if (!skMarkets().some((m) => m.id === id)) id = 'fsplus';
    const changed = sk.market !== id;
    if (changed) {
      sk.market = id;
      sk.extPlugin = '*';
      sk.extQuery = '';
      sk.favOnly = false;
      sk.form.open = false;
      sk.form.error = '';
      store.set('marketplace', id);
      skPaint();
    }
    if (id !== 'fsplus') skExtLoad(id);
  }

  function skDelMarket(id) {
    if (!sk.customs.some((m) => m.id === id)) return;
    sk.customs = sk.customs.filter((m) => m.id !== id);
    store.set('markets', sk.customs);
    delete sk.ext[id];
    if (sk.market === id) {
      sk.market = 'fsplus';
      sk.extPlugin = '*';
      sk.extQuery = '';
      sk.favOnly = false;
      store.set('marketplace', 'fsplus');
    }
    skPaint();
  }

  async function skAddMarket() {
    if (sk.form.busy) return;
    const engine = window.fsWorkMarket;
    const input = sk.parts?.formInput;
    const value = String(input?.value ?? sk.form.value ?? '').trim();
    sk.form.value = value;
    if (!value) return;
    const fail = (message) => {
      sk.form.error = message;
      skFormPaint();
    };
    if (!engine?.parseInput || !engine?.inspect) {
      fail(t('Le moteur des marketplaces est indisponible.', 'The marketplace engine is unavailable.'));
      return;
    }
    let parsed;
    try {
      parsed = engine.parseInput(value);
    } catch (e) {
      fail(e?.message || t('Lien de marketplace non reconnu.', 'Marketplace link not recognized.'));
      return;
    }
    const repo = String(parsed?.repo || '').trim();
    const ref = parsed?.ref ? String(parsed.ref).trim() : null;
    if (!repo) {
      fail(t('Lien de marketplace non reconnu.', 'Marketplace link not recognized.'));
      return;
    }
    const exists = skMarkets().some(
      (m) => m.repo && m.repo.toLowerCase() === repo.toLowerCase() && (m.ref || null) === ref
    );
    if (exists) {
      fail(t('Ce marketplace est déjà dans la liste.', 'This marketplace is already in the list.'));
      return;
    }
    sk.form.busy = true;
    sk.form.error = '';
    skFormPaint();
    try {
      const info = await engine.inspect({ repo, ref }, { fetch: skFetch });
      const id = `custom:${repo.toLowerCase()}${ref ? `@${ref}` : ''}`;
      const label = String(info?.name || repo).trim() || repo;
      sk.customs = [...sk.customs.filter((m) => m.id !== id), { id, repo, ref, label }];
      store.set('markets', sk.customs);
      sk.form.busy = false;
      sk.form.open = false;
      sk.form.value = '';
      sk.form.error = '';
      if (sk.parts?.formInput) sk.parts.formInput.value = '';
      sk.market = id;
      sk.extPlugin = '*';
      sk.extQuery = '';
      sk.favOnly = false;
      store.set('marketplace', id);
      skPaint();
      toast(t(`Marketplace « ${label} » ajouté.`, `Marketplace “${label}” added.`), 'ok');
      skExtLoad(id);
    } catch (e) {
      sk.form.busy = false;
      fail(e?.message || t('Impossible de vérifier ce marketplace.', 'Could not check this marketplace.'));
    }
  }

  async function skExtAdd(marketId, item) {
    if (!item) return;
    const key = `${marketId}:${item.id}`;
    if (sk.busy[key]) return;
    const engine = window.fsWorkMarket;
    if (!engine?.packageSkill) {
      toast(t('Le moteur des marketplaces est indisponible.', 'The marketplace engine is unavailable.'), 'error');
      return;
    }
    sk.busy[key] = true;
    skPaint();
    try {
      const token = await skToken();
      const pkg = await engine.packageSkill(item, { fetch: skFetch });
      if (!pkg?.blob) throw new Error(t("L'ajout a échoué. Réessaie.", 'Adding failed. Try again.'));
      const form = new FormData();
      form.append('files', new File([pkg.blob], pkg.filename || `${item.id}.zip`, { type: 'application/zip' }));
      const response = await fetch(`${SK_API}/skills`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: form,
      });
      if (!response.ok) throw new Error(await skProblem(response));
      await response.json().catch(() => null);
      delete sk.busy[key];
      if (!sk.installed) sk.installed = new Set();
      sk.installed.add(item.id);
      sk.error = '';
      skPaint();
      const title = item.title || item.name || item.id;
      toast(
        pkg.limited
          ? t(
              `« ${title} » ajouté à Mes skills, sans ses fichiers annexes (trop lourds).`,
              `“${title}” added to My skills, without its extra files (too large).`
            )
          : t(`« ${title} » ajouté à Mes skills.`, `“${title}” added to My skills.`),
        'ok'
      );
      skWake(item.id);
    } catch (e) {
      delete sk.busy[key];
      skPaint();
      toast(e?.message || t("L'ajout a échoué. Réessaie.", 'Adding failed. Try again.'), 'error');
    }
  }

  // Chargement d'un marketplace externe (Anthropic ou personnalisé) via window.fsWorkMarket.
  async function skExtLoad(id, force = false) {
    const market = skMarkets().find((m) => m.id === id);
    if (!market || id === 'fsplus') return;
    const st = skExtState(id);
    if (st.loading) return;
    if (st.loaded && !force) return;
    const engine = window.fsWorkMarket;
    if (!engine?.load) {
      st.error = t('Le moteur des marketplaces est indisponible.', 'The marketplace engine is unavailable.');
      st.loading = false;
      st.loaded = false;
      skPaint();
      return;
    }
    st.loading = true;
    st.loaded = false;
    st.error = '';
    st.data = null;
    st.progress = t('Chargement du marketplace…', 'Loading marketplace…');
    sk.extPlugin = '*';
    sk.extQuery = '';
    skPaint();
    try {
      const data = await engine.load(
        { repo: market.repo, ref: market.ref || null },
        {
          force,
          fetch: skFetch,
          onProgress: (text) => {
            st.progress = String(text || '');
            skPaintProgress(id);
          },
        }
      );
      if (!skMarkets().some((m) => m.id === id)) return; // marketplace retiré entre-temps
      st.data = data && Array.isArray(data.skills) ? data : { ...(data || {}), skills: [] };
      st.loaded = true;
      st.loading = false;
      st.error = '';
      if (sk.market === id) skPaint();
    } catch (e) {
      if (!skMarkets().some((m) => m.id === id)) return;
      st.error = e?.message || t('Impossible de charger ce marketplace.', 'Could not load this marketplace.');
      st.loading = false;
      st.loaded = false;
      if (sk.market === id) skPaint();
    }
  }

  // Progression du chargement : ne remplace que le texte du statut (pas toute la grille).
  function skPaintProgress(id) {
    if (!sk.node || !sk.parts || !sk.open || sk.market !== id) return;
    const st = sk.ext[id];
    if (!st || !st.loading) return;
    const { status } = sk.parts;
    status.textContent = '';
    status.classList.remove('is-error');
    status.hidden = false;
    status.append(U.el('span', 'fsw-sk-progress', st.progress || t('Chargement du marketplace…', 'Loading marketplace…')));
  }

  function skBuild() {
    const section = U.el('section', 'fsw-sk');
    section.setAttribute('data-fsw-sk', '');
    section.setAttribute('aria-label', t('Marketplace de skills FS Plus', 'FS Plus skills marketplace'));

    const head = U.el('div', 'fsw-sk-head');
    const title = U.el('div', 'fsw-sk-title');
    const count = U.el('span', 'fsw-sk-count');
    count.hidden = true;
    title.append(U.el('h2', 'fsw-sk-heading', t('Marketplace', 'Marketplace')), U.el('span', 'fsw-sk-badge', 'FS PLUS'), count);
    const toggle = U.el('button', 'fsw-sk-toggle');
    toggle.type = 'button';
    toggle.setAttribute('data-fsw-sk-act', 'toggle');
    const toggleText = U.el('span', '', t('Masquer', 'Hide'));
    toggle.append(toggleText, U.icon('chevron', 'fsw-sk-chevron'));
    head.append(title, toggle);

    const body = U.el('div', 'fsw-sk-body');
    const lead = U.el('p', 'fsw-sk-lead', '');
    const note = U.el('p', 'fsw-sk-note', '');
    note.hidden = true;
    const markets = U.el('div', 'fsw-sk-markets');
    markets.setAttribute('role', 'group');
    markets.setAttribute('aria-label', t('Marketplaces', 'Marketplaces'));

    // Formulaire d'ajout d'un marketplace : construit une fois, jamais reconstruit par skPaint.
    const formBox = U.el('form', 'fsw-sk-addform');
    formBox.hidden = true;
    const formInput = U.el('input', 'fsw-sk-input');
    formInput.type = 'text';
    formInput.placeholder = t('owner/repo ou lien GitHub du marketplace', 'GitHub owner/repo or marketplace link');
    formInput.setAttribute('aria-label', t('Dépôt GitHub du marketplace', 'Marketplace GitHub repository'));
    formInput.autocomplete = 'off';
    formInput.spellcheck = false;
    const formSubmit = U.el('button', 'fsw-sk-submit', t('Ajouter', 'Add'));
    formSubmit.type = 'submit';
    const formCancel = U.el('button', 'fsw-sk-chip', t('Annuler', 'Cancel'));
    formCancel.type = 'button';
    formCancel.setAttribute('data-fsw-sk-act', 'cancelmarket');
    const formErr = U.el('div', 'fsw-sk-formerr');
    formErr.hidden = true;
    formErr.setAttribute('role', 'alert');
    formBox.append(formInput, formSubmit, formCancel, formErr);

    const filters = U.el('div', 'fsw-sk-filters');
    filters.setAttribute('role', 'group');
    const extbar = U.el('div', 'fsw-sk-extbar');
    extbar.hidden = true;
    const extSelect = U.el('select', 'fsw-sk-select');
    extSelect.setAttribute('aria-label', t('Filtrer par plugin', 'Filter by plugin'));
    const extSearch = U.el('input', 'fsw-sk-input');
    extSearch.type = 'search';
    extSearch.placeholder = t('Rechercher un skill…', 'Search for a skill…');
    extSearch.setAttribute('aria-label', t('Rechercher un skill', 'Search for a skill'));
    const favOnlyBtn = U.el('button', 'fsw-sk-chip fsw-sk-favonly', '★');
    favOnlyBtn.type = 'button';
    favOnlyBtn.setAttribute('data-fsw-sk-act', 'favonly');
    favOnlyBtn.setAttribute('aria-pressed', 'false');
    favOnlyBtn.setAttribute('aria-label', t('Favoris seulement', 'Favorites only'));
    favOnlyBtn.title = t('Afficher seulement mes favoris', 'Show my favorites only');
    favOnlyBtn.append(U.el('span', '', t('Favoris', 'Favorites')));
    const sortSelect = U.el('select', 'fsw-sk-select fsw-sk-sort');
    sortSelect.setAttribute('aria-label', t('Trier les skills', 'Sort skills'));
    for (const [value, label] of [
      ['name', t('Tri : nom', 'Sort: name')],
      ['plugin', t('Tri : plugin', 'Sort: plugin')],
      ['fav', t('Tri : favoris', 'Sort: favorites')],
    ]) {
      const opt = U.el('option', '', label);
      opt.value = value;
      sortSelect.append(opt);
    }
    const cacheBtn = U.el('button', 'fsw-sk-chip fsw-sk-cache', t('Vider le cache', 'Clear cache'));
    cacheBtn.type = 'button';
    cacheBtn.setAttribute('data-fsw-sk-act', 'clearcache');
    cacheBtn.title = t('Retélécharger les marketplaces au prochain chargement', 'Download marketplaces again on next load');
    const linkBtn = U.el('button', 'fsw-sk-chip fsw-sk-link', t('Copier le lien', 'Copy link'));
    linkBtn.type = 'button';
    linkBtn.setAttribute('data-fsw-sk-act', 'copylink');
    linkBtn.title = t('Copier le lien GitHub du marketplace', 'Copy the marketplace GitHub link');
    extbar.append(extSelect, extSearch, favOnlyBtn, sortSelect, cacheBtn, linkBtn);

    const grid = U.el('div', 'fsw-sk-grid');
    const status = U.el('div', 'fsw-sk-status');
    status.hidden = true;
    status.setAttribute('role', 'status');
    body.append(lead, note, markets, formBox, filters, extbar, grid, status);
    section.append(head, body);
    sk.parts = {
      body,
      toggle,
      toggleText,
      count,
      lead,
      note,
      markets,
      formBox,
      formInput,
      formSubmit,
      formErr,
      filters,
      extbar,
      extSelect,
      extSearch,
      favOnlyBtn,
      sortSelect,
      cacheBtn,
      linkBtn,
      grid,
      status,
    };

    section.addEventListener('click', (e) => {
      const button = e.target?.closest?.('[data-fsw-sk-act]');
      if (!button || !section.contains(button)) return;
      const act = button.getAttribute('data-fsw-sk-act');
      if (act === 'toggle') {
        sk.open = !sk.open;
        store.set('market', sk.open);
        skPaint();
      } else if (act === 'market') {
        skSelectMarket(button.getAttribute('data-market') || 'fsplus');
      } else if (act === 'addmarket') {
        sk.form.open = !sk.form.open;
        sk.form.error = '';
        skPaint();
        if (sk.form.open) {
          try {
            sk.parts?.formInput?.focus();
          } catch {
            // Rien à faire.
          }
        }
      } else if (act === 'cancelmarket') {
        sk.form.open = false;
        sk.form.error = '';
        sk.form.value = '';
        if (sk.parts?.formInput) sk.parts.formInput.value = '';
        skPaint();
      } else if (act === 'delmarket') {
        skDelMarket(button.getAttribute('data-market') || '');
      } else if (act === 'filter') {
        sk.filter = button.getAttribute('data-cat') || '*';
        skPaint();
      } else if (act === 'retry') {
        skLoad();
      } else if (act === 'extretry') {
        skExtLoad(button.getAttribute('data-market') || sk.market, true);
      } else if (act === 'fav') {
        const mid = button.getAttribute('data-market') || 'fsplus';
        const id = button.getAttribute('data-id');
        const item =
          mid === 'fsplus'
            ? sk.catalog.find((x) => x.id === id)
            : (sk.ext[mid]?.data?.skills || []).find((x) => x.id === id);
        if (item) skToggleFav(item);
      } else if (act === 'favonly') {
        sk.favOnly = !sk.favOnly;
        skPaint();
      } else if (act === 'clearcache') {
        const engine = skMarketEngine();
        const removed = typeof engine.clearCache === 'function' ? engine.clearCache(localStorage) : 0;
        sk.ext = {};
        toast(t(`Cache des marketplaces vidé (${removed}).`, `Marketplace cache cleared (${removed}).`), 'ok');
        if (sk.market !== 'fsplus') skExtLoad(sk.market);
        else skPaint();
      } else if (act === 'copylink') {
        const engine = skMarketEngine();
        const url = typeof engine.repoUrl === 'function' ? engine.repoUrl(skMarket()) : '';
        if (url) skCopy(url, t('Lien du marketplace copié.', 'Marketplace link copied.'));
      } else if (act === 'add') {
        const mid = button.getAttribute('data-market') || 'fsplus';
        const id = button.getAttribute('data-id');
        if (mid === 'fsplus') {
          const item = sk.catalog.find((x) => x.id === id);
          if (item) skAdd(item);
        } else {
          const item = (sk.ext[mid]?.data?.skills || []).find((x) => x.id === id);
          if (item) skExtAdd(mid, item);
        }
      }
    });
    formBox.addEventListener('submit', (e) => {
      e.preventDefault();
      skAddMarket();
    });
    formInput.addEventListener('input', () => {
      sk.form.value = formInput.value;
      if (sk.form.error) {
        sk.form.error = '';
        formErr.textContent = '';
        formErr.hidden = true;
      }
    });
    extSelect.addEventListener('change', () => {
      sk.extPlugin = extSelect.value || '*';
      skPaint();
    });
    extSearch.addEventListener('input', () => {
      sk.extQuery = extSearch.value || '';
      skPaint();
    });
    sortSelect.addEventListener('change', () => {
      sk.sortMode = ['name', 'plugin', 'fav'].includes(sortSelect.value) ? sortSelect.value : 'name';
      store.set('mksort', sk.sortMode);
      skPaint();
    });
    return section;
  }

  function skPaint() {
    if (!sk.node || !sk.parts) return;
    const {
      body,
      toggle,
      toggleText,
      count,
      lead,
      note,
      markets,
      filters,
      extbar,
      extSelect,
      extSearch,
      favOnlyBtn,
      sortSelect,
      cacheBtn,
      linkBtn,
      grid,
      status,
    } = sk.parts;
    body.hidden = !sk.open;
    toggle.setAttribute('aria-expanded', String(sk.open));
    toggleText.textContent = sk.open ? t('Masquer', 'Hide') : t('Afficher', 'Show');
    const market = skMarket();
    const external = market.id !== 'fsplus';
    const st = external ? sk.ext[market.id] || null : null;
    const data = st?.data || null;
    const skills = Array.isArray(data?.skills) ? data.skills : [];

    // Compteur d'en-tête : skills du marketplace sélectionné déjà présents dans le compte.
    let total = sk.catalog.length;
    let done = sk.installed ? sk.catalog.filter((item) => sk.installed.has(skKey(item))).length : 0;
    if (external) {
      total = skills.length;
      done = sk.installed ? skills.filter((item) => sk.installed.has(item.id)).length : 0;
    }
    count.hidden = !sk.installed || done === 0;
    count.textContent = t(`${done} sur ${total} ajoutés`, `${done} of ${total} added`);
    if (!sk.open) return;

    // Pastilles des marketplaces.
    markets.textContent = '';
    for (const m of skMarkets()) {
      const active = m.id === market.id;
      const chip = U.el('button', 'fsw-sk-chip', m.label);
      chip.type = 'button';
      chip.setAttribute('data-fsw-sk-act', 'market');
      chip.setAttribute('data-market', m.id);
      chip.setAttribute('aria-pressed', String(active));
      const chipEngine = skMarketEngine();
      const chipCount =
        m.id === 'fsplus'
          ? sk.catalog.length
          : typeof chipEngine.countSkills === 'function' && sk.ext[m.id]?.data
            ? chipEngine.countSkills(sk.ext[m.id].data)
            : 0;
      if (chipCount) chip.append(U.el('span', 'fsw-sk-chip-n', String(chipCount)));
      if (m.repo) chip.title = m.note ? `${m.repo} — ${m.note}` : m.repo;
      if (m.custom) {
        const wrap = U.el('span', 'fsw-sk-mchip');
        const del = U.el('button', 'fsw-sk-x', '×');
        del.type = 'button';
        del.setAttribute('data-fsw-sk-act', 'delmarket');
        del.setAttribute('data-market', m.id);
        del.setAttribute('aria-label', t(`Retirer le marketplace ${m.label}`, `Remove the ${m.label} marketplace`));
        del.title = t('Retirer ce marketplace', 'Remove this marketplace');
        wrap.append(chip, del);
        markets.append(wrap);
      } else {
        markets.append(chip);
      }
    }
    const addMarket = U.el('button', 'fsw-sk-addmarket', t('+ Ajouter', '+ Add'));
    addMarket.type = 'button';
    addMarket.setAttribute('data-fsw-sk-act', 'addmarket');
    addMarket.setAttribute('aria-expanded', String(sk.form.open));
    markets.append(addMarket);

    skFormPaint();

    // Intro et note (entrées ignorées du marketplace).
    lead.textContent = external
      ? t(
          `Skills du marketplace « ${market.label} » (${market.repo}). « Ajouter » les enregistre dans ton compte FranceStudent : ils arrivent dans « Mes skills » et l'IA les utilise dans le chat.`,
          `Skills from the “${market.label}” marketplace (${market.repo}). "Add" saves them to your FranceStudent account: they show up in "My skills" and the AI uses them in chat.`
        )
      : t(
          "Des skills prêts à l'emploi, créés par FS Plus. « Ajouter » les enregistre vraiment dans ton compte FranceStudent : ils arrivent dans « Mes skills » et l'IA les utilise dans le chat.",
          'Ready-made skills from FS Plus. "Add" really saves them to your FranceStudent account: they show up in "My skills" and the AI uses them in chat.'
        );
    const ignored = external && data && Number(data.ignored) > 0 ? Number(data.ignored) : 0;
    note.hidden = !ignored;
    note.textContent = ignored
      ? t(
          `${ignored} entrées sans skill dans ce dépôt (ou hébergées ailleurs) ne sont pas listées.`,
          `${ignored} entries without a skill in this repository (or hosted elsewhere) are not listed.`
        )
      : '';

    // Filtres par catégorie : catalogue FS Plus seulement.
    filters.textContent = '';
    filters.hidden = true;
    if (!external) {
      const cats = skCategories();
      if (cats.length > 1) {
        for (const cat of ['*', ...cats]) {
          const chip = U.el('button', 'fsw-sk-chip', cat === '*' ? t('Tous', 'All') : cat);
          chip.type = 'button';
          chip.setAttribute('data-fsw-sk-act', 'filter');
          chip.setAttribute('data-cat', cat);
          chip.setAttribute('aria-pressed', String(sk.filter === cat));
          filters.append(chip);
        }
        filters.hidden = false;
      }
    }

    // Barre des skills : filtre par plugin (marketplace externe), recherche, favoris, tri, cache
    // et lien. Les éléments sont conservés (jamais reconstruits par skPaint).
    const engine = skMarketEngine();
    skFavs();
    extbar.hidden = true;
    extSelect.hidden = true;
    favOnlyBtn.hidden = false;
    sortSelect.hidden = false;
    cacheBtn.hidden = !external;
    linkBtn.hidden = !(external && market.repo);
    if (external && data && skills.length) {
      const plugins = [];
      const counts = new Map();
      for (const item of skills) {
        const name = item.pluginTitle || item.plugin || '';
        if (!counts.has(name)) {
          plugins.push(name);
          counts.set(name, 0);
        }
        counts.set(name, counts.get(name) + 1);
      }
      if (sk.extPlugin !== '*' && !counts.has(sk.extPlugin)) sk.extPlugin = '*';
      const sig = plugins.map((p) => `${p}:${counts.get(p)}`).join('|');
      if (extSelect.getAttribute('data-sig') !== sig) {
        extSelect.textContent = '';
        const all = U.el('option', '', `${t('Tous les plugins', 'All plugins')} (${skills.length})`);
        all.value = '*';
        extSelect.append(all);
        for (const p of plugins) {
          const opt = U.el('option', '', `${p} (${counts.get(p)})`);
          opt.value = p;
          extSelect.append(opt);
        }
        extSelect.setAttribute('data-sig', sig);
      }
      extSelect.value = sk.extPlugin;
      extSelect.hidden = plugins.length <= 1;
      extbar.hidden = false;
    } else if (!external) {
      extbar.hidden = false;
    }
    if (extSearch.value !== sk.extQuery) extSearch.value = sk.extQuery;
    favOnlyBtn.setAttribute('aria-pressed', String(Boolean(sk.favOnly)));
    sortSelect.value = sk.sortMode;

    // Grille : filtre (catégorie, plugin, recherche, favoris), tri, puis cartes.
    grid.textContent = '';
    let shown = 0;
    if (!external) {
      let list = sk.catalog.filter((item) => sk.filter === '*' || item.category === sk.filter);
      if (typeof engine.filterSkills === 'function') {
        list = engine.filterSkills(list, { query: sk.extQuery, favOnly: sk.favOnly }, sk.favs);
      }
      if (typeof engine.sortSkills === 'function') list = engine.sortSkills(list, sk.sortMode, sk.favs);
      for (const item of list) grid.append(skCard(item));
      shown = list.length;
    } else if (data && skills.length) {
      let list = skills;
      if (typeof engine.filterSkills === 'function') {
        list = engine.filterSkills(list, { query: sk.extQuery, plugin: sk.extPlugin, favOnly: sk.favOnly }, sk.favs);
      }
      if (typeof engine.sortSkills === 'function') list = engine.sortSkills(list, sk.sortMode, sk.favs);
      for (const item of list) grid.append(skCard(item, market.id));
      shown = list.length;
    }

    // Statut.
    status.textContent = '';
    status.classList.remove('is-error');
    status.hidden = true;
    if (!external) {
      if (sk.error) {
        status.hidden = false;
        status.classList.add('is-error');
        status.append(U.el('span', '', sk.error));
        const retry = U.el('button', 'fsw-sk-retry', t('Réessayer', 'Retry'));
        retry.type = 'button';
        retry.setAttribute('data-fsw-sk-act', 'retry');
        status.append(retry);
      } else if (sk.loading && !sk.loaded) {
        status.hidden = false;
        status.append(U.el('span', '', t('Vérification de tes skills…', 'Checking your skills…')));
      } else if (!shown) {
        status.hidden = false;
        status.append(
          U.el(
            'span',
            '',
            sk.favOnly
              ? t('Aucun skill favori ici.', 'No favorite skill here.')
              : sk.extQuery.trim()
                ? t('Aucun skill ne correspond à ta recherche.', 'No skill matches your search.')
                : t('Aucun skill dans cette catégorie.', 'No skill in this category.')
          )
        );
      }
    } else if (!st) {
      status.hidden = false;
      status.append(U.el('span', 'fsw-sk-progress', t('Chargement du marketplace…', 'Loading marketplace…')));
    } else if (st.error) {
      status.hidden = false;
      status.classList.add('is-error');
      status.append(U.el('span', '', st.error));
      const retry = U.el('button', 'fsw-sk-retry', t('Réessayer', 'Retry'));
      retry.type = 'button';
      retry.setAttribute('data-fsw-sk-act', 'extretry');
      retry.setAttribute('data-market', market.id);
      status.append(retry);
    } else if (st.loading || !st.loaded) {
      status.hidden = false;
      status.append(U.el('span', 'fsw-sk-progress', st.progress || t('Chargement du marketplace…', 'Loading marketplace…')));
    } else if (!skills.length) {
      status.hidden = false;
      status.append(U.el('span', '', t('Aucun skill trouvé dans ce marketplace.', 'No skill found in this marketplace.')));
    } else if (!shown) {
      status.hidden = false;
      status.append(
        U.el(
          'span',
          '',
          sk.favOnly && !sk.extQuery.trim() && (sk.extPlugin || '*') === '*'
            ? t('Aucun skill favori ici.', 'No favorite skill here.')
            : t('Aucun skill ne correspond à ta recherche.', 'No skill matches your search.')
        )
      );
    }
  }

  // Onglets de la page Skills : le bloc marketplace se pose juste après.
  function skAnchor() {
    if (!/^\/skills(\/|$)/.test(location.pathname)) return null;
    if (!sk.catalog.length || !window.__TAURI_INTERNALS__) return null;
    const root = document.querySelector('main main') || document.querySelector('main');
    return root ? root.querySelector('nav[data-slot="gooey-nav"]') : null;
  }

  function skPlace() {
    const anchor = skAnchor();
    if (!anchor) {
      if (sk.node && sk.node.isConnected) sk.node.remove();
      return;
    }
    if (sk.node && sk.node.isConnected && sk.node.previousElementSibling === anchor) return;
    if (!sk.node) sk.node = skBuild();
    anchor.insertAdjacentElement('afterend', sk.node);
    skPaint();
    skLoad();
    if (sk.market !== 'fsplus') skExtLoad(sk.market);
  }

  // --- Dépôt de fichiers : glisser-déposer des documents et des photos dans le chat --------
  // L'enveloppe Tauri intercepte le lâcher de fichiers et prévient la page par ses événements
  // (tauri://drag-enter, drag-over, drag-leave, drag-drop) avec les chemins des fichiers. Le
  // composant natif lit ces fichiers (fsplus:work, op « drop ») et renvoie leur contenu ; la page
  // reconstruit des fichiers et les confie à la zone de saisie de l'application (`.app-composer`,
  // son champ de fichiers caché), qui vérifie les types, envoie et affiche les aperçus. Un repli
  // HTML5 garde le même chemin si un jour la page reçoit directement les événements du navigateur.

  const drop = { layer: null, depth: 0, timer: 0, watching: false, stamp: 0 };

  function dropCarriesFiles(e) {
    const dt = e.dataTransfer;
    if (!dt) return false;
    return Array.from(dt.types || []).includes('Files');
  }

  // Formulaire du message affiché (accueil ou conversation).
  function dropTarget() {
    for (const node of document.querySelectorAll('.app-composer')) {
      const r = node.getBoundingClientRect();
      if (r.width > 4 && r.height > 4) return node;
    }
    return null;
  }

  function dropPaint(on) {
    if (drop.layer) drop.layer.hidden = !on;
  }

  function dropHide() {
    drop.depth = 0;
    dropPaint(false);
  }

  // Garde les fichiers et écarte les dossiers (un dossier déposé ne s'envoie pas).
  function dropFiles(dt) {
    const files = Array.from(dt.files || []);
    if (!files.length) return { dt, files, skipped: 0 };
    const items = Array.from(dt.items || []).filter((item) => item.kind === 'file');
    if (items.length !== files.length) return { dt, files, skipped: 0 };
    const kept = [];
    let skipped = 0;
    items.forEach((item, i) => {
      let folder = false;
      try {
        const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
        folder = Boolean(entry && entry.isDirectory);
      } catch {
        // Entrée illisible : le fichier part quand même, l'application fait ses vérifications.
      }
      if (folder) skipped++;
      else kept.push(files[i]);
    });
    if (!skipped || typeof DataTransfer !== 'function') return { dt, files, skipped };
    const after = new DataTransfer();
    for (const file of kept) after.items.add(file);
    return { dt: after, files: kept, skipped };
  }

  // Champ de fichiers caché de la zone de saisie (celui du bouton « + »).
  function dropInput(target) {
    const wrap = target.parentElement;
    if (!wrap) return null;
    const inputs = Array.from(wrap.querySelectorAll('input[type="file"]'));
    return inputs.find((input) => input.multiple) || inputs[0] || null;
  }

  function dropBytes(data) {
    const binary = atob(data || '');
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  // Confie les fichiers à la zone de saisie de l'application : même chemin que le bouton « + ».
  function dropAttach(target, dt) {
    const input = dropInput(target);
    if (input) {
      try {
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      } catch {
        // Essaie le lâcher simulé ci-dessous.
      }
    }
    let event;
    try {
      event = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
    } catch {
      event = new Event('drop', { bubbles: true, cancelable: true });
    }
    if (event.dataTransfer !== dt) {
      try {
        Object.defineProperty(event, 'dataTransfer', { value: dt });
      } catch {
        return false;
      }
    }
    target.dispatchEvent(event);
    return true;
  }

  function dropSkip(skipped) {
    const folders = skipped.filter((s) => s && s.reason === 'folder').length;
    const big = skipped.find((s) => s && s.reason === 'tooLarge');
    const many = skipped.some((s) => s && s.reason === 'tooMany');
    const bad = skipped.find((s) => s && s.reason === 'unreadable');
    if (folders) toast(t('Les dossiers ne sont pas acceptés.', 'Folders are not accepted.'), 'error');
    if (big) toast(t('« ' + big.name + ' » est trop volumineux.', '"' + big.name + '" is too large.'), 'error');
    if (many) toast(t('Trop de fichiers déposés à la fois.', 'Too many files dropped at once.'), 'error');
    if (bad) toast(t('« ' + bad.name + ' » n\'a pas pu être lu.', '"' + bad.name + '" could not be read.'), 'error');
  }

  // Chemins donnés par les événements Tauri : le composant natif lit les fichiers, la page
  // reconstruit des fichiers et les donne à la zone de saisie.
  async function dropPaths(paths) {
    const target = dropTarget();
    if (!target) {
      toast(t('Ouvre une conversation pour ajouter des fichiers.', 'Open a conversation to add files.'), 'error');
      return;
    }
    const list = (paths || []).filter((p) => typeof p === 'string' && p);
    if (!list.length) return;
    let result;
    try {
      result = await native('drop', { paths: list }, 'work', null, 120000);
    } catch (e) {
      report(e);
      toast(t("L'ajout des fichiers a échoué.", 'Adding files failed.'), 'error');
      return;
    }
    const entries = Array.isArray(result?.files) ? result.files : [];
    if (Array.isArray(result?.skipped) && result.skipped.length) dropSkip(result.skipped);
    if (!entries.length) return;
    const dt = new DataTransfer();
    for (const entry of entries) {
      try {
        dt.items.add(new File([dropBytes(entry.data)], entry.name || 'fichier', { type: entry.type || '' }));
      } catch (e) {
        report(e);
      }
    }
    if (!dt.files.length) return;
    if (!dropAttach(dropTarget() || target, dt)) {
      toast(t("L'ajout des fichiers a échoué.", 'Adding files failed.'), 'error');
    }
  }

  // Écoute d'un événement de l'enveloppe Tauri (mêmes appels que son paquet JavaScript).
  function tauriListen(event, handler) {
    const T = window.__TAURI_INTERNALS__;
    if (!T || typeof T.invoke !== 'function' || typeof T.transformCallback !== 'function') return false;
    try {
      const handlerId = T.transformCallback((envelope) => {
        try {
          handler(envelope && envelope.payload !== undefined ? envelope.payload : envelope);
        } catch (e) {
          report(e);
        }
      });
      const pending = T.invoke('plugin:event|listen', { event, target: { kind: 'Any' }, handler: handlerId });
      if (pending && typeof pending.catch === 'function') pending.catch((e) => report(e));
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  }

  function dropHandle(e) {
    if (!dropCarriesFiles(e)) return;
    const dt = e.dataTransfer;
    dropHide();
    // Déjà pris par la zone de dépôt de l'application (lâcher sur le formulaire du message).
    if (e.defaultPrevented) return;
    e.preventDefault();
    // Un événement Tauri vient de traiter le même lâcher.
    if (Date.now() - drop.stamp < 800) return;
    const result = dropFiles(dt);
    if (result.skipped) {
      toast(t('Les dossiers ne sont pas acceptés.', 'Folders are not accepted.'), 'error');
    }
    if (!result.files.length) return;
    const target = dropTarget();
    if (!target) {
      toast(t('Ouvre une conversation pour ajouter des fichiers.', 'Open a conversation to add files.'), 'error');
      return;
    }
    if (!dropAttach(target, result.dt)) {
      toast(t("L'ajout des fichiers a échoué.", 'Adding files failed.'), 'error');
    }
  }

  function dropLayer() {
    const layer = U.el('div', 'fsw-drop');
    layer.hidden = true;
    const box = U.el('div', 'fsw-drop-box');
    box.append(U.icon('upload'));
    box.append(U.el('b', '', t('Dépose pour ajouter à la conversation', 'Drop to add to the conversation')));
    box.append(U.el('span', '', t('Documents et photos', 'Documents and photos')));
    layer.append(box);
    return layer;
  }

  function dropWatch() {
    if (drop.watching) return;
    drop.watching = true;
    drop.layer = dropLayer();
    document.body.append(drop.layer);
    // Chemin normal : événements de l'enveloppe Tauri, avec les chemins des fichiers.
    tauriListen('tauri://drag-enter', (payload) => {
      if (payload && Array.isArray(payload.paths) && payload.paths.length && dropTarget()) dropPaint(true);
    });
    tauriListen('tauri://drag-over', () => {
      if (!dropTarget()) return;
      dropPaint(true);
      clearTimeout(drop.timer);
      drop.timer = setTimeout(() => dropPaint(false), 2500);
    });
    tauriListen('tauri://drag-leave', () => dropPaint(false));
    tauriListen('tauri://drag-drop', (payload) => {
      dropHide();
      drop.stamp = Date.now();
      if (payload && Array.isArray(payload.paths)) dropPaths(payload.paths);
    });
    // Repli : événements HTML5 si la page les reçoit directement.
    window.addEventListener('dragenter', (e) => {
      if (!dropCarriesFiles(e)) return;
      e.preventDefault();
      drop.depth++;
      if (dropTarget()) dropPaint(true);
    });
    window.addEventListener('dragover', (e) => {
      if (!dropCarriesFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (dropTarget()) {
        dropPaint(true);
        clearTimeout(drop.timer);
        drop.timer = setTimeout(() => dropPaint(false), 2500);
      }
    });
    window.addEventListener('dragleave', (e) => {
      if (!dropCarriesFiles(e)) return;
      drop.depth = Math.max(0, drop.depth - 1);
      if (!drop.depth) dropPaint(false);
    });
    window.addEventListener('drop', dropHandle);
    window.addEventListener('dragend', dropHide);
  }

  // --- Montage ---------------------------------------------------------------------------------

  function mount() {
    if (!document.body) return;
    FR = !readLang().startsWith('en');
    if (window.__fspWorkCss && !document.getElementById('fsw-style')) {
      const style = document.createElement('style');
      style.id = 'fsw-style';
      style.textContent = window.__fspWorkCss;
      document.head.append(style);
    }
    const toasts = U.el('div', 'fsw-toasts');
    toasts.setAttribute('aria-live', 'polite');
    const top = buildTopbar();
    const dock = buildDock();
    const comp = buildComposerBar();
    const termView = buildTerminalView();
    dock.views.terminal.append(termView);
    const browseView = buildBrowseView();
    if (browseView) dock.views.browse.append(browseView);
    buildWinter();
    document.body.append(toasts, top.bar, dock.dock, winter.layer);
    ui = { toasts, top, dock, views: dock.views, composerBar: comp.bar, composerParts: comp, composer: null };
    mounted = true;
    document.documentElement.setAttribute('data-fsp-top', '');
    applyDockWidth();
    applyLeft();
    applyHome();
    avatarWatch();
    mcpCfgWatch();
    dropWatch();
    try {
      window.fsWorkCompanion?.start({
        t,
        U,
        store,
        toast,
        report,
        isMac: IS_MAC,
        hasBridge: hasBridge(),
        apiBase: 'https://api.francestudent.org',
        token: async () => (await window.__TAURI_INTERNALS__.invoke('desktop_session')).accessToken,
      });
    } catch (e) {
      report(e);
    }

    document.addEventListener('input', (e) => {
      if (isWork() && ui.composer && ui.composer.contains(e.target)) suggest();
    });
    document.addEventListener('mousedown', (e) => {
      if (menu && !menu.node.contains(e.target) && !(menu.anchor && menu.anchor.contains?.(e.target))) closeMenu();
    });
    window.addEventListener('keydown', menusKeys, true);
    window.addEventListener('keydown', (e) => {
      if (!e.isTrusted || e.isComposing) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        if (colocsOpen()) {
          leaveColocs();
          leavePlan();
          activateWork();
        } else if (planOpen()) {
          leavePlan();
          activateWork();
        } else if (isWork()) setMode('off');
        else activateWork();
      }
      // Alt+1 … Alt+N : onglets visibles du panneau Work (Activity, Changes, Files…).
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const digit = /^Digit([1-9])$/.exec(e.code || '');
        if (digit && isWork() && !colocsOpen() && !planOpen() && !typingTarget(e.target)) {
          const def = dockTabOrder()[Number(digit[1]) - 1];
          if (def) {
            e.preventDefault();
            setDock(true, def.id);
          }
        }
      }
    });
    window.addEventListener('resize', () => {
      browse.placed = '';
      closeMenu();
      applyLeft();
      applyHome();
      placeToasts();
    });

    refresh();
    if (isWork()) {
      refreshProject(false);
      if (state.dockOpen) activateDockTab();
      visit();
      wakeActivity();
    }

    // Suivi léger : géométrie, onglets de session et navigateur intégré. Un intervalle court
    // remplace l'ancienne boucle d'animation permanente (60 passages par seconde) : chaque
    // passage sort tout de suite si rien n'a changé, et rien ne tourne quand la fenêtre est
    // masquée en arrière-plan.
    let ticking = false;
    const tick = () => {
      if (ticking || document.hidden) return;
      ticking = true;
      try {
        applyLeft();
        applyHome();
        if (isWork()) {
          if (!ui.composerBar.isConnected) syncComposer();
          visit();
        }
        // Hors Work aussi : le navigateur intégré doit se cacher quand on quitte Work.
        placeBrowse();
      } catch (e) {
        report(e);
      } finally {
        ticking = false;
      }
    };
    setInterval(tick, 600);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) tick();
    });
  }

  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', () => {
    try {
      mount();
    } catch (e) {
      report(e);
    }
  });
  else {
    try {
      mount();
    } catch (e) {
      report(e);
    }
  }
})();
