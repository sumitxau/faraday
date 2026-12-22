import type {
  LoopbackConfig,
  OllamaGenerateOptions,
  OllamaHealth,
  OllamaModel,
  OllamaModelDetails,
  RunningModel,
  StreamChatCallbacks,
  StreamChatParams,
  StreamChatResult,
} from '../types/chat';

export const DEFAULT_OLLAMA_HOST = '127.0.0.1' as const;
export const DEFAULT_OLLAMA_PORT = 11434;
export const DEFAULT_OLLAMA_BASE_URL = `http://${DEFAULT_OLLAMA_HOST}:${DEFAULT_OLLAMA_PORT}`;

const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);
const THINK_OPEN_TAG = '<think>';
const THINK_CLOSE_TAG = '</think>';

export class OllamaError extends Error {
  readonly status?: number;
  readonly url?: string;

  constructor(message: string, options?: { status?: number; url?: string; cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'OllamaError';
    this.status = options?.status;
    this.url = options?.url;
  }
}

export class LoopbackValidationError extends OllamaError {
  constructor(message: string) {
    super(message);
    this.name = 'LoopbackValidationError';
  }
}

function validatePort(port: number): number {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new LoopbackValidationError(
      `Invalid Ollama port "${String(port)}". Port must be an integer between 1 and 65535.`,
    );
  }
  return port;
}

/**
 * Validates and normalizes an Ollama base URL, strictly permitting only
 * http://127.0.0.1:<port> or http://localhost:<port>.
 */
