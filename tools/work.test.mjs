// Contrôle la logique pure du mode Work, sans l'application :
//   node --test tools/work.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../loader/src/work/logic.js', import.meta.url), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const L = sandbox.window.fsWorkLogic;
const plain = (value) => JSON.parse(JSON.stringify(value));
const eq = (actual, expected, msg) => assert.deepEqual(plain(actual), plain(expected), msg);

const IPC = 'http://ipc.localhost/desktop_tools_run';
const CHAT = 'https://api.francestudent.org/chats/';
const ID = '01234567-89ab-cdef-0123-456789abcdef';

test('les lecteurs sont permis à tous, le reste suit les droits', () => {
  for (const mode of ['plan', 'build', 'equipe', 'codeur', 'reviewer', 'testeur']) {
    for (const name of ['list_directory', 'read_file', 'search_files']) {
      assert.equal(L.allowed(mode, 'orchestrateur', name), true, `${mode} ${name}`);
    }
  }
  for (const name of ['edit_file', 'write_file', 'run_command', 'autre', 'inconnu']) {
    assert.equal(L.allowed('plan', 'orchestrateur', name), false, `plan ${name}`);
    assert.equal(L.allowed('reviewer', 'orchestrateur', name), false, `reviewer ${name}`);
  }
});

test('chaque agent a ses droits', () => {
  const rights = { codeur: ['edit_file', 'write_file'], testeur: ['run_command'], build: ['edit_file', 'write_file', 'run_command', 'autre'] };
  for (const [agent, can] of Object.entries(rights)) {
    for (const name of ['edit_file', 'write_file', 'run_command', 'autre']) {
      const command = name === 'run_command' ? 'echo ok' : undefined;
      assert.equal(L.allowed(agent, 'orchestrateur', name), can.includes(name), `${agent} ${name} ${command ?? ''}`);
    }
  }
});

test('Équipe : les droits suivent le rôle, orchestrateur en lecture seule', () => {
  assert.equal(L.allowed('equipe', 'orchestrateur', 'edit_file'), false);
  assert.equal(L.allowed('equipe', 'orchestrateur', 'run_command'), false);
  assert.equal(L.allowed('equipe', 'codeur', 'edit_file'), true);
  assert.equal(L.allowed('equipe', 'codeur', 'run_command'), false);
  assert.equal(L.allowed('equipe', 'testeur', 'run_command'), true);
  assert.equal(L.allowed('equipe', 'testeur', 'write_file'), false);
  assert.equal(L.allowed('equipe', 'reviewer', 'edit_file'), false);
  assert.equal(L.allowed('equipe', 'reviewer', 'read_file'), true);
  assert.match(L.refusal('equipe', 'codeur', 'run_command'), /fswork role </);
  assert.match(L.refusal('plan', 'orchestrateur', 'write_file'), /Plan agent cannot use write_file/);
});

test('un appel d’outil illisible est un outil inconnu, permis à Build seul', () => {
  eq(L.readCall({ body: JSON.stringify({ name: 'read_file', arguments: { path: 'a' } }) }), { name: 'read_file', args: { path: 'a' } });
  eq(L.readCall({ body: 'illisible' }), { name: 'inconnu', args: {} });
  assert.equal(L.allowed('plan', 'orchestrateur', L.readCall({ body: 'illisible' }).name), false);
  assert.equal(L.allowed('build', 'orchestrateur', L.readCall({ body: 'illisible' }).name), true);
});

test('les URL d’outils et de conversation sont reconnues', () => {
  assert.equal(L.isToolsUrl(IPC), true);
  assert.equal(L.isToolsUrl('https://api.francestudent.org/chats/stream'), false);
  eq(L.chatTarget(CHAT + 'stream'), { key: 'stream', field: 'initialContent', chat: 'stream' });
  eq(L.chatTarget(CHAT + ID + '?x=1'), { key: ID, field: 'content', chat: ID });
  assert.equal(L.chatTarget(CHAT + 'autre'), null);
  assert.equal(L.chatTarget('https://example.org/chats/' + ID), null);
});

