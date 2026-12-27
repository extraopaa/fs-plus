// Logique pure de l'onglet Planifier : modèles de tâches du quotidien, dates, tri, statistiques
// et normalisation des plans. Aucun accès au DOM ni au stockage : testable seul avec node --test.
(() => {
  const MAX_PLANS = 40;
  const MAX_TASKS = 150;
  const MAX_TITLE = 90;
  const MAX_TASK_TITLE = 160;

  const TONES = ['teal', 'violet', 'amber', 'sky', 'orange', 'pink'];
  const EMOJIS = [
    '🗓️', '✅', '📚', '🧹', '🛒', '🍽️', '💶', '📦', '🔑', '📋',
    '🤝', '🏃', '😴', '✈️', '🎉', '💼', '🚀', '🎯', '🌅', '🌙',
  ];

  const CATEGORIES = [
    { id: 'all', label: 'Tous', en: 'All' },
    { id: 'quotidien', label: 'Quotidien', en: 'Everyday' },
    { id: 'etudes', label: 'Études', en: 'Studies' },
    { id: 'maison', label: 'Maison', en: 'Home' },
    { id: 'sante', label: 'Santé', en: 'Health' },
    { id: 'admin', label: 'Admin & argent', en: 'Admin & money' },
    { id: 'travail', label: 'Travail & projets', en: 'Work & projects' },
    { id: 'evenements', label: 'Événements', en: 'Events' },
  ];

  // Modèles de base pour la vie de tous les jours. `day` = nombre de jours après aujourd'hui.
  const TEMPLATES = [
    {
      id: 'semaine',
      label: 'Ma semaine',
      emoji: '🗓️',
      tone: 'sky',
      category: 'quotidien',
      hint: 'Organise ta semaine en quelques tâches simples.',
      tasks: [
        { title: 'Choisir mes 3 priorités de la semaine', day: 0 },
        { title: 'Noter les rendez-vous et échéances', day: 0 },
        { title: 'Bloquer les créneaux importants', day: 0 },
        { title: 'Prévoir les repas de la semaine', day: 0 },
        { title: 'Vider mes messages en retard', day: 1 },
        { title: 'Planifier un moment pour moi', day: 3, time: '18:00' },
        { title: 'Faire le point dimanche soir', day: 6, time: '18:00' },
      ],
    },
    {
      id: 'matin',
      label: 'Routine du matin',
      emoji: '🌅',
      tone: 'amber',
      category: 'quotidien',
      hint: 'Une routine douce pour bien commencer la journée.',
      tasks: [
        { title: "Boire un verre d'eau au réveil", day: 0, time: '07:00' },
        { title: "Faire 5 minutes d'étirements", day: 0, time: '07:05' },
        { title: 'Préparer et prendre le petit-déjeuner', day: 0, time: '07:15' },
        { title: "Se laver et s'habiller", day: 0, time: '07:40' },
        { title: 'Relire ses priorités du jour', day: 0, time: '08:00' },
        { title: 'Préparer ses affaires pour la journée', day: 0, time: '08:10' },
      ],
    },
    {
      id: 'soir',
      label: 'Routine du soir',
      emoji: '🌙',
      tone: 'violet',
      category: 'quotidien',
      hint: 'Décompresser et bien préparer demain.',
      tasks: [
        { title: 'Ranger 10 minutes autour de soi', day: 0, time: '20:30' },
        { title: 'Préparer ses affaires pour demain', day: 0, time: '20:45' },
        { title: 'Noter 3 choses positives de la journée', day: 0, time: '21:00' },
        { title: 'Couper les écrans 30 minutes avant de dormir', day: 0, time: '22:00' },
        { title: 'Se coucher à une heure régulière', day: 0, time: '22:30' },
      ],
    },
    {
      id: 'procrastination',
      label: 'Vaincre la procrastination',
      emoji: '🎯',
      tone: 'orange',
      category: 'quotidien',
      hint: 'Découpe une tâche qui te bloque et lance-toi.',
      tasks: [
        { title: 'Choisir une seule tâche importante', day: 0 },
        { title: 'La découper en 3 petites étapes', day: 0 },
        { title: 'Faire 10 minutes pour commencer', day: 0 },
        { title: 'Couper les distractions (téléphone, onglets)', day: 0 },
        { title: 'Prévoir une petite récompense après', day: 0 },
        { title: 'Refaire le point demain', day: 1, time: '09:00' },
      ],
    },
    {
      id: 'revisions',
      label: "Révisions d'un contrôle",
      emoji: '📚',
      tone: 'sky',
      category: 'etudes',
      hint: 'Un planning simple pour réviser sans stress.',
      tasks: [
        { title: 'Lister tout ce qui tombe au contrôle', day: 0 },
        { title: 'Découper le programme en petites séances', day: 0 },
        { title: 'Réviser la première partie', day: 1 },
        { title: 'Faire des fiches ou un résumé', day: 2 },
        { title: "S'entraîner sur des exercices ou un quiz", day: 3 },
        { title: 'Réviser la seconde partie', day: 4 },
        { title: 'Relire les fiches la veille', day: 5 },
        { title: "Dormir tôt avant l'épreuve", day: 5, time: '22:00' },
      ],
    },
    {
      id: 'rentree',
      label: 'Organiser sa rentrée',
      emoji: '🎒',
      tone: 'violet',
      category: 'etudes',
      hint: 'Prépare les cours, les affaires et une routine de travail.',
      tasks: [
        { title: 'Noter les dates et horaires importants', day: 0 },
        { title: 'Trier les cours et les polycopiés', day: 0 },
        { title: 'Préparer trousse, cahiers et sac', day: 1 },
        { title: 'Installer une routine de travail', day: 1 },
        { title: 'Bloquer des créneaux de révision dans la semaine', day: 2 },
        { title: 'Vérifier les inscriptions et les documents', day: 3 },
      ],
    },
    {
      id: 'menage',
      label: 'Ménage de la maison',
      emoji: '🧹',
      tone: 'teal',
      category: 'maison',
      hint: 'Un grand ménage réparti sur la semaine.',
      tasks: [
        { title: 'Aérer toutes les pièces', day: 0 },
        { title: "Faire la vaisselle et vider l'évier", day: 0 },
        { title: 'Ranger le salon', day: 0 },
        { title: 'Nettoyer la salle de bain', day: 1 },
        { title: "Passer l'aspirateur", day: 1 },
        { title: 'Lancer une machine de linge', day: 1 },
        { title: 'Sortir les poubelles', day: 2, time: '18:00' },
        { title: 'Nettoyer la cuisine à fond', day: 5 },
      ],
    },
    {
      id: 'courses',
      label: 'Courses de la semaine',
      emoji: '🛒',
      tone: 'amber',
      category: 'maison',
      hint: 'Prépare, achète et range sans rien oublier.',
      tasks: [
        { title: "Vérifier ce qu'il manque dans les placards et le frigo", day: 0 },
        { title: 'Écrire la liste de courses', day: 0 },
        { title: 'Fixer un budget pour les courses', day: 0 },
        { title: 'Aller faire les courses', day: 1, time: '10:00' },
        { title: 'Ranger les courses', day: 1 },
        { title: 'Préparer les repas de la semaine', day: 2 },
      ],
    },
    {
      id: 'menus',
      label: 'Menus de la semaine',
      emoji: '🍽️',
      tone: 'orange',
      category: 'maison',
      hint: 'Des idées de repas pour tous les jours.',
      tasks: [
        { title: 'Choisir les repas de la semaine', day: 0 },
        { title: 'Vérifier les ingrédients manquants', day: 0 },
        { title: 'Prévoir les déjeuners à emporter', day: 0 },
        { title: 'Cuisiner en avance pour deux jours', day: 1 },
        { title: 'Congeler les portions en trop', day: 1 },
        { title: 'Noter les plats à refaire', day: 6 },
      ],
    },
    {
      id: 'demenagement',
      label: 'Déménagement',
      emoji: '📦',
      tone: 'amber',
      category: 'maison',
      hint: 'Tout organiser du tri des cartons au jour J.',
      tasks: [
        { title: "Trier ce qu'on garde, donne ou jette", day: 0 },
        { title: "Réserver un véhicule ou demander de l'aide", day: 1 },
        { title: "Commander cartons et matériel d'emballage", day: 2 },
        { title: 'Prévenir banque, énergie, internet et assurance', day: 3 },
        { title: 'Emballer les affaires peu utilisées', day: 5 },
        { title: "Faire les changements d'adresse", day: 6 },
        { title: 'Préparer le carton de première nécessité', day: 8 },
        { title: 'Organiser le jour du déménagement', day: 10 },
      ],
    },
    {
      id: 'logement',
      label: 'Chercher un logement',
      emoji: '🔑',
      tone: 'sky',
      category: 'maison',
      hint: 'Trouve un appartement sans perdre le fil.',
      tasks: [
        { title: 'Fixer son budget et ses critères', day: 0 },
        { title: 'Préparer son dossier de location', day: 0 },
        { title: "Créer une alerte sur les sites d'annonces", day: 1 },
        { title: 'Contacter 5 annonces intéressantes', day: 1 },
        { title: 'Planifier les visites', day: 3 },
        { title: 'Préparer ses questions pour les visites', day: 3 },
        { title: 'Relancer les dossiers envoyés', day: 5 },
        { title: 'Comparer les options et choisir', day: 7 },
      ],
    },
    {
      id: 'budget',
      label: 'Budget du mois',
      emoji: '💶',
      tone: 'teal',
      category: 'admin',
      hint: 'Suis tes dépenses et mets un peu de côté.',
      tasks: [
        { title: 'Lister ses revenus du mois', day: 0 },
        { title: 'Rassembler les factures fixes (loyer, énergie, abonnements)', day: 0 },
        { title: 'Noter les dépenses de la semaine passée', day: 0 },
        { title: 'Définir une limite par catégorie', day: 1 },
        { title: 'Annuler un abonnement inutile', day: 2 },
        { title: 'Mettre une petite somme de côté', day: 3 },
        { title: 'Vérifier son compte en fin de mois', day: 25 },
      ],
    },
    {
      id: 'papiers',
      label: 'Papiers et démarches',
      emoji: '📋',
      tone: 'violet',
      category: 'admin',
      hint: "Fais le point sur les papiers et l'administratif.",
      tasks: [
        { title: 'Lister les démarches en cours', day: 0 },
        { title: "Vérifier les dates d'expiration des papiers", day: 0 },
        { title: 'Rassembler les justificatifs nécessaires', day: 1 },
        { title: 'Prendre un rendez-vous en ligne', day: 2 },
        { title: 'Envoyer le dossier ou faire la démarche', day: 3 },
        { title: 'Faire une copie de sauvegarde des documents', day: 4 },
        { title: 'Relancer si pas de réponse sous 10 jours', day: 10 },
      ],
    },
    {
      id: 'entretien',
      label: 'Préparer un entretien',
      emoji: '🤝',
      tone: 'teal',
      category: 'travail',
      hint: 'Arrive préparé et confiant à un entretien ou un stage.',
      tasks: [
        { title: "Relire l'offre et se renseigner sur l'entreprise", day: 0 },
        { title: 'Préparer une présentation courte de soi', day: 0 },
        { title: 'Lister 3 expériences avec des exemples concrets', day: 1 },
        { title: 'Préparer ses réponses aux questions classiques', day: 1 },
        { title: 'Prévoir sa tenue et son trajet', day: 2 },
        { title: 'Préparer 3 questions à poser', day: 2 },
        { title: 'Relire ses notes la veille', day: 3 },
        { title: 'Envoyer un message de remerciement après', day: 4 },
      ],
    },
    {
      id: 'emploi',
      label: 'Recherche de job ou de stage',
      emoji: '💼',
      tone: 'amber',
      category: 'travail',
      hint: 'Organise ta recherche et envoie tes candidatures.',
      tasks: [
        { title: 'Mettre son CV à jour', day: 0 },
        { title: 'Préparer une lettre de motivation de base', day: 0 },
        { title: 'Repérer 5 offres qui correspondent', day: 1 },
        { title: 'Envoyer 3 candidatures', day: 2 },
        { title: 'Relancer les entreprises sans réponse', day: 6 },
        { title: 'Préparer ses entretiens', day: 7 },
      ],
    },
    {
      id: 'sport',
      label: 'Se remettre au sport',
      emoji: '🏃',
      tone: 'teal',
      category: 'sante',
      hint: 'Reprends doucement et tiens sur la durée.',
      tasks: [
        { title: 'Choisir une activité qui plaît', day: 0 },
        { title: 'Prévoir 2 séances dans la semaine', day: 0 },
        { title: 'Préparer tenue et chaussures', day: 1 },
        { title: 'Faire une première séance tranquille', day: 1, time: '18:00' },
        { title: 'Noter ses impressions', day: 1 },
        { title: 'Augmenter un peu la durée', day: 4 },
        { title: 'Faire le bilan de la semaine', day: 6 },
      ],
    },
    {
      id: 'sommeil',
      label: 'Mieux dormir',
      emoji: '😴',
      tone: 'violet',
      category: 'sante',
      hint: 'De bonnes habitudes pour des nuits plus reposantes.',
      tasks: [
        { title: 'Fixer une heure de coucher et de lever régulière', day: 0 },
        { title: 'Éviter la caféine après 14 h', day: 0 },
        { title: 'Couper les écrans 30 minutes avant le coucher', day: 0 },
        { title: 'Aérer et rafraîchir la chambre', day: 1 },
        { title: "Marcher ou s'étirer dans la journée", day: 1 },
        { title: 'Noter son sommeil pendant 3 jours', day: 2 },
        { title: "Faire le point sur ce qui aide le mieux", day: 4 },
      ],
    },
    {
      id: 'voyage',
      label: 'Organiser un week-end',
      emoji: '✈️',
      tone: 'sky',
      category: 'evenements',
      hint: 'Prépare un voyage ou une escapade sans stress.',
      tasks: [
        { title: 'Choisir les dates et le budget', day: 0 },
        { title: "Comparer les transports et l'hébergement", day: 1 },
        { title: 'Réserver le transport et le logement', day: 2 },
        { title: 'Vérifier les papiers et les réservations', day: 3 },
        { title: 'Préparer un programme léger', day: 4 },
        { title: 'Faire sa valise et vérifier la météo', day: 5 },
        { title: 'Préparer ses affaires la veille', day: 6 },
      ],
    },
    {
      id: 'fete',
      label: 'Préparer une fête',
      emoji: '🎉',
      tone: 'pink',
      category: 'evenements',
      hint: 'Anniversaire ou soirée : tout prévoir au bon moment.',
      tasks: [
        { title: "Fixer la date, le lieu et le nombre d'invités", day: 0 },
        { title: 'Écrire la liste des invités et envoyer les invitations', day: 1 },
        { title: 'Prévoir le menu et les boissons', day: 2 },
        { title: 'Faire la liste des courses', day: 3 },
        { title: 'Prévoir la musique et les jeux', day: 4 },
        { title: 'Faire le ménage et préparer le lieu', day: 5 },
        { title: 'Faire les courses et cuisiner', day: 5 },
        { title: 'Ranger après la fête', day: 7 },
      ],
    },
    {
      id: 'projet',
      label: 'Me lancer dans un projet perso',
      emoji: '🚀',
      tone: 'orange',
      category: 'travail',
      hint: 'Transforme une idée en premières étapes concrètes.',
      tasks: [
        { title: "Écrire l'objectif en une phrase", day: 0 },
        { title: 'Lister les 3 premières étapes', day: 0 },
        { title: 'Bloquer 2 créneaux dans la semaine', day: 1 },
        { title: 'Faire la première étape', day: 2 },
        { title: 'Faire le point et ajuster', day: 7 },
      ],
    },
  ];

  // --- Dates ------------------------------------------------------------------------------------

  const pad2 = (n) => String(n).padStart(2, '0');

  const dayKey = (date = new Date()) => {
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return '';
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
    const utcA = Date.UTC(a[0], a[1] - 1, a[2]);
    const utcB = Date.UTC(b[0], b[1] - 1, b[2]);
    return Math.round((utcA - utcB) / 86400000);
  };

  const timeValid = (value) =>
    typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

  // --- Identifiants et nettoyage -----------------------------------------------------------------

  let idSerial = 0;
  const newId = (prefix = 'id') => {
    const p = String(prefix || 'id').replace(/[^a-zA-Z0-9_-]/g, '') || 'id';
    const stamp = Date.now().toString(36);
    const serial = (++idSerial).toString(36);
    const rand = Math.random().toString(36).slice(2, 6) || '0';
    return `${p}-${stamp}-${serial}-${rand}`;
  };

  const cleanTitle = (value, max) => {
    if (typeof value !== 'string') return '';
    const flat = value.replace(/\s+/g, ' ').trim();
    if (flat.length <= max) return flat;
    return flat.slice(0, max).trim();
  };

  const cleanEmoji = (value, fallback = '📝') => {
    if (typeof value !== 'string') return fallback;
    const chars = Array.from(value.trim());
    if (!chars.length) return fallback;
    return chars.slice(0, 4).join('');
  };

  const cleanTone = (value) => (TONES.includes(value) ? value : 'teal');

  const cleanDay = (value, today) => (isDayKey(today) ? today : dayKey());

  // --- Modèles ------------------------------------------------------------------------------------

  const templateById = (id) => TEMPLATES.find((tpl) => tpl.id === id) || null;

  const templatesIn = (categoryId) => {
    const known = CATEGORIES.some((c) => c.id === categoryId && c.id !== 'all');
    if (!categoryId || categoryId === 'all' || !known) return TEMPLATES.slice();
    return TEMPLATES.filter((tpl) => tpl.category === categoryId);
  };

  // --- Tâches et plans ----------------------------------------------------------------------------

  const sortTasks = (tasks) => {
    const list = Array.isArray(tasks) ? tasks.slice() : [];
    return list
      .map((task, index) => ({ task, index }))
      .sort((a, b) => {
        const da = a.task?.date || '';
        const db = b.task?.date || '';
        if (da !== db) {
          if (!da) return 1;
          if (!db) return -1;
          return da < db ? -1 : 1;
        }
        const ta = a.task?.time || '';
        const tb = b.task?.time || '';
        if (ta !== tb) {
          if (!ta) return 1;
          if (!tb) return -1;
          return ta < tb ? -1 : 1;
        }
        return a.index - b.index;
      })
      .map((entry) => entry.task);
  };

  const taskState = (task, today) => {
    if (task && task.done) return 'done';
    const base = isDayKey(today) ? today : dayKey();
    if (!task || !isDayKey(task.date)) return 'someday';
    const diff = diffDays(task.date, base);
    if (diff === null) return 'someday';
    if (diff < 0) return 'overdue';
    if (diff === 0) return 'today';
    if (diff === 1) return 'tomorrow';
    return 'upcoming';
  };

  const groupTasks = (plan, today) => {
    const groups = { overdue: [], today: [], tomorrow: [], upcoming: [], someday: [], done: [] };
    const tasks = Array.isArray(plan?.tasks) ? plan.tasks : [];
    for (const task of tasks) {
      if (!task || typeof task !== 'object') continue;
      const state = taskState(task, today);
      if (groups[state]) groups[state].push(task);
      else groups.someday.push(task);
    }
    for (const key of Object.keys(groups)) groups[key] = sortTasks(groups[key]);
    return groups;
  };

  const planStats = (plan, today) => {
    const tasks = (Array.isArray(plan?.tasks) ? plan.tasks : []).filter(
      (t) => t && typeof t === 'object',
    );
    let done = 0;
    let overdue = 0;
    let dueToday = 0;
    const pending = [];
    for (const task of tasks) {
      if (task.done) {
        done++;
        continue;
      }
      pending.push(task);
      const state = taskState(task, today);
      if (state === 'overdue') overdue++;
      else if (state === 'today') dueToday++;
    }
    const total = tasks.length;
    return {
      total,
      done,
      left: total - done,
      overdue,
      today: dueToday,
      percent: total ? Math.round((done / total) * 100) : 0,
      next: sortTasks(pending)[0] || null,
    };
  };

  const cleanTaskInput = (input, today, makeId = newId) => {
    if (!input || typeof input !== 'object') return null;
    const title = cleanTitle(input.title, MAX_TASK_TITLE);
    if (!title) return null;
    const nextId = typeof makeId === 'function' ? makeId : newId;
    return {
      id: String(nextId('t')),
      title,
      date: isDayKey(input.date) ? input.date : '',
      time: timeValid(input.time) ? input.time : '',
      done: false,
      doneAt: '',
    };
  };

  const updateTask = (task, patch) => {
    const base = task && typeof task === 'object' ? task : {};
    const out = {
      id: typeof base.id === 'string' ? base.id : '',
      title: cleanTitle(base.title, MAX_TASK_TITLE),
      date: isDayKey(base.date) ? base.date : '',
      time: timeValid(base.time) ? base.time : '',
      done: Boolean(base.done),
      doneAt: isDayKey(base.doneAt) ? base.doneAt : '',
    };
    if (patch && typeof patch === 'object') {
      if (Object.prototype.hasOwnProperty.call(patch, 'title')) {
        const title = cleanTitle(patch.title, MAX_TASK_TITLE);
        if (title) out.title = title;
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'date')) {
        out.date = isDayKey(patch.date) ? patch.date : '';
      }
      if (Object.prototype.hasOwnProperty.call(patch, 'time')) {
        out.time = timeValid(patch.time) ? patch.time : '';
      }
    }
    return out;
  };

  const createPlanFromTemplate = (templateId, today, makeId = newId) => {
    const tpl = templateById(templateId);
    if (!tpl) return null;
    const base = cleanDay(today, today);
    const nextId = typeof makeId === 'function' ? makeId : newId;
    return {
      id: String(nextId('pl')),
      title: tpl.label,
      emoji: tpl.emoji,
      tone: tpl.tone,
      templateId: tpl.id,
      createdAt: base,
      tasks: tpl.tasks.map((t) => ({
        id: String(nextId('t')),
        title: cleanTitle(t.title, MAX_TASK_TITLE),
        date: addDays(base, Number.isFinite(Number(t.day)) ? Number(t.day) : 0),
        time: timeValid(t.time) ? t.time : '',
        done: false,
        doneAt: '',
      })),
    };
  };

  const createEmptyPlan = (title, today, makeId = newId, emoji = '📝', tone = 'teal') => {
    const base = cleanDay(today, today);
    const nextId = typeof makeId === 'function' ? makeId : newId;
    return {
      id: String(nextId('pl')),
      title: cleanTitle(title, MAX_TITLE) || 'Nouveau plan',
      emoji: cleanEmoji(emoji, '📝'),
      tone: cleanTone(tone),
      templateId: '',
      createdAt: base,
      tasks: [],
    };
  };

  const normalizePlan = (raw, today) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!id) return null;
    const base = cleanDay(today, today);
    const rawTasks = Array.isArray(raw.tasks) ? raw.tasks.slice(0, MAX_TASKS) : [];
    const usedTaskIds = new Set();
    const tasks = [];
    for (let i = 0; i < rawTasks.length; i++) {
      const item = rawTasks[i];
      if (!item || typeof item !== 'object') continue;
      const title = cleanTitle(item.title, MAX_TASK_TITLE);
      if (!title) continue;
      let taskId = typeof item.id === 'string' ? item.id.trim() : '';
      if (!taskId) taskId = `t-${i}`;
      if (usedTaskIds.has(taskId)) {
        let n = 2;
        while (usedTaskIds.has(`${taskId}-${n}`)) n++;
        taskId = `${taskId}-${n}`;
      }
      usedTaskIds.add(taskId);
      tasks.push({
        id: taskId,
        title,
        date: isDayKey(item.date) ? item.date : '',
        time: timeValid(item.time) ? item.time : '',
        done: Boolean(item.done),
        doneAt: isDayKey(item.doneAt) ? item.doneAt : '',
      });
    }
    return {
      id,
      title: cleanTitle(raw.title, MAX_TITLE) || 'Plan',
      emoji: cleanEmoji(raw.emoji, '📝'),
      tone: cleanTone(raw.tone),
      templateId: typeof raw.templateId === 'string' ? raw.templateId.trim().slice(0, 40) : '',
      createdAt: isDayKey(raw.createdAt) ? raw.createdAt : base,
      tasks,
    };
  };

  const normalizePlans = (raw, today) => {
    if (!Array.isArray(raw)) return [];
    const plans = [];
    const usedIds = new Set();
    for (const item of raw) {
      if (plans.length >= MAX_PLANS) break;
      const plan = normalizePlan(item, today);
      if (!plan || usedIds.has(plan.id)) continue;
      usedIds.add(plan.id);
      plans.push(plan);
    }
    return plans;
  };

  window.fsPlanCore = {
    MAX_PLANS,
    MAX_TASKS,
    MAX_TITLE,
    MAX_TASK_TITLE,
    TONES,
    EMOJIS,
    CATEGORIES,
    TEMPLATES,
    templateById,
    templatesIn,
    dayKey,
    isDayKey,
    parseDay,
    addDays,
    diffDays,
    timeValid,
    newId,
    taskState,
    sortTasks,
    groupTasks,
    planStats,
    cleanTaskInput,
    updateTask,
    createPlanFromTemplate,
    createEmptyPlan,
    normalizePlan,
    normalizePlans,
  };
})();
