import type { GraphEdge, GraphNode, ID, NodeType, PortDefinition } from '@graphiteweaver/shared';
import { NODE_DISPLAY_NAMES, NODE_PORTS, getNodeDefinition, mergeNodePorts } from '@graphiteweaver/shared';
import { TypeChecker } from '@graphiteweaver/graph-executor/validation';

export type Direction = 'input' | 'output';

export interface PortDescriptor {
  nodeId: string;
  portId: string;
  direction: Direction;
  name: string;
  type: string;
  form: 'value' | 'structured' | 'collection' | 'unknown';
  description?: string;
}

const typeChecker = new TypeChecker();

interface NodeLikeWithConfig {
  type: NodeType;
  data?: unknown;
  config?: unknown;
}

function nodeConfigOf(node: NodeLikeWithConfig): Record<string, unknown> {
  const data = node.data;
  if (data && typeof data === 'object') return data as Record<string, unknown>;
  const config = node.config;
  if (config && typeof config === 'object') return config as Record<string, unknown>;
  return {};
}

/**
 * FR-058: the array-fanout `item` port is typed by the node's configured
 * `itemType`, not the static registry placeholder.
 */
function resolvePortForNode(node: NodeLikeWithConfig, port: PortDefinition): PortDefinition {
  if (node.type !== 'array-fanout' || port.id !== 'item') return port;
  const itemType = nodeConfigOf(node).itemType;
  return { ...port, type: typeof itemType === 'string' ? itemType : 'any' };
}

/**
 * Map a raw port type to its presentation form, mirroring
 * `utils/connection-style.ts` so port metadata and edge family stay aligned.
 */
export function deriveForm(type: string): 'value' | 'structured' | 'collection' | 'unknown' {
  switch (type) {
    case 'string':
    case 'number':
      return 'value';
    case 'object':
      return 'structured';
    case 'array':
      return 'collection';
    default:
      return 'unknown';
  }
}

/**
 * Look up a single port definition by node type, handle id, and direction.
 * Returns undefined when the node type or handle is unknown.
 */
export function getPortDefinition(
  nodeType: NodeType,
  handleId: string,
  direction: Direction
): PortDefinition | undefined {
  const ports = NODE_PORTS[nodeType];
  if (!ports) return undefined;
  const list = direction === 'input' ? ports.inputs : ports.outputs;
  return list.find(port => port.id === handleId);
}

/**
 * Build a `PortDescriptor` for a port on a concrete node in the graph.
 * Resolves the node's type from `nodes`, then reads the port definition.
 * Returns undefined when the node or handle cannot be resolved.
 */
export function buildPortDescriptor(
  nodeId: ID,
  handleId: string,
  direction: Direction,
  nodes: readonly GraphNode[]
): PortDescriptor | undefined {
  const node = nodes.find(n => n.id === nodeId);
  if (!node) return undefined;

  const ports = mergeNodePorts(
    NODE_PORTS[node.type] ?? { inputs: [], outputs: [] },
    node.dynamicPorts
  );
  const list = direction === 'input' ? ports.inputs : ports.outputs;
  const definition = list.find(port => port.id === handleId);
  if (!definition) return undefined;
  const resolved = resolvePortForNode(node, definition);

  return {
    nodeId,
    portId: handleId,
    direction,
    name: resolved.name,
    type: resolved.type,
    form: deriveForm(resolved.type),
    description: resolved.description,
  };
}

/**
 * Derive the source port's raw data type (`dataType`) for an edge, or
 * `undefined` when it cannot be determined (legacy/unknown family).
 */
export function deriveEdgeDataType(
  nodes: readonly GraphNode[],
  sourceNodeId: ID,
  sourceHandle?: string | null
): string | undefined {
  const node = nodes.find(n => n.id === sourceNodeId);
  if (!node) return undefined;
  if (sourceHandle) {
    return buildPortDescriptor(sourceNodeId, sourceHandle, 'output', nodes)?.type;
  }
  const ports = mergeNodePorts(
    NODE_PORTS[node.type] ?? { inputs: [], outputs: [] },
    node.dynamicPorts
  );
  const first = ports.outputs[0];
  return first ? resolvePortForNode(node, first).type : undefined;
}

/**
 * Human-readable label for a node type, falling back to the type id itself.
 */
export function getNodeLabel(nodeType: NodeType): string {
  return getNodeDefinition(nodeType)?.label ?? NODE_DISPLAY_NAMES[nodeType] ?? nodeType;
}

/**
 * Human-readable port name for a node type/handle/direction, falling back to
 * the handle id when the port is unknown.
 */
export function getPortName(nodeType: NodeType, handleId: string, direction: Direction): string {
  const definition = getPortDefinition(nodeType, handleId, direction);
  return definition?.name ?? handleId;
}

/**
 * Validate handle compatibility for a prospective edge using the shared
 * `TypeChecker` (Constitution VI: shared types as source of truth).
 */
export function validateEdgeCompatibility(
  sourceNodeId: ID,
  targetNodeId: ID,
  sourceHandle: string | undefined,
  targetHandle: string | undefined,
  nodes: readonly GraphNode[]
): { compatible: boolean; error?: string } {
  const sourceNode = nodes.find(n => n.id === sourceNodeId);
  const targetNode = nodes.find(n => n.id === targetNodeId);
  if (!sourceNode || !targetNode) {
    return { compatible: false, error: 'Source or target node not found' };
  }
  const edge: GraphEdge = {
    id: '',
    source: sourceNodeId,
    target: targetNodeId,
    sourceHandle,
    targetHandle,
  };
  return typeChecker.checkHandleCompatibility(edge, nodes as GraphNode[]);
}
