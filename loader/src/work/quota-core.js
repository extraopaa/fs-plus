// Logique pure de l'indicateur de quota d'usage FranceStudent IA : normalisation des
// réponses de /user/usage et /user/rate-limit-credits, libellés, pourcentages, durées,
// textes de la pastille et du panneau « Utilisation et limites ».
// Aucun DOM ni stockage : testable seul avec node --test.
(() => {
  const API = 'https://api.francestudent.org';
  const CACHE_KEY = 'fsp-quota:cache';

  // Libellés des compteurs (repris de l'application FranceStudent IA).
  const LABELS = {
    'api-user-daily-v1': { fr: 'Limite d’appels API journalière', en: 'Daily API call limit' },
    'chat-write-user-hourly-v1': { fr: 'Limite d’usage chat', en: 'Chat usage limit' },
    'chat-write-user-claude-v1': { fr: 'Limite d’usage chat Claude', en: 'Claude chat usage limit' },
    'chat-write-user-claude-mythos-v1': { fr: 'Limite d’usage chat Claude Fable', en: 'Claude Fable chat usage limit' },
    'chat-write-user-gpt-6-astra-v1': { fr: 'Limite d’usage chat GPT 6 Astra', en: 'GPT 6 Astra chat usage limit' },
    'chat-write-user-gemini-v1': { fr: 'Limite d’usage chat Gemini', en: 'Gemini chat usage limit' },
    'image-generation-user-daily-v1': { fr: 'Génération d’images', en: 'Image generation' },
    'transcript-upload-user-daily-v1': { fr: 'Transcription audio en texte', en: 'Audio transcription' },
    'user-invite-user-monthly-v1': { fr: 'Invitations récompensées', en: 'Rewarded invites' },
  };

  // Noms avec article pour « Vous n'avez pas encore utilisé {name}. ».
  const NAMES = {
    'api-user-daily-v1': { fr: "l'API", en: 'the API' },
    'chat-write-user-hourly-v1': { fr: 'le chat', en: 'chat' },
    'chat-write-user-claude-v1': { fr: 'Claude', en: 'Claude' },
    'chat-write-user-claude-mythos-v1': { fr: 'Fable', en: 'Fable' },
    'chat-write-user-gpt-6-astra-v1': { fr: 'GPT 6 Astra', en: 'GPT 6 Astra' },
    'chat-write-user-gemini-v1': { fr: 'Gemini', en: 'Gemini' },
    'image-generation-user-daily-v1': { fr: "la génération d'images", en: 'image generation' },
    'transcript-upload-user-daily-v1': { fr: 'la transcription audio', en: 'audio transcription' },
    'user-invite-user-monthly-v1': { fr: 'les invitations récompensées', en: 'rewarded invites' },
  };

  const isEn = (lang) => String(lang || '').toLowerCase().startsWith('en');

  const num = (value, fallback = 0) => {
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? n : fallback;
  };

  const clampPercent = (n) => {
    const v = typeof n === 'number' ? n : Number(n);
    if (!Number.isFinite(v)) return 0;
    return Math.max(0, Math.min(100, v));
  };

  const bucketLabel = (bucket, lang) => {
    const key = String(bucket || '');
    const entry = LABELS[key];
    if (entry) return isEn(lang) ? entry.en : entry.fr;
    return key.replace(/-v\d+$/, '').replace(/[-_]+/g, ' ').trim();
  };

  const bucketName = (bucket, lang) => {
    const key = String(bucket || '');
    const entry = NAMES[key];
    if (entry) return isEn(lang) ? entry.en : entry.fr;
    return bucketLabel(key, lang);
  };

  // Seuils de couleur : vert, orange dès 70 % utilisés, rouge dès 90 %.
  const level = (usedPercent) => {
    const v = typeof usedPercent === 'number' ? usedPercent : Number(usedPercent);
    if (!Number.isFinite(v)) return 'ok';
    if (v >= 90) return 'danger';
    if (v >= 70) return 'warn';
    return 'ok';
  };

  const formatPercent = (n, lang) => {
    const v = clampPercent(n);
    const nf = new Intl.NumberFormat(isEn(lang) ? 'en-US' : 'fr-FR', { maximumFractionDigits: 1 });
    return `${nf.format(v)} %`;
  };

  // Durée compacte : « 45 s », « 12 min », « 5 h 12 min », « 2 j 3 h » (EN : « 2 d 3 h »).
  const formatDuration = (ms, lang) => {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '';
    const en = isEn(lang);
    if (ms < 60000) return `${Math.max(1, Math.floor(ms / 1000))} s`;
    const total = Math.floor(ms / 60000);
    const days = Math.floor(total / 1440);
    const hours = Math.floor((total % 1440) / 60);
    const mins = total % 60;
    if (days > 0) return `${days} ${en ? 'd' : 'j'}${hours ? ` ${hours} h` : ''}`;
    if (hours > 0) return `${hours} h${mins ? ` ${mins} min` : ''}`;
    return `${mins} min`;
  };

  // « Réinitialisation dans 5 h 12 min », « Réinitialisation bientôt » ou ''.
  const resetText = (resetAt, now, lang) => {
    if (!resetAt || typeof resetAt !== 'string') return '';
    const at = new Date(resetAt).getTime();
    if (!Number.isFinite(at)) return '';
    const base = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
    const diff = at - base;
    const en = isEn(lang);
    if (diff <= 60000) return en ? 'Resets soon' : 'Réinitialisation bientôt';
    return `${en ? 'Resets in' : 'Réinitialisation dans'} ${formatDuration(diff, lang)}`;
  };

  // Réponse de GET /user/usage → { chat, limits, powerUp } ou null si inexploitable.
  const normalizeUsage = (raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

    let chat = null;
    const cb = raw.chatBudget;
    if (cb && typeof cb === 'object' && !Array.isArray(cb)) {
      const usedRaw = Number(cb.usedPercent);
      const remRaw = Number(cb.remainingPercent);
      let used;
      let remaining;
      if (Number.isFinite(usedRaw)) {
        used = clampPercent(usedRaw);
        remaining = Number.isFinite(remRaw) ? clampPercent(remRaw) : clampPercent(100 - used);
      } else if (Number.isFinite(remRaw)) {
        remaining = clampPercent(remRaw);
        used = clampPercent(100 - remaining);
      } else {
        used = 0;
        remaining = 100;
      }
      chat = {
        usedPercent: used,
        remainingPercent: remaining,
        resetAt: typeof cb.resetAt === 'string' ? cb.resetAt : '',
        estimated: Boolean(cb.accountingUncertain),
        shares: Array.isArray(cb.providerShares) ? cb.providerShares : [],
      };
    }

    const limits = [];
    if (Array.isArray(raw.rateLimits)) {
      for (const item of raw.rateLimits) {
        if (!item || typeof item !== 'object' || typeof item.bucket !== 'string' || !item.bucket) continue;
        const limit = Math.max(0, num(item.limit, 0));
        const used = Math.max(0, num(item.used, 0));
        const remaining = Math.max(0, num(item.remaining, limit - used));
        const up = num(item.usedPercent, limit ? (used / limit) * 100 : 0);
        const rp = num(item.remainingPercent, 100 - up);
        limits.push({
          bucket: item.bucket,
          type: typeof item.type === 'string' ? item.type : '',
          limit,
          used,
          remaining,
          resetAt: typeof item.resetAt === 'string' ? item.resetAt : '',
          usedPercent: clampPercent(up),
          remainingPercent: clampPercent(rp),
        });
      }
    }

    if (!chat && limits.length === 0) return null;
    return { chat, limits, powerUp: Boolean(raw.rateLimitPowerUpActive) };
  };

  // Réponse de GET /user/rate-limit-credits → { available, active } (boosts de limites).
  const normalizeCredits = (raw, now) => {
    const out = { available: 0, active: null };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    const base = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
    const avail = Math.floor(num(raw.availableCount, 0));
    out.available = avail > 0 ? avail : 0;
    const a = raw.active;
    if (a === true) {
      out.active = { expiresAt: '' };
    } else if (a && typeof a === 'object' && !Array.isArray(a) && typeof a.expiresAt === 'string' && a.expiresAt) {
      const at = new Date(a.expiresAt).getTime();
      if (Number.isFinite(at) && at > base) out.active = { expiresAt: a.expiresAt };
    }
    return out;
  };

  // Limites affichées sous « Autres limites » : tout sauf la limite horaire du chat,
  // remplacée par le budget chat quotidien.
  const otherLimits = (usage) => {
    if (!usage || !Array.isArray(usage.limits)) return [];
    return usage.limits.filter((l) => l && l.bucket !== 'chat-write-user-hourly-v1');
  };

  // Valeur de la pastille : pourcentage utilisé du budget chat.
  const quotaStatus = (usage, lang) => {
    if (!usage || !usage.chat) return null;
    const percent = clampPercent(usage.chat.usedPercent);
    return { percent, level: level(percent), text: formatPercent(percent, lang) };
  };

  // Textes prêts à afficher dans le panneau « Utilisation et limites ».
  const buildView = (usage, credits, now, lang) => {
    if (!usage || typeof usage !== 'object') return null;
    const en = isEn(lang);
    const base = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();

    const hasChat = Boolean(usage.chat);
    const p = hasChat ? clampPercent(usage.chat.usedPercent) : 0;

    const others = otherLimits(usage).map((l) => {
      const up = clampPercent(l.usedPercent);
      const used = Math.max(0, num(l.used, 0));
      const remaining = Math.max(0, num(l.remaining, 0));
      const rem = Math.round(remaining);
      let hint;
      if (used <= 0) {
        hint = en
          ? `You have not used ${bucketName(l.bucket, lang)} yet.`
          : `Vous n'avez pas encore utilisé ${bucketName(l.bucket, lang)}.`;
      } else {
        hint = en ? `${rem} left` : `${rem} restant${rem >= 2 ? 's' : ''}`;
      }
      return {
        key: l.bucket,
        label: bucketLabel(l.bucket, lang),
        value: `${Math.round(used)} / ${Math.round(Math.max(0, num(l.limit, 0)))}`,
        percent: up,
        level: level(up),
        reset: used <= 0 ? '' : resetText(l.resetAt, base, lang),
        hint,
      };
    });

    let creditsText = '';
    let boostUntil = '';
    const c = credits && typeof credits === 'object' ? credits : null;
    if (c) {
      const n = Math.max(0, Math.floor(num(c.available, 0)));
      if (en) creditsText = n === 0 ? 'No credit available' : n === 1 ? '1 credit available' : `${n} credits available`;
      else creditsText = n === 0 ? 'Aucun crédit disponible' : n === 1 ? '1 crédit disponible' : `${n} crédits disponibles`;
      if (c.active) {
        const exp = typeof c.active.expiresAt === 'string' ? c.active.expiresAt : '';
        const at = exp ? new Date(exp).getTime() : NaN;
        let date = '';
        if (exp && Number.isFinite(at)) {
          try {
            date = new Intl.DateTimeFormat(en ? 'en-US' : 'fr-FR', {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            }).format(new Date(at));
          } catch {
            date = '';
          }
        }
        if (date) boostUntil = en ? `Boost active until ${date}` : `Boost actif jusqu'au ${date}`;
        else boostUntil = en ? 'Boost active' : 'Boost actif';
      }
    }

    const boosted = Boolean(usage.powerUp) || Boolean(credits && credits.active);
    const notice = boosted
      ? en
        ? 'Your limits are temporarily doubled.'
        : 'Vos limites sont temporairement doublées.'
      : null;

    return {
      chatTitle: hasChat ? (en ? 'Daily chat budget (24 h)' : 'Budget chat quotidien (24 h)') : '',
      chatPercent: p,
      chatPercentText: hasChat ? `${formatPercent(p, lang)}${en ? ' used' : ' utilisé'}` : '',
      chatLevel: hasChat ? level(p) : 'ok',
      chatReset: hasChat ? resetText(usage.chat.resetAt, base, lang) : '',
      chatEstimated: hasChat ? Boolean(usage.chat.estimated) : false,
      chatEstimatedText: hasChat && usage.chat.estimated
        ? en
          ? 'Displayed usage is an estimate.'
          : 'La consommation affichée est une estimation.'
        : '',
      notice,
      othersTitle: others.length
        ? en
          ? `Other limits (${others.length})`
          : `Autres limites (${others.length})`
        : '',
      others,
      creditsText,
      boostUntil,
    };
  };

  // --- Fenêtre « contexte » de l'application (jetons de la conversation) -------------------------

  const NUMBER = '\\d+(?:[ \\u00a0\\u202f.,]\\d+)*(?:[ \\u00a0\\u202f]?[kKMG](?![a-zà-ÿ]))?';

  /// « 52,6 k » → 52600, « 1 M » → 1000000, « 1 048 576 » → 1048576. NaN si illisible.
  const parseAmount = (text) => {
    const m = /^([\d\s.,]+?)\s*([kKMG])?$/.exec(String(text ?? '').trim());
    if (!m) return NaN;
    if (!m[2]) return Number(m[1].replace(/[\s.,]/g, ''));
    const value = Number(m[1].replace(/\s/g, '').replace(',', '.'));
    return Math.round(value * { k: 1e3, m: 1e6, g: 1e9 }[m[2].toLowerCase()]);
  };

  const formatAmount = (n, lang) => {
    const nf = (v, digits) => new Intl.NumberFormat(isEn(lang) ? 'en-US' : 'fr-FR', { maximumFractionDigits: digits }).format(v);
    if (n >= 1e6) return `${nf(n / 1e6, 1)} M`;
    if (n >= 1e3) return `${nf(n / 1e3, n >= 1e5 ? 0 : 1)} k`;
    return nf(n, 0);
  };

  /// Lit le texte de la fenêtre de l'application (une ligne par élément). Null si elle n'est pas
  /// reconnue en entier : l'affichage d'origine reste alors en place.
  const parseContext = (text) => {
    const src = String(text ?? '');
    const pair = (before, after = '') => {
      const m = new RegExp(`${before}(${NUMBER})\\s*\\/\\s*(${NUMBER})${after}`, 'i').exec(src);
      return m ? [parseAmount(m[1]), parseAmount(m[2])] : null;
    };
    const row = (label) => {
      const m = new RegExp(`^\\s*(?:${label})\\s*(${NUMBER})\\s*$`, 'im').exec(src);
      return m ? parseAmount(m[1]) : null;
    };
    const tokens = pair('', '\\s*(?:jetons|tokens)');
    const chars = pair('(?:Caractères du message|Message characters|Characters in message)\\s*');
    const rows = {
      system: row('Prompt système|System prompt'),
      tools: row("Définitions d['’]outils|Tool definitions"),
      rules: row('Règles|Rules'),
      skills: row('Skills'),
      mcp: row('MCP[^\\n\\d]*'),
      chat: row('Conversation'),
    };
    if (!tokens || !(tokens[1] > 0) || Object.values(rows).some((v) => !Number.isFinite(v))) return null;
    const limit = new RegExp(`compact[^\\n]*?(${NUMBER})\\s*(?:jetons|tokens)`, 'i').exec(src);
    const compactAt = limit ? parseAmount(limit[1]) : null;
    return { used: tokens[0], max: tokens[1], chars, rows, compactAt: compactAt > 0 ? compactAt : null };
  };

  /// Textes simples de la fenêtre : total, quatre groupes, marge avant le résumé automatique.
  const contextView = (ctx, lang) => {
    if (!ctx) return null;
    const en = isEn(lang);
    const amount = (n) => formatAmount(n, lang);
    const percent = clampPercent((ctx.used / ctx.max) * 100);
    const group = (key, label, hint, value) => ({
      key,
      label,
      hint,
      value,
      text: amount(value),
      percent: clampPercent((value / ctx.max) * 100),
    });
    const r = ctx.rows;
    const left = ctx.compactAt ? ctx.compactAt - ctx.used : 0;
    return {
      title: en ? 'Conversation memory' : 'Mémoire de la conversation',
      percent,
      percentText: `${Math.round(percent)} %`,
      totalText: en ? `${amount(ctx.used)} of ${amount(ctx.max)} tokens` : `${amount(ctx.used)} sur ${amount(ctx.max)} jetons`,
      level: level(ctx.compactAt ? (ctx.used / ctx.compactAt) * 100 : percent),
      groups: [
        group('chat', en ? 'Your conversation' : 'Ta conversation', en ? 'messages, files, actions' : 'messages, fichiers, actions', r.chat),
        group('system', en ? 'AI instructions' : "Consignes de l'IA", en ? 'system prompt, rules' : 'prompt système, règles', r.system + r.rules),
        group('tools', en ? 'Tools' : 'Outils', en ? 'definitions, MCP' : 'définitions, MCP', r.tools + r.mcp),
        group('skills', 'Skills', en ? 'saved instructions' : 'instructions enregistrées', r.skills),
      ],
      compactPercent: ctx.compactAt ? clampPercent((ctx.compactAt / ctx.max) * 100) : null,
      compactText: !ctx.compactAt
        ? ''
        : left > 0
   ? en
     ? `${amount(left)} tokens left before older messages are summarized automatically.`
            : `Encore ${amount(left)} jetons avant que les anciens messages soient résumés automatiquement.`
   : en
            ? 'Older messages will be summarized automatically.'
     : 'Les anciens messages vont être résumés automatiquement.',
      charsText:
        ctx.chars && ctx.chars[0] > 0
          ? en
     ? `Message being written: ${amount(ctx.chars[0])} of ${amount(ctx.chars[1])} characters`
            : `Message en cours : ${amount(ctx.chars[0])} sur ${amount(ctx.chars[1])} caractères`
          : '',
    };
  };

  window.fsWorkQuotaCore = {
    parseAmount,
    formatAmount,
    parseContext,
    contextView,
    API,
    CACHE_KEY,
    bucketLabel,
    bucketName,
    clampPercent,
    level,
    formatPercent,
    formatDuration,
    resetText,
    normalizeUsage,
    normalizeCredits,
    otherLimits,
    quotaStatus,
    buildView,
  };
})();
