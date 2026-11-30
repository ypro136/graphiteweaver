import type {
  ArrayFanoutConfig,
  ErrorPayload,
  ExecutionContext,
  GraphDefinition,
  GraphEdge,
  GraphNode,
  GroupScopeSnapshot,
  PortDefinition,
} from '@graphiteweaver/shared';
import { NODE_PORTS, mergeNodePorts } from '@graphiteweaver/shared';
import { TypeChecker } from '../validation/TypeChecker.js';
import { Phase1Simulator } from '../simulation/Phase1Simulator.js';
import { createErrorPayload } from '../simulation/ConditionOutputs.js';

/**
 * FR-058/FR-059/FR-063: per-element expansion of a tagged fan-out group.
 *
 * The fan-out's single `item` edge is the entry binding. Its target node is the
 * group entry and its target input receives each array element. Membership is
 * the tag (FR-075): every node carrying the group name is copied per element,
 * including tagged constants such as `text-input`.
 */

export interface FanoutGroupResolution {
  valid: boolean;
  errors: string[];
  warnings: string[];
  fanoutNode?: GraphNode;
  itemEdge?: GraphEdge;
  entryNodeId?: string;
  entryInputId?: string;
  groupName?: string;
  groupNodeIds?: string[];
  itemType?: string;
}

export interface FanoutElementOutcome {
  index: number;
  status: 'completed' | 'failed';
  outputValues: Record<string, unknown>;
  error?: ErrorPayload;
  /** Terminal tagged nodes whose outputs formed the per-element result (FR-092). */
  terminals?: string[];
  /** Present when the copy had no terminal tagged node. */
  warning?: string;
}

export interface FanoutSummary {
  results: unknown[];
  errors: ErrorPayload[];
  succeeded: number;
  failed: number;
  total: number;
}

export interface FanoutAggregate {
  success: unknown[];
  failure: ErrorPayload[];
  always: FanoutSummary;
  elements: FanoutElementOutcome[];
  /** Non-fatal group warnings (for example a disconnected tagged node). */
  warnings?: string[];
  /** FR-092/T156/T184: scope metadata surfaced to the editor after a run. */
  snapshot?: FanoutSnapshotMetadata;
}

export interface FanoutSnapshotMetadata {
  /** Flattened outer variable keys captured at expansion. */
  variables: string[];
  /** Namespaced outer node ids captured into `scope.<nodeId>.<portId>`. */
  scope: string[];
  /** Tagged constant/source node ids copied per element. */
  constants: string[];
}

export interface FanoutElementRunArgs {
  index: number;
  item: unknown;
  bindings: Record<string, unknown>;
  /** A copy of the tagged group, with ids scoped to the element. */
  group: GraphDefinition;
  /** Frozen outer scope captured at expansion; cloned per element (FR-074). */
  scope: GroupScopeSnapshot;
}

export type FanoutElementRunner = (
  args: FanoutElementRunArgs
) => Promise<FanoutElementOutcome> | FanoutElementOutcome;

export interface FanoutExpandOptions {
  maxConcurrency?: number;
  stopOnFirstError?: boolean;
  /**
   * Outcomes restored from per-element checkpoints. Seeded elements are not
   * re-run and remain part of the aggregate result (resume support).
   */
  completedElements?: FanoutElementOutcome[];
  /** Called once for every newly executed element so the caller can checkpoint it. */
  onElementComplete?: (outcome: FanoutElementOutcome) => void;
  /** Outer execution variables/outputs captured before expansion (FR-074). */
  scopeVariables?: Record<string, unknown>;
  /** Outer per-node outputs, namespaced as `scope.<nodeId>.<portId>` (FR-074). */
  scopeNodeOutputs?: Map<string, Record<string, unknown>> | Record<string, Record<string, unknown>>;
  /** Graph global config captured into the snapshot (FR-074). */
  globalConfig?: Record<string, unknown>;
  /** Optional snapshot size bound; exceeding it reports rather than copying (FR-074). */
  scopeSizeLimit?: number;
  /** Base seed for per-element simulation randomness. Each element gets baseSeed + index. */
  baseSeed?: number;
}

