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
    if (data.startsWith('fsplus:control:')) {
      onControlState(data.slice('fsplus:control:'.length));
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
  const isNonChatPage = () => /^\/(skills|media|storage|library|mediatheque|open-source|opensource|projects|projets|search|recherche|import|suggestions)(\/|$)/i.test(location.pathname || '');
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
      if (item.tone) line.dataset.tone = item.tone;
      if (item.icon) line.append(U.icon(item.icon, 'fsw-menu-icon'));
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

  const AGENT_ICONS = { plan: 'compass', build: 'hammer', equipe: 'users', codeur: 'code', reviewer: 'eye', testeur: 'flask' };

  function agentItems() {
    return L.AGENT_ORDER.map((id) => ({
      icon: AGENT_ICONS[id] ?? 'tool',
      label: L.AGENTS[id].label,
      hint: FR ? L.AGENTS[id].hintFr : L.AGENTS[id].hintEn,
      active: state.mode === id,
      run: () => setMode(id),
    }));
  }

  function rememberProject(project) {
    if (!project || !project.path) return;
    const list = store.get('recentProjects', []);
    const next = [
      { name: project.name || project.path.split(/[\\/]/).filter(Boolean).pop() || project.path, path: project.path },
      ...(Array.isArray(list) ? list.filter((p) => p && p.path && p.path !== project.path) : []),
    ].slice(0, 5);
    store.set('recentProjects', next);
  }

  async function switchProject(targetPath) {
    if (!targetPath || targetPath === projectPath()) return;
    if (isRunning()) {
      toast(t("Attends la fin de l'action en cours.", 'Wait for the current action to finish.'), 'error');
      return;
    }
    try {
      await window.__TAURI_INTERNALS__.invoke('desktop_tools_update', { patch: { workspace: targetPath } });
      await refreshProject(true);
      await loadRights();
    } catch {
      toast(t('Impossible de basculer vers ce dossier.', 'Could not switch to this folder.'), 'error');
    }
  }

  function projectItems() {
    const items = [
      {
        icon: 'folderOpen',
        label: t('Changer de dossier…', 'Change folder…'),
        hint: projectPath() || t('Aucun dossier choisi', 'No folder chosen'),
        run: () => pickFolder(),
      },
    ];
    const recents = (Array.isArray(store.get('recentProjects', [])) ? store.get('recentProjects', []) : [])
      .filter((p) => p && p.path && p.path !== projectPath())
      .slice(0, 5);
    for (const recent of recents) {
      items.push({
        icon: 'folder',
        label: recent.name,
        hint: recent.path,
        run: () => switchProject(recent.path),
      });
    }
    if (state.project) {
      items.push(
        { icon: 'external', label: t("Afficher dans l'explorateur", 'Show in file manager'), hint: t('Dossier du projet', 'Project folder'), run: () => revealPath('.') },
        { icon: 'copy', label: t('Copier le chemin', 'Copy path'), hint: projectPath(), run: () => copyText(projectPath()) },
        {
          icon: 'reload',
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
    sw.hidden = true;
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
    const colocsBtn = U.button('Colocs', 'fsw-side-link', () => {
      if (colocsOpen()) { leaveColocs(); refresh(); }
      else openColocs();
    });
    colocsBtn.id = 'fsw-mode-colocs';
    colocsBtn.prepend(U.icon('users'));
    const planBtn = U.button('Planifier', 'fsw-side-link', () => {
      if (planOpen()) { leavePlan(); refresh(); }
      else openPlan();
    });
    planBtn.id = 'fsw-mode-plan';
    planBtn.prepend(U.icon('clock'));
    for (const button of [colocsBtn, planBtn]) {
      button.append(U.el('span', 'fsw-side-badge', 'FS Plus'));
    }
    sw.append(chatBtn, workBtn);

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
    const agentIcon = U.icon(AGENT_ICONS[state.mode] ?? 'hammer');
    const agentLabel = U.el('span', 'fsw-chip-label');
    const agentCaret = U.icon('chevron', 'fsw-caret');
    agent.append(agentIcon, agentLabel, agentCaret);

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
    return { bar, chatBtn, workBtn, colocsBtn, planBtn, winter: winterBtn, comp: compBtn, export: exportBtn, project, projectLabel, agent, agentIcon, agentLabel, tabs, git: gitChip, gitLabel, status, statusDot, statusText, stop, dockBtn };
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
      { id: 'activity', label: t('Activité', 'Activity'), icon: 'activity', title: t("Activité de l'IA et des sous-agents", 'AI and sub-agent activity') },
      { id: 'changes', label: t('Modifs', 'Changes'), icon: 'changes', title: t('Fichiers modifiés', 'Modified files') },
      { id: 'files', label: t('Fichiers', 'Files'), icon: 'files', title: t('Fichiers du projet', 'Project files') },
      { id: 'actions', label: 'Actions', icon: 'actions', title: t("Actions de l'IA", 'AI actions') },
      { id: 'agents', label: 'Agents', icon: 'users', title: t('Sous-agents', 'Sub-agents') },
      { id: 'terminal', label: 'Terminal', icon: 'terminal', title: t('Commandes du projet', 'Project commands') },
    ];
    if (!IS_MAC) defs.push({ id: 'browse', label: t('Web', 'Browse'), icon: 'browse', title: t('Navigateur intégré', 'Built-in browser') });
    return defs;
  }

  /// Onglets visibles du panneau, dans l'ordre, pour les raccourcis Alt+1 … Alt+N.
  function dockTabOrder() {
    return tabDefs();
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
    const aiMsg = U.iconButton(
      'sparkles',
      t("Générer un message de commit avec l'IA", 'Generate commit message with AI'),
      () => {
        const files = state.changes.slice(0, 12).map((c) => `${c.state} ${c.path}`).join(', ');
        insertPrompt(
          t(
            `Regarde les changements Git (${files || 'modifications en cours'}) et propose un message de commit court et clair en français.`,
            `Review the Git changes (${files || 'current edits'}) and suggest a short, clear commit message.`
          )
        );
      },
      'fsw-collapse'
    );
    aiMsg.disabled = !hasChanges;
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
    bar.append(input, aiMsg, commit, push, pr, out);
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
      if (!warning) {
        const discard = U.iconButton(
          'undo',
          t('Rejeter les modifications de ce fichier', 'Discard changes to this file'),
          async (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (discard.dataset.confirm !== 'true') {
              discard.dataset.confirm = 'true';
              discard.title = t('Cliquer encore pour confirmer le rejet', 'Click again to confirm discard');
              setTimeout(() => {
                if (discard.dataset.confirm === 'true') {
                  discard.dataset.confirm = '';
                  discard.title = t('Rejeter les modifications de ce fichier', 'Discard changes to this file');
                }
              }, 3500);
              return;
            }
            discard.disabled = true;
            const safe = item.path.replace(/"/g, '\\"');
            const cmd = item.state === '?' || item.state === 'A' ? `git clean -f -- "${safe}"` : `git checkout -- "${safe}"`;
            const res = await gitCapture(cmd);
            if (res.ok) {
              toast(t(`Modifications rejetées : ${name}`, `Discarded: ${name}`), 'ok');
              showChanges();
            } else {
              discard.disabled = false;
              toast(t('Impossible de rejeter ce fichier.', 'Could not discard this file.'), 'error');
            }
          },
          'fsw-collapse fsw-change-discard'
        );
        headLine.append(discard);
      }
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
    const countLabel = actionFilter === 'all' ? `${all.length}` : `${shown.length}/${all.length}`;
    head.append(U.el('b', '', t(`Actions (${countLabel})`, `Actions (${countLabel})`)));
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

  /// Checkpoint par prompt : annule d'un coup toutes les modifications d'un même tour.
  async function undoTurn(turnId) {
    const steps = [...state.steps].reverse().filter((s) => s.turnId === turnId && undoable(s));
    if (!steps.length) {
      toast(t('Aucune modification annulable sur ce tour.', 'No undoable edits in this turn.'));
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
    if (done) toast(t(`Checkpoint restauré (${done} fichier${done > 1 ? 's' : ''}).`, `Checkpoint restored (${done} file${done > 1 ? 's' : ''}).`), 'ok');
    if (failed) toast(t(`${failed} annulation${failed > 1 ? 's' : ''} en échec.`, `${failed} undo${failed > 1 ? 's' : ''} failed.`), 'error');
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
    const scriptsBar = U.el('div', 'fsw-term-scripts');
    scriptsBar.hidden = true;
    term.scriptsBar = scriptsBar;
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
    view.append(toolbar, scriptsBar, out, row);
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

  let termScriptsPath = '';
  async function loadProjectScripts() {
    const bar = term.scriptsBar;
    if (!bar) return;
    const path = projectPath();
    if (!path) {
      termScriptsPath = '';
      bar.hidden = true;
      bar.replaceChildren();
      return;
    }
    if (termScriptsPath === path) return;
    termScriptsPath = path;
    const found = [];
    try {
      const files = await loadFiles(false);
      const set = new Set(files.map((f) => f.toLowerCase()));
      if (set.has('package.json')) {
        try {
          const raw = await native('read', { path: 'package.json' });
          const pkg = JSON.parse(String(raw?.content ?? raw ?? '{}'));
          for (const key of Object.keys(pkg.scripts || {}).slice(0, 5)) {
            found.push({ label: `npm:${key}`, cmd: `npm run ${key}` });
          }
        } catch {}
      }
      if (set.has('cargo.toml')) {
        found.push({ label: 'cargo build', cmd: 'cargo build' }, { label: 'cargo test', cmd: 'cargo test' });
      }
      if (set.has('build.ps1')) {
        found.push({ label: 'build.ps1', cmd: 'powershell -ExecutionPolicy Bypass -File .\\build.ps1 -SkipTests' });
      }
      if (set.has('makefile')) {
        found.push({ label: 'make', cmd: 'make' });
      }
    } catch {}
    if (projectPath() !== path) return;
    bar.replaceChildren();
    if (!found.length) {
      bar.hidden = true;
      return;
    }
    for (const sc of found.slice(0, 7)) {
      const btn = U.button('', 'fsw-term-script', () => startRun(sc.cmd), { title: sc.cmd });
      btn.append(U.icon('play'), U.el('span', '', sc.label));
      bar.append(btn);
    }
    bar.hidden = false;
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
    loadProjectScripts();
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
    if (failed) {
      const fixBtn = U.button('', 'fsw-term-fix', () => {
        const tail = L.clip((entry.text || '').trim().slice(-1800), 1800);
        insertPrompt(
          t(
            `Cette commande a échoué : \`${entry.command}\`\n\nSortie d'erreur :\n\`\`\`\n${tail || entry.foot.textContent}\n\`\`\`\nAnalyse la cause et corrige le problème.`,
            `This command failed: \`${entry.command}\`\n\nError output:\n\`\`\`\n${tail || entry.foot.textContent}\n\`\`\`\nAnalyze the root cause and fix it.`
          )
        );
      });
      fixBtn.append(U.icon('sparkles'), U.el('span', '', t("Corriger avec l'IA", 'Fix with AI')));
      entry.foot.append(fixBtn);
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
    if (op === 'open') {
      browse.placed = '';
      placeBrowse();
    }
    try {
      await native(op, data, 'browse');
      if (op === 'open') {
        browse.placed = '';
        placeBrowse();
      }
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

  function insertPrompt(promptText) {
    const f = field() || [...document.querySelectorAll(FIELDS)].find((el) => !el.closest('[role=dialog]'));
    if (!f) {
      copyText(promptText);
      toast(t('Prompt copié dans le presse-papiers.', 'Prompt copied to clipboard.'), 'info');
      return;
    }
    f.focus();
    document.execCommand('insertText', false, promptText);
  }

  function customTemplates() {
    const raw = store.get('customCommands', []);
    return Array.isArray(raw) ? raw.filter((x) => x && typeof x.id === 'string' && typeof x.text === 'string') : [];
  }

  function openTemplatesDialog() {
    if (document.querySelector('.fsw-tpl-overlay')) return;
    const overlay = U.el('div', 'fsw-tpl-overlay');
    const dlg = U.el('div', 'fsw-tpl-dlg');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-label', t('Templates de commandes /', 'Custom / templates'));
    const close = () => overlay.remove();
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    const head = U.el('div', 'fsw-view-head');
    head.append(U.el('b', '', t('Commandes / personnalisées', 'Custom / commands')), U.iconButton('close', t('Fermer', 'Close'), close, 'fsw-collapse'));
    const form = U.el('form', 'fsw-tpl-form');
    const idInput = U.el('input', 'fsw-input');
    idInput.placeholder = t('Nom (ex. fix, tp, review)', 'Name (e.g. fix, review)');
    const textInput = U.el('textarea', 'fsw-input');
    textInput.rows = 3;
    textInput.placeholder = t('Texte du prompt inséré quand tu tapes /nom…', 'Prompt text inserted when typing /name…');
    const saveBtn = U.button(t('Ajouter le template', 'Add template'), 'fsw-btn fsw-btn-primary', null);
    saveBtn.type = 'submit';
    form.append(idInput, textInput, saveBtn);
    const listBox = U.el('div', 'fsw-tpl-list');
    const renderList = () => {
      listBox.replaceChildren();
      const list = customTemplates();
      if (!list.length) {
        listBox.append(U.note(t('Aucun template personnalisé. Ajoute ton premier raccourci ci-dessus.', 'No custom template yet.')));
        return;
      }
      for (const tpl of list) {
        const row = U.el('div', 'fsw-tpl-row');
        const copy = U.el('div', '');
        copy.append(U.el('b', '', `/${tpl.id}`), U.el('p', '', L.clip(tpl.text, 90)));
        const del = U.iconButton('trash', t('Supprimer', 'Delete'), () => {
          store.set('customCommands', customTemplates().filter((x) => x.id !== tpl.id));
          renderList();
        }, 'fsw-collapse');
        row.append(copy, del);
        listBox.append(row);
      }
    };
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = idInput.value.trim().toLowerCase().replace(/^\/+/, '').replace(/[^a-z0-9_-]/g, '');
      const text = textInput.value.trim();
      if (!id || !text) return;
      const next = [...customTemplates().filter((x) => x.id !== id), { id, text }];
      store.set('customCommands', next);
      idInput.value = '';
      textInput.value = '';
      renderList();
      toast(t(`Commande /${id} enregistrée.`, `Command /${id} saved.`), 'ok');
    });
    renderList();
    dlg.append(head, form, listBox);
    overlay.append(dlg);
    document.body.append(overlay);
    idInput.focus();
  }

  const COMMANDS = [
    { id: 'dossier', icon: 'folderOpen', hintFr: 'Changer de dossier de travail', hintEn: 'Change working folder', run: () => pickFolder() },
    { id: 'changes', icon: 'changes', hintFr: 'Voir les fichiers modifiés', hintEn: 'See modified files', run: () => setDock(true, 'changes') },
    { id: 'files', icon: 'files', hintFr: 'Voir les fichiers du projet', hintEn: 'See project files', run: () => setDock(true, 'files') },
    { id: 'actions', icon: 'actions', hintFr: "Voir les actions de l'IA", hintEn: 'See AI actions', run: () => setDock(true, 'actions') },
    { id: 'agents', icon: 'users', hintFr: 'Suivre les sous-agents en direct (Équipe)', hintEn: 'Watch live sub-agents (Team)', run: () => { if (state.mode !== 'equipe') setMode('equipe'); setDock(true, 'agents'); } },
    { id: 'terminal', icon: 'terminal', hintFr: 'Ouvrir le terminal du projet', hintEn: 'Open project terminal', run: () => setDock(true, 'terminal') },
    { id: 'browse', icon: 'browse', hintFr: 'Ouvrir le navigateur intégré', hintEn: 'Open built-in browser', mac: false, run: () => setDock(true, 'browse') },
    { id: 'annuler', icon: 'undo', hintFr: 'Annuler la dernière modification', hintEn: 'Undo the last edit', run: () => undoLast() },
    { id: 'nouveau', icon: 'plus', hintFr: 'Nouvelle session', hintEn: 'New session', run: () => go(state.home) },
    { id: 'templates', icon: 'bookmark', hintFr: 'Gérer tes commandes / personnalisées', hintEn: 'Manage custom / commands', run: () => openTemplatesDialog() },
    { id: 'sculta', icon: 'box', hintFr: 'Modéliser une pièce 3D avec Sculta (MCP)', hintEn: 'Model a 3D part with Sculta (MCP)', text: 'Utilise le serveur MCP Sculta pour modéliser cette pièce 3D, vérifier sa géométrie et exporter un aperçu PNG + fichier GLB/STEP : ' },
    { id: 'openpencil', icon: 'penTool', hintFr: 'Créer ou éditer une maquette avec OpenPencil (MCP)', hintEn: 'Design or edit mockups with OpenPencil (MCP)', text: 'Utilise le serveur MCP OpenPencil pour créer/modifier cette maquette (.fig) et exporter le rendu : ' },
    { id: 'office', icon: 'fileSpreadsheet', hintFr: 'Créer ou éditer Word/Excel/PowerPoint via OfficeCLI', hintEn: 'Edit Word/Excel/PowerPoint via OfficeCLI', text: 'Utilise OfficeCLI (`officecli`) dans le terminal pour lire, créer ou modifier ce document Office (.docx / .xlsx / .pptx) : ' },
    { id: 'commit', icon: 'branch', hintFr: 'Demander un commit', hintEn: 'Ask for a commit', text: 'Regarde les changements Git, propose un message, puis crée le commit après mon accord.' },
    { id: 'tests', icon: 'flask', hintFr: 'Demander les tests', hintEn: 'Ask for tests', text: 'Lance les tests du projet et explique les échecs.' },
    { id: 'explique', icon: 'info', hintFr: 'Demander une présentation du projet', hintEn: 'Ask for a project overview', text: 'Explique la structure de ce projet et par où commencer.' },
  ];

  async function suggest() {
    if (!ui || !isWork()) return;
    const f = field();
    if (!f || document.activeElement !== f) {
      if (menu?.kind === 'type') closeMenu();
      return;
    }
    const text = textBefore(f);
    const command = /^\/([\p{L}0-9_-]*)$/u.exec(text);
    if (command) {
      const wanted = command[1].toLowerCase();
      const items = [
        ...L.AGENT_ORDER.map((id) => ({
          id,
          icon: AGENT_ICONS[id] ?? 'tool',
          hint: FR ? L.AGENTS[id].hintFr : L.AGENTS[id].hintEn,
          run: () => setMode(id),
        })),
        ...customTemplates().map((tpl) => ({
          id: tpl.id,
          icon: 'bookmark',
          hint: L.clip(tpl.text, 64),
          text: tpl.text,
        })),
        ...COMMANDS.filter((c) => c.mac !== false || !IS_MAC),
      ]
        .filter((c) => c.id.startsWith(wanted))
        .map((c) => ({
          icon: c.icon,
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

  function syncComposerModes() {
    const buttons = document.querySelectorAll('main button, .app-composer-bar button, .app-composer button');
    const model = Array.from(buttons).find((button) =>
      [button.getAttribute('aria-label'), button.title].some((label) => /^(?:modèles?|models?)\s*:/i.test(label ?? '')),
    );
    if (!model || !model.parentElement) {
      ui.composerModes?.remove();
      placeWorkToolbar(null);
      return;
    }

    if (!ui.composerModes) {
      const modes = U.el('div', 'fsw-input-modes');
      modes.setAttribute('role', 'group');
      modes.setAttribute('aria-label', t('Mode de conversation', 'Conversation mode'));
      modes.append(
        U.button('Chat', 'fsw-input-mode', () => { if (isWork()) setMode('off'); }),
        U.button('Work', 'fsw-input-mode', () => { if (!isWork()) activateWork(); }),
      );
      ui.composerModes = modes;
    }
    const modes = ui.composerModes;
    if (modes.nextElementSibling !== model) model.before(modes);
    placeWorkToolbar(model);
    const work = isWork();
    const chatPressed = String(!work);
    if (modes.firstElementChild.getAttribute('aria-pressed') !== chatPressed) {
      modes.firstElementChild.setAttribute('aria-pressed', chatPressed);
      modes.lastElementChild.setAttribute('aria-pressed', String(work));
    }
  }

  function placeWorkToolbar(model) {
    const { bar, project, agent, tabs, dockBtn, git } = ui.top;
    let surface = model?.parentElement;
    while (surface && !surface.matches('main, body') && !surface.querySelector(FIELDS)) {
      surface = surface.parentElement;
    }
    const show = surface && !surface.matches('main, body') && isWork() && !colocsOpen() && !planOpen();
    if (!show) {
      if (ui.workToolbar) {
        git.before(project, agent, tabs);
        bar.append(dockBtn);
        ui.workToolbar.remove();
        ui.workToolbar = null;
      }
      return;
    }
    if (!ui.workToolbar) {
      const toolbar = U.el('div', 'fsw-work-context');
      toolbar.setAttribute('role', 'group');
      toolbar.setAttribute('aria-label', t('Espace de travail', 'Workspace'));
      toolbar.append(project, agent, tabs, dockBtn);
      ui.workToolbar = toolbar;
    }
    if (ui.workToolbar.parentElement !== surface) surface.prepend(ui.workToolbar);
  }

  function syncSidebarModes() {
    syncSidebarCustomization();
    const side = document.querySelector('[data-sidebar="sidebar"]');
    const plus = Array.from(side?.querySelectorAll('button[aria-haspopup="menu"]') ?? [])
      .find((button) => /^(?:plus|more)$/i.test(button.textContent.trim()));
    const item = plus?.closest('li');
    if (!item) {
      ui.sideModes?.remove();
      return;
    }

    if (!ui.sideModes) {
      const wrapper = U.el('li', 'fsw-side-modes');
      wrapper.append(ui.top.colocsBtn, ui.top.planBtn);
      ui.sideModes = wrapper;
    }
    if (ui.sideModes.nextElementSibling !== item) item.before(ui.sideModes);
    ui.top.colocsBtn.hidden = !sidebarModeVisible('colocs');
    ui.top.planBtn.hidden = !sidebarModeVisible('plan');
    ui.sideModes.hidden = ui.top.colocsBtn.hidden && ui.top.planBtn.hidden;
  }

  function sidebarModeVisible(id) {
    return store.get(`sidebar-${id}`, store.get('side-modes', true)) !== false;
  }

  function syncSidebarCustomization() {
    const dialogs = document.querySelectorAll('[role="dialog"], dialog[open]');
    for (const dialog of dialogs) {
      if (dialog.querySelector('[data-settings-scroll], .fsw-side-custom')) continue;
      const heading = document.getElementById(dialog.getAttribute('aria-labelledby') || '')
        || dialog.querySelector('h1, h2, [role="heading"]');
      const title = (heading?.textContent || dialog.getAttribute('aria-label') || '').trim();
      if (!/personnaliser|personnalisation|customi[sz]e|customi[sz]ation/i.test(title)) continue;
      const nativeOptions = dialog.querySelector('[role="switch"], [role="checkbox"], input[type="checkbox"]');
      const sidebarTitle = /barre latérale|sidebar|navigation|raccourcis|shortcuts/i.test(title);
      if (!sidebarTitle && !(ui.sidebarCustomizeUntil > Date.now() && nativeOptions)) continue;

      const group = U.el('fieldset', 'fsw-side-custom');
      const legend = U.el('legend', '', t('Raccourcis de la barre latérale', 'Sidebar shortcuts'));
      legend.append(U.el('span', 'fsw-settings-badge', 'FS PLUS'));
      group.append(legend);
      for (const [id, label, close] of [
        ['colocs', 'Colocs', leaveColocs],
        ['plan', t('Planifier', 'Planner'), leavePlan],
      ]) {
        const row = U.el('div', 'fsw-side-custom-row');
        const check = U.button('', 'lg-switch fsw-settings-switch', () => {
          const visible = !sidebarModeVisible(id);
          store.set(`sidebar-${id}`, visible);
          check.setAttribute('aria-checked', String(visible));
          if (!visible) close();
          refresh();
        });
        check.setAttribute('role', 'switch');
        check.setAttribute('aria-label', label);
        check.setAttribute('aria-checked', String(sidebarModeVisible(id)));
        row.append(U.el('span', '', label), check);
        group.append(row);
      }
      const buttons = Array.from(dialog.querySelectorAll('button'));
      const done = buttons.find((button) => /^(?:terminé|done)$/i.test(button.textContent.trim()));
      const reset = buttons.find((button) => /^(?:réinitialiser|reset)$/i.test(button.textContent.trim()));
      let actionRow = done?.parentElement;
      while (actionRow && actionRow !== dialog && reset && !actionRow.contains(reset)) {
        actionRow = actionRow.parentElement;
      }
      const footer = dialog.querySelector('[data-slot="dialog-footer"]')
        || (actionRow !== dialog ? actionRow : done);
      dialog.setAttribute('data-fsw-sidebar-customize', '');
      if (footer) footer.before(group);
      else dialog.append(group);
    }
  }

  function syncMcpSettingsEntry() {
    const scroll = document.querySelector('[role="dialog"] [data-settings-scroll]');
    const dialog = scroll?.closest('[role="dialog"]');
    if (!dialog) return;
    for (const nav of dialog.querySelectorAll('nav')) {
      const controls = nav.querySelector('[data-fs-tab="control"]');
      if (controls && !controls.querySelector('.fsw-settings-badge')) {
        controls.append(U.el('span', 'fsw-settings-badge', 'FS PLUS'));
      }
      const reference = controls || Array.from(nav.querySelectorAll('button')).find(
        (button) => /^(?:apparence|appearance)$/i.test(button.textContent.trim()),
      );
      if (!reference || nav.querySelector('[data-fsw-mcp-settings]')) continue;
      if (Array.from(nav.querySelectorAll('button, a')).some((node) => {
        const first = node.querySelector('span')?.textContent?.trim() || node.textContent.trim();
        return /^MCP(?:\b|ACC|EAR)/i.test(first);
      })) continue;
      const entry = U.button('', reference.className, () => {
        document.querySelector('[data-fsw-mcp-settings-page]')?.remove();
        const page = U.el('div', 'fsw-mcp-settings-page');
        page.setAttribute('data-fsw-mcp-settings-page', '');
        entry.setAttribute('aria-pressed', 'true');
        page.append(U.el('h2', '', 'MCP'));
        const apps = U.el('section', '');
        apps.append(U.el('p', 'text-muted-foreground text-xs uppercase', 'Apps'), U.el('div', ''));
        const local = U.el('div', '');
        local.setAttribute('data-fsw-mcp-local-anchor', '');
        page.append(apps, local);
        scroll.append(page);
        oaPlace();
        mcpCfgPlace();
      });
      entry.setAttribute('data-fsw-mcp-settings', '');
      entry.setAttribute('aria-pressed', 'false');
      entry.append(U.icon('branch', 'size-4 shrink-0'), U.el('span', '', 'MCP'), U.el('span', 'fsw-settings-badge', 'FS PLUS'));
      reference.after(entry);
    }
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
    const open = isWork() && !colocsOpen() && !planOpen() && !isNonChatPage() && state.dockOpen;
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
    const nonChat = isNonChatPage();
    if (isWork() && !nonChat) root.setAttribute('data-fsp-work', 'work');
    else root.removeAttribute('data-fsp-work');
    const colocs = colocsOpen();
    const plan = planOpen();
    if (colocs) root.setAttribute('data-fsp-colocs', '');
    else root.removeAttribute('data-fsp-colocs');
    if (plan) root.setAttribute('data-fsp-plan', '');
    else root.removeAttribute('data-fsp-plan');
    applyDockWidth();
    applyDockState();
    const showAgents = state.mode === 'equipe' || team.list.length > 0;
    const agentsTab = ui.dock.tabs.querySelector('.fsw-dtab[data-tab=agents]');
    if (agentsTab) agentsTab.hidden = !showAgents;
    if (!showAgents && state.dockTab === 'agents') state.dockTab = 'activity';

    const work = isWork() && !colocs && !plan && !nonChat;
    ui.top.chatBtn.setAttribute('aria-pressed', String(!work && !colocs && !plan));
    ui.top.workBtn.setAttribute('aria-pressed', String(work));
    ui.top.colocsBtn.setAttribute('aria-pressed', String(colocs));
    ui.top.planBtn.setAttribute('aria-pressed', String(plan));
    ui.top.chatBtn.dataset.on = String(!work && !colocs && !plan);
    ui.top.workBtn.dataset.on = String(work);
    ui.top.colocsBtn.dataset.on = String(colocs);
    ui.top.planBtn.dataset.on = String(plan);
    syncSidebarModes();
    ui.top.project.hidden = !work;
    ui.top.agent.hidden = !work;
    ui.top.tabs.hidden = !work;
    ui.top.projectLabel.textContent = state.project ? state.project.name : t('Choisir un dossier', 'Choose folder');
    ui.top.project.title = state.project ? state.project.path : t("Dossier de travail de l'IA", 'AI working folder');
    const teamSuffix = state.mode === 'equipe' && state.role !== 'orchestrateur' ? ` · ${L.ROLES[state.role]?.label ?? state.role}` : '';
    const label = work ? `${agentName()}${teamSuffix}` : '';
    const nextAgentIcon = AGENT_ICONS[state.mode] ?? 'hammer';
    if (ui.top.agent.dataset.icon !== nextAgentIcon) {
      ui.top.agent.dataset.icon = nextAgentIcon;
      const svg = U.icon(nextAgentIcon);
      ui.top.agentIcon.replaceWith(svg);
      ui.top.agentIcon = svg;
    }
    ui.top.agentLabel.textContent = label;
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
    drawAccess();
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
    if (value === 'off') {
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
    syncComposerModes();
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
    if (project) rememberProject(project);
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
    await loadRights();
  }

  // --- Accueil : dossier, droits de l'IA et contrôle du PC sous la zone de saisie ---------------

  // Mêmes réglages que Paramètres > Ordinateur et Paramètres > Contrôle du PC. L'état vient toujours
  // de l'application ou du composant natif, jamais d'une copie locale.
  const access = { rights: null, control: '', confirm: false, at: 0, asked: false, bar: null };

  const RIGHTS = [
    { id: 'ask', icon: 'shieldQuestion', patch: { enabled: true, edits: 'ask', commands: 'ask' }, label: ['Demander à chaque fois', 'Ask every time'], hint: ['Ton accord avant chaque modification et commande', 'Your approval before each edit and command'] },
    { id: 'edits', icon: 'filePen', patch: { enabled: true, edits: 'auto', commands: 'ask' }, label: ['Modifier les fichiers', 'Edit files'], hint: ['Ton accord seulement avant les commandes', 'Your approval only before commands'] },
    { id: 'auto', icon: 'shieldAlert', tone: 'warn', patch: { enabled: true, edits: 'auto', commands: 'auto' }, label: ['Tout autoriser', 'Allow everything'], hint: ['Modifie et lance des commandes sans demander', 'Edits and runs commands without asking'] },
    { id: 'nocmd', icon: 'shieldCheck', patch: { enabled: true, edits: 'ask', commands: 'off' }, label: ['Sans commandes', 'No commands'], hint: ['Accord avant chaque modification, aucune commande', 'Approval before each edit, no commands'] },
    { id: 'off', icon: 'shieldOff', tone: 'danger', patch: { enabled: false }, label: ["Couper l'accès", 'Turn access off'], hint: ["L'IA ne voit plus ton dossier", 'The AI no longer sees your folder'] },
  ];
  const pickLang = (pair) => t(pair[0], pair[1]);
  const matches = (rights, patch) => Boolean(rights) && Object.entries(patch).every(([key, value]) => rights[key] === value);
  const currentRights = () => RIGHTS.find((r) => matches(access.rights, r.patch));

  async function loadRights() {
    access.at = Date.now();
    try {
      const value = await window.__TAURI_INTERNALS__.invoke('desktop_tools_settings');
      access.rights = value && typeof value.enabled === 'boolean' ? value : null;
    } catch {
      access.rights = null;
    }
    drawAccess();
  }

  async function setRights(choice) {
    if (isRunning()) {
      toast(t("Attends la fin de l'action en cours.", 'Wait for the current action to finish.'), 'error');
      return;
    }
    try {
      await window.__TAURI_INTERNALS__.invoke('desktop_tools_update', { patch: choice.patch });
    } catch (e) {
      report(`droits du dossier : ${e?.message ?? e}`);
    }
    await loadRights();
    if (matches(access.rights, choice.patch)) toast(t(`Droits : ${choice.label[0]}`, `Access: ${choice.label[1]}`), 'ok');
    else toast(t('Droits non modifiés : Paramètres > Ordinateur.', 'Access not changed: Settings > Computer.'), 'error');
  }

  function postControl(command) {
    try {
      window.chrome.webview.postMessage(`fsplus:control:${command}`);
    } catch {
      // Pont absent : le bouton reste masqué.
    }
  }

  const controlLog = [];

  function pushControlLog(label) {
    controlLog.unshift({ at: Date.now(), label });
    if (controlLog.length > 12) controlLog.length = 12;
    if (ui && state.dockOpen && state.dockTab === 'activity') renderActivity();
  }

  /// État natif : `<off|asking|ready|stopped>|<confirmation 0 ou 1>`.
  function onControlState(value) {
    const [status, confirm] = value.split('|');
    const prevStatus = access.control;
    const prevConfirm = access.confirm;
    access.control = status;
    access.confirm = confirm === '1';
    if (prevStatus && prevStatus !== status) {
      const labels = {
        ready: t('Contrôle du PC activé', 'PC control enabled'),
        asking: t('Confirmation demandée', 'Confirmation requested'),
        off: t('Contrôle du PC désactivé', 'PC control disabled'),
        stopped: t('Contrôle du PC arrêté', 'PC control stopped'),
      };
      pushControlLog(labels[status] || status);
    } else if (prevStatus && prevConfirm !== access.confirm) {
      pushControlLog(access.confirm ? t('Confirmation avant chaque geste : activée', 'Confirm each action: on') : t('Confirmation avant chaque geste : désactivée', 'Confirm each action: off'));
    }
    drawAccess();
  }

  function rightsItems() {
    const active = currentRights();
    return RIGHTS.map((r) => ({ icon: r.icon, tone: r.tone, label: pickLang(r.label), hint: pickLang(r.hint), active: r === active, run: () => setRights(r) }));
  }

  function controlItems() {
    const on = access.control === 'ready';
    return [
      { icon: 'monitorCheck', tone: 'on', label: t('Activé', 'On'), hint: t("L'IA voit l'écran et agit quand tu le demandes", 'The AI sees the screen and acts when you ask'), active: on, run: () => { if (!on) postControl('on'); } },
      { icon: 'monitorOff', label: t('Désactivé', 'Off'), hint: t("L'IA ne peut pas toucher au PC", 'The AI cannot touch the PC'), active: !on, run: () => postControl('off') },
      {
        icon: 'hand',
        label: t('Confirmer chaque geste', 'Confirm each action'),
        hint: access.confirm ? t('Oui : une question avant chaque clic', 'Yes: a prompt before each click') : t('Non : agit sans redemander', 'No: acts without asking again'),
        active: access.confirm,
        run: () => postControl(access.confirm ? 'noconfirm' : 'confirm'),
      },
    ];
  }

  function buildAccessBar() {
    const bar = U.el('div', 'fsw-access');
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', t("Accès de l'IA à ton PC", 'AI access to your PC'));
    const chip = (key, iconName, action) => {
      const btn = U.button('', 'fsw-access-chip', () => action(btn));
      btn.dataset.key = key;
      btn.append(U.icon(iconName), U.el('span', ''));
      if (key !== 'folder') btn.append(U.icon('chevron', 'fsw-access-caret'));
      bar.append(btn);
      return btn;
    };
    const folder = chip('folder', 'folder', () => pickFolder());
    const rights = chip('rights', 'shield', (btn) => toggleMenu(rightsItems(), 'rights', btn));
    const control = chip('control', 'monitor', (btn) => toggleMenu(controlItems(), 'control', btn));
    return { bar, folder, rights, control };
  }

  function drawAccess() {
    if (!access.bar) return;
    const { folder, rights, control } = access.bar;
    const set = (btn, text, title, tone = '', iconName = '') => {
      const span = btn.querySelector('span');
      if (span.textContent !== text) span.textContent = text;
      if (iconName && btn.dataset.icon !== iconName) {
        btn.dataset.icon = iconName;
        const oldSvg = btn.querySelector(':scope > svg:first-child');
        if (oldSvg) oldSvg.replaceWith(U.icon(iconName));
      }
      btn.title = title;
      btn.dataset.tone = tone;
    };
    const r = access.rights;
    // En mode Work, le dossier est déjà affiché dans la barre intégrée à la zone de saisie.
    folder.hidden = !r || isWork();
    rights.hidden = !r;
    if (r) {
      const path = String(r.workspace ?? '').replace(/^\\\\\?\\(?:UNC\\)?/, '');
      const name = path.split(/[\\/]/).filter(Boolean).pop();
      set(folder, name || t('Choisir un dossier', 'Choose folder'), path || t("Dossier de travail de l'IA", 'AI working folder'));
      const now = currentRights();
      const label = now?.id === 'off' ? t('Accès coupé', 'Access off') : now ? pickLang(now.label) : t('Droits personnalisés', 'Custom access');
      const tone = now?.tone ?? '';
      set(rights, label, t("Droits de l'IA sur ce dossier", 'AI access to this folder'), tone, now?.icon ?? 'shield');
    }
    control.hidden = !access.control;
    const states = {
      ready: t('Contrôle PC activé', 'PC control on'),
      asking: t('Contrôle PC : réponds à la fenêtre', 'PC control: answer the dialog'),
    };
    const controlIcon = access.control === 'ready' ? 'monitorCheck' : access.control === 'asking' ? 'monitorDot' : 'monitorOff';
    const controlTone = access.control === 'ready' ? 'on' : access.control === 'asking' ? 'warn' : '';
    set(control, states[access.control] ?? t('Contrôle PC désactivé', 'PC control off'), t('Contrôle du PC', 'PC control'), controlTone, controlIcon);
  }

  /// Posée sous la zone de saisie sans changer sa taille ; masquée hors accueil ou sans place.
  function syncAccessBar() {
    const wrap = isHome() && !colocsOpen() && !planOpen() ? document.querySelector('.app-composer-bar') : null;
    if (!wrap || !wrap.style.transform) {
      access.bar?.bar.remove();
      return;
    }
    if (!access.bar) access.bar = buildAccessBar();
    if (access.bar.bar.parentElement !== wrap) {
      wrap.append(access.bar.bar);
      access.at = 0;
      drawAccess();
    }
    if (!access.asked && hasBridge()) {
      access.asked = true;
      postControl('status');
    }
    if (Date.now() - access.at > 5000) loadRights();
  }

  // --- Actions de l'IA : enregistrement, outils, messages ---------------------------------------

  let stepSerial = 0;
  let autoShown = false;
  const newStepId = () => `${Date.now().toString(36)}-${++stepSerial}`;

  function record(name, args, who, agentKey) {
    const step = {
      id: newStepId(),
      turnId: turn.id || 0,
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
    const origAgentId = Number.isFinite(body?.agentId) ? body.agentId : 0;
    if (origAgentId) team.lastAgentId = origAgentId;
    // Continuation d'outils dans le même tour : garde le modèle routé pour cohérence.
    if (Array.isArray(body.toolResults) && body.toolResults.length) {
      if (isWork() && isAutoRoute() && team.turnAgentId && body.agentId !== team.turnAgentId) {
        body.agentId = team.turnAgentId;
        return { ...options, body: JSON.stringify(body), __fspOrigAgentId: origAgentId };
      }
      return options;
    }
    const fieldName = target.field;
    if (typeof body[fieldName] !== 'string' || !body[fieldName]) return options;
    const rawText = body[fieldName];
    // Nouveau message de la personne : la tâche reprend, le rôle repart de l'orchestrateur.
    if (teamRunning() > 0) stopTeam();
    state.stopped = false;
    state.role = 'orchestrateur';
    state.toolsMissing = L.toolsMissingFor(state.mode, body);
    if (isWork()) refreshProject(false);
    let modified = false;
    let routedOrigId = 0;
    if (isWork() && isAutoRoute() && L.pickTaskModel) {
      const picked = L.pickTaskModel(rawText, state.mode, state.role, getModelFamily());
      if (picked && picked.id) {
        routedOrigId = origAgentId;
        body.agentId = picked.id;
        team.turnAgentId = picked.id;
        team.lastRouted = { ...picked, task: L.clip(rawText.replace(/\s+/g, ' ').trim(), 80), at: Date.now() };
        modified = true;
      }
    } else {
      team.turnAgentId = 0;
      const known = L.modelById?.(origAgentId);
      if (known) team.lastRouted = { ...known, reason: t('Choix manuel', 'Manual pick'), task: L.clip(rawText.replace(/\s+/g, ' ').trim(), 80), at: Date.now() };
    }
    refresh();
    if (state.dockOpen && state.dockTab === 'agents') renderTeam();
    const previous = told.get(target.key) ?? 'off';
    if (L.shouldInject(state.mode, previous, state.toolsMissing)) {
      told.set(target.key, state.mode);
      body[fieldName] += L.NOTES[state.mode];
      modified = true;
    }
    const isApproval = /^(ok|oui|go|vas-?y|lance|approuv|valid|parfait|continue|ex[ée]cute|fais-?le|yes|proceed)\b/i.test(rawText.trim());
    if (isWork() && isPlanFirst() && state.mode !== 'plan' && !isApproval && fieldName === 'initialContent' && L.PLAN_FIRST_NOTE) {
      body[fieldName] += L.PLAN_FIRST_NOTE;
      modified = true;
    }
    if (!modified) return options;
    const out = { ...options, body: JSON.stringify(body) };
    if (routedOrigId) out.__fspOrigAgentId = routedOrigId;
    return out;
  }

  // --- Activité : chrono de travail et fil en direct --------------------------------------------

  const activity = { grace: 0, ticker: 0, idleAt: 0 };
  const turn = { id: 0, startedAt: 0, endedAt: 0 };
  let chatPending = 0;
  const activityBusy = () => isRunning() || teamRunning() > 0 || chatPending > 0;
  // Travail encore affiché pendant la courte pause qui précède la fin du tour.
  const activityWorking = () => activityBusy() || Boolean(activity.grace && turn.startedAt && !turn.endedAt);

  function playDoneChime() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const now = ctx.currentTime;
      [523.25, 659.25].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, now + i * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.06, now + i * 0.11 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.11 + 0.24);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + i * 0.11);
        osc.stop(now + i * 0.11 + 0.26);
      });
      setTimeout(() => ctx.close?.().catch?.(() => {}), 700);
    } catch {
      // Audio bloqué ou indisponible.
    }
  }

  function notifyTurnDone(elapsed) {
    if (elapsed < 5000 || !document.hidden) return;
    playDoneChime();
    const dur = L.formatElapsed(elapsed);
    const title = t('FS Plus — Tâche terminée', 'FS Plus — Task finished');
    const body = t(`L'IA a terminé en ${dur}.`, `The AI finished in ${dur}.`);
    try {
      if (typeof Notification === 'function' && Notification.permission === 'granted') {
        new Notification(title, { body, silent: true });
        return;
      }
    } catch {
      // Fallback toast.
    }
    toast(body, 'ok');
  }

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
    turn.id++;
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
        turn.id++;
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
        notifyTurnDone(turn.endedAt - turn.startedAt);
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
    const origAgentId = options?.__fspOrigAgentId || 0;
    const cleanOpts = origAgentId ? { ...options } : options;
    if (cleanOpts && '__fspOrigAgentId' in cleanOpts) delete cleanOpts.__fspOrigAgentId;
    let answer;
    try {
      answer = prevFetch.call(window, input, cleanOpts).then((res) => {
        // Si le modèle auto-routé est refusé (400/403/429), retente proprement avec le modèle d'origine.
        if (!res.ok && origAgentId && [400, 403, 429].includes(res.status) && body) {
          team.turnAgentId = origAgentId;
          const fallbackBody = { ...body, agentId: origAgentId };
          const known = L.modelById?.(origAgentId);
          if (known) team.lastRouted = { ...known, reason: t('Repli automatique', 'Auto fallback'), at: Date.now() };
          refresh();
          return prevFetch.call(window, input, { ...cleanOpts, body: JSON.stringify(fallbackBody) });
        }
        return res;
      });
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

  const recentAdaptedFiles = new Map();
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
    let adaptedEntry = null;
    if (options?.body instanceof FormData && recentAdaptedFiles.size) {
      try {
        for (const [, val] of options.body.entries()) {
          if (val && typeof val === 'object' && val.name && recentAdaptedFiles.has(val.name)) {
            adaptedEntry = recentAdaptedFiles.get(val.name);
            break;
          }
        }
      } catch {}
    }
    const resPromise = prevFetch.apply(window, arguments);
    if (adaptedEntry) {
      const entry = adaptedEntry;
      resPromise.then((res) => {
        if (res && res.ok) {
          recentAdaptedFiles.delete(entry.safeName);
          return;
        }
        if (insertAdaptedIntoComposer(entry)) {
          recentAdaptedFiles.delete(entry.safeName);
          toast(t("Upload refusé par le serveur : contenu collé dans le message.", 'Upload rejected by server: content pasted into message.'), 'info');
        }
      }).catch(() => {
        if (insertAdaptedIntoComposer(entry)) {
          recentAdaptedFiles.delete(entry.safeName);
          toast(t("Upload refusé par le serveur : contenu collé dans le message.", 'Upload rejected by server: content pasted into message.'), 'info');
        }
      });
    }
    if (typeof url === 'string' && url.includes('api.francestudent.org') && /\/(agents|models)(\?|$)/i.test(url)) {
      resPromise.then((res) => {
        if (!res?.ok) return;
        res.clone().json().then((payload) => {
          const list = Array.isArray(payload) ? payload : (Array.isArray(payload?.agents) ? payload.agents : Array.isArray(payload?.models) ? payload.models : Array.isArray(payload?.data) ? payload.data : null);
          if (list && L.registerModels?.(list) > 0) {
            if (state.dockOpen && state.dockTab === 'agents') renderTeam();
            refresh();
          }
        }).catch(() => {});
      }).catch(() => {});
    }
    return resPromise;
  };

  // --- Multi-agent : sous-agents de l'équipe ---------------------------------------------------
  // En mode Équipe, l'orchestrateur lance des sous-agents (fswork agent) qui travaillent en
  // parallèle, chacun avec sa propre conversation et les droits de son rôle. Les appels au
  // modèle passent par l'API de l'application (jeton de la session) ; la conversation temporaire
  // de chaque sous-agent est supprimée dès qu'il a fini.

  const team = { list: [], serial: 0, lastAgentId: 0, turnAgentId: 0, lastRouted: null, draftRole: 'auto', draftTask: '', plan: null, timer: 0, ticker: 0 };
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

  const AUTO_ROUTE_KEY = 'fsplus.work.autoRoute';
  const MODEL_FAMILY_KEY = 'fsplus.work.modelFamily';
  const PLAN_FIRST_KEY = 'fsplus.work.planFirst';
  const isAutoRoute = () => {
    try {
      return localStorage.getItem(AUTO_ROUTE_KEY) !== '0';
    } catch {
      return true;
    }
  };
  const isPlanFirst = () => {
    try {
      return localStorage.getItem(PLAN_FIRST_KEY) !== '0';
    } catch {
      return true;
    }
  };
  const setPlanFirst = (on) => {
    try {
      localStorage.setItem(PLAN_FIRST_KEY, on ? '1' : '0');
    } catch {
      // Stockage ignoré.
    }
    renderTeam();
    refresh();
    toast(
      on
        ? t("Plan d'abord activé : l'IA propose un plan avant de modifier les fichiers.", 'Plan-first enabled: AI proposes a plan before modifying files.')
        : t("Plan d'abord désactivé : exécution directe.", 'Plan-first disabled: direct execution.'),
      'ok',
    );
  };
  const getModelFamily = () => {
    try {
      const v = localStorage.getItem(MODEL_FAMILY_KEY) || 'auto';
      return ['auto', 'claude', 'chatgpt', 'mistral'].includes(v) ? v : 'auto';
    } catch {
      return 'auto';
    }
  };
  const setModelFamily = (fam) => {
    const next = ['auto', 'claude', 'chatgpt', 'mistral'].includes(fam) ? fam : 'auto';
    try {
      localStorage.setItem(MODEL_FAMILY_KEY, next);
    } catch {
      // Stockage ignoré.
    }
    renderTeam();
    refresh();
    const lbl = L.FAMILY_LABELS?.[next] || next;
    toast(t(`Famille de modèles : ${lbl}.`, `Model family: ${lbl}.`), 'ok');
  };
  let modelsDiscoveredOnce = false;
  async function discoverLiveModels() {
    if (modelsDiscoveredOnce) return;
    modelsDiscoveredOnce = true;
    try {
      const token = await subToken();
      for (const path of ['/agents', '/models']) {
        const res = await prevFetch.call(window, `${FS_API}${path}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
        if (!res.ok) continue;
        const payload = await res.json().catch(() => null);
        const list = Array.isArray(payload) ? payload : (Array.isArray(payload?.agents) ? payload.agents : Array.isArray(payload?.models) ? payload.models : Array.isArray(payload?.data) ? payload.data : null);
        if (list && list.length) {
          if (L.registerModels?.(list) > 0) {
            if (state.dockOpen && state.dockTab === 'agents') renderTeam();
            refresh();
          }
          break;
        }
      }
    } catch {
      // Découverte silencieuse : le catalogue intégré reste actif.
    }
  }
  const setAutoRoute = (on) => {
    try {
      localStorage.setItem(AUTO_ROUTE_KEY, on ? '1' : '0');
    } catch {
      // Stockage ignoré.
    }
    renderTeam();
    refresh();
    toast(
      on
        ? t('Routage auto activé (Claude, ChatGPT, Mistral et futurs modèles).', 'Auto-routing on (Claude, ChatGPT, Mistral & future models).')
        : t('Routage auto désactivé : utilise le modèle actuel.', 'Auto-routing off: uses current model.'),
      'ok',
    );
  };

  /// Onglet Agents : tableau de bord en direct des sous-agents parallèles et modèles Claude.
  function renderTeam() {
    const view = ui?.views.agents;
    if (!view) return;
    const hadFocus = document.activeElement?.classList?.contains('fsw-team-input');
    const selStart = hadFocus ? document.activeElement.selectionStart : null;
    const total = team.list.length;
    const running = teamRunning();
    const finished = team.list.filter((a) => a.status === 'done').length;
    const autoOn = isAutoRoute();
    const head = U.el('div', 'fsw-view-head');
    head.append(U.el('b', '', total ? t(`Équipe (${finished}/${total})`, `Team (${finished}/${total})`) : t('Équipe multi-agents', 'Multi-agent team')));
    if (running) head.append(U.el('em', 'fsw-chip-mini', t(`${running} en cours`, `${running} running`)));
    const toolbar = U.el('div', 'fsw-team-toolbar');
    const routeBtn = U.button('', 'fsw-team-route', () => setAutoRoute(!autoOn));
    routeBtn.dataset.on = String(autoOn);
    routeBtn.title = t('Routage intelligent : score la complexité et choisit le meilleur modèle (Claude, ChatGPT, Mistral ou futurs modèles)', 'Smart routing: scores complexity and picks the best model (Claude, ChatGPT, Mistral, or future models)');
    routeBtn.append(U.icon('sparkles'), U.el('span', '', autoOn ? t('Routage intelligent', 'Smart routing') : t('Routage coupé', 'Routing off')));
    toolbar.append(routeBtn);
    const planOn = isPlanFirst();
    const planFirstBtn = U.button('', 'fsw-team-route', () => setPlanFirst(!planOn));
    planFirstBtn.dataset.on = String(planOn);
    planFirstBtn.title = t("Demande à l'IA de proposer un plan structuré avant d'agir dans le chat Work", 'Ask the AI to propose a structured plan before editing files in Work chat');
    planFirstBtn.append(U.el('span', '', planOn ? t("Plan d'abord", 'Plan first') : t('Direct (sans plan)', 'Direct (no plan)')));
    toolbar.append(planFirstBtn);
    if (state.mode !== 'equipe') {
      const eqBtn = U.button(t('Mode Équipe', 'Team mode'), 'fsw-btn fsw-btn-primary', () => {
        setMode('equipe');
        toast(t('Mode Équipe activé : Claude peut orchestrer plusieurs agents en parallèle.', 'Team mode on: Claude can orchestrate parallel sub-agents.'), 'ok');
      });
      toolbar.append(eqBtn);
    }
    if (running) {
      const stopAll = U.button(t('Tout arrêter', 'Stop all'), 'fsw-btn fsw-undo', () => {
        team.list.filter((a) => a.status === 'running').forEach((a) => stopAgent(a));
      });
      toolbar.append(stopAll);
    } else if (total) {
      const clearBtn = U.button(t('Effacer', 'Clear'), 'fsw-btn fsw-undo', () => {
        team.list = team.list.filter((a) => a.status === 'running');
        renderTeam();
        refresh();
      });
      toolbar.append(clearBtn);
    }
    const frag = document.createDocumentFragment();
    frag.append(head, toolbar);

    discoverLiveModels();
    const fam = getModelFamily();
    const famRow = U.el('div', 'fsw-team-families');
    for (const [key, lbl] of [
      ['auto', t('Tous', 'All')],
      ['claude', 'Claude'],
      ['chatgpt', 'ChatGPT'],
      ['mistral', 'Mistral'],
    ]) {
      const fb = U.button(lbl, 'fsw-team-fam', () => setModelFamily(key));
      fb.dataset.on = String(fam === key);
      fb.setAttribute('aria-pressed', String(fam === key));
      famRow.append(fb);
    }
    const extra = L.discoveredCount?.() || 0;
    if (extra > 0) famRow.append(U.el('span', 'fsw-chip-mini', t(`+${extra} nouveaux`, `+${extra} new`)));
    frag.append(famRow);

    const roster = L.tierRoster ? L.tierRoster(fam) : L.CLAUDE_MODELS;
    const matrix = U.el('div', 'fsw-team-matrix');
    const activeTiers = new Set(team.list.filter((a) => a.status === 'running').map((a) => a.modelTier));
    if (team.lastRouted?.tier) activeTiers.add(team.lastRouted.tier);
    for (const [tier, roleHint] of [
      ['haiku', t('Doc · Rapide', 'Docs · Fast')],
      ['sonnet', t('Recherche · Tests', 'Research · Tests')],
      ['opus', t('Code · Review', 'Code · Review')],
    ]) {
      const m = roster[tier] || L.CLAUDE_MODELS[tier];
      const cell = U.el('div', 'fsw-team-tier');
      cell.dataset.tier = tier;
      cell.dataset.active = String(activeTiers.has(tier));
      cell.title = m.full || m.label;
      cell.append(U.el('b', '', m.label), U.el('span', '', roleHint));
      matrix.append(cell);
    }
    frag.append(matrix);
    if (team.lastRouted) {
      const lr = team.lastRouted;
      const routedRow = U.el('div', 'fsw-team-routed');
      const badge = U.el('span', 'fsw-model-badge', lr.full || lr.label);
      badge.dataset.tier = lr.tier || 'sonnet';
      routedRow.append(
        U.el('span', 'fsw-muted', t('Dernier choix :', 'Last routed:')),
        badge,
        U.el('span', 'fsw-muted', lr.reason ? `· ${lr.reason}` : ''),
      );
      frag.append(routedRow);
    }

    const launch = U.el('form', 'fsw-team-launch');
    const roleSel = U.el('select', 'fsw-team-select');
    roleSel.setAttribute('aria-label', t('Rôle du sous-agent', 'Sub-agent role'));
    for (const [val, lbl] of [
      ['auto', t('Auto', 'Auto')],
      ['codeur', t('Codeur', 'Coder')],
      ['recherche', t('Recherche', 'Research')],
      ['doc', t('Doc', 'Docs')],
      ['testeur', t('Testeur', 'Tester')],
      ['reviewer', t('Reviewer', 'Reviewer')],
      ['plan', t('Plan', 'Plan')],
    ]) {
      const opt = U.el('option', '', lbl);
      opt.value = val;
      if (val === team.draftRole) opt.selected = true;
      roleSel.append(opt);
    }
    const taskInput = U.el('input', 'fsw-team-input');
    taskInput.type = 'text';
    taskInput.value = team.draftTask || '';
    taskInput.placeholder = t('Lancer un agent en parallèle (ex. écrire les tests…)', 'Launch a parallel agent (e.g. write tests…)');
    const planBtn = U.button(t('Planifier', 'Plan'), 'fsw-btn', () => {
      const txt = taskInput.value.trim();
      if (!txt) {
        toast(t('Décris ton objectif pour générer un plan.', 'Describe your goal to generate a plan.'), 'info');
        taskInput.focus();
        return;
      }
      team.draftTask = '';
      taskInput.value = '';
      generateTeamPlan(txt);
    });
    planBtn.type = 'button';
    planBtn.title = t('Génère un plan structuré à valider avant de lancer les agents', 'Generate a structured plan to review before launching agents');
    const goBtn = U.button(t('Lancer', 'Run'), 'fsw-btn fsw-btn-primary', null);
    goBtn.type = 'submit';
    const preview = U.el('div', 'fsw-team-preview');
    const updatePreview = () => {
      const txt = taskInput.value.trim();
      const r = roleSel.value;
      const picked = autoOn && L.pickSubModel ? L.pickSubModel(r, txt, '', fam) : null;
      preview.replaceChildren();
      if (!picked) {
        preview.append(U.el('span', 'fsw-muted', t('Modèle actuel de la conversation', 'Current chat model')));
        return;
      }
      const b = U.el('span', 'fsw-model-badge', picked.full || picked.label);
      b.dataset.tier = picked.tier;
      const roleLabel = L.SUB_ROLES[picked.role]?.label || picked.role || '';
      const scoreTxt = typeof picked.complexity === 'number' ? ` · ${picked.complexity}/100` : '';
      preview.append(
        U.el('span', 'fsw-muted', t('Routage :', 'Routed:')),
        b,
        U.el('span', 'fsw-muted', `${roleLabel ? roleLabel + ' · ' : ''}${picked.reason || ''}${scoreTxt}`),
      );
    };
    roleSel.addEventListener('change', () => {
      team.draftRole = roleSel.value;
      updatePreview();
    });
    taskInput.addEventListener('input', () => {
      team.draftTask = taskInput.value;
      updatePreview();
    });
    launch.addEventListener('submit', (e) => {
      e.preventDefault();
      const txt = taskInput.value.trim();
      if (!txt) {
        toast(t('Décris la tâche à confier au sous-agent.', 'Describe the task for the sub-agent.'), 'info');
        taskInput.focus();
        return;
      }
      if (teamRunning() >= L.SUB_MAX) {
        toast(t(`Maximum ${L.SUB_MAX} sous-agents en parallèle.`, `Maximum ${L.SUB_MAX} parallel sub-agents.`), 'error');
        return;
      }
      const resolvedRole = roleSel.value === 'auto' ? (L.inferSubRole?.(txt) || 'recherche') : roleSel.value;
      team.draftTask = '';
      taskInput.value = '';
      const spawned = startAgent(resolvedRole, txt);
      toast(t(`${spawned.label} lancé sur ${spawned.modelLabel || 'Claude'}.`, `${spawned.label} started on ${spawned.modelLabel || 'Claude'}.`), 'ok');
    });
    const launchRow = U.el('div', 'fsw-team-launch-row');
    launchRow.append(roleSel, taskInput, planBtn, goBtn);
    updatePreview();
    launch.append(launchRow, preview);
    frag.append(launch);

    if (team.plan) {
      const p = team.plan;
      const card = U.el('div', 'fsw-plan-card');
      const pHead = U.el('div', 'fsw-plan-head');
      pHead.append(
        U.el('b', '', t("Plan d'exécution", 'Execution plan')),
        U.el('span', 'fsw-chip-mini', p.modelLabel || 'Auto'),
      );
      const closePlan = U.button('×', 'fsw-btn fsw-undo', () => {
        team.plan = null;
        renderTeam();
      });
      closePlan.setAttribute('aria-label', t('Fermer le plan', 'Close plan'));
      pHead.append(closePlan);
      card.append(pHead, U.el('div', 'fsw-plan-goal', p.goal));
      if (p.status === 'planning') {
        card.append(U.el('div', 'fsw-plan-summary', t('Analyse de la demande et découpage en étapes…', 'Analyzing request and building steps…')));
      } else {
        if (p.summary) card.append(U.el('div', 'fsw-plan-summary', p.summary));
        const stepsBox = U.el('div', 'fsw-plan-steps');
        const tierOrder = ['haiku', 'sonnet', 'opus'];
        for (const step of p.steps) {
          const row = U.el('div', 'fsw-plan-step');
          row.dataset.disabled = String(!step.enabled);
          const chk = U.el('input', 'fsw-plan-check');
          chk.type = 'checkbox';
          chk.checked = Boolean(step.enabled);
          chk.addEventListener('change', () => {
            step.enabled = chk.checked;
            renderTeam();
          });
          const body = U.el('div', 'fsw-plan-step-body');
          const top = U.el('div', 'fsw-plan-step-top');
          top.append(U.el('b', '', step.title));
          const curModel = L.bestModelFor ? L.bestModelFor(step.tier || 'sonnet', fam) : L.CLAUDE_MODELS.sonnet;
          const tierBtn = U.button(curModel.label, 'fsw-model-badge fsw-plan-tier-btn', () => {
            const idx = tierOrder.indexOf(step.tier || 'sonnet');
            step.tier = tierOrder[(idx + 1) % tierOrder.length];
            renderTeam();
          });
          tierBtn.type = 'button';
          tierBtn.dataset.tier = step.tier || 'sonnet';
          tierBtn.title = t('Cliquer pour changer le niveau de modèle (Rapide / Équilibré / Puissant)', 'Click to cycle model tier (Fast / Balanced / Strong)');
          top.append(tierBtn);
          body.append(top);
          if (step.task && step.task !== step.title) body.append(U.el('span', 'fsw-muted', step.task));
          if (step.files?.length) body.append(U.el('code', '', step.files.join(', ')));
          row.append(chk, body);
          stepsBox.append(row);
        }
        card.append(stepsBox);
        const enabledCount = p.steps.filter((s) => s.enabled).length;
        const actions = U.el('div', 'fsw-plan-actions');
        const approveBtn = U.button(
          t(`Approuver et lancer (${enabledCount})`, `Approve & run (${enabledCount})`),
          'fsw-btn fsw-btn-primary',
          () => approveTeamPlan(),
        );
        approveBtn.disabled = enabledCount === 0;
        const cancelBtn = U.button(t('Annuler', 'Cancel'), 'fsw-btn fsw-undo', () => {
          team.plan = null;
          renderTeam();
        });
        actions.append(approveBtn, cancelBtn);
        card.append(actions);
      }
      frag.append(card);
    }

    if (total) {
      const pct = Math.round((finished / total) * 100);
      const prog = U.el('div', 'fsw-team-progress');
      prog.dataset.busy = String(running > 0);
      const meta = U.el('div', 'fsw-team-progress-meta');
      const counts = { opus: 0, sonnet: 0, haiku: 0 };
      for (const a of team.list) if (a.modelTier && Object.hasOwn(counts, a.modelTier)) counts[a.modelTier]++;
      const mix = [counts.opus ? `${counts.opus} Opus` : '', counts.sonnet ? `${counts.sonnet} Sonnet` : '', counts.haiku ? `${counts.haiku} Haiku` : ''].filter(Boolean).join(' · ');
      meta.append(
        U.el('span', '', running ? t(`Construction en cours — ${pct} %`, `Building — ${pct}%`) : t(`Progression : ${pct} %`, `Progress: ${pct}%`)),
        U.el('span', 'fsw-muted', mix || t(`${total} agent${total > 1 ? 's' : ''}`, `${total} agent${total > 1 ? 's' : ''}`)),
      );
      const bar = U.el('div', 'fsw-team-progress-bar');
      const fill = U.el('span', 'fsw-team-progress-fill');
      fill.style.width = `${Math.max(running && pct === 0 ? 8 : pct, 0)}%`;
      bar.append(fill);
      prog.append(meta, bar);
      frag.append(prog);
    }
    if (!total) {
      frag.append(
        U.note(
          t(
            'Lance un ou plusieurs agents ci-dessus, ou passe en mode Équipe dans le chat pour que Claude découpe et orchestre le projet automatiquement.',
            'Launch one or more agents above, or switch to Équipe mode in chat so Claude splits and orchestrates the project automatically.',
          ),
        ),
      );
      view.replaceChildren(frag);
      if (hadFocus) { taskInput.focus(); if (selStart !== null) taskInput.setSelectionRange(selStart, selStart); }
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
      if (agent.modelLabel) {
        const badge = U.el('span', 'fsw-model-badge', agent.modelLabel);
        badge.dataset.tier = agent.modelTier || 'sonnet';
        if (agent.modelReason) badge.title = agent.modelReason;
        line.append(badge);
      }
      line.append(U.el('em', 'fsw-chip-mini', teamStatusLabel(agent.status)));
      const span = (agent.endedAt || Date.now()) - agent.startedAt;
      const stepsTxt = agent.stepsCount ? ` · ${agent.stepsCount}` : '';
      line.append(U.el('small', 'fsw-muted', `${L.formatDuration(span)}${stepsTxt}`));
      const body = U.el('div', 'fsw-step-body');
      body.append(U.el('p', 'fsw-team-task', agent.task));
      if (agent.modelReason) body.append(U.el('div', 'fsw-team-reason', `${agent.modelFull || agent.modelLabel || 'Claude'} · ${agent.modelReason}`));
      if (agent.status === 'running') {
        if (agent.activity) body.append(U.el('div', 'fsw-team-live', L.clip(agent.activity, 200)));
        if (agent.lastSteps?.length) {
          const trail = U.el('div', 'fsw-team-trail');
          for (const item of agent.lastSteps.slice(-3)) trail.append(U.el('span', '', L.clip(item, 90)));
          body.append(trail);
        }
        body.append(U.button(t('Arrêter', 'Stop'), 'fsw-btn fsw-undo', () => stopAgent(agent)));
      } else {
        if (agent.report) {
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
        const retryRow = U.el('div', 'fsw-team-actions');
        retryRow.append(U.button(t('Relancer', 'Re-run'), 'fsw-btn', () => startAgent(agent.role, agent.task, agent.modelTier)));
        body.append(retryRow);
      }
      box.append(line, body);
      list.append(box);
    }
    frag.append(list);
    view.replaceChildren(frag);
    if (hadFocus) { taskInput.focus(); if (selStart !== null) taskInput.setSelectionRange(selStart, selStart); }
  }

  // --- Activité : fil en direct (actions de l'IA et sous-agents) --------------------------------

  const ACT_ICONS = { read: 'read', search: 'search', edit: 'edit', run: 'terminal', browse: 'browse', other: 'tool' };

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
    if (access.control === 'ready' || controlLog.length) {
      const pcBox = U.el('div', 'fsw-act-pc');
      const pcHead = U.el('div', 'fsw-act-pc-head');
      const pcTitle = U.el('span', 'fsw-act-pc-title');
      pcTitle.append(
        U.icon(access.control === 'ready' ? 'monitorCheck' : 'monitor'),
        U.el('span', '', access.control === 'ready' ? t('Contrôle du PC actif', 'PC control active') : t('Journal Contrôle du PC', 'PC control log')),
      );
      pcHead.append(pcTitle);
      if (access.control === 'ready') {
        const pauseBtn = U.button('', 'fsw-act-pc-pause', () => {
          postControl('off');
          toast(t('Contrôle du PC mis en pause.', 'PC control paused.'), 'ok');
        });
        pauseBtn.append(U.icon('pause'), U.el('span', '', t('Pause immédiate', 'Pause now')));
        pcHead.append(pauseBtn);
      }
      pcBox.append(pcHead);
      if (controlLog.length) {
        const pcList = U.el('div', 'fsw-act-pc-list');
        for (const item of controlLog.slice(0, 5)) {
          const row = U.el('div', 'fsw-act-pc-row');
          let hhmm = '';
          try {
            hhmm = new Date(item.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          } catch {
            hhmm = '';
          }
          row.append(U.el('span', '', item.label), U.el('span', '', hhmm));
          pcList.append(row);
        }
        pcBox.append(pcList);
      }
      frag.append(pcBox);
    }
    const latestUndoStep = [...state.steps].reverse().find((s) => s.turnId && undoable(s));
    const latestUndoCount = latestUndoStep ? state.steps.filter((s) => s.turnId === latestUndoStep.turnId && undoable(s)).length : 0;
    const showTimer = working || Boolean(turn.startedAt && turn.endedAt && turn.endedAt - turn.startedAt >= 1000);
    if (showTimer || latestUndoCount > 0) {
      const head = U.el('div', 'fsw-act-head');
      head.dataset.busy = String(working);
      if (showTimer) {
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
      }
      if (latestUndoCount > 0 && !working) {
        const cpBtn = U.button('', 'fsw-btn fsw-undo', () => undoTurn(latestUndoStep.turnId));
        cpBtn.style.marginInlineStart = 'auto';
        cpBtn.append(
          U.icon('undo'),
          U.el('span', '', t(`Revenir avant ce tour (${latestUndoCount})`, `Rollback turn (${latestUndoCount})`)),
        );
        head.append(cpBtn);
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

  /// Boucle d'un sous-agent : demandes au modèle (avec repli automatique si un modèle échoue), outils, rapport final.
  async function runAgent(agent) {
    let model = agent.modelId || subAgentId();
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
      let res = await agentFetch(agent, request.url, headers, request.body);
      if (!res.ok && round === 0 && [400, 403, 429].includes(res.status)) {
        const fallbacks = [L.CLAUDE_MODELS.sonnet.id, subAgentId()].filter((id, idx, arr) => id && id !== model && arr.indexOf(id) === idx);
        for (const fb of fallbacks) {
          model = fb;
          const info = L.modelById?.(fb);
          agent.modelId = fb;
          if (info) {
            agent.modelLabel = info.label;
            agent.modelFull = info.full;
            agent.modelTier = info.tier;
            agent.modelReason = t('Repli automatique', 'Auto fallback');
          }
          request.body.agentId = fb;
          teamChanged(true);
          res = await agentFetch(agent, request.url, headers, request.body);
          if (res.ok) break;
        }
      }
      const result = await readAgentStream(agent, res);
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
        const label = activitySingleLabel({ name, target: String(target).replace(/\s+/g, ' ').trim() });
        agent.activity = label;
        agent.stepsCount = (agent.stepsCount || 0) + 1;
        agent.lastSteps = [...(agent.lastSteps || []), label].slice(-6);
        teamChanged();
        const outcome = await agentTool(agent, name, args);
        const entry = { callId: call.callId, output: L.clip(String(outcome?.output ?? ''), 20000) };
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

  async function generateTeamPlan(goal) {
    const cleanGoal = String(goal ?? '').trim();
    if (!cleanGoal) return;
    const fam = getModelFamily();
    const planner = L.bestModelFor ? L.bestModelFor('sonnet', fam) : L.CLAUDE_MODELS.sonnet;
    team.plan = {
      goal: cleanGoal,
      summary: '',
      steps: [],
      status: 'planning',
      error: '',
      modelLabel: planner.full || planner.label,
    };
    teamChanged(true);
    const planAgent = {
      chatId: crypto.randomUUID(),
      abort: new AbortController(),
      stopRequested: false,
      activity: '',
    };
    try {
      const token = await subToken();
      const headers = {
        authorization: `Bearer ${token}`,
        accept: 'text/event-stream, application/json',
        'content-type': 'application/json',
      };
      const prompt = L.planPrompt ? L.planPrompt(cleanGoal, state.projectPath || '') : cleanGoal;
      let res = await agentFetch(planAgent, `${FS_API}/chats`, headers, {
        id: planAgent.chatId,
        initialContent: prompt,
        enableCanvas: false,
        enableWebSearch: false,
        agentId: planner.id,
      });
      if (!res.ok && [400, 403, 429].includes(res.status)) {
        const fb = L.CLAUDE_MODELS.sonnet.id;
        if (fb && fb !== planner.id) {
          res = await agentFetch(planAgent, `${FS_API}/chats`, headers, {
            id: planAgent.chatId,
            initialContent: prompt,
            enableCanvas: false,
            enableWebSearch: false,
            agentId: fb,
          });
        }
      }
      const result = await readAgentStream(planAgent, res);
      const raw = (result.message?.content || result.text || '').trim();
      const parsed = L.parsePlanJson ? L.parsePlanJson(raw, cleanGoal, fam) : { goal: cleanGoal, summary: '', steps: [] };
      team.plan = {
        goal: parsed.goal || cleanGoal,
        summary: parsed.summary || '',
        steps: (parsed.steps || []).map((s) => ({ ...s, enabled: true })),
        status: 'ready',
        error: '',
        modelLabel: planner.full || planner.label,
      };
    } catch (e) {
      const parsed = L.parsePlanJson ? L.parsePlanJson('', cleanGoal, fam) : { goal: cleanGoal, summary: '', steps: [] };
      team.plan = {
        goal: parsed.goal || cleanGoal,
        summary: parsed.summary || t('Plan généré localement (mode secours).', 'Locally generated fallback plan.'),
        steps: (parsed.steps || []).map((s) => ({ ...s, enabled: true })),
        status: 'ready',
        error: String(e?.message ?? ''),
        modelLabel: t('Plan local', 'Local plan'),
      };
    } finally {
      await cleanupAgentChat(planAgent);
      teamChanged(true);
    }
  }

  function approveTeamPlan() {
    if (!team.plan || team.plan.status !== 'ready') return;
    const chosen = team.plan.steps.filter((s) => s.enabled);
    if (!chosen.length) {
      toast(t('Coche au moins une étape à lancer.', 'Check at least one step to run.'), 'info');
      return;
    }
    const available = Math.max(0, L.SUB_MAX - teamRunning());
    if (!available) {
      toast(t(`Maximum ${L.SUB_MAX} sous-agents en parallèle.`, `Maximum ${L.SUB_MAX} parallel sub-agents.`), 'error');
      return;
    }
    const toRun = chosen.slice(0, available);
    const skipped = chosen.length - toRun.length;
    team.plan = null;
    for (const step of toRun) {
      const filesHint = step.files?.length ? `\nFichiers ciblés : ${step.files.join(', ')}` : '';
      startAgent(step.role || 'recherche', `${step.title} — ${step.task}${filesHint}`, step.tier || '');
    }
    toast(
      skipped
        ? t(`${toRun.length} agents lancés en parallèle (${skipped} en attente de place).`, `${toRun.length} agents launched in parallel (${skipped} skipped due to slot limit).`)
        : t(`Plan approuvé : ${toRun.length} agent${toRun.length > 1 ? 's' : ''} lancé${toRun.length > 1 ? 's' : ''} en parallèle.`, `Plan approved: ${toRun.length} agent${toRun.length > 1 ? 's' : ''} launched in parallel.`),
      'ok',
    );
  }

  function startAgent(role, task, modelTier = '') {
    const id = ++team.serial;
    const picked = isAutoRoute() && L.pickSubModel ? L.pickSubModel(role, task, modelTier, getModelFamily()) : null;
    const fallbackModel = !picked ? L.modelById?.(subAgentId()) : null;
    const agent = {
      id,
      role,
      label: L.subLabel(role, id),
      modelId: picked?.id || fallbackModel?.id || 0,
      modelLabel: picked?.label || fallbackModel?.label || '',
      modelFull: picked?.full || fallbackModel?.full || '',
      modelTier: picked?.tier || fallbackModel?.tier || '',
      modelReason: picked?.reason || (fallbackModel ? t('Modèle actif', 'Active model') : ''),
      task: String(task ?? '').trim(),
      status: 'running',
      activity: '',
      stepsCount: 0,
      lastSteps: [],
      report: '',
      error: '',
      chatId: crypto.randomUUID(),
      abort: new AbortController(),
      stopRequested: false,
      startedAt: Date.now(),
      endedAt: 0,
    };
    if (!state.dockOpen || state.dockTab === 'activity') setDock(true, 'agents');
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
      const agent = startAgent(parsed.role, parsed.task, parsed.modelTier);
      const modelTag = agent.modelLabel ? ` [${agent.modelLabel}]` : '';
      finish(step, 'done', `#${agent.id} ${agent.label}${modelTag}`);
      return reply(`${L.agentStarted(agent.id, parsed.role)}${modelTag ? '\nModel: ' + agent.modelLabel : ''}`, false);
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
    orig: String(store.get('avatarOrig', '') || ''),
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
        if (avatar.orig !== s) {
          avatar.orig = s;
          store.set('avatarOrig', s);
        }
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
    const run = () => {
      avatar.timer = 0;
      avatarApply();
      avatarMenu();
      exportRefresh();
    };
    avatar.timer = typeof requestAnimationFrame === 'function'
      ? requestAnimationFrame(run)
      : setTimeout(run, 0);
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
    avatar.observer = new MutationObserver((records) => {
      if (avatar.custom) {
        for (const r of records) {
          if (
            (r.type === 'attributes' && r.target?.tagName === 'IMG') ||
            (r.type === 'childList' && r.addedNodes.length)
          ) {
            avatarApply();
            break;
          }
        }
      }
      avatarSchedule();
    });
    avatar.observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src'],
    });
    window.addEventListener('resize', () => avatarSchedule());
    avatarApply();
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
    const localAnchor = document.querySelector('[data-fsw-mcp-local-anchor]');
    if (localAnchor) return localAnchor;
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

  const MCP_PRESETS = [
    {
      id: 'sculta',
      name: 'sculta',
      kind: 'mcp',
      icon: 'box',
      title: 'Sculta (3D / CAO)',
      desc: ['Alternative Blender/CAO en Rust pour IA (MCP sans installation, export GLB/STEP/STL)', 'Headless Rust 3D/CAD for AI (zero-install MCP, GLB/STEP/STL export)'],
      command: 'npx',
      args: ['-y', '-p', 'sculta-3d', 'sculta-mcp'],
      url: 'https://github.com/wrong-nebula/sculta',
    },
    {
      id: 'openpencil',
      name: 'openpencil',
      kind: 'mcp',
      icon: 'penTool',
      title: 'OpenPencil (Maquettes UI)',
      desc: ['Figma open-source pour IA, maquettes .fig éditables et export JSX', 'Open-source AI-native Figma, editable .fig designs and JSX export'],
      command: 'npx',
      args: ['-y', '@open-pencil/mcp'],
      url: 'https://github.com/open-pencil/open-pencil',
    },
    {
      id: 'officecli',
      name: 'officecli',
      kind: 'cli',
      icon: 'fileSpreadsheet',
      title: 'OfficeCLI (Word / Excel / PPT)',
      desc: ['Création et édition .docx, .xlsx, .pptx pilotables par IA sans Microsoft Office', 'AI-controllable .docx, .xlsx, .pptx CLI without Microsoft Office'],
      installCmd: 'irm https://raw.githubusercontent.com/iOfficeAI/OfficeCLI/main/install.ps1 | iex',
      url: 'https://github.com/iOfficeAI/OfficeCLI',
    },
  ];

  function mcpCfgRenderPresets() {
    const host = mcpCfg.node?.querySelector('[data-fsw-mcp-presets]');
    if (!host) return;
    host.textContent = '';
    const servers = Array.isArray(mcpCfg.servers) ? mcpCfg.servers : [];
    const activeNames = new Set(servers.map((s) => s?.name).filter(Boolean));
    for (const preset of MCP_PRESETS) {
      const card = U.el('div', 'fsw-mcp-preset');
      const main = U.el('div', 'fsw-mcp-preset-main');
      const ico = U.el('span', 'fsw-mcp-preset-ico');
      ico.append(U.icon(preset.icon));
      const info = U.el('div', '');
      const title = U.el('div', 'fsw-mcp-preset-title');
      title.append(U.el('span', '', preset.title));
      if (preset.kind === 'mcp' && activeNames.has(preset.name)) {
        title.append(U.el('span', 'fsw-chip-mini', t('Actif', 'Active')));
      }
      info.append(title, U.el('p', 'fsw-mcp-preset-desc', t(preset.desc[0], preset.desc[1])));
      main.append(ico, info);
      const actions = U.el('div', 'fsw-mcp-preset-actions');
      if (preset.kind === 'mcp') {
        if (activeNames.has(preset.name)) {
          const rm = U.el('button', 'fsw-mcp-mini', t('Retirer', 'Remove'));
          rm.type = 'button';
          rm.addEventListener('click', () => mcpCfgRemove(preset.name));
          actions.append(rm);
        } else {
          const addBtn = U.el('button', 'fsw-mcp-mini', t('Activer', 'Enable'));
          addBtn.type = 'button';
          addBtn.addEventListener('click', async () => {
            addBtn.disabled = true;
            try {
              const value = await native('add', { name: preset.name, kind: 'command', command: preset.command, args: preset.args, url: '' }, 'mcpcfg');
              mcpCfgSetServers(value);
              toast(t(`${preset.title} activé dans MCP.`, `${preset.title} enabled in MCP.`), 'ok');
            } catch (e) {
              toast(mcpCfgError(e?.message || ''), 'error');
            } finally {
              addBtn.disabled = false;
            }
          });
          actions.append(addBtn);
        }
      } else {
        const inst = U.el('button', 'fsw-mcp-mini', t('Installer', 'Install'));
        inst.type = 'button';
        inst.title = preset.installCmd;
        inst.addEventListener('click', () => {
          for (const dlg of document.querySelectorAll('[role="dialog"]')) {
            const closeBtn = dlg.querySelector('button[aria-label*="Fermer" i], button[aria-label*="Close" i], button:has(svg.lucide-x)');
            if (closeBtn) closeBtn.click();
          }
          if (!isWork()) activateWork();
          setDock(true, 'terminal');
          if (state.project) {
            startRun(preset.installCmd);
            toast(t('Installation de OfficeCLI lancée dans le Terminal.', 'OfficeCLI install started in Terminal.'), 'ok');
          } else {
            copyText(preset.installCmd);
            toast(t('Choisis un dossier de travail puis lance la commande copiée dans le Terminal.', 'Pick a working folder, then run the copied command in Terminal.'), 'info');
          }
        });
        const copy = U.el('button', 'fsw-mcp-mini', t('Copier', 'Copy'));
        copy.type = 'button';
        copy.addEventListener('click', () => copyText(preset.installCmd));
        actions.append(inst, copy);
      }
      card.append(main, actions);
      host.append(card);
    }
  }

  function mcpCfgRender() {
    if (!mcpCfg.node) return;
    mcpCfgRenderJournal();
    mcpCfgRobloxPaint();
    mcpCfgRenderPresets();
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
              'Aucun serveur local. Ajoute un serveur MCP installé sur cet ordinateur (Sculta, OpenPencil, Blender, Roblox Studio, etc.).',
              'No local server. Add an MCP server installed on this computer (Sculta, OpenPencil, Blender, Roblox Studio, etc.).'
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
    const presetsWrap = U.el('div', 'space-y-1.5');
    presetsWrap.append(U.el('h4', 'text-muted-foreground text-[11px] font-semibold tracking-wide uppercase', t('Outils IA recommandés', 'Recommended AI tools')));
    const presets = U.el('div', 'fsw-mcp-presets');
    presets.setAttribute('data-fsw-mcp-presets', '');
    presetsWrap.append(presets);
    const list = U.el('div', 'fsw-mcp-list');
    list.setAttribute('data-fsw-mcp-list', '');
    const journal = U.el('div', 'fsw-mcp-journal');
    journal.setAttribute('data-fsw-mcp-journal', '');
    const roblox = mcpCfgRobloxCard();
    section.append(head, roblox, presetsWrap, list, journal);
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
    if (mcpCfg.node && mcpCfg.node.isConnected) {
      if (official.nextElementSibling !== mcpCfg.node) official.after(mcpCfg.node);
      return;
    }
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
      id: 'tiktok',
      cat: 'create',
      name: 'TikTok',
      fr: 'Analyse ton compte TikTok, tes vidéos, commentaires et tendances.',
      en: 'Analyze your TikTok account, videos, comments and trends.',
      icon: ["M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"],
    },
    {
      id: 'status200',
      cat: 'create',
      name: 'Status 200 Uploads',
      fr: 'Publie et programme des vidéos sur TikTok, Instagram, YouTube et plus.',
      en: 'Publish and schedule videos on TikTok, Instagram, YouTube and more.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'hootsuite',
      cat: 'work',
      name: 'Hootsuite',
      fr: 'Planifie et gère tes publications Hootsuite.',
      en: 'Schedule and manage your Hootsuite posts.',
      icon: ["M11.417 11.14c.505.75.28 1.572-.38 2.017-.66.444-1.505.343-2.01-.407-.506-.75-.282-1.572.378-2.017.66-.444 1.506-.343 2.012.407zm5.017-.274c-.66.444-.884 1.266-.379 2.016.506.75 1.352.852 2.012.407.66-.444.884-1.266.379-2.016-.506-.75-1.352-.852-2.012-.407zm7.422-7.086L19.03 6.638l.236.272c2.224 2.613 3.591 6.409 4.247 8.606a4.362 4.362 0 0 1-.638 3.8C21.449 21.295 18.398 24 12.369 24c-6.58 0-10-3.25-11.644-5.251a3.117 3.117 0 0 1-.51-3.067c.909-2.444 2.766-7.126 4.257-8.825a13.158 13.158 0 0 1 2.897-2.478L2.4.534c-.27-.208-.034-.632.285-.513l8.077 3.006c.38-.066.758-.1 1.13-.1 1.407 0 2.737.307 4.074 1.084l7.744-.695c.266-.024.378.331.147.464zm-8.218 13.656a4.126 4.126 0 0 1-3.316-.232c-.073-.037-.143.055-.087.115.457.49 1.273 1.35 1.766 1.775.102.088.259.077.35-.023l1.369-1.512c.053-.059-.008-.15-.082-.123zm.24-1.156-1.796-2.018a.34.34 0 0 0-.513.008l-1.44 1.716a.18.18 0 0 0 .031.262c.333.239 1.148.76 1.942.76.734 0 1.402-.285 1.724-.447a.18.18 0 0 0 .052-.281zm1.616-8.409c-.3-.034-.603.035-.862.188l-1.808 1.07c-.45.268-1.02.231-1.432-.091L11.819 7.82a4.669 4.669 0 0 0-1.776-.858c-2.698-.638-4.532.78-5.914 3.44-1.32 2.539-.583 6.184 2.672 7.05 3.438.914 5.71-2.903 6.618-4.175a.439.439 0 0 1 .712-.002c1.408 1.916 3.306 3.968 5.34 3.557 2.656-.535 2.342-3.905 1.512-5.7-.735-1.588-1.83-3.074-3.49-3.262z"],
    },
    {
      id: 'semrush',
      cat: 'work',
      name: 'Semrush',
      fr: 'Analyse ton SEO et tes concurrents avec Semrush.',
      en: 'Research SEO and competitors with Semrush.',
      icon: ["M20.698 11.911c0 .444-.226.516-.79.516-.596 0-.706-.1-.77-.554-.118-1.152-.896-2.13-2.201-2.24-.418-.034-.518-.19-.518-.706 0-.48.074-.708.446-.708 2.265.01 3.833 1.832 3.833 3.69v.002zm3.3 0c0-3.456-2.338-7.11-7.74-7.11H5.52c-.218 0-.354.11-.354.31 0 .109.082.209.156.26.388.31.97.654 1.73 1.036.743.372 1.323.616 1.903.852.246.1.336.208.336.344 0 .19-.136.308-.4.308H.372c-.254 0-.372.164-.372.326 0 .136.044.254.162.372.69.726 1.796 1.596 3.4 2.604 1.466.91 2.98 1.74 4.533 2.492.236.11.308.236.308.372-.008.154-.126.28-.4.28H4.1c-.216 0-.344.12-.344.3 0 .1.08.226.19.326.888.808 2.311 1.688 4.207 2.494 2.53 1.08 5.094 1.721 7.98 1.721 5.465 0 7.867-4.087 7.867-7.289l-.002.002zm-7.133 5.104c-2.794 0-5.132-2.276-5.132-5.114 0-2.794 2.33-5.04 5.132-5.04 2.863 0 5.111 2.24 5.111 5.04a5.086 5.086 0 0 1-5.111 5.114z"],
    },
    {
      id: 'close',
      cat: 'work',
      name: 'Close',
      fr: 'Gère tes contacts, opportunités et appels Close.',
      en: 'Manage your Close contacts, opportunities and calls.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'apollo',
      cat: 'work',
      name: 'Apollo.io',
      fr: 'Cherche des prospects et contacts avec Apollo.io.',
      en: 'Find leads and contacts with Apollo.io.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'brevo',
      cat: 'work',
      name: 'Brevo',
      fr: 'Gère tes contacts, campagnes et emails Brevo.',
      en: 'Manage your Brevo contacts, campaigns and emails.',
      icon: ["M12 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zM7.2 4.8h5.747c2.34 0 3.895 1.406 3.895 3.516 0 1.022-.348 1.862-1.09 2.588C17.189 11.812 18 13.22 18 14.785c0 2.86-2.64 5.016-6.164 5.016H7.199v-15zm2.085 1.952v5.537h.07c.233-.432.858-.796 2.249-1.226 2.039-.659 3.037-1.52 3.037-2.655 0-.998-.766-1.656-1.924-1.656H9.285zm4.87 5.266c-.766.385-1.67.748-2.76 1.11-1.229.387-2.11 1.386-2.11 2.407v2.315h2.365c2.387 0 4.149-1.34 4.149-3.155 0-1.067-.625-2.087-1.645-2.677z"],
    },
    {
      id: 'mailchimp',
      cat: 'work',
      name: 'Mailchimp',
      fr: 'Gère tes audiences et campagnes Mailchimp.',
      en: 'Manage your Mailchimp audiences and campaigns.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'klaviyo',
      cat: 'work',
      name: 'Klaviyo',
      fr: 'Gère tes campagnes et automatisations Klaviyo.',
      en: 'Manage your Klaviyo campaigns and automations.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'canva',
      cat: 'create',
      name: 'Canva',
      fr: 'Crée et modifie des designs, présentations et documents Canva.',
      en: 'Create and edit Canva designs, presentations and documents.',
      icon: ["M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zM6.962 7.68c.754 0 1.337.549 1.405 1.2.069.583-.171 1.097-.822 1.406-.343.171-.48.172-.549.069-.034-.069 0-.137.069-.206.617-.514.617-.926.548-1.508-.034-.378-.308-.618-.583-.618-1.2 0-2.914 2.674-2.674 4.629.103.754.549 1.646 1.509 1.646.308 0 .65-.103.96-.24.5-.264.799-.47 1.097-.8-.073-.885.704-2.046 1.851-2.046.515 0 .926.205.96.583.068.514-.377.582-.514.582s-.378-.034-.378-.17c-.034-.138.309-.07.275-.378-.035-.206-.24-.274-.446-.274-.72 0-1.131.994-1.029 1.611.035.275.172.549.447.549.205 0 .514-.31.617-.755.068-.308.343-.514.583-.514.102 0 .17.034.205.171v.138c-.034.137-.137.548-.102.651 0 .069.034.171.17.171.092 0 .436-.18.777-.459.117-.59.253-1.298.253-1.357.034-.24.137-.48.617-.48.103 0 .171.034.205.171v.138l-.136.617c.445-.583 1.097-.994 1.508-.994.172 0 .309.102.309.274 0 .103 0 .274-.069.446-.137.377-.309.96-.412 1.474 0 .137.035.274.207.274.171 0 .685-.206 1.096-.754l.007-.004c-.002-.068-.007-.134-.007-.202 0-.411.035-.754.104-.994.068-.274.411-.514.617-.514.103 0 .205.069.205.171 0 .035 0 .103-.034.137-.137.446-.24.857-.24 1.269 0 .24.034.582.102.788 0 .034.035.069.07.069.068 0 .548-.445.89-1.028-.308-.206-.48-.549-.48-.96 0-.72.446-1.097.858-1.097.343 0 .617.24.617.72 0 .308-.103.65-.274.96h.102a.77.77 0 0 0 .584-.24.293.293 0 0 1 .134-.117c.335-.425.83-.74 1.41-.74.48 0 .924.205.959.582.068.515-.378.618-.515.618l-.002-.002c-.138 0-.377-.035-.377-.172 0-.137.309-.068.274-.376-.034-.206-.24-.275-.446-.275-.686 0-1.13.891-1.028 1.611.034.275.171.583.445.583.206 0 .515-.308.652-.754.068-.274.343-.514.583-.514.103 0 .17.034.205.171 0 .069 0 .206-.137.652-.17.308-.171.48-.137.617.034.274.171.48.309.583.034.034.068.102.068.102 0 .069-.034.138-.137.138-.034 0-.068 0-.103-.035-.514-.205-.72-.548-.789-.891-.205.24-.445.377-.72.377-.445 0-.89-.411-.96-.926a1.609 1.609 0 0 1 .075-.649c-.203.13-.422.203-.623.203h-.17c-.447.652-.927 1.098-1.27 1.303a.896.896 0 0 1-.377.104c-.068 0-.171-.035-.205-.104-.095-.152-.156-.392-.193-.667-.481.527-1.145.805-1.453.805-.343 0-.548-.206-.582-.55v-.376c.102-.754.377-1.2.377-1.337a.074.074 0 0 0-.069-.07c-.24 0-1.028.824-1.166 1.373l-.103.445c-.068.309-.377.515-.582.515-.103 0-.172-.035-.206-.172v-.137l.046-.233c-.435.31-.87.508-1.075.508-.308 0-.48-.172-.514-.412-.206.274-.445.412-.754.412-.352 0-.696-.24-.862-.593-.244.275-.523.553-.852.764-.48.309-1.028.549-1.68.549-.582 0-1.097-.309-1.371-.583-.412-.377-.651-.96-.686-1.509-.205-1.68.823-3.84 2.4-4.8.378-.205.755-.343 1.132-.343zm9.77 3.291c-.104 0-.172.172-.172.343 0 .274.137.583.309.755a1.74 1.74 0 0 0 .102-.583c0-.343-.137-.515-.24-.515z"],
    },
    {
      id: 'loops',
      cat: 'work',
      name: 'Loops',
      fr: 'Gère tes contacts et campagnes email Loops.',
      en: 'Manage your Loops email contacts and campaigns.',
      icon: ["M13.608 1.622h-3.231A10.39 10.39 0 0 0 0 12.002a10.39 10.39 0 0 0 10.377 10.376h3.243A10.39 10.39 0 0 0 24 12.001 10.39 10.39 0 0 0 13.608 1.622M1.284 12a9.085 9.085 0 0 1 10.6-8.96 9.044 9.044 0 0 1 7.568 8.955 5.85 5.85 0 0 1-4.87 5.756 7.12 7.12 0 0 0 2.923-5.756 7.121 7.121 0 0 0-12.17-5.038 7.14 7.14 0 0 0-2.087 5.038 10.35 10.35 0 0 0 4.83 8.783A9.1 9.1 0 0 1 1.291 12zm10.704-5.606A5.83 5.83 0 0 0 7.772 12a5.83 5.83 0 0 0 4.216 5.603A5.83 5.83 0 0 0 16.204 12a5.83 5.83 0 0 0-4.216-5.606m1.62 14.686h-.036a9 9 0 0 1-1.474-.125 9.04 9.04 0 0 1-7.558-8.651V12a5.844 5.844 0 0 1 4.87-5.756A7.12 7.12 0 0 0 6.485 12a7.12 7.12 0 0 0 5.35 6.907A7.143 7.143 0 0 0 20.756 12a10.34 10.34 0 0 0-4.828-8.784A9.086 9.086 0 0 1 22.702 12a9.086 9.086 0 0 1-9.092 9.08"],
    },
    {
      id: 'fireflies',
      cat: 'work',
      name: 'Fireflies',
      fr: 'Consulte tes réunions et notes Fireflies.',
      en: 'Review your Fireflies meetings and notes.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'otter',
      cat: 'work',
      name: 'Otter.ai',
      fr: 'Consulte tes transcriptions et réunions Otter.ai.',
      en: 'Review your Otter.ai transcripts and meetings.',
      viewBox: '0 0 512 199',
      icon: ["M330.073 2.78c-14.008 0-25.405 11.395-25.405 25.403v142.565c0 14.008 11.397 25.404 25.405 25.404s25.405-11.396 25.405-25.404V28.183c0-14.008-11.396-25.404-25.405-25.404m-52.91 25.405c0-14.009-11.397-25.405-25.405-25.405s-25.404 11.396-25.404 25.405v142.564c0 14.008 11.396 25.404 25.404 25.404s25.404-11.396 25.404-25.404zm131.171 38.901c-14.008 0-25.404 11.396-25.404 25.404v16.784c0 14.009 11.396 25.405 25.404 25.405c14.009 0 25.404-11.396 25.404-25.405V92.49c0-14.008-11.395-25.404-25.404-25.404m78.262-27.946c-14.009 0-25.405 11.395-25.405 25.404v69.878c0 14.008 11.396 25.405 25.405 25.405c14.008 0 25.404-11.397 25.404-25.405V64.544c0-14.009-11.396-25.404-25.404-25.404M99.464 0C44.605 0 0 44.637 0 99.462s44.638 99.462 99.464 99.462c54.824 0 99.462-44.637 99.462-99.462S154.288 0 99.464 0m.097 150.467c-28.474 0-51.658-23.184-51.658-51.658S71.087 47.151 99.56 47.151s51.66 23.184 51.66 51.659s-23.184 51.658-51.658 51.658"],
    },
    {
      id: 'tldv',
      cat: 'work',
      name: 'tl;dv',
      fr: 'Consulte tes enregistrements et résumés tl;dv.',
      en: 'Review your tl;dv recordings and summaries.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'mixpanel',
      cat: 'work',
      name: 'Mixpanel',
      fr: 'Analyse tes événements et funnels Mixpanel.',
      en: 'Analyze your Mixpanel events and funnels.',
      icon: ["M6.967 9.996h3.053c-.763-.477-1.048-1.145-1.431-2.384L7.443 3.366C6.919 1.458 6.49.551 4.39.551H.004v1.145h.621c1.286 0 1.431.477 1.814 1.908L3.44 7.326c.524 1.814 1.337 2.67 3.53 2.67h-.003Zm7.06 0h3.053c2.194 0 2.956-.86 3.484-2.67l1.001-3.722c.382-1.431.57-1.908 1.814-1.908H24V.551h-4.34c-2.146 0-2.576.86-3.053 2.815l-1.145 4.246c-.384 1.286-.673 1.907-1.435 2.384Zm-4.007 4.008h4.007V9.996H10.02v4.008ZM0 23.449h4.39c2.1 0 2.529-.907 3.053-2.815l1.146-4.246c.383-1.239.668-1.907 1.431-2.384H6.967c-2.194 0-3.007.86-3.531 2.67l-1.001 3.722c-.383 1.431-.524 1.907-1.814 1.907H0v1.146Zm19.65 0h4.343v-1.146h-.622c-1.239 0-1.431-.476-1.814-1.907l-1.001-3.722c-.524-1.814-1.286-2.67-3.483-2.67h-3.046c.762.477 1.041 1.098 1.424 2.384l1.145 4.246c.477 1.955.907 2.815 3.054 2.815Z"],
    },
    {
      id: 'amplitude',
      cat: 'work',
      name: 'Amplitude',
      fr: 'Analyse tes événements et cohortes Amplitude.',
      en: 'Analyze your Amplitude events and cohorts.',
      viewBox: '0 0 256 256',
      icon: ["M128 0c70.683 0 128 57.317 128 128s-57.317 128-128 128S0 198.734 0 128S57.317 0 128 0m-16.912 39.12c-15.782.051-30.073 25.445-42.359 75.412c-8.687-.103-16.655-.257-24.109-.36h-1.13c-.926-.052-1.851 0-2.777.103c-4.215.77-7.248 4.472-7.248 8.739c0 4.37 3.239 8.122 7.557 8.79l.102.103H64.72a578 578 0 0 0-5.706 29.404l-.72 4.164v.205a5.84 5.84 0 0 0 2.724 4.935c2.725 1.748 6.375.926 8.123-1.799l.154.154l11.566-37.063h55.724c4.266 16.141 8.687 32.745 14.548 48.373c3.135 8.379 10.435 27.913 22.67 28.016h.154c18.917 0 26.32-30.587 31.203-50.84c1.08-4.37 1.953-8.123 2.827-10.899l.36-1.13l.052-.167c.4-1.445-.416-2.988-1.851-3.483c-1.491-.514-3.187.257-3.701 1.799l-.412 1.13c-1.593 4.473-3.084 8.637-4.42 12.39l-.103.308c-8.225 23.184-11.926 33.774-19.277 33.774h-.463c-9.407 0-18.198-38.143-21.54-52.486c-.565-2.467-1.079-4.78-1.593-6.785h60.659c1.08 0 2.159-.257 3.136-.771l.047-.039a2 2 0 0 1 .21-.115l.308-.206l.154-.103c.155-.103.309-.206.463-.36l.227-.188c1.114-.969 1.903-2.321 2.24-3.719c.772-3.65-1.644-7.248-5.294-7.967h-.309c-.36-.052-.668-.103-1.028-.103l-.925-.103c-21.436-1.542-43.49-2.16-64.206-2.57l-.051-.155c-10.024-37.783-22.62-76.388-39.582-76.388m-.669 17.015c.874 0 1.697.514 2.416 1.44c1.748 2.775 4.832 8.995 9.408 22.772c3.135 9.459 6.528 21.23 10.126 34.904c-13.673-.205-27.45-.36-40.816-.514l-6.785-.051c7.66-29.918 16.964-52.588 23.8-57.934c.566-.36 1.183-.617 1.851-.617"],
    },
    {
      id: 'sanity',
      cat: 'create',
      name: 'Sanity',
      fr: 'Gère ton contenu et tes documents Sanity.',
      en: 'Manage your Sanity content and documents.',
      icon: ["m23.327 15.205-.893-1.555-4.321 2.632 4.799-6.11.726-.426-.179-.27.33-.421-1.515-1.261-.693.883-13.992 8.186 5.173-6.221 9.636-5.282-.915-1.769-5.248 2.876 2.584-3.106-1.481-1.305-5.816 6.994-5.777 3.168 4.423-5.847 2.771-1.442-.88-1.789-8.075 4.203L6.186 4.43 4.648 3.198 0 9.349l.072.058.868 1.768 5.153-2.683-4.696 6.207.77.617.458.885 5.425-2.974-5.974 7.185 1.481 1.304.297-.358 14.411-8.459-4.785 6.094.078.065-.007.005.992 1.726 6.364-3.877-2.451 3.954 1.642 1.077L24 15.648z"],
    },
    {
      id: 'contentful',
      cat: 'create',
      name: 'Contentful',
      fr: 'Gère ton contenu et tes modèles Contentful.',
      en: 'Manage your Contentful content and models.',
      icon: ["M21.875 16.361c-.043-.048-1.067-1.18-2.365-1.19-.68 0-1.288.283-1.815.858-.773.842-2.35 1.85-4.25 1.921-1.598.059-3.085-.548-4.423-1.805-1.644-1.544-2.155-4.016-1.302-6.297.834-2.23 2.752-3.616 5.131-3.707l.044-.004c.024-.003 2.302-.258 4.325 1.548.17.185 1.154 1.197 2.475 1.228.823.018 1.586-.336 2.27-1.055.602-.632.87-1.342.797-2.112-.154-1.61-1.806-2.876-2.03-3.04-.212-.184-1.878-1.578-4.476-2.294-2.52-.695-6.42-.853-10.685 2.349a7.31 7.31 0 0 0-.557.49c-.28.208-.523.462-.716.753a12.469 12.469 0 0 0-3.064 8.677c.207 6.283 5.265 9.293 5.646 9.51.262.17 2.906 1.81 6.495 1.809 2.106 0 4.538-.565 7.005-2.322.248-.138 1.714-1.012 2.103-2.52.23-.894.042-1.815-.562-2.737l-.046-.06zm-16.932 1.97c0-1.09.887-1.977 1.977-1.977s1.977.886 1.977 1.977c0 1.09-.887 1.977-1.977 1.977s-1.977-.887-1.977-1.977zm.139-13.657c.236-.275.451-.498.628-.67a1.965 1.965 0 0 1 1.088-.329c1.09 0 1.977.887 1.977 1.977S7.888 7.63 6.798 7.63s-1.977-.887-1.977-1.977c0-.356.096-.69.261-.978zM13.249.999c3.954 0 6.657 2.336 6.826 2.486l.043.034c.42.3 1.532 1.301 1.63 2.324.044.469-.126.898-.52 1.313-.477.5-.983.752-1.504.738-.964-.019-1.743-.887-1.76-.905l-.042-.044c-2.292-2.063-4.83-1.855-5.13-1.822a6.82 6.82 0 0 0-3.012.818 3 3 0 0 0-2.34-3.214C9.543 1.45 11.516.999 13.248.999zM3.884 6.34a3 3 0 0 0 2.914 2.31c.122 0 .24-.01.358-.024a7.336 7.336 0 0 0-.39.866c-.75 2.003-.59 4.14.359 5.854-.068-.005-.136-.01-.205-.01a2.999 2.999 0 0 0-2.967 2.6 10.075 10.075 0 0 1-1.7-5.288 11.43 11.43 0 0 1 1.63-6.309zM21.497 18.9c-.3 1.174-1.615 1.89-1.627 1.896l-.058.036c-6.287 4.499-12.137.667-12.382.502l-.036-.022a2.848 2.848 0 0 1-.034-.02 2.998 2.998 0 0 0 2.543-3.228c1.124.64 2.336.951 3.58.906 2.214-.083 4.057-1.264 4.962-2.25.327-.356.67-.53 1.048-.53h.005c.762.004 1.46.688 1.593.826.421.658.558 1.291.406 1.884z"],
    },
    {
      id: 'wix',
      cat: 'create',
      name: 'Wix',
      fr: 'Gère ton site et tes contenus Wix.',
      en: 'Manage your Wix site and content.',
      icon: ["m0 7.354 2.113 9.292h.801a1.54 1.54 0 0 0 1.506-1.218l1.351-6.34a.171.171 0 0 1 .167-.137c.08 0 .15.058.167.137l1.352 6.34a1.54 1.54 0 0 0 1.506 1.218h.805l2.113-9.292h-.565c-.62 0-1.159.43-1.296 1.035l-1.26 5.545-1.106-5.176a1.76 1.76 0 0 0-2.19-1.324c-.639.176-1.113.716-1.251 1.365l-1.094 5.127-1.26-5.537A1.33 1.33 0 0 0 .563 7.354H0zm13.992 0a.951.951 0 0 0-.951.95v8.342h.635a.952.952 0 0 0 .951-.95V7.353h-.635zm1.778 0 3.158 4.66-3.14 4.632h1.325c.368 0 .712-.181.918-.486l1.756-2.59a.12.12 0 0 1 .197 0l1.754 2.59c.206.305.55.486.918.486h1.326l-3.14-4.632L24 7.354h-1.326c-.368 0-.712.181-.918.486l-1.772 2.617a.12.12 0 0 1-.197 0L18.014 7.84a1.108 1.108 0 0 0-.918-.486H15.77z"],
    },
    {
      id: 'framer',
      cat: 'create',
      name: 'Framer',
      fr: 'Gère tes sites et projets Framer.',
      en: 'Manage your Framer sites and projects.',
      icon: ["M4 0h16v8h-8zM4 8h8l8 8H4zM4 16h8v8z"],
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
      id: 'spline',
      cat: 'create',
      name: 'Spline',
      fr: 'Gère tes scènes et projets 3D Spline.',
      en: 'Manage your Spline 3D scenes and projects.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'lottiefiles',
      cat: 'create',
      name: 'LottieFiles',
      fr: 'Cherche et gère tes animations LottieFiles.',
      en: 'Search and manage your LottieFiles animations.',
      icon: ["M17.928 0H6.072A6.076 6.076 0 0 0 0 6.073v11.854A6.076 6.076 0 0 0 6.073 24h11.854A6.076 6.076 0 0 0 24 17.927V6.073A6.076 6.076 0 0 0 17.927 0m1.42 7.013a1.4 1.4 0 0 1-.26.39c-.11.11-.24.2-.39.26-.14.06-.3.09-.45.09-2.511 0-3.482 1.53-4.792 4.042l-.8 1.51c-1.231 2.382-2.762 5.323-6.894 5.323-.31 0-.62-.12-.84-.35a1.188 1.188 0 0 1 .84-2.031c2.511 0 3.482-1.53 4.792-4.042l.8-1.51c1.231-2.382 2.762-5.323 6.894-5.323q.24 0 .45.09c.14.06.27.15.39.26.11.11.2.24.26.39a1.17 1.17 0 0 1 0 .9"],
    },
    {
      id: 'cloudinary',
      cat: 'create',
      name: 'Cloudinary',
      fr: 'Gère tes images et vidéos Cloudinary.',
      en: 'Manage your Cloudinary images and videos.',
      icon: ["M24 14.8598c0 2.1729-1.3757 3.974-3.5903 4.6996l-.0995.0318V17.989c1.3777-.5805 2.1869-1.7275 2.1869-3.1291-.0072-2-1.6087-3.6288-3.6082-3.6699h-.5964l-.1432-.5686c-.7025-2.8996-3.2886-4.9489-6.2721-4.97a6.3915 6.3915 0 0 0-5.811 3.664l-.1828.3757-.4175.0437a4.4311 4.4311 0 0 0-3.3052 2.088c-1.2803 2.0856-.6274 4.8143 1.4583 6.0947v1.6897h-.01l-.149-.0675a5.9402 5.9402 0 0 1-3.3658-4.3494c-.5787-3.2291 1.57-6.3161 4.7991-6.8948a7.8766 7.8766 0 0 1 6.9839-4.149c3.4724.025 6.535 2.28 7.5901 5.5883 2.5789.3366 4.5138 2.5245 4.5327 5.1251zm-15.3176-1.322h.5647a.0656.0656 0 0 0 .0457-.1113L7.084 11.2158l-.0007-.0007a.0656.0656 0 0 0-.0927.0007L4.78 13.4265a.0656.0656 0 0 0 .0477.1113h.5566a.0656.0656 0 0 1 .0657.0656v5.0574c0 .6588.534 1.1928 1.1928 1.1928H9.247a.0656.0656 0 0 0 .0457-.1113l-.33-.33a1.1928 1.1928 0 0 1-.348-.839v-4.97a.0676.0676 0 0 1 .0676-.0655zm9.769 2.5466h.5667a.0655.0655 0 0 0 .0457-.1133l-2.2107-2.2087-.0015-.0015a.0636.0636 0 0 0-.0899.0015L14.551 15.971a.0657.0657 0 0 0 .0457.1133h.5567a.0656.0656 0 0 1 .0656.0656v2.5108c0 .6588.534 1.1928 1.1928 1.1928h2.6063a.0655.0655 0 0 0 .0457-.1113l-.33-.33a1.1928 1.1928 0 0 1-.348-.839V16.15a.0656.0656 0 0 1 .0657-.0656zm-4.8844-1.2743h.5646a.0656.0656 0 0 0 .0477-.1114l-2.2107-2.2027-.0006-.0006a.0656.0656 0 0 0-.0928.0006l-2.2087 2.2068a.0656.0656 0 0 0 .0457.1113h.5626a.0676.0676 0 0 1 .0657.0676v3.7791c0 .6588.534 1.1928 1.1928 1.1928h2.5983a.0656.0656 0 0 0 .0477-.1113l-.332-.33a1.193 1.193 0 0 1-.346-.839v-3.6956c0-.0366.0291-.0665.0657-.0676z"],
    },
    {
      id: 'prismic',
      cat: 'create',
      name: 'Prismic',
      fr: 'Gère tes documents et contenus Prismic.',
      en: 'Manage your Prismic documents and content.',
      viewBox: '0 0 32 32',
      icon: ["M10.437 5.156H9.046A3.89 3.89 0 0 0 5.15 9.047v11.407a10.7 10.7 0 0 0 4.177 1.391a2.6 2.6 0 0 1-.281-1.115v-9.177c-.14-.14-.14-3.479 1.391-6.396zm16.547 5.281V9.046a3.88 3.88 0 0 0-3.891-3.891H11.828a10.6 10.6 0 0 0-1.391 4.172c.281-.281.699-.281 1.115-.281h9.041c.141 0 3.475 0 6.396 1.391zm-5.421 16.552h1.391a3.893 3.893 0 0 0 3.896-3.896V11.828a10.7 10.7 0 0 0-4.172-1.391c.276.276.276.693.276 1.109v9.041c0 .141 0 3.48-1.391 6.396zM5.016 21.563v1.391a3.886 3.886 0 0 0 3.891 3.896h11.265a10.6 10.6 0 0 0 1.391-4.172c-.276.276-.693.276-1.109.276h-9.041c-.136 0-3.475 0-6.396-1.391zM17.672.011H7.656C3.484.011.011 3.484.011 7.656c0 0 .276 7.371 3.197 10.849c.141.276.417.416.693.692V8.912A5.14 5.14 0 0 1 9.046 3.76h2.224c.423-.552.839-.968 1.256-1.385c1.249-.973 3.197-1.807 5.145-2.364zm14.323 17.661V7.656c0-4.172-3.473-7.645-7.645-7.645c0 0-7.376.276-10.849 3.197a1.65 1.65 0 0 0-.697.693h10.291a5.137 5.137 0 0 1 5.147 5.145v2.224c.557.423.973.839 1.391 1.256c.973 1.249 1.807 3.197 2.364 5.145zM14.333 31.995h10.016c4.167 0 7.645-3.479 7.645-7.651c0 0-.281-7.371-3.197-10.844c-.141-.281-.417-.417-.699-.697v10.291a5.127 5.127 0 0 1-5.145 5.147h-2.224c-.417.557-.833.973-1.251 1.391c-1.249.973-3.197 1.807-5.145 2.364zM.011 14.333v10.011c0 4.172 3.473 7.651 7.645 7.651c0 0 7.371-.281 10.849-3.197c.276-.141.416-.417.692-.699H9.046a5.135 5.135 0 0 1-5.145-5.145V20.73c-.552-.417-.975-.833-1.391-1.251C1.401 18.23.567 16.282.01 14.334z"],
    },
    {
      id: 'runway',
      cat: 'create',
      name: 'Runway',
      fr: 'Génère des vidéos et images avec Runway.',
      en: 'Generate videos and images with Runway.',
      viewBox: '0 0 256 256',
      icon: ["M196.254 255.842c-31.015 2.836-56.948-33.508-76.827-51.942C109.375 276.33-.075 269.463 0 195.99C.037 165.13 0 89.715 0 59.826C0 49.08 2.952 38.259 8.483 29.079C18.983 11.28 39.273-.213 59.938.011c31.127.037 106.086-.038 136.316 0c73.54 0 80.527 109.407 7.847 119.259l34.492 34.442c37.89 35.635 9.452 103.697-42.339 102.13m-16.703-43.099c21.374 22.017 55.49-12.09 33.48-33.433l-59.787-59.705H119.8v33.435l51.68 51.607zM36.21 196.027c-.486 30.598 47.83 30.711 47.345 0v-136.2c.411-15.262-15.732-27.39-30.305-22.688c-.635.187-1.233.373-1.794.597C42.3 41.132 35.948 50.498 36.21 60.275zm160.045-112.58c30.716.485 30.68-47.763 0-47.278h-81.2c6.166 12.986 4.597 33.21 4.71 47.278z"],
    },
    {
      id: 'veed',
      cat: 'create',
      name: 'VEED',
      fr: 'Monte et modifie tes vidéos avec VEED.',
      en: 'Edit and transform your videos with VEED.',
      icon: ["m23.9847 3.44845-6.4707 15.8711a2.41415 2.41415 0 0 1-2.23542 1.50241H8.73883a2.4138 2.4138 0 0 1-2.23388-1.5005L.01467 3.44846a.196.196 0 0 1 .18143-.27042h6.5505a.3923.3923 0 0 1 .36707.25392l4.90577 13.08297 4.8655-13.08144c.05678-.15342.20368-.25545.36708-.25545h6.55164c.13924 0 .23398.14115.18181.26965z"],
    },
    {
      id: 'heygen',
      cat: 'create',
      name: 'HeyGen',
      fr: 'Crée des vidéos et avatars IA avec HeyGen.',
      en: 'Create AI videos and avatars with HeyGen.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'substack',
      cat: 'create',
      name: 'Substack',
      fr: 'Consulte et publie sur ta newsletter Substack.',
      en: 'Read and publish on your Substack newsletter.',
      icon: ["M22.539 8.242H1.46V5.406h21.08v2.836zM1.46 10.812V24L12 18.11 22.54 24V10.812H1.46zM22.54 0H1.46v2.836h21.08V0z"],
    },
    {
      id: 'buffer',
      cat: 'create',
      name: 'Buffer',
      fr: 'Planifie et programme tes publications Buffer.',
      en: 'Plan and schedule your Buffer posts.',
      icon: ["M1.371 5.476L11.943 0l10.686 5.476-10.686 5.495zm3.36 4.81l7.212 3.547 7.288-3.547 3.398 1.655-10.686 5.202L1.371 11.94zm0 6.171l7.212 3.911 7.288-3.91 3.398 1.815L11.943 24 1.371 18.273z"],
    },
    {
      id: 'square',
      cat: 'finance',
      name: 'Square',
      fr: 'Gère tes paiements, clients et catalogues Square.',
      en: 'Manage your Square payments, customers and catalogs.',
      icon: ["M4.01 0A4.01 4.01 0 000 4.01v15.98c0 2.21 1.8 4 4.01 4.01h15.98C22.2 24 24 22.2 24 19.99V4A4.01 4.01 0 0019.99 0H4zm1.62 4.36h12.74c.7 0 1.26.57 1.26 1.27v12.74c0 .7-.56 1.27-1.26 1.27H5.63c-.7 0-1.26-.57-1.26-1.27V5.63a1.27 1.27 0 011.26-1.27zm3.83 4.35a.73.73 0 00-.73.73v5.09c0 .4.32.72.72.72h5.1a.73.73 0 00.73-.72V9.44a.73.73 0 00-.73-.73h-5.1Z"],
    },
    {
      id: 'mercury',
      cat: 'finance',
      name: 'Mercury',
      fr: 'Consulte tes comptes, transactions et factures Mercury.',
      en: 'Review your Mercury accounts, transactions and invoices.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'qonto',
      cat: 'finance',
      name: 'Qonto',
      fr: 'Gère tes comptes, virements et factures Qonto.',
      en: 'Manage your Qonto accounts, transfers and invoices.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'pennylane',
      cat: 'finance',
      name: 'Pennylane',
      fr: 'Gère ta comptabilité, factures et clients Pennylane.',
      en: 'Manage your Pennylane accounting, invoices and customers.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'wise',
      cat: 'finance',
      name: 'Wise',
      fr: 'Consulte tes comptes, soldes et virements Wise.',
      en: 'Review your Wise accounts, balances and transfers.',
      icon: ["M6.488 7.469 0 15.05h11.585l1.301-3.576H7.922l3.033-3.507.01-.092L8.993 4.48h8.873l-6.878 18.925h4.706L24 .595H2.543l3.945 6.874Z"],
    },
    {
      id: 'paddle',
      cat: 'finance',
      name: 'Paddle',
      fr: 'Gère tes abonnements, paiements et clients Paddle.',
      en: 'Manage your Paddle subscriptions, payments and customers.',
      icon: ["M2.363 7.904v.849a3.95 3.95 0 0 1 3.65 2.425c.198.476.3.987.299 1.502h.791c0-1.04.416-2.037 1.157-2.772a3.962 3.962 0 0 1 2.792-1.149V7.91a3.959 3.959 0 0 1-3.65-2.425 3.893 3.893 0 0 1-.299-1.502h-.791c0 1.04-.416 2.037-1.157 2.772a3.96 3.96 0 0 1-2.792 1.149M13.105 2.51H6.312V0h6.793c4.772 0 8.532 3.735 8.532 8.314 0 4.58-3.76 8.314-8.532 8.314H9.156V24H6.312v-9.882h6.793c3.319 0 5.688-2.352 5.688-5.804 0-3.451-2.37-5.804-5.688-5.804"],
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
      id: 'trello',
      cat: 'work',
      name: 'Trello',
      fr: 'Gère tes tableaux, listes et cartes Trello.',
      en: 'Manage your Trello boards, lists, and cards.',
      icon: ["M21.147 0H2.853A2.86 2.86 0 000 2.853v18.294A2.86 2.86 0 002.853 24h18.294A2.86 2.86 0 0024 21.147V2.853A2.86 2.86 0 0021.147 0zM10.34 17.287a.953.953 0 01-.953.953h-4a.954.954 0 01-.954-.953V5.38a.953.953 0 01.954-.953h4a.954.954 0 01.953.953zm9.233-5.467a.944.944 0 01-.953.947h-4a.947.947 0 01-.953-.947V5.38a.953.953 0 01.953-.953h4a.954.954 0 01.953.953z"],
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
      id: 'context7',
      cat: 'dev',
      name: 'Context7',
      fr: 'Consulte la documentation à jour des bibliothèques et frameworks.',
      en: 'Look up up-to-date documentation for libraries and frameworks.',
      viewBox: '0 0 28 28',
      icon: ["M10.5724 15.2565C10.5724 17.5025 9.6613 19.3778 8.17805 21.1047H11.6319L11.6319 22.7786H6.33459V21.1895C7.95557 19.3566 8.58065 17.8628 8.58065 15.2565H10.5724Z", "M17.4276 15.2565C17.4276 17.5025 18.3387 19.3778 19.822 21.1047H16.3681V22.7786H21.6654V21.1895C20.0444 19.3566 19.4194 17.8628 19.4194 15.2565H17.4276Z", "M10.5724 12.7435C10.5724 10.4975 9.66131 8.62224 8.17807 6.89532H11.6319V5.22137H6.33461V6.81056C7.95558 8.64343 8.58066 10.1373 8.58066 12.7435H10.5724Z", "M17.4276 12.7435C17.4276 10.4975 18.3387 8.62224 19.822 6.89532H16.3681V5.22138H21.6654V6.81056C20.0444 8.64343 19.4194 10.1373 19.4194 12.7435H17.4276Z"],
    },
    {
      id: 'railway',
      cat: 'dev',
      name: 'Railway',
      fr: 'Gère tes projets, déploiements et services Railway.',
      en: 'Manage your Railway projects, deployments and services.',
      icon: ["M.113 10.27A13.026 13.026 0 000 11.48h18.23c-.064-.125-.15-.237-.235-.347-3.117-4.027-4.793-3.677-7.19-3.78-.8-.034-1.34-.048-4.524-.048-1.704 0-3.555.005-5.358.01-.234.63-.459 1.24-.567 1.737h9.342v1.216H.113v.002zm18.26 2.426H.009c.02.326.05.645.094.961h16.955c.754 0 1.179-.429 1.315-.96zm-17.318 4.28s2.81 6.902 10.93 7.024c4.855 0 9.027-2.883 10.92-7.024H1.056zM11.988 0C7.5 0 3.593 2.466 1.531 6.108l4.75-.005v-.002c3.71 0 3.849.016 4.573.047l.448.016c1.563.052 3.485.22 4.996 1.364.82.621 2.007 1.99 2.712 2.965.654.902.842 1.94.396 2.934-.408.914-1.289 1.458-2.353 1.458H.391s.099.42.249.886h22.748A12.026 12.026 0 0024 12.005C24 5.377 18.621 0 11.988 0z"],
    },
    {
      id: 'fly',
      cat: 'dev',
      name: 'Fly.io',
      fr: 'Gère tes applis et machines Fly.io.',
      en: 'Manage your Fly.io apps and machines.',
      icon: ["M11.987 0c-2.45-.01-5.002.925-6.541 2.897-1.17 1.502-1.664 3.474-1.49 5.356.29 2.112 1.476 3.96 2.676 5.672a41.5 41.5 0 0 0 4.216 4.831c-1.063.832-1.943 2.286-1.357 3.644.821 2.32 4.665 2.05 5.122-.372.39-1.288-.694-2.533-1.428-3.309 2.388-2.431 4.706-5.036 6.17-8.145.595-1.32.902-2.802.614-4.24-.28-2.341-1.823-4.473-3.967-5.46C14.76.266 13.364.016 11.987 0m-.236 1.577v15.534C9.881 13.483 7.724 9.266 8.73 5.069c.35-1.539 1.253-3.309 3.02-3.492m1.996.04c1.534.357 3.031 1.096 3.906 2.48 1.3 1.93 1.318 4.55.1 6.521-1.268 2.395-3.06 4.463-4.916 6.415 1.472-2.974 3.074-6.106 3.182-9.5-.043-2.08-.438-4.612-2.272-5.916M11.97 20.103c.848.342 1.597 1.983.153 2.173-.664.15-1.367-.599-.995-1.222.213-.355.488-.73.842-.95"],
    },
    {
      id: 'heroku',
      cat: 'dev',
      name: 'Heroku',
      fr: 'Gère tes applis, dynos et bases Heroku.',
      en: 'Manage your Heroku apps, dynos and databases.',
      viewBox: '0 0 32 32',
      icon: ["M27.479 0H4.522a2.867 2.867 0 0 0-2.881 2.88v26.24A2.867 2.867 0 0 0 4.522 32h22.957a2.87 2.87 0 0 0 2.881-2.88V2.88A2.867 2.867 0 0 0 27.479 0m1.281 29.12c0 .719-.563 1.281-1.281 1.281H4.522a1.267 1.267 0 0 1-1.281-1.281V2.88c0-.719.563-1.281 1.281-1.281h22.957c.719 0 1.281.563 1.281 1.281zM8.839 27.197L12.438 24l-3.599-3.197zM21.803 14.24c-.641-.641-1.839-1.437-3.839-1.437c-2.161 0-4.401.557-6 1.119V4.803H8.76V18.64L11 17.599s3.683-1.677 6.88-1.677c1.599 0 2 .881 2 1.677v9.599h3.203v-9.599c.079-.239.079-2-1.28-3.359M17.563 10h3.197c1.437-1.683 2.161-3.36 2.401-5.197h-3.197C19.64 6.64 18.839 8.318 17.563 10"],
    },
    {
      id: 'digitalocean',
      cat: 'dev',
      name: 'DigitalOcean',
      fr: 'Gère tes serveurs, bases et espaces DigitalOcean.',
      en: 'Manage your DigitalOcean servers, databases and spaces.',
      icon: ["M12.04 0C5.408-.02.005 5.37.005 11.992h4.638c0-4.923 4.882-8.731 10.064-6.855a6.95 6.95 0 014.147 4.148c1.889 5.177-1.924 10.055-6.84 10.064v-4.61H7.391v4.623h4.61V24c7.86 0 13.967-7.588 11.397-15.83-1.115-3.59-3.985-6.446-7.575-7.575A12.8 12.8 0 0012.039 0zM7.39 19.362H3.828v3.564H7.39zm-3.563 0v-2.978H.85v2.978z"],
    },
    {
      id: 'circleci',
      cat: 'dev',
      name: 'CircleCI',
      fr: 'Consulte tes pipelines et builds CircleCI.',
      en: 'Check your CircleCI pipelines and builds.',
      icon: ["M8.963 12c0-1.584 1.284-2.855 2.855-2.855 1.572 0 2.856 1.284 2.856 2.855 0 1.572-1.284 2.856-2.856 2.856-1.57 0-2.855-1.284-2.855-2.856zm2.855-12C6.215 0 1.522 3.84.19 9.025c-.01.036-.01.07-.01.12 0 .313.252.576.575.576H5.59c.23 0 .433-.13.517-.333.997-2.16 3.18-3.672 5.712-3.672 3.466 0 6.286 2.82 6.286 6.287 0 3.47-2.82 6.29-6.29 6.29-2.53 0-4.714-1.5-5.71-3.673-.097-.19-.29-.336-.517-.336H.755c-.312 0-.575.253-.575.576 0 .037.014.072.014.12C1.514 20.16 6.214 24 11.818 24c6.624 0 12-5.375 12-12 0-6.623-5.376-12-12-12z"],
    },
    {
      id: 'sourcegraph',
      cat: 'dev',
      name: 'Sourcegraph',
      fr: 'Cherche dans ton code et tes dépôts Sourcegraph.',
      en: 'Search your code and repositories on Sourcegraph.',
      viewBox: '0 0 32 32',
      icon: ["M12.453.005a3 3 0 0 0-.646.089C10 .505 8.932 2.313 9.343 4.125l1.87 6.729l-6.724-2.208C2.765 8.073.874 9.057.296 10.787c-.573 1.724.411 3.615 2.135 4.193l7.807 2.557l-5.417 6.078a3.5 3.5 0 0 0-.828 2.219a3.303 3.303 0 0 0 3.292 3.286c.906 0 1.807-.411 2.469-1.151l4.75-5.302l1.911 6.865a3.326 3.326 0 0 0 3.203 2.469h.005c.245 0 .573-.083.823-.161a3.355 3.355 0 0 0 2.297-4.115l-1.839-6.688l6.609 2.167c.411.083.74.161 1.068.161c1.484 0 2.719-.901 3.125-2.302c.578-1.724-.411-3.615-2.135-4.193l-7.641-2.505l5.422-6.047c1.229-1.401 1.151-3.453-.25-4.688c-1.396-1.234-3.453-1.151-4.688.245l-4.76 5.344l-1.901-6.906C15.321.875 13.946-.062 12.451.006z"],
    },
    {
      id: 'socket',
      cat: 'dev',
      name: 'Socket',
      fr: 'Surveille tes dépendances et alertes de sécurité Socket.',
      en: 'Monitor your Socket dependencies and security alerts.',
      icon: ["M2.93 11.171c0 5.92 3.778 10.957 9.063 12.829a13.652 13.652 0 0 0 6.513-4.89 13.497 13.497 0 0 0 2.564-7.939V3.274L11.997 0 2.933 3.274v7.897zm7.491-6.09h4.208L13.34 9.47h2.292l-6.264 9.446 1.486-6.858H8.365z"],
    },
    {
      id: 'newrelic',
      cat: 'dev',
      name: 'New Relic',
      fr: 'Consulte tes erreurs, logs et métriques New Relic.',
      en: 'Check your New Relic errors, logs and metrics.',
      icon: ["M8.0015 14.3091v7.384L12.0008 24V12.0008L1.6078 5.9996v4.6167ZM12.0008 0 2.8232 5.2976 6.8209 7.606l5.1799-2.9893 6.3936 3.6913v7.384l-5.1783 2.9908v4.6167l9.176-5.2991V5.9996Z"],
    },
    {
      id: 'betterstack',
      cat: 'dev',
      name: 'Better Stack',
      fr: 'Gère tes monitors, incidents et logs Better Stack.',
      en: 'Manage your Better Stack monitors, incidents and logs.',
      icon: ["m.7792 10.7479-.7654 6.6384a2.0957 2.0957 0 0 0 .696 1.8122l1.8965 1.672c.6494.5725 1.658.0145 1.5185-.84L2.6039 10.705c-.1723-1.056-1.7022-1.02-1.8247.0429Zm12.3733 8.714L8.63 6.431c-.5023-1.4472-2.6082-1.3845-3.0203.0898l-1.376 4.9234c-.156.559-.216.8822.0005 1.4212h.5225l1.8993 6.0694c.294.7324.9017 1.3009 1.6611 1.5538l2.8315.9435c1.2417.4137 2.4268-.7513 2.004-1.97zm10.6297-1.0332L15.7907 3.4433c-.6971-1.3072-2.5779-1.2727-3.227.0589l-1.9652 3.9555c-.2375.487-.1274.6608.07.9435.1585.2268.526.2447.6758.012.147-.2287.488-.2076.6058.0375l5.1379 10.687a2.735 2.735 0 0 0 2.1416 1.6016l2.7183.3476c1.4628.1924 2.5299-1.3539 1.8343-2.6582z"],
    },
    {
      id: 'upstash',
      cat: 'dev',
      name: 'Upstash',
      fr: 'Gère tes bases Redis, QStash et Workflows Upstash.',
      en: 'Manage your Upstash Redis databases, QStash and Workflows.',
      icon: ["M13.8027 0C11.193 0 8.583.9952 6.5918 2.9863c-3.9823 3.9823-3.9823 10.4396 0 14.4219 1.9911 1.9911 5.2198 1.9911 7.211 0 1.991-1.9911 1.991-5.2198 0-7.211L12 12c.9956.9956.9956 2.6098 0 3.6055-.9956.9955-2.6099.9955-3.6055 0-2.9866-2.9868-2.9866-7.8297 0-10.8164 2.9868-2.9868 7.8297-2.9868 10.8164 0l1.8028-1.8028C19.0225.9952 16.4125 0 13.8027 0zM12 12c-.9956-.9956-.9956-2.6098 0-3.6055.9956-.9955 2.6098-.9955 3.6055 0 2.9867 2.9868 2.9867 7.8297 0 10.8164-2.9867 2.9868-7.8297 2.9868-10.8164 0l-1.8028 1.8028c3.9823 3.9822 10.4396 3.9822 14.4219 0 3.9823-3.9824 3.9823-10.4396 0-14.4219-.9956-.9956-2.3006-1.4922-3.6055-1.4922-1.3048 0-2.6099.4966-3.6054 1.4922-1.9912 1.9912-1.9912 5.2198 0 7.211z"],
    },
    {
      id: 'mongodb',
      cat: 'dev',
      name: 'MongoDB Atlas',
      fr: 'Explore tes bases et clusters MongoDB Atlas.',
      en: 'Explore your MongoDB Atlas databases and clusters.',
      icon: ["M17.193 9.555c-1.264-5.58-4.252-7.414-4.573-8.115-.28-.394-.53-.954-.735-1.44-.036.495-.055.685-.523 1.184-.723.566-4.438 3.682-4.74 10.02-.282 5.912 4.27 9.435 4.888 9.884l.07.05A73.49 73.49 0 0111.91 24h.481c.114-1.032.284-2.056.51-3.07.417-.296.604-.463.85-.693a11.342 11.342 0 003.639-8.464c.01-.814-.103-1.662-.197-2.218zm-5.336 8.195s0-8.291.275-8.29c.213 0 .49 10.695.49 10.695-.381-.045-.765-1.76-.765-2.405z"],
    },
    {
      id: 'algolia',
      cat: 'dev',
      name: 'Algolia',
      fr: 'Cherche et gère tes index Algolia.',
      en: 'Search and manage your Algolia indexes.',
      icon: ["M12 0C5.445 0 .103 5.285.01 11.817c-.097 6.634 5.285 12.131 11.92 12.17a11.91 11.91 0 0 0 5.775-1.443.281.281 0 0 0 .052-.457l-1.122-.994a.79.79 0 0 0-.833-.14 9.693 9.693 0 0 1-3.923.77c-5.36-.067-9.692-4.527-9.607-9.888.084-5.293 4.417-9.573 9.73-9.573h9.73v17.296l-5.522-4.907a.407.407 0 0 0-.596.063 4.52 4.52 0 0 1-3.934 1.793 4.538 4.538 0 0 1-4.192-4.168 4.53 4.53 0 0 1 4.512-4.872 4.532 4.532 0 0 1 4.509 4.126c.018.205.11.397.265.533l1.438 1.275a.28.28 0 0 0 .462-.158 6.82 6.82 0 0 0 .099-1.725c-.232-3.376-2.966-6.092-6.345-6.3-3.873-.24-7.11 2.79-7.214 6.588-.1 3.7 2.933 6.892 6.634 6.974a6.75 6.75 0 0 0 4.136-1.294l7.212 6.394a.48.48 0 0 0 .797-.36V.456A.456.456 0 0 0 23.54 0Z"],
    },
    {
      id: 'mem0',
      cat: 'dev',
      name: 'Mem0',
      fr: 'Ajoute et recherche des souvenirs dans Mem0.',
      en: 'Add and search memories in Mem0.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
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
      id: 'calcom',
      cat: 'work',
      name: 'Cal.com',
      fr: 'Gère tes événements et disponibilités Cal.com.',
      en: 'Manage your Cal.com events and availability.',
      icon: ["M2.408 14.488C1.035 14.488 0 13.4 0 12.058c0-1.346.982-2.443 2.408-2.443.758 0 1.282.233 1.691.765l-.66.55a1.343 1.343 0 0 0-1.03-.442c-.93 0-1.44.711-1.44 1.57 0 .86.559 1.557 1.44 1.557.413 0 .765-.147 1.043-.443l.651.573c-.391.51-.929.743-1.695.743zM6.948 10.913h.89v3.49h-.89v-.51c-.185.362-.493.604-1.083.604-.943 0-1.695-.82-1.695-1.826 0-1.007.752-1.825 1.695-1.825.585 0 .898.241 1.083.604zm.026 1.758c0-.546-.374-.998-.964-.998-.568 0-.938.457-.938.998 0 .528.37.998.938.998.586 0 .964-.456.964-.998zM8.467 9.503h.89v4.895h-.89zM9.752 13.937a.53.53 0 0 1 .542-.528c.313 0 .533.242.533.528a.527.527 0 0 1-.533.537.534.534 0 0 1-.542-.537zM14.23 13.839c-.33.403-.832.658-1.426.658a1.806 1.806 0 0 1-1.84-1.826c0-1.007.778-1.825 1.84-1.825.572 0 1.07.241 1.4.622l-.687.577c-.172-.215-.396-.376-.713-.376-.568 0-.938.456-.938.998 0 .541.37.997.938.997.343 0 .58-.179.757-.42zM14.305 12.671c0-1.007.78-1.825 1.84-1.825 1.061 0 1.84.818 1.84 1.825 0 1.007-.779 1.826-1.84 1.826-1.06-.005-1.84-.82-1.84-1.826zm2.778 0c0-.546-.37-.998-.938-.998-.568-.004-.937.452-.937.998 0 .542.37.998.937.998.568 0 .938-.456.938-.998zM24 12.269v2.13h-.89v-1.911c0-.604-.281-.864-.704-.864-.396 0-.678.197-.678.864v1.91h-.89v-1.91c0-.604-.285-.864-.704-.864-.396 0-.744.197-.744.864v1.91h-.89v-3.49h.89v.484c.185-.376.52-.564 1.035-.564.489 0 .898.241 1.123.649.224-.417.554-.65 1.153-.65.731.005 1.299.56 1.299 1.442z"],
    },
    {
      id: 'toggl',
      cat: 'work',
      name: 'Toggl',
      fr: 'Suis ton temps et tes projets Toggl.',
      en: 'Track your time and Toggl projects.',
      viewBox: '0 0 32 32',
      icon: ["M16 0C7.161 0 0 7.161 0 16s7.161 16 16 16s16-7.161 16-16S24.839 0 16 0m-1.12 6.229h2.24v11.145h-2.24zM16 24.208a7.83 7.83 0 0 1-7.817-7.828a7.82 7.82 0 0 1 5.749-7.536v2.281a5.655 5.655 0 0 0-3.593 5.276a5.662 5.662 0 1 0 7.73-5.271V8.838a7.825 7.825 0 0 1 5.755 7.547a7.82 7.82 0 0 1-7.823 7.817z"],
    },
    {
      id: 'attio',
      cat: 'work',
      name: 'Attio',
      fr: 'Gère tes contacts, entreprises et notes Attio.',
      en: 'Manage your Attio contacts, companies and notes.',
      viewBox: '0 0 69 56',
      icon: ["M67.486 39.028L61.79 29.91s-.021-.038-.034-.055l-.45-.716a4.6 4.6 0 0 0-3.916-2.179l-9.176-.03l-.64 1.026l-10.966 17.548l-.606.97l4.595 7.342a4.59 4.59 0 0 0 3.929 2.178h12.86a4.67 4.67 0 0 0 3.925-2.174l.453-.725s.017-.02.021-.03l5.706-9.13a4.64 4.64 0 0 0 0-4.907zm-1.737 3.819l-5.706 9.13c-.025.042-.055.076-.08.11a.773.773 0 0 1-1.233-.114l-5.706-9.13a3 3 0 0 1-.17-.323a2.4 2.4 0 0 1-.122-.335a2.64 2.64 0 0 1 0-1.407c.063-.225.16-.45.288-.653l5.697-9.121l.012-.021a.72.72 0 0 1 .454-.327c.06-.017.11-.02.153-.03h.063c.132 0 .458.043.661.374l5.697 9.117a2.58 2.58 0 0 1 0 2.73zM50.63 16.967a4.66 4.66 0 0 0 0-4.908l-5.697-9.117l-.475-.768A4.61 4.61 0 0 0 40.53 0H27.67a4.61 4.61 0 0 0-3.929 2.179L.712 39.033A4.63 4.63 0 0 0 0 41.487c0 .865.246 1.717.708 2.45l6.175 9.889A4.6 4.6 0 0 0 10.808 56h12.86a4.59 4.59 0 0 0 3.93-2.179l.47-.746v-.008s.008-.013.008-.017l4.59-7.341l13.607-21.774l4.348-6.964zm-1.344-2.454c0 .47-.131.945-.398 1.365L26.33 51.982a.77.77 0 0 1-.661.364a.78.78 0 0 1-.661-.364l-5.701-9.134a2.59 2.59 0 0 1 0-2.726L41.864 4.027a.77.77 0 0 1 .662-.37c.131 0 .457.039.665.374l5.697 9.117c.267.42.398.894.398 1.365"],
    },
    {
      id: 'shortcut',
      cat: 'work',
      name: 'Shortcut',
      fr: 'Gère tes histoires et sprints Shortcut.',
      en: 'Manage your Shortcut stories and sprints.',
      icon: ["M7.665.545H24L16.604 8.44l7.254 7.036-7.473 7.978L0 23.451l7.427-7.929L.202 8.514Zm1.095 16.27-4.476 4.78 9.406.002Zm7.19 4.387 5.304-5.663-5.92-5.742-5.304 5.663ZM14 8.503 8.11 2.788 2.805 8.452l5.892 5.714Zm1.27-1.356 4.445-4.745h-9.336Z"],
    },
    {
      id: 'ticktick',
      cat: 'work',
      name: 'TickTick',
      fr: 'Gère tes tâches et listes TickTick.',
      en: 'Manage your TickTick tasks and lists.',
      icon: ["M12 0C5.383 0 0 5.383 0 12s5.383 12 12 12 12-5.383 12-12h-2.7c0 5.128-4.172 9.3-9.3 9.3-5.128 0-9.3-4.172-9.3-9.3 0-5.128 4.172-9.3 9.3-9.3V0Zm7.4 2.583-7.505 9.371L8.388 9.08l-2.002 2.436 4.741 3.888a1.573 1.573 0 0 0 2.231-.233l8.504-10.617L19.4 2.583Z"],
    },
    {
      id: 'evernote',
      cat: 'work',
      name: 'Evernote',
      fr: 'Cherche et crée des notes Evernote.',
      en: 'Search and create Evernote notes.',
      icon: ["M8.222 5.393c0 .239-.02.637-.256.895-.257.24-.652.259-.888.259H4.552c-.73 0-1.165 0-1.46.04-.159.02-.356.1-.455.14-.04.019-.04 0-.02-.02L8.38.796c.02-.02.04-.02.02.02-.04.099-.118.298-.138.457-.04.298-.04.736-.04 1.472v2.647zm5.348 17.869c-.67-.438-1.026-1.015-1.164-1.373a2.924 2.924 0 01-.217-1.095 3.007 3.007 0 013-3.004c.493 0 .888.398.888.895a.88.88 0 01-.454.776c-.099.06-.237.1-.336.12-.098.02-.473.06-.65.218-.198.16-.356.418-.356.697 0 .298.118.577.316.776.355.358.829.557 1.342.557a2.436 2.436 0 002.427-2.447c0-1.214-.809-2.29-1.875-2.766-.158-.08-.414-.14-.651-.2a8.04 8.04 0 00-.592-.1c-.829-.1-2.901-.755-3.04-2.605 0 0-.611 2.785-1.835 3.54-.118.06-.276.12-.454.16-.177.04-.374.06-.434.06-1.993.12-4.105-.517-5.565-2.03 0 0-.987-.815-1.5-3.103-.118-.558-.355-1.553-.493-2.488-.06-.338-.08-.597-.099-.836 0-.975.592-1.631 1.342-1.73h4.026c.69 0 1.086-.18 1.342-.42.336-.317.415-.775.415-1.312V1.354C9.05.617 9.703 0 10.669 0h.474c.197 0 .434.02.651.04.158.02.296.06.533.12 1.204.298 1.46 1.532 1.46 1.532s2.27.398 3.415.597c1.085.199 3.77.378 4.282 3.104 1.204 6.487.474 12.775.415 12.775-.849 6.129-5.901 5.83-5.901 5.83a4.1 4.1 0 01-2.428-.736zm4.54-13.034c-.652-.06-1.204.2-1.402.697-.04.1-.079.219-.059.278.02.06.06.08.099.1.237.12.631.179 1.204.239.572.06.967.1 1.223.06.04 0 .08-.02.119-.08.04-.06.02-.18.02-.28-.06-.536-.553-.934-1.204-1.014z"],
    },
    {
      id: 'retool',
      cat: 'work',
      name: 'Retool',
      fr: 'Interroge tes applis et workflows Retool.',
      en: 'Query your Retool apps and workflows.',
      icon: ["M0 2.2A2.2 2.2 0 0 1 2.2 0h8.6A2.2 2.2 0 0 1 13 2.2v1.7A1.1 1.1 0 0 1 11.9 5H1.1A1.1 1.1 0 0 1 0 3.9V2.2zm0 6.9A1.1 1.1 0 0 1 1.1 8h20.7a2.2 2.2 0 0 1 2.2 2.2v5.7a1.1 1.1 0 0 1-1.1 1.1H2.2A2.2 2.2 0 0 1 0 14.8V9.1zm11 12a1.1 1.1 0 0 1 1.1-1.1h10.8a1.1 1.1 0 0 1 1.1 1.1v.7a2.2 2.2 0 0 1-2.2 2.2h-8.6a2.2 2.2 0 0 1-2.2-2.2v-.7z"],
    },
    {
      id: 'elevenlabs',
      cat: 'create',
      name: 'ElevenLabs',
      fr: 'Génère voix et audio et gère tes agents ElevenLabs.',
      en: 'Generate speech and audio and manage your ElevenLabs agents.',
      icon: ["M4.6035 0v24h4.9317V0zm9.8613 0v24h4.9317V0z"],
    },
    {
      id: 'qovery',
      cat: 'dev',
      name: 'Qovery',
      fr: 'Gère tes applications et environnements Qovery.',
      en: 'Manage your Qovery apps and environments.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'sevalla',
      cat: 'dev',
      name: 'Sevalla',
      fr: 'Gère tes applications, bases et déploiements Sevalla.',
      en: 'Manage your Sevalla apps, databases and deployments.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'hostinger',
      cat: 'dev',
      name: 'Hostinger',
      fr: 'Gère tes sites, domaines et hébergements Hostinger.',
      en: 'Manage your Hostinger sites, domains and hosting.',
      icon: ["M16.415 0v7.16l5.785 3.384V2.949L16.415 0ZM1.8 0v11.237h18.815L14.89 8.09l-7.457-.003V3.024L1.8 0Zm14.615 20.894v-5.019l-7.514-.005c.007.033-5.82-3.197-5.82-3.197l19.119.091V24l-5.785-3.106ZM1.8 13.551v7.343l5.633 2.949v-6.988L1.8 13.551Z"],
    },
    {
      id: 'honeycomb',
      cat: 'dev',
      name: 'Honeycomb',
      fr: 'Explore tes traces, logs et alertes Honeycomb.',
      en: 'Explore your Honeycomb traces, logs and alerts.',
      viewBox: '0 0 50.6 48',
      icon: ["m26.1 32.7l4.4 7.6l-4.4 7.7h-8.7L13 40.3l4.4-7.6zm0-18.5l4.4 7.6l-4.4 7.7h-8.7L13 21.9l4.4-7.6h8.7zM10.7 24.8l3.6 6.3l-3.6 6.3H3.6L0 31.1l3.6-6.3zM45 0l5.7 10L45 20H33.6L28 10l5.7-10z"],
    },
    {
      id: 'incidentio',
      cat: 'dev',
      name: 'incident.io',
      fr: 'Gère tes incidents et astreintes incident.io.',
      en: 'Manage your incident.io incidents and on-call schedules.',
      viewBox: '0 0 48 48',
      icon: ["M20.378 41.19c.002-1.278.091-2.464.2-2.634c.16-.254.775-.31 3.388-.31c1.756 0 3.27.077 3.365.171s.219 1.256.275 2.583l.104 2.411l.794-.048c1.13-.067 3.784-1.546 5.41-3.013c5.05-4.558 6.37-11 3.683-17.96c-1.922-4.976-4.49-8.628-6.069-8.628c-.7 0-.953.294-1.2 1.395c-.366 1.627-1.345 2.751-1.906 2.189c-.096-.096-.282-1.058-.412-2.137c-.345-2.842-1.057-5.427-2.058-7.475c-1.21-2.473-1.925-3.31-2.757-3.229c-.585.057-.75.257-1.784 2.143c-1.62 2.96-3.11 5.163-6.84 10.125c-4.879 6.489-5.677 8.373-5.51 13.003c.072 2.003.198 2.796.655 4.13c1.266 3.696 3.828 6.715 7.205 8.49c1.547.812 2.256 1.074 2.99 1.102c.455.017.464-.03.467-2.307zm2.063-5.225c-2.168-.973-3.05-3.572-1.939-5.72c.177-.342.868-1.21 1.535-1.926c.667-.717 1.351-1.636 1.52-2.042s.425-.738.566-.738c.482 0 2.484 2.298 3.018 3.464c.774 1.69.882 3.823.26 5.108c-.867 1.792-3.177 2.655-4.96 1.854"],
    },
    {
      id: 'rootly',
      cat: 'dev',
      name: 'Rootly',
      fr: 'Gère tes incidents et post-mortems Rootly.',
      en: 'Manage your Rootly incidents and post-mortems.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'launchdarkly',
      cat: 'dev',
      name: 'LaunchDarkly',
      fr: 'Gère tes feature flags et expérimentations LaunchDarkly.',
      en: 'Manage your LaunchDarkly feature flags and experiments.',
      viewBox: '0 0 256 256',
      icon: ["M129.865 255.306a5.64 5.64 0 0 1-5.073-3.157a5.36 5.36 0 0 1 .507-5.637l59.98-82.584l-105.02 42.899a5.8 5.8 0 0 1-2.255.479a5.64 5.64 0 0 1-5.384-4.059a5.41 5.41 0 0 1 2.311-6.172l92.365-54.54l-162.632-9.357a5.637 5.637 0 0 1 0-11.106l162.717-9.33l-92.393-54.538a5.41 5.41 0 0 1-2.311-6.173a5.64 5.64 0 0 1 5.355-4.059a5.2 5.2 0 0 1 2.255.507l105.048 42.955l-59.98-82.555a5.36 5.36 0 0 1-.507-5.638A5.64 5.64 0 0 1 129.894 0c1.48.01 2.894.62 3.917 1.691L253.347 121.2a9.076 9.076 0 0 1 0 12.824L133.755 253.672a5.44 5.44 0 0 1-3.89 1.634"],
    },
    {
      id: 'logrocket',
      cat: 'dev',
      name: 'LogRocket',
      fr: 'Analyse tes sessions et erreurs LogRocket.',
      en: 'Analyze your LogRocket sessions and errors.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'apify',
      cat: 'dev',
      name: 'Apify',
      fr: 'Lance et consulte tes acteurs et données Apify.',
      en: 'Run and inspect your Apify actors and datasets.',
      viewBox: '0 0 512 142',
      icon: ["M81.23 0h58.268c1.185 0 2.146.96 2.146 2.146v89.048c0 2.133-2.774 2.96-3.942 1.175L79.433 3.321C78.5 1.894 79.523 0 81.23 0", "M60.414 0H2.146C.961 0 0 .96 0 2.146v89.048c0 2.133 2.774 2.96 3.942 1.175L62.21 3.321C63.144 1.894 62.12 0 60.414 0", "M69.824 71.295L3.63 137.985c-1.345 1.355-.385 3.659 1.523 3.659h131.39c1.9 0 2.864-2.288 1.535-3.646L72.881 71.307a2.146 2.146 0 0 0-3.057-.012", "M452.528 18.778H427.76c-7.748 0-11.07 3.874-11.07 10.93v6.78l36.087.002l20.617 47.598L494.01 36.49H512l-43.172 99.488h-17.712L464.4 105.26l-24.693-53.827H416.69v55.072h-17.71V51.433h-19.234V36.489h19.234v-10.24c0-13.56 7.471-21.585 23.384-21.585h30.164zM287.35 95.85v39.99h-17.433V36.49h17.572v11.07c1.245-2.63 8.857-12.593 24.076-12.593c18.265 0 33.209 13.7 33.209 36.53c0 22.97-14.944 36.53-33.209 36.53c-15.22 0-22.831-9.41-24.215-12.177m19.649-45.385c-12.038 0-19.786 8.995-19.786 21.033c0 11.9 7.748 21.032 19.786 21.032c12.176 0 19.925-9.133 19.925-21.032c0-12.039-7.748-21.033-19.925-21.033m-97.547 5.396h-17.85c1.383-7.472 10.378-21.17 32.378-21.17c21.724 0 33.762 11.346 33.762 27.95v23.661c.002 4.151 1.523 6.088 5.536 6.365v14.252h-5.536c-8.717-.138-14.39-3.46-16.327-9.686c-3.459 4.981-10.655 10.794-22.693 10.794c-16.466 0-28.92-9.41-28.92-23.662c0-14.114 10.655-21.724 27.951-21.724h22.97c0-8.44-6.504-13.837-16.743-13.837c-9.686 0-13.56 5.258-14.528 7.057m11.206 18.818c-8.162 0-13.42 3.044-13.42 9.41c0 6.78 6.365 10.792 15.22 10.792c9.963 0 18.266-4.982 18.266-14.252v-5.95zm150.659 31.826h-17.71V36.49h17.71zm.277-81.223H353.19V4.249h18.404z"],
    },
    {
      id: 'browserless',
      cat: 'dev',
      name: 'Browserless',
      fr: 'Automatise des pages web avec Browserless.',
      en: 'Automate web pages with Browserless.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'brightdata',
      cat: 'dev',
      name: 'Bright Data',
      fr: 'Recherche et collecte des données web avec Bright Data.',
      en: 'Search and collect web data with Bright Data.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'scrapfly',
      cat: 'dev',
      name: 'Scrapfly',
      fr: 'Scrape des pages web avec Scrapfly.',
      en: 'Scrape web pages with Scrapfly.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'reclaim',
      cat: 'work',
      name: 'Reclaim',
      fr: 'Planifie et protège tes créneaux avec Reclaim.',
      en: 'Schedule and protect your time with Reclaim.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'jotform',
      cat: 'work',
      name: 'Jotform',
      fr: 'Consulte tes formulaires et réponses Jotform.',
      en: 'View your Jotform forms and responses.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'pylon',
      cat: 'work',
      name: 'Pylon',
      fr: 'Gère tes conversations et tickets support Pylon.',
      en: 'Manage your Pylon support conversations and tickets.',
      viewBox: '0 0 98 29',
      icon: ["M21.344 4.156A12.43 12.43 0 0 0 12.5.5C9.16.5 6.02 1.798 3.66 4.155A12.4 12.4 0 0 0 0 12.98c0 3.335 1.3 6.468 3.66 8.825a12.44 12.44 0 0 0 8.843 3.656c3.341 0 6.481-1.297 8.842-3.654a12.4 12.4 0 0 0 3.661-8.826c0-3.335-1.3-6.468-3.66-8.825zm1.05 8.825c0 4.946-3.687 9.142-8.588 9.789V3.19c4.901.647 8.589 4.844 8.589 9.79zM4.828 6.756a9.84 9.84 0 0 1 6.371-3.566v3.566zm6.371 2.606v2.328H2.694c.105-.797.309-1.58.604-2.328zm0 4.932v2.329h-7.89a9.8 9.8 0 0 1-.61-2.33zm0 4.934v3.542a9.84 9.84 0 0 1-6.35-3.542z"],
    },
    {
      id: 'customerio',
      cat: 'work',
      name: 'Customer.io',
      fr: 'Gère tes campagnes et contacts Customer.io.',
      en: 'Manage your Customer.io campaigns and contacts.',
      viewBox: '0 0 256 180',
      icon: ["M127.843 102.423a51.21 51.21 0 1 0-51.21-51.186a51.186 51.186 0 0 0 51.21 51.186", "M128.161 128.016h-.171c-35.127-.009-65.777-23.834-74.453-57.872c-2.571-10.238-10.898-18.907-21.454-18.907H0c0 70.686 57.303 127.99 127.99 127.99h.171z", "M127.843 128.016h.147c35.13 0 65.785-23.829 74.452-57.872c2.597-10.238 10.923-18.907 21.48-18.907h32.082c-.013 70.69-57.323 127.99-128.014 127.99h-.147z", "M218.509 141.73a127.99 127.99 0 0 1-181.013 0l36.197-36.197c30 29.98 78.618 29.98 108.618 0z"],
    },
    {
      id: 'beehiiv',
      cat: 'work',
      name: 'Beehiiv',
      fr: 'Gère ta newsletter et tes abonnés Beehiiv.',
      en: 'Manage your Beehiiv newsletter and subscribers.',
      viewBox: '0 0 1544 1456',
      icon: ["M1342.4 684.4H202c-29.1 0-52.8-23.8-52.8-52.9v-80.6c0-91.1 73.9-165.1 165-165.1h914.7c91.1 0 165 74 165 165.1v80.6c1.3 29.1-22.5 52.9-51.5 52.9m-240.2-385.8h-660c-29.1 0-54.1-23.8-54.1-54.2C388.1 109.7 497.6 0 632.3 0h279.8c134.6 0 244.2 109.7 244.2 244.4c0 30.4-23.8 54.2-54.1 54.2m293 473h-1246C67.3 771.6 0 839 0 920.9s67.3 149.3 149.2 149.3h442.1c15.9-84.6 89.8-149.3 179.6-149.3c89.7 0 165 64.7 180.8 149.3h442.2c81.8 0 149.1-67.4 149.1-149.3s-66-149.3-147.8-149.3m-54.1 385.8H954.3V1456h290.4c81.9 0 149.2-67.4 149.2-149.3v-95.2c1.3-29-22.5-54.1-52.8-54.1m-1139.1 0c-29.1 0-54.2 23.7-54.2 54.1v95.2c0 81.9 67.4 149.3 149.2 149.3h290.4v-298.6z"],
    },
    {
      id: 'mailerlite',
      cat: 'work',
      name: 'MailerLite',
      fr: 'Gère tes campagnes et abonnés MailerLite.',
      en: 'Manage your MailerLite campaigns and subscribers.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'typefully',
      cat: 'create',
      name: 'Typefully',
      fr: 'Rédige et planifie tes publications Typefully.',
      en: 'Write and schedule your Typefully posts.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'recurly',
      cat: 'finance',
      name: 'Recurly',
      fr: 'Gère tes abonnements et factures Recurly.',
      en: 'Manage your Recurly subscriptions and invoices.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'ramp',
      cat: 'finance',
      name: 'Ramp',
      fr: 'Consulte tes dépenses, cartes et factures Ramp.',
      en: 'Review your Ramp expenses, cards and bills.',
      viewBox: '0 0 69.5 59',
      icon: ["M69.5 58.7v.3H31.6v-.3c5.5-3.1 9.2-6.2 12.6-9.5h15.6zM60.2 9.4L50.6 0h-.3s.2 17.5-16 33.5C18.5 49.1 0 49.2 0 49.2v.3L9.8 59s18.3.2 34.4-15.7c16.1-15.7 16-33.9 16-33.9"],
    },
    {
      id: 'clickhouse',
      cat: 'dev',
      name: 'ClickHouse',
      fr: 'Interroge tes services et données ClickHouse.',
      en: 'Query your ClickHouse services and data.',
      icon: ["M21.333 10H24v4h-2.667ZM16 1.335h2.667v21.33H16Zm-5.333 0h2.666v21.33h-2.666ZM0 22.665V1.335h2.667v21.33zm5.333-21.33H8v21.33H5.333Z"],
    },
    {
      id: 'appwrite',
      cat: 'dev',
      name: 'Appwrite',
      fr: 'Gère tes bases, fonctions et fichiers Appwrite.',
      en: 'Manage your Appwrite databases, functions and files.',
      icon: ["M24 17.291v5.29H10.557A10.58 10.58 0 0 1 0 12.715v-1.43c.048-.735.174-1.463.374-2.171C1.63 4.673 5.713 1.419 10.557 1.419c4.844 0 8.927 3.254 10.183 7.695h-5.749a5.283 5.283 0 0 0-4.434-2.404 5.282 5.282 0 0 0-4.434 2.404A5.23 5.23 0 0 0 5.267 12a5.27 5.27 0 0 0 1.66 3.848 5.27 5.27 0 0 0 3.63 1.443H24Zm0-6.734v5.291h-9.813A5.276 5.276 0 0 0 15.848 12c0-.5-.07-.984-.199-1.443H24Z"],
    },
    {
      id: 'assemblyai',
      cat: 'dev',
      name: 'AssemblyAI',
      fr: 'Transcris et analyse des audios avec AssemblyAI.',
      en: 'Transcribe and analyze audio with AssemblyAI.',
      viewBox: '0 0 24 24',
      icon: ["M10.595 1.5a3.695 3.695 0 0 0-3.444 2.355L0 22.26h5.432l5.629-14.486h.002a.96.96 0 0 1 1.782 0h.75V4.835h-1.393L13.498 1.5z", "M7.151 3.855a3.7 3.7 0 0 1 3.26-2.35l-.002-.005h2.996c1.524 0 2.893.936 3.444 2.355L24 22.26h-5.525L11.54 4.413a2.528 2.528 0 0 0-4.609.006z"],
    },
    {
      id: 'vapi',
      cat: 'dev',
      name: 'Vapi',
      fr: 'Gère tes assistants vocaux et appels Vapi.',
      en: 'Manage your Vapi voice assistants and calls.',
      viewBox: '0 0 512 164',
      icon: ["M83.07 60.765c10.427 5.346 22.288 2.619 29.836-6.337q7.201-8.612 14.041-17.515a24.1 24.1 0 0 1 19.038-9.44a23.58 23.58 0 0 1 21.875 14.776l33.904 84.273c.443 1.106-.814 2.138-1.779 1.445c-10.155-7.26-41.492-29.21-65.303-40.903c-10.213-5.008-21.724-2.603-28.964 6.165c-6.368 7.72-13.352 17.202-18.443 24.311a24.83 24.83 0 0 1-20.144 10.463a24.25 24.25 0 0 1-22.496-15.22L.09 1.685C-.379.51 1.071-.537 2.011.313C14.174 11.36 52.36 45.023 83.07 60.765M401.094 43.7a44.6 44.6 0 0 1 34.634-16.305c27.373 0 48.873 21.375 48.873 50.255s-21.323 50.156-48.696 50.156c-14.276 0-26.794-6.05-34.81-15.804v51.517h-17.802V27.394h17.796zm-67.718-16.305c24.959 0 40.288 15.1 40.288 38.634v61.688h-17.682v-15.21c-6.29 9.024-17.89 15.294-30.07 15.3c-21.228 0-34.79-11.377-34.79-28.636c0-18.83 15.92-31.572 45.008-31.572h19.456v-3.14c0-13.728-8.45-22.162-22.6-22.162c-11.987 0-22.012 7.844-22.794 18.83h-18.089c.986-19.613 18.282-33.732 41.273-33.732m-90.151 76.835l29.871-76.835h19.508l-40.596 100.322h-18.537L192.667 27.394h18.924zM512 127.716h-17.99V27.394H512zM336.72 81.128c-18.078 0-27.905 6.082-27.905 17.65c0 8.826 6.676 14.902 18.47 14.902c16.315 0 28.692-13.138 28.692-29.61v-2.942zm97.422-36.068c-18.579 0-33.048 13.468-33.048 32.985c0 18.924 14.47 32.782 33.048 32.782c18.183 0 32.657-14.442 32.657-32.782c0-18.933-14.474-32.985-32.657-32.985M512 17.948h-17.99V0H512z"],
    },
    {
      id: 'icons8',
      cat: 'create',
      name: 'Icons8',
      fr: 'Trouve des icônes, photos et illustrations Icons8.',
      en: 'Find Icons8 icons, photos and illustrations.',
      icon: ["M12 0H0v24h12zM18 12c3.3137 0 6-2.6863 6-6s-2.6863-6-6-6-6 2.6863-6 6 2.6863 6 6 6zM18 24c3.3137 0 6-2.6863 6-6s-2.6863-6-6-6-6 2.6863-6 6 2.6863 6 6 6z"],
    },
    {
      id: 'invideo',
      cat: 'create',
      name: 'InVideo',
      fr: 'Crée et modifie des vidéos avec InVideo.',
      en: 'Create and edit videos with InVideo.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'tavus',
      cat: 'create',
      name: 'Tavus',
      fr: 'Crée des vidéos et avatars IA avec Tavus.',
      en: 'Create AI videos and avatars with Tavus.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'opusclip',
      cat: 'create',
      name: 'Opus Clip',
      fr: 'Découpe et republie tes vidéos avec Opus Clip.',
      en: 'Clip and republish your videos with Opus Clip.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'productive',
      cat: 'work',
      name: 'Productive',
      fr: 'Gère tes projets, temps et factures Productive.',
      en: 'Manage your Productive projects, time and invoices.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'rocketlane',
      cat: 'work',
      name: 'Rocketlane',
      fr: 'Gère tes projets clients et tâches Rocketlane.',
      en: 'Manage your Rocketlane client projects and tasks.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'productboard',
      cat: 'work',
      name: 'Productboard',
      fr: 'Consulte tes idées et feuilles de route Productboard.',
      en: 'Review your Productboard ideas and roadmaps.',
      viewBox: '0 0 256 168',
      icon: ["m85.327 83.997l85.327 83.996H0z", "m0 0l85.327 83.997L170.654 0z", "m85.341 83.997l85.327 83.996l85.327-83.996L170.668 0z"],
    },
    {
      id: 'featurebase',
      cat: 'work',
      name: 'Featurebase',
      fr: 'Gère tes demandes de fonctionnalités Featurebase.',
      en: 'Manage your Featurebase feature requests.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'vultr',
      cat: 'dev',
      name: 'Vultr',
      fr: 'Gère tes serveurs, bases et réseaux Vultr.',
      en: 'Manage your Vultr servers, databases and networks.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'thinkific',
      cat: 'work',
      name: 'Thinkific',
      fr: 'Gère tes cours et élèves Thinkific.',
      en: 'Manage your Thinkific courses and students.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'ahrefs',
      cat: 'work',
      name: 'Ahrefs',
      fr: 'Analyse ton SEO et tes backlinks avec Ahrefs.',
      en: 'Analyze your SEO and backlinks with Ahrefs.',
      viewBox: '0 0 128 128',
      icon: ["M24 8v24h64v16l-26.104.456C26.8 51.712 16 60.08 16 84.96v6.512C16 110.536 30.328 120 48 120c7.984 0 16.32-1.56 25.04-5.976L88 108v12h24V8zm64 76l-18.112 7.472c-6.296 3.488-12.832 5.344-17.92 5.344C45.68 96.816 40 95.68 40 88v-5.12c.48-8.136 7.376-11.176 26.256-13.032L88 68z"],
    },
    {
      id: 'attention',
      cat: 'work',
      name: 'Attention',
      fr: 'Analyse tes appels et opportunités commerciales Attention.',
      en: 'Analyze your sales calls and opportunities with Attention.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'baserow',
      cat: 'dev',
      name: 'Baserow',
      fr: 'Gère tes bases et lignes Baserow.',
      en: 'Manage your Baserow databases and rows.',
      icon: ["M1.291.068A1.29 1.29 0 0 0 0 1.36v3.352a1.29 1.29 0 0 0 1.291 1.291h3.354a1.29 1.29 0 0 0 1.289-1.291V1.359A1.29 1.29 0 0 0 4.644.07Zm9.033 0a1.29 1.29 0 0 0-1.29 1.291v3.352a1.29 1.29 0 0 0 1.29 1.291H22.71A1.29 1.29 0 0 0 24 4.711V1.359A1.29 1.29 0 0 0 22.709.07ZM1.291 9.033A1.29 1.29 0 0 0 0 10.323v3.353a1.29 1.29 0 0 0 1.291 1.29h21.418A1.29 1.29 0 0 0 24 13.677v-3.354a1.29 1.29 0 0 0-1.291-1.289Zm0 8.965A1.29 1.29 0 0 0 0 19.289v3.352a1.29 1.29 0 0 0 1.291 1.29h12.385a1.29 1.29 0 0 0 1.29-1.29v-3.352a1.29 1.29 0 0 0-1.29-1.291zm18.064 0a1.29 1.29 0 0 0-1.289 1.291v3.352a1.29 1.29 0 0 0 1.29 1.29h3.353A1.29 1.29 0 0 0 24 22.642v-3.352a1.29 1.29 0 0 0-1.291-1.291z"],
    },
    {
      id: 'capacities',
      cat: 'work',
      name: 'Capacities',
      fr: 'Cherche et crée tes notes et objets Capacities.',
      en: 'Search and create your Capacities notes and objects.',
      viewBox: '0 0 48 48',
      icon: ["M21.108 2.715a29 29 0 0 1 10.98 41.19"],
    },
    {
      id: 'kit',
      cat: 'work',
      name: 'Kit',
      fr: 'Gère tes abonnés et campagnes email Kit.',
      en: 'Manage your Kit email subscribers and campaigns.',
      icon: ["m3.5 11.633-2.434 2.408V8.687a.53.53 0 0 0-.533-.527.53.53 0 0 0-.533.527v6.624a.528.528 0 0 0 .532.526.533.533 0 0 0 .377-.153l2.974-2.939 2.974 2.94a.535.535 0 0 0 .754 0 .522.522 0 0 0 0-.746l-2.974-2.938L7.61 9.06a.522.522 0 0 0 0-.745.538.538 0 0 0-.753 0l-3.344 3.307c-.003 0-.005.003-.007.005l-.007.006v-.001zm8.826 4.206a.53.53 0 0 1-.533-.526V8.688a.53.53 0 0 1 .533-.528.53.53 0 0 1 .533.528v6.624a.53.53 0 0 1-.533.526v.001zm7.257-6.624v6.098c0 .29.238.526.532.526a.53.53 0 0 0 .533-.526V9.215h2.818A.53.53 0 0 0 24 8.688a.53.53 0 0 0-.533-.527h-6.702a.53.53 0 0 0-.533.527.53.53 0 0 0 .533.527h2.819-.001z"],
    },
    {
      id: 'crisp',
      cat: 'work',
      name: 'Crisp',
      fr: 'Gère tes conversations et contacts Crisp.',
      en: 'Manage your Crisp conversations and contacts.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'everhour',
      cat: 'work',
      name: 'Everhour',
      fr: 'Suis ton temps et tes projets Everhour.',
      en: 'Track your Everhour time and projects.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'happyscribe',
      cat: 'create',
      name: 'HappyScribe',
      fr: 'Transcris et sous-titre tes vidéos et audios avec HappyScribe.',
      en: 'Transcribe and caption your videos and audio with HappyScribe.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'drip',
      cat: 'work',
      name: 'Drip',
      fr: 'Gère tes contacts et automatisations Drip.',
      en: 'Manage your Drip contacts and automations.',
      viewBox: '0 0 512 183',
      icon: ["M455.314 36.571c16.457 0 30.476 5.486 40.838 15.239S512 75.58 512 92.038c0 17.067-5.486 30.476-15.848 40.229s-24.38 15.238-41.447 15.238s-29.257-5.486-40.229-17.676v53.028h-19.505V39.01h19.505v15.847c9.753-11.58 22.553-18.286 40.838-18.286M248.686 0v143.238H229.18V127.39c-10.362 12.8-24.381 18.896-40.838 18.896s-31.086-5.486-40.838-15.238c-9.753-9.753-15.848-23.772-15.848-40.229c0-17.067 5.486-30.476 15.848-40.229s24.38-15.238 40.838-15.238c17.676 0 29.867 5.486 40.838 17.677V0zm87.771 36.571v17.677h-46.933v92.038h-18.895V36.57zm34.743 1.22v108.495h-18.286V37.79zM16.457 88.38v1.829c0 24.38 20.114 39.009 38.4 39.009s38.4-14.629 38.4-39.01V88.38h16.457v1.829c0 33.523-27.428 55.466-54.857 55.466S0 123.733 0 90.21v-1.83zm436.42-34.133c-23.772 0-38.4 14.019-38.4 37.79s14.628 38.4 38.4 38.4c24.38 0 39.009-14.019 39.009-38.4c0-23.771-14.629-37.79-39.01-37.79M190.17 52.419c-23.771 0-38.4 14.02-38.4 38.4c0 23.771 14.629 37.79 38.4 37.79c24.381 0 39.01-14.019 39.01-37.79s-14.629-38.4-39.01-38.4m-168.228-.61c6.06 0 10.971 4.913 10.971 10.972c0 6.06-4.912 10.971-10.971 10.971S10.97 68.84 10.97 62.781S15.884 51.81 21.943 51.81m32.914 0c6.06 0 10.972 4.913 10.972 10.972c0 6.06-4.913 10.971-10.972 10.971c-6.06 0-10.971-4.912-10.971-10.971S48.798 51.81 54.857 51.81m32.914 0c6.06 0 10.972 4.913 10.972 10.972c0 6.06-4.912 10.971-10.972 10.971S76.8 68.84 76.8 62.781S81.712 51.81 87.771 51.81M54.857 0c12.19 10.971 22.553 23.771 32.305 36.571H66.438l-11.58-15.847L43.275 36.57H22.552c9.753-12.8 20.115-25.6 32.305-36.571m312.686 1.829c3.657 1.828 5.486 5.485 5.486 9.752s-1.829 8.533-5.486 10.362q-5.485 3.657-10.972 0c-3.657-1.829-5.485-6.095-5.485-10.362s1.828-7.924 5.485-9.752q5.487-3.658 10.972 0"],
    },
    {
      id: 'outline',
      cat: 'work',
      name: 'Outline',
      fr: 'Cherche et rédige tes documents Outline.',
      en: 'Search and write your Outline documents.',
      icon: ["M 15.081 21.857 L 15.081 22.459 C 15.081 23.636 13.812 24.378 12.785 23.8 L 3.543 18.602 C 3.058 18.329 2.758 17.816 2.758 17.26 L 2.758 6.742 C 2.758 6.185 3.058 5.672 3.543 5.399 L 12.785 0.201 C 13.812 -0.378 15.082 0.365 15.081 1.544 L 15.081 2.145 L 16.178 1.814 C 17.167 1.517 18.163 2.258 18.162 3.29 L 18.162 3.915 L 19.511 3.746 C 20.431 3.632 21.243 4.348 21.242 5.275 L 21.242 18.726 C 21.243 19.652 20.431 20.37 19.511 20.254 L 18.162 20.085 L 18.162 20.71 C 18.163 21.743 17.167 22.484 16.178 22.186 L 15.081 21.857 Z M 15.081 20.249 L 16.621 20.71 L 16.621 3.29 L 15.081 3.753 L 15.081 20.249 Z M 18.162 5.467 L 18.162 18.534 L 19.702 18.726 L 19.702 5.275 L 18.162 5.467 Z M 2.758 16.801 L 2.758 7.2 L 2.758 16.801 Z M 4.298 6.742 L 4.298 17.26 L 13.54 22.459 L 13.54 1.544 L 4.298 6.742 Z M 5.838 7.765 L 7.379 6.995 L 7.379 17.005 L 5.838 16.235 L 5.838 7.765 Z"],
    },
    {
      id: 'harvest',
      cat: 'work',
      name: 'Harvest',
      fr: 'Suis ton temps et tes factures Harvest.',
      en: 'Track your Harvest time and invoices.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'heptabase',
      cat: 'work',
      name: 'Heptabase',
      fr: 'Explore tes notes et cartes Heptabase.',
      en: 'Explore your Heptabase notes and cards.',
      viewBox: '0 0 824 824',
      icon: ["M216 237.833C216 212.52 236.52 192 261.833 192s45.834 20.52 45.834 45.833v275c0 25.313-20.521 45.834-45.834 45.834S216 538.146 216 512.833zm201.668 73.333c0-25.313 20.52-45.833 45.833-45.833s45.834 20.52 45.834 45.833v275c0 25.313-20.521 45.834-45.834 45.834s-45.833-20.521-45.833-45.834V480.75a33.75 33.75 0 0 0-21.301-31.37l-3.832-1.52a84.04 84.04 0 0 0-64.753 1.151a33.62 33.62 0 0 0-20.114 30.785V344.203a33.62 33.62 0 0 0 20.114 30.785a84.04 84.04 0 0 0 64.753 1.152l3.832-1.521a33.75 33.75 0 0 0 21.301-31.369z"],
    },
    {
      id: 'mailshake',
      cat: 'work',
      name: 'Mailshake',
      fr: 'Gère tes campagnes de prospection Mailshake.',
      en: 'Manage your Mailshake outreach campaigns.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'meltwater',
      cat: 'work',
      name: 'Meltwater',
      fr: 'Surveille ta veille médias et réseaux Meltwater.',
      en: 'Monitor your Meltwater media and social insights.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'outreach',
      cat: 'work',
      name: 'Outreach',
      fr: 'Gère tes séquences et comptes Outreach.',
      en: 'Manage your Outreach sequences and accounts.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'savvycal',
      cat: 'work',
      name: 'SavvyCal',
      fr: 'Planifie tes rendez-vous avec SavvyCal.',
      en: 'Schedule your meetings with SavvyCal.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'slite',
      cat: 'work',
      name: 'Slite',
      fr: 'Cherche et rédige tes documents Slite.',
      en: 'Search and write your Slite documents.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'statsig',
      cat: 'dev',
      name: 'Statsig',
      fr: 'Gère tes feature flags et expériences Statsig.',
      en: 'Manage your Statsig feature flags and experiments.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'streak',
      cat: 'work',
      name: 'Streak',
      fr: 'Gère tes pipelines et contacts dans Streak.',
      en: 'Manage your Streak pipelines and contacts.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'supademo',
      cat: 'work',
      name: 'Supademo',
      fr: 'Crée et partage des démos interactives Supademo.',
      en: 'Create and share Supademo interactive demos.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'timely',
      cat: 'work',
      name: 'Timely',
      fr: 'Suis ton temps et tes projets Timely.',
      en: 'Track your Timely time and projects.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'yext',
      cat: 'work',
      name: 'Yext',
      fr: 'Gère tes fiches et données locales Yext.',
      en: 'Manage your Yext listings and local data.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'nimble',
      cat: 'work',
      name: 'Nimble',
      fr: 'Gère tes contacts et relations Nimble.',
      en: 'Manage your Nimble contacts and relationships.',
      viewBox: '0 0 128 128',
      icon: ["M64 51.328L2.262 30.414v61.512L64 116.316Zm0 0", "M125.738 30.414L64 51.328v64.988l61.738-24.39zm0 0", "M125.84 30.414L64.102 10.117L2.367 30.414l61.735 20.914Zm0 0", "M91.781 58.195s1.938-2.254 2.625-2.05c1.785.535 4.285 1.59 5.239.683c1.44-1.367 3.164-2.117 3.164-2.117l-.024-16.492l-11.004 3.718zm0 0", "m41.055 17.703l61.742 20.516l-10.973 3.718l-61.836-20.605Zm0 0", "M42.777 74.527c-1.074-5.183-6.465-10.64-12.574-11.953c-5.894-1.27-10.39 1.645-11.258 5.856l-1.023 1.093l-1.43-4.648l-1.09-7.43l1.875 1.614c.52-.707.891-1.266 2.23-2.133l1.302-3.856l2.23 3.043c1.527-.254 3.066-.543 4.867-.097l2.297-2.832l2.348 3.695c1.91.246 3.601 1.168 5.328 2.078l2.617-2.371l1.582 4.824c1.68 1.61 2.152 2.422 2.82 3.488l2.473-.886l-1.45 7.96l-1.855 4.41zm0 0", "m44.285 75.328l-1.508-.941l-2.672 4.093l-3.558.497l-6.344-6.883l-5.992 3.39l-3.074-2.246l-2.192-4.93l-1.195.188l-1.258-3.746l2.453 11.469c1.774 6.203 7.43 10.89 11.258 12.175c3.969 1.333 10.402.426 12.574-5.171l3.145-11.391Zm0 0"],
    },
    {
      id: 'circleback',
      cat: 'work',
      name: 'Circleback',
      fr: 'Consulte tes réunions, notes et résumés Circleback.',
      en: 'Review your Circleback meetings, notes and summaries.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'coda',
      cat: 'work',
      name: 'Coda',
      fr: 'Gère tes docs, tables et automatisations Coda.',
      en: 'Manage your Coda docs, tables and automations.',
      icon: ["M21.194 0H2.806A2.01 2.01 0 0 0 .8 2v20c0 1.1.903 2 2.006 2h18.388a2.01 2.01 0 0 0 2.006-2v-.933c-.033-1.2-.067-3.7-.067-4.834 0-.633-.468-1.166-1.07-1.166-.668 0-1.103.4-1.437.733-1.003.9-2.508 1.067-3.812.833-.601-.133-1.17-.3-1.638-.6-1.438-.833-2.374-2.4-2.374-4.066 0-1.667.936-3.2 2.374-4.067.502-.3 1.07-.467 1.638-.6 1.27-.233 2.809-.067 3.812.833.367.334.802.734 1.437.734.602 0 1.07-.534 1.07-1.167 0-1.1.034-3.633.067-4.833V2c0-1.1-.903-2-2.006-2Z"],
    },
    {
      id: 'huggingface',
      cat: 'dev',
      name: 'Hugging Face',
      fr: 'Cherche modèles, datasets et espaces Hugging Face.',
      en: 'Search Hugging Face models, datasets and spaces.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'mural',
      cat: 'work',
      name: 'Mural',
      fr: 'Crée et modifie tes tableaux Mural.',
      en: 'Create and edit your Mural boards.',
      icon: ["M20.53 8.118H24v13.258h-3.47V8.118zM5.497 6.094A2.03 2.03 0 0 1 7.524 8.12h3.47a5.503 5.503 0 0 0-5.497-5.497A5.503 5.503 0 0 0 0 8.121h3.47a2.03 2.03 0 0 1 2.027-2.027zm2.027 15.285 3.47-.002V8.12h-3.47v13.258zm8.952-.005v-3.468h-3.47l-2.013.001v3.47l5.483-.003zm0-13.256a2.03 2.03 0 0 1 2.027-2.027V2.62a5.503 5.503 0 0 0-5.497 5.497v9.788h3.47V8.118zm4.055 0H24a5.503 5.503 0 0 0-5.497-5.497v3.47a2.03 2.03 0 0 1 2.027 2.027zM0 21.378h3.47V8.122H0V21.38z"],
    },
    {
      id: 'adalo',
      cat: 'dev',
      name: 'Adalo',
      fr: 'Gère tes applis et collections Adalo.',
      en: 'Manage your Adalo apps and collections.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'affinity',
      cat: 'work',
      name: 'Affinity',
      fr: 'Gère tes contacts et relations Affinity.',
      en: 'Manage your Affinity contacts and relationships.',
      viewBox: '0 0 240 240',
      icon: ["M15 0A15 15 0 0 0 0 15v210a15 15 0 0 0 15 15h210a15 15 0 0 0 15-15V15a15 15 0 0 0-15-15z", "M112.908 165.979c-10.413 0-17.037-6.317-17.037-14.329c0-34.287 90.164-41.151 90.164-77.563c0-22.213-25.731-31.787-58.577-31.787c-19.98 0-42.571 3.698-63.552 10.315v43.438c30.919-22.52 65.272-32.16 87.4-32.16c13.914 0 23.355 3.882 23.355 10.838c0 28.658-124.353 24.117-124.353 86.042c0 23.736 16.321 37.335 39.283 37.335c34.732 0 61.003-33.753 80.657-74.897l3.982 1.43c-10.351 25.143-31.771 52.712-35.943 70.434h44.715V103.39h-10.327c-14.99 32.574-36.957 62.59-59.767 62.59"],
    },
    {
      id: 'airwallex',
      cat: 'finance',
      name: 'Airwallex',
      fr: 'Consulte tes paiements et comptes Airwallex.',
      en: 'Review your Airwallex payments and accounts.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'arcade',
      cat: 'create',
      name: 'Arcade',
      fr: 'Crée des démos interactives avec Arcade.',
      en: 'Create interactive demos with Arcade.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'bamboohr',
      cat: 'work',
      name: 'BambooHR',
      fr: 'Consulte tes employés et congés BambooHR.',
      en: 'Review your BambooHR employees and time off.',
      viewBox: '0 0 48 48',
      icon: ["m23.757 30.63l.071-22.687m-10.223 3.14c4.192 1.818 5.22 7.141 6.266 11.248c-2.561 1.81-10.287-2.452-14.371-9.6c4.174.573 8.603 2.21 14.42 9.63"],
    },
    {
      id: 'basecamp',
      cat: 'work',
      name: 'Basecamp',
      fr: 'Gère tes projets, listes et messages Basecamp.',
      en: 'Manage your Basecamp projects, lists and messages.',
      icon: ["M12.6516 22.453c-4.0328 0-7.575-1.5542-10.244-4.4946a1.11 1.11 0 0 1-.219-1.1338c.7008-1.8884 2.5935-6.2808 5.0205-6.2948h.0125c1.219 0 2.1312.9655 2.8648 1.7412.2192.2324.555.5875.7818.7611.5656-.5587 1.6775-2.4158 2.5422-4.2779.259-.5567.9203-.7985 1.4765-.5402.557.2584.7988.919.5404 1.4762-2.6217 5.6503-4.019 5.6503-4.478 5.6503-1.022 0-1.7628-.7843-2.4791-1.5422-.3208-.339-.9878-1.045-1.2482-1.045h-.0004c-.5665.095-1.8085 2.0531-2.6966 4.2034 2.1925 2.1722 4.9232 3.2726 8.1266 3.2726 4.3955 0 7.683-1.1964 9.0996-3.2953-.4888-5.585-3.5642-13.1634-9.0996-13.1634-4.6855 0-8.2152 3.264-10.4915 9.7007-.205.579-.8416.8828-1.4187.6776-.5789-.2047-.882-.8398-.6776-1.4185 2.624-7.421 6.859-11.1833 12.5878-11.1833 7.4826 0 10.9304 9.5613 11.3458 15.588a1.1154 1.1154 0 0 1-.1456.6314c-1.7407 3.0221-5.7182 4.6864-11.2002 4.6864Z"],
    },
    {
      id: 'braze',
      cat: 'work',
      name: 'Braze',
      fr: 'Gère tes campagnes et utilisateurs Braze.',
      en: 'Manage your Braze campaigns and users.',
      viewBox: '0 0 256 256',
      icon: ["M115.665 146.618c2.095-20.014 14.662-36.305 29.324-36.305s22.575 16.29 20.48 36.305s-14.196 36.538-27.927 36.538s-24.902-12.567-21.877-36.538M128 237.382a109.15 109.15 0 0 1-84.247-39.564c18.152 5.818 38.4.698 54.225-14.894a52 52 0 0 0 4.655-5.353c7.214 15.593 21.178 23.505 35.142 23.505c23.738 0 43.752-24.436 46.08-54.69c2.327-30.255-14.662-54.226-37.237-54.226a44 44 0 0 0-23.273 6.284l6.982-40.728a11.4 11.4 0 0 0-2.094-9.309c-2.095-3.258-3.957-4.654-6.75-4.654h-32.58a3.956 3.956 0 0 0-3.724 3.49a93 93 0 0 0-1.862 11.637c-.232 2.56 1.63 3.49 3.724 3.49h23.738c-3.723 23.274-11.17 68.423-13.265 79.826a57.5 57.5 0 0 1-15.128 28.626c-13.032 13.033-37.003 16.058-51.2 1.862c-4.887-5.12-12.567-17.688-12.567-44.684C18.618 67.59 67.59 18.618 128 18.618S237.382 67.59 237.382 128S188.41 237.382 128 237.382M128 0C57.308 0 0 57.308 0 128s57.308 128 128 128s128-57.308 128-128A128 128 0 0 0 128 0"],
    },
    {
      id: 'builder',
      cat: 'dev',
      name: 'Builder.io',
      fr: 'Gère tes pages et contenus Builder.io.',
      en: 'Manage your Builder.io pages and content.',
      viewBox: '0 0 256 293',
      icon: ["M256 82.32a82.17 82.17 0 0 1-30.548 64.032L5.802 21.622a12 12 0 0 1-2.32-1.726A11.63 11.63 0 0 1 0 11.613A11.61 11.61 0 0 1 11.608 0H173.72a82.25 82.25 0 0 1 58.182 24.112A82.33 82.33 0 0 1 256 82.32", "M256 210.38a82.3 82.3 0 0 1-6.256 31.508a82.3 82.3 0 0 1-17.835 26.716a82.3 82.3 0 0 1-58.19 24.117H11.61a11.6 11.6 0 0 1-6.432-2.027a11.6 11.6 0 0 1-4.216-5.26a11.6 11.6 0 0 1-.585-6.72a11.6 11.6 0 0 1 3.242-5.911a11.3 11.3 0 0 1 2.184-1.704l86.444-49.085l133.189-75.645A82.23 82.23 0 0 1 256 210.38", "M225.452 146.352L92.246 222.014l-86.44 49.085a11 11 0 0 0-2.285 1.687A180.94 180.94 0 0 0 54.87 146.352A180.84 180.84 0 0 0 3.539 19.896a12 12 0 0 0 2.324 1.726z"],
    },
    {
      id: 'circle',
      cat: 'work',
      name: 'Circle',
      fr: 'Gère tes espaces et membres Circle.',
      en: 'Manage your Circle spaces and members.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'cision',
      cat: 'work',
      name: 'Cision',
      fr: 'Surveille ta veille presse et médias Cision.',
      en: 'Monitor your Cision press and media coverage.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'clerk',
      cat: 'dev',
      name: 'Clerk',
      fr: 'Gère tes utilisateurs et organisations Clerk.',
      en: 'Manage your Clerk users and organizations.',
      icon: ["m21.47 20.829-2.881-2.881a.572.572 0 0 0-.7-.084 6.854 6.854 0 0 1-7.081 0 .576.576 0 0 0-.7.084l-2.881 2.881a.576.576 0 0 0-.103.69.57.57 0 0 0 .166.186 12 12 0 0 0 14.113 0 .58.58 0 0 0 .239-.423.576.576 0 0 0-.172-.453Zm.002-17.668-2.88 2.88a.569.569 0 0 1-.701.084A6.857 6.857 0 0 0 8.724 8.08a6.862 6.862 0 0 0-1.222 3.692 6.86 6.86 0 0 0 .978 3.764.573.573 0 0 1-.083.699l-2.881 2.88a.567.567 0 0 1-.864-.063A11.993 11.993 0 0 1 6.771 2.7a11.99 11.99 0 0 1 14.637-.405.566.566 0 0 1 .232.418.57.57 0 0 1-.168.448Zm-7.118 12.261a3.427 3.427 0 1 0 0-6.854 3.427 3.427 0 0 0 0 6.854Z"],
    },
    {
      id: 'cognism',
      cat: 'work',
      name: 'Cognism',
      fr: 'Cherche des contacts et prospects avec Cognism.',
      en: 'Find contacts and prospects with Cognism.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'convex',
      cat: 'dev',
      name: 'Convex',
      fr: 'Gère tes tables, fonctions et déploiements Convex.',
      en: 'Manage your Convex tables, functions and deployments.',
      icon: ["M15.09 18.916c3.488-.387 6.776-2.246 8.586-5.348-.857 7.673-9.247 12.522-16.095 9.545a3.47 3.47 0 0 1-1.547-1.314c-1.539-2.417-2.044-5.492-1.318-8.282 2.077 3.584 6.3 5.78 10.374 5.399m-10.501-7.65c-1.414 3.266-1.475 7.092.258 10.24-6.1-4.59-6.033-14.41-.074-18.953a3.44 3.44 0 0 1 1.893-.707c2.825-.15 5.695.942 7.708 2.977-4.09.04-8.073 2.66-9.785 6.442m11.757-5.437C14.283 2.951 11.053.992 7.515.933c6.84-3.105 15.253 1.929 16.17 9.37a3.6 3.6 0 0 1-.334 2.02c-1.278 2.594-3.647 4.607-6.416 5.352 2.029-3.763 1.778-8.36-.589-11.847"],
    },
    {
      id: 'craft',
      cat: 'work',
      name: 'Craft',
      fr: 'Cherche et rédige tes documents Craft.',
      en: 'Search and write your Craft documents.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'cultureamp',
      cat: 'work',
      name: 'Culture Amp',
      fr: 'Consulte tes enquêtes et feedback Culture Amp.',
      en: 'Review your Culture Amp surveys and feedback.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'fal',
      cat: 'dev',
      name: 'fal.ai',
      fr: 'Génère des images et médias avec fal.ai.',
      en: 'Generate images and media with fal.ai.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'feedly',
      cat: 'work',
      name: 'Feedly',
      fr: 'Suis tes flux et articles Feedly.',
      en: 'Follow your Feedly feeds and articles.',
      icon: ["M13.85995 1.98852a2.60906 2.60906 0 00-3.72608 0L.76766 11.52674a2.72906 2.72906 0 000 3.79508l6.68415 6.80816a2.61806 2.61806 0 001.74004.66401h5.61313a2.61606 2.61606 0 001.87204-.79101l6.55415-6.67516a2.72606 2.72606 0 000-3.79508l-9.37021-9.54422zm-.26 17.4224l-.93502.95002a.372.372 0 01-.268.114h-.80003a.376.376 0 01-.247-.096l-.95402-.97002a.39.39 0 010-.54201l1.33703-1.36003a.37.37 0 01.531 0l1.33704 1.36103a.389.389 0 010 .543zm0-5.71113l-3.73709 3.80808a.374.374 0 01-.268.111h-.79902a.376.376 0 01-.25-.093l-.95103-.97002a.391.391 0 010-.54401l4.1391-4.2141a.372.372 0 01.531 0l1.33704 1.36204a.386.386 0 010 .54zm0-5.70713L7.0598 14.6528a.372.372 0 01-.268.113h-.80002a.373.373 0 01-.24901-.094l-.95302-.97202a.388.388 0 010-.54001L11.7329 6.0896a.372.372 0 01.531 0l1.33704 1.36004a.389.389 0 010 .543z"],
    },
    {
      id: 'fibery',
      cat: 'work',
      name: 'Fibery',
      fr: 'Gère tes bases et projets Fibery.',
      en: 'Manage your Fibery databases and projects.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'folk',
      cat: 'work',
      name: 'Folk',
      fr: 'Gère tes contacts et groupes Folk.',
      en: 'Manage your Folk contacts and groups.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'frame',
      cat: 'create',
      name: 'Frame.io',
      fr: 'Gère tes projets et médias Frame.io.',
      en: 'Manage your Frame.io projects and media.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'gocardless',
      cat: 'finance',
      name: 'GoCardless',
      fr: 'Gère tes paiements et prélèvements GoCardless.',
      en: 'Manage your GoCardless payments and mandates.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'gorgias',
      cat: 'work',
      name: 'Gorgias',
      fr: 'Gère tes tickets et clients support Gorgias.',
      en: 'Manage your Gorgias support tickets and customers.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'growthbook',
      cat: 'dev',
      name: 'GrowthBook',
      fr: 'Gère tes feature flags et expériences GrowthBook.',
      en: 'Manage your GrowthBook feature flags and experiments.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'hunter',
      cat: 'work',
      name: 'Hunter',
      fr: 'Trouve et vérifie des adresses email avec Hunter.',
      en: 'Find and verify email addresses with Hunter.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'ilovepdf',
      cat: 'work',
      name: 'iLovePDF',
      fr: 'Modifie et convertis tes PDF avec iLovePDF.',
      en: 'Edit and convert your PDFs with iLovePDF.',
      icon: ["M15.374 2.094c-1.347.65-2.356 1.744-3.094 2.985C11.095 3.087 9.21 1.47 6.356 1.47 3.501 1.47 0 3.894 0 7.987c0 4.145 3.458 6.109 5.171 7.218 1.831 1.185 4.955 3.339 7.11 7.325 2.154-3.986 5.278-6.14 7.109-7.325 1.287-.834 3.56-2.151 4.61-4.514Zm-.104 8.832V3.138l7.788 7.788H15.27z"],
    },
    {
      id: 'instantly',
      cat: 'work',
      name: 'Instantly',
      fr: 'Gère tes campagnes et prospects Instantly.',
      en: 'Manage your Instantly campaigns and prospects.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'jumpcloud',
      cat: 'dev',
      name: 'JumpCloud',
      fr: 'Gère tes utilisateurs et appareils JumpCloud.',
      en: 'Manage your JumpCloud users and devices.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'kajabi',
      cat: 'work',
      name: 'Kajabi',
      fr: 'Gère tes cours et membres Kajabi.',
      en: 'Manage your Kajabi courses and members.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'lusha',
      cat: 'work',
      name: 'Lusha',
      fr: 'Cherche des contacts B2B avec Lusha.',
      en: 'Find B2B contacts with Lusha.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'mux',
      cat: 'create',
      name: 'Mux',
      fr: 'Gère tes vidéos et statistiques Mux.',
      en: 'Manage your Mux videos and analytics.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'nocrm',
      cat: 'work',
      name: 'noCRM.io',
      fr: 'Gère tes prospects et ventes noCRM.io.',
      en: 'Manage your noCRM.io leads and sales.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'papermark',
      cat: 'work',
      name: 'Papermark',
      fr: 'Partage tes documents et suis les vues Papermark.',
      en: 'Share documents and track views with Papermark.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'podio',
      cat: 'work',
      name: 'Podio',
      fr: 'Gère tes espaces et tâches Podio.',
      en: 'Manage your Podio spaces and tasks.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'publer',
      cat: 'create',
      name: 'Publer',
      fr: 'Planifie tes publications réseaux sociaux avec Publer.',
      en: 'Schedule your Publer social media posts.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'readwise',
      cat: 'work',
      name: 'Readwise',
      fr: 'Cherche tes surlignements et notes Readwise.',
      en: 'Search your Readwise highlights and notes.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'salesflare',
      cat: 'work',
      name: 'Salesflare',
      fr: 'Gère tes contacts et pipelines Salesflare.',
      en: 'Manage your Salesflare contacts and pipelines.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'scrapingbee',
      cat: 'dev',
      name: 'ScrapingBee',
      fr: 'Scrape des pages web avec ScrapingBee.',
      en: 'Scrape web pages with ScrapingBee.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
    },
    {
      id: 'smartlead',
      cat: 'work',
      name: 'Smartlead',
      fr: 'Gère tes campagnes de prospection Smartlead.',
      en: 'Manage your Smartlead outreach campaigns.',
      icon: ["M20.5 11H19V7c0-1.1-.9-2-2-2h-4V3.5C13 2.12 11.88 1 10.5 1S8 2.12 8 3.5V5H4c-1.1 0-1.99.9-1.99 2v3.8H3.5c1.49 0 2.7 1.21 2.7 2.7s-1.21 2.7-2.7 2.7H2V20c0 1.1.9 2 2 2h3.8v-1.5c0-1.49 1.21-2.7 2.7-2.7 1.49 0 2.7 1.21 2.7 2.7V22H17c1.1 0 2-.9 2-2v-4h1.5c1.38 0 2.5-1.12 2.5-2.5S21.88 11 20.5 11z"],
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
    const addon = document.querySelector('[data-fsw-mcp-settings-page] section');
    if (addon) return { section: addon, list: addon.children[1], fallback: true };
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
      if (app.existing && !oaSection()?.fallback) {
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
      if (app.existing && !section.fallback) continue;
      let refs = oa.rows.get(app.id);
      if (!refs || !refs.row.isConnected) {
        refs = oaBuildRow(app);
        oa.rows.set(app.id, refs);
      }
      if (refs.row.parentElement !== section.list) section.list.append(refs.row);
      oaPaintRow(app, refs);
    }
    for (const app of OA_APPS) {
      if (app.existing && !section.fallback) oaPaintExisting(app);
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
    const nav = root ? root.querySelector('nav[data-slot="gooey-nav"]') : null;
    if (!nav) return null;
    const active = nav.querySelector('[aria-current="page"], [aria-selected="true"], [data-active="true"], button[data-state="active"]');
    if (active && /partag|shared/i.test(active.textContent || '')) return null;
    return nav;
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

  // Extensions texte/code souvent refusées par l'upload du chat : envoyées à la volée en .txt (text/plain).
  const DROP_TEXT_EXTS = new Set([
    'html', 'htm', 'xhtml', 'css', 'scss', 'sass', 'less',
    'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'vue', 'svelte',
    'py', 'rs', 'go', 'java', 'kt', 'swift', 'c', 'cc', 'cpp', 'h', 'hpp', 'cs', 'php', 'rb', 'lua',
    'sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd',
    'xml', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'env', 'sql', 'vba', 'bas', 'ino',
  ]);

  function dropNeedsCompat(source) {
    const list = source && source.files ? source.files : source;
    for (const file of Array.from(list || [])) {
      const name = file?.name || '';
      const dot = name.lastIndexOf('.');
      const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
      if (ext && DROP_TEXT_EXTS.has(ext)) return true;
    }
    return false;
  }

  function insertAdaptedIntoComposer(entry) {
    if (!entry || !entry.text) return false;
    const el = document.querySelector('textarea, [contenteditable="true"]');
    if (!el) return false;
    const maxLen = 60000;
    const body = entry.text.length > maxLen ? entry.text.slice(0, maxLen) + '\n… (tronqué)' : entry.text;
    const block = `\n\`\`\`${entry.ext || ''}\n// ${entry.name}\n${body}\n\`\`\`\n`;
    if (el.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      const next = (el.value || '') + block;
      if (setter) setter.call(el, next);
      else el.value = next;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      el.focus();
      el.textContent = (el.textContent || '') + block;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return true;
  }

  async function dropCompatAsync(source) {
    const list = source && source.files ? source.files : source;
    const files = Array.from(list || []);
    if (!files.length || typeof DataTransfer !== 'function') return { dt: source, converted: 0 };
    let converted = 0;
    const next = new DataTransfer();
    const enc = new TextEncoder();
    for (const file of files) {
      const name = file.name || '';
      const dot = name.lastIndexOf('.');
      const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
      if (ext && DROP_TEXT_EXTS.has(ext)) {
        const stem = name.slice(0, dot).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'fichier';
        const safeName = `${stem}_${ext}.txt`;
        const text = await file.text();
        const fullText = `# Fichier : ${name}\n\n${text}`;
        const bytes = enc.encode(fullText);
        next.items.add(new File([bytes], safeName, { type: 'text/plain', lastModified: Date.now() }));
        recentAdaptedFiles.set(safeName, { name, safeName, ext, text, at: Date.now() });
        while (recentAdaptedFiles.size > 8) {
          const first = recentAdaptedFiles.keys().next().value;
          recentAdaptedFiles.delete(first);
        }
        converted++;
      } else {
        const buf = await file.arrayBuffer();
        next.items.add(new File([buf], name, { type: file.type || '', lastModified: file.lastModified || Date.now() }));
      }
    }
    return converted ? { dt: next, converted } : { dt: source, converted: 0 };
  }

  // Confie les fichiers à la zone de saisie de l'application : même chemin que le bouton « + ».
  async function dropAttach(target, dt) {
    const compat = await dropCompatAsync(dt);
    dt = compat.dt;
    const input = dropInput(target);
    if (input) {
      try {
        drop.replaying = true;
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        drop.replaying = false;
        if (compat.converted) {
          toast(t('Fichier adapté en .txt pour le chat.', 'File adapted to .txt for chat.'));
        }
        return true;
      } catch {
        drop.replaying = false;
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
    if (compat.converted) {
      toast(t('Fichier adapté en .txt pour le chat.', 'File adapted to .txt for chat.'));
    }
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
    if (!(await dropAttach(dropTarget() || target, dt))) {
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

  async function dropHandle(e) {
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
    if (!(await dropAttach(target, result.dt))) {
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
    // Intercepte aussi les fichiers choisis via le bouton « + » (<input type="file">).
    document.addEventListener('change', (e) => {
      if (drop.replaying) return;
      const input = e.target;
      if (!input || input.tagName !== 'INPUT' || input.type !== 'file' || !input.files || !input.files.length) return;
      const rawFiles = Array.from(input.files);
      if (!dropNeedsCompat(rawFiles)) return;
      e.stopImmediatePropagation();
      dropCompatAsync(rawFiles).then((compat) => {
        if (!compat.converted) return;
        drop.replaying = true;
        try {
          input.files = compat.dt.files;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          toast(t('Fichier adapté en .txt pour le chat.', 'File adapted to .txt for chat.'));
        } catch (err) {
          report(err);
        } finally {
          drop.replaying = false;
        }
      }).catch((err) => report(err));
    }, true);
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
    function syncTopBanners() {
      const vw = window.innerWidth || 0;
      if (vw < 360) return;
      const marked = new Set();
      const candidates = document.querySelectorAll('body > div, body > aside, .app-shell > div, .app-shell > aside, [role="banner"]');
      for (const el of candidates) {
        if (!el || el.id === 'lg-controls' || el.id === 'lg-top' || el.id === 'fsw-root') continue;
        if (el.closest('[role="dialog"], [role="alertdialog"], .fsw-dock, .fsw-menu')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.height < 24 || rect.height > 68 || rect.top > 14) continue;
        if (rect.width < vw * 0.55 || rect.right < vw - 196) continue;
        const hasDismiss = Boolean(
          el.querySelector('button[aria-label*="fermer" i], button[aria-label*="close" i], button[aria-label*="masquer" i], button[aria-label*="dismiss" i], button:has(svg.lucide-x)')
        );
        if (!hasDismiss) continue;
        el.setAttribute('data-fsp-top-banner', '1');
        marked.add(el);
      }
      for (const old of document.querySelectorAll('[data-fsp-top-banner]')) {
        if (!marked.has(old)) old.removeAttribute('data-fsp-top-banner');
      }
    }
    applyLeft();
    applyHome();
    syncTopBanners();
    setInterval(syncTopBanners, 1500);
    avatarWatch();
    mcpCfgWatch();
    dropWatch();
    document.addEventListener('click', (event) => {
      const sideBtn = event.target.closest?.('[data-sidebar="sidebar"] button, [data-sidebar="sidebar"] a');
      if (sideBtn && sideBtn.id !== 'fsw-mode-colocs' && sideBtn.id !== 'fsw-mode-plan') {
        const label = sideBtn.textContent.trim();
        const isNewChat = /^(?:\+\s*)?(?:nouvelle discussion|new chat|new conversation)$/i.test(label);
        if (colocsOpen() || planOpen()) {
          leaveColocs();
          leavePlan();
          requestAnimationFrame(() => refresh());
        }
        if (isNewChat) {
          // Ferme toute fenêtre modale (Paramètres / Compagnon) pour ramener proprement à l'accueil.
          for (const dlg of document.querySelectorAll('[role="dialog"]')) {
            const closeBtn = dlg.querySelector('button[aria-label*="Fermer" i], button[aria-label*="Close" i], button:has(svg.lucide-x)');
            if (closeBtn) closeBtn.click();
          }
          requestAnimationFrame(() => {
            refresh();
            applyHome();
          });
        }
      }
      const navButton = event.target.closest?.('[role="dialog"] nav button');
      if (navButton && !navButton.hasAttribute('data-fsw-mcp-settings')) {
        const dialog = navButton.closest('[role="dialog"]');
        dialog.querySelector('[data-fsw-mcp-settings-page]')?.remove();
        dialog.querySelector('[data-fsw-mcp-settings][aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
      }
      const item = event.target.closest?.('[role="menuitem"]');
      const menu = item?.closest('[role="menu"]');
      const trigger = document.getElementById(menu?.getAttribute('aria-labelledby') || '');
      if (!trigger?.closest('[data-sidebar="sidebar"]')) return;
      if (!/^(?:plus|more)$/i.test(trigger.textContent.trim())) return;
      if (/^(?:personnaliser|customi[sz]e)\s*(?:…|\.\.\.)?$/i.test(item.textContent.trim())) {
        ui.sidebarCustomizeUntil = Date.now() + 2000;
        requestAnimationFrame(syncSidebarCustomization);
      }
    }, true);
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
      syncTopBanners();
      placeToasts();
    });
    window.addEventListener('fsw-quota:warn', (e) => {
      const pct = Math.round(Number(e?.detail?.pct) || 85);
      const reset = e?.detail?.reset ? ` · ${e.detail.reset}` : '';
      toast(
        t(
          `Quota élevé (${pct}%)${reset} — passe sur un modèle plus léger pour économiser ton crédit.`,
          `High quota (${pct}%)${reset} — switch to a lighter model to save credits.`
        )
      );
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
    let lastPath = location.pathname;
    const onRouteChange = () => {
      const nowPath = location.pathname;
      if (nowPath === lastPath) return;
      lastPath = nowPath;
      refresh();
      skPlace();
      placeBrowse();
      requestAnimationFrame(() => {
        refresh();
        applyHome();
        skPlace();
        placeBrowse();
      });
    };
    if (window.__fspBus) {
      window.__fspBus.onRoute(onRouteChange);
      window.__fspBus.onDom(() => {
        syncComposerModes();
        syncAccessBar();
        syncSidebarModes();
      });
    } else {
      for (const method of ['pushState', 'replaceState']) {
        const orig = history[method];
        if (typeof orig === 'function' && !orig.__fspWrapped) {
          const wrapped = function (...args) {
            const out = orig.apply(this, args);
            onRouteChange();
            return out;
          };
          wrapped.__fspWrapped = true;
          history[method] = wrapped;
        }
      }
      window.addEventListener('popstate', onRouteChange);
    }

    let ticking = false;
    const tick = () => {
      if (ticking || document.hidden) return;
      ticking = true;
      try {
        if (location.pathname !== lastPath) onRouteChange();
        applyLeft();
        applyHome();
        syncAccessBar();
        syncComposerModes();
        syncSidebarModes();
        syncMcpSettingsEntry();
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
