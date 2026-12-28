// Contrôle la logique pure de l'onglet Planifier (tâches planifiées de l'IA), sans l'application :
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

// Date locale : mois 1..12 pour rester lisible.
const D = (y, mo, d, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s, 0);
const seq = (prefix) => {
  let n = 0;
  return (p) => `${p || prefix}-${++n}`;
};

test('constantes, catégories et 13 modèles de tâches IA cohérents', () => {
  assert.equal(P.MAX_TASKS, 50);
  assert.equal(P.MAX_NAME, 80);
  assert.equal(P.MAX_PROMPT, 4000);
  assert.equal(P.MAX_RUNS, 8);
  assert.equal(P.MAX_RUN_TEXT, 12000);
  eq(P.FREQUENCIES, ['once', 'daily', 'weekly', 'monthly']);

  assert.equal(P.WEEKDAYS.length, 7);
  eq(P.WEEKDAYS.map((w) => w.value), [1, 2, 3, 4, 5, 6, 0]);
  eq(P.WEEKDAYS.map((w) => w.label), ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche']);
  assert.equal(P.WEEKDAYS[0].short, 'Lun.');
  assert.equal(P.WEEKDAYS[6].en, 'Sunday');
  assert.equal(P.WEEKDAYS[6].enShort, 'Sun');
  for (const w of P.WEEKDAYS) {
    for (const key of ['label', 'short', 'en', 'enShort']) assert.ok(w[key], `${w.value} ${key}`);
  }

  eq(
    P.CATEGORIES.map((c) => c.id),
    ['all', 'veille', 'quotidien', 'etudes', 'travail', 'perso'],
  );
  for (const c of P.CATEGORIES) assert.ok(c.label && c.en, c.id);

  assert.equal(P.TEMPLATES.length, 13);
  eq(
    P.TEMPLATES.map((t) => t.id),
    [
      'veille-ia', 'veille-sujet', 'points-matin', 'plan-demain', 'motivation',
      'bilan-semaine', 'suivi-projet', 'idees-contenu', 'quiz-revision', 'point-budget',
      'revisions-espacees', 'suivi-notes', 'rappels-echeances',
    ],
  );
  const catIds = P.CATEGORIES.filter((c) => c.id !== 'all').map((c) => c.id);
  for (const tpl of P.TEMPLATES) {
    assert.ok(tpl.label && tpl.label.length <= P.MAX_NAME, tpl.id);
    assert.ok(typeof tpl.emoji === 'string' && tpl.emoji.length > 0, tpl.id);
    assert.ok(catIds.includes(tpl.category), `${tpl.id} category`);
    assert.ok(typeof tpl.hint === 'string' && tpl.hint.length > 5, `${tpl.id} hint`);
    assert.ok(P.FREQUENCIES.includes(tpl.frequency), `${tpl.id} frequency`);
    assert.ok(P.timeValid(tpl.time), `${tpl.id} time`);
    assert.ok(typeof tpl.prompt === 'string' && tpl.prompt.length > 40, `${tpl.id} prompt`);
    if (tpl.frequency === 'weekly') {
      const days = Array.isArray(tpl.weekdays) && tpl.weekdays.length ? tpl.weekdays : [tpl.weekday];
      assert.ok(days.length >= 1 && days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6), `${tpl.id} weekday`);
    }
    if (tpl.frequency === 'monthly') {
      assert.ok(Number.isInteger(tpl.day) && tpl.day >= 1 && tpl.day <= 31, `${tpl.id} day`);
    }
  }
  const byId = Object.fromEntries(P.TEMPLATES.map((t) => [t.id, t]));
  assert.equal(byId['veille-ia'].frequency, 'weekly');
  assert.equal(byId['veille-ia'].weekday, 1);
  assert.equal(byId['veille-ia'].time, '08:00');
  assert.match(byId['veille-ia'].prompt, /veille/i);
  assert.match(byId['veille-ia'].prompt, /5 informations/);
  assert.equal(byId['veille-sujet'].category, 'veille');
  assert.match(byId['veille-sujet'].prompt, /\[ton sujet\]/);
  assert.equal(byId['points-matin'].frequency, 'daily');
  assert.equal(byId['points-matin'].time, '07:30');
  assert.equal(byId['plan-demain'].time, '21:30');
  assert.equal(byId['motivation'].time, '08:00');
  assert.equal(byId['bilan-semaine'].weekday, 5);
  assert.match(byId['suivi-projet'].prompt, /\[nom du projet\]/);
  assert.match(byId['idees-contenu'].prompt, /\[ton thème\]/);
  assert.equal(byId['quiz-revision'].category, 'etudes');
  assert.equal(byId['point-budget'].category, 'perso');
  // Nouveaux modèles : révisions espacées (deux jours), suivi des notes, rappels d'échéances.
  assert.equal(byId['revisions-espacees'].category, 'etudes');
  assert.equal(byId['revisions-espacees'].frequency, 'weekly');
  eq(byId['revisions-espacees'].weekdays, [1, 4]);
  assert.equal(byId['revisions-espacees'].time, '18:00');
  assert.equal(byId['suivi-notes'].category, 'etudes');
  assert.equal(byId['suivi-notes'].weekday, 5);
  assert.match(byId['suivi-notes'].prompt, /résultats/);
  assert.equal(byId['rappels-echeances'].category, 'quotidien');
  assert.equal(byId['rappels-echeances'].frequency, 'daily');
  assert.match(byId['rappels-echeances'].prompt, /échéances/);
});

test('templateById, templatesIn et templateDraft', () => {
  assert.equal(P.templateById('veille-ia').label, "Veille d'info IA");
  assert.equal(P.templateById('inconnu'), null);
  assert.equal(P.templateById(''), null);

  const count = (id) => P.templatesIn(id).length;
  assert.equal(count('all'), 13);
  assert.equal(count(''), 13);
  assert.equal(count(undefined), 13);
  assert.equal(count('inconnue'), 13);
  assert.equal(count('veille'), 2);
  assert.equal(count('quotidien'), 3);
  assert.equal(count('travail'), 3);
  assert.equal(count('perso'), 2);
  assert.equal(count('etudes'), 3);

  const copy = P.templatesIn('veille');
  copy.pop();
  assert.equal(P.templatesIn('veille').length, 2, 'copie sans mutation');

  const now = D(2026, 1, 15, 10, 0);
  const draft = P.templateDraft('veille-ia', now);
  eq(
    {
      name: draft.name,
      emoji: draft.emoji,
      frequency: draft.frequency,
      time: draft.time,
      weekday: draft.weekday,
      weekdays: draft.weekdays,
      day: draft.day,
      date: draft.date,
      templateId: draft.templateId,
      model: draft.model,
    },
    {
      name: "Veille d'info IA",
      emoji: '🔎',
      frequency: 'weekly',
      time: '08:00',
      weekday: 1,
      weekdays: [1],
      day: 1,
      date: '',
      templateId: 'veille-ia',
      model: 0,
    },
  );
  assert.equal('botId' in draft, false, 'brouillon sans bot');
  assert.equal(draft.prompt, P.templateById('veille-ia').prompt);
  assert.equal(P.templateDraft('inconnu', now), null);
  assert.equal(P.templateDraft('', now), null);
  // Les modèles fournis sont récurrents : aucun brouillon n'a de date fixe.
  for (const tpl of P.TEMPLATES) assert.equal(P.templateDraft(tpl.id, now).date, '', tpl.id);
  // Brouillon multi-jours : lundi et jeudi, jour principal lundi.
  const spaced = P.templateDraft('revisions-espacees', now);
  eq(spaced.weekdays, [1, 4]);
  assert.equal(spaced.weekday, 1);
  assert.equal(spaced.frequency, 'weekly');
  assert.equal(spaced.time, '18:00');
});