export function validateLoopbackBaseUrl(input?: string): string {
  const raw = (input ?? DEFAULT_OLLAMA_BASE_URL).trim();
  if (!raw) {
    return DEFAULT_OLLAMA_BASE_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new LoopbackValidationError(`Invalid Ollama URL: "${raw}".`);
  }

  if (parsed.protocol !== 'http:') {
    throw new LoopbackValidationError(
      `Blocked non-HTTP protocol "${parsed.protocol}". Faraday only connects via http:// to loopback.`,
    );
  }

  if (parsed.username || parsed.password) {
    throw new LoopbackValidationError('Credentials in the Ollama URL are not permitted.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!ALLOWED_LOOPBACK_HOSTS.has(hostname)) {
    throw new LoopbackValidationError(
      `Blocked non-loopback host "${parsed.hostname}". Only 127.0.0.1 and localhost are allowed.`,
    );
  }

  if (parsed.search || parsed.hash) {
    throw new LoopbackValidationError('Query strings and hashes are not permitted in the Ollama base URL.');
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  if (normalizedPath !== '') {
    throw new LoopbackValidationError(
      `Unexpected path "${parsed.pathname}" in Ollama base URL. Provide only scheme, loopback host, and port.`,
    );
  }

  const port = parsed.port ? validatePort(Number(parsed.port)) : DEFAULT_OLLAMA_PORT;
  return `http://${hostname}:${port}`;
}

export function buildLoopbackUrl(config: LoopbackConfig = {}): string {
  const host = config.host ?? DEFAULT_OLLAMA_HOST;
  const port = validatePort(config.port ?? DEFAULT_OLLAMA_PORT);
  return validateLoopbackBaseUrl(`http://${host}:${port}`);
}

function endpointUrl(baseUrl: string | undefined, path: string): string {
  const validated = validateLoopbackBaseUrl(baseUrl);
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${validated}${normalizedPath}`;
}

function isRemoteModelRef(name: string): boolean {
  const lower = name.trim().toLowerCase();
  return (
    lower.startsWith('hf.co/') ||
    lower.startsWith('huggingface.co/') ||
    lower.startsWith('registry.') ||
    lower.includes('/')
  );
}

function isCustomAlias(name: string): boolean {
  const lower = name.trim().toLowerCase();
  if (isRemoteModelRef(lower)) {
    return false;
  }
  return lower.startsWith('u-');
}

function compareModels(a: OllamaModel, b: OllamaModel): number {
  const rank = (m: OllamaModel): number => {
    if (m.isRemoteRef) return 2;
    if (isCustomAlias(m.name)) return 0;
    return 1;
  };
  const rankDiff = rank(a) - rank(b);
  if (rankDiff !== 0) return rankDiff;
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
}

interface RawTagModel {
  name?: string;
  model?: string;
  modified_at?: string;
  size?: number;
  digest?: string;
  details?: OllamaModelDetails;
}

interface RawTagsResponse {
  models?: RawTagModel[];
}

interface RawRunningModel {
  name?: string;
  model?: string;
  size?: number;
  size_vram?: number;
  digest?: string;
  expires_at?: string;
  context_length?: number;
  details?: OllamaModelDetails;
}

interface RawPsResponse {
  models?: RawRunningModel[];
}

interface RawChatStreamChunk {
  model?: string;
  created_at?: string;
  message?: {
    role?: string;
    content?: string;
    thinking?: string;
  };
  done?: boolean;
  done_reason?: string;
  error?: string;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_count?: number;
  prompt_eval_duration?: number;
  eval_count?: number;
  eval_duration?: number;
}

async function extractErrorMessage(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `${response.status} ${response.statusText}`.trim();
    try {
      const json = JSON.parse(text) as { error?: unknown };
      if (typeof json.error === 'string' && json.error.trim()) {
        return json.error;
      }
    } catch {
      // Response body was not JSON; fall back to raw text.
    }
    return text.slice(0, 300);
  } catch {
    return `${response.status} ${response.statusText}`.trim();
  }
}

async function fetchLoopback(url: string, init?: RequestInit): Promise<Response> {
  // Double-check the resolved URL immediately before calling fetch.
  const parsed = new URL(url);
  if (parsed.protocol !== 'http:' || !ALLOWED_LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new LoopbackValidationError(`Refused outbound request to non-loopback URL: "${url}".`);
  }

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    throw new OllamaError(
      `Cannot reach local Ollama at ${parsed.origin}. Make sure Ollama is running.`,
      { url, cause: err },
    );
  }

  if (!response.ok) {
    const detail = await extractErrorMessage(response);
    throw new OllamaError(`Ollama request failed (${response.status}): ${detail}`, {
      status: response.status,
      url,
    });
  }

  return response;
}

function getPartialTagSuffixLength(text: string, tag: string): number {
  const maxCheck = Math.min(text.length, tag.length - 1);
  for (let len = maxCheck; len > 0; len--) {
    if (text.endsWith(tag.slice(0, len))) {
      return len;
    }
  }
  return 0;
}

/**
 * Stateful splitter that extracts inline `<think>...</think>` blocks from
 * `message.content` across arbitrary NDJSON chunk boundaries.
 */
class ThinkTagSplitter {
  private inThink = false;
  private buffer = '';

  push(chunk: string): { thinking: string; content: string } {
    if (!chunk) return { thinking: '', content: '' };

    this.buffer += chunk;
    let thinking = '';
    let content = '';

    while (this.buffer.length > 0) {
      if (this.inThink) {
        const closeIdx = this.buffer.indexOf(THINK_CLOSE_TAG);
        if (closeIdx !== -1) {
          thinking += this.buffer.slice(0, closeIdx);
          this.buffer = this.buffer.slice(closeIdx + THINK_CLOSE_TAG.length);
          this.inThink = false;
          continue;
        }
        const hold = getPartialTagSuffixLength(this.buffer, THINK_CLOSE_TAG);
        const emitEnd = this.buffer.length - hold;
        if (emitEnd > 0) {
          thinking += this.buffer.slice(0, emitEnd);
          this.buffer = this.buffer.slice(emitEnd);
        }
        break;
      }

      const openIdx = this.buffer.indexOf(THINK_OPEN_TAG);
      if (openIdx !== -1) {
        content += this.buffer.slice(0, openIdx);
        this.buffer = this.buffer.slice(openIdx + THINK_OPEN_TAG.length);
        this.inThink = true;
        continue;
      }

      const hold = getPartialTagSuffixLength(this.buffer, THINK_OPEN_TAG);
      const emitEnd = this.buffer.length - hold;
      if (emitEnd > 0) {
        content += this.buffer.slice(0, emitEnd);
        this.buffer = this.buffer.slice(emitEnd);
      }
      break;
    }

    return { thinking, content };
  }

  flush(): { thinking: string; content: string } {
    if (!this.buffer) return { thinking: '', content: '' };
    const remaining = this.buffer;
    this.buffer = '';
    return this.inThink
      ? { thinking: remaining, content: '' }
      : { thinking: '', content: remaining };
  }
}

export function sanitizeGenerateOptions(options?: OllamaGenerateOptions): OllamaGenerateOptions | undefined {
  if (!options) return undefined;
  const cleaned: OllamaGenerateOptions = {};
  if (typeof options.temperature === 'number' && Number.isFinite(options.temperature)) {
    cleaned.temperature = options.temperature;
  }
  if (typeof options.num_ctx === 'number' && Number.isFinite(options.num_ctx) && options.num_ctx > 0) {
    cleaned.num_ctx = Math.floor(options.num_ctx);
  }
  if (
    typeof options.num_thread === 'number' &&
    Number.isFinite(options.num_thread) &&
    options.num_thread > 0
  ) {
    cleaned.num_thread = Math.floor(options.num_thread);
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export class OllamaClient {
  private baseUrl: string;

  constructor(baseUrl: string = DEFAULT_OLLAMA_BASE_URL) {
    this.baseUrl = validateLoopbackBaseUrl(baseUrl);
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setBaseUrl(baseUrl: string): string {
    this.baseUrl = validateLoopbackBaseUrl(baseUrl);
    return this.baseUrl;
  }

  async checkHealth(signal?: AbortSignal): Promise<OllamaHealth> {
    const url = endpointUrl(this.baseUrl, '/api/version');
    try {
      const response = await fetchLoopback(url, { method: 'GET', signal });
      const data = (await response.json()) as { version?: string };
      return {
        ok: true,
        baseUrl: this.baseUrl,
        version: typeof data.version === 'string' ? data.version : undefined,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      return {
        ok: false,
        baseUrl: this.baseUrl,
        error: err instanceof Error ? err.message : 'Unable to reach Ollama.',
      };
    }
  }

  async listModels(signal?: AbortSignal): Promise<OllamaModel[]> {
    const url = endpointUrl(this.baseUrl, '/api/tags');
    const response = await fetchLoopback(url, { method: 'GET', signal });
    const data = (await response.json()) as RawTagsResponse;
    const rawModels = Array.isArray(data.models) ? data.models : [];

    return rawModels
      .map((item): OllamaModel => {
        const name = item.name ?? item.model ?? '';
        return {
          name,
          model: item.model ?? name,
          modified_at: item.modified_at ?? '',
          size: typeof item.size === 'number' ? item.size : 0,
          digest: item.digest ?? '',
          details: item.details,
          isRemoteRef: isRemoteModelRef(name),
        };
      })
      .filter((m) => m.name.length > 0)
      .sort(compareModels);
  }

  async getRunningModels(signal?: AbortSignal): Promise<RunningModel[]> {
    const url = endpointUrl(this.baseUrl, '/api/ps');
    const response = await fetchLoopback(url, { method: 'GET', signal });
    const data = (await response.json()) as RawPsResponse;
    const rawModels = Array.isArray(data.models) ? data.models : [];

    return rawModels
      .map((item): RunningModel => {
        const name = item.name ?? item.model ?? '';
        return {
          name,
          model: item.model ?? name,
          size: typeof item.size === 'number' ? item.size : 0,
          sizeVram: typeof item.size_vram === 'number' ? item.size_vram : 0,
          digest: item.digest ?? '',
          expiresAt: item.expires_at ?? '',
          contextLength: typeof item.context_length === 'number' ? item.context_length : undefined,
          details: item.details,
        };
      })
      .filter((m) => m.name.length > 0);
  }

  async unloadModel(model: string, signal?: AbortSignal): Promise<void> {
    const trimmed = model.trim();
    if (!trimmed) {
      throw new OllamaError('Model name is required to unload a model.');
    }
    const url = endpointUrl(this.baseUrl, '/api/generate');
    await fetchLoopback(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: trimmed, keep_alive: 0 }),
      signal,
    });
  }

  async streamChat(params: Omit<StreamChatParams, 'baseUrl'>): Promise<StreamChatResult> {
    const { model, messages, think, options, signal, callbacks } = params;
    const trimmedModel = model.trim();
    if (!trimmedModel) {
      throw new OllamaError('Model name is required to start chat streaming.');
    }

    const url = endpointUrl(this.baseUrl, '/api/chat');
    const body: Record<string, unknown> = {
      model: trimmedModel,
      messages: messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      stream: true,
    };

    if (typeof think === 'boolean') {
      body.think = think;
    }

    const sanitizedOptions = sanitizeGenerateOptions(options);
    if (sanitizedOptions) {
      body.options = sanitizedOptions;
    }

    const response = await fetchLoopback(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });

    if (!response.body) {
      throw new OllamaError('Ollama returned an empty response body.', { url });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const splitter = new ThinkTagSplitter();

    let lineBuffer = '';
    let thinkingAcc = '';
    let contentAcc = '';
    let promptEvalCount = 0;
    let evalCount = 0;
    let evalDuration = 0;
    let totalDuration = 0;
    let doneReason: string | undefined;

    const emitThinking = (delta: string) => {
      if (!delta) return;
      thinkingAcc += delta;
      callbacks?.onThinking?.(delta, thinkingAcc);
    };

    const emitContent = (delta: string) => {
      if (!delta) return;
      contentAcc += delta;
      callbacks?.onContent?.(delta, contentAcc);
    };

    const processLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;

      let chunk: RawChatStreamChunk;
      try {
        chunk = JSON.parse(line) as RawChatStreamChunk;
      } catch {
        throw new OllamaError(`Failed to parse NDJSON chunk from Ollama: ${line.slice(0, 120)}`, {
          url,
        });
      }

      if (typeof chunk.error === 'string' && chunk.error.trim()) {
        throw new OllamaError(chunk.error, { url });
      }

      const message = chunk.message;
      if (message) {
        if (typeof message.thinking === 'string' && message.thinking.length > 0) {
          emitThinking(message.thinking);
        }
        if (typeof message.content === 'string' && message.content.length > 0) {
          const split = splitter.push(message.content);
          emitThinking(split.thinking);
          emitContent(split.content);
        }
      }

      if (chunk.done) {
        if (typeof chunk.prompt_eval_count === 'number') promptEvalCount = chunk.prompt_eval_count;
        if (typeof chunk.eval_count === 'number') evalCount = chunk.eval_count;
        if (typeof chunk.eval_duration === 'number') evalDuration = chunk.eval_duration;
        if (typeof chunk.total_duration === 'number') totalDuration = chunk.total_duration;
        if (typeof chunk.done_reason === 'string') doneReason = chunk.done_reason;
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        lineBuffer += decoder.decode(value, { stream: true });
        const lines = lineBuffer.split('\n');
        lineBuffer = lines.pop() ?? '';

        for (const line of lines) {
          processLine(line);
        }
      }

      lineBuffer += decoder.decode();
      if (lineBuffer.trim()) {
        processLine(lineBuffer);
      }

      const flushed = splitter.flush();
      emitThinking(flushed.thinking);
      emitContent(flushed.content);
    } finally {
      reader.releaseLock();
    }

    const result: StreamChatResult = {
      thinking: thinkingAcc,
      content: contentAcc,
      prompt_eval_count: promptEvalCount,
      eval_count: evalCount,
      eval_duration: evalDuration,
      total_duration: totalDuration,
      done_reason: doneReason,
    };

    callbacks?.onDone?.(result);
    return result;
  }
}

export const defaultOllamaClient = new OllamaClient();

export function checkHealth(baseUrl?: string, signal?: AbortSignal): Promise<OllamaHealth> {
  return new OllamaClient(baseUrl).checkHealth(signal);
}

export function listModels(baseUrl?: string, signal?: AbortSignal): Promise<OllamaModel[]> {
  return new OllamaClient(baseUrl).listModels(signal);
}

export function getRunningModels(baseUrl?: string, signal?: AbortSignal): Promise<RunningModel[]> {
  return new OllamaClient(baseUrl).getRunningModels(signal);
}

export function unloadModel(
  model: string,
  baseUrl?: string,
  signal?: AbortSignal,
): Promise<void> {
  return new OllamaClient(baseUrl).unloadModel(model, signal);
}

export function streamChat(
  params: StreamChatParams,
  legacyCallbacks?: StreamChatCallbacks,
): Promise<StreamChatResult> {
  const { baseUrl, callbacks, ...rest } = params;
  return new OllamaClient(baseUrl).streamChat({
    ...rest,
    callbacks: callbacks ?? legacyCallbacks,
  });
}

export function computeTokensPerSecond(evalCount?: number, evalDurationNs?: number): number | undefined {
  if (!evalCount || !evalDurationNs || evalDurationNs <= 0) return undefined;
  return evalCount / (evalDurationNs / 1e9);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}
