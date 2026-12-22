import type { LoopbackConfig } from '../types/chat';
import {
  buildLoopbackUrl,
  DEFAULT_OLLAMA_HOST,
  DEFAULT_OLLAMA_PORT,
} from './ollama';

export const OLLAMA_SETTINGS_KEY = 'faraday-ollama-settings';
export const LAST_MODEL_STORAGE_KEY = 'faraday-last-model';

export interface OllamaSettings {
  host: '127.0.0.1' | 'localhost';
  port: number;
}

export const DEFAULT_OLLAMA_SETTINGS: OllamaSettings = {
  host: DEFAULT_OLLAMA_HOST,
  port: DEFAULT_OLLAMA_PORT,
};

function sanitizeSettings(raw: unknown): OllamaSettings {
  if (typeof raw !== 'object' || raw === null) {
    return { ...DEFAULT_OLLAMA_SETTINGS };
  }
  const candidate = raw as Partial<OllamaSettings>;
  const host = candidate.host === 'localhost' ? 'localhost' : '127.0.0.1';
  const port =
    typeof candidate.port === 'number' &&
    Number.isInteger(candidate.port) &&
    candidate.port >= 1 &&
    candidate.port <= 65535
      ? candidate.port
      : DEFAULT_OLLAMA_PORT;
  return { host, port };
}

export function getOllamaSettings(): OllamaSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_OLLAMA_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(OLLAMA_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_OLLAMA_SETTINGS };
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_OLLAMA_SETTINGS };
  }
}

export function saveOllamaSettings(config: LoopbackConfig): OllamaSettings {
  const sanitized = sanitizeSettings(config);
  // Validate strictly via the loopback URL builder before persisting.
  buildLoopbackUrl(sanitized);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(OLLAMA_SETTINGS_KEY, JSON.stringify(sanitized));
    } catch {
      // Ignore storage quota or privacy-mode errors.
    }
  }
  return sanitized;
}

export function getOllamaBaseUrl(settings: OllamaSettings = getOllamaSettings()): string {
  return buildLoopbackUrl(settings);
}

export function getLastSelectedModel(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(LAST_MODEL_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveLastSelectedModel(model: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_MODEL_STORAGE_KEY, model);
  } catch {
    // Ignore storage errors.
  }
}
