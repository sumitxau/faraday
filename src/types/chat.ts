export type MessageRole = 'system' | 'user' | 'assistant';

export interface OllamaChatMessage {
  role: MessageRole;
  content: string;
  thinking?: string;
}

export interface ChatStats {
  promptEvalCount?: number;
  evalCount?: number;
  /** Total generation duration in nanoseconds, matching Ollama's API. */
  evalDuration?: number;
  totalDuration?: number;
  /** Computed tokens per second (evalCount / (evalDuration / 1e9)). */
  tokensPerSecond?: number;
  /** Elapsed thinking time in milliseconds, when thinking tokens were streamed. */
  thinkingDurationMs?: number;
}

export interface ChatRecord {
  id: string;
  title: string;
  model: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessageRecord {
  id?: number;
  chatId: string;
  role: MessageRole;
  thinking?: string;
  content: string;
  stats?: ChatStats;
  createdAt: number;
}

export interface ModelPreset {
  model: string;
  temperature: number;
  numCtx: number;
  numThread: number;
  systemPrompt: string;
  thinkEnabled: boolean;
}

export interface OllamaModelDetails {
  parent_model?: string;
  format?: string;
  family?: string;
  families?: string[];
  parameter_size?: string;
  quantization_level?: string;
}

export interface OllamaModel {
  name: string;
  model: string;
  modified_at: string;
  size: number;
  digest: string;
  details?: OllamaModelDetails;
  /** True for raw registry/HuggingFace refs like hf.co/... that sort below local aliases. */
  isRemoteRef: boolean;
}

export interface RunningModel {
  name: string;
  model: string;
  size: number;
  sizeVram: number;
  digest: string;
  expiresAt: string;
  contextLength?: number;
  details?: OllamaModelDetails;
}

export interface OllamaHealth {
  ok: boolean;
  baseUrl: string;
  version?: string;
  error?: string;
}

export interface OllamaGenerateOptions {
  temperature?: number;
  num_ctx?: number;
  num_thread?: number;
}

export interface StreamChatCallbacks {
  onThinking?: (delta: string, accumulated: string) => void;
  onContent?: (delta: string, accumulated: string) => void;
  onDone?: (result: StreamChatResult) => void;
}

export interface StreamChatParams {
  model: string;
  messages: OllamaChatMessage[];
  think?: boolean;
  options?: OllamaGenerateOptions;
  signal?: AbortSignal;
  baseUrl?: string;
  callbacks?: StreamChatCallbacks;
}

export interface StreamChatResult {
  thinking: string;
  content: string;
  prompt_eval_count: number;
  eval_count: number;
  eval_duration: number;
  total_duration: number;
  done_reason?: string;
}

export interface LoopbackConfig {
  host?: '127.0.0.1' | 'localhost';
  port?: number;
}

export type ThemeId = 'paper-light' | 'carbon-dark' | 'mono-terminal';
