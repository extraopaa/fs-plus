// Logique pure de l'import des conversations Codex (lien partagé https://chatgpt.com/s/cx_…) :
// lecture du lien, transcription en messages, message de départ pour Work, formes de réponse
// attendues par l'application (détail d'une conversation, résumé pour la liste).
(() => {
  if (window.fsWorkImportCore) return;

  const HOSTS = ['chatgpt.com', 'chat.openai.com'];
  const MAX_MESSAGES = 400;
  const MAX_SEED = 90000;
  const DEFAULT_TITLE = 'Conversation Codex';

  /// Lien de conversation Codex partagée : `{ok:true, shareId, url}` ou `{ok:false, error}`.
  /// `error` vaut `empty` (rien), `unsupported` (autre lien) ou `invalid` (pas une adresse).
  const parseCodexLink = (value) => {
    const raw = String(value ?? '').trim();
    if (!raw) return { ok: false, error: 'empty' };
    let url;
    try {
      url = new URL(raw);
    } catch {
      return { ok: false, error: 'invalid' };
    }
    if (url.protocol !== 'https:') return { ok: false, error: 'unsupported' };
    const host = url.hostname.toLowerCase();
    const match = /^\/s\/(cx_[0-9a-f]{32})$/i.exec(url.pathname.replace(/\/+$/, ''));
    if (!HOSTS.includes(host) || !match) return { ok: false, error: 'unsupported' };
    const shareId = match[1].toLowerCase();
    return { ok: true, shareId, url: `https://${host}/s/${shareId}` };
  };

  /// Texte d'un contenu de message Codex (chaîne ou liste de parties `{type, text}`).
  const contentText = (content) => {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    const parts = [];
    for (const part of content) {
      if (typeof part === 'string') parts.push(part);
      else if (part && typeof part.text === 'string' && (!part.type || part.type === 'text' || part.type === 'input_text' || part.type === 'output_text')) {
        parts.push(part.text);
      }
    }
    return parts.join('\n\n');
  };

  /// Transcription partagée Codex (`{title, turns:[{items}]}`) → `{title, messages:[{role, content}]}`.
  /// Les messages utilisateur et les réponses de l'agent sont gardés ; le raisonnement et les
  /// modifications de fichiers sont ignorés.
  const codexThreadToChat = (thread) => {
    const rawTitle = thread && typeof thread.title === 'string' ? thread.title.trim() : '';
    const title = rawTitle ? rawTitle.slice(0, 200) : DEFAULT_TITLE;
    const messages = [];
    const turns = Array.isArray(thread?.turns) ? thread.turns : [];
    for (const turn of turns) {
      const items = Array.isArray(turn?.items) ? turn.items : [];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        if (item.type === 'userMessage') {
          const text = contentText(item.content).trim();
          if (text) messages.push({ role: 'user', content: text });
        } else if (item.type === 'agentMessage') {
          const text = typeof item.text === 'string' ? item.text.trim() : '';
          if (text) messages.push({ role: 'assistant', content: text });
        }
      }
    }
    return { title, messages: messages.slice(0, MAX_MESSAGES) };
  };

  /// Transcription lisible de la conversation importée.
  const transcript = (messages) =>
    (Array.isArray(messages) ? messages : [])
      .map((m) => `${m.role === 'user' ? 'Utilisateur' : 'Assistant'} :\n${m.content}`)
      .join('\n\n');

  /// Coupe un texte trop long, sans laisser un mot à moitié.
  const clip = (text, max) => {
    if (text.length <= max) return text;
    return `${text.slice(0, max).replace(/\s+\S*$/, '')}\n\n[… conversation tronquée …]`;
  };

  /// Message envoyé au modèle au premier envoi : contexte de la conversation Codex + nouveau message.
  const buildSeed = (chat, message) => {
    const body = clip(transcript(chat?.messages), MAX_SEED);
    const title = String(chat?.title || DEFAULT_TITLE);
    return (
      `Conversation importée de Codex « ${title} ». Reprends-la à partir de mon nouveau message, à la fin.\n\n` +
      `<conversation_codex>\n${body}\n</conversation_codex>\n\n` +
      `Nouveau message :\n${String(message ?? '')}`
    );
  };

  const agentOf = (chat) => {
    const agent = chat?.agent && typeof chat.agent === 'object' ? chat.agent : {};
    return {
      id: Number.isFinite(Number(agent.id)) ? Number(agent.id) : -1001,
      name: typeof agent.name === 'string' ? agent.name : 'GPT',
      model: typeof agent.model === 'string' ? agent.model : 'gpt-6-sol',
      modelProvider: typeof agent.modelProvider === 'string' ? agent.modelProvider : 'openai',
    };
  };

  const messageOf = (chat, message) => {
    const agent = agentOf(chat);
    return {
      id: message.id,
      chatId: chat.id,
      userId: 0,
      agentId: agent.id,
      model: agent.model,
      modelProvider: agent.modelProvider,
      role: message.role === 'assistant' ? 'assistant' : 'user',
      content: String(message.content ?? ''),
      createdAt: chat.createdAt,
    };
  };

  /// Conversation locale → détail attendu par l'application (`GET /chats/<id>`).
  const detailOf = (chat) => {
    const agent = agentOf(chat);
    const messages = Array.isArray(chat?.messages) ? chat.messages : [];
    return {
      id: chat.id,
      projectId: null,
      title: chat.title || DEFAULT_TITLE,
      flags: 65,
      createdAt: chat.createdAt,
      agent: { id: agent.id },
      chatMessages: messages.map((m) => messageOf(chat, m)),
      lastMessageAt: chat.lastMessageAt || chat.createdAt,
    };
  };

  /// Après création de la conversation côté serveur : l'historique importé remplace le message
  /// de départ (premier message du serveur) et le vrai premier message de l'utilisateur est
  /// remis avant les messages suivants.
  const mergeDetail = (chat, server) => {
    const base = detailOf(chat);
    const messages = Array.isArray(server?.chatMessages) ? server.chatMessages : [];
    const first = chat.firstMessage
      ? [messageOf(chat, { id: chat.firstMessageId || `u-${chat.id}`, role: 'user', content: chat.firstMessage })]
      : [];
    const result = { ...server, chatMessages: [...base.chatMessages, ...first, ...messages.slice(1)] };
    result.id = chat.id;
    result.title = chat.title || server.title || DEFAULT_TITLE;
    if (!result.flags) result.flags = 65;
    if (!result.agent || typeof result.agent !== 'object') result.agent = base.agent;
    if (!result.createdAt) result.createdAt = chat.createdAt;
    return result;
  };

  /// Conversation locale → résumé attendu par l'application dans la liste (`GET /chats?…`).
  const summaryOf = (chat) => {
    const agent = agentOf(chat);
    return {
      id: chat.id,
      projectId: null,
      title: chat.title || DEFAULT_TITLE,
      flags: 65,
      isPrivate: true,
      isPinned: false,
      createdAt: chat.createdAt,
      agent: chat.agent && typeof chat.agent === 'object' ? chat.agent : agent,
      lastMessageAt: chat.lastMessageAt || chat.importedAt || chat.createdAt,
      tokenUsage: { promptTokenCount: 0, candidatesTokenCount: 0, totalTokenCount: 0, reasoningTokenCount: 0 },
      sharePermissionFlags: 0,
    };
  };

  window.fsWorkImportCore = { parseCodexLink, codexThreadToChat, transcript, buildSeed, detailOf, mergeDetail, summaryOf };
})();
