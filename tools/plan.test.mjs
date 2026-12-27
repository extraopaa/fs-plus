// Contrôle la logique pure de l'onglet Planifier, sans l'application :
//   node --test tools/plan.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../loader/src/work/plan-core.js', import.meta.url), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const P = sandbox.window.fsPlanCore;
const plain = (value) => JSON.parse(JSON.stringify(value));
const eq = (actual, expected, msg = '') => assert.deepEqual(plain(actual), expected, msg);
const seq = (prefix) => {
  let n = 0;
  return (p) => `${p || prefix}-${++n}`;
};

test('constantes, catégories et 20 modèles complets et cohérents', () => {
  assert.equal(P.MAX_PLANS, 40);
  assert.equal(P.MAX_TASKS, 150);
  assert.equal(P.MAX_TITLE, 90);
  assert.equal(P.MAX_TASK_TITLE, 160);
  eq(P.TONES, ['teal', 'violet', 'amber', 'sky', 'orange', 'pink']);
  assert.equal(P.EMOJIS.length, 20);
  assert.ok(P.EMOJIS.every((e) => typeof e === 'string' && e.length > 0));
  eq(
    P.CATEGORIES.map((c) => c.id),
    ['all', 'quotidien', 'etudes', 'maison', 'sante', 'admin', 'travail', 'evenements'],
  );
  for (const c of P.CATEGORIES) assert.ok(c.label && c.en, c.id);

  assert.equal(P.TEMPLATES.length, 20);
  const ids = P.TEMPLATES.map((t) => t.id);
  assert.equal(new Set(ids).size, 20);
  const categoryIds = P.CATEGORIES.filter((c) => c.id !== 'all').map((c) => c.id);
  for (const tpl of P.TEMPLATES) {
    assert.ok(tpl.label && tpl.label.length <= P.MAX_TITLE, tpl.id);
    assert.ok(typeof tpl.hint === 'string' && tpl.hint.length > 5, tpl.id);
    assert.ok(P.EMOJIS.includes(tpl.emoji) || typeof tpl.emoji === 'string', tpl.id);
    assert.ok(P.TONES.includes(tpl.tone), `${tpl.id} tone`);
    assert.ok(categoryIds.includes(tpl.category), `${tpl.id} category`);
    assert.ok(Array.isArray(tpl.tasks) && tpl.tasks.length >= 5, tpl.id);
    for (const task of tpl.tasks) {
      assert.ok(typeof task.title === 'string' && task.title.trim().length > 0, tpl.id);
      assert.ok(task.title.length <= P.MAX_TASK_TITLE, tpl.id);
      assert.ok(Number.isInteger(task.day) && task.day >= 0, `${tpl.id} day`);
      if (task.time !== undefined) assert.ok(P.timeValid(task.time), `${tpl.id} time`);
    }
  }
  // Quelques contenus clés pour éviter une dérive silencieuse des modèles.
  const byId = Object.fromEntries(P.TEMPLATES.map((t) => [t.id, t]));
  assert.equal(byId.matin.tasks[0].time, '07:00');
  assert.equal(byId.courses.tasks[3].time, '10:00');
  assert.equal(byId.courses.tasks[3].day, 1);
  assert.equal(byId.budget.tasks.at(-1).day, 25);
  assert.equal(byId.fete.tasks.length, 8);
  assert.equal(byId.projet.tasks.length, 5);
  assert.equal(byId.revisions.category, 'etudes');
  eq(
    ids,
    [
      'semaine', 'matin', 'soir', 'procrastination', 'revisions', 'rentree', 'menage',
      'courses', 'menus', 'demenagement', 'logement', 'budget', 'papiers', 'entretien',
      'emploi', 'sport', 'sommeil', 'voyage', 'fete', 'projet',
    ],
  );
});

