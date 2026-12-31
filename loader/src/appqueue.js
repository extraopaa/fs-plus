// File d'attente de l'application : Chat classique et mode Work (tous les modes de discussion
// hors Colocs, qui a sa propre file). Pendant qu'une réponse s'écrit ou qu'un outil tourne,
// Entrée dans la zone de saisie de l'application n'est pas perdue : la demande s'empile
// au-dessus du champ de saisie et part seule quand la réponse précédente est finie.
// Arrêter met la file en pause ; « Envoyer maintenant » coupe la réponse en cours et lance la
// demande choisie. La file de chaque conversation reste en mémoire tant que l'app est ouverte.
(() => {
  const C = window.fsColocsCore;
  if (window.top !== window || window.__fspAppQueue || !C || typeof document === 'undefined') return;
  window.__fspAppQueue = true;

  const MAX_QUEUE = C.MAX_QUEUE || 20;
  const readLang = () => {
    try {
      return ((document.documentElement && document.documentElement.getAttribute('lang')) || navigator.language || '').toLowerCase();
    } catch {
      return '';
    }
  };
  const t = (fr, en) => (readLang().startsWith('en') ? en : fr);

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const button = (className, title, action) => {
    const node = el('button', className);
    node.type = 'button';
    node.title = title;
    node.setAttribute('aria-label', title);
    node.addEventListener('click', action);
    return node;
  };
  // Tracés de Lucide 1.97.0 (https://lucide.dev, licence ISC : vendor/lucide/LICENSE).
  const ICONS = {
    enter: 'M20 4v7a4 4 0 0 1-4 4H4M9 10l-5 5 5 5',
    edit: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497zM15 5l4 4',
    trash: 'M10 11v6M14 11v6M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  };
  const icon = (name) => {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', ICONS[name] || ICONS.enter);
    svg.append(path);
    return svg;
  };
  const iconButton = (className, name, title, action) => {
    const node = button(className, title, action);
    node.append(icon(name));
    return node;
  };

  // --- État : une file par conversation, en mémoire ---------------------------------------------

  const queues = new Map(); // id de conversation -> [{ id, text }]
  const paused = new Set(); // conversation dont la file attend (après Arrêter ou un échec)
  let editing = '';
  let dragId = '';
  let forceNext = '';
  let pumping = false;
  let pendingPump = null; // { key, item, draft, startedAt }

  const newId = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const queueFor = (key) => (key && Array.isArray(queues.get(key)) ? queues.get(key) : []);
  const setQueue = (key, list) => {
    const clean = C.normalizeQueue(list);
    if (clean.length) queues.set(key, clean);
    else queues.delete(key);
  };

  // --- Lecture de l'application -----------------------------------------------------------------

  const excluded = () =>
    document.documentElement.hasAttribute('data-fsp-colocs') || document.documentElement.hasAttribute('data-fsp-plan');

  const bars = () => {
    const list = [...document.querySelectorAll('.app-composer-bar')];
    return list.filter((b) => b.offsetParent !== null || b.getClientRects().length);
  };
  const bar = () => {
    if (excluded()) return null;
    const list = bars();
    return list.length === 1 ? list[0] : null;
  };
  const fieldOf = () => {
    const b = bar();
    return b ? b.querySelector('textarea[data-testid="multimodal-input"]') || null : null;
  };
  const chatKey = () => {
    const m = /\/chat\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(location.pathname || '');
    return m ? m[1].toLowerCase() : '';
  };
  const appBusy = () => Boolean(document.querySelector('.app-composer-bar [data-testid="stop-button"]'));
  const workBusy = () => {
    const stop = document.getElementById('fsw-stop');
    return Boolean(stop && !stop.hidden && stop.dataset.stopped !== 'true');
  };
  const busy = () => {
    if (excluded()) return false;
    return appBusy() || workBusy();
  };

  // --- Petits retours visuels -------------------------------------------------------------------

  let toastEl = null;
  let toastTimer = 0;
  function toast(text) {
    try {
      if (!toastEl) {
        toastEl = el('div', 'fsp-aq-toast');
        const style = el('style');
        style.id = 'fsp-aq-style';
        style.textContent =
          '.fsp-aq{width:100%;margin:0 0 8px;box-sizing:border-box;font:12.5px/1.35 -apple-system,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;color:var(--foreground,#f3f4f7)}' +
          '.fsp-aq[hidden]{display:none!important}' +
          '.fsp-aq button{appearance:none;-webkit-appearance:none;background:transparent;border:0;padding:0;margin:0;font:inherit;color:inherit;cursor:pointer}' +
          '.fsp-aq button:disabled{cursor:default;opacity:.5}' +
          '.fsp-aq .fsw-cl-q-act svg{width:13px;height:13px}' +
          '.fsp-aq-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483000;max-width:80vw;padding:8px 14px;border-radius:10px;font:600 12.5px/1.35 -apple-system,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;color:#fff;background:#1f232b;border:1px solid rgba(255,255,255,.16);box-shadow:0 12px 30px rgba(0,0,0,.4);pointer-events:none;text-align:center}';
        (document.head || document.documentElement).append(style);
      }
      toastEl.textContent = text;
      (document.body || document.documentElement).append(toastEl);
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        try {
          toastEl.remove();
        } catch {
          // déjà retiré
        }
      }, 2600);
    } catch {
      // Affichage impossible : la file marche quand même.
    }
  }

  // --- Panneau au-dessus de la zone de saisie ---------------------------------------------------

  let panel = null;

  function ensurePanel() {
    if (!panel) {
      panel = el('div', 'fsp-aq fsw-cl-queue');
      panel.id = 'fsp-aq';
    }
    const b = bar();
    if (!b || !b.parentElement) return null;
    if (panel.parentElement !== b.parentElement || panel.nextElementSibling !== b) {
      b.parentElement.insertBefore(panel, b);
    }
    return panel;
  }

  function renderPanel() {
    try {
      if (!document.body) return;
      const key = chatKey();
      const list = key && !excluded() ? queueFor(key) : [];
      if (!list.length) {
        if (panel && panel.isConnected) panel.remove();
        return;
      }
      const host = ensurePanel();
      if (!host) return;
      host.hidden = false;
      host.replaceChildren();
      const nowBusy = busy();
      const isPaused = paused.has(key) && !nowBusy;
      const head = el('div', 'fsw-cl-queue-head');
      head.append(
        el('span', 'fsw-cl-queue-title', t(`File d'attente (${list.length})`, `Queue (${list.length})`)),
        el(
          'small',
          'fsw-cl-queue-hint',
          nowBusy
            ? t('part après la réponse en cours', 'starts after the current reply')
            : isPaused
              ? t('en pause : ↵ sur une demande pour relancer', 'paused: ↵ on a prompt to resume')
              : t('en attente : ↵ pour lancer', 'waiting: ↵ to start'),
        ),
      );
      host.append(head);
      for (const item of list) host.append(buildRow(key, item));
    } catch {
      // Le panneau se remettra à jour au prochain passage.
    }
  }

  function buildRow(key, item) {
    const row = el('div', 'fsw-cl-queue-row');
    row.dataset.queueId = item.id;
    row.draggable = editing !== item.id;
    row.addEventListener('dragstart', (e) => {
      dragId = item.id;
      row.classList.add('is-drag');
      try {
        e.dataTransfer.setData('text/plain', item.id);
        e.dataTransfer.effectAllowed = 'move';
      } catch {
        // Glisser non disponible.
      }
    });
    row.addEventListener('dragend', () => {
      dragId = '';
      row.classList.remove('is-drag');
      if (panel) for (const node of panel.querySelectorAll('.is-over')) node.classList.remove('is-over');
    });
    row.addEventListener('dragover', (e) => {
      if (dragId && dragId !== item.id) {
        e.preventDefault();
        row.classList.add('is-over');
      }
    });
    row.addEventListener('dragleave', () => row.classList.remove('is-over'));
    row.addEventListener('drop', (e) => {
      e.preventDefault();
      row.classList.remove('is-over');
      if (!dragId || dragId === item.id) return;
      setQueue(key, C.queueMove(queueFor(key), dragId, item.id));
      dragId = '';
      renderPanel();
    });
    const grip = el('span', 'fsw-cl-q-grip', '⋮⋮');
    grip.title = t('Glisser pour réordonner', 'Drag to reorder');
    grip.setAttribute('aria-hidden', 'true');
    row.append(grip);
    if (editing === item.id) {
      const input = el('input', 'fsw-cl-q-input');
      input.type = 'text';
      input.value = item.text;
      input.maxLength = C.MAX_TEXT || 12000;
      input.setAttribute('aria-label', t('Modifier la demande en attente', 'Edit the queued prompt'));
      let done = false;
      const save = () => {
        if (done) return;
        done = true;
        editing = '';
        setQueue(key, C.queueEdit(queueFor(key), item.id, input.value));
        renderPanel();
        focusComposer();
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          save();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          done = true;
          editing = '';
          renderPanel();
          focusComposer();
        }
      });
      input.addEventListener('blur', save);
      row.append(input);
      setTimeout(() => {
        try {
          input.focus();
          input.select();
        } catch {
          // champ disparu
        }
      }, 0);
    } else {
      const text = el('span', 'fsw-cl-q-text', item.text || t('(fichiers)', '(files)'));
      text.title = item.text || '';
      row.append(text);
    }
    const acts = el('div', 'fsw-cl-q-acts');
    const now = iconButton('fsw-cl-q-act', 'enter', t('Envoyer maintenant', 'Send now'), () => sendNow(key, item.id));
    now.dataset.qact = 'now';
    const edit = iconButton('fsw-cl-q-act', 'edit', t('Modifier', 'Edit'), () => {
      editing = item.id;
      renderPanel();
    });
    edit.dataset.qact = 'edit';
    const del = iconButton('fsw-cl-q-act', 'trash', t('Retirer de la file', 'Remove from queue'), () => {
      setQueue(key, C.queueRemove(queueFor(key), item.id));
      if (editing === item.id) editing = '';
      renderPanel();
      focusComposer();
    });
    del.dataset.qact = 'del';
    acts.append(now, edit, del);
    row.append(acts);
    return row;
  }

  function focusComposer() {
    try {
      const ta = fieldOf();
      if (ta) ta.focus();
    } catch {
      // champ absent
    }
  }

  // --- Envoi des demandes par la zone de saisie de l'application --------------------------------

  function setComposerText(ta, text) {
    try {
      const desc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
      desc.set.call(ta, text);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    } catch {
      ta.value = text;
    }
  }

  // Démarre la première demande de la file dans la conversation ouverte.
  function pump() {
    if (pumping || excluded()) return;
    const key = chatKey();
    if (!key || paused.has(key) || busy()) return;
    const { head, rest } = C.queueShift(queueFor(key));
    if (!head) return;
    const ta = fieldOf();
    if (!ta) return;
    const draft = ta.value;
    setQueue(key, rest);
    pendingPump = { key, item: head, draft, startedAt: Date.now() };
    pumping = true;
    setComposerText(ta, head.text);
    renderPanel();
    setTimeout(() => {
      try {
        if (!pendingPump) return;
        const b = bar();
        if (!b) return;
        const send = b.querySelector('[data-testid="send-button"]');
        if (send && !send.disabled) send.click();
        else if (typeof b.requestSubmit === 'function') b.requestSubmit();
      } catch {
        // Vérifié plus bas : la demande est remise en tête si rien n'est parti.
      }
    }, 90);
  }

  function checkPump() {
    if (!pumping || !pendingPump) return;
    const info = pendingPump;
    if (info.key !== chatKey() || !fieldOf()) {
      failPump(t('Envoi annulé : conversation changée.', 'Send cancelled: chat changed.'));
      return;
    }
    if (busy()) {
      // La réponse est lancée par l'application : la demande est bien partie.
      const ta = fieldOf();
      const draft = info.draft;
      pendingPump = null;
      pumping = false;
      if (draft && ta) {
        setTimeout(() => {
          try {
            const f = fieldOf();
            if (f && !f.value) setComposerText(f, draft);
          } catch {
            // champ remplacé
          }
        }, 250);
      }
      renderPanel();
      return;
    }
    if (Date.now() - info.startedAt > 2500) {
      failPump(t("Impossible d'envoyer la demande en attente.", 'Could not send the queued prompt.'));
    }
  }

  function failPump(message) {
    const info = pendingPump;
    pendingPump = null;
    pumping = false;
    if (!info) return;
    const rest = queueFor(info.key).filter((it) => it.id !== info.item.id);
    setQueue(info.key, [info.item, ...rest]);
    paused.add(info.key);
    const ta = info.key === chatKey() ? fieldOf() : null;
    if (ta) {
      try {
        setComposerText(ta, info.draft || '');
      } catch {
        // champ absent
      }
    }
    toast(message);
    renderPanel();
  }

  // Empile le texte de la zone de saisie et vide le champ.
  function enqueue(key, ta, isBusy) {
    const list = queueFor(key);
    const text = ta.value.trim();
    if (!text) return false;
    if (list.length >= MAX_QUEUE) {
      toast(t(`File d'attente pleine (${MAX_QUEUE} demandes).`, `Queue is full (${MAX_QUEUE} prompts).`));
      return false;
    }
    setQueue(key, C.queueAdd(list, { id: newId(), text }));
    setComposerText(ta, '');
    paused.delete(key);
    editing = '';
    renderPanel();
    if (!isBusy) pump();
    return true;
  }

  // « Envoyer maintenant » : la demande passe en tête ; la réponse en cours est coupée et la
  // file reprend juste après avec elle.
  function sendNow(key, id) {
    if (key !== chatKey() || !queueFor(key).some((item) => item.id === id)) return;
    setQueue(key, C.queueFront(queueFor(key), id));
    editing = '';
    paused.delete(key);
    if (busy()) {
      forceNext = key;
      const stop = document.querySelector('.app-composer-bar [data-testid="stop-button"]');
      const wstop = document.getElementById('fsw-stop');
      if (stop) stop.click();
      else if (wstop && !wstop.hidden && wstop.dataset.stopped !== 'true') wstop.click();
      renderPanel();
    } else {
      renderPanel();
      pump();
    }
  }

  // --- Entrée dans la zone de saisie de l'application ------------------------------------------

  window.addEventListener(
    'keydown',
    (e) => {
      try {
        if (e.defaultPrevented || !e.isTrusted || e.key !== 'Enter') return;
        if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.keyCode === 229) return;
        if (excluded()) return;
        const ta = e.target;
        if (!(ta instanceof HTMLTextAreaElement) || ta.dataset.testid !== 'multimodal-input' || !ta.closest('.app-composer-bar')) return;
        // Menu de commandes du mode Work ouvert : Entrée choisit la ligne du menu.
        if (document.getElementById('fsw-menu')) return;
        const key = chatKey();
        if (!key) return;
        const isBusy = busy();
        const list = queueFor(key);
        if (!isBusy && !list.length) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!ta.value.trim()) return;
        enqueue(key, ta, isBusy);
      } catch {
        // En cas de souci, l'application garde son comportement normal.
      }
    },
    true,
  );

  // Clic sur le bouton Envoyer alors qu'une file attend (file en pause) : la demande suit la file.
  window.addEventListener(
    'click',
    (e) => {
      try {
        if (!e.isTrusted || excluded()) return;
        const target = e.target instanceof Element ? e.target.closest('[data-testid="send-button"]') : null;
        if (!target || !target.closest('.app-composer-bar')) return;
        const key = chatKey();
        if (!key) return;
        const list = queueFor(key);
        if (!list.length) return;
        const ta = fieldOf();
        if (!ta || !ta.value.trim()) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        enqueue(key, ta, busy());
      } catch {
        // Comportement normal de l'application.
      }
    },
    true,
  );

  // Arrêter (application ou mode Work) met la file en pause, sauf si « Envoyer maintenant » a
  // lui-même coupé la réponse pour enchaîner.
  window.addEventListener(
    'click',
    (e) => {
      try {
        const target = e.target instanceof Element ? e.target.closest('[data-testid="stop-button"], #fsw-stop') : null;
        if (!target) return;
        const key = chatKey();
        if (!key || !queueFor(key).length) return;
        if (forceNext === key) {
          forceNext = '';
          return;
        }
        if (target.id === 'fsw-stop' && target.dataset.stopped === 'true') return; // « Reprendre »
        paused.add(key);
        setTimeout(renderPanel, 0);
      } catch {
        // Rien à faire.
      }
    },
    true,
  );

  // --- Boucle de surveillance du DOM -------------------------------------------------------------

  // Délai après la fin d'une réponse avant de lancer la suite : laisse à l'application le temps
  // d'enchaîner un tour d'outil (toolResults) sans que la demande de la file s'intercale.
  const SETTLE = 1200;
  let lastBusy = false;
  let lastKey = '';
  let idleSince = Date.now();
  let scheduled = 0;

  function tick() {
    scheduled = 0;
    try {
      const key = chatKey();
      const nowBusy = busy();
      if (pumping) checkPump();
      if (nowBusy) idleSince = Date.now();
      const changed = nowBusy !== lastBusy || key !== lastKey;
      if (changed) renderPanel();
      if (!nowBusy && forceNext && forceNext !== key) forceNext = '';
      if (!nowBusy && !pumping && key && queueFor(key).length && !paused.has(key)) {
        // Réponse finie : la file reprend après un court instant de calme (sauf Arrêter).
        if (Date.now() - idleSince >= SETTLE) pump();
        else schedule();
      }
      if (!nowBusy && lastBusy) forceNext = '';
      if (panel && key && queueFor(key).length && !excluded()) ensurePanel();
      lastBusy = nowBusy;
      lastKey = key;
    } catch {
      // La surveillance continue au passage suivant.
    }
  }

  const schedule = () => {
    if (!scheduled) scheduled = setTimeout(tick, 60);
  };

  function start() {
    try {
      const mo = new MutationObserver(schedule);
      mo.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-testid', 'hidden', 'data-stopped', 'class', 'data-fsp-colocs', 'data-fsp-plan'],
      });
      if (window.__fspBus) window.__fspBus.onRoute(schedule);
      else window.addEventListener('popstate', schedule);
      setInterval(() => {
        if (!document.hidden) schedule();
      }, 600);
      schedule();
    } catch (e) {
      try {
        window.chrome.webview.postMessage('fsplus:report:file app : ' + (e?.stack ?? e));
      } catch {
        // journal indisponible
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
  window.__fspAppQueueApi = { queues, queueFor, chatKey, busy };
})();
