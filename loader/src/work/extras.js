// Extras FS Plus : palette de commandes (Ctrl+K), centre d'aide (F1), sauvegarde et
// restauration des données locales, mode économie et réactions du Compagnon pour Planifier
// et les Colocs. S'appuie sur extras-core.js (window.fsWorkExtrasCore) et sur les styles
// .fsw-ex-* de extras.css. Aucun HTML dynamique : createElement / textContent uniquement.
(() => {
  if (window.top !== window || window.__fspExtras) return;
  window.__fspExtras = true;
  const C = window.fsWorkExtrasCore;
  if (!C) return;

  const readLang = () => {
    try {
      const html = document.documentElement;
      return ((html && html.getAttribute('lang')) || navigator.language || '').toLowerCase();
    } catch {
      return '';
    }
  };
  let FR = !readLang().startsWith('en');
  const t = (fr, en) => (FR ? fr : en);

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  const NS = 'http://www.w3.org/2000/svg';
  const PATHS = {
    search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M20 20l-4-4',
    info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11v6M12 7.5v.5',
    close: 'M6 6l12 12M18 6L6 18',
    check: 'M5 12l5 5 9-10',
  };
  function icon(name, className) {
    try {
      if (window.fsWorkUi?.icon) {
        const node = window.fsWorkUi.icon(name, className);
        if (className) node.setAttribute('class', className);
        return node;
      }
    } catch {
      // Icône de repli ci-dessous.
    }
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (className) svg.setAttribute('class', className);
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', PATHS[name] || PATHS.info);
    svg.append(path);
    return svg;
  }

  // --- Notifications ----------------------------------------------------------------------------

  let toastHost = null;
  function notify(text, kind = 'ok') {
    if (!text) return;
    if (!toastHost || !toastHost.isConnected) {
      toastHost = el('div', 'fsw-ex-toasts');
      toastHost.id = 'fsw-ex-toasts';
      toastHost.setAttribute('aria-live', 'polite');
      document.body.append(toastHost);
    }
    const node = el('div', 'fsw-ex-toast', text);
    node.dataset.kind = kind === 'error' ? 'error' : 'ok';
    node.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    toastHost.append(node);
    setTimeout(() => {
      try {
        node.remove();
      } catch {
        // Déjà retiré.
      }
    }, kind === 'error' ? 5200 : 3500);
  }

  // --- Mode économie ----------------------------------------------------------------------------

  const readEcoRaw = () => {
    try {
      return localStorage.getItem(C.ECO_KEY);
    } catch {
      return null;
    }
  };
  const isEco = () => C.ecoOn(readEcoRaw());

  function applyEco(on) {
    try {
      const root = document.documentElement;
      if (on) root.setAttribute('data-fsp-eco', '');
      else root.removeAttribute('data-fsp-eco');
    } catch {
      // Document indisponible.
    }
  }

  function setEco(on) {
    const value = Boolean(on);
    try {
      localStorage.setItem(C.ECO_KEY, value ? 'true' : 'false');
    } catch {
      // Stockage indisponible : le mode reste actif pour la session.
    }
    applyEco(value);
    try {
      window.dispatchEvent(new CustomEvent('fsw-extras:eco', { detail: { on: value } }));
    } catch {
      // Événement facultatif.
    }
    notify(
      value
        ? t('Mode économie activé : animations, neige et flous FS Plus coupés.', 'Economy mode on: FS Plus animations, snow and blurs turned off.')
        : t('Mode économie coupé.', 'Economy mode off.'),
      'ok',
    );
  }

  const toggleEco = () => setEco(C.toggleEcoValue(readEcoRaw()) === 'true');

  // --- Sauvegarde et restauration ---------------------------------------------------------------

  function downloadFile(name, text, mime) {
    try {
      const blob = new Blob([text], { type: mime || 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.rel = 'noopener';
      link.style.display = 'none';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Déjà libérée.
        }
      }, 4000);
      return true;
    } catch {
      return false;
    }
  }

  function exportBackup() {
    let backup;
    try {
      backup = C.makeBackup(localStorage, Date.now());
    } catch {
      notify(t('Impossible de lire les données FS Plus.', 'Could not read FS Plus data.'), 'error');
      return null;
    }
    const count = Object.keys(backup.keys || {}).length;
    const ok = downloadFile(C.backupFilename(Date.now()), JSON.stringify(backup, null, 2), 'application/json');
    if (ok) {
      notify(
        count
          ? t(`Sauvegarde créée : ${count} donnée${count > 1 ? 's' : ''}.`, `Backup created: ${count} item${count > 1 ? 's' : ''}.`)
          : t('Sauvegarde créée (aucune donnée FS Plus pour l’instant).', 'Backup created (no FS Plus data yet).'),
        'ok',
      );
    } else {
      notify(t('Impossible de créer le fichier de sauvegarde.', 'Could not create the backup file.'), 'error');
    }
    return backup;
  }

  const RESTORE_ERRORS = {
    'invalid-json': ['Ce fichier n’est pas un JSON valide.', 'This file is not valid JSON.'],
    'invalid-format': ['Ce fichier n’est pas une sauvegarde FS Plus.', 'This file is not an FS Plus backup.'],
    'invalid-app': ['Ce fichier n’est pas une sauvegarde FS Plus.', 'This file is not an FS Plus backup.'],
    'invalid-version': ['La version de cette sauvegarde est illisible.', 'This backup version cannot be read.'],
    'too-recent': ['Cette sauvegarde vient d’une version plus récente de FS Plus.', 'This backup comes from a newer FS Plus version.'],
    'invalid-keys': ['La sauvegarde ne contient pas de données lisibles.', 'The backup contains no readable data.'],
    empty: ['La sauvegarde ne contient aucune donnée FS Plus.', 'The backup contains no FS Plus data.'],
  };

  function pickBackup() {
    let input = document.getElementById('fsw-ex-file');
    if (!input) {
      input = el('input', 'fsw-ex-file');
      input.id = 'fsw-ex-file';
      input.type = 'file';
      input.accept = '.json,application/json';
      input.style.display = 'none';
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        input.value = '';
        if (!file) return;
        let text = '';
        try {
          text = await file.text();
        } catch {
          notify(t('Impossible de lire ce fichier.', 'Could not read this file.'), 'error');
          return;
        }
        const parsed = C.parseBackup(text);
        if (!parsed.ok) {
          const msg = RESTORE_ERRORS[parsed.error] || RESTORE_ERRORS['invalid-format'];
          notify(t(msg[0], msg[1]), 'error');
          return;
        }
        const ok = await confirmRestore(parsed);
        if (!ok) return;
        let result;
        try {
          result = C.restoreBackup(localStorage, parsed);
        } catch {
          result = { ok: false, written: 0 };
        }
        if (!result || !result.ok) {
          notify(t('Aucune donnée n’a pu être restaurée.', 'No data could be restored.'), 'error');
          return;
        }
        notify(
          t(`Sauvegarde restaurée : ${result.written} donnée${result.written > 1 ? 's' : ''}. Rechargement…`, `Backup restored: ${result.written} item${result.written > 1 ? 's' : ''}. Reloading…`),
          'ok',
        );
        setTimeout(() => {
          try {
            location.reload();
          } catch {
            // Rechargement facultatif.
          }
        }, 900);
      });
      document.body.append(input);
    }
    try {
      input.click();
    } catch {
      // Sélecteur indisponible.
    }
  }

  // --- Superpositions ---------------------------------------------------------------------------

  const layers = { palette: null, help: null, confirm: null };
  let paletteActions = [];
  let paletteIndex = 0;
  let paletteInput = null;
  let paletteList = null;
  let confirmResolve = null;
  let confirmText = null;
  let confirmActions = null;

  const anyOpen = () => Object.values(layers).some((layer) => layer && layer.overlay && !layer.overlay.hidden);

  function makeOverlay(extraClass) {
    const overlay = el('div', `fsw-ex-overlay ${extraClass}`.trim());
    overlay.hidden = true;
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) closeAll();
    });
    return overlay;
  }

  // --- Palette de commandes ---------------------------------------------------------------------

  const ACTIONS = [
    {
      id: 'chat',
      group: 'Aller à',
      groupEn: 'Go to',
      label: 'Aller à Chat',
      labelEn: 'Go to Chat',
      keywords: ['conversation', 'discuter', 'chat'],
    },
    {
      id: 'work',
      group: 'Aller à',
      groupEn: 'Go to',
      label: 'Aller à Work',
      labelEn: 'Go to Work',
      keywords: ['travail', 'projet', 'fichiers', 'code', 'agents'],
    },
    {
      id: 'colocs',
      group: 'Aller à',
      groupEn: 'Go to',
      label: 'Ouvrir les Colocs',
      labelEn: 'Open Colocs',
      keywords: ['agents', 'bot', 'chief', 'coloc'],
    },
    {
      id: 'plan',
      group: 'Aller à',
      groupEn: 'Go to',
      label: 'Ouvrir Planifier',
      labelEn: 'Open Planifier',
      keywords: ['taches', 'plan', 'schedule', 'automatique'],
    },
    {
      id: 'export',
      group: 'Conversation',
      groupEn: 'Conversation',
      label: 'Exporter la conversation en Markdown',
      labelEn: 'Export conversation as Markdown',
      keywords: ['markdown', 'md', 'telecharger', 'sauver'],
    },
    {
      id: 'winter',
      group: 'Apparence',
      groupEn: 'Appearance',
      label: 'Activer ou couper l’effet hiver',
      labelEn: 'Toggle winter effect',
      keywords: ['neige', 'flocons', 'snow'],
    },
    {
      id: 'eco',
      group: 'Apparence',
      groupEn: 'Appearance',
      label: 'Mode économie : activer ou couper',
      labelEn: 'Economy mode: on or off',
      keywords: ['performance', 'animation', 'ralentissement', 'neige', 'flou'],
    },
    {
      id: 'companion',
      group: 'Apparence',
      groupEn: 'Appearance',
      label: 'Ouvrir le Compagnon',
      labelEn: 'Open Companion',
      keywords: ['personnage', 'bureau', 'pet'],
    },
    {
      id: 'backup',
      group: 'Données',
      groupEn: 'Data',
      label: 'Sauvegarder mes données FS Plus',
      labelEn: 'Back up my FS Plus data',
      keywords: ['export', 'sauvegarde', 'colocs', 'planifier', 'fichier'],
    },
    {
      id: 'restore',
      group: 'Données',
      groupEn: 'Data',
      label: 'Restaurer une sauvegarde…',
      labelEn: 'Restore a backup…',
      keywords: ['import', 'sauvegarde', 'colocs', 'planifier', 'fichier'],
    },
    {
      id: 'help',
      group: 'Aide',
      groupEn: 'Help',
      label: 'Ouvrir l’aide FS Plus',
      labelEn: 'Open FS Plus help',
      keywords: ['guide', 'raccourcis', 'documentation'],
    },
  ];

  function ensurePalette() {
    if (layers.palette) return layers.palette;
    const overlay = makeOverlay('fsw-ex-palette-overlay');
    overlay.id = 'fsw-ex-palette-overlay';
    const dialog = el('div', 'fsw-ex-dialog fsw-ex-palette');
    dialog.id = 'fsw-ex-palette';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', t('Palette de commandes', 'Command palette'));
    dialog.addEventListener('mousedown', (e) => e.stopPropagation());
    const head = el('div', 'fsw-ex-palette-head');
    head.append(icon('search', 'fsw-ex-palette-ico'));
    paletteInput = el('input', 'fsw-ex-palette-input');
    paletteInput.id = 'fsw-ex-palette-input';
    paletteInput.type = 'text';
    paletteInput.autocomplete = 'off';
    paletteInput.spellcheck = false;
    paletteInput.placeholder = t('Que veux-tu faire ?', 'What do you want to do?');
    paletteInput.setAttribute('role', 'combobox');
    paletteInput.setAttribute('aria-expanded', 'true');
    paletteInput.setAttribute('aria-controls', 'fsw-ex-palette-list');
    paletteInput.setAttribute('aria-label', t('Rechercher une commande', 'Search a command'));
    paletteInput.addEventListener('input', () => renderPalette());
    paletteInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        movePalette(1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        movePalette(-1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const action = paletteActions[paletteIndex];
        if (action) runAction(action.id);
      } else if (e.key === 'Tab') {
        e.preventDefault();
      }
    });
    const kbd = el('kbd', 'fsw-ex-kbd', 'Ctrl K');
    const close = el('button', 'fsw-ex-icon-btn');
    close.type = 'button';
    close.setAttribute('aria-label', t('Fermer', 'Close'));
    close.append(icon('close'));
    close.addEventListener('click', closeAll);
    head.append(paletteInput, kbd, close);
    paletteList = el('div', 'fsw-ex-palette-list');
    paletteList.id = 'fsw-ex-palette-list';
    paletteList.setAttribute('role', 'listbox');
    paletteList.setAttribute('aria-label', t('Commandes', 'Commands'));
    const foot = el('div', 'fsw-ex-palette-foot');
    foot.append(
      el('span', '', t('↑↓ se déplacer', '↑↓ move')),
      el('span', '', t('Entrée ouvrir', 'Enter open')),
      el('span', '', t('Échap fermer', 'Esc close')),
    );
    dialog.append(head, paletteList, foot);
    overlay.append(dialog);
    document.body.append(overlay);
    layers.palette = { overlay, dialog };
    return layers.palette;
  }

  function renderPalette() {
    ensurePalette();
    FR = !readLang().startsWith('en');
    const list = C.filterActions(ACTIONS, paletteInput.value || '');
    paletteActions = list;
    paletteIndex = list.length ? C.moveIndex(paletteIndex, list.length, 0) : -1;
    if (paletteIndex < 0 && list.length) paletteIndex = 0;
    paletteList.replaceChildren();
    if (!list.length) {
      paletteList.append(el('div', 'fsw-ex-palette-empty', t('Aucune commande ne correspond.', 'No matching command.')));
      paletteInput.setAttribute('aria-activedescendant', '');
      return;
    }
    list.forEach((action, index) => {
      const item = el('button', 'fsw-ex-palette-item');
      item.type = 'button';
      item.id = `fsw-ex-action-${action.id}`;
      item.dataset.action = action.id;
      item.dataset.active = String(index === paletteIndex);
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(index === paletteIndex));
      const main = el('span', 'fsw-ex-item-main', FR ? action.label : action.labelEn);
      const tag = el('span', 'fsw-ex-item-tag', FR ? action.group : action.groupEn || action.group);
      item.append(main, tag);
      item.addEventListener('mousemove', () => {
        if (paletteIndex === index) return;
        paletteIndex = index;
        paintPalette();
      });
      item.addEventListener('click', () => runAction(action.id));
      paletteList.append(item);
    });
    paintPalette();
  }

  function paintPalette() {
    if (!paletteList) return;
    let activeNode = null;
    for (let i = 0; i < paletteList.children.length; i++) {
      const node = paletteList.children[i];
      if (!node.dataset || !node.dataset.action) continue;
      const on = i === paletteIndex;
      node.dataset.active = String(on);
      node.setAttribute('aria-selected', String(on));
      if (on) activeNode = node;
    }
    const action = paletteActions[paletteIndex];
    if (paletteInput) paletteInput.setAttribute('aria-activedescendant', action ? `fsw-ex-action-${action.id}` : '');
    if (activeNode) {
      try {
        activeNode.scrollIntoView({ block: 'nearest' });
      } catch {
        // Défilement facultatif.
      }
    }
  }

  function movePalette(delta) {
    if (!paletteActions.length) return;
    paletteIndex = C.moveIndex(paletteIndex, paletteActions.length, delta);
    paintPalette();
  }

  function openPalette() {
    FR = !readLang().startsWith('en');
    const layer = ensurePalette();
    paletteInput.placeholder = t('Que veux-tu faire ?', 'What do you want to do?');
    paletteInput.setAttribute('aria-label', t('Rechercher une commande', 'Search a command'));
    layer.dialog.setAttribute('aria-label', t('Palette de commandes', 'Command palette'));
    paletteList.setAttribute('aria-label', t('Commandes', 'Commands'));
    for (const other of Object.values(layers)) {
      if (other && other.overlay) other.overlay.hidden = true;
    }
    layer.overlay.hidden = false;
    paletteInput.value = '';
    paletteIndex = 0;
    renderPalette();
    try {
      paletteInput.focus();
    } catch {
      // Focus facultatif.
    }
  }

  const closePalette = () => {
    if (layers.palette) layers.palette.overlay.hidden = true;
  };

  const togglePalette = () => {
    if (layers.palette && !layers.palette.overlay.hidden) closePalette();
    else openPalette();
  };

  const click = (selector) => {
    try {
      const node = document.querySelector(selector);
      if (!node || node.hidden) return false;
      node.click();
      return true;
    } catch {
      return false;
    }
  };

  /// Navigation depuis la palette : window.fsWorkNav si app.js l'expose, sinon les API des
  /// panneaux et les boutons de la barre du haut.
  function navigate(mode) {
    const nav = window.fsWorkNav;
    if (nav && typeof nav[mode] === 'function') {
      try {
        nav[mode]();
        return;
      } catch {
        // Repli ci-dessous.
      }
    }
    if (mode === 'colocs') {
      if (window.fsWorkColocs?.open) window.fsWorkColocs.open();
      else click('#fsw-mode-colocs');
      return;
    }
    if (mode === 'plan') {
      if (window.fsWorkPlan?.open) window.fsWorkPlan.open();
      else click('#fsw-mode-plan');
      return;
    }
    try {
      window.fsWorkColocs?.close?.({ silent: true });
    } catch {
      // Panneau déjà fermé.
    }
    try {
      window.fsWorkPlan?.close?.({ silent: true });
    } catch {
      // Panneau déjà fermé.
    }
    if (mode === 'work') {
      click('#fsw-mode-work');
      setTimeout(() => {
        if (document.documentElement.getAttribute('data-fsp-work') !== 'work') {
          notify(t('Ouvre Work avec le bouton Work de la barre du haut.', 'Open Work with the Work button in the top bar.'), 'info');
        }
      }, 200);
      return;
    }
    if (mode === 'chat') {
      click('#fsw-mode-chat');
      setTimeout(() => {
        const pressed = document.getElementById('fsw-mode-chat')?.getAttribute('aria-pressed');
        if (pressed === 'false') {
          const link = document.querySelector('[data-sidebar=sidebar] a[href="/new"], [data-sidebar=sidebar] a[href="/"]');
          if (link) link.click();
        }
      }, 200);
    }
  }

  function runAction(id) {
    closeAll();
    switch (id) {
      case 'chat':
      case 'work':
        navigate(id);
        break;
      case 'colocs':
        navigate('colocs');
        break;
      case 'plan':
        navigate('plan');
        break;
      case 'export': {
        const btn = document.querySelector('#fsw-export');
        if (btn && !btn.hidden) btn.click();
        else notify(t('Ouvre une conversation pour l’exporter en Markdown.', 'Open a conversation to export it as Markdown.'), 'info');
        break;
      }
      case 'winter':
        click('#fsw-winter-toggle');
        break;
      case 'companion':
        if (window.fsWorkCompanion?.open) window.fsWorkCompanion.open();
        else if (!click('#fsw-comp-toggle')) notify(t('Le Compagnon n’est pas disponible sur cet appareil.', 'The Companion is not available on this device.'), 'info');
        break;
      case 'eco':
        toggleEco();
        break;
      case 'backup':
        exportBackup();
        break;
      case 'restore':
        pickBackup();
        break;
      case 'help':
        openHelp();
        break;
      default:
        break;
    }
  }

  // --- Centre d'aide ----------------------------------------------------------------------------

  const HELP = [
    {
      id: 'start',
      fr: {
        title: 'Bien démarrer',
        body: [
          'La barre du haut réunit Chat, Work, Colocs et Planifier. Chat est la conversation FranceStudent IA d’origine ; les autres onglets sont ajoutés par FS Plus sans modifier l’application.',
          'La loupe ouvre la palette de commandes (Ctrl+K) : tape le début d’une action puis Entrée pour y aller. F1 ouvre cette aide.',
        ],
      },
      en: {
        title: 'Getting started',
        body: [
          'The top bar gathers Chat, Work, Colocs and Planifier. Chat is the original FranceStudent IA conversation; the other tabs are added by FS Plus without modifying the app.',
          'The magnifier opens the command palette (Ctrl+K): type the start of an action, then press Enter. F1 opens this help.',
        ],
      },
    },
    {
      id: 'colocs',
      fr: {
        title: 'Colocs',
        body: [
          'Les Colocs sont des agents IA avec un prénom, un rôle, une mémoire, un modèle et leurs propres conversations. Colocs, le Chief of Staff, connaît toute l’équipe.',
          'Déléguer confie une question à un autre Coloc ; les conversations de groupe interrogent plusieurs Colocs à la fois. Joins des fichiers, épingle ou archive une conversation, recherche un ancien message ou exporte-le en Markdown.',
          'Avant de modifier un fichier ou lancer une commande, le Coloc demande ton accord. Le bouton Mémoires réunit et nettoie la mémoire de tous les Colocs.',
        ],
      },
      en: {
        title: 'Colocs',
        body: [
          'Colocs are AI agents with a name, role, memory, model and their own conversations. Colocs, the Chief of Staff, knows the whole team.',
          'Delegate hands a question to another Coloc; group conversations ask several Colocs at once. Attach files, pin or archive a conversation, search an old message or export it as Markdown.',
          'Before editing a file or running a command, the Coloc asks for your approval. The Memories button gathers and cleans every Coloc’s memory.',
        ],
      },
    },
    {
      id: 'plan',
      fr: {
        title: 'Planifier',
        body: [
          'Planifier exécute des tâches à une heure choisie : une fois, chaque jour, plusieurs jours de la semaine ou chaque mois, avec le modèle d’IA de ton choix.',
          'Une tâche en cours peut être arrêtée, dupliquée ou relancée ; l’historique garde les 8 dernières réponses et s’exporte en Markdown. L’application doit être ouverte à l’heure prévue : une tâche manquée démarre au prochain lancement.',
        ],
      },
      en: {
        title: 'Planifier',
        body: [
          'Planifier runs tasks at a chosen time: once, daily, on several weekdays or monthly, with the AI model of your choice.',
          'A running task can be stopped, duplicated or run again; the history keeps the last 8 answers and can be exported as Markdown. The app must be open at the scheduled time: a missed task starts at the next launch.',
        ],
      },
    },
    {
      id: 'pc',
      fr: {
        title: 'Contrôle du PC',
        body: [
          'Dans Paramètres > Contrôle du PC, allume l’interrupteur puis demande à l’IA d’agir sur ton ordinateur : cliquer, taper, coller, glisser, faire défiler, lire l’écran ou lister les écrans.',
          'Échap deux fois de suite arrête tout, même entre deux actions. Les terminaux, l’éditeur du registre et les champs de mot de passe sont refusés.',
        ],
      },
      en: {
        title: 'PC control',
        body: [
          'In Settings > PC control, turn the switch on, then ask the AI to act on your computer: click, type, paste, drag, scroll, read the screen or list screens.',
          'Press Escape twice to stop everything, even between two actions. Terminals, the registry editor and password fields are refused.',
        ],
      },
    },
    {
      id: 'mcp',
      fr: {
        title: 'MCP et apps',
        body: [
          'FS Plus branche les serveurs MCP locaux (Blender, Roblox Studio...) et les apps connectées (GitHub, Notion, Canva, Figma, Stripe...) dans les outils de l’IA.',
          'Dans Paramètres > MCP, ajoute un serveur local, connecte une app en un clic, consulte le journal des appels ou teste un serveur.',
          'Pour Roblox Studio, la carte **Roblox Studio** de **Serveurs locaux** a un bouton **Connecter** : FS Plus l’enregistre, affiche l’état en direct (connecté, aucun projet ouvert, en attente) et les étapes à faire dans Studio.',
        ],
      },
      en: {
        title: 'MCP and apps',
        body: [
          'FS Plus plugs local MCP servers (Blender, Roblox Studio...) and connected apps (GitHub, Notion, Canva, Figma, Stripe...) into the AI tools.',
          'In Settings > MCP, add a local server, connect an app in one click, check the call log or test a server.',
          'For Roblox Studio, the **Roblox Studio** card in **Local servers** has a **Connect** button: FS Plus registers it, shows the live status (connected, no place open, waiting) and the steps to do in Studio.',
        ],
      },
    },
    {
      id: 'work',
      fr: {
        title: 'Mode Work',
        body: [
          'Work ouvre un espace de travail : agents (Plan, Build, Équipe, Codeur, Reviewer, Testeur), Activity, Changes, Files, Actions, Terminal, Sessions et Browse.',
          'Le panneau Changes sait créer un commit, pousser la branche et ouvrir la page de comparaison GitHub. Les actions de l’IA peuvent être annulées une par une.',
        ],
      },
      en: {
        title: 'Work mode',
        body: [
          'Work opens a workspace: agents (Plan, Build, Team, Coder, Reviewer, Tester), Activity, Changes, Files, Actions, Terminal, Sessions and Browse.',
          'The Changes panel can create a commit, push the branch and open the GitHub comparison page. AI actions can be undone one by one.',
        ],
      },
    },
    {
      id: 'companion',
      fr: {
        title: 'Compagnon',
        body: [
          'Le Compagnon est un personnage de bureau (Windows) qui suit l’activité de l’IA : il réfléchit, travaille, rebondit quand c’est prêt et réagit aux tâches Planifier et aux réponses des Colocs.',
          'Le bouton patte règle le personnage, sa taille et les bulles. Sur Mac, le Compagnon n’est pas encore disponible.',
        ],
      },
      en: {
        title: 'Companion',
        body: [
          'The Companion is a desktop character (Windows) that follows AI activity: it thinks, works, bounces when ready and reacts to Planifier tasks and Colocs replies.',
          'The paw button sets the character, its size and bubbles. On Mac, the Companion is not available yet.',
        ],
      },
    },
    {
      id: 'backup',
      fr: {
        title: 'Sauvegarde et restauration',
        body: [
          'Palette Ctrl+K > Sauvegarder mes données FS Plus crée un fichier JSON avec tes Colocs, tes tâches Planifier, le Compagnon, la photo de profil et les réglages de l’interface.',
          'Restaurer une sauvegarde remplace les données FS Plus par celles du fichier, puis recharge l’application. Les réglages natifs de Liquid Glass et les autorisations MCP ne sont pas inclus.',
        ],
      },
      en: {
        title: 'Backup and restore',
        body: [
          'Ctrl+K palette > Back up my FS Plus data creates a JSON file with your Colocs, Planifier tasks, Companion, profile photo and interface settings.',
          'Restore a backup replaces FS Plus data with the file content, then reloads the app. Native Liquid Glass settings and MCP authorizations are not included.',
        ],
      },
    },
  ];

  const SHORTCUTS = [
    { keys: ['Ctrl', 'K'], fr: 'Palette de commandes', en: 'Command palette' },
    { keys: ['F1'], fr: 'Aide FS Plus', en: 'FS Plus help' },
    { keys: ['Alt', 'W'], fr: 'Passer de Chat à Work', en: 'Switch between Chat and Work' },
    { keys: ['Ctrl', 'Alt', 'F'], fr: 'Montrer ou cacher l’application (réglage)', en: 'Show or hide the app (setting)' },
    { keys: ['Échap', 'Échap'], fr: 'Arrêter le contrôle du PC', en: 'Stop PC control' },
    { keys: ['Entrée'], fr: 'Envoyer le message', en: 'Send the message' },
  ];

  function ensureHelp() {
    if (layers.help) return layers.help;
    const overlay = makeOverlay('');
    overlay.id = 'fsw-ex-help-overlay';
    const dialog = el('div', 'fsw-ex-dialog fsw-ex-help');
    dialog.id = 'fsw-ex-help';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'fsw-ex-help-title');
    dialog.addEventListener('mousedown', (e) => e.stopPropagation());
    const head = el('div', 'fsw-ex-help-head');
    const wrap = el('div', 'fsw-ex-help-title-wrap');
    wrap.append(icon('info', 'fsw-ex-help-ico'));
    const title = el('h2', 'fsw-ex-help-title', t('Aide FS Plus', 'FS Plus help'));
    title.id = 'fsw-ex-help-title';
    wrap.append(title, el('span', 'fsw-ex-badge', 'FS PLUS'));
    const close = el('button', 'fsw-ex-icon-btn');
    close.type = 'button';
    close.setAttribute('aria-label', t('Fermer', 'Close'));
    close.append(icon('close'));
    close.addEventListener('click', closeAll);
    head.append(wrap, close);
    const body = el('div', 'fsw-ex-help-body');
    body.id = 'fsw-ex-help-body';
    dialog.append(head, body);
    overlay.append(dialog);
    document.body.append(overlay);
    layers.help = { overlay, dialog, title, body };
    return layers.help;
  }

  function renderHelp() {
    const layer = ensureHelp();
    FR = !readLang().startsWith('en');
    layer.title.textContent = t('Aide FS Plus', 'FS Plus help');
    layer.body.replaceChildren();
    for (const topic of HELP) {
      const section = el('section', 'fsw-ex-help-section');
      section.dataset.topic = topic.id;
      section.append(el('h3', '', FR ? topic.fr.title : topic.en.title));
      for (const line of FR ? topic.fr.body : topic.en.body) section.append(el('p', '', line));
      layer.body.append(section);
    }
    const shortcuts = el('section', 'fsw-ex-help-section');
    shortcuts.dataset.topic = 'shortcuts';
    shortcuts.append(el('h3', '', t('Raccourcis clavier', 'Keyboard shortcuts')));
    for (const item of SHORTCUTS) {
      const row = el('p', '', `${item.keys.join(' + ')} — ${FR ? item.fr : item.en}`);
      shortcuts.append(row);
    }
    layer.body.append(shortcuts);
    const tip = el('div', 'fsw-ex-help-tip');
    tip.append(
      icon('info'),
      el('span', '', t('Astuce : Ctrl+K ouvre la palette de commandes depuis n’importe quel onglet.', 'Tip: Ctrl+K opens the command palette from any tab.')),
    );
    layer.body.append(tip);
  }

  function openHelp() {
    FR = !readLang().startsWith('en');
    const layer = ensureHelp();
    for (const other of Object.values(layers)) {
      if (other && other.overlay) other.overlay.hidden = true;
    }
    renderHelp();
    layer.overlay.hidden = false;
    try {
      layer.body.scrollTop = 0;
      layer.dialog.focus?.();
    } catch {
      // Focus facultatif.
    }
  }

  const closeHelp = () => {
    if (layers.help) layers.help.overlay.hidden = true;
  };

  const toggleHelp = () => {
    if (layers.help && !layers.help.overlay.hidden) closeHelp();
    else openHelp();
  };

  // --- Confirmation de restauration -------------------------------------------------------------

  function answerConfirm(value) {
    if (layers.confirm) layers.confirm.overlay.hidden = true;
    const resolve = confirmResolve;
    confirmResolve = null;
    if (resolve) resolve(Boolean(value));
  }

  function confirmRestore(parsed) {
    let layer = layers.confirm;
    if (!layer) {
      const overlay = makeOverlay('fsw-ex-confirm-overlay');
      overlay.id = 'fsw-ex-confirm-overlay';
      const dialog = el('div', 'fsw-ex-dialog');
      dialog.setAttribute('role', 'alertdialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'fsw-ex-confirm-title');
      dialog.addEventListener('mousedown', (e) => e.stopPropagation());
      const title = el('h2', 'fsw-ex-confirm-title', t('Restaurer une sauvegarde', 'Restore a backup'));
      title.id = 'fsw-ex-confirm-title';
      confirmText = el('p', 'fsw-ex-confirm-text', '');
      confirmActions = el('div', 'fsw-ex-confirm-actions');
      dialog.append(title, confirmText, confirmActions);
      overlay.append(dialog);
      document.body.append(overlay);
      layer = { overlay, dialog, title };
      layers.confirm = layer;
    }
    FR = !readLang().startsWith('en');
    layer.title.textContent = t('Restaurer une sauvegarde', 'Restore a backup');
    const summary = C.backupSummary(parsed);
    confirmText.textContent = t(
      `La sauvegarde contient ${summary.total} donnée${summary.total > 1 ? 's' : ''} (Colocs : ${summary.colocs}, Planifier : ${summary.plan}, autres : ${summary.work}). Elle remplace tes données FS Plus actuelles ; les clés des autres applications ne changent pas. L’application se recharge ensuite.`,
      `The backup contains ${summary.total} item${summary.total > 1 ? 's' : ''} (Colocs: ${summary.colocs}, Planifier: ${summary.plan}, other: ${summary.work}). It replaces your current FS Plus data; other apps' keys stay untouched. The app then reloads.`,
    );
    confirmActions.replaceChildren();
    const cancel = el('button', 'fsw-ex-btn', t('Annuler', 'Cancel'));
    cancel.type = 'button';
    cancel.addEventListener('click', () => answerConfirm(false));
    const replace = el('button', 'fsw-ex-btn fsw-ex-btn-danger', t('Remplacer mes données', 'Replace my data'));
    replace.type = 'button';
    replace.addEventListener('click', () => answerConfirm(true));
    confirmActions.append(cancel, replace);
    for (const other of Object.values(layers)) {
      if (other && other.overlay) other.overlay.hidden = true;
    }
    layer.overlay.hidden = false;
    return new Promise((resolve) => {
      confirmResolve = resolve;
    });
  }

  function closeAll() {
    if (confirmResolve) answerConfirm(false);
    for (const layer of Object.values(layers)) {
      if (layer && layer.overlay) layer.overlay.hidden = true;
    }
  }

  // --- Barre du haut ----------------------------------------------------------------------------

  function topButton(id, iconName, title, action) {
    const btn = el('button', 'fsw-icon');
    btn.type = 'button';
    btn.id = id;
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.append(icon(iconName));
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      action();
    });
    return btn;
  }

  function ensureTopbarButtons() {
    const topbar = document.getElementById('fsw-topbar');
    if (!topbar || document.getElementById('fsw-ex-palette-btn')) return;
    FR = !readLang().startsWith('en');
    const paletteBtn = topButton(
      'fsw-ex-palette-btn',
      'search',
      t('Commandes (Ctrl+K)', 'Commands (Ctrl+K)'),
      openPalette,
    );
    const helpBtn = topButton(
      'fsw-ex-help-btn',
      'info',
      t('Aide FS Plus (F1)', 'FS Plus help (F1)'),
      openHelp,
    );
    const winter = document.getElementById('fsw-winter-toggle');
    if (winter && winter.parentNode === topbar) {
      topbar.insertBefore(paletteBtn, winter);
      topbar.insertBefore(helpBtn, winter);
    } else {
      topbar.append(paletteBtn, helpBtn);
    }
  }

  // --- Raccourcis clavier globaux ---------------------------------------------------------------

  window.addEventListener(
    'keydown',
    (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = String(e.key || '').toLowerCase();
      if (mod && !e.altKey && !e.shiftKey && key === 'k') {
        e.preventDefault();
        e.stopPropagation();
        togglePalette();
        return;
      }
      if (e.key === 'F1') {
        e.preventDefault();
        e.stopPropagation();
        toggleHelp();
        return;
      }
      if (e.key === 'Escape' && anyOpen()) {
        e.preventDefault();
        e.stopPropagation();
        closeAll();
      }
    },
    true,
  );

  // --- Compagnon : réactions aux tâches Planifier et aux réponses des Colocs -------------------

  for (const name of ['fsw-plan:run', 'fsw-colocs:reply']) {
    window.addEventListener(name, (e) => {
      try {
        const mood = C.companionMood(name, e?.detail);
        if (!mood) return;
        window.dispatchEvent(new CustomEvent('pets-v2:activity', { detail: mood }));
      } catch {
        // Réaction facultative.
      }
    });
  }

  // --- Démarrage --------------------------------------------------------------------------------

  function init() {
    FR = !readLang().startsWith('en');
    applyEco(isEco());
    ensureTopbarButtons();
    try {
      const observer = new MutationObserver(() => ensureTopbarButtons());
      observer.observe(document.documentElement, { childList: true, subtree: true });
    } catch {
      // Observation facultative.
    }
    setTimeout(ensureTopbarButtons, 1200);
    setTimeout(ensureTopbarButtons, 4000);
  }

  window.fsWorkExtras = {
    openPalette,
    closePalette,
    togglePalette,
    openHelp,
    closeHelp,
    toggleHelp,
    closeAll,
    exportBackup,
    pickBackup,
    toggleEco,
    setEco,
    isEco,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