test('dates de base : dayKey, isDayKey, parseDay, addDays, diffDays', () => {
  assert.equal(P.pad2(7), '07');
  assert.equal(P.dayKey(D(2026, 1, 5, 23, 30)), '2026-01-05');
  assert.equal(P.dayKey('pas une date'), '');
  assert.equal(P.isDayKey('2026-01-05'), true);
  assert.equal(P.isDayKey('2026-02-30'), false);
  assert.equal(P.isDayKey('2026-13-01'), false);
  assert.equal(P.isDayKey('05/01/2026'), false);
  assert.equal(P.isDayKey(20260105), false);

  const parsed = P.parseDay('2026-03-29');
  assert.equal(parsed.getFullYear(), 2026);
  assert.equal(parsed.getMonth(), 2);
  assert.equal(parsed.getDate(), 29);
  assert.equal(P.parseDay('nope'), null);

  assert.equal(P.addDays('2026-01-30', 3), '2026-02-02');
  assert.equal(P.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(P.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(P.addDays('2026-03-29', 1), '2026-03-30');
  assert.equal(P.addDays('invalide', 2), '');

  assert.equal(P.diffDays('2026-01-10', '2026-01-05'), 5);
  assert.equal(P.diffDays('2026-01-05', '2026-01-10'), -5);
  assert.equal(P.diffDays('2026-03-01', '2026-02-28'), 1);
  assert.equal(P.diffDays('x', '2026-01-01'), null);
});

test('timeValid et parseTime', () => {
  assert.equal(P.timeValid('00:00'), true);
  assert.equal(P.timeValid('23:59'), true);
  assert.equal(P.timeValid('9:00'), false);
  assert.equal(P.timeValid('24:00'), false);
  assert.equal(P.timeValid('12:60'), false);
  assert.equal(P.timeValid(''), false);
  assert.equal(P.timeValid(null), false);
  eq(P.parseTime('07:30'), { h: 7, m: 30 });
  eq(P.parseTime('23:05'), { h: 23, m: 5 });
  assert.equal(P.parseTime('25:00'), null);
});

test('computeNextRun daily : aujourd’hui, demain, changement d’année', () => {
  const task = { frequency: 'daily', time: '09:00' };
  const before = P.computeNextRun(task, D(2026, 1, 15, 8, 0));
  assert.equal(before.getTime(), D(2026, 1, 15, 9, 0).getTime());
  // À l'heure pile, la prochaine est le lendemain.
  const exact = P.computeNextRun(task, D(2026, 1, 15, 9, 0));
  assert.equal(exact.getTime(), D(2026, 1, 16, 9, 0).getTime());
  const after = P.computeNextRun(task, D(2026, 1, 15, 9, 1));
  assert.equal(after.getTime(), D(2026, 1, 16, 9, 0).getTime());
  const newYear = P.computeNextRun(task, D(2026, 12, 31, 23, 0));
  assert.equal(newYear.getTime(), D(2027, 1, 1, 9, 0).getTime());
});

test('computeNextRun weekly : même jour, semaine suivante, changement d’année', () => {
  const monday = { frequency: 'weekly', weekday: 1, time: '08:00' };
  // Jeudi 15 janvier 2026 → lundi 19 janvier.
  const next = P.computeNextRun(monday, D(2026, 1, 15, 10, 0));
  assert.equal(next.getDay(), 1);
  assert.equal(next.getTime(), D(2026, 1, 19, 8, 0).getTime());
  // Lundi avant l'heure → même jour.
  const sameDay = P.computeNextRun(monday, D(2026, 1, 19, 7, 59));
  assert.equal(sameDay.getTime(), D(2026, 1, 19, 8, 0).getTime());
  // Lundi à l'heure pile → lundi suivant.
  const wrap = P.computeNextRun(monday, D(2026, 1, 19, 8, 0));
  assert.equal(wrap.getTime(), D(2026, 1, 26, 8, 0).getTime());
  // Dimanche (0) depuis un jeudi.
  const sunday = { frequency: 'weekly', weekday: 0, time: '18:00' };
  assert.equal(P.computeNextRun(sunday, D(2026, 1, 15, 12, 0)).getTime(), D(2026, 1, 18, 18, 0).getTime());
  // Passage à l'année suivante : lundi 28 déc. 2026 → lundi 4 janv. 2027.
  assert.equal(P.computeNextRun(monday, D(2026, 12, 28, 9, 0)).getTime(), D(2027, 1, 4, 8, 0).getTime());
});

test('computeNextRun monthly : jour borné, février, année bissextile', () => {
  const end = { frequency: 'monthly', day: 31, time: '09:00' };
  // Février 2026 (28 jours) : le 31 devient le 28.
  assert.equal(P.computeNextRun(end, D(2026, 1, 31, 10, 0)).getTime(), D(2026, 2, 28, 9, 0).getTime());
  assert.equal(P.computeNextRun(end, D(2026, 2, 10, 10, 0)).getTime(), D(2026, 2, 28, 9, 0).getTime());
  // Février 2028 (bissextile) : le 31 devient le 29.
  assert.equal(P.computeNextRun(end, D(2028, 2, 1, 10, 0)).getTime(), D(2028, 2, 29, 9, 0).getTime());
  // Avril (30 jours) : le 31 devient le 30.
  assert.equal(P.computeNextRun(end, D(2026, 3, 31, 10, 0)).getTime(), D(2026, 4, 30, 9, 0).getTime());

  const mid = { frequency: 'monthly', day: 15, time: '09:00' };
  assert.equal(P.computeNextRun(mid, D(2026, 1, 10, 8, 0)).getTime(), D(2026, 1, 15, 9, 0).getTime());
  assert.equal(P.computeNextRun(mid, D(2026, 1, 15, 9, 0)).getTime(), D(2026, 2, 15, 9, 0).getTime());
  assert.equal(P.computeNextRun(mid, D(2026, 12, 20, 8, 0)).getTime(), D(2027, 1, 15, 9, 0).getTime());
});

test('computeNextRun once et entrées invalides', () => {
  const once = { frequency: 'once', date: '2026-03-05', time: '14:30' };
  assert.equal(P.computeNextRun(once, D(2026, 3, 4, 10, 0)).getTime(), D(2026, 3, 5, 14, 30).getTime());
  assert.equal(P.computeNextRun(once, D(2026, 3, 5, 14, 0)).getTime(), D(2026, 3, 5, 14, 30).getTime());
  assert.equal(P.computeNextRun(once, D(2026, 3, 5, 14, 30)), null);
  assert.equal(P.computeNextRun(once, D(2026, 3, 6, 8, 0)), null);
  assert.equal(P.computeNextRun({ frequency: 'once', date: '2026-02-30', time: '09:00' }, D(2026, 1, 1)), null);
  assert.equal(P.computeNextRun({ frequency: 'once', time: '09:00' }, D(2026, 1, 1)), null);

  assert.equal(P.computeNextRun(null, D(2026, 1, 1)), null);
  assert.equal(P.computeNextRun({ frequency: 'hourly', time: '09:00' }, D(2026, 1, 1)), null);
  // Heure absente : repli sur 09:00 pour une fréquence valide.
  assert.equal(P.computeNextRun({ frequency: 'daily' }, D(2026, 1, 1, 8, 0)).getTime(), D(2026, 1, 1, 9, 0).getTime());
  // Heure invalide : repli sur 09:00.
  assert.equal(P.computeNextRun({ frequency: 'daily', time: '99:99' }, D(2026, 1, 1, 8, 0)).getTime(), D(2026, 1, 1, 9, 0).getTime());
});

test('dueTasks : actives, échues, triées par nextAt', () => {
  const now = D(2026, 1, 15, 12, 0).getTime();
  const tasks = [
    { id: 'b', enabled: true, nextAt: D(2026, 1, 15, 9, 0).getTime() },
    { id: 'a', enabled: true, nextAt: D(2026, 1, 15, 8, 0).getTime() },
    { id: 'future', enabled: true, nextAt: D(2026, 1, 15, 18, 0).getTime() },
    { id: 'paused', enabled: false, nextAt: D(2026, 1, 15, 8, 0).getTime() },
    { id: 'none', enabled: true, nextAt: 0 },
    { id: 'exact', enabled: true, nextAt: now },
    null,
  ];
  eq(P.dueTasks(tasks, now).map((t) => t.id), ['a', 'b', 'exact']);
  eq(P.dueTasks([], now), []);
  eq(P.dueTasks(null, now), []);
  eq(P.dueTasks(tasks, D(2026, 1, 15, 7, 0).getTime()), []);
});

test('advanceAfterRun : once terminée, récurrente avance', () => {
  const now = D(2026, 1, 15, 10, 0);
  const once = { id: 'o', frequency: 'once', date: '2026-01-15', time: '09:00', enabled: true, nextAt: 123 };
  const done = P.advanceAfterRun(once, now);
  eq({ enabled: done.enabled, nextAt: done.nextAt }, { enabled: false, nextAt: 0 });
  assert.equal(once.enabled, true, 'sans mutation de la tâche d’origine');

  const daily = { id: 'd', frequency: 'daily', time: '09:00', enabled: true, nextAt: 1 };
  const next = P.advanceAfterRun(daily, now);
  assert.equal(next.nextAt, D(2026, 1, 16, 9, 0).getTime());
  assert.equal(next.enabled, true);

  const paused = { id: 'p', frequency: 'daily', time: '09:00', enabled: false, nextAt: 0 };
  const adv = P.advanceAfterRun(paused, now);
  assert.equal(adv.nextAt, D(2026, 1, 16, 9, 0).getTime(), 'computeNextRun depuis now');
  assert.equal(adv.enabled, false, 'enabled inchangé');
});

test('makeTask : validations, défauts et prochaine exécution', () => {
  const now = D(2026, 1, 15, 10, 0);
  const makeId = seq('task');
  const id = P.makeTask({ prompt: 'Fais une veille d’info sur l’IA', name: 'Ma veille', frequency: 'weekly', weekday: 1, time: '08:00' }, now, makeId);
  assert.equal(id.id, 'task-1');
  assert.equal(id.name, 'Ma veille');
  assert.equal(id.emoji, '⏰');
  assert.equal(id.prompt, 'Fais une veille d’info sur l’IA');
  assert.equal(id.model, 0, 'modèle de l’application par défaut');
  assert.ok(Object.keys(id).includes('model'));
  assert.equal('botId' in id, false, 'tâche séparée des bots');
  assert.equal(id.frequency, 'weekly');
  assert.equal(id.time, '08:00');
  assert.equal(id.weekday, 1);
  assert.equal(id.day, 1);
  assert.equal(id.date, '');
  assert.equal(id.enabled, true);
  assert.equal(id.createdAt, now.getTime());
  assert.equal(id.nextAt, D(2026, 1, 19, 8, 0).getTime());
  assert.equal(id.lastRunAt, 0);
  eq(id.runs, []);
  assert.equal(id.templateId, '');

  // Défauts : quotidien à 09:00, nom tiré du prompt, emoji ⏰.
  const def = P.makeTask({ prompt: '  Résume   les   actus  ' }, now, makeId);
  assert.equal(def.name, 'Résume les actus');
  assert.equal('botId' in def, false);
  assert.equal(def.frequency, 'daily');
  assert.equal(def.time, '09:00');
  assert.equal(def.weekday, 1);
  assert.equal(def.day, 1);
  assert.equal(def.nextAt, D(2026, 1, 16, 9, 0).getTime());

  // Nom auto limité à ~60 caractères.
  const long = P.makeTask({ prompt: 'x'.repeat(200) }, now, makeId);
  assert.ok(long.name.length > 0 && long.name.length <= 60);

  // Prompt vide ou blanc → null.
  assert.equal(P.makeTask({ prompt: '   ' }, now, makeId), null);
  assert.equal(P.makeTask({ prompt: '' }, now, makeId), null);
  assert.equal(P.makeTask({}, now, makeId), null);
  assert.equal(P.makeTask(null, now, makeId), null);

  // Une seule fois : date requise.
  assert.equal(P.makeTask({ prompt: 'Test', frequency: 'once', time: '09:00' }, now, makeId), null);
  assert.equal(P.makeTask({ prompt: 'Test', frequency: 'once', date: '2026-02-30', time: '09:00' }, now, makeId), null);
  const once = P.makeTask({ prompt: 'Test', frequency: 'once', date: '2026-01-20', time: '14:00', enabled: true }, now, makeId);
  assert.equal(once.frequency, 'once');
  assert.equal(once.date, '2026-01-20');
  assert.equal(once.enabled, true);
  assert.equal(once.nextAt, D(2026, 1, 20, 14, 0).getTime());

  // Une seule fois dans le passé → créée mais désactivée.
  const past = P.makeTask({ prompt: 'Test', frequency: 'once', date: '2026-01-10', time: '14:00' }, now, makeId);
  assert.equal(past.enabled, false);
  assert.equal(past.nextAt, 0);

  // Désactivée à la création : nextAt 0.
  const paused = P.makeTask({ prompt: 'Test', enabled: false }, now, makeId);
  assert.equal(paused.enabled, false);
  assert.equal(paused.nextAt, 0);

  // Fréquence inconnue → daily ; heure invalide → 09:00 ; weekday/day hors bornes → défauts.
  const fallback = P.makeTask({ prompt: 'Test', frequency: 'hourly', time: '25:00', weekday: 9, day: 40, emoji: '🔎🔎🔎🔎🔎' }, now, makeId);
  assert.equal(fallback.frequency, 'daily');
  assert.equal(fallback.time, '09:00');
  assert.equal(fallback.weekday, 1);
  assert.equal(fallback.day, 1);
  assert.equal(Array.from(fallback.emoji).length, 4);

  // Choix du modèle d'IA : identifiant négatif conservé, valeurs invalides → 0.
  const haiku = P.makeTask({ prompt: 'Test', model: -2002 }, now, makeId);
  assert.equal(haiku.model, -2002);
  assert.equal(P.makeTask({ prompt: 'Test', model: '-1002' }, now, makeId).model, -1002);
  for (const bad of ['abc', 12, 1.5, -1.5, null, undefined, NaN, true]) {
    assert.equal(P.makeTask({ prompt: 'Test', model: bad }, now, makeId).model, 0, String(bad));
  }
  // normalizeModel : 0 = modèle de l'application, sinon entier négatif.
  assert.equal(P.normalizeModel(0), 0);
  assert.equal(P.normalizeModel(-1002), -1002);
  assert.equal(P.normalizeModel(-4003), -4003);
  assert.equal(P.normalizeModel('-2002'), -2002);
  assert.equal(P.normalizeModel(''), 0);
  assert.equal(P.normalizeModel('abc'), 0);
  assert.equal(P.normalizeModel(5), 0);
  assert.equal(P.normalizeModel(1.5), 0);
  assert.equal(P.normalizeModel(undefined), 0);
});

test('updateTask : changement de rythme, pause, réactivation, champs conservés', () => {
  const now0 = D(2026, 1, 15, 10, 0);
  const base = P.makeTask(
    { prompt: 'Prompt initial', name: 'Veille', emoji: '🔎', frequency: 'daily', time: '09:00', templateId: 'veille-ia' },
    now0,
    seq('id'),
  );
  assert.equal('botId' in base, false);
  const withRun = P.addRun(base, { id: 'r1', at: D(2026, 1, 15, 9, 0).getTime(), ok: true, text: 'Résultat' });
  const now = D(2026, 1, 20, 12, 0);
  assert.equal(base.model, 0);

  // Changement de modèle d'IA : conservé, nextAt recalculé ; sans patch model, conservé.
  const haiku = P.updateTask(withRun, { model: -2002 }, now);
  assert.equal(haiku.model, -2002);
  assert.equal(haiku.nextAt, D(2026, 1, 21, 9, 0).getTime(), 'prochaine exécution recalculée');
  const sameModel = P.updateTask(haiku, { time: '10:15' }, now);
  assert.equal(sameModel.model, -2002, 'modèle conservé sans patch');
  assert.equal(P.updateTask(haiku, { model: 'abc' }, now).model, 0, 'modèle invalide → 0');
  assert.equal(P.updateTask(haiku, { model: 0 }, now).model, 0);
  assert.equal('botId' in haiku, false);

  // Changement d'heure : nextAt recalculé depuis now.
  const later = P.updateTask(withRun, { time: '18:30' }, now);
  assert.equal(later.time, '18:30');
  assert.equal(later.nextAt, D(2026, 1, 20, 18, 30).getTime());
  assert.equal(later.id, withRun.id);
  assert.equal(later.createdAt, withRun.createdAt);
  assert.equal(later.templateId, 'veille-ia');
  assert.equal(later.lastRunAt, withRun.lastRunAt);
  eq(plain(later.runs), plain(withRun.runs));
  assert.equal(withRun.time, '09:00', 'pas de mutation');

  // Passage en hebdomadaire.
  const weekly = P.updateTask(withRun, { frequency: 'weekly', weekday: 5, time: '17:00' }, now);
  assert.equal(weekly.frequency, 'weekly');
  assert.equal(weekly.weekday, 5);
  assert.equal(weekly.date, '');
  // Mardi 20 janvier 2026 → vendredi 23 janvier 2026.
  assert.equal(weekly.nextAt, D(2026, 1, 23, 17, 0).getTime());

  // Pause → nextAt 0, puis réactivation → prochaine date recalculée.
  const paused = P.updateTask(weekly, { enabled: false }, now);
  assert.equal(paused.enabled, false);
  assert.equal(paused.nextAt, 0);
  const resumed = P.updateTask(paused, { enabled: true }, now);
  assert.equal(resumed.enabled, true);
  assert.equal(resumed.nextAt, D(2026, 1, 23, 17, 0).getTime());

  // Prompt vide → ancien prompt conservé ; nom vide → ancien nom conservé.
  const kept = P.updateTask(withRun, { prompt: '   ', name: '' }, now);
  assert.equal(kept.prompt, 'Prompt initial');
  assert.equal(kept.name, 'Veille');
  const renamed = P.updateTask(withRun, { prompt: '  Nouveau prompt  ', name: '  Nouveau   nom  ', botId: 'chief' }, now);
  assert.equal(renamed.prompt, 'Nouveau prompt');
  assert.equal(renamed.name, 'Nouveau nom');
  assert.equal('botId' in renamed, false, 'patch botId ignoré');

  // Passage en « une seule fois ».
  const future = D(2026, 2, 1, 9, 0);
  const once = P.updateTask(withRun, { frequency: 'once', date: '2026-02-01', time: '09:00' }, D(2026, 1, 20, 12, 0));
  assert.equal(once.frequency, 'once');
  assert.equal(once.date, '2026-02-01');
  assert.equal(once.enabled, true);
  assert.equal(once.nextAt, future.getTime());
  // Date invalide dans le patch : l'ancienne date est gardée.
  const badDate = P.updateTask(once, { date: '2026-02-31' }, D(2026, 1, 20, 12, 0));
  assert.equal(badDate.date, '2026-02-01');
  // Date passée + enabled → désactivée, nextAt 0.
  const pastOnce = P.updateTask(withRun, { frequency: 'once', date: '2026-01-10' }, D(2026, 1, 20, 12, 0));
  assert.equal(pastOnce.frequency, 'once');
  assert.equal(pastOnce.date, '2026-01-10');
  assert.equal(pastOnce.enabled, false);
  assert.equal(pastOnce.nextAt, 0);
  // Passage en once sans date valide ni ancienne date → désactivée.
  const noDate = P.updateTask(withRun, { frequency: 'once' }, D(2026, 1, 20, 12, 0));
  assert.equal(noDate.enabled, false);
  assert.equal(noDate.nextAt, 0);
});

test('normalizeTask : nettoyage complet, runs, nextAt et cas limites', () => {
  const now = D(2026, 1, 15, 10, 0);
  assert.equal(P.normalizeTask(null, now), null);
  assert.equal(P.normalizeTask([], now), null);
  assert.equal(P.normalizeTask({ prompt: 'Sans id' }, now), null);
  assert.equal(P.normalizeTask({ id: 'a', prompt: '   ' }, now), null);

  const raw = {
    id: ' t1 ',
    name: '  Ma   veille  ',
    emoji: '🔎',
    prompt: '  Fais une veille  ',
    model: -2002,
    botId: ' scout ',
    frequency: 'weekly',
    weekday: 3,
    time: '09:30',
    date: '2026-01-20',
    enabled: true,
    createdAt: 1000,
    lastRunAt: 2000,
    templateId: 'veille-ia',
    runs: [
      { id: 'r1', at: 5000, ok: true, text: 'ok', threadId: 'th1', botName: 'Scout', botId: 'scout' },
      { id: 'r2', at: 4000, ok: false, error: 'boom' },
      'invalide',
    ],
  };
  const t = P.normalizeTask(raw, now);
  assert.equal('botId' in t, false, 'ancien botId ignoré');
  assert.equal('threadId' in t, false);
  eq(
    {
      id: t.id,
      name: t.name,
      emoji: t.emoji,
      prompt: t.prompt,
      model: t.model,
      frequency: t.frequency,
      weekday: t.weekday,
      time: t.time,
      date: t.date,
      enabled: t.enabled,
      createdAt: t.createdAt,
      lastRunAt: t.lastRunAt,
      templateId: t.templateId,
    },
    {
      id: 't1',
      name: 'Ma veille',
      emoji: '🔎',
      prompt: 'Fais une veille',
      model: -2002,
      frequency: 'weekly',
      weekday: 3,
      time: '09:30',
      date: '',
      enabled: true,
      createdAt: 1000,
      lastRunAt: 2000,
      templateId: 'veille-ia',
    },
  );
  assert.equal(t.runs.length, 2);
  assert.equal(t.runs[0].id, 'r1');
  assert.equal(t.runs[0].ok, true);
  assert.equal(t.runs[1].error, 'boom');
  eq(Object.keys(t.runs[0]).sort(), ['at', 'error', 'id', 'ok', 'text'], 'run sans champ bot');
  assert.equal(t.nextAt, D(2026, 1, 21, 9, 30).getTime(), 'mercredi suivant');

  // nextAt passé conservé pour le rattrapage.
  const overdue = P.normalizeTask({ id: 'o', prompt: 'Test', frequency: 'daily', time: '09:00', nextAt: 12345 }, now);
  assert.equal(overdue.nextAt, 12345);
  assert.equal(overdue.enabled, true);

  // Pause → nextAt 0.
  const paused = P.normalizeTask({ id: 'p', prompt: 'Test', enabled: false, nextAt: 12345 }, now);
  assert.equal(paused.enabled, false);
  assert.equal(paused.nextAt, 0);

  // Défauts : daily 09:00, nom depuis le prompt, createdAt = now.
  const defaults = P.normalizeTask({ id: 'd', prompt: 'Un prompt assez long pour servir de nom' }, now);
  assert.equal(defaults.frequency, 'daily');
  assert.equal(defaults.time, '09:00');
  assert.equal(defaults.model, 0, 'ancienne tâche sans modèle → modèle de l’application');
  assert.equal(P.normalizeTask({ id: 'bad-model', prompt: 'Test', model: 'abc' }, now).model, 0);
  assert.equal(P.normalizeTask({ id: 'pos-model', prompt: 'Test', model: 42 }, now).model, 0);
  assert.equal(P.normalizeTask({ id: 'str-model', prompt: 'Test', model: '-4003' }, now).model, -4003);
  assert.equal('botId' in defaults, false);
  assert.equal(defaults.weekday, 1);
  assert.equal(defaults.day, 1);
  assert.equal(defaults.name, 'Un prompt assez long pour servir de nom');
  assert.equal(defaults.createdAt, now.getTime());
  assert.equal(defaults.lastRunAt, 0);
  assert.equal(defaults.nextAt, D(2026, 1, 16, 9, 0).getTime());

  // Une seule fois sans date → désactivée.
  const onceNoDate = P.normalizeTask({ id: 'x', prompt: 'Test', frequency: 'once', enabled: true }, now);
  assert.equal(onceNoDate.enabled, false);
  assert.equal(onceNoDate.nextAt, 0);

  // Une seule fois passée sans nextAt → désactivée.
  const oncePast = P.normalizeTask({ id: 'y', prompt: 'Test', frequency: 'once', date: '2026-01-10', time: '09:00' }, now);
  assert.equal(oncePast.enabled, false);
  assert.equal(oncePast.nextAt, 0);

  // Runs : max 8 et troncature.
  const many = { id: 'm', prompt: 'Test', runs: Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, at: i + 1, ok: true, text: 'a'.repeat(20000), error: 'e'.repeat(1000) })) };
  const norm = P.normalizeTask(many, now);
  assert.equal(norm.runs.length, 8);
  assert.equal(norm.runs[0].id, 'r0');
  assert.ok(norm.runs[0].text.length <= P.MAX_RUN_TEXT);
  assert.ok(norm.runs[0].error.length <= 400);

  // Date ignorée hors « once ».
  const dailyWithDate = P.normalizeTask({ id: 'z', prompt: 'Test', frequency: 'daily', date: '2026-02-01' }, now);
  assert.equal(dailyWithDate.date, '');
});

