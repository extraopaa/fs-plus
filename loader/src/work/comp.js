// Compagnon de bureau FS Plus (Windows) : réglages, suivi de l'activité de l'IA et lien avec le
// composant natif. Un personnage choisi parmi ceux de l'application vit sur le bureau, au-dessus
// des autres fenêtres, et suit la conversation (réfléchit, travaille, terminé, erreur).
// Inspiré du projet « Compagnon France Student IA (non officiel) » de leo51500 :
// https://github.com/leo51500/Compagnon-France-Student-IA-Non-Officiel
(() => {
  if (window.fsWorkCompanion) return;

  // Les 60 personnages de l'application, dans l'ordre de l'application.
  const PET_IDS = ["bear", "bunny", "cat", "deer", "dino", "fox", "frog", "hamster", "hedgehog", "koala", "otter", "owl", "panda", "penguin", "pug", "raccoon", "redpanda", "sheep", "sloth", "tiger", "afro", "astronaut", "bald", "ballerina", "beard", "builder", "cap", "chef", "glasses", "grandpa", "granny", "hijabi", "kamran", "nurse", "pirate", "scientist", "sikh", "skater", "wizard", "clockwork", "crt", "cube", "drone", "gearbot", "knight", "lantern", "postbot", "radio", "rocket", "scout", "toaster", "tv", "apupepe", "claude-pixel", "codix", "dario", "goblin-lp", "luoxiaohei2d", "mini-elon", "mini-sama"];
  const PET_NAMES = {
    fr: {"bear": "Ours", "bunny": "Lapin", "cat": "Chat", "deer": "Cerf", "dino": "Dinosaure", "fox": "Renard", "frog": "Grenouille", "hamster": "Hamster", "hedgehog": "Hérisson", "koala": "Koala", "otter": "Loutre", "owl": "Hibou", "panda": "Panda", "penguin": "Pingouin", "pug": "Carlin", "raccoon": "Raton laveur", "redpanda": "Panda roux", "sheep": "Mouton", "sloth": "Paresseux", "tiger": "Tigre", "afro": "Afro", "astronaut": "Astronaute", "bald": "Chauve", "ballerina": "Ballerine", "beard": "Barbu", "builder": "Bâtisseur", "cap": "Casquette", "chef": "Chef", "glasses": "Lunettes", "grandpa": "Grand-père", "granny": "Grand-mère", "hijabi": "Hijabi", "kamran": "Kamran", "nurse": "Infirmière", "pirate": "Pirate", "scientist": "Scientifique", "sikh": "Sikh", "skater": "Skateur", "wizard": "Sorcier", "clockwork": "Automate", "crt": "Écran CRT", "cube": "Cube", "drone": "Drone", "gearbot": "Robot à engrenages", "knight": "Chevalier", "lantern": "Lanterne", "postbot": "Robot facteur", "radio": "Radio", "rocket": "Fusée", "scout": "Éclaireur", "toaster": "Grille-pain", "tv": "Télévision", "apupepe": "Apupepe", "claude-pixel": "Claude Pixel", "codix": "Codix", "dario": "Dario", "goblin-lp": "Goblin LP", "luoxiaohei2d": "Luo Xiaohei", "mini-elon": "Mini Elon", "mini-sama": "Mini Sama"},
    en: {"bear": "Bear", "bunny": "Bunny", "cat": "Cat", "deer": "Deer", "dino": "Dino", "fox": "Fox", "frog": "Frog", "hamster": "Hamster", "hedgehog": "Hedgehog", "koala": "Koala", "otter": "Otter", "owl": "Owl", "panda": "Panda", "penguin": "Penguin", "pug": "Pug", "raccoon": "Raccoon", "redpanda": "Redpanda", "sheep": "Sheep", "sloth": "Sloth", "tiger": "Tiger", "afro": "Afro", "astronaut": "Astronaut", "bald": "Bald", "ballerina": "Ballerina", "beard": "Beard", "builder": "Builder", "cap": "Cap", "chef": "Chef", "glasses": "Glasses", "grandpa": "Grandpa", "granny": "Granny", "hijabi": "Hijabi", "kamran": "Kamran", "nurse": "Nurse", "pirate": "Pirate", "scientist": "Scientist", "sikh": "Sikh", "skater": "Skater", "wizard": "Wizard", "clockwork": "Clockwork", "crt": "Crt", "cube": "Cube", "drone": "Drone", "gearbot": "Gearbot", "knight": "Knight", "lantern": "Lantern", "postbot": "Postbot", "radio": "Radio", "rocket": "Rocket", "scout": "Scout", "toaster": "Toaster", "tv": "Tv", "apupepe": "Apupepe", "claude-pixel": "Claude Pixel", "codix": "Codix", "dario": "Dario", "goblin-lp": "Goblin LP", "luoxiaohei2d": "Luo Xiaohei", "mini-elon": "Mini Elon", "mini-sama": "Mini Sama"},
  };
  const PROJECT_URL = 'https://github.com/leo51500/Compagnon-France-Student-IA-Non-Officiel';
  const PEOPLE_SPECIAL = ['codix', 'dario', 'goblin-lp', 'mini-elon', 'mini-sama'];
  const ANIMALS_SPECIAL = ['apupepe', 'luoxiaohei2d'];
  const DEFAULTS = { on: false, pet: 'bear', size: 120, bubbles: true };
  const SIZE_MIN = 64;
  const SIZE_MAX = 280;
  const SIZE_STEP = 8;
  const REPLY_TIMEOUT = 15000;
  const STATE_FALLBACK = 10 * 60 * 1000;
  const DONE_RESET = 4000;
  const ERROR_RESET = 5500;

  const known = (id) => typeof id === 'string' && PET_IDS.includes(id);
  const clampSize = (n) => {
    const v = Math.round(Number(n));
    if (!Number.isFinite(v)) return DEFAULTS.size;
    return Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(v / SIZE_STEP) * SIZE_STEP));
  };
  const categoryOf = (id) => {
    if (ANIMALS_SPECIAL.includes(id)) return 'animals';
    if (PEOPLE_SPECIAL.includes(id)) return 'people';
    const i = PET_IDS.indexOf(id);
    return i < 20 ? 'animals' : i < 39 ? 'people' : 'robots';
  };

  let env = null;
  let fr = true;
  let started = false;
  let comp = { ...DEFAULTS };
  let serial = 0;
  let sent = false; // le compagnon a été demandé au composant natif
  let generation = 0;
  let resetTimer = 0;
  let fallbackTimer = 0;
  let applyTimer = 0;
  const pending = new Map();
  const sheets = new Map(); // pet -> promesse de chargement (évite les doublons)
  let dialog = null;
  let ensureTimer = 0;
  let navRun = 0;
  const avail = { list: [], loading: false, error: '', fallback: false, loaded: false };

  const t = (a, b) => (fr ? a : b);
  const bridge = () => Boolean(env && !env.isMac && env.hasBridge && window.chrome?.webview?.postMessage);
  const nameOf = (id) => (fr ? PET_NAMES.fr[id] : PET_NAMES.en[id]) || id;

  // --- Réglages enregistrés ---------------------------------------------------------------------

  function readComp() {
    let raw = {};
    try {
      raw = env.store.get('comp', {}) || {};
    } catch {
      raw = {};
    }
    return {
      on: raw.on === true,
      pet: known(raw.pet) ? raw.pet : DEFAULTS.pet,
      size: clampSize(raw.size ?? DEFAULTS.size),
      bubbles: raw.bubbles !== false,
    };
  }

  function saveComp() {
    try {
      env.store.set('comp', { on: comp.on, pet: comp.pet, size: comp.size, bubbles: comp.bubbles });
    } catch {
      // Rien à faire : le compagnon marche sans garder.
    }
  }

  // --- Canal natif (fsplus:companion) -----------------------------------------------------------

  function post(op, data = {}, reply = false) {
    return new Promise((resolve, reject) => {
      if (!bridge()) {
        reject(new Error(t('Pont FS Plus indisponible.', 'FS Plus bridge unavailable.')));
        return;
      }
      const id = reply ? ++serial : 0;
      let timer = 0;
      if (reply) {
        timer = setTimeout(() => {
          if (pending.delete(id)) {
            reject(new Error(t("Le compagnon n'a pas répondu.", 'The companion did not answer.')));
          }
        }, REPLY_TIMEOUT);
        pending.set(id, { resolve, reject, timer });
      }
      try {
        const payload = reply ? { ...data, op, id } : { ...data, op };
        window.chrome.webview.postMessage('fsplus:companion:' + JSON.stringify(payload));
      } catch (e) {
        if (reply) {
          clearTimeout(timer);
          pending.delete(id);
          reject(e instanceof Error ? e : new Error(String(e)));
          return;
        }
      }
      if (!reply) resolve();
    });
  }

  function onMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.id !== undefined && msg.id !== null) {
      const request = pending.get(msg.id);
      if (!request) return;
      clearTimeout(request.timer);
      pending.delete(msg.id);
      if (msg.ok) request.resolve(msg.value);
      else request.reject(new Error(msg.error || t('Erreur FS Plus.', 'FS Plus error.')));
      return;
    }
    if (msg.event === 'need' && typeof msg.pet === 'string') {
      requestSheets(msg.pet);
    } else if (msg.event === 'hidden') {
      comp.on = false;
      sent = false;
      saveComp();
      syncUi();
    } else if (msg.event === 'openSettings') {
      open();
    } else if (msg.event === 'error' && msg.message) {
      if (env) env.report(new Error('Compagnon : ' + msg.message));
    }
  }

  function toBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunk = 0x4000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  // Les dessins du personnage (directions et réactions) sont dans l'application : on les lit ici
  // et on les envoie au composant natif, qui les garde pour la fenêtre du compagnon.
  function requestSheets(pet) {
    if (!known(pet) || !bridge()) return;
    const current = sheets.get(pet);
    if (current) return current;
    const job = Promise.all(
      ['directions', 'reactions'].map(async (kind) => {
        try {
          const res = await fetch(`/pets-v2/${pet}-${kind}.webp`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = toBase64(await res.arrayBuffer());
          await post('sheet', { pet, kind, data }, false);
        } catch (e) {
          throw e instanceof Error ? e : new Error(String(e));
        }
      }),
    ).catch((e) => {
      sheets.delete(pet);
      if (env) env.report(new Error(`Compagnon : dessins de ${pet} : ${e?.message || e}`));
    });
    sheets.set(pet, job);
    return job;
  }

  // --- Afficher, configurer, cacher -------------------------------------------------------------

  function lang() {
    return fr ? 'fr' : 'en';
  }

  function configPayload() {
    return { pet: comp.pet, size: comp.size, bubbles: comp.bubbles, lang: lang() };
  }

  function ensureShown() {
    if (!bridge() || !comp.on || sent) return Promise.resolve();
    sent = true;
    return post('show', configPayload(), true).catch((e) => {
      sent = false;
      if (env) {
        env.report(e);
        env.toast(t(`Compagnon indisponible : ${e?.message || 'erreur inconnue'}.`, `Companion unavailable: ${e?.message || 'unknown error'}.`), 'error');
      }
      syncUi();
    });
  }

  function applySettings() {
    saveComp();
    syncUi();
    if (!bridge()) return;
    if (!comp.on) {
      if (sent) {
        sent = false;
        post('hide', {}, true).catch((e) => env.report(e));
      }
      return;
    }
    if (!sent) {
      ensureShown();
      return;
    }
    post('config', configPayload(), true).catch((e) => env.report(e));
  }

  function scheduleApply() {
    clearTimeout(applyTimer);
    applyTimer = setTimeout(() => {
      applyTimer = 0;
      applySettings();
    }, 80);
  }

  // --- Suivi de l'activité de l'application -----------------------------------------------------

  function clearActivityTimers() {
    clearTimeout(resetTimer);
    clearTimeout(fallbackTimer);
    resetTimer = 0;
    fallbackTimer = 0;
  }

  function sendState(state, bubble, tone) {
    if (!bridge() || !comp.on || !sent) return;
    post('state', { state, bubble: bubble || '', tone: tone || 'info' }, false);
  }

  function sendIdle() {
    clearActivityTimers();
    sendState('idle', '', 'info');
  }

  // L'application émet « pets-v2:activity » pour son propre personnage : mêmes moments ici.
  function activity(detail) {
    if (!bridge() || !comp.on || !sent) return;
    const kind = String(detail || '');
    if (kind === 'sent') {
      clearActivityTimers();
      const g = ++generation;
      sendState('reflexion', t('Réfléchit…', 'Thinking…'), 'busy');
      fallbackTimer = setTimeout(() => {
        if (g === generation) sendIdle();
      }, STATE_FALLBACK);
    } else if (kind === 'thinking') {
      sendState('travail', t('Au travail…', 'Working…'), 'busy');
      if (!fallbackTimer) {
        const g = generation;
        fallbackTimer = setTimeout(() => {
          if (g === generation) sendIdle();
        }, STATE_FALLBACK);
      }
    } else if (kind === 'done') {
      clearActivityTimers();
      const g = ++generation;
      sendState('termine', t('Prêt', 'Ready'), 'ok');
      resetTimer = setTimeout(() => {
        if (g === generation) sendIdle();
      }, DONE_RESET);
    } else if (kind === 'error') {
      clearActivityTimers();
      const g = ++generation;
      sendState('erreur', t('Bloqué : une erreur est survenue.', 'Stuck: an error occurred.'), 'error');
      resetTimer = setTimeout(() => {
        if (g === generation) sendIdle();
      }, ERROR_RESET);
    } else if (kind === 'attachment') {
      post('pulse', { frame: 1 }, false);
    } else if (kind === 'action') {
      post('pulse', { frame: 4 }, false);
    }
  }

  // --- Unification avec le compagnon intégré FranceStudent (pets-v2) ----------------------------

  const PET_URL_RE = /\/pets-v2\/([a-z0-9-]+)-(?:directions|reactions|preview)\.webp/i;

  function detectAppPet() {
    // 1. Bouton radio officiel dans Paramètres > Personnalisation > Compagnon.
    const checked = document.querySelector('input[name="pet-v2"]:checked');
    if (checked && known(checked.value)) return checked.value;
    // 2. Personnage déjà affiché dans la page (sprite /pets-v2/<id>-...).
    for (const el of document.querySelectorAll('img[src*="/pets-v2/"], [style*="/pets-v2/"]')) {
      if (el.closest('[role="dialog"]')) continue;
      const src = el.tagName === 'IMG' ? (el.getAttribute('src') || '') : (el.style?.backgroundImage || '');
      const m = PET_URL_RE.exec(src);
      if (m && known(m[1])) return m[1];
    }
    return '';
  }

  function syncInAppPet() {
    const desktopOn = Boolean(comp.on && !(env && env.isMac));
    document.documentElement.dataset.fspDesktopComp = desktopOn ? '1' : '0';
    if (!desktopOn) {
      for (const tagged of document.querySelectorAll('[data-fsp-inapp-pet="1"]')) {
        tagged.removeAttribute('data-fsp-inapp-pet');
      }
    } else {
      // Repère le conteneur flottant du pet intégré (hors modales et hors conteneurs globaux) pour éviter tout doublon.
      for (const el of document.querySelectorAll('img[src*="/pets-v2/"], [style*="/pets-v2/"]')) {
        if (el.closest('[role="dialog"], #fsw-comp-settings')) continue;
        let host = el;
        let cur = el;
        while (cur && cur !== document.body && cur !== document.documentElement) {
          if (cur.tagName === 'MAIN' || cur.id === 'fsw-topbar' || cur.id === 'fsw-dock') break;
          const rect = cur.getBoundingClientRect();
          if (rect.width > 320 || rect.height > 320) break;
          const pos = getComputedStyle(cur).position;
          if (pos === 'fixed' || pos === 'absolute') host = cur;
          cur = cur.parentElement;
        }
        if (host && host !== document.body) host.setAttribute('data-fsp-inapp-pet', '1');
      }
    }
    const appPet = detectAppPet();
    if (appPet && appPet !== comp.pet) {
      comp.pet = appPet;
      saveComp();
      if (comp.on && sent && bridge()) {
        post('config', configPayload(), true).catch((e) => env && env.report(e));
      }
    }
  }

  // --- Bouton de la barre du haut ---------------------------------------------------------------

  function syncUi() {
    const btn = document.getElementById('fsw-comp-toggle');
    if (btn) {
      btn.dataset.on = String(Boolean(comp.on && !(env && env.isMac)));
      btn.setAttribute('aria-pressed', String(Boolean(comp.on && !(env && env.isMac))));
    }
    syncInAppPet();
    renderState();
  }

  // --- Chargement des personnages ---------------------------------------------------------------

  async function loadPets() {
    if (avail.loading) return;
    avail.loading = true;
    avail.error = '';
    renderPets();
    let list = null;
    let failed = false;
    try {
      if (!env || typeof env.token !== 'function') throw new Error(t('Jeton indisponible.', 'Token unavailable.'));
      const token = await env.token();
      if (!token) throw new Error(t('Session FranceStudent absente.', 'FranceStudent session missing.'));
      const res = await fetch(`${env.apiBase}/user/pets`, { headers: { authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error(t('Réponse inconnue.', 'Unknown response.'));
      list = data.filter((id) => known(id));
    } catch (e) {
      failed = true;
      if (env) env.report(new Error(`Compagnon : liste des personnages : ${e?.message || e}`));
    }
    avail.loading = false;
    avail.loaded = true;
    avail.fallback = failed || !list;
    avail.list = list && list.length ? list : PET_IDS.slice();
    avail.error = '';
    renderPets();
  }

  // --- Essai et remise des réglages par défaut --------------------------------------------------

  // Affiche une bulle et une réaction d'exemple avec le canal natif existant (state + termine).
  function testCompanion() {
    if (!bridge() || !comp.on) return;
    const play = () => {
      if (!sent) return;
      clearActivityTimers();
      const g = ++generation;
      sendState('termine', t('Coucou ! Je suis prêt à t’aider.', "Hi! I'm ready to help."), 'ok');
      resetTimer = setTimeout(() => {
        if (g === generation) sendIdle();
      }, DONE_RESET);
    };
    if (sent) play();
    else ensureShown().then(play);
  }

  // Remet le personnage, la taille, les bulles et l'affichage par défaut, puis met à jour la section.
  function resetSettings() {
    comp = { ...DEFAULTS };
    applySettings();
    if (dialog) {
      dialog.query = '';
      dialog.cat = 'all';
      if (dialog.search) dialog.search.value = '';
      if (typeof dialog.renderChips === 'function') dialog.renderChips();
      renderPets();
      renderState();
    }
    if (env) env.toast(t('Réglages du compagnon réinitialisés.', 'Companion settings reset.'), 'ok');
  }

  // --- Section dans Paramètres > Personnalisation > Compagnon -----------------------------------

  function buildSection() {
    const U = env.U;
    const box = U.el('section', 'fsw-comp-settings');
    box.id = 'fsw-comp-settings';
    box.setAttribute('aria-labelledby', 'fsw-comp-title');

    // En-tête
    const head = U.el('div', 'fsw-comp-head');
    const titleWrap = U.el('div', 'fsw-comp-title-wrap');
    const heading = U.el('h2', 'fsw-comp-heading', t('Compagnon de bureau', 'Desktop companion'));
    heading.id = 'fsw-comp-title';
    const badge = U.el('span', 'fsw-comp-badge', 'FS PLUS');
    titleWrap.append(heading, badge);
    head.append(titleWrap);

    const lead = U.el(
      'p',
      'fsw-comp-lead',
      t(
        "Un personnage de l'application qui vit sur ton bureau, toujours au-dessus des fenêtres : il réfléchit pendant une réponse, travaille, fête la fin et montre les erreurs. Inspiré du Compagnon de leo51500.",
        "A character from the app that lives on your desktop, always above other windows: it thinks during a reply, works, celebrates the end and shows errors. Inspired by leo51500's Compagnon.",
      ),
    );

    // Interrupteur général
    const switchRow = U.el('div', 'fsw-comp-switch-row');
    const switchText = U.el('div', 'fsw-comp-switch-text');
    switchText.append(
      U.el('b', '', t('Afficher le compagnon sur le bureau', 'Show the companion on the desktop')),
      U.el(
        'small',
        '',
        t(
          'Clic : il réagit. Clic droit : son menu. Glisse-le où tu veux.',
          'Click: it reacts. Right-click: its menu. Drag it wherever you like.',
        ),
      ),
    );
    const sw = U.button('', 'fsw-comp-switch', () => toggleOn(), {
      label: t('Afficher le compagnon sur le bureau', 'Show the companion on the desktop'),
    });
    sw.id = 'fsw-comp-switch';
    sw.setAttribute('role', 'switch');
    sw.append(U.el('span', 'fsw-comp-knob'));
    switchRow.append(switchText, sw);

    // Personnages
    const petsSection = U.el('section', 'fsw-comp-section');
    const petsHead = U.el('div', 'fsw-comp-section-head');
    petsHead.append(U.el('h3', 'fsw-comp-subtitle', t('Personnage', 'Character')));
    const petCount = U.el('span', 'fsw-comp-count', '');
    petsHead.append(petCount);

    const searchWrap = U.el('div', 'fsw-comp-search-wrap');
    searchWrap.append(U.icon('search', 'fsw-comp-search-icon'));
    const search = U.el('input', 'fsw-comp-search');
    search.id = 'fsw-comp-search';
    search.type = 'search';
    search.autocomplete = 'off';
    search.spellcheck = false;
    search.placeholder = t('Rechercher un personnage…', 'Search characters…');
    search.setAttribute('aria-label', t('Rechercher un personnage', 'Search characters'));
    search.addEventListener('input', () => {
      if (!dialog) return;
      dialog.query = search.value;
      renderPets();
    });
    searchWrap.append(search);

    const chips = U.el('div', 'fsw-comp-chips');
    chips.id = 'fsw-comp-chips';
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', t('Catégories', 'Categories'));
    const catDefs = [
      ['all', t('Tous', 'All')],
      ['animals', t('Animaux', 'Animals')],
      ['people', t('Personnages', 'People')],
      ['robots', t('Robots et objets', 'Robots & objects')],
    ];
    const chipButtons = [];
    for (const [value, label] of catDefs) {
      const chip = U.button(label, 'fsw-comp-chip', () => {
        if (!dialog) return;
        dialog.cat = value;
        renderChips();
        renderPets();
      });
      chip.dataset.cat = value;
      chip.setAttribute('aria-pressed', String(value === 'all'));
      chipButtons.push(chip);
      chips.append(chip);
    }
    function renderChips() {
      for (const chip of chipButtons) chip.setAttribute('aria-pressed', String(chip.dataset.cat === dialog.cat));
    }

    const grid = U.el('div', 'fsw-comp-grid');
    grid.id = 'fsw-comp-grid';
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', t('Choisir un personnage', 'Choose a character'));
    petsSection.append(petsHead, searchWrap, chips, grid);

    // Réglages
    const settingsSection = U.el('section', 'fsw-comp-section fsw-comp-settings');
    settingsSection.append(U.el('h3', 'fsw-comp-subtitle', t('Réglages', 'Settings')));

    const sizeRow = U.el('div', 'fsw-comp-row');
    const sizeLabel = U.el('label', 'fsw-comp-row-label', t('Taille', 'Size'));
    sizeLabel.setAttribute('for', 'fsw-comp-size');
    const sizeInput = U.el('input', 'fsw-comp-range');
    sizeInput.id = 'fsw-comp-size';
    sizeInput.type = 'range';
    sizeInput.min = String(SIZE_MIN);
    sizeInput.max = String(SIZE_MAX);
    sizeInput.step = String(SIZE_STEP);
    sizeInput.value = String(comp.size);
    const sizeValue = U.el('span', 'fsw-comp-value', `${comp.size} px`);
    sizeInput.addEventListener('input', () => {
      if (!dialog) return;
      comp.size = clampSize(sizeInput.value);
      sizeValue.textContent = `${comp.size} px`;
      saveComp();
      scheduleApply();
    });
    sizeInput.addEventListener('change', () => {
      if (!dialog) return;
      clearTimeout(applyTimer);
      applyTimer = 0;
      comp.size = clampSize(sizeInput.value);
      sizeValue.textContent = `${comp.size} px`;
      applySettings();
    });
    const sizeWrap = U.el('div', 'fsw-comp-range-wrap');
    sizeWrap.append(sizeInput, sizeValue);
    sizeRow.append(sizeLabel, sizeWrap);

    const bubblesRow = U.el('label', 'fsw-comp-row fsw-comp-check-row');
    const bubblesInput = U.el('input', 'fsw-comp-check');
    bubblesInput.id = 'fsw-comp-bubbles';
    bubblesInput.type = 'checkbox';
    bubblesInput.checked = comp.bubbles;
    bubblesInput.addEventListener('change', () => {
      if (!dialog) return;
      comp.bubbles = bubblesInput.checked;
      applySettings();
    });
    const bubblesText = U.el('span', 'fsw-comp-check-text');
    bubblesText.append(
      U.el('b', '', t("Bulles d'activité", 'Activity bubbles')),
      U.el('small', '', t('« Réfléchit… », « Au travail… », « Prêt »', '"Thinking…", "Working…", "Ready"')),
    );
    bubblesRow.append(bubblesInput, bubblesText);

    const actionsRow = U.el('div', 'fsw-comp-row fsw-comp-actions');
    actionsRow.style.flexWrap = 'wrap';
    const resetBtn = U.button(t('Retour à sa place', 'Move back'), 'fsw-comp-btn', () => {
      post('resetPos', {}, true)
        .then(() => {
          if (env) env.toast(t('Compagnon replacé.', 'Companion moved back.'), 'ok');
        })
        .catch((e) => {
          if (env) env.toast(t(`Compagnon : ${e?.message || 'erreur'}`, `Companion: ${e?.message || 'error'}`), 'error');
        });
    });
    resetBtn.id = 'fsw-comp-reset';
    const testBtn = U.button(t('Tester', 'Test'), 'fsw-comp-btn', () => testCompanion());
    testBtn.id = 'fsw-comp-test';
    testBtn.title = t("Afficher une bulle et une réaction d'exemple", 'Show a sample bubble and reaction');
    const defaultsBtn = U.button(t('Réinitialiser', 'Reset settings'), 'fsw-comp-btn', () => resetSettings());
    defaultsBtn.id = 'fsw-comp-defaults';
    defaultsBtn.title = t('Remettre le personnage, la taille et les bulles par défaut', 'Restore the default character, size and bubbles');
    actionsRow.append(resetBtn, testBtn, defaultsBtn);
    settingsSection.append(sizeRow, bubblesRow, actionsRow);

    // Pied : crédit
    const foot = U.el('div', 'fsw-comp-foot');
    const credit = U.el(
      'p',
      'fsw-comp-credit',
      t(
        "Unifié avec le compagnon FranceStudent : choisis ton personnage ci-dessus, active le mode bureau ici (l'ancien doublon dans la fenêtre est masqué automatiquement). Inspiré de leo51500.",
        "Unified with FranceStudent's companion: pick your character above, enable desktop mode here (the in-app duplicate is automatically hidden). Inspired by leo51500.",
      ),
    );
    const creditLink = U.el('code', 'fsw-comp-url', PROJECT_URL);
    const creditBtn = U.button(t("Voir le projet d'origine (leo51500)", "Open the original project (leo51500)"), 'fsw-comp-btn fsw-comp-credit-btn', () => {
      post('credit', {}, true).catch((e) => env && env.report(e));
    });
    creditBtn.id = 'fsw-comp-credit-btn';
    foot.append(credit, creditLink, creditBtn);

    box.append(head, lead, switchRow, settingsSection, foot);

    dialog = {
      box,
      query: '',
      cat: 'all',
      sw,
      search,
      grid,
      petCount,
      sizeInput,
      sizeValue,
      bubblesInput,
      resetBtn,
      testBtn,
      defaultsBtn,
      renderChips,
    };
  }

  // La section vit dans la page officielle Paramètres > Personnalisation > Compagnon : elle est
  // ajoutée sous la grille des personnages quand cette page est affichée, puis retirée ailleurs.
  function settingsScroll() {
    return document.querySelector('[role="dialog"] [data-settings-scroll]');
  }

  function unmountSection() {
    if (!dialog) return;
    try {
      dialog.box.remove();
    } catch {
      // Rien à faire.
    }
    dialog = null;
  }

  function mountSection(scroll) {
    buildSection();
    scroll.append(dialog.box);
    dialog.renderChips();
    renderState();
    if (!avail.loaded) loadPets();
    else renderPets();
  }

  function ensureMounted() {
    if (!env || env.isMac) return false;
    const scroll = settingsScroll();
    if (!scroll || !scroll.querySelector('input[name="pet-v2"]')) {
      if (dialog) unmountSection();
      return false;
    }
    if (dialog && !dialog.box.isConnected) dialog = null;
    if (!dialog) mountSection(scroll);
    else if (dialog.box.parentElement !== scroll) scroll.append(dialog.box);
    return Boolean(dialog);
  }

  function watchSettings() {
    const check = () => {
      try {
        ensureMounted();
        syncInAppPet();
      } catch (e) {
        if (env) env.report(e);
      }
    };
    document.addEventListener('change', (e) => {
      const target = e.target;
      if (target && target.name === 'pet-v2' && known(target.value)) {
        comp.pet = target.value;
        applySettings();
      }
    }, true);
    const soon = () => {
      if (ensureTimer) return;
      ensureTimer = setTimeout(() => {
        ensureTimer = 0;
        check();
      }, 80);
    };
    try {
      if (window.__fspBus) {
        window.__fspBus.onDom(soon);
      } else {
        const observer = new MutationObserver(soon);
        observer.observe(document.documentElement, { childList: true, subtree: true });
      }
    } catch {
      // Observation facultative : la vérification périodique suffit.
    }
    setInterval(() => {
      if (!document.hidden) check();
    }, 1200);
    soon();
  }

  function revealSection() {
    if (!dialog) return;
    try {
      dialog.box.scrollIntoView({ block: 'start' });
    } catch {
      // Rien à faire.
    }
    setTimeout(() => {
      if (!dialog || !dialog.box.isConnected) return;
      try {
        dialog.sw.focus({ preventScroll: true });
      } catch {
        // Rien à faire.
      }
    }, 60);
  }

  // Le bouton patte ouvre les paramètres officiels sur la page du Compagnon.
  function open() {
    if (!env || env.isMac) return;
    if (ensureMounted()) {
      revealSection();
      return;
    }
    const token = ++navRun;
    const alive = () => token === navRun;
    const later = (fn, ms) => {
      setTimeout(() => {
        if (alive()) fn();
      }, ms);
    };
    const dialogButton = (test) => {
      const modal = document.querySelector('[role="dialog"]');
      if (!modal) return false;
      const nodes = modal.querySelectorAll('button, [role="button"], [role="tab"], a');
      for (const node of nodes) {
        if (node.disabled || node.closest('#fsw-comp-settings')) continue;
        const text = (node.textContent || '').replace(/\s+/g, ' ').trim();
        if (!test(text)) continue;
        try {
          node.click();
          return true;
        } catch {
          // Bouton suivant.
        }
      }
      return false;
    };
    const step = (name, left) => {
      if (!alive()) return;
      if (ensureMounted()) {
        revealSection();
        return;
      }
      if (left <= 0) return;
      if (name === 'open') {
        if (document.querySelector('[role="dialog"] [data-settings-scroll]')) {
          later(() => step('section', left), 100);
          return;
        }
        const entry = document.querySelector('[data-testid="user-nav-item-settings"]');
        if (entry) {
          try {
            entry.click();
          } catch {
            return;
          }
          later(() => step('dialog', left), 450);
          return;
        }
        const trigger = document.querySelector('[data-testid="user-nav-button"]');
        if (trigger) {
          try {
            trigger.click();
          } catch {
            return;
          }
          later(() => {
            const item = document.querySelector('[data-testid="user-nav-item-settings"]');
            if (item) {
              try {
                item.click();
              } catch {
                // Nouvelle tentative au tour suivant.
              }
            }
            step('dialog', left);
          }, 280);
          return;
        }
        later(() => step('open', left - 1), 300);
      } else if (name === 'dialog') {
        if (document.querySelector('[role="dialog"] [data-settings-scroll]')) later(() => step('section', left), 120);
        else later(() => step('dialog', left - 1), 240);
      } else if (name === 'section') {
        // Le titre et la description sont deux spans collés dans textContent : pas de frontière de mot.
        if (dialogButton((text) => /^(?:Personnalisation|Personalization)/i.test(text))) {
          later(() => step('pets', left), 320);
        } else {
          later(() => step('section', left - 1), 240);
        }
      } else if (name === 'pets') {
        if (dialogButton((text) => /^(?:Compagnon|Companion)/i.test(text))) {
          later(() => step('mount', left), 260);
        } else {
          later(() => step('pets', left - 1), 240);
        }
      } else if (name === 'mount') {
        later(() => step('mount', left - 1), 220);
      }
    };
    step('open', 20);
  }

  function renderState() {
    if (!dialog) return;
    const on = Boolean(comp.on);
    dialog.sw.setAttribute('aria-checked', String(on));
    dialog.sw.classList.toggle('is-on', on);
    dialog.sw.disabled = !bridge();
    dialog.sizeInput.disabled = !bridge();
    dialog.bubblesInput.disabled = !bridge();
    dialog.resetBtn.disabled = !bridge() || !on;
    dialog.testBtn.disabled = !bridge() || !on;
    dialog.defaultsBtn.disabled = !bridge();
    if (document.activeElement !== dialog.sizeInput) {
      dialog.sizeInput.value = String(comp.size);
    }
    dialog.sizeValue.textContent = `${comp.size} px`;
    dialog.bubblesInput.checked = Boolean(comp.bubbles);
    for (const card of dialog.grid.querySelectorAll('.fsw-comp-pet')) {
      const selected = card.dataset.pet === comp.pet;
      card.setAttribute('aria-pressed', String(selected));
      card.classList.toggle('is-selected', selected);
    }
  }

  function toggleOn() {
    comp.on = !comp.on;
    applySettings();
  }

  function selectPet(id) {
    if (!known(id) || comp.pet === id) return;
    comp.pet = id;
    applySettings();
  }

  function petCard(id) {
    const U = env.U;
    const card = U.button('', 'fsw-comp-pet', () => selectPet(id), { label: nameOf(id) });
    card.dataset.pet = id;
    const selected = comp.pet === id;
    card.setAttribute('aria-pressed', String(selected));
    card.classList.toggle('is-selected', selected);
    card.title = nameOf(id);
    const thumb = U.el('span', 'fsw-comp-pet-thumb');
    const img = document.createElement('img');
    img.src = `/pets-v2/${id}-preview.webp`;
    img.alt = '';
    img.width = 36;
    img.height = 36;
    img.loading = 'lazy';
    img.draggable = false;
    thumb.append(img);
    const name = U.el('span', 'fsw-comp-pet-name', nameOf(id));
    const check = U.el('span', 'fsw-comp-pet-check');
    check.append(U.icon('check', 'fsw-comp-icon'));
    card.append(thumb, name, check);
    return card;
  }

  function renderPets() {
    if (!dialog) return;
    const U = env.U;
    const grid = dialog.grid;
    grid.textContent = '';
    dialog.petCount.textContent = '';
    if (avail.loading) {
      const box = U.el('div', 'fsw-comp-state');
      box.append(U.el('p', 'fsw-comp-state-text', t('Chargement des personnages…', 'Loading characters…')));
      grid.append(box);
      return;
    }
    if (avail.error) {
      const box = U.el('div', 'fsw-comp-state');
      box.append(U.el('p', 'fsw-comp-state-text is-error', avail.error));
      const retry = U.button(t('Réessayer', 'Retry'), 'fsw-comp-btn', () => loadPets());
      retry.id = 'fsw-comp-retry';
      box.append(retry);
      grid.append(box);
      return;
    }
    const q = String(dialog.query || '').trim().toLocaleLowerCase();
    const list = avail.list.filter((id) => {
      if (dialog.cat !== 'all' && categoryOf(id) !== dialog.cat) return false;
      if (!q) return true;
      return `${id} ${nameOf(id)}`.toLocaleLowerCase().includes(q);
    });
    dialog.petCount.textContent = t(
      `${list.length} personnage${list.length > 1 ? 's' : ''}`,
      `${list.length} character${list.length === 1 ? '' : 's'}`,
    );
    if (avail.fallback) {
      const note = U.el('div', 'fsw-comp-fallback');
      note.append(
        U.el(
          'span',
          '',
          t(
            'Liste complète affichée : impossible de lire les personnages de ton compte.',
            'Full list shown: could not read the characters of your account.',
          ),
        ),
      );
      const retry = U.button(t('Réessayer', 'Retry'), 'fsw-comp-mini', () => loadPets());
      note.append(retry);
      grid.append(note);
    }
    if (!list.length) {
      const box = U.el('div', 'fsw-comp-state');
      box.append(
        U.el('p', 'fsw-comp-state-text', t('Aucun personnage ne correspond à la recherche.', 'No character matches the search.')),
      );
      grid.append(box);
      return;
    }
    const cards = document.createDocumentFragment();
    for (const id of list) cards.append(petCard(id));
    grid.append(cards);
  }

  // --- Montage ----------------------------------------------------------------------------------

  function start(envIn) {
    if (started || !envIn) return;
    started = true;
    env = envIn;
    fr = env.t('fr', 'en') === 'fr';
    comp = readComp();
    syncUi();
    if (env.isMac) return;
    window.addEventListener('pets-v2:activity', (e) => {
      try {
        activity(e?.detail);
      } catch (err) {
        env.report(err);
      }
    });
    watchSettings();
    if (comp.on) ensureShown();
  }

  window.fsWorkCompanion = { start, onMessage, open };
})();
