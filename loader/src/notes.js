// Consignes FS Plus (contrôle du PC, serveurs MCP locaux). Elles ne sont plus écrites dans les
// « Instructions personnalisées » du compte : l'application les envoie avec chaque message.
// À la place, une consigne d'une ligne est ajoutée au message de l'utilisateur au moment de
// l'envoi (POST /chats/stream ou /chats/{id}/stream) : toujours au premier message d'une
// conversation (même demande vague), et sur un message suivant s'il demande d'agir sur le PC
// (écran, souris, clavier, ouvrir une appli...) ou d'utiliser un serveur MCP local, ou si la
// consigne a changé depuis la dernière fois dans cette conversation (serveur ajouté ou retiré,
// contrôle du PC activé...). La liste `seen` (localStorage) garde pour chaque conversation
// l'empreinte de la dernière consigne reçue ; les anciens identifiants seuls restent lus. La
// consigne n'est ajoutée que si l'outil run_command est dans la requête.
// Le détail des commandes et des règles est donné à l'IA seulement quand elle en a besoin, par
// `fsplus help` (loader/src/control/commands.rs) et `fsmcp help` (work-core/src/mcp.rs).
// Le bloc <fsplus>…</fsplus> laissé par les anciennes versions dans les instructions
// personnalisées est retiré au lancement. Les anciennes consignes collées aux messages
// ((FS Plus …), (Des serveurs MCP …)) sont retirées à l'affichage (GET /chats/{id}).
{
  const API = 'https://api.francestudent.org';
  const SEEN_KEY = 'fsp-notes:chats';
  const SEEN_MAX = 200;
  const pcPart = '`fsplus help` pour l\'écran, la souris et le clavier';
  const mcpPart = (servers) => {
    const names = (Array.isArray(servers) ? servers : []).map(String).filter(Boolean);
    if (!names.length) return '';
    // 5 noms au plus : une longue liste ferait gonfler la consigne.
    const list = names.slice(0, 5).join(', ') + (names.length > 5 ? ', …' : '');
    if (!names.some((name) => /^roblox_studio$/i.test(name))) {
      return '`fsmcp help` pour les serveurs MCP locaux (' + list + ')';
    }
    // Roblox Studio : la première commande est dans la consigne pour que l'IA le voie tout de suite.
    return (
      '`fsmcp call Roblox_Studio list_roblox_studios \'{}\'` pour Roblox Studio (ou `fsmcp help` : ' +
      list +
      ')'
    );
  };
  // La consigne n'est ajoutée que dans une requête qui a l'outil run_command : inutile d'écrire
  // « sinon, ignore cette consigne ».
  const withIntro = (parts) =>
    parts.length ? 'FS Plus : ton outil run_command peut lancer ' + parts.join(', et ') + '.' : '';
  const pcNote = () => withIntro([pcPart]);
  const mcpNote = (servers) => withIntro([mcpPart(servers)].filter(Boolean));
  // Texte des consignes FS Plus selon l'état : contrôle du PC prêt, serveurs MCP configurés.
  const notesText = (pcReady, servers) => withIntro([pcReady ? pcPart : '', mcpPart(servers)].filter(Boolean));

  // Texte sans accents ni majuscules : « Écran » devient « ecran ».
  const fold = (text) =>
    String(text ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  // Mots qui demandent d'agir sur le PC : écran, souris, fenêtres, applis courantes, actions.
  const PC_INTENT = new RegExp(
    [
      '\\becran\\b', 'screenshot', '\\bcapture\\b', '\\bsouris\\b', '\\bmouse\\b', '\\bclavier\\b', 'keyboard',
      '\\bordinateur\\b', '\\bordi\\b', '\\bcomputer\\b', '\\bpc\\b', '\\bbureau\\b', '\\bdesktop\\b',
      '\\bfenetre\\b', '\\bwindow\\b', '\\bonglet\\b', '\\bnavigateur\\b', '\\bbrowser\\b', '\\bcurseur\\b',
      '\\bcursor\\b', '\\bicone\\b', '\\bbouton\\b', '\\bbutton\\b', '\\bchamp\\b', '\\bpopup\\b',
      'boite de dialogue', 'barre des taches', 'taskbar', 'menu demarrer', 'presse-papiers', 'clipboard',
      '\\bpaint\\b', '\\bexcel\\b', 'powerpoint', '\\bword\\b', 'notepad', 'bloc-notes', 'calculatrice',
      '\\bcalculator\\b', 'explorateur', '\\bchrome\\b', '\\bfirefox\\b', 'microsoft edge', '\\bvscode\\b',
      'visual studio code', '\\bdiscord\\b', '\\bspotify\\b', '\\bsteam\\b',
      '\\bouvre\\b', '\\bouvrir\\b', '\\bopen\\b', '\\blance\\b', '\\blancer\\b', '\\blaunch\\b',
      '\\bclique', '\\bcliquer\\b', '\\bclick\\b', '\\btape\\b', '\\btaper\\b', '\\bsaisi', '\\bsaisir\\b',
      '\\bdessine', '\\bdessiner\\b', '\\bpeins\\b', '\\bpeindre\\b', '\\bdeplace', '\\bdeplacer\\b',
      '\\bglisse', '\\bglisser\\b', '\\bdrag\\b', '\\bdefile', '\\bdefiler\\b', '\\bscroll\\b',
      '\\bva sur\\b', '\\bvas sur\\b', '\\baller sur\\b', 'site web', 'page web', 'sur le site', 'sur internet',
      'mon (?:ordi|ordinateur|pc|bureau)', '\\btelecharg', '\\binstall', '\\bferme (?:la|le|cette)\\b',
      '\\bprends (?:une|un) (?:capture|photo|screenshot)',
    ].join('|'),
    'i',
  );

  // Mots qui demandent un document (Word, PDF, rapport, compte-rendu, Canvas...).
  const DOC_INTENT = /\b(?:word|docx|docs|gdoc|google docs|pdf|rapport|compte[- ]rendu|lettre de motivation|cv|fiche de revision|synthese|document|canvas|memo|devis|facture|contrat)\b/i;
  // Mots qui demandent une génération d'image ou une illustration.
  const IMG_INTENT = /\b(?:genere[rz]?|cree[rz]?|fais|faire|dessine[rz]?|illustre[rz]?|affiche[rz]?)\s+(?:moi\s+)?(?:une?\s+|des\s+|l['’])?(?:image|photo|illustration|visuel|dessin|logo|miniature|affiche|poster|schema|diagramme|couverture|banniere|wallpaper|fond d['’]ecran)|\b(?:dall[- ]?e|flux|imagen|gpt[- ]?image|fs-img)\b/i;
  const docNote = 'FS Plus : pour un document exportable (Word/PDF/Canvas), mets le document complet en Markdown dans un bloc ```fs-doc avec # Titre en première ligne (insère ![Légende](fs-img: prompt visuel détaillé) quand une illustration est utile).';
  const imgNote = 'FS Plus : pour générer une image directement dans le chat ou Work avec les modèles d\'image, mets le prompt visuel détaillé dans un bloc ```fs-img (ou ![Légende](fs-img: prompt)).';

  // Mots des serveurs MCP locaux : nom complet, nom avec « _ », premier mot (3 lettres au moins).
  const serverWords = (servers) =>
    (Array.isArray(servers) ? servers : [])
      .map((name) => fold(name).replace(/[_\s]+/g, ' ').trim())
      .filter(Boolean)
      .flatMap((name) => [name, name.replace(/ /g, '_'), name.split(' ')[0]].filter((word) => word.length >= 3));

  // Vrai si le message de l'utilisateur peut demander le contrôle du PC ou un serveur MCP local.
  const wantsNotes = (text, pcReady, servers) => {
    const folded = fold(text);
    if (!folded) return false;
    if (pcReady && PC_INTENT.test(folded)) return true;
    if (serverWords(servers).some((word) => folded.includes(word))) return true;
    return /\bfsplus\b|\bfsmcp\b/.test(folded);
  };

  // Empreinte courte d'une consigne (FNV-1a) : même texte, même empreinte.
  const noteSig = (text) => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1) {
      hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
    }
    return hash.toString(16);
  };

  // Requête de conversation à modifier, ou null. Premier message : POST /chats/stream, le texte
  // est `initialContent` ; message suivant : POST /chats/{id}/stream, le texte est `content`.
  // Rien n'est ajouté sans l'outil run_command, si le message est vide, si la conversation a déjà
  // reçu la même consigne, ou pour un message suivant qui ne parle ni du PC ni des serveurs MCP
  // locaux, sauf si la consigne a changé depuis la dernière fois (nouveau serveur, contrôle du PC
  // activé...).
  const planRequest = (url, raw, state) => {
    if (typeof raw !== 'string') return null;
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return null;
    }
    if (!body || typeof body !== 'object') return null;
    const tools = Array.isArray(body.clientTools) ? body.clientTools : [];
    const first = /^https:\/\/api\.francestudent\.org\/chats\/stream(?:\?|$)/i.test(url);
    let chatId = '';
    if (first) {
      chatId = typeof body.chatId === 'string' ? body.chatId : '';
    } else {
      const match = /^https:\/\/api\.francestudent\.org\/chats\/([0-9a-f-]{36})\/stream(?:\?|$)/i.exec(url);
      if (!match) return null;
      chatId = match[1];
    }
    const key = first ? 'initialContent' : 'content';
    const text = typeof body[key] === 'string' ? body[key] : '';
    if (!text.trim()) return null;
    const folded = fold(text);
    if (body.enableCanvas === true && !tools.includes('run_command')) return null;
    const wantsDoc = body.enableCanvas !== true && DOC_INTENT.test(folded);
    const wantsImg = body.enableCanvas !== true && IMG_INTENT.test(folded);
    if (!tools.includes('run_command')) {
      const extra = [];
      if (wantsDoc) extra.push(docNote);
      else if (wantsImg) extra.push(imgNote);
      if (!extra.length) return null;
      const next = { ...body, [key]: text.replace(/\s+$/, '') + '\n\n(' + extra.join(' ') + ')' };
      return { chatId, raw: JSON.stringify(next), sig: '' };
    }
    const pcReady = Boolean(state?.pcReady);
    const servers = state?.servers;
    const baseNote = notesText(pcReady, servers);
    const parts = [];
    const sig = baseNote ? noteSig(baseNote) : '';
    const seen = Array.isArray(state?.seen) ? state.seen : [];
    const prev = chatId
      ? seen.find((entry) => (typeof entry === 'string' ? entry : entry?.id) === chatId)
      : undefined;
    const prevSig = prev && typeof prev === 'object' ? String(prev.sig ?? '') : '';
    const changed = Boolean(prevSig) && prevSig !== sig;
    if (baseNote && !(prev && prevSig === sig) && (first || changed || wantsNotes(text, pcReady, servers))) {
      parts.push(baseNote);
    }
    if (wantsDoc) parts.push(docNote);
    else if (wantsImg) parts.push(imgNote);
    if (!parts.length) return null;
    const next = { ...body, [key]: text.replace(/\s+$/, '') + '\n\n(' + parts.join(' ') + ')' };
    return { chatId, raw: JSON.stringify(next), sig: sig || prevSig };
  };

  const trim = (text) => String(text ?? '').replace(/^\s+|\s+$/g, '');

  // Instructions personnalisées sans l'ancien bloc FS Plus, puis avec le bloc courant (ou sans
  // lui). Sert au retrait du bloc laissé par les anciennes versions.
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

  window.__fspNotes = {
    mergeInstructions,
    stripNotes,
    stripChat,
    mcpNote,
    pcNote,
    notesText,
    wantsNotes,
    noteSig,
    planRequest,
  };

  const bridge = window.chrome && window.chrome.webview;
  if (!bridge) {
    // Page hors FS Plus (tests) : seuls les helpers purs sont exposés.
  } else {
    const real = window.fetch;
    let pcReady = false; // contrôle du PC prêt (fsplus:control:ready)
    let servers = []; // serveurs MCP locaux configurés (fsplus:mcp-servers:{servers:[...]})

    const seenChats = () => {
      try {
        const raw = JSON.parse(localStorage.getItem(SEEN_KEY) || '[]');
        return Array.isArray(raw)
          ? raw.filter(
              (entry) =>
                typeof entry === 'string' ||
                (entry && typeof entry === 'object' && typeof entry.id === 'string'),
            )
          : [];
      } catch {
        return [];
      }
    };
    const rememberChat = (chatId, sig) => {
      if (!chatId) return;
      try {
        const list = seenChats().filter(
          (entry) => (typeof entry === 'string' ? entry : entry.id) !== chatId,
        );
        list.push({ id: String(chatId), sig: String(sig ?? '') });
        localStorage.setItem(SEEN_KEY, JSON.stringify(list.slice(-SEEN_MAX)));
      } catch {
        // Stockage indisponible : la consigne peut être ajoutée de nouveau.
      }
    };

    // Retire le bloc <fsplus> des instructions personnalisées, laissé par les anciennes versions.
    async function cleanInstructions(attempt = 0) {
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
        const after = mergeInstructions(before, '');
        if (after === before) return;
        const patched = await real.call(window, `${API}/user/instructions`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ customInstructions: after }),
        });
        if (!patched.ok) throw new Error('PATCH ' + patched.status);
      } catch (e) {
        if (attempt < 5) setTimeout(() => void cleanInstructions(attempt + 1), 10000 * (attempt + 1));
      }
    }
    setTimeout(() => void cleanInstructions(), 800);

    bridge.addEventListener('message', ({ data }) => {
      if (typeof data !== 'string') return;
      if (data.startsWith('fsplus:control:')) {
        pcReady = data.startsWith('fsplus:control:ready');
      } else if (data.startsWith('fsplus:mcp-servers:')) {
        let next = [];
        try {
          const raw = JSON.parse(data.slice(19));
          next = Array.isArray(raw?.servers) ? raw.servers.map(String) : [];
        } catch {
          // Message illisible : liste vide.
        }
        servers = next;
      }
    });

    const CHAT_POST = /^https:\/\/api\.francestudent\.org\/chats\/(?:stream|[0-9a-f-]{36}\/stream)(?:\?|$)/i;
    const CHAT_GET = /^https:\/\/api\.francestudent\.org\/chats\/[0-9a-f-]{36}(?:\?|$)/i;

    window.fetch = function (input, options) {
      // Appels des Colocs, de Plan et des MCP : aucune interception.
      if (window.__fspColocCall) return real.call(window, input, options);
      const url = typeof input === 'string' ? input : (input?.url ?? input?.href ?? '');
      const method = String(options?.method ?? 'GET').toUpperCase();
      if (method === 'POST' && options && typeof options.body === 'string' && CHAT_POST.test(url)) {
        try {
          const plan = planRequest(url, options.body, { pcReady, servers, seen: seenChats() });
          if (plan) {
            if (plan.sig) rememberChat(plan.chatId, plan.sig);
            return real.call(this, input, { ...options, body: plan.raw });
          }
        } catch (e) {
          // La demande d'origine part telle quelle.
        }
        return real.apply(this, arguments);
      }
      const answer = real.apply(this, arguments);
      if (method !== 'GET' || !CHAT_GET.test(url)) return answer;
      // Retire les consignes des anciennes versions quand l'application recharge un message.
      try {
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
