import { create } from 'zustand';
import {
  applyNodeChanges,
  applyEdgeChanges,
  type Node,
  type Edge,
  type Viewport,
  type Connection,
  type NodeTypes,
  type EdgeTypes,
  type NodeChange,
  type EdgeChange,
} from '@xyflow/react';
import type {
  GraphDefinition,
  GraphMetadata,
  GraphNode,
  GraphEdge,
  NodeType,
  VersionHistoryEntry,
  ValidationResult,
} from '@graphiteweaver/shared';
import {
  NODE_REGISTRY,
  deriveDynamicPorts,
  getNodeDefinition,
  isDisabledNodeType,
} from '@graphiteweaver/shared';
import {
  GraphMigrator,
  GraphValidator,
  TypeChecker,
  FanoutExpander,
} from '@graphiteweaver/graph-executor/validation';
import PromptEngineerNode from '../components/nodes/PromptEngineerNode';
import PlannerNode from '../components/nodes/PlannerNode';
import ReasonerNode from '../components/nodes/ReasonerNode';
import CoderNode from '../components/nodes/CoderNode';
import VerificationNode from '../components/nodes/VerificationNode';
import FileGetterNode from '../components/nodes/FileGetterNode';
import UserInteractionNode from '../components/nodes/UserInteractionNode';
import ManipulateNode from '../components/nodes/ManipulateNode';
import BuildRunNode from '../components/nodes/BuildRunNode';
import TaskPlannerNode from '../components/nodes/TaskPlannerNode';
import SubagentSpawnerNode from '../components/nodes/SubagentSpawnerNode';
import SkillLoaderNode from '../components/nodes/SkillLoaderNode';
import MemoryManagerNode from '../components/nodes/MemoryManagerNode';
import ContextManagerNode from '../components/nodes/ContextManagerNode';
import HumanInTheLoopNode from '../components/nodes/HumanInTheLoopNode';
import ConversionNode from '../components/nodes/ConversionNode';
import TextInputNode from '../components/nodes/TextInputNode';
import AppendNode from '../components/nodes/AppendNode';
import FanoutNode from '../components/nodes/FanoutNode';
import SemifNode from '../components/nodes/SemifNode';
import { ConditionalEdge } from '../components/edges/ConditionalEdge';
import { useToastStore } from './toastStore';
import { useClipboardStore } from './clipboardStore';
import { useUIStore } from './uiStore';
import { useExecutionStore } from './executionStore';
import type { ClipboardFragment, PasteResult } from '../utils/clipboard';
import {
  buildFragment as buildClipboardFragment,
  pasteFragment as pasteClipboardFragment,
} from '../utils/clipboard';
import { deriveEdgeDataType } from '../utils/edge-metadata';
import { sanitizeSemifConfig, sanitizeVerificationConfig } from '../utils/verification';

export const customNodeTypes: NodeTypes = {
  'prompt-engineer': PromptEngineerNode,
  planner: PlannerNode,
  reasoner: ReasonerNode,
  coder: CoderNode,
  verification: VerificationNode,
  'file-getter': FileGetterNode,
  'user-interaction': UserInteractionNode,
  manipulate: ManipulateNode,
  'build-run': BuildRunNode,
  'task-planner': TaskPlannerNode,
  'subagent-spawner': SubagentSpawnerNode,
  'skill-loader': SkillLoaderNode,
  'memory-manager': MemoryManagerNode,
  'context-manager': ContextManagerNode,
  'human-in-the-loop': HumanInTheLoopNode,
  'text-input': TextInputNode,
  'text-append': AppendNode,
  'array-fanout': FanoutNode,
  semif: SemifNode,
  'string-to-object': ConversionNode,
  'object-to-string': ConversionNode,
  'object-to-array': ConversionNode,
};

export const customEdgeTypes: EdgeTypes = {
  conditional: ConditionalEdge,
};

export interface GraphMeta {
  id: string;
  name: string;
  description?: string;
  version: number;
  metadata?: GraphMetadata;
  createdAt: number;
  updatedAt: number;
  versionHistory: VersionHistoryEntry[];
}

interface GraphState {
  nodes: Node[];
  edges: Edge[];
  viewport: Viewport;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  nodeTypes: NodeTypes;
  edgeTypes: EdgeTypes;
  graphMeta: GraphMeta;
  history: { nodes: Node[]; edges: Edge[] }[];
  historyIndex: number;
  setNodes: (nodes: Node[]) => void;
  setEdges: (edges: Edge[]) => void;
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection, options?: { loop?: boolean }) => void;
  /** FR-083/T184: confirm the pending cycle-closing connection as a loop edge. */
  confirmLoopConnection: () => void;
  /** FR-083/T184: discard the pending cycle-closing connection. */
  cancelLoopConnection: () => void;
  setViewport: (viewport: Viewport) => void;
  addNode: (node: Node) => void;
  updateNode: (id: string, data: Partial<Node>) => void;
  deleteNode: (id: string) => void;
  addEdge: (edge: Edge) => void;
  updateEdge: (id: string, data: Partial<Edge>) => void;
  deleteEdge: (id: string) => void;
  reconnectEdge: (
    edgeId: string,
    connection: {
      source: string;
      target: string;
      sourceHandle?: string | null;
      targetHandle?: string | null;
    }
  ) => void;
  updateEdgeData: (edgeId: string, patch: { field: 'condition' | 'label'; value: string }) => void;
  /** FR-083: toggle an edge between forward and loop, re-validating forward cycles. */
  setEdgeLoop: (edgeId: string, loop: boolean) => void;
  /** FR-080: explicit, undoable removal of a node's fan-out tag. */
  removeFromFanoutGroup: (nodeId: string) => void;
  setSelectedNodeId: (id: string | null) => void;
  setSelectedEdgeId: (id: string | null) => void;
  setGraphMeta: (meta: Partial<GraphMeta>) => void;
  setNodeStatus: (nodeId: string, status: string) => void;
  setEdgeActive: (sourceId: string, active: boolean) => void;
  resetExecutionState: () => void;
  loadGraph: (graph: GraphDefinition) => void;
  saveGraph: () => GraphDefinition;
  validateGraph: () => ValidationResult;
  addVersionHistory: (changes: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  pushHistory: () => void;
  deleteSelection: () => void;
  selectAll: () => void;
  clearSelection: () => void;
  copySelection: () => void;
  pasteFragment: (fragment: ClipboardFragment, targetPosition?: { x: number; y: number }) => void;
  duplicateSelection: () => void;
  normalizeSelection: () => void;
  /** FR-052: drop disabled node types and incident edges as one undoable action. */
  dropDisabledNodes: () => string[];
  /** FR-069: remove a Verification option, its handle, and its edges (one undo step). */
  removeVerificationOption: (nodeId: string, optionId: string) => void;
}

