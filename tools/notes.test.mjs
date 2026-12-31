// Contrôle des consignes FS Plus : consigne courte ajoutée au message quand il parle du PC ou
// des serveurs MCP locaux, retrait du bloc des instructions personnalisées et nettoyage des
// anciennes consignes collées aux messages (sans l'application) : node --test tools/notes.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../loader/src/notes.js', import.meta.url), 'utf8');
const window = {};
vm.runInNewContext(source, { window });
const N = window.__fspNotes;
const API = 'https://api.francestudent.org';

test('consigne très courte : une ligne, selon l’état', () => {
  const note = N.notesText(true, ['Roblox_Studio', 'blender']);
  assert.equal(
    note,
    "FS Plus : ton outil run_command peut lancer `fsplus help` pour l'écran, la souris et le clavier, et " +
      "`fsmcp call Roblox_Studio list_roblox_studios '{}'` pour Roblox Studio (ou `fsmcp help` : " +
      'Roblox_Studio, blender).',
  );
  assert.equal(note.length < 250, true);
  assert.doesNotMatch(note, /screenshot|elements|execute_blender_code|mot de passe/);
  assert.match(note, /Roblox_Studio, blender/);
  // Roblox Studio connecté : la première commande est dans la consigne, pour que l'IA le voie.
  assert.match(note, /list_roblox_studios/);
  // 5 noms au plus dans la consigne (une longue liste la ferait gonfler).
  const long = N.notesText(true, ['Roblox_Studio', 'blender', 'canva', 'elevenlabs', 'github', 'autre']);
  assert.equal(long.length < 250, true);
  assert.match(long, /Roblox_Studio, blender, canva, elevenlabs, github, …\)/);
  assert.equal(
    N.pcNote(),
    "FS Plus : ton outil run_command peut lancer `fsplus help` pour l'écran, la souris et le clavier.",
  );
  assert.equal(
    N.mcpNote(['blender']),
    'FS Plus : ton outil run_command peut lancer `fsmcp help` pour les serveurs MCP locaux (blender).',
  );
  assert.doesNotMatch(N.mcpNote(['blender']), /list_roblox_studios/);
  assert.match(N.mcpNote(['Roblox_Studio']), /list_roblox_studios/);
  assert.equal(N.mcpNote([]), '');
  assert.equal(N.notesText(false, []), '');
});

test('bloc des anciennes instructions personnalisées retiré, texte personnel gardé', () => {
  const value = N.mergeInstructions('', 'FS Plus : …');
  assert.equal(value.startsWith('<fsplus>\n'), true);
  assert.equal(value.endsWith('\n</fsplus>'), true);
  const merged = N.mergeInstructions('Réponds en français.\n\n' + value, 'FS Plus : …');
  assert.equal(merged.split('<fsplus>').length, 2);
  assert.equal(N.mergeInstructions(merged, ''), 'Réponds en français.');
  assert.equal(N.mergeInstructions('<fsplus>\nx\n</fsplus>', ''), '');
  assert.equal(N.mergeInstructions('', ''), '');
  assert.equal(N.mergeInstructions('Réponds en français.', ''), 'Réponds en français.');
});

test('message retenu seulement s’il parle du PC ou des serveurs MCP locaux', () => {
  assert.equal(N.wantsNotes('Ouvre Paint et dessine une maison', true, []), true);
  assert.equal(N.wantsNotes('Regarde mon écran', true, []), true);
  assert.equal(N.wantsNotes('CLIQUE sur Valider', true, []), true);
  assert.equal(N.wantsNotes('Tape bonjour dans le champ', true, []), true);
  assert.equal(N.wantsNotes('ÉCRAN', true, []), true);
  assert.equal(N.wantsNotes('Ajoute un cube dans Blender', false, ['blender']), true);
  assert.equal(N.wantsNotes('Dans Roblox Studio, crée une partie', false, ['Roblox_Studio']), true);
  assert.equal(N.wantsNotes('Utilise fsplus', true, []), true);
  // Rien sans contrôle du PC ni serveur, ou pour un message ordinaire.
  assert.equal(N.wantsNotes('Regarde mon écran', false, []), false);
  assert.equal(N.wantsNotes('Explique-moi les fractions', true, ['blender']), false);
  assert.equal(N.wantsNotes('Écris un poème sur l’automne', true, []), false);
  assert.equal(N.wantsNotes('Utilise Blender', false, []), false);
  assert.equal(N.wantsNotes('', true, ['blender']), false);
});

