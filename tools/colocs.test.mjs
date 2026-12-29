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
const eq = (actual, expected, msg) => assert.deepEqual(plain(actual), expected, msg || 'valeurs différentes');

const READY_IDS = [
  'assistant', 'inbox', 'research', 'coder', 'community', 'social', 'ops', 'writer', 'editor',
  'checker', 'analyst', 'meeting-notes', 'travel', 'study', 'humanizer', 'design-critic',
  'call-coach', 'plant-care',
];
const READY_NAMES = [
  'Assistant', 'Inbox', 'Scout', 'Dev', 'Watch', 'Buzz', 'Ops', 'Quill', 'Nib', 'Vera',
  'Sigma', 'Minutes', 'Atlas', 'Sage', 'Echo', 'Lens', 'Coach', 'Fern',
];
const MODEL_IDS = [-1002, -1001, -1003, -1004, -1005, -1006, -1007, -1008, -2002, -2001, -2004, -2003, -2005, -4003];

test('constantes : bornes, tons, emojis et prénoms', () => {
  assert.equal(C.MAX_BOTS, 100);
  assert.equal(C.MAX_MESSAGES, 80);
  assert.equal(C.MAX_TEXT, 12000);
  assert.equal(C.MAX_TOOL_OUTPUT, 3000);
  assert.equal(C.MAX_NAME, 40);
  assert.equal(C.MAX_ROLE, 60);
  assert.equal(C.MAX_INSTRUCTIONS, 2000);
  assert.equal(C.MAX_MEMORY, 4000);
  assert.equal(C.MAX_GRANTS, 40);
  assert.equal(C.MAX_GROUP_MEMBERS, 12);
  assert.equal(C.MAX_GROUPS, 50);
  assert.equal(C.MAX_ATTACHMENTS, 10);
  assert.equal(C.MAX_FILE_SIZE, 25 * 1024 * 1024);
  assert.equal(C.CHIEF_ID, 'chief');
  eq(C.TONES, ['teal', 'violet', 'amber', 'sky', 'orange', 'pink']);
  assert.equal(C.EMOJIS.length, 39);
  assert.equal(new Set(C.EMOJIS).size, C.EMOJIS.length);
  assert.equal(C.NAMES.length, 40);
});

test('presets : les 18 vrais bots OpenMausBot adaptés en français, 3 modèles FS Plus et 4 modèles Roblox', () => {
  assert.equal(C.PRESETS.length, 25);
  eq(C.PRESETS.slice(0, 18).map((p) => p.id), READY_IDS);
  eq(C.PRESETS.slice(0, 18).map((p) => p.label), READY_NAMES);
  eq(C.PRESETS.slice(18, 21).map((p) => p.id), ['revisions', 'emploi', 'budget']);
  eq(C.PRESETS.slice(18, 21).map((p) => p.label), ['Révisions', 'Emploi', 'Budget']);
  eq(C.PRESETS.slice(21).map((p) => p.id), ['roblox-script', 'roblox-build', 'roblox-ui', 'roblox-qa']);
  eq(C.PRESETS.slice(21).map((p) => p.label), ['Luau', 'Brick', 'Pixel', 'Playtest']);
  eq(C.CATEGORIES.map((c) => c.id), ['everyday', 'work', 'writing', 'design', 'sales', 'personal', 'roblox']);
  for (const cat of C.CATEGORIES) assert.ok(cat.label && cat.labelEn, cat.id);
  const catIds = new Set(C.CATEGORIES.map((c) => c.id));
  const forbidden = /(gmail|notion|slack|postiz|google calendar|discord|figma|hubspot|linear|gong|integrationlist|coordinate_bots|start_thread|attach_file|list_bots)/i;
  for (const preset of C.PRESETS) {
    assert.ok(preset.role && preset.hint, preset.id);
    assert.ok(catIds.has(preset.category), `${preset.id}: catégorie`);
    assert.ok(C.EMOJIS.includes(preset.emoji), `${preset.id}: emoji`);
    assert.ok(C.TONES.includes(preset.tone), `${preset.id}: tone`);
    assert.ok(preset.instructions.length >= 300 && preset.instructions.length <= 1200, `${preset.id}: ${preset.instructions.length}`);
    assert.equal(forbidden.test(preset.instructions), false, `${preset.id}: connecteur externe`);
    assert.equal(typeof preset.tools.edit, 'boolean', preset.id);
    assert.equal(typeof preset.tools.run, 'boolean', preset.id);
    assert.equal(preset.tryAsking.length, 3, preset.id);
    for (const ask of preset.tryAsking) {
      assert.ok(typeof ask.fr === 'string' && ask.fr.trim().length > 5, preset.id);
      assert.ok(typeof ask.en === 'string' && ask.en.trim().length > 5, preset.id);
    }
  }
  const byId = Object.fromEntries(C.PRESETS.map((p) => [p.id, p]));
  eq(byId.assistant.tools, { edit: true, run: true });
  eq(byId.coder.tools, { edit: true, run: true });
  eq(byId.writer.tools, { edit: true, run: false });
  eq(byId.research.tools, { edit: false, run: false });
  eq(byId.checker.category, 'writing');
  eq(byId['plant-care'].category, 'personal');
  eq(byId['call-coach'].category, 'sales');
  eq(byId['design-critic'].category, 'design');
  for (const id of ['roblox-script', 'roblox-build', 'roblox-ui', 'roblox-qa']) {
    assert.equal(byId[id].category, 'roblox', id);
  }
  eq(byId['roblox-script'].tools, { edit: true, run: true });
  eq(byId['roblox-build'].tools, { edit: false, run: false });
  eq(byId['roblox-ui'].tools, { edit: false, run: false });
  eq(byId['roblox-qa'].tools, { edit: false, run: false });
  // Fidélité minimale aux rôles upstream.
  assert.match(byId.coder.instructions, /tests/);
  assert.match(byId.checker.instructions, /valide/i);
  assert.match(byId.study.instructions, /apprendre/i);
  assert.match(byId['meeting-notes'].instructions, /Décisions/);
  assert.match(byId.travel.instructions, /réserve/i);
});

test('presets : recherche par id et par catégorie, équipe conseillée', () => {
  assert.equal(C.presetById('coder').label, 'Dev');
  assert.equal(C.presetById('inconnu'), null);
  assert.equal(C.presetsIn('writing').map((p) => p.id).join(','), 'writer,editor,checker,humanizer');
  assert.equal(C.presetsIn('everyday').map((p) => p.id).join(','), 'assistant,research,revisions');
  assert.equal(C.presetsIn('all').length, 25);
  assert.equal(C.presetsIn('').length, 25);
  assert.equal(C.presetsIn(undefined).length, 25);
  assert.equal(C.presetsIn('roblox').map((p) => p.id).join(','), 'roblox-script,roblox-build,roblox-ui,roblox-qa');
  assert.equal(C.presetById('revisions').category, 'everyday');
  assert.equal(C.presetById('emploi').category, 'work');
  assert.equal(C.presetById('budget').category, 'personal');
  eq(C.TEAM_PRESETS, ['research', 'writer', 'checker', 'coder', 'ops']);
  for (const id of C.TEAM_PRESETS) assert.ok(C.presetById(id), id);
  eq(C.ROBLOX_TEAM_PRESETS, ['roblox-script', 'roblox-build', 'roblox-ui', 'roblox-qa']);
  eq(C.TEAM_TEMPLATES.map((tpl) => tpl.id), ['general', 'roblox']);
  for (const tpl of C.TEAM_TEMPLATES) {
    assert.ok(tpl.label && tpl.labelEn && tpl.hint, tpl.id);
    assert.ok(tpl.presets.length >= 4, tpl.id);
    for (const id of tpl.presets) assert.ok(C.presetById(id), `${tpl.id}: ${id}`);
  }
  eq(C.teamTemplateById('roblox').presets, ['roblox-script', 'roblox-build', 'roblox-ui', 'roblox-qa']);
  eq(C.teamTemplateById('general').presets, ['research', 'writer', 'checker', 'coder', 'ops']);
  eq(C.teamTemplateById('inconnu').id, 'general');
  eq(C.teamTemplateById().id, 'general');
});

