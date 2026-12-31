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
const eq = (actual, expected, msg) => msg === undefined
  ? assert.deepEqual(plain(actual), plain(expected))
  : assert.deepEqual(plain(actual), plain(expected), msg);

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

test('Orchestre : les droits suivent le rôle, orchestrateur en lecture seule', () => {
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
  eq(Object.keys(L.SUB_ROLES), ['codeur', 'recherche', 'doc', 'plan', 'testeur', 'reviewer']);
  eq(L.subTools('recherche'), ['list_directory', 'read_file', 'search_files']);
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
  eq(L.parseFswork('fswork agent codeur Ajoute un bouton'), { kind: 'agent', op: 'start', role: 'codeur', task: 'Ajoute un bouton', modelTier: '' });
  eq(L.parseFswork('fswork agent start Testeur lance les tests'), { kind: 'agent', op: 'start', role: 'testeur', task: 'lance les tests', modelTier: '' });
  eq(L.parseFswork('fswork agent plan Analyse\nligne 2'), { kind: 'agent', op: 'start', role: 'plan', task: 'Analyse\nligne 2', modelTier: '' });
  eq(L.parseFswork('fswork agent doc --model Haiku Documente'), { kind: 'agent', op: 'start', role: 'doc', task: 'Documente', modelTier: 'haiku' });
  eq(L.parseFswork('fswork agent list'), { kind: 'agent', op: 'list' });
  eq(L.parseFswork('fswork agent wait 2'), { kind: 'agent', op: 'wait', target: 2 });
  eq(L.parseFswork('fswork agent wait all'), { kind: 'agent', op: 'wait', target: 'all' });
  eq(L.parseFswork('fswork agent wait'), { kind: 'agent', op: 'wait', target: 'all' });
  eq(L.parseFswork('fswork agent stop 3'), { kind: 'agent', op: 'stop', target: 3 });
  eq(L.parseFswork('fswork agent stop all'), { kind: 'agent', op: 'stop', target: 'all' });
  assert.equal(L.parseFswork('fswork agent').text, L.AGENT_HELP);
  assert.match(L.parseFswork('fswork agent help').text, /fswork agent wait <id\|all>/);
  assert.match(L.parseFswork('fswork agent stop').message, /Usage: fswork agent stop <id\|all>/);
  assert.equal(L.parseFswork('fswork agent inconnu fais ceci').message, 'Unknown sub-agent role: inconnu. Roles: codeur, recherche, doc, plan, testeur, reviewer');
  assert.equal(L.parseFswork('fswork agent codeur').message, 'Usage: fswork agent <codeur|recherche|doc|plan|testeur|reviewer> [--model haiku|sonnet|opus] <task>');
  eq(L.parseFswork('fswork agent codeur   ').op, 'refuse');
  eq(L.parseFswork('fswork role codeur && dir').kind, 'unknown');
  assert.match(L.WORK_HELP, /fswork agent wait/);
  assert.match(L.NOTES.equipe, /fswork agent wait/);
  assert.match(L.AGENT_HELP, /Sub-agents of Orchestre mode/);
  assert.ok(L.AGENT_HELP.includes('fswork agent <role> [--model haiku|sonnet|opus] <task>'));
  assert.match(L.AGENT_HELP, /Start several agents before waiting/);
});

test('activité : tons, familles et cibles', () => {
  eq([...L.ACTIVITY_TONES], ['teal', 'violet', 'amber', 'sky', 'orange', 'pink']);
  assert.equal(L.activityTone(1), 'teal');
  assert.equal(L.activityTone(2), 'violet');
  assert.equal(L.activityTone(7), 'teal');
  assert.equal(L.activityTone('Codeur 3'), 'amber');
  assert.equal(L.activityTone('x'), L.ACTIVITY_TONES['x'.charCodeAt(0) % 6]);
  assert.equal(L.activityTone(null), 'teal');
  assert.equal(L.activityTone(undefined), 'teal');
  assert.equal(L.activityFamily('read_file'), 'read');
  assert.equal(L.activityFamily('list_directory'), 'read');
  assert.equal(L.activityFamily('search_files'), 'search');
  assert.equal(L.activityFamily('edit_file'), 'edit');
  assert.equal(L.activityFamily('write_file'), 'edit');
  assert.equal(L.activityFamily('run_command'), 'run');
  assert.equal(L.activityFamily('browse'), 'browse');
  assert.equal(L.activityFamily('inconnu'), 'other');
  assert.equal(L.activityTarget({ args: { path: 'a/b.js' } }), 'a/b.js');
  assert.equal(L.activityTarget({ args: { command: '  npm   test\n --x ' } }), 'npm test --x');
  assert.equal(L.activityTarget({ args: { query: 'mot' } }), 'mot');
  assert.equal(L.activityTarget({ args: { role: 'codeur' } }), 'codeur');
  assert.equal(L.activityTarget({ args: {} }), '');
  assert.equal(L.activityTarget(null), '');
});

