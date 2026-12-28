// Contrôle la logique pure des extras FS Plus (sauvegarde, palette, mode économie), sans l'application :
//   node --test tools/extras.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../loader/src/work/extras-core.js', import.meta.url), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const C = sandbox.window.fsWorkExtrasCore;
const plain = (value) => JSON.parse(JSON.stringify(value));

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    dump() {
      return Object.fromEntries(map);
    },
  };
}

test('clés sauvegardées : données FS Plus seulement, jamais les caches ni les clés de l’application', () => {
  assert.equal(C.BACKUP_APP, 'fs-plus');
  assert.equal(C.BACKUP_VERSION, 1);
  assert.equal(C.isBackupKey('fsp-colocs:list'), true);
  assert.equal(C.isBackupKey('fsp-plan:tasks'), true);
  assert.equal(C.isBackupKey('fsp-work:winter'), true);
  assert.equal(C.isBackupKey('fsp-mcp:journal'), true);
  assert.equal(C.isBackupKey('fsp-extras:test'), true);
  assert.equal(C.isBackupKey('fsp-work:mk:tree:repo@main'), false);
  assert.equal(C.isBackupKey('theme'), false);
  assert.equal(C.isBackupKey('fs.agentId'), false);
  assert.equal(C.isBackupKey(''), false);
  assert.equal(C.isBackupKey(null), false);
});

test('makeBackup : structure, date et filtrage depuis un Storage ou un objet', () => {
  const now = Date.UTC(2026, 11, 28, 12, 30, 0);
  const storage = makeStorage({
    'fsp-colocs:list': '[{"id":"chief"}]',
    'fsp-plan:tasks': '[]',
    'fsp-work:winter': 'true',
    'fsp-work:mk:tree:x@main': 'gros cache',
    theme: 'dark',
    'fs.agentId': '-1002',
  });
  const backup = C.makeBackup(storage, now);
  assert.equal(backup.app, 'fs-plus');
  assert.equal(backup.version, 1);
  assert.equal(backup.at, new Date(now).toISOString());
  assert.deepEqual(Object.keys(backup.keys).sort(), ['fsp-colocs:list', 'fsp-plan:tasks', 'fsp-work:winter']);
  assert.equal(backup.keys['fsp-colocs:list'], '[{"id":"chief"}]');

  const fromObject = C.makeBackup({ 'fsp-plan:tasks': '[]', 'fsp-colocs:list': 42, other: 'x' }, now);
  assert.deepEqual(Object.keys(fromObject.keys), ['fsp-plan:tasks']);
  assert.equal(C.makeBackup(null, now).keys && Object.keys(C.makeBackup(null, now).keys).length, 0);
});

test('collectBackup : ignore les entrées mal formées ou non textuelles', () => {
  const out = C.collectBackup(
    [
      ['fsp-colocs:list', '[]'],
      ['fsp-colocs:active', null],
      ['fsp-plan:tasks', 12],
      ['theme', 'dark'],
      'pas une paire',
      null,
    ],
    0,
  );
  assert.deepEqual(Object.keys(out.keys), ['fsp-colocs:list']);
});

test('parseBackup : erreurs claires et sauvegarde valide', () => {
  assert.equal(C.parseBackup('pas du json').error, 'invalid-json');
  assert.equal(C.parseBackup('[]').error, 'invalid-format');
  assert.equal(C.parseBackup('{"app":"autre","version":1,"keys":{}}').error, 'invalid-app');
  assert.equal(C.parseBackup('{"app":"fs-plus","version":1,"keys":[]}').error, 'invalid-keys');
  assert.equal(C.parseBackup('{"app":"fs-plus","version":1,"keys":{}}').error, 'empty');
  assert.equal(C.parseBackup('{"app":"fs-plus","version":9,"keys":{"fsp-plan:tasks":"[]"}}').error, 'too-recent');
  assert.equal(C.parseBackup('{"app":"fs-plus","version":"x","keys":{"fsp-plan:tasks":"[]"}}').error, 'invalid-version');

  const ok = C.parseBackup(
    JSON.stringify({
      app: 'fs-plus',
      version: 1,
      at: '2026-12-28T12:00:00.000Z',
      keys: {
        'fsp-plan:tasks': '[]',
        'fsp-colocs:list': '[{"id":"chief","name":"Colocs"}]',
        'theme': 'dark',
        'fsp-plan:bad': 3,
      },
    }),
  );
  assert.equal(ok.ok, true);
  assert.equal(ok.error, '');
  assert.equal(ok.skipped, 2);
  assert.equal(ok.at, '2026-12-28T12:00:00.000Z');
  assert.deepEqual(Object.keys(ok.keys).sort(), ['fsp-colocs:list', 'fsp-plan:tasks']);

  const legacyNumber = C.parseBackup('{"app":"fs-plus","version":"1","keys":{"fsp-plan:tasks":"[]"}}');
  assert.equal(legacyNumber.ok, true);
});

