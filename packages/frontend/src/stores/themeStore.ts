import { create } from 'zustand';
import type { ThemeMode, ResolvedTheme } from '../utils/theme';
import {
  DEFAULT_MODE,
  resolveTheme,
  applyTheme,
  readStoredMode,
  persistMode,
} from '../utils/theme';

export interface ThemeState {
  mode: ThemeMode;
  effectiveTheme: ResolvedTheme;
  setMode: (mode: ThemeMode) => void;
  initialize: () => void;
}

const MEDIA_QUERY = '(prefers-color-scheme: dark)';

function isSystemDark(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia(MEDIA_QUERY).matches;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: DEFAULT_MODE,
  effectiveTheme: 'light',

  setMode: mode => {
    const systemDark = isSystemDark();
    const effective = resolveTheme(mode, systemDark);
    persistMode(mode);
    applyTheme(effective);
    set({ mode, effectiveTheme: effective });
  },

  initialize: () => {
    const mode = readStoredMode();
    const systemDark = isSystemDark();
    const effective = resolveTheme(mode, systemDark);
    applyTheme(effective);
    set({ mode, effectiveTheme: effective });

    // `system` follows OS preference changes; explicit modes ignore them.
    if (mode === 'system' && typeof window !== 'undefined' && window.matchMedia) {
      const media = window.matchMedia(MEDIA_QUERY);
      const handler = (event: MediaQueryListEvent) => {
        const current = get();
        if (current.mode !== 'system') return;
        const effective = resolveTheme('system', event.matches);
        applyTheme(effective);
        set({ effectiveTheme: effective });
      };
      media.addEventListener('change', handler);
    }
  },
}));
