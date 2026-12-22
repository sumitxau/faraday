import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, MessageSquare, ShieldCheck, Terminal, X } from 'lucide-react';
import {
  createChat,
  deleteChat,
  getChatMessages,
  getModelPreset,
  listChats,
  renameChat,
  saveModelPreset,
  searchChats,
  updateChatModel,
} from '../lib/db';
import {
  checkHealth,
  getRunningModels,
  listModels,
  unloadModel,
} from '../lib/ollama';
import {
  getLastSelectedModel,
  getOllamaBaseUrl,
  getOllamaSettings,
  saveLastSelectedModel,
} from '../lib/settings';
import {
  getSavedTheme,
  setTheme,
  subscribeToThemeChanges,
} from '../lib/theme';
import type {
  ChatMessageRecord,
  ChatRecord,
  ModelPreset,
  OllamaModel,
  RunningModel,
  ThemeId,
} from '../types/chat';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

export interface AppShellProps {
  mode: 'sidepanel' | 'fullpage';
}

const POLL_INTERVAL_MS = 4000;
const START_OLLAMA_COMMAND = 'sudo systemctl start ollama';
const NARROW_BREAKPOINT_PX = 760;

export function AppShell({ mode }: AppShellProps) {
  const [settings] = useState(() => getOllamaSettings());
  const baseUrl = useMemo(() => getOllamaBaseUrl(settings), [settings]);

  const [themeId, setThemeId] = useState<ThemeId>(() => getSavedTheme());
  const [isNarrow, setIsNarrow] = useState<boolean>(() =>
    mode === 'sidepanel'
      ? true
      : typeof window !== 'undefined' && window.innerWidth < NARROW_BREAKPOINT_PX,
  );
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => mode === 'fullpage');
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [chats, setChats] = useState<ChatRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);

  const [models, setModels] = useState<OllamaModel[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>(() => getLastSelectedModel());
  const [preset, setPreset] = useState<ModelPreset | null>(null);
  const [runningModels, setRunningModels] = useState<RunningModel[]>([]);
  const [unloading, setUnloading] = useState(false);
  const [ollamaOnline, setOllamaOnline] = useState(true);
  const [ollamaVersion, setOllamaVersion] = useState<string | undefined>(undefined);
  const [copiedStartCmd, setCopiedStartCmd] = useState(false);

  const selectedModelRef = useRef(selectedModel);
  selectedModelRef.current = selectedModel;

  // Responsive layout watcher (Full Tab collapses sidebar to overlay when narrow).
  useEffect(() => {
    const update = () => {
      if (mode === 'sidepanel') {
        setIsNarrow(true);
        return;
      }
      setIsNarrow(window.innerWidth < NARROW_BREAKPOINT_PX);
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [mode]);

  // Keep theme in sync across Side Panel and Full Tab views.
  useEffect(() => {
    return subscribeToThemeChanges((next) => setThemeId(next));
  }, []);

  const refreshChats = useCallback(async (query?: string) => {
    const activeQuery = query ?? searchQuery;
    const rows = activeQuery.trim() ? await searchChats(activeQuery) : await listChats();
    setChats(rows);
    return rows;
  }, [searchQuery]);

  // Load chats whenever search query changes.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const rows = searchQuery.trim() ? await searchChats(searchQuery) : await listChats();
      if (!cancelled) {
        setChats(rows);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [searchQuery]);

  // Load messages whenever active chat changes.
  useEffect(() => {
    if (!activeChatId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    const load = async () => {
      const rows = await getChatMessages(activeChatId);
      if (!cancelled) {
        setMessages(rows);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [activeChatId]);

  // Re-sync chats & messages when switching between Side Panel and Full Tab.
  useEffect(() => {
    const handleFocus = () => {
      void refreshChats();
      if (activeChatId) {
        void getChatMessages(activeChatId).then(setMessages);
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [activeChatId, refreshChats]);

  // Load per-model preset when selected model changes.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const next = await getModelPreset(selectedModel);
      if (!cancelled) {
        setPreset(next);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [selectedModel]);

  // Fetch Ollama health, models, and running RAM state.
  const pollOllama = useCallback(
    async (includeModels: boolean) => {
      const health = await checkHealth(baseUrl);
      setOllamaOnline(health.ok);
      setOllamaVersion(health.version);

      if (!health.ok) {
        setRunningModels([]);
        return;
      }

      try {
        const running = await getRunningModels(baseUrl);
        setRunningModels(running);
      } catch {
        setRunningModels([]);
      }

      if (includeModels) {
        try {
          const list = await listModels(baseUrl);
          setModels(list);
          if (!selectedModelRef.current && list[0]) {
            setSelectedModel(list[0].name);
            saveLastSelectedModel(list[0].name);
          }
        } catch {
          // Keep existing model list on transient error.
        }
      }
    },
    [baseUrl],
  );

  useEffect(() => {
    void pollOllama(true);
    const id = window.setInterval(() => {
      void pollOllama(false);
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [pollOllama]);

  const handleNewChat = useCallback(async () => {
    const model = selectedModelRef.current || models[0]?.name || '';
    const chat = await createChat(model);
    setSearchQuery('');
    setActiveChatId(chat.id);
    setMessages([]);
    await refreshChats('');
  }, [models, refreshChats]);

  // Global keyboard shortcut: Ctrl+K / Cmd+K for New Chat.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        void handleNewChat();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNewChat]);

  const handleSelectChat = useCallback(
    (chatId: string) => {
      setActiveChatId(chatId);
      const found = chats.find((c) => c.id === chatId);
      if (found?.model) {
        setSelectedModel(found.model);
        saveLastSelectedModel(found.model);
      }
    },
    [chats],
  );

  const handleRenameChat = useCallback(
    async (chatId: string, title: string) => {
      await renameChat(chatId, title);
      await refreshChats();
    },
    [refreshChats],
  );

  const handleDeleteChat = useCallback(
    async (chatId: string) => {
      await deleteChat(chatId);
      const remaining = await refreshChats();
      if (activeChatId === chatId) {
        const next = remaining[0];
        setActiveChatId(next ? next.id : null);
      }
    },
    [activeChatId, refreshChats],
  );

  const handleSelectModel = useCallback(
    async (model: string) => {
      setSelectedModel(model);
      saveLastSelectedModel(model);
      if (activeChatId) {
        await updateChatModel(activeChatId, model);
        await refreshChats();
      }
    },
    [activeChatId, refreshChats],
  );

  const handleToggleThink = useCallback(async () => {
    const current = preset ?? {
      model: selectedModel,
      temperature: 0.7,
      numCtx: 4096,
      numThread: 0,
      systemPrompt: '',
      thinkEnabled: true,
    };
    const next: ModelPreset = { ...current, thinkEnabled: !current.thinkEnabled };
    setPreset(next);
    if (selectedModel.trim()) {
      await saveModelPreset({ ...next, model: selectedModel });
    }
  }, [preset, selectedModel]);

  const handleUnloadModels = useCallback(async () => {
    if (runningModels.length === 0) return;
    setUnloading(true);
    try {
      await Promise.all(runningModels.map((m) => unloadModel(m.name, baseUrl)));
    } finally {
      setUnloading(false);
      await pollOllama(false);
    }
  }, [baseUrl, pollOllama, runningModels]);

  const handleSelectTheme = useCallback((next: ThemeId) => {
    setTheme(next);
    setThemeId(next);
  }, []);

  const handleOpenFullTab = useCallback(() => {
    const getUrl = (
      browser as unknown as {
        runtime: { getURL: (path: string) => string };
      }
    ).runtime.getURL;
    const url = getUrl('/fullpage.html');
    const tabsApi = (
      browser as unknown as {
        tabs?: { create: (opts: { url: string }) => Promise<unknown> };
      }
    ).tabs;
    if (tabsApi?.create) {
      void tabsApi.create({ url });
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }, []);

  const handleCopyStartCommand = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(START_OLLAMA_COMMAND);
      setCopiedStartCmd(true);
      window.setTimeout(() => setCopiedStartCmd(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts.
    }
  }, []);

  const activeChat = chats.find((c) => c.id === activeChatId) ?? null;

  const latestStats = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const stats = messages[i]?.stats;
      if (stats) return stats;
    }
    return undefined;
  }, [messages]);

  const contextUsed = (latestStats?.promptEvalCount ?? 0) + (latestStats?.evalCount ?? 0);
  const numCtx = preset?.numCtx ?? 4096;
  const thinkEnabled = preset?.thinkEnabled ?? true;

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg)] text-[var(--text)]">
      <Sidebar
        open={sidebarOpen}
        overlay={isNarrow}
        chats={chats}
        activeChatId={activeChatId}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onNewChat={() => void handleNewChat()}
        onSelectChat={handleSelectChat}
        onRenameChat={handleRenameChat}
        onDeleteChat={handleDeleteChat}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          mode={mode}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          models={models}
          selectedModel={selectedModel}
          onSelectModel={(model) => void handleSelectModel(model)}
          runningModels={runningModels}
          unloading={unloading}
          onUnloadModels={() => void handleUnloadModels()}
          thinkEnabled={thinkEnabled}
          onToggleThink={() => void handleToggleThink()}
          contextUsed={contextUsed}
          numCtx={numCtx}
          tokensPerSecond={latestStats?.tokensPerSecond}
          themeId={themeId}
          onSelectTheme={handleSelectTheme}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenFullTab={handleOpenFullTab}
          loopbackHost={settings.host}
          ollamaOnline={ollamaOnline}
        />

        {/* Main Workspace (Streaming ChatView plugs in here in Phase 4) */}
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {!ollamaOnline && (
            <div className="mx-4 mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-[var(--surface)] px-3 py-2.5 text-xs">
              <div className="flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                <span>
                  Ollama is not reachable at{' '}
                  <code className="font-mono">{baseUrl}</code>.
                </span>
              </div>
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
            </div>
          )}

          <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-6 py-12 text-center">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg border bg-[var(--surface)]">
              {activeChat ? (
                <MessageSquare className="h-4 w-4 text-[var(--muted)]" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-[var(--muted)]" />
              )}
            </div>

            <h1 className="text-lg font-semibold tracking-tight">
              {activeChat ? activeChat.title : 'Faraday'}
            </h1>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--muted)]">
              {activeChat
                ? `${messages.length} ${messages.length === 1 ? 'message' : 'messages'} in local IndexedDB · Model: ${activeChat.model || 'unassigned'}`
                : 'Zero-telemetry, strictly loopback workspace for local Ollama models. Press Ctrl+K to start a chat or pick one from the sidebar.'}
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-[11px] text-[var(--muted)]">
              <span className="rounded-md border bg-[var(--surface)] px-2.5 py-1 font-mono">
                {baseUrl}
              </span>
              {ollamaOnline && ollamaVersion && (
                <span className="rounded-md border bg-[var(--surface)] px-2.5 py-1 font-mono">
                  ollama v{ollamaVersion}
                </span>
              )}
              <span className="rounded-md border bg-[var(--surface)] px-2.5 py-1 font-mono">
                {models.length} {models.length === 1 ? 'model' : 'models'}
              </span>
            </div>
          </div>
        </main>
      </div>

      {/* Minimal Settings Slide-over Placeholder (full controls land in Phase 5) */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="absolute inset-0 bg-black/30"
            onClick={() => setSettingsOpen(false)}
          />
          <section
            role="dialog"
            aria-modal="true"
            aria-label="Settings"
            className="relative z-10 flex h-full w-full max-w-xs flex-col border-l bg-[var(--bg)] text-[var(--text)]"
          >
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="text-sm font-semibold">Settings</h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                className="faraday-btn flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-4 text-xs">
              <div className="rounded-md border bg-[var(--surface)] p-3">
                <div className="font-medium">Endpoint Lock</div>
                <div className="mt-1 font-mono text-[11px] text-[var(--muted)]">
                  {baseUrl}
                </div>
              </div>
              <div className="rounded-md border bg-[var(--surface)] p-3">
                <div className="font-medium">Active Model Preset</div>
                <div className="mt-1 font-mono text-[11px] text-[var(--muted)]">
                  {selectedModel || 'None selected'}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[11px] text-[var(--muted)]">
                  <span>temp: {preset?.temperature ?? 0.7}</span>
                  <span>ctx: {numCtx}</span>
                  <span>threads: {preset?.numThread ? preset.numThread : 'auto'}</span>
                  <span>think: {thinkEnabled ? 'on' : 'off'}</span>
                </div>
              </div>
              <p className="leading-relaxed text-[var(--muted)]">
                Per-model tuning sliders, system prompt, JSON export/import, and wipe controls are added in Phase 5.
              </p>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
