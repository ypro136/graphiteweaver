import { create } from 'zustand';
import type { ClipboardFragment } from '../utils/clipboard';

export interface ClipboardStoreState {
  fragment: ClipboardFragment | null;
  pasteCount: number;
  copyFragment: (fragment: ClipboardFragment) => void;
  clearFragment: () => void;
  incrementPasteCount: () => void;
}

export const useClipboardStore = create<ClipboardStoreState>(set => ({
  fragment: null,
  pasteCount: 0,

  copyFragment: fragment => set({ fragment, pasteCount: 0 }),

  clearFragment: () => set({ fragment: null }),

  incrementPasteCount: () => set(state => ({ pasteCount: state.pasteCount + 1 })),
}));