export interface FanoutConnectionLike {
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

function nodeData(node: GraphNode): Record<string, unknown> {
  const data = (node as unknown as { data?: unknown }).data;
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
}

/**
 * A live React Flow node carries the tag in `data.fanoutGroup`, while a saved
 * graph node carries it in `fanoutGroup`. Accept both so connect-time
 * validation matches load/execution behavior (FR-059).
 */
function fanoutGroupOf(node: GraphNode): string | undefined {
  if (typeof node.fanoutGroup === 'string' && node.fanoutGroup.length > 0) {
    return node.fanoutGroup;
  }
  const fromData = nodeData(node).fanoutGroup;
  return typeof fromData === 'string' && fromData.length > 0 ? fromData : undefined;
}

/** FR-077: the controller's configured group name, if any. */
function controllerGroupName(node: GraphNode): string | undefined {
  const config = (node.config ?? nodeData(node)) as Record<string, unknown>;
  const fromConfig = config.groupName;
  if (typeof fromConfig === 'string' && fromConfig.trim().length > 0) return fromConfig.trim();
  const fromData = nodeData(node).groupName;
  return typeof fromData === 'string' && fromData.trim().length > 0 ? fromData.trim() : undefined;
}

/**
 * FR-077/T178: a controller's effective group name is its configured name or,
 * when empty, the tag of its `item` edge target. Duplicate detection must use
 * the effective name so derived names cannot merge two member sets.
 */
function controllerEffectiveName(
  graph: { nodes: GraphNode[]; edges: GraphEdge[] },
  node: GraphNode
): string | undefined {
  const configured = controllerGroupName(node);
  if (configured) return configured;
  const itemEdge = graph.edges.find(
    edge => edge.source === node.id && edge.sourceHandle === 'item'
  );
  if (!itemEdge) return undefined;
  const target = graph.nodes.find(candidate => candidate.id === itemEdge.target);
  return target ? fanoutGroupOf(target) : undefined;
}

/** FR-074/T180: recursively freeze a value so snapshot reads cannot write. */
export function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/** Default upper bound for the captured outer scope (FR-074/T153/T180). */
export const DEFAULT_SCOPE_SIZE_LIMIT = 10_000_000;

/** Deep copy used for the frozen outer-scope snapshot (FR-074). */
export function deepCloneScope<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Fall through to the JSON clone for non-cloneable values.
    }
  }
  return JSON.parse(JSON.stringify(value ?? null)) as T;
}

function getPorts(node: GraphNode): { inputs: PortDefinition[]; outputs: PortDefinition[] } {
  const base = NODE_PORTS[node.type] ?? { inputs: [], outputs: [] };
  const data = nodeData(node);
  const dynamic = node.dynamicPorts ?? data.dynamicPorts;
  const merged = mergeNodePorts(
    base,
    dynamic as { inputs?: PortDefinition[]; outputs?: PortDefinition[] } | undefined
  );
  if (node.type !== 'array-fanout') return merged;
  const config = (node.config ?? data) as Record<string, unknown>;
  const itemType = typeof config.itemType === 'string' ? config.itemType : 'any';
  return {
    inputs: merged.inputs,
    outputs: merged.outputs.map(port => (port.id === 'item' ? { ...port, type: itemType } : port)),
  };
}

export class FanoutExpander {
  private typeChecker = new TypeChecker();

