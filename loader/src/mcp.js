// MCP locaux : l'IA lance `fsmcp ...` avec run_command, un outil de l'application.
// FS Plus interroge les serveurs MCP installés sur le PC (Blender, Roblox Studio...) et renvoie
// leur réponse. Aucun serveur MCP public ni tunnel : tout passe par la page et le composant natif.
{
  const API = 'https://api.francestudent.org';
  const bridge = window.chrome?.webview;
  if (bridge) {
    const real = window.fetch;
    const waiting = new Map();
    const captures = new Map();
    const told = new Set();
    let ready = false;
    let servers = [];
    let listed = '';
    let serial = 0;

    bridge.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string') return;
      if (data.startsWith('fsplus:mcp-servers:')) {
        try {
          const next = JSON.parse(data.slice(19)).servers;
          if (!Array.isArray(next)) return;
          const key = JSON.stringify(next);
          const changed = key !== listed;
          listed = key;
          servers = next.map(String);
          ready = true;
          // La liste a changé : les prochaines conversations recevront la nouvelle consigne.
          if (changed) told.clear();
        } catch {
          // Message illisible : ignoré.
        }
      } else if (data.startsWith('fsplus:mcp:')) {
        let answer;
        try {
          answer = JSON.parse(data.slice(11));
        } catch {
          return;
        }
        if (typeof answer?.id !== 'number') return;
        const done = waiting.get(answer.id);
        if (!done) return;
        waiting.delete(answer.id);
        done(answer);
      }
    });

    const ext = (mime) =>
      mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : mime === 'image/gif' ? 'gif' : 'png';

    const upload = async (image, name, mime) => {
      const { accessToken } = await window.__TAURI_INTERNALS__.invoke('desktop_session');
      const bytes = Uint8Array.from(atob(image), (c) => c.charCodeAt(0));
      const form = new FormData();
      form.append('file', new File([bytes], name, { type: mime || 'image/png' }));
      const life = new URLSearchParams({
        'expires_after[anchor]': 'created_at',
        'expires_after[seconds]': 86400,
      });
      const answer = await real(`${API}/filesv2?${life}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}` },
        body: form,
      });
      if (!answer.ok) throw new Error(`réponse ${answer.status}`);
      return (await answer.json()).id;
    };

    // Journal local des derniers appels fsmcp (consultable dans Paramètres > MCP), sans réseau.
    const JOURNAL_KEY = 'fsp-mcp:journal';
    const journal = () => {
      try {
        const raw = JSON.parse(localStorage.getItem(JOURNAL_KEY) || '[]');
        return Array.isArray(raw) ? raw : [];
      } catch {
        return [];
      }
    };
    const remember = (entry) => {
      try {
        localStorage.setItem(JOURNAL_KEY, JSON.stringify([entry, ...journal()].slice(0, 30)));
      } catch {
        // Stockage indisponible : le journal reste vide.
      }
      try {
        window.dispatchEvent(new CustomEvent('fsw-mcp:journal'));
      } catch {
        // Événement facultatif.
      }
    };

    const run = async (command) => {
      const id = ++serial;
      const { ok, text, image, mime } = await new Promise((done) => {
        waiting.set(id, done);
        bridge.postMessage(`fsplus:mcp:${id}|${command}`);
      });
      let output = typeof text === 'string' ? text : '';
      if (image) {
        const type = mime || 'image/png';
        const name = `fsplus-mcp-${Date.now()}-${id}.${ext(type)}`;
        try {
          captures.set(name, await upload(image, name, type));
          output += `\nImage attached as an image: ${name}`;
        } catch (e) {
          bridge.postMessage(`fsplus:report:mcp : image non envoyée : ${e?.message ?? e}`);
          output += '\nThe image could not be sent.';
        }
      }
      remember({
        at: Date.now(),
        command: String(command).replace(/\s+/g, ' ').trim().slice(0, 240),
        ok: Boolean(ok),
        output: output.replace(/\s+/g, ' ').trim().slice(0, 220),
      });
      return { output, isError: !ok };
    };

    window.fsMcp = {
      journal: () => journal(),
      clearJournal: () => {
        try {
          localStorage.removeItem(JOURNAL_KEY);
        } catch {
          // Rien à faire.
        }
        try {
          window.dispatchEvent(new CustomEvent('fsw-mcp:journal'));
        } catch {
          // Événement facultatif.
        }
      },
      testServer: async (name) => {
        const server = String(name || '').trim();
        if (!server) return { ok: false, output: 'Missing server name.' };
        const res = await run(`fsmcp tools ${server}`);
        return { ok: !res.isError, output: res.output };
      },
    };

    // Message vers une conversation : consigne au premier message, images avec les résultats d'outils.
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
        const able = ready && servers.length > 0 && body.clientTools?.includes('run_command');
        if (!able || told.has(chat) || !body[field]) return options;
        told.add(chat);
        // Consigne propre au serveur Roblox Studio, ajoutée seulement s'il est configuré.
        const roblox = servers.some((name) => /^roblox_studio$/i.test(String(name)));
        body[field] +=
          '\n\n(Des serveurs MCP locaux sont installés sur mon PC et branchés dans FS Plus : ' +
          servers.join(', ') +
          '. Ton outil run_command peut les utiliser : `fsmcp list` liste leurs outils, ' +
          '`fsmcp find <mot>` cherche un outil par mot, ' +
          "`fsmcp tools <serveur> [mot]` donne les arguments d'un outil, et " +
          "`fsmcp call <serveur> <outil> '<json>'` appelle un outil. Si un serveur ne répond pas ou " +
          'bloque, `fsmcp ping <serveur>` mesure sa réponse et `fsmcp restart <serveur>` le relance. ' +
          "Si un outil n'a qu'un seul " +
          'texte ou code (par exemple execute_blender_code), ne mets pas de JSON : écris ' +
          '`fsmcp call blender execute_blender_code` suivi du code directement, même sur plusieurs ' +
          'lignes. Lance toujours la commande fsmcp telle quelle, sans python ni heredoc. ' +
          'Utilise-les quand ma demande en a besoin ; si un appel échoue, dis-le simplement.' +
          (roblox
            ? " Pour Roblox Studio : commence par `fsmcp call Roblox_Studio list_roblox_studios '{}'` (pas d'autre argument), puis passe l'`id` du Studio dans `studio_id` à chaque autre outil Roblox. Si la liste est vide, dis à l'utilisateur d'ouvrir Roblox Studio et d'activer « Enable Studio as MCP server » dans Assistant > … > Manage MCP Servers (ou Settings > MCP Servers). Si un Studio indique `state: \"Place is not open\"`, ouvre un projet avec `list_place` puis `open_place`, ou demande à l'utilisateur d'en ouvrir un."
            : '') +
          ')';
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
            if (call.name === 'run_command' && /^fsmcp(\s|$)/i.test(command)) {
              const reply = (output, isError) =>
                new Response(JSON.stringify({ output, isError }), {
                  headers: { 'content-type': 'application/json', 'Tauri-Response': 'ok' },
                });
              if (!ready) {
                return reply(
                  'Local MCP is not ready: FS Plus must be running on this computer with at least one local MCP server configured.',
                  true,
                );
              }
              return run(command).then((result) => reply(result.output, result.isError));
            }
          } else if (url.startsWith(`${API}/chats/`)) {
            return real.call(window, input, prepare(url, options));
          }
        } catch (e) {
          // La demande d'origine part telle quelle.
          bridge.postMessage(`fsplus:report:mcp : ${e?.name ?? e}`);
        }
      }
      return real.apply(window, arguments);
    };
  }
  if (!window.fsMcp) {
    window.fsMcp = {
      journal: () => [],
      clearJournal: () => {},
      testServer: async () => ({ ok: false, output: 'FS Plus bridge unavailable.' }),
    };
  }
}
