// Contrôle la logique pure de l'indicateur de quota d'usage FranceStudent IA, sans l'application :
//   node --test tools/quota.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../loader/src/work/quota-core.js', import.meta.url), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const Q = sandbox.window.fsWorkQuotaCore;
const plain = (value) => JSON.parse(JSON.stringify(value));
const eq = (actual, expected, msg = '') => assert.deepEqual(plain(actual), expected, msg);

// Réponses réelles relevées sur l'API (28/12/2026).
const NOW = Date.parse('2026-12-28T22:50:00Z');
const RAW_USAGE = {
  rateLimits: [
    {
      type: 'TRANSCRIPT_UPLOAD',
      bucket: 'transcript-upload-user-daily-v1',
      limit: 5,
      used: 0,
      remaining: 5,
      resetAt: '2026-12-29T00:50:31.755305823Z',
      usedPercent: 0.0,
      remainingPercent: 100.0,
    },
    {
      type: 'USER_INVITES',
      bucket: 'user-invite-user-monthly-v1',
      limit: 5,
      used: 0,
      remaining: 5,
      resetAt: '2027-01-27T23:50:31.755397115Z',
      usedPercent: 0.0,
      remainingPercent: 100.0,
    },
  ],
  rateLimitPowerUpActive: false,
  chatBudget: {
    usedPercent: 0.4,
    remainingPercent: 99.6,
    resetAt: '2026-12-29T04:00:00.000027074Z',
    accountingUncertain: false,
    providerShares: [],
  },
};
const RAW_CREDITS = { availableCount: 0, resets: [] };

const CONTEXT = [
  'Caractères du message', '0 / 1 048 576', '5% utilisé', '52,6 k / 1 M jetons', 'Prompt système', '2,9 k',
  "Définitions d'outils", '1,5 k', 'Règles', '681', 'Skills', '735', 'MCP & outils dynamiques', '0',
  'Conversation', '46,8 k', 'Compaction automatique à partir de 367 k jetons',
].join('\n');

test('fenêtre contexte : lecture des chiffres affichés par l’application', () => {
  eq(Q.parseContext(CONTEXT), {
    used: 52600, max: 1000000, chars: [0, 1048576], compactAt: 367000,
    rows: { system: 2900, tools: 1500, rules: 681, skills: 735, mcp: 0, chat: 46800 },
  });
  eq(Q.parseContext(CONTEXT.replaceAll(' ', '\u202f').replace('Caractères\u202fdu\u202fmessage', 'Caractères du message')
    .replace('Prompt\u202fsystème', 'Prompt système').replace("Définitions\u202fd'outils", "Définitions d'outils")).used, 52600);
});

test('fenêtre contexte : incomplète ou inconnue, l’affichage d’origine reste', () => {
  assert.equal(Q.parseContext(''), null);
  assert.equal(Q.parseContext(CONTEXT.replace('Règles', 'Autre')), null);
  assert.equal(Q.contextView(null, 'fr'), null);
});

test('fenêtre contexte : textes simples et marge avant le résumé', () => {
  const view = Q.contextView(Q.parseContext(CONTEXT), 'fr');
  assert.equal(view.percentText, '5 %');
  assert.equal(view.totalText, '52,6 k sur 1 M jetons');
  eq(view.groups.map((g) => [g.key, g.value]), [['chat', 46800], ['system', 3581], ['tools', 1500], ['skills', 735]]);
  assert.match(view.compactText, /^Encore 314 k jetons/);
  assert.equal(view.charsText, '');
  assert.equal(view.level, 'ok');
});

test('constantes et fonctions exportées', () => {
  assert.equal(Q.API, 'https://api.francestudent.org');
  assert.equal(Q.CACHE_KEY, 'fsp-quota:cache');
  for (const fn of [
    'bucketLabel', 'bucketName', 'clampPercent', 'level', 'formatPercent', 'formatDuration',
    'resetText', 'normalizeUsage', 'normalizeCredits', 'otherLimits', 'quotaStatus', 'buildView',
  ]) {
    assert.equal(typeof Q[fn], 'function', fn);
  }
});

