import Dexie, { type Table } from 'dexie';
import type {
  ChatMessageRecord,
  ChatRecord,
  ChatStats,
  MessageRole,
  ModelPreset,
  OllamaGenerateOptions,
} from '../types/chat';

export const FARADAY_DB_NAME = 'faraday-db';
export const DEFAULT_CHAT_TITLE = 'New Chat';
export const EXPORT_FORMAT_APP = 'faraday';
export const EXPORT_FORMAT_VERSION = 1;

export const DEFAULT_MODEL_PRESET_VALUES: Omit<ModelPreset, 'model'> = {
  temperature: 0.7,
  numCtx: 4096,
  numThread: 0,
  systemPrompt: '',
  thinkEnabled: true,
};

const VALID_ROLES = new Set<MessageRole>(['system', 'user', 'assistant']);

export interface FaradayExportPayload {
  app: typeof EXPORT_FORMAT_APP;
  version: typeof EXPORT_FORMAT_VERSION;
  exportedAt: string;
  chats: ChatRecord[];
  messages: ChatMessageRecord[];
  modelPresets: ModelPreset[];
}

export interface ImportChatsOptions {
  mode?: 'merge' | 'replace';
}

export interface ImportChatsResult {
  chatsImported: number;
  messagesImported: number;
  presetsImported: number;
}

export class FaradayDatabase extends Dexie {
  chats!: Table<ChatRecord, string>;
  messages!: Table<ChatMessageRecord, number>;
  modelPresets!: Table<ModelPreset, string>;

  constructor(name: string = FARADAY_DB_NAME) {
    super(name);
    this.version(1).stores({
      chats: 'id, title, model, createdAt, updatedAt',
      messages: '++id, chatId, role, createdAt, [chatId+createdAt]',
      modelPresets: 'model',
    });
  }
}

export const db = new FaradayDatabase();

function generateChatId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function autoTitleFromMessage(content: string, maxLength = 56): string {
  const cleaned = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^[#>\-\s*]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return DEFAULT_CHAT_TITLE;
  }

  if (cleaned.length <= maxLength) {
    return cleaned;
  }

  const sliced = cleaned.slice(0, maxLength).trimEnd();
  const lastSpace = sliced.lastIndexOf(' ');
  const cutoff = lastSpace >= Math.floor(maxLength * 0.5) ? sliced.slice(0, lastSpace) : sliced;
  return `${cutoff.replace(/[,.;:!?-]+$/, '')}...`;
}

export async function createChat(model: string, title: string = DEFAULT_CHAT_TITLE): Promise<ChatRecord> {
  const now = Date.now();
  const record: ChatRecord = {
    id: generateChatId(),
    title: title.trim() || DEFAULT_CHAT_TITLE,
    model: model.trim(),
    createdAt: now,
    updatedAt: now,
  };
  await db.chats.add(record);
  return record;
}

export async function getChat(id: string): Promise<ChatRecord | undefined> {
  return db.chats.get(id);
}

export async function listChats(): Promise<ChatRecord[]> {
  return db.chats.orderBy('updatedAt').reverse().toArray();
}

export async function renameChat(id: string, title: string): Promise<ChatRecord | undefined> {
  const trimmed = title.trim();
  if (!trimmed) {
    return db.chats.get(id);
  }
  const now = Date.now();
  const updated = await db.chats.update(id, { title: trimmed, updatedAt: now });
  if (updated === 0) return undefined;
  return db.chats.get(id);
}

export async function updateChatModel(id: string, model: string): Promise<void> {
  const trimmed = model.trim();
  if (!trimmed) return;
  await db.chats.update(id, { model: trimmed, updatedAt: Date.now() });
}

export async function maybeAutoTitleChat(
  chatId: string,
  firstUserMessage: string,
): Promise<string | undefined> {
  const chat = await db.chats.get(chatId);
  if (!chat) return undefined;
  if (chat.title !== DEFAULT_CHAT_TITLE && chat.title.trim() !== '') {
    return chat.title;
  }
  const nextTitle = autoTitleFromMessage(firstUserMessage);
  if (nextTitle === DEFAULT_CHAT_TITLE) {
    return chat.title;
  }
  await db.chats.update(chatId, { title: nextTitle, updatedAt: Date.now() });
  return nextTitle;
}

