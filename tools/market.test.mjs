// Contrôle le moteur des marketplaces Claude (loader/src/work/market.js) sans réseau réel :
//   node --test tools/market.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../loader/src/work/market.js', import.meta.url), 'utf8');
const sandbox = {
  window: {},
  TextEncoder,
  TextDecoder,
  Blob,
  Uint8Array,
  DataView,
  ArrayBuffer,
  console,
};
vm.runInNewContext(source, sandbox);
const M = sandbox.window.fsWorkMarket;

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const plain = (value) => JSON.parse(JSON.stringify(value));
const eq = (actual, expected, msg) => assert.deepEqual(plain(actual), plain(expected), msg);

function resp(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => JSON.parse(text),
    arrayBuffer: async () => encoder.encode(text).buffer,
  };
}

function router(routes, calls) {
  return async (url) => {
    calls.push(url);
    const hit = routes[url];
    if (hit === undefined) return resp(404, 'not found');
    if (hit && typeof hit === 'object' && 'status' in hit) return resp(hit.status, hit.body ?? '');
    return resp(200, hit);
  };
}

function makeCache() {
  const store = new Map();
  return {
    get: (key) => (store.has(key) ? store.get(key) : null),
    set: (key, value) => {
      store.set(key, String(value));
    },
    store,
  };
}

// Relecture d'un ZIP stocké produit par makeZip (répertoire central + en-têtes locaux).
function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i];
    for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readZip(bytes) {
  const u8 = new Uint8Array(bytes);
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  assert.ok(eocd >= 0, 'fin du répertoire central présente');
  const count = view.getUint16(eocd + 10, true);
  assert.equal(view.getUint16(eocd + 8, true), count);
  let offset = view.getUint32(eocd + 16, true);
  const entries = [];
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(offset, true), 0x02014b50, 'entrée du répertoire central');
    const flags = view.getUint16(offset + 8, true);
    assert.equal(flags & 0x0800, 0x0800, 'noms en UTF-8');
    const method = view.getUint16(offset + 10, true);
    assert.equal(method, 0, 'ZIP stocké');
    const crc = view.getUint32(offset + 16, true);
    const size = view.getUint32(offset + 24, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const name = decoder.decode(u8.subarray(offset + 46, offset + 46 + nameLen));
    assert.equal(view.getUint32(local, true), 0x04034b50, 'en-tête local');
    const localNameLen = view.getUint16(local + 26, true);
    const localExtraLen = view.getUint16(local + 28, true);
    assert.equal(decoder.decode(u8.subarray(local + 30, local + 30 + localNameLen)), name);
    const start = local + 30 + localNameLen + localExtraLen;
    const data = u8.slice(start, start + size);
    assert.equal(crc32(data), crc, `CRC de ${name}`);
    entries.push({ name, data, dir: name.endsWith('/') });
    offset += 46 + nameLen + extraLen + commentLen;
  }
  assert.equal(offset, eocd, 'taille du répertoire central');
  return entries;
}

const mapData = (entries) => new Map(entries.map((entry) => [entry.name, entry.data]));

test('le module se charge sans localStorage ni fetch et expose le contrat', () => {
  assert.equal(typeof M.load, 'function');
  assert.equal(typeof M.inspect, 'function');
  assert.equal(typeof M.packageSkill, 'function');
  assert.equal(typeof M.makeZip, 'function');
  assert.equal(M.PRESETS.length, 3);
  eq(
    M.PRESETS.map((preset) => preset.id),
    ['anthropic-skills', 'anthropic-work', 'anthropic-official']
  );
  for (const preset of M.PRESETS) {
    assert.match(preset.repo, /^anthropics\/[a-z-]+$/);
    assert.ok(preset.label && preset.note);
  }
});

