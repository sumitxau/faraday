import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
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
  ChatStats,
  ModelPreset,
  OllamaModel,
  RunningModel,
  ThemeId,
} from '../types/chat';
import { ChatView } from './ChatView';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

export interface AppShellProps {
  mode: 'sidepanel' | 'fullpage';
}

const POLL_INTERVAL_MS = 4000;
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
  const [liveStats, setLiveStats] = useState<ChatStats | undefined>(undefined);

  const selectedModelRef = useRef(selectedModel);
  selectedModelRef.current = selectedModel;
  const skipLoadChatIdRef = useRef<string | null>(null);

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
    setLiveStats(undefined);
    if (!activeChatId) {
      setMessages([]);
      return;
    }
    if (skipLoadChatIdRef.current === activeChatId) {
      skipLoadChatIdRef.current = null;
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

  const handleEnsureChat = useCallback(async (): Promise<ChatRecord> => {
    if (activeChatId) {
      const existing = chats.find((c) => c.id === activeChatId);
      if (existing) return existing;
    }
    const model = selectedModelRef.current || models[0]?.name || '';
    const created = await createChat(model);
    skipLoadChatIdRef.current = created.id;
    setActiveChatId(created.id);
    return created;
  }, [activeChatId, chats, models]);

  const handleAfterTurn = useCallback(async () => {
    await Promise.all([refreshChats(), pollOllama(false)]);
  }, [pollOllama, refreshChats]);

  const activeChat = chats.find((c) => c.id === activeChatId) ?? null;

  const latestStats = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const stats = messages[i]?.stats;
      if (stats) return stats;
    }
    return liveStats;
  }, [liveStats, messages]);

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

        <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <ChatView
            activeChat={activeChat}
            messages={messages}
            selectedModel={selectedModel}
            preset={preset}
            baseUrl={baseUrl}
            ollamaOnline={ollamaOnline}
            ollamaVersion={ollamaVersion}
            modelCount={models.length}
            onMessagesChange={setMessages}
            onEnsureChat={handleEnsureChat}
            onAfterTurn={handleAfterTurn}
            onRetryConnection={() => void pollOllama(true)}
            onLiveStatsChange={setLiveStats}
          />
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