/**
 * Derive the primary selection from React Flow selection flags. A single
 * selected node (and no edges) becomes the primary node; a single selected
 * edge (and no nodes) becomes the primary edge. Multi-selection and empty
 * selection clear the primary. Dangling primary IDs are normalized away.
 */
const typeChecker = new TypeChecker();

/** Live React Flow fan-out tag (node.data.fanoutGroup). */
function liveFanoutGroup(node: Node): string | undefined {
  const tag = (node.data as Record<string, unknown> | undefined)?.fanoutGroup;
  return typeof tag === 'string' && tag.length > 0 ? tag : undefined;
}

/** FR-077: the controller's configured group name (node.data.groupName). */
function liveControllerGroupName(node: Node): string | undefined {
  const name = (node.data as Record<string, unknown> | undefined)?.groupName;
  return typeof name === 'string' && name.trim().length > 0 ? name.trim() : undefined;
}

/**
 * FR-077/T178: effective controller name = configured name or the tag of its
 * `item` edge target. Uniqueness must use this value so derived names cannot
 * merge two controllers' member sets.
 */
function liveEffectiveControllerGroupName(
  nodes: Node[],
  edges: Edge[],
  controller: Node
): string | undefined {
  const configured = liveControllerGroupName(controller);
  if (configured) return configured;
  const itemEdge = edges.find(
    edge => edge.source === controller.id && edge.sourceHandle === 'item'
  );
  if (!itemEdge) return undefined;
  const target = nodes.find(node => node.id === itemEdge.target);
  return target ? liveFanoutGroup(target) : undefined;
}

/** Find another controller already using `groupName` (FR-077/T178). */
function findGroupNameConflict(
  nodes: Node[],
  edges: Edge[],
  groupName: string,
  excludeIds: string[]
): Node | undefined {
  return nodes.find(
    node =>
      node.type === 'array-fanout' &&
      !excludeIds.includes(node.id) &&
      liveEffectiveControllerGroupName(nodes, edges, node) === groupName
  );
}

/** T192: drop a pending loop offer whose endpoints no longer exist. */
function clearStalePendingLoopConnection(): void {
  const pending = useUIStore.getState().pendingLoopConnection;
  if (!pending) return;
  const { nodes } = useGraphStore.getState();
  const sourceExists = nodes.some(node => node.id === pending.source);
  const targetExists = nodes.some(node => node.id === pending.target);
  if (!sourceExists || !targetExists) {
    useUIStore.getState().setPendingLoopConnection(null);
  }
}

/**
 * FR-083: true when adding source -> target would close a forward cycle. Loop
 * edges are ignored because they are explicitly exempt from cycle checks.
 */
function wouldCreateForwardCycle(
  edges: Edge[],
  source: string,
  target: string,
  ignoreEdgeId?: string
): boolean {
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    if (edge.id === ignoreEdgeId) continue;
    if ((edge.data as Record<string, unknown> | undefined)?.loop === true) continue;
    const list = adjacency.get(edge.source) ?? [];
    list.push(edge.target);
    adjacency.set(edge.source, list);
  }
  if (source === target) return true;
  const visited = new Set<string>();
  const queue = [target];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === source) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const next of adjacency.get(current) ?? []) {
      if (!visited.has(next)) queue.push(next);
    }
  }
  return false;
}

/** Add or replace a node's fan-out tag in place, returning the next node list. */
function withFanoutTag(nodes: Node[], nodeId: string, tag: string | undefined): Node[] {
  return nodes.map(node =>
    node.id === nodeId ? { ...node, data: { ...node.data, fanoutGroup: tag } } : node
  );
}

function computeSelection(
  get: () => GraphState,
  nodes: Node[],
  edges: Edge[]
): { selectedNodeId: string | null; selectedEdgeId: string | null } {
  const selectedNodes = nodes.filter(n => n.selected);
  const selectedEdges = edges.filter(e => e.selected);
  let selectedNodeId = get().selectedNodeId;
  let selectedEdgeId = get().selectedEdgeId;

  if (selectedNodes.length === 1 && selectedEdges.length === 0) {
    selectedNodeId = selectedNodes[0].id;
    selectedEdgeId = null;
  } else if (selectedEdges.length === 1 && selectedNodes.length === 0) {
    selectedEdgeId = selectedEdges[0].id;
    selectedNodeId = null;
  } else if (selectedNodes.length === 0 && selectedEdges.length === 0) {
    selectedNodeId = null;
    selectedEdgeId = null;
  }

  if (selectedNodeId && !nodes.find(n => n.id === selectedNodeId)) selectedNodeId = null;
  if (selectedEdgeId && !edges.find(e => e.id === selectedEdgeId)) selectedEdgeId = null;

  return { selectedNodeId, selectedEdgeId };
}

/**
 * Ensure a question node (Verification Gate or SemIf Decision) always carries a
 * single-question config with at least two options so legacy nodes remain
 * authorable (FR-065/FR-086). SemIf configs never carry correctness data.
 */
function normalizeVerificationData(
  type: string,
  data: Record<string, unknown>
): { data: Record<string, unknown>; errors: string[] } {
  if (type === 'semif') {
    const base = (getNodeDefinition('semif')?.defaultConfig ?? {}) as unknown as Record<
      string,
      unknown
    >;
    const candidate = {
      ...base,
      ...data,
      question:
        (data.question as Record<string, unknown> | undefined) ??
        (base.question as Record<string, unknown> | undefined),
      minConfidence: data.minConfidence ?? base.minConfidence,
    };
    const sanitized = sanitizeSemifConfig(
      candidate as unknown as Parameters<typeof sanitizeSemifConfig>[0]
    );
    return {
      data: sanitized.config as unknown as Record<string, unknown>,
      errors: sanitized.errors,
    };
  }
  if (type !== 'verification') return { data, errors: [] };
  const base = (getNodeDefinition('verification')?.defaultConfig ?? {}) as unknown as Record<
    string,
    unknown
  >;
  const candidate = {
    ...base,
    ...data,
    question:
      (data.question as Record<string, unknown> | undefined) ??
      (base.question as Record<string, unknown> | undefined),
    correctOptionId: data.correctOptionId ?? base.correctOptionId,
    threshold: data.threshold ?? base.threshold,
    minConfidence: data.minConfidence ?? base.minConfidence,
  };
  const sanitized = sanitizeVerificationConfig(
    candidate as unknown as Parameters<typeof sanitizeVerificationConfig>[0]
  );
  return {
    data: sanitized.config as unknown as Record<string, unknown>,
    errors: sanitized.errors,
  };
}

