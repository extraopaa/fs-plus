// Logique pure de l'onglet Planifier : tâches planifiées exécutées par Colocs,
// séparées des conversations des bots (fréquences, prochaine exécution, modèles de tâches,
// choix du modèle d'IA, normalisation, libellés).
// Aucun DOM ni stockage : testable seul avec node --test.
(() => {
  const MAX_TASKS = 50;
  const MAX_NAME = 80;
  const MAX_PROMPT = 4000;
  const MAX_RUNS = 8;
  const MAX_RUN_TEXT = 12000;
  const PLAN_FILE_APP = 'fs-plus-plan';
  const PLAN_FILE_VERSION = 1;
  const OVERVIEW_DAYS = 7;

  const FREQUENCIES = ['once', 'daily', 'weekly', 'monthly'];
  const TASK_STATUSES = ['all', 'active', 'paused', 'done'];
  const TASK_SORTS = ['next', 'name', 'recent'];

  // Numéros JS getDay : 0 = dimanche. Ordre d'affichage : lundi → dimanche.
  const WEEKDAYS = [
    { value: 1, label: 'Lundi', short: 'Lun.', en: 'Monday', enShort: 'Mon' },
    { value: 2, label: 'Mardi', short: 'Mar.', en: 'Tuesday', enShort: 'Tue' },
    { value: 3, label: 'Mercredi', short: 'Mer.', en: 'Wednesday', enShort: 'Wed' },
    { value: 4, label: 'Jeudi', short: 'Jeu.', en: 'Thursday', enShort: 'Thu' },
    { value: 5, label: 'Vendredi', short: 'Ven.', en: 'Friday', enShort: 'Fri' },
    { value: 6, label: 'Samedi', short: 'Sam.', en: 'Saturday', enShort: 'Sat' },
    { value: 0, label: 'Dimanche', short: 'Dim.', en: 'Sunday', enShort: 'Sun' },
  ];

  const CATEGORIES = [
    { id: 'all', label: 'Tous', en: 'All' },
    { id: 'veille', label: 'Veille & info', en: 'News & watch' },
    { id: 'quotidien', label: 'Quotidien', en: 'Everyday' },
    { id: 'etudes', label: 'Études', en: 'Study' },
    { id: 'travail', label: 'Travail & projets', en: 'Work & projects' },
    { id: 'perso', label: 'Perso & bien-être', en: 'Personal & well-being' },
  ];

  // Tâches IA prêtes à planifier. `weekday` pour weekly, `day` pour monthly,
  // `offsetDays` pour once (nombre de jours après aujourd'hui).
  const TEMPLATES = [
    {
      id: 'veille-ia',
      label: "Veille d'info IA",
      emoji: '🔎',
      category: 'veille',
      hint: "Les 5 actus IA de la semaine, résumées et expliquées.",
      frequency: 'weekly',
      weekday: 1,
      time: '08:00',
      prompt:
        "Fais une veille d'information sur l'actualité de l'intelligence artificielle de la semaine. " +
        "Donne les 5 informations les plus importantes, chacune en 2 ou 3 phrases, avec pourquoi c'est utile pour moi. " +
        'Termine par une phrase de synthèse.',
    },
    {
      id: 'veille-sujet',
      label: 'Veille sur un sujet',
      emoji: '🎯',
      category: 'veille',
      hint: 'Les nouveautés de la semaine sur le sujet de ton choix.',
      frequency: 'weekly',
      weekday: 3,
      time: '09:00',
      prompt:
        'Fais une veille complète sur le sujet suivant : [ton sujet]. ' +
        'Résume les nouveautés de la semaine en 5 points clés et indique ce que je dois retenir.',
    },
    {
      id: 'points-matin',
      label: 'Points du matin',
      emoji: '🌅',
      category: 'quotidien',
      hint: 'Un point court pour bien commencer la journée.',
      frequency: 'daily',
      time: '07:30',
      prompt:
        "Prépare mon point du matin : donne les 3 priorités pour bien commencer la journée, " +
        "une action utile à faire aujourd'hui et une pensée courte pour garder l'élan. Sois bref et concret.",
    },
    {
      id: 'plan-demain',
      label: 'Plan du lendemain',
      emoji: '🌙',
      category: 'quotidien',
      hint: 'Un plan simple de la journée de demain.',
      frequency: 'daily',
      time: '21:30',
      prompt:
        'Aide-moi à préparer demain : propose un plan simple de la journée en 3 blocs ' +
        '(matin, après-midi, soir), avec des pauses et un moment pour moi.',
    },
    {
      id: 'motivation',
      label: 'Message de motivation',
      emoji: '💪',
      category: 'perso',
      hint: 'Un petit élan pour attaquer la journée.',
      frequency: 'daily',
      time: '08:00',
      prompt:
        "Envoie-moi un court message de motivation pour la journée : une phrase d'élan, " +
        'une priorité et un rappel que je peux avancer étape par étape.',
    },
    {
      id: 'bilan-semaine',
      label: 'Bilan du vendredi',
      emoji: '🧭',
      category: 'travail',
      hint: 'Relire sa semaine et préparer la suivante.',
      frequency: 'weekly',
      weekday: 5,
      time: '17:30',
      prompt:
        'Fais le bilan de ma semaine : pose-moi 3 questions pour réfléchir à ce qui a bien marché ' +
        'et à ce qui peut être amélioré, puis propose un objectif simple pour la semaine prochaine.',
    },
    {
      id: 'suivi-projet',
      label: 'Suivi de projet',
      emoji: '🚀',
      category: 'travail',
      hint: 'Faire le point et trouver la prochaine étape.',
      frequency: 'weekly',
      weekday: 1,
      time: '09:00',
      prompt:
        'Aide-moi à faire le point sur mon projet [nom du projet] : propose les 3 prochaines étapes concrètes, ' +
        "les obstacles probables et une petite action à faire aujourd'hui.",
    },
    {
      id: 'idees-contenu',
      label: 'Idées de contenu',
      emoji: '💡',
      category: 'travail',
      hint: 'Cinq idées de contenu prêtes à créer.',
      frequency: 'weekly',
      weekday: 0,
      time: '18:00',
      prompt:
        'Propose 5 idées de contenu courtes sur le thème [ton thème], avec pour chacune ' +
        "un titre accrocheur, l'angle et une phrase d'accroche.",
    },
    {
      id: 'quiz-revision',
      label: 'Quiz de révision',
      emoji: '📚',
      category: 'etudes',
      hint: 'Une séance de révision active de 20 minutes.',
      frequency: 'daily',
      time: '18:00',
      prompt:
        'Propose une séance de révision active de 20 minutes : 3 questions de cours, ' +
        "un exercice court et la correction détaillée. Choisis un thème scolaire utile si je n'ai rien précisé.",
    },
    {
      id: 'point-budget',
      label: 'Point budget de la semaine',
      emoji: '💶',
      category: 'perso',
      hint: 'Vérifier ses dépenses et économiser un peu.',
      frequency: 'weekly',
      weekday: 0,
      time: '11:00',
      prompt:
        'Prépare un point budget simple : rappelle-moi de vérifier mes dépenses de la semaine, ' +
        'propose une méthode rapide pour les trier et donne une astuce pour économiser un peu cette semaine.',
    },
    {
      id: 'revisions-espacees',
      label: 'Révisions espacées',
      emoji: '🧠',
      category: 'etudes',
      hint: 'Deux rappels par semaine pour revoir tes leçons.',
      frequency: 'weekly',
      weekdays: [1, 4],
      time: '18:00',
      prompt:
        "Fais-moi réviser avec la méthode des répétitions espacées : pose-moi 3 questions courtes " +
        "sur une matière vue récemment (ou choisis une matière scolaire utile si je n'ai rien précisé), " +
        "corrige mes réponses et indique ce qu'il faut revoir la prochaine fois.",
    },
    {
      id: 'suivi-notes',
      label: 'Suivi de mes notes',
      emoji: '📈',
      category: 'etudes',
      hint: 'Faire le point sur ses résultats et progresser.',
      frequency: 'weekly',
      weekday: 5,
      time: '17:30',
      prompt:
        'Aide-moi à faire le point sur mes résultats de la semaine : propose-moi un tableau simple ' +
        'pour noter mes notes par matière, repère les points forts et les difficultés, puis fixe ' +
        'un petit objectif de révision pour la semaine prochaine.',
    },
    {
      id: 'rappels-echeances',
      label: "Rappels d'échéances",
      emoji: '📌',
      category: 'quotidien',
      hint: 'Un rappel court pour ne rien rater.',
      frequency: 'daily',
      time: '08:00',
      prompt:
        'Rappelle-moi les échéances importantes des prochains jours (devoirs, contrôles, projets, ' +
        "rendez-vous) et propose un ordre de priorité avec une seule action à faire aujourd'hui. " +
        "Si je ne t'ai rien précisé, donne-moi une méthode simple pour suivre mes échéances.",
    },
    {
      id: 'veille-bourses',
      label: 'Veille bourses & concours',
      emoji: '🎓',
      category: 'veille',
      hint: 'Les bourses et concours à ne pas rater cette semaine.',
      frequency: 'weekly',
      weekday: 2,
      time: '12:30',
      prompt:
        "Fais une veille sur les bourses d'études, aides et concours qui peuvent me concerner : " +
        'sélectionne les 3 opportunités les plus utiles de la semaine, avec pour chacune la date limite, ' +
        "l'organisme et une phrase pour savoir si je peux candidater.",
    },
    {
      id: 'plan-revisions-examen',
      label: 'Plan de révisions examen',
      emoji: '📝',
      category: 'etudes',
      hint: 'Un plan de révision jour par jour avant un examen.',
      frequency: 'weekly',
      weekday: 6,
      time: '10:00',
      prompt:
        'Construis mon plan de révisions pour un examen à venir : demande-moi la matière et la date ' +
        "(ou choisis une matière scolaire utile), découpe le programme en séances courtes jour par jour " +
        'avec des rappels actifs, un jour de pause et une révision générale la veille.',
    },
    {
      id: 'bilan-mensuel',
      label: 'Bilan mensuel',
      emoji: '🗓️',
      category: 'perso',
      hint: 'Relire son mois et fixer un objectif pour le suivant.',
      frequency: 'monthly',
      day: 1,
      time: '18:00',
      prompt:
        "Fais mon bilan mensuel : liste ce que j'ai accompli, ce qui a été difficile et ce que j'ai appris " +
        "ce mois-ci, puis propose 3 objectifs simples et réalistes pour le mois prochain et une seule " +
        'habitude à tester.',
    },
  ];

  // --- Dates et heures ---------------------------------------------------------------------------

  const pad2 = (n) => String(n).padStart(2, '0');

  const validDate = (value) => value instanceof Date && !Number.isNaN(value.getTime());

  const asDate = (value) => {
    const date = value instanceof Date ? value : new Date(value);
    return validDate(date) ? date : null;
  };

  const dayKey = (date = new Date()) => {
    const d = asDate(date);
    if (!d) return '';
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  };

  const isDayKey = (value) => {
    if (typeof value !== 'string') return false;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!m) return false;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y < 1000 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    const dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
  };

  const parseDay = (key) => {
    if (!isDayKey(key)) return null;
    const [y, mo, d] = key.split('-').map(Number);
    return new Date(y, mo - 1, d, 12, 0, 0, 0);
  };

  const addDays = (key, n) => {
    const dt = parseDay(key);
    if (!dt) return '';
    const step = Number.isFinite(Number(n)) ? Math.trunc(Number(n)) : 0;
    dt.setDate(dt.getDate() + step);
    return dayKey(dt);
  };

  const diffDays = (aKey, bKey) => {
    if (!isDayKey(aKey) || !isDayKey(bKey)) return null;
    const a = aKey.split('-').map(Number);
    const b = bKey.split('-').map(Number);
    return Math.round((Date.UTC(a[0], a[1] - 1, a[2]) - Date.UTC(b[0], b[1] - 1, b[2])) / 86400000);
  };

  const timeValid = (value) =>
    typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

  const parseTime = (value) => {
    if (!timeValid(value)) return null;
    const [h, m] = value.split(':').map(Number);
    return { h, m };
  };

  // --- Identifiants et nettoyage -----------------------------------------------------------------

  let idSerial = 0;
  const newId = (prefix = 'id') => {
    const p = String(prefix || 'id').replace(/[^a-zA-Z0-9_-]/g, '') || 'id';
    const stamp = Date.now().toString(36);
    const serial = (++idSerial).toString(36);
    const rand = Math.random().toString(36).slice(2, 6) || '0';
    return `${p}-${stamp}-${serial}-${rand}`;
  };

  // Jours d'une tâche hebdomadaire : `weekdays` (plusieurs jours) avec repli sur `weekday`.
  const cleanWeekdays = (value, fallback = 1) => {
    const list = [];
    const add = (raw) => {
      const n = Number(raw);
      if (Number.isInteger(n) && n >= 0 && n <= 6 && !list.includes(n)) list.push(n);
    };
    if (Array.isArray(value)) {
      for (const raw of value.slice(0, 7)) add(raw);
    } else if (value !== undefined && value !== null && value !== '') {
      add(value);
    }
    if (!list.length) add(fallback);
    return list.sort((a, b) => a - b);
  };

  const WEEK_ORDER = WEEKDAYS.map((day) => day.value);

  const primaryWeekday = (values, fallback = 1) => {
    const list = cleanWeekdays(values, fallback);
    for (const day of WEEK_ORDER) {
      if (list.includes(day)) return day;
    }
    return list[0];
  };

  const readWeekdays = (src) => {
    if (src && typeof src === 'object' && Array.isArray(src.weekdays) && src.weekdays.length) {
      return cleanWeekdays(src.weekdays, 1);
    }
    return cleanWeekdays(src && typeof src === 'object' ? src.weekday : undefined, 1);
  };

  const clipText = (value, max) => {
    let s = String(value ?? '').replace(/\r\n?/g, '\n').trim();
    if (Number.isFinite(Number(max)) && Number(max) > 0 && s.length > Number(max)) {
      s = s.slice(0, Number(max)).trim();
    }
    return s;
  };

  const cleanName = (value) => {
    if (typeof value !== 'string') return '';
    const flat = value.replace(/\s+/g, ' ').trim();
    return flat.length <= MAX_NAME ? flat : flat.slice(0, MAX_NAME).trim();
  };

  const cleanPrompt = (value) => {
    if (typeof value !== 'string') return '';
    return clipText(value, MAX_PROMPT);
  };

  const cleanEmoji = (value, fallback = '⏰') => {
    if (typeof value !== 'string') return fallback;
    const chars = Array.from(value.trim());
    if (!chars.length) return fallback;
    return chars.slice(0, 4).join('');
  };

  const cleanTemplateId = (value) =>
    typeof value === 'string' ? value.trim().slice(0, 40) : '';

  const cleanRuns = (raw) => {
    if (!Array.isArray(raw)) return [];
    const runs = [];
    for (let i = 0; i < raw.length && runs.length < MAX_RUNS; i++) {
      const item = raw[i];
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const atNum = Number(item.at);
      runs.push({
        id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 80) : `run-${i}`,
        at: Number.isFinite(atNum) && atNum > 0 ? atNum : 0,
        ok: Boolean(item.ok),
        text: clipText(String(item.text ?? ''), MAX_RUN_TEXT),
        error: clipText(String(item.error ?? ''), 400),
      });
    }
    return runs;
  };

  const intInRange = (value, min, max, fallback) => {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    const n = Math.trunc(num);
    return n >= min && n <= max ? n : fallback;
  };

  const normalizeFrequency = (value) => (FREQUENCIES.includes(value) ? value : 'daily');

  // Modèle d'IA : 0 = modèle de l'application, sinon identifiant négatif FranceStudent IA.
  const normalizeModel = (value) => {
    const n = Number(value);
    return Number.isInteger(n) && (n === 0 || n < 0) ? n : 0;
  };

  // --- Modèles ------------------------------------------------------------------------------------

  const templateById = (id) => TEMPLATES.find((tpl) => tpl.id === id) || null;

  const templatesIn = (categoryId) => {
    const known = CATEGORIES.some((c) => c.id === categoryId && c.id !== 'all');
    if (!categoryId || categoryId === 'all' || !known) return TEMPLATES.slice();
    return TEMPLATES.filter((tpl) => tpl.category === categoryId);
  };

  const templateDraft = (templateId, now = new Date()) => {
    const tpl = templateById(templateId);
    if (!tpl) return null;
    const base = asDate(now) || new Date();
    const weekdays = Array.isArray(tpl.weekdays) && tpl.weekdays.length
      ? cleanWeekdays(tpl.weekdays, 1)
      : cleanWeekdays(Number.isInteger(tpl.weekday) ? tpl.weekday : 1, 1);
    return {
      name: tpl.label,
      emoji: tpl.emoji,
      prompt: tpl.prompt,
      frequency: tpl.frequency,
      time: tpl.time,
      weekday: primaryWeekday(weekdays),
      weekdays,
      day: Number.isInteger(tpl.day) ? tpl.day : 1,
      date: tpl.frequency === 'once' ? addDays(dayKey(base), tpl.offsetDays ?? 1) : '',
      templateId: tpl.id,
      model: 0,
    };
  };

  // --- Prochaine exécution -----------------------------------------------------------------------

  const computeNextRun = (task, from = new Date()) => {
    if (!task || typeof task !== 'object') return null;
    const freq = task.frequency;
    if (!FREQUENCIES.includes(freq)) return null;
    const base = asDate(from) || new Date();
    const tm = parseTime(task.time) || { h: 9, m: 0 };
    const h = tm.h;
    const m = tm.m;
    const y = base.getFullYear();
    const mo = base.getMonth();
    const d = base.getDate();

    if (freq === 'once') {
      if (!isDayKey(task.date)) return null;
      const [ty, tmo, td] = task.date.split('-').map(Number);
      const cand = new Date(ty, tmo - 1, td, h, m, 0, 0);
      return cand.getTime() > base.getTime() ? cand : null;
    }

    if (freq === 'daily') {
      const cand = new Date(y, mo, d, h, m, 0, 0);
      if (cand.getTime() <= base.getTime()) cand.setDate(cand.getDate() + 1);
      return cand;
    }

    if (freq === 'weekly') {
      const targets = readWeekdays(task);
      for (let off = 0; off <= 7; off++) {
        const cand = new Date(y, mo, d + off, h, m, 0, 0);
        if (targets.includes(cand.getDay()) && cand.getTime() > base.getTime()) return cand;
      }
      return null;
    }

    // monthly : jour borné au dernier jour du mois (ex. 31 → 28/29 février).
    const dayRaw = Number(task.day);
    const wanted = Number.isFinite(dayRaw) ? Math.min(Math.max(Math.trunc(dayRaw), 1), 31) : 1;
    for (let off = 0; off <= 24; off++) {
      const last = new Date(y, mo + off + 1, 0).getDate();
      const cand = new Date(y, mo + off, Math.min(wanted, last), h, m, 0, 0);
      if (cand.getTime() > base.getTime()) return cand;
    }
    return null;
  };

  const dueTasks = (tasks, now = Date.now()) => {
    const limit = Number(now);
    if (!Array.isArray(tasks) || !Number.isFinite(limit)) return [];
    return tasks
      .filter((t) => t && typeof t === 'object' && t.enabled === true && Number(t.nextAt) > 0 && Number(t.nextAt) <= limit)
      .slice()
      .sort((a, b) => Number(a.nextAt) - Number(b.nextAt));
  };

  const advanceAfterRun = (task, now = new Date()) => {
    const base = task && typeof task === 'object' ? task : {};
    if (base.frequency === 'once') return { ...base, enabled: false, nextAt: 0 };
    const next = computeNextRun(base, now);
    return { ...base, nextAt: next ? next.getTime() : 0 };
  };

  // --- Tâches ------------------------------------------------------------------------------------

  const buildBaseTask = (input, now, id) => {
    const baseNow = asDate(now) || new Date();
    const prompt = cleanPrompt(input.prompt);
    if (!prompt) return null;
    const frequency = normalizeFrequency(input.frequency);
    const date = frequency === 'once' && isDayKey(input.date) ? input.date : '';
    if (frequency === 'once' && !date) return null;
    const weekdays = readWeekdays(input);
    const task = {
      id,
      name: cleanName(input.name) || cleanName(prompt.slice(0, 60)) || 'Tâche planifiée',
      emoji: cleanEmoji(input.emoji, '⏰'),
      prompt,
      model: normalizeModel(input.model),
      frequency,
      time: timeValid(input.time) ? input.time : '09:00',
      weekday: primaryWeekday(weekdays),
      weekdays,
      day: intInRange(input.day, 1, 31, 1),
      date,
      enabled: input.enabled !== false,
      createdAt: baseNow.getTime(),
      nextAt: 0,
      lastRunAt: 0,
      templateId: cleanTemplateId(input.templateId),
      runs: [],
    };
    if (task.enabled) {
      const next = computeNextRun(task, baseNow);
      task.nextAt = next ? next.getTime() : 0;
      if (task.frequency === 'once' && !task.nextAt) {
        task.enabled = false;
        task.nextAt = 0;
      }
    }
    return task;
  };

  const makeTask = (input, now = new Date(), makeId = newId) => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const mk = typeof makeId === 'function' ? makeId : newId;
    return buildBaseTask(input, now, String(mk('task')));
  };

  const updateTask = (task, patch, now = new Date()) => {
    if (!task || typeof task !== 'object') return null;
    const base = task;
    const p = patch && typeof patch === 'object' ? patch : {};
    const has = (key) => Object.prototype.hasOwnProperty.call(p, key);
    const nowDate = asDate(now) || new Date();
    const oldDate = isDayKey(base.date) ? base.date : '';
    const baseWeekdays = readWeekdays(base);
    const out = {
      id: typeof base.id === 'string' ? base.id : '',
      name: cleanName(base.name) || 'Tâche planifiée',
      emoji: cleanEmoji(base.emoji, '⏰'),
      prompt: cleanPrompt(base.prompt),
      model: normalizeModel(base.model),
      frequency: normalizeFrequency(base.frequency),
      time: timeValid(base.time) ? base.time : '09:00',
      weekday: primaryWeekday(baseWeekdays),
      weekdays: baseWeekdays,
      day: intInRange(base.day, 1, 31, 1),
      date: oldDate,
      enabled: base.enabled !== false,
      createdAt: Number.isFinite(Number(base.createdAt)) && Number(base.createdAt) > 0 ? Number(base.createdAt) : nowDate.getTime(),
      lastRunAt: Number.isFinite(Number(base.lastRunAt)) && Number(base.lastRunAt) > 0 ? Number(base.lastRunAt) : 0,
      templateId: cleanTemplateId(base.templateId),
      runs: Array.isArray(base.runs) ? base.runs.slice(0, MAX_RUNS) : [],
      nextAt: 0,
    };
    if (has('name')) {
      const name = cleanName(p.name);
      if (name) out.name = name;
    }
    if (has('emoji')) out.emoji = cleanEmoji(p.emoji, out.emoji);
    if (has('model')) out.model = normalizeModel(p.model);
    if (has('prompt')) {
      const prompt = cleanPrompt(p.prompt);
      if (prompt) out.prompt = prompt;
    }
    if (has('frequency') && FREQUENCIES.includes(p.frequency)) out.frequency = p.frequency;
    if (has('time') && timeValid(p.time)) out.time = p.time;
    if (has('weekdays')) {
      out.weekdays = cleanWeekdays(p.weekdays, primaryWeekday(out.weekdays));
      out.weekday = primaryWeekday(out.weekdays);
    }
    if (has('weekday') && !has('weekdays')) {
      const day = intInRange(p.weekday, 0, 6, out.weekday);
      if (day !== out.weekday || !has('frequency')) {
        out.weekdays = [day];
        out.weekday = day;
      }
    }
    if (has('day')) out.day = intInRange(p.day, 1, 31, out.day);
    if (has('date') && isDayKey(p.date)) out.date = p.date;
    if (has('enabled')) out.enabled = Boolean(p.enabled);

    if (out.frequency !== 'once') out.date = '';
    else if (!isDayKey(out.date)) out.date = oldDate;

    if (out.enabled) {
      if (out.frequency === 'once' && !isDayKey(out.date)) {
        out.enabled = false;
        out.nextAt = 0;
      } else {
        const next = computeNextRun(out, nowDate);
        out.nextAt = next ? next.getTime() : 0;
        if (out.frequency === 'once' && !out.nextAt) {
          out.enabled = false;
          out.nextAt = 0;
        }
      }
    }
    return out;
  };

  const normalizeTask = (raw, now = new Date()) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 80) : '';
    if (!id) return null;
    const prompt = cleanPrompt(raw.prompt);
    if (!prompt) return null;
    const baseNow = asDate(now) || new Date();
    const frequency = normalizeFrequency(raw.frequency);
    const weekdays = readWeekdays(raw);
    const task = {
      id,
      name: cleanName(raw.name) || cleanName(prompt.slice(0, 60)) || 'Tâche planifiée',
      emoji: cleanEmoji(raw.emoji, '⏰'),
      prompt,
      model: normalizeModel(raw.model),
      frequency,
      time: timeValid(raw.time) ? raw.time : '09:00',
      weekday: primaryWeekday(weekdays),
      weekdays,
      day: intInRange(raw.day, 1, 31, 1),
      date: frequency === 'once' && isDayKey(raw.date) ? raw.date : '',
      enabled: raw.enabled !== false,
      createdAt:
        Number.isFinite(Number(raw.createdAt)) && Number(raw.createdAt) > 0
          ? Number(raw.createdAt)
          : baseNow.getTime(),
      nextAt: 0,
      lastRunAt:
        Number.isFinite(Number(raw.lastRunAt)) && Number(raw.lastRunAt) > 0
          ? Number(raw.lastRunAt)
          : 0,
      templateId: cleanTemplateId(raw.templateId),
      runs: cleanRuns(raw.runs),
    };
    if (task.enabled && frequency === 'once' && !task.date) task.enabled = false;
    if (task.enabled) {
      const stored = Number(raw.nextAt);
      if (Number.isFinite(stored) && stored > 0) {
        task.nextAt = stored;
      } else {
        const next = computeNextRun(task, baseNow);
        task.nextAt = next ? next.getTime() : 0;
        if (task.frequency === 'once' && !task.nextAt) {
          task.enabled = false;
          task.nextAt = 0;
        }
      }
    } else {
      task.enabled = false;
      task.nextAt = 0;
    }
    return task;
  };

  const normalizeTasks = (raw, now = new Date()) => {
    if (!Array.isArray(raw)) return [];
    const tasks = [];
    const used = new Set();
    for (const item of raw) {
      if (tasks.length >= MAX_TASKS) break;
      const task = normalizeTask(item, now);
      if (!task || used.has(task.id)) continue;
      used.add(task.id);
      tasks.push(task);
    }
    return tasks;
  };

  const syncTasks = (tasks, now = new Date()) => {
    if (!Array.isArray(tasks)) return [];
    const baseNow = asDate(now) || new Date();
    const out = [];
    for (const item of tasks) {
      if (!item || typeof item !== 'object') continue;
      const task = { ...item };
      if (task.enabled === true && Number(task.nextAt) <= 0 && task.frequency !== 'once') {
        const next = computeNextRun(task, baseNow);
        task.nextAt = next ? next.getTime() : 0;
      }
      out.push(task);
    }
    return out;
  };

  const addRun = (task, run) => {
    const base = task && typeof task === 'object' ? task : {};
    const raw = run && typeof run === 'object' ? run : {};
    const atNum = Number(raw.at);
    const at = Number.isFinite(atNum) && atNum > 0 ? atNum : Date.now();
    const entry = {
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : newId('run'),
      at,
      ok: Boolean(raw.ok),
      text: clipText(String(raw.text ?? ''), MAX_RUN_TEXT),
      error: clipText(String(raw.error ?? ''), 400),
    };
    const prev = Array.isArray(base.runs) ? base.runs : [];
    return { ...base, runs: [entry, ...prev].slice(0, MAX_RUNS), lastRunAt: at };
  };

  /// Copie d'une tâche : nouvel identifiant, nom « (copie) », historique vidé, prochaine
  /// exécution recalculée depuis maintenant.
  const duplicateTask = (task, now = new Date(), makeId = newId) => {
    if (!task || typeof task !== 'object' || Array.isArray(task)) return null;
    const mk = typeof makeId === 'function' ? makeId : newId;
    const source = normalizeTask({ ...task, id: typeof task.id === 'string' && task.id ? task.id : 'source' }, now) || task;
    const weekdays = readWeekdays(source);
    const suffix = ' (copie)';
    const baseName = cleanName(source.name) || 'Tâche';
    const copyName = `${baseName.slice(0, Math.max(0, MAX_NAME - suffix.length)).trim()}${suffix}`;
    return buildBaseTask(
      {
        name: copyName,
        emoji: source.emoji,
        prompt: source.prompt,
        model: source.model,
        frequency: source.frequency,
        time: source.time,
        weekday: primaryWeekday(weekdays),
        weekdays,
        day: source.day,
        date: source.date,
        enabled: source.enabled !== false,
        templateId: source.templateId,
      },
      now,
      String(mk('task')),
    );
  };

  /// Active ou met en pause toutes les tâches en une fois ; renvoie la nouvelle liste.
  const setAllEnabled = (tasks, enabled, now = new Date()) => {
    if (!Array.isArray(tasks)) return [];
    const on = Boolean(enabled);
    const out = [];
    for (const task of tasks) {
      if (!task || typeof task !== 'object') continue;
      const updated = updateTask(task, { enabled: on }, now);
      if (updated) out.push(updated);
    }
    return out;
  };

  // --- Recherche, filtres, tri, report, échange et statistiques ----------------------------------

  // Texte sans accents ni majuscules, pour comparer et chercher.
  const fold = (value) =>
    String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  /// Tâches dont le nom ou la consigne contient tous les mots cherchés (sans accents ni casse).
  const searchTasks = (tasks, query) => {
    const list = Array.isArray(tasks) ? tasks.filter((t) => t && typeof t === 'object') : [];
    const words = fold(query).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return list.slice();
    return list.filter((task) => {
      const hay = fold(`${task.name ?? ''} ${task.prompt ?? ''}`);
      return words.every((word) => hay.includes(word));
    });
  };

  /// Statut d'une tâche : « active » (planifiée), « done » (une seule fois terminée) ou « paused ».
  const taskStatus = (task) => {
    if (!task || typeof task !== 'object') return 'paused';
    if (task.enabled === true) return 'active';
    if (task.frequency === 'once' && !(Number(task.nextAt) > 0)) return 'done';
    return 'paused';
  };

  const filterByStatus = (tasks, status) => {
    const list = Array.isArray(tasks) ? tasks.filter((t) => t && typeof t === 'object') : [];
    const wanted = TASK_STATUSES.includes(status) ? status : 'all';
    if (wanted === 'all') return list.slice();
    return list.filter((task) => taskStatus(task) === wanted);
  };

  /// Tri des tâches : les tâches en cours d'abord (identifiants `running`), puis les actives,
  /// les tâches en pause et les tâches terminées. Dans chaque groupe : `next` (prochaine
  /// exécution, défaut), `name` (nom A→Z) ou `recent` (dernière exécution, la plus récente d'abord).
  const sortTasks = (tasks, mode = 'next', running = []) => {
    const list = Array.isArray(tasks) ? tasks.filter((t) => t && typeof t === 'object') : [];
    const sort = TASK_SORTS.includes(mode) ? mode : 'next';
    const busy =
      running && typeof running.has === 'function'
        ? running
        : new Set(Array.isArray(running) ? running : []);
    const rank = (task) =>
      busy.has(task.id) ? 0 : task.enabled === true ? 1 : taskStatus(task) === 'done' ? 3 : 2;
    return list
      .map((task, index) => ({ task, index }))
      .sort((a, b) => {
        const ra = rank(a.task);
        const rb = rank(b.task);
        if (ra !== rb) return ra - rb;
        if (sort === 'name') {
          const cmp = fold(a.task.name).localeCompare(fold(b.task.name));
          if (cmp) return cmp;
        } else if (sort === 'recent') {
          const la = Number(a.task.lastRunAt) || 0;
          const lb = Number(b.task.lastRunAt) || 0;
          if (la !== lb) return lb - la;
        } else if (ra === 1) {
          const na = Number(a.task.nextAt) || Number.MAX_SAFE_INTEGER;
          const nb = Number(b.task.nextAt) || Number.MAX_SAFE_INTEGER;
          if (na !== nb) return na - nb;
        }
        return a.index - b.index;
      })
      .map((entry) => entry.task);
  };

  /// Décale la prochaine exécution d'une tâche active de `ms` millisecondes, sans changer sa
  /// planification de base (fréquence, heure, jours). Une tâche en pause ou terminée n'est
  /// jamais décalée : `{ ok: false, reason: 'inactive', task }`. Une date déjà passée repart de
  /// maintenant.
  const snoozeTask = (task, ms, now = new Date()) => {
    if (!task || typeof task !== 'object' || Array.isArray(task)) {
      return { ok: false, reason: 'invalid', task: null };
    }
    const base = asDate(now) || new Date();
    if (task.enabled !== true || !(Number(task.nextAt) > 0)) {
      return { ok: false, reason: 'inactive', task };
    }
    const step = Number(ms);
    if (!Number.isFinite(step) || step <= 0) return { ok: false, reason: 'delay', task };
    const from = Math.max(Number(task.nextAt), base.getTime());
    return { ok: true, reason: '', task: { ...task, nextAt: from + Math.trunc(step) } };
  };

  /// Vrai si la tâche active tourne le jour `key` (AAAA-MM-JJ) : chaque jour dès sa prochaine
  /// exécution pour une tâche quotidienne, les jours choisis pour une hebdomadaire, et seulement
  /// le jour de sa prochaine exécution pour une tâche mensuelle ou unique.
  const runsOnDay = (task, key) => {
    if (!task || typeof task !== 'object' || task.enabled !== true || !isDayKey(key)) return false;
    const next = Number(task.nextAt);
    if (!(next > 0)) return false;
    const first = dayKey(new Date(next));
    if (!first || key < first) return false;
    if (task.frequency === 'daily') return true;
    if (task.frequency === 'weekly') {
      const date = parseDay(key);
      return Boolean(date) && readWeekdays(task).includes(date.getDay());
    }
    return key === first;
  };

  const filterByDay = (tasks, key) => {
    const list = Array.isArray(tasks) ? tasks.filter((t) => t && typeof t === 'object') : [];
    if (!isDayKey(key)) return list.slice();
    return list.filter((task) => runsOnDay(task, key));
  };

  /// Aperçu des 7 prochains jours à partir d'aujourd'hui : `{ key, weekday, today, count }`,
  /// avec le nombre de tâches actives qui tournent chaque jour.
  const weekOverview = (tasks, now = new Date()) => {
    const base = asDate(now) || new Date();
    const today = dayKey(base);
    const out = [];
    for (let i = 0; i < OVERVIEW_DAYS; i++) {
      const key = addDays(today, i);
      const date = parseDay(key);
      const count = Array.isArray(tasks) ? tasks.filter((task) => runsOnDay(task, key)).length : 0;
      out.push({ key, weekday: date.getDay(), today: i === 0, count });
    }
    return out;
  };

  /// Bilan des exécutions de toutes les tâches : total, réussies et échecs.
  const runStats = (tasks) => {
    const list = Array.isArray(tasks) ? tasks.filter((t) => t && typeof t === 'object') : [];
    let ok = 0;
    let failed = 0;
    for (const task of list) {
      const runs = Array.isArray(task.runs) ? task.runs : [];
      for (const run of runs) {
        if (!run || typeof run !== 'object') continue;
        if (run.ok) ok++;
        else failed++;
      }
    }
    return { total: ok + failed, ok, failed };
  };

  /// Contenu du fichier JSON d'export de toutes les tâches (`fs-plus-plan`, version 1).
  const tasksToJson = (tasks, now = Date.now()) => {
    const base = asDate(now) || new Date();
    const list = normalizeTasks(Array.isArray(tasks) ? tasks : [], base);
    return `${JSON.stringify(
      { app: PLAN_FILE_APP, version: PLAN_FILE_VERSION, at: base.toISOString(), tasks: list },
      null,
      2,
    )}\n`;
  };

  /// Lit et valide un fichier JSON de tâches. Ne touche à rien.
  /// Erreurs : invalid-json, invalid-format, invalid-app, invalid-version, too-recent,
  /// invalid-tasks, empty.
  const parseTasksFile = (text, now = new Date()) => {
    const fail = (error) => ({ ok: false, error, tasks: [] });
    let data;
    try {
      data = JSON.parse(String(text ?? ''));
    } catch {
      return fail('invalid-json');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('invalid-format');
    if (data.app !== PLAN_FILE_APP) return fail('invalid-app');
    const version = Number(data.version);
    if (!Number.isFinite(version) || version < 1) return fail('invalid-version');
    if (version > PLAN_FILE_VERSION) return fail('too-recent');
    if (!Array.isArray(data.tasks)) return fail('invalid-tasks');
    const tasks = normalizeTasks(data.tasks, now);
    if (!tasks.length) return fail('empty');
    return { ok: true, error: '', tasks };
  };

  const planFilename = (now = Date.now()) => {
    const base = asDate(now) || new Date();
    return `fs-plus-planifier-${dayKey(base)}.json`;
  };

  /// Ajoute des tâches importées aux tâches existantes, sans rien écraser : un identifiant déjà
  /// présent et les tâches au-delà de MAX_TASKS sont ignorés (comptés dans `skipped`).
  const mergeTasks = (existing, imported, now = new Date()) => {
    const base = asDate(now) || new Date();
    const out = normalizeTasks(Array.isArray(existing) ? existing : [], base);
    const used = new Set(out.map((task) => task.id));
    let added = 0;
    let skipped = 0;
    for (const raw of Array.isArray(imported) ? imported : []) {
      const task = normalizeTask(raw, base);
      if (!task) continue;
      if (used.has(task.id) || out.length >= MAX_TASKS) {
        skipped++;
        continue;
      }
      used.add(task.id);
      out.push(task);
      added++;
    }
    return { tasks: out, added, skipped };
  };

  // --- Libellés ----------------------------------------------------------------------------------

  const formatWith = (locale, options, date) => {
    try {
      return new Intl.DateTimeFormat(locale, options).format(date);
    } catch {
      return '';
    }
  };

  const shortDateLabel = (key, FR = true) => {
    const date = parseDay(key);
    if (!date) return FR ? 'date à définir' : 'no date';
    const out = formatWith(FR ? 'fr-FR' : 'en-US', { day: 'numeric', month: 'short' }, date);
    return out || key;
  };

  const weekdayLabel = (value, FR = true, short = false) => {
    const day = WEEKDAYS.find((w) => w.value === Number(value));
    if (!day) return '';
    if (FR) return short ? day.short : day.label;
    return short ? day.enShort : day.en;
  };

  /// Liste lisible de jours (« lundi, mercredi et vendredi » / « Mon Wed Fri »).
  const weekdaysLabel = (values, FR = true, short = false) => {
    const list = cleanWeekdays(values, 1);
    const names = WEEKDAYS.filter((day) => list.includes(day.value)).map((day) =>
      FR ? (short ? day.short : day.label) : (short ? day.enShort : day.en),
    );
    if (!names.length) return '';
    if (short) return names.join(' ');
    const parts = FR ? names.map((name) => name.toLowerCase()) : names;
    if (parts.length === 1) return parts[0];
    const head = parts.slice(0, -1).join(', ');
    return FR ? `${head} et ${parts[parts.length - 1]}` : `${head} and ${parts[parts.length - 1]}`;
  };

  const scheduleLabel = (task, FR = true) => {
    if (!task || typeof task !== 'object') return '';
    const time = timeValid(task.time) ? task.time : '09:00';
    if (task.frequency === 'weekly') {
      const name = weekdaysLabel(readWeekdays(task), FR) || (FR ? 'lundi' : 'Monday');
      return FR ? `Chaque ${name} à ${time}` : `Every ${name} at ${time}`;
    }
    if (task.frequency === 'monthly') {
      const d = intInRange(task.day, 1, 31, 1);
      if (FR) return d === 1 ? `Le 1er de chaque mois à ${time}` : `Le ${d} de chaque mois à ${time}`;
      return `On day ${d} of every month at ${time}`;
    }
    if (task.frequency === 'once') {
      const date = shortDateLabel(task.date, FR);
      return FR ? `Une seule fois le ${date} à ${time}` : `Once on ${date} at ${time}`;
    }
    return FR ? `Chaque jour à ${time}` : `Every day at ${time}`;
  };

  const shortSchedule = (task, FR = true) => {
    if (!task || typeof task !== 'object') return '';
    const time = timeValid(task.time) ? task.time : '09:00';
    if (task.frequency === 'weekly') {
      const name = weekdaysLabel(readWeekdays(task), FR, true) || (FR ? 'Lun.' : 'Mon');
      return `${name} ${time}`;
    }
    if (task.frequency === 'monthly') {
      const d = intInRange(task.day, 1, 31, 1);
      if (FR) return d === 1 ? `Le 1er ${time}` : `Le ${d} ${time}`;
      return `Day ${d} ${time}`;
    }
    if (task.frequency === 'once') {
      const date = parseDay(task.date) ? shortDateLabel(task.date, FR) : FR ? 'Date à définir' : 'No date';
      return `${date} ${time}`;
    }
    return FR ? `Tous les jours ${time}` : `Daily ${time}`;
  };

  const nextRunLabel = (ms, FR = true, now = new Date()) => {
    const n = Number(ms);
    if (!Number.isFinite(n) || n <= 0) return '—';
    const date = new Date(n);
    if (Number.isNaN(date.getTime())) return '—';
    const base = asDate(now) || new Date();
    if (n <= base.getTime()) return FR ? 'Dès que possible' : 'As soon as possible';
    const hhmm = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    const diff = diffDays(dayKey(date), dayKey(base));
    if (diff === 0) return FR ? `Aujourd'hui à ${hhmm}` : `Today at ${hhmm}`;
    if (diff === 1) return FR ? `Demain à ${hhmm}` : `Tomorrow at ${hhmm}`;
    const longDate = formatWith(
      FR ? 'fr-FR' : 'en-US',
      { weekday: 'long', day: 'numeric', month: 'short' },
      date,
    );
    const fallback = `${dayKey(date)}`;
    const label = longDate || fallback;
    return FR ? `${label} à ${hhmm}` : `${label} at ${hhmm}`;
  };

  const runTimeLabel = (ms, FR = true) => {
    const n = Number(ms);
    if (!Number.isFinite(n) || n <= 0) return '';
    const date = new Date(n);
    if (Number.isNaN(date.getTime())) return '';
    const out = formatWith(
      FR ? 'fr-FR' : 'en-US',
      { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' },
      date,
    );
    return out || dayKey(date);
  };

  const taskStats = (tasks) => {
    const list = Array.isArray(tasks) ? tasks.filter((t) => t && typeof t === 'object') : [];
    let active = 0;
    for (const t of list) {
      if (t.enabled === true && Number(t.nextAt) > 0) active++;
    }
    return { total: list.length, active, paused: list.length - active };
  };

  const nextTask = (tasks) => {
    if (!Array.isArray(tasks)) return null;
    let best = null;
    for (const t of tasks) {
      if (!t || typeof t !== 'object' || t.enabled !== true || !(Number(t.nextAt) > 0)) continue;
      if (!best || Number(t.nextAt) < Number(best.nextAt)) best = t;
    }
    return best;
  };

  /// Export Markdown d'une tâche : consigne complète et historique des exécutions.
  const taskToMarkdown = (task, FR = true) => {
    if (!task || typeof task !== 'object') return '';
    const title = `${cleanEmoji(task.emoji, '⏰')} ${cleanName(task.name) || 'Tâche'}`.trim();
    const lines = [
      `# ${title}`,
      '',
      `${FR ? 'Rythme' : 'Schedule'} : ${scheduleLabel(task, FR)}`,
      '',
      `## ${FR ? 'Consigne' : 'Instruction'}`,
      '',
      String(task.prompt ?? '').trim(),
      '',
      `## ${FR ? 'Historique' : 'History'}`,
      '',
    ];
    const runs = Array.isArray(task.runs) ? task.runs : [];
    if (!runs.length) lines.push(FR ? '_Aucune exécution._' : '_No run yet._', '');
    for (const run of runs) {
      if (!run || typeof run !== 'object') continue;
      const when = runTimeLabel(run.at, FR) || dayKey(new Date(Number(run.at) || Date.now()));
      lines.push(`### ${when} — ${run.ok ? (FR ? 'réussi' : 'ok') : FR ? 'échec' : 'failed'}`, '');
      const body = String(run.ok ? run.text || '' : run.error || run.text || '').trim();
      if (body) lines.push(body, '');
    }
    return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
  };

  window.fsPlanCore = {
    MAX_TASKS,
    MAX_NAME,
    MAX_PROMPT,
    MAX_RUNS,
    MAX_RUN_TEXT,
    PLAN_FILE_APP,
    PLAN_FILE_VERSION,
    OVERVIEW_DAYS,
    FREQUENCIES,
    TASK_STATUSES,
    TASK_SORTS,
    WEEKDAYS,
    CATEGORIES,
    TEMPLATES,
    pad2,
    dayKey,
    isDayKey,
    parseDay,
    addDays,
    diffDays,
    timeValid,
    parseTime,
    newId,
    clipText,
    cleanName,
    cleanPrompt,
    normalizeModel,
    templateById,
    templatesIn,
    computeNextRun,
    dueTasks,
    advanceAfterRun,
    addRun,
    makeTask,
    updateTask,
    normalizeTask,
    normalizeTasks,
    syncTasks,
    cleanWeekdays,
    primaryWeekday,
    readWeekdays,
    duplicateTask,
    setAllEnabled,
    fold,
    searchTasks,
    taskStatus,
    filterByStatus,
    sortTasks,
    snoozeTask,
    runsOnDay,
    filterByDay,
    weekOverview,
    runStats,
    tasksToJson,
    parseTasksFile,
    planFilename,
    mergeTasks,
    weekdaysLabel,
    taskToMarkdown,
    templateDraft,
    scheduleLabel,
    shortSchedule,
    nextRunLabel,
    runTimeLabel,
    taskStats,
    nextTask,
    weekdayLabel,
  };
})();
