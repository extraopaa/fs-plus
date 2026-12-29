// Import des conversations Codex et Claude : liens partagés, transcription, contexte du premier
// message et réponses attendues par l'application : node --test tools/import.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../loader/src/work/import-core.js', import.meta.url), 'utf8');
const window = {};
vm.runInNewContext(source, { window, URL });
const plain = (value) => JSON.parse(JSON.stringify(value));
const I = window.fsWorkImportCore;

test('lien Codex : seuls les liens de partage chatgpt.com/s/cx_… sont acceptés', () => {
  const ok = I.parseCodexLink('  https://chatgpt.com/s/cx_6AA21047E1C88191AE37E18EAA1D6532/ ');
  assert.deepEqual(plain(ok), {
    ok: true,
    shareId: 'cx_6aa21047e1c88191ae37e18eaa1d6532',
    url: 'https://chatgpt.com/s/cx_6aa21047e1c88191ae37e18eaa1d6532',
  });
  assert.equal(I.parseCodexLink('').error, 'empty');
  assert.equal(I.parseCodexLink('bonjour').error, 'invalid');
  assert.equal(I.parseCodexLink('https://chatgpt.com/share/8d523f18-86c8-44af-8002-a5bcf45ffbb5').error, 'unsupported');
  assert.equal(I.parseCodexLink('http://chatgpt.com/s/cx_6aa21047e1c88191ae37e18eaa1d6532').error, 'unsupported');
  assert.equal(I.parseCodexLink('https://example.com/s/cx_6aa21047e1c88191ae37e18eaa1d6532').error, 'unsupported');
  assert.equal(I.parseCodexLink('https://chatgpt.com/s/cx_1234').error, 'unsupported');
  assert.equal(I.parseCodexLink('https://chatgpt.com/s/cx_6aa21047e1c88191ae37e18eaa1d6532/autre').error, 'unsupported');
});

test('transcription Codex : messages utilisateur et réponses de l’agent, sans le raisonnement', () => {
  const thread = {
    title: ' Compare 3D web engine stacks ',
    version: 1,
    turns: [
      {
        durationMs: 1200,
        items: [
          { type: 'userMessage', content: [{ type: 'text', text: ' Compare three.js et babylon ' }] },
          { type: 'reasoning', summary: ['réflexion interne'], content: null },
          { type: 'agentMessage', text: 'Voici la comparaison.', phase: 'final_answer' },
          { type: 'fileChange', changes: [] },
          { type: 'agentMessage', text: '' },
        ],
      },
      {
        durationMs: 800,
        items: [
          { type: 'userMessage', content: [{ type: 'text', text: 'Et pour Godot ?' }] },
          { type: 'agentMessage', text: 'Godot est différent.', phase: 'final_answer' },
        ],
      },
    ],
  };
  const chat = I.codexThreadToChat(thread);
  assert.equal(chat.title, 'Compare 3D web engine stacks');
  assert.deepEqual(plain(chat.messages), [
    { role: 'user', content: 'Compare three.js et babylon' },
    { role: 'assistant', content: 'Voici la comparaison.' },
    { role: 'user', content: 'Et pour Godot ?' },
    { role: 'assistant', content: 'Godot est différent.' },
  ]);
  assert.equal(I.codexThreadToChat({}).title, 'Conversation Codex');
  assert.deepEqual(plain(I.codexThreadToChat({ turns: [] }).messages), []);
});

test('lien Claude : seuls les liens de partage claude.ai/share/<uuid> sont acceptés', () => {
  const ok = I.parseClaudeLink('  https://claude.ai/share/FBE3711D-104F-4478-B1DA-D5875282A971/ ');
  assert.deepEqual(plain(ok), {
    ok: true,
    shareId: 'fbe3711d-104f-4478-b1da-d5875282a971',
    url: 'https://claude.ai/share/fbe3711d-104f-4478-b1da-d5875282a971',
  });
  assert.equal(I.parseClaudeLink('').error, 'empty');
  assert.equal(I.parseClaudeLink('bonjour').error, 'invalid');
  assert.equal(I.parseClaudeLink('https://chatgpt.com/s/cx_6aa21047e1c88191ae37e18eaa1d6532').error, 'unsupported');
  assert.equal(I.parseClaudeLink('http://claude.ai/share/fbe3711d-104f-4478-b1da-d5875282a971').error, 'unsupported');
  assert.equal(I.parseClaudeLink('https://example.com/share/fbe3711d-104f-4478-b1da-d5875282a971').error, 'unsupported');
  assert.equal(I.parseClaudeLink('https://claude.ai/share/fbe3711d104f4478b1dad5875282a971').error, 'unsupported');
  assert.equal(I.parseClaudeLink('https://claude.ai/share/fbe3711d-104f-4478-b1da-d5875282a971/autre').error, 'unsupported');
});

