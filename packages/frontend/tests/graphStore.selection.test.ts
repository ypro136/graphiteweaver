import { describe, it, expect, beforeEach } from 'vitest';
import { useGraphStore } from '../src/stores/graphStore';

function node(id: string, x = 0, y = 0) {
  return {
    id,
    type: 'prompt-engineer',
    position: { x, y },
    data: { label: id, status: 'idle' },
    selected: false,
  } as any;
}

function conn(id: string, source: string, target: string) {
  return {
    id,
    source,
    target,
    type: 'conditional',
    data: { condition: 'success' },
    selected: false,
  } as any;
}

describe('graphStore selection / bulk delete', () => {
  beforeEach(() => {
    const initNodes = [node('n1'), node('n2'), node('n3')];
    const initEdges = [conn('e1', 'n1', 'n2'), conn('e2', 'n2', 'n3')];
    useGraphStore.setState({
      nodes: initNodes,
      edges: initEdges,
      selectedNodeId: null,
      selectedEdgeId: null,
      history: [{ nodes: initNodes, edges: initEdges }],
      historyIndex: 0,
    });
  });

  const getState = () => useGraphStore.getState();

  it('deleteSelection removes selected nodes, selected edges and incident edges in one undoable action', () => {
    const { deleteSelection, undo, canUndo } = getState();
    const n2 = getState().nodes.find(n => n.id === 'n2')!;
    const e1 = getState().edges.find(e => e.id === 'e1')!;
    n2.selected = true;
    e1.selected = true;

    deleteSelection();

    const after = getState();
    expect(after.nodes.find(n => n.id === 'n2')).toBeUndefined();
    expect(after.edges.find(e => e.id === 'e1')).toBeUndefined();
    expect(after.edges.find(e => e.id === 'e2')).toBeUndefined(); // incident to n2
    expect(after.nodes.find(n => n.id === 'n1')).toBeDefined();
    expect(after.nodes.find(n => n.id === 'n3')).toBeDefined();
    expect(getState().historyIndex).toBeGreaterThan(0);

    undo();
    const restored = getState();
    expect(restored.nodes.find(n => n.id === 'n2')).toBeDefined();
    expect(restored.edges.find(e => e.id === 'e1')).toBeDefined();
    expect(restored.edges.find(e => e.id === 'e2')).toBeDefined();
  });

  it('selectAll selects every node and connection', () => {
    const { selectAll } = getState();
    selectAll();
    const s = getState();
    expect(s.nodes.every((n: any) => n.selected)).toBe(true);
    expect(s.edges.every((e: any) => e.selected)).toBe(true);
  });

  it('clearSelection clears selection flags and primary ids', () => {
    const { selectAll, clearSelection } = getState();
    selectAll();
    clearSelection();
    const s = getState();
    expect(s.nodes.some((n: any) => n.selected)).toBe(false);
    expect(s.edges.some((e: any) => e.selected)).toBe(false);
    expect(s.selectedNodeId).toBeNull();
    expect(s.selectedEdgeId).toBeNull();
  });

  it('bulk delete of 50 mixed items is undone in one step', () => {
    const { deleteSelection, selectAll, undo } = getState();
    const state = getState();
    for (let i = 0; i < 25; i++) {
      state.nodes.push(node(`bulk-n${i}`, i, i));
    }
    for (let i = 0; i < 25; i++) {
      state.edges.push(conn(`bulk-e${i}`, `bulk-n${i}`, `bulk-n${(i + 1) % 25}`));
    }
    selectAll();
    deleteSelection();
    const after = getState();
    expect(after.nodes.length).toBe(0);
    expect(after.edges.length).toBe(0);
    expect(getState().historyIndex).toBeGreaterThan(0);
    undo();
    const restored = getState();
    expect(restored.nodes.length).toBe(3 + 25);
    expect(restored.edges.length).toBe(2 + 25);
  });
});
