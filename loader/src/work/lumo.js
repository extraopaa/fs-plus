// Interface alternative « Lumo » : installée depuis Paramètres > Apparence.
// Le style est dans lumo.css ; ce module pose l'attribut data-fs-lumo sur <html>,
// ajoute la section d'installation et les décorations (marque, mascotte, pied de page).
(() => {
  const KEY = 'fsp-extras:lumo';
  const ATTR = 'data-fs-lumo';
  const SVG_ATTRS = 'xmlns="http://www.w3.org/2000/svg" fill="none" aria-hidden="true"';

  const SVG_HEAD = `<svg ${SVG_ATTRS} viewBox="0 0 40 40"><defs><linearGradient id="fsp-lumo-head-g" x1="20" y1="3" x2="20" y2="34" gradientUnits="userSpaceOnUse"><stop stop-color="#9a86ff"/><stop offset="1" stop-color="#6548f5"/></linearGradient></defs><path d="M6 21 C 4 13 6 7 9 3 L 15 9 C 17.5 8.2 22.5 8.2 25 9 L 31 3 C 34 7 36 13 34 21 C 33 29 27.5 34 20 34 C 12.5 34 7 29 6 21 Z" fill="url(#fsp-lumo-head-g)"/><circle cx="14.5" cy="20" r="4.6" fill="#fff"/><circle cx="25.5" cy="20" r="4.6" fill="#fff"/><circle cx="15.3" cy="20.6" r="2.3" fill="#1b1435"/><circle cx="24.7" cy="20.6" r="2.3" fill="#1b1435"/><circle cx="14.5" cy="19.2" r=".9" fill="#fff"/><circle cx="23.9" cy="19.2" r=".9" fill="#fff"/><path d="M18.5 25.5 L21.5 25.5 L20 27.4 Z" fill="#ff9fcb"/></svg>`;

  const SVG_CAT = `<svg class="fsp-lumo-cat" ${SVG_ATTRS} viewBox="0 0 190 164"><defs><linearGradient id="fsp-lumo-body" x1="95" y1="80" x2="105" y2="150" gradientUnits="userSpaceOnUse"><stop stop-color="#8a75ff"/><stop offset="1" stop-color="#6347f5"/></linearGradient><linearGradient id="fsp-lumo-head" x1="95" y1="20" x2="95" y2="98" gradientUnits="userSpaceOnUse"><stop stop-color="#9a86ff"/><stop offset="1" stop-color="#6a4df6"/></linearGradient></defs><ellipse cx="98" cy="153" rx="54" ry="7" fill="#000" opacity=".35"/><path d="M52 140 C 26 142 14 120 20 98 C 22 90 31 88 34 95 C 38 108 44 112 60 112" stroke="#6a4df6" stroke-width="13" stroke-linecap="round"/><path d="M59 136 C 47 122 50 96 73 86 C 90 79 112 80 128 87 C 150 97 150 124 139 137 C 131 146 115 149 99 149 C 81 149 68 146 59 136 Z" fill="url(#fsp-lumo-body)"/><ellipse cx="84" cy="142" rx="13" ry="8" fill="#7f66ff"/><ellipse cx="114" cy="142" rx="13" ry="8" fill="#7f66ff"/><path d="M78 143 v3 M82 144 v3 M118 144 v3 M122 143 v3" stroke="#4d37c9" stroke-width="1.6" stroke-linecap="round" opacity=".55"/><path d="M64 74 C 60 56 62 36 70 23 L 84 35 C 92 32 102 32 110 35 L 124 23 C 132 36 134 56 130 74 C 126 90 113 99 97 99 C 81 99 68 90 64 74 Z" fill="url(#fsp-lumo-head)"/><path d="M74 40 L79 31 L84 43 Z" fill="#cabaff" opacity=".55"/><path d="M120 40 L115 31 L110 43 Z" fill="#cabaff" opacity=".55"/><ellipse cx="82" cy="64" rx="12" ry="14" fill="#fff"/><ellipse cx="112" cy="64" rx="12" ry="14" fill="#fff"/><ellipse cx="84" cy="66" rx="5.5" ry="8" fill="#1b1435"/><ellipse cx="110" cy="66" rx="5.5" ry="8" fill="#1b1435"/><circle cx="82" cy="62" r="2.2" fill="#fff"/><circle cx="108" cy="62" r="2.2" fill="#fff"/><path d="M93 79 L99 79 L96 83 Z" fill="#ff9fcb"/><path d="M96 83 Q 92 88 88 85 M96 83 Q 100 88 104 85" stroke="#3a2a8f" stroke-width="2" stroke-linecap="round"/><path d="M68 106 Q 97 118 126 106" stroke="#f7b83c" stroke-width="3.2" stroke-linecap="round"/><circle cx="97" cy="119" r="6.5" fill="#f7b83c"/><path d="M97 115 v8 M94.5 120.5 h5" stroke="#8a5a12" stroke-width="1.5" stroke-linecap="round"/></svg>`;

  const SVG_LOCK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;

  const SVG_SPARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2 5.6 5.5 2-5.5 2-2 5.6-2-5.6-5.5-2 5.5-2 2-5.6Z"/><path d="M18.5 14.5l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9.9-2.4Z" opacity=".8"/></svg>`;

  const SVG_DECO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 156" fill="none" aria-hidden="true"><ellipse cx="70" cy="146" rx="58" ry="8" fill="#000" opacity=".45"/><g transform="rotate(-7 78 66)"><rect x="50" y="88" width="76" height="15" rx="4" fill="#f0abfc"/><rect x="50" y="88" width="76" height="5" rx="2.5" fill="#f5d0fe"/><rect x="42" y="73" width="82" height="15" rx="4" fill="#a78bfa"/><rect x="42" y="73" width="8" height="15" rx="3" fill="#c4b5fd"/><rect x="48" y="58" width="72" height="15" rx="4" fill="#f472b6"/><rect x="48" y="58" width="72" height="5" rx="2.5" fill="#f9a8d4"/><rect x="54" y="44" width="64" height="14" rx="4" fill="#fbbf24"/><rect x="54" y="44" width="64" height="5" rx="2.5" fill="#fde68a"/></g><rect x="24" y="104" width="38" height="34" rx="6" fill="#7c5cff"/><rect x="39" y="104" width="8" height="34" fill="#ffd166"/><rect x="24" y="117" width="38" height="8" fill="#ffd166"/><path d="M43 104c-8-12-19-9-17-1 2 5 9 3 17 1Zm0 0c8-12 19-9 17-1-2 5-9 3-17 1Z" fill="#ffd166"/><rect x="78" y="108" width="34" height="28" rx="6" fill="#4ade80"/><rect x="91" y="108" width="7" height="28" fill="#f0abfc"/><rect x="78" y="119" width="34" height="7" fill="#f0abfc"/><path d="M94.5 108c-6-10-15-7-13-1 1.5 4 7 2.5 13 1Zm0 0c6-10 15-7 13-1-1.5 4-7 2.5-13 1Z" fill="#f0abfc"/><path d="M118 116l10-5 4 8-10 5z" fill="#fbbf24"/><circle cx="66" cy="140" r="5" fill="#f472b6"/><circle cx="56" cy="143" r="4" fill="#a78bfa"/></svg>`;

  const currentLang = () => {
    const l = (document.documentElement.getAttribute('lang') || navigator.language || 'fr').toLowerCase();
    return l.startsWith('en') ? 'en' : 'fr';
  };
  const t = (fr, en) => (currentLang() === 'en' ? en : fr);

  const store = {
    read() {
      try { return localStorage.getItem(KEY) === 'on'; } catch (_) { return false; }
    },
    write(on) {
      try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (_) {}
    },
  };

  let enabled = store.read();
  let darkAdded = false;
  let langSeen = '';
  let syncTimer = 0;
  let observer = null;

  const nodeFrom = (html) => {
    const tpl = document.createElement('template');
    tpl.innerHTML = html.trim();
    return tpl.content.firstElementChild;
  };

  // --- Section Paramètres > Apparence -------------------------------------------------------------

  function buildSettings() {
    const section = document.createElement('section');
    section.id = 'fsw-lumo-settings';
    section.className = 'border-border border-b pb-4 sm:pb-5';
    section.innerHTML = `<div class="fsw-lumo-card" data-on="false">
      <div class="fsw-lumo-preview" aria-hidden="true">
        <span class="fsw-lumo-pv-side"></span>
        <span class="fsw-lumo-pv-cat">${SVG_HEAD}</span>
        <span class="fsw-lumo-pv-title"></span>
        <span class="fsw-lumo-pv-prompt"></span>
      </div>
      <div class="fsw-lumo-info">
        <p class="fsw-lumo-kicker"></p>
        <p class="fsw-lumo-name">Lumo</p>
        <p class="fsw-lumo-desc"></p>
        <p class="fsw-lumo-state" role="status"></p>
      </div>
      <button type="button" class="fsw-lumo-btn" id="fsw-lumo-toggle" aria-pressed="false"></button>
    </div>`;
    section.querySelector('#fsw-lumo-toggle').addEventListener('click', () => setEnabled(!enabled));
    return section;
  }

  function paintSettings() {
    const section = document.getElementById('fsw-lumo-settings');
    if (!section) return;
    const card = section.querySelector('.fsw-lumo-card');
    const btn = section.querySelector('#fsw-lumo-toggle');
    if (!card || !btn) return;
    card.setAttribute('data-on', enabled ? 'true' : 'false');
    section.querySelector('.fsw-lumo-kicker').textContent = t('Interface alternative', 'Alternative interface');
    section.querySelector('.fsw-lumo-desc').textContent = t(
      'Thème sombre et violet : barre latérale arrondie, mascotte chat, saisie au centre et touche de violet. S’installe ici et se retire quand tu veux.',
      'Dark violet theme: rounded sidebar, cat mascot, centered prompt and violet accents. Install it here and remove it any time.',
    );
    section.querySelector('.fsw-lumo-state').textContent = enabled
      ? t('Installée : l’interface Lumo est active.', 'Installed: the Lumo interface is on.')
      : t('Non installée : l’interface d’origine reste active.', 'Not installed: the original interface stays on.');
    btn.textContent = enabled ? t('Désinstaller', 'Uninstall') : t('Installer', 'Install');
    btn.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    btn.classList.toggle('is-on', enabled);
  }

  function mountSettings() {
    const picker = document.querySelector('[role=dialog] [data-slot=theme-selector]') || document.querySelector('[data-slot=theme-selector]');
    const themeSection = picker ? picker.closest('section') : null;
    const existing = document.getElementById('fsw-lumo-settings');
    if (!themeSection || !themeSection.parentElement) {
      if (existing) existing.remove();
      return;
    }
    const parent = themeSection.parentElement;
    const plus = document.getElementById('fs-plus');
    const glass = document.getElementById('lg-settings');
    const anchor = plus && plus.parentElement === parent
      ? plus
      : glass && glass.parentElement === parent
        ? glass
        : themeSection;
    if (existing && existing.parentElement === parent && existing.previousElementSibling === anchor) {
      paintSettings();
      return;
    }
    if (existing) existing.remove();
    const section = buildSettings();
    parent.insertBefore(section, anchor.nextSibling);
    paintSettings();
  }

  // --- Décorations de l'interface -----------------------------------------------------------------

  function removeNodes() {
    document.querySelectorAll('.fsp-lumo-cta, [data-fsp-lumo-brand], [data-fsp-lumo-hero], [data-fsp-lumo-protect], .fsp-lumo-footer, .fsp-lumo-deco').forEach((el) => el.remove());
  }

  function clearMarks() {
    document.querySelectorAll('[data-fsp-lumo-oldnew]').forEach((el) => el.removeAttribute('data-fsp-lumo-oldnew'));
    document.querySelectorAll('[data-fsp-lumo-home]').forEach((el) => el.removeAttribute('data-fsp-lumo-home'));
  }

  function markNewChat() {
    const side = document.querySelector('[data-sidebar=sidebar]');
    if (!side) return;
    for (const item of side.querySelectorAll('a, button')) {
      if (item.closest('[data-sidebar=footer]')) continue;
      if (item.hasAttribute('data-fsp-lumo-oldnew')) continue;
      if (!item.matches('[data-sidebar=menu-button], [data-sidebar=content] a, [data-sidebar=content] button')) continue;
      const label = (item.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (/^(nouvelle discussion|new chat|new conversation)/.test(label)) item.setAttribute('data-fsp-lumo-oldnew', '');
    }
  }

  function ensureCta() {
    const side = document.querySelector('[data-sidebar=sidebar]');
    if (!side) return;
    const footer = side.querySelector('[data-sidebar=footer]');
    if (!footer || !footer.parentElement) return;
    let cta = side.querySelector('.fsp-lumo-cta');
    if (!cta) {
      cta = document.createElement('button');
      cta.type = 'button';
      cta.className = 'fsp-lumo-cta';
      cta.innerHTML = `${SVG_SPARK}<span></span>`;
      cta.addEventListener('click', () => {
        markNewChat();
        const orig = side.querySelector('[data-fsp-lumo-oldnew]');
        if (orig) orig.click();
        else if (window.fsWorkNav?.chat) window.fsWorkNav.chat();
      });
    }
    const label = t('Nouvelle discussion', 'New chat');
    const span = cta.querySelector('span');
    if (span && span.textContent !== label) span.textContent = label;
    if (cta.parentElement !== footer.parentElement || cta.nextElementSibling !== footer) {
      footer.parentElement.insertBefore(cta, footer);
    }
  }

  function ensureBrand() {
    const header = document.querySelector('[data-sidebar=header]');
    if (!header) return;
    const link = header.querySelector('a[href="/"]') || header.querySelector('a');
    if (!link) return;
    let brand = link.querySelector('[data-fsp-lumo-brand]');
    if (!brand) {
      brand = nodeFrom(`<span data-fsp-lumo-brand>${SVG_HEAD}<span class="fsp-lumo-word">FranceStudent <small>IA</small></span></span>`);
    }
    if (brand.parentElement !== link) link.appendChild(brand);
  }

  function findHome() {
    const sub = document.querySelector('main .app-shell .max-w-3xl > div.text-zinc-500');
    if (!sub || !sub.parentElement) return null;
    const box = sub.parentElement;
    if (!box.querySelector(':scope > nav')) return null;
    return box;
  }

  function ensureHome() {
    const home = findHome();
    document.querySelectorAll('[data-fsp-lumo-home]').forEach((el) => {
      if (el !== home) el.removeAttribute('data-fsp-lumo-home');
    });
    document.querySelectorAll('[data-fsp-lumo-hero]').forEach((el) => {
      if (!home || el.parentElement !== home) el.remove();
    });
    if (!home) return;
    home.setAttribute('data-fsp-lumo-home', '');
    let hero = home.querySelector(':scope > [data-fsp-lumo-hero]');
    if (!hero) {
      hero = nodeFrom(`<div data-fsp-lumo-hero class="fsp-lumo-hero">${SVG_CAT}<div class="fsp-lumo-headline"></div></div>`);
      home.insertBefore(hero, home.firstChild);
    }
    const headline = hero.querySelector('.fsp-lumo-headline');
    const label = t('Comment puis-je vous aider ?', 'How can I help?');
    if (headline && headline.textContent !== label) headline.textContent = label;
  }

  function ensureProtect() {
    const bar = document.querySelector('.app-composer-bar');
    if (!bar) return;
    let protect = bar.querySelector('[data-fsp-lumo-protect]');
    if (!protect) {
      protect = nodeFrom(`<div data-fsp-lumo-protect>${SVG_LOCK}<span></span></div>`);
    }
    const label = t('Protégé par FranceStudent', 'Protected by FranceStudent');
    const span = protect.querySelector('span');
    if (span && span.textContent !== label) span.textContent = label;
    if (protect.parentElement !== bar) bar.appendChild(protect);
  }

  function ensureFooter() {
    const main = document.querySelector('main');
    if (!main) return;
    let footer = main.querySelector('.fsp-lumo-footer');
    if (!footer) {
      footer = nodeFrom('<div class="fsp-lumo-footer"><a href="https://fs.fr" target="_blank" rel="noreferrer"></a><span></span><a href="https://fs.fr/support" target="_blank" rel="noreferrer"></a></div>');
    }
    const labels = [t('À propos', 'About'), t('FranceStudent IA', 'FranceStudent AI'), t('Aide', 'Help')];
    const links = footer.querySelectorAll('a, span');
    for (let i = 0; i < links.length && i < 3; i++) {
      if (links[i].textContent !== labels[i]) links[i].textContent = labels[i];
    }
    if (footer.parentElement !== main) main.appendChild(footer);
  }

  function ensureDeco() {
    const main = document.querySelector('main');
    if (!main) return;
    if (!main.querySelector('.fsp-lumo-deco')) {
      main.appendChild(nodeFrom(`<div class="fsp-lumo-deco" aria-hidden="true">${SVG_DECO}</div>`));
    }
  }

  // --- Activation et veille ------------------------------------------------------------------------

  function applyRoot() {
    const root = document.documentElement;
    if (!root) return;
    if (enabled) {
      root.setAttribute(ATTR, 'on');
      if (!root.classList.contains('dark')) {
        root.classList.add('dark');
        darkAdded = true;
      }
      langSeen = '';
      sync();
      window.dispatchEvent(new Event('resize'));
    } else {
      root.removeAttribute(ATTR);
      if (darkAdded && root.classList.contains('dark')) root.classList.remove('dark');
      darkAdded = false;
      clearMarks();
      removeNodes();
      window.dispatchEvent(new Event('resize'));
    }
    paintSettings();
  }

  function setEnabled(on) {
    enabled = Boolean(on);
    store.write(enabled);
    applyRoot();
    try {
      window.dispatchEvent(new CustomEvent('fsw-lumo:change', { detail: { enabled } }));
    } catch (_) {}
  }

  function sync() {
    if (!document.documentElement || !document.body) return;
    mountSettings();
    const lang = currentLang();
    const langChanged = lang !== langSeen;
    if (langChanged) {
      langSeen = lang;
      if (enabled) removeNodes();
    }
    if (!enabled) {
      paintSettings();
      return;
    }
    const root = document.documentElement;
    root.setAttribute(ATTR, 'on');
    if (!root.classList.contains('dark')) {
      root.classList.add('dark');
      darkAdded = true;
    }
    markNewChat();
    ensureCta();
    ensureBrand();
    ensureHome();
    ensureProtect();
    ensureFooter();
    ensureDeco();
    if (langChanged) window.dispatchEvent(new Event('resize'));
  }

  function start() {
    if (syncTimer) return;
    sync();
    syncTimer = window.setInterval(sync, 600);
    try {
      let pending = 0;
      observer = new MutationObserver(() => {
        if (pending) return;
        pending = window.setTimeout(() => {
          pending = 0;
          sync();
        }, 90);
      });
      observer.observe(document.body, { childList: true, subtree: true });
    } catch (_) {}
  }

  // WebView2 peut exécuter ce fichier avant même la création de <html>.
  // Dans ce cas, start() relit la préférence à la création du DOM.
  if (enabled && document.documentElement) {
    document.documentElement.setAttribute(ATTR, 'on');
    if (!document.documentElement.classList.contains('dark')) {
      document.documentElement.classList.add('dark');
      darkAdded = true;
    }
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });

  window.fsLumo = {
    get enabled() { return enabled; },
    set: setEnabled,
    toggle() { setEnabled(!enabled); },
  };
})();