test('modèles : catalogue réel des 14 modèles FranceStudent IA', () => {
  assert.equal(C.MODELS.length, 14);
  assert.equal(C.DEFAULT_MODEL, -1002);
  eq(C.MODELS.map((m) => m.id), MODEL_IDS);
  assert.equal(new Set(C.MODELS.map((m) => m.id)).size, 14);
  assert.equal(new Set(C.MODELS.map((m) => m.apiId)).size, 14);
  assert.equal(C.modelById(-1002).label, 'GPT 6 Luna');
  assert.equal(C.modelById(-2005).apiId, 'claude-sonnet-5-6');
  assert.equal(C.modelById(-4003).label, 'Ministral 3 14B');
  assert.equal(C.modelById('-2001').label, 'Claude Opus 5.5');
  assert.equal(C.modelById(' -1003 ').label, 'GPT 6.1 Sol');
  for (const bad of [null, undefined, '', 0, '0', true, false, -9999, 'abc', '1002']) {
    assert.equal(C.modelById(bad), null, String(bad));
  }
});

test('modèles : libellés, groupes par fournisseur et choix effectif', () => {
  assert.equal(C.modelLabel(-1002), 'GPT 6 Luna');
  assert.equal(C.modelLabel('-2005'), 'Claude Sonnet 5.6');
  assert.equal(C.modelLabel(-9999), 'Modèle -9999');
  assert.equal(C.modelLabel(0), '');
  assert.equal(C.modelLabel(null), '');
  eq(C.PROVIDER_LABELS, { openai: 'OpenAI', anthropic: 'Anthropic', autres: 'Autres' });
  const groups = C.modelGroups();
  eq(groups.map((g) => g.id), ['openai', 'anthropic', 'autres']);
  eq(groups.map((g) => g.label), ['OpenAI', 'Anthropic', 'Autres']);
  eq(groups.map((g) => g.models.length), [8, 5, 1]);
  assert.ok(groups.every((g) => g.models.every((m) => m.provider === g.id)));
  // Le modèle choisi pour le coloc passe avant celui de l'application.
  assert.equal(C.resolveModel(-2005, -1002), -2005);
  assert.equal(C.resolveModel('-1008', -2005), -1008);
  assert.equal(C.resolveModel(0, -1001), -1001);
  assert.equal(C.resolveModel(0, 0), -1002);
  assert.equal(C.resolveModel(-9999, 'x'), -1002);
  assert.equal(C.resolveModel(null, undefined), -1002);
});

test('modèles : outils seulement avec OpenAI et Anthropic', () => {
  assert.equal(C.supportsTools(-1002), true);
  assert.equal(C.supportsTools(-2005), true);
  assert.equal(C.supportsTools(-4003), false);
  assert.equal(C.supportsTools(-9999), false);
  const full = { tools: { edit: true, run: true } };
  eq(C.toolsFor(full, -1002), [
    'list_directory', 'read_file', 'search_files', 'edit_file', 'write_file', 'run_command',
  ]);
  eq(C.toolsFor(full, -2001), [
    'list_directory', 'read_file', 'search_files', 'edit_file', 'write_file', 'run_command',
  ]);
  eq(C.toolsFor(full, -4003), []);
  eq(C.toolsFor(full, -9999), []);
  eq(C.toolsFor({ tools: { edit: false, run: false } }, -1002), ['list_directory', 'read_file', 'search_files']);
});

test('Colocs : Chief of Staff intégré, marqué et non confondu avec un coloc', () => {
  const chief = C.createChief();
  assert.equal(chief.id, 'chief');
  assert.equal(chief.name, 'Colocs');
  assert.equal(chief.role, 'Chief of Staff');
  assert.equal(chief.chief, true);
  assert.equal(chief.emoji, '🫂');
  assert.equal(chief.tone, 'amber');
  assert.ok(C.EMOJIS.includes(chief.emoji));
  assert.ok(C.TONES.includes(chief.tone));
  eq(chief.tools, { edit: true, run: true });
  assert.equal(chief.model, 0);
  assert.equal(chief.access, 'ask');
  assert.equal(chief.memory, '');
  eq(chief.grants, []);
  assert.equal(chief.presetId, '');
  assert.ok(chief.instructions.length > 200);
  assert.match(chief.instructions, /Chief of Staff/);
  assert.ok(Number.isFinite(chief.createdAt));
  assert.equal(C.isChief(chief), true);
  assert.equal(C.isChief(C.normalizeProfile(chief)), true);
  assert.equal(C.isChief(C.normalizeProfile({ name: 'Léa' })), false);
  assert.equal(C.isChief(null), false);
  assert.equal(C.isChief(undefined), false);
  assert.equal(C.normalizeProfile({ name: 'Léa', chief: 'oui' }).chief, true);
});

test('normalizeProfile : ancien Chief of Staff renommé Colocs', () => {
  const old = C.normalizeProfile({
    name: 'MausBot',
    role: 'Chief of Staff',
    emoji: '🐭',
    chief: true,
    instructions: 'Tu es MausBot, le Chief of Staff. Suite des consignes.',
  });
  assert.equal(old.name, 'Colocs');
  assert.equal(old.emoji, '🫂');
  assert.match(old.instructions, /^Tu es Colocs, le Chief of Staff\. Suite des consignes\.$/);
  assert.doesNotMatch(old.instructions, /MausBot/);
  assert.equal(C.normalizeProfile({ name: 'MausBot', role: 'Libre' }).name, 'MausBot');
});

test('normalizeProfile : valeurs par défaut et compatibilité avec les anciens profils', () => {
  eq(C.normalizeProfile(null), {
    name: 'Coloc',
    role: 'Assistant',
    emoji: '🤖',
    tone: 'teal',
    instructions: '',
    tools: { edit: false, run: false },
    model: 0,
    memory: '',
    access: 'ask',
    grants: [],
    chief: false,
    presetId: '',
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
    model: 0,
    memory: '',
    access: 'ask',
    grants: [],
    chief: false,
    presetId: '',
  });
  const bad = C.normalizeProfile({
    emoji: '💩',
    tone: 'noir',
    name: 'x'.repeat(80),
    role: 'y'.repeat(80),
    instructions: 'z'.repeat(2100),
    memory: 'm'.repeat(C.MAX_MEMORY + 50),
    model: -123,
    access: 'root',
    presetId: 'Mon Bot !',
  });
  assert.equal(bad.emoji, '🤖');
  assert.equal(bad.tone, 'teal');
  assert.equal(bad.name.length, C.MAX_NAME);
  assert.equal(bad.role.length, C.MAX_ROLE);
  assert.equal(bad.instructions.length, C.MAX_INSTRUCTIONS);
  assert.equal(bad.memory.length, C.MAX_MEMORY);
  assert.equal(bad.model, 0);
  assert.equal(bad.access, 'ask');
  assert.equal(bad.presetId, '');
});

