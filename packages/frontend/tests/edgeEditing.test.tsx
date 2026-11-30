import { describe, it, expect, beforeEach } from 'vitest';
import { useGraphStore } from '../src/stores/graphStore';
import { useExecutionStore } from '../src/stores/executionStore';
import { useUIStore } from '../src/stores/uiStore';

function node(id: string, type = 'prompt-engineer') {
  return { id, type, position: { x: 0, y: 0 }, data: { label: id, status: 'idle' } } as any;
}

function conn(id: string, source: string, target: string, condition = 'success') {
  return {
    id,
    source,
    target,
    type: 'conditional',
    data: { condition },
  } as any;
}

const getState = () => useGraphStore.getState();

describe('graphStore connection editing', () => {
  beforeEach(() => {
    useExecutionStore.setState({ status: 'idle', runId: null });
    useUIStore.setState({ pendingEdit: null });
    useGraphStore.setState({
      nodes: [node('n1'), node('n2', 'planner'), node('n3')],
      edges: [],
      selectedNodeId: null,
      selectedEdgeId: null,
      history: [{ nodes: [], edges: [] }],
      historyIndex: 0,
    });
  });

  it('onConnect validates handles and rejects incompatible connections', () => {
    const { onConnect } = getState();
    // prompt-engineer output 'task' (string) -> planner input 'task' (string): compatible
    onConnect({ source: 'n1', target: 'n2', sourceHandle: 'task', targetHandle: 'task' });
    expect(getState().edges).toHaveLength(1);

    // planner output 'plan' (object) -> prompt-engineer input 'task' (string): incompatible
    const before = getState().edges.length;
    onConnect({ source: 'n2', target: 'n1', sourceHandle: 'plan', targetHandle: 'task' });
    expect(getState().edges.length).toBe(before);
  });

  it('updateEdgeData updates condition immediately in normal mode and is undoable', () => {
    const { onConnect, updateEdgeData, undo } = getState();
    onConnect({ source: 'n1', target: 'n2', sourceHandle: 'task', targetHandle: 'task' });
    const edgeId = getState().edges[0].id;
    updateEdgeData(edgeId, { field: 'condition', value: 'retry' });
    expect((getState().edges.find(e => e.id === edgeId) as any).data.condition).toBe('retry');
    undo();
    expect((getState().edges.find(e => e.id === edgeId) as any).data.condition).toBe('success');
  });

  it('updateEdgeData stages a PendingNextRunEdit while a run is active without mutating the edge', () => {
    const { onConnect, updateEdgeData } = getState();
    // Connections are blocked by the canvas while a run is active, so create
    // the edge first, then enter the running state.
    onConnect({ source: 'n1', target: 'n2', sourceHandle: 'task', targetHandle: 'task' });
    const edgeId = getState().edges[0].id;
    useExecutionStore.setState({ status: 'running', runId: 'r1' });
    updateEdgeData(edgeId, { field: 'condition', value: 'failure' });
    const edge = getState().edges.find(e => e.id === edgeId) as any;
    // Running snapshot untouched
    expect(edge.data.condition).toBe('success');
    // Pending edit staged in uiStore
    const { pendingEdit } = useUIStore.getState();
    expect(pendingEdit?.edgeId).toBe(edgeId);
    expect(pendingEdit?.field).toBe('condition');
    expect(pendingEdit?.nextValue).toBe('failure');
    expect(pendingEdit?.noticeVisible).toBe(true);
    useExecutionStore.setState({ status: 'idle', runId: null });
    useUIStore.setState({ pendingEdit: null });
  });
});
