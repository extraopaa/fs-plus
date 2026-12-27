// Contrôle la logique pure des Colocs, sans l'application :
//   node --test tools/colocs.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../loader/src/work/colocs-core.js', import.meta.url), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const C = sandbox.window.fsColocsCore;
const plain = (value) => JSON.parse(JSON.stringify(value));
const eq = (actual, expected, msg) => assert.deepEqual(plain(actual), expected, msg);

test('constantes et presets : rôles complets et cohérents', () => {
  assert.equal(C.MAX_BOTS, 100);
  assert.equal(C.MAX_MESSAGES, 80);
  assert.equal(C.TONES.length, 6);
  assert.equal(C.EMOJIS.length, 24);
  assert.equal(C.NAMES.length, 40);
  assert.equal(C.PRESETS.length, 8);
  const ids = C.PRESETS.map((p) => p.id);
  eq(ids, ['assistant', 'codeur', 'testeur', 'redacteur', 'chercheur', 'prof', 'traducteur', 'planificateur']);
  for (const preset of C.PRESETS) {
    assert.ok(preset.label && preset.role && preset.hint && preset.instructions, preset.id);
    assert.ok(C.EMOJIS.includes(preset.emoji), preset.id);
    assert.ok(C.TONES.includes(preset.tone), preset.id);
    assert.equal(typeof preset.tools.edit, 'boolean');
    assert.equal(typeof preset.tools.run, 'boolean');
  }
  const byId = Object.fromEntries(C.PRESETS.map((p) => [p.id, p]));
  eq(byId.codeur.tools, { edit: true, run: false });
  eq(byId.testeur.tools, { edit: false, run: true });
  eq(byId.redacteur.tools, { edit: true, run: false });
  eq(byId.assistant.tools, { edit: false, run: false });
  eq(byId.chercheur.tools, { edit: false, run: false });
});

test('randomName : prénom libre, puis Coloc N', () => {
  const name = C.randomName([]);
  assert.ok(C.NAMES.includes(name));
  const taken = C.NAMES.slice(0, 39);
  assert.equal(C.randomName(taken), C.NAMES[39]);
  const objects = C.NAMES.slice(0, 39).map((n) => ({ name: n }));
  assert.equal(C.randomName(objects), C.NAMES[39]);
  assert.equal(C.randomName(C.NAMES), 'Coloc 1');
  assert.equal(C.randomName([...C.NAMES, 'Coloc 1']), 'Coloc 2');
  // Insensible à la casse et aux espaces.
  assert.equal(C.randomName([...C.NAMES.slice(0, 39).map((n) => ` ${n.toLowerCase()} `)]), C.NAMES[39]);
});

test('normalizeProfile : valeurs par défaut, bornes et validation', () => {
  eq(C.normalizeProfile(null), {
    name: 'Coloc',
    role: 'Assistant',
    emoji: '🤖',
    tone: 'teal',
    instructions: '',
    tools: { edit: false, run: false },
  });
  eq(C.normalizeProfile({ tools: 'oui' }).tools, { edit: false, run: false });
  const p = C.normalizeProfile({
    name: '  Léa   la   douée  ',
    role: '  Développeuse\nweb ',
    emoji: '🦊',
    tone: 'pink',
    instructions: '  Sois précise.  ',
    tools: { edit: 1, run: 0 },
  });
  eq(p, {
    name: 'Léa la douée',
    role: 'Développeuse web',
    emoji: '🦊',
    tone: 'pink',
    instructions: 'Sois précise.',
    tools: { edit: true, run: false },
  });
  const bad = C.normalizeProfile({ emoji: '💩', tone: 'noir', name: 'x'.repeat(80), role: 'y'.repeat(80), instructions: 'z'.repeat(2100) });
  assert.equal(bad.emoji, '🤖');
  assert.equal(bad.tone, 'teal');
  assert.equal(bad.name.length, C.MAX_NAME);
  assert.equal(bad.role.length, C.MAX_ROLE);
  assert.equal(bad.instructions.length, C.MAX_INSTRUCTIONS);
});

