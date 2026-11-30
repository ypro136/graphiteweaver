/**
 * utils/theme.ts
 *
 * Theme resolution and persistence for the Harness graph editor.
 *
 * Modes:
 *   - 'system': follows prefers-color-scheme, reacts live to OS changes
 *   - 'light': explicit light theme
 *   - 'dark': explicit dark theme
 *
 * The selected mode is persisted under the `graphiteweaver-theme` localStorage key
 * (renderer-local UI preference; `CliConfig.theme` is CLI-only and is not
 * wired to the editor in this release).
 */

export type ThemeMode = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const STORAGE_KEY = 'graphiteweaver-theme';
export const DEFAULT_MODE: ThemeMode = 'system';

const DOCUMENT = typeof document !== 'undefined' ? document.documentElement : null;

/**
 * Resolve the effective theme from a stored mode and the OS dark signal.
 */
export function resolveTheme(mode: ThemeMode, systemDark: boolean): ResolvedTheme {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  return systemDark ? 'dark' : 'light';
}

/**
 * Apply a resolved theme to the document element:
 *   - `dark` class when dark
 *   - `data-theme="light" | "dark"`
 *   - `style.colorScheme` so native controls match
 */
export function applyTheme(theme: ResolvedTheme): void {
  if (!DOCUMENT) return;
  if (theme === 'dark') {
    DOCUMENT.classList.add('dark');
    DOCUMENT.dataset.theme = 'dark';
  } else {
    DOCUMENT.classList.remove('dark');
    DOCUMENT.dataset.theme = 'light';
  }
  DOCUMENT.style.colorScheme = theme;
}

/**
 * Read the stored theme mode. Absent or invalid values resolve to `system`.
 * Storage access is wrapped so private-mode / blocked-cookie environments
 * never throw.
 */
export function readStoredMode(): ThemeMode {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw;
  } catch {
    // Storage unavailable; fall through to default.
  }
  return DEFAULT_MODE;
}

/**
 * Persist the chosen theme mode.
 */
export function persistMode(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Storage unavailable; preference is not persisted this session.
  }
}
