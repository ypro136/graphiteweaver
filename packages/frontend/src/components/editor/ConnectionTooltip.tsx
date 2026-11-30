import type { ReactNode } from 'react';
import type { Node, Edge } from '@xyflow/react';
import { useGraphStore } from '../../stores/graphStore';
import { useConnectionTooltipStore } from '../../stores/connectionTooltipStore';
import { styleForType, CONDITION_LABELS } from '../../utils/connection-style';
import { buildPortDescriptor, getNodeLabel } from '../../utils/edge-metadata';
import type { GraphNode, NodeType } from '@graphiteweaver/shared';

export function ConnectionTooltip() {
  const { hoveredEdgeId, hoveredPort, anchor, visible } = useConnectionTooltipStore();
  const { nodes, edges } = useGraphStore();
  if (!visible || !anchor) return null;

  const content: ReactNode = hoveredEdgeId ? (
    <EdgeTooltipContent edgeId={hoveredEdgeId} nodes={nodes} edges={edges} />
  ) : hoveredPort ? (
    <PortTooltipContent port={hoveredPort} nodes={nodes} />
  ) : null;
  if (!content) return null;

  return (
    <div
      className="fixed z-[70] rounded-lg border border-border bg-card shadow-lg p-3 text-xs text-foreground pointer-events-none"
      style={{ left: anchor.x + 12, top: anchor.y + 12 }}
    >
      {content}
    </div>
  );
}

function EdgeTooltipContent({
  edgeId,
  nodes,
  edges,
}: {
  edgeId: string;
  nodes: Node[];
  edges: Edge[];
}) {
  const edge = edges.find(e => e.id === edgeId);
  if (!edge) return null;
  const sourceNode = nodes.find(n => n.id === edge.source);
  const targetNode = nodes.find(n => n.id === edge.target);
  const family = styleForType(edge.data?.dataType as string | undefined);
  const sourcePort =
    edge.sourceHandle && sourceNode
      ? buildPortDescriptor(
          sourceNode.id,
          edge.sourceHandle,
          'output',
          nodes as unknown as GraphNode[]
        )
      : null;
  const targetPort =
    edge.targetHandle && targetNode
      ? buildPortDescriptor(
          targetNode.id,
          edge.targetHandle,
          'input',
          nodes as unknown as GraphNode[]
        )
      : null;
  const condition = (edge.data as { condition?: string } | undefined)?.condition ?? 'success';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <span
          className="w-3 h-3 rounded-sm"
          style={{ backgroundColor: `hsl(var(${family.colorToken}))` }}
        />
        <span className="font-medium">{family.label}</span>
        <span className="ml-auto text-xs text-muted-foreground">{family.form}</span>
      </div>
      <div className="space-y-1 text-sm">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Source</span>
          <span className="truncate max-w-[200px]">
            {sourceNode ? getNodeLabel(sourceNode.type as NodeType) : edge.source}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Source port</span>
          <span className="truncate max-w-[200px] text-muted-foreground">
            {sourcePort?.name ?? edge.sourceHandle ?? '—'}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Target</span>
          <span className="truncate max-w-[200px]">
            {targetNode ? getNodeLabel(targetNode.type as NodeType) : edge.target}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Target port</span>
          <span className="truncate max-w-[200px] text-muted-foreground">
            {targetPort?.name ?? edge.targetHandle ?? '—'}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Condition</span>
          <span>{CONDITION_LABELS[condition as keyof typeof CONDITION_LABELS]}</span>
        </div>
        {edge.label && (
          <div className="flex justify-between">
            <span className="text-muted-foreground">Label</span>
            <span className="truncate max-w-[200px]">{edge.label}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function PortTooltipContent({
  port,
  nodes,
}: {
  port: { nodeId: string; portId: string; direction: 'input' | 'output' };
  nodes: Node[];
}) {
  const node = nodes.find(n => n.id === port.nodeId);
  if (!node) return null;
  const definition = buildPortDescriptor(
    port.nodeId,
    port.portId,
    port.direction,
    nodes as unknown as GraphNode[]
  );
  const family = definition ? styleForType(definition.type) : styleForType(undefined);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <span
          className="w-3 h-3 rounded-sm"
          style={{ backgroundColor: `hsl(var(${family.colorToken}))` }}
        />
        <span className="font-medium">{family.label}</span>
        <span className="ml-auto text-xs text-muted-foreground">{family.form}</span>
      </div>
      <div className="space-y-1 text-sm">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Node</span>
          <span className="truncate max-w-[200px]">{getNodeLabel(node.type as NodeType)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Port</span>
          <span className="truncate max-w-[200px]">{definition?.name ?? port.portId}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Direction</span>
          <span>{port.direction}</span>
        </div>
      </div>
    </div>
  );
}