test('backupSummary : compte par domaine', () => {
  const parsed = C.parseBackup(
    JSON.stringify({
      app: 'fs-plus',
      version: 1,
      keys: {
        'fsp-colocs:list': '[]',
        'fsp-colocs:threads': '{}',
        'fsp-plan:tasks': '[]',
        'fsp-work:winter': 'true',
        'fsp-mcp:journal': '[]',
      },
    }),
  );
  assert.deepEqual(plain(C.backupSummary(parsed)), { total: 5, colocs: 2, plan: 1, work: 2 });
  assert.deepEqual(plain(C.backupSummary(null)), { total: 0, colocs: 0, plan: 0, work: 0 });
});

test('restoreBackup : remplace les données FS Plus et garde le reste', () => {
  const storage = makeStorage({
    'fsp-colocs:list': 'ancien',
    'fsp-plan:tasks': 'ancien',
    'fsp-plan:selected': 'vieux',
    'fsp-work:mk:cache': 'cache',
    theme: 'dark',
  });
  const parsed = C.parseBackup(
    JSON.stringify({
      app: 'fs-plus',
      version: 1,
      keys: {
        'fsp-colocs:list': 'nouveau',
        'fsp-work:winter': 'true',
        'fsp-plan:inconnue': 'x',
      },
    }),
  );
  const result = C.restoreBackup(storage, parsed);
  assert.deepEqual(plain(result), { ok: true, removed: 2, written: 3 });
  assert.deepEqual(storage.dump(), {
    'fsp-work:mk:cache': 'cache',
    theme: 'dark',
    'fsp-colocs:list': 'nouveau',
    'fsp-work:winter': 'true',
    'fsp-plan:inconnue': 'x',
  });
  const invalid = C.restoreBackup(storage, C.parseBackup('{}'));
  assert.equal(invalid.ok, false);
  assert.equal(storage.getItem('fsp-colocs:list'), 'nouveau');
});