test('clampPercent borne les valeurs et écarte les non-nombres', () => {
  assert.equal(Q.clampPercent(0.4), 0.4);
  assert.equal(Q.clampPercent(-5), 0);
  assert.equal(Q.clampPercent(150), 100);
  assert.equal(Q.clampPercent('42'), 42);
  assert.equal(Q.clampPercent(NaN), 0);
  assert.equal(Q.clampPercent(Infinity), 0);
  assert.equal(Q.clampPercent(undefined), 0);
  assert.equal(Q.clampPercent(null), 0);
});

test('level : ok, warn dès 70, danger dès 90', () => {
  assert.equal(Q.level(0), 'ok');
  assert.equal(Q.level(69.9), 'ok');
  assert.equal(Q.level(70), 'warn');
  assert.equal(Q.level(89.9), 'warn');
  assert.equal(Q.level(90), 'danger');
  assert.equal(Q.level(100), 'danger');
  assert.equal(Q.level(NaN), 'ok');
  assert.equal(Q.level(undefined), 'ok');
});

test('formatPercent : une décimale au plus, virgule en français', () => {
  assert.equal(Q.formatPercent(0.4, 'fr'), '0,4 %');
  assert.equal(Q.formatPercent(99.6, 'fr-FR'), '99,6 %');
  assert.equal(Q.formatPercent(100, 'fr'), '100 %');
  assert.equal(Q.formatPercent(0, ''), '0 %');
  assert.equal(Q.formatPercent(0.4, 'en'), '0.4 %');
  assert.equal(Q.formatPercent(99.6, 'en-US'), '99.6 %');
  assert.equal(Q.formatPercent(12.345, 'fr'), '12,3 %');
  assert.equal(Q.formatPercent(250, 'fr'), '100 %');
  assert.equal(Q.formatPercent(NaN, 'fr'), '0 %');
});

test('formatDuration : secondes, minutes, heures et jours', () => {
  assert.equal(Q.formatDuration(0, 'fr'), '');
  assert.equal(Q.formatDuration(-5, 'fr'), '');
  assert.equal(Q.formatDuration(NaN, 'fr'), '');
  assert.equal(Q.formatDuration(500, 'fr'), '1 s');
  assert.equal(Q.formatDuration(45000, 'fr'), '45 s');
  assert.equal(Q.formatDuration(59000, 'en'), '59 s');
  assert.equal(Q.formatDuration(60000, 'fr'), '1 min');
  assert.equal(Q.formatDuration(12 * 60000 + 59000, 'fr'), '12 min');
  assert.equal(Q.formatDuration(3 * 3600000 + 12 * 60000 + 45000, 'fr'), '3 h 12 min');
  assert.equal(Q.formatDuration(5 * 3600000, 'fr'), '5 h');
  assert.equal(Q.formatDuration(5 * 3600000 + 60000, 'en'), '5 h 1 min');
  assert.equal(Q.formatDuration(2 * 86400000 + 3 * 3600000 + 30 * 60000, 'fr'), '2 j 3 h');
  assert.equal(Q.formatDuration(86400000, 'fr'), '1 j');
  assert.equal(Q.formatDuration(86400000, 'en'), '1 d');
  assert.equal(Q.formatDuration(2 * 86400000 + 3 * 3600000, 'en'), '2 d 3 h');
});

test('resetText : bientôt, dans une durée, ou vide', () => {
  assert.equal(Q.resetText('', NOW, 'fr'), '');
  assert.equal(Q.resetText(null, NOW, 'fr'), '');
  assert.equal(Q.resetText('pas une date', NOW, 'fr'), '');
  assert.equal(Q.resetText('2026-12-28T22:49:00Z', NOW, 'fr'), 'Réinitialisation bientôt');
  assert.equal(Q.resetText('2026-12-28T22:50:30Z', NOW, 'fr'), 'Réinitialisation bientôt');
  assert.equal(Q.resetText('2026-12-28T22:51:00Z', NOW, 'fr'), 'Réinitialisation bientôt');
  assert.equal(Q.resetText('2026-12-28T22:51:01Z', NOW, 'fr'), 'Réinitialisation dans 1 min');
  assert.equal(Q.resetText('2026-12-29T04:00:00Z', NOW, 'fr'), 'Réinitialisation dans 5 h 10 min');
  assert.equal(Q.resetText('2026-12-29T04:00:00Z', NOW, 'en'), 'Resets in 5 h 10 min');
  assert.equal(Q.resetText('2026-12-28T22:50:30Z', NOW, 'en'), 'Resets soon');
});

