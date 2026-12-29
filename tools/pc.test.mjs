// Contrôle du PC : captures envoyées au compte, jointes au tour, puis supprimées du stockage
// France Student dès que le tour est fini. Faux réseau, sans l'application :
// node --test tools/pc.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../loader/src/pc.js', import.meta.url), 'utf8');
const API = 'https://api.francestudent.org';
const CHAT = '11111111-2222-3333-4444-555555555555';

const tick = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

// Prépare un faux environnement : pont natif, session, fetch enregistré, flux SSE fabriqués.
const setup = () => {
  const calls = [];
  const listeners = [];
  const timers = [];
  const streams = [];
  const fetch = async (url, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    calls.push({ url: String(url), method, headers: options.headers, body: options.body });
    if (String(url).startsWith(`${API}/filesv2?`) && method === 'POST') {
      return new Response(JSON.stringify({ id: `file-${calls.length}` }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (String(url).startsWith(`${API}/filesv2/`) && method === 'DELETE') {
      return new Response(null, { status: 200 });
    }
    if (String(url).startsWith(`${API}/chats/`) && method === 'POST') {
      const next = streams.shift();
      if (!next) throw new Error('flux SSE non préparé');
      return next();
    }
    throw new Error(`appel inattendu ${method} ${url}`);
  };
  const window = {
    fetch,
    chrome: {
      webview: {
        addEventListener: (name, fn) => listeners.push(fn),
        postMessage: () => {},
      },
    },
    __TAURI_INTERNALS__: {
      invoke: async (name) => (name === 'desktop_session' ? { accessToken: 'tok' } : null),
    },
  };
  const sandbox = {
    window,
    Response,
    Request,
    Headers,
    FormData,
    File,
    Blob,
    URLSearchParams,
    TextDecoder,
    TextEncoder,
    ReadableStream,
    Uint8Array,
    atob,
    setTimeout: (fn, ms) => {
      const handle = setTimeout(fn, ms);
      handle.unref?.();
      timers.push({ fn, ms, handle });
      return handle;
    },
    clearTimeout,
    console,
    Date,
  };
  vm.runInNewContext(source, sandbox);
  const message = (data) => {
    for (const fn of listeners) fn({ data });
  };
  const receive = (id, answer) => message('fsplus:pc:' + JSON.stringify({ id, ...answer }));
  return { calls, timers, streams, window, message, receive };
};

// Flux SSE : liste de blocs `{ type, ... }`, éventuellement découpés en petits morceaux.
const sse = (blocks, chunkSize = 0) => () => {
  const text = blocks.map((b) => `event: ${b.type}\ndata: ${JSON.stringify(b)}\n\n`).join('');
  const bytes = new TextEncoder().encode(text);
  const body = new ReadableStream({
    start(controller) {
      if (!chunkSize) {
        controller.enqueue(bytes);
        controller.close();
        return;
      }
      for (let i = 0; i < bytes.length; i += chunkSize) controller.enqueue(bytes.slice(i, i + chunkSize));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
};

const completed = (toolCalls = []) => ({
  type: 'completed',
  message: { role: 'assistant', content: toolCalls.length ? '' : 'Terminé.', toolCalls },
});

// Lance un outil `run_command` « fsplus screenshot » et renvoie le résultat et l'id du fichier.
const screenshot = async (env) => {
  const pending = env.window.fetch('http://tauri.localhost/ipc/desktop_tools_run', {
    method: 'POST',
    body: JSON.stringify({ name: 'run_command', arguments: { command: 'fsplus screenshot' } }),
  });
  await tick();
  env.receive(1, { ok: true, text: 'capture', image: 'AAAA' });
  const result = await (await pending).json();
  const upload = env.calls.find((c) => c.method === 'POST' && c.url.startsWith(`${API}/filesv2?`));
  assert.ok(upload, 'capture envoyée à /filesv2');
  assert.match(result.output, /Screenshot attached as an image: fsplus-\d+-1\.jpg/);
  return { output: result.output };
};

const chat = (env, body, stream) => {
  env.streams.push(stream);
  return env.window.fetch(`${API}/chats/${CHAT}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
};

const uploads = (env) => env.calls.filter((c) => c.method === 'POST' && c.url.startsWith(`${API}/filesv2?`));
const chats = (env) => env.calls.filter((c) => c.method === 'POST' && c.url.startsWith(`${API}/chats/`));
const deletes = (env) => env.calls.filter((c) => c.method === 'DELETE');

test('la capture reste pendant le tour, puis part à la réponse finale', async () => {
  const env = setup();
  const { output } = await screenshot(env);
  assert.equal(uploads(env).length, 1);
  const firstId = 'file-1';

  // Premier tour avec la capture : le modèle demande un autre outil, rien n'est supprimé.
  await chat(
    env,
    { toolResults: [{ callId: 'a', output }] },
    sse([
      { type: 'response.output_text.delta', delta: 'Je regarde.' },
      completed([{ callId: 'b', name: 'run_command' }]),
    ])
  );
  await tick();
  assert.equal(chats(env).length, 1);
  assert.deepEqual(JSON.parse(chats(env)[0].body).files, [firstId]);
  assert.equal(deletes(env).length, 0);

  // Deuxième tour sans nouvelle capture : la réponse finale termine le tour et supprime le fichier.
  await chat(
    env,
    { toolResults: [{ callId: 'b', output: 'autre résultat' }] },
    sse([{ type: 'response.output_text.delta', delta: 'Fini.' }, completed()], 7)
  );
  await tick();
  assert.equal(deletes(env).length, 1);
  assert.equal(deletes(env)[0].url, `${API}/filesv2/${firstId}`);
  assert.equal(deletes(env)[0].headers.authorization, 'Bearer tok');
  assert.equal(JSON.parse(chats(env)[1].body).files, undefined);
});

test('réponse finale directe : suppression dès la fin du flux, même coupé en morceaux', async () => {
  const env = setup();
  const { output } = await screenshot(env);
  await chat(env, { toolResults: [{ callId: 'a', output }] }, sse([completed()], 5));
  await tick();
  assert.equal(deletes(env).length, 1);
  assert.equal(deletes(env)[0].url, `${API}/filesv2/file-1`);
});

test('création de conversation (/chats/stream) : chatId du corps et suppression à la fin', async () => {
  const env = setup();
  const { output } = await screenshot(env);
  env.streams.push(sse([completed()]));
  await env.window.fetch(`${API}/chats/stream`, {
    method: 'POST',
    body: JSON.stringify({ chatId: CHAT, toolResults: [{ callId: 'a', output }] }),
  });
  await tick();
  assert.equal(deletes(env).length, 1);
});

test('erreur du serveur ou flux interrompu : suppression quand même', async () => {
  const env = setup();
  const { output } = await screenshot(env);
  await chat(
    env,
    { toolResults: [{ callId: 'a', output }] },
    sse([
      { type: 'response.output_text.delta', delta: '...' },
      { type: 'response.failed', message: 'échec' },
    ])
  );
  await tick();
  assert.equal(deletes(env).length, 1);

  // Réponse non diffusée (erreur 500) : le tour est fini lui aussi.
  const env2 = setup();
  const second = await screenshot(env2);
  await chat(env2, { toolResults: [{ callId: 'a', output: second.output }] }, () => new Response(null, { status: 500 }));
  await tick();
  assert.equal(deletes(env2).length, 1);
});

test('capture jamais jointe : supprimée après le délai de secours', async () => {
  const env = setup();
  await screenshot(env);
  assert.equal(deletes(env).length, 0);
  const life = env.timers.find((t) => t.ms === 5 * 60 * 1000);
  assert.ok(life, 'minuteur de secours posé');
  life.fn();
  await tick();
  assert.equal(deletes(env).length, 1);
  assert.equal(deletes(env)[0].url, `${API}/filesv2/file-1`);
});

test('plusieurs captures dans un même tour : toutes supprimées à la fin', async () => {
  const env = setup();
  const first = await screenshot(env);
  await chat(
    env,
    { toolResults: [{ callId: 'a', output: first.output }] },
    sse([completed([{ callId: 'b', name: 'run_command' }])])
  );
  await tick();
  const pending = env.window.fetch('http://tauri.localhost/ipc/desktop_tools_run', {
    method: 'POST',
    body: JSON.stringify({ name: 'run_command', arguments: { command: 'fsplus click 10 10' } }),
  });
  await tick();
  env.receive(2, { ok: true, text: 'capture 2', image: 'AAAA' });
  const result = await (await pending).json();
  await chat(env, { toolResults: [{ callId: 'b', output: result.output }] }, sse([completed()]));
  await tick();
  assert.equal(deletes(env).length, 2);
  assert.notEqual(deletes(env)[0].url, deletes(env)[1].url);
});
