import { describe, it, expect, beforeEach } from 'vitest';
import type { GraphDefinition } from '@graphiteweaver/shared';
import { isDisabledNodeType } from '@graphiteweaver/shared';
import { useGraphStore } from '../src/stores/graphStore';
import { useToastStore } from '../src/stores/toastStore';
import type { ClipboardFragment } from '../src/utils/clipboard';

function disabledGraph(): GraphDefinition {
  return {
    id: 'graph-disabled',
    name: 'Legacy',
    version: 4,
    nodes: [
      {
        id: 'enabled-1',
        type: 'prompt-engineer',
        position: { x: 0, y: 0 },
        config: {},
        label: 'Prompt Engineer',
      },
      {
        id: 'legacy-1',
        type: 'string-to-number',
        position: { x: 100, y: 0 },
        config: {},
        label: 'Old String to Number',
      },
    ],
    edges: [{ id: 'edge-1', source: 'legacy-1', target: 'enabled-1' }],
    metadata: { entryPoints: ['enabled-1'] },
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('disabled node types (FR-051/FR-052, SC-019, T099/T100)', () => {
  beforeEach(() => {
    useGraphStore.setState({
      nodes: [],
      edges: [],
      history: [{ nodes: [], edges: [] }],
      historyIndex: 0,
      selectedNodeId: null,
      selectedEdgeId: null,
    });
    useToastStore.setState({ toasts: [] });
  });

  it('declares the three lossy converters as disabled', () => {
    expect(isDisabledNodeType('string-to-number')).toBe(true);
    expect(isDisabledNodeType('number-to-string')).toBe(true);
    expect(isDisabledNodeType('array-to-object')).toBe(true);
    expect(isDisabledNodeType('string-to-object')).toBe(false);
    expect(isDisabledNodeType('text-input')).toBe(false);
  });

  it('drops disabled nodes and incident connections on load with one undo entry', () => {
    const graph = disabledGraph();
    useGraphStore.getState().loadGraph(graph);

    const state = useGraphStore.getState();
    expect(state.nodes.map(node => node.id)).toEqual(['enabled-1']);
    expect(state.edges).toHaveLength(0);
    // Two history entries: the complete load snapshot and the dropped state.
    expect(state.history).toHaveLength(2);
    expect(state.historyIndex).toBe(1);

    const droppedToast = useToastStore
      .getState()
      .toasts.find(toast => toast.message.includes('Dropped disabled node'));
    expect(droppedToast?.message).toContain('Old String to Number');
    expect(droppedToast?.message).toContain('string-to-number');

    // Undo restores the dropped node and its connection to the canvas.
    useGraphStore.getState().undo();
    const restored = useGraphStore.getState();
    expect(restored.nodes.map(node => node.id).sort()).toEqual(['enabled-1', 'legacy-1']);
    expect(restored.edges.map(edge => edge.id)).toEqual(['edge-1']);

    // The on-disk graph object is untouched until the user saves.
    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges).toHaveLength(1);
  });

  it('drops disabled nodes from a pasted clipboard fragment and reports them', () => {
    const fragment: ClipboardFragment = {
      version: 1,
      sourceGraphId: 'other-graph',
      nodes: [
        {
          id: 'legacy-paste',
          type: 'array-to-object',
          position: { x: 0, y: 0 },
          data: { label: 'Legacy Converter' },
        },
        {
          id: 'text-paste',
          type: 'text-input',
          position: { x: 0, y: 0 },
          data: { label: 'Text Input', text: 'hello' },
        },
      ],
      edges: [],
      counts: { nodes: 2, edges: 0, droppedEdges: 0, droppedReferences: 0 },
      origin: { x: 0, y: 0 },
    };

    useGraphStore.getState().pasteFragment(fragment);
    const state = useGraphStore.getState();
    expect(state.nodes).toHaveLength(1);
    expect(state.nodes[0].type).toBe('text-input');
    expect(
      useToastStore
        .getState()
        .toasts.some(toast => toast.message.includes('Legacy Converter'))
    ).toBe(true);
  });
});