test('bucketLabel : libellés connus FR/EN et repli lisible', () => {
  assert.equal(Q.bucketLabel('transcript-upload-user-daily-v1', 'fr'), 'Transcription audio en texte');
  assert.equal(Q.bucketLabel('transcript-upload-user-daily-v1', 'en'), 'Audio transcription');
  assert.equal(Q.bucketLabel('user-invite-user-monthly-v1', 'fr'), 'Invitations récompensées');
  assert.equal(Q.bucketLabel('image-generation-user-daily-v1', 'fr'), 'Génération d’images');
  assert.equal(Q.bucketLabel('chat-write-user-claude-mythos-v1', 'fr'), 'Limite d’usage chat Claude Fable');
  assert.equal(Q.bucketLabel('chat-write-user-gpt-6-astra-v1', 'en'), 'GPT 6 Astra chat usage limit');
  assert.equal(Q.bucketLabel('mon-bucket-perso-v2', 'fr'), 'mon bucket perso');
  assert.equal(Q.bucketLabel('', 'fr'), '');
  assert.equal(Q.bucketLabel(undefined, 'fr'), '');
});

test('bucketName : noms avec article FR/EN et repli sur le libellé', () => {
  assert.equal(Q.bucketName('api-user-daily-v1', 'fr'), "l'API");
  assert.equal(Q.bucketName('transcript-upload-user-daily-v1', 'fr'), 'la transcription audio');
  assert.equal(Q.bucketName('transcript-upload-user-daily-v1', 'en'), 'audio transcription');
  assert.equal(Q.bucketName('user-invite-user-monthly-v1', 'fr'), 'les invitations récompensées');
  assert.equal(Q.bucketName('image-generation-user-daily-v1', 'fr'), "la génération d'images");
  assert.equal(Q.bucketName('chat-write-user-gemini-v1', 'en'), 'Gemini');
  assert.equal(Q.bucketName('mon-bucket-perso-v2', 'fr'), 'mon bucket perso');
});

test('normalizeUsage : réponse réelle complète', () => {
  const u = Q.normalizeUsage(RAW_USAGE);
  eq(u, {
    chat: {
      usedPercent: 0.4,
      remainingPercent: 99.6,
      resetAt: '2026-12-29T04:00:00.000027074Z',
      estimated: false,
      shares: [],
    },
    limits: [
      {
        bucket: 'transcript-upload-user-daily-v1',
        type: 'TRANSCRIPT_UPLOAD',
        limit: 5,
        used: 0,
        remaining: 5,
        resetAt: '2026-12-29T00:50:31.755305823Z',
        usedPercent: 0,
        remainingPercent: 100,
      },
      {
        bucket: 'user-invite-user-monthly-v1',
        type: 'USER_INVITES',
        limit: 5,
        used: 0,
        remaining: 5,
        resetAt: '2027-01-27T23:50:31.755397115Z',
        usedPercent: 0,
        remainingPercent: 100,
      },
    ],
    powerUp: false,
  });
});

