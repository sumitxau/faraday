import { isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import {
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Pencil,
  RotateCcw,
  X,
} from 'lucide-react';
import type { ChatMessageRecord } from '../types/chat';

export interface MessageItemProps {
  message: ChatMessageRecord;
  isStreaming?: boolean;
  isThinkingLive?: boolean;
  liveThinkingDurationMs?: number;
  disabled?: boolean;
  onEditAndRegenerate?: (message: ChatMessageRecord, newContent: string) => void;
  onRegenerateAssistant?: (message: ChatMessageRecord) => void;
}

function extractPlainText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractPlainText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractPlainText(node.props.children);
  }
  return '';
}

function extractLanguage(className?: string): string {
  if (!className) return '';
  const match = /language-([\w+-]+)/i.exec(className);
  return match?.[1] ?? '';
}

function formatThoughtDuration(ms?: number): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) {
    return 'Thought process';
  }
  const seconds = ms / 1000;
  if (seconds < 10) {
    return `Thought for ${seconds.toFixed(1)}s`;
  }
  return `Thought for ${Math.round(seconds)}s`;
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false);

  let codeText = '';
  let language = '';

  if (isValidElement<{ className?: string; children?: ReactNode }>(children)) {
    language = extractLanguage(children.props.className);
    codeText = extractPlainText(children.props.children);
  } else {
    codeText = extractPlainText(children);
  }

  const trimmedCode = codeText.replace(/\n$/, '');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(trimmedCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures in restricted contexts.
    }
  };

  return (
    <div className="my-2.5 overflow-hidden rounded-lg border bg-[var(--surface)]">
      <div className="flex items-center justify-between border-b px-3 py-1.5 text-[11px] text-[var(--muted)]">
        <span className="font-mono">{language || 'text'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label="Copy code"
          className="faraday-btn inline-flex items-center gap-1 rounded border bg-[var(--bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--text)]"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3 text-[var(--muted)]" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="faraday-code-pre overflow-x-auto p-3 font-mono text-[12px] leading-relaxed">
        {children}
      </pre>
    </div>
  );
}

const markdownComponents: Components = {
  pre({ children }) {
    return <CodeBlock>{children}</CodeBlock>;
  },
  code({ className, children, ...props }) {
    const isBlock = Boolean(className && /language-|hljs/.test(className));
    if (isBlock) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    }
    return (
      <code
        className="rounded border bg-[var(--surface)] px-1 py-0.5 font-mono text-[0.88em]"
        {...props}
      >
        {children}
      </code>
    );
  },
  a({ href, children, ...props }) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="underline decoration-[var(--muted)] underline-offset-2 hover:decoration-[var(--text)]"
        {...props}
      >
        {children}
      </a>
    );
  },
  table({ children }) {
    return (
      <div className="my-2.5 overflow-x-auto rounded-md border">
        <table className="w-full border-collapse text-left text-xs">{children}</table>
      </div>
    );
  },
  th({ children }) {
    return <th className="border-b bg-[var(--surface)] px-2.5 py-1.5 font-semibold">{children}</th>;
  },
  td({ children }) {
    return <td className="border-b px-2.5 py-1.5 align-top last:border-b-0">{children}</td>;
  },
};

