import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  createDefaultModelPreset,
  deleteModelPreset,
  exportChatsJson,
  importChatsJson,
  saveModelPreset,
  wipeAllData,
} from '../lib/db';
import { saveOllamaSettings, type OllamaSettings } from '../lib/settings';
import type { ModelPreset } from '../types/chat';

export interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  settings: OllamaSettings;
  onSettingsSaved: (next: OllamaSettings) => void;
  selectedModel: string;
  preset: ModelPreset | null;
  onPresetUpdated: (preset: ModelPreset) => void;
  onDataChanged: (wiped: boolean) => Promise<void>;
}

const NUM_CTX_OPTIONS = [2048, 4096, 8192, 16384, 32768];

export function SettingsDrawer({
  open,
  onClose,
  settings,
  onSettingsSaved,
  selectedModel,
  preset,
  onPresetUpdated,
  onDataChanged,
}: SettingsDrawerProps) {
  const [host, setHost] = useState<'127.0.0.1' | 'localhost'>(settings.host);
  const [portInput, setPortInput] = useState(String(settings.port));
  const [endpointStatus, setEndpointStatus] = useState<string | null>(null);
  const [endpointError, setEndpointError] = useState<string | null>(null);

  const [temperature, setTemperature] = useState(0.7);
  const [numCtx, setNumCtx] = useState(4096);
  const [numThread, setNumThread] = useState(0);
  const [thinkEnabled, setThinkEnabled] = useState(true);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [presetStatus, setPresetStatus] = useState<string | null>(null);

  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [dataStatus, setDataStatus] = useState<string | null>(null);
  const [dataError, setDataError] = useState<string | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setHost(settings.host);
    setPortInput(String(settings.port));
    setEndpointStatus(null);
    setEndpointError(null);
    setPresetStatus(null);
    setDataStatus(null);
    setDataError(null);
    setConfirmWipe(false);
  }, [open, settings.host, settings.port]);

  useEffect(() => {
    const source = preset ?? createDefaultModelPreset(selectedModel);
    setTemperature(source.temperature);
    setNumCtx(source.numCtx);
    setNumThread(source.numThread);
    setThinkEnabled(source.thinkEnabled);
    setSystemPrompt(source.systemPrompt);
  }, [preset, selectedModel, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleSaveEndpoint = () => {
    setEndpointError(null);
    setEndpointStatus(null);
    const parsedPort = Number(portInput.trim());
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setEndpointError('Port must be an integer between 1 and 65535.');
      return;
    }
    try {
      const saved = saveOllamaSettings({ host, port: parsedPort });
      onSettingsSaved(saved);
      setEndpointStatus(`Saved http://${saved.host}:${saved.port}`);
      window.setTimeout(() => setEndpointStatus(null), 2200);
    } catch (err) {
      setEndpointError(err instanceof Error ? err.message : 'Invalid loopback address.');
    }
  };

  const handleSavePreset = async () => {
    const nextPreset: ModelPreset = {
      model: selectedModel,
      temperature,
      numCtx: Math.max(256, Math.floor(numCtx) || 4096),
      numThread: Math.max(0, Math.floor(numThread) || 0),
      systemPrompt,
      thinkEnabled,
    };

    if (selectedModel.trim()) {
      const saved = await saveModelPreset(nextPreset);
      onPresetUpdated(saved);
      setPresetStatus(`Saved preset for ${saved.model}`);
    } else {
      onPresetUpdated(nextPreset);
      setPresetStatus('Applied in session (select a model to persist)');
    }
    window.setTimeout(() => setPresetStatus(null), 2400);
  };

  const handleResetPreset = async () => {
    const defaults = createDefaultModelPreset(selectedModel);
    setTemperature(defaults.temperature);
    setNumCtx(defaults.numCtx);
    setNumThread(defaults.numThread);
    setThinkEnabled(defaults.thinkEnabled);
    setSystemPrompt(defaults.systemPrompt);
    if (selectedModel.trim()) {
      await deleteModelPreset(selectedModel);
    }
    onPresetUpdated(defaults);
    setPresetStatus('Reset to defaults');
    window.setTimeout(() => setPresetStatus(null), 2000);
  };

  const handleExportJson = async () => {
    setDataError(null);
    setDataStatus(null);
    try {
      const json = await exportChatsJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const date = new Date().toISOString().slice(0, 10);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `faraday-backup-${date}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      setDataStatus('Exported local backup JSON.');
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed to export chats.');
    }
  };

  const handleImportFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setDataError(null);
    setDataStatus(null);

    const reader = new FileReader();
    reader.onload = () => {
      void (async () => {
        try {
          const text = typeof reader.result === 'string' ? reader.result : '';
          const result = await importChatsJson(text, { mode: importMode });
          await onDataChanged(false);
          setDataStatus(
            `Imported ${result.chatsImported} chats, ${result.messagesImported} messages, ${result.presetsImported} presets (${importMode}).`,
          );
        } catch (err) {
          setDataError(err instanceof Error ? err.message : 'Failed to import JSON.');
        }
      })();
    };
    reader.onerror = () => {
      setDataError('Could not read the selected JSON file.');
    };
    reader.readAsText(file);
  };

  const handleConfirmWipe = async () => {
    setDataError(null);
    setDataStatus(null);
    try {
      await wipeAllData();
      setConfirmWipe(false);
      await onDataChanged(true);
      setDataStatus('All local chats, messages, and presets wiped.');
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Failed to wipe local data.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <section
        role="dialog"
        aria-modal="true"
        aria-label="Settings and model tuning"
        className="relative z-10 flex h-full w-full max-w-sm flex-col border-l bg-[var(--bg)] text-[var(--text)]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">Settings &amp; Tuning</h2>
            <p className="text-[10px] text-[var(--muted)]">Stored locally only · zero telemetry</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="faraday-btn flex h-7 w-7 items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
          {/* Section 1: Loopback Endpoint */}
          <div className="space-y-2.5 rounded-lg border bg-[var(--surface)]/55 p-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold">Ollama Loopback Endpoint</span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--muted)]">
                <ShieldCheck className="h-3 w-3" />
                LOCKED
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="col-span-2 block space-y-1">
                <span className="text-[10px] text-[var(--muted)]">Host</span>
                <select
                  value={host}
                  onChange={(e) => setHost(e.target.value === 'localhost' ? 'localhost' : '127.0.0.1')}
                  className="h-8 w-full rounded-md border bg-[var(--bg)] px-2 font-mono text-xs focus:border-[var(--muted)] focus:outline-none"
                >
                  <option value="127.0.0.1">127.0.0.1</option>
                  <option value="localhost">localhost</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[10px] text-[var(--muted)]">Port</span>
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={portInput}
                  onChange={(e) => setPortInput(e.target.value)}
                  className="h-8 w-full rounded-md border bg-[var(--bg)] px-2 font-mono text-xs focus:border-[var(--muted)] focus:outline-none"
                />
              </label>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleSaveEndpoint}
                className="faraday-btn inline-flex items-center gap-1.5 rounded-md border bg-[var(--bg)] px-2.5 py-1.5 text-[11px] font-medium hover:border-[var(--muted)]"
              >
                <Save className="h-3 w-3" />
                Save Endpoint
              </button>
              {endpointStatus && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--muted)]">
                  <Check className="h-3 w-3" />
                  {endpointStatus}
                </span>
              )}
            </div>

            {endpointError && (
              <p className="text-[11px] text-[var(--text)]">{endpointError}</p>
            )}
          </div>

          {/* Section 2: Per-Model Tuning */}
          <div className="space-y-3 rounded-lg border bg-[var(--surface)]/55 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Per-Model Preset</span>
              <span className="truncate font-mono text-[10px] text-[var(--muted)]">
                {selectedModel || 'No model'}
              </span>
            </div>

            {/* Temperature */}
            <label className="block space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[var(--muted)]">Temperature</span>
                <span className="font-mono text-[11px] tabular-nums">{temperature.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                className="w-full accent-[var(--text)]"
              />
              <div className="flex justify-between font-mono text-[9px] text-[var(--muted)]">
                <span>0.0 precise</span>
                <span>1.0 balanced</span>
                <span>2.0 creative</span>
              </div>
            </label>

            {/* Context window & threads */}
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--muted)]">num_ctx</span>
                <select
                  value={NUM_CTX_OPTIONS.includes(numCtx) ? String(numCtx) : 'custom'}
                  onChange={(e) => {
                    if (e.target.value !== 'custom') {
                      setNumCtx(Number(e.target.value));
                    }
                  }}
                  className="h-8 w-full rounded-md border bg-[var(--bg)] px-2 font-mono text-xs focus:border-[var(--muted)] focus:outline-none"
                >
                  {NUM_CTX_OPTIONS.map((ctx) => (
                    <option key={ctx} value={String(ctx)}>
                      {ctx}
                    </option>
                  ))}
                  {!NUM_CTX_OPTIONS.includes(numCtx) && (
                    <option value="custom">{numCtx}</option>
                  )}
                </select>
                <input
                  type="number"
                  min={256}
                  step={256}
                  value={numCtx}
                  onChange={(e) => setNumCtx(Number(e.target.value))}
                  aria-label="Custom num_ctx"
                  className="h-7 w-full rounded-md border bg-[var(--bg)] px-2 font-mono text-[11px] focus:border-[var(--muted)] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--muted)]">num_thread</span>
                <input
                  type="number"
                  min={0}
                  max={128}
                  step={1}
                  value={numThread}
                  onChange={(e) => setNumThread(Number(e.target.value))}
                  className="h-8 w-full rounded-md border bg-[var(--bg)] px-2 font-mono text-xs focus:border-[var(--muted)] focus:outline-none"
                />
                <span className="block font-mono text-[10px] text-[var(--muted)]">
                  0 = Ollama auto
                </span>
              </label>
            </div>

            {/* Think toggle */}
            <label className="flex cursor-pointer items-center justify-between rounded-md border bg-[var(--bg)] px-2.5 py-2">
              <span className="text-[11px]">Enable thinking / reasoning by default</span>
              <input
                type="checkbox"
                checked={thinkEnabled}
                onChange={(e) => setThinkEnabled(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--text)]"
              />
            </label>

            {/* System Prompt */}
            <label className="block space-y-1">
              <span className="text-[11px] text-[var(--muted)]">System Prompt</span>
              <textarea
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                rows={4}
                placeholder="Optional instructions prepended to every request for this model..."
                className="w-full resize-y rounded-md border bg-[var(--bg)] p-2 text-xs leading-relaxed placeholder:text-[var(--muted)] focus:border-[var(--muted)] focus:outline-none"
              />
            </label>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handleSavePreset()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--text)] bg-[var(--text)] px-3 py-1.5 text-[11px] font-medium text-[var(--bg)]"
              >
                <Save className="h-3 w-3" />
                Save Preset
              </button>
              <button
                type="button"
                onClick={() => void handleResetPreset()}
                className="faraday-btn inline-flex items-center gap-1 rounded-md border bg-[var(--bg)] px-2.5 py-1.5 text-[11px] text-[var(--muted)] hover:text-[var(--text)]"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            </div>

            {presetStatus && (
              <p className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--muted)]">
                <Check className="h-3 w-3" />
                {presetStatus}
              </p>
            )}
          </div>

          {/* Section 3: Data Export / Import / Wipe */}
          <div className="space-y-3 rounded-lg border bg-[var(--surface)]/55 p-3">
            <span className="block font-semibold">Local Data (IndexedDB)</span>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleExportJson()}
                className="faraday-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border bg-[var(--bg)] px-2.5 py-1.5 text-[11px] font-medium hover:border-[var(--muted)]"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </button>

              <button
                type="button"
                onClick={() => importInputRef.current?.click()}
                className="faraday-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border bg-[var(--bg)] px-2.5 py-1.5 text-[11px] font-medium hover:border-[var(--muted)]"
              >
                <Upload className="h-3.5 w-3.5" />
                Import JSON
              </button>

              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFileChange}
                className="hidden"
              />
            </div>

            <div className="flex items-center justify-between text-[10px] text-[var(--muted)]">
              <span>Import mode:</span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => setImportMode('merge')}
                  className={`rounded border px-2 py-0.5 font-mono ${
                    importMode === 'merge'
                      ? 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)]'
                      : 'bg-[var(--bg)]'
                  }`}
                >
                  merge
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('replace')}
                  className={`rounded border px-2 py-0.5 font-mono ${
                    importMode === 'replace'
                      ? 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)]'
                      : 'bg-[var(--bg)]'
                  }`}
                >
                  replace
                </button>
              </div>
            </div>

            {dataStatus && (
              <p className="rounded border bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[10px] text-[var(--muted)]">
                {dataStatus}
              </p>
            )}

            {dataError && (
              <p className="rounded border bg-[var(--bg)] px-2.5 py-1.5 text-[11px] text-[var(--text)]">
                {dataError}
              </p>
            )}

            <div className="border-t pt-3">
              {!confirmWipe ? (
                <button
                  type="button"
                  onClick={() => setConfirmWipe(true)}
                  className="faraday-btn inline-flex w-full items-center justify-center gap-1.5 rounded-md border bg-[var(--bg)] px-2.5 py-1.5 text-[11px] text-[var(--muted)] hover:border-[var(--text)] hover:text-[var(--text)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Wipe All Data
                </button>
              ) : (
                <div className="space-y-2 rounded-md border border-[var(--text)] bg-[var(--bg)] p-2.5">
                  <div className="flex items-start gap-2 text-[11px]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      Permanently deletes all chats, messages, and per-model presets from local IndexedDB.
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleConfirmWipe()}
                      className="flex-1 rounded-md border border-[var(--text)] bg-[var(--text)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--bg)]"
                    >
                      Confirm Wipe
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmWipe(false)}
                      className="faraday-btn rounded-md border px-2.5 py-1.5 text-[11px]"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
