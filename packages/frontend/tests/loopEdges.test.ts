import { describe, it, expect, beforeEach } from 'vitest';
import type { GraphDefinition } from '@graphiteweaver/shared';
import { useGraphStore } from '../src/stores/graphStore';
import { useToastStore } from '../src/stores/toastStore';
import { useExecutionStore } from '../src/stores/executionStore';
import { useUIStore } from '../src/stores/uiStore';
import { buildFragment, pasteFragment } from '../src/utils/clipboard';

function rfNode(id: string, type: string, data: Record<string, unknown> = {}) {
  return { id, type, position: { x: 0, y: 0 }, data: { label: id, status: 'idle', ...data } } as never;
}

const state = () => useGraphStore.getState();

describe('explicit loop edges (FR-082..FR-085)', () => {
  beforeEach(() => {
    useExecutionStore.setState({ status: 'idle', runId: null });
    useToastStore.setState({ toasts: [] });
    useUIStore.setState({ pendingLoopConnection: null });
    useGraphStore.setState({
      nodes: [
        rfNode('a', 'text-append', { separator: '' }),
        rfNode('b', 'text-append', { separator: '' }),
      ],
      edges: [
        {
          id: 'edge-ab',
          source: 'a',
          target: 'b',
          sourceHandle: 'text',
          targetHandle: 'first',
          type: 'conditional',
          data: { condition: 'success', loop: false },
        } as never,
      ],
      selectedNodeId: null,
      selectedEdgeId: null,
      history: [{ nodes: [], edges: [] }],
      historyIndex: 0,
    });
  });

  it('offers a loop edge instead of silently adding a cycle-closing connection', () => {
    state().onConnect({ source: 'b', target: 'a', sourceHandle: 'text', targetHandle: 'first' });
    // No edge is added until the user chooses.
    expect(state().edges).toHaveLength(1);
    expect(useUIStore.getState().pendingLoopConnection).not.toBeNull();

    state().confirmLoopConnection();
    expect(state().edges).toHaveLength(2);
    const created = state().edges.find(edge => edge.id !== 'edge-ab');
    expect((created?.data as { loop?: boolean }).loop).toBe(true);
    expect(useUIStore.getState().pendingLoopConnection).toBeNull();
    expect(useToastStore.getState().toasts.some(t => /loop edge/i.test(t.message))).toBe(true);
  });

  it('cancels a pending cycle-closing connection without adding an edge', () => {
    state().onConnect({ source: 'b', target: 'a', sourceHandle: 'text', targetHandle: 'first' });
    state().cancelLoopConnection();
    expect(state().edges).toHaveLength(1);
    expect(useUIStore.getState().pendingLoopConnection).toBeNull();
  });

  it('clears a pending loop offer on graph load', () => {
    state().onConnect({ source: 'b', target: 'a', sourceHandle: 'text', targetHandle: 'first' });
    expect(useUIStore.getState().pendingLoopConnection).not.toBeNull();
    state().loadGraph({
      id: 'other-graph',
      name: 'Other',
      version: 1,
      nodes: [],
      edges: [],
      metadata: { entryPoints: [] },
      createdAt: 0,
      updatedAt: 0,
    });
    expect(useUIStore.getState().pendingLoopConnection).toBeNull();
  });

  it('clears a pending loop offer when an endpoint is deleted', () => {
    state().onConnect({ source: 'b', target: 'a', sourceHandle: 'text', targetHandle: 'first' });
    expect(useUIStore.getState().pendingLoopConnection).not.toBeNull();
    state().deleteNode('a');
    expect(useUIStore.getState().pendingLoopConnection).toBeNull();
  });

  it('preserves the loop flag through undo and redo', () => {
    // Snapshot the initial edge so undo restores one edge, not an empty graph.
    state().pushHistory();
    state().onConnect({ source: 'b', target: 'a', sourceHandle: 'text', targetHandle: 'first' });
    state().confirmLoopConnection();
    expect(state().edges).toHaveLength(2);
    state().undo();
    expect(state().edges).toHaveLength(1);
    state().redo();
    const restored = state().edges.find(edge => edge.id !== 'edge-ab');
    expect((restored?.data as { loop?: boolean }).loop).toBe(true);
  });

  it('refuses to convert a cycle-closing loop edge back to forward', () => {
    state().onConnect({ source: 'b', target: 'a', sourceHandle: 'text', targetHandle: 'first' });
    state().confirmLoopConnection();
    const created = state().edges.find(edge => edge.id !== 'edge-ab')!;
    state().setEdgeLoop(created.id, false);
    const stillLoop = state().edges.find(edge => edge.id === created.id);
    expect((stillLoop?.data as { loop?: boolean }).loop).toBe(true);
    expect(useToastStore.getState().toasts.some(t => /cannot become a forward edge/.test(t.message))).toBe(
      true
    );
  });

  it('persists the loop flag through save/load', () => {
    const graph: GraphDefinition = {
      id: 'loop-graph',
      name: 'Loop',
      version: 5,
      nodes: [
        { id: 'a', type: 'text-append', position: { x: 0, y: 0 }, config: {} },
        { id: 'b', type: 'text-append', position: { x: 100, y: 0 }, config: {} },
      ],
      edges: [
        {
          id: 'e1',
          source: 'a',
          target: 'b',
          sourceHandle: 'text',
          targetHandle: 'first',
          condition: 'success',
        },
        {
          id: 'e2',
          source: 'b',
          target: 'a',
          sourceHandle: 'text',
          targetHandle: 'first',
          condition: 'success',
          loop: true,
        },
      ],
      metadata: { entryPoints: ['a'] },
      createdAt: 0,
      updatedAt: 0,
    };
    state().loadGraph(graph);
    const loopEdge = state().edges.find(edge => edge.id === 'e2');
    expect((loopEdge?.data as { loop?: boolean }).loop).toBe(true);
    const saved = state().saveGraph();
    expect(saved.edges.find(edge => edge.id === 'e2')?.loop).toBe(true);
  });

  it('preserves the loop flag through a clipboard fragment', () => {
    const nodes = [
      { id: 'n1', type: 'text-append', position: { x: 0, y: 0 }, data: { label: 'n1' } },
      { id: 'n2', type: 'text-append', position: { x: 100, y: 0 }, data: { label: 'n2' } },
    ] as never[];
    const fragment = buildFragment(
      nodes,
      [
        {
          id: 'e1',
          source: 'n1',
          target: 'n2',
          sourceHandle: 'text',
          targetHandle: 'first',
          data: { condition: 'success', loop: true },
        } as never,
      ],
      'graph'
    );
    expect(fragment.edges[0].loop).toBe(true);
    const result = pasteFragment(fragment, new Set(['text-append']));
    expect((result.edges[0].data as { loop?: boolean }).loop).toBe(true);
  });
});
