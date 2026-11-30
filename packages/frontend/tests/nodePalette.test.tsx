// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { NodePalette } from '../src/components/editor/NodePalette';
import { useGraphStore } from '../src/stores/graphStore';

describe('NodePalette add-to-canvas fallback (T733 UX)', () => {
  beforeEach(() => {
    useGraphStore.setState({
      nodes: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
      history: [{ nodes: [], edges: [] }],
      historyIndex: 0,
    });
  });
  afterEach(() => cleanup());

  it('adds a node when the + button is clicked', () => {
    render(<NodePalette />);
    fireEvent.click(screen.getByLabelText('Add Reasoner to canvas'));

    const nodes = useGraphStore.getState().nodes;
    expect(nodes).toHaveLength(1);
    expect(nodes[0].type).toBe('reasoner');
    expect(nodes[0].data?.label).toBe('Reasoner');
  });
});
