import { ContextMenu } from '../ui/ContextMenu';
import { useGraphStore } from '../../stores/graphStore';
import { useClipboardStore } from '../../stores/clipboardStore';
import { useExecutionStore } from '../../stores/executionStore';
import { useUIStore } from '../../stores/uiStore';
import { useReactFlow } from '@xyflow/react';
import type { ClipboardFragment } from '../../utils/clipboard';

export type MenuTarget = 'canvas' | 'node' | 'edge' | 'selection';

interface CanvasContextMenuProps {
  target: MenuTarget;
  targetIds: string[];
  position: { x: number; y: number };
  returnFocusTo: HTMLElement | null;
}

function buildItems(
  target: MenuTarget,
  targetIds: string[],
  runActive: boolean,
  fragment: ClipboardFragment | null,
  onPaste?: () => void
): Array<{
  id: string;
  label: string;
  disabled?: boolean;
  reason?: string;
  shortcut?: string;
  onActivate: () => void;
}> {
  const items: Array<{
    id: string;
    label: string;
    disabled?: boolean;
    reason?: string;
    shortcut?: string;
    onActivate: () => void;
  }> = [];

  const structuralDisabled = runActive;
  const structuralReason = 'Disabled while a run is active';

  const hasSelection = targetIds.length > 0;
  const canCopy = hasSelection && !structuralDisabled;
  const canPaste = Boolean(fragment && fragment.nodes.length > 0) && !structuralDisabled;

  const add = (
    id: string,
    label: string,
    disabled: boolean,
    reason: string | undefined,
    shortcut: string | undefined,
    onActivate: () => void
  ) => {
    items.push({ id, label, disabled: disabled || undefined, reason, shortcut, onActivate });
  };

  if (target === 'canvas') {
    add(
      'paste',
      'Paste',
      !canPaste,
      canPaste ? undefined : fragment ? 'A run is active' : 'Clipboard is empty',
      'Ctrl/Cmd + V',
      () => {
        if (onPaste) onPaste();
        else if (fragment) useGraphStore.getState().pasteFragment(fragment);
        useUIStore.getState().closeContextMenu();
      }
    );
    add('selectAll', 'Select all', false, undefined, 'Ctrl/Cmd + A', () => {
      useGraphStore.getState().selectAll();
      useUIStore.getState().closeContextMenu();
    });
  } else if (target === 'node') {
    add('copy', 'Copy', !canCopy, canCopy ? undefined : 'A run is active', 'Ctrl/Cmd + C', () => {
      useGraphStore.getState().copySelection();
      useUIStore.getState().closeContextMenu();
    });
    add('duplicate', 'Duplicate', structuralDisabled, structuralReason, 'Ctrl/Cmd + D', () => {
      useGraphStore.getState().duplicateSelection();
      useUIStore.getState().closeContextMenu();
    });
    add('delete', 'Delete', structuralDisabled, structuralReason, 'Delete / Backspace', () => {
      useGraphStore.getState().deleteSelection();
      useUIStore.getState().closeContextMenu();
    });
  } else if (target === 'edge') {
    add('editConnection', 'Edit connection', false, undefined, undefined, () => {
      useUIStore.getState().setSidebarTab('properties');
      useUIStore.getState().closeContextMenu();
    });
    add(
      'deleteConnection',
      'Delete connection',
      structuralDisabled,
      structuralReason,
      'Delete / Backspace',
      () => {
        useGraphStore.getState().deleteSelection();
        useUIStore.getState().closeContextMenu();
      }
    );
  } else if (target === 'selection') {
    add('copy', 'Copy', !canCopy, canCopy ? undefined : 'A run is active', 'Ctrl/Cmd + C', () => {
      useGraphStore.getState().copySelection();
      useUIStore.getState().closeContextMenu();
    });
    add('duplicate', 'Duplicate', structuralDisabled, structuralReason, 'Ctrl/Cmd + D', () => {
      useGraphStore.getState().duplicateSelection();
      useUIStore.getState().closeContextMenu();
    });
    add('delete', 'Delete', structuralDisabled, structuralReason, 'Delete / Backspace', () => {
      useGraphStore.getState().deleteSelection();
      useUIStore.getState().closeContextMenu();
    });
  }

  return items;
}

export function CanvasContextMenu({
  target,
  targetIds,
  position,
  returnFocusTo,
}: CanvasContextMenuProps) {
  const { status } = useExecutionStore(state => ({ status: state.status }));
  const fragment = useClipboardStore(state => state.fragment);
  const runActive = status === 'running' || status === 'paused';
  const { isOpen, closeContextMenu } = useUIStore(state => ({
    isOpen: state.contextMenu.isOpen,
    closeContextMenu: state.closeContextMenu,
  }));
  // Resolve the pointer-to-flow conversion safely; when rendered outside a
  // ReactFlow provider (e.g. standalone tests) fall back to the raw position.
  let screenToFlowPosition: (p: { x: number; y: number }) => { x: number; y: number };
  try {
    screenToFlowPosition = useReactFlow().screenToFlowPosition;
  } catch {
    screenToFlowPosition = p => p;
  }

  const handlePaste = () => {
    if (!fragment) return;
    // Canvas-menu paste places the fragment at the pointer (in flow coords);
    // keyboard paste uses a deterministic diagonal offset handled in graphStore.
    const flowPos = screenToFlowPosition({ x: position.x, y: position.y });
    useGraphStore.getState().pasteFragment(fragment, flowPos);
    useUIStore.getState().closeContextMenu();
  };

  const items = buildItems(target, targetIds, runActive, fragment, handlePaste);

  return (
    <ContextMenu
      isOpen={isOpen}
      items={items}
      position={position}
      onClose={closeContextMenu}
      returnFocusTo={returnFocusTo}
    />
  );
}