test('activité : durée écoulée', () => {
  assert.equal(L.formatElapsed(0), '0 s');
  assert.equal(L.formatElapsed(-5), '0 s');
  assert.equal(L.formatElapsed(NaN), '0 s');
  assert.equal(L.formatElapsed(900), '0 s');
  assert.equal(L.formatElapsed(1500), '1 s');
  assert.equal(L.formatElapsed(59000), '59 s');
  assert.equal(L.formatElapsed(60000), '1 min 0 s');
  assert.equal(L.formatElapsed(65000), '1 min 5 s');
  assert.equal(L.formatElapsed(3661000), '1 h 01 min');
});

test('activité : étapes principales regroupées, sous-agents exclus', () => {
  const steps = [
    { id: 's1', name: 'read_file', args: { path: 'a.js' }, state: 'done', startedAt: 1000, endedAt: 1100 },
    { id: 's2', name: 'run_command', args: { command: 'npm test' }, state: 'done', startedAt: 1200, endedAt: 2000 },
    { id: 's3', name: 'read_file', args: { path: 'b.js' }, state: 'done', startedAt: 2100, endedAt: 2200 },
    { id: 'a1', name: 'agent', args: { command: 'codeur fais' }, state: 'done', startedAt: 2300, endedAt: 2300 },
    { id: 'r1', name: 'role', args: { role: 'help' }, state: 'done', startedAt: 2300, endedAt: 2300 },
    { id: 's4', name: 'edit_file', args: { path: 'a.js' }, state: 'running', startedAt: 3000 },
  ];
  const entries = L.activityTimeline(steps, []);
  assert.equal(entries.length, 1);
  eq(entries[0].kind, 'tools');
  assert.equal(entries[0].single, false);
  eq(entries[0].families, ['read', 'run', 'edit']);
  eq(entries[0].steps.map((s) => s.id), ['s1', 's2', 's3', 's4']);
  eq(entries[0].steps.map((s) => s.family), ['read', 'run', 'read', 'edit']);
  eq(entries[0].steps[1].target, 'npm test');
  assert.equal(entries[0].running, true);
  assert.equal(entries[0].failed, false);
  eq(entries[0].id, 'tools-s1');
});

test('activité : une pause de plus de 1,2 s ouvre un nouveau paquet', () => {
  const entries = L.activityTimeline(
    [
      { id: 'a', name: 'run_command', args: { command: 'echo 1' }, state: 'done', startedAt: 1000, endedAt: 1500 },
      { id: 'b', name: 'run_command', args: { command: 'echo 2' }, state: 'done', startedAt: 2000, endedAt: 2400 },
      { id: 'c', name: 'run_command', args: { command: 'echo 3' }, state: 'done', startedAt: 5000, endedAt: 5200 },
    ],
    [],
  );
  eq(entries.map((e) => e.kind), ['tools', 'tools']);
  eq(entries[0].steps.map((s) => s.id), ['a', 'b']);
  assert.equal(entries[0].single, false);
  assert.equal(entries[1].single, true);
  eq(entries[1].steps.map((s) => s.id), ['c']);
});

test('activité : une seule étape et échec', () => {
  const one = L.activityTimeline([{ id: 'x', name: 'read_file', args: { path: 'work.css' }, state: 'done', startedAt: 10 }], []);
  assert.equal(one.length, 1);
  assert.equal(one[0].single, true);
  eq(one[0].families, ['read']);
  eq(one[0].steps, [{ id: 'x', name: 'read_file', family: 'read', target: 'work.css', state: 'done' }]);
  const bad = L.activityTimeline(
    [
      { id: 'y', name: 'run_command', args: { command: 'false' }, state: 'failed', startedAt: 20 },
      { id: 'z', name: 'write_file', args: { path: 'c' }, state: 'blocked', startedAt: 30 },
    ],
    [],
  );
  assert.equal(bad[0].failed, true);
  assert.equal(bad[0].running, false);
  eq(bad[0].families, ['run', 'edit']);
  eq(L.activityTimeline([], []), []);
});