test('createProfile : identifiant unique, date et prénom automatique', () => {
  const a = C.createProfile({ role: 'Testeur', emoji: '🧪', tone: 'amber', tools: { run: true } });
  assert.match(a.id, /^c[0-9a-z]+$/);
  assert.equal(a.role, 'Testeur');
  assert.equal(a.emoji, '🧪');
  assert.equal(a.tone, 'amber');
  eq(a.tools, { edit: false, run: true });
  assert.ok(C.NAMES.includes(a.name));
  assert.ok(Number.isFinite(a.createdAt));
  const b = C.createProfile({ name: 'Nina' }, [a]);
  assert.equal(b.name, 'Nina');
  assert.notEqual(a.id, b.id);
  const c = C.createProfile({}, [a, b]);
  assert.ok(C.NAMES.includes(c.name));
  assert.ok(c.name !== 'Nina' && c.name !== a.name);
});

test('outils autorisés et approbation', () => {
  eq(C.allowedTools({ tools: { edit: false, run: false } }), ['list_directory', 'read_file', 'search_files']);
  eq(C.allowedTools({ tools: { edit: true, run: false } }), [
    'list_directory', 'read_file', 'search_files', 'edit_file', 'write_file',
  ]);
  eq(C.allowedTools({ tools: { edit: false, run: true } }), [
    'list_directory', 'read_file', 'search_files', 'run_command',
  ]);
  eq(C.allowedTools({ tools: { edit: true, run: true } }), [
    'list_directory', 'read_file', 'search_files', 'edit_file', 'write_file', 'run_command',
  ]);
  eq(C.allowedTools(null), ['list_directory', 'read_file', 'search_files']);
  for (const name of ['edit_file', 'write_file', 'run_command']) assert.equal(C.needsApproval(name), true, name);
  for (const name of ['read_file', 'list_directory', 'search_files', 'autre']) assert.equal(C.needsApproval(name), false, name);
});

test('familles et cibles des actions', () => {
  eq(C.stepFamily('read_file'), 'read');
  eq(C.stepFamily('list_directory'), 'read');
  eq(C.stepFamily('search_files'), 'search');
  eq(C.stepFamily('edit_file'), 'edit');
  eq(C.stepFamily('write_file'), 'edit');
  eq(C.stepFamily('run_command'), 'run');
  eq(C.stepFamily('inconnu'), 'other');
  assert.equal(C.stepTarget('read_file', { path: ' src/app.js ' }), 'src/app.js');
  assert.equal(C.stepTarget('run_command', { command: 'npm   test\n--watch' }), 'npm test --watch');
  assert.equal(C.stepTarget('run_command', { command: 'echo ok', path: 'ignoré' }), 'ignoré');
  assert.equal(C.stepTarget('search_files', { query: '  bouton  ' }), 'bouton');
  assert.equal(C.stepTarget('read_file', {}), '');
  assert.equal(C.stepTarget('read_file', null), '');
});

test('toolLabel : libellés français et anglais, cible coupée', () => {
  assert.equal(C.toolLabel('read_file', { path: 'app.js' }), 'Lecture de app.js');
  assert.equal(C.toolLabel('read_file', { path: 'app.js' }, false), 'Read app.js');
  assert.equal(C.toolLabel('list_directory', { path: 'src' }), 'Liste src');
  assert.equal(C.toolLabel('list_directory', { path: 'src' }, false), 'Listed src');
  assert.equal(C.toolLabel('search_files', { query: 'bouton' }), 'Recherche « bouton »');
  assert.equal(C.toolLabel('search_files', { query: 'bouton' }, false), 'Searched "bouton"');
  assert.equal(C.toolLabel('edit_file', { path: 'a.ts' }), 'Modification de a.ts');
  assert.equal(C.toolLabel('edit_file', { path: 'a.ts' }, false), 'Edited a.ts');
  assert.equal(C.toolLabel('write_file', { path: 'b.md' }), 'Écriture de b.md');
  assert.equal(C.toolLabel('write_file', { path: 'b.md' }, false), 'Wrote b.md');
  assert.equal(C.toolLabel('run_command', { command: 'npm test' }), 'Commande : npm test');
  assert.equal(C.toolLabel('run_command', { command: 'npm test' }, false), 'Ran: npm test');
  assert.equal(C.toolLabel('autre', { query: 'x' }), 'autre x');
  assert.equal(C.toolLabel('read_file', {}), 'Lecture de …');
  const long = 'a'.repeat(120);
  assert.equal(C.toolLabel('read_file', { path: long }), `Lecture de ${'a'.repeat(90)}\n…`);
});

