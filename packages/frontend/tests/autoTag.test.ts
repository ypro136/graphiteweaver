import { describe, it, expect, beforeEach } from 'vitest';
import { useGraphStore } from '../src/stores/graphStore';
import { useToastStore } from '../src/stores/toastStore';
import { useExecutionStore } from '../src/stores/executionStore';
import { buildFragment, pasteFragment } from '../src/utils/clipboard';

function rfNode(id: string, type: string, data: Record<string, unknown> = {}) {
  return {
    id,
    type,
    position: { x: 0, y: 0 },
    data: { label: id, status: 'idle', ...data },
  } as never;
}

function reset(nodes: ReturnType<typeof rfNode>[] = []) {
  useExecutionStore.setState({ status: 'idle', runId: null });
  useToastStore.setState({ toasts: [] });
  useGraphStore.setState({
    nodes,
    edges: [],
    selectedNodeId: null,
    selectedEdgeId: null,
    history: [{ nodes: [], edges: [] }],
    historyIndex: 0,
  });
}

const state = () => useGraphStore.getState();

describe('fan-out auto-tagging (FR-078/FR-079/FR-080)', () => {
  beforeEach(() => reset());

  it('tags an untagged target from a tagged source in one undo step', () => {
    reset([
      rfNode('src', 'text-input', { fanoutGroup: 'g1', text: 'a' }),
      rfNode('dst', 'text-append', { separator: '' }),
    ]);
    state().onConnect({
      source: 'src',
      target: 'dst',
      sourceHandle: 'text',
      targetHandle: 'first',
    });
    const nodes = state().nodes as Array<{ id: string; data: Record<string, unknown> }>;
    expect(nodes.find(n => n.id === 'src')?.data.fanoutGroup).toBe('g1');
    expect(nodes.find(n => n.id === 'dst')?.data.fanoutGroup).toBe('g1');
    expect(state().edges).toHaveLength(1);
    expect(state().history).toHaveLength(2);
    expect(useToastStore.getState().toasts.some(t => /Auto-tagged/.test(t.message))).toBe(true);
  });

  it('tags an untagged source from a tagged target (opposite direction)', () => {
    reset([
      rfNode('src', 'text-input', { text: 'a' }),
      rfNode('dst', 'text-append', { fanoutGroup: 'g1', separator: '' }),
    ]);
    state().onConnect({
      source: 'src',
      target: 'dst',
      sourceHandle: 'text',
      targetHandle: 'first',
    });
    const nodes = state().nodes as Array<{ id: string; data: Record<string, unknown> }>;
    expect(nodes.find(n => n.id === 'src')?.data.fanoutGroup).toBe('g1');
  });

  it('uses a derived controller group name for an item edge and never tags the controller', () => {
    reset([
      rfNode('fan', 'array-fanout', {
        itemType: 'string',
        maxConcurrency: 1,
        stopOnFirstError: false,
      }),
      rfNode('dst', 'text-append', { separator: '' }),
    ]);
    state().onConnect({
      source: 'fan',
      target: 'dst',
      sourceHandle: 'item',
      targetHandle: 'first',
    });
    const nodes = state().nodes as Array<{ id: string; data: Record<string, unknown> }>;
    const generated = nodes.find(n => n.id === 'fan')?.data.groupName;
    expect(typeof generated).toBe('string');
    expect((generated as string).length).toBeGreaterThan(0);
    expect(nodes.find(n => n.id === 'dst')?.data.fanoutGroup).toBe(generated);
    expect(nodes.find(n => n.id === 'fan')?.data.fanoutGroup).toBeUndefined();
    expect(state().edges).toHaveLength(1);
  });

  it('auto-tags the item target when reconnecting the item edge', () => {
    reset([
      rfNode('fan', 'array-fanout', {
        groupName: 'rf',
        itemType: 'string',
        maxConcurrency: 1,
        stopOnFirstError: false,
      }),
      rfNode('old', 'text-append', { fanoutGroup: 'rf', separator: '' }),
      rfNode('next', 'text-append', { separator: '' }),
    ]);
    useGraphStore.setState({
      edges: [
        {
          id: 'item-edge',
          source: 'fan',
          target: 'old',
          sourceHandle: 'item',
          targetHandle: 'first',
          type: 'conditional',
          data: { condition: 'success' },
        } as never,
      ],
    });
    state().reconnectEdge('item-edge', {
      source: 'fan',
      target: 'next',
      sourceHandle: 'item',
      targetHandle: 'first',
    });
    const nodes = state().nodes as Array<{ id: string; data: Record<string, unknown> }>;
    expect(nodes.find(n => n.id === 'next')?.data.fanoutGroup).toBe('rf');
    expect(state().edges[0].target).toBe('next');
  });

  it('allows controller non-item outputs into its own group without tagging the controller', () => {
    reset([
      rfNode('fan', 'array-fanout', {
        groupName: 'rf',
        itemType: 'string',
        maxConcurrency: 1,
        stopOnFirstError: false,
      }),
      rfNode('member', 'text-append', { fanoutGroup: 'rf', separator: '' }),
    ]);
    state().onConnect({
      source: 'fan',
      target: 'member',
      sourceHandle: 'index',
      targetHandle: 'first',
    });
    const nodes = state().nodes as Array<{ id: string; data: Record<string, unknown> }>;
    expect(state().edges).toHaveLength(1);
    expect(nodes.find(n => n.id === 'fan')?.data.fanoutGroup).toBeUndefined();
    expect(nodes.find(n => n.id === 'member')?.data.fanoutGroup).toBe('rf');
  });

  it('rejects a connection between different groups', () => {
    reset([
      rfNode('src', 'text-input', { fanoutGroup: 'g1', text: 'a' }),
      rfNode('dst', 'text-append', { fanoutGroup: 'g2', separator: '' }),
    ]);
    state().onConnect({
      source: 'src',
      target: 'dst',
      sourceHandle: 'text',
      targetHandle: 'first',
    });
    expect(state().edges).toHaveLength(0);
    expect(
      useToastStore.getState().toasts.some(t => /different fan-out groups/.test(t.message))
    ).toBe(true);
  });

  it('keeps the tag when the edge is deleted and supports an undoable remove', () => {
    reset([
      rfNode('src', 'text-input', { fanoutGroup: 'g1', text: 'a' }),
      rfNode('dst', 'text-append', { separator: '' }),
    ]);
    state().onConnect({
      source: 'src',
      target: 'dst',
      sourceHandle: 'text',
      targetHandle: 'first',
    });
    const edgeId = state().edges[0].id;
    state().deleteEdge(edgeId);
    let nodes = state().nodes as Array<{ id: string; data: Record<string, unknown> }>;
    expect(nodes.find(n => n.id === 'dst')?.data.fanoutGroup).toBe('g1');

    state().removeFromFanoutGroup('dst');
    nodes = state().nodes as Array<{ id: string; data: Record<string, unknown> }>;
    expect(nodes.find(n => n.id === 'dst')?.data.fanoutGroup).toBeUndefined();
    state().undo();
    nodes = state().nodes as Array<{ id: string; data: Record<string, unknown> }>;
    expect(nodes.find(n => n.id === 'dst')?.data.fanoutGroup).toBe('g1');
  });

  it('carries the group name and SemIf dynamic ports through a fragment', () => {
    const fragment = buildFragment(
      [
        rfNode('fan', 'array-fanout', {
          groupName: 'g1',
          itemType: 'string',
          maxConcurrency: 1,
          stopOnFirstError: false,
        }),
        rfNode('decision', 'semif', {
          question: {
            id: 'q',
            prompt: 'Q',
            options: [
              { id: 'opt-a', label: 'A' },
              { id: 'opt-b', label: 'B' },
            ],
          },
          minConfidence: 0,
          dynamicPorts: { outputs: [{ id: 'opt-a', name: 'A', type: 'any' }] },
        }),
      ] as never[],
      [],
      'graph'
    );
    expect((fragment.nodes[0].data as Record<string, unknown>).groupName).toBe('g1');
    expect(fragment.nodes[1].dynamicPorts?.outputs?.[0].id).toBe('opt-a');
    const result = pasteFragment(fragment, new Set(['array-fanout', 'semif']));
    const pastedDecision = result.nodes.find(node => node.type === 'semif');
    expect(pastedDecision?.data.question).toBeDefined();
    expect((pastedDecision?.data as Record<string, unknown>).dynamicPorts).toBeDefined();
  });
});
