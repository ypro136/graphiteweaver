import { describe, it, expect, beforeEach } from 'vitest';
import type { GraphDefinition } from '@graphiteweaver/shared';
import { useGraphStore } from '../src/stores/graphStore';

function makeGraph(version: number): GraphDefinition {
  return {
    id: 'roundtrip',
    name: 'Round Trip',
    description: 'Graph persistence test',
    version,
    nodes: [
      {
        id: 'reasoner',
        type: 'reasoner',
        position: { x: 10, y: 20 },
        config: { reasoningMode: 'analytical' },
        label: 'Reasoner',
        dependsOn: ['planner'],
        subgraphId: 'step-subgraph',
        disabled: true,
      },
      {
        id: 'planner',
        type: 'planner',
        position: { x: 0, y: 0 },
        config: {},
        label: 'Planner',
      },
      {
        id: 'verification',
        type: 'verification',
        position: { x: 30, y: 40 },
        config: {},
        label: 'Verification',
      },
    ],
    edges: [
      {
        id: 'e1',
        source: 'planner',
        target: 'reasoner',
        condition: 'success',
        hidden: true,
        dataType: 'string',
      },
      { id: 'e2', source: 'verification', target: 'reasoner', condition: 'failure' },
    ],
    viewport: { x: 5, y: 6, zoom: 0.8 },
    metadata: { entryPoints: ['planner'], globalConfig: {} },
    createdAt: 1000,
    updatedAt: 2000,
  } as GraphDefinition;
}

describe('graphStore save/load round-trip (FR-002, FR-003, FR-004, SC-003)', () => {
  beforeEach(() => {
    useGraphStore.setState({ nodes: [], edges: [], selectedEdgeId: null });
  });

  it('preserves node dependsOn and edge conditions through load → save', () => {
    const store = useGraphStore.getState();
    store.loadGraph(makeGraph(3));

    const saved = useGraphStore.getState().saveGraph();

    expect(saved.edges.map(edge => edge.condition)).toEqual(['success', 'failure']);

    const reasoner = saved.nodes.find(node => node.id === 'reasoner');
    expect(reasoner?.dependsOn).toEqual(['planner']);
    expect(reasoner?.subgraphId).toBe('step-subgraph');
    expect(reasoner?.disabled).toBe(true);

    const firstEdge = saved.edges.find(edge => edge.id === 'e1');
    expect(firstEdge?.hidden).toBe(true);
    expect(firstEdge?.dataType).toBe('string');

    expect(saved.viewport).toEqual({ x: 5, y: 6, zoom: 0.8 });
    expect(saved.metadata?.entryPoints).toEqual(['planner']);
    expect(saved.nodes).toHaveLength(3);
    expect(saved.edges).toHaveLength(2);
  });

  it('validates an edge created with real port handles (T742)', () => {
    useGraphStore.setState({
      nodes: [
        {
          id: 'reasoner',
          type: 'reasoner',
          position: { x: 0, y: 0 },
          data: { label: 'Reasoner' },
        },
        { id: 'coder', type: 'coder', position: { x: 0, y: 0 }, data: { label: 'Coder' } },
      ],
      edges: [],
      graphMeta: {
        id: 'handles',
        name: 'Handles',
        version: 3,
        metadata: { entryPoints: ['reasoner'], globalConfig: {} },
        createdAt: 0,
        updatedAt: 0,
        versionHistory: [],
      },
    } as never);

    useGraphStore.getState().onConnect({
      source: 'reasoner',
      target: 'coder',
      sourceHandle: 'reasoning',
      targetHandle: 'context',
    } as never);

    expect(useGraphStore.getState().validateGraph().valid).toBe(true);
  });

  it('allows changing an edge condition and persists it', () => {
    const store = useGraphStore.getState();
    store.loadGraph(makeGraph(3));

    const edgeId = useGraphStore.getState().edges[0].id;
    useGraphStore.getState().updateEdge(edgeId, {
      data: { ...useGraphStore.getState().edges[0].data, condition: 'always' },
    });

    const saved = useGraphStore.getState().saveGraph();
    expect(saved.edges.find(edge => edge.id === edgeId)?.condition).toBe('always');
  });

  it('migrates a v1 graph once and records a single top-level versionHistory', () => {
    const store = useGraphStore.getState();
    store.loadGraph(makeGraph(1));

    const state = useGraphStore.getState();
    expect(state.graphMeta.version).toBe(5);
    expect(state.graphMeta.versionHistory).toHaveLength(1);
    expect(state.graphMeta.versionHistory[0].version).toBe(5);

    const saved = state.saveGraph();
    expect(saved.versionHistory).toHaveLength(1);
    expect(saved.version).toBe(5);
  });
});