test('parseInput accepte les dépôts, liens GitHub et URL brutes', () => {
  eq(M.parseInput('anthropics/skills'), { repo: 'anthropics/skills', ref: null });
  eq(M.parseInput('  anthropics/skills/  '), { repo: 'anthropics/skills', ref: null });
  eq(M.parseInput('anthropics/skills.git'), { repo: 'anthropics/skills', ref: null });
  eq(M.parseInput('https://github.com/anthropics/skills'), { repo: 'anthropics/skills', ref: null });
  eq(M.parseInput('http://www.github.com/anthropics/skills/'), { repo: 'anthropics/skills', ref: null });
  eq(M.parseInput('github.com/anthropics/skills'), { repo: 'anthropics/skills', ref: null });
  eq(M.parseInput('https://github.com/anthropics/skills/tree/dev'), {
    repo: 'anthropics/skills',
    ref: 'dev',
  });
  eq(M.parseInput('https://github.com/anthropics/skills/tree/HEAD'), {
    repo: 'anthropics/skills',
    ref: null,
  });
  eq(M.parseInput('git@github.com:anthropics/skills.git'), {
    repo: 'anthropics/skills',
    ref: null,
  });
  eq(
    M.parseInput('https://raw.githubusercontent.com/anthropics/skills/HEAD/.claude-plugin/marketplace.json'),
    { repo: 'anthropics/skills', ref: null }
  );
  eq(
    M.parseInput('https://raw.githubusercontent.com/anthropics/skills/main/.claude-plugin/marketplace.json'),
    { repo: 'anthropics/skills', ref: 'main' }
  );
  for (const bad of [
    '',
    '   ',
    'https://gitlab.com/owner/repo',
    'owner',
    'owner/repo/extra',
    'owner/..',
    '../evil/repo',
    'https://github.com/owner',
    'https://example.com/marketplace.json',
  ]) {
    assert.throws(() => M.parseInput(bad), /./, `refusé : ${bad}`);
  }
});

test('slug et humanTitle suivent les règles de l’application', () => {
  assert.equal(M.slug('Fiche de révision'), 'fiche-de-revision');
  assert.equal(M.slug('  PDF  '), 'pdf');
  assert.equal(M.slug('C++ / C#'), 'c-c');
  assert.equal(M.slug(''), '');
  assert.equal(M.humanTitle('pdf'), 'PDF');
  assert.equal(M.humanTitle('xlsx'), 'XLSX');
  assert.equal(M.humanTitle('docx'), 'DOCX');
  assert.equal(M.humanTitle('pptx'), 'PPTX');
  assert.equal(M.humanTitle('frontend-design'), 'Frontend Design');
  assert.equal(M.humanTitle('slack-gif-creator'), 'Slack GIF Creator');
  assert.equal(M.humanTitle('claude-api'), 'Claude API');
  assert.equal(M.humanTitle('mcp_builder'), 'MCP Builder');
});

test('frontmatter lit name et description (guillemets, blocs, multi-lignes, CRLF)', () => {
  eq(M.frontmatter('---\nname: pdf\ndescription: Simple description\nlicense: MIT\n---\nBody'), {
    name: 'pdf',
    description: 'Simple description',
  });
  eq(
    M.frontmatter('---\r\nname: "gamma"\r\ndescription: "Outil   gamma\\n\\"citation\\""\r\n---\r\n'),
    { name: 'gamma', description: 'Outil gamma "citation"' }
  );
  eq(M.frontmatter("---\nname: 'a-b'\ndescription: 'L''outil'\n---\n"), {
    name: 'a-b',
    description: "L'outil",
  });
  const literal = '---\nname: big\ndescription: |-\n  Ligne un\n  Ligne deux\n\nlicense: x\n---\n';
  eq(M.frontmatter(literal), { name: 'big', description: 'Ligne un Ligne deux' });
  const folded = '---\nname: zeta\ndescription: >-\n  Zêta\n  skill\n---\n';
  eq(M.frontmatter(folded), { name: 'zeta', description: 'Zêta skill' });
  const plainMulti = '---\nname: multi\ndescription: Première ligne\n  seconde ligne\n  et suite\n---\n';
  eq(M.frontmatter(plainMulti), {
    name: 'multi',
    description: 'Première ligne seconde ligne et suite',
  });
  eq(M.frontmatter('Pas d’en-tête\nname: x\n'), { name: '', description: '' });
  eq(M.frontmatter('---\nname: sans-fin\n'), { name: '', description: '' });
  eq(M.frontmatter('\uFEFF---\nname: bom\ndescription: ok\n---\n'), {
    name: 'bom',
    description: 'ok',
  });
});

