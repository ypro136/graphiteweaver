import type { Node, Edge } from '@xyflow/react';
import type { DynamicPortSet, SemifConfig, VerificationConfig } from '@graphiteweaver/shared';
import { deriveDynamicPorts } from '@graphiteweaver/shared';
import { sanitizeSemifConfig, sanitizeVerificationConfig } from './verification';

/** Transient React Flow fields intentionally excluded from the fragment. */
const TRANSIENT_NODE_FIELDS = new Set([
  'selected',
  'dragging',
  'measuring',
  'positionAbsolute',
  'width',
  'height',
  'parentId',
]);

export interface FragmentNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
  fanoutGroup?: string;
  dynamicPorts?: DynamicPortSet;
}

export interface FragmentEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  condition?: 'success' | 'failure' | 'retry' | 'always';
  loop?: boolean;
  label?: string;
  dataType?: string;
}

export interface ClipboardCounts {
  nodes: number;
  edges: number;
  droppedEdges: number;
  droppedReferences: number;
}

export interface ClipboardFragment {
  version: 1;
  sourceGraphId: string;
  nodes: FragmentNode[];
  edges: FragmentEdge[];
  counts: ClipboardCounts;
  origin: { x: number; y: number };
}

export interface PasteResult {
  nodes: Node[];
  edges: Edge[];
  counts: ClipboardFragment['counts'];
  skipped: Array<{ id: string; reason: string }>;
}

const PASTE_OFFSET = 64;

