import { useState } from 'react';
import { Trash2, AlertCircle } from 'lucide-react';
import type { GraphEdge, GraphNode, NodeType } from '@graphiteweaver/shared';
import { NODE_PORTS, mergeNodePorts } from '@graphiteweaver/shared';
import { useGraphStore } from '../../stores/graphStore';
import { buildPortDescriptor, getNodeLabel, deriveEdgeDataType } from '../../utils/edge-metadata';
import { TypeChecker } from '@graphiteweaver/graph-executor/validation';
import { NoticeLabel } from '../ui/NoticeLabel';

interface EdgePropertiesPanelProps {
  edgeId: string;
}

function payloadFamily(dataType: string | undefined): string {
  switch (dataType) {
    case 'string':
      return 'Text';
    case 'number':
      return 'Numeric';
    case 'object':
      return 'Structured';
    case 'array':
      return 'Collection';
    default:
      return 'Unknown';
  }
}

export function EdgePropertiesPanel({ edgeId }: EdgePropertiesPanelProps) {
  const {
    nodes,
    edges,
    updateEdgeData,
    reconnectEdge,
    deleteEdge,
    setSelectedEdgeId,
    setEdgeLoop,
  } = useGraphStore();
  const edge = edges.find(e => e.id === edgeId);
  if (!edge) return null;

  const sourceNode = nodes.find(n => n.id === edge.source);
  const targetNode = nodes.find(n => n.id === edge.target);
  const sourcePort =
    edge.sourceHandle && sourceNode
      ? buildPortDescriptor(
          sourceNode.id,
          edge.sourceHandle as string,
          'output',
          nodes as unknown as GraphNode[]
        )
      : null;
  const targetPort =
    edge.targetHandle && targetNode
      ? buildPortDescriptor(
          targetNode.id,
          edge.targetHandle as string,
          'input',
          nodes as unknown as GraphNode[]
        )
      : null;
  const dataType = (deriveEdgeDataType(
    nodes as unknown as GraphNode[],
    edge.source,
    edge.sourceHandle
  ) ?? edge.data?.dataType) as string | undefined;

  const typeChecker = new TypeChecker();
  const compatibility = typeChecker.checkHandleCompatibility(
    edge as unknown as GraphEdge,
    nodes as unknown as GraphNode[]
  );
  const invalid = !compatibility.compatible;

  const [label, setLabel] = useState<string>(typeof edge.label === 'string' ? edge.label : '');

  // All output ports of the source node, for selecting which condition port to use
  const sourceOutputPorts = sourceNode
    ? mergeNodePorts(
        NODE_PORTS[sourceNode.type as NodeType] ?? { inputs: [], outputs: [] },
        (sourceNode as unknown as { data?: { dynamicPorts?: GraphNode['dynamicPorts'] } }).data
          ?.dynamicPorts ?? (sourceNode as unknown as GraphNode).dynamicPorts
      ).outputs
    : [];

  const handleSourcePortChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const newHandle = event.target.value;
    reconnectEdge(edgeId, {
      source: edge.source,
      target: edge.target,
      sourceHandle: newHandle,
      targetHandle: edge.targetHandle,
    });
  };

  const handleLabelChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setLabel(event.target.value);
    updateEdgeData(edgeId, { field: 'label', value: event.target.value });
  };

  const handleDelete = () => {
    deleteEdge(edgeId);
    setSelectedEdgeId(null);
  };

  // Current condition derived from the selected source handle
  const currentCondition = edge.sourceHandle
    ? (typeChecker.extractConditionFromHandle(edge.sourceHandle) ?? 'success')
    : ((edge.data as { condition?: string } | undefined)?.condition ?? 'success');

  return (
    <div className="space-y-4 p-4 bg-card border border-border rounded-lg shadow-md">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-foreground">Connection</h3>
        <button
          onClick={handleDelete}
          className="text-sm text-destructive-foreground hover:bg-destructive/10 rounded px-2 py-1"
          aria-label="Delete connection"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {/* Endpoints */}
      <div className="grid grid-cols-2 gap-4 pt-2 border-t">
        <div>
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Source</p>
          <p className="text-sm font-medium truncate">
            {sourceNode ? getNodeLabel(sourceNode.type as NodeType) : edge.source}
          </p>
          <p className="text-xs text-muted-foreground truncate">
            {sourcePort ? sourcePort.name : (edge.sourceHandle ?? '—')}
          </p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Target</p>
          <p className="text-sm font-medium truncate">
            {targetNode ? getNodeLabel(targetNode.type as NodeType) : edge.target}
          </p>
          <p className="text-xs text-muted-foreground truncate">
            {targetPort ? targetPort.name : (edge.targetHandle ?? '—')}
          </p>
        </div>
      </div>

      {/* Payload family / form */}
      <div className="flex items-center gap-2 pt-2 border-t">
        <span className="text-xs text-muted-foreground">Payload:</span>
        <span className="text-sm font-medium">{payloadFamily(dataType)}</span>
        <span className="ml-auto text-xs text-muted-foreground">{dataType ?? 'unknown'}</span>
      </div>

      {/* Condition (derived from selected source output port) */}
      <div className="pt-2 border-t">
        <p className="text-xs text-muted-foreground uppercase tracking-wide">
          Condition (source port)
        </p>
        <select
          value={edge.sourceHandle ?? ''}
          onChange={handleSourcePortChange}
          className="bg-background border border-input rounded px-2 py-1 text-sm text-foreground"
        >
          {sourceOutputPorts.map((port: (typeof sourceOutputPorts)[number]) => {
            const condition = typeChecker.extractConditionFromHandle(port.id);
            const conditionLabel = condition ? ` (${condition})` : '';
            return (
              <option key={port.id} value={port.id}>
                {port.name}
                {conditionLabel}
              </option>
            );
          })}
        </select>
        <p className="text-xs text-muted-foreground mt-1">
          Current condition: <span className="font-medium">{currentCondition}</span>
        </p>
      </div>

      {/* Label */}
      <div className="pt-2 border-t">
        <p className="text-xs text-muted-foreground uppercase tracking-wide">Label</p>
        <input
          value={label}
          onChange={handleLabelChange}
          placeholder="Optional label"
          className="w-full bg-background border border-input rounded px-2 py-1 text-sm text-foreground"
        />
        <p className="text-xs text-muted-foreground mt-1">
          Clearing the label is valid and persists as absent.
        </p>
      </div>

      {/* FR-082/FR-083: forward vs loop edge */}
      <div className="pt-2 border-t">
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={edge.data?.loop === true}
            onChange={event => setEdgeLoop(edgeId, event.target.checked)}
            className="rounded border-input border bg-background text-primary focus:ring-1 focus:ring-ring"
          />
          Loop edge
        </label>
        <p className="text-xs text-muted-foreground mt-1">
          Loop edges are routable at run time but excluded from scheduling and success/always cycle
          checks; each traversal counts as a retry and is bounded by the loop breaker.
        </p>
      </div>

      {invalid && (
        <div className="pt-2 border-t border-destructive/30 bg-destructive/10 rounded-lg p-3 text-destructive text-sm">
          <AlertCircle className="h-3 w-3 mr-1" />
          Invalid connection: {compatibility.error}. Reconnect to a compatible port or delete this
          edge; it will not be removed automatically.
        </div>
      )}

      <NoticeLabel edgeId={edgeId} />
    </div>
  );
}