export async function deleteChat(id: string): Promise<void> {
  await db.transaction('rw', db.chats, db.messages, async () => {
    await db.messages.where('chatId').equals(id).delete();
    await db.chats.delete(id);
  });
}

export async function searchChats(query: string): Promise<ChatRecord[]> {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return listChats();
  }

  const allChats = await listChats();
  const matchedIds = new Set<string>();

  for (const chat of allChats) {
    if (
      chat.title.toLowerCase().includes(normalized) ||
      chat.model.toLowerCase().includes(normalized)
    ) {
      matchedIds.add(chat.id);
    }
  }

  const unmatchedIds = allChats.filter((c) => !matchedIds.has(c.id)).map((c) => c.id);
  if (unmatchedIds.length > 0) {
    const messages = await db.messages.where('chatId').anyOf(unmatchedIds).toArray();
    for (const msg of messages) {
      if (
        msg.content.toLowerCase().includes(normalized) ||
        (msg.thinking && msg.thinking.toLowerCase().includes(normalized))
      ) {
        matchedIds.add(msg.chatId);
      }
    }
  }

  return allChats.filter((c) => matchedIds.has(c.id));
}

export async function addMessage(
  message: Omit<ChatMessageRecord, 'id' | 'createdAt'> & { createdAt?: number },
): Promise<ChatMessageRecord> {
  const record: ChatMessageRecord = {
    chatId: message.chatId,
    role: message.role,
    content: message.content,
    ...(message.thinking !== undefined ? { thinking: message.thinking } : {}),
    ...(message.stats !== undefined ? { stats: message.stats } : {}),
    createdAt: message.createdAt ?? Date.now(),
  };

  const id = await db.transaction('rw', db.chats, db.messages, async () => {
    const insertedId = await db.messages.add(record);
    await db.chats.update(record.chatId, { updatedAt: record.createdAt });
    return insertedId;
  });

  return { ...record, id };
}

export async function updateMessage(
  id: number,
  updates: Partial<Pick<ChatMessageRecord, 'content' | 'thinking' | 'stats'>>,
): Promise<void> {
  await db.messages.update(id, updates);
}

export async function getChatMessages(chatId: string): Promise<ChatMessageRecord[]> {
  const messages = await db.messages.where('chatId').equals(chatId).toArray();
  return messages.sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return (a.id ?? 0) - (b.id ?? 0);
  });
}

export async function deleteMessagesFrom(chatId: string, fromMessageId: number): Promise<void> {
  await db.transaction('rw', db.chats, db.messages, async () => {
    const messages = await getChatMessages(chatId);
    const startIdx = messages.findIndex((m) => m.id === fromMessageId);
    if (startIdx === -1) return;
    const idsToDelete = messages
      .slice(startIdx)
      .map((m) => m.id)
      .filter((id): id is number => typeof id === 'number');
    if (idsToDelete.length > 0) {
      await db.messages.bulkDelete(idsToDelete);
      await db.chats.update(chatId, { updatedAt: Date.now() });
    }
  });
}

export async function clearChatMessages(chatId: string): Promise<void> {
  await db.transaction('rw', db.chats, db.messages, async () => {
    await db.messages.where('chatId').equals(chatId).delete();
    await db.chats.update(chatId, { updatedAt: Date.now() });
  });
}

export function createDefaultModelPreset(model: string): ModelPreset {
  return {
    model,
    ...DEFAULT_MODEL_PRESET_VALUES,
  };
}

