import { describe, it, expect, beforeEach } from 'vitest';
import { useThemeStore } from '../src/stores/themeStore';
import { resolveTheme, readStoredMode, persistMode } from '../src/utils/theme';

// node environment (vitest default) has no window; shim minimal localStorage.
if (typeof window === 'undefined') {
  const store: Record<string, string> = {};
  (globalThis as any).window = {
    localStorage: {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => { store[k] = v; },
      removeItem: (k: string) => { delete store[k]; },
    },
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
  } as any;
}

beforeEach(() => {
  useThemeStore.setState({ mode: 'system', effectiveTheme: 'light' });
  try {
    window.localStorage.removeItem('graphiteweaver-theme');
  } catch {
    // storage unavailable in some environments
  }
});

describe('theme utils', () => {
  it('resolveTheme follows system when mode is system', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('readStoredMode defaults to system and rejects invalid values', () => {
    window.localStorage.setItem('graphiteweaver-theme', 'not-a-mode');
    expect(readStoredMode()).toBe('system');
    window.localStorage.setItem('graphiteweaver-theme', 'dark');
    expect(readStoredMode()).toBe('dark');
  });

  it('persistMode writes the graphiteweaver-theme key', () => {
    persistMode('light');
    expect(window.localStorage.getItem('graphiteweaver-theme')).toBe('light');
  });
});

describe('themeStore', () => {
  it('initialize resolves the effective theme and applies it', () => {
    useThemeStore.getState().initialize();
    const { mode, effectiveTheme } = useThemeStore.getState();
    expect(mode).toBe('system');
    expect(['light', 'dark']).toContain(effectiveTheme);
  });

  it('setMode persists and updates effectiveTheme', () => {
    const { setMode } = useThemeStore.getState();
    setMode('dark');
    const { mode, effectiveTheme } = useThemeStore.getState();
    expect(mode).toBe('dark');
    expect(effectiveTheme).toBe('dark');
    expect(window.localStorage.getItem('graphiteweaver-theme')).toBe('dark');
  });
});