test('normalizeProfile : modèle, mémoire, accès, autorisations et modèle de bot', () => {
  const p = C.normalizeProfile({
    name: 'Scout',
    model: '-2005',
    memory: '  Aime les sources.  ',
    access: 'full',
    grants: [' edit_files ', 'edit_files', 42, '', '  run:npm   test ', 'x'.repeat(300)],
    presetId: 'research',
  });
  assert.equal(p.model, -2005);
  assert.equal(p.memory, 'Aime les sources.');
  assert.equal(p.access, 'full');
  eq(p.grants, ['edit_files', 'run:npm test', 'x'.repeat(240)]);
  assert.equal(p.presetId, 'research');
  assert.equal(C.normalizeProfile({ grants: 'oui' }).grants.length, 0);
  assert.equal(C.normalizeProfile({ access: 'full' }).access, 'full');
  const many = Array.from({ length: 60 }, (_, i) => `run:cmd${i}`);
  eq(C.normalizeProfile({ grants: many }).grants.length, C.MAX_GRANTS);
  eq(C.normalizeProfile({ grants: many }).grants[0], 'run:cmd0');
  eq(C.normalizeProfile({ grants: many }).grants[39], 'run:cmd39');
});

test('createProfile : identifiant unique, date, prénom automatique et nouveaux champs', () => {
  const a = C.createProfile({
    role: 'Testeur',
    emoji: '🧪',
    tone: 'amber',
    tools: { run: true },
    model: -2005,
    memory: 'Note',
    access: 'full',
    grants: ['edit_files'],
    presetId: 'coder',
  });
  assert.match(a.id, /^c[0-9a-z]+$/);
  assert.equal(a.role, 'Testeur');
  assert.equal(a.emoji, '🧪');
  assert.equal(a.tone, 'amber');
  eq(a.tools, { edit: false, run: true });
  assert.equal(a.model, -2005);
  assert.equal(a.memory, 'Note');
  assert.equal(a.access, 'full');
  eq(a.grants, ['edit_files']);
  assert.equal(a.presetId, 'coder');
  assert.ok(C.NAMES.includes(a.name));
  assert.ok(Number.isFinite(a.createdAt));
  const b = C.createProfile({ name: 'Nina' }, [a]);
  assert.equal(b.name, 'Nina');
  assert.notEqual(a.id, b.id);
  const c = C.createProfile({}, [a, b]);
  assert.ok(C.NAMES.includes(c.name));
  assert.ok(c.name !== 'Nina' && c.name !== a.name);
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
  assert.equal(C.randomName([...C.NAMES.slice(0, 39).map((n) => ` ${n.toLowerCase()} `)]), C.NAMES[39]);
});

test('outils autorisés : lecture toujours là, édition et commandes selon le profil', () => {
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
});

test('approbations : clés de grant, « Toujours autoriser » et accès complet', () => {
  assert.equal(C.grantKey('edit_file', { path: 'a.js' }), 'edit_files');
  assert.equal(C.grantKey('write_file', { path: 'b.md' }), 'edit_files');
  assert.equal(C.grantKey('run_command', { command: 'npm   test\n--watch' }), 'run:npm test --watch');
  assert.equal(C.grantKey('run_command', { command: '   ' }), '');
  assert.equal(C.grantKey('run_command', {}), '');
  assert.equal(C.grantKey('read_file', { path: 'a' }), 'read_file');

  for (const name of ['edit_file', 'write_file', 'run_command']) assert.equal(C.needsApproval(name), true, name);
  for (const name of ['read_file', 'list_directory', 'search_files', 'autre']) assert.equal(C.needsApproval(name), false, name);

  const ask = C.normalizeProfile({ tools: { edit: true, run: true } });
  assert.equal(C.needsApproval('edit_file', ask, { path: 'a.js' }), true);
  assert.equal(C.needsApproval('run_command', ask, { command: 'npm test' }), true);
  assert.equal(C.needsApproval('read_file', ask, { path: 'a.js' }), false);

  const full = C.normalizeProfile({ tools: { edit: true, run: true }, access: 'full' });
  assert.equal(C.needsApproval('edit_file', full, { path: 'a.js' }), false);
  assert.equal(C.needsApproval('write_file', full, { path: 'b.md' }), false);
  assert.equal(C.needsApproval('run_command', full, { command: 'rm -rf build' }), false);

  const edited = C.normalizeProfile({ tools: { edit: true, run: true }, grants: ['edit_files'] });
  assert.equal(C.isGranted(edited, 'edit_file', { path: 'a.js' }), true);
  assert.equal(C.isGranted(edited, 'write_file', { path: 'b.md' }), true);
  assert.equal(C.isGranted(edited, 'run_command', { command: 'npm test' }), false);
  assert.equal(C.needsApproval('edit_file', edited, { path: 'a.js' }), false);
  assert.equal(C.needsApproval('write_file', edited, { path: 'b.md' }), false);
  assert.equal(C.needsApproval('run_command', edited, { command: 'npm test' }), true);

  const ran = C.normalizeProfile({ grants: ['run:npm test'] });
  assert.equal(C.needsApproval('run_command', ran, { command: 'npm  test' }), false);
  assert.equal(C.needsApproval('run_command', ran, { command: 'npm publish' }), true);
  assert.equal(C.isGranted(ran, 'run_command', { command: '' }), false);
  assert.equal(C.isGranted(null, 'edit_file', {}), false);
});

test('addGrant : nouveau tableau sans mutation, unique et borné', () => {
  const base = C.normalizeProfile({ grants: ['edit_files'] });
  const next = C.addGrant(base, 'run_command', { command: 'npm test' });
  eq(next, ['edit_files', 'run:npm test']);
  eq(base.grants, ['edit_files']);
  eq(C.addGrant(base, 'edit_file', { path: 'x' }), ['edit_files']);
  eq(C.addGrant(base, 'run_command', { command: '' }), ['edit_files']);
  let profile = C.normalizeProfile({});
  for (let i = 0; i < 45; i++) profile = C.normalizeProfile({ grants: C.addGrant(profile, 'run_command', { command: `cmd${i}` }) });
  assert.equal(profile.grants.length, C.MAX_GRANTS);
  assert.equal(profile.grants[0], 'run:cmd5');
  assert.equal(profile.grants[39], 'run:cmd44');
  eq(C.addGrant(profile, 'run_command', { command: 'cmd44' }).length, 40);
  const extended = C.normalizeProfile({ grants: C.addGrant(profile, 'edit_file', {}) });
  assert.equal(extended.grants.length, C.MAX_GRANTS);
  assert.equal(extended.grants[0], 'run:cmd6');
  assert.equal(extended.grants[39], 'edit_files');
});

test('mémoire : extraction des lignes [memoire] hors blocs de code', () => {
  const out = C.extractMemory('Bonjour.\n[memoire] Hugo préfère le chocolat\nSuite du texte.\n[mémoire] "- Aime les tests courts"\n');
  eq(out.notes, ['Hugo préfère le chocolat', 'Aime les tests courts']);
  assert.equal(out.text, 'Bonjour.\nSuite du texte.');
  const multi = C.extractMemory('a\n\n[memoire] note 1\n[memoire] note 1\nb');
  eq(multi.notes, ['note 1']);
  assert.equal(multi.text, 'a\n\nb');
  eq(C.extractMemory('a\n\n\n\nb\n[memoire]   \n'), { text: 'a\n\nb', notes: [] });
  // Dans un bloc de code, le marqueur reste intact.
  const code = 'Exemple :\n```\n[memoire] pas une note\n```\n[memoire] vraie note';
  const fenced = C.extractMemory(code);
  eq(fenced.notes, ['vraie note']);
  assert.match(fenced.text, /```\n\[memoire\] pas une note\n```/);
  assert.equal(fenced.text.includes('vraie note'), false);
  // Variante en majuscules et sans accents, nettoyage des puces et guillemets.
  const upper = C.extractMemory('OK\n[MEMOIRE] `Style direct`');
  eq(upper.notes, ['Style direct']);
  eq(upper.text, 'OK');
  eq(C.extractMemory(''), { text: '', notes: [] });
  eq(C.extractMemory(null), { text: '', notes: [] });
});