test('la consigne est ajoutée une seule fois par conversation et par mode', () => {
  assert.equal(L.shouldInject('build', 'off', false), true);
  assert.equal(L.shouldInject('build', 'build', false), false);
  assert.equal(L.shouldInject('plan', 'build', false), true);
  assert.equal(L.shouldInject('build', 'off', true), false);
  assert.equal(L.shouldInject('off', 'build', false), false);
  assert.match('Bonjour' + L.NOTES.build, /^Bonjour\n\n\(Mode Work, Build/);
  for (const mode of ['plan', 'build', 'equipe', 'codeur', 'reviewer', 'testeur']) {
    assert.match(L.NOTES[mode], /Mode Work/);
  }
});

test('outils absents : Work actif sans clientTools', () => {
  assert.equal(L.toolsMissingFor('build', { clientTools: ['read_file'] }), false);
  assert.equal(L.toolsMissingFor('build', { clientTools: [] }), true);
  assert.equal(L.toolsMissingFor('build', {}), true);
  assert.equal(L.toolsMissingFor('off', {}), false);
});

test('résultat d’outil : chaîne, objet ou erreur', () => {
  eq(L.toolResult('ok'), { ok: true, output: 'ok' });
  eq(L.toolResult({ output: 'fichier lu', isError: false }), { ok: true, output: 'fichier lu' });
  eq(L.toolResult({ output: 'Refused', isError: true }), { ok: false, output: 'Refused' });
  eq(L.toolResult({ output: { a: 1 } }), { ok: true, output: '{"a":1}' });
  eq(L.toolResult(null), { ok: true, output: '' });
});

test('commandes fswork : role, help et refus des commandes composées', () => {
  assert.equal(L.isFswork('fswork role codeur'), true);
  assert.equal(L.isFswork('fswork'), true);
  assert.equal(L.isFswork('fsplus click 1 1'), false);
  assert.equal(L.isFswork('echo fswork'), false);

  eq(L.parseFswork('fswork role codeur'), { kind: 'role', role: 'codeur' });
  eq(L.parseFswork('FSWORK role Testeur'), { kind: 'role', role: 'testeur' });
  assert.match(L.parseFswork('fswork help').text, /fswork role/);
  eq(L.parseFswork('fswork role build'), { kind: 'role', role: 'build' });

  for (const command of ['fswork role codeur && dir', 'fswork role codeur; dir', 'fswork role codeur | dir', 'fswork autre chose']) {
    const parsed = L.parseFswork(command);
    assert.equal(parsed.kind, 'unknown', command);
  }
  assert.match(L.parseFswork('fswork autre chose').message, /Do not chain commands/);
});

test('navigateur : seules les formes sûres sont transmises', () => {
  eq(L.parseFswork('fswork browse open https://example.com/a?b=1'), { kind: 'browse', op: 'open', url: 'https://example.com/a?b=1' });
  eq(L.parseFswork('fswork browse read'), { kind: 'browse', op: 'read' });
  eq(L.parseFswork('fswork browse click 12'), { kind: 'browse', op: 'click', index: 12 });
  eq(L.parseFswork('fswork browse type 3 "Bonjour le monde"'), { kind: 'browse', op: 'type', index: 3, text: 'Bonjour le monde' });
  eq(L.parseFswork('fswork browse scroll'), { kind: 'browse', op: 'scroll', up: false });
  eq(L.parseFswork('fswork browse scroll up'), { kind: 'browse', op: 'scroll', up: true });
  eq(L.parseFswork('fswork browse back'), { kind: 'browse', op: 'back' });
  eq(L.parseFswork('fswork browse reload'), { kind: 'browse', op: 'reload' });
  assert.match(L.parseFswork('fswork browse').text, /fswork browse open/);
  assert.match(L.parseFswork('fswork browse help').text, /fswork browse open/);

  // Adresses de fichiers, commandes ajoutées derrière ou adresses avec esperluette : aide seulement.
  for (const command of [
    'fswork browse open file:///C:/Windows',
    'fswork browse open https://a.fr & dir',
    'fswork browse click 1; dir',
    'fswork browse click 1 && dir',
    'fswork browse type 1 hello\nrm -rf',
    'fswork browse scroll down; dir',
    'fswork browse forward extra',
  ]) {
    const parsed = L.parseFswork(command);
    assert.equal(parsed.kind, 'browse', command);
    assert.equal(parsed.op, 'help', command);
  }
  eq(L.parseFswork('fswork browse open javascript:alert(1)'), { kind: 'browse', op: 'help', text: L.BROWSE_HELP });
  assert.equal(L.parseFswork('fswork browse read', { browse: false }).kind, 'refuse');
});

test('différence ligne par ligne et statistiques', () => {
  const lines = L.diffLines('a\nb\nc', 'a\nB\nc\nd');
  eq(lines, [[' ', 'a'], ['-', 'b'], ['+', 'B'], [' ', 'c'], ['+', 'd']]);
  eq(L.diffStats(lines), { added: 2, removed: 1 });
  eq(L.diffLines('', 'x\ny'), [['+', 'x'], ['+', 'y']]);
  eq(L.diffLines('x', ''), [['-', 'x']]);
  eq(L.diffLines('', ''), []);
  eq(L.diffStats([]), { added: 0, removed: 0 });
});

test('correctif Git unifié : en-têtes ignorés, lignes de contenu gardées', () => {
  const patch = [
    'diff --git a/a.txt b/a.txt',
    'index 1..2 100644',
    '--- a/a.txt',
    '+++ b/a.txt',
    '@@ -1,3 +1,3 @@',
    ' un',
    '-deux',
    '+DEUX',
    ' trois',
    '',
  ].join('\n');
  eq(L.patchLines(patch), [[' ', '@@ -1,3 +1,3 @@'], [' ', 'un'], ['-', 'deux'], ['+', 'DEUX'], [' ', 'trois']]);
  assert.equal(L.patchLines('pas un correctif'), null);
});

test('formatage : couleurs ANSI, durées, tailles, états', () => {
  assert.equal(L.cleanAnsi('\u001b[31mrouge\u001b[0m\r\nligne\u001b[?25l\rreste'), 'rouge\nligne\nreste');
  assert.equal(L.cleanAnsi('a\u0000b\u0007c'), 'abc');
  assert.equal(L.formatDuration(420), '420 ms');
  assert.equal(L.formatDuration(1500), '1,5 s');
  assert.equal(L.formatDuration(12000), '12 s');
  assert.equal(L.formatSize(512), '512 o');
  assert.equal(L.formatSize(1536), '1,5 Ko');
  assert.equal(L.stateFromChange('?'), 'U');
  assert.equal(L.stateFromChange(' M'), 'M');
  assert.equal(L.stateFromChange(''), 'M');
  assert.equal(L.clip('abcdef', 3), 'abc\n…');
  assert.equal(L.clip('abc', 3), 'abc');
  assert.equal(L.agentLabel('build', 'orchestrateur'), 'Build');
  assert.equal(L.agentLabel('equipe', 'codeur'), 'Codeur');
  assert.equal(L.agentLabel('equipe', 'orchestrateur'), 'Orchestrateur');
});

test('sous-agents : rôles, outils, libellés et consigne', () => {
  eq(Object.keys(L.SUB_ROLES), ['plan', 'codeur', 'testeur', 'reviewer']);
  eq(L.subTools('plan'), ['list_directory', 'read_file', 'search_files']);
  eq(L.subTools('codeur'), ['list_directory', 'read_file', 'search_files', 'edit_file', 'write_file']);
  eq(L.subTools('testeur'), ['list_directory', 'read_file', 'search_files', 'run_command']);
  eq(L.subTools('reviewer'), ['list_directory', 'read_file', 'search_files']);
  assert.equal(L.subLabel('codeur', 3), 'Codeur 3');
  assert.match(L.subRefusal('plan', 'edit_file'), /Plan sub-agent cannot use edit_file/);
  assert.match(L.subRefusal('reviewer', 'run_command'), /Do not retry/);
  assert.match(L.agentStarted(2, 'testeur'), /Sub-agent 2 \(Testeur 2\) started[\s\S]*fswork agent wait 2/);
  const prompt = L.subPrompt('codeur', 'Ajoute un bouton', 'D:\\projet');
  assert.match(prompt, /Codeur sub-agent/);
  assert.match(prompt, /Project folder: D:\\projet/);
  assert.match(prompt, /Task:\nAjoute un bouton$/);
  assert.doesNotMatch(L.subPrompt('reviewer', 'Relis a.js', ''), /Project folder/);
});

test('commandes fswork agent : lancer, attendre, lister, arrêter, refus', () => {
  eq(L.parseFswork('fswork agent codeur Ajoute un bouton'), { kind: 'agent', op: 'start', role: 'codeur', task: 'Ajoute un bouton' });
  eq(L.parseFswork('fswork agent start Testeur lance les tests'), { kind: 'agent', op: 'start', role: 'testeur', task: 'lance les tests' });
  eq(L.parseFswork('fswork agent plan Analyse\nligne 2'), { kind: 'agent', op: 'start', role: 'plan', task: 'Analyse\nligne 2' });
  eq(L.parseFswork('fswork agent list'), { kind: 'agent', op: 'list' });
  eq(L.parseFswork('fswork agent wait 2'), { kind: 'agent', op: 'wait', target: 2 });
  eq(L.parseFswork('fswork agent wait all'), { kind: 'agent', op: 'wait', target: 'all' });
  eq(L.parseFswork('fswork agent wait'), { kind: 'agent', op: 'wait', target: 'all' });
  eq(L.parseFswork('fswork agent stop 3'), { kind: 'agent', op: 'stop', target: 3 });
  eq(L.parseFswork('fswork agent stop all'), { kind: 'agent', op: 'stop', target: 'all' });
  assert.match(L.parseFswork('fswork agent').text, /fswork agent <role> <task>/);
  assert.match(L.parseFswork('fswork agent help').text, /fswork agent wait <id\|all>/);
  assert.match(L.parseFswork('fswork agent stop').message, /Usage: fswork agent stop <id\|all>/);
  assert.match(L.parseFswork('fswork agent inconnu fais ceci').message, /Unknown sub-agent role: inconnu\. Roles: plan, codeur, testeur, reviewer/);
  assert.match(L.parseFswork('fswork agent codeur').message, /Usage: fswork agent <plan\|codeur\|testeur\|reviewer> <task>/);
  eq(L.parseFswork('fswork agent codeur   ').op, 'refuse');
  eq(L.parseFswork('fswork role codeur && dir').kind, 'unknown');
  assert.match(L.WORK_HELP, /fswork agent wait/);
  assert.match(L.NOTES.equipe, /fswork agent wait/);
  assert.match(L.AGENT_HELP, /in the background/);
});
