import { create } from 'zustand';
import type { HarnessConfig } from '@graphiteweaver/shared';

interface ConfigState {
  effectiveConfig: HarnessConfig | null;
  sources: Record<string, 'default' | 'global' | 'project' | 'env'>;
  loading: boolean;
  setConfig: (
    config: HarnessConfig,
    sources: Record<string, 'default' | 'global' | 'project' | 'env'>
  ) => void;
  setLoading: (loading: boolean) => void;
}

export const useConfigStore = create<ConfigState>()(set => ({
  effectiveConfig: null,
  sources: {},
  loading: false,
  setConfig: (
    config: HarnessConfig,
    sources: Record<string, 'default' | 'global' | 'project' | 'env'>
  ) => set({ effectiveConfig: config, sources, loading: false }),
  setLoading: (loading: boolean) => set({ loading }),
}));
