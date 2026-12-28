// Marketplaces « Claude Code » : un dépôt GitHub décrit ses plugins dans
// `.claude-plugin/marketplace.json`. Ce module lit ce catalogue, liste les skills (dossiers avec
// un SKILL.md) et prépare pour l'API FranceStudent un ZIP stocké (SKILL.md à la racine + fichiers
// annexes), comme le constructeur de skills de l'application. Aucun jeton n'est utilisé : ce sont
// seulement des GET publics sur raw.githubusercontent.com (sans quota) et l'API GitHub (arbre du
// dépôt, 60 requêtes par heure et par IP, mis en cache 24 h).
(() => {
  const RAW = 'https://raw.githubusercontent.com/';
  const API = 'https://api.github.com/repos/';
  const LIST_TTL = 12 * 60 * 60 * 1000;
  const TREE_TTL = 24 * 60 * 60 * 1000;
  const MAX_FILES = 140;
  const MAX_BYTES = 6 * 1024 * 1024;
  const MAX_EXT_TREES = 8;
  const SKIP_NAMES = new Set(['__MACOSX', '.DS_Store', '.git']);
  const ACRONYMS = new Set([
    'pdf', 'docx', 'pptx', 'xlsx', 'api', 'mcp', 'ui', 'ux', 'cli', 'sql', 'seo', 'gif', 'html',
    'css', 'json', 'yaml', 'sdk', 'ai', 'llm', 'url', 'http', 'https', 'xml', 'svg', 'csv', 'aws',
    'gcp', 'crm',
  ]);

  const PRESETS = [
    {
      id: 'anthropic-skills',
      label: 'Anthropic Skills',
      repo: 'anthropics/skills',
      note: "Skills officiels d'Anthropic (documents, design, création de skills…).",
    },
    {
      id: 'anthropic-work',
      label: 'Anthropic Travail',
      repo: 'anthropics/knowledge-work-plugins',
      note: "Plugins métier d'Anthropic (documents, tableurs, présentations, ventes, support…).",
    },
    {
      id: 'anthropic-official',
      label: 'Anthropic Plugins',
      repo: 'anthropics/claude-plugins-official',
      note: 'Marketplace officiel des plugins Claude Code : skills présents dans le dépôt.',
    },
  ];

  // --- Petits utilitaires de texte et de chemins ---------------------------------------------

  const cleanSpace = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();

  function slug(name) {
    return String(name || '')
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function humanTitle(value) {
    const text = String(value || '').trim();
    if (!text) return '';
    return text
      .split(/[-_\s]+/)
      .filter(Boolean)
      .map((word) => {
        const low = word.toLowerCase();
        if (ACRONYMS.has(low)) return low.toUpperCase();
        return word.charAt(0).toUpperCase() + word.slice(1);
      })
      .join(' ');
  }

  // Chemin relatif propre : '' pour '.', null si le chemin sort du dépôt ou est bizarre.
  function cleanRel(value) {
    if (typeof value !== 'string') return null;
    let text = value.trim();
    if (text === '' || text === '.' || text === './') return '';
    if (text.includes('\\') || text.startsWith('/')) return null;
    while (text.startsWith('./')) text = text.slice(2);
    text = text.replace(/\/+$/, '');
    if (!text) return '';
    const parts = text.split('/');
    if (parts.some((part) => !part || part === '.' || part === '..')) return null;
    return parts.join('/');
  }

  function joinBase(base, rel) {
    if (!rel) return base;
    return base ? `${base}/${rel}` : rel;
  }

  function checkRepo(owner, repo) {
    const bad = (part) => {
      if (!part || part === '.' || part === '..' || part.includes('..')) return true;
      return !/^[A-Za-z0-9_.-]+$/.test(part);
    };
    if (bad(owner) || bad(repo)) throw new Error('Dépôt GitHub invalide : attendu owner/repo.');
    return `${owner}/${repo}`;
  }

  function checkSource(source) {
    if (!source || typeof source !== 'object') throw new Error('Source de marketplace invalide.');
    const parts = String(source.repo || '').split('/');
    if (parts.length !== 2) throw new Error('Dépôt GitHub invalide : attendu owner/repo.');
    return checkRepo(parts[0], parts[1].replace(/\.git$/i, ''));
  }

  function rawUrl(repo, ref, path) {
    const encoded = String(path || '')
      .split('/')
      .map(encodeURIComponent)
      .join('/');
    return `${RAW}${repo}/${ref || 'HEAD'}/${encoded}`;
  }

  // --- Lecture d'une saisie : owner/repo, lien GitHub ou URL brute ---------------------------

  function parseInput(input) {
    let text = String(input == null ? '' : input).trim();
    if (!text) throw new Error('Indique un dépôt GitHub (owner/repo) ou son lien.');
    if (text.includes('..')) throw new Error('Lien refusé : chemin invalide.');
    text = text.replace(/^git@github\.com:/i, 'https://github.com/');
    if (/^github\.com\//i.test(text)) text = `https://${text}`;
    if (/^www\.github\.com\//i.test(text)) text = `https://${text}`;

    if (/^https?:\/\/raw\.githubusercontent\.com\//i.test(text)) {
      const rest = text
        .replace(/^https?:\/\/raw\.githubusercontent\.com\//i, '')
        .split(/[?#]/)[0];
      const parts = rest.split('/').filter(Boolean);
      if (parts.length < 4) throw new Error('Lien brut GitHub non reconnu.');
      const repo = checkRepo(parts[0], parts[1]);
      const ref = decodeURIComponent(parts[2]);
      return { repo, ref: ref && ref !== 'HEAD' ? ref : null };
    }

    if (/^https?:\/\//i.test(text)) {
      if (!/^https?:\/\/(?:www\.)?github\.com\//i.test(text)) {
        throw new Error('Seuls les dépôts GitHub sont acceptés.');
      }
      const rest = text.replace(/^https?:\/\/(?:www\.)?github\.com\//i, '').split(/[?#]/)[0];
      const parts = rest.split('/').filter(Boolean);
      if (parts.length < 2) throw new Error('Lien GitHub non reconnu : attendu github.com/owner/repo.');
      const repo = checkRepo(parts[0], parts[1].replace(/\.git$/i, ''));
      let ref = null;
      if (parts.length >= 4 && (parts[2] === 'tree' || parts[2] === 'blob')) {
        const value = decodeURIComponent(parts[3]);
        ref = value && value !== 'HEAD' ? value : null;
      }
      return { repo, ref };
    }

    const short = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(text);
    if (short && !text.includes('://')) {
      return { repo: checkRepo(short[1], short[2]), ref: null };
    }
    throw new Error('Lien non reconnu : donne un dépôt GitHub (owner/repo) ou son lien.');
  }

  // --- En-tête YAML simple des SKILL.md (name et description) --------------------------------

  function foldLines(lines) {
    let out = '';
    for (let i = 0; i < lines.length; i++) {
      const cur = lines[i];
      if (i === 0) out = cur;
      else if (cur === '') out += '\n';
      else if (lines[i - 1] === '') out += cur;
      else out += ` ${cur}`;
    }
    return out;
  }

  function frontmatter(text) {
    const out = { name: '', description: '' };
    const src = String(text || '')
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n');
    if (!src.startsWith('---')) return out;
    const nl = src.indexOf('\n');
    if (nl < 0 || src.slice(3, nl).trim() !== '') return out;
    const rest = src.slice(nl + 1);
    const end = rest.search(/^---[ \t]*$/m);
    if (end < 0) return out;
    const lines = rest.slice(0, end).split('\n');
    let i = 0;
    while (i < lines.length) {
      const match = /^([A-Za-z0-9_-]+)[ \t]*:(.*)$/.exec(lines[i]);
      if (!match) {
        i++;
        continue;
      }
      const key = match[1];
      const rawValue = match[2].trim();
      let value = '';
      const block = /^([|>])(?:([+-])(\d*)|(\d*)([+-]?))$/.exec(rawValue);
      if (block) {
        const folded = block[1] === '>';
        const gathered = [];
        let indent = -1;
        let j = i + 1;
        while (j < lines.length) {
          const line = lines[j];
          if (line.trim() === '') {
            if (indent < 0) {
              // Ligne vide avant le bloc : le bloc commence plus loin.
              j++;
              continue;
            }
            gathered.push('');
            j++;
            continue;
          }
          const spaces = /^[ \t]*/.exec(line)[0].length;
          if (indent < 0) {
            if (spaces === 0) break;
            indent = spaces;
          }
          if (spaces < indent) break;
          gathered.push(line.slice(indent));
          j++;
        }
        while (gathered.length && gathered[gathered.length - 1] === '') gathered.pop();
        value = folded ? foldLines(gathered) : gathered.join('\n');
        i = j;
      } else if (rawValue === '') {
        const parts = [];
        let j = i + 1;
        while (j < lines.length && /^[ \t]+\S/.test(lines[j])) {
          parts.push(lines[j].trim());
          j++;
        }
        value = parts.join(' ');
        i = j;
      } else if (rawValue.length >= 2 && rawValue.startsWith('"') && rawValue.endsWith('"')) {
        try {
          value = JSON.parse(rawValue);
        } catch {
          value = rawValue.slice(1, -1);
        }
        i++;
      } else if (rawValue.length >= 2 && rawValue.startsWith("'") && rawValue.endsWith("'")) {
        value = rawValue.slice(1, -1).replace(/''/g, "'");
        i++;
      } else {
        const parts = [rawValue];
        let j = i + 1;
        while (j < lines.length && /^[ \t]+\S/.test(lines[j])) {
          parts.push(lines[j].trim());
          j++;
        }
        value = parts.join(' ');
        i = j;
      }
      if (key === 'name' || key === 'description') out[key] = String(value);
    }
    out.name = out.name.trim();
    out.description = cleanSpace(out.description);
    return out;
  }

  // --- Favoris, tri, filtre et cache local des marketplaces ---------------------------------

  const FAV_KEY = 'fsp-work:mk:fav';
  const CACHE_PREFIXES = ['fsp-work:mk:list:', 'fsp-work:mk:tree:'];

  const fold = (value) =>
    String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();

  function defaultStorage() {
    try {
      return typeof localStorage !== 'undefined' ? localStorage : null;
    } catch {
      return null;
    }
  }

  /// Clé stable d'un skill pour les favoris : `dépôt@réf:dossier` pour un marketplace, `id` pour
  /// le catalogue FS Plus. Accepte une clé déjà écrite (chaîne).
  function favKey(skill) {
    if (typeof skill === 'string') return skill.trim();
    if (!skill || typeof skill !== 'object') return '';
    const id = String(skill.id || slug(skill.name) || '').trim();
    const repo = String(skill.repo || '').trim().toLowerCase();
    const dir = String(skill.dir || '').trim();
    if (repo && dir) return `${repo}@${String(skill.ref || 'HEAD')}:${dir}`;
    return id;
  }

  /// Favoris gardés dans le stockage (`fsp-work:mk:fav`) : liste de clés, sans doublon ni vide.
  function readFavs(storage) {
    const st = storage === undefined ? defaultStorage() : storage;
    if (!st || typeof st.getItem !== 'function') return [];
    try {
      const raw = st.getItem(FAV_KEY);
      if (!raw) return [];
      const list = JSON.parse(raw);
      if (!Array.isArray(list)) return [];
      const out = [];
      for (const value of list) {
        if (typeof value !== 'string') continue;
        const key = value.trim();
        if (key && !out.includes(key)) out.push(key);
      }
      return out;
    } catch {
      return [];
    }
  }

  /// Écrit la liste des favoris (sans doublon). Vrai si le stockage a accepté.
  function saveFavs(storage, list) {
    const st = storage === undefined ? defaultStorage() : storage;
    if (!st || typeof st.setItem !== 'function') return false;
    const out = [];
    for (const value of Array.isArray(list) ? list : []) {
      if (typeof value !== 'string') continue;
      const key = value.trim();
      if (key && !out.includes(key)) out.push(key);
    }
    try {
      st.setItem(FAV_KEY, JSON.stringify(out));
      return true;
    } catch {
      return false;
    }
  }

  const isFav = (favs, skill) => {
    const key = favKey(skill);
    return Boolean(key) && Array.isArray(favs) && favs.includes(key);
  };

  /// Ajoute un favori en tête ou le retire, sans modifier la liste reçue.
  function toggleFav(favs, skill) {
    const list = Array.isArray(favs) ? favs.slice() : [];
    const key = favKey(skill);
    if (!key) return list;
    const at = list.indexOf(key);
    if (at >= 0) list.splice(at, 1);
    else list.unshift(key);
    return list;
  }

  const titleOf = (item) => fold(item && (item.title || item.name || item.id));
  const pluginOf = (item) => fold(item && (item.pluginTitle || item.plugin));
  const idOf = (item) => String((item && item.id) || '');

  const byTitle = (a, b) =>
    titleOf(a).localeCompare(titleOf(b), 'fr') || idOf(a).localeCompare(idOf(b), 'fr');

  /// Trie des skills sans modifier la liste reçue. Les favoris passent en tête ; `mode` choisit
  /// l'ordre du reste : `name` (titre, défaut), `plugin` (plugin puis titre) ou `fav` (ordre
  /// d'origine). `favs` vaut par défaut les favoris du stockage (`fsp-work:mk:fav`).
  function sortSkills(skills, mode, favs) {
    const list = Array.isArray(skills) ? skills.slice() : [];
    const favList = Array.isArray(favs) ? favs : readFavs();
    const kind = mode === 'plugin' || mode === 'fav' ? mode : 'name';
    const rank = (item) => (isFav(favList, item) ? 0 : 1);
    return list.sort((a, b) => {
      const fav = rank(a) - rank(b);
      if (fav) return fav;
      if (kind === 'plugin') {
        const plugin = pluginOf(a).localeCompare(pluginOf(b), 'fr');
        if (plugin) return plugin;
        return byTitle(a, b);
      }
      if (kind === 'fav') return 0;
      return byTitle(a, b);
    });
  }

  /// Filtre des skills : `query` (mots cherchés dans le titre, la description, le plugin et la
  /// catégorie, sans accents ni majuscules), `plugin` (nom exact ; `*`, `all` ou vide = tous) et
  /// `favOnly` (favoris seulement). `favs` vaut par défaut les favoris du stockage.
  function filterSkills(skills, options, favs) {
    const list = Array.isArray(skills) ? skills : [];
    const opt = options && typeof options === 'object' ? options : {};
    const words = fold(opt.query).trim().split(/\s+/).filter(Boolean);
    const plugin = typeof opt.plugin === 'string' ? opt.plugin.trim() : '';
    const anyPlugin = !plugin || plugin === '*' || plugin === 'all';
    const favList = Array.isArray(favs) ? favs : readFavs();
    return list.filter((item) => {
      if (!item || typeof item !== 'object') return false;
      if (opt.favOnly && !isFav(favList, item)) return false;
      if (!anyPlugin && item.plugin !== plugin && item.pluginTitle !== plugin) return false;
      if (!words.length) return true;
      const hay = fold(
        [item.title, item.name, item.id, item.description, item.plugin, item.pluginTitle, item.category]
          .filter(Boolean)
          .join(' '),
      );
      return words.every((word) => hay.includes(word));
    });
  }

  /// Efface les caches de listes et d'arbres des marketplaces (`fsp-work:mk:list:*` et
  /// `fsp-work:mk:tree:*`) sans toucher aux favoris ni au reste. Renvoie le nombre de clés
  /// effacées.
  function clearCache(storage) {
    const st = storage === undefined ? defaultStorage() : storage;
    if (!st || typeof st.length !== 'number' || typeof st.key !== 'function' || typeof st.removeItem !== 'function') {
      return 0;
    }
    const keys = [];
    for (let i = 0; i < st.length; i++) {
      const key = st.key(i);
      if (typeof key === 'string' && CACHE_PREFIXES.some((prefix) => key.startsWith(prefix))) keys.push(key);
    }
    let removed = 0;
    for (const key of keys) {
      try {
        st.removeItem(key);
        removed++;
      } catch {
        // Clé déjà partie ou stockage refusé : on continue avec les autres.
      }
    }
    return removed;
  }

  /// Nombre de skills (identifiants uniques) d'un marketplace : données de `load` ou liste.
  function countSkills(data) {
    const list = Array.isArray(data) ? data : data && Array.isArray(data.skills) ? data.skills : [];
    const seen = new Set();
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || slug(item.name) || '').trim();
      if (id) seen.add(id);
    }
    return seen.size;
  }

  /// Lien GitHub d'un marketplace (`https://github.com/owner/repo`), ou '' s'il n'a pas de dépôt
  /// (marketplace FS Plus) ou si le dépôt est invalide.
  function repoUrl(market) {
    let repo = '';
    if (typeof market === 'string') repo = market.trim();
    else if (market && typeof market === 'object') repo = String(market.repo || '').trim();
    if (!repo) return '';
    if (/^https?:\/\//i.test(repo) || /^git@/i.test(repo) || /github\.com\//i.test(repo)) {
      try {
        repo = parseInput(repo).repo;
      } catch {
        return '';
      }
    }
    const parts = repo.replace(/\.git$/i, '').split('/');
    if (parts.length !== 2) return '';
    try {
      return `https://github.com/${checkRepo(parts[0], parts[1])}`;
    } catch {
      return '';
    }
  }

  // --- Accès réseau et cache ----------------------------------------------------------------

  function deps(opts) {
    const o = opts || {};
    const fetchFn =
      o.fetch ||
      ((...args) => {
        if (typeof fetch !== 'function') return Promise.reject(new Error('Réseau indisponible.'));
        return fetch(...args);
      });
    const cacheGet =
      o.cacheGet ||
      ((key) => {
        try {
          return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
        } catch {
          return null;
        }
      });
    const cacheSet =
      o.cacheSet ||
      ((key, value) => {
        try {
          if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
        } catch {
          // Quota dépassé ou stockage refusé : le cache est simplement ignoré.
        }
      });
    return {
      fetchFn,
      cacheGet,
      cacheSet,
      now: o.now || (() => Date.now()),
      onProgress: typeof o.onProgress === 'function' ? o.onProgress : () => {},
      force: Boolean(o.force),
    };
  }

  function cacheRead(d, key, ttl) {
    try {
      const raw = d.cacheGet(key);
      if (!raw) return null;
      const box = JSON.parse(raw);
      if (!box || typeof box.t !== 'number' || typeof box.v === 'undefined') return null;
      if (d.now() - box.t > ttl) return null;
      return box.v;
    } catch {
      return null;
    }
  }

  function cacheWrite(d, key, value) {
    try {
      d.cacheSet(key, JSON.stringify({ t: d.now(), v: value }));
    } catch {
      // Rien à faire : le cache est un confort.
    }
  }

  async function fetchMarketplace(source, d) {
    const repo = checkSource(source);
    const ref = source.ref || null;
    const url = rawUrl(repo, ref, '.claude-plugin/marketplace.json');
    let response;
    try {
      response = await d.fetchFn(url);
    } catch {
      throw new Error('Impossible de joindre GitHub. Vérifie ta connexion.');
    }
    if (!response || !response.ok) {
      const status = response ? response.status : 0;
      if (status === 404) {
        throw new Error('Aucun marketplace trouvé dans ce dépôt (.claude-plugin/marketplace.json absent).');
      }
      if (status === 403) {
        throw new Error('GitHub a refusé la demande (limite atteinte ou dépôt privé).');
      }
      throw new Error(`GitHub a répondu avec le code ${status}.`);
    }
    let text;
    try {
      text = await response.text();
    } catch {
      throw new Error('Réponse de GitHub illisible.');
    }
    let mk;
    try {
      mk = JSON.parse(text);
    } catch {
      throw new Error('Le fichier marketplace.json est illisible.');
    }
    if (!mk || typeof mk !== 'object' || !Array.isArray(mk.plugins)) {
      throw new Error("Le fichier marketplace.json n'est pas valide (liste « plugins » absente).");
    }
    return { repo, ref, mk };
  }

  async function inspect(source, opts) {
    const d = deps(opts);
    const { repo, ref, mk } = await fetchMarketplace(source, d);
    const owner =
      mk.owner && typeof mk.owner === 'object'
        ? String(mk.owner.name || '')
        : typeof mk.owner === 'string'
          ? mk.owner
          : '';
    return {
      name: String(mk.name || repo),
      description: String(mk.description || ''),
      owner,
      count: mk.plugins.length,
      repo,
      ref: ref || null,
    };
  }

  // Arbre du dépôt (Map chemin -> taille) via l'API GitHub, mis en cache 24 h. null si refusé.
  async function treeOf(repo, ref, d) {
    const key = `fsp-work:mk:tree:${repo.toLowerCase()}@${ref || 'HEAD'}`;
    const cached = cacheRead(d, key, TREE_TTL);
    if (Array.isArray(cached)) return new Map(cached.map((pair) => [pair[0], Number(pair[1]) || 0]));
    const url = `${API}${repo}/git/trees/${encodeURIComponent(ref || 'HEAD')}?recursive=1`;
    let response;
    try {
      response = await d.fetchFn(url);
    } catch {
      return null;
    }
    if (!response || !response.ok) return null;
    let body;
    try {
      body = await response.json();
    } catch {
      return null;
    }
    if (!body || !Array.isArray(body.tree)) return null;
    const files = new Map();
    for (const entry of body.tree) {
      if (!entry || entry.type !== 'blob' || typeof entry.path !== 'string') continue;
      files.set(entry.path, Number(entry.size) || 0);
    }
    cacheWrite(d, key, [...files.entries()]);
    return files;
  }

  // --- Résolution des plugins d'un marketplace ---------------------------------------------

  const GITHUB_URL = /^(?:https?:\/\/(?:www\.)?github\.com\/|git@github\.com:)([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?(?:\/.*)?$/i;

  function githubRepo(url) {
    const match = GITHUB_URL.exec(String(url || '').trim());
    if (!match) return null;
    try {
      return checkRepo(match[1], match[2]);
    } catch {
      return null;
    }
  }

  // Source d'un plugin -> { repo, ref, base } ou null si non supportée (npm, archive, autre site…).
  function sourceInfo(plugin, mktRepo, mktRef) {
    const src = plugin && plugin.source;
    if (typeof src === 'string') {
      const base = cleanRel(src);
      if (base === null) return null;
      return { repo: mktRepo, ref: mktRef || null, base };
    }
    if (!src || typeof src !== 'object') return null;
    const kind = String(src.source || '');
    if (kind === 'github') {
      const parts = String(src.repo || '').split('/');
      if (parts.length !== 2) return null;
      let repo;
      try {
        repo = checkRepo(parts[0], parts[1].replace(/\.git$/i, ''));
      } catch {
        return null;
      }
      return { repo, ref: src.sha || src.ref || null, base: '' };
    }
    if (kind === 'git-subdir') {
      const repo = githubRepo(src.url);
      if (!repo) return null;
      const base = cleanRel(src.path || '');
      if (base === null) return null;
      return { repo, ref: src.sha || src.ref || null, base };
    }
    if (kind === 'url') {
      const repo = githubRepo(src.url);
      if (!repo) return null;
      return { repo, ref: src.sha || src.ref || null, base: '' };
    }
    return null;
  }

  // Dossiers `<base>/skills/<nom>/SKILL.md` d'un arbre (un seul niveau sous skills/).
  function findSkillDirs(tree, base) {
    const prefix = `${base ? `${base}/` : ''}skills/`;
    const dirs = [];
    for (const path of tree.keys()) {
      if (!path.startsWith(prefix) || !path.endsWith('/SKILL.md')) continue;
      const name = path.slice(prefix.length, -'/SKILL.md'.length);
      if (!name || name.includes('/')) continue;
      dirs.push(prefix + name);
    }
    return dirs.sort();
  }

  async function entryPlan(mk, mktRepo, mktRef, d) {
    const slots = [];
    const deferred = [];
    let ignored = 0;

    for (const plugin of mk.plugins) {
      if (!plugin || typeof plugin !== 'object') {
        ignored++;
        slots.push([]);
        continue;
      }
      const info = sourceInfo(plugin, mktRepo, mktRef);
      if (!info) {
        ignored++;
        slots.push([]);
        continue;
      }
      const rawSkills = plugin.skills;
      const explicit = Array.isArray(rawSkills)
        ? rawSkills
        : typeof rawSkills === 'string' && rawSkills.trim()
          ? [rawSkills]
          : null;
      if (explicit) {
        const items = [];
        for (const value of explicit) {
          const rel = cleanRel(value);
          if (rel === null) continue;
          const dir = joinBase(info.base, rel);
          if (!dir) continue;
          items.push({ dir, repo: info.repo, ref: info.ref, plugin });
        }
        if (!items.length) ignored++;
        slots.push(items);
        continue;
      }
      const slot = { items: [], plugin, info };
      slots.push(slot);
      deferred.push(slot);
    }

    const sameRepo = (info, repo, ref) =>
      info.repo.toLowerCase() === repo.toLowerCase() && (info.ref || 'HEAD') === (ref || 'HEAD');
    const internal = deferred.filter((slot) => sameRepo(slot.info, mktRepo, mktRef));
    const external = deferred.filter((slot) => !sameRepo(slot.info, mktRepo, mktRef));

    if (internal.length) {
      const tree = await treeOf(mktRepo, mktRef, d);
      for (const slot of internal) {
        slot.items = tree
          ? findSkillDirs(tree, slot.info.base).map((dir) => ({
              dir,
              repo: slot.info.repo,
              ref: slot.info.ref,
              plugin: slot.plugin,
            }))
          : [];
        if (!slot.items.length) ignored++;
      }
    }

    if (external.length) {
      const groups = new Map();
      for (const slot of external) {
        const key = `${slot.info.repo.toLowerCase()}@${slot.info.ref || 'HEAD'}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(slot);
      }
      if (groups.size <= MAX_EXT_TREES) {
        const keys = [...groups.keys()];
        const trees = await Promise.all(
          keys.map((key) => {
            const first = groups.get(key)[0].info;
            return treeOf(first.repo, first.ref, d);
          })
        );
        keys.forEach((key, index) => {
          const tree = trees[index];
          for (const slot of groups.get(key)) {
            slot.items = tree
              ? findSkillDirs(tree, slot.info.base).map((dir) => ({
                  dir,
                  repo: slot.info.repo,
                  ref: slot.info.ref,
                  plugin: slot.plugin,
                }))
              : [];
            if (!slot.items.length) ignored++;
          }
        });
      } else {
        for (const slot of external) {
          slot.items = [];
          ignored++;
        }
      }
    }

    const entries = [];
    for (const slot of slots) {
      const items = Array.isArray(slot) ? slot : slot.items;
      for (const item of items) entries.push(item);
    }
    const seen = new Set();
    const unique = [];
    for (const item of entries) {
      const key = `${item.repo.toLowerCase()}@${item.ref || 'HEAD'}:${item.dir}`;
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(item);
    }
    return { entries: unique, ignored };
  }

  async function readSkillMd(entry, d) {
    const folder = entry.dir.split('/').pop() || entry.dir;
    let response;
    try {
      response = await d.fetchFn(rawUrl(entry.repo, entry.ref, `${entry.dir}/SKILL.md`));
    } catch {
      return null;
    }
    if (!response || !response.ok) return null;
    let text;
    try {
      text = await response.text();
    } catch {
      return null;
    }
    const fm = frontmatter(text);
    const rawName = String(fm.name || folder).trim();
    const id = slug(rawName);
    if (!id) return null;
    const plugin = entry.plugin && typeof entry.plugin === 'object' ? entry.plugin : {};
    const pluginName = String(plugin.name || '');
    const pluginTitle = humanTitle(String(plugin.displayName || plugin.name || '')) || pluginName;
    return {
      id,
      name: rawName,
      title: humanTitle(rawName),
      description: cleanSpace(fm.description) || cleanSpace(plugin.description) || '',
      dir: entry.dir,
      repo: entry.repo,
      ref: entry.ref || null,
      plugin: pluginName,
      pluginTitle,
      category: String(plugin.category || ''),
    };
  }

  async function load(source, opts) {
    const d = deps(opts);
    const repo = checkSource(source);
    const ref = source.ref || null;
    const listKey = `fsp-work:mk:list:${repo.toLowerCase()}@${ref || 'HEAD'}`;
    if (!d.force) {
      const cached = cacheRead(d, listKey, LIST_TTL);
      if (cached && Array.isArray(cached.skills)) {
        return {
          name: String(cached.name || repo),
          description: String(cached.description || ''),
          repo,
          ref,
          skills: cached.skills,
          ignored: Number(cached.ignored) || 0,
        };
      }
    }
    const { mk } = await fetchMarketplace({ repo, ref }, d);
    const plan = await entryPlan(mk, repo, ref, d);
    const total = plan.entries.length;
    const skills = [];
    const seenIds = new Set();
    const BATCH = 8;
    for (let i = 0; i < total; i += BATCH) {
      const slice = plan.entries.slice(i, i + BATCH);
      const found = await Promise.all(slice.map((entry) => readSkillMd(entry, d)));
      for (const skill of found) {
        if (!skill || seenIds.has(skill.id)) continue;
        seenIds.add(skill.id);
        skills.push(skill);
      }
      d.onProgress(`Lecture des skills… ${Math.min(total, i + BATCH)}/${total}`);
    }
    const result = {
      name: String(mk.name || repo),
      description: String(mk.description || ''),
      repo,
      ref,
      skills,
      ignored: plan.ignored,
    };
    cacheWrite(d, listKey, {
      name: result.name,
      description: result.description,
      skills,
      ignored: result.ignored,
    });
    return result;
  }

  // --- ZIP stocké (sans compression), comme le constructeur de skills de l'application ------

  const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let value = n;
      for (let k = 0; k < 8; k++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
      table[n] = value >>> 0;
    }
    return table;
  })();

  function crc32(data) {
    let value = 0xffffffff;
    for (let i = 0; i < data.length; i++) value = CRC_TABLE[(value ^ data[i]) & 0xff] ^ (value >>> 8);
    return (value ^ 0xffffffff) >>> 0;
  }

  function makeZip(entries) {
    const encoder = new TextEncoder();
    const now = new Date();
    const time = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
    const date = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

    const dirs = new Set();
    const seen = new Set();
    const files = [];
    for (const entry of entries || []) {
      const path = cleanRel(entry && entry.path);
      if (!path || seen.has(path)) continue;
      seen.add(path);
      const raw = entry.data;
      let data;
      if (raw && typeof raw.length === 'number') data = new Uint8Array(raw);
      else data = new Uint8Array(0);
      files.push({ path, data, dir: false });
      const parts = path.split('/');
      for (let i = 1; i < parts.length; i++) dirs.add(`${parts.slice(0, i).join('/')}/`);
    }
    files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const list = [];
    for (const dir of [...dirs].sort()) list.push({ path: dir, data: new Uint8Array(0), dir: true });
    for (const file of files) list.push(file);

    const prepared = list.map((item) => {
      const name = encoder.encode(item.path);
      const crc = item.dir ? 0 : crc32(item.data);
      return { item, name, crc };
    });
    let size = 22;
    for (const entry of prepared) {
      size += 30 + entry.name.length + entry.item.data.length + 46 + entry.name.length;
    }
    const out = new Uint8Array(size);
    const view = new DataView(out.buffer);
    let offset = 0;
    for (const entry of prepared) {
      const { item, name, crc } = entry;
      entry.local = offset;
      view.setUint32(offset, 0x04034b50, true);
      view.setUint16(offset + 4, 20, true);
      view.setUint16(offset + 6, 0x0800, true);
      view.setUint16(offset + 8, 0, true);
      view.setUint16(offset + 10, time, true);
      view.setUint16(offset + 12, date, true);
      view.setUint32(offset + 14, crc, true);
      view.setUint32(offset + 18, item.data.length, true);
      view.setUint32(offset + 22, item.data.length, true);
      view.setUint16(offset + 26, name.length, true);
      view.setUint16(offset + 28, 0, true);
      out.set(name, offset + 30);
      out.set(item.data, offset + 30 + name.length);
      offset += 30 + name.length + item.data.length;
    }
    const centralStart = offset;
    for (const entry of prepared) {
      const { item, name, crc } = entry;
      view.setUint32(offset, 0x02014b50, true);
      view.setUint16(offset + 4, 20, true);
      view.setUint16(offset + 6, 20, true);
      view.setUint16(offset + 8, 0x0800, true);
      view.setUint16(offset + 10, 0, true);
      view.setUint16(offset + 12, time, true);
      view.setUint16(offset + 14, date, true);
      view.setUint32(offset + 16, crc, true);
      view.setUint32(offset + 20, item.data.length, true);
      view.setUint32(offset + 24, item.data.length, true);
      view.setUint16(offset + 28, name.length, true);
      view.setUint16(offset + 30, 0, true);
      view.setUint16(offset + 32, 0, true);
      view.setUint16(offset + 34, 0, true);
      view.setUint16(offset + 36, 0, true);
      view.setUint32(offset + 38, item.dir ? 0x10 : 0, true);
      view.setUint32(offset + 42, entry.local, true);
      out.set(name, offset + 46);
      offset += 46 + name.length;
    }
    const centralSize = offset - centralStart;
    view.setUint32(offset, 0x06054b50, true);
    view.setUint16(offset + 4, 0, true);
    view.setUint16(offset + 6, 0, true);
    view.setUint16(offset + 8, prepared.length, true);
    view.setUint16(offset + 10, prepared.length, true);
    view.setUint32(offset + 12, centralSize, true);
    view.setUint32(offset + 16, centralStart, true);
    view.setUint16(offset + 20, 0, true);
    return out;
  }

  // --- Préparation d'un skill pour POST /skills ---------------------------------------------

  async function packageSkill(skill, opts) {
    const d = deps(opts);
    if (!skill || typeof skill.dir !== 'string') throw new Error('Skill invalide.');
    const repo = checkSource({ repo: skill.repo, ref: skill.ref });
    const ref = skill.ref || null;
    const dir = cleanRel(skill.dir);
    if (!dir) throw new Error('Skill invalide.');
    const readError = () => new Error('Impossible de lire le SKILL.md de ce skill.');

    let response;
    try {
      response = await d.fetchFn(rawUrl(repo, ref, `${dir}/SKILL.md`));
    } catch {
      response = null;
    }
    if (!response || !response.ok) throw readError();
    let md;
    try {
      md = await response.text();
    } catch {
      throw readError();
    }
    const encoder = new TextEncoder();
    const entries = [{ path: 'SKILL.md', data: encoder.encode(md) }];
    let limited = false;
    let count = 1;

    const tree = await treeOf(repo, ref, d);
    if (tree) {
      const prefix = `${dir}/`;
      const annexes = [];
      let bytes = 0;
      for (const [path, fileSize] of tree.entries()) {
        if (!path.startsWith(prefix)) continue;
        const rel = path.slice(prefix.length);
        if (!rel || rel === 'SKILL.md') continue;
        const parts = rel.split('/');
        if (parts.some((part) => !part || part === '.' || part === '..' || SKIP_NAMES.has(part))) continue;
        const size = Number(fileSize) || 0;
        annexes.push({ rel, size });
        bytes += size;
      }
      annexes.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
      if (annexes.length > MAX_FILES || bytes > MAX_BYTES) {
        limited = true;
      } else {
        const BATCH = 6;
        for (let i = 0; i < annexes.length; i += BATCH) {
          const batch = annexes.slice(i, i + BATCH);
          const datas = await Promise.all(
            batch.map(async (annex) => {
              try {
                const res = await d.fetchFn(rawUrl(repo, ref, `${dir}/${annex.rel}`));
                if (!res || !res.ok) return null;
                const buffer = await res.arrayBuffer();
                return new Uint8Array(buffer);
              } catch {
                return null;
              }
            })
          );
          datas.forEach((data, index) => {
            if (!data) return;
            entries.push({ path: batch[index].rel, data });
            count++;
          });
        }
      }
    }

    const zip = makeZip(entries);
    let blob = zip;
    try {
      blob = new Blob([zip], { type: 'application/zip' });
    } catch {
      blob = zip;
    }
    const filename = `${skill.id || slug(skill.name) || 'skill'}.zip`;
    return { blob, filename, count, limited };
  }

  window.fsWorkMarket = {
    PRESETS,
    FAV_KEY,
    CACHE_PREFIXES,
    parseInput,
    slug,
    humanTitle,
    frontmatter,
    favKey,
    readFavs,
    saveFavs,
    isFav,
    toggleFav,
    sortSkills,
    filterSkills,
    clearCache,
    countSkills,
    repoUrl,
    inspect,
    load,
    packageSkill,
    makeZip,
  };
})();