test('templateById et templatesIn : filtres par catégorie et copie sûre', () => {
  assert.equal(P.templateById('menage').label, 'Ménage de la maison');
  assert.equal(P.templateById('inconnu'), null);
  assert.equal(P.templateById(''), null);

  const count = (id) => P.templatesIn(id).length;
  assert.equal(count('all'), 20);
  assert.equal(count(''), 20);
  assert.equal(count(undefined), 20);
  assert.equal(count('inconnue'), 20);
  assert.equal(count('quotidien'), 4);
  assert.equal(count('etudes'), 2);
  assert.equal(count('maison'), 5);
  assert.equal(count('sante'), 2);
  assert.equal(count('admin'), 2);
  assert.equal(count('travail'), 3);
  assert.equal(count('evenements'), 2);
  const daily = P.templatesIn('quotidien');
  eq(daily.map((t) => t.id), ['semaine', 'matin', 'soir', 'procrastination']);
  daily.pop();
  assert.equal(P.TEMPLATES.length, 20);
  assert.equal(P.templateById('semaine').tasks.length, 7);
});

test('dayKey, parseDay et isDayKey : dates locales strictes', () => {
  assert.equal(P.dayKey(new Date(2026, 0, 5, 23, 30)), '2026-01-05');
  assert.equal(P.dayKey(new Date(2026, 11, 27, 0, 1)), '2026-12-27');
  assert.equal(P.dayKey('date invalide'), '');
  assert.equal(typeof P.dayKey(), 'string');
  assert.ok(P.isDayKey(P.dayKey()));

  assert.ok(P.isDayKey('2026-12-27'));
  assert.ok(P.isDayKey('2024-02-29')); // année bissextile
  assert.ok(!P.isDayKey('2023-02-29'));
  assert.ok(!P.isDayKey('2026-13-01'));
  assert.ok(!P.isDayKey('2026-00-10'));
  assert.ok(!P.isDayKey('2026-04-31'));
  assert.ok(!P.isDayKey('2026-1-5'));
  assert.ok(!P.isDayKey('2026-12-27 '));
  assert.ok(!P.isDayKey('0001-01-01'));
  assert.ok(!P.isDayKey(20261227));
  assert.ok(!P.isDayKey(null));
  assert.ok(!P.isDayKey(''));

  const parsed = P.parseDay('2026-12-27');
  assert.equal(parsed.getFullYear(), 2026);
  assert.equal(parsed.getMonth(), 11);
  assert.equal(parsed.getDate(), 27);
  assert.equal(parsed.getHours(), 12);
  assert.equal(P.parseDay('2023-02-29'), null);
  assert.equal(P.parseDay('nope'), null);
});

