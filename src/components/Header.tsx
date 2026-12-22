import {
  Brain,
  Cpu,
  Maximize2,
  PanelLeft,
  Power,
  ShieldCheck,
  SlidersHorizontal,
  SunMoon,
} from 'lucide-react';
import { formatBytes } from '../lib/ollama';
import { THEME_LIST } from '../lib/theme';
import type { OllamaModel, RunningModel, ThemeId } from '../types/chat';

export interface HeaderProps {
  mode: 'sidepanel' | 'fullpage';
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  models: OllamaModel[];
  selectedModel: string;
  onSelectModel: (model: string) => void;
  runningModels: RunningModel[];
  unloading: boolean;
  onUnloadModels: () => void;
  thinkEnabled: boolean;
  onToggleThink: () => void;
  contextUsed: number;
  numCtx: number;
  tokensPerSecond?: number;
  themeId: ThemeId;
  onSelectTheme: (themeId: ThemeId) => void;
  onOpenSettings: () => void;
  onOpenFullTab: () => void;
  loopbackHost: '127.0.0.1' | 'localhost';
  ollamaOnline: boolean;
}

function isCustomAliasName(name: string, isRemoteRef: boolean): boolean {
  return !isRemoteRef && name.trim().toLowerCase().startsWith('u-');
}