export async function getModelPreset(model: string): Promise<ModelPreset> {
  const key = model.trim();
  const defaults = createDefaultModelPreset(key);
  if (!key) return defaults;
  const stored = await db.modelPresets.get(key);
  if (!stored) return defaults;
  return {
    model: key,
    temperature: typeof stored.temperature === 'number' ? stored.temperature : defaults.temperature,
    numCtx: typeof stored.numCtx === 'number' ? stored.numCtx : defaults.numCtx,
    numThread: typeof stored.numThread === 'number' ? stored.numThread : defaults.numThread,
    systemPrompt: typeof stored.systemPrompt === 'string' ? stored.systemPrompt : defaults.systemPrompt,
    thinkEnabled: typeof stored.thinkEnabled === 'boolean' ? stored.thinkEnabled : defaults.thinkEnabled,
  };
}

export async function saveModelPreset(preset: ModelPreset): Promise<ModelPreset> {
  const key = preset.model.trim();
  if (!key) {
    throw new Error('Model name is required to save a preset.');
  }
  const normalized: ModelPreset = {
    model: key,
    temperature: Number.isFinite(preset.temperature)
      ? Math.max(0, Math.min(2, preset.temperature))
      : DEFAULT_MODEL_PRESET_VALUES.temperature,
    numCtx:
      Number.isFinite(preset.numCtx) && preset.numCtx > 0
        ? Math.floor(preset.numCtx)
        : DEFAULT_MODEL_PRESET_VALUES.numCtx,
    numThread:
      Number.isFinite(preset.numThread) && preset.numThread > 0
        ? Math.floor(preset.numThread)
        : 0,
    systemPrompt: typeof preset.systemPrompt === 'string' ? preset.systemPrompt : '',
    thinkEnabled: Boolean(preset.thinkEnabled),
  };
  await db.modelPresets.put(normalized);
  return normalized;
}

export async function deleteModelPreset(model: string): Promise<void> {
  await db.modelPresets.delete(model.trim());
}

export async function listModelPresets(): Promise<ModelPreset[]> {
  return db.modelPresets.orderBy('model').toArray();
}

