import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Eraser,
  RefreshCw,
  ShieldCheck,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import {
  addMessage,
  clearChatMessages,
  deleteMessagesFrom,
  maybeAutoTitleChat,
  presetToGenerateOptions,
} from '../lib/db';
import { computeTokensPerSecond, streamChat } from '../lib/ollama';
import type {
  ChatMessageRecord,
  ChatRecord,
  ChatStats,
  ModelPreset,
  OllamaChatMessage,
} from '../types/chat';
import { MessageItem } from './MessageItem';

const START_OLLAMA_COMMAND = 'sudo systemctl start ollama';
const AUTO_SCROLL_THRESHOLD_PX = 96;

export interface ChatViewProps {
  activeChat: ChatRecord | null;
  messages: ChatMessageRecord[];
  selectedModel: string;
  preset: ModelPreset | null;
  baseUrl: string;
  ollamaOnline: boolean;
  ollamaVersion?: string;
  modelCount: number;
  onMessagesChange: (messages: ChatMessageRecord[]) => void;
  onEnsureChat: (firstPromptText: string) => Promise<ChatRecord>;
  onAfterTurn: () => Promise<void>;
  onRetryConnection: () => void;
  onLiveStatsChange?: (stats: ChatStats | undefined) => void;
}

const STARTER_PROMPTS = [
  'Summarize the tradeoffs between SQLite and IndexedDB',
  'Write a compact TypeScript debounce helper with types',
  'Explain how Linux cgroups limit memory usage',
];

function buildOllamaMessages(
  history: ChatMessageRecord[],
  systemPrompt?: string,
): OllamaChatMessage[] {
  const result: OllamaChatMessage[] = [];
  const trimmedSystem = systemPrompt?.trim();
  if (trimmedSystem) {
    result.push({ role: 'system', content: trimmedSystem });
  }
  for (const msg of history) {
    result.push({ role: msg.role, content: msg.content });
  }
  return result;
}

