import { describe, it, expect } from '@jest/globals';
import type { GraphDefinition, GraphEdge, GraphNode } from '@graphiteweaver/shared';
import {
  FanoutExpander,
  createDefaultFanoutRunner,
} from '../src/engine/FanoutExpander';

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

function graph(extraNodes: GraphNode[] = [], extraEdges: GraphEdge[] = []): GraphDefinition {
  return {
    id: 'fanout-scope',
    name: 'Fanout scope',
    version: 5,
    nodes: [
      node('fan', 'array-fanout', {
        itemType: 'string',
        maxConcurrency: 2,
        stopOnFirstError: false,
        groupName: 'g1',
      }),
      node('constant', 'text-input', { text: 'K' }, 'g1'),
      node('worker', 'text-append', { separator: '-' }, 'g1'),
      ...extraNodes,
    ],
    edges: [
      edge('item', 'fan', 'worker', 'item', 'first'),
      edge('constant-edge', 'constant', 'worker', 'text', 'second'),
      ...extraEdges,
    ],
    metadata: { entryPoints: ['fan'] },
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('fan-out lexical scope (FR-074/FR-075/FR-092)', () => {
  it('includes every tagged node, including constants', () => {
    const resolution = new FanoutExpander().resolveGroup(graph(), 'fan');
    expect(resolution.valid).toBe(true);
    expect([...(resolution.groupNodeIds ?? [])].sort()).toEqual(['constant', 'worker']);
  });

  it('rejects duplicate group names', () => {
    const g = graph([
      node('fan2', 'array-fanout', {
        itemType: 'string',
        maxConcurrency: 1,
        stopOnFirstError: false,
        groupName: 'g1',
      }),
    ]);
    const resolution = new FanoutExpander().resolveGroup(g, 'fan');
    expect(resolution.valid).toBe(false);
    expect(resolution.errors.join(' ')).toContain('already used by fan2');
  });

  it('rejects duplicate effective names derived from the item target', () => {
    const g = graph([
      node('fan2', 'array-fanout', {
        itemType: 'string',
        maxConcurrency: 1,
        stopOnFirstError: false,
      }),
    ]);
    g.edges.push(edge('item2', 'fan2', 'worker', 'item', 'first'));
    const resolution = new FanoutExpander().resolveGroup(g, 'fan');
    expect(resolution.valid).toBe(false);
    expect(resolution.errors.join(' ')).toContain('already used by fan2');
  });

  it('allows controller non-item outputs into its own group', () => {
    const g = graph();
    const result = new FanoutExpander().validateConnection(
      { nodes: g.nodes, edges: g.edges },
      { source: 'fan', target: 'worker', sourceHandle: 'index', targetHandle: 'first' }
    );
    expect(result.valid).toBe(true);
  });

  it('warns instead of rejecting a disconnected tagged node', () => {
    const g = graph([node('orphan', 'text-input', { text: 'O' }, 'g1')]);
    const resolution = new FanoutExpander().resolveGroup(g, 'fan');
    expect(resolution.valid).toBe(true);
    expect(resolution.warnings.join(' ')).toContain('disconnected');
  });

  it('clones the frozen snapshot per element', async () => {
    const observed: unknown[] = [];
    await new FanoutExpander().expand(
      graph(),
      'fan',
      ['a', 'b'],
      ({ index, item, bindings, scope }) => {
        observed.push(bindings.outer);
        expect(Object.isFrozen(scope.variables)).toBe(true);
        try {
          (scope.variables as Record<string, unknown>).outer = 42;
        } catch {
          // Frozen objects throw in strict mode.
        }
        expect(scope.variables.outer).toBe(1);
        return { index, status: 'completed', outputValues: { item } };
      },
      { scopeVariables: { outer: 1 }, scopeNodeOutputs: { up: { p: 1 } } }
    );
    expect(observed).toEqual([1, 1]);
  });

  it('unwraps a single terminal result', async () => {
    const aggregate = await new FanoutExpander().expand(
      graph(),
      'fan',
      ['a', 'b'],
      createDefaultFanoutRunner()
    );
    expect(aggregate.success).toEqual([{ text: 'a-K' }, { text: 'b-K' }]);
    expect(aggregate.elements[0].terminals).toEqual(['worker']);
    expect(aggregate.snapshot?.constants).toEqual(['constant']);
  });

  it('returns an empty element result and warning when no terminal exists', async () => {
    const g = graph(
      [node('a1', 'text-append', { separator: '' }, 'g1'), node('a2', 'text-append', {}, 'g1')],
      [
        edge('c0', 'constant', 'a1', 'text', 'second'),
        edge('c1', 'worker', 'a1', 'text', 'first'),
        edge('c2', 'a1', 'a2', 'text', 'first'),
        { ...edge('c3', 'a2', 'worker', 'text', 'second'), loop: true },
      ]
    );
    const aggregate = await new FanoutExpander().expand(
      g,
      'fan',
      ['x'],
      createDefaultFanoutRunner()
    );
    expect(aggregate.success).toEqual([{}]);
    expect(aggregate.elements[0].warning).toMatch(/no terminal tagged node/);
  });
});