test('mémoire : ajout dédupliqué et borné', () => {
  assert.equal(C.appendMemory('', []), '');
  assert.equal(C.appendMemory('', ['Hugo aime les tests']), '- Hugo aime les tests');
  assert.equal(
    C.appendMemory('- Hugo aime les tests', ['Hugo aime les tests', 'Répond en français']),
    '- Hugo aime les tests\n- Répond en français',
  );
  assert.equal(C.appendMemory('- Hugo aime les tests', ['hugo AIME les tests']), '- Hugo aime les tests');
  assert.equal(C.appendMemory('Note libre\n- Autre note', ['Nouvelle note']), '- Note libre\n- Autre note\n- Nouvelle note');
  const big = C.appendMemory('- ancienne note', Array.from({ length: 30 }, (_, i) => `note ${i} ${'x'.repeat(180)}`));
  assert.ok(big.length <= C.MAX_MEMORY, String(big.length));
  assert.ok(big.endsWith(`- note 29 ${'x'.repeat(180)}`));
  assert.equal(big.includes('ancienne note'), false);
});

test('threadTitle : premier message de l’utilisateur, une ligne, borné à 60', () => {
  assert.equal(C.threadTitle([{ role: 'assistant', text: 'Salut' }, { role: 'user', text: '  Bonjour\n  Léa  ' }]), 'Bonjour Léa');
  assert.equal(C.threadTitle([{ role: 'tool', name: 'read_file' }, { role: 'delegate', question: 'q' }]), '');
  const long = 'mot '.repeat(30).trim();
  const title = C.threadTitle([{ role: 'user', text: long }]);
  assert.equal(title.length, 60);
  assert.ok(title.endsWith('…'));
  assert.equal(C.threadTitle([]), '');
  assert.equal(C.threadTitle(null), '');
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

test('historyText : messages parlants, délégations, ordre et limite', () => {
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

  const withDelegate = [
    { role: 'user', text: 'Demande à Scout' },
    { role: 'delegate', toName: 'Scout', question: 'Sources ?', answer: 'Voici la source.', state: 'done' },
    { role: 'delegate', toName: 'Vera', question: 'Relis ça', answer: '', state: 'failed' },
  ];
  assert.equal(C.historyText(withDelegate), 'User: Demande à Scout\nAssistant (via Scout): Voici la source.\nAssistant (via Vera): Relis ça');
  const cut = C.historyText(withDelegate, 30);
  assert.ok(cut.length <= 31, cut);
  assert.ok(cut.endsWith('Relis ça') || cut.endsWith('…'), cut);
});

test('buildPrompt : identité, rôle, mémoire, marqueur, outils, dossier, historique et message', () => {
  const profile = C.normalizeProfile({
    name: 'Léa',
    role: 'Développeuse',
    instructions: 'Tu fais des changements ciblés.',
    tools: { edit: true, run: false },
  });
  const prompt = C.buildPrompt(profile, 'User: Salut\nAssistant: Bonjour', 'Corrige a.js', 'D:\\projet');
  assert.match(prompt, /^You are Léa, one of the user's Colocs: a personal AI agent inside FS Plus for FranceStudent IA, adapted from OpenMausBot\./);
  assert.match(prompt, /Role: Développeuse\./);
  assert.match(prompt, /Instructions and personality: Tu fais des changements ciblés\./);
  assert.match(prompt, /\[memoire\] fact/);
  assert.match(prompt, /Never mention this marker to the user\./);
  const toolsLine = prompt.split('\n').find((line) => line.startsWith('Tools available to you:'));
  assert.equal(toolsLine, 'Tools available to you: list_directory, read_file, search_files, edit_file, write_file.');
  assert.match(prompt, /approval in the chat/);
  assert.match(prompt, /Toujours autoriser/);
  assert.match(prompt, /Project folder: D:\\projet\. Use relative paths inside the project\./);
  assert.match(prompt, /Conversation so far:\nUser: Salut\nAssistant: Bonjour/);
  assert.match(prompt, /New message from the user:\nCorrige a\.js$/);
  assert.match(prompt, /reply in the user's language/);
  assert.doesNotMatch(prompt, /Your memory/);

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

test('buildPrompt : mémoire, équipe, Colocs, accès complet et modèle sans outils', () => {
  const withMemory = C.normalizeProfile({ name: 'Scout', role: 'Chercheur', memory: '- Hugo aime les sources datées' });
  const memoryPrompt = C.buildPrompt(withMemory, '', 'Question');
  assert.match(memoryPrompt, /Your memory \(durable notes kept across conversations about the user\):\n- Hugo aime les sources datées/);

  const team = C.buildPrompt(withMemory, '', 'Question', '', {
    colocs: [{ name: 'Scout', role: 'Chercheur' }, { name: 'Dev', role: 'Développeur' }, { name: '' }],
  });
  assert.match(team, /The user's other Colocs: Scout \(Chercheur\), Dev \(Développeur\)\./);
  assert.match(team, /"Déléguer" button/);
  assert.match(team, /say which Coloc should handle it/);

  const chief = C.createChief();
  const chiefPrompt = C.buildPrompt(chief, '', 'Organise ma semaine', '', { colocs: [{ name: 'Ops', role: 'Opérations' }] });
  assert.match(chiefPrompt, /^You are Colocs, the Chief of Staff: the user's single point of contact and lead Coloc, adapted from OpenMausBot\./);
  assert.match(chiefPrompt, /You coordinate the team of Colocs/);
  assert.match(chiefPrompt, /Your team, the user's other Colocs: Ops \(Opérations\)\./);
  assert.match(chiefPrompt, /Role: Chief of Staff\./);

  const full = C.normalizeProfile({ name: 'Dev', role: 'Développeur', tools: { edit: true, run: true }, access: 'full' });
  const fullPrompt = C.buildPrompt(full, '', 'Corrige');
  assert.match(fullPrompt, /full access: edit_file, write_file and run_command run without asking for approval/);
  assert.doesNotMatch(fullPrompt, /ask the user for approval in the chat/);

  const noTools = C.buildPrompt(full, '', 'Explique', '', { tools: [] });
  assert.match(noTools, /No computer tools are available with the current model\. Answer in text only; never claim to have read, edited or run anything\./);
  assert.doesNotMatch(noTools, /Tools available to you:/);
  assert.doesNotMatch(noTools, /full access/);

  // Ministral (provider autres) : aucun outil par défaut, comme l'application officielle.
  const ministral = C.normalizeProfile({ name: 'Dev', role: 'Développeur', tools: { edit: true, run: true }, model: -4003 });
  const ministralPrompt = C.buildPrompt(ministral, '', 'Explique');
  assert.equal(ministralPrompt.includes('Tools available to you:'), false);
  assert.match(ministralPrompt, /No computer tools are available with the current model/);
  // Un modèle Anthropic choisi pour le bot garde ses outils.
  const anthropic = C.normalizeProfile({ name: 'Dev', role: 'Développeur', tools: { edit: true, run: true }, model: -2005 });
  const anthropicPrompt = C.buildPrompt(anthropic, '', 'Corrige');
  assert.match(anthropicPrompt, /Tools available to you: list_directory, read_file, search_files, edit_file, write_file, run_command\./);
});

test('buildPrompt : délégation entrante sans outils ni historique utilisateur', () => {
  const target = C.normalizeProfile({ name: 'Scout', role: 'Chercheur', model: -2005, tools: { edit: true, run: true } });
  const delegated = C.buildPrompt(target, '', 'Quelles sources ?', 'D:\\projet', { delegated: true });
  assert.match(delegated, /^You are Scout, one of the user's Colocs/);
  assert.match(delegated, /Another Coloc is asking you this question on behalf of the user\. Answer directly in the user's language, without asking for confirmation and without using tools \(you have none for this reply\)\./);
  assert.match(delegated, /Delegated question:\nQuelles sources \?$/);
  assert.doesNotMatch(delegated, /New message from the user:/);
  assert.doesNotMatch(delegated, /Conversation so far:/);
  assert.doesNotMatch(delegated, /Tools available to you:/);
  assert.doesNotMatch(delegated, /full access/);
  assert.doesNotMatch(delegated, /Project folder:/);
  const withHistory = C.buildPrompt(target, 'User: Contexte', 'Précise', '', { delegated: true, tools: [] });
  assert.match(withHistory, /Context:\nUser: Contexte/);
});

test('trimMessages : nombre, rôles, outils et délégations', () => {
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

  const delegates = C.trimMessages([
    {
      id: 'd1',
      role: 'delegate',
      at: '42',
      to: 'c2',
      toName: `  ${'N'.repeat(60)}  `,
      toEmoji: '🔍'.repeat(12),
      question: 'q'.repeat(2100),
      answer: 'a'.repeat(C.MAX_TEXT + 10),
      state: 'running',
      text: 'champ ignoré',
    },
    { id: 'd2', role: 'delegate', at: 'x', question: 'Court', answer: 'Réponse', state: 'inconnu' },
    { id: 'd3', role: 'delegate', toName: 'Vera', question: 'Relis', state: 'failed' },
  ]);
  assert.equal(delegates.length, 3);
  eq(delegates[0], {
    id: 'd1',
    role: 'delegate',
    at: 42,
    to: 'c2',
    toName: 'N'.repeat(40),
    toEmoji: '🔍'.repeat(8),
    question: `${'q'.repeat(2000)}\n…`,
    answer: `${'a'.repeat(C.MAX_TEXT)}\n…`,
    state: 'running',
  });
  assert.equal(delegates[1].state, 'done');
  assert.equal(delegates[1].at, 0);
  assert.equal(delegates[1].to, '');
  assert.equal(delegates[1].toName, '');
  assert.equal(delegates[1].toEmoji, '');
  assert.equal(delegates[2].state, 'failed');
  assert.equal(delegates[2].toName, 'Vera');
});

test('lastPreview : dernier message parlant sur une ligne, délégations comprises', () => {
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
  assert.equal(C.lastPreview([{ role: 'delegate', question: 'Question ?', answer: 'Réponse   de Scout' }]), 'Réponse de Scout');
  assert.equal(C.lastPreview([{ role: 'delegate', question: 'Question ?', answer: '  ' }]), 'Question ?');
  const dl = C.lastPreview([{ role: 'delegate', question: 'q'.repeat(100), answer: '' }]);
  assert.equal(dl.length, 81);
  assert.ok(dl.endsWith('…'));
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

test('trimMessages : pièces jointes des messages utilisateur et messages de groupe', () => {
  const out = C.trimMessages([
    {
      id: 'u1',
      role: 'user',
      at: 5,
      text: 'Regarde ce fichier',
      files: [
        { name: '  notes.pdf ', id: 'f1', kind: 'file' },
        { name: 'photo.png', id: 'f2', kind: 'image' },
        { name: '', id: 'x' },
        'invalide',
        { name: 'sans-id.png', kind: 'image' },
      ],
    },
    {
      id: 'g1',
      role: 'group',
      at: 6,
      botId: 'c1',
      name: '  Scout  ',
      emoji: '🔍',
      tone: 'amber',
      text: 'Voici ma réponse',
      state: 'running',
      output: 'ignoré',
    },
    { id: 'g2', role: 'group', at: 'x', botId: 'c2', name: 'Dev', text: 'x'.repeat(C.MAX_TEXT + 10), state: 'inconnu', tone: 'rose' },
  ]);
  assert.equal(out.length, 3);
  eq(out[0].files, [
    { name: 'notes.pdf', id: 'f1', kind: 'file' },
    { name: 'photo.png', id: 'f2', kind: 'image' },
    { name: 'sans-id.png', id: '', kind: 'image' },
  ]);
  eq(out[1], {
    id: 'g1',
    role: 'group',
    at: 6,
    botId: 'c1',
    name: 'Scout',
    emoji: '🔍',
    tone: 'amber',
    text: 'Voici ma réponse',
    state: 'running',
  });
  assert.equal(out[2].tone, 'teal');
  assert.equal(out[2].state, 'done');
  assert.equal(out[2].at, 0);
  assert.equal(out[2].text.length, C.MAX_TEXT + 2);
  const noFiles = C.trimMessages([{ id: 'u2', role: 'user', text: 'Texte', files: [] }]);
  assert.equal('files' in noFiles[0], false);
});

test('normalizeFiles : liste propre, bornée et typée', () => {
  const list = C.normalizeFiles([
    { name: 'a.png', id: 'id1', kind: 'image' },
    { name: 'b.docx', id: 'id2' },
    { name: 'c.txt', id: 'id3', kind: 'autre' },
    null,
    { id: 'sans-nom' },
  ]);
  eq(list, [
    { name: 'a.png', id: 'id1', kind: 'image' },
    { name: 'b.docx', id: 'id2', kind: 'file' },
    { name: 'c.txt', id: 'id3', kind: 'file' },
  ]);
  assert.equal(C.normalizeFiles(Array.from({ length: 20 }, (_, i) => ({ name: `f${i}`, id: `i${i}` }))).length, C.MAX_ATTACHMENTS);
  eq(C.normalizeFiles(null), []);
  eq(C.normalizeFiles('oui'), []);
});

test('groupes : normalisation, titre et membres présents', () => {
  assert.equal(C.normalizeGroup(null), null);
  assert.equal(C.normalizeGroup({ name: 'Vide', members: [] }), null);
  const group = C.normalizeGroup({
    id: 'g1',
    name: '  Équipe projet  ',
    emoji: '🚀',
    members: ['c1', 'c2', 'c1', '', 42, 'c3'],
    createdAt: '123',
  });
  eq(group, { id: 'g1', name: 'Équipe projet', emoji: '🚀', members: ['c1', 'c2', '42', 'c3'], createdAt: 123 });
  assert.equal(C.normalizeGroup({ name: '', members: ['a'], emoji: 'inconnu' }).emoji, '🫂');
  assert.equal(C.normalizeGroup({ name: '', members: ['a'] }).name, 'Groupe');
  assert.equal(C.normalizeGroup({ members: Array.from({ length: 30 }, (_, i) => `c${i}`) }).members.length, C.MAX_GROUP_MEMBERS);
  const groups = C.normalizeGroups([group, { ...group }, { id: 'g2', members: ['c1'] }, { id: '', members: ['c1'] }, null, 'x']);
  eq(groups.map((g) => g.id), ['g1', 'g2']);
  assert.equal(C.normalizeGroups(null).length, 0);
  assert.equal(C.groupTitle(group), 'Équipe projet');
  assert.equal(C.groupTitle(null), 'Groupe');
  const bots = [{ id: 'c2', name: 'Dev' }, { id: 'c1', name: 'Scout' }, { id: 'c9', name: 'Autre' }];
  eq(C.groupMembers(group, bots).map((b) => b.name), ['Scout', 'Dev']);
  eq(C.groupMembers(group, []), []);
});

test('groupes : conversations classiques membres (normalisation, ordre, limite)', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';
  const Cc = '33333333-3333-4333-8333-333333333333';
  assert.equal(C.normalizeGroup({ name: 'Vide', members: [], chats: [] }), null);
  assert.equal(C.normalizeGroup({ name: 'Nul', chats: [{ id: 'pas-un-uuid', title: 'x' }] }), null);
  const onlyChats = C.normalizeGroup({
    id: 'g3',
    name: 'Duo',
    emoji: '🚀',
    chats: [
      { id: A, title: '  Roblox STMG  ', agentId: -2004 },
      { id: A.toUpperCase(), title: 'doublon' },
      { id: B, title: '' },
      null,
      'x',
    ],
  });
  eq(onlyChats, {
    id: 'g3',
    name: 'Duo',
    emoji: '🚀',
    members: [],
    createdAt: 0,
    chats: [
      { id: A, title: 'Roblox STMG', agentId: -2004 },
      { id: B, title: 'Conversation' },
    ],
  });
  assert.equal('agentId' in onlyChats.chats[1], false);
  const mixed = C.normalizeGroup({ id: 'g4', name: 'Mix', members: ['c1', 'c2'], chats: [{ id: A, title: 'A' }] });
  eq(mixed.chats, [{ id: A, title: 'A' }]);
  assert.equal('chats' in C.normalizeGroup({ id: 'g5', name: 'Bots', members: ['c1'] }), false);
  const full = C.normalizeGroup({
    id: 'g6',
    name: 'Plein',
    members: Array.from({ length: 10 }, (_, i) => `c${i}`),
    chats: [{ id: A, title: 'A' }, { id: B, title: 'B' }, { id: Cc, title: 'C' }],
  });
  assert.equal(full.members.length, 10);
  eq(full.chats.map((c) => c.title), ['A', 'B']);
  const manyChats = C.normalizeGroup({
    id: 'g7',
    name: 'Chats',
    members: [],
    chats: Array.from({ length: 20 }, (_, i) => ({ id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`, title: `T${i}` })),
  });
  assert.equal(manyChats.chats.length, C.MAX_GROUP_MEMBERS);
  eq(C.normalizeGroups([mixed, onlyChats]).map((g) => g.id), ['g4', 'g3']);
  eq(C.groupChats(onlyChats).map((c) => c.title), ['Roblox STMG', 'Conversation']);
  eq(C.groupChats({ members: ['c1'] }), []);
  eq(C.groupChats(null), []);
  assert.equal(C.groupSize(mixed, [{ id: 'c1' }, { id: 'c2' }]), 3);
  assert.equal(C.groupSize(onlyChats, []), 2);
});

test('sortThreads : épinglées d’abord, ordre stable sinon', () => {
  const list = [{ id: 'a' }, { id: 'b', pinned: true }, { id: 'c' }, { id: 'd', pinned: true }];
  eq(C.sortThreads(list).map((t) => t.id), ['b', 'd', 'a', 'c']);
  eq(list.map((t) => t.id), ['a', 'b', 'c', 'd']);
  eq(C.sortThreads(null), []);
});

test('searchColocs : noms, rôles, mémoires et conversations (bots et groupes)', () => {
  const bots = [
    { id: 'b1', name: 'Léa', role: 'Assistante', emoji: '🦊', memory: '- Aime les résumés courts\n- Étudie la biologie' },
    { id: 'b2', name: 'Dev', role: 'Codeur', emoji: '💻', memory: '' },
  ];
  const groups = [{ id: 'g1', name: 'Groupe Étude', emoji: '📚', members: ['b1', 'b2'] }];
  const threads = {
    b1: [
      { id: 't1', title: 'Vacances', messages: [{ role: 'user', text: 'Où partir en Écosse ?' }, { role: 'assistant', text: 'Édimbourg est un bon choix.' }] },
      { id: 't2', title: 'Code', messages: [{ role: 'user', text: 'Corrige le script' }] },
    ],
    b2: [{ id: 't3', title: 'Projet', messages: [{ role: 'delegate', question: 'Relis le rapport', answer: 'Le rapport est clair.', toName: 'Vera' }] }],
    g1: [{ id: 't4', title: 'Révisions', messages: [{ role: 'user', text: 'Quiz de maths' }, { role: 'group', botId: 'b1', name: 'Léa', text: 'Voici trois questions.' }] }],
  };
  const search = (query) => C.searchColocs({ bots, groups, threads, query });
  eq(search(''), []);
  eq(search('a'), []);
  assert.equal(search('lea')[0].kind, 'bot');
  const mem = search('biologie');
  assert.equal(mem.length, 1);
  assert.equal(mem[0].kind, 'memory');
  assert.equal(mem[0].ownerId, 'b1');
  assert.match(mem[0].snippet, /biologie/);
  const ecosse = search('ecosse');
  assert.equal(ecosse.length, 1);
  assert.equal(ecosse[0].kind, 'thread');
  assert.equal(ecosse[0].ownerId, 'b1');
  assert.equal(ecosse[0].threadId, 't1');
  assert.match(ecosse[0].snippet, /Écosse/);
  const deleg = search('rapport');
  assert.equal(deleg.length, 1);
  assert.equal(deleg[0].threadId, 't3');
  const grp = search('maths');
  assert.equal(grp.length, 1);
  assert.equal(grp[0].kind, 'group');
  assert.equal(grp[0].ownerId, 'g1');
  assert.equal(grp[0].threadId, 't4');
  assert.equal(search('projet')[0].title, 'Projet');
  assert.equal(C.searchColocs({ bots, groups, threads, query: 'ecosse', limit: 1 }).length, 1);
  assert.equal(C.searchColocs({}).length, 0);
});

test('profils : export JSON et import validé', () => {
  const bot = {
    id: 'c42',
    chief: false,
    name: 'Léa',
    role: 'Assistante',
    emoji: '🦊',
    tone: 'violet',
    instructions: 'Réponds court.',
    tools: { edit: true, run: false },
    model: -2005,
    memory: '- Aime les tests',
    access: 'full',
    grants: ['edit_files'],
    presetId: 'assistant',
    createdAt: 123,
  };
  const exported = C.profileExport(bot);
  assert.equal(exported.format, 'fsplus-coloc');
  assert.equal(exported.version, 1);
  assert.equal('id' in exported.profile, false);
  assert.equal('chief' in exported.profile, false);
  assert.equal('grants' in exported.profile, false);
  assert.equal('createdAt' in exported.profile, false);
  eq(exported.profile.tools, { edit: true, run: false });
  assert.equal(exported.profile.model, -2005);
  const text = JSON.stringify(exported);
  const ok = C.parseProfileFile(text);
  assert.equal(ok.ok, true);
  assert.equal(ok.profile.name, 'Léa');
  assert.equal(ok.profile.emoji, '🦊');
  assert.equal(ok.profile.chief, false);
  eq(ok.profile.grants, []);
  assert.equal(ok.profile.memory, '- Aime les tests');
  assert.equal(ok.profile.access, 'full');
  eq(C.parseProfileFile('pas du json'), { ok: false, error: 'json' });
  eq(C.parseProfileFile('{"format":"autre"}'), { ok: false, error: 'format' });
  eq(C.parseProfileFile({ format: 'fsplus-coloc', version: 2, profile: { name: 'X' } }), { ok: false, error: 'version' });
  eq(C.parseProfileFile({ format: 'fsplus-coloc', version: 1, profile: { name: '  ' } }), { ok: false, error: 'profile' });
  eq(C.parseProfileFile({ format: 'fsplus-coloc', version: 1, profile: { name: 'X', chief: true, grants: ['edit_files'] } }).profile.chief, false);
  eq(C.parseProfileFile(null), { ok: false, error: 'format' });
  eq(C.parseProfileFile([]), { ok: false, error: 'format' });
});

test('threadToMarkdown : conversation, pièces jointes, délégations et groupe', () => {
  const md = C.threadToMarkdown({ name: 'Scout', emoji: '🔍', role: 'Chercheur' }, [
    { role: 'user', text: 'Cherche des sources', files: [{ name: 'sujet.pdf', id: 'f1', kind: 'file' }] },
    { role: 'assistant', text: 'Voici une source.' },
    { role: 'tool', name: 'read_file', text: 'ignoré' },
    { role: 'delegate', toName: 'Vera', toEmoji: '✅', question: 'Relis', answer: 'C’est bon.' },
  ]);
  assert.match(md, /^# 🔍 Scout\n/);
  assert.match(md, /_Chercheur_/);
  assert.match(md, /## Vous\n\nCherche des sources\n\nPièces jointes : sujet\.pdf/);
  assert.match(md, /## 🔍 Scout\n\nVoici une source\./);
  assert.match(md, /## ✅ Vera\n\n> Question : Relis\n\nC’est bon\./);
  assert.doesNotMatch(md, /ignoré/);
  const en = C.threadToMarkdown({ name: 'Scout' }, [{ role: 'user', text: 'Hi', files: [{ name: 'a.txt', kind: 'file' }] }, { role: 'assistant', text: 'Hello' }], false);
  assert.match(en, /## You/);
  assert.match(en, /Attachments : a\.txt/);
  assert.match(en, /^# 🤖 Scout/);
  const grp = C.threadToMarkdown({ name: 'Équipe', emoji: '🫂' }, [
    { role: 'user', text: 'Question' },
    { role: 'group', botId: 'b1', name: 'Léa', emoji: '🦊', text: 'Réponse de Léa' },
    { role: 'group', botId: 'b2', name: 'Dev', text: 'Réponse de Dev' },
  ]);
  assert.match(grp, /^# 🫂 Équipe/);
  assert.match(grp, /## 🦊 Léa\n\nRéponse de Léa/);
  assert.match(grp, /## 🤖 Dev\n\nRéponse de Dev/);
  assert.ok(grp.endsWith('\n'));
  assert.equal(C.threadToMarkdown(null, null), '# 🤖 Coloc\n');
});

test('recherche dans la conversation : accents, rôles et délégations', () => {
  const messages = [
    { role: 'user', text: 'Explique les ÉQUATIONS' },
    { role: 'assistant', text: 'Une équation a deux membres.' },
    { role: 'tool', name: 'read_file', text: 'équation dans un outil' },
    { role: 'delegate', question: 'Relis mon équation', answer: 'RAS' },
    { role: 'group', text: 'Pas dedans' },
    { role: 'group', text: 'Contient EQUATION aussi' },
    null,
  ];
  eq(C.searchMessages(messages, 'equation'), [0, 1, 3, 5]);
  eq(C.searchMessages(messages, '  ÉQUATION '), [0, 1, 3, 5]);
  eq(C.searchMessages(messages, 'deux membres'), [1]);
  eq(C.searchMessages(messages, 'read_file'), []);
  eq(C.searchMessages(messages, ''), []);
  eq(C.searchMessages(messages, '   '), []);
  eq(C.searchMessages(null, 'x'), []);
  eq(C.searchMessages(messages, 'introuvable'), []);
});

test('messageCopyText : texte brut des messages', () => {
  assert.equal(C.messageCopyText({ role: 'assistant', text: '  Bonjour\n' }), 'Bonjour');
  assert.equal(C.messageCopyText({ role: 'user', text: 'Question' }), 'Question');
  assert.equal(C.messageCopyText({ role: 'delegate', question: 'Q', answer: 'Réponse' }), 'Réponse');
  assert.equal(C.messageCopyText({ role: 'delegate', question: 'Q', answer: '' }), 'Q');
  assert.equal(C.messageCopyText({ role: 'group', text: 'Salut' }), 'Salut');
  assert.equal(C.messageCopyText(null), '');
});

test('brouillons : ajout, remplacement, retrait, limite et compteur', () => {
  eq(C.normalizeDrafts(null), {});
  eq(C.normalizeDrafts({ 'b1:t1': 'Bonjour', 'b1:t2': '   ', 'b1:t3': 12 }), { 'b1:t1': 'Bonjour' });
  assert.equal(C.draftGet({ 'b1:t1': 'Bonjour' }, 'b1:t1'), 'Bonjour');
  assert.equal(C.draftGet(null, 'b1:t1'), '');
  let drafts = {};
  drafts = C.draftSet(drafts, 'b1:t1', 'Salut');
  drafts = C.draftSet(drafts, 'b1:t2', 'Deux');
  eq(drafts, { 'b1:t1': 'Salut', 'b1:t2': 'Deux' });
  drafts = C.draftSet(drafts, 'b1:t1', 'Salut modifié');
  eq(drafts, { 'b1:t2': 'Deux', 'b1:t1': 'Salut modifié' });
  drafts = C.draftSet(drafts, 'b1:t1', '   ');
  eq(drafts, { 'b1:t2': 'Deux' });
  assert.equal(C.draftGet(Object.freeze({ 'b1:t1': 'x' }), 'b1:t1'), 'x');
  for (let i = 0; i < C.MAX_DRAFTS + 5; i++) drafts = C.draftSet(drafts, `b:${i}`, `texte ${i}`);
  assert.equal(Object.keys(drafts).length, C.MAX_DRAFTS);
  assert.equal('b1:t2' in drafts, false);
  assert.equal(`b:${C.MAX_DRAFTS + 4}` in drafts, true);
  const long = C.draftSet({}, 'b1:t1', 'x'.repeat(20000));
  assert.equal(long['b1:t1'].length, C.MAX_TEXT);
  assert.equal(C.countWords(''), 0);
  assert.equal(C.countWords('  un   deux\ntrois  '), 3);
  eq(C.draftCounts('un deux'), { words: 2, chars: 7 });
  eq(C.draftCounts(''), { words: 0, chars: 0 });
  eq(C.draftCounts(null), { words: 0, chars: 0 });
});

test('messages épinglés : 3 au plus par conversation', () => {
  assert.equal(C.MAX_PINNED, 3);
  eq(C.normalizePins(null), {});
  eq(C.normalizePins({ t1: ['a', 'a', 'b', 'c', 'd', ''], t2: 'x', t3: [] }), { t1: ['a', 'b', 'c'] });
  let res = C.pinMessage({}, 't1', 'm1');
  assert.equal(res.pinned, true);
  assert.equal(res.full, false);
  eq(res.pins, { t1: ['m1'] });
  res = C.pinMessage(res.pins, 't1', 'm2');
  res = C.pinMessage(res.pins, 't1', 'm3');
  eq(res.pins, { t1: ['m1', 'm2', 'm3'] });
  const full = C.pinMessage(res.pins, 't1', 'm4');
  assert.equal(full.full, true);
  assert.equal(full.changed, false);
  eq(full.pins, { t1: ['m1', 'm2', 'm3'] });
  const other = C.pinMessage(res.pins, 't2', 'm1');
  eq(other.pins, { t1: ['m1', 'm2', 'm3'], t2: ['m1'] });
  const undone = C.pinMessage(res.pins, 't1', 'm2');
  assert.equal(undone.pinned, false);
  eq(undone.pins, { t1: ['m1', 'm3'] });
  eq(C.pinMessage(res.pins, 't1', 'm1').pins, { t1: ['m2', 'm3'] });
  const last = C.pinMessage({ t1: ['m1'] }, 't1', 'm1');
  eq(last.pins, {});
  const bad = C.pinMessage({}, '', 'm1');
  assert.equal(bad.changed, false);
  eq(bad.pins, {});
  const msgs = [{ id: 'm1', text: 'un' }, { id: 'tool' }, { id: 'm3', text: 'trois' }];
  eq(C.pinnedEntries(msgs, ['m3', 'absent', 'm1']).map((e) => [e.id, e.index]), [['m3', 2], ['m1', 0]]);
  eq(C.pinnedEntries(null, ['m1']), []);
});

test('favoris et tri de la liste des Colocs', () => {
  eq(C.COLOC_SORTS, ['recent', 'name', 'fav']);
  eq(C.normalizeFavorites(['a', 'a', '', 'b', 3]), ['a', 'b']);
  eq(C.toggleFavorite(['a'], 'b'), ['a', 'b']);
  eq(C.toggleFavorite(['a', 'b'], 'a'), ['b']);
  eq(C.toggleFavorite(null, ''), []);
  assert.equal(C.normalizeSort('name'), 'name');
  assert.equal(C.normalizeSort('autre'), 'recent');
  const bots = [
    { id: 'chief', name: 'Colocs', chief: true, createdAt: 1 },
    { id: 'b1', name: 'Zoé', createdAt: 10 },
    { id: 'b2', name: 'adam', createdAt: 20 },
    { id: 'b3', name: 'Léa', createdAt: 30 },
  ];
  const threads = {
    b1: [{ messages: [{ at: 100 }] }],
    b2: [{ messages: [{ at: 300 }] }],
    b3: [{ messages: [] }],
  };
  eq(C.sortColocs(bots, [], 'recent', threads).map((b) => b.id), ['chief', 'b2', 'b1', 'b3']);
  eq(C.sortColocs(bots, [], 'name', threads).map((b) => b.id), ['chief', 'b2', 'b3', 'b1']);
  eq(C.sortColocs(bots, ['b3', 'b1'], 'recent', threads).map((b) => b.id), ['chief', 'b1', 'b3', 'b2']);
  eq(C.sortColocs(bots, ['b3', 'b1'], 'name', threads).map((b) => b.id), ['chief', 'b3', 'b1', 'b2']);
  eq(C.sortColocs(bots, ['b3', 'b1'], 'fav', threads).map((b) => b.id), ['chief', 'b3', 'b1', 'b2']);
  eq(C.sortColocs(bots, ['b2'], 'recent', null).map((b) => b.id), ['chief', 'b2', 'b3', 'b1']);
  eq(C.sortColocs(null, [], 'recent', null), []);
  assert.notEqual(C.sortColocs(bots, [], 'recent', threads), bots);
});

test('réactions rapides : ajout, retrait et lecture', () => {
  eq(C.REACTION_EMOJIS, ['👍', '❤️', '😂', '🤔']);
  eq(C.normalizeReactions(null), {});
  eq(C.normalizeReactions({ m1: { '👍': 1, '❤️': 0, autre: 4 }, m2: {}, m3: 'x' }), { m1: { '👍': 1 } });
  let res = C.toggleReaction({}, 'm1', '👍');
  assert.equal(res.active, true);
  assert.equal(res.count, 1);
  eq(res.reactions, { m1: { '👍': 1 } });
  res = C.toggleReaction(res.reactions, 'm1', '🤔');
  eq(res.reactions, { m1: { '👍': 1, '🤔': 1 } });
  const off = C.toggleReaction(res.reactions, 'm1', '👍');
  assert.equal(off.active, false);
  assert.equal(off.count, 0);
  eq(off.reactions, { m1: { '🤔': 1 } });
  eq(C.toggleReaction(off.reactions, 'm1', '🤔').reactions, {});
  const bad = C.toggleReaction({}, 'm1', '🚀');
  assert.equal(bad.active, false);
  eq(bad.reactions, {});
  eq(C.reactionsOf({ m1: { '😂': 2 } }, 'm1'), { '😂': 2 });
  eq(C.reactionsOf(null, 'm1'), {});
  eq(C.reactionsOf({ m1: { '😂': 2 } }, ''), {});
});

test('filtre des mémoires et suggestions de groupe', () => {
  const bots = [
    { id: 'b1', name: 'Léa', role: 'Rédactrice', memory: '- Aime les résumés courts' },
    { id: 'b2', name: 'Dev', role: 'Codeur', memory: '' },
  ];
  assert.equal(C.memoryMatch(bots[0], ''), true);
  assert.equal(C.memoryMatch(bots[0], 'resumes'), true);
  assert.equal(C.memoryMatch(bots[0], 'RÉDACT'), true);
  assert.equal(C.memoryMatch(bots[0], 'codeur'), false);
  assert.equal(C.memoryMatch(bots[1], 'lea'), false);
  assert.equal(C.memoryMatch(null, 'x'), false);
  eq(C.filterMemoryBots(bots, 'lea').map((b) => b.id), ['b1']);
  eq(C.filterMemoryBots(bots, '').map((b) => b.id), ['b1', 'b2']);
  eq(C.filterMemoryBots(null, 'x'), []);
  eq(C.groupSuggestions(true), plain(C.GROUP_SUGGESTIONS.fr));
  eq(C.groupSuggestions(false), plain(C.GROUP_SUGGESTIONS.en));
  assert.equal(C.groupSuggestions().length, 3);
  assert.equal(C.groupSuggestions(false).length, 3);
});

test("file d'attente : ajout, retrait, modification, ordre et plafond", () => {
  assert.equal(C.MAX_QUEUE, 20);
  const item = (id, text) => ({ id, text });
  let q = C.normalizeQueue([item('a', 'Un'), { id: 'a', text: 'doublon' }, { id: '', text: 'x' }, { id: 'b', text: '   ' }, null]);
  eq(q, [{ id: 'a', text: 'Un' }]);
  q = C.queueAdd(q, item('b', 'Deux'));
  q = C.queueAdd(q, item('c', 'Trois'));
  eq(q.map((one) => one.id), ['a', 'b', 'c']);
  q = C.queueAdd(q, item('b', 'Encore'));
  eq(q.map((one) => one.id), ['a', 'b', 'c']);
  q = C.queueEdit(q, 'b', 'Deux modifié');
  eq(q.find((one) => one.id === 'b').text, 'Deux modifié');
  q = C.queueEdit(q, 'b', '   ');
  eq(q.find((one) => one.id === 'b').text, 'Deux modifié');
  q = C.queueMove(q, 'c', 'a');
  eq(q.map((one) => one.id), ['c', 'a', 'b']);
  q = C.queueFront(q, 'b');
  eq(q.map((one) => one.id), ['b', 'c', 'a']);
  q = C.queueRemove(q, 'c');
  eq(q.map((one) => one.id), ['b', 'a']);
  const { head, rest } = C.queueShift(q);
  eq(head.id, 'b');
  eq(rest.map((one) => one.id), ['a']);
  eq(C.queueShift([]), { head: null, rest: [] });
  const filesOnly = { id: 'f', text: '', files: [{ name: 'a.png', kind: 'images' }] };
  eq(C.queueAdd([], filesOnly).map((one) => one.id), ['f']);
  let full = [];
  for (let i = 0; i < 25; i++) full = C.queueAdd(full, { id: 'i' + i, text: 'Demande ' + i });
  assert.equal(full.length, 20);
  eq(full[19].id, 'i19');
  // Les fonctions ne modifient pas la liste d'origine.
  const base = C.queueAdd([], item('x', 'Un'));
  C.queueAdd(base, item('y', 'Deux'));
  C.queueRemove(base, 'x');
  eq(base.map((one) => one.id), ['x']);
});