export function MessageItem({
  message,
  isStreaming = false,
  isThinkingLive = false,
  liveThinkingDurationMs,
  disabled = false,
  onEditAndRegenerate,
  onRegenerateAssistant,
}: MessageItemProps) {
  const [copied, setCopied] = useState(false);
  const [thoughtOpen, setThoughtOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(message.content);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (editing && textareaRef.current) {
      const el = textareaRef.current;
      el.focus();
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
    }
  }, [editing]);

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failures.
    }
  };

  const handleStartEdit = () => {
    setEditDraft(message.content);
    setEditing(true);
  };

  const handleSaveEdit = () => {
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    setEditing(false);
    onEditAndRegenerate?.(message, trimmed);
  };

  if (message.role === 'user') {
    return (
      <article className="group flex flex-col items-end">
        <div className="w-full max-w-[88%] rounded-xl border bg-[var(--surface)] px-3.5 py-2.5 text-sm leading-relaxed sm:max-w-[78%]">
          {editing ? (
            <div className="space-y-2">
              <textarea
                ref={textareaRef}
                value={editDraft}
                onChange={(e) => {
                  setEditDraft(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 260)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setEditing(false);
                  } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    handleSaveEdit();
                  }
                }}
                aria-label="Edit message"
                className="w-full resize-none rounded-md border bg-[var(--bg)] px-2.5 py-2 text-sm leading-relaxed focus:border-[var(--muted)] focus:outline-none"
                rows={2}
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="faraday-btn inline-flex items-center gap-1 rounded-md border bg-[var(--bg)] px-2.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <X className="h-3 w-3" />
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={!editDraft.trim()}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--text)] bg-[var(--text)] px-2.5 py-1 text-xs font-medium text-[var(--bg)] disabled:opacity-40"
                >
                  Save &amp; Regenerate
                </button>
              </div>
            </div>
          ) : (
            <div className="whitespace-pre-wrap break-words">{message.content}</div>
          )}
        </div>

        {!editing && (
          <div className="mt-1 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={() => void handleCopyMessage()}
              aria-label="Copy message"
              title="Copy"
              className="faraday-btn inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-[var(--muted)] hover:text-[var(--text)]"
            >
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            {onEditAndRegenerate && typeof message.id === 'number' && !disabled && (
              <button
                type="button"
                onClick={handleStartEdit}
                aria-label="Edit and regenerate"
                title="Edit & regenerate"
                className="faraday-btn inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-[var(--muted)] hover:text-[var(--text)]"
              >
                <Pencil className="h-3 w-3" />
                Edit
              </button>
            )}
          </div>
        )}
      </article>
    );
  }

  const hasThinking = Boolean(message.thinking && message.thinking.trim().length > 0);
  const thinkingMs = isThinkingLive ? liveThinkingDurationMs : message.stats?.thinkingDurationMs;
  const thoughtLabel = isThinkingLive
    ? `Thinking${typeof thinkingMs === 'number' && thinkingMs >= 1000 ? ` (${(thinkingMs / 1000).toFixed(1)}s)` : '...'}`
    : formatThoughtDuration(thinkingMs);

  return (
    <article className="group flex flex-col items-start">
      <div className="w-full min-w-0 text-sm leading-relaxed">
        {/* Collapsible Thinking Drawer */}
        {(hasThinking || isThinkingLive) && (
          <div className="mb-2.5">
            <button
              type="button"
              onClick={() => setThoughtOpen((prev) => !prev)}
              aria-expanded={thoughtOpen}
              className="faraday-btn inline-flex items-center gap-1.5 rounded-md border bg-[var(--surface)] px-2.5 py-1 text-xs text-[var(--muted)] hover:text-[var(--text)]"
            >
              <Brain className="h-3 w-3 shrink-0" />
              <span className="font-mono text-[11px]">{thoughtLabel}</span>
              {thoughtOpen ? (
                <ChevronDown className="h-3 w-3 shrink-0" />
              ) : (
                <ChevronRight className="h-3 w-3 shrink-0" />
              )}
            </button>

            {thoughtOpen && (
              <div className="mt-1.5 rounded-md border-l-2 border-[var(--border)] bg-[var(--surface)]/60 px-3 py-2 font-mono text-xs leading-relaxed text-[var(--muted)] whitespace-pre-wrap break-words">
                {message.thinking?.trim() || 'Reasoning...'}
              </div>
            )}
          </div>
        )}

        {/* Markdown Body */}
        {message.content ? (
          <div className="faraday-markdown break-words">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
              components={markdownComponents}
            >
              {message.content}
            </ReactMarkdown>
            {isStreaming && !isThinkingLive && (
              <span
                className="ml-0.5 inline-block h-3.5 w-1.5 translate-y-0.5 bg-[var(--text)] opacity-70 animate-pulse"
                aria-hidden="true"
              />
            )}
          </div>
        ) : isStreaming ? (
          <div className="flex items-center gap-2 py-1 text-xs text-[var(--muted)]">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--muted)] animate-pulse" />
            <span className="font-mono">{isThinkingLive ? 'Reasoning...' : 'Generating...'}</span>
          </div>
        ) : null}

        {/* Assistant Actions & Stats */}
        {!isStreaming && (message.content || message.stats) && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--muted)]">
            <div className="flex items-center gap-1">
              {message.content && (
                <button
                  type="button"
                  onClick={() => void handleCopyMessage()}
                  aria-label="Copy message"
                  className="faraday-btn inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:text-[var(--text)]"
                >
                  {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              )}
              {onRegenerateAssistant && typeof message.id === 'number' && !disabled && (
                <button
                  type="button"
                  onClick={() => onRegenerateAssistant(message)}
                  aria-label="Regenerate response"
                  className="faraday-btn inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:text-[var(--text)]"
                >
                  <RotateCcw className="h-3 w-3" />
                  Regenerate
                </button>
              )}
            </div>

            {message.stats && (
              <div className="flex items-center gap-2 font-mono tabular-nums">
                {typeof message.stats.evalCount === 'number' && message.stats.evalCount > 0 && (
                  <span>{message.stats.evalCount} tok</span>
                )}
                {typeof message.stats.tokensPerSecond === 'number' &&
                  message.stats.tokensPerSecond > 0 && (
                    <span>{message.stats.tokensPerSecond.toFixed(1)} tok/s</span>
                  )}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