test('activité : débuts groupés <= 5 s, fins et étapes rattachées', () => {
  const agents = [
    { id: 1, label: 'Plan 1', role: 'plan', status: 'running', startedAt: 10000, activity: 'Lecture de a.js' },
    { id: 2, label: 'Codeur 2', role: 'codeur', status: 'running', startedAt: 12000 },
    { id: 3, label: 'Testeur 3', role: 'testeur', status: 'done', startedAt: 20000, endedAt: 23500 },
    { id: 4, label: 'Reviewer 4', role: 'reviewer', status: 'failed', startedAt: 40000, endedAt: 41000 },
  ];
  const steps = [
    { id: 'm1', name: 'search_files', args: { query: 'dock' }, state: 'done', startedAt: 9000 },
    { id: 't1', name: 'read_file', args: { path: 'a.js' }, state: 'done', startedAt: 10500, endedAt: 11000, agentId: 1, agent: 'Plan 1' },
    { id: 't2', name: 'edit_file', args: { path: 'b.js' }, state: 'done', startedAt: 21000, endedAt: 22000, agentId: 3, agent: 'Testeur 3' },
    { id: 't3', name: 'run_command', args: { command: 'npm test' }, state: 'done', startedAt: 22100, endedAt: 23000, agentId: 3, agent: 'Testeur 3' },
    { id: 'm2', name: 'write_file', args: { path: 'out.txt' }, state: 'running', startedAt: 50000 },
  ];
  const entries = L.activityTimeline(steps, agents);
  eq(entries.map((e) => e.kind), ['tools', 'agent-start', 'agent-start', 'agent-end', 'agent-start', 'agent-end', 'tools']);
  assert.equal(entries[0].single, true);
  eq(entries[0].steps.map((s) => s.id), ['m1']);
  eq(entries[1].agents.map((a) => a.id), [1, 2]);
  eq(entries[1].agents.map((a) => a.tone), ['teal', 'violet']);
  assert.equal(entries[1].agents[0].activity, 'Lecture de a.js');
  eq(entries[1].agents[0].steps.map((s) => s.id), ['t1']);
  eq(entries[1].agents[1].steps, []);
  eq(entries[2].agents.map((a) => a.id), [3]);
  eq(entries[2].agents[0].steps.map((s) => s.id), ['t2', 't3']);
  assert.equal(entries[2].agents[0].status, 'done');
  assert.equal(entries[2].agents[0].endedAt, 23500);
  eq(entries[3].agent.id, 3);
  assert.equal(entries[3].at, 23500);
  assert.equal(entries[3].agent.tone, 'amber');
  eq(entries[4].agents.map((a) => a.id), [4]);
  eq(entries[5].agent.id, 4);
  assert.equal(entries[5].agent.status, 'failed');
  eq(entries[6].steps.map((s) => s.id), ['m2']);
  assert.equal(entries[6].running, true);
});

test('activité : agent synthétique pour un agentId inconnu', () => {
  const steps = [
    { id: 'p1', name: 'read_file', args: { path: 'x' }, state: 'done', startedAt: 100, endedAt: 150, agentId: 9, agent: 'Codeur 9' },
    { id: 'p2', name: 'edit_file', args: { path: 'y' }, state: 'done', startedAt: 200, endedAt: 260, agentId: 9, agent: 'Codeur 9' },
    { id: 'm', name: 'list_directory', args: { path: '.' }, state: 'done', startedAt: 300, endedAt: 310 },
  ];
  const entries = L.activityTimeline(steps, []);
  eq(entries.map((e) => e.kind), ['agent-start', 'agent-end', 'tools']);
  assert.equal(entries[0].agents[0].label, 'Codeur 9');
  assert.equal(entries[0].agents[0].status, 'done');
  assert.equal(entries[0].agents[0].startedAt, 100);
  assert.equal(entries[0].agents[0].endedAt, 260);
  assert.equal(entries[0].agents[0].tone, 'amber');
  eq(entries[0].agents[0].steps.map((s) => s.id), ['p1', 'p2']);
  eq(entries[1].agent.id, 9);
  assert.equal(entries[1].agent.endedAt, 260);
  eq(entries[2].steps.map((s) => s.id), ['m']);
});

