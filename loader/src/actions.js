// Cartes « N actions sur ton ordinateur » : pendant qu'une réponse s'écrit, l'application
// affiche un message assistant par étape d'outil, chacun avec la carte et le total d'actions
// du tour (1 action, 2 actions, 3 actions...). Au rechargement de la conversation, tout est
// réuni en un seul message. FS Plus masque les cartes en double des messages précédant le
// dernier : la dernière carte reste (elle porte le total), les messages précédents sans texte
// sont masqués, ceux qui ont du texte le gardent sans la carte ni les boutons en double.
{
  const HEADER = /^\d+\s+action/i;
  const HIDE = 'data-fsw-actions-hide';
  // Éléments actuellement marqués : on ne touche aux attributs que si l'ensemble change
  // (avant, chaque passage retirait puis remettait les marques, ce qui recalculait les styles).
  const marked = new Set();
  let pending = false;
  let timer = 0;
  let style = null;

  const ensureStyle = () => {
    if (style && style.isConnected) return;
    style = document.querySelector('style[data-fsw-actions]');
    if (style) return;
    const root = document.head || document.documentElement;
    if (!root) return;
    style = document.createElement('style');
    style.setAttribute('data-fsw-actions', '');
    style.textContent = `[${HIDE}] { display: none !important; }`;
    root.append(style);
  };

  // Carte d'actions d'un message assistant : bouton d'en-tête avec l'icône d'ordinateur et
  // « N action(s)... ». Renvoie l'en-tête, la barre d'actions et la présence de texte, ou null.
  const cardOf = (msg) => {
    const icon = msg.querySelector('svg.lucide-laptop');
    const button = icon && icon.closest('button');
    if (!button || !HEADER.test((button.textContent || '').trim())) return null;
    const header = button.parentElement;
    const column = header && header.parentElement;
    if (!column) return null;
    const kids = [...column.children];
    const last = kids[kids.length - 1];
    const footer = last && last !== header && last.querySelectorAll('button').length >= 2 ? last : null;
    const hasText = kids.some(
      (kid) =>
        kid !== header &&
        kid !== footer &&
        ((kid.textContent || '').trim().length > 0 ||
          Boolean(kid.querySelector('img, canvas, video, svg, pre, table, code'))),
    );
    return { msg, header, footer, hasText };
  };

  const apply = (want) => {
    let same = marked.size === want.size;
    if (same) {
      for (const el of marked) {
        if (!want.has(el)) {
          same = false;
          break;
        }
      }
    }
    if (same) return;
    for (const el of marked) if (!want.has(el)) el.removeAttribute(HIDE);
    for (const el of want) if (!marked.has(el)) el.setAttribute(HIDE, '');
    marked.clear();
    for (const el of want) marked.add(el);
  };

  const run = () => {
    ensureStyle();
    const want = new Set();
    for (const log of document.querySelectorAll('[role="log"]')) {
      // Aucune carte d'actions dans cette conversation : inutile de parcourir les messages.
      if (!log.querySelector('svg.lucide-laptop')) continue;
      const msgs = [...log.querySelectorAll('[data-testid="message-assistant"]')];
      let i = 0;
      while (i < msgs.length) {
        const card = cardOf(msgs[i]);
        if (!card) {
          i++;
          continue;
        }
        const group = [card];
        let j = i + 1;
        while (j < msgs.length) {
          const prev = msgs[j - 1];
          const next = msgs[j];
          if (next.parentElement !== prev.parentElement || next.previousElementSibling !== prev) break;
          const nextCard = cardOf(next);
          if (!nextCard) break;
          group.push(nextCard);
          j++;
        }
        if (group.length >= 2) {
          for (let k = 0; k < group.length - 1; k++) {
            const { msg, header, footer, hasText } = group[k];
            if (hasText) {
              want.add(header);
              if (footer) want.add(footer);
            } else {
              want.add(msg);
            }
          }
        }
        i = j;
      }
    }
    apply(want);
  };

  const fire = () => {
    try {
      run();
    } catch (e) {
      try {
        window.chrome.webview.postMessage('fsplus:report:cartes : ' + ((e && e.stack) || e));
      } catch (_) {}
    }
  };

  // Les mutations d'une même rafale (jetons de réponse, rendu React) sont regroupées : un seul
  // passage toutes les ~140 ms au lieu d'un par image d'écran.
  const schedule = () => {
    if (pending || timer) return;
    pending = true;
    timer = setTimeout(() => {
      timer = 0;
      pending = false;
      if (!document.hidden) fire();
    }, 140);
  };

  const start = () => {
    const root = document.body;
    if (!root) {
      addEventListener('DOMContentLoaded', start, { once: true });
      return;
    }
    ensureStyle();
    run();
    new MutationObserver(schedule).observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    if (window.__fspBus) {
      window.__fspBus.onRoute(schedule);
    } else {
      for (const name of ['pushState', 'replaceState']) {
        const real = history[name];
        history[name] = function () {
          const out = real.apply(this, arguments);
          schedule();
          return out;
        };
      }
      addEventListener('popstate', schedule);
    }
    addEventListener('visibilitychange', () => {
      if (!document.hidden) schedule();
    });
    // L'application met parfois à jour le texte sans changer les nœuds : un contrôle léger
    // régulier rattrape ces cas (sans rien faire quand l'onglet est masqué).
    setInterval(() => {
      if (!document.hidden) schedule();
    }, 2500);
  };
  start();
}