test('makeZip produit un ZIP stocké valide avec dossiers, UTF-8 et CRC', () => {
  const zip = M.makeZip([
    { path: 'SKILL.md', data: encoder.encode('---\nname: test\n---\nCorps') },
    { path: 'références/guide été.md', data: encoder.encode('Bonjour') },
    { path: 'a/b/c.txt', data: encoder.encode('x') },
    { path: 'SKILL.md', data: encoder.encode('doublon ignoré') },
    { path: '../evil', data: encoder.encode('refusé') },
  ]);
  assert.ok(zip instanceof Uint8Array);
  const entries = readZip(zip);
  const data = mapData(entries);
  eq(
    entries.map((entry) => entry.name),
    ['a/', 'a/b/', 'références/', 'SKILL.md', 'a/b/c.txt', 'références/guide été.md']
  );
  assert.equal(decoder.decode(data.get('SKILL.md')), '---\nname: test\n---\nCorps');
  assert.equal(decoder.decode(data.get('références/guide été.md')), 'Bonjour');
  assert.equal(decoder.decode(data.get('a/b/c.txt')), 'x');
  assert.equal(data.get('a/').length, 0);
  assert.equal(entries.find((entry) => entry.name === 'a/').dir, true);
});

test('load liste les skills d’un marketplace synthétique (tous types de sources)', async () => {
  const base = 'https://raw.githubusercontent.com/demo/market/HEAD/';
  const treeUrl = 'https://api.github.com/repos/demo/market/git/trees/HEAD?recursive=1';
  const marketplace = {
    name: 'demo-market',
    description: 'Marketplace de test',
    owner: { name: 'Demo' },
    plugins: [
      {
        name: 'explicit',
        description: 'Skills explicites',
        category: 'docs',
        source: './',
        skills: ['./skills/alpha', './skills/beta'],
      },
      { name: 'default', displayName: 'Default Plugin', description: 'Plugin par défaut', source: './plugins/def' },
      {
        name: 'ext',
        description: 'Plugin externe',
        source: { source: 'git-subdir', url: 'https://github.com/ext/repo.git', path: 'pack', sha: 'abc123' },
        skills: './skills/gamma',
      },
      {
        name: 'gh',
        description: 'Depuis github',
        source: { source: 'github', repo: 'gh/plugins', ref: 'v1' },
        skills: ['./skills/delta'],
      },
      { name: 'npm-one', source: { source: 'npm', package: 'x' } },
      { name: 'nope', source: './plugins/empty' },
      { name: 'dup', source: './', skills: ['./skills/alpha', './skills/alpha'] },
      { name: 'bad', source: './', skills: ['../evil'] },
    ],
  };
  const tree = {
    truncated: false,
    tree: [
      { path: 'plugins/def', type: 'tree' },
      { path: 'plugins/def/skills/zeta/SKILL.md', type: 'blob', size: 120 },
      { path: 'plugins/def/skills/zeta/notes.md', type: 'blob', size: 10 },
      { path: 'plugins/empty/README.md', type: 'blob', size: 5 },
    ],
  };
  const routes = {
    [`${base}.claude-plugin/marketplace.json`]: marketplace,
    [treeUrl]: tree,
    [`${base}skills/alpha/SKILL.md`]: '---\nname: alpha\ndescription: "Alpha skill"\n---\nCorps alpha\n',
    [`${base}plugins/def/skills/zeta/SKILL.md`]: '---\nname: zeta\ndescription: >-\n  Zêta\n  skill\n---\nCorps zeta\n',
    'https://raw.githubusercontent.com/ext/repo/abc123/pack/skills/gamma/SKILL.md':
      '---\nname: "gamma-tool"\ndescription: \'Outil gamma\'\n---\nCorps gamma\n',
    'https://raw.githubusercontent.com/gh/plugins/v1/skills/delta/SKILL.md': '# Delta\n\nPas d’en-tête.\n',
  };
  const calls = [];
  const progress = [];
  const result = await M.load(
    { repo: 'demo/market', ref: null },
    { fetch: router(routes, calls), cacheGet: () => null, cacheSet: () => {}, now: () => 1000, onProgress: (text) => progress.push(text) }
  );

  assert.equal(result.name, 'demo-market');
  assert.equal(result.description, 'Marketplace de test');
  assert.equal(result.repo, 'demo/market');
  assert.equal(result.ref, null);
  assert.equal(result.ignored, 3, 'npm, plugin sans skill et chemin invalide');
  eq(
    result.skills.map((skill) => skill.id),
    ['alpha', 'zeta', 'gamma-tool', 'delta']
  );

  const [alpha, zeta, gamma, delta] = result.skills;
  eq(alpha, {
    id: 'alpha',
    name: 'alpha',
    title: 'Alpha',
    description: 'Alpha skill',
    dir: 'skills/alpha',
    repo: 'demo/market',
    ref: null,
    plugin: 'explicit',
    pluginTitle: 'Explicit',
    category: 'docs',
  });
  assert.equal(zeta.title, 'Zeta');
  assert.equal(zeta.description, 'Zêta skill');
  assert.equal(zeta.dir, 'plugins/def/skills/zeta');
  assert.equal(zeta.pluginTitle, 'Default Plugin');
  assert.equal(gamma.name, 'gamma-tool');
  assert.equal(gamma.title, 'Gamma Tool');
  assert.equal(gamma.description, 'Outil gamma');
  assert.equal(gamma.dir, 'pack/skills/gamma');
  assert.equal(gamma.repo, 'ext/repo');
  assert.equal(gamma.ref, 'abc123');
  assert.equal(delta.name, 'delta');
  assert.equal(delta.title, 'Delta');
  assert.equal(delta.description, 'Depuis github', 'repli sur la description du plugin');
  assert.equal(delta.repo, 'gh/plugins');
  assert.equal(delta.ref, 'v1');

  assert.equal(calls.filter((url) => url.endsWith('skills/alpha/SKILL.md')).length, 1, 'doublon dédupliqué');
  assert.ok(calls.some((url) => url === treeUrl));
  assert.ok(progress.length >= 1);
  assert.match(progress[progress.length - 1], /^Lecture des skills… 5\/5$/);
});