test('git : message de commit propre, dépôt GitHub et lien de comparaison', () => {
  assert.equal(L.gitCommitMessage('  Ajoute   le mode  '), 'Ajoute le mode');
  assert.equal(L.gitCommitMessage('a "b" & c | d > e < f ^ g % h `i`', 'Repli'), 'a b c d e f g h i');
  assert.equal(L.gitCommitMessage('   ', 'Repli'), 'Repli');
  assert.equal(L.gitCommitMessage('', ''), 'Update from FS Plus');
  assert.equal(L.gitCommitMessage('x'.repeat(300)).length, 200);
  assert.equal(L.githubRepoFromRemote('https://github.com/extraopaa/fs-plus.git'), 'extraopaa/fs-plus');
  assert.equal(L.githubRepoFromRemote('git@github.com:extraopaa/fs-plus.git'), 'extraopaa/fs-plus');
  assert.equal(L.githubRepoFromRemote('https://gitlab.com/a/b.git'), '');
  assert.equal(L.githubRepoFromRemote(''), '');
  assert.equal(L.compareUrl('https://github.com/a/b.git', 'feature/x'), 'https://github.com/a/b/compare/feature%2Fx?expand=1');
  assert.equal(L.compareUrl('https://github.com/a/b.git', 'HEAD'), '');
  assert.equal(L.compareUrl('https://gitlab.com/a/b', 'main'), '');
});

test('filtres : sans accents ni casse, plusieurs mots, limite', () => {
  assert.equal(L.fold('Été ÀÉÎ'), 'ete aei');
  assert.equal(L.matchesQuery('src/Résumé.md', 'resume'), true);
  assert.equal(L.matchesQuery('src/app.js', 'SRC js'), true);
  assert.equal(L.matchesQuery('src/app.js', 'py'), false);
  assert.equal(L.matchesQuery('src/app.js', '   '), true);
  const paths = ['src/app.js', 'src/Résumé.md', 'docs/guide.md', 'src/util/app.test.js'];
  eq(L.filterPaths(paths, 'resume'), ['src/Résumé.md']);
  eq(L.filterPaths(paths, 'app js'), ['src/app.js', 'src/util/app.test.js']);
  eq(L.filterPaths(paths, ''), paths);
  eq(L.filterPaths(paths, 'zzz'), []);
  eq(L.filterPaths(paths, 'app', 1), ['src/app.js']);
  eq(L.filterPaths(null, 'x'), []);
  eq(L.filterPaths([1, 'a/b', null], ''), ['a/b']);
});

test('correctif texte et liste des fichiers modifiés', () => {
  const lines = [
    [' ', 'ligne'],
    ['-', 'avant'],
    ['+', 'après'],
    ['x', 'ignorée'],
  ];
  assert.equal(
    L.patchText('src\\app.js', lines),
    ['--- a/src/app.js', '+++ b/src/app.js', ' ligne', '-avant', '+après'].join('\n'),
  );
  assert.equal(L.patchText('a.js', []), '');
  assert.equal(L.patchText('a.js', null), '');
  assert.equal(L.patchText('/a.js', [['+', 'x']]), '--- a/a.js\n+++ b/a.js\n+x');
  assert.equal(
    L.changesListText([
      { path: 'src/app.js', state: 'M', added: 3, removed: 1 },
      { path: 'README.md', state: 'U', added: 0, removed: 0 },
      { path: '', state: 'M' },
    ]),
    'M src/app.js (+3 −1)\nU README.md',
  );
  assert.equal(L.changesListText(null), '');
});

test('activité : résumé texte copiable', () => {
  const steps = [
    { id: 's1', name: 'read_file', args: { path: 'a.js' }, state: 'done', startedAt: 1000, endedAt: 1100 },
    { id: 's2', name: 'run_command', args: { command: 'npm test' }, state: 'done', startedAt: 1200, endedAt: 2000 },
    { id: 's3', name: 'edit_file', args: { path: 'b.js' }, state: 'done', startedAt: 2100, endedAt: 2200 },
  ];
  const text = L.activitySummary(steps, [], { fr: true, startedAt: 1000, endedAt: 5000, working: false, now: 9000 });
  assert.equal(
    text,
    [
      "Résumé d'activité FS Plus",
      'A travaillé pendant 4 s',
      '• 3 actions',
      '  – Lecture de a.js',
      '  – Commande : npm test',
      '  – Modification de b.js',
    ].join('\n'),
  );
  const single = L.activitySummary(
    [{ id: 'x', name: 'search_files', args: { query: 'todo' }, state: 'done', startedAt: 1000, endedAt: 1100 }],
    [],
    { fr: false, startedAt: 1000, working: true, now: 4000 },
  );
  assert.equal(single, ['FS Plus activity summary', 'Working for 3 s', '• Searched "todo"'].join('\n'));
  assert.equal(L.activitySummary([], [], {}).includes('Aucune activité.'), true);
  const agents = [{ id: 1, label: 'Codeur 1', status: 'done', startedAt: 1000, endedAt: 3500 }];
  const withAgent = L.activitySummary([], agents, { fr: true });
  assert.match(withAgent, /• Codeur 1 a commencé à travailler/);
  assert.match(withAgent, /• Codeur 1 a terminé · 2 s/);
});