test('backupFilename : nom lisible et daté', () => {
  const name = C.backupFilename(new Date(2026, 11, 28, 9, 5).getTime());
  assert.equal(name, 'fs-plus-sauvegarde-2026-12-28-0905.json');
  assert.match(C.backupFilename(), /^fs-plus-sauvegarde-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
});

test('filterActions : sans accents ni majuscules, titres d’abord, ordre stable', () => {
  const actions = [
    { id: 'colocs', label: 'Ouvrir Colocs', labelEn: 'Open Colocs', group: 'Ouvrir', keywords: ['agents'] },
    { id: 'plan', label: 'Ouvrir Planifier', labelEn: 'Open Planifier', group: 'Ouvrir', keywords: ['taches'] },
    { id: 'backup', label: 'Sauvegarder mes données FS Plus', labelEn: 'Back up my FS Plus data', group: 'Données', keywords: ['export', 'colocs'] },
    { id: 'eco', label: 'Mode économie : activer ou couper', labelEn: 'Economy mode: on or off', group: 'Apparence', keywords: ['performance'] },
    { id: 'restore', label: 'Restaurer une sauvegarde…', labelEn: 'Restore a backup…', group: 'Données' },
  ];
  const ids = (list) => Array.from(list, (a) => a.id);
  assert.deepEqual(ids(C.filterActions(actions, '')), ['colocs', 'plan', 'backup', 'eco', 'restore']);
  assert.deepEqual(ids(C.filterActions(actions, 'COLOCS')), ['colocs', 'backup']);
  assert.deepEqual(ids(C.filterActions(actions, 'economie')), ['eco']);
  assert.deepEqual(ids(C.filterActions(actions, 'mode eco')), ['eco']);
  assert.deepEqual(ids(C.filterActions(actions, 'sauvegarde')), ['backup', 'restore']);
  assert.deepEqual(ids(C.filterActions(actions, 'donnees')), ['backup', 'restore']);
  assert.deepEqual(ids(C.filterActions(actions, 'zzz')), []);
  const copy = C.filterActions(actions, '');
  assert.notEqual(copy, actions);
  assert.deepEqual(ids(C.filterActions(null, 'x')), []);
});

test('moveIndex : boucle aux deux bouts et listes vides', () => {
  assert.equal(C.moveIndex(0, 3, -1), 2);
  assert.equal(C.moveIndex(2, 3, 1), 0);
  assert.equal(C.moveIndex(5, 3, 1), 0);
  assert.equal(C.moveIndex(-1, 3, 1), 0);
  assert.equal(C.moveIndex(1, 1, 1), 0);
  assert.equal(C.moveIndex(0, 0, 1), -1);
  assert.equal(C.moveIndex(0, -2, 1), -1);
  assert.equal(C.moveIndex('x', 3, 1), 1);
});

test('mode économie : lecture et bascule de la valeur stockée', () => {
  assert.equal(C.ECO_KEY, 'fsp-work:eco');
  assert.equal(C.ecoOn('true'), true);
  assert.equal(C.ecoOn('1'), true);
  assert.equal(C.ecoOn('"on"'), true);
  assert.equal(C.ecoOn('false'), false);
  assert.equal(C.ecoOn(null), false);
  assert.equal(C.ecoOn(undefined), false);
  assert.equal(C.toggleEcoValue('true'), 'false');
  assert.equal(C.toggleEcoValue('false'), 'true');
  assert.equal(C.toggleEcoValue(null), 'true');
  assert.equal(C.toggleEcoValue('1'), 'false');
});

test('Compagnon : humeur pour les fins de tâches Planifier et les réponses des Colocs', () => {
  assert.equal(C.companionMood('fsw-plan:run', { ok: true }), 'done');
  assert.equal(C.companionMood('fsw-plan:run', { ok: false }), 'error');
  assert.equal(C.companionMood('fsw-plan:run', null), 'done');
  assert.equal(C.companionMood('fsw-colocs:reply', { ok: true }), 'done');
  assert.equal(C.companionMood('fsw-colocs:reply', { ok: false }), 'error');
  assert.equal(C.companionMood('autre:event', { ok: true }), '');
  assert.equal(C.companionMood('', {}), '');
});

test('palette : commandes récentes lues, ajoutées en tête et retrouvées dans l’ordre', () => {
  assert.equal(C.PALETTE_RECENT_KEY, 'fsp-extras:palette-recent');
  assert.equal(C.PALETTE_RECENT_MAX, 5);
  assert.deepEqual(plain(C.parseRecent(null)), []);
  assert.deepEqual(plain(C.parseRecent('pas du json')), []);
  assert.deepEqual(plain(C.parseRecent('{"a":1}')), []);
  assert.deepEqual(plain(C.parseRecent('["chat","work",3,"","chat","x"]', ['chat', 'work'])), ['chat', 'work']);
  assert.deepEqual(plain(C.parseRecent('["a","b","c","d","e","f","g"]')), ['a', 'b', 'c', 'd', 'e']);
  assert.equal(C.pushRecent(null, 'chat', ['chat', 'work']), '["chat"]');
  assert.equal(C.pushRecent('["chat","work"]', 'help', ['chat', 'work', 'help']), '["help","chat","work"]');
  assert.equal(C.pushRecent('["chat","work"]', 'chat', ['chat', 'work']), '["chat","work"]');
  assert.equal(C.pushRecent('["a","b","c","d","e"]', 'f'), '["f","a","b","c","d"]');
  assert.equal(C.pushRecent('["chat"]', '', ['chat']), '["chat"]');
  assert.equal(C.pushRecent(null, 12), '[]');
  const actions = [
    { id: 'chat', label: 'Chat' },
    { id: 'work', label: 'Work' },
    { id: 'plan', label: 'Planifier' },
  ];
  assert.deepEqual(
    plain(C.recentActions(actions, ['plan', 'inconnu', 'chat']).map((a) => a.id)),
    ['plan', 'chat'],
  );
  assert.deepEqual(plain(C.recentActions(actions, [])), []);
  assert.deepEqual(plain(C.recentActions(null, ['chat'])), []);
});

test('aide : recherche dans les sections sans accents ni majuscules', () => {
  const topics = [
    { id: 'start', title: 'Bien démarrer', text: 'La palette de commandes et l’aide.' },
    { id: 'plan', title: 'Planifier', text: 'Des tâches à une heure choisie, avec un modèle.' },
    { id: 'backup', title: 'Sauvegarde et restauration', text: 'Annuler la dernière restauration.' },
  ];
  const ids = (list) => Array.from(list, (t) => t.id);
  assert.deepEqual(ids(C.filterHelp(topics, '')), ['start', 'plan', 'backup']);
  assert.deepEqual(ids(C.filterHelp(topics, 'RESTAURATION')), ['backup']);
  assert.deepEqual(ids(C.filterHelp(topics, 'taches modele')), ['plan']);
  assert.deepEqual(ids(C.filterHelp(topics, 'annuler restauration')), ['backup']);
  assert.deepEqual(ids(C.filterHelp(topics, 'zzz')), []);
  assert.deepEqual(ids(C.filterHelp(null, 'x')), []);
  const copy = C.filterHelp(topics, '');
  assert.notEqual(copy, topics);
});

test('annulation de restauration : copie gardée à part, jamais dans une sauvegarde', () => {
  assert.equal(C.UNDO_KEY, 'fsp-extras:undo-backup');
  assert.equal(C.isBackupKey(C.UNDO_KEY), false);
  const storage = makeStorage({
    'fsp-colocs:list': 'actuel',
    'fsp-plan:tasks': 'actuel',
    'fsp-work:winter': 'true',
    theme: 'dark',
  });
  assert.equal(C.hasUndo(storage), false);
  assert.equal(C.readUndo(storage), null);
  const before = C.makeBackup(storage, 1000);
  assert.equal(C.saveUndo(storage, before), true);
  assert.equal(C.hasUndo(storage), true);
  const undo = C.readUndo(storage);
  assert.equal(undo.ok, true);
  assert.deepEqual(Object.keys(undo.keys).sort(), ['fsp-colocs:list', 'fsp-plan:tasks', 'fsp-work:winter']);
  assert.equal(storage.getItem(C.UNDO_KEY).includes('fsp-colocs:list'), true);

  // Une sauvegarde faite après coup ne contient pas la copie d'annulation.
  assert.equal(Object.keys(C.makeBackup(storage, 2000).keys).includes(C.UNDO_KEY), false);

  // La restauration remplace les données mais laisse la copie d'annulation intacte…
  const parsed = C.parseBackup(
    JSON.stringify({ app: 'fs-plus', version: 1, keys: { 'fsp-colocs:list': 'restaure', 'fsp-plan:tasks': 'restaure' } }),
  );
  const restored = C.restoreBackup(storage, parsed);
  assert.deepEqual(plain(restored), { ok: true, removed: 1, written: 2 });
  assert.equal(storage.getItem('fsp-work:winter'), null);
  assert.equal(storage.getItem(C.UNDO_KEY) !== null, true);
  assert.equal(storage.getItem('fsp-colocs:list'), 'restaure');

  // …puis « Annuler » remet l'état d'avant la restauration.
  const undone = C.restoreBackup(storage, C.readUndo(storage));
  assert.equal(undone.ok, true);
  assert.equal(storage.getItem('fsp-colocs:list'), 'actuel');
  assert.equal(storage.getItem('fsp-work:winter'), 'true');
  assert.equal(storage.getItem(C.UNDO_KEY) !== null, true);

  assert.equal(C.clearUndo(storage), true);
  assert.equal(C.hasUndo(storage), false);
});