test('historyText : messages parlants, ordre et limite', () => {
  const messages = [
    { role: 'user', text: 'Bonjour   Léa' },
    { role: 'tool', name: 'read_file', label: 'Lecture de a.js', text: '' },
    { role: 'assistant', text: 'Salut !' },
    { role: 'user', text: '   ' },
    { role: 'assistant', text: 'Je   lis\nle fichier.' },
  ];
  assert.equal(C.historyText(messages), 'User: Bonjour Léa\nAssistant: Salut !\nAssistant: Je lis le fichier.');
  const limited = C.historyText(messages, 40);
  assert.ok(limited.length <= 41, limited);
  assert.ok(limited.endsWith('le fichier.'), limited);
  assert.equal(C.historyText([]), '');
  assert.equal(C.historyText(null), '');
});

test('buildPrompt : identité, rôle, outils, dossier, historique et message', () => {
  const profile = C.normalizeProfile({
    name: 'Léa',
    role: 'Développeuse',
    instructions: 'Tu fais des changements ciblés.',
    tools: { edit: true, run: false },
  });
  const prompt = C.buildPrompt(profile, 'User: Salut\nAssistant: Bonjour', 'Corrige a.js', 'D:\\projet');
  assert.match(prompt, /^You are Léa, one of the user's Colocs: a personal AI agent inside FS Plus for FranceStudent IA\./);
  assert.match(prompt, /Role: Développeuse\./);
  assert.match(prompt, /Instructions and personality: Tu fais des changements ciblés\./);
  const toolsLine = prompt.split('\n').find((line) => line.startsWith('Tools available to you:'));
  assert.equal(
    toolsLine,
    'Tools available to you: list_directory, read_file, search_files, edit_file, write_file.',
  );
  assert.match(prompt, /approval in the chat/);
  assert.match(prompt, /Project folder: D:\\projet\. Use relative paths inside the project\./);
  assert.match(prompt, /Conversation so far:\nUser: Salut\nAssistant: Bonjour/);
  assert.match(prompt, /New message from the user:\nCorrige a\.js$/);
  assert.match(prompt, /reply in the user's language/);

  const readonly = C.normalizeProfile({ name: 'Nina', role: 'Prof', instructions: '', tools: { edit: false, run: false } });
  const light = C.buildPrompt(readonly, '', 'Explique les fractions');
  const line = light.split('\n').find((l) => l.startsWith('Tools available to you:'));
  assert.equal(line, 'Tools available to you: list_directory, read_file, search_files.');
  assert.doesNotMatch(light, /Project folder:/);
  assert.doesNotMatch(light, /Conversation so far:/);
  assert.match(light, /New message from the user:\nExplique les fractions$/);

  const runner = C.normalizeProfile({ name: 'Tom', role: 'Testeur', tools: { edit: false, run: true } });
  const runLine = C.buildPrompt(runner, '', 'Lance les tests').split('\n').find((l) => l.startsWith('Tools available to you:'));
  assert.equal(runLine, 'Tools available to you: list_directory, read_file, search_files, run_command.');
});

test('trimMessages : nombre, rôles et coupures', () => {
  const many = Array.from({ length: 125 }, (_, i) => ({ id: `m${i}`, role: i % 2 ? 'assistant' : 'user', text: `message ${i}`, at: i }));
  const kept = C.trimMessages(many);
  assert.equal(kept.length, C.MAX_MESSAGES);
  assert.equal(kept[0].id, 'm45');
  assert.equal(kept[kept.length - 1].id, 'm124');
  const cleaned = C.trimMessages([
    null,
    { id: 'u', role: 'user', text: 'x'.repeat(C.MAX_TEXT + 50), at: '12' },
    { id: 't', role: 'tool', name: 'run_command', label: 'Commande : x', state: 'inconnu', output: 'o'.repeat(C.MAX_TOOL_OUTPUT + 10), text: '' },
    { id: 'b', role: 'autre', text: 'bonjour' },
  ]);
  assert.equal(cleaned.length, 3);
  assert.equal(cleaned[0].role, 'user');
  assert.equal(cleaned[0].at, 12);
  assert.equal(cleaned[0].text.length, C.MAX_TEXT + 2);
  assert.equal(cleaned[1].role, 'tool');
  assert.equal(cleaned[1].state, 'done');
  assert.equal(cleaned[1].output.length, C.MAX_TOOL_OUTPUT + 2);
  assert.equal(cleaned[1].label, 'Commande : x');
  assert.equal(cleaned[2].role, 'assistant');
  assert.equal(cleaned[2].at, 0);
  eq(C.trimMessages(null), []);
});

test('lastPreview : dernier message parlant sur une ligne', () => {
  const long = `${'mot '.repeat(30)}fin`;
  const messages = [
    { role: 'user', text: 'Premier' },
    { role: 'assistant', text: 'Réponse\nsur   deux lignes' },
    { role: 'tool', name: 'read_file', text: 'outil ignoré' },
  ];
  assert.equal(C.lastPreview(messages), 'Réponse sur deux lignes');
  assert.equal(C.lastPreview([{ role: 'assistant', text: long }]), `${long.replace(/\s+/g, ' ').slice(0, 80)}…`);
  assert.equal(C.lastPreview([{ role: 'user', text: '   ' }]), '');
  assert.equal(C.lastPreview([]), '');
  assert.equal(C.lastPreview(null), '');
});

test('parseSseBlock : données JSON sur une ou plusieurs lignes', () => {
  eq(C.parseSseBlock('event: message\ndata: {"type":"completed","message":{"content":"ok"}}\n\n'), {
    type: 'completed',
    message: { content: 'ok' },
  });
  eq(C.parseSseBlock('data: {"a":\ndata: 1}\n'), { a: 1 });
  assert.equal(C.parseSseBlock('data: pas du json'), null);
  assert.equal(C.parseSseBlock('event: ping\n\n'), null);
  assert.equal(C.parseSseBlock(''), null);
  assert.equal(C.parseSseBlock(null), null);
});

test('parseMarkdown : titres, paragraphes, code, listes, citations', () => {
  const md = [
    '# Titre',
    '',
    'Un paragraphe',
    'sur deux lignes.',
    '',
    '```js',
    'const a = 1;',
    'console.log(a);',
    '```',
    '',
    '- un',
    '- deux',
    '',
    '1. premier',
    '2. second',
    '',
    '> une citation',
    '> sur deux lignes',
    '',
    '## Sous-titre',
    'Dernier texte.',
  ].join('\r\n');
  eq(C.parseMarkdown(md), [
    { type: 'heading', level: 1, text: 'Titre' },
    { type: 'paragraph', text: 'Un paragraphe\nsur deux lignes.' },
    { type: 'code', lang: 'js', text: 'const a = 1;\nconsole.log(a);' },
    { type: 'list', ordered: false, items: ['un', 'deux'] },
    { type: 'list', ordered: true, items: ['premier', 'second'] },
    { type: 'quote', text: 'une citation\nsur deux lignes' },
    { type: 'heading', level: 2, text: 'Sous-titre' },
    { type: 'paragraph', text: 'Dernier texte.' },
  ]);
  eq(C.parseMarkdown(''), []);
  eq(C.parseMarkdown('```\ncode sans langue\n```'), [{ type: 'code', lang: '', text: 'code sans langue' }]);
});

test('parseInline : texte, gras, italique, code et liens sûrs', () => {
  eq(C.parseInline('Bonjour **toi** et `code` !'), [
    { type: 'text', text: 'Bonjour ' },
    { type: 'bold', text: 'toi' },
    { type: 'text', text: ' et ' },
    { type: 'code', text: 'code' },
    { type: 'text', text: ' !' },
  ]);
  eq(C.parseInline('Un *mot* et _deux_'), [
    { type: 'text', text: 'Un ' },
    { type: 'italic', text: 'mot' },
    { type: 'text', text: ' et ' },
    { type: 'italic', text: 'deux' },
  ]);
  eq(C.parseInline('Voir [le site](https://example.com/a?b=1) maintenant'), [
    { type: 'text', text: 'Voir ' },
    { type: 'link', text: 'le site', href: 'https://example.com/a?b=1' },
    { type: 'text', text: ' maintenant' },
  ]);
  const unsafe = C.parseInline('Lien [piège](javascript:alert(1)) ici');
  assert.equal(unsafe.some((t) => t.type === 'link'), false);
  assert.equal(unsafe.map((t) => t.text).join(''), 'Lien [piège](javascript:alert(1)) ici');
  eq(C.parseInline(''), []);
  eq(C.parseInline(null), []);
  eq(C.parseInline('a * b * c'), [{ type: 'text', text: 'a * b * c' }]);
  eq(C.parseInline('fichier snake_case.js'), [{ type: 'text', text: 'fichier snake_case.js' }]);
});
