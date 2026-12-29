// Consignes FS Plus (contrôle du PC, serveurs MCP locaux). Elles sont écrites une seule fois dans
// les « Instructions personnalisées » du compte (Paramètres > Personnalisation), dans un bloc
// <fsplus>…</fsplus> géré automatiquement, au lieu d'être ajoutées à la fin du premier message de
// chaque conversation : les messages restent propres et les anciennes conversations qui gardent
// une consigne sont nettoyées quand l'application recharge leurs messages (GET /chats/{id}).
{
  const API = 'https://api.francestudent.org';
  const PC_NOTE =
    "FS Plus est installé sur mon PC et j'ai activé son contrôle du PC. Quand ton outil run_command " +
    "est disponible, il lance les commandes sur ce PC : avec la commande `fsplus`, tu vois mon écran " +
    'tu as ton propre pointeur (ma souris reste libre) et tu utilises mon clavier ; sinon, ignore cette consigne. Commandes : ' +
    '`screenshot`, `screens`, `zoom x y w h` (ou `zoom reset`), `elements [mot]`, `read`, ' +
    '`windows [n] [mot]`, `info`, `open`, `url`, `focus`, `move x y`, `click x y` ou ' +
    '`click "Nom"`, `drag`, `scroll`, `type` / `paste "texte" [in "Champ"]`, `keys`, `wait`, ' +
    '`wait stable`, `waitfor "texte"`, `journal [n|clear]`, `version`, `help [commande]`. ' +
    "Les actions n'envoient pas de capture par défaut : une image coûte cher en tokens, donc ajoute " +
    "une ligne `screenshot` ou `zoom ...` dans la même commande seulement quand tu as besoin de voir " +
    "l'écran (sur Mac, chaque commande en envoie encore une). Ses coordonnées sont celles de la " +
    'dernière capture. Sans capture, utilise `elements` (positions exactes), `read`, `windows` ou ' +
    "`waitfor` : c'est du texte, sans image. Groupe les actions dans une même commande et demande " +
    'une capture à la fin du groupe, pas après chaque action ; un échec renvoie une capture. ' +
    "`screenshot N` choisit l'écran (voir `screens`) et le garde pour les actions suivantes. " +
    "Le pointeur de l'IA est une flèche bleue, visible sur l'écran et dans les captures. " +
    "Dans certaines applications Windows modernes, le glisser n'est pas disponible : utilise click, scroll ou keys. " +
    'Pour viser juste, utilise `elements` ou `zoom` ; utilise `paste` pour les textes longs et ' +
    '`wait stable` après un chargement. Ne tape jamais de mot de passe. `fsplus help` donne la ' +
    "liste complète, `fsplus help <commande>` le détail d'une commande.";

  const mcpNote = (servers) => {
    const names = (Array.isArray(servers) ? servers : []).map(String).filter(Boolean);
    if (!names.length) return '';
    const roblox = names.some((name) => /^roblox_studio$/i.test(name));
    const blender = names.some((name) => /^blender$/i.test(name));
    return (
      'Des serveurs MCP locaux sont installés sur mon PC et branchés dans FS Plus : ' +
      names.join(', ') +
      '. Quand ton outil run_command est disponible, il peut les utiliser ; sinon, ignore cette ' +
      'consigne : `fsmcp list` liste leurs outils, `fsmcp find <mot>` cherche un outil par mot, ' +
      "`fsmcp tools <serveur> [mot]` donne les arguments d'un outil, et " +
      "`fsmcp call <serveur> <outil> '<json>'` appelle un outil. Si un serveur ne répond pas ou " +
      'bloque, `fsmcp ping <serveur>` mesure sa réponse et `fsmcp restart <serveur>` le relance. ' +
      "Si un outil n'a qu'un seul texte ou code (par exemple execute_blender_code), ne mets pas de " +
      'JSON : écris `fsmcp call blender execute_blender_code` suivi du code directement, même sur ' +
      'plusieurs lignes. Lance toujours la commande fsmcp telle quelle, sans python ni heredoc. ' +
      'Utilise-les quand ma demande en a besoin ; si un appel échoue, dis-le simplement.' +
      (blender
        ? " Pour Blender : `fsmcp call blender get_viewport_screenshot '{}'` prend une capture de la vue 3D et te l'envoie en image ; utilise-la seulement quand tu as besoin de voir la scène (vérifier une modification, un rendu ou un objet), pas à chaque étape."
        : '') +
      (roblox
        ? " Pour Roblox Studio : commence par `fsmcp call Roblox_Studio list_roblox_studios '{}'` (pas d'autre argument), puis passe l'`id` du Studio dans `studio_id` à chaque autre outil Roblox. Si la liste est vide, dis à l'utilisateur d'ouvrir Roblox Studio et d'activer « Enable Studio as MCP server » dans Assistant > … > Manage MCP Servers (ou Settings > MCP Servers). Si un Studio indique `state: \"Place is not open\"`, ouvre un projet avec `list_place` puis `open_place`, ou demande à l'utilisateur d'en ouvrir un."
        : '')
    );
  };

  // Texte des consignes FS Plus selon l'état : contrôle du PC prêt, serveurs MCP configurés.
  const notesText = (pcReady, servers) => [pcReady ? PC_NOTE : '', mcpNote(servers)].filter(Boolean).join('\n\n');

  const trim = (text) => String(text ?? '').replace(/^\s+|\s+$/g, '');

  // Instructions personnalisées sans l'ancien bloc FS Plus, puis avec le bloc courant (ou sans lui).
  const mergeInstructions = (current, notes) => {
    const base = trim(String(current ?? '').replace(/<fsplus>[\s\S]*?<\/fsplus>/g, ''));
    const body = trim(notes);
    if (!body) return base;
    return (base ? base + '\n\n' : '') + '<fsplus>\n' + body + '\n</fsplus>';
  };

  // Consigne ajoutée avant par FS Plus à la fin d'un message : paragraphe entre parenthèses qui
  // commence par « (FS Plus … » ou « (Des serveurs MCP … ». Plusieurs consignes peuvent se suivre.
  const isNoteTail = (tail) => {
    if (!tail.startsWith('\n\n(') || !tail.endsWith(')')) return false;
    if (tail.length > 4000 || tail.indexOf('\n\n', 2) >= 0) return false;
    return /^\((?:FS Plus\b|Des serveurs MCP\b)/.test(tail.slice(2));
  };

  const stripNotes = (text) => {
    let out = String(text ?? '');
    for (;;) {
      const i = out.lastIndexOf('\n\n(');
      if (i < 0 || !isNoteTail(out.slice(i))) break;
      out = out.slice(0, i);
    }
    return out;
  };

  // Nettoie les messages d'une conversation renvoyée par l'API (GET /chats/{id}).
  const stripChat = (data) => {
    const list = data && Array.isArray(data.chatMessages) ? data.chatMessages : null;
    if (!list) return false;
    let changed = false;
    for (const message of list) {
      if (!message || typeof message.content !== 'string') continue;
      const next = stripNotes(message.content);
      if (next !== message.content) {
        message.content = next;
        changed = true;
      }
    }
    return changed;
  };

  window.__fspNotes = { mergeInstructions, stripNotes, stripChat, mcpNote, pcNote: () => PC_NOTE, notesText };

  const bridge = window.chrome && window.chrome.webview;
  if (!bridge) {
    // Page hors FS Plus (tests) : seuls les helpers purs sont exposés.
  } else {
    const real = window.fetch;
    let pcReady = false; // contrôle du PC prêt (fsplus:control:ready)
    let seenControl = false;
    let servers = []; // serveurs MCP locaux configurés (fsplus:mcp-servers:{servers:[...]})
    let seenServers = false;
    let timer = 0;
    let syncing = false;
    let again = false;
    let failures = 0;

    // Recopie les consignes dans les instructions personnalisées du compte, si elles ont changé.
    async function syncNow() {
      if (syncing) {
        again = true;
        return;
      }
      syncing = true;
      try {
        const session = await window.__TAURI_INTERNALS__?.invoke?.('desktop_session');
        const token = typeof session?.accessToken === 'string' ? session.accessToken : '';
        if (!token) throw new Error('session');
        const headers = {
          authorization: 'Bearer ' + token,
          'content-type': 'application/json',
          accept: 'application/json',
        };
        const current = await real.call(window, `${API}/user/instructions`, { headers });
        if (!current.ok) throw new Error('GET ' + current.status);
        const data = await current.json().catch(() => null);
        const before = typeof data?.customInstructions === 'string' ? data.customInstructions : '';
        const after = mergeInstructions(before, notesText(pcReady, servers));
        if (after !== before) {
          const patched = await real.call(window, `${API}/user/instructions`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ customInstructions: after }),
          });
          if (!patched.ok) throw new Error('PATCH ' + patched.status);
        }
        failures = 0;
      } catch (e) {
        failures++;
        if (failures <= 5) schedule(failures * 10000);
      } finally {
        syncing = false;
        if (again) {
          again = false;
          schedule(150);
        }
      }
    }

    function schedule(delay = 700) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = 0;
        void syncNow();
      }, delay);
    }

    bridge.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string') return;
      if (data.startsWith('fsplus:control:')) {
        const next = data.startsWith('fsplus:control:ready');
        if (!seenControl || next !== pcReady) {
          seenControl = true;
          pcReady = next;
          schedule();
        }
      } else if (data.startsWith('fsplus:mcp-servers:')) {
        let next = [];
        try {
          const raw = JSON.parse(data.slice(19));
          next = Array.isArray(raw?.servers) ? raw.servers.map(String) : [];
        } catch {
          // Message illisible : liste vide.
        }
        if (!seenServers || next.join('\n') !== servers.join('\n')) {
          seenServers = true;
          servers = next;
          schedule();
        }
      }
    });

    // Les consignes ne sont plus ajoutées aux messages : on retire celles des anciennes
    // conversations quand l'application recharge leur contenu.
    window.fetch = function (input, options) {
      const answer = real.apply(this, arguments);
      try {
        const url = typeof input === 'string' ? input : (input?.url ?? input?.href ?? '');
        const method = String(options?.method ?? 'GET').toUpperCase();
        if (method !== 'GET' || !/^https:\/\/api\.francestudent\.org\/chats\/[0-9a-f-]{36}(?:\?|$)/.test(url)) {
          return answer;
        }
        return answer.then((res) => {
          try {
            if (!res || !res.ok || !/json/i.test(res.headers.get('content-type') || '')) return res;
            return res
              .clone()
              .json()
              .then((data) => {
                if (!stripChat(data)) return res;
                const headers = new Headers(res.headers);
                headers.delete('content-length');
                headers.delete('content-encoding');
                return new Response(JSON.stringify(data), {
                  status: res.status,
                  statusText: res.statusText,
                  headers,
                });
              })
              .catch(() => res);
          } catch (e) {
            return res;
          }
        });
      } catch (e) {
        return answer;
      }
    };
  }
}
