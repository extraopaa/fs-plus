// Onglet Planifier : tâches du quotidien, modèles de base et plans enregistrés sur le PC.
// S'appuie sur la logique pure de plan-core.js (window.fsPlanCore). Aucun HTML dynamique :
// tout est construit avec createElement / textContent.
(() => {
  if (window.top !== window || window.__fspPlan) return;
  window.__fspPlan = true;
  const C = window.fsPlanCore;
  if (!C) return;

  const KEYS = { plans: 'fsp-plan:plans', selected: 'fsp-plan:selected' };
  const GROUPS = ['overdue', 'today', 'tomorrow', 'upcoming', 'someday', 'done'];
  const SHOW_TASKS = 3;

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
  const todayKey = () => C.dayKey(new Date());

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
    calendar: 'M4 6h16v14H4zM8 3v4M16 3v4M4 10h16',
    plus: 'M12 5v14M5 12h14',
    edit: 'M4 20h4L19 9l-4-4L4 16v4zM13 6l4 4',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    check: 'M5 12l5 5 9-10',
    close: 'M6 6l12 12M18 6L6 18',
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
    path.setAttribute('d', ICONS[name] || ICONS.calendar);
    svg.append(path);
    return svg;
  }

  function iconButton(className, iconName, title, action) {
    const node = button(className, '', action, { title });
    node.append(icon(iconName));
    return node;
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
        // Stockage plein ou absent : les plans continuent sans être gardés.
      }
    },
  };

  // --- État -------------------------------------------------------------------------------------

  const state = {
    open: false,
    loaded: false,
    plans: [],
    selected: '',
    view: 'gallery',
    category: 'all',
    modal: null,
    confirm: null,
    addDate: '',
    addTime: '',
    galleryScroll: 0,
    sectionsScroll: 0,
  };

  let root = null;
  let sideEl = null;
  let mainEl = null;
  let modalEl = null;
  let toastsEl = null;

  function loadState() {
    const today = todayKey();
    state.plans = C.normalizePlans(store.get(KEYS.plans, []), today);
    const saved = store.get(KEYS.selected, null);
    if (!state.plans.length) {
      state.selected = '';
      state.view = 'gallery';
    } else if (saved === '') {
      state.selected = '';
      state.view = 'gallery';
    } else if (typeof saved === 'string' && state.plans.some((p) => p.id === saved)) {
      state.selected = saved;
      state.view = 'plan';
    } else {
      state.selected = state.plans[0].id;
      state.view = 'plan';
    }
    state.modal = null;
    state.confirm = null;
    state.addDate = today;
    state.addTime = '';
    state.galleryScroll = 0;
    state.sectionsScroll = 0;
    state.loaded = true;
  }

  function savePlans() {
    store.set(KEYS.plans, state.plans);
  }

  function saveSelected() {
    store.set(KEYS.selected, state.view === 'gallery' ? '' : state.selected);
  }

  function currentPlan() {
    if (!state.selected) return null;
    return state.plans.find((p) => p.id === state.selected) || null;
  }

  // --- Toasts internes --------------------------------------------------------------------------

  function toast(text, kind = 'ok') {
    if (!toastsEl || !text) return;
    const type = kind === 'error' ? 'error' : kind === 'info' ? 'info' : 'ok';
    const node = el('div', 'fsw-pl-toast', text);
    node.dataset.kind = type;
    node.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toastsEl.append(node);
    while (toastsEl.children.length > 4) toastsEl.firstElementChild.remove();
    setTimeout(() => node.remove(), 3200);
  }

  // --- Garde anti-verre (data-lg) ---------------------------------------------------------------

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

  function guardGlass(elNode) {
    if (!elNode || elNode.__fspPlanGuard) return;
    elNode.__fspPlanGuard = true;
    stripGlass(elNode);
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
    obs.observe(elNode, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-lg', 'data-lg-id', 'data-lg-key', 'style'],
    });
  }

  // --- Formats ----------------------------------------------------------------------------------

  const joinParts = (parts) => parts.filter(Boolean).join(' · ');

  function shortDate(key) {
    const date = C.parseDay(key);
    if (!date) return '';
    try {
      return new Intl.DateTimeFormat(FR ? 'fr-FR' : 'en-US', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }).format(date);
    } catch {
      return key;
    }
  }

  function whenLabel(task, kind) {
    if (task.done || kind === 'done') {
      if (task.date) return joinParts([shortDate(task.date), task.time]);
      return t('Terminée', 'Done');
    }
    if (kind === 'overdue') return joinParts([t('En retard', 'Overdue'), task.date ? shortDate(task.date) : '', task.time]);
    if (kind === 'today') return joinParts([t("Aujourd'hui", 'Today'), task.time]);
    if (kind === 'tomorrow') return joinParts([t('Demain', 'Tomorrow'), task.time]);
    if (kind === 'someday') return t('Sans date', 'No date');
    return joinParts([task.date ? shortDate(task.date) : '', task.time]);
  }

  function groupLabel(kind) {
    switch (kind) {
      case 'overdue':
        return t('En retard', 'Overdue');
      case 'today':
        return t("Aujourd'hui", 'Today');
      case 'tomorrow':
        return t('Demain', 'Tomorrow');
      case 'upcoming':
        return t('À venir', 'Upcoming');
      case 'someday':
        return t('Sans date', 'No date');
      default:
        return t('Terminées', 'Done');
    }
  }

  function categoryLabel(id) {
    const cat = C.CATEGORIES.find((c) => c.id === id);
    if (!cat) return id || '';
    return FR ? cat.label : cat.en || cat.label;
  }

  function taskCountLabel(count) {
    return `${count} ${count > 1 ? t('tâches', 'tasks') : t('tâche', 'task')}`;
  }

  // --- Scroll et focus --------------------------------------------------------------------------

  function rememberScroll() {
    if (!root) return;
    const sec = root.querySelector('.fsw-pl-sections');
    if (sec) state.sectionsScroll = sec.scrollTop;
    const gal = root.querySelector('.fsw-pl-gallery');
    if (gal) state.galleryScroll = gal.scrollTop;
  }

  function focusAdd() {
    requestAnimationFrame(() => {
      if (!state.open || state.view !== 'plan' || state.modal || state.confirm) return;
      const input = root?.querySelector('.fsw-pl-add-input');
      if (input) input.focus({ preventScroll: true });
    });
  }

  function focusModalField() {
    requestAnimationFrame(() => {
      const input = modalEl?.querySelector('.fsw-pl-m-title');
      if (!input) return;
      input.focus();
      try {
        const len = input.value.length;
        input.setSelectionRange(len, len);
      } catch {
        // Champ sans sélection : rien à faire.
      }
    });
  }

  // --- Rendu : barre latérale -------------------------------------------------------------------

  function renderSide() {
    if (!sideEl) return;
    sideEl.replaceChildren();

    const head = el('div', 'fsw-pl-side-head');
    const logo = el('span', 'fsw-pl-logo');
    logo.append(icon('calendar'));
    const brand = button('fsw-pl-brand', '', () => goGallery({ reset: false }), {
      title: t('Voir les modèles', 'Browse templates'),
    });
    brand.setAttribute('aria-label', t('Planifier : voir les modèles', 'Plan: browse templates'));
    brand.append(el('b', '', 'Planifier'), el('small', '', t('Tes tâches du quotidien', 'Your daily tasks')));
    const newBtn = button('fsw-pl-new', '', () => goGallery({ reset: true }), { title: t('Nouveau plan', 'New plan') });
    newBtn.append(icon('plus'), el('span', '', t('Nouveau', 'New')));
    head.append(logo, brand, newBtn);

    const list = el('div', 'fsw-pl-list');
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', t('Mes plans', 'My plans'));
    const today = todayKey();

    if (!state.plans.length) {
      list.append(el('div', 'fsw-pl-empty-list', t('Aucun plan pour le moment.', 'No plan yet.')));
    }

    let totalDone = 0;
    let totalTasks = 0;
    for (const plan of state.plans) {
      const stats = C.planStats(plan, today);
      totalDone += stats.done;
      totalTasks += stats.total;
      const on = state.view === 'plan' && plan.id === state.selected;
      const item = button('fsw-pl-item', '', () => selectPlan(plan.id));
      item.dataset.tone = plan.tone || 'teal';
      item.dataset.on = String(on);
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(on));
      item.append(el('span', 'fsw-pl-item-emoji', plan.emoji || '📝'));

      const main = el('span', 'fsw-pl-item-main');
      const top = el('span', 'fsw-pl-item-top');
      top.append(el('b', 'fsw-pl-item-name', plan.title));
      if (stats.overdue > 0) {
        const badge = el('span', 'fsw-pl-item-badge', t(`${stats.overdue} en retard`, `${stats.overdue} overdue`));
        badge.dataset.kind = 'overdue';
        top.append(badge);
      } else if (stats.today > 0) {
        const badge = el('span', 'fsw-pl-item-badge', t("Aujourd'hui", 'Today'));
        badge.dataset.kind = 'today';
        top.append(badge);
      }
      const meta = el(
        'span',
        'fsw-pl-item-meta',
        t(`${stats.done} / ${stats.total} tâche${stats.total > 1 ? 's' : ''}`, `${stats.done} / ${stats.total} task${stats.total > 1 ? 's' : ''}`),
      );
      const bar = el('span', 'fsw-pl-item-bar');
      const fill = el('i');
      fill.style.width = `${stats.percent}%`;
      bar.append(fill);
      main.append(top, meta, bar);
      item.append(main);
      list.append(item);
    }

    const foot = el('div', 'fsw-pl-side-foot');
    const count = state.plans.length;
    const parts = [`${count} ${count > 1 ? t('plans', 'plans') : t('plan', 'plan')}`];
    if (totalTasks > 0) parts.push(t(`${totalDone} / ${totalTasks} tâches faites`, `${totalDone} / ${totalTasks} tasks done`));
    foot.textContent = parts.join(' · ');

    sideEl.append(head, list, foot);
  }

  // --- Rendu : galerie des modèles --------------------------------------------------------------

  function templateCard(tpl) {
    const card = button('fsw-pl-tpl', '', () => useTemplate(tpl.id));
    card.dataset.tone = tpl.tone || 'teal';
    card.append(el('span', 'fsw-pl-tpl-emoji', tpl.emoji || '📝'));
    card.append(el('b', 'fsw-pl-tpl-title', tpl.label));
    card.append(el('span', 'fsw-pl-tpl-hint', tpl.hint || ''));
    const cat = categoryLabel(tpl.category);
    card.append(el('span', 'fsw-pl-tpl-meta', joinParts([taskCountLabel(tpl.tasks.length), cat])));
    const tasks = el('span', 'fsw-pl-tpl-tasks');
    for (const task of tpl.tasks.slice(0, SHOW_TASKS)) {
      tasks.append(el('span', 'fsw-pl-tpl-task', task.title));
    }
    if (tpl.tasks.length > SHOW_TASKS) {
      const more = tpl.tasks.length - SHOW_TASKS;
      tasks.append(
        el('span', 'fsw-pl-tpl-more', t(`+ ${more} autre${more > 1 ? 's' : ''}`, `+ ${more} more`)),
      );
    }
    card.append(tasks);
    const use = el('span', 'fsw-pl-tpl-use');
    use.append(icon('plus'), el('span', '', t('Utiliser ce modèle', 'Use this template')));
    card.append(use);
    return card;
  }

  function blankCard() {
    const card = button('fsw-pl-tpl fsw-pl-tpl-blank', '', () => createEmpty());
    card.append(el('span', 'fsw-pl-tpl-emoji', '📝'));
    card.append(el('b', 'fsw-pl-tpl-title', t('Plan vide', 'Blank plan')));
    card.append(el('span', 'fsw-pl-tpl-hint', t('Ajoute tes propres tâches.', 'Add your own tasks.')));
    const use = el('span', 'fsw-pl-tpl-use');
    use.append(icon('plus'), el('span', '', t('Créer un plan vide', 'Create blank plan')));
    card.append(use);
    return card;
  }

  function renderGallery() {
    const wrap = el('div', 'fsw-pl-gallery');
    const head = el('div', 'fsw-pl-gallery-head');
    head.append(
      el('h2', 'fsw-pl-gallery-title', t('Que veux-tu planifier ?', 'What do you want to plan?')),
      el(
        'p',
        'fsw-pl-gallery-sub',
        t(
          'Choisis un modèle de base, puis coche tes tâches au fil des jours.',
          'Pick a base template, then check off your tasks day after day.',
        ),
      ),
    );
    const cats = el('div', 'fsw-pl-cats');
    cats.setAttribute('role', 'group');
    cats.setAttribute('aria-label', t('Catégories de modèles', 'Template categories'));
    for (const cat of C.CATEGORIES) {
      const chip = button('fsw-pl-cat', FR ? cat.label : cat.en || cat.label, () => {
        state.category = cat.id;
        rememberScroll();
        renderMain();
        const gallery = mainEl?.querySelector('.fsw-pl-gallery');
        if (gallery) gallery.scrollTop = state.galleryScroll;
      });
      chip.dataset.on = String(cat.id === state.category);
      chip.dataset.category = cat.id;
      cats.append(chip);
    }
    head.append(cats);
    wrap.append(head);

    const grid = el('div', 'fsw-pl-grid');
    for (const tpl of C.templatesIn(state.category)) grid.append(templateCard(tpl));
    grid.append(blankCard());
    wrap.append(grid);

    mainEl.replaceChildren(wrap);
    wrap.scrollTop = state.galleryScroll || 0;
  }

  // --- Rendu : un plan --------------------------------------------------------------------------

  function buildTaskRow(plan, task, kind) {
    const row = el('div', 'fsw-pl-task');
    row.dataset.done = String(Boolean(task.done));
    row.dataset.kind = kind;
    row.dataset.id = task.id;
    if (kind === 'overdue') row.dataset.overdue = 'true';

    const checkLabel = task.done ? t('Marquer comme à faire', 'Mark as to do') : t('Marquer comme terminée', 'Mark as done');
    const check = button('fsw-pl-check', '', () => toggleTask(plan.id, task.id), { title: checkLabel });
    check.dataset.on = String(Boolean(task.done));
    check.setAttribute('role', 'checkbox');
    check.setAttribute('aria-checked', String(Boolean(task.done)));
    check.append(icon('check'));

    const title = el('span', 'fsw-pl-task-title', task.title);

    const when = el('span', 'fsw-pl-task-when', whenLabel(task, kind));
    when.dataset.kind = task.done ? 'done' : kind;

    const acts = el('div', 'fsw-pl-task-acts');
    const edit = iconButton('fsw-pl-act fsw-pl-task-edit', 'edit', t('Modifier la tâche', 'Edit task'), () =>
      openTaskModal(task),
    );
    const del = iconButton('fsw-pl-act fsw-pl-task-del', 'trash', t('Supprimer la tâche', 'Delete task'), () =>
      deleteTask(plan.id, task.id),
    );
    del.dataset.danger = 'true';
    acts.append(edit, del);

    row.append(check, title, when, acts);
    return row;
  }

  function buildSection(plan, kind, tasks) {
    const sec = el('div', 'fsw-pl-sec');
    sec.dataset.kind = kind;
    const head = el('div', 'fsw-pl-sec-head');
    head.append(el('b', '', groupLabel(kind)), el('span', 'fsw-pl-sec-count', String(tasks.length)));
    if (kind === 'done') {
      head.append(
        button('fsw-pl-clear-done', t('Nettoyer', 'Clear'), () => confirmClearDone(plan.id, tasks.length), {
          title: t('Supprimer les tâches terminées', 'Delete completed tasks'),
        }),
      );
    }
    const list = el('div', 'fsw-pl-sec-list');
    for (const task of tasks) list.append(buildTaskRow(plan, task, kind));
    sec.append(head, list);
    return sec;
  }

  function renderPlanView(plan) {
    const today = todayKey();
    const stats = C.planStats(plan, today);
    const view = el('div', 'fsw-pl-view');

    const head = el('div', 'fsw-pl-head');
    const emoji = el('span', 'fsw-pl-head-emoji', plan.emoji || '📝');
    emoji.dataset.tone = plan.tone || 'teal';
    const headMain = el('div', 'fsw-pl-head-main');
    headMain.append(el('b', 'fsw-pl-title', plan.title));
    const meta = el('div', 'fsw-pl-meta');
    meta.append(
      document.createTextNode(
        t(
          `${stats.done} / ${stats.total} tâche${stats.total > 1 ? 's' : ''} faite${stats.total > 1 ? 's' : ''}`,
          `${stats.done} / ${stats.total} task${stats.total > 1 ? 's' : ''} done`,
        ),
      ),
    );
    if (stats.overdue > 0) {
      meta.append(document.createTextNode(' · '));
      meta.append(
        el('span', 'is-over', t(`${stats.overdue} en retard`, `${stats.overdue} overdue`)),
      );
    }
    headMain.append(meta);

    const acts = el('div', 'fsw-pl-actions');
    acts.append(
      iconButton('fsw-pl-act', 'edit', t('Modifier le plan', 'Edit plan'), () => openPlanModal()),
    );
    const delPlan = iconButton('fsw-pl-act', 'trash', t('Supprimer le plan', 'Delete plan'), () =>
      confirmDeletePlan(plan.id),
    );
    delPlan.dataset.danger = 'true';
    acts.append(delPlan);
    head.append(emoji, headMain, acts);

    const progress = el('div', 'fsw-pl-progress');
    progress.setAttribute('role', 'progressbar');
    progress.setAttribute('aria-valuemin', '0');
    progress.setAttribute('aria-valuemax', '100');
    progress.setAttribute('aria-valuenow', String(stats.percent));
    progress.setAttribute('aria-label', t('Progression du plan', 'Plan progress'));
    const fill = el('span');
    fill.style.width = `${stats.percent}%`;
    progress.append(fill);

    const form = el('form', 'fsw-pl-add');
    form.noValidate = true;
    const input = el('input', 'fsw-pl-add-input');
    input.type = 'text';
    input.placeholder = t('Ajouter une tâche…', 'Add a task…');
    input.maxLength = C.MAX_TASK_TITLE;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', t('Nouvelle tâche', 'New task'));
    input.addEventListener('input', () => input.removeAttribute('aria-invalid'));

    const dateInput = el('input', 'fsw-pl-add-date');
    dateInput.type = 'date';
    dateInput.value = C.isDayKey(state.addDate) ? state.addDate : '';
    dateInput.title = t('Date', 'Date');
    dateInput.setAttribute('aria-label', t('Date de la tâche', 'Task date'));
    const syncDate = () => {
      state.addDate = dateInput.value;
    };
    dateInput.addEventListener('change', syncDate);
    dateInput.addEventListener('input', syncDate);

    const timeInput = el('input', 'fsw-pl-add-time');
    timeInput.type = 'time';
    timeInput.value = C.timeValid(state.addTime) ? state.addTime : '';
    timeInput.title = t('Heure (optionnel)', 'Time (optional)');
    timeInput.setAttribute('aria-label', t('Heure (optionnel)', 'Time (optional)'));
    const syncTime = () => {
      state.addTime = timeInput.value;
    };
    timeInput.addEventListener('change', syncTime);
    timeInput.addEventListener('input', syncTime);

    const addBtn = el('button', 'fsw-pl-add-btn');
    addBtn.type = 'submit';
    addBtn.append(icon('plus'), el('span', '', t('Ajouter', 'Add')));
    form.append(input, dateInput, timeInput, addBtn);

    const sections = el('div', 'fsw-pl-sections');
    const groups = C.groupTasks(plan, today);
    let rendered = 0;
    for (const kind of GROUPS) {
      const tasks = groups[kind] || [];
      if (!tasks.length) continue;
      rendered++;
      sections.append(buildSection(plan, kind, tasks));
    }
    if (!rendered) {
      const empty = el('div', 'fsw-pl-empty-plan');
      empty.append(
        el('b', '', t("Aucune tâche pour l'instant.", 'No task yet.')),
        el('p', '', t('Ajoute une tâche ci-dessus ou choisis un modèle.', 'Add a task above or pick a template.')),
      );
      empty.append(button('fsw-pl-empty-btn', t('Choisir un modèle', 'Pick a template'), () => goGallery({ reset: true })));
      sections.append(empty);
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      state.addDate = dateInput.value;
      state.addTime = timeInput.value;
      const fresh = currentPlan();
      if (!fresh) return;
      if (fresh.tasks.length >= C.MAX_TASKS) {
        toast(t(`Limite de ${C.MAX_TASKS} tâches atteinte.`, `Limit of ${C.MAX_TASKS} tasks reached.`), 'error');
        return;
      }
      const task = C.cleanTaskInput({ title: input.value, date: dateInput.value, time: timeInput.value }, todayKey());
      if (!task) {
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      fresh.tasks.push(task);
      savePlans();
      rememberScroll();
      renderAll();
      focusAdd();
    });

    view.append(head, progress, form, sections);
    mainEl.replaceChildren(view);
    sections.scrollTop = state.sectionsScroll || 0;
  }

  function renderMain() {
    if (!mainEl) return;
    const plan = currentPlan();
    if (state.view === 'plan' && plan) {
      renderPlanView(plan);
      return;
    }
    state.view = 'gallery';
    renderGallery();
  }

  function renderAll() {
    if (!root || !root.isConnected) return;
    refreshLang();
    renderSide();
    renderMain();
  }

  // --- Actions sur les plans et les tâches ------------------------------------------------------

  function selectPlan(id) {
    const plan = state.plans.find((p) => p.id === id);
    if (!plan) return;
    state.view = 'plan';
    state.selected = id;
    state.modal = null;
    state.confirm = null;
    state.addDate = todayKey();
    state.addTime = '';
    state.sectionsScroll = 0;
    saveSelected();
    renderModal();
    renderAll();
    focusAdd();
  }

  function goGallery(options = {}) {
    state.view = 'gallery';
    state.selected = '';
    state.modal = null;
    state.confirm = null;
    if (options.reset) {
      state.category = 'all';
      state.galleryScroll = 0;
    }
    saveSelected();
    renderModal();
    renderAll();
  }

  function useTemplate(templateId) {
    if (state.plans.length >= C.MAX_PLANS) {
      toast(t(`Limite de ${C.MAX_PLANS} plans atteinte.`, `Limit of ${C.MAX_PLANS} plans reached.`), 'error');
      return;
    }
    const plan = C.createPlanFromTemplate(templateId, todayKey());
    if (!plan) return;
    state.plans.unshift(plan);
    state.view = 'plan';
    state.selected = plan.id;
    state.modal = null;
    state.confirm = null;
    state.addDate = todayKey();
    state.addTime = '';
    state.sectionsScroll = 0;
    savePlans();
    saveSelected();
    renderModal();
    renderAll();
    toast(t('Plan créé', 'Plan created'), 'ok');
    focusAdd();
  }

  function createEmpty() {
    if (state.plans.length >= C.MAX_PLANS) {
      toast(t(`Limite de ${C.MAX_PLANS} plans atteinte.`, `Limit of ${C.MAX_PLANS} plans reached.`), 'error');
      return;
    }
    const plan = C.createEmptyPlan(t('Mon plan', 'My plan'), todayKey());
    state.plans.unshift(plan);
    state.view = 'plan';
    state.selected = plan.id;
    state.modal = null;
    state.confirm = null;
    state.addDate = todayKey();
    state.addTime = '';
    state.sectionsScroll = 0;
    savePlans();
    saveSelected();
    renderModal();
    renderAll();
    toast(t('Plan créé', 'Plan created'), 'ok');
    focusAdd();
  }

  function toggleTask(planId, taskId) {
    const plan = state.plans.find((p) => p.id === planId);
    const task = plan?.tasks.find((item) => item.id === taskId);
    if (!task) return;
    task.done = !task.done;
    task.doneAt = task.done ? todayKey() : '';
    savePlans();
    rememberScroll();
    renderAll();
  }

  function deleteTask(planId, taskId) {
    const plan = state.plans.find((p) => p.id === planId);
    if (!plan) return;
    plan.tasks = plan.tasks.filter((item) => item.id !== taskId);
    savePlans();
    rememberScroll();
    renderAll();
    toast(t('Tâche supprimée', 'Task deleted'), 'info');
  }

  function deletePlan(planId) {
    const idx = state.plans.findIndex((p) => p.id === planId);
    if (idx < 0) return;
    state.plans.splice(idx, 1);
    if (state.selected === planId) {
      const next = state.plans[Math.min(idx, state.plans.length - 1)] || null;
      if (next) {
        state.selected = next.id;
        state.view = 'plan';
        state.addDate = todayKey();
        state.addTime = '';
        state.sectionsScroll = 0;
      } else {
        state.selected = '';
        state.view = 'gallery';
        state.galleryScroll = 0;
      }
    }
    savePlans();
    saveSelected();
    renderAll();
    toast(t('Plan supprimé', 'Plan deleted'), 'ok');
  }

  function confirmDeletePlan(planId) {
    const plan = state.plans.find((p) => p.id === planId);
    if (!plan) return;
    const count = plan.tasks.length;
    state.modal = null;
    state.confirm = {
      title: t('Supprimer le plan ?', 'Delete plan?'),
      text: t(
        `Le plan « ${plan.title} » et ses ${taskCountLabel(count)} seront supprimés de ce PC.`,
        `The plan "${plan.title}" and its ${taskCountLabel(count)} will be deleted from this PC.`,
      ),
      okLabel: t('Supprimer', 'Delete'),
      onOk: () => deletePlan(planId),
    };
    renderModal();
  }

  function confirmClearDone(planId, count) {
    state.modal = null;
    state.confirm = {
      title: t('Supprimer les tâches terminées ?', 'Delete completed tasks?'),
      text: t(
        `${count} tâche${count > 1 ? 's' : ''} terminée${count > 1 ? 's' : ''} ser${count > 1 ? 'ont' : 'a'} retirée${count > 1 ? 's' : ''} de ce plan.`,
        `${count} completed task${count > 1 ? 's' : ''} will be removed from this plan.`,
      ),
      okLabel: t('Supprimer', 'Delete'),
      onOk: () => {
        const plan = state.plans.find((p) => p.id === planId);
        if (!plan) return;
        plan.tasks = plan.tasks.filter((task) => !task.done);
        savePlans();
        rememberScroll();
        renderAll();
        toast(t('Tâches terminées supprimées', 'Completed tasks deleted'), 'ok');
      },
    };
    renderModal();
  }

  // --- Modales : tâche, plan, confirmation -------------------------------------------------------

  function closeModal() {
    const wasOpen = Boolean(state.modal || state.confirm);
    state.modal = null;
    state.confirm = null;
    if (modalEl) {
      modalEl.hidden = true;
      modalEl.replaceChildren();
    }
    if (wasOpen && state.open && state.view === 'plan') focusAdd();
  }

  function acceptConfirm() {
    const confirm = state.confirm;
    if (!confirm) return;
    state.confirm = null;
    state.modal = null;
    renderModal();
    try {
      if (typeof confirm.onOk === 'function') confirm.onOk();
    } catch {
      // L'action a déjà prévenu l'utilisateur si besoin.
    }
  }

  function openTaskModal(task) {
    refreshLang();
    state.confirm = null;
    state.modal = {
      kind: 'task',
      taskId: task?.id || null,
      title: task?.title || '',
      date: task?.date || (C.isDayKey(state.addDate) ? state.addDate : todayKey()),
      time: task?.time || '',
    };
    renderModal();
    focusModalField();
  }

  function openPlanModal() {
    refreshLang();
    const plan = currentPlan();
    if (!plan) return;
    state.confirm = null;
    state.modal = { kind: 'plan', emoji: plan.emoji || '📝', title: plan.title };
    renderModal();
    focusModalField();
  }

  function modalHead(title) {
    const head = el('div', 'fsw-pl-dialog-head');
    head.append(el('b', '', title), iconButton('fsw-pl-x', 'close', t('Fermer', 'Close'), () => closeModal()));
    return head;
  }

  function buildConfirmDialog() {
    const confirm = state.confirm;
    const dialog = el('div', 'fsw-pl-dialog');
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.append(modalHead(confirm.title));
    dialog.append(el('p', 'fsw-pl-dialog-text', confirm.text));
    const foot = el('div', 'fsw-pl-dialog-foot');
    foot.append(
      button('fsw-pl-btn', t('Annuler', 'Cancel'), () => closeModal()),
      button('fsw-pl-btn fsw-pl-btn-danger', confirm.okLabel || t('Confirmer', 'Confirm'), () => acceptConfirm()),
    );
    dialog.append(foot);
    return dialog;
  }

  function buildTaskForm() {
    const modal = state.modal;
    const dialog = el('div', 'fsw-pl-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.append(modalHead(modal.taskId ? t('Modifier la tâche', 'Edit task') : t('Nouvelle tâche', 'New task')));

    const form = el('form', 'fsw-pl-form');
    form.noValidate = true;

    const titleField = el('label', 'fsw-pl-field');
    titleField.append(el('span', '', t('Tâche', 'Task')));
    const titleInput = el('input', 'fsw-pl-input fsw-pl-m-title');
    titleInput.type = 'text';
    titleInput.maxLength = C.MAX_TASK_TITLE;
    titleInput.autocomplete = 'off';
    titleInput.placeholder = t('Ex. Appeler le médecin', 'E.g. Call the doctor');
    titleInput.value = modal.title || '';
    titleInput.addEventListener('input', () => {
      titleInput.removeAttribute('aria-invalid');
      const err = form.querySelector('.fsw-pl-form-error');
      if (err) err.textContent = '';
    });
    titleField.append(titleInput);

    const dateField = el('label', 'fsw-pl-field');
    dateField.append(el('span', '', t('Date', 'Date')));
    const dateInput = el('input', 'fsw-pl-input fsw-pl-m-date');
    dateInput.type = 'date';
    dateInput.value = C.isDayKey(modal.date) ? modal.date : '';
    dateField.append(dateInput);

    const timeField = el('label', 'fsw-pl-field');
    timeField.append(el('span', '', t('Heure (optionnel)', 'Time (optional)')));
    const timeInput = el('input', 'fsw-pl-input fsw-pl-m-time');
    timeInput.type = 'time';
    timeInput.value = C.timeValid(modal.time) ? modal.time : '';
    timeField.append(timeInput);

    const error = el('p', 'fsw-pl-form-error');
    error.setAttribute('role', 'alert');

    const foot = el('div', 'fsw-pl-dialog-foot');
    const cancel = button('fsw-pl-btn', t('Annuler', 'Cancel'), () => closeModal());
    const save = el('button', 'fsw-pl-btn fsw-pl-btn-primary', t('Enregistrer', 'Save'));
    save.type = 'submit';
    foot.append(cancel, save);

    form.append(titleField, dateField, timeField, error, foot);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = titleInput.value.trim();
      if (!title) {
        error.textContent = t('Écris un titre pour la tâche.', 'Write a task title.');
        titleInput.setAttribute('aria-invalid', 'true');
        titleInput.focus();
        return;
      }
      const plan = currentPlan();
      if (!plan) {
        closeModal();
        return;
      }
      const isEdit = Boolean(modal.taskId);
      const patch = { title, date: dateInput.value, time: timeInput.value };
      if (isEdit) {
        const idx = plan.tasks.findIndex((item) => item.id === modal.taskId);
        if (idx >= 0) plan.tasks[idx] = C.updateTask(plan.tasks[idx], patch);
      } else {
        if (plan.tasks.length >= C.MAX_TASKS) {
          error.textContent = t(`Limite de ${C.MAX_TASKS} tâches atteinte.`, `Limit of ${C.MAX_TASKS} tasks reached.`);
          return;
        }
        const task = C.cleanTaskInput(patch, todayKey());
        if (task) plan.tasks.push(task);
      }
      savePlans();
      rememberScroll();
      state.modal = null;
      renderModal();
      renderAll();
      toast(isEdit ? t('Tâche enregistrée', 'Task saved') : t('Tâche ajoutée', 'Task added'), 'ok');
      focusAdd();
    });

    dialog.append(form);
    return dialog;
  }

  function buildPlanForm() {
    const modal = state.modal;
    const plan = currentPlan();
    const dialog = el('div', 'fsw-pl-dialog');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.append(modalHead(t('Modifier le plan', 'Edit plan')));

    const form = el('form', 'fsw-pl-form');
    form.noValidate = true;
    let chosen = modal.emoji || plan.emoji || '📝';

    const emojiField = el('div', 'fsw-pl-field');
    emojiField.append(el('span', '', 'Emoji'));
    const emojis = el('div', 'fsw-pl-emojis');
    for (const value of C.EMOJIS) {
      const btn = button('fsw-pl-emoji', value, () => {
        chosen = value;
        if (state.modal) state.modal.emoji = value;
        for (const child of emojis.children) {
          const on = child.dataset.emoji === value;
          child.dataset.on = String(on);
          child.setAttribute('aria-pressed', String(on));
        }
      });
      btn.dataset.emoji = value;
      btn.dataset.on = String(value === chosen);
      btn.title = value;
      btn.setAttribute('aria-label', value);
      btn.setAttribute('aria-pressed', String(value === chosen));
      emojis.append(btn);
    }
    emojiField.append(emojis);

    const titleField = el('label', 'fsw-pl-field');
    titleField.append(el('span', '', t('Nom du plan', 'Plan name')));
    const titleInput = el('input', 'fsw-pl-input fsw-pl-m-title');
    titleInput.type = 'text';
    titleInput.maxLength = C.MAX_TITLE;
    titleInput.autocomplete = 'off';
    titleInput.value = modal.title || plan.title || '';
    titleInput.addEventListener('input', () => {
      titleInput.removeAttribute('aria-invalid');
      const err = form.querySelector('.fsw-pl-form-error');
      if (err) err.textContent = '';
    });
    titleField.append(titleInput);

    const error = el('p', 'fsw-pl-form-error');
    error.setAttribute('role', 'alert');

    const foot = el('div', 'fsw-pl-dialog-foot');
    const cancel = button('fsw-pl-btn', t('Annuler', 'Cancel'), () => closeModal());
    const save = el('button', 'fsw-pl-btn fsw-pl-btn-primary', t('Enregistrer', 'Save'));
    save.type = 'submit';
    foot.append(cancel, save);

    form.append(emojiField, titleField, error, foot);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = titleInput.value.trim();
      if (!title) {
        error.textContent = t('Écris un nom pour le plan.', 'Write a plan name.');
        titleInput.setAttribute('aria-invalid', 'true');
        titleInput.focus();
        return;
      }
      const target = currentPlan();
      if (!target) {
        closeModal();
        return;
      }
      const clean = C.normalizePlan({ ...target, title, emoji: chosen }, todayKey());
      if (clean) Object.assign(target, clean);
      savePlans();
      rememberScroll();
      state.modal = null;
      renderModal();
      renderAll();
      toast(t('Plan modifié', 'Plan saved'), 'ok');
      focusAdd();
    });

    dialog.append(form);
    return dialog;
  }

  function renderModal() {
    if (!modalEl) return;
    refreshLang();
    if (state.modal && state.modal.kind === 'plan' && !currentPlan()) state.modal = null;
    modalEl.replaceChildren();
    if (state.confirm) {
      modalEl.hidden = false;
      modalEl.append(buildConfirmDialog());
      return;
    }
    if (state.modal) {
      modalEl.hidden = false;
      modalEl.append(state.modal.kind === 'plan' ? buildPlanForm() : buildTaskForm());
      return;
    }
    modalEl.hidden = true;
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
    guardGlass(root);
    if (!state.loaded) loadState();
    renderAll();
    renderModal();
  }

  const isOpen = () => state.open;

  function open() {
    if (!root || !root.isConnected) mountDom();
    if (!root) return;
    refreshLang();
    if (!state.loaded) loadState();
    state.open = true;
    document.documentElement.setAttribute('data-fsp-plan', '');
    try {
      window.fsWorkRefresh?.();
    } catch {
      // L'application se rafraîchit elle-même.
    }
    renderAll();
    renderModal();
    if (state.view === 'plan') focusAdd();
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
    state.loaded = false;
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
    if (e.key === 'Escape' && (state.modal || state.confirm)) {
      e.preventDefault();
      closeModal();
    }
  });

  window.fsWorkPlan = { open, close, toggle, isOpen };
})();