function generateId(): string {
  return `paste-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function stripTransientData(data: Record<string, unknown>): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (TRANSIENT_NODE_FIELDS.has(key)) continue;
    cleaned[key] = value;
  }
  return cleaned;
}

/**
 * Build a clipboard fragment from the selected nodes and every connection whose
 * two endpoints are both selected. Connections with a single endpoint inside the
 * selection are excluded and reported in `counts.droppedEdges`. Internal
 * `dependsOn`/`subgraphId` references are recorded; references to uncopied nodes
 * are counted in `counts.droppedReferences` (they are dropped at paste time).
 */
export function buildFragment(
  selectedNodes: Node[],
  allEdges: Edge[],
  sourceGraphId: string
): ClipboardFragment {
  const selectedNodeIds = new Set(selectedNodes.map(node => node.id));

  const fragmentNodes: FragmentNode[] = selectedNodes.map(node => {
    const data = stripTransientData({ ...node.data });
    const fanoutGroup =
      typeof data.fanoutGroup === 'string' ? (data.fanoutGroup as string) : undefined;
    const dynamicPorts = data.dynamicPorts as DynamicPortSet | undefined;
    delete data.fanoutGroup;
    delete data.dynamicPorts;
    return {
      id: node.id,
      type: node.type ?? '',
      position: { x: node.position.x, y: node.position.y },
      data,
      ...(fanoutGroup ? { fanoutGroup } : {}),
      ...(dynamicPorts ? { dynamicPorts } : {}),
    };
  });

  const internalEdges = allEdges.filter(
    edge => selectedNodeIds.has(edge.source) && selectedNodeIds.has(edge.target)
  );
  const droppedEdges = allEdges.filter(
    edge => selectedNodeIds.has(edge.source) !== selectedNodeIds.has(edge.target)
  ).length;

  const fragmentEdges: FragmentEdge[] = internalEdges.map(edge => {
    const condition = edge.data?.condition;
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle ?? undefined,
      targetHandle: edge.targetHandle ?? undefined,
      ...(typeof condition === 'string'
        ? { condition: condition as FragmentEdge['condition'] }
        : {}),
      ...(edge.data?.loop === true ? { loop: true } : {}),
      ...(typeof edge.label === 'string' ? { label: edge.label } : {}),
      ...(typeof edge.data?.dataType === 'string' ? { dataType: edge.data.dataType } : {}),
    };
  });

  // Origin = top-left of the copied fragment, used to preserve relative placement.
  let originX = 0;
  let originY = 0;
  if (fragmentNodes.length > 0) {
    originX = Math.min(...fragmentNodes.map(n => n.position.x));
    originY = Math.min(...fragmentNodes.map(n => n.position.y));
  }

  // Count internal dependency references whose target is outside the selection.
  let droppedReferences = 0;
  for (const node of fragmentNodes) {
    const data = node.data as Record<string, unknown>;
    const deps = Array.isArray(data.dependsOn) ? (data.dependsOn as string[]) : [];
    for (const dep of deps) {
      if (!selectedNodeIds.has(dep)) droppedReferences += 1;
    }
    if (data.subgraphId && !selectedNodeIds.has(data.subgraphId as string)) droppedReferences += 1;
  }

  return {
    version: 1,
    sourceGraphId,
    nodes: fragmentNodes,
    edges: fragmentEdges,
    counts: {
      nodes: fragmentNodes.length,
      edges: fragmentEdges.length,
      droppedEdges,
      droppedReferences,
    },
    origin: { x: originX, y: originY },
  };
}

/**
 * Paste a fragment into a graph: create new IDs, remap connection endpoints and
 * internal `dependsOn`/`subgraphId` references, drop references to uncopied
 * nodes, offset the fragment diagonally (keyboard paste) or place it at the
 * pointer (canvas menu paste), and select the pasted items.
 * Unknown node types and incompatible connections are reported as skipped.
 */
export function pasteFragment(
  fragment: ClipboardFragment,
  knownNodeTypes: Set<string>,
  targetPosition?: { x: number; y: number }
): PasteResult {
  const idMap = new Map<string, string>();
  const newNodes: Node[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];

  // Keyboard paste uses a deterministic diagonal offset from the fragment
  // origin; canvas-menu paste places the origin at the pointer position.
  const offsetX = targetPosition?.x ?? fragment.origin.x + PASTE_OFFSET;
  const offsetY = targetPosition?.y ?? fragment.origin.y + PASTE_OFFSET;

  for (const fragmentNode of fragment.nodes) {
    if (!knownNodeTypes.has(fragmentNode.type)) {
      skipped.push({ id: fragmentNode.id, reason: 'Unknown node type' });
      continue;
    }
    const newId = generateId();
    idMap.set(fragmentNode.id, newId);
    const data = { ...fragmentNode.data };

    // Remap internal dependsOn/subgraphId references; drop references to nodes
    // that were not copied.
    const originalDeps = Array.isArray(data.dependsOn) ? (data.dependsOn as string[]) : [];
    const remappedDeps: string[] = [];
    for (const dep of originalDeps) {
      const mapped = idMap.get(dep);
      if (mapped) {
        remappedDeps.push(mapped);
      } else {
        skipped.push({ id: fragmentNode.id, reason: 'Dropped external reference' });
      }
    }
    data.dependsOn = remappedDeps.length > 0 ? remappedDeps : undefined;

    if (data.subgraphId) {
      const mapped = idMap.get(data.subgraphId as string);
      if (mapped) {
        data.subgraphId = mapped;
      } else {
        skipped.push({ id: fragmentNode.id, reason: 'Dropped external reference' });
        data.subgraphId = undefined;
      }
    }

    // FR-069/T145/FR-086: pasted/duplicated question configs get the same
    // repair as loaded graphs so reserved ids or invalid option counts cannot
    // return. SemIf configs are stripped of any correctness data.
    if (fragmentNode.type === 'verification' || fragmentNode.type === 'semif') {
      if (fragmentNode.type === 'semif') {
        const sanitized = sanitizeSemifConfig(data as unknown as SemifConfig);
        Object.assign(data, sanitized.config as unknown as Record<string, unknown>);
        delete data.correctOptionId;
        delete data.threshold;
        const dynamicPorts = deriveDynamicPorts('semif', data);
        if (dynamicPorts) data.dynamicPorts = dynamicPorts;
        for (const issue of sanitized.errors) {
          skipped.push({
            id: fragmentNode.id,
            reason: `SemIf config repaired: ${issue}`,
          });
        }
      } else {
        const sanitized = sanitizeVerificationConfig(data as unknown as VerificationConfig);
        Object.assign(data, sanitized.config as unknown as Record<string, unknown>);
        const dynamicPorts = deriveDynamicPorts('verification', data);
        if (dynamicPorts) data.dynamicPorts = dynamicPorts;
        for (const issue of sanitized.errors) {
          skipped.push({
            id: fragmentNode.id,
            reason: `Verification config repaired: ${issue}`,
          });
        }
      }
    }

    newNodes.push({
      id: newId,
      type: fragmentNode.type,
      position: {
        x: fragmentNode.position.x - fragment.origin.x + offsetX,
        y: fragmentNode.position.y - fragment.origin.y + offsetY,
      },
      data: {
        ...data,
        ...(fragmentNode.fanoutGroup ? { fanoutGroup: fragmentNode.fanoutGroup } : {}),
        ...(fragmentNode.dynamicPorts ? { dynamicPorts: fragmentNode.dynamicPorts } : {}),
        label:
          typeof fragmentNode.data.label === 'string' ? fragmentNode.data.label : fragmentNode.type,
        status: 'idle',
      },
    });
  }

  const newEdges: Edge[] = [];
  for (const fragmentEdge of fragment.edges) {
    const newSource = idMap.get(fragmentEdge.source);
    const newTarget = idMap.get(fragmentEdge.target);
    if (!newSource || !newTarget) {
      skipped.push({ id: fragmentEdge.id, reason: 'Endpoint not copied' });
      continue;
    }
    newEdges.push({
      id: generateId(),
      source: newSource,
      target: newTarget,
      sourceHandle: fragmentEdge.sourceHandle ?? undefined,
      targetHandle: fragmentEdge.targetHandle ?? undefined,
      type: 'conditional',
      data: {
        condition: fragmentEdge.condition ?? 'success',
        loop: fragmentEdge.loop === true,
        ...(typeof fragmentEdge.label === 'string' ? { label: fragmentEdge.label } : {}),
        ...(typeof fragmentEdge.dataType === 'string' ? { dataType: fragmentEdge.dataType } : {}),
        animated: false,
      },
    });
  }

  return {
    nodes: newNodes,
    edges: newEdges,
    counts: fragment.counts,
    skipped,
  };
}