function formatTokenCount(value: number): string {
  if (value >= 1000) {
    const k = value / 1000;
    return `${k >= 10 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return String(value);
}

export function Header({
  mode,
  sidebarOpen,
  onToggleSidebar,
  models,
  selectedModel,
  onSelectModel,
  runningModels,
  unloading,
  onUnloadModels,
  thinkEnabled,
  onToggleThink,
  contextUsed,
  numCtx,
  tokensPerSecond,
  themeId,
  onSelectTheme,
  onOpenSettings,
  onOpenFullTab,
  loopbackHost,
  ollamaOnline,
}: HeaderProps) {
  const customAliases = models.filter((m) => isCustomAliasName(m.name, m.isRemoteRef));
  const localModels = models.filter((m) => !m.isRemoteRef && !isCustomAliasName(m.name, m.isRemoteRef));
  const remoteModels = models.filter((m) => m.isRemoteRef);

  const totalLoadedBytes = runningModels.reduce((sum, m) => sum + m.size, 0);
  const hasLoadedModels = runningModels.length > 0;
  const loadedNames = runningModels.map((m) => m.name).join(', ');

  const safeNumCtx = numCtx > 0 ? numCtx : 4096;
  const ctxPercent = Math.min(100, Math.round((Math.max(0, contextUsed) / safeNumCtx) * 100));

  const nextModelValue =
    selectedModel && !models.some((m) => m.name === selectedModel) ? selectedModel : undefined;

  return (
    <header className="shrink-0 border-b bg-[var(--bg)] text-[var(--text)]">
      {/* Row 1: Primary Navigation & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onToggleSidebar}
            aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            className="faraday-btn flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-[var(--muted)] hover:text-[var(--text)]"
          >
            <PanelLeft className="h-3.5 w-3.5" />
          </button>

          {/* Model Switcher */}
          <div className="relative flex min-w-0 flex-1 items-center max-w-[260px]">
            <span
              className={`pointer-events-none absolute left-2.5 h-1.5 w-1.5 rounded-full ${
                !ollamaOnline
                  ? 'bg-[var(--muted)] opacity-40'
                  : runningModels.some((m) => m.name === selectedModel || m.model === selectedModel)
                    ? 'bg-[var(--text)]'
                    : 'border border-[var(--muted)] bg-transparent'
              }`}
              title={ollamaOnline ? 'Ollama reachable' : 'Ollama offline'}
            />
            <select
              value={selectedModel}
              onChange={(e) => onSelectModel(e.target.value)}
              aria-label="Select model"
              disabled={models.length === 0 && !selectedModel}
              className="h-7 w-full truncate rounded-md border bg-[var(--surface)] pl-6 pr-2 font-mono text-xs focus:border-[var(--muted)] focus:outline-none disabled:opacity-60"
            >
              {models.length === 0 && !nextModelValue && (
                <option value="">{ollamaOnline ? 'No models found' : 'Ollama offline'}</option>
              )}
              {nextModelValue && <option value={nextModelValue}>{nextModelValue}</option>}
              {customAliases.length > 0 && (
                <optgroup label="Custom Aliases">
                  {customAliases.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {localModels.length > 0 && (
                <optgroup label="Local Models">
                  {localModels.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {remoteModels.length > 0 && (
                <optgroup label="Remote Refs (hf.co / registry)">
                  {remoteModels.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        </div>

        {/* Right Utilities */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Privacy Badge */}
          <span
            className="hidden items-center gap-1 rounded-md border bg-[var(--surface)] px-2 py-1 font-mono text-[10px] font-medium tracking-tight text-[var(--muted)] sm:inline-flex"
            title={`Strictly locked to http://${loopbackHost} loopback`}
          >
            <ShieldCheck className="h-3 w-3 shrink-0" />
            {loopbackHost} ONLY
          </span>

          {/* Theme Switcher */}
          <label className="relative flex h-7 items-center" title="Switch theme">
            <SunMoon className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-[var(--muted)]" />
            <select
              value={themeId}
              onChange={(e) => onSelectTheme(e.target.value as ThemeId)}
              aria-label="Theme"
              className="faraday-btn h-7 cursor-pointer rounded-md border bg-[var(--bg)] pl-7 pr-2 text-xs focus:border-[var(--muted)] focus:outline-none"
            >
              {THEME_LIST.map((theme) => (
                <option key={theme.id} value={theme.id}>
                  {theme.label}
                </option>
              ))}
            </select>
          </label>

          {/* Settings */}
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            title="Settings"
            className="faraday-btn flex h-7 w-7 items-center justify-center rounded-md border text-[var(--muted)] hover:text-[var(--text)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>

          {/* Open Full Tab */}
          {mode === 'sidepanel' && (
            <button
              type="button"
              onClick={onOpenFullTab}
              aria-label="Open Full Tab"
              title="Open Full Tab"
              className="faraday-btn flex h-7 w-7 items-center justify-center rounded-md border text-[var(--muted)] hover:text-[var(--text)]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Live Telemetry Strip (RAM, Unload, Think, Context Meter, Tok/s) */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t bg-[var(--surface)]/55 px-3 py-1.5 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          {/* RAM Badge + 1-click Unload */}
          <div
            className="inline-flex items-center gap-1.5 rounded border bg-[var(--bg)] px-2 py-0.5 font-mono text-[10px]"
            title={hasLoadedModels ? `Loaded: ${loadedNames}` : 'No model currently loaded in RAM'}
          >
            <Cpu className="h-3 w-3 text-[var(--muted)]" />
            <span className={hasLoadedModels ? 'text-[var(--text)]' : 'text-[var(--muted)]'}>
              {hasLoadedModels ? formatBytes(totalLoadedBytes) : 'RAM Idle'}
            </span>
            {hasLoadedModels && (
              <button
                type="button"
                onClick={onUnloadModels}
                disabled={unloading}
                aria-label="Unload loaded model from RAM"
                title="Unload from RAM (keep_alive: 0)"
                className="ml-0.5 inline-flex items-center gap-1 border-l pl-1.5 text-[var(--text)] hover:opacity-70 disabled:opacity-40"
              >
                <Power className="h-2.5 w-2.5" />
                {unloading ? 'Unloading' : 'Unload'}
              </button>
            )}
          </div>

          {/* Think Toggle */}
          <button
            type="button"
            onClick={onToggleThink}
            aria-pressed={thinkEnabled}
            title="Toggle reasoning / think mode"
            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px] transition-colors ${
              thinkEnabled
                ? 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)]'
                : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Brain className="h-3 w-3" />
            Think {thinkEnabled ? 'ON' : 'OFF'}
          </button>

          {/* Compact privacy badge on very narrow screens */}
          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--muted)] sm:hidden">
            <ShieldCheck className="h-3 w-3" />
            {loopbackHost} ONLY
          </span>
        </div>

        {/* Context Meter + Tok/s */}
        <div className="flex items-center gap-3 font-mono text-[10px] text-[var(--muted)]">
          <div
            className="flex items-center gap-1.5"
            title={`Context usage: ${contextUsed} / ${safeNumCtx} tokens (${ctxPercent}%)`}
          >
            <span className="tabular-nums">
              {formatTokenCount(contextUsed)} / {formatTokenCount(safeNumCtx)}
            </span>
            <div className="h-1.5 w-14 overflow-hidden rounded-full border bg-[var(--bg)]">
              <div
                className="h-full bg-[var(--text)] transition-[width] duration-200"
                style={{ width: `${ctxPercent}%` }}
              />
            </div>
          </div>

          <span className="min-w-[54px] text-right tabular-nums">
            {typeof tokensPerSecond === 'number' && tokensPerSecond > 0
              ? `${tokensPerSecond.toFixed(1)} tok/s`
              : '-- tok/s'}
          </span>
        </div>
      </div>
    </header>
  );
}
