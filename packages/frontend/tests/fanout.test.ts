import { describe, it, expect } from 'vitest';
import type { GraphDefinition, GraphEdge, GraphNode } from '@graphiteweaver/shared';
import { FanoutExpander } from '@graphiteweaver/graph-executor/validation';
import { buildPortDescriptor, deriveEdgeDataType } from '../src/utils/edge-metadata';
import { useGraphStore } from '../src/stores/graphStore';
import { useToastStore } from '../src/stores/toastStore';

function node(
  id: string,
  type: GraphNode['type'],
  config: Record<string, unknown> = {},
  fanoutGroup?: string
): GraphNode {
  return {
    id,
    type,
    position: { x: 0, y: 0 },
    config,
    ...(fanoutGroup ? { fanoutGroup } : {}),
  };
}

function edge(
  id: string,
  source: string,
  target: string,
  sourceHandle?: string,
  targetHandle?: string
): GraphEdge {
  return { id, source, target, sourceHandle, targetHandle };
}

function makeGraph(overrides: Partial<GraphDefinition> = {}): GraphDefinition {
  return {
    id: 'graph-fanout',
    name: 'Fan-out',
    version: 4,
    nodes: [
      node(
        'fan',
        'array-fanout',
        { itemType: 'string', maxConcurrency: 2, stopOnFirstError: false },
        undefined
      ),
      node('worker', 'text-append', { separator: '' }, 'group-a'),
      node('outside', 'text-input', { text: 'outside' }),
    ],
    edges: [edge('item-edge', 'fan', 'worker', 'item', 'first')],
    metadata: { entryPoints: [] },
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

const runner = async ({ index, item }: { index: number; item: unknown }) => ({
  index,
  status: 'completed' as const,
  outputValues: { text: String(item) },
});

describe('array fan-out (FR-058..FR-064, T106..T112)', () => {
  it('resolves a valid tagged group', () => {
    const result = new FanoutExpander().resolveGroup(makeGraph(), 'fan');
    expect(result.valid).toBe(true);
    expect(result.groupName).toBe('group-a');
    expect(result.entryNodeId).toBe('worker');
    expect(result.entryInputId).toBe('first');
    expect(result.groupNodeIds).toEqual(['worker']);
  });

  it('expands one copy per element and emits aggregate outputs', async () => {
    const expander = new FanoutExpander();
    const aggregate = await expander.expand(makeGraph(), 'fan', ['a', 'b', 'c'], runner);
    expect(aggregate.success).toEqual([{ text: 'a' }, { text: 'b' }, { text: 'c' }]);
    expect(aggregate.failure).toEqual([]);
    expect(aggregate.always).toEqual({
      results: [{ text: 'a' }, { text: 'b' }, { text: 'c' }],
      errors: [],
      succeeded: 3,
      failed: 0,
      total: 3,
    });
    expect(aggregate.elements.map(element => element.index)).toEqual([0, 1, 2]);
  });

  it('completes an empty array with zero copies and a success report', async () => {
    const aggregate = await new FanoutExpander().expand(makeGraph(), 'fan', [], runner);
    expect(aggregate.success).toEqual([]);
    expect(aggregate.failure).toEqual([]);
    expect(aggregate.always.total).toBe(0);
    expect(aggregate.elements).toHaveLength(0);
  });

  it('honours the maximum concurrency and queues the surplus', async () => {
    let active = 0;
    let maxActive = 0;
    const slowRunner = async ({ index, item }: { index: number; item: unknown }) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 5));
      active -= 1;
      return {
        index,
        status: 'completed' as const,
        outputValues: { text: String(item) },
      };
    };
    const items = [1, 2, 3, 4, 5, 6];
    const aggregate = await new FanoutExpander().expand(makeGraph(), 'fan', items, slowRunner);
    expect(aggregate.success).toHaveLength(6);
    expect(maxActive).toBeLessThanOrEqual(2);
    expect(maxActive).toBeGreaterThanOrEqual(1);
  });

  it('reports per-element failures without aborting the others', async () => {
    const failingRunner = async ({ index, item }: { index: number; item: unknown }) => {
      if (index === 1) {
        return {
          index,
          status: 'failed' as const,
          outputValues: {},
          error: { nodeId: 'worker', message: 'bad element', timestamp: 1 },
        };
      }
      return {
        index,
        status: 'completed' as const,
        outputValues: { text: String(item) },
      };
    };
    const aggregate = await new FanoutExpander().expand(
      makeGraph(),
      'fan',
      ['a', 'b', 'c'],
      failingRunner
    );
    expect(aggregate.success).toHaveLength(2);
    expect(aggregate.failure).toHaveLength(1);
    expect(aggregate.always.succeeded).toBe(2);
    expect(aggregate.always.failed).toBe(1);
    expect(aggregate.always.total).toBe(3);
  });

  it('stops scheduling new elements when stop-on-first-error is enabled', async () => {
    const graph = makeGraph();
    (graph.nodes[0].config as Record<string, unknown>).stopOnFirstError = true;
    (graph.nodes[0].config as Record<string, unknown>).maxConcurrency = 1;
    const aggregate = await new FanoutExpander().expand(graph, 'fan', ['a', 'b', 'c'], async ({ index }) => ({
      index,
      status: 'failed' as const,
      outputValues: {},
      error: { nodeId: 'worker', message: 'fail', timestamp: 1 },
    }));
    expect(aggregate.elements).toHaveLength(1);
    expect(aggregate.always.total).toBe(3);
  });

  it('rejects a group whose item edge is missing', () => {
    const graph = makeGraph({ edges: [] });
    const result = new FanoutExpander().resolveGroup(graph, 'fan');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('no edge');
  });

  it('rejects a duplicated item edge', () => {
    const graph = makeGraph();
    graph.nodes.push(node('worker-2', 'text-append', {}, 'group-a'));
    graph.edges.push(edge('item-edge-2', 'fan', 'worker-2', 'item', 'first'));
    const result = new FanoutExpander().resolveGroup(graph, 'fan');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('exactly one edge');
  });

  it('rejects an untagged item-edge target', () => {
    const graph = makeGraph();
    graph.nodes = graph.nodes.map(item => (item.id === 'worker' ? { ...item, fanoutGroup: undefined } : item));
    const result = new FanoutExpander().resolveGroup(graph, 'fan');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('not tagged');
  });

  it('rejects a target input that is not an exact itemType match', () => {
    const graph = makeGraph();
    (graph.nodes[0].config as Record<string, unknown>).itemType = 'number';
    const result = new FanoutExpander().resolveGroup(graph, 'fan');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('does not exactly match');
  });

  it('rejects a connection leaving the tagged group', () => {
    const graph = makeGraph();
    graph.edges.push(edge('external', 'worker', 'outside', 'text', 'text'));
    const result = new FanoutExpander().resolveGroup(graph, 'fan');
    expect(result.valid).toBe(false);
    expect(result.errors.join(' ')).toContain('leaves fan-out group');
  });

  it('rejects a tagged node that is unreachable from the item target', () => {
    const graph = makeGraph();
    graph.nodes.push(node('orphan', 'text-append', {}, 'group-a'));
    const result = new FanoutExpander().resolveGroup(graph, 'fan');
    // FR-076/T154: a disconnected tagged node is copied per element and only
    // produces a warning; the group remains valid.
    expect(result.valid).toBe(true);
    expect(result.warnings.join(' ')).toContain('disconnected');
  });

  it('rejects item-to-untagged and second-item connections at connect time', () => {
    const expander = new FanoutExpander();
    const graph = makeGraph();
    const nodes = graph.nodes;
    const edges = graph.edges;

    expect(
      expander.validateConnection(
        { nodes, edges: [] },
        { source: 'fan', target: 'outside', sourceHandle: 'item', targetHandle: 'text' }
      ).valid
    ).toBe(false);
    expect(
      expander.validateConnection(
        { nodes, edges },
        { source: 'fan', target: 'worker', sourceHandle: 'item', targetHandle: 'first' }
      ).valid
    ).toBe(false);
  });

  it('resumes from completed element outcomes instead of re-running them', async () => {
    const calls: number[] = [];
    const notified: number[] = [];
    const aggregate = await new FanoutExpander().expand(
      makeGraph(),
      'fan',
      ['a', 'b', 'c'],
      async ({ index, item }) => {
        calls.push(index);
        return {
          index,
          status: 'completed' as const,
          outputValues: { text: String(item) },
        };
      },
      {
        completedElements: [{ index: 1, status: 'completed', outputValues: { text: 'b' } }],
        onElementComplete: outcome => notified.push(outcome.index),
      }
    );
    expect(calls).toEqual([0, 2]);
    expect(notified).toEqual([0, 2]);
    expect(aggregate.success).toEqual([{ text: 'a' }, { text: 'b' }, { text: 'c' }]);
    expect(aggregate.always.succeeded).toBe(3);
    expect(aggregate.always.total).toBe(3);
  });

  it('notifies the caller for every newly executed element', async () => {
    const notified: number[] = [];
    await new FanoutExpander().expand(makeGraph(), 'fan', ['a', 'b'], runner, {
      onElementComplete: outcome => notified.push(outcome.index),
    });
    expect(notified).toEqual([0, 1]);
  });

  it('types the item port from the configured itemType', () => {
    const fanout = node(
      'fan',
      'array-fanout',
      { itemType: 'string', maxConcurrency: 1, stopOnFirstError: false }
    );
    const descriptor = buildPortDescriptor('fan', 'item', 'output', [fanout]);
    expect(descriptor?.type).toBe('string');
    expect(deriveEdgeDataType([fanout], 'fan', 'item')).toBe('string');

    const reactFlowNode = {
      id: 'fan',
      type: 'array-fanout' as const,
      position: { x: 0, y: 0 },
      data: { itemType: 'object' },
    };
    expect(
      buildPortDescriptor('fan', 'item', 'output', [reactFlowNode as unknown as GraphNode])
        ?.type
    ).toBe('object');
  });

  it('accepts an item edge when the live node tag is stored in data', () => {
    const fanout = {
      id: 'fan',
      type: 'array-fanout',
      position: { x: 0, y: 0 },
      data: { itemType: 'string', maxConcurrency: 1, stopOnFirstError: false },
    } as unknown as GraphNode;
    const reasoner = {
      id: 'reasoner',
      type: 'reasoner',
      position: { x: 0, y: 0 },
      data: { label: 'Reasoner', fanoutGroup: 'rf' },
    } as unknown as GraphNode;

    const result = new FanoutExpander().validateConnection(
      { nodes: [fanout, reasoner], edges: [] },
      { source: 'fan', target: 'reasoner', sourceHandle: 'item', targetHandle: 'task' }
    );
    expect(result).toEqual({ valid: true });
  });

  it('adds the item edge through the graph store after tagging the target', () => {
    useGraphStore.setState({
      nodes: [
        {
          id: 'fan',
          type: 'array-fanout',
          position: { x: 0, y: 0 },
          data: { itemType: 'string', maxConcurrency: 1, stopOnFirstError: false },
        } as any,
        {
          id: 'reasoner',
          type: 'reasoner',
          position: { x: 100, y: 0 },
          data: { label: 'Reasoner', fanoutGroup: 'rf' },
        } as any,
      ],
      edges: [],
      history: [{ nodes: [], edges: [] }],
      historyIndex: 0,
      selectedNodeId: null,
      selectedEdgeId: null,
    });
    useToastStore.setState({ toasts: [] });

    useGraphStore.getState().onConnect({
      source: 'fan',
      target: 'reasoner',
      sourceHandle: 'item',
      targetHandle: 'task',
    } as never);

    expect(useGraphStore.getState().edges).toHaveLength(1);
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });
});