test('consigne ajoutée au message envoyé, une fois par conversation', () => {
  const uuid = '11111111-2222-3333-4444-555555555555';
  const note = N.notesText(true, []);
  const state = { pcReady: true, servers: [], seen: [] };
  const first = N.planRequest(
    `${API}/chats/stream`,
    JSON.stringify({
      chatId: 'c1',
      initialContent: 'Ouvre Paint',
      clientTools: ['read_file', 'run_command'],
      enableCanvas: false,
    }),
    state,
  );
  assert.notEqual(first, null);
  assert.equal(first.chatId, 'c1');
  const firstBody = JSON.parse(first.raw);
  assert.equal(firstBody.initialContent, 'Ouvre Paint\n\n(' + note + ')');
  assert.equal(firstBody.enableCanvas, false);
  assert.equal(firstBody.clientTools.length, 2);
  // Le texte nettoyé à l'affichage (GET /chats/{id}) est le message d'origine.
  assert.equal(N.stripNotes(firstBody.initialContent), 'Ouvre Paint');
  // Message suivant de la même conversation.
  const next = N.planRequest(
    `${API}/chats/${uuid}/stream`,
    JSON.stringify({ content: 'Clique sur OK', clientTools: ['run_command'] }),
    { pcReady: true, servers: [], seen: [] },
  );
  assert.equal(next.chatId, uuid);
  assert.equal(JSON.parse(next.raw).content, 'Clique sur OK\n\n(' + note + ')');
  // Demande vague au premier message : la consigne est ajoutée quand même, pour que l'IA sache
  // utiliser le PC ou les serveurs MCP.
  const vague = N.planRequest(
    `${API}/chats/stream`,
    JSON.stringify({ chatId: 'c3', initialContent: 'Fais-le', clientTools: ['run_command'] }),
    state,
  );
  assert.notEqual(vague, null);
  assert.equal(JSON.parse(vague.raw).initialContent, 'Fais-le\n\n(' + note + ')');
  // Un message suivant vague ne reçoit rien de plus.
  assert.equal(
    N.planRequest(
      `${API}/chats/${uuid}/stream`,
      JSON.stringify({ content: 'Fais-le', clientTools: ['run_command'] }),
      state,
    ),
    null,
  );
  // Déjà reçue dans cette conversation (même consigne) : rien.
  assert.equal(
    N.planRequest(
      `${API}/chats/${uuid}/stream`,
      JSON.stringify({ content: 'Clique sur OK', clientTools: ['run_command'] }),
      { pcReady: true, servers: [], seen: [{ id: uuid, sig: N.noteSig(note) }] },
    ),
    null,
  );
  // Ancienne entrée (identifiant seul) : pas de consigne sur un message ordinaire...
  assert.equal(
    N.planRequest(
      `${API}/chats/${uuid}/stream`,
      JSON.stringify({ content: 'Explique les fractions', clientTools: ['run_command'] }),
      { pcReady: true, servers: ['Roblox_Studio'], seen: [uuid] },
    ),
    null,
  );
  // ... mais consigne à jour quand le message parle de Roblox Studio.
  const mention = N.planRequest(
    `${API}/chats/${uuid}/stream`,
    JSON.stringify({ content: 'Utilise Roblox Studio', clientTools: ['run_command'] }),
    { pcReady: true, servers: ['Roblox_Studio'], seen: [uuid] },
  );
  assert.notEqual(mention, null);
  assert.match(JSON.parse(mention.raw).content, /list_roblox_studios/);
  // Pas run_command, message vide, message ordinaire, état sans contrôle ni serveur : rien.
  assert.equal(
    N.planRequest(`${API}/chats/stream`, JSON.stringify({ chatId: 'c1', initialContent: 'Ouvre Paint' }), state),
    null,
  );
  assert.equal(
    N.planRequest(
      `${API}/chats/stream`,
      JSON.stringify({ chatId: 'c1', initialContent: 'Ouvre Paint', clientTools: ['read_file'] }),
      state,
    ),
    null,
  );
  assert.equal(
    N.planRequest(
      `${API}/chats/${uuid}/stream`,
      JSON.stringify({ content: '', clientTools: ['run_command'] }),
      state,
    ),
    null,
  );
  assert.equal(
    N.planRequest(
      `${API}/chats/${uuid}/stream`,
      JSON.stringify({ content: 'Explique les fractions', clientTools: ['run_command'] }),
      state,
    ),
    null,
  );
  assert.equal(
    N.planRequest(
      `${API}/chats/stream`,
      JSON.stringify({ chatId: 'c1', initialContent: 'Ouvre Paint', clientTools: ['run_command'] }),
      { pcReady: false, servers: [], seen: [] },
    ),
    null,
  );
  assert.equal(
    N.planRequest(
      `${API}/chats/${uuid}`,
      JSON.stringify({ content: 'Ouvre Paint', clientTools: ['run_command'] }),
      state,
    ),
    null,
  );
  // Serveur MCP local nommé dans le message.
  const mcp = N.planRequest(
    `${API}/chats/stream`,
    JSON.stringify({ chatId: 'c2', initialContent: 'Ajoute un cube dans Blender', clientTools: ['run_command'] }),
    { pcReady: false, servers: ['blender'], seen: [] },
  );
  assert.match(JSON.parse(mcp.raw).initialContent, /\(FS Plus : ton outil run_command peut lancer `fsmcp help`/);
});

test('consigne renvoyée quand la liste des serveurs change dans une conversation', () => {
  const uuid = 'aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb';
  const post = (content, state) =>
    N.planRequest(
      `${API}/chats/${uuid}/stream`,
      JSON.stringify({ content, clientTools: ['run_command'] }),
      state,
    );
  assert.equal(N.noteSig('abc'), N.noteSig('abc'));
  assert.notEqual(N.noteSig('abc'), N.noteSig('abd'));
  const before = N.notesText(true, []);
  const seen = [{ id: uuid, sig: N.noteSig(before) }];
  // Roblox Studio est connecté après le début de la conversation : le message suivant reçoit la
  // consigne mise à jour, même s'il ne parle pas de Roblox.
  const later = post('Fais-le', { pcReady: true, servers: ['Roblox_Studio'], seen });
  assert.notEqual(later, null);
  const text = JSON.parse(later.raw).content;
  assert.match(text, /^Fais-le\n\n\(FS Plus : /);
  assert.match(text, /list_roblox_studios/);
  // La même consigne n'est pas répétée.
  assert.equal(
    post('Fais-le', { pcReady: true, servers: ['Roblox_Studio'], seen: [{ id: uuid, sig: later.sig }] }),
    null,
  );
  // Un serveur retiré change aussi la consigne.
  const removed = post('Explique les fractions', {
    pcReady: true,
    servers: ['blender'],
    seen: [{ id: uuid, sig: later.sig }],
  });
  assert.notEqual(removed, null);
  assert.doesNotMatch(JSON.parse(removed.raw).content, /list_roblox_studios/);
});

test('nettoyage des anciennes consignes collées à la fin des messages', () => {
  const pc =
    "\n\n(FS Plus est installé sur mon PC et j'ai activé son contrôle du PC. Ton outil run_command " +
    'lance les commandes sur ce PC : avec la commande `fsplus`, tu vois mon écran (ou `zoom reset`). ' +
    "Si ma demande en a besoin, `fsplus help` explique comment faire.)";
  const mcp =
    '\n\n(Des serveurs MCP locaux sont installés sur mon PC et branchés dans FS Plus : ' +
    'Roblox_Studio, blender. Ton outil run_command peut les utiliser ; si un appel échoue, ' +
    'dis-le simplement.)';
  assert.equal(N.stripNotes('Utilise mon PC devant moi.' + mcp + pc), 'Utilise mon PC devant moi.');
  assert.equal(N.stripNotes('Utilise mon PC devant moi.' + pc), 'Utilise mon PC devant moi.');
  assert.equal(N.stripNotes('Utilise mon PC devant moi.' + mcp), 'Utilise mon PC devant moi.');
  // Un message normal avec des parenthèses reste intact.
  const normal = 'Explique-moi (en bref) les fractions.\n\n(Note : je suis en 4e.)';
  assert.equal(N.stripNotes(normal), normal);
  assert.equal(N.stripNotes('Calcule (2 + 3) x 4'), 'Calcule (2 + 3) x 4');
  assert.equal(N.stripNotes('Question (sans réponse)' + pc), 'Question (sans réponse)');
  assert.equal(N.stripNotes(''), '');
  assert.equal(N.stripNotes(null), '');
});

test('pont : consigne ajoutée à l’envoi, bloc retiré des instructions personnalisées', async () => {
  const calls = [];
  const storage = new Map();
  let onMessage = null;
  const real = async (input, options) => {
    const url = String(input);
    const method = String(options?.method ?? 'GET').toUpperCase();
    calls.push({ url, method, body: options?.body ?? '' });
    if (url.endsWith('/user/instructions') && method === 'GET') {
      return new Response(
        JSON.stringify({ customInstructions: 'Réponds en français.\n\n<fsplus>\nancien bloc\n</fsplus>' }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const win = {
    fetch: real,
    chrome: {
      webview: {
        addEventListener: (name, fn) => {
          if (name === 'message') onMessage = fn;
        },
        postMessage: () => {},
      },
    },
    __TAURI_INTERNALS__: { invoke: async (name) => (name === 'desktop_session' ? { accessToken: 'jeton' } : {}) },
  };
  const localStorage = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
  };
  vm.runInNewContext(source, { window: win, localStorage, setTimeout, clearTimeout, Headers, Response });
  onMessage({ data: 'fsplus:control:ready' });
  onMessage({ data: 'fsplus:mcp-servers:{"servers":[]}' });
  const chat = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const post = (url, body) =>
    win.fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  await post(`${API}/chats/stream`, { chatId: chat, initialContent: 'Ouvre Paint', clientTools: ['run_command'] });
  const sent = JSON.parse(calls.filter((call) => call.method === 'POST').at(-1).body);
  assert.match(sent.initialContent, /^Ouvre Paint\n\n\(FS Plus : ton outil run_command peut lancer `fsplus help`/);
  // Même conversation : plus de consigne.
  await post(`${API}/chats/${chat}/stream`, { content: 'Clique sur OK', clientTools: ['run_command'] });
  assert.equal(JSON.parse(calls.filter((call) => call.method === 'POST').at(-1).body).content, 'Clique sur OK');
  // Message ordinaire : rien non plus.
  await post(`${API}/chats/${chat}/stream`, { content: 'Explique les fractions', clientTools: ['run_command'] });
  assert.equal(JSON.parse(calls.filter((call) => call.method === 'POST').at(-1).body).content, 'Explique les fractions');
  // Roblox Studio est connecté plus tard : le message suivant reçoit la consigne à jour.
  onMessage({ data: 'fsplus:mcp-servers:{"servers":["Roblox_Studio"]}' });
  await post(`${API}/chats/${chat}/stream`, { content: 'Continue', clientTools: ['run_command'] });
  const updated = JSON.parse(calls.filter((call) => call.method === 'POST').at(-1).body);
  assert.match(updated.content, /^Continue\n\n\(FS Plus : /);
  assert.match(updated.content, /list_roblox_studios/);
  // Même consigne une deuxième fois : plus rien.
  await post(`${API}/chats/${chat}/stream`, { content: 'Encore', clientTools: ['run_command'] });
  assert.equal(JSON.parse(calls.filter((call) => call.method === 'POST').at(-1).body).content, 'Encore');
  const stored = JSON.parse(storage.get('fsp-notes:chats'));
  assert.equal(typeof stored.at(-1), 'object');
  assert.equal(stored.at(-1).id, chat);
  // Le bloc des anciennes instructions personnalisées est retiré au lancement.
  await new Promise((done) => setTimeout(done, 1100));
  const patch = calls.find((call) => call.method === 'PATCH' && call.url.endsWith('/user/instructions'));
  assert.notEqual(patch, undefined);
  assert.equal(JSON.parse(patch.body).customInstructions, 'Réponds en français.');
});

test('nettoyage des messages de la conversation (GET /chats/{id})', () => {
  const data = {
    id: 'c1',
    chatMessages: [
      {
        role: 'user',
        content:
          'Utilise mon PC.' +
          "\n\n(FS Plus est installé sur mon PC et j'ai activé son contrôle du PC. Ton outil run_command lance les commandes.)",
      },
      { role: 'assistant', content: 'OK' },
      { role: 'user', content: 'Explique (en bref).' },
    ],
  };
  assert.equal(N.stripChat(data), true);
  assert.equal(data.chatMessages[0].content, 'Utilise mon PC.');
  assert.equal(data.chatMessages[2].content, 'Explique (en bref).');
  assert.equal(N.stripChat(data), false);
  assert.equal(N.stripChat(null), false);
  assert.equal(N.stripChat({ chatMessages: 'x' }), false);
});