test('normalizeTasks : borné, doublons écartés, entrées invalides ignorées', () => {
  const now = D(2026, 1, 15, 10, 0);
  const raw = [
    { id: 'a', prompt: 'Un' },
    { id: 'a', prompt: 'Doublon' },
    { id: 'b', prompt: 'Deux' },
    null,
    { prompt: 'Sans id' },
    { id: 'c', prompt: '' },
    'texte',
  ];
  eq(P.normalizeTasks(raw, now).map((t) => t.id), ['a', 'b']);
  eq(P.normalizeTasks(null, now), []);
  eq(P.normalizeTasks('nope', now), []);

  const lots = Array.from({ length: 80 }, (_, i) => ({ id: `t${i}`, prompt: `Tâche ${i}` }));
  assert.equal(P.normalizeTasks(lots, now).length, P.MAX_TASKS);
});

test('syncTasks : recalcule nextAt manquant des récurrentes actives', () => {
  const now = D(2026, 1, 15, 10, 0);
  const tasks = [
    { id: 'a', frequency: 'daily', time: '09:00', enabled: true, nextAt: 0 },
    { id: 'b', frequency: 'weekly', weekday: 1, time: '08:00', enabled: true, nextAt: 0 },
    { id: 'c', frequency: 'daily', time: '09:00', enabled: true, nextAt: 777 },
    { id: 'd', frequency: 'daily', time: '09:00', enabled: false, nextAt: 0 },
    { id: 'e', frequency: 'once', date: '2026-02-01', time: '09:00', enabled: true, nextAt: 0 },
    null,
  ];
  const out = P.syncTasks(tasks, now);
  assert.equal(out.length, 5);
  assert.equal(out[0].nextAt, D(2026, 1, 16, 9, 0).getTime());
  assert.equal(out[1].nextAt, D(2026, 1, 19, 8, 0).getTime());
  assert.equal(out[2].nextAt, 777);
  assert.equal(out[3].nextAt, 0);
  assert.equal(out[4].nextAt, 0, 'once laissée telle quelle');
  assert.equal(tasks[0].nextAt, 0, 'sans mutation');
  eq(P.syncTasks(null, now), []);
});