  /**
   * Resolve and validate the tagged group for an `array-fanout` node
   * (FR-058, FR-059, FR-064).
   */
  resolveGroup(graph: GraphDefinition, fanoutNodeId: string): FanoutGroupResolution {
    const errors: string[] = [];
    const warnings: string[] = [];
    const fanoutNode = graph.nodes.find(node => node.id === fanoutNodeId);
    if (!fanoutNode) {
      return { valid: false, errors: [`Fan-out node '${fanoutNodeId}' not found`], warnings };
    }
    if (fanoutNode.type !== 'array-fanout') {
      return {
        valid: false,
        errors: [`Node '${fanoutNodeId}' is not an array-fanout node`],
        warnings,
        fanoutNode,
      };
    }

    const itemEdges = graph.edges.filter(
      edge => edge.source === fanoutNodeId && edge.sourceHandle === 'item'
    );
    if (itemEdges.length === 0) {
      errors.push('The fan-out `item` output has no edge');
    }
    if (itemEdges.length > 1) {
      errors.push('The fan-out `item` output must have exactly one edge');
    }
    if (errors.length > 0) return { valid: false, errors, warnings, fanoutNode };

    const itemEdge = itemEdges[0];
    const entryNode = graph.nodes.find(node => node.id === itemEdge.target);
    if (!entryNode) {
      return {
        valid: false,
        errors: [`The \`item\` edge targets missing node '${itemEdge.target}'`],
        warnings,
        fanoutNode,
        itemEdge,
      };
    }

    // FR-077: an explicit controller name wins; otherwise derive the name from
    // the tagged entry. A tag is required because the item edge auto-tags its
    // target (FR-079).
    const configuredName = controllerGroupName(fanoutNode);
    const entryTag = fanoutGroupOf(entryNode);
    const groupName = configuredName ?? entryTag;
    if (!groupName) {
      return {
        valid: false,
        errors: [`The \`item\` edge target '${entryNode.id}' is not tagged with a fanoutGroup`],
        warnings,
        fanoutNode,
        itemEdge,
      };
    }
    if (entryTag !== groupName) {
      warnings.push(
        `The \`item\` edge target '${entryNode.id}' is tagged '${entryTag ?? '(none)'}' but the fan-out group is '${groupName}'`
      );
    }

    // FR-077/T178: group names must be unique per graph, including names
    // derived from an item-edge target.
    const duplicateControllers = graph.nodes.filter(
      node =>
        node.type === 'array-fanout' &&
        node.id !== fanoutNodeId &&
        controllerEffectiveName(graph, node) === groupName
    );
    if (duplicateControllers.length > 0) {
      errors.push(
        `Fan-out group name '${groupName}' is already used by ${duplicateControllers
          .map(node => node.id)
          .join(', ')}`
      );
    }

    const config = (fanoutNode.config ??
      nodeData(fanoutNode)) as unknown as Partial<ArrayFanoutConfig>;
    const itemType = config.itemType ?? 'any';
    const entryPorts = getPorts(entryNode).inputs;
    const entryInput = itemEdge.targetHandle
      ? entryPorts.find(port => port.id === itemEdge.targetHandle)
      : entryPorts[0];
    if (!entryInput) {
      return {
        valid: false,
        errors: [
          `The \`item\` edge target input '${itemEdge.targetHandle ?? '(default)'}' does not exist on '${entryNode.id}'`,
        ],
        warnings,
        fanoutNode,
        itemEdge,
        groupName,
      };
    }
    if (!this.typeChecker.areTypesExactMatch(itemType, entryInput.type)) {
      return {
        valid: false,
        errors: [
          `The \`item\` edge target input is '${entryInput.type}', which does not exactly match itemType '${itemType}'`,
        ],
        warnings,
        fanoutNode,
        itemEdge,
        entryNodeId: entryNode.id,
        entryInputId: entryInput.id,
        groupName,
        itemType,
      };
    }

    // FR-075: membership is the tag, not reachability. Tagged constants are
    // valid members; the controller is never a member.
    const groupNodes = graph.nodes.filter(
      node => fanoutGroupOf(node) === groupName && node.id !== fanoutNodeId
    );
    const groupNodeIds = new Set(groupNodes.map(node => node.id));
    if (!groupNodeIds.has(entryNode.id)) {
      errors.push(
        `The \`item\` edge target '${entryNode.id}' is not tagged into group '${groupName}'`
      );
    }

    // FR-064: a tagged node may not connect outside its group.
    for (const edge of graph.edges) {
      if (!groupNodeIds.has(edge.source)) continue;
      if (!groupNodeIds.has(edge.target)) {
        errors.push(
          `Connection '${edge.id}' leaves fan-out group '${groupName}' (${edge.source} -> ${edge.target})`
        );
      }
    }

    // FR-076: a disconnected tagged node is copied per element and produces a
    // warning rather than rejecting the group.
    const reachable = new Set<string>();
    const queue = [entryNode.id];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (reachable.has(current)) continue;
      reachable.add(current);
      for (const edge of graph.edges) {
        if (edge.source !== current) continue;
        if (!groupNodeIds.has(edge.target)) continue;
        if (!reachable.has(edge.target)) queue.push(edge.target);
      }
    }
    for (const nodeId of groupNodeIds) {
      if (!reachable.has(nodeId)) {
        warnings.push(
          `Tagged node '${nodeId}' is disconnected from the item target '${entryNode.id}' and will still execute per element`
        );
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      fanoutNode,
      itemEdge,
      entryNodeId: entryNode.id,
      entryInputId: entryInput.id,
      groupName,
      groupNodeIds: [...groupNodeIds],
      itemType,
    };
  }

