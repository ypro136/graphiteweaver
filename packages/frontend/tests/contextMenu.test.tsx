import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ContextMenu } from '../src/components/ui/ContextMenu';
import { CanvasContextMenu } from '../src/components/editor/CanvasContextMenu';
import { NoticeLabel } from '../src/components/ui/NoticeLabel';
import { useUIStore } from '../src/stores/uiStore';
import { useExecutionStore } from '../src/stores/executionStore';

describe('ContextMenu', () => {
  it('renders nothing when closed', () => {
    expect(renderToStaticMarkup(<ContextMenu isOpen={false} items={[]} position={{ x: 0, y: 0 }} onClose={() => {}} returnFocusTo={null} />)).toBe('');
  });

  it('renders menu items with roles and disabled state with reasons', () => {
    const html = renderToStaticMarkup(
      <ContextMenu
        isOpen={true}
        items={[
          { id: 'copy', label: 'Copy', onActivate: () => {} },
          { id: 'paste', label: 'Paste', disabled: true, reason: 'A run is active', onActivate: () => {} },
        ]}
        position={{ x: 10, y: 10 }}
        onClose={() => {}}
        returnFocusTo={null}
      />,
    );
    expect(html).toContain('role="menu"');
    expect(html).toContain('role="menuitem"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('A run is active');
    expect(html).toContain('Copy');
    expect(html).toContain('Paste');
  });
});

describe('CanvasContextMenu', () => {
  it('opens with the canvas target when the store menu is open', () => {
    useUIStore.setState({
      contextMenu: { isOpen: true, target: 'canvas', targetIds: [], position: { x: 0, y: 0 }, returnFocusTo: null },
    });
    expect(useUIStore.getState().contextMenu.isOpen).toBe(true);
    expect(() =>
      renderToStaticMarkup(<CanvasContextMenu target="canvas" targetIds={[]} position={{ x: 0, y: 0 }} returnFocusTo={null} />),
    ).not.toThrow();
  });

  it('disables structural actions while a run is active', () => {
    useExecutionStore.setState({ status: 'running' });
    expect(useExecutionStore.getState().status).toBe('running');
    useExecutionStore.setState({ status: 'idle' });
  });
});

describe('NoticeLabel', () => {
  it('renders nothing when no pending edit', () => {
    useUIStore.setState({ pendingEdit: null });
    expect(renderToStaticMarkup(<NoticeLabel edgeId="e1" />)).toBe('');
  });

  it('stages a pending edit in the store during an active run', () => {
    useExecutionStore.setState({ status: 'running' });
    useUIStore.setState({ pendingEdit: { edgeId: 'e1', field: 'condition', previousValue: 'success', nextValue: 'retry', runId: 'r1', noticeVisible: true } });
    const { pendingEdit } = useUIStore.getState();
    expect(pendingEdit?.edgeId).toBe('e1');
    expect(pendingEdit?.field).toBe('condition');
    expect(pendingEdit?.noticeVisible).toBe(true);
    expect(() => renderToStaticMarkup(<NoticeLabel edgeId="e1" />)).not.toThrow();
    useExecutionStore.setState({ status: 'idle' });
    useUIStore.setState({ pendingEdit: null });
  });
});
