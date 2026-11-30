// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { PropertiesPanel, NODE_TYPE_OPTIONS } from '../src/components/editor/PropertiesPanel';
import { useGraphStore } from '../src/stores/graphStore';
import { NODE_REGISTRY } from '@graphiteweaver/shared';

describe('PropertiesPanel fan-out editing (T733/T736, SC-003, FR-016)', () => {
  afterEach(() => cleanup());

  it('persists dependsOn selections into the saved graph', () => {
    useGraphStore.setState({
      nodes: [
        {
          id: 'a',
          type: 'reasoner',
          position: { x: 0, y: 0 },
          data: { label: 'A', dependsOn: [] },
        },
        {
          id: 'b',
          type: 'planner',
          position: { x: 0, y: 0 },
          data: { label: 'B' },
        },
      ],
      edges: [],
      selectedNodeId: 'a',
      selectedEdgeId: null,
      history: [{ nodes: [], edges: [] }],
      historyIndex: 0,
    });

    render(<PropertiesPanel />);
    fireEvent.click(screen.getByLabelText('Depends on B'));

    const saved = useGraphStore.getState().saveGraph();
    expect(saved.nodes.find(node => node.id === 'a')?.dependsOn).toEqual(['b']);
  });

  it('derives the node type selector from the shared registry', () => {
    expect(NODE_TYPE_OPTIONS.map(option => option.value).sort()).toEqual(
      Object.keys(NODE_REGISTRY).sort()
    );
  });
});