test('normalizeUsage : cas invalides et valeurs de repli', () => {
  assert.equal(Q.normalizeUsage(null), null);
  assert.equal(Q.normalizeUsage('texte'), null);
  assert.equal(Q.normalizeUsage([]), null);
  assert.equal(Q.normalizeUsage({}), null);
  assert.equal(Q.normalizeUsage({ rateLimits: 'non' }), null);

  // chatBudget seul, sans pourcentages : 0 % utilisé.
  const empty = Q.normalizeUsage({ chatBudget: {} });
  eq(empty, {
    chat: { usedPercent: 0, remainingPercent: 100, resetAt: '', estimated: false, shares: [] },
    limits: [],
    powerUp: false,
  });

  // remainingPercent seul → usedPercent calculé.
  const remOnly = Q.normalizeUsage({ chatBudget: { remainingPercent: 75, accountingUncertain: true } });
  assert.equal(remOnly.chat.usedPercent, 25);
  assert.equal(remOnly.chat.remainingPercent, 75);
  assert.equal(remOnly.chat.estimated, true);

  // usedPercent seul → remainingPercent calculé, dépassement borné.
  const usedOnly = Q.normalizeUsage({ chatBudget: { usedPercent: 130 } });
  assert.equal(usedOnly.chat.usedPercent, 100);
  assert.equal(usedOnly.chat.remainingPercent, 0);

  // partages de fournisseurs conservés.
  const shares = [{ provider: 'openai', usedPercent: 12 }];
  const shared = Q.normalizeUsage({ chatBudget: { usedPercent: 10, providerShares: shares }, rateLimitPowerUpActive: true });
  eq(shared.chat.shares, shares);
  assert.equal(shared.powerUp, true);

  // rateLimits seules : chat null, entrées sans bucket ignorées.
  const limitsOnly = Q.normalizeUsage({
    rateLimits: [
      null,
      { limit: 5 },
      { bucket: 'api-user-daily-v1', limit: 100, used: 20 },
      { bucket: 'image-generation-user-daily-v1', limit: 0, used: 2, resetAt: 42 },
    ],
  });
  assert.equal(limitsOnly.chat, null);
  eq(limitsOnly.limits, [
    {
      bucket: 'api-user-daily-v1', type: '', limit: 100, used: 20, remaining: 80, resetAt: '',
      usedPercent: 20, remainingPercent: 80,
    },
    {
      bucket: 'image-generation-user-daily-v1', type: '', limit: 0, used: 2, remaining: 0, resetAt: '',
      usedPercent: 0, remainingPercent: 100,
    },
  ]);
});

test('normalizeCredits : crédits disponibles et boost actif', () => {
  eq(Q.normalizeCredits(RAW_CREDITS, NOW), { available: 0, active: null });
  eq(Q.normalizeCredits({ availableCount: 2, resets: [{ expiresAt: '2027-01-05T00:00:00Z' }] }, NOW), {
    available: 2,
    active: null,
  });
  eq(Q.normalizeCredits({ availableCount: 1, active: { expiresAt: '2027-01-03T12:00:00Z' } }, NOW), {
    available: 1,
    active: { expiresAt: '2027-01-03T12:00:00Z' },
  });
  eq(Q.normalizeCredits({ active: { expiresAt: '2026-12-01T12:00:00Z' } }, NOW), { available: 0, active: null });
  eq(Q.normalizeCredits({ active: { expiresAt: 'pas une date' } }, NOW), { available: 0, active: null });
  eq(Q.normalizeCredits({ active: {} }, NOW), { available: 0, active: null });
  eq(Q.normalizeCredits({ active: true }, NOW), { available: 0, active: { expiresAt: '' } });
  eq(Q.normalizeCredits({ availableCount: -3, resets: [] }, NOW), { available: 0, active: null });
  eq(Q.normalizeCredits(null, NOW), { available: 0, active: null });
  eq(Q.normalizeCredits([], NOW), { available: 0, active: null });
});

test('otherLimits retire seulement la limite horaire du chat', () => {
  const usage = Q.normalizeUsage({
    chatBudget: { usedPercent: 1 },
    rateLimits: [
      { bucket: 'chat-write-user-hourly-v1', limit: 20, used: 3 },
      { bucket: 'chat-write-user-claude-v1', limit: 10, used: 1 },
      { bucket: 'chat-write-user-gemini-v1', limit: 10, used: 0 },
      { bucket: 'transcript-upload-user-daily-v1', limit: 5, used: 0 },
    ],
  });
  eq(Q.otherLimits(usage).map((l) => l.bucket), [
    'chat-write-user-claude-v1',
    'chat-write-user-gemini-v1',
    'transcript-upload-user-daily-v1',
  ]);
  eq(Q.otherLimits(null), []);
  eq(Q.otherLimits({}), []);
});

test('quotaStatus : null sans budget chat, sinon pourcentage et niveau', () => {
  assert.equal(Q.quotaStatus(null, 'fr'), null);
  assert.equal(Q.quotaStatus(Q.normalizeUsage({ rateLimits: [{ bucket: 'api-user-daily-v1', limit: 5, used: 1 }] }), 'fr'), null);

  const u = Q.normalizeUsage(RAW_USAGE);
  eq(Q.quotaStatus(u, 'fr'), { percent: 0.4, level: 'ok', text: '0,4 %' });
  eq(Q.quotaStatus(u, 'en'), { percent: 0.4, level: 'ok', text: '0.4 %' });

  const warn = Q.quotaStatus(Q.normalizeUsage({ chatBudget: { usedPercent: 72.5 } }), 'fr');
  eq(warn, { percent: 72.5, level: 'warn', text: '72,5 %' });
  const danger = Q.quotaStatus(Q.normalizeUsage({ chatBudget: { usedPercent: 95 } }), 'fr');
  eq(danger, { percent: 95, level: 'danger', text: '95 %' });
});