test('transcription Claude : blocs texte des messages humains et de l’assistant, sans outils', () => {
  const snapshot = {
    snapshot_name: ' Snowflake walkthrough ',
    chat_messages: [
      {
        sender: 'human',
        text: '',
        content: [{ type: 'text', text: ' Explique les tables Iceberg ' }],
      },
      {
        sender: 'assistant',
        text: '',
        content: [
          { type: 'thinking', thinking: 'réflexion interne' },
          { type: 'text', text: 'Voici un aperçu.' },
          { type: 'tool_use', name: 'web_fetch', input: null },
          { type: 'tool_result', name: 'web_fetch', content: [] },
          { type: 'text', text: 'Puis le détail.' },
        ],
      },
      { sender: 'human', text: 'Et en SQL ?', content: [] },
      { sender: 'assistant', text: '', content: [{ type: 'thinking', thinking: 'seul' }] },
      { sender: 'system', text: 'ignore', content: [] },
    ],
  };
  const chat = I.claudeSnapshotToChat(snapshot);
  assert.equal(chat.title, 'Snowflake walkthrough');
  assert.deepEqual(plain(chat.messages), [
    { role: 'user', content: 'Explique les tables Iceberg' },
    { role: 'assistant', content: 'Voici un aperçu.\n\nPuis le détail.' },
    { role: 'user', content: 'Et en SQL ?' },
  ]);
  assert.equal(I.claudeSnapshotToChat({}).title, 'Conversation Claude');
  assert.deepEqual(plain(I.claudeSnapshotToChat({ chat_messages: [] }).messages), []);
});

test('premier message : contexte Codex ou Claude puis nouveau message', () => {
  const chat = { title: 'Test', messages: [{ role: 'user', content: 'Salut' }, { role: 'assistant', content: 'Bonjour' }] };
  const seed = I.buildSeed(chat, 'Continue');
  assert.match(seed, /^Conversation importée de Codex « Test »\./);
  assert.match(seed, /<conversation_codex>\nUtilisateur :\nSalut\n\nAssistant :\nBonjour\n<\/conversation_codex>/);
  assert.match(seed, /\n\nNouveau message :\nContinue$/);
  const claude = I.buildSeed({ ...chat, source: 'claude', title: 'Claude Test' }, 'Suite');
  assert.match(claude, /^Conversation importée de Claude « Claude Test »\./);
  assert.match(claude, /<conversation_claude>\nUtilisateur :\nSalut\n\nAssistant :\nBonjour\n<\/conversation_claude>/);
  assert.match(claude, /\n\nNouveau message :\nSuite$/);
  const long = I.buildSeed({ title: 'Long', messages: [{ role: 'user', content: 'a '.repeat(200000) }] }, 'ok');
  assert.match(long, /\[… conversation tronquée …\]/);
  assert.equal(long.length < 92000, true);
});

test('détail local puis fusion avec la conversation du serveur', () => {
  const chat = {
    id: '11111111-2222-4333-8444-555555555555',
    title: 'Ma conversation',
    createdAt: '2026-12-29T10:00:00.000Z',
    lastMessageAt: '2026-12-29T10:00:00.000Z',
    agent: { id: -1007, name: 'GPT-6.2 Sol', model: 'gpt-6.2-sol', modelProvider: 'openai', isDefault: true },
    seeded: false,
    firstMessage: '',
    messages: [
      { id: 'loc-1', role: 'user', content: 'Salut' },
      { id: 'loc-2', role: 'assistant', content: 'Bonjour' },
    ],
  };
  const detail = I.detailOf(chat);
  assert.equal(detail.id, chat.id);
  assert.equal(detail.title, 'Ma conversation');
  assert.equal(detail.agent.id, -1007);
  assert.equal(detail.chatMessages.length, 2);
  assert.equal(detail.chatMessages[0].role, 'user');
  assert.equal(detail.chatMessages[1].role, 'assistant');
  assert.equal(detail.chatMessages[0].chatId, chat.id);
  assert.equal(detail.chatMessages[0].agentId, -1007);
  assert.equal(detail.chatMessages[0].model, 'gpt-6.2-sol');

  const summary = I.summaryOf({ id: chat.id, title: chat.title, createdAt: chat.createdAt, importedAt: '2026-12-29T10:05:00.000Z', seeded: false, agent: chat.agent });
  assert.equal(summary.id, chat.id);
  assert.equal(summary.title, chat.title);
  assert.equal(summary.lastMessageAt, '2026-12-29T10:05:00.000Z');
  assert.equal(summary.agent.id, -1007);
  assert.equal(summary.isPrivate, true);

  // Conversation envoyée : le serveur garde [message de départ, réponse, …].
  const seeded = { ...chat, seeded: true, firstMessage: 'Nouveau message', firstMessageId: 'first-1' };
  const server = {
    id: chat.id,
    projectId: null,
    title: 'Début du message de départ…',
    flags: 1,
    createdAt: '2026-12-29T10:10:00.000Z',
    agent: { id: -1007 },
    chatMessages: [
      { id: 'srv-seed', role: 'user', content: 'Conversation importée de Codex…' },
      { id: 'srv-a1', role: 'assistant', content: 'Réponse 1' },
      { id: 'srv-u2', role: 'user', content: 'Suite' },
      { id: 'srv-a2', role: 'assistant', content: 'Réponse 2' },
    ],
  };
  const merged = I.mergeDetail(seeded, server);
  assert.equal(merged.id, chat.id);
  assert.equal(merged.title, 'Ma conversation');
  assert.equal(merged.flags, 1);
  assert.deepEqual(plain(
    merged.chatMessages.map((m) => m.id)),
    ['loc-1', 'loc-2', 'first-1', 'srv-a1', 'srv-u2', 'srv-a2']
  );
  assert.equal(merged.chatMessages[2].content, 'Nouveau message');
  assert.equal(merged.chatMessages[2].role, 'user');
});
