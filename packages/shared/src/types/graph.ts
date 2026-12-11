import type { ID, NodePosition, NodeStatus, EdgeCondition } from './execution-base.js';
import type { NodeConfig, DynamicPortSet } from './nodes.js';
import type { RetryPolicy, BudgetConfig } from './config.js';

/** Configuration for loop breaker on a loop edge (per data-model.md). */
export interface LoopBreakerConfig {
  /** Hard limit on loop iterations. */
  maxIterations: number;
  /** Minimum progress per iteration to avoid forced node injection (0..1). */
  progressThreshold: number;
  /** Node type to inject on soft limit: 'verification' | 'call_coder'. */
  forcedNodeType: 'verification' | 'call_coder';
  /** Iterations before forced node injection (default: maxIterations - 5). */
  softLimit?: number;
  /** How to measure progress. */
  progressMetric?: 'outputChange' | 'tokenUsage' | 'stepCount';
}

export type { NodeStatus, EdgeCondition } from './execution-base.js';
export type { NodeConfig } from './nodes.js';
export type { RetryPolicy, BudgetConfig } from './config.js';

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export interface GraphMetadata {
  author?: string;
  tags?: string[];
  entryPoints: string[];
  globalConfig?: Record<string, unknown>;
  versionHistory?: VersionHistoryEntry[];
}

export interface VersionHistoryEntry {
  version: number;
  timestamp: number;
  author?: string;
  changes: string;
  graphSnapshot?: Record<string, unknown>;
}

export interface GraphDefinition {
  id: ID;
  name: string;
  description?: string;
  version: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  viewport?: Viewport;
  metadata?: GraphMetadata;
  versionHistory?: VersionHistoryEntry[];
  createdAt: number;
  updatedAt: number;
}

export type NodeType =
  | 'prompt-engineer'
  | 'planner'
  | 'reasoner'
  | 'coder'
  | 'verification'
  | 'file-getter'
  | 'user-interaction'
  | 'manipulate'
  | 'build-run'
  | 'task-planner'
  | 'subagent-spawner'
  | 'skill-loader'
  | 'memory-manager'
  | 'context-manager'
  | 'human-in-the-loop'
  | 'text-input'
  | 'text-append'
  | 'array-fanout'
  | 'semif'
  | 'string-to-number'
  | 'number-to-string'
  | 'string-to-object'
  | 'object-to-string'
  | 'object-to-array'
  | 'array-to-object';

export interface GraphNode {
  id: ID;
  type: NodeType;
  position: NodePosition;
  config: NodeConfig;
  inputValues?: Record<string, unknown>;
  outputValues?: Record<string, unknown>;
  status?: NodeStatus;
  error?: string;
  startedAt?: number;
  completedAt?: number;
  subgraphId?: ID;
  dependsOn?: ID[];
  label?: string;
  disabled?: boolean;
  /** FR-059: names the array-fanout group this node belongs to. */
  fanoutGroup?: string;
  /** FR-066: instance-level supplementary ports (Verification option outputs). */
  dynamicPorts?: DynamicPortSet;
}

export interface GraphEdge {
  id: ID;
  source: ID;
  target: ID;
  sourceHandle?: string;
  targetHandle?: string;
  condition?: EdgeCondition;
  label?: string;
  type?: 'default' | 'smoothstep' | 'step' | 'straight' | 'conditional';
  animated?: boolean;
  hidden?: boolean;
  dataType?: string;
  /**
   * FR-082/FR-085: explicit forward/loop kind. Forward edges participate in
   * static scheduling and success/always cycle detection; loop edges remain
   * routable at run time but are excluded from those checks and bounded by the
   * loop breakers. Defaults to false (forward).
   */
  loop?: boolean;

  /**
   * Controls what execution context flows through this edge.
   * - 'full': passes all context variables (default for backward compat)
   * - 'lastMessage': passes only the last execution log message
   * - 'none': passes no context, only explicit handle values
   * - 'custom': passes only keys listed in contextKeys
   */
  contextMode?: 'full' | 'lastMessage' | 'none' | 'custom';

  /** Keys to include when contextMode is 'custom' */
  contextKeys?: string[];

  /** Whether to include the last execution log message (for contextMode: 'full') */
  includeLastMessage?: boolean;

  /**
   * Loop breaker configuration for loop edges (loop: true).
   * When present, the loop execution is bounded by these limits.
   */
  loopBreaker?: LoopBreakerConfig;
}

export interface GraphGlobalConfig {
  maxParallelNodes?: number;
  defaultRetryPolicy?: RetryPolicy;
  budgets?: Partial<BudgetConfig>;
}

// Re-export execution types for executor
export type {
  ExecutionContext,
  SimulationResult,
  ValidationResult,
  ExecutionPlan,
  CheckpointInfo,
  PortDefinition,
  FileOperation,
  Symbol,
  SymbolFile,
  SymbolIndex,
  RepoMapFile,
  RepoMap,
  SkillFrontmatter,
  LoadedSkill,
  SubagentRun,
} from './execution.js';