test('addRun : tête de liste, borne 8, lastRunAt et troncature', () => {
  const now = 5000;
  let task = { id: 't', runs: [], lastRunAt: 0 };
  for (let i = 1; i <= 10; i++) {
    task = P.addRun(task, { id: `r${i}`, at: now + i, ok: i % 2 === 0, text: `Résultat ${i}` });
  }
  assert.equal(task.runs.length, 8);
  assert.equal(task.runs[0].id, 'r10', 'le plus récent en tête');
  assert.equal(task.runs[7].id, 'r3');
  assert.equal(task.lastRunAt, now + 10);
  assert.equal(task.runs[0].ok, true);
  eq(Object.keys(task.runs[0]).sort(), ['at', 'error', 'id', 'ok', 'text']);

  const longRun = P.addRun({ id: 'x', runs: [] }, { ok: false, error: 'e'.repeat(900), text: 'a'.repeat(20000) });
  assert.equal(longRun.runs.length, 1);
  assert.equal(longRun.runs[0].id.startsWith('run-'), true);
  assert.equal(longRun.runs[0].ok, false);
  assert.ok(longRun.runs[0].text.length <= P.MAX_RUN_TEXT);
  assert.ok(longRun.runs[0].error.length <= 400);
  assert.ok(longRun.lastRunAt > 0);
  assert.equal('threadId' in longRun.runs[0], false);

  // Anciens champs bot/thread ignorés à l'ajout d'un run.
  const legacy = P.addRun({ id: 'legacy', runs: [] }, { id: 'old', at: 10, ok: true, text: 'ok', threadId: 't1', botName: 'Scout', botId: 'scout' });
  eq(Object.keys(legacy.runs[0]).sort(), ['at', 'error', 'id', 'ok', 'text']);

  const base = { id: 'base', runs: [{ id: 'old', at: 1, ok: true, text: 'déjà là' }], lastRunAt: 1 };
  const added = P.addRun(base, { id: 'new', at: 2, ok: true, text: 'nouveau' });
  assert.equal(base.runs.length, 1, 'sans mutation');
  eq(added.runs.map((r) => r.id), ['new', 'old']);
  assert.equal('botId' in added, false);
});