  /**
   * FR-058/FR-064: connect-time rule checks. Returns a reason when the
   * connection would leave a tagged group, create a second `item` edge, or bind
   * `item` to a non-exact-match input.
   */
  validateConnection(
    graph: { nodes: GraphNode[]; edges: GraphEdge[] },
    connection: FanoutConnectionLike,
    ignoreEdgeId?: string
  ): { valid: boolean; reason?: string } {
    const sourceNode = graph.nodes.find(node => node.id === connection.source);
    const targetNode = graph.nodes.find(node => node.id === connection.target);
    if (!sourceNode || !targetNode)
      return { valid: false, reason: 'Source or target node not found' };

    const sourceGroup = fanoutGroupOf(sourceNode);
    const targetGroup = fanoutGroupOf(targetNode);

    if (sourceNode.type === 'array-fanout' && connection.sourceHandle === 'item') {
      if (!targetGroup) {
        return {
          valid: false,
          reason: `The \`item\` output must connect to a node tagged into a fan-out group`,
        };
      }
      const existingItemEdges = graph.edges.filter(
        edge =>
          edge.id !== ignoreEdgeId && edge.source === sourceNode.id && edge.sourceHandle === 'item'
      );
      if (existingItemEdges.length > 0) {
        return {
          valid: false,
          reason: 'The fan-out `item` output already has an edge; only one is allowed',
        };
      }
      const config = (sourceNode.config ??
        nodeData(sourceNode)) as unknown as Partial<ArrayFanoutConfig>;
      const itemType = config.itemType ?? 'any';
      const targetPorts = getPorts(targetNode).inputs;
      const targetPort = connection.targetHandle
        ? targetPorts.find(port => port.id === connection.targetHandle)
        : targetPorts[0];
      if (!targetPort) {
        return {
          valid: false,
          reason: `Target input '${connection.targetHandle ?? '(default)'}' does not exist`,
        };
      }
      if (!this.typeChecker.areTypesExactMatch(itemType, targetPort.type)) {
        return {
          valid: false,
          reason: `The \`item\` output is '${itemType}' but the target input is '${targetPort.type}'; the types must match exactly`,
        };
      }
      // The item edge is the sanctioned entry into the tagged group, so it is
      // exempt from the "no connections from outside" boundary check below.
      return { valid: true };
    }

    if (sourceGroup && targetGroup !== sourceGroup) {
      return {
        valid: false,
        reason: `Connections may not leave fan-out group '${sourceGroup}'`,
      };
    }
    // FR-064/data-model: the controller's non-item outputs (`index` and
    // condition ports) may connect into its own tagged group; only `item` is
    // restricted. Cross-group and controller-membership attempts still fail.
    if (sourceNode.type === 'array-fanout' && connection.sourceHandle !== 'item') {
      const controllerName = controllerEffectiveName(graph, sourceNode);
      if (targetGroup) {
        if (!controllerName || targetGroup !== controllerName) {
          return {
            valid: false,
            reason: `Connections from the fan-out controller may not enter group '${targetGroup}'`,
          };
        }
        return { valid: true };
      }
      return { valid: true };
    }
    if (targetGroup && sourceGroup !== targetGroup) {
      return {
        valid: false,
        reason: `Connections may not enter fan-out group '${targetGroup}' from outside`,
      };
    }
    return { valid: true };
  }

