import { formatBytes } from './ollama';

export const ALLOWED_ATTACHMENT_EXTENSIONS = [
  '.txt',
  '.md',
  '.py',
  '.ts',
  '.js',
  '.json',
  '.log',
] as const;

export const ALLOWED_ATTACHMENT_ACCEPT = ALLOWED_ATTACHMENT_EXTENSIONS.join(',');
export const MAX_FILE_ATTACHMENT_BYTES = 1024 * 1024; // 1 MB
export const MAX_TAB_TEXT_CHARS = 24_000;

export interface AttachedContextChip {
  id: string;
  kind: 'tab' | 'file';
  label: string;
  subtitle?: string;
  content: string;
  charCount: number;
  truncated?: boolean;
}

const RESTRICTED_URL_PREFIXES = [
  'chrome://',
  'chrome-extension://',
  'brave://',
  'edge://',
  'about:',
  'devtools://',
  'view-source:',
  'moz-extension://',
];

function createChipId(prefix: 'tab' | 'file'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function isAllowedAttachmentFile(file: File): boolean {
  const lower = file.name.trim().toLowerCase();
  return ALLOWED_ATTACHMENT_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

export function readLocalTextFile(
  file: File,
  maxBytes: number = MAX_FILE_ATTACHMENT_BYTES,
): Promise<AttachedContextChip> {
  return new Promise((resolve, reject) => {
    if (!isAllowedAttachmentFile(file)) {
      reject(
        new Error(
          `Unsupported file "${file.name}". Allowed: ${ALLOWED_ATTACHMENT_EXTENSIONS.join(', ')}.`,
        ),
      );
      return;
    }

    if (file.size > maxBytes) {
      reject(
        new Error(
          `File "${file.name}" (${formatBytes(file.size)}) exceeds the ${formatBytes(maxBytes)} local limit.`,
        ),
      );
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      resolve({
        id: createChipId('file'),
        kind: 'file',
        label: file.name,
        subtitle: formatBytes(file.size),
        content,
        charCount: content.length,
      });
    };

    reader.onerror = () => {
      reject(new Error(`Failed to read local file "${file.name}".`));
    };

    reader.readAsText(file);
  });
}

interface ExtractedTabResult {
  title: string;
  url: string;
  text: string;
  truncated: boolean;
}

/**
 * Extracts readable text from the active browser tab STRICTLY on demand
 * when the user clicks "Attach Current Tab". Never auto-runs or scrapes.
 */
export async function extractCurrentTabContext(
  maxChars: number = MAX_TAB_TEXT_CHARS,
): Promise<AttachedContextChip> {
  const extApi = browser as unknown as {
    tabs?: {
      query: (queryInfo: { active: boolean; currentWindow: boolean }) => Promise<
        Array<{ id?: number; title?: string; url?: string }>
      >;
    };
    scripting?: {
      executeScript: <TResult, TArgs extends unknown[]>(injection: {
        target: { tabId: number };
        func: (...args: TArgs) => TResult;
        args: TArgs;
      }) => Promise<Array<{ result?: TResult }>>;
    };
  };

  if (!extApi.tabs?.query || !extApi.scripting?.executeScript) {
    throw new Error('Tab attachment requires the extension tabs and scripting APIs.');
  }

  const tabs = await extApi.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs[0];
  if (!activeTab || typeof activeTab.id !== 'number') {
    throw new Error('No active browser tab found to attach.');
  }

  const url = activeTab.url ?? '';
  if (RESTRICTED_URL_PREFIXES.some((prefix) => url.startsWith(prefix))) {
    throw new Error('Cannot read text from browser internal or extension pages.');
  }
  if (url.startsWith('https://chromewebstore.google.com') || url.startsWith('https://chrome.google.com/webstore')) {
    throw new Error('Cannot read text from the Chrome Web Store.');
  }

  const results = await extApi.scripting.executeScript({
    target: { tabId: activeTab.id },
    args: [maxChars],
    func: (limit: number): ExtractedTabResult => {
      const root: Element | null =
        document.querySelector('article') ??
        document.querySelector('main') ??
        document.querySelector('[role="main"]') ??
        document.body;

      const rawText = root instanceof HTMLElement ? root.innerText : (root?.textContent ?? '');
      const normalized = rawText
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

      const truncated = normalized.length > limit;
      const text = truncated ? normalized.slice(0, limit).trimEnd() : normalized;

      return {
        title: document.title || '',
        url: window.location.href,
        text,
        truncated,
      };
    },
  });

  const payload = results[0]?.result;
  if (!payload || !payload.text.trim()) {
    throw new Error('No readable text content found on the current tab.');
  }

  let fallbackLabel = 'Current Tab';
  try {
    if (payload.url) {
      fallbackLabel = new URL(payload.url).hostname || fallbackLabel;
    }
  } catch {
    // Keep default label.
  }

  const label = payload.title.trim() || fallbackLabel;

  return {
    id: createChipId('tab'),
    kind: 'tab',
    label: label.length > 48 ? `${label.slice(0, 45).trimEnd()}...` : label,
    subtitle: payload.url || undefined,
    content: payload.text,
    charCount: payload.text.length,
    truncated: payload.truncated,
  };
}

export function formatPromptWithAttachments(
  userText: string,
  attachments: AttachedContextChip[],
): string {
  const trimmedPrompt = userText.trim();
  if (attachments.length === 0) {
    return trimmedPrompt;
  }

  const contextBlocks = attachments.map((chip) => {
    const header =
      chip.kind === 'tab'
        ? `[Attached Tab: ${chip.label}${chip.subtitle ? ` (${chip.subtitle})` : ''}${chip.truncated ? ' - truncated' : ''}]`
        : `[Attached File: ${chip.label}]`;
    return `${header}\n\`\`\`\n${chip.content}\n\`\`\``;
  });

  const promptPart = trimmedPrompt || 'Summarize and analyze the attached context.';
  return `${contextBlocks.join('\n\n')}\n\n${promptPart}`;
}