test('newId, clipText, cleanName et cleanPrompt', () => {
  const a = P.newId('task');
  const b = P.newId('task');
  assert.ok(a.startsWith('task-'));
  assert.notEqual(a, b);
  assert.ok(P.newId().startsWith('id-'));
  assert.ok(P.newId('a b!').startsWith('ab-'));

  assert.equal(P.clipText('  salut \r\n toi  ', 100), 'salut \n toi');
  assert.equal(P.clipText('abcdef', 3), 'abc');
  assert.equal(P.clipText(null, 10), '');
  assert.equal(P.cleanName('  Un   nom\tlong  '), 'Un nom long');
  assert.equal(P.cleanName('x'.repeat(200)).length, P.MAX_NAME);
  assert.equal(P.cleanName(null), '');
  assert.equal(P.cleanPrompt('  ligne 1\r\nligne 2  '), 'ligne 1\nligne 2');
  assert.equal(P.cleanPrompt('a'.repeat(9000)).length, P.MAX_PROMPT);
  assert.equal(P.cleanPrompt(undefined), '');
});

test('libellés : weekdayLabel, scheduleLabel, shortSchedule', () => {
  assert.equal(P.weekdayLabel(1), 'Lundi');
  assert.equal(P.weekdayLabel(1, true, true), 'Lun.');
  assert.equal(P.weekdayLabel(0, false), 'Sunday');
  assert.equal(P.weekdayLabel(2, false, true), 'Tue');
  assert.equal(P.weekdayLabel(99), '');

  const weekly = { frequency: 'weekly', weekday: 1, time: '08:00' };
  assert.equal(P.scheduleLabel(weekly, true), 'Chaque lundi à 08:00');
  assert.equal(P.scheduleLabel(weekly, false), 'Every Monday at 08:00');
  const multi = { frequency: 'weekly', weekdays: [1, 3, 5], weekday: 1, time: '08:00' };
  assert.equal(P.scheduleLabel(multi, true), 'Chaque lundi, mercredi et vendredi à 08:00');
  assert.equal(P.scheduleLabel(multi, false), 'Every Monday, Wednesday and Friday at 08:00');
  assert.equal(P.shortSchedule(multi, true), 'Lun. Mer. Ven. 08:00');
  assert.equal(P.shortSchedule(multi, false), 'Mon Wed Fri 08:00');
  const weekend = { frequency: 'weekly', weekdays: [0, 6], time: '10:00' };
  assert.equal(P.scheduleLabel(weekend, true), 'Chaque samedi et dimanche à 10:00');
  assert.equal(P.shortSchedule(weekend, true), 'Sam. Dim. 10:00');
  const daily = { frequency: 'daily', time: '07:30' };
  assert.equal(P.scheduleLabel(daily, true), 'Chaque jour à 07:30');
  assert.equal(P.scheduleLabel(daily, false), 'Every day at 07:30');
  const monthly = { frequency: 'monthly', day: 1, time: '09:00' };
  assert.equal(P.scheduleLabel(monthly, true), 'Le 1er de chaque mois à 09:00');
  const monthly15 = { frequency: 'monthly', day: 15, time: '09:00' };
  assert.equal(P.scheduleLabel(monthly15, true), 'Le 15 de chaque mois à 09:00');
  assert.equal(P.scheduleLabel(monthly15, false), 'On day 15 of every month at 09:00');
  const once = { frequency: 'once', date: '2026-01-15', time: '09:00' };
  const frOnce = P.scheduleLabel(once, true);
  assert.match(frOnce, /^Une seule fois le .*janv.* à 09:00$/);
  const enOnce = P.scheduleLabel(once, false);
  assert.match(enOnce, /^Once on .*Jan.* at 09:00$/);

  assert.equal(P.shortSchedule(weekly, true), 'Lun. 08:00');
  assert.equal(P.shortSchedule(weekly, false), 'Mon 08:00');
  assert.equal(P.shortSchedule(daily, true), 'Tous les jours 07:30');
  assert.equal(P.shortSchedule(daily, false), 'Daily 07:30');
  assert.equal(P.shortSchedule(monthly, true), 'Le 1er 09:00');
  assert.equal(P.shortSchedule(monthly15, true), 'Le 15 09:00');
  assert.equal(P.shortSchedule(monthly15, false), 'Day 15 09:00');
  assert.match(P.shortSchedule(once, true), /janv.* 09:00$/);
  assert.match(P.shortSchedule(once, false), /Jan .*09:00$/);
  assert.equal(P.shortSchedule({ frequency: 'once', date: '', time: '09:00' }, true), 'Date à définir 09:00');
});

