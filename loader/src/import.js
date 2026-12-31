// Import de conversations : choix entre ChatGPT, Codex et Claude dans la fenêtre « Importer une
// conversation » de l'application.
// - ChatGPT : le formulaire de l'application reste inchangé ; la conversation importée s'ouvre
//   dans Chat (on quitte Work quand l'application navigue vers la nouvelle conversation).
// - Codex (`https://chatgpt.com/s/cx_…`) et Claude (`https://claude.ai/share/…`) : le lien
//   partagé est lu par le composant natif (op « import »), la conversation est gardée sur ce PC
//   (`imports/<id>.json`) et s'ouvre dans Work pour Codex, dans Chat pour Claude. La page
//   intercepte les appels `/chats` de l'application : la conversation locale s'affiche comme une
//   conversation normale ; au premier message, son historique devient le contexte d'une vraie
//   conversation, qui continue ensuite normalement côté serveur.
(() => {
  if (window.__fspImport) return;
  const C = window.fsWorkImportCore;
  if (!C) return;

  const API = 'https://api.francestudent.org';
  const nextFetch = window.fetch;
  const EN = () => /^en/i.test(document.documentElement.lang || navigator.language || '');
  const T = (fr, en) => (EN() ? en : fr);
  const report = (error) => {
    try {
      window.chrome?.webview?.postMessage?.('fsplus:report:import : ' + ((error && error.stack) || error));
    } catch {}
  };
  const uuid = () => {
    try {
      if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
    } catch {}
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = Math.floor(Math.random() * 16);
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  };

  // --- Composant natif (op « import ») ---------------------------------------------------------

  const bridge = window.chrome && window.chrome.webview;
  const hasBridge = Boolean(bridge && typeof bridge.postMessage === 'function');
  const waiting = new Map();
  let serial = 780000000 + Math.floor(Math.random() * 1000000);

  function onNative(event) {
    const data = event && event.data;
    if (typeof data !== 'string' || !data.startsWith('fsplus:work:')) return;
    let message;
    try {
      message = JSON.parse(data.slice('fsplus:work:'.length));
    } catch {
      return;
    }
    if (!message || typeof message !== 'object' || message.id === undefined) return;
    const pending = waiting.get(message.id);
    if (!pending) return;
    waiting.delete(message.id);
    clearTimeout(pending.timer);
    if (message.ok) pending.resolve(message.value);
    else pending.reject(new Error(message.error || 'FS Plus error'));
  }

  if (hasBridge && typeof bridge.addEventListener === 'function') bridge.addEventListener('message', onNative);
  else window.addEventListener('message', onNative);

  function native(act, data = {}, timeout = 45000) {
    if (!hasBridge) return Promise.reject(new Error('FS Plus bridge unavailable.'));
    return new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(() => {
        if (waiting.delete(id)) reject(new Error('FS Plus timeout.'));
      }, timeout);
      waiting.set(id, { resolve, reject, timer });
      try {
        bridge.postMessage('fsplus:work:' + JSON.stringify({ ...data, id, op: 'import', act }));
      } catch (error) {
        clearTimeout(timer);
        waiting.delete(id);
        reject(error);
      }
    });
  }

  // --- Conversations importées locales ---------------------------------------------------------

  const cache = new Map();

  async function loadChat(id) {
    if (cache.has(id)) return cache.get(id);
    let chat = null;
    try {
      chat = await native('load', { chatId: id });
    } catch (error) {
      report(error);
    }
    if (chat && typeof chat === 'object' && chat.id === id) {
      cache.set(id, chat);
      return chat;
    }
    cache.set(id, null);
    return null;
  }

  async function saveChat(chat) {
    cache.set(chat.id, chat);
    try {
      await native('save', { chat });
    } catch (error) {
      report(error);
    }
  }

  async function tokenOf() {
    try {
      const session = await window.__TAURI_INTERNALS__?.invoke?.('desktop_session');
      return typeof session?.accessToken === 'string' ? session.accessToken : '';
    } catch {
      return '';
    }
  }

  let agentCache = null;
  async function defaultAgent() {
    if (agentCache) return agentCache;
    try {
      const token = await tokenOf();
      if (!token) return null;
      const res = await nextFetch.call(window, API + '/chats/agents', {
        headers: { authorization: 'Bearer ' + token, accept: 'application/json', 'francestudent-client-platform': 'web_fs_ai' },
      });
      if (!res || !res.ok) return null;
      const list = await res.json();
      const agents = Array.isArray(list) ? list : Array.isArray(list?.agents) ? list.agents : [];
      agentCache =
        agents.find((a) => a && a.isDefault && a.isActive !== false) ||
        agents.find((a) => a && a.isDefault) ||
        agents.find((a) => a && a.isActive !== false) ||
        agents[0] ||
        null;
      return agentCache;
    } catch {
      return null;
    }
  }

  async function patchTitle(chat) {
    try {
      const token = await tokenOf();
      if (!token) return;
      await nextFetch.call(window, API + '/chats/' + chat.id, {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer ' + token,
          'content-type': 'application/json',
          accept: 'application/json',
          'francestudent-client-platform': 'web_fs_ai',
        },
        body: JSON.stringify({ title: chat.title }),
      });
    } catch {}
  }

  /// Lit la conversation partagée (Codex ou Claude) et l'enregistre sur ce PC.
  async function importShared(kind, rawUrl) {
    const claude = kind === 'claude';
    const label = claude ? 'Claude' : 'Codex';
    const link = claude ? C.parseClaudeLink(rawUrl) : C.parseCodexLink(rawUrl);
    if (!link.ok) {
      if (link.error === 'empty') throw new Error(T(`Collez un lien de conversation ${label} partagée.`, `Paste a shared ${label} conversation link.`));
      if (link.error === 'unsupported') {
        throw new Error(
          claude
            ? T('Seuls les liens https://claude.ai/share/… sont acceptés.', 'Only https://claude.ai/share/… links are accepted.')
            : T('Seuls les liens https://chatgpt.com/s/cx_… sont acceptés.', 'Only https://chatgpt.com/s/cx_… links are accepted.')
        );
      }
      throw new Error(T("Ce lien n'est pas valide.", 'This link is not valid.'));
    }
    let answer;
    try {
      answer = await native(claude ? 'fetch_claude' : 'fetch', { shareId: link.shareId });
    } catch (error) {
      report(error);
      throw new Error(T(`Impossible de contacter ${label}. Vérifie ta connexion.`, `Could not reach ${label}. Check your connection.`));
    }
    const status = Number(answer?.status ?? 0);
    if (status === 403 || status === 404 || status === 410) {
      throw new Error(T(`Cette conversation ${label} est introuvable : le lien est peut-être privé ou expiré.`, `This ${label} conversation is unavailable: the link may be private or expired.`));
    }
    if (status !== 200) throw new Error(T(`Impossible d'importer cette conversation ${label}.`, `Could not import this ${label} conversation.`));
    let data;
    try {
      data = JSON.parse(String(answer?.body ?? ''));
    } catch {
      throw new Error(T(`Impossible d'importer cette conversation ${label}.`, `Could not import this ${label} conversation.`));
    }
    const converted = claude ? C.claudeSnapshotToChat(data) : C.codexThreadToChat(data);
    if (!converted.messages.length) throw new Error(T(`Cette conversation ${label} est vide.`, `This ${label} conversation is empty.`));
    let agent = null;
    try {
      agent = await defaultAgent();
    } catch {}
    const now = new Date().toISOString();
    const record = {
      v: 1,
      id: uuid(),
      title: converted.title,
      source: kind,
      shareId: link.shareId,
      sourceUrl: link.url,
      createdAt: now,
      importedAt: now,
      lastMessageAt: now,
      agent: agent && typeof agent === 'object'
        ? agent
        : { id: -1001, name: 'GPT', model: 'gpt-6-sol', modelProvider: 'openai', isActive: true, isDefault: false },
      seeded: false,
      firstMessage: '',
      firstMessageId: '',
      messages: converted.messages.map((m) => ({ id: uuid(), role: m.role, content: m.content })),
    };
    await saveChat(record);
    return record;
  }

  const importCodex = (rawUrl) => importShared('codex', rawUrl);
  const importClaude = (rawUrl) => importShared('claude', rawUrl);

  // --- Réponses pour l'application -------------------------------------------------------------

  const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

  function withJson(res, value) {
    const headers = new Headers(res.headers);
    for (const name of ['content-length', 'content-encoding', 'etag', 'last-modified']) headers.delete(name);
    return new Response(JSON.stringify(value), { status: res.status, statusText: res.statusText, headers });
  }

  async function getChat(id, input, options) {
    const local = await loadChat(id);
    if (!local) return nextFetch.call(window, input, options);
    if (!local.seeded) return json(C.detailOf(local));
    let res = null;
    try {
      res = await nextFetch.call(window, input, options);
    } catch (error) {
      report(error);
    }
    if (!res) return json(C.detailOf(local));
    if (res.status === 404) {
      // La conversation n'existe plus côté serveur : on la garde en local, non envoyée.
      local.seeded = false;
      local.firstMessage = '';
      local.firstMessageId = '';
      saveChat(local);
      return json(C.detailOf(local));
    }
    try {
      if (!res.ok) return res;
      const data = await res.clone().json();
      if (!data || !Array.isArray(data.chatMessages)) return res;
      return withJson(res, C.mergeDetail(local, data));
    } catch (error) {
      report(error);
      return res;
    }
  }

  async function listChats(input, options) {
    const res = await nextFetch.call(window, input, options);
    try {
      if (!res || !res.ok) return res;
      const summaries = await native('list', {});
      const extra = (Array.isArray(summaries) ? summaries : []).filter((s) => s && s.id && !s.seeded);
      if (!extra.length) return res;
      const data = await res.clone().json();
      if (!data || !Array.isArray(data.chats)) return res;
      const known = new Set(data.chats.map((c) => c && c.id));
      const added = extra.filter((s) => !known.has(s.id)).map((s) => C.summaryOf(s));
      if (!added.length) return res;
      return withJson(res, { ...data, chats: [...added, ...data.chats] });
    } catch (error) {
      report(error);
      return res;
    }
  }

  async function deleteChat(id, input, options) {
    const local = await loadChat(id);
    if (!local) return nextFetch.call(window, input, options);
    cache.delete(id);
    try {
      await native('delete', { chatId: id });
    } catch (error) {
      report(error);
    }
    if (local.seeded) {
      try {
        await nextFetch.call(window, input, options);
      } catch {}
    }
    return new Response(null, { status: 204 });
  }

  async function patchChat(id, input, options) {
    const local = await loadChat(id);
    if (!local) return nextFetch.call(window, input, options);
    let body = null;
    try {
      body = typeof options?.body === 'string' ? JSON.parse(options.body) : null;
    } catch {}
    if (body && typeof body.title === 'string') {
      const title = body.title.trim().slice(0, 200);
      if (title) local.title = title;
    }
    await saveChat(local);
    if (local.seeded) {
      try {
        return await nextFetch.call(window, input, options);
      } catch {}
    }
    return json(C.detailOf(local));
  }

  async function postChat(id, input, options) {
    const local = await loadChat(id);
    if (!local || local.seeded) return nextFetch.call(window, input, options);
    if (typeof options?.body !== 'string') return nextFetch.call(window, input, options);
    let body = null;
    try {
      body = JSON.parse(options.body);
    } catch {}
    const content = typeof body?.content === 'string' ? body.content : '';
    if (!body || !content.trim() || (Array.isArray(body.toolResults) && body.toolResults.length)) {
      return nextFetch.call(window, input, options);
    }
    // Premier message : la conversation est créée côté serveur avec l'historique Codex en contexte.
    const payload = {
      agentId: body.agentId,
      chatId: local.id,
      enableCanvas: body.enableCanvas === true,
      enableWebSearch: body.enableWebSearch === true,
      ...(Array.isArray(body.files) && body.files.length ? { files: body.files } : {}),
      ...(Array.isArray(body.clientTools) && body.clientTools.length ? { clientTools: body.clientTools } : {}),
      ...(body.projectId !== undefined ? { projectId: body.projectId } : {}),
      initialContent: C.buildSeed(local, content),
      isIncognito: false,
      isPrivate: true,
    };
    const init = { method: 'POST', headers: options.headers, body: JSON.stringify(payload) };
    if (options.signal) init.signal = options.signal;
    const res = await window.fetch(API + '/chats/stream', init);
    if (res && res.ok) {
      local.seeded = true;
      local.firstMessage = content;
      local.firstMessageId = uuid();
      local.lastMessageAt = new Date().toISOString();
      await saveChat(local);
      patchTitle(local);
    }
    return res;
  }

  window.fetch = function (input, options) {
    if (window.__fspColocCall) return nextFetch.apply(window, arguments);
    try {
      if (typeof input === 'string' && input.startsWith(API + '/chats')) {
        const url = new URL(input);
        const rest = url.pathname.slice('/chats'.length); // '', '/<uuid>' ou autre
        const method = String(options?.method || 'GET').toUpperCase();
        const match = /^\/([0-9a-f-]{36})$/.exec(rest);
        const id = match ? match[1].toLowerCase() : '';
        if (rest === '' && method === 'GET') return listChats(input, options);
        if (id && method === 'GET') return getChat(id, input, options);
        if (id && method === 'DELETE') return deleteChat(id, input, options);
        if (id && method === 'PATCH') return patchChat(id, input, options);
        if (id && method === 'POST') return postChat(id, input, options);
      }
    } catch (error) {
      report(error);
    }
    return nextFetch.apply(window, arguments);
  };

  // --- Fenêtre « Importer une conversation » : choix ChatGPT / Codex / Claude ------------------

  const ICON_URL = { chatgpt: '/icons/openai.svg', codex: '/icons/codex-openai.svg', claude: '/icons/claude-color.svg' };
  const iconMarkup = {};
  let iconsRequested = false;

  function loadIcons() {
    if (iconsRequested) return;
    iconsRequested = true;
    for (const kind of Object.keys(ICON_URL)) {
      Promise.resolve()
        .then(() => nextFetch.call(window, ICON_URL[kind]))
        .then((res) => (res && res.ok ? res.text() : ''))
        .then((text) => {
          const match = /<svg[\s\S]*<\/svg>/i.exec(String(text || ''));
          if (!match) return;
          iconMarkup[kind] = match[0]
            .replace(/<svg/i, '<svg aria-hidden="true" focusable="false"')
            .replace(/fill="#111827"/gi, 'fill="currentColor"')
            .replace(/<title>[\s\S]*?<\/title>/gi, '');
          if (dlg && dlg.tabs && dlg.tabs[kind]) dlg.tabs[kind].querySelector('.fsw-imp-ico').innerHTML = iconMarkup[kind];
        })
        .catch(() => {});
    }
  }

  const LINK_SVG =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
  const CLIP_SVG =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/></svg>';
  const ARROW_SVG =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';

  let dlg = null;
  let pendingChatGpt = 0;

  const make = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const icon = (className, markup) => {
    const span = make('span', 'fsw-imp-ico ' + className);
    span.setAttribute('aria-hidden', 'true');
    span.innerHTML = markup;
    return span;
  };

  function makeTab(kind, label) {
    const node = make('button', 'fsw-imp-tab');
    node.type = 'button';
    node.dataset.kind = kind;
    node.setAttribute('role', 'tab');
    node.setAttribute('aria-selected', 'false');
    const logo = make('span', 'fsw-imp-ico');
    logo.setAttribute('aria-hidden', 'true');
    if (iconMarkup[kind]) logo.innerHTML = iconMarkup[kind];
    node.append(logo, make('span', '', label));
    node.addEventListener('click', () => setMode(kind));
    return node;
  }

  function showError(text) {
    if (!dlg) return;
    dlg.error.hidden = !text;
    dlg.error.textContent = text || '';
  }

  function refresh() {
    if (!dlg) return;
    const claude = dlg.mode === 'claude';
    const label = claude ? 'Claude' : 'Codex';
    dlg.blurb.textContent = claude
      ? T(
          "Collez le lien d'une conversation Claude partagée. Elle s'ouvrira dans Chat et restera sur ce PC jusqu'à votre premier message.",
          'Paste a shared Claude conversation link. It opens in Chat and stays on this PC until your first message.'
        )
      : T(
          "Collez le lien d'une conversation Codex partagée. Elle s'ouvrira dans Work et restera sur ce PC jusqu'à votre premier message.",
          'Paste a shared Codex conversation link. It opens in Work and stays on this PC until your first message.'
        );
    dlg.shareInput.placeholder = claude ? 'https://claude.ai/share/…' : 'https://chatgpt.com/s/cx_…';
    dlg.shareInput.setAttribute('aria-label', T(`Lien de la conversation ${label}`, `${label} conversation link`));
    const raw = dlg.shareInput.value.trim();
    const link = claude ? C.parseClaudeLink(dlg.shareInput.value) : C.parseCodexLink(dlg.shareInput.value);
    dlg.field.classList.toggle('is-ok', link.ok);
    dlg.field.classList.toggle('is-bad', !link.ok && raw !== '');
    dlg.submit.disabled = dlg.busy || !link.ok;
    if (dlg.busy) dlg.submitLabel.textContent = T('Importation…', 'Importing…');
    else dlg.submitLabel.textContent = claude ? T('Importer dans Chat', 'Import into Chat') : T('Importer dans Work', 'Import into Work');
    if (dlg.busy) return;
    if (!raw || link.ok) showError('');
    else if (link.error === 'unsupported') {
      showError(
        claude
          ? T('Seuls les liens https://claude.ai/share/… sont acceptés.', 'Only https://claude.ai/share/… links are accepted.')
          : T('Seuls les liens https://chatgpt.com/s/cx_… sont acceptés.', 'Only https://chatgpt.com/s/cx_… links are accepted.')
      );
    } else showError(T("Ce lien n'est pas valide.", 'This link is not valid.'));
  }

  function setMode(kind) {
    if (!dlg) return;
    const link = kind === 'codex' || kind === 'claude';
    if (dlg.mode !== kind && link && dlg.shareInput) dlg.shareInput.value = '';
    dlg.mode = kind;
    for (const name of Object.keys(dlg.tabs)) {
      const on = name === kind;
      dlg.tabs[name].setAttribute('aria-selected', on ? 'true' : 'false');
      dlg.tabs[name].tabIndex = on ? 0 : -1;
    }
    dlg.dialog.classList.toggle('fsw-imp-share', link);
    dlg.panel.hidden = !link;
    refresh();
    if (link) {
      setTimeout(() => {
        try {
          if (dlg && dlg.mode === kind) dlg.shareInput.focus();
        } catch {}
      }, 30);
    } else {
      setTimeout(() => {
        try {
          if (dlg && dlg.mode === 'chatgpt') dlg.input.focus();
        } catch {}
      }, 30);
    }
  }

  async function pasteLink() {
    if (!dlg) return;
    try {
      const text = await navigator.clipboard.readText();
      if (dlg && text && text.trim()) {
        dlg.shareInput.value = text.trim();
        refresh();
        dlg.shareInput.focus();
      }
    } catch {
      try {
        dlg.shareInput.focus();
      } catch {}
    }
  }

  function closeDialog(dialog) {
    try {
      const active = document.activeElement;
      const target = active && dialog.contains(active) ? active : dialog;
      target.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true })
      );
    } catch {}
  }

  async function runImport() {
    if (!dlg || dlg.busy) return;
    const kind = dlg.mode === 'claude' ? 'claude' : 'codex';
    const link = kind === 'claude' ? C.parseClaudeLink(dlg.shareInput.value) : C.parseCodexLink(dlg.shareInput.value);
    if (!link.ok) {
      refresh();
      return;
    }
    const context = dlg;
    context.busy = true;
    context.error.hidden = true;
    refresh();
    let record;
    try {
      record = await importShared(kind, link.url);
    } catch (error) {
      context.busy = false;
      if (dlg === context) {
        refresh();
        const label = kind === 'claude' ? 'Claude' : 'Codex';
        showError((error && error.message) || T(`Impossible d'importer cette conversation ${label}.`, `Could not import this ${label} conversation.`));
      }
      return;
    }
    context.busy = false;
    closeDialog(context.dialog);
    openImported(record);
  }

  function buildPanel() {
    const panel = make('div', 'fsw-imp-panel');
    panel.hidden = true;
    const blurb = make('p', 'fsw-imp-desc', '');
    const field = make('div', 'fsw-imp-field');
    field.append(icon('fsw-imp-link', LINK_SVG));
    const input = make('input');
    input.id = 'fsw-imp-share-url';
    input.type = 'text';
    input.placeholder = 'https://chatgpt.com/s/cx_…';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', T('Lien de la conversation partagée', 'Shared conversation link'));
    const paste = make('button', 'fsw-imp-paste');
    paste.type = 'button';
    paste.title = T('Coller le lien', 'Paste the link');
    paste.append(icon('', CLIP_SVG), make('span', '', T('Coller', 'Paste')));
    field.append(input, paste);
    const error = make('p', 'fsw-imp-error');
    error.hidden = true;
    error.setAttribute('role', 'alert');
    const submit = make('button', 'fsw-imp-submit');
    submit.type = 'button';
    submit.disabled = true;
    const submitLabel = make('span', 'fsw-imp-submit-label', T('Importer dans Work', 'Import into Work'));
    submit.append(icon('', ARROW_SVG), submitLabel);
    panel.append(blurb, field, error, submit);
    return { panel, shareInput: input, paste, error, submit, submitLabel, field, blurb };
  }

  function enhance(dialog, input) {
    const form = input.closest('form');
    const body = (form && form.parentElement) || dialog;
    const desc = dialog.querySelector('h2 + p');
    if (desc) desc.setAttribute('data-fsw-imp-desc', '');
    const wrap = make('div', 'fsw-imp-choice');
    wrap.setAttribute('role', 'tablist');
    wrap.setAttribute('aria-label', T('Type de conversation à importer', 'Conversation type to import'));
    const tabs = { chatgpt: makeTab('chatgpt', 'ChatGPT'), codex: makeTab('codex', 'Codex'), claude: makeTab('claude', 'Claude') };
    wrap.append(tabs.chatgpt, tabs.codex, tabs.claude);
    const parts = buildPanel();
    body.insertBefore(wrap, form || body.firstChild);
    body.append(parts.panel);
    dlg = { dialog, input, form, body, desc, wrap, tabs, mode: '', busy: false, ...parts };
    parts.shareInput.addEventListener('input', () => refresh());
    parts.shareInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (dlg && !dlg.submit.disabled) runImport();
      }
    });
    parts.paste.addEventListener('click', () => pasteLink());
    parts.submit.addEventListener('click', () => runImport());
    // Import ChatGPT : l'application envoie son formulaire, puis ouvre la nouvelle conversation.
    const arm = () => {
      if (dlg && dlg.mode === 'chatgpt') pendingChatGpt = Date.now();
    };
    dialog.addEventListener(
      'click',
      (event) => {
        const target = event.target && event.target.closest ? event.target.closest('form button[type="submit"]') : null;
        if (target) arm();
      },
      true
    );
    if (form) form.addEventListener('submit', arm, true);
    setMode('chatgpt');
  }

  function teardown() {
    if (!dlg) return;
    const old = dlg;
    dlg = null;
    try {
      old.dialog.classList.remove('fsw-imp-share');
      if (old.desc) old.desc.removeAttribute('data-fsw-imp-desc');
      old.wrap.remove();
      old.panel.remove();
    } catch (error) {
      report(error);
    }
    if (pendingChatGpt) {
      const armed = pendingChatGpt;
      setTimeout(() => {
        if (pendingChatGpt === armed) pendingChatGpt = 0;
      }, 1500);
    }
  }

  function scan() {
    const input = document.getElementById('external-chat-url');
    if (!input) {
      if (dlg) teardown();
      return;
    }
    const dialog = input.closest('[role="dialog"]');
    if (!dialog) return;
    if (dlg && dlg.dialog === dialog && dlg.input === input && dialog.contains(dlg.wrap)) return;
    if (dlg) teardown();
    try {
      loadIcons();
      enhance(dialog, input);
    } catch (error) {
      report(error);
    }
  }

  // --- Ouverture dans Work / Chat --------------------------------------------------------------

  function openPath(path) {
    let done = false;
    try {
      history.pushState({}, '', path);
      done = true;
    } catch {}
    if (!done) {
      try {
        location.assign(path);
        return;
      } catch {}
    }
    try {
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    } catch {
      try {
        window.dispatchEvent(new Event('popstate'));
      } catch {}
    }
  }

  function openImported(record) {
    openPath('/chat/' + record.id);
    try {
      // Codex s'ouvre dans Work ; Claude s'ouvre dans Chat.
      if (record && record.source === 'claude') window.fsWorkNav?.chat?.();
      else window.fsWorkNav?.work?.();
    } catch (error) {
      report(error);
    }
  }

  let lastPath = '';
  try {
    lastPath = location.pathname;
  } catch {}

  function checkRoute() {
    let path = lastPath;
    try {
      path = location.pathname;
    } catch {}
    if (path === lastPath) return;
    lastPath = path;
    if (!pendingChatGpt) return;
    const match = /^\/chat\/([0-9a-f-]{36})$/i.exec(path);
    const armed = pendingChatGpt;
    if (!match || Date.now() - armed > 90000) {
      pendingChatGpt = 0;
      return;
    }
    pendingChatGpt = 0;
    // Conversation importée depuis ChatGPT (pas locale) : elle s'ouvre dans Chat, pas dans Work.
    const id = match[1].toLowerCase();
    Promise.resolve(cache.get(id) || null).then((local) => {
      if (!local) {
        try {
          window.fsWorkNav?.chat?.();
        } catch (error) {
          report(error);
        }
      }
    });
  }

  if (window.__fspBus) {
    window.__fspBus.onRoute(checkRoute);
  } else {
    for (const name of ['pushState', 'replaceState']) {
      try {
        const original = history[name];
        if (typeof original !== 'function') continue;
        history[name] = function () {
          const result = original.apply(this, arguments);
          try {
            queueMicrotask(checkRoute);
          } catch {
            setTimeout(checkRoute, 0);
          }
          return result;
        };
      } catch {}
    }
    window.addEventListener('popstate', checkRoute);
  }
  setInterval(() => {
    if (!document.hidden) checkRoute();
  }, 1500);

  // --- Surveillance de la fenêtre d'import -----------------------------------------------------

  let scanTimer = 0;
  function scheduleScan() {
    if (scanTimer || document.hidden) return;
    scanTimer = setTimeout(() => {
      scanTimer = 0;
      if (!document.hidden) scan();
    }, 60);
  }

  function watch() {
    try {
      if (window.__fspBus) {
        window.__fspBus.onDom(scheduleScan);
      } else {
        const observer = new MutationObserver(scheduleScan);
        observer.observe(document.documentElement, { childList: true, subtree: true });
      }
    } catch (error) {
      report(error);
    }
    scheduleScan();
  }

  if (document.documentElement) watch();
  else window.addEventListener('DOMContentLoaded', watch, { once: true });

  window.__fspImport = { scan, importCodex, importClaude, loadChat, cache, openImported, openPath, closeDialog, state: () => dlg };
})();