export function presetToGenerateOptions(preset: ModelPreset): OllamaGenerateOptions {
  return {
    temperature: preset.temperature,
    num_ctx: preset.numCtx,
    ...(preset.numThread > 0 ? { num_thread: preset.numThread } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeStats(value: unknown): ChatStats | undefined {
  if (!isRecord(value)) return undefined;
  const stats: ChatStats = {};
  if (typeof value.promptEvalCount === 'number' && Number.isFinite(value.promptEvalCount)) {
    stats.promptEvalCount = value.promptEvalCount;
  }
  if (typeof value.evalCount === 'number' && Number.isFinite(value.evalCount)) {
    stats.evalCount = value.evalCount;
  }
  if (typeof value.evalDuration === 'number' && Number.isFinite(value.evalDuration)) {
    stats.evalDuration = value.evalDuration;
  }
  if (typeof value.totalDuration === 'number' && Number.isFinite(value.totalDuration)) {
    stats.totalDuration = value.totalDuration;
  }
  if (typeof value.tokensPerSecond === 'number' && Number.isFinite(value.tokensPerSecond)) {
    stats.tokensPerSecond = value.tokensPerSecond;
  }
  if (typeof value.thinkingDurationMs === 'number' && Number.isFinite(value.thinkingDurationMs)) {
    stats.thinkingDurationMs = value.thinkingDurationMs;
  }
  return Object.keys(stats).length > 0 ? stats : undefined;
}

function parseImportPayload(rawJson: string): {
  chats: ChatRecord[];
  messages: ChatMessageRecord[];
  modelPresets: ModelPreset[];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file. Could not parse Faraday chat export.');
  }

  if (!isRecord(parsed)) {
    throw new Error('Invalid export format: expected a JSON object.');
  }

  if (!Array.isArray(parsed.chats) || !Array.isArray(parsed.messages)) {
    throw new Error('Invalid export format: missing "chats" or "messages" arrays.');
  }

  const now = Date.now();
  const chats: ChatRecord[] = [];
  const validChatIds = new Set<string>();

  for (const item of parsed.chats) {
    if (!isRecord(item) || typeof item.id !== 'string' || !item.id.trim()) {
      throw new Error('Invalid chat entry in export: missing string "id".');
    }
    const id = item.id.trim();
    validChatIds.add(id);
    chats.push({
      id,
      title:
        typeof item.title === 'string' && item.title.trim() ? item.title.trim() : DEFAULT_CHAT_TITLE,
      model: typeof item.model === 'string' ? item.model.trim() : '',
      createdAt: typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : now,
      updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : now,
    });
  }

  const messages: ChatMessageRecord[] = [];
  for (const item of parsed.messages) {
    if (!isRecord(item) || typeof item.chatId !== 'string' || !validChatIds.has(item.chatId.trim())) {
      continue;
    }
    const role = item.role as MessageRole;
    if (!VALID_ROLES.has(role) || typeof item.content !== 'string') {
      continue;
    }
    const stats = sanitizeStats(item.stats);
    messages.push({
      chatId: item.chatId.trim(),
      role,
      content: item.content,
      ...(typeof item.thinking === 'string' ? { thinking: item.thinking } : {}),
      ...(stats ? { stats } : {}),
      createdAt: typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : now,
    });
  }

  const modelPresets: ModelPreset[] = [];
  if (Array.isArray(parsed.modelPresets)) {
    for (const item of parsed.modelPresets) {
      if (!isRecord(item) || typeof item.model !== 'string' || !item.model.trim()) {
        continue;
      }
      const key = item.model.trim();
      modelPresets.push({
        model: key,
        temperature:
          typeof item.temperature === 'number' && Number.isFinite(item.temperature)
            ? Math.max(0, Math.min(2, item.temperature))
            : DEFAULT_MODEL_PRESET_VALUES.temperature,
        numCtx:
          typeof item.numCtx === 'number' && Number.isFinite(item.numCtx) && item.numCtx > 0
            ? Math.floor(item.numCtx)
            : DEFAULT_MODEL_PRESET_VALUES.numCtx,
        numThread:
          typeof item.numThread === 'number' && Number.isFinite(item.numThread) && item.numThread > 0
            ? Math.floor(item.numThread)
            : 0,
        systemPrompt: typeof item.systemPrompt === 'string' ? item.systemPrompt : '',
        thinkEnabled:
          typeof item.thinkEnabled === 'boolean'
            ? item.thinkEnabled
            : DEFAULT_MODEL_PRESET_VALUES.thinkEnabled,
      });
    }
  }

  return { chats, messages, modelPresets };
}

export async function exportChatsJson(): Promise<string> {
  const [chats, messages, modelPresets] = await Promise.all([
    db.chats.orderBy('updatedAt').reverse().toArray(),
    db.messages.orderBy('createdAt').toArray(),
    db.modelPresets.orderBy('model').toArray(),
  ]);

  const payload: FaradayExportPayload = {
    app: EXPORT_FORMAT_APP,
    version: EXPORT_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    chats,
    messages,
    modelPresets,
  };

  return JSON.stringify(payload, null, 2);
}

export async function importChatsJson(
  rawJson: string,
  options: ImportChatsOptions = {},
): Promise<ImportChatsResult> {
  const mode = options.mode ?? 'merge';
  const { chats, messages, modelPresets } = parseImportPayload(rawJson);

  await db.transaction('rw', db.chats, db.messages, db.modelPresets, async () => {
    if (mode === 'replace') {
      await db.chats.clear();
      await db.messages.clear();
      await db.modelPresets.clear();
    } else if (chats.length > 0) {
      const chatIds = chats.map((c) => c.id);
      await db.messages.where('chatId').anyOf(chatIds).delete();
    }

    if (chats.length > 0) {
      await db.chats.bulkPut(chats);
    }
    if (messages.length > 0) {
      await db.messages.bulkAdd(messages);
    }
    if (modelPresets.length > 0) {
      await db.modelPresets.bulkPut(modelPresets);
    }
  });

  return {
    chatsImported: chats.length,
    messagesImported: messages.length,
    presetsImported: modelPresets.length,
  };
}

export async function wipeAllData(): Promise<void> {
  await db.transaction('rw', db.chats, db.messages, db.modelPresets, async () => {
    await db.chats.clear();
    await db.messages.clear();
    await db.modelPresets.clear();
  });
}