test('buildView : réponse réelle, textes français', () => {
  const usage = Q.normalizeUsage(RAW_USAGE);
  const credits = Q.normalizeCredits(RAW_CREDITS, NOW);
  const v = Q.buildView(usage, credits, NOW, 'fr');
  eq(v, {
    chatTitle: 'Budget chat quotidien (24 h)',
    chatPercent: 0.4,
    chatPercentText: '0,4 % utilisé',
    chatLevel: 'ok',
    chatReset: 'Réinitialisation dans 5 h 10 min',
    chatEstimated: false,
    chatEstimatedText: '',
    notice: null,
    othersTitle: 'Autres limites (2)',
    others: [
      {
        key: 'transcript-upload-user-daily-v1',
        label: 'Transcription audio en texte',
        value: '0 / 5',
        percent: 0,
        level: 'ok',
        reset: '',
        hint: "Vous n'avez pas encore utilisé la transcription audio.",
      },
      {
        key: 'user-invite-user-monthly-v1',
        label: 'Invitations récompensées',
        value: '0 / 5',
        percent: 0,
        level: 'ok',
        reset: '',
        hint: "Vous n'avez pas encore utilisé les invitations récompensées.",
      },
    ],
    creditsText: 'Aucun crédit disponible',
    boostUntil: '',
  });
});

test('buildView : textes anglais', () => {
  const usage = Q.normalizeUsage(RAW_USAGE);
  const credits = Q.normalizeCredits(RAW_CREDITS, NOW);
  const v = Q.buildView(usage, credits, NOW, 'en');
  assert.equal(v.chatTitle, 'Daily chat budget (24 h)');
  assert.equal(v.chatPercentText, '0.4 % used');
  assert.equal(v.chatReset, 'Resets in 5 h 10 min');
  assert.equal(v.othersTitle, 'Other limits (2)');
  assert.equal(v.others[0].label, 'Audio transcription');
  assert.equal(v.others[0].hint, 'You have not used audio transcription yet.');
  assert.equal(v.others[1].hint, 'You have not used rewarded invites yet.');
  assert.equal(v.creditsText, 'No credit available');
});

test('buildView : limites entamées, seuils et restants', () => {
  const usage = Q.normalizeUsage({
    chatBudget: { usedPercent: 91.2, resetAt: '2026-12-28T23:50:00Z', accountingUncertain: true },
    rateLimits: [
      { bucket: 'transcript-upload-user-daily-v1', limit: 5, used: 2, remaining: 3, resetAt: '2026-12-29T00:50:00Z', usedPercent: 40 },
      { bucket: 'api-user-daily-v1', limit: 100, used: 96, remaining: 1, resetAt: '2026-12-29T00:00:00Z', usedPercent: 96 },
      { bucket: 'chat-write-user-hourly-v1', limit: 20, used: 20, remaining: 0, usedPercent: 100 },
      { bucket: 'image-generation-user-daily-v1', limit: 10, used: 7, remaining: 3, resetAt: '2026-12-29T00:00:00Z' },
    ],
  });
  const v = Q.buildView(usage, null, NOW, 'fr');
  assert.equal(v.chatPercentText, '91,2 % utilisé');
  assert.equal(v.chatLevel, 'danger');
  assert.equal(v.chatReset, 'Réinitialisation dans 1 h');
  assert.equal(v.chatEstimated, true);
  assert.equal(v.chatEstimatedText, 'La consommation affichée est une estimation.');
  assert.equal(v.othersTitle, 'Autres limites (3)');
  eq(v.others.map((o) => o.key), ['transcript-upload-user-daily-v1', 'api-user-daily-v1', 'image-generation-user-daily-v1']);
  assert.equal(v.others[0].value, '2 / 5');
  assert.equal(v.others[0].percent, 40);
  assert.equal(v.others[0].level, 'ok');
  assert.equal(v.others[0].hint, '3 restants');
  assert.equal(v.others[0].reset, 'Réinitialisation dans 2 h');
  assert.equal(v.others[1].value, '96 / 100');
  assert.equal(v.others[1].level, 'danger');
  assert.equal(v.others[1].hint, '1 restant');
  assert.equal(v.others[2].percent, 70);
  assert.equal(v.others[2].level, 'warn');
  assert.equal(v.others[2].hint, '3 restants');
  assert.equal(v.creditsText, '');
});

