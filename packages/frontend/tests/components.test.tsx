import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ReactFlowProvider, Position } from '@xyflow/react';
import { ConditionalEdge } from '../src/components/edges/ConditionalEdge';
import { BaseNode } from '../src/components/nodes/BaseNode';
import { useGraphStore } from '../src/stores/graphStore';
import { NODE_TYPES } from '../src/components/editor/NodePalette';
import { NODE_LEGEND } from '../src/components/editor/GraphCanvas';
import { NODE_REGISTRY } from '@graphiteweaver/shared';

function HookProbe() {
  const nodes = useGraphStore(state => state.nodes);
  return <span data-testid="count">{nodes.length}</span>;
}

describe('frontend components (SC-003, T657)', () => {
  it('derives the canvas legend from the shared node registry (FR-016, T741)', () => {
    expect(NODE_LEGEND.map(entry => entry.label).sort()).toEqual(
      Object.values(NODE_REGISTRY)
        .map(definition => definition.label)
        .sort()
    );
  });

  it('derives the palette from the shared node registry (FR-016, T732)', () => {
    expect(NODE_TYPES.map(entry => entry.type).sort()).toEqual(
      Object.keys(NODE_REGISTRY).sort()
    );
  });

  it('renders port-specific input/output handles from NODE_PORTS (FR-017, T742)', () => {
    const html = renderToStaticMarkup(
      <ReactFlowProvider>
        <BaseNode id="reasoner-1" type="reasoner" data={{ label: 'Reasoner' }} />
      </ReactFlowProvider>
    );

    expect(html).toContain('data-handleid="task"');
    expect(html).toContain('data-handleid="context"');
    expect(html).toContain('data-handleid="reasoning"');
  });

  it('renders the status badge for a failed node', () => {
    const html = renderToStaticMarkup(
      <ReactFlowProvider>
        <BaseNode id="coder-1" type="coder" data={{ label: 'Coder', status: 'failed' }} />
      </ReactFlowProvider>
    );

    expect(html).toContain('Coder');
    expect(html).toContain('failed');
  });

  it('renders a component that subscribes to the graph store hook', () => {
    useGraphStore.setState({ nodes: [], edges: [], history: [{ nodes: [], edges: [] }], historyIndex: 0, selectedNodeId: null, selectedEdgeId: null });
    const html = renderToStaticMarkup(<HookProbe />);
    expect(html).toContain('0');
  });

  it('renders a ConditionalEdge with a condition badge and animated flow (FR-002)', () => {
    const html = renderToStaticMarkup(
      <svg>
        <ConditionalEdge
          {...({
            id: 'e1',
            source: 'a',
            target: 'b',
            sourceX: 0,
            sourceY: 0,
            targetX: 100,
            targetY: 0,
            sourcePosition: Position.Right,
            targetPosition: Position.Left,
            data: { condition: 'failure', animated: true },
          } as any)}
        />
      </svg>
    );

    expect(html).toContain('failure');
    expect(html).toContain('✗');
    expect(html).toContain('stroke-dasharray');
  });
});

// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import { BaseNode } from '../src/components/nodes/BaseNode';
import { useGraphStore } from '../src/stores/graphStore';
import { useExecutionStore } from '../src/stores/executionStore';

// This test must run in isolation due to ReactFlow/zustand state persistence
describe('frontend components - jsdom (SC-003, T657)', () => {
  it('renders BaseNode with its label and status', () => {
    // Set up graph store with node data so useNodeExecutionHighlight can read the status
    useGraphStore.setState({
      nodes: [
        {
          id: 'reasoner-1',
          type: 'reasoner',
          position: { x: 0, y: 0 },
          data: { label: 'Reasoner', status: 'running' },
        },
      ],
      edges: [],
      history: [{ nodes: [], edges: [] }],
      historyIndex: 0,
      selectedNodeId: null,
      selectedEdgeId: null,
      viewport: { x: 0, y: 0, zoom: 1 },
    });

    // Set up execution store so the node is recognized as currently running
    useExecutionStore.setState({
      status: 'running',
      currentNodeId: 'reasoner-1',
      runId: 'test-run',
      logEntries: [],
      checkpoints: [],
      approvalPending: null,
    });

    const { container } = render(
      <ReactFlowProvider>
        <BaseNode
          id="reasoner-1"
          type="reasoner"
          data={{ label: 'Reasoner', status: 'running' }}
        />
      </ReactFlowProvider>
    );

    expect(container.textContent).toContain('Reasoner');
    expect(container.textContent).toContain('running');
    // The running status should have the blue pulse animation
    expect(container.innerHTML).toContain('animate-pulse-blue');
  });
});
