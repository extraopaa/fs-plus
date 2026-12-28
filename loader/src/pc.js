// Contrôle du PC : l'IA lance `fsplus ...` avec run_command, un outil de l'application.
// FS Plus y répond lui-même, puis joint la capture comme image au message suivant.
// Le jeton du compte reste dans la page.
{
  const API = 'https://api.francestudent.org';
  const NOTE =
    '\n\n(FS Plus est installé sur mon PC et j\'ai activé son contrôle du PC. Ton outil run_command ' +
    'lance les commandes sur ce PC : avec la commande `fsplus`, tu vois mon écran et tu utilises ' +
    'ma souris et mon clavier. Commandes : `screenshot`, `screens`, `zoom x y w h` (ou `zoom reset`), ' +
    '`elements [mot]`, `read`, `windows [n] [mot]`, `info`, `open`, `url`, `focus`, `move x y`, ' +
    '`click x y` ou `click "Nom"`, `drag`, `scroll`, ' +
    '`type` / `paste "texte" [in "Champ"]`, `keys`, `wait`, `wait stable`, `waitfor "texte"`, ' +
    '`journal [n|clear]`, `version`, `help [commande]`. Chaque commande renvoie une capture ; ses ' +
    'coordonnées sont celles de la dernière capture. ' +
    '`screenshot N` choisit l\'écran (voir `screens`) et le garde pour les actions suivantes. ' +
    'Regarde chaque capture avant de continuer, utilise `elements` ou `zoom` pour viser juste, ' +
    '`paste` pour les textes longs et `wait stable` après un chargement. Ne tape jamais de mot de ' +
    'passe. `fsplus help` donne la liste complète, `fsplus help <commande>` le détail d\'une commande.)';
  const DAY = 86400;
  const real = window.fetch;
  const bridge = window.chrome.webview;
  const waiting = new Map();
  const captures = new Map();
  const told = new Set();
  // Attentes des commandes exécutées en arrière-plan (canal work, op « shell »).
  const jobs = new Map();
  let ready = false;
  let serial = 0;
  let shellSerial = 0;

  bridge.addEventListener('message', ({ data }) => {
    if (typeof data !== 'string') return;
    if (data.startsWith('fsplus:control:')) {
      ready = data.startsWith('fsplus:control:ready');
      if (!ready) told.clear();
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
        captures.set(name, await upload(image, name));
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

  // Message vers une conversation : consigne au premier, captures avec les résultats d'outils.
  const prepare = (url, options) => {
    const path = url.slice(API.length).split('?')[0];
    if (!/^\/chats\/(stream|[0-9a-f-]{36})$/.test(path)) return options;
    const body = JSON.parse(options.body);
    if (body.toolResults?.length) {
      const files = [];
      for (const [name, file] of captures) {
        if (body.toolResults.some((r) => r.output?.includes(name))) {
   files.push(file);
   captures.delete(name);
        }
      }
      if (!files.length) return options;
      body.files = [...(body.files ?? []), ...files];
    } else {
      const chat = path === '/chats/stream' ? body.chatId : path.slice(7);
      const field = path === '/chats/stream' ? 'initialContent' : 'content';
      const able = ready && body.clientTools?.includes('run_command');
      if (!able || told.has(chat) || !body[field]) return options;
      told.add(chat);
      body[field] += NOTE;
    }
    return { ...options, body: JSON.stringify(body) };
  };

  window.fetch = function (input, options) {
    // Appels des Colocs : ni consigne ni interception.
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
   return real.call(window, input, prepare(url, options));
        }
      } catch (e) {
 // La demande d'origine part telle quelle.
        bridge.postMessage(`fsplus:report:contrôle du PC : ${e.name}`);
      }
    }
    return real.apply(window, arguments);
  };
}