/**
 * Add pasted/duplicated nodes and edges to the graph, select them, push a single
 * undoable history entry, and clear the primary selection.
 */
function applyPasted(
  get: () => GraphState,
  set: (partial: Partial<GraphState>) => void,
  result: PasteResult
): void {
  const state = get();
  const pastedNodeIds = new Set(result.nodes.map(n => n.id));
  const pastedEdgeIds = new Set(result.edges.map(e => e.id));
  set({
    nodes: [...state.nodes, ...(result.nodes as unknown as Node[])].map(n => ({
      ...n,
      selected: pastedNodeIds.has(n.id),
    })),
    edges: [...state.edges, ...(result.edges as unknown as Edge[])].map(e => ({
      ...e,
      selected: pastedEdgeIds.has(e.id),
    })),
    selectedNodeId: null,
    selectedEdgeId: null,
  });
  get().pushHistory();
}

export const useGraphStore = create<GraphState>((set, get) => ({
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
  selectedNodeId: null,
  selectedEdgeId: null,
  nodeTypes: customNodeTypes,
  edgeTypes: customEdgeTypes,
  graphMeta: {
    id: 'current-graph',
    name: 'Untitled',
    version: 1,
    metadata: { entryPoints: [], globalConfig: {} },
    createdAt: Date.now(),
    updatedAt: Date.now(),
    versionHistory: [],
  },
  history: [{ nodes: [], edges: [] }],
  historyIndex: 0,

  setNodes: nodes => set({ nodes }),
  setEdges: edges => set({ edges }),

  onNodesChange: (changes: NodeChange[]) => {
    set(state => {
      const newNodes = applyNodeChanges(changes, state.nodes);
      const selection = computeSelection(get, newNodes, state.edges);
      return { nodes: newNodes, ...selection };
    });
  },

  onEdgesChange: (changes: EdgeChange[]) => {
    set(state => {
      const newEdges = applyEdgeChanges(changes, state.edges);
      const selection = computeSelection(get, state.nodes, newEdges);
      return { edges: newEdges, ...selection };
    });
  },

  onConnect: (connection, options = {}) => {
    const state = get();
    const sourceNode = state.nodes.find(n => n.id === connection.source);
    const targetNode = state.nodes.find(n => n.id === connection.target);
    if (!sourceNode || !targetNode) return;

    const sourceTag = liveFanoutGroup(sourceNode);
    const targetTag = liveFanoutGroup(targetNode);
    const isController = sourceNode.type === 'array-fanout';
    const isItemEdge = isController && connection.sourceHandle === 'item';

    // FR-078/FR-079: auto-tag when exactly one endpoint carries a group tag
    // (either direction), except the array-fanout controller. The item edge uses
    // the controller's group name.
    let nextNodes = state.nodes;
    let autoTaggedId: string | undefined;
    let autoTag: string | undefined;

    if (isItemEdge) {
      const baseControllerName =
        liveControllerGroupName(sourceNode) ??
        targetTag ??
        `group-${sourceNode.id.replace(/[^a-z0-9-]/gi, '').slice(0, 12) || 'fanout'}`;
      // Ensure the generated group name is unique by checking for conflicts
      let controllerName = baseControllerName;
      let suffix = 1;
      while (findGroupNameConflict(state.nodes, state.edges, controllerName, [sourceNode.id])) {
        controllerName = `${baseControllerName}-${suffix}`;
        suffix++;
      }
      autoTag = controllerName;
      if (targetTag && targetTag !== controllerName) {
        useToastStore
          .getState()
          .addToast(
            `Connections may not join different fan-out groups ('${targetTag}' and '${controllerName}')`,
            'error'
          );
        return;
      }
      if (!liveControllerGroupName(sourceNode)) {
        // FR-077/FR-159: persist the derived/generated group name on the
        // controller so item binding and auto-tagging stay stable.
        nextNodes = nextNodes.map(node =>
          node.id === sourceNode.id
            ? { ...node, data: { ...node.data, groupName: controllerName } }
            : node
        );
      }
      if (targetNode.type === 'array-fanout') {
        useToastStore
          .getState()
          .addToast('A fan-out controller cannot be a member of a fan-out group', 'error');
        return;
      }
      if (!targetTag) {
        autoTaggedId = targetNode.id;
        nextNodes = withFanoutTag(nextNodes, targetNode.id, controllerName);
      }
    } else if (sourceTag && !targetTag) {
      if (targetNode.type === 'array-fanout') {
        useToastStore
          .getState()
          .addToast('A fan-out controller cannot be a member of a fan-out group', 'error');
        return;
      }
      autoTag = sourceTag;
      autoTaggedId = targetNode.id;
      nextNodes = withFanoutTag(nextNodes, targetNode.id, sourceTag);
    } else if (targetTag && !sourceTag) {
      // The target is tagged but the source is not.
      // If the target is a fan-out controller, its non-item outputs may connect
      // into its own group (FR-064/data-model).
      // For other tagged nodes (e.g., SemIf decision, group members), we allow
      // the connection and auto-tag the source so it becomes a group member.
      if (targetNode.type === 'array-fanout') {
        // The target is a fan-out controller; its non-item outputs may connect
        // into its own group. This is handled by validateConnection.
        // Controller is never tagged.
      } else {
        // Target is a group member (e.g., SemIf decision, reasoner in a group).
        // Auto-tag the source so it becomes a group member, UNLESS the source
        // is a fan-out controller (controllers are never tagged).
        if (sourceNode.type !== 'array-fanout') {
          autoTag = targetTag;
          autoTaggedId = sourceNode.id;
          nextNodes = withFanoutTag(nextNodes, sourceNode.id, targetTag);
        }
      }
    } else if (sourceTag && targetTag && sourceTag !== targetTag) {
      useToastStore
        .getState()
        .addToast(
          `Connections may not join different fan-out groups ('${sourceTag}' and '${targetTag}')`,
          'error'
        );
      return;
    }

    // FR-077/T178: a group name must be unique per graph for CONTROLLERS,
    // using effective controller names (configured or derived from the item-edge target).
    // Regular nodes can share the same group name (they're members).
    if (autoTag && (sourceNode.type === 'array-fanout' || targetNode.type === 'array-fanout')) {
      const duplicate = findGroupNameConflict(state.nodes, state.edges, autoTag, [
        sourceNode.id,
        targetNode.id,
      ]);
      if (duplicate) {
        useToastStore
          .getState()
          .addToast(
            `Fan-out group name '${autoTag}' is already used by '${duplicate.id}'`,
            'error'
          );
        return;
      }
    }

    // FR-058/FR-064: tag-boundary and item-binding rules, evaluated against the
    // prospective (auto-tagged) nodes so one undo step covers both changes.
    const fanoutCheck = new FanoutExpander().validateConnection(
      {
        nodes: nextNodes as unknown as GraphNode[],
        edges: state.edges as unknown as GraphEdge[],
      },
      connection
    );
    if (!fanoutCheck.valid) {
      useToastStore
        .getState()
        .addToast(fanoutCheck.reason ?? 'Invalid fan-out connection', 'error');
      return;
    }

    const prospectiveEdge: GraphEdge = {
      id: '',
      source: connection.source,
      target: connection.target,
      sourceHandle: connection.sourceHandle ?? undefined,
      targetHandle: connection.targetHandle ?? undefined,
    };
    const compatibility = typeChecker.checkHandleCompatibility(
      prospectiveEdge,
      nextNodes as unknown as GraphNode[]
    );
    if (!compatibility.compatible) {
      useToastStore.getState().addToast(compatibility.error ?? 'Invalid connection', 'error');
      return;
    }

    // Derive condition from source handle (condition-specific ports) or default to 'success'
    const sourceCondition = typeChecker.extractConditionFromHandle(connection.sourceHandle ?? '');
    const condition = sourceCondition ?? 'success';

    // FR-083/T162/T184: a forward connection that would close a success/always
    // cycle is not saved silently. Offer an explicit loop-edge choice; the
    // connection is only added after the user confirms (or cancels).
    const createsForwardCycle = wouldCreateForwardCycle(
      state.edges,
      connection.source,
      connection.target
    );
    if (createsForwardCycle && options.loop !== true) {
      useUIStore.getState().setPendingLoopConnection(connection);
      useToastStore
        .getState()
        .addToast(
          'This connection would create a success/always cycle. Choose "Make loop edge" to add it as a loop edge, or cancel.',
          'warning'
        );
      return;
    }
    const loop = options.loop === true;

    const dataType = deriveEdgeDataType(
      state.nodes as unknown as GraphNode[],
      connection.source,
      connection.sourceHandle
    );
    const newEdge: Edge = {
      id: `edge-${Date.now()}`,
      source: connection.source,
      target: connection.target,
      sourceHandle: connection.sourceHandle ?? undefined,
      targetHandle: connection.targetHandle ?? undefined,
      type: 'conditional',
      data: {
        condition,
        animated: false,
        loop,
        ...(dataType ? { dataType } : {}),
      },
    };
    set(state => ({
      nodes: nextNodes.length ? nextNodes : state.nodes,
      edges: [...state.edges, newEdge],
    }));
    get().pushHistory();
    if (autoTaggedId && autoTag) {
      useToastStore
        .getState()
        .addToast(`Auto-tagged '${autoTaggedId}' into fan-out group '${autoTag}'`, 'info');
    }
    if (loop) {
      useToastStore
        .getState()
        .addToast(
          'Loop edge created. Toggle it back to forward in the connection properties.',
          'warning'
        );
    }
  },

  confirmLoopConnection: () => {
    const pending = useUIStore.getState().pendingLoopConnection;
    if (!pending) return;
    useUIStore.getState().setPendingLoopConnection(null);
    get().onConnect(pending, { loop: true });
  },

  cancelLoopConnection: () => {
    useUIStore.getState().setPendingLoopConnection(null);
  },

  setViewport: viewport => set({ viewport }),

  addNode: node => {
    set(state => ({ nodes: [...state.nodes, node] }));
    get().pushHistory();
  },

  updateNode: (id, data) => {
    set(state => ({
      nodes: state.nodes.map(node => {
        if (node.id !== id) return node;
        const nextData =
          data.data && typeof data.data === 'object' && node.data
            ? {
                ...(node.data as Record<string, unknown>),
                ...(data.data as Record<string, unknown>),
              }
            : (data.data ?? node.data);
        return { ...node, ...data, data: nextData };
      }),
    }));
  },

  deleteNode: id => {
    set(state => ({
      nodes: state.nodes.filter(node => node.id !== id),
      edges: state.edges.filter(edge => edge.source !== id && edge.target !== id),
    }));
    get().pushHistory();
    clearStalePendingLoopConnection();
  },

  addEdge: edge => {
    set(state => ({ edges: [...state.edges, edge] }));
    get().pushHistory();
  },

  updateEdge: (id, data) => {
    set(state => ({
      edges: state.edges.map(edge => (edge.id === id ? { ...edge, ...data } : edge)),
    }));
  },

  reconnectEdge: (edgeId, connection) => {
    const state = get();
    const edge = state.edges.find(e => e.id === edgeId);
    if (!edge) return;

    // FR-078/T157/T179: auto-tag on reconnect too when exactly one endpoint is
    // tagged, including the `item` edge. The controller itself is never tagged.
    let nextNodes = state.nodes;
    const sourceNode = state.nodes.find(n => n.id === connection.source);
    const targetNode = state.nodes.find(n => n.id === connection.target);
    const sourceTag = sourceNode ? liveFanoutGroup(sourceNode) : undefined;
    const targetTag = targetNode ? liveFanoutGroup(targetNode) : undefined;
    let autoTag: string | undefined;
    let autoTaggedId: string | undefined;

    if (sourceNode && targetNode) {
      const isItemEdge = sourceNode.type === 'array-fanout' && connection.sourceHandle === 'item';
      if (isItemEdge) {
        const baseControllerName =
          liveControllerGroupName(sourceNode) ??
          targetTag ??
          `group-${sourceNode.id.replace(/[^a-z0-9-]/gi, '').slice(0, 12) || 'fanout'}`;
        // Ensure the generated group name is unique by checking for conflicts
        let controllerName = baseControllerName;
        let suffix = 1;
        while (findGroupNameConflict(state.nodes, state.edges, controllerName, [sourceNode.id])) {
          controllerName = `${baseControllerName}-${suffix}`;
          suffix++;
        }
        autoTag = controllerName;
        if (targetNode.type === 'array-fanout') {
          useToastStore
            .getState()
            .addToast('A fan-out controller cannot be a member of a fan-out group', 'error');
          return;
        }
        if (targetTag && targetTag !== controllerName) {
          useToastStore
            .getState()
            .addToast(
              `Connections may not join different fan-out groups ('${targetTag}' and '${controllerName}')`,
              'error'
            );
          return;
        }
        if (!liveControllerGroupName(sourceNode)) {
          // FR-077/T159: persist the derived/generated controller name.
          nextNodes = nextNodes.map(node =>
            node.id === sourceNode.id
              ? { ...node, data: { ...node.data, groupName: controllerName } }
              : node
          );
        }
        if (!targetTag) {
          autoTaggedId = targetNode.id;
          nextNodes = withFanoutTag(nextNodes, targetNode.id, controllerName);
        }
      } else if (sourceTag && !targetTag) {
        if (targetNode.type === 'array-fanout') {
          useToastStore
            .getState()
            .addToast('A fan-out controller cannot be a member of a fan-out group', 'error');
          return;
        }
        autoTag = sourceTag;
        autoTaggedId = targetNode.id;
        nextNodes = withFanoutTag(nextNodes, targetNode.id, sourceTag);
      } else if (targetTag && !sourceTag) {
        // The controller is never tagged; its non-item outputs may enter its
        // own group and are validated below (FR-064/data-model).
        if (targetNode.type !== 'array-fanout') {
          // For non-controller targets (e.g., SemIf decision, group members),
          // allow connection WITHOUT auto-tagging the source.
        } else {
          // The target IS the fan-out controller; its non-item outputs may
          // enter its own group. Allow connection but validate below.
          autoTag = targetTag;
          autoTaggedId = sourceNode.id;
          nextNodes = withFanoutTag(nextNodes, sourceNode.id, targetTag);
        }
      } else if (sourceTag && targetTag && sourceTag !== targetTag) {
        useToastStore
          .getState()
          .addToast(
            `Connections may not join different fan-out groups ('${sourceTag}' and '${targetTag}')`,
            'error'
          );
        return;
      }

      if (autoTag) {
        const duplicate = findGroupNameConflict(state.nodes, state.edges, autoTag, [
          sourceNode.id,
          targetNode.id,
        ]);
        if (duplicate) {
          useToastStore
            .getState()
            .addToast(
              `Fan-out group name '${autoTag}' is already used by '${duplicate.id}'`,
              'error'
            );
          return;
        }
      }
    }

    // FR-058/FR-064: the same tag-boundary rules apply to reconnection.
    const fanoutCheck = new FanoutExpander().validateConnection(
      {
        nodes: nextNodes as unknown as GraphNode[],
        edges: state.edges as unknown as GraphEdge[],
      },
      connection,
      edgeId
    );
    if (!fanoutCheck.valid) {
      useToastStore
        .getState()
        .addToast(fanoutCheck.reason ?? 'Invalid fan-out connection', 'error');
      return;
    }
    const prospectiveEdge: GraphEdge = {
      id: edgeId,
      source: connection.source,
      target: connection.target,
      sourceHandle: connection.sourceHandle ?? undefined,
      targetHandle: connection.targetHandle ?? undefined,
    };
    const compatibility = typeChecker.checkHandleCompatibility(
      prospectiveEdge,
      nextNodes as unknown as GraphNode[]
    );
    if (!compatibility.compatible) {
      useToastStore.getState().addToast(compatibility.error ?? 'Invalid reconnection', 'error');
      return;
    }
    // Derive condition from source handle (condition-specific ports) or keep existing
    const sourceCondition = typeChecker.extractConditionFromHandle(connection.sourceHandle ?? '');
    const condition =
      sourceCondition ?? (edge.data as { condition?: string })?.condition ?? 'success';
    const dataType = deriveEdgeDataType(
      state.nodes as unknown as GraphNode[],
      connection.source,
      connection.sourceHandle
    );
    // FR-083: a forward reconnection that closes a cycle becomes a loop edge.
    const loop =
      (edge.data as { loop?: unknown } | undefined)?.loop === true ||
      wouldCreateForwardCycle(state.edges, connection.source, connection.target, edgeId);
    set(state => ({
      nodes: nextNodes,
      edges: state.edges.map(e =>
        e.id === edgeId
          ? {
              ...e,
              source: connection.source,
              target: connection.target,
              sourceHandle: connection.sourceHandle ?? undefined,
              targetHandle: connection.targetHandle ?? undefined,
              data: { ...e.data, condition, dataType, loop },
            }
          : e
      ),
    }));
    if (loop && (edge.data as { loop?: unknown } | undefined)?.loop !== true) {
      useToastStore
        .getState()
        .addToast(
          'This reconnection closes a cycle, so the edge was converted to a loop edge.',
          'warning'
        );
    }
    if (autoTaggedId && autoTag) {
      useToastStore
        .getState()
        .addToast(`Auto-tagged '${autoTaggedId}' into fan-out group '${autoTag}'`, 'info');
    }
    get().pushHistory();
  },

  updateEdgeData: (edgeId, patch) => {
    const state = get();
    const edge = state.edges.find(e => e.id === edgeId);
    if (!edge) return;
    const { status, runId } = useExecutionStore.getState();
    const runActive = status === 'running' || status === 'paused';
    const previousValue =
      patch.field === 'condition'
        ? (edge.data as { condition?: string } | undefined)?.condition
        : (edge.label as string | undefined);
    if (runActive) {
      // Stage for the next run; never alter the running snapshot (data-model invariant #3).
      useUIStore.getState().setPendingEdit({
        edgeId,
        field: patch.field,
        previousValue,
        nextValue: patch.value,
        runId,
        noticeVisible: true,
      });
      return;
    }
    set(state => ({
      edges: state.edges.map(e =>
        e.id === edgeId
          ? {
              ...e,
              ...(patch.field === 'condition'
                ? { data: { ...e.data, condition: patch.value } }
                : { label: patch.value }),
            }
          : e
      ),
    }));
    get().pushHistory();
  },

  deleteEdge: id => {
    set(state => ({ edges: state.edges.filter(edge => edge.id !== id) }));
    get().pushHistory();
  },

  setEdgeLoop: (edgeId, loop) => {
    const state = get();
    const edge = state.edges.find(e => e.id === edgeId);
    if (!edge) return;
    const { status } = useExecutionStore.getState();
    if (status === 'running' || status === 'paused') {
      useToastStore.getState().addToast('Edge edits are disabled while a run is active', 'warning');
      return;
    }
    if (!loop && wouldCreateForwardCycle(state.edges, edge.source, edge.target, edgeId)) {
      useToastStore
        .getState()
        .addToast(
          'This connection cannot become a forward edge: it would create a success/always cycle. Keep it as a loop edge.',
          'error'
        );
      return;
    }
    set(state => ({
      edges: state.edges.map(candidate =>
        candidate.id === edgeId ? { ...candidate, data: { ...candidate.data, loop } } : candidate
      ),
    }));
    get().pushHistory();
    useToastStore
      .getState()
      .addToast(
        loop ? 'Connection converted to a loop edge' : 'Loop edge converted to forward',
        'info'
      );
  },

  removeFromFanoutGroup: nodeId => {
    const state = get();
    const node = state.nodes.find(candidate => candidate.id === nodeId);
    if (!node) return;
    const tag = liveFanoutGroup(node);
    if (!tag) return;
    set(state => ({
      nodes: state.nodes.map(candidate =>
        candidate.id === nodeId
          ? { ...candidate, data: { ...candidate.data, fanoutGroup: undefined } }
          : candidate
      ),
    }));
    get().pushHistory();
    useToastStore.getState().addToast(`Removed '${nodeId}' from fan-out group '${tag}'`, 'info');
  },

  /**
   * Add pasted/duplicated nodes and edges to the graph, select them, and push a
   * single undoable history entry.
   */
  applyPasted: (result: PasteResult) => {
    applyPasted(get, set, result);
  },

  deleteSelection: () => {
    set(state => {
      const selectedNodeIds = new Set(state.nodes.filter(n => n.selected).map(n => n.id));
      if (state.selectedNodeId) selectedNodeIds.add(state.selectedNodeId);
      const selectedEdgeIds = new Set(state.edges.filter(e => e.selected).map(e => e.id));
      if (state.selectedEdgeId) selectedEdgeIds.add(state.selectedEdgeId);

      const newNodes = state.nodes.filter(n => !selectedNodeIds.has(n.id));
      const newEdges = state.edges.filter(
        e =>
          !selectedEdgeIds.has(e.id) &&
          !selectedNodeIds.has(e.source) &&
          !selectedNodeIds.has(e.target)
      );
      return {
        nodes: newNodes,
        edges: newEdges,
        selectedNodeId: null,
        selectedEdgeId: null,
      };
    });
    get().pushHistory();
    useToastStore.getState().addToast('Selection deleted', 'info');
    clearStalePendingLoopConnection();
  },

  selectAll: () => {
    set(state => {
      const newNodes = state.nodes.map(n => ({ ...n, selected: true }));
      const newEdges = state.edges.map(e => ({ ...e, selected: true }));
      return { nodes: newNodes, edges: newEdges };
    });
    get().pushHistory();
  },

  clearSelection: () => {
    set(state => {
      const newNodes = state.nodes.map(n => ({ ...n, selected: false }));
      const newEdges = state.edges.map(e => ({ ...e, selected: false }));
      return { nodes: newNodes, edges: newEdges, selectedNodeId: null, selectedEdgeId: null };
    });
  },

  copySelection: () => {
    const state = get();
    const selectedNodeIds = new Set(state.nodes.filter(n => n.selected).map(n => n.id));
    if (state.selectedNodeId) selectedNodeIds.add(state.selectedNodeId);
    const selectedNodes = state.nodes.filter(n => selectedNodeIds.has(n.id));
    const fragment = buildClipboardFragment(selectedNodes, state.edges, state.graphMeta.id);
    useClipboardStore.getState().copyFragment(fragment);
    const counts = fragment.counts;
    let message = `${counts.nodes} nodes, ${counts.edges} connections copied`;
    if (counts.droppedEdges > 0) message += `, ${counts.droppedEdges} edges dropped`;
    if (counts.droppedReferences > 0) message += `, ${counts.droppedReferences} references dropped`;
    useToastStore.getState().addToast(message, 'info');
  },

  pasteFragment: (fragment: ClipboardFragment, targetPosition?: { x: number; y: number }) => {
    const state = get();
    const knownNodeTypes = new Set(Object.keys(NODE_REGISTRY));
    // FR-052: disabled node types in a pasted fragment are dropped with a report.
    const disabledNodes = fragment.nodes.filter(node => isDisabledNodeType(node.type));
    if (disabledNodes.length > 0) {
      const names = disabledNodes.map(node => {
        const label = node.data?.label;
        return typeof label === 'string' ? `${label} (${node.type})` : node.type;
      });
      useToastStore.getState().addToast(`Dropped disabled node(s): ${names.join(', ')}`, 'warning');
    }
    const typeChecker = new TypeChecker();
    const result = pasteClipboardFragment(fragment, knownNodeTypes, targetPosition);

    // Validate pasted connections; skip incompatible ones with a report.
    const validEdges: Edge[] = [];
    for (const edge of result.edges) {
      const compatibility = typeChecker.checkHandleCompatibility(
        edge as unknown as GraphEdge,
        [...state.nodes, ...result.nodes] as unknown as GraphNode[]
      );
      if (compatibility.compatible) {
        validEdges.push(edge);
      } else {
        result.skipped.push({
          id: edge.id,
          reason: compatibility.error ?? 'Incompatible connection',
        });
      }
    }

    applyPasted(get, set, {
      ...result,
      edges: validEdges,
    });

    const counts = result.counts;
    let message = `Pasted ${counts.nodes} nodes, ${counts.edges} connections`;
    if (result.skipped.length > 0) message += `, ${result.skipped.length} skipped`;
    useToastStore.getState().addToast(message, result.skipped.length > 0 ? 'warning' : 'info');
  },

  duplicateSelection: () => {
    const state = get();
    const selectedNodeIds = new Set(state.nodes.filter(n => n.selected).map(n => n.id));
    if (state.selectedNodeId) selectedNodeIds.add(state.selectedNodeId);
    const selectedNodes = state.nodes.filter(n => selectedNodeIds.has(n.id));
    const fragment = buildClipboardFragment(selectedNodes, state.edges, state.graphMeta.id);
    const knownNodeTypes = new Set(Object.keys(NODE_REGISTRY));
    const result = pasteClipboardFragment(fragment, knownNodeTypes);
    applyPasted(get, set, result);
    useToastStore
      .getState()
      .addToast(
        `Duplicated ${result.nodes.length} nodes, ${result.edges.length} connections`,
        'info'
      );
  },

  normalizeSelection: () => {
    const state = get();
    const { selectedNodeId, selectedEdgeId } = computeSelection(get, state.nodes, state.edges);
    if (state.selectedNodeId !== selectedNodeId || state.selectedEdgeId !== selectedEdgeId) {
      set({ selectedNodeId, selectedEdgeId });
    }
  },

  dropDisabledNodes: () => {
    const state = get();
    const droppedNodes = state.nodes.filter(node => isDisabledNodeType(node.type ?? ''));
    if (droppedNodes.length === 0) return [];
    const droppedIds = new Set(droppedNodes.map(node => node.id));
    const reports = droppedNodes.map(node => {
      const data = (node.data ?? {}) as Record<string, unknown>;
      const label = typeof data.label === 'string' ? data.label : node.type;
      return `${label} (${node.type})`;
    });
    set(state => ({
      nodes: state.nodes.filter(node => !droppedIds.has(node.id)),
      edges: state.edges.filter(
        edge => !droppedIds.has(edge.source) && !droppedIds.has(edge.target)
      ),
      selectedNodeId: droppedIds.has(state.selectedNodeId ?? '') ? null : state.selectedNodeId,
      selectedEdgeId: state.selectedEdgeId,
    }));
    // FR-052: exactly one undoable history entry for the whole drop.
    get().pushHistory();
    get().normalizeSelection();
    useToastStore.getState().addToast(`Dropped disabled node(s): ${reports.join(', ')}`, 'warning');
    clearStalePendingLoopConnection();
    return reports;
  },

  removeVerificationOption: (nodeId, optionId) => {
    const state = get();
    const node = state.nodes.find(candidate => candidate.id === nodeId);
    if (!node) return;
    const data = (node.data ?? {}) as Record<string, unknown>;
    const question = data.question as
      { id?: string; prompt?: string; options?: Array<{ id: string; label: string }> } | undefined;
    const options = question?.options ?? [];
    const removed = options.find(option => option.id === optionId);
    if (!removed || options.length <= 2) return;

    const nextOptions = options.filter(option => option.id !== optionId);
    const nextData: Record<string, unknown> = {
      ...data,
      question: { ...question, options: nextOptions },
      ...(node.type === 'verification' && data.correctOptionId === optionId
        ? { correctOptionId: undefined }
        : {}),
    };
    const dynamicPorts = deriveDynamicPorts(node.type as NodeType, nextData);
    nextData.dynamicPorts = dynamicPorts;
    const removedEdges = state.edges.filter(
      edge => edge.source === nodeId && edge.sourceHandle === optionId
    );
    set(state => ({
      nodes: state.nodes.map(candidate =>
        candidate.id === nodeId ? { ...candidate, data: nextData } : candidate
      ),
      edges: state.edges.filter(
        edge => !removedEdges.some(removedEdge => removedEdge.id === edge.id)
      ),
      selectedEdgeId: removedEdges.some(edge => edge.id === state.selectedEdgeId)
        ? null
        : state.selectedEdgeId,
    }));
    get().pushHistory();
    useToastStore
      .getState()
      .addToast(
        `Removed option "${removed.label}" and ${removedEdges.length} connection(s)`,
        'warning'
      );
  },

  setSelectedNodeId: id => set({ selectedNodeId: id, selectedEdgeId: null }),

  setSelectedEdgeId: id => set({ selectedEdgeId: id, selectedNodeId: null }),

  setGraphMeta: meta =>
    set(state => ({
      graphMeta: { ...state.graphMeta, ...meta, updatedAt: Date.now() },
    })),

  setNodeStatus: (nodeId, status) =>
    set(state => ({
      nodes: state.nodes.map(node =>
        node.id === nodeId ? { ...node, data: { ...node.data, status } } : node
      ),
    })),

  setEdgeActive: (sourceId, active) =>
    set(state => ({
      edges: state.edges.map(edge =>
        edge.source === sourceId
          ? { ...edge, animated: active, data: { ...edge.data, animated: active } }
          : edge
      ),
    })),

  resetExecutionState: () =>
    set(state => ({
      nodes: state.nodes.map(node => ({ ...node, data: { ...node.data, status: 'idle' } })),
      edges: state.edges.map(edge => ({
        ...edge,
        animated: false,
        data: { ...edge.data, animated: false },
      })),
    })),

  loadGraph: (graph: GraphDefinition) => {
    // T192: a graph switch invalidates any pending loop offer.
    useUIStore.getState().setPendingLoopConnection(null);
    // Auto-migrate graph on load per FR-025, Clarification Q5
    const migrationResult = GraphMigrator.migrate(graph);
    if (migrationResult.migrated) {
      const summary = `Graph auto-migrated from v${migrationResult.fromVersion} to v${migrationResult.toVersion}: ${migrationResult.changes.join('; ')}`;
      console.log(`[GraphMigrator] ${summary}`);
      useToastStore.getState().addToast(summary, 'warning');
    }
    const migratedGraph = migrationResult.graph;

    // Validate on every load boundary (FR-017, Constitution quality gates).
    // Disabled node types are excluded so they are reported as dropped nodes,
    // not as validation errors (FR-052).
    const disabledNodeIds = new Set(
      migratedGraph.nodes.filter(node => isDisabledNodeType(node.type)).map(node => node.id)
    );
    const validationGraph =
      disabledNodeIds.size > 0
        ? {
            ...migratedGraph,
            nodes: migratedGraph.nodes.filter(node => !disabledNodeIds.has(node.id)),
            edges: migratedGraph.edges.filter(
              edge => !disabledNodeIds.has(edge.source) && !disabledNodeIds.has(edge.target)
            ),
          }
        : migratedGraph;
    const validation = new GraphValidator().validateGraph(validationGraph);
    if (!validation.valid) {
      const summary = validation.errors.map(error => error.message).join('; ');
      useToastStore.getState().addToast(`Graph validation failed: ${summary}`, 'error');
    } else if (validation.warnings.length > 0) {
      useToastStore
        .getState()
        .addToast(
          `Graph loaded with warnings: ${validation.warnings.map(w => w.message).join('; ')}`,
          'warning'
        );
    }

    const verificationIssues: string[] = [];
    const xyNodes = migratedGraph.nodes.map(n => {
      const normalized = normalizeVerificationData(n.type, {
        ...n.config,
        label: n.label || n.type,
        dependsOn: n.dependsOn ?? [],
        ...(n.subgraphId ? { subgraphId: n.subgraphId } : {}),
        ...(n.disabled ? { disabled: true } : {}),
        ...(n.fanoutGroup ? { fanoutGroup: n.fanoutGroup } : {}),
        ...(n.dynamicPorts ? { dynamicPorts: n.dynamicPorts } : {}),
      });
      if (normalized.errors.length > 0) {
        verificationIssues.push(`${n.id}: ${normalized.errors.join('; ')}`);
      }
      const nodeData = normalized.data;
      // Derive option handles from the (possibly repaired) config so stale
      // dynamic ports never survive a load.
      const derived = deriveDynamicPorts(n.type, nodeData);
      if (derived) nodeData.dynamicPorts = derived;
      // Restore a persisted resize so the node keeps the size it was saved at.
      const savedWidth = typeof nodeData.nodeWidth === 'number' ? nodeData.nodeWidth : undefined;
      const savedHeight = typeof nodeData.nodeHeight === 'number' ? nodeData.nodeHeight : undefined;
      return {
        id: n.id,
        type: n.type,
        position: n.position,
        data: nodeData,
        ...(savedWidth !== undefined ? { width: savedWidth } : {}),
        ...(savedHeight !== undefined ? { height: savedHeight } : {}),
        ...(n.dependsOn ? { dependsOn: n.dependsOn } : {}),
      };
    });
    if (verificationIssues.length > 0) {
      useToastStore
        .getState()
        .addToast(
          `Repaired verification config on load: ${verificationIssues.join('; ')}`,
          'warning'
        );
    }
    const xyEdges = migratedGraph.edges.map(e => {
      // Backfill dataType from source port when missing, so legacy edges
      // without recorded payload type remain inferable (FR-043).
      const backfilledDataType =
        e.dataType ??
        deriveEdgeDataType(migratedGraph.nodes as unknown as GraphNode[], e.source, e.sourceHandle);
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? undefined,
        targetHandle: e.targetHandle ?? undefined,
        type: e.type || 'conditional',
        animated: e.animated,
        hidden: e.hidden ?? false,
        label: e.label,
        data: {
          condition: e.condition ?? 'success',
          animated: e.animated ?? false,
          loop: e.loop === true,
          ...(backfilledDataType ? { dataType: backfilledDataType } : {}),
        },
      };
    });
    set({
      nodes: xyNodes,
      edges: xyEdges,
      viewport: migratedGraph.viewport || { x: 0, y: 0, zoom: 1 },
      graphMeta: {
        id: migratedGraph.id,
        name: migratedGraph.name,
        description: migratedGraph.description,
        version: migratedGraph.version,
        metadata: migratedGraph.metadata,
        createdAt: migratedGraph.createdAt,
        updatedAt: migratedGraph.updatedAt,
        versionHistory: migratedGraph.versionHistory ?? [],
      },
      history: [{ nodes: xyNodes, edges: xyEdges }],
      historyIndex: 0,
      selectedNodeId: null,
      selectedEdgeId: null,
    });
    // FR-052: dropping disabled types is a post-load editor action with exactly
    // one undoable history entry; the on-disk graph is untouched until save.
    get().dropDisabledNodes();
  },

  saveGraph: (): GraphDefinition => {
    const { nodes, edges, viewport, graphMeta } = get();
    return {
      id: graphMeta.id,
      name: graphMeta.name,
      description: graphMeta.description,
      version: graphMeta.version,
      metadata: graphMeta.metadata,
      versionHistory: graphMeta.versionHistory,
      nodes: nodes.map(n => {
        const data = (n.data ?? {}) as Record<string, unknown>;
        const dataLabel = data.label;
        const dataDependsOn = data.dependsOn;
        const dataSubgraphId = data.subgraphId;
        const dataDisabled = data.disabled;
        const dataFanoutGroup = data.fanoutGroup;
        const dataDynamicPorts = data.dynamicPorts;
        const config = { ...data };
        delete config.label;
        delete config.dependsOn;
        delete config.status;
        delete config.disabled;
        delete config.subgraphId;
        delete config.fanoutGroup;
        delete config.dynamicPorts;
        delete config.fanoutElementCount;
        delete config.fanoutScope;
        // Editor-only presentation fields must not be persisted in node config.
        delete config.icon;
        delete config.color;
        const nodeDependsOn = Array.isArray(dataDependsOn) ? (dataDependsOn as string[]) : [];
        // Dynamic ports are instance-level; for Verification they are derived
        // from the current option list so removed options never keep a handle.
        const dynamicPorts =
          deriveDynamicPorts(n.type as NodeType, config) ??
          (dataDynamicPorts as GraphDefinition['nodes'][number]['dynamicPorts']);
        return {
          id: n.id,
          type: n.type as NodeType,
          position: n.position,
          config,
          label: typeof dataLabel === 'string' ? dataLabel : undefined,
          ...(nodeDependsOn.length > 0 ? { dependsOn: nodeDependsOn } : {}),
          ...(typeof dataSubgraphId === 'string' ? { subgraphId: dataSubgraphId } : {}),
          ...(dataDisabled === true ? { disabled: true } : {}),
          ...(typeof dataFanoutGroup === 'string' ? { fanoutGroup: dataFanoutGroup } : {}),
          ...(dynamicPorts ? { dynamicPorts } : {}),
        };
      }),
      edges: edges.map(e => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? undefined,
        targetHandle: e.targetHandle ?? undefined,
        type:
          (e.type as 'default' | 'smoothstep' | 'step' | 'straight' | 'conditional') ??
          'conditional',
        condition: (() => {
          const sourceCondition = typeChecker.extractConditionFromHandle(e.sourceHandle ?? '');
          if (sourceCondition) return sourceCondition;
          return (
            ((e.data as { condition?: string } | undefined)?.condition as
              'success' | 'failure' | 'retry' | 'always') ?? 'success'
          );
        })(),
        animated: e.animated,
        hidden: e.hidden === true,
        loop: (e.data as { loop?: unknown } | undefined)?.loop === true,
        label: typeof e.label === 'string' ? e.label : undefined,
        ...(() => {
          const stored = (e.data as { dataType?: unknown } | undefined)?.dataType;
          const backfilled =
            typeof stored === 'string'
              ? stored
              : deriveEdgeDataType(get().nodes as unknown as GraphNode[], e.source, e.sourceHandle);
          return typeof backfilled === 'string' ? { dataType: backfilled } : {};
        })(),
      })),
      viewport,
      createdAt: graphMeta.createdAt,
      updatedAt: Date.now(),
    };
  },

  validateGraph: (): ValidationResult => {
    const graph = get().saveGraph();
    const validator = new GraphValidator();
    return validator.validateGraph(graph);
  },

  addVersionHistory: (changes: string) => {
    const { graphMeta } = get();
    const newEntry: VersionHistoryEntry = {
      version: graphMeta.version + 1,
      timestamp: Date.now(),
      changes,
    };
    set({
      graphMeta: {
        ...graphMeta,
        version: graphMeta.version + 1,
        updatedAt: Date.now(),
        versionHistory: [...graphMeta.versionHistory, newEntry],
      },
    });
  },

  pushHistory: () => {
    const { nodes, edges, history, historyIndex } = get();
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push({ nodes: [...nodes], edges: [...edges] });
    if (newHistory.length > 50) newHistory.shift();
    set({ history: newHistory, historyIndex: newHistory.length - 1 });
  },

  undo: () => {
    const { history, historyIndex } = get();
    if (historyIndex > 0) {
      const prev = history[historyIndex - 1];
      set({ nodes: prev.nodes, edges: prev.edges, historyIndex: historyIndex - 1 });
      get().normalizeSelection();
      clearStalePendingLoopConnection();
    }
  },

  redo: () => {
    const { history, historyIndex } = get();
    if (historyIndex < history.length - 1) {
      const next = history[historyIndex + 1];
      set({ nodes: next.nodes, edges: next.edges, historyIndex: historyIndex + 1 });
      get().normalizeSelection();
      clearStalePendingLoopConnection();
    }
  },

  get canUndo() {
    return get().historyIndex > 0;
  },

  get canRedo() {
    const { history, historyIndex } = get();
    return historyIndex < history.length - 1;
  },
}));