test('load utilise le cache de liste, le respecte avec force et l’ignore après 12 h', async () => {
  const base = 'https://raw.githubusercontent.com/demo/cache/HEAD/';
  const routes = {
    [`${base}.claude-plugin/marketplace.json`]: {
      name: 'cache-market',
      plugins: [{ name: 'one', source: './', skills: ['./skills/one'] }],
    },
    [`${base}skills/one/SKILL.md`]: '---\nname: one\ndescription: Un\n---\n',
  };
  const calls = [];
  const cache = makeCache();
  let now = 5000;
  const opts = () => ({ fetch: router(routes, calls), cacheGet: cache.get, cacheSet: cache.set, now: () => now });

  const first = await M.load({ repo: 'demo/cache', ref: null }, opts());
  assert.equal(first.skills.length, 1);
  const afterFirst = calls.length;
  assert.equal(afterFirst, 2, 'marketplace.json + SKILL.md, aucun appel API');

  const second = await M.load({ repo: 'demo/cache', ref: null }, opts());
  eq(second.skills, first.skills);
  assert.equal(calls.length, afterFirst, 'aucun appel réseau avec le cache');

  const forced = await M.load({ repo: 'demo/cache', ref: null }, { ...opts(), force: true });
  assert.equal(forced.skills.length, 1);
  assert.ok(calls.length > afterFirst, 'force ignore le cache');

  const beforeExpire = calls.length;
  await M.load({ repo: 'demo/cache', ref: null }, opts());
  assert.equal(calls.length, beforeExpire, 'cache encore valide');

  now += 13 * 60 * 60 * 1000;
  await M.load({ repo: 'demo/cache', ref: null }, opts());
  assert.ok(calls.length > beforeExpire, 'cache expiré après 12 h');
});

