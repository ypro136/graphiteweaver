import { create } from 'zustand';
import type { Connection } from '@xyflow/react';

export type SidebarTab = 'palette' | 'properties' | 'log';

export type ContextMenuTarget = 'canvas' | 'node' | 'edge' | 'selection';

export interface ContextMenuPosition {
  x: number;
  y: number;
}

export interface ContextMenuState {
  isOpen: boolean;
  target: ContextMenuTarget;
  targetIds: string[];
  position: ContextMenuPosition;
  returnFocusTo: HTMLElement | null;
}

export interface UIState {
  sidebarTab: SidebarTab;
  setSidebarTab: (tab: SidebarTab) => void;
  contextMenu: ContextMenuState;
  openContextMenu: (
    target: ContextMenuTarget,
    targetIds: string[],
    position: ContextMenuPosition,
    returnFocusTo: HTMLElement | null
  ) => void;
  closeContextMenu: () => void;
  pendingEdit: PendingNextRunEdit | null;
  setPendingEdit: (edit: PendingNextRunEdit | null) => void;
  /** FR-083/T184: a cycle-closing connection awaiting the user's loop decision. */
  pendingLoopConnection: Connection | null;
  setPendingLoopConnection: (connection: Connection | null) => void;
}

export interface PendingNextRunEdit {
  edgeId: string;
  field: 'condition' | 'label';
  previousValue: string | undefined;
  nextValue: string | undefined;
  runId: string | null;
  noticeVisible: boolean;
}

export const useUIStore = create<UIState>(set => ({
  sidebarTab: 'palette',
  setSidebarTab: (tab: SidebarTab) => set({ sidebarTab: tab }),

  contextMenu: {
    isOpen: false,
    target: 'canvas',
    targetIds: [],
    position: { x: 0, y: 0 },
    returnFocusTo: null,
  },

  openContextMenu: (target, targetIds, position, returnFocusTo) =>
    set({
      contextMenu: {
        isOpen: true,
        target,
        targetIds,
        position,
        returnFocusTo,
      },
    }),

  closeContextMenu: () =>
    set(state => ({
      contextMenu: { ...state.contextMenu, isOpen: false },
    })),

  pendingEdit: null,
  setPendingEdit: (edit: PendingNextRunEdit | null) => set({ pendingEdit: edit }),

  pendingLoopConnection: null,
  setPendingLoopConnection: connection => set({ pendingLoopConnection: connection }),
}));
