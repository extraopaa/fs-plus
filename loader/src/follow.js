// Suivi d'une génération en cours. L'application garde un indicateur « Réponse en cours »
// sur la conversation dans la barre latérale, et fait défiler le texte qui s'écrit.
// Quand on change de conversation, elle perd les deux : l'indicateur disparaît, et au
// retour plus rien ne défile. FS Plus suit les flux de conversation et remet les deux.
// Il garde aussi la tâche vivante quand on quitte la conversation (l'application coupe
// son flux au départ) et montre la progression en direct au retour.
{
  const API = 'https://api.francestudent.org';
  const UUID = /^[0-9a-f-]{36}$/;
  const real = window.fetch;
  // Conversation -> heure du dernier signe de vie. `null` : la conversation est fermée
  // mais le serveur peut encore écrire.
  const active = new Map();
  const LIFE = 15 * 60 * 1000;
  const report = (e) => {
    try {
      window.chrome.webview.postMessage('fsplus:report:suivi : ' + (e?.name ?? e));
    } catch (_) {}
  };

  // --- Lecture du flux et état d'une tâche (logique pure) --------------------------------

  // Lecteur SSE incrémental : garde la ligne en cours entre deux morceaux.
  const createSse = () => ({ rest: '', event: '', data: [] });
  const feedSse = (sse, chunk) => {
    const out = [];
    sse.rest += chunk;
    for (;;) {
      const i = sse.rest.indexOf('\n');
      if (i === -1) break;
      let line = sse.rest.slice(0, i);
      sse.rest = sse.rest.slice(i + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (line === '') {
        if (sse.data.length) {
          const raw = sse.data.join('\n');
          sse.data = [];
          let data = null;
          try {
            data = JSON.parse(raw);
          } catch (_) {}
          if (data && typeof data === 'object' && !data.type && sse.event) data.type = sse.event;
          out.push({ event: sse.event, data, raw });
        }
        sse.event = '';
        continue;
      }
      if (line.startsWith(':')) continue;
      if (line.startsWith('event:')) sse.event = line.slice(6).trim();
      else if (line.startsWith('data:')) sse.data.push(line.slice(5).replace(/^ /, ''));
    }
    return out;
  };

  const clip = (text, max) => {
    const value = String(text ?? '');
    return value.length > max ? value.slice(0, max - 1) + '…' : value;
  };

  const argsOf = (value) => {
    if (value && typeof value === 'object') return value;
    if (typeof value === 'string' && value.trim()) {
      try {
        const parsed = JSON.parse(value);
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch (_) {
        return {};
      }
    }
    return {};
  };

  // Appel d'outil : `{ id, name, args }`, que les arguments soient un objet ou du JSON.
  const callOf = (raw) => {
    const item = raw && typeof raw === 'object' ? raw : {};
    return {
      id: String(item.callId ?? item.call_id ?? item.id ?? ''),
      name: String(item.name ?? item.type ?? 'outil'),
      args: argsOf(item.arguments ?? item.input ?? item.args),
    };
  };

  const TOOLS = {
    run_command: 'Commande',
    read_file: 'Lecture',
    edit_file: 'Modification',
    write_file: 'Écriture',
    list_directory: 'Dossier',
    search_files: 'Recherche',
  };

  const toolLine = (call) => {
    const label = TOOLS[call?.name] ?? call?.name ?? 'Outil';
    const args = call?.args ?? {};
    const raw = args.command ?? args.path ?? args.query ?? args.url ?? '';
    let detail = typeof raw === 'string' ? raw.trim() : '';
    if (!detail) {
      const keys = Object.keys(args);
      if (keys.length) {
        try {
          detail = JSON.stringify(args);
        } catch (_) {
          detail = '';
        }
      }
    }
    detail = clip(detail.replace(/\s+/g, ' '), 110);
    return detail ? label + ' · ' + detail : label;
  };

  const formatDuration = (ms) => {
    const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const two = (n) => (n < 10 ? '0' + n : String(n));
    const s = total % 60;
    const m = Math.floor(total / 60) % 60;
    const h = Math.floor(total / 3600);
    return h > 0 ? h + ':' + two(m) + ':' + two(s) : m + ':' + two(s);
  };

  const newLive = (id, src, now = Date.now()) => ({
    id,
    src,
    alt: null,
    here: false, // envoyée depuis la conversation ouverte : l'application l'affiche déjà
    resume: false, // créée par la reprise au retour dans la conversation
    title: '',
    text: '',
    think: false,
    pending: null,
    active: [],
    tools: [],
    status: 'run',
    startedAt: now,
    sentAt: now,
    updatedAt: now,
    finished: false,
    finishedAt: 0,
    doneAt: 0,
    stopped: false,
    error: '',
  });

  const TOOL_ITEMS = /^(function_call|custom_tool_call|local_shell_call)$/;

  // Applique un événement du flux (format `response.*` de l'API) à l'état d'une tâche.
  const applyEvent = (live, data, now = Date.now()) => {
    if (!live || !data || typeof data !== 'object') return live;
    live.updatedAt = now;
    const type = String(data.type ?? '');
    if (type === 'response.created') {
      const title = data.chat?.title;
      if (typeof title === 'string' && title) live.title = title;
      if (!live.finished) {
        live.text = '';
        live.think = false;
        live.pending = null;
        live.active = [];
        live.status = 'run';
      }
      return live;
    }
    if (type === 'response.reasoning_summary_text.delta' || type === 'response.reasoning_text.delta') {
      live.think = true;
      return live;
    }
    if (type === 'response.output_text.delta') {
      live.think = false;
      live.pending = null;
      live.text += String(data.delta ?? '');
      return live;
    }
    if (type === 'response.output_item.added' || type === 'response.output_item.done') {
      const item = data.item;
      if (item && TOOL_ITEMS.test(String(item.type ?? ''))) {
        live.pending = callOf(item);
        live.think = false;
      }
      return live;
    }
    if (type === 'completed' || type === 'response.completed') {
      const message = data.message && typeof data.message === 'object' ? data.message : null;
      if (!message) return live;
      const calls = Array.isArray(message.toolCalls) ? message.toolCalls.map(callOf) : [];
      if (typeof message.content === 'string' && message.content) live.text = message.content;
      if (calls.length) {
        // Outils à exécuter par le poste : la tâche continue après leur résultat.
        live.active = calls;
        live.tools = [...live.tools, ...calls];
        live.pending = null;
        live.think = false;
        live.status = 'tool';
      } else {
        live.active = [];
        live.pending = null;
        live.think = false;
        live.status = 'done';
        live.finished = true;
        live.doneAt = now;
      }
      return live;
    }
    if (type === 'response.failed' || type === 'response.error' || type === 'error') {
      live.active = [];
      live.pending = null;
      live.status = 'error';
      live.finished = true;
      live.doneAt = now;
      const reason = data.response?.error?.message ?? data.message ?? data.error?.message ?? '';
      live.error = clip(typeof reason === 'string' ? reason : '', 160);
      return live;
    }
    return live;
  };

  const headingOf = (live) => {
    if (!live) return '';
    if (!live.finished) return live.status === 'tool' ? 'Tâche en cours' : 'Réponse en cours';
    if (live.status === 'error') return 'Échec';
    return live.stopped ? 'Arrêté' : 'Terminé';
  };

  const stepOf = (live) => {
    if (!live || live.finished) return '';
    if (live.status === 'tool' && live.active.length) return live.active.map(toolLine).join('   ·   ');
    if (live.pending) return toolLine(live.pending).replace(/…?$/, '…');
    if (live.text) return '';
    return live.think ? 'Réflexion…' : 'Analyse de la demande…';
  };

  window.__fspFollow = { createSse, feedSse, callOf, toolLine, formatDuration, newLive, applyEvent, headingOf, stepOf };

  // --- État des conversations suivies -----------------------------------------------------

  const lives = new Map(); // conversation -> tâche en direct
  const guarded = new WeakMap(); // signal d'abandon -> conversation
  const cancelled = new Map(); // conversation -> heure du dernier arrêt demandé

  const isLive = (id) => {
    const live = lives.get(id);
    return Boolean(live && !live.finished);
  };

  const currentChatId = () => {
    const m = /^\/chat\/([0-9a-f-]{36})(?:$|[/?#])/.exec(location.pathname || '');
    return m ? m[1] : null;
  };

  const mark = (id) => {
    if (UUID.test(id)) {
      active.set(id, Date.now());
      schedule(true);
    }
  };

  const unmark = (id) => {
    if (active.delete(id)) schedule(true);
  };

  // L'application coupe son flux (AbortController) dès qu'on quitte la conversation.
  // On garde le flux vivant : la génération, les outils et leurs résultats continuent en
  // arrière-plan. Un arrêt demandé (POST stream/cancel) laisse l'abandon passer.
  try {
    const proto = window.AbortController && window.AbortController.prototype;
    const abort = proto && proto.abort;
    if (typeof abort === 'function') {
      proto.abort = function () {
        let keep = false;
        try {
          const id = guarded.get(this.signal);
          if (id !== undefined) {
            const at = cancelled.get(id);
            if (at !== undefined && Date.now() - at <= 5000) cancelled.delete(id);
            else keep = true;
          }
        } catch (e) {
          report(e);
        }
        if (keep) return;
        return abort.apply(this, arguments);
      };
    }
  } catch (e) {
    report(e);
  }

  // Quitter une conversation vers une nouvelle discussion réinitialise l'état de
  // l'application (identifiant, messages) : on bloque cet événement tant qu'une tâche
  // tourne, pour que la suite (outils, résultats, réponse) arrive dans la bonne conversation.
  window.addEventListener(
    'francestudent:start-new-chat',
    (e) => {
      try {
        const id = currentChatId();
        if (id && isLive(id)) e.stopImmediatePropagation();
      } catch (err) {
        report(err);
      }
    },
    true
  );

  // --- Lecture d'un flux suivi ------------------------------------------------------------

  const applyLive = (id, token, data) => {
    const live = lives.get(id);
    if (!live || live.src !== token || !data) return;
    applyEvent(live, data, Date.now());
    if (live.finished) finishLive(id, live);
  };

  // Fin d'un tour : sans outil en attente, la tâche est finie. Avec des outils, le poste
  // les exécute puis envoie leurs résultats : la tâche continue (statut « tool »).
  const endLive = (id, token, cut) => {
    const live = lives.get(id);
    if (!live || live.src !== token) {
      if (!isLive(id)) unmark(id);
      return;
    }
    if (live.finished) return;
    if (live.status === 'run' && live.alt) {
      // Le flux repris s'est arrêté avant la fin : le flux d'origine continue de nourrir l'état.
      live.src = live.alt;
      live.alt = null;
      return;
    }
    live.alt = null;
    if (live.status === 'tool') return; // attente des résultats d'outils
    live.finished = true;
    live.status = cut && !live.stopped && !live.text ? 'error' : live.stopped || live.text ? 'done' : 'error';
    live.doneAt = Date.now();
    finishLive(id, live);
  };

  const finishLive = (id, live) => {
    if (!live || live.finishedAt) return;
    live.finishedAt = Date.now();
    live.src = null;
    live.alt = null;
    unmark(id);
    // Reprise d'une réponse déjà finie (rejeu immédiat) ou arrêt demandé : rien à montrer,
    // l'application s'en charge.
    if (live.stopped || (live.resume && Date.now() - live.startedAt < 1500)) {
      if (lives.get(id) === live) lives.delete(id);
      schedule(true);
      return;
    }
    if (!live.here && currentChatId() === id) {
      // La conversation est ouverte mais l'application a chargé un ancien instantané de ses
      // messages : elle ne verra pas la fin de la tâche. On la fait recharger la conversation
      // par un aller-retour d'itinéraire (la page « Nouvelle discussion » puis retour).
      if (lives.get(id) === live) lives.delete(id);
      schedule(true);
      refreshChat(id);
      return;
    }
    schedule(true);
    setTimeout(() => {
      if (lives.get(id) === live) {
        lives.delete(id);
        schedule(true);
      }
    }, 3500);
  };

  // Brouillon du composeur : l'aller-retour d'itinéraire démonte le composeur, on le remet.
  const DRAFT = 'fsp-follow:draft:';
  const saveDraft = (id) => {
    try {
      const ta = document.querySelector('textarea[data-testid="multimodal-input"]');
      if (ta && ta.value) sessionStorage.setItem(DRAFT + id, ta.value);
    } catch (e) {
      report(e);
    }
  };
  const restoreDraft = () => {
    try {
      const id = currentChatId();
      const text = id && sessionStorage.getItem(DRAFT + id);
      if (!text) return;
      let tries = 0;
      const timer = setInterval(() => {
        const ta = document.querySelector('textarea[data-testid="multimodal-input"]');
        if (ta && !ta.value && currentChatId() === id) {
          clearInterval(timer);
          sessionStorage.removeItem(DRAFT + id);
          try {
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
            setter?.call(ta, text);
            ta.dispatchEvent(new Event('input', { bubbles: true }));
          } catch (e) {
            report(e);
          }
        } else if (++tries > 40) {
          clearInterval(timer);
        }
      }, 150);
    } catch (e) {
      report(e);
    }
  };
  const refreshChat = (id) => {
    saveDraft(id);
    try {
      history.pushState({}, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch (e) {
      report(e);
      return;
    }
    setTimeout(() => {
      if (location.pathname !== '/') return; // l'utilisateur est parti ailleurs
      try {
        history.pushState({}, '', '/chat/' + id);
        window.dispatchEvent(new PopStateEvent('popstate'));
      } catch (e) {
        report(e);
      }
      restoreDraft();
    }, 140);
  };

  const beginTap = (res, id, token) => {
    let reader;
    try {
      reader = res.clone().body?.getReader();
    } catch (e) {
      report(e);
      return;
    }
    if (!reader) return;
    const sse = createSse();
    const dec = new TextDecoder();
    (async () => {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const events = feedSse(sse, dec.decode(value, { stream: true }));
          if (events.length) {
            for (const ev of events) applyLive(id, token, ev.data);
            schedule(true);
          }
        }
        endLive(id, token, false);
      } catch (e) {
        endLive(id, token, true);
      }
    })();
  };

  // Nature d'un appel à l'API des conversations.
  const classify = (url, method) => {
    if (!url.startsWith(`${API}/chats/`)) return null;
    const path = url.slice(API.length).split('?')[0];
    if (method === 'POST' && path === '/chats/stream') return { kind: 'send' };
    let m = /^\/chats\/([0-9a-f-]{36})$/.exec(path);
    if (m) return { kind: method === 'POST' ? 'send' : 'open', id: m[1] };
    m = /^\/chats\/([0-9a-f-]{36})\/(stream|stream\/cancel)$/.exec(path);
    if (!m) return null;
    if (m[2] === 'stream/cancel') return method === 'POST' ? { kind: 'cancel', id: m[1] } : null;
    return method === 'GET' ? { kind: 'resume', id: m[1] } : null;
  };

  window.fetch = function (input, options) {
    // Modules internes (Colocs, Plan, MCP…) : ils gèrent leurs flux et leurs arrêts eux-mêmes.
    // On ne les suit pas, et on ne bloque pas leur abandon.
    if (window.__fspColocCall) return real.apply(this, arguments);
    const answer = real.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : (input?.url ?? input?.href ?? '');
      const method = String(options?.method ?? input?.method ?? 'GET').toUpperCase();
      const call = classify(url, method);
      if (call) {
        let id = call.id;
        if (!id && call.kind === 'send') {
          try {
            id = JSON.parse(options?.body)?.chatId;
          } catch {}
        }
        if (id && UUID.test(id)) {
          if (call.kind === 'send') {
            let body = null;
            try {
              body = JSON.parse(options.body);
            } catch {}
            const followUp = Array.isArray(body?.toolResults) && body.toolResults.length > 0;
            const token = {};
            cancelled.delete(id);
            const signal = options?.signal ?? input?.signal;
            if (signal) guarded.set(signal, id);
            const known = lives.get(id);
            if (!followUp || !known || known.finished) {
              const fresh = newLive(id, token, Date.now());
              // Envoyée depuis la page ouverte (ou le brouillon de nouvelle discussion) :
              // l'application affiche déjà le texte en direct.
              const path = location.pathname || '/';
              fresh.here = currentChatId() === id || path === '/' || path === '/new';
              lives.set(id, fresh);
            }
            mark(id);
            schedule(true);
            return answer.then(
              (res) => {
                const sse = res.ok && res.body && /text\/event-stream/i.test(res.headers.get('content-type') ?? '');
                if (sse) {
                  const live = lives.get(id);
                  if (live) {
                    live.alt = null;
                    live.src = token;
                  } else {
                    lives.set(id, newLive(id, token, Date.now()));
                  }
                  beginTap(res, id, token);
                  schedule(true);
                } else {
                  if (lives.get(id)?.src === token) lives.delete(id);
                  if (!isLive(id)) unmark(id);
                  schedule(true);
                }
                return res;
              },
              (err) => {
                if (lives.get(id)?.src === token) lives.delete(id);
                if (!isLive(id)) unmark(id);
                schedule(true);
                throw err;
              }
            );
          }
          if (call.kind === 'cancel') {
            cancelled.set(id, Date.now());
            const live = lives.get(id);
            if (live && !live.finished) {
              live.stopped = true;
              if (live.status === 'tool') {
                // Aucun flux ouvert (outils en cours) : la suite ne viendra pas.
                live.finished = true;
                live.status = 'done';
                live.doneAt = Date.now();
                finishLive(id, live);
              }
            }
            return answer.then((res) => {
              if (res?.ok) unmark(id);
              schedule(true);
              return res;
            });
          }
          if (call.kind === 'resume') {
            return answer.then(
              (res) => {
                const sse = res.ok && res.body && /text\/event-stream/i.test(res.headers.get('content-type') ?? '');
                if (sse) {
                  const token = {};
                  let live = lives.get(id);
                  if (!live || live.finished) {
                    live = newLive(id, token, Date.now());
                    live.resume = true;
                    lives.set(id, live);
                  } else {
                    live.alt = live.src;
                    live.src = token;
                    live.here = false;
                  }
                  mark(id);
                  beginTap(res, id, token);
                  schedule(true);
                }
                return res;
              },
              (err) => {
                // Un flux coupé par le changement de conversation continue sur le serveur.
                if (!isLive(id)) unmark(id);
                throw err;
              }
            );
          }
          if (call.kind === 'open') {
            return answer.then((res) => {
              if (res.ok) {
                res
                  .clone()
                  .json()
                  .then((chat) => {
                    const list = chat?.chatMessages;
                    const last = Array.isArray(list) ? list[list.length - 1] : null;
                    const live = lives.get(id);
                    if (live && !live.finished) {
                      if (!live.title && typeof chat?.title === 'string' && chat.title) live.title = chat.title;
                    } else if (last && last.role !== 'user') {
                      // Conversation rouverte : une réponse assistant en dernier = génération finie.
                      if (live) lives.delete(id);
                      unmark(id);
                    }
                  })
                  .catch(() => {});
              }
              return res;
            });
          }
        }
      }
    } catch (e) {
      report(e);
    }
    return answer;
  };

  // --- Surface de suivi en direct ----------------------------------------------------------

  const CSS = `
#fsw-follow-live { box-sizing: border-box; font: inherit; }
#fsw-follow-live .fsw-live-box { box-sizing: border-box; display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 10px 12px; border: 1px solid var(--border, rgba(148,163,184,.25)); border-radius: 12px; background: var(--card, #0f172ae6); color: var(--foreground, #f4f7fa); box-shadow: 0 10px 30px rgba(0,0,0,.28); backdrop-filter: blur(12px); }
#fsw-follow-live[data-mode="dock"] { display: flex; flex: 0 0 auto; justify-content: center; width: 100%; padding: 0 8px 8px; }
#fsw-follow-live[data-mode="dock"] .fsw-live-box { width: 100%; max-width: 56rem; padding: 2px 36px; border: 0; border-radius: 0; background: none; box-shadow: none; backdrop-filter: none; }
#fsw-follow-live[data-mode="dock"] .fsw-live-head { color: var(--muted-foreground, #b1bac9); }
#fsw-follow-live[data-mode="dock"] .fsw-live-title { min-width: 0; overflow: hidden; font-weight: 400; text-overflow: ellipsis; }
#fsw-follow-live[data-mode="dock"] .fsw-live-time { flex: none; opacity: .7; }
#fsw-follow-live[data-mode="dock"] .fsw-live-text { order: -1; font-size: 14px; line-height: 1.6; }
#fsw-follow-live[data-mode="pill"] { position: fixed; top: 60px; right: 18px; z-index: 24; max-width: min(320px, calc(100vw - 36px)); cursor: pointer; }
html[data-fsp-dock] #fsw-follow-live[data-mode="pill"] { right: calc(var(--fsw-dock-w, 400px) + 28px); }
#fsw-follow-live[data-mode="pill"] .fsw-live-box:hover { border-color: var(--primary, #c7d2fe); }
#fsw-follow-live .fsw-live-head { display: flex; flex-wrap: nowrap; align-items: center; gap: 8px; min-width: 0; font-size: 12.5px; line-height: 1.2; }
#fsw-follow-live .fsw-live-spin { flex: none; width: 13px; height: 13px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; opacity: .75; animation: fsw-follow-spin .9s linear infinite; }
#fsw-follow-live .fsw-live-spin[hidden] { display: none; }
#fsw-follow-live .fsw-live-title { font-weight: 600; white-space: nowrap; }
#fsw-follow-live .fsw-live-time { color: var(--muted-foreground, #b1bac9); font-variant-numeric: tabular-nums; white-space: nowrap; }
#fsw-follow-live .fsw-live-name { max-width: 45%; margin-left: auto; overflow: hidden; font-size: 12px; color: var(--muted-foreground, #b1bac9); text-overflow: ellipsis; white-space: nowrap; }
#fsw-follow-live .fsw-live-name[hidden], #fsw-follow-live .fsw-live-step[hidden], #fsw-follow-live .fsw-live-text[hidden] { display: none; }
#fsw-follow-live .fsw-live-step { overflow: hidden; font-size: 12.5px; color: var(--muted-foreground, #b1bac9); text-overflow: ellipsis; white-space: nowrap; }
#fsw-follow-live .fsw-live-text { max-height: 26vh; overflow-y: auto; font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; white-space: pre-wrap; }
#fsw-follow-live[data-mode="pill"] .fsw-live-text { display: none; }
@keyframes fsw-follow-spin { to { transform: rotate(360deg); } }
`;

  let liveEl = null;
  let parts = null;
  let dockCol = null;
  let lastText = '';
  let ticker = 0;
  let cssDone = false;

  const injectCss = () => {
    if (cssDone) return;
    cssDone = true;
    const style = document.createElement('style');
    style.id = 'fsw-follow-css';
    style.textContent = CSS;
    (document.head || document.documentElement).append(style);
  };

  const ensureLiveEl = () => {
    if (liveEl && parts) return liveEl;
    injectCss();
    liveEl = document.createElement('div');
    liveEl.id = 'fsw-follow-live';
    liveEl.setAttribute('role', 'status');
    liveEl.setAttribute('aria-live', 'polite');
    const box = document.createElement('div');
    box.className = 'fsw-live-box';
    const head = document.createElement('div');
    head.className = 'fsw-live-head';
    const spin = document.createElement('span');
    spin.className = 'fsw-live-spin';
    spin.setAttribute('aria-hidden', 'true');
    const title = document.createElement('span');
    title.className = 'fsw-live-title';
    const time = document.createElement('span');
    time.className = 'fsw-live-time';
    const name = document.createElement('span');
    name.className = 'fsw-live-name';
    head.append(spin, title, time, name);
    const step = document.createElement('div');
    step.className = 'fsw-live-step';
    const text = document.createElement('div');
    text.className = 'fsw-live-text';
    box.append(head, step, text);
    liveEl.append(box);
    liveEl.addEventListener('click', () => {
      if (!liveEl || liveEl.dataset.mode !== 'pill') return;
      const id = liveEl.dataset.id;
      if (id && UUID.test(id)) openChat(id);
    });
    parts = { spin, title, time, name, step, text };
    return liveEl;
  };

  const openChat = (id) => {
    try {
      history.pushState({}, '', '/chat/' + id);
      window.dispatchEvent(new PopStateEvent('popstate'));
    } catch (e) {
      report(e);
    }
  };

  const startTicker = () => {
    if (ticker || typeof setInterval !== 'function') return;
    ticker = setInterval(() => paint(), 1000);
  };
  const stopTicker = () => {
    if (ticker) {
      clearInterval(ticker);
      ticker = 0;
    }
  };

  let painting = false;
  const paint = () => {
    if (painting) return;
    if (typeof document === 'undefined' || !document.body) return;
    painting = true;
    try {
      const now = Date.now();
      const cur = currentChatId();
      for (const [id, live] of lives) {
        if (now - live.updatedAt > LIFE) lives.delete(id);
        else if (live.finished && cur === id) {
          lives.delete(id); // conversation rouverte : l'application affiche l'état à jour
        } else if (live.here && !live.finished && cur !== id && (cur !== null || now - live.sentAt > 900)) {
          live.here = false; // conversation quittée
        }
      }
      // Une tâche envoyée sous nos yeux est déjà affichée par l'application : pas de carte.
      const shown = [...lives.values()].filter((live) => !live.here && (!live.finished || now - live.doneAt < 3500));
      if (!shown.length) {
        stopTicker();
        if (liveEl && liveEl.parentElement) liveEl.remove();
        if (liveEl) liveEl.dataset.id = '';
        return;
      }
      const here = cur ? lives.get(cur) : null;
      let live = here && shown.includes(here) ? here : null;
      let mode = 'dock';
      if (!live) {
        live = shown.slice().sort((a, b) => Math.max(b.updatedAt, b.doneAt) - Math.max(a.updatedAt, a.doneAt))[0];
        mode = 'pill';
      }
      const el = ensureLiveEl();
      if (mode === 'dock') {
        const bar = document.querySelector('.app-composer-bar');
        const col = bar && bar.parentElement;
        if (col && bar.parentElement === col) {
          dockCol = col;
          if (el.parentElement !== col || el.nextElementSibling !== bar) col.insertBefore(el, bar);
        } else if (dockCol && dockCol.isConnected && el.parentElement === dockCol) {
          // La barre du composeur se redessine : la carte reste dans la colonne.
        } else {
          dockCol = null;
          mode = 'pill';
        }
      }
      if (mode === 'pill' && el.parentElement !== document.body) document.body.append(el);
      el.dataset.mode = mode;
      el.dataset.id = live.id;
      el.title = mode === 'pill' ? 'Ouvrir la conversation' : '';
      const done = live.finished;
      const step = stepOf(live);
      // Dans la conversation : une seule ligne avec l'étape en cours, sans répéter son titre.
      const inline = mode === 'dock';
      const head = (inline && !done && step) || headingOf(live);
      if (parts.title.textContent !== head) parts.title.textContent = head;
      const clock = formatDuration((done && live.doneAt ? live.doneAt : now) - live.startedAt);
      if (parts.time.textContent !== clock) parts.time.textContent = clock;
      const name = live.title || '';
      if (parts.name.textContent !== name) parts.name.textContent = name;
      const hideName = inline || !live.title;
      if (parts.name.hidden !== hideName) parts.name.hidden = hideName;
      if (parts.spin.hidden !== done) parts.spin.hidden = done;
      if (parts.step.textContent !== step) parts.step.textContent = step;
      const hideStep = inline || !step;
      if (parts.step.hidden !== hideStep) parts.step.hidden = hideStep;
      const showText = mode === 'dock' && Boolean(live.text);
      if (parts.text.hidden !== !showText) parts.text.hidden = !showText;
      if (showText && (lastText !== live.text || parts.text.dataset.id !== live.id)) {
        parts.text.textContent = live.text;
        parts.text.dataset.id = live.id;
        lastText = live.text;
        parts.text.scrollTop = parts.text.scrollHeight;
      }
      startTicker();
    } catch (e) {
      report(e);
    } finally {
      painting = false;
    }
  };

  // --- Défilement du texte qui s'écrit ------------------------------------------------
  let box = null;
  let pinned = true;

  const onScroll = () => {
    if (box) pinned = box.scrollHeight - box.scrollTop - box.clientHeight <= 2;
  };

  const follow = () => {
    if (typeof document === 'undefined') return;
    const preview = document.querySelector('[data-testid="message-assistant-loading"]');
    if (!preview) {
      if (box) box.removeEventListener('scroll', onScroll);
      box = null;
      pinned = true;
      return;
    }
    let next = preview.closest('.overflow-y-scroll');
    if (!next) {
      for (let e = preview.parentElement; e; e = e.parentElement) {
        const y = getComputedStyle(e).overflowY;
        if (y === 'auto' || y === 'scroll') {
          next = e;
          break;
        }
      }
    }
    if (!next) return;
    if (next !== box) {
      if (box) box.removeEventListener('scroll', onScroll);
      box = next;
      pinned = true;
      box.addEventListener('scroll', onScroll, { passive: true });
    }
    if (pinned && box.scrollHeight - box.scrollTop - box.clientHeight > 1) {
      box.scrollTop = box.scrollHeight;
    }
  };

  const draw = () => {
    const now = Date.now();
    for (const [id, at] of active) if (now - at > LIFE) active.delete(id);
    for (const node of document.querySelectorAll('[data-fs-follow]')) {
      if (!active.has(node.getAttribute('data-fs-follow'))) node.remove();
    }
    for (const id of active.keys()) {
      for (const link of document.querySelectorAll(`a[href="/chat/${id}"]`)) {
        const item = link.closest('li');
        if (!item) continue;
        // L'application montre déjà son propre indicateur (génération ouverte ou mobile).
        const own =
          item.querySelector('.animate-spin') ||
          [...item.querySelectorAll('button')].some((b) =>
            (b.getAttribute('aria-label') ?? '').startsWith('Réponse en cours')
          );
        const mine = item.querySelector(':scope > [data-fs-follow]');
        if (own || link.getBoundingClientRect().width < 64) {
          mine?.remove();
          continue;
        }
        if (!mine) item.append(spinner(id));
      }
    }
    paint();
    follow();
  };

  // --- Indicateur dans la barre latérale ---------------------------------------------
  const icon = () => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    for (const [name, value] of Object.entries({
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
    })) svg.setAttribute(name, value);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', 'M21 12a9 9 0 1 1-6.219-8.56');
    svg.append(path);
    return svg;
  };

  const spinner = (id) => {
    const mark = document.createElement('span');
    mark.setAttribute('data-fs-follow', id);
    mark.setAttribute('aria-hidden', 'true');
    mark.style.cssText =
      'position:absolute;top:6px;right:6px;display:flex;align-items:center;justify-content:center;' +
      'width:20px;height:20px;pointer-events:none;z-index:1;opacity:.6;color:inherit';
    const svg = icon();
    svg.style.width = '15px';
    svg.style.height = '15px';
    try {
      svg.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], {
        duration: 900,
        iterations: Infinity,
      });
    } catch {}
    mark.append(svg);
    return mark;
  };

  // Pendant qu'une réponse s'écrit, le DOM change à chaque jeton. Le défilement suit à chaque
  // image (c'est le texte qui s'affiche), mais la barre latérale et ses mesures de mise en page
  // ne sont refaites que toutes les ~450 ms ou quand une conversation commence / finit.
  let lastFull = -1e9;
  let forceDraw = true;
  let pending = false;
  function schedule(full) {
    if (full) {
      forceDraw = true;
      lastFull = -1e9;
    }
    if (pending) return;
    // Rien à suivre : aucune génération connue, aucune conversation marquée, aucun texte en cours.
    if (
      active.size === 0 &&
      lives.size === 0 &&
      !box &&
      !document.querySelector('[data-testid="message-assistant-loading"]')
    )
      return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      try {
        const now = performance.now();
        if (forceDraw || now - lastFull > 450) {
          forceDraw = false;
          lastFull = now;
          draw();
        } else {
          paint();
          follow();
        }
      } catch (e) {
        report(e);
      }
    });
  }

  const start = () => {
    const root = typeof document !== 'undefined' && document.body;
    if (!root) {
      if (typeof addEventListener === 'function') addEventListener('DOMContentLoaded', start, { once: true });
      return;
    }
    new MutationObserver(() => schedule(false)).observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    // Une conversation quittée : sa tâche continue et sa carte se met à jour toute seule.
    window.addEventListener('resize', () => schedule(true), { passive: true });
  };
  start();
}