  /**
   * Instantiate one copy of the tagged group per array element, honouring the
   * maximum concurrency, and aggregate the outcomes (FR-058, FR-061, FR-062,
   * FR-063).
   */
  async expand(
    graph: GraphDefinition,
    fanoutNodeId: string,
    items: unknown[],
    runner?: FanoutElementRunner,
    options: FanoutExpandOptions = {}
  ): Promise<FanoutAggregate> {
    const resolution = this.resolveGroup(graph, fanoutNodeId);
    if (!resolution.valid) {
      throw new Error(`Invalid fan-out group: ${resolution.errors.join('; ')}`);
    }

    const fanoutNode = resolution.fanoutNode!;
    const config = (fanoutNode.config ??
      nodeData(fanoutNode)) as unknown as Partial<ArrayFanoutConfig>;
    const maxConcurrency = Math.max(1, options.maxConcurrency ?? config.maxConcurrency ?? 4);
    const stopOnFirstError = options.stopOnFirstError ?? config.stopOnFirstError ?? false;
    const runElement = runner ?? createDefaultFanoutRunner();

    // FR-074: capture one frozen snapshot of the outer scope at expansion. Each
    // element receives its own deep copy, so local writes cannot leak and the
    // snapshot is read-only inside every copy (T153/T180).
    const nodeOutputs = options.scopeNodeOutputs;
    const scopeRecord =
      nodeOutputs instanceof Map ? Object.fromEntries(nodeOutputs) : (nodeOutputs ?? {});
    const sizeLimit = options.scopeSizeLimit ?? DEFAULT_SCOPE_SIZE_LIMIT;
    const snapshot: GroupScopeSnapshot = {
      capturedAt: Date.now(),
      variables: deepCloneScope(options.scopeVariables ?? {}),
      scope: deepCloneScope(scopeRecord),
      globalConfig: deepCloneScope(options.globalConfig ?? {}),
      frozen: true,
      sizeLimit,
    };
    const size = JSON.stringify({
      variables: snapshot.variables,
      scope: snapshot.scope,
      globalConfig: snapshot.globalConfig,
    }).length;
    if (size > sizeLimit) {
      throw new Error(
        `Group scope snapshot is ${size} bytes, exceeding the ${sizeLimit}-byte limit`
      );
    }
    deepFreeze(snapshot);

    const groupNodeIds = new Set(resolution.groupNodeIds ?? []);
    const groupNodes = graph.nodes.filter(node => groupNodeIds.has(node.id));
    const groupEdges = graph.edges.filter(
      edge => groupNodeIds.has(edge.source) && groupNodeIds.has(edge.target)
    );

    const outcomes: FanoutElementOutcome[] = new Array(items.length);
    // FR-059/Constitution VIII: elements restored from checkpoints are not
    // re-executed, but still count toward the aggregate.
    const seeded = new Set<number>();
    for (const restored of options.completedElements ?? []) {
      if (restored.index < 0 || restored.index >= items.length) continue;
      outcomes[restored.index] = restored;
      seeded.add(restored.index);
    }

    let stopped = false;
    const baseSeed = options.baseSeed;

    const createSeededRunner = (elementIndex: number): FanoutElementRunner => {
      const seed = baseSeed !== undefined ? baseSeed + elementIndex : undefined;
      const simulator = new Phase1Simulator();
      // Create a fresh context with the seed for this element
      const elementContext: ExecutionContext = {
        runId: `fanout-element-${elementIndex}`,
        graphId: graph.id,
        projectRoot: '',
        variables: {},
        fileOps: [],
        skills: [],
        subagents: [],
      };
      // Store the seed in context for simulators to use
      if (seed !== undefined) {
        (elementContext as any)['__fanout_seed'] = seed;
      }
      return ({ index, bindings, group, scope }) => {
        const variables: Record<string, unknown> = { ...bindings, scope: scope.scope };
        const outputsByNode = new Map<string, Record<string, unknown>>();
        const outgoing = new Set(group.edges.map(edge => edge.source));

        for (const node of topologicalOrder(group.nodes, group.edges)) {
          const inputs: Record<string, unknown> = { ...(node.inputValues ?? {}), ...variables };
          for (const edge of group.edges) {
            if (edge.target !== node.id || !edge.sourceHandle) continue;
            const sourceOutputs = outputsByNode.get(edge.source);
            const value = sourceOutputs?.[edge.sourceHandle];
            if (value === undefined) continue;
            inputs[edge.targetHandle ?? edge.sourceHandle] = value;
          }
          const result = simulator.simulateNode(node.type, inputs, node.config, elementContext);
          if (result.status === 'failed') {
            return {
              index,
              status: 'failed',
              outputValues: {},
              error: createErrorPayload(
                node.id,
                result.errorMessage ?? `Node '${node.id}' failed`,
                result.errorDetails
              ),
            };
          }
          outputsByNode.set(node.id, result.outputValues);
          Object.assign(variables, result.outputValues);
        }

        const terminals = group.nodes
          .filter(node => !outgoing.has(node.id))
          .map(node => node.id.replace(/__fanout_\d+$/, ''));
        if (terminals.length === 0) {
          return {
            index,
            status: 'completed',
            outputValues: {},
            terminals,
            warning: 'Fan-out copy has no terminal tagged node; the element result is empty',
          };
        }
        if (terminals.length === 1) {
          return {
            index,
            status: 'completed',
            outputValues: outputsByNode.get(`${terminals[0]}__fanout_${index}`) ?? {},
            terminals,
          };
        }
        const keyed: Record<string, unknown> = {};
        for (const terminalId of terminals) {
          keyed[terminalId] = outputsByNode.get(`${terminalId}__fanout_${index}`) ?? {};
        }
        return {
          index,
          status: 'completed',
          outputValues: keyed,
          terminals,
        };
      };
    };

    const runOne = async (index: number): Promise<void> => {
      if (stopped) return;
      const item = items[index];
      const group = this.createElementGraph(graph, groupNodes, groupEdges, index, resolution, item);
      const elementScope = deepCloneScope(snapshot);
      elementScope.frozen = true;
      deepFreeze(elementScope);
      try {
        const elementRunner = baseSeed !== undefined ? createSeededRunner(index) : runElement;
        const outcome = await elementRunner({
          index,
          item,
          bindings: {
            ...elementScope.variables,
            [resolution.entryInputId ?? 'item']: item,
            item,
            index,
            scope: elementScope.scope,
          },
          group,
          scope: elementScope,
        });
        outcomes[index] = outcome;
        options.onElementComplete?.(outcome);
        if (outcome.status === 'failed' && stopOnFirstError) stopped = true;
      } catch (error) {
        const outcome: FanoutElementOutcome = {
          index,
          status: 'failed',
          outputValues: {},
          error: createErrorPayload(
            resolution.entryNodeId ?? fanoutNodeId,
            error instanceof Error ? error.message : String(error)
          ),
        };
        outcomes[index] = outcome;
        options.onElementComplete?.(outcome);
        if (stopOnFirstError) stopped = true;
      }
    };

    // Keep exactly maxConcurrency tasks in flight; surplus elements queue.
    const queue = items.map((_, index) => index).filter(index => !seeded.has(index));
    const executing = new Set<Promise<void>>();
    while (queue.length > 0 || executing.size > 0) {
      while (!stopped && queue.length > 0 && executing.size < maxConcurrency) {
        const index = queue.shift()!;
        const promise = runOne(index).finally(() => executing.delete(promise));
        executing.add(promise);
      }
      if (executing.size === 0) break;
      await Promise.race(executing);
    }

    const executed = outcomes.filter(
      (outcome): outcome is FanoutElementOutcome => outcome !== undefined
    );
    const results = executed
      .filter(outcome => outcome.status === 'completed')
      .map(outcome => outcome.outputValues);
    const failures = executed
      .filter(outcome => outcome.status === 'failed')
      .map(
        outcome =>
          outcome.error ??
          createErrorPayload(resolution.entryNodeId ?? fanoutNodeId, 'Element execution failed')
      );

    return {
      success: results,
      failure: failures,
      always: {
        results,
        errors: failures,
        succeeded: results.length,
        failed: failures.length,
        total: items.length,
      },
      elements: executed,
      warnings: resolution.warnings,
      // T156/T184: metadata for the editor's fan-out scope panel.
      snapshot: {
        variables: Object.keys(snapshot.variables).sort(),
        scope: Object.keys(snapshot.scope).sort(),
        constants: groupNodes
          .filter(node => getPorts(node).inputs.length === 0)
          .map(node => node.id)
          .sort(),
      },
    };
  }

