import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CanvasLegend } from '../src/components/editor/CanvasLegend';
import { ConnectionTooltip } from '../src/components/editor/ConnectionTooltip';
import { useConnectionTooltipStore } from '../src/stores/connectionTooltipStore';

describe('CanvasLegend', () => {
  it('hides the legend content when closed (toggle button still present)', () => {
    const html = renderToStaticMarkup(<CanvasLegend isOpen={false} onToggle={() => {}} />);
    expect(html).toContain('Legend');
    expect(html).not.toContain('Node Types');
  });

  it('renders node types, statuses, connection families and condition badges when open', () => {
    const html = renderToStaticMarkup(<CanvasLegend isOpen={true} onToggle={() => {}} />);
    expect(html).toContain('Node Types');
    expect(html).toContain('Node Status');
    expect(html).toContain('Connection Families');
    expect(html).toContain('Decisions (Condition)');
    for (const label of ['Text', 'Numeric', 'Structured', 'Collection', 'Unknown']) {
      expect(html).toContain(label);
    }
    for (const glyph of ['✓', '✗', '⟳', '→']) {
      expect(html).toContain(glyph);
    }
  });
});

describe('ConnectionTooltip', () => {
  it('renders nothing when not visible', () => {
    useConnectionTooltipStore.setState({ visible: false });
    expect(renderToStaticMarkup(<ConnectionTooltip />)).toBe('');
  });

  it('tracks visibility in the store', () => {
    useConnectionTooltipStore.setState({ visible: false, hoveredEdgeId: null });
    expect(useConnectionTooltipStore.getState().visible).toBe(false);
    useConnectionTooltipStore.setState({ visible: true, hoveredEdgeId: 'e1', anchor: { x: 1, y: 1 } });
    expect(useConnectionTooltipStore.getState().visible).toBe(true);
    useConnectionTooltipStore.setState({ visible: false, hoveredEdgeId: null });
  });
});