test('buildView : boost actif, notice et crédits', () => {
  const usage = Q.normalizeUsage({ chatBudget: { usedPercent: 10 }, rateLimitPowerUpActive: false });
  const credits = Q.normalizeCredits({ availableCount: 2, active: { expiresAt: '2027-01-03T12:00:00Z' } }, NOW);
  const v = Q.buildView(usage, credits, NOW, 'fr');
  assert.equal(v.notice, 'Vos limites sont temporairement doublées.');
  assert.equal(v.creditsText, '2 crédits disponibles');
  assert.match(v.boostUntil, /^Boost actif jusqu'au .*2027$/);
  assert.match(v.boostUntil, /janvier/);

  const en = Q.buildView(usage, credits, NOW, 'en');
  assert.equal(en.notice, 'Your limits are temporarily doubled.');
  assert.equal(en.creditsText, '2 credits available');
  assert.match(en.boostUntil, /^Boost active until .*2027$/);
  assert.match(en.boostUntil, /January/);

  // Boost actif sans date (active: true) et un seul crédit.
  const u2 = Q.normalizeUsage({ chatBudget: { usedPercent: 10 }, rateLimitPowerUpActive: true });
  const c1 = Q.normalizeCredits({ availableCount: 1, active: true }, NOW);
  const v2 = Q.buildView(u2, c1, NOW, 'fr');
  assert.equal(v2.notice, 'Vos limites sont temporairement doublées.');
  assert.equal(v2.creditsText, '1 crédit disponible');
  assert.equal(v2.boostUntil, 'Boost actif');
  assert.equal(Q.buildView(u2, c1, NOW, 'en').boostUntil, 'Boost active');

  // Boost signalé par l'usage seul, sans réponse de crédits.
  const u3 = Q.normalizeUsage({ chatBudget: { usedPercent: 10 }, rateLimitPowerUpActive: true });
  assert.equal(Q.buildView(u3, null, NOW, 'fr').notice, 'Vos limites sont temporairement doublées.');
  assert.equal(Q.buildView(u3, null, NOW, 'fr').creditsText, '');
  assert.equal(Q.buildView(u3, null, NOW, 'fr').boostUntil, '');
});

test('buildView : sans budget chat, le reste reste affiché', () => {
  const usage = Q.normalizeUsage({ rateLimits: [{ bucket: 'api-user-daily-v1', limit: 5, used: 1, remaining: 4 }] });
  const v = Q.buildView(usage, null, NOW, 'fr');
  eq(v, {
    chatTitle: '',
    chatPercent: 0,
    chatPercentText: '',
    chatLevel: 'ok',
    chatReset: '',
    chatEstimated: false,
    chatEstimatedText: '',
    notice: null,
    othersTitle: 'Autres limites (1)',
    others: [
      {
        key: 'api-user-daily-v1',
        label: 'Limite d’appels API journalière',
        value: '1 / 5',
        percent: 20,
        level: 'ok',
        reset: '',
        hint: '4 restants',
      },
    ],
    creditsText: '',
    boostUntil: '',
  });

  // Aucune autre limite : titre vide.
  const noOthers = Q.normalizeUsage({ chatBudget: { usedPercent: 5 } });
  const v2 = Q.buildView(noOthers, null, NOW, 'fr');
  assert.equal(v2.othersTitle, '');
  eq(v2.others, []);
  assert.equal(v2.chatPercentText, '5 % utilisé');
});

test('buildView : entrée nulle', () => {
  assert.equal(Q.buildView(null, null, NOW, 'fr'), null);
  assert.equal(Q.buildView(undefined, null, NOW, 'en'), null);
});
