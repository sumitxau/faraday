import type { ThemeId } from '../types/chat';

export const THEME_STORAGE_KEY = 'faraday-theme';
export const DEFAULT_THEME_ID: ThemeId = 'paper-light';

export interface ThemeTokens {
  bg: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  fontUi: string;
  fontMono: string;
  colorScheme: 'light' | 'dark';
}

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  tokens: ThemeTokens;
}

const SANS_UI_FONT =
  "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const MONO_FONT =
  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

export const THEMES: Record<ThemeId, ThemeDefinition> = {
  'paper-light': {
    id: 'paper-light',
    label: 'Paper Light',
    tokens: {
      bg: '#FFFCF0',
      surface: '#F2F0E5',
      border: '#E6E4D9',
      text: '#100F0F',
      muted: '#6F6E69',
      fontUi: SANS_UI_FONT,
      fontMono: MONO_FONT,
      colorScheme: 'light',
    },
  },
  'carbon-dark': {
    id: 'carbon-dark',
    label: 'Carbon Dark',
    tokens: {
      bg: '#121212',
      surface: '#1C1C1C',
      border: '#2A2A2A',
      text: '#EDEDED',
      muted: '#8E8E8E',
      fontUi: SANS_UI_FONT,
      fontMono: MONO_FONT,
      colorScheme: 'dark',
    },
  },
  'mono-terminal': {
    id: 'mono-terminal',
    label: 'Mono Terminal',
    tokens: {
      bg: '#0B0B0B',
      surface: '#141414',
      border: '#262626',
      text: '#F4F4F4',
      muted: '#8E8E8E',
      fontUi: MONO_FONT,
      fontMono: MONO_FONT,
      colorScheme: 'dark',
    },
  },
};

export const THEME_LIST: ThemeDefinition[] = [
  THEMES['paper-light'],
  THEMES['carbon-dark'],
  THEMES['mono-terminal'],
];

export function isValidThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && value in THEMES;
}

export function getSavedTheme(): ThemeId {
  if (typeof window === 'undefined') {
    return DEFAULT_THEME_ID;
  }
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidThemeId(raw) ? raw : DEFAULT_THEME_ID;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

export function saveTheme(themeId: ThemeId): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export function applyTheme(themeId: ThemeId, root?: HTMLElement): ThemeDefinition {
  const definition = THEMES[isValidThemeId(themeId) ? themeId : DEFAULT_THEME_ID];
  const target = root ?? (typeof document !== 'undefined' ? document.documentElement : undefined);
  if (!target) {
    return definition;
  }

  const { tokens } = definition;
  target.dataset.theme = definition.id;
  target.style.colorScheme = tokens.colorScheme;
  target.style.setProperty('--bg', tokens.bg);
  target.style.setProperty('--surface', tokens.surface);
  target.style.setProperty('--border', tokens.border);
  target.style.setProperty('--text', tokens.text);
  target.style.setProperty('--muted', tokens.muted);
  target.style.setProperty('--font-ui', tokens.fontUi);
  target.style.setProperty('--font-mono', tokens.fontMono);
  target.style.backgroundColor = tokens.bg;
  target.style.color = tokens.text;
  target.style.fontFamily = tokens.fontUi;

  return definition;
}

export function setTheme(themeId: ThemeId): ThemeDefinition {
  const definition = applyTheme(themeId);
  saveTheme(definition.id);
  return definition;
}

/**
 * Call synchronously before React mounts to apply the saved theme with zero flicker.
 */
export function initTheme(): ThemeDefinition {
  return applyTheme(getSavedTheme());
}

/**
 * Returns the next theme in order (Paper Light -> Carbon Dark -> Mono Terminal).
 */
export function cycleTheme(current: ThemeId): ThemeId {
  const idx = THEME_LIST.findIndex((t) => t.id === current);
  const next = THEME_LIST[(idx + 1) % THEME_LIST.length] ?? THEMES[DEFAULT_THEME_ID];
  return next.id;
}

/**
 * Subscribes to theme updates made in other extension views (e.g., Side Panel <-> Full Tab).
 */
export function subscribeToThemeChanges(listener: (themeId: ThemeId) => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const handler = (event: StorageEvent) => {
    if (event.key !== THEME_STORAGE_KEY || !isValidThemeId(event.newValue)) return;
    applyTheme(event.newValue);
    listener(event.newValue);
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}

/**
 * Generates static CSS rules for all three themes so extension stylesheets can
 * style `[data-theme="..."]` directly without waiting for JS.
 */
export function getThemeCssVariablesText(): string {
  return THEME_LIST.map(({ id, tokens }) => {
    const selector =
      id === DEFAULT_THEME_ID ? `:root, [data-theme="${id}"]` : `[data-theme="${id}"]`;
    return [
      `${selector} {`,
      `  color-scheme: ${tokens.colorScheme};`,
      `  --bg: ${tokens.bg};`,
      `  --surface: ${tokens.surface};`,
      `  --border: ${tokens.border};`,
      `  --text: ${tokens.text};`,
      `  --muted: ${tokens.muted};`,
      `  --font-ui: ${tokens.fontUi};`,
      `  --font-mono: ${tokens.fontMono};`,
      `}`,
    ].join('\n');
  }).join('\n\n');
}