  private createElementGraph(
    graph: GraphDefinition,
    groupNodes: GraphNode[],
    groupEdges: GraphEdge[],
    index: number,
    resolution: FanoutGroupResolution,
    item: unknown
  ): GraphDefinition {
    const scope = (id: string): string => `${id}__fanout_${index}`;
    const nodes = groupNodes.map(node => {
      const inputValues = { ...(node.inputValues ?? {}) };
      if (node.id === resolution.entryNodeId && resolution.entryInputId) {
        inputValues[resolution.entryInputId] = item;
      }
      inputValues.index = index;
      return {
        ...node,
        id: scope(node.id),
        inputValues,
        fanoutGroup: undefined,
      };
    });
    const edges = groupEdges.map(edge => ({
      ...edge,
      id: scope(edge.id),
      source: scope(edge.source),
      target: scope(edge.target),
    }));
    return {
      ...graph,
      id: `${graph.id}__fanout_${index}`,
      nodes,
      edges,
      metadata: graph.metadata ? { ...graph.metadata, entryPoints: [] } : undefined,
    };
  }
}

/**
 * Deterministic Phase 1 element runner: simulates the tagged subgraph in
 * topological order and returns the per-element terminal result (FR-092).
 */
export function createDefaultFanoutRunner(): FanoutElementRunner {
  const simulator = new Phase1Simulator();
  return ({ index, bindings, group, scope }) => {
    // Local variables start from the frozen flattened outer scope plus the
    // element bindings. Writes here never reach the outer run or other copies.
    const variables: Record<string, unknown> = { ...bindings, scope: scope.scope };
    const outputsByNode = new Map<string, Record<string, unknown>>();
    const outgoing = new Set(group.edges.map(edge => edge.source));

    for (const node of topologicalOrder(group.nodes, group.edges)) {
      const inputs: Record<string, unknown> = { ...(node.inputValues ?? {}), ...variables };
      // Port-to-port mapping inside the copy (mirrors GraphExecutor inputs).
      for (const edge of group.edges) {
        if (edge.target !== node.id || !edge.sourceHandle) continue;
        const sourceOutputs = outputsByNode.get(edge.source);
        const value = sourceOutputs?.[edge.sourceHandle];
        if (value === undefined) continue;
        inputs[edge.targetHandle ?? edge.sourceHandle] = value;
      }
      const result = simulator.simulateNode(node.type, inputs, node.config);
      if (result.status === 'failed') {
        return {
          index,
          status: 'failed',
          outputValues: {},
          error: createErrorPayload(
            node.id,
            result.errorMessage ?? `Node '${node.id}' failed`,
            result.errorDetails
          ),
        };
      }
      outputsByNode.set(node.id, result.outputValues);
      Object.assign(variables, result.outputValues);
    }

    // FR-092: the per-element result is the terminal tagged-node output. One
    // terminal is unwrapped, several are keyed by node id, and none yields an
    // empty result plus a warning.
    const terminals = group.nodes
      .filter(node => !outgoing.has(node.id))
      .map(node => node.id.replace(/__fanout_\d+$/, ''));
    if (terminals.length === 0) {
      return {
        index,
        status: 'completed',
        outputValues: {},
        terminals,
        warning: 'Fan-out copy has no terminal tagged node; the element result is empty',
      };
    }
    if (terminals.length === 1) {
      return {
        index,
        status: 'completed',
        outputValues: outputsByNode.get(`${terminals[0]}__fanout_${index}`) ?? {},
        terminals,
      };
    }
    const keyed: Record<string, unknown> = {};
    for (const terminalId of terminals) {
      keyed[terminalId] = outputsByNode.get(`${terminalId}__fanout_${index}`) ?? {};
    }
    return {
      index,
      status: 'completed',
      outputValues: keyed,
      terminals,
    };
  };
}

function topologicalOrder(nodes: GraphNode[], edges: GraphEdge[]): GraphNode[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const incoming = new Map<string, number>(nodes.map(node => [node.id, 0]));
  const outgoing = new Map<string, string[]>(nodes.map(node => [node.id, []]));
  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
    outgoing.get(edge.source)!.push(edge.target);
  }
  const queue = nodes.filter(node => (incoming.get(node.id) ?? 0) === 0).map(node => node.id);
  const ordered: GraphNode[] = [];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const node = byId.get(id);
    if (node) ordered.push(node);
    for (const next of outgoing.get(id) ?? []) {
      incoming.set(next, (incoming.get(next) ?? 0) - 1);
      if ((incoming.get(next) ?? 0) <= 0) queue.push(next);
    }
  }
  // Append any nodes left in a cycle so they still execute deterministically.
  for (const node of nodes) {
    if (!seen.has(node.id)) ordered.push(node);
  }
  return ordered;
}