test('load signale les erreurs claires (404, JSON invalide, plugins absents, réseau)', async () => {
  const url = 'https://raw.githubusercontent.com/demo/bad/HEAD/.claude-plugin/marketplace.json';
  const make = (routes) => ({ fetch: router(routes, []), cacheGet: () => null, cacheSet: () => {} });
  await assert.rejects(
    M.load({ repo: 'demo/bad' }, make({ [url]: { status: 404, body: 'nope' } })),
    /Aucun marketplace trouvé/
  );
  await assert.rejects(M.load({ repo: 'demo/bad' }, make({ [url]: '{ pas du json' })), /illisible/);
  await assert.rejects(M.load({ repo: 'demo/bad' }, make({ [url]: { name: 'x' } })), /plugins/);
  await assert.rejects(
    M.load({ repo: 'demo/bad' }, { fetch: async () => { throw new Error('offline'); }, cacheGet: () => null, cacheSet: () => {} }),
    /joindre GitHub/
  );
  await assert.rejects(M.load({ repo: 'pas-un-depot' }, make({})), /Dépôt GitHub invalide/);
  await assert.rejects(M.load(null, make({})), /invalide/);
});

test('inspect ne lit que marketplace.json', async () => {
  const url = 'https://raw.githubusercontent.com/demo/market/HEAD/.claude-plugin/marketplace.json';
  const calls = [];
  const result = await M.inspect(
    { repo: 'demo/market' },
    {
      fetch: router(
        {
          [url]: {
            name: 'demo-market',
            description: 'Desc',
            owner: { name: 'Demo' },
            plugins: [{ name: 'a', source: './', skills: ['./s'] }, { name: 'b', source: './' }],
          },
        },
        calls
      ),
      cacheGet: () => null,
      cacheSet: () => {},
    }
  );
  eq(result, {
    name: 'demo-market',
    description: 'Desc',
    owner: 'Demo',
    count: 2,
    repo: 'demo/market',
    ref: null,
  });
  assert.equal(calls.length, 1);
  assert.ok(calls[0] === url);
});

test('load gère l’API GitHub indisponible et les nombreux dépôts externes', async () => {
  const base = 'https://raw.githubusercontent.com/demo/limit/HEAD/';
  const routes = {
    [`${base}.claude-plugin/marketplace.json`]: {
      name: 'limit-market',
      plugins: [
        { name: 'explicit', source: './', skills: ['./skills/ok'] },
        { name: 'default', source: './plugins/def' },
        ...Array.from({ length: 9 }, (_, i) => ({
          name: `ext${i}`,
          source: { source: 'github', repo: `org/r${i}` },
        })),
      ],
    },
    [`${base}skills/ok/SKILL.md`]: '---\nname: ok\ndescription: Ok\n---\n',
    'https://api.github.com/repos/demo/limit/git/trees/HEAD?recursive=1': { status: 403, body: 'rate limit' },
  };
  const calls = [];
  const result = await M.load(
    { repo: 'demo/limit' },
    { fetch: router(routes, calls), cacheGet: () => null, cacheSet: () => {}, now: () => 0 }
  );
  eq(result.skills.map((skill) => skill.id), ['ok']);
  assert.equal(result.ignored, 10, 'plugin par défaut sans arbre + 9 externes non explorés');
  assert.equal(
    calls.filter((url) => url.startsWith('https://api.github.com/repos/org/')).length,
    0,
    'au-delà de 8 dépôts externes, aucun appel API'
  );
});

test('load résout les dépôts externes en petit nombre quand l’arbre répond', async () => {
  const base = 'https://raw.githubusercontent.com/demo/exts/HEAD/';
  const routes = {
    [`${base}.claude-plugin/marketplace.json`]: {
      name: 'exts',
      plugins: [
        { name: 'git', source: { source: 'github', repo: 'org/tools', ref: 'v2' } },
        { name: 'sub', source: { source: 'git-subdir', url: 'https://github.com/org/sub', path: 'tools', ref: 'main' } },
      ],
    },
    'https://api.github.com/repos/org/tools/git/trees/v2?recursive=1': {
      tree: [
        { path: 'skills/one/SKILL.md', type: 'blob', size: 50 },
        { path: 'skills/deep/two/SKILL.md', type: 'blob', size: 50 },
        { path: 'skills/README.md', type: 'blob', size: 5 },
      ],
    },
    'https://api.github.com/repos/org/sub/git/trees/main?recursive=1': {
      tree: [{ path: 'tools/skills/two/SKILL.md', type: 'blob', size: 40 }],
    },
    'https://raw.githubusercontent.com/org/tools/v2/skills/one/SKILL.md': '---\nname: one\ndescription: Un\n---\n',
    'https://raw.githubusercontent.com/org/sub/main/tools/skills/two/SKILL.md': '---\nname: two\ndescription: Deux\n---\n',
  };
  const calls = [];
  const result = await M.load(
    { repo: 'demo/exts' },
    { fetch: router(routes, calls), cacheGet: () => null, cacheSet: () => {}, now: () => 0 }
  );
  eq(
    result.skills.map((skill) => [skill.id, skill.repo, skill.ref, skill.dir]),
    [
      ['one', 'org/tools', 'v2', 'skills/one'],
      ['two', 'org/sub', 'main', 'tools/skills/two'],
    ]
  );
  assert.equal(result.ignored, 0);
});

