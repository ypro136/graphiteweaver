import { describe, it, expect } from '@jest/globals';
import type { GraphDefinition } from '@graphiteweaver/shared';
import { remapTemplateGraph } from './graph';

const template = {
  id: 'template',
  name: 'Template',
  version: 3,
  nodes: [
    { id: 'a', type: 'prompt-engineer', position: { x: 0, y: 0 }, config: {} },
    { id: 'b', type: 'planner', position: { x: 0, y: 0 }, config: {} },
  ],
  edges: [{ id: 'e1', source: 'a', target: 'b', condition: 'success' }],
  metadata: { entryPoints: ['a'], globalConfig: {} },
  createdAt: 0,
  updatedAt: 0,
} as unknown as GraphDefinition;

describe('graph template remapping (FR-012, T685)', () => {
  it('rewrites node ids and edge endpoints together', () => {
    const graph = remapTemplateGraph(template, 'suffix');

    expect(graph.nodes.map(node => node.id)).toEqual(['a-suffix', 'b-suffix']);
    expect(graph.edges[0].source).toBe('a-suffix');
    expect(graph.edges[0].target).toBe('b-suffix');
    expect(graph.metadata?.entryPoints).toEqual(['a-suffix']);
  });
});

import { desktopRuntimeAvailable } from './graph';

describe('graph edit preflight (T706)', () => {
  it('detects a missing desktop runtime', () => {
    expect(desktopRuntimeAvailable('/tmp/definitely-missing-graphiteweaver-root')).toBe(false);
  });
});