test('jours multiples : cleanWeekdays, computeNextRun, makeTask, updateTask et normalizeTask', () => {
  eq(P.cleanWeekdays([5, 1, 3, 3, 9, -1, 'x']), [1, 3, 5]);
  eq(P.cleanWeekdays([], 2), [2]);
  eq(P.cleanWeekdays('4'), [4]);
  eq(P.cleanWeekdays(undefined), [1]);
  assert.equal(P.primaryWeekday([0, 6]), 6, 'lundi → dimanche : samedi avant dimanche');
  assert.equal(P.primaryWeekday([0]), 0);
  assert.equal(P.weekdaysLabel([1, 4], true), 'lundi et jeudi');
  assert.equal(P.weekdaysLabel([1, 4], false), 'Monday and Thursday');
  assert.equal(P.weekdaysLabel([1, 2, 3, 4, 5], true, true), 'Lun. Mar. Mer. Jeu. Ven.');

  const now = D(2026, 1, 15, 10, 0); // jeudi 15 janvier 2026
  const makeId = seq('multi');
  const task = P.makeTask(
    { prompt: 'Réviser', name: 'Révisions', frequency: 'weekly', weekdays: [5, 2], time: '18:00' },
    now,
    makeId,
  );
  eq(task.weekdays, [2, 5]);
  assert.equal(task.weekday, 2, 'jour principal : mardi');
  // Jeudi 15 à 10:00 → vendredi 16 janvier 18:00 (le plus proche des deux jours).
  assert.equal(task.nextAt, D(2026, 1, 16, 18, 0).getTime());
  const describe = { ...task, time: '09:00' };
  // Jeudi 15 à 10:00, mardi 9:00 est déjà passé → vendredi 16 à 09:00.
  assert.equal(P.computeNextRun({ ...describe, weekdays: [2, 5] }, now).getTime(), D(2026, 1, 16, 9, 0).getTime());
  // Mercredi uniquement : le 21 janvier.
  assert.equal(P.computeNextRun({ ...describe, weekdays: [3] }, now).getTime(), D(2026, 1, 21, 9, 0).getTime());

  const legacy = P.makeTask({ prompt: 'Test', frequency: 'weekly', weekday: 4, time: '08:00' }, now, makeId);
  eq(legacy.weekdays, [4]);
  assert.equal(legacy.weekday, 4);

  const patched = P.updateTask(task, { weekdays: [6, 0] }, now);
  eq(patched.weekdays, [0, 6]);
  assert.equal(patched.weekday, 6, 'samedi avant dimanche');
  assert.equal(patched.nextAt, D(2026, 1, 17, 18, 0).getTime(), 'samedi 17 à 18:00');
  const single = P.updateTask(task, { weekday: 3 }, now);
  eq(single.weekdays, [3]);
  assert.equal(single.weekday, 3);
  assert.equal(single.nextAt, D(2026, 1, 21, 18, 0).getTime(), 'mercredi 21 à 18:00');
  assert.equal(P.updateTask(task, { weekdays: [] }, now).weekday, 2, 'vide → jour conservé');

  const norm = P.normalizeTask(
    { id: 'm', prompt: 'Test', frequency: 'weekly', weekdays: [1, 3, 9], weekday: 5, time: '08:00' },
    now,
  );
  eq(norm.weekdays, [1, 3]);
  assert.equal(norm.weekday, 1);
  const noDays = P.normalizeTask({ id: 'n', prompt: 'Test', frequency: 'weekly', weekday: 5, time: '08:00' }, now);
  eq(noDays.weekdays, [5]);
  assert.equal(noDays.weekday, 5);
  const empty = P.normalizeTask({ id: 'e', prompt: 'Test', frequency: 'weekly', weekdays: 'nope', weekday: 2 }, now);
  eq(empty.weekdays, [2]);
});