export function ChatView({
  activeChat,
  messages,
  selectedModel,
  preset,
  baseUrl,
  ollamaOnline,
  ollamaVersion,
  modelCount,
  onMessagesChange,
  onEnsureChat,
  onAfterTurn,
  onRetryConnection,
  onLiveStatsChange,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamingMessage, setStreamingMessage] = useState<ChatMessageRecord | null>(null);
  const [isThinkingLive, setIsThinkingLive] = useState(false);
  const [liveThinkingDurationMs, setLiveThinkingDurationMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [copiedStartCmd, setCopiedStartCmd] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [showJumpButton, setShowJumpButton] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const activeChatIdRef = useRef<string | null>(activeChat?.id ?? null);
  activeChatIdRef.current = activeChat?.id ?? null;

  const isNearBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight <= AUTO_SCROLL_THRESHOLD_PX;
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    shouldAutoScrollRef.current = true;
    setShowJumpButton(false);
  }, []);

  const handleScroll = useCallback(() => {
    const near = isNearBottom();
    shouldAutoScrollRef.current = near;
    setShowJumpButton(!near);
  }, [isNearBottom]);

  // Reset confirm/error state when switching chats.
  useEffect(() => {
    setConfirmClear(false);
    setError(null);
    shouldAutoScrollRef.current = true;
    setShowJumpButton(false);
    requestAnimationFrame(() => scrollToBottom('auto'));
  }, [activeChat?.id, scrollToBottom]);

  // Auto-scroll when messages or streaming text grow.
  useEffect(() => {
    if (shouldAutoScrollRef.current) {
      scrollToBottom('auto');
    }
  }, [messages.length, streamingMessage?.content, streamingMessage?.thinking, scrollToBottom]);

  // Stop active generation cleanly on unmount.
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleStop = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  // Esc key stops streaming.
  useEffect(() => {
    if (!streaming) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleStop();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [streaming, handleStop]);

  const resizeComposer = useCallback(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, []);

  useEffect(() => {
    resizeComposer();
  }, [input, resizeComposer]);

  const runAssistantStream = useCallback(
    async (chat: ChatRecord, history: ChatMessageRecord[], modelToUse: string) => {
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setError(null);
      setStreaming(true);
      setIsThinkingLive(false);
      setLiveThinkingDurationMs(0);
      shouldAutoScrollRef.current = true;

      let thinkingAcc = '';
      let contentAcc = '';
      let thinkingStartMs: number | null = null;
      let thinkingEndMs: number | null = null;
      let timerId: number | null = null;

      const placeholder: ChatMessageRecord = {
        chatId: chat.id,
        role: 'assistant',
        thinking: '',
        content: '',
        createdAt: Date.now(),
      };
      setStreamingMessage(placeholder);

      const stopThinkingTimer = () => {
        if (timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
      };

      const startThinkingTimer = () => {
        if (thinkingStartMs !== null) return;
        thinkingStartMs = Date.now();
        setIsThinkingLive(true);
        timerId = window.setInterval(() => {
          if (thinkingStartMs !== null) {
            setLiveThinkingDurationMs(Date.now() - thinkingStartMs);
          }
        }, 120);
      };

      const finishThinkingPhase = () => {
        if (thinkingStartMs !== null && thinkingEndMs === null) {
          thinkingEndMs = Date.now();
          setLiveThinkingDurationMs(thinkingEndMs - thinkingStartMs);
          setIsThinkingLive(false);
          stopThinkingTimer();
        }
      };

      try {
        const result = await streamChat({
          baseUrl,
          model: modelToUse,
          messages: buildOllamaMessages(history, preset?.systemPrompt),
          think: preset?.thinkEnabled ?? true,
          options: preset ? presetToGenerateOptions(preset) : undefined,
          signal: controller.signal,
          callbacks: {
            onThinking(_delta, accumulated) {
              startThinkingTimer();
              thinkingAcc = accumulated;
              setStreamingMessage((prev) =>
                prev ? { ...prev, thinking: accumulated } : prev,
              );
            },
            onContent(_delta, accumulated) {
              finishThinkingPhase();
              contentAcc = accumulated;
              setStreamingMessage((prev) =>
                prev ? { ...prev, content: accumulated } : prev,
              );
            },
          },
        });

        finishThinkingPhase();
        stopThinkingTimer();

        const thinkingDurationMs =
          thinkingStartMs !== null && thinkingEndMs !== null
            ? thinkingEndMs - thinkingStartMs
            : undefined;
        const tokensPerSecond = computeTokensPerSecond(result.eval_count, result.eval_duration);

        const stats: ChatStats = {
          promptEvalCount: result.prompt_eval_count,
          evalCount: result.eval_count,
          evalDuration: result.eval_duration,
          totalDuration: result.total_duration,
          ...(tokensPerSecond !== undefined ? { tokensPerSecond } : {}),
          ...(thinkingDurationMs !== undefined ? { thinkingDurationMs } : {}),
        };

        const savedAssistant = await addMessage({
          chatId: chat.id,
          role: 'assistant',
          content: result.content,
          ...(result.thinking ? { thinking: result.thinking } : {}),
          stats,
        });

        onLiveStatsChange?.(stats);
        if (activeChatIdRef.current === chat.id) {
          onMessagesChange([...history, savedAssistant]);
        }
      } catch (err) {
        finishThinkingPhase();
        stopThinkingTimer();

        const isAbort =
          err instanceof Error && (err.name === 'AbortError' || controller.signal.aborted);

        if (isAbort) {
          if (contentAcc.trim() || thinkingAcc.trim()) {
            const thinkingDurationMs =
              thinkingStartMs !== null && thinkingEndMs !== null
                ? thinkingEndMs - thinkingStartMs
                : thinkingStartMs !== null
                  ? Date.now() - thinkingStartMs
                  : undefined;

            const savedPartial = await addMessage({
              chatId: chat.id,
              role: 'assistant',
              content: contentAcc,
              ...(thinkingAcc ? { thinking: thinkingAcc } : {}),
              ...(thinkingDurationMs !== undefined ? { stats: { thinkingDurationMs } } : {}),
            });
            if (activeChatIdRef.current === chat.id) {
              onMessagesChange([...history, savedPartial]);
            }
          }
        } else {
          setError(err instanceof Error ? err.message : 'Failed to stream response from Ollama.');
        }
      } finally {
        stopThinkingTimer();
        abortControllerRef.current = null;
        setStreaming(false);
        setStreamingMessage(null);
        setIsThinkingLive(false);
        await onAfterTurn();
      }
    },
    [baseUrl, onAfterTurn, onLiveStatsChange, onMessagesChange, preset],
  );

  const handleSend = useCallback(
    async (explicitText?: string) => {
      if (streaming) return;
      const text = (explicitText ?? input).trim();
      if (!text) return;

      const modelToUse = selectedModel.trim();
      if (!modelToUse) {
        setError('Select a local Ollama model before sending a message.');
        return;
      }

      if (!ollamaOnline) {
        setError(`Ollama is offline at ${baseUrl}. Start Ollama and try again.`);
        return;
      }

      setError(null);
      setInput('');
      setConfirmClear(false);

      const chat = await onEnsureChat(text);
      activeChatIdRef.current = chat.id;
      const isFirstMessage = messages.length === 0;

      const savedUser = await addMessage({
        chatId: chat.id,
        role: 'user',
        content: text,
      });

      const nextHistory = [...messages, savedUser];
      onMessagesChange(nextHistory);

      if (isFirstMessage) {
        await maybeAutoTitleChat(chat.id, text);
      }

      await onAfterTurn();
      await runAssistantStream(chat, nextHistory, modelToUse);
    },
    [
      baseUrl,
      input,
      messages,
      ollamaOnline,
      onAfterTurn,
      onEnsureChat,
      onMessagesChange,
      runAssistantStream,
      selectedModel,
      streaming,
    ],
  );

  const handleEditAndRegenerate = useCallback(
    async (target: ChatMessageRecord, newContent: string) => {
      if (streaming || !activeChat || typeof target.id !== 'number') return;
      const modelToUse = selectedModel.trim() || activeChat.model;
      if (!modelToUse) {
        setError('Select a local Ollama model before regenerating.');
        return;
      }

      const idx = messages.findIndex((m) => m.id === target.id);
      if (idx === -1) return;

      const keptHistory = messages.slice(0, idx);
      await deleteMessagesFrom(activeChat.id, target.id);

      const savedEdited = await addMessage({
        chatId: activeChat.id,
        role: 'user',
        content: newContent,
      });

      const nextHistory = [...keptHistory, savedEdited];
      onMessagesChange(nextHistory);
      await onAfterTurn();
      await runAssistantStream(activeChat, nextHistory, modelToUse);
    },
    [activeChat, messages, onAfterTurn, onMessagesChange, runAssistantStream, selectedModel, streaming],
  );

  const handleRegenerateAssistant = useCallback(
    async (target: ChatMessageRecord) => {
      if (streaming || !activeChat || typeof target.id !== 'number') return;
      const modelToUse = selectedModel.trim() || activeChat.model;
      if (!modelToUse) {
        setError('Select a local Ollama model before regenerating.');
        return;
      }

      const idx = messages.findIndex((m) => m.id === target.id);
      if (idx <= 0) return;

      const keptHistory = messages.slice(0, idx);
      await deleteMessagesFrom(activeChat.id, target.id);
      onMessagesChange(keptHistory);
      await onAfterTurn();
      await runAssistantStream(activeChat, keptHistory, modelToUse);
    },
    [activeChat, messages, onAfterTurn, onMessagesChange, runAssistantStream, selectedModel, streaming],
  );

  const handleClearContext = useCallback(async () => {
    if (!activeChat || streaming) return;
    await clearChatMessages(activeChat.id);
    onMessagesChange([]);
    onLiveStatsChange?.(undefined);
    setConfirmClear(false);
    setError(null);
    await onAfterTurn();
  }, [activeChat, onAfterTurn, onLiveStatsChange, onMessagesChange, streaming]);

  const handleCopyStartCommand = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(START_OLLAMA_COMMAND);
      setCopiedStartCmd(true);
      window.setTimeout(() => setCopiedStartCmd(false), 1800);
    } catch {
      // Ignore clipboard failures.
    }
  }, []);

  const hasMessages = messages.length > 0 || streamingMessage !== null;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {/* Offline Banner */}
      {!ollamaOnline && (
        <div className="mx-3 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-[var(--surface)] px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
            <span>
              Ollama is offline at <code className="font-mono">{baseUrl}</code>.
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopyStartCommand()}
              className="faraday-btn inline-flex items-center gap-1.5 rounded border bg-[var(--bg)] px-2 py-1 font-mono text-[11px]"
            >
              {START_OLLAMA_COMMAND}
              {copiedStartCmd ? (
                <Check className="h-3 w-3" />
              ) : (
                <Copy className="h-3 w-3 text-[var(--muted)]" />
              )}
            </button>
            <button
              type="button"
              onClick={onRetryConnection}
              aria-label="Retry Ollama connection"
              title="Retry connection"
              className="faraday-btn flex h-7 w-7 items-center justify-center rounded border bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Conversation Area */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto px-4 py-5"
      >
        {!hasMessages ? (
          <div className="mx-auto flex h-full w-full max-w-2xl flex-col items-center justify-center py-8 text-center">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg border bg-[var(--surface)]">
              <ShieldCheck className="h-4 w-4 text-[var(--muted)]" />
            </div>
            <h1 className="text-lg font-semibold tracking-tight">
              {activeChat && activeChat.title !== 'New Chat' ? activeChat.title : 'Faraday'}
            </h1>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--muted)]">
              Zero-telemetry, strictly loopback chat for local Ollama models. Conversations stay in your browser IndexedDB.
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[10px] text-[var(--muted)]">
              <span className="rounded border bg-[var(--surface)] px-2 py-0.5 font-mono">
                {baseUrl}
              </span>
              {ollamaOnline && ollamaVersion && (
                <span className="rounded border bg-[var(--surface)] px-2 py-0.5 font-mono">
                  ollama v{ollamaVersion}
                </span>
              )}
              <span className="rounded border bg-[var(--surface)] px-2 py-0.5 font-mono">
                {modelCount} {modelCount === 1 ? 'model' : 'models'}
              </span>
            </div>

            {ollamaOnline && selectedModel && (
              <div className="mt-6 grid w-full max-w-lg gap-2 sm:grid-cols-1">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void handleSend(prompt)}
                    className="faraday-btn rounded-lg border bg-[var(--surface)]/60 px-3 py-2 text-left text-xs text-[var(--text)] hover:border-[var(--muted)]"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 pb-4">
            {messages.map((msg) => (
              <MessageItem
                key={msg.id ?? `${msg.role}-${msg.createdAt}`}
                message={msg}
                disabled={streaming}
                onEditAndRegenerate={handleEditAndRegenerate}
                onRegenerateAssistant={handleRegenerateAssistant}
              />
            ))}

            {streamingMessage && (
              <MessageItem
                message={streamingMessage}
                isStreaming
                isThinkingLive={isThinkingLive}
                liveThinkingDurationMs={liveThinkingDurationMs}
                disabled
              />
            )}
          </div>
        )}
      </div>

      {/* Scroll-to-bottom button */}
      {showJumpButton && hasMessages && (
        <button
          type="button"
          onClick={() => scrollToBottom('smooth')}
          aria-label="Scroll to latest message"
          className="faraday-btn absolute bottom-28 right-5 z-10 flex h-8 w-8 items-center justify-center rounded-full border bg-[var(--bg)] text-[var(--muted)] shadow-sm hover:text-[var(--text)]"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
      )}

      {/* Error Toast */}
      {error && (
        <div className="mx-auto mb-2 flex w-full max-w-3xl items-start justify-between gap-2 px-4">
          <div className="flex flex-1 items-center justify-between gap-2 rounded-md border bg-[var(--surface)] px-3 py-2 text-xs">
            <span className="break-words">{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Composer */}
      <div className="shrink-0 border-t bg-[var(--bg)] px-3 py-2.5">
        <div className="mx-auto w-full max-w-3xl">
          <div className="flex items-end gap-2 rounded-xl border bg-[var(--surface)] px-3 py-2 focus-within:border-[var(--muted)]">
            <textarea
              ref={composerRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                selectedModel
                  ? `Message ${selectedModel}...`
                  : 'Select a local model to start chatting...'
              }
              rows={1}
              aria-label="Message input"
              className="max-h-[220px] min-h-[24px] flex-1 resize-none bg-transparent py-0.5 text-sm leading-relaxed placeholder:text-[var(--muted)] focus:outline-none"
            />

            {streaming ? (
              <button
                type="button"
                onClick={handleStop}
                aria-label="Stop generation (Esc)"
                title="Stop generation (Esc)"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[var(--text)] bg-[var(--text)] px-2.5 text-xs font-medium text-[var(--bg)]"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!input.trim() || !selectedModel || !ollamaOnline}
                aria-label="Send message"
                title="Send message (Enter)"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--text)] bg-[var(--text)] text-[var(--bg)] transition-opacity disabled:cursor-not-allowed disabled:opacity-30"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Composer Footer Bar */}
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-[10px] text-[var(--muted)]">
            <span className="font-mono">
              {streaming
                ? 'Esc to stop'
                : 'Enter to send · Shift+Enter newline · Ctrl+K new chat'}
            </span>

            {activeChat && messages.length > 0 && !streaming && (
              confirmClear ? (
                <div className="flex items-center gap-1">
                  <span className="text-[var(--text)]">Clear context?</span>
                  <button
                    type="button"
                    onClick={() => void handleClearContext()}
                    className="rounded border border-[var(--text)] bg-[var(--text)] px-1.5 py-0.5 text-[var(--bg)]"
                  >
                    Yes
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded border px-1.5 py-0.5 hover:text-[var(--text)]"
                  >
                    No
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="faraday-btn inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:text-[var(--text)]"
                >
                  <Eraser className="h-3 w-3" />
                  Clear Context
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
