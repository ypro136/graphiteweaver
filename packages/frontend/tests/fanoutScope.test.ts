import { describe, it, expect } from 'vitest';
import type { GraphDefinition, GraphEdge, GraphNode } from '@graphiteweaver/shared';
import {
  FanoutExpander,
  createDefaultFanoutRunner,
} from '@graphiteweaver/graph-executor/validation';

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
  targetHandle?: string,
  loop = false
): GraphEdge {
  return { id, source, target, sourceHandle, targetHandle, ...(loop ? { loop } : {}) };
}

function scopeGraph(extraNodes: GraphNode[] = [], extraEdges: GraphEdge[] = []): GraphDefinition {
  return {
    id: 'scope-graph',
    name: 'Scope',
    version: 5,
    nodes: [
      node('fan', 'array-fanout', {
        itemType: 'string',
        maxConcurrency: 2,
        stopOnFirstError: false,
        groupName: 'g1',
      }),
      node('const', 'text-input', { text: 'K' }, 'g1'),
      node('worker', 'text-append', { separator: '-' }, 'g1'),
      ...extraNodes,
    ],
    edges: [
      edge('item', 'fan', 'worker', 'item', 'first'),
      edge('const-edge', 'const', 'worker', 'text', 'second'),
      ...extraEdges,
    ],
    metadata: { entryPoints: ['fan'] },
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('fan-out lexical scope (FR-074/FR-075/FR-092)', () => {
  it('treats every tagged node, including constants, as a member', () => {
    const resolution = new FanoutExpander().resolveGroup(scopeGraph(), 'fan');
    expect(resolution.valid).toBe(true);
    expect(resolution.groupNodeIds?.sort()).toEqual(['const', 'worker']);
    expect(resolution.groupName).toBe('g1');
  });

  it('clones a frozen snapshot per element so local writes never leak', async () => {
    const observed: unknown[] = [];
    await new FanoutExpander().expand(
      scopeGraph(),
      'fan',
      ['a', 'b'],
      ({ index, item, bindings, scope }) => {
        observed.push(bindings.outer);
        expect(bindings.scope).toEqual({ upstream: { port: 'x' } });
        expect(Object.isFrozen(scope)).toBe(true);
        expect(Object.isFrozen(scope.variables)).toBe(true);
        expect(Object.isFrozen(scope.scope)).toBe(true);
        expect(Object.isFrozen(scope.scope.upstream)).toBe(true);
        try {
          (scope.variables as Record<string, unknown>).outer = 999;
        } catch {
          // Frozen objects throw in strict mode.
        }
        expect(scope.variables.outer).toBe(1);
        return { index, status: 'completed', outputValues: { v: item } };
      },
      {
        scopeVariables: { outer: 1 },
        scopeNodeOutputs: { upstream: { port: 'x' } },
      }
    );
    expect(observed).toEqual([1, 1]);
  });

  it('surfaces snapshot keys and tagged constants for the scope panel', async () => {
    const aggregate = await new FanoutExpander().expand(
      scopeGraph(),
      'fan',
      ['a'],
      () => ({ index: 0, status: 'completed', outputValues: {} }),
      { scopeVariables: { outer: 1, other: 2 }, scopeNodeOutputs: { upstream: { port: 1 } } }
    );
    expect(aggregate.snapshot?.variables).toEqual(['other', 'outer']);
    expect(aggregate.snapshot?.scope).toEqual(['upstream']);
    expect(aggregate.snapshot?.constants).toEqual(['const']);
  });

  it('rejects duplicate effective group names derived from the item target', () => {
    const graph = scopeGraph([
      node('fan2', 'array-fanout', {
        itemType: 'string',
        maxConcurrency: 1,
        stopOnFirstError: false,
      }),
    ]);
    // fan2 has no configured name; its item target is tagged 'g1', so its
    // effective name collides with fan's 'g1'.
    graph.edges.push(
      edge('item2', 'fan2', 'worker', 'item', 'first')
    );
    const resolution = new FanoutExpander().resolveGroup(graph, 'fan');
    expect(resolution.valid).toBe(false);
    expect(resolution.errors.join(' ')).toContain('already used by fan2');
  });

  it('allows controller non-item outputs into its own group', () => {
    const graph = scopeGraph();
    const result = new FanoutExpander().validateConnection(
      { nodes: graph.nodes, edges: graph.edges },
      { source: 'fan', target: 'worker', sourceHandle: 'index', targetHandle: 'first' }
    );
    expect(result.valid).toBe(true);
  });

  it('enforces the snapshot size limit', async () => {
    await expect(
      new FanoutExpander().expand(scopeGraph(), 'fan', ['a'], () => ({
        index: 0,
        status: 'completed',
        outputValues: {},
      }), {
        scopeVariables: { big: 'x'.repeat(1000) },
        scopeSizeLimit: 10,
      })
    ).rejects.toThrow(/exceeding the 10-byte limit/);
  });

  it('unwraps a single terminal tagged-node result', async () => {
    const aggregate = await new FanoutExpander().expand(
      scopeGraph(),
      'fan',
      ['a', 'b'],
      undefined
    );
    // createDefaultFanoutRunner is the default; the text-append terminal composes
    // the item with the tagged constant.
    expect(aggregate.success).toEqual([{ text: 'a-K' }, { text: 'b-K' }]);
    expect(aggregate.elements[0].terminals).toEqual(['worker']);
  });

  it('keys multiple terminals by node id', async () => {
    const graph = scopeGraph([node('extra', 'text-input', { text: 'E' }, 'g1')]);
    const aggregate = await new FanoutExpander().expand(
      graph,
      'fan',
      ['a'],
      createDefaultFanoutRunner()
    );
    const result = aggregate.success[0] as Record<string, unknown>;
    expect(Object.keys(result).sort()).toEqual(['extra', 'worker']);
  });

  it('returns an empty result and a warning when there is no terminal', async () => {
    const graph = scopeGraph(
      [node('a1', 'text-append', { separator: '' }, 'g1'), node('a2', 'text-append', {}, 'g1')],
      [
        edge('c0', 'const', 'a1', 'text', 'second'),
        edge('c1', 'worker', 'a1', 'text', 'first'),
        edge('c2', 'a1', 'a2', 'text', 'first'),
        edge('c3', 'a2', 'worker', 'text', 'second', true),
      ]
    );
    const aggregate = await new FanoutExpander().expand(
      graph,
      'fan',
      ['x'],
      createDefaultFanoutRunner()
    );
    expect(aggregate.success).toEqual([{}]);
    expect(aggregate.elements[0].warning).toMatch(/no terminal tagged node/);
  });
});
