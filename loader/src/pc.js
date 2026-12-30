// Contrôle du PC : l'IA lance `fsplus ...` avec run_command, un outil de l'application.
// FS Plus y répond lui-même, puis joint la capture comme image au message suivant.
// Chaque capture est supprimée du stockage France Student dès que l'IA n'en a plus besoin.
// Le jeton du compte reste dans la page.
{
  const API = 'https://api.francestudent.org';
  const DAY = 86400;
  // Capture jamais jointe (tour arrêté avant l'envoi du résultat) : supprimée après ce délai.
  const CAPTURE_LIFE = 5 * 60 * 1000;
  const UUID = /^[0-9a-f-]{36}$/i;
  const real = window.fetch;
  const bridge = window.chrome.webview;
  const waiting = new Map();
  const captures = new Map();
  // Captures jointes pendant un tour : conversation -> identifiants à supprimer à la fin.
  const pending = new Map();
  // Attentes des commandes exécutées en arrière-plan (canal work, op « shell »).
  const jobs = new Map();
  let ready = false;
  let serial = 0;
  let shellSerial = 0;
  let looseSerial = 0;

  bridge.addEventListener('message', ({ data }) => {
    if (typeof data !== 'string') return;
    if (data.startsWith('fsplus:control:')) {
      ready = data.startsWith('fsplus:control:ready');
    } else if (data.startsWith('fsplus:pc:')) {
      const answer = JSON.parse(data.slice(10));
      waiting.get(answer.id)?.(answer);
      waiting.delete(answer.id);
    } else if (data.startsWith('fsplus:work:')) {
      let message;
      try {
        message = JSON.parse(data.slice('fsplus:work:'.length));
      } catch {
        return;
      }
      const done = message?.id !== undefined ? jobs.get(message.id) : null;
      if (!done) return;
      jobs.delete(message.id);
      if (message.ok) {
        const value = message.value || {};
        done({ output: String(value.output ?? ''), isError: Boolean(value.isError) });
      } else {
        done({ output: String(message.error || 'FS Plus error.'), isError: true });
      }
    }
  });

  const upload = async (image, name) => {
    const { accessToken } = await window.__TAURI_INTERNALS__.invoke('desktop_session');
    const bytes = Uint8Array.from(atob(image), (c) => c.charCodeAt(0));
    const form = new FormData();
    form.append('file', new File([bytes], name, { type: 'image/jpeg' }));
    const life = new URLSearchParams({
      'expires_after[anchor]': 'created_at',
      'expires_after[seconds]': DAY,
    });
    const answer = await real(`${API}/filesv2?${life}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
      body: form,
    });
    if (!answer.ok) throw new Error(`réponse ${answer.status}`);
    return (await answer.json()).id;
  };

  // Supprime des captures du stockage France Student. Au mieux : sans réseau ou sans session,
  // l'effacement prévu après un jour reste le repli.
  const forget = async (ids) => {
    if (!ids.length) return;
    let token = '';
    try {
      token = (await window.__TAURI_INTERNALS__.invoke('desktop_session'))?.accessToken || '';
    } catch {
      return;
    }
    if (!token) return;
    for (const id of ids) {
      try {
        await real(`${API}/filesv2/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
        });
      } catch {
        // Le fichier expirera tout seul.
      }
    }
  };

  const remember = (chat, ids) => {
    if (!ids.length) return;
    let set = pending.get(chat);
    if (!set) pending.set(chat, (set = new Set()));
    for (const id of ids) set.add(id);
  };

  const release = (chat) => {
    const ids = pending.get(chat);
    if (!ids || !ids.size) return;
    pending.delete(chat);
    void forget([...ids]);
  };

  // Un tour se termine quand sa réponse n'appelle plus d'outil (réponse finale) ou échoue.
  // Les captures jointes pendant ce tour partent alors du stockage.
  const watch = (answer, chat, loose) => {
    const end = (keep) => {
      if (!keep || loose) release(chat);
    };
    return answer.then(
      (res) => {
        let reader = null;
        try {
          const type = res?.headers?.get?.('content-type') || '';
          if (res?.ok && res.body && /text\/event-stream/i.test(type)) {
            reader = res.clone().body?.getReader?.() || null;
          }
        } catch {
          reader = null;
        }
        if (!reader) {
          end(false);
          return res;
        }
        const decoder = new TextDecoder();
        let buffer = '';
        let keep = false;
        const block = (text) => {
          let event = '';
          const data = [];
          for (const raw of text.split('\n')) {
            const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
            if (line.startsWith('event:')) event = line.slice(6).trim();
            else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
          }
          if (!data.length) return;
          let message;
          try {
            message = JSON.parse(data.join('\n'));
          } catch {
            return;
          }
          const type = String(message?.type || event || '');
          if (type === 'completed' || type === 'response.completed') {
            keep = Array.isArray(message?.message?.toolCalls) && message.message.toolCalls.length > 0;
          } else if (type === 'response.failed' || type === 'response.error' || type === 'error') {
            keep = false;
          }
        };
        (async () => {
          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
              let cut;
              while ((cut = buffer.indexOf('\n\n')) >= 0) {
                block(buffer.slice(0, cut));
                buffer = buffer.slice(cut + 2);
              }
            }
            buffer = (buffer + decoder.decode()).replace(/\r\n/g, '\n');
            for (const part of buffer.split('\n\n')) block(part);
            end(keep);
          } catch {
            end(false);
          }
        })();
        return res;
      },
      (error) => {
        end(false);
        throw error;
      }
    );
  };

  const run = async (command) => {
    const id = ++serial;
    const { ok, text, image } = await new Promise((done) => {
      const timer = setTimeout(() => {
        if (!waiting.has(id)) return;
        waiting.delete(id);
        done({
          ok: false,
          text: 'PC control did not answer in time. A dialog may be blocking the screen; check, then try again.',
          image: null,
        });
      }, 120000);
      waiting.set(id, (answer) => {
        clearTimeout(timer);
        done(answer);
      });
      try {
        bridge.postMessage(`fsplus:pc:${id}|${command}`);
      } catch (e) {
        clearTimeout(timer);
        waiting.delete(id);
        done({ ok: false, text: String(e?.message ?? e), image: null });
      }
    });
    let output = text;
    if (image) {
      const name = `fsplus-${Date.now()}-${id}.jpg`;
      try {
        const file = await upload(image, name);
        captures.set(name, file);
        // Résultat jamais joint à la conversation : la capture part quand même après ce délai.
        setTimeout(() => {
          if (captures.get(name) !== file) return;
          captures.delete(name);
          void forget([file]);
        }, CAPTURE_LIFE);
        output += `\nScreenshot attached as an image: ${name}`;
      } catch (e) {
        bridge.postMessage(`fsplus:report:capture non envoyée : ${e.message}`);
        output += '\nThe screenshot could not be sent. Retry with: fsplus screenshot';
      }
    }
    return { output, isError: !ok };
  };

  // Commandes de l'IA hors `fsplus` : lancées en arrière-plan par le composant natif (op « shell »
  // du canal work), sans fenêtre de terminal. La plage d'identifiants est à part de celle de
  // app.js pour ne jamais se mélanger à ses demandes.
  const shell = (args) =>
    new Promise((resolve) => {
      const timeout = Math.max(1, Math.min(600, Math.floor(Number(args?.timeout_seconds) || 0) || 120));
      const id = 900000000 + ++shellSerial;
      const timer = setTimeout(() => {
        jobs.delete(id);
        resolve({ output: 'FS Plus: no answer from the command runner.', isError: true });
      }, timeout * 1000 + 20000);
      jobs.set(id, (result) => {
        clearTimeout(timer);
        resolve(result);
      });
      try {
        bridge.postMessage(
          'fsplus:work:' +
            JSON.stringify({
              id,
              op: 'shell',
              command: String(args?.command || '').trim(),
              cwd: String(args?.cwd || '').trim(),
              timeout,
            })
        );
      } catch (e) {
        clearTimeout(timer);
        jobs.delete(id);
        resolve({ output: String(e?.message ?? e), isError: true });
      }
    });

  // Message vers une conversation : captures jointes aux résultats d'outils. La consigne du
  // contrôle du PC est ajoutée au message par notes.js quand il parle du PC (voir notes.js).
  const prepare = (url, options) => {
    const path = url.slice(API.length).split('?')[0];
    const match = /^\/chats\/(stream|[0-9a-f-]{36})$/.exec(path);
    if (!match) return null;
    const body = JSON.parse(options.body);
    const chat = match[1] === 'stream' ? String(body?.chatId ?? '') : match[1];
    const ids = [];
    if (Array.isArray(body?.toolResults) && body.toolResults.length) {
      for (const [name, file] of captures) {
        if (body.toolResults.some((r) => r.output?.includes(name))) {
          ids.push(file);
          captures.delete(name);
        }
      }
      if (ids.length) body.files = [...(body.files ?? []), ...ids];
    }
    const loose = !UUID.test(chat);
    const key = loose ? `?${++looseSerial}` : chat;
    // Sans nouvelle capture, seules les conversations qui ont des captures en attente sont suivies.
    if (!ids.length && (loose || !pending.has(key))) return null;
    return { options: ids.length ? { ...options, body: JSON.stringify(body) } : options, key, loose, ids };
  };

  window.fetch = function (input, options) {
    // Appels des Colocs : aucune interception.
    if (window.__fspColocCall) return real.call(window, input, options);
    const url = typeof input === 'string' ? input : (input?.href ?? '');
    if (options?.method === 'POST' && typeof options.body === 'string') {
      try {
        if (url.endsWith('/desktop_tools_run') && url.includes('ipc')) {
          const call = JSON.parse(options.body);
          const command = call.arguments?.command?.trim() ?? '';
          if (call.name === 'run_command' && command) {
            const answered = (result) =>
              new Response(
                JSON.stringify({ output: String(result?.output ?? ''), isError: Boolean(result?.isError) }),
                { headers: { 'content-type': 'application/json', 'Tauri-Response': 'ok' } }
              );
            if (/^fsplus(\s|$)/i.test(command)) return run(command).then(answered);
            return shell(call.arguments || {}).then(answered);
          }
        } else if (url.startsWith(`${API}/chats/`)) {
          const next = prepare(url, options);
          if (!next) return real.call(window, input, options);
          remember(next.key, next.ids);
          return watch(real.call(window, input, next.options), next.key, next.loose);
        }
      } catch (e) {
        // La demande d'origine part telle quelle.
        bridge.postMessage(`fsplus:report:contrôle du PC : ${e.name}`);
      }
    }
    return real.apply(window, arguments);
  };
}