test('packageSkill emballe SKILL.md et ses annexes dans un ZIP stocké', async () => {
  const base = 'https://raw.githubusercontent.com/demo/market/HEAD/';
  const treeUrl = 'https://api.github.com/repos/demo/market/git/trees/HEAD?recursive=1';
  const routes = {
    [`${base}skills/alpha/SKILL.md`]: '---\nname: alpha\ndescription: Alpha\n---\nMéthode\n',
    [`${base}skills/alpha/references/guide.md`]: 'Guide',
    [`${base}skills/alpha/scripts/run.py`]: 'print("ok")\n',
    [`${base}skills/beta/SKILL.md`]: '---\nname: beta\n---\n',
    [treeUrl]: {
      tree: [
        { path: 'skills/alpha/SKILL.md', type: 'blob', size: 50 },
        { path: 'skills/alpha/references', type: 'tree' },
        { path: 'skills/alpha/references/guide.md', type: 'blob', size: 5 },
        { path: 'skills/alpha/scripts/run.py', type: 'blob', size: 12 },
        { path: 'skills/alpha/.DS_Store', type: 'blob', size: 8 },
        { path: 'skills/alpha/__MACOSX/._junk', type: 'blob', size: 8 },
        { path: 'skills/alpha/.git/config', type: 'blob', size: 8 },
        { path: 'skills/beta/SKILL.md', type: 'blob', size: 20 },
        { path: 'skills/beta/other.txt', type: 'blob', size: 20 },
      ],
    },
  };
  const calls = [];
  const pkg = await M.packageSkill(
    { id: 'alpha', name: 'alpha', dir: 'skills/alpha', repo: 'demo/market', ref: null },
    { fetch: router(routes, calls), cacheGet: () => null, cacheSet: () => {} }
  );
  assert.equal(pkg.filename, 'alpha.zip');
  assert.equal(pkg.count, 3);
  assert.equal(pkg.limited, false);
  assert.ok(pkg.blob instanceof Blob);
  assert.equal(pkg.blob.type, 'application/zip');
  const bytes = new Uint8Array(await pkg.blob.arrayBuffer());
  const entries = readZip(bytes);
  eq(
    entries.map((entry) => entry.name),
    ['references/', 'scripts/', 'SKILL.md', 'references/guide.md', 'scripts/run.py']
  );
  const data = mapData(entries);
  assert.equal(decoder.decode(data.get('SKILL.md')), '---\nname: alpha\ndescription: Alpha\n---\nMéthode\n');
  assert.equal(decoder.decode(data.get('references/guide.md')), 'Guide');
  assert.equal(decoder.decode(data.get('scripts/run.py')), 'print("ok")\n');
  assert.ok(!calls.some((url) => url.includes('beta') || url.includes('.DS_Store') || url.includes('__MACOSX')));
  assert.ok(!calls.some((url) => url.includes('alpha/SKILL.md') && url.includes('/.claude-plugin')));
});