test('duplicateTask et setAllEnabled', () => {
  const now = D(2026, 1, 15, 10, 0);
  const makeId = seq('copy');
  const task = P.makeTask(
    { prompt: 'Veille', name: 'Ma veille', emoji: '🔎', frequency: 'weekly', weekdays: [1, 4], time: '08:00', model: -2002 },
    now,
    makeId,
  );
  const withRun = P.addRun(task, { id: 'r1', at: D(2026, 1, 14, 8, 0).getTime(), ok: true, text: 'ok' });
  const copy = P.duplicateTask(withRun, now, makeId);
  assert.notEqual(copy.id, withRun.id);
  assert.equal(copy.name, 'Ma veille (copie)');
  assert.equal(copy.model, -2002);
  eq(copy.weekdays, [1, 4]);
  assert.equal(copy.weekday, 1);
  assert.equal(copy.nextAt, withRun.nextAt, 'même prochaine exécution');
  eq(copy.runs, []);
  assert.equal(copy.lastRunAt, 0);
  assert.equal(copy.enabled, true);
  assert.equal(copy.createdAt, now.getTime());
  assert.equal(withRun.runs.length, 1, 'original intact');
  const long = P.duplicateTask({ ...task, name: 'x'.repeat(P.MAX_NAME) }, now, makeId);
  assert.ok(long.name.length <= P.MAX_NAME);
  assert.ok(long.name.endsWith('(copie)'));
  const pastOnce = P.duplicateTask(
    P.makeTask({ prompt: 'Test', frequency: 'once', date: '2026-01-20', time: '09:00' }, now, makeId),
    D(2026, 1, 25, 10, 0),
    makeId,
  );
  assert.equal(pastOnce.enabled, false);
  assert.equal(pastOnce.nextAt, 0);
  assert.equal(P.duplicateTask(null, now, makeId), null);
  assert.equal(P.duplicateTask([], now, makeId), null);

  const paused = P.setAllEnabled([task, withRun], false, now);
  assert.equal(paused.length, 2);
  assert.ok(paused.every((item) => item.enabled === false && item.nextAt === 0));
  assert.equal(task.enabled, true, 'pas de mutation');
  const resumed = P.setAllEnabled(paused, true, now);
  assert.ok(resumed.every((item) => item.enabled === true && item.nextAt > 0));
  assert.equal(resumed[0].nextAt, D(2026, 1, 19, 8, 0).getTime(), 'lundi 19 à 08:00');
  const withPast = P.makeTask({ prompt: 'Test', frequency: 'once', date: '2026-01-20', time: '09:00' }, now, makeId);
  const mixed = P.setAllEnabled([withPast], true, D(2026, 1, 25, 10, 0));
  assert.equal(mixed[0].enabled, false, 'une tâche passée reste désactivée');
  eq(P.setAllEnabled(null, true, now), []);
});