test('addDays et diffDays : mois, année, changement d’heure et bornes', () => {
  assert.equal(P.addDays('2026-12-27', 1), '2026-12-28');
  assert.equal(P.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(P.addDays('2026-01-01', -1), '2025-12-31');
  assert.equal(P.addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(P.addDays('2025-02-28', 1), '2025-03-01');
  assert.equal(P.addDays('2026-03-28', 2), '2026-03-30'); // passage à l'heure d'été
  assert.equal(P.addDays('2026-10-24', 2), '2026-10-26'); // passage à l'heure d'hiver
  assert.equal(P.addDays('2026-12-27', 0), '2026-12-27');
  assert.equal(P.addDays('2026-12-27', 25), '2027-01-21');
  assert.equal(P.addDays('2026-12-27', 2.9), '2026-12-29');
  assert.equal(P.addDays('2026-02-30', 1), '');
  assert.equal(P.addDays('', 1), '');
  assert.equal(P.addDays('2026-12-27', 'foo'), '2026-12-27');

  assert.equal(P.diffDays('2026-12-27', '2026-12-27'), 0);
  assert.equal(P.diffDays('2026-12-28', '2026-12-27'), 1);
  assert.equal(P.diffDays('2026-12-26', '2026-12-27'), -1);
  assert.equal(P.diffDays('2027-01-01', '2026-12-27'), 5);
  assert.equal(P.diffDays('2024-03-01', '2024-02-28'), 2);
  assert.equal(P.diffDays('2023-03-01', '2023-02-28'), 1);
  assert.equal(P.diffDays('2026-12-27', 'bad'), null);
  assert.equal(P.diffDays('', ''), null);
});

test('timeValid : heures et minutes sur deux chiffres', () => {
  for (const ok of ['00:00', '07:05', '12:30', '23:59']) assert.ok(P.timeValid(ok), ok);
  for (const bad of ['24:00', '7:05', '12:60', '12:5', '1230', '12h30', ' 08:00', '', null, undefined, 800])
    assert.ok(!P.timeValid(bad), String(bad));
});

test('taskState : chaque état de tâche', () => {
  const today = '2026-12-27';
  assert.equal(P.taskState({ done: true, date: '2026-12-20' }, today), 'done');
  assert.equal(P.taskState({ done: true, date: '2026-12-27' }, today), 'done');
  assert.equal(P.taskState({ done: false, date: '' }, today), 'someday');
  assert.equal(P.taskState({ done: false, date: 'pas-une-date' }, today), 'someday');
  assert.equal(P.taskState({ done: false, date: '2026-12-26' }, today), 'overdue');
  assert.equal(P.taskState({ done: false, date: '2026-12-27' }, today), 'today');
  assert.equal(P.taskState({ done: false, date: '2026-12-28' }, today), 'tomorrow');
  assert.equal(P.taskState({ done: false, date: '2026-12-29' }, today), 'upcoming');
  assert.equal(P.taskState({ done: 0, date: '2027-01-10' }, today), 'upcoming');
});

test('sortTasks : date, heure, sans date en dernier, tri stable sans mutation', () => {
  const tasks = [
    { id: 'a', date: '', time: '09:00' },
    { id: 'b', date: '2026-12-28', time: '' },
    { id: 'c', date: '2026-12-27', time: '10:00' },
    { id: 'd', date: '2026-12-27', time: '08:00' },
    { id: 'e', date: '2026-12-27', time: '08:00' },
    { id: 'f', date: '2026-12-27', time: '' },
    { id: 'g', date: '2026-12-26', time: '23:00' },
    { id: 'h', date: '', time: '' },
  ];
  const before = plain(tasks);
  const sorted = P.sortTasks(tasks);
  eq(sorted.map((t) => t.id), ['g', 'd', 'e', 'c', 'f', 'b', 'a', 'h']);
  eq(tasks, before);
  eq(P.sortTasks(null), []);
  eq(P.sortTasks([]), []);
});

test('groupTasks : répartition par section, tâches terminées à part', () => {
  const plan = {
    tasks: [
      { id: '1', date: '2026-12-26', time: '09:00', done: false }, // retard
      { id: '2', date: '2026-12-27', time: '18:00', done: false }, // aujourd'hui
      { id: '3', date: '2026-12-27', time: '08:00', done: false },
      { id: '4', date: '2026-12-28', time: '', done: false }, // demain
      { id: '5', date: '2027-01-05', time: '', done: false }, // à venir
      { id: '6', date: '', time: '', done: false }, // sans date
      { id: '7', date: '2026-12-20', time: '', done: true }, // terminée
      { id: '8', date: '2026-12-27', time: '07:00', done: true },
      null,
    ],
  };
  const g = P.groupTasks(plan, '2026-12-27');
  eq(Object.keys(g), ['overdue', 'today', 'tomorrow', 'upcoming', 'someday', 'done']);
  eq(g.overdue.map((t) => t.id), ['1']);
  eq(g.today.map((t) => t.id), ['3', '2']);
  eq(g.tomorrow.map((t) => t.id), ['4']);
  eq(g.upcoming.map((t) => t.id), ['5']);
  eq(g.someday.map((t) => t.id), ['6']);
  eq(g.done.map((t) => t.id), ['7', '8']);
  const empty = P.groupTasks(null, '2026-12-27');
  eq(empty, { overdue: [], today: [], tomorrow: [], upcoming: [], someday: [], done: [] });
  // Les tableaux renvoyés sont de nouvelles listes.
  assert.notEqual(g.overdue, plan.tasks);
});

test('planStats : totaux, pourcentage, retards et prochaine tâche', () => {
  const empty = P.planStats({ tasks: [] }, '2026-12-27');
  eq(empty, { total: 0, done: 0, left: 0, overdue: 0, today: 0, percent: 0, next: null });

  const plan = {
    tasks: [
      { id: 'done', date: '2026-12-20', done: true },
      { id: 'late', date: '2026-12-25', time: '10:00', done: false },
      { id: 'today', date: '2026-12-27', time: '09:00', done: false },
      { id: 'later', date: '2028-01-01', time: '', done: false },
      { id: 'some', date: '', time: '', done: false },
      { id: 'done2', date: '2026-12-27', done: true },
    ],
  };
  const stats = P.planStats(plan, '2026-12-27');
  assert.equal(stats.total, 6);
  assert.equal(stats.done, 2);
  assert.equal(stats.left, 4);
  assert.equal(stats.overdue, 1);
  assert.equal(stats.today, 1);
  assert.equal(stats.percent, 33);
  assert.equal(stats.next.id, 'late');

  const one = P.planStats({ tasks: [{ id: 'x', date: '', done: true }] }, '2026-12-27');
  assert.equal(one.percent, 100);
  assert.equal(one.next, null);
  eq(P.planStats(null, '2026-12-27'), {
    total: 0, done: 0, left: 0, overdue: 0, today: 0, percent: 0, next: null,
  });
});

test('newId : préfixe, unicité et caractères propres', () => {
  const ids = new Set();
  for (let i = 0; i < 200; i++) ids.add(P.newId('t'));
  assert.equal(ids.size, 200);
  assert.ok([...ids].every((id) => id.startsWith('t-')));
  const custom = P.newId('pl');
  assert.ok(custom.startsWith('pl-'));
  assert.ok(P.newId('a b/c').startsWith('abc-'));
  assert.ok(P.newId().startsWith('id-'));
});

test('cleanTaskInput : titre obligatoire, dates et heures nettoyées', () => {
  const date = '2026-12-27';
  const task = P.cleanTaskInput(
    { title: '  Appeler   le médecin  ', date: '2027-01-03', time: '09:30', done: true },
    date,
    seq(),
  );
  eq(task, {
    id: 't-1',
    title: 'Appeler le médecin',
    date: '2027-01-03',
    time: '09:30',
    done: false,
    doneAt: '',
  });
  const cleaned = P.cleanTaskInput(
    { title: 'x'.repeat(300), date: '2026-02-30', time: '25:00' },
    date,
    seq(),
  );
  assert.equal(cleaned.title.length, P.MAX_TASK_TITLE);
  assert.equal(cleaned.date, '');
  assert.equal(cleaned.time, '');
  const noDate = P.cleanTaskInput({ title: 'Sans date' }, date, seq());
  assert.equal(noDate.date, '');
  assert.equal(P.cleanTaskInput({ title: '   ' }, date), null);
  assert.equal(P.cleanTaskInput({ title: 'ok', done: false }, date, null).id.startsWith('t-'), true);
  assert.equal(P.cleanTaskInput(null, date), null);
  const raw = { title: 'Test', date: '2026-12-27', time: '' };
  P.cleanTaskInput(raw, date, seq());
  eq(raw, { title: 'Test', date: '2026-12-27', time: '' });
});

test('updateTask : modifications partielles sans mutation', () => {
  const task = {
    id: 't1',
    title: 'Titre initial',
    date: '2026-12-27',
    time: '10:00',
    done: true,
    doneAt: '2026-12-27',
  };
  const before = plain(task);
  const renamed = P.updateTask(task, { title: '  Nouveau   titre ' });
  eq(renamed, { ...before, title: 'Nouveau titre' });
  assert.equal(renamed.done, true);
  assert.equal(renamed.doneAt, '2026-12-27');

  eq(P.updateTask(task, { title: '   ' }).title, 'Titre initial');
  eq(P.updateTask(task, { date: '2027-01-02' }).date, '2027-01-02');
  eq(P.updateTask(task, { date: '2027-02-30' }).date, '');
  eq(P.updateTask(task, { date: '' }).date, '');
  eq(P.updateTask(task, { time: '08:15' }).time, '08:15');
  eq(P.updateTask(task, { time: '99:99' }).time, '');
  eq(P.updateTask(task, {}), before);
  eq(P.updateTask(null, { title: 'Seule' }), {
    id: '', title: 'Seule', date: '', time: '', done: false, doneAt: '',
  });
  eq(task, before);
});

test('createPlanFromTemplate : dates relatives, heures, identifiants uniques', () => {
  const makeId = seq();
  const plan = P.createPlanFromTemplate('revisions', '2026-12-27', makeId);
  eq(plan, {
    id: 'pl-1',
    title: "Révisions d'un contrôle",
    emoji: '📚',
    tone: 'sky',
    templateId: 'revisions',
    createdAt: '2026-12-27',
    tasks: [
      { id: 't-2', title: 'Lister tout ce qui tombe au contrôle', date: '2026-12-27', time: '', done: false, doneAt: '' },
      { id: 't-3', title: 'Découper le programme en petites séances', date: '2026-12-27', time: '', done: false, doneAt: '' },
      { id: 't-4', title: 'Réviser la première partie', date: '2026-12-28', time: '', done: false, doneAt: '' },
      { id: 't-5', title: 'Faire des fiches ou un résumé', date: '2026-12-29', time: '', done: false, doneAt: '' },
      { id: 't-6', title: "S'entraîner sur des exercices ou un quiz", date: '2026-12-30', time: '', done: false, doneAt: '' },
      { id: 't-7', title: 'Réviser la seconde partie', date: '2026-12-31', time: '', done: false, doneAt: '' },
      { id: 't-8', title: 'Relire les fiches la veille', date: '2027-01-01', time: '', done: false, doneAt: '' },
      { id: 't-9', title: "Dormir tôt avant l'épreuve", date: '2027-01-01', time: '22:00', done: false, doneAt: '' },
    ],
  });
  const ids = plan.tasks.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);

  assert.equal(P.createPlanFromTemplate('inconnu', '2026-12-27'), null);
  assert.equal(P.createPlanFromTemplate('', '2026-12-27'), null);

  const fallback = P.createPlanFromTemplate('matin', 'date-invalide', seq());
  assert.equal(fallback.createdAt, P.dayKey());
  assert.equal(fallback.tasks[0].time, '07:00');
  assert.equal(fallback.tasks[0].date, P.dayKey());
  // Le modèle n'est pas modifié.
  assert.equal(P.templateById('revisions').tasks.length, 8);
  assert.equal(P.templateById('revisions').tasks[0].date, undefined);
});

test('createEmptyPlan : valeurs par défaut et bornes', () => {
  const plan = P.createEmptyPlan('  Mes courses  ', '2026-12-27', seq());
  eq(plan, {
    id: 'pl-1',
    title: 'Mes courses',
    emoji: '📝',
    tone: 'teal',
    templateId: '',
    createdAt: '2026-12-27',
    tasks: [],
  });
  const fallback = P.createEmptyPlan('   ', '2026-12-27', seq(), '', 'rose');
  assert.equal(fallback.title, 'Nouveau plan');
  assert.equal(fallback.emoji, '📝');
  assert.equal(fallback.tone, 'teal');
  const custom = P.createEmptyPlan('x'.repeat(200), 'invalide', seq(), '🚀', 'pink');
  assert.equal(custom.title.length, P.MAX_TITLE);
  assert.equal(custom.emoji, '🚀');
  assert.equal(custom.tone, 'pink');
  assert.equal(custom.createdAt, P.dayKey());
  const multi = P.createEmptyPlan('ok', '2026-12-27', seq(), '🗓️', 'violet');
  assert.equal(multi.emoji, '🗓️');
});

test('normalizePlan : nettoyage complet, identifiants uniques et bornes', () => {
  assert.equal(P.normalizePlan(null, '2026-12-27'), null);
  assert.equal(P.normalizePlan('texte', '2026-12-27'), null);
  assert.equal(P.normalizePlan([], '2026-12-27'), null);
  assert.equal(P.normalizePlan({ id: '  ' }, '2026-12-27'), null);

  const raw = {
    id: ' pl-1 ',
    title: '  ',
    emoji: '',
    tone: 'inconnu',
    templateId: 'x'.repeat(100),
    createdAt: '2026-02-30',
    tasks: [
      { id: 'a', title: '  Tâche   une ', date: '2026-12-27', time: '09:00', done: true, doneAt: '2026-12-27' },
      { id: 'a', title: 'Doublon', date: 'bad', time: '99:00', done: 0, doneAt: 'bad' },
      { title: 'Sans id', date: '', time: '', done: false },
      { title: '   ', date: '2026-12-27' },
      null,
      'texte',
      { title: 'x'.repeat(300), id: '' },
    ],
  };
  const snapshot = plain(raw);
  const plan = P.normalizePlan(raw, '2026-12-27');
  assert.equal(plan.id, 'pl-1');
  assert.equal(plan.title, 'Plan');
  assert.equal(plan.emoji, '📝');
  assert.equal(plan.tone, 'teal');
  assert.equal(plan.templateId.length, 40);
  assert.equal(plan.createdAt, '2026-12-27');
  eq(plan.tasks.map((t) => t.id), ['a', 'a-2', 't-2', 't-6']);
  eq(plan.tasks[0], {
    id: 'a', title: 'Tâche une', date: '2026-12-27', time: '09:00', done: true, doneAt: '2026-12-27',
  });
  eq(plan.tasks[1], {
    id: 'a-2', title: 'Doublon', date: '', time: '', done: false, doneAt: '',
  });
  eq(plan.tasks[2], {
    id: 't-2', title: 'Sans id', date: '', time: '', done: false, doneAt: '',
  });
  assert.equal(plan.tasks[3].title.length, P.MAX_TASK_TITLE);
  assert.equal(plan.tasks.length, 4);
  eq(raw, snapshot);

  const kept = P.normalizePlan({
    id: 'pl-2', title: 'Mon plan', emoji: '🚀', tone: 'pink', templateId: 'matin',
    createdAt: '2026-12-01', tasks: [],
  }, '2026-12-27');
  eq(kept, {
    id: 'pl-2', title: 'Mon plan', emoji: '🚀', tone: 'pink', templateId: 'matin',
    createdAt: '2026-12-01', tasks: [],
  });

  const many = P.normalizePlan(
    { id: 'pl-3', tasks: Array.from({ length: P.MAX_TASKS + 20 }, (_, i) => ({ title: `Tâche ${i}` })) },
    '2026-12-27',
  );
  assert.equal(many.tasks.length, P.MAX_TASKS);
  const unique = new Set(many.tasks.map((t) => t.id));
  assert.equal(unique.size, P.MAX_TASKS);
});

test('normalizePlans : liste bornée, doublons écartés, entrées invalides ignorées', () => {
  eq(P.normalizePlans(null, '2026-12-27'), []);
  eq(P.normalizePlans({ length: 1 }, '2026-12-27'), []);
  const list = P.normalizePlans(
    [
      { id: 'pl-1', title: 'Premier', tasks: [] },
      { id: 'pl-1', title: 'Doublon', tasks: [] },
      { id: '', title: 'Sans id', tasks: [] },
      null,
      { id: 'pl-2', title: 'Deuxième', tasks: [{ title: 'Tâche' }] },
    ],
    '2026-12-27',
  );
  eq(list.map((p) => p.id), ['pl-1', 'pl-2']);
  eq(list.map((p) => p.title), ['Premier', 'Deuxième']);
  assert.equal(list[0].createdAt, '2026-12-27');

  const full = P.normalizePlans(
    Array.from({ length: P.MAX_PLANS + 10 }, (_, i) => ({ id: `pl-${i}`, tasks: [] })),
    '2026-12-27',
  );
  assert.equal(full.length, P.MAX_PLANS);
  assert.equal(full[0].id, 'pl-0');
  assert.equal(full.at(-1).id, `pl-${P.MAX_PLANS - 1}`);
});