test('packageSkill omet les annexes au-delà de 140 fichiers ou 6 Mo', async () => {
  const makeRoutes = (blobs) => {
    const base = 'https://raw.githubusercontent.com/demo/big/HEAD/';
    return {
      base,
      routes: {
        [`${base}skills/big/SKILL.md`]: '---\nname: big\ndescription: Gros\n---\n',
        'https://api.github.com/repos/demo/big/git/trees/HEAD?recursive=1': {
          tree: [{ path: 'skills/big/SKILL.md', type: 'blob', size: 40 }, ...blobs],
        },
      },
    };
  };
  const many = Array.from({ length: 141 }, (_, i) => ({
    path: `skills/big/files/f${String(i).padStart(3, '0')}.txt`,
    type: 'blob',
    size: 10,
  }));
  let env = makeRoutes(many);
  let calls = [];
  let pkg = await M.packageSkill(
    { id: 'big', dir: 'skills/big', repo: 'demo/big', ref: null },
    { fetch: router(env.routes, calls), cacheGet: () => null, cacheSet: () => {} }
  );
  assert.equal(pkg.limited, true);
  assert.equal(pkg.count, 1);
  eq(readZip(new Uint8Array(await pkg.blob.arrayBuffer())).map((e) => e.name), ['SKILL.md']);
  assert.equal(calls.filter((url) => url.includes('/files/')).length, 0);

  env = makeRoutes([{ path: 'skills/big/data/huge.bin', type: 'blob', size: 6 * 1024 * 1024 + 1 }]);
  calls = [];
  pkg = await M.packageSkill(
    { id: 'big', dir: 'skills/big', repo: 'demo/big', ref: null },
    { fetch: router(env.routes, calls), cacheGet: () => null, cacheSet: () => {} }
  );
  assert.equal(pkg.limited, true);
  assert.equal(pkg.count, 1);
  assert.equal(calls.filter((url) => url.includes('huge.bin')).length, 0);
});

test('packageSkill garde SKILL.md seul si l’arbre manque ou si une annexe échoue', async () => {
  const base = 'https://raw.githubusercontent.com/demo/nolist/HEAD/';
  const routes = {
    [`${base}skills/solo/SKILL.md`]: '---\nname: solo\ndescription: Solo\n---\n',
    [`${base}skills/solo/ok.md`]: 'Ok',
    'https://api.github.com/repos/demo/nolist/git/trees/HEAD?recursive=1': { status: 403, body: 'rate limit' },
  };
  const pkg = await M.packageSkill(
    { id: 'solo', dir: 'skills/solo', repo: 'demo/nolist', ref: null },
    { fetch: router(routes, []), cacheGet: () => null, cacheSet: () => {} }
  );
  assert.equal(pkg.count, 1);
  assert.equal(pkg.limited, false);
  eq(readZip(new Uint8Array(await pkg.blob.arrayBuffer())).map((e) => e.name), ['SKILL.md']);

  const base2 = 'https://raw.githubusercontent.com/demo/partial/HEAD/';
  const routes2 = {
    [`${base2}skills/p/SKILL.md`]: '---\nname: p\n---\n',
    [`${base2}skills/p/ok.md`]: 'Ok',
    'https://api.github.com/repos/demo/partial/git/trees/HEAD?recursive=1': {
      tree: [
        { path: 'skills/p/SKILL.md', type: 'blob', size: 20 },
        { path: 'skills/p/ok.md', type: 'blob', size: 2 },
        { path: 'skills/p/missing.md', type: 'blob', size: 2 },
      ],
    },
  };
  const pkg2 = await M.packageSkill(
    { id: 'p', dir: 'skills/p', repo: 'demo/partial', ref: null },
    { fetch: router(routes2, []), cacheGet: () => null, cacheSet: () => {} }
  );
  assert.equal(pkg2.count, 2, 'annexe manquante omise sans échec');
  eq(
    readZip(new Uint8Array(await pkg2.blob.arrayBuffer())).map((e) => e.name),
    ['SKILL.md', 'ok.md']
  );
});

test('packageSkill échoue clairement si le SKILL.md est introuvable', async () => {
  await assert.rejects(
    M.packageSkill(
      { id: 'x', dir: 'skills/x', repo: 'demo/x', ref: null },
      {
        fetch: async () => resp(404, 'absent'),
        cacheGet: () => null,
        cacheSet: () => {},
      }
    ),
    /Impossible de lire le SKILL\.md de ce skill\./
  );
  await assert.rejects(M.packageSkill({}, {}), /Skill invalide/);
});
