// Logique pure des extras FS Plus : sauvegarde/restauration des données, palette de commandes,
// mode économie et réactions du Compagnon. Aucun DOM, aucun stockage réel : testable seul.
(() => {
  const BACKUP_APP = 'fs-plus';
  const BACKUP_VERSION = 1;
  const BACKUP_PREFIXES = ['fsp-colocs:', 'fsp-plan:', 'fsp-work:', 'fsp-mcp:', 'fsp-extras:'];
  // Cache des marketplaces (volumineux, rechargé tout seul) et copie d'annulation d'une
  // restauration : jamais dans une sauvegarde (la copie d'annulation est à part).
  const UNDO_KEY = 'fsp-extras:undo-backup';
  const BACKUP_EXCLUDE = ['fsp-work:mk:', UNDO_KEY];
  const ECO_KEY = 'fsp-work:eco';

  const isBackupKey = (key) => {
    if (typeof key !== 'string' || !key) return false;
    if (BACKUP_EXCLUDE.some((prefix) => key.startsWith(prefix))) return false;
    return BACKUP_PREFIXES.some((prefix) => key.startsWith(prefix));
  };

  const collectBackup = (entries, now = Date.now()) => {
    const keys = {};
    const list = Array.isArray(entries) ? entries : [];
    for (const entry of list) {
      if (!Array.isArray(entry)) continue;
      const [key, value] = entry;
      if (!isBackupKey(key) || typeof value !== 'string') continue;
      keys[key] = value;
    }
    return {
      app: BACKUP_APP,
      version: BACKUP_VERSION,
      at: new Date(now).toISOString(),
      keys,
    };
  };

  /// Fabrique une sauvegarde depuis un localStorage (objet ou Storage) ou depuis une liste.
  const makeBackup = (storage, now = Date.now()) => {
    const entries = [];
    try {
      if (storage && typeof storage.length === 'number' && typeof storage.key === 'function') {
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (key !== null && typeof key === 'string') entries.push([key, storage.getItem(key)]);
        }
      } else if (storage && typeof storage === 'object') {
        for (const key of Object.keys(storage)) entries.push([key, storage[key]]);
      }
    } catch {
      // Stockage illisible : sauvegarde vide.
    }
    return collectBackup(entries, now);
  };

  /// Lit et valide le texte d'une sauvegarde. Ne touche à rien.
  const parseBackup = (text) => {
    let data;
    try {
      data = JSON.parse(String(text ?? ''));
    } catch {
      return { ok: false, error: 'invalid-json', keys: {}, skipped: 0, at: '' };
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { ok: false, error: 'invalid-format', keys: {}, skipped: 0, at: '' };
    }
    if (data.app !== BACKUP_APP) {
      return { ok: false, error: 'invalid-app', keys: {}, skipped: 0, at: '' };
    }
    if (!Number.isFinite(Number(data.version)) || Number(data.version) < 1) {
      return { ok: false, error: 'invalid-version', keys: {}, skipped: 0, at: '' };
    }
    if (Number(data.version) > BACKUP_VERSION) {
      return { ok: false, error: 'too-recent', keys: {}, skipped: 0, at: '' };
    }
    if (!data.keys || typeof data.keys !== 'object' || Array.isArray(data.keys)) {
      return { ok: false, error: 'invalid-keys', keys: {}, skipped: 0, at: '' };
    }
    const keys = {};
    let skipped = 0;
    for (const [key, value] of Object.entries(data.keys)) {
      if (!isBackupKey(key) || typeof value !== 'string') {
        skipped++;
        continue;
      }
      keys[key] = value;
    }
    if (!Object.keys(keys).length) {
      return { ok: false, error: 'empty', keys: {}, skipped, at: '' };
    }
    return { ok: true, error: '', keys, skipped, at: typeof data.at === 'string' ? data.at : '' };
  };

  /// Nombre de réglages par domaine, pour le message de confirmation.
  const backupSummary = (parsed) => {
    const keys = parsed && parsed.keys && typeof parsed.keys === 'object' ? parsed.keys : {};
    const names = Object.keys(keys);
    const count = (prefixes) => names.filter((key) => prefixes.some((prefix) => key.startsWith(prefix))).length;
    return {
      total: names.length,
      colocs: count(['fsp-colocs:']),
      plan: count(['fsp-plan:']),
      work: count(['fsp-work:', 'fsp-mcp:', 'fsp-extras:']),
    };
  };

  /// Remplace les données FS Plus par celles de la sauvegarde (les autres clés restent intactes).
  const restoreBackup = (storage, parsed) => {
    if (!parsed || parsed.ok !== true) return { ok: false, removed: 0, written: 0 };
    let removed = 0;
    let written = 0;
    try {
      const stale = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (typeof key === 'string' && isBackupKey(key) && !(key in parsed.keys)) stale.push(key);
      }
      for (const key of stale) {
        storage.removeItem(key);
        removed++;
      }
      for (const [key, value] of Object.entries(parsed.keys)) {
        storage.setItem(key, value);
        written++;
      }
      return { ok: true, removed, written };
    } catch {
      return { ok: false, removed, written };
    }
  };

  const backupFilename = (now = Date.now()) => {
    const date = new Date(now);
    const pad = (n) => String(n).padStart(2, '0');
    return `fs-plus-sauvegarde-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.json`;
  };

  // --- Palette de commandes ---------------------------------------------------------------------

  const fold = (value) =>
    String(value ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  /// Filtre les actions par mots (sans accents ni majuscules). Sans recherche : ordre d'origine.
  const filterActions = (actions, query) => {
    const list = Array.isArray(actions) ? actions : [];
    const words = fold(query).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return list.slice();
    const scored = [];
    list.forEach((action, index) => {
      if (!action || typeof action !== 'object') return;
      const hay = fold(
        [
          action.label,
          action.labelEn,
          action.group,
          action.groupEn,
          ...(Array.isArray(action.keywords) ? action.keywords : []),
        ]
          .filter(Boolean)
          .join(' '),
      );
      if (!words.every((word) => hay.includes(word))) return;
      const title = fold(`${action.label ?? ''} ${action.labelEn ?? ''}`);
      scored.push({ action, index, score: words.every((word) => title.includes(word)) ? 0 : 1 });
    });
    scored.sort((a, b) => a.score - b.score || a.index - b.index);
    return scored.map((item) => item.action);
  };

  /// Nouvel index dans une liste (boucle aux deux bouts). -1 si la liste est vide.
  const moveIndex = (current, length, delta) => {
    if (!Number.isFinite(length) || length <= 0) return -1;
    const base = Number.isFinite(current) ? Math.trunc(current) : 0;
    const step = Number.isFinite(delta) ? Math.trunc(delta) : 0;
    return (((base + step) % length) + length) % length;
  };

  // --- Palette : historique des commandes récentes ----------------------------------------------

  const PALETTE_RECENT_KEY = 'fsp-extras:palette-recent';
  const PALETTE_RECENT_MAX = 5;

  /// Lit la liste des commandes récentes gardée dans le stockage : identifiants connus seulement,
  /// sans doublon, 5 au plus.
  const parseRecent = (raw, knownIds) => {
    let data;
    try {
      data = JSON.parse(String(raw ?? ''));
    } catch {
      return [];
    }
    if (!Array.isArray(data)) return [];
    const known = Array.isArray(knownIds) ? new Set(knownIds) : null;
    const out = [];
    for (const value of data) {
      if (typeof value !== 'string' || !value) continue;
      if (known && !known.has(value)) continue;
      if (out.includes(value)) continue;
      out.push(value);
      if (out.length >= PALETTE_RECENT_MAX) break;
    }
    return out;
  };

  /// Ajoute une commande en tête de l'historique et renvoie le texte à stocker.
  const pushRecent = (raw, id, knownIds) => {
    if (typeof id !== 'string' || !id) return typeof raw === 'string' ? raw : '[]';
    const list = parseRecent(raw, knownIds).filter((item) => item !== id);
    list.unshift(id);
    return JSON.stringify(list.slice(0, PALETTE_RECENT_MAX));
  };

  /// Commandes récentes retrouvées dans la liste des actions, dans l'ordre de l'historique.
  const recentActions = (actions, recentIds) => {
    const list = Array.isArray(actions) ? actions : [];
    const ids = Array.isArray(recentIds) ? recentIds : [];
    const out = [];
    for (const id of ids) {
      const action = list.find((item) => item && item.id === id);
      if (action && !out.includes(action)) out.push(action);
    }
    return out;
  };

  // --- Aide : recherche dans les sections -------------------------------------------------------

  /// Garde les sections dont le titre ou le texte contient tous les mots cherchés (sans accents ni
  /// majuscules). Une recherche vide garde toutes les sections.
  const filterHelp = (topics, query) => {
    const list = Array.isArray(topics) ? topics : [];
    const words = fold(query).trim().split(/\s+/).filter(Boolean);
    if (!words.length) return list.slice();
    return list.filter((topic) => {
      if (!topic || typeof topic !== 'object') return false;
      const hay = fold(`${topic.title ?? ''} ${topic.text ?? ''}`);
      return words.every((word) => hay.includes(word));
    });
  };

  // --- Annulation de la dernière restauration ---------------------------------------------------

  /// Garde l'état actuel avant une restauration : il pourra être remis par « Annuler ».
  const saveUndo = (storage, backup) => {
    try {
      storage.setItem(UNDO_KEY, JSON.stringify(backup));
      return true;
    } catch {
      return false;
    }
  };

  /// Sauvegarde d'annulation encore valide (lue comme une sauvegarde), ou null.
  const readUndo = (storage) => {
    let raw = null;
    try {
      raw = storage.getItem(UNDO_KEY);
    } catch {
      return null;
    }
    if (!raw) return null;
    const parsed = parseBackup(raw);
    return parsed.ok ? parsed : null;
  };

  const hasUndo = (storage) => readUndo(storage) !== null;

  const clearUndo = (storage) => {
    try {
      storage.removeItem(UNDO_KEY);
      return true;
    } catch {
      return false;
    }
  };

  // --- Mode économie ----------------------------------------------------------------------------

  const ecoOn = (raw) => raw === 'true' || raw === '1' || raw === '"on"';
  const toggleEcoValue = (raw) => (ecoOn(raw) ? 'false' : 'true');

  // --- Compagnon --------------------------------------------------------------------------------

  /// Humeur envoyée au Compagnon pour un événement ('' si l'événement ne le concerne pas).
  const companionMood = (event, detail) => {
    if (event !== 'fsw-plan:run' && event !== 'fsw-colocs:reply') return '';
    const ok = !detail || detail.ok !== false;
    return ok ? 'done' : 'error';
  };

  window.fsWorkExtrasCore = {
    BACKUP_APP,
    BACKUP_VERSION,
    BACKUP_PREFIXES,
    BACKUP_EXCLUDE,
    UNDO_KEY,
    PALETTE_RECENT_KEY,
    PALETTE_RECENT_MAX,
    ECO_KEY,
    isBackupKey,
    collectBackup,
    makeBackup,
    parseBackup,
    backupSummary,
    restoreBackup,
    backupFilename,
    fold,
    filterActions,
    moveIndex,
    parseRecent,
    pushRecent,
    recentActions,
    filterHelp,
    saveUndo,
    readUndo,
    hasUndo,
    clearUndo,
    ecoOn,
    toggleEcoValue,
    companionMood,
  };
})();