test('taskToMarkdown : consigne, historique et cas limites', () => {
  const now = D(2026, 1, 15, 10, 0);
  const task = P.makeTask(
    { prompt: 'Fais une veille', name: 'Ma veille', emoji: '🔎', frequency: 'weekly', weekdays: [1, 4], time: '08:00' },
    now,
    seq('md'),
  );
  const empty = P.taskToMarkdown(task, true);
  assert.match(empty, /^# 🔎 Ma veille\n/);
  assert.match(empty, /Rythme : Chaque lundi et jeudi à 08:00/);
  assert.match(empty, /## Consigne\n\nFais une veille/);
  assert.match(empty, /## Historique\n\n_Aucune exécution\._/);
  assert.equal(P.taskToMarkdown(null, true), '');
  assert.equal(P.taskToMarkdown('nope', true), '');
  const withRuns = P.addRun(
    P.addRun(task, { id: 'r1', at: D(2026, 1, 12, 8, 0).getTime(), ok: true, text: 'Réponse **forte**' }),
    { id: 'r2', at: D(2026, 1, 8, 8, 0).getTime(), ok: false, error: 'Erreur réseau' },
  );
  const md = P.taskToMarkdown(withRuns, false);
  assert.match(md, /^# 🔎 Ma veille/);
  assert.match(md, /Schedule : Every Monday and Thursday at 08:00/);
  assert.match(md, /### .* — ok\n\nRéponse \*\*forte\*\*/);
  assert.match(md, /### .* — failed\n\nErreur réseau/);
  assert.ok(md.endsWith('\n'));
  assert.ok(!md.includes('\n\n\n'));
});

test('libellés : nextRunLabel, runTimeLabel, taskStats, nextTask', () => {
  const now = D(2026, 1, 14, 10, 0); // mercredi 14 janvier 2026
  assert.equal(P.nextRunLabel(0, true, now), '—');
  assert.equal(P.nextRunLabel(null, true, now), '—');
  assert.equal(P.nextRunLabel(D(2026, 1, 14, 9, 0).getTime(), true, now), 'Dès que possible');
  assert.equal(P.nextRunLabel(D(2026, 1, 14, 9, 0).getTime(), false, now), 'As soon as possible');
  assert.equal(P.nextRunLabel(D(2026, 1, 14, 14, 5).getTime(), true, now), "Aujourd'hui à 14:05");
  assert.equal(P.nextRunLabel(D(2026, 1, 14, 14, 5).getTime(), false, now), 'Today at 14:05');
  assert.equal(P.nextRunLabel(D(2026, 1, 15, 8, 0).getTime(), true, now), 'Demain à 08:00');
  assert.equal(P.nextRunLabel(D(2026, 1, 15, 8, 0).getTime(), false, now), 'Tomorrow at 08:00');
  const laterFr = P.nextRunLabel(D(2026, 1, 16, 9, 0).getTime(), true, now);
  assert.match(laterFr, /vendredi/i);
  assert.match(laterFr, /à 09:00$/);
  const laterEn = P.nextRunLabel(D(2026, 1, 16, 9, 0).getTime(), false, now);
  assert.match(laterEn, /Friday/);
  assert.match(laterEn, /at 09:00$/);

  const runLabel = P.runTimeLabel(D(2026, 12, 28, 8, 0).getTime(), true);
  assert.match(runLabel, /2026/);
  assert.match(runLabel, /0?8:00/);
  assert.match(P.runTimeLabel(D(2026, 12, 28, 8, 0).getTime(), false), /2026/);
  assert.equal(P.runTimeLabel(0, true), '');
  assert.equal(P.runTimeLabel('nope', true), '');

  const tasks = [
    { id: 'a', enabled: true, nextAt: 300 },
    { id: 'b', enabled: false, nextAt: 0 },
    { id: 'c', enabled: true, nextAt: 100 },
    { id: 'd', enabled: true, nextAt: 0 },
    { id: 'e', enabled: true, nextAt: 200 },
    null,
  ];
  eq(P.taskStats(tasks), { total: 5, active: 3, paused: 2 });
  eq(P.taskStats([]), { total: 0, active: 0, paused: 0 });
  eq(P.taskStats(null), { total: 0, active: 0, paused: 0 });
  assert.equal(P.nextTask(tasks).id, 'c');
  assert.equal(P.nextTask([{ id: 'b', enabled: false, nextAt: 10 }]), null);
  assert.equal(P.nextTask(null), null);
});
