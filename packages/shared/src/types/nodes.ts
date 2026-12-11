import type { ID, PortDefinition } from './execution-base.js';
import type { NodeType, RetryPolicy } from './graph.js';

export type NodeCategory = 'agent' | 'tool' | 'control' | 'io';

// Re-export for convenience
export type { NodeType, RetryPolicy } from './graph.js';

export interface BaseNodeConfig {
  description?: string;
  retryPolicy?: RetryPolicy;
  timeoutMs?: number;
}

export interface PromptEngineerConfig extends BaseNodeConfig {
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  agentId?: string;
  requireClarification?: boolean;
  clarificationPrompt?: string;
}

export interface PlannerConfig extends BaseNodeConfig {
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  agentId?: string;
  planningDepth?: number;
  includeConstraints?: boolean;
}

export interface ReasonerConfig extends BaseNodeConfig {
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  agentId?: string;
  reasoningMode?: 'analytical' | 'creative' | 'critical';
  contextWindow?: number;
}

export interface CoderConfig extends BaseNodeConfig {
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  agentId?: string;
  language?: string;
  framework?: string;
  testCommand?: string;
  lintCommand?: string;
  enforceSingleUnit?: boolean;
  maxFileSize?: number;
}

/** One selectable answer. Its id is system-generated, immutable, and becomes an output handle. */
export interface VerificationOption {
  id: string;
  label: string;
}

/** One Verification node represents exactly one question (FR-065). */
export interface VerificationQuestion {
  id: string;
  prompt: string;
  options: VerificationOption[];
}

export interface VerificationConfig extends BaseNodeConfig {
  /** The single authored question. */
  question: VerificationQuestion;
  /** Optional correct option; enables the correct-answer ratio. */
  correctOptionId?: string;
  /** Required ratio of correct answers to succeed, 0..1. */
  threshold: number;
  /** Below this 0..100 confidence an `error` is emitted; 0 disables the check. */
  minConfidence: number;
}

/**
 * FR-086: the SemIf Decision routes a single question. It has no correct option
 * and no success threshold; its operational failures surface on `error`.
 */
export interface SemifConfig extends BaseNodeConfig {
  /** The single question used for routing. */
  question: VerificationQuestion;
  /** Below this 0..100 confidence an `error` is emitted; 0 disables the check. */
  minConfidence: number;
}

export interface FileGetterConfig extends BaseNodeConfig {
  operation: 'read_file' | 'read_function' | 'read_class' | 'glob' | 'grep' | 'list_dir';
  path?: string;
  pattern?: string;
  symbol?: string;
  includeTests?: boolean;
  maxResults?: number;
}

export interface UserInteractionConfig extends BaseNodeConfig {
  prompt: string;
  type: 'input' | 'confirm' | 'select' | 'multiselect';
  options?: string[];
  default?: string | string[];
  validate?: string;
  timeoutMs?: number;
}

export interface ManipulateConfig extends BaseNodeConfig {
  operation: 'write_file' | 'edit_file' | 'delete_file' | 'create_dir';
  path?: string;
  content?: string;
  edits?: Array<{ oldText: string; newText: string }>;
  backup?: boolean;
  requireApproval?: boolean;
}

export interface BuildRunConfig extends BaseNodeConfig {
  command: string;
  args?: string[];
  workingDir?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  requireApproval?: boolean;
  captureOutput?: boolean;
}

export interface TaskPlannerConfig extends BaseNodeConfig {
  planId?: string;
  operation: 'add' | 'update' | 'complete' | 'block' | 'list' | 'sync';
  tasks?: Array<{
    id: string;
    title: string;
    status: 'pending' | 'in_progress' | 'completed' | 'blocked';
    dependencies?: string[];
  }>;
  autoSync?: boolean;
}

export interface SubagentSpawnerConfig extends BaseNodeConfig {
  subgraphId: ID;
  task: string;
  inputMapping?: Record<string, string>;
  outputMapping?: Record<string, string>;
  isolatedContext?: boolean;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface SkillLoaderConfig extends BaseNodeConfig {
  skillName: string;
  loadFull?: boolean;
  autoInvoke?: boolean;
  triggers?: string[];
}

export interface MemoryManagerConfig extends BaseNodeConfig {
  operation: 'load' | 'save' | 'update' | 'summarize' | 'offload' | 'clear';
  content?: string;
  section?: string;
  threshold?: number;
  autoSaveIntervalMs?: number;
}

export type ContextAppendPosition = 'none' | 'start' | 'end';

export interface ContextManagerConfig extends BaseNodeConfig {
  operation:
    'build_repo_map' | 'compress_history' | 'isolate_subagent' | 'get_symbols' | 'get_dependencies';
  includeTests?: boolean;
  maxSymbols?: number;
  compressionRatio?: number;
  targetNodeId?: ID;
  /** FR-057: prepend or append context instead of only replacing it. */
  appendPosition?: ContextAppendPosition;
}

export interface HumanInTheLoopConfig extends BaseNodeConfig {
  requireApprovalFor: Array<'read' | 'write' | 'execute' | 'delete' | 'network' | 'expensive_api'>;
  operation?: string;
  details?: Record<string, unknown>;
  // Spec-compliant config (FR-009, FR-016)
  approvalTimeout?: number; // seconds
  approvalFallback?: 'retry' | 'skip' | 'fail';
  // Legacy config names (backward compatibility)
  timeoutMs?: number; // milliseconds
  timeoutAction?: 'approve' | 'deny' | 'escalate';
  allowModify?: boolean;
}

/**
 * FR-054: no inputs, exactly one string output, and a single editable value.
 */
export interface TextInputConfig extends BaseNodeConfig {
  text?: string;
}

/**
 * FR-055/FR-056: two string inputs joined with an optional separator, first
 * always followed by second.
 */
export interface TextAppendConfig extends BaseNodeConfig {
  separator?: string;
}

export type FanoutItemType = 'string' | 'number' | 'object' | 'array' | 'any';

/**
 * FR-058/FR-061: aggregate fan-out configuration. The group entry is the
 * target of the single `item` edge; the remaining tagged nodes are reachable
 * from it.
 */
export interface ArrayFanoutConfig extends BaseNodeConfig {
  itemType: FanoutItemType;
  maxConcurrency: number;
  stopOnFirstError: boolean;
  /**
   * FR-077: name of this fan-out group. Used by the item binding and
   * auto-tagging; derived from a tagged target or generated when empty. Group
   * names must be unique per graph.
   */
  groupName?: string;
}

/**
 * The disabled converters keep their retained implementations but no longer
 * expose decorative configuration fields (FR-053).
 */
export type StringToNumberConfig = BaseNodeConfig;

export type NumberToStringConfig = BaseNodeConfig;

export type StringToObjectConfig = BaseNodeConfig;

export type ObjectToStringConfig = BaseNodeConfig;

export type ObjectToArrayConfig = BaseNodeConfig;

export type ArrayToObjectConfig = BaseNodeConfig;

export type NodeConfig =
  | PromptEngineerConfig
  | PlannerConfig
  | ReasonerConfig
  | CoderConfig
  | VerificationConfig
  | SemifConfig
  | FileGetterConfig
  | UserInteractionConfig
  | ManipulateConfig
  | BuildRunConfig
  | TaskPlannerConfig
  | SubagentSpawnerConfig
  | SkillLoaderConfig
  | MemoryManagerConfig
  | ContextManagerConfig
  | HumanInTheLoopConfig
  | TextInputConfig
  | TextAppendConfig
  | ArrayFanoutConfig
  | StringToNumberConfig
  | NumberToStringConfig
  | StringToObjectConfig
  | ObjectToStringConfig
  | ObjectToArrayConfig
  | ArrayToObjectConfig;

/**
 * Instance-level supplementary ports (FR-066). Used by the Verification node to
 * add one output handle per configured answer option while keeping the registry
 * ports available.
 */
export interface DynamicPortSet {
  inputs?: PortDefinition[];
  outputs?: PortDefinition[];
}

export const NODE_CATEGORY: Record<NodeType, NodeCategory> = {
  'prompt-engineer': 'agent',
  planner: 'agent',
  reasoner: 'agent',
  coder: 'agent',
  verification: 'agent',
  semif: 'agent',
  'file-getter': 'tool',
  'user-interaction': 'io',
  manipulate: 'tool',
  'build-run': 'tool',
  'task-planner': 'control',
  'subagent-spawner': 'control',
  'skill-loader': 'tool',
  'memory-manager': 'tool',
  'context-manager': 'tool',
  'human-in-the-loop': 'control',
  'text-input': 'io',
  'text-append': 'control',
  'array-fanout': 'control',
  'string-to-number': 'control',
  'number-to-string': 'control',
  'string-to-object': 'control',
  'object-to-string': 'control',
  'object-to-array': 'control',
  'array-to-object': 'control',
};

export interface NodePorts {
  inputs: PortDefinition[];
  outputs: PortDefinition[];
}

/**
 * FR-049: node types declared unable to fail expose only their own data ports,
 * so the absence of condition ports is itself meaningful.
 */
export const NON_FAILING_NODE_TYPES: readonly NodeType[] = [
  'text-input',
  'text-append',
  'object-to-array',
  'semif',
];

/**
 * FR-046: aggregate/routing results declare an explicit success/failure/always
 * trio instead of per-output condition variants.
 */
export const EXPLICIT_TRIO_NODE_TYPES: readonly NodeType[] = ['array-fanout', 'verification'];

/** FR-046: every node type declares whether it can fail. */
export const NODE_CAN_FAIL: Record<NodeType, boolean> = Object.fromEntries(
  (
    [
      'prompt-engineer',
      'planner',
      'reasoner',
      'coder',
      'verification',
      'file-getter',
      'user-interaction',
      'manipulate',
      'build-run',
      'task-planner',
      'subagent-spawner',
      'skill-loader',
      'memory-manager',
      'context-manager',
      'human-in-the-loop',
      'text-input',
      'text-append',
      'array-fanout',
      'semif',
      'string-to-number',
      'number-to-string',
      'string-to-object',
      'object-to-string',
      'object-to-array',
      'array-to-object',
    ] as NodeType[]
  ).map(type => [type, !NON_FAILING_NODE_TYPES.includes(type)])
) as Record<NodeType, boolean>;

function deriveConditionOutputs(ports: PortDefinition[]): PortDefinition[] {
  const outputs: PortDefinition[] = [];
  for (const port of ports) {
    outputs.push(port);
    outputs.push({
      id: `${port.id}_success`,
      name: `${port.name} (success)`,
      type: port.type,
      description: `${port.name} emitted when the node succeeds`,
    });
    outputs.push({
      id: `${port.id}_failure`,
      name: `${port.name} (failure)`,
      type: 'error',
      description: `ErrorPayload emitted when the node fails`,
    });
    outputs.push({
      id: `${port.id}_always`,
      name: `${port.name} (always)`,
      type: 'any',
      description: `Success payload or ErrorPayload, whichever occurred`,
    });
  }
  return outputs;
}

function applyConditionPorts(type: NodeType, ports: NodePorts): NodePorts {
  if (!NODE_CAN_FAIL[type] || EXPLICIT_TRIO_NODE_TYPES.includes(type)) {
    return ports;
  }
  return { inputs: ports.inputs, outputs: deriveConditionOutputs(ports.outputs) };
}

/**
 * Base (data) ports for every node type. Condition variants are derived from
 * the shared `NODE_CAN_FAIL` declaration (which in turn is the only place
 * non-failing types are listed), so the registry and ports cannot drift
 * (FR-046).
 */
const BASE_NODE_PORTS: Record<NodeType, NodePorts> = {
  'prompt-engineer': {
    inputs: [],
    outputs: [
      { id: 'task', name: 'Task', type: 'string', description: 'Clarified task description' },
    ],
  },
  planner: {
    inputs: [{ id: 'task', name: 'Task', type: 'string', required: true }],
    outputs: [{ id: 'plan', name: 'Plan', type: 'object', description: 'Execution plan' }],
  },
  reasoner: {
    inputs: [
      { id: 'task', name: 'Task', type: 'string', required: true },
      { id: 'context', name: 'Context', type: 'string' },
    ],
    outputs: [
      { id: 'reasoning', name: 'Reasoning', type: 'string', description: 'Analysis output' },
    ],
  },
  coder: {
    inputs: [
      { id: 'plan', name: 'Plan', type: 'object', required: true },
      { id: 'context', name: 'Context', type: 'string' },
    ],
    outputs: [
      { id: 'files', name: 'Files', type: 'array', description: 'Generated file operations' },
    ],
  },
  verification: {
    // FR-068: errors and context are the only inputs.
    inputs: [
      {
        id: 'errors',
        name: 'Errors',
        type: 'any',
        description: 'Upstream ErrorPayload (object or array) to annotate and pass through',
      },
      {
        id: 'context',
        name: 'Context',
        type: 'string',
        description: 'State/context for the decision',
      },
    ],
    // FR-066/FR-073: explicit trio plus confidence and error. Per-option
    // handles are instance-level dynamic ports derived from the config.
    outputs: [
      {
        id: 'success',
        name: 'Success',
        type: 'any',
        description: 'Received input annotated with the selected answer and confidence',
      },
      {
        id: 'failure',
        name: 'Failure',
        type: 'error',
        description: 'ErrorPayload when the correct-answer ratio is below the threshold',
      },
      {
        id: 'always',
        name: 'Always',
        type: 'any',
        description: 'Annotated record when a score exists, otherwise the ErrorPayload',
      },
      {
        id: 'confidence',
        name: 'Confidence',
        type: 'number',
        description: 'Deterministic confidence, 0 or 100 in Phase 1',
      },
      {
        id: 'error',
        name: 'Error',
        type: 'error',
        description: 'ErrorPayload with cause missing-correct-option or low-confidence',
      },
    ],
  },
  'file-getter': {
    inputs: [
      { id: 'path', name: 'Path', type: 'string' },
      { id: 'pattern', name: 'Pattern', type: 'string' },
    ],
    outputs: [{ id: 'content', name: 'Content', type: 'string', description: 'File content' }],
  },
  semif: {
    // FR-086/FR-087: routing-only decision. Option handles are instance-level
    // dynamic ports; there is no correctness success/failure pair.
    inputs: [
      {
        id: 'errors',
        name: 'Errors',
        type: 'any',
        description: 'Upstream ErrorPayload to annotate and pass through',
      },
      {
        id: 'context',
        name: 'Context',
        type: 'string',
        description: 'State/context for the routing decision',
      },
    ],
    outputs: [
      {
        id: 'always',
        name: 'Always',
        type: 'any',
        description: 'Annotated record when an option was selected, otherwise the ErrorPayload',
      },
      {
        id: 'confidence',
        name: 'Confidence',
        type: 'number',
        description: 'Deterministic confidence, 0 or 100 in Phase 1',
      },
      {
        id: 'error',
        name: 'Error',
        type: 'error',
        description: 'ErrorPayload with cause low-confidence, semif-unavailable, or invalid-answer',
      },
    ],
  },
  'user-interaction': {
    inputs: [{ id: 'prompt', name: 'Prompt', type: 'string', required: true }],
    outputs: [{ id: 'response', name: 'Response', type: 'string', description: 'User response' }],
  },
  manipulate: {
    inputs: [
      { id: 'path', name: 'Path', type: 'string', required: true },
      { id: 'content', name: 'Content', type: 'string' },
    ],
    outputs: [{ id: 'result', name: 'Result', type: 'object', description: 'Operation result' }],
  },
  'build-run': {
    inputs: [
      { id: 'command', name: 'Command', type: 'string', required: true },
      { id: 'args', name: 'Args', type: 'array' },
    ],
    outputs: [
      { id: 'stdout', name: 'Stdout', type: 'string' },
      { id: 'stderr', name: 'Stderr', type: 'string' },
      { id: 'exitCode', name: 'Exit Code', type: 'number' },
    ],
  },
  'task-planner': {
    inputs: [{ id: 'plan', name: 'Plan', type: 'object' }],
    outputs: [{ id: 'tasks', name: 'Tasks', type: 'array', description: 'Task list' }],
  },
  'subagent-spawner': {
    inputs: [{ id: 'task', name: 'Task', type: 'string', required: true }],
    outputs: [{ id: 'report', name: 'Report', type: 'string', description: 'Subagent report' }],
  },
  'skill-loader': {
    inputs: [{ id: 'skillName', name: 'Skill Name', type: 'string', required: true }],
    outputs: [{ id: 'skill', name: 'Skill', type: 'object', description: 'Loaded skill' }],
  },
  'memory-manager': {
    inputs: [{ id: 'content', name: 'Content', type: 'string' }],
    outputs: [{ id: 'memory', name: 'Memory', type: 'string', description: 'Memory content' }],
  },
  'context-manager': {
    inputs: [{ id: 'query', name: 'Query', type: 'string' }],
    outputs: [{ id: 'context', name: 'Context', type: 'object', description: 'Context data' }],
  },
  'human-in-the-loop': {
    inputs: [{ id: 'operation', name: 'Operation', type: 'string', required: true }],
    outputs: [
      { id: 'decision', name: 'Decision', type: 'object', description: 'Approval decision' },
    ],
  },
  'text-input': {
    inputs: [],
    outputs: [{ id: 'text', name: 'Text', type: 'string', description: 'The editable text value' }],
  },
  'text-append': {
    inputs: [
      { id: 'first', name: 'First', type: 'string', required: true },
      { id: 'second', name: 'Second', type: 'string', required: true },
    ],
    outputs: [
      { id: 'text', name: 'Text', type: 'string', description: 'first + separator + second' },
    ],
  },
  'array-fanout': {
    inputs: [
      {
        id: 'items',
        name: 'Items',
        type: 'array',
        required: true,
        description: 'Array to fan out',
      },
    ],
    outputs: [
      {
        id: 'item',
        name: 'Item',
        type: 'any',
        description: 'Current element; typed by the itemType setting and bound to the group entry',
      },
      { id: 'index', name: 'Index', type: 'number', description: 'Index of the current element' },
      {
        id: 'success',
        name: 'Success',
        type: 'array',
        description: 'Array of per-element results after the last element',
      },
      {
        id: 'failure',
        name: 'Failure',
        type: 'array',
        description: 'Array of per-element ErrorPayloads',
      },
      {
        id: 'always',
        name: 'Always',
        type: 'object',
        description: 'Summary object with results, errors, and succeeded/failed/total counts',
      },
    ],
  },
  'string-to-number': {
    inputs: [{ id: 'input', name: 'Input', type: 'string', required: true }],
    outputs: [
      { id: 'output', name: 'Output', type: 'number', description: 'Converted number value' },
    ],
  },
  'number-to-string': {
    inputs: [{ id: 'input', name: 'Input', type: 'number', required: true }],
    outputs: [
      { id: 'output', name: 'Output', type: 'string', description: 'Converted string value' },
    ],
  },
  'string-to-object': {
    inputs: [{ id: 'input', name: 'Input', type: 'string', required: true }],
    outputs: [{ id: 'output', name: 'Output', type: 'object', description: 'Parsed object value' }],
  },
  'object-to-string': {
    inputs: [{ id: 'input', name: 'Input', type: 'object', required: true }],
    outputs: [
      { id: 'output', name: 'Output', type: 'string', description: 'Serialized JSON string' },
    ],
  },
  'object-to-array': {
    inputs: [{ id: 'input', name: 'Input', type: 'object', required: true }],
    outputs: [
      { id: 'output', name: 'Output', type: 'array', description: 'Array containing the object' },
    ],
  },
  'array-to-object': {
    inputs: [{ id: 'input', name: 'Input', type: 'array', required: true }],
    outputs: [
      { id: 'output', name: 'Output', type: 'object', description: 'First element as object' },
    ],
  },
};

export const NODE_PORTS: Record<NodeType, NodePorts> = Object.fromEntries(
  (Object.keys(BASE_NODE_PORTS) as NodeType[]).map(type => [
    type,
    applyConditionPorts(type, BASE_NODE_PORTS[type]),
  ])
) as Record<NodeType, NodePorts>;

/** FR-069: these ids may never be used as answer-option ids. */
export const VERIFICATION_RESERVED_HANDLE_IDS = [
  'success',
  'failure',
  'always',
  'confidence',
  'error',
] as const;

export function isReservedVerificationHandle(id: string): boolean {
  return (VERIFICATION_RESERVED_HANDLE_IDS as readonly string[]).includes(id);
}

/**
 * FR-086/FR-090: the SemIf Decision exposes `always`, `confidence`, and
 * `error`; it has no correctness `success`/`failure` handles. Answer-option
 * ids may not collide with any reserved output name for either node type.
 */
export const SEMIF_RESERVED_HANDLE_IDS = [
  'always',
  'confidence',
  'error',
  'success',
  'failure',
  'retry',
] as const;

export function isReservedSemifHandle(id: string): boolean {
  return (SEMIF_RESERVED_HANDLE_IDS as readonly string[]).includes(id);
}

/** Reserved option-handle ids for a given question node type. */
export function isReservedOptionHandle(nodeType: NodeType, id: string): boolean {
  return nodeType === 'semif' ? isReservedSemifHandle(id) : isReservedVerificationHandle(id);
}

/** System-generated, immutable answer-option id that becomes an output handle. */
export function createVerificationOptionId(): string {
  return `option-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createVerificationOption(label: string): VerificationOption {
  return { id: createVerificationOptionId(), label };
}

/** One output handle per configured answer option (FR-066/FR-086). */
export function deriveVerificationOptionPorts(config: {
  question?: { options?: VerificationOption[] };
}): PortDefinition[] {
  const options = config?.question?.options ?? [];
  return options.map(option => ({
    id: option.id,
    name: option.label,
    type: 'any',
    description: `Answer option "${option.label}" — emits the incoming payload when selected`,
  }));
}

/** Derive the instance-level dynamic port set for a node from its config. */
export function deriveDynamicPorts(
  nodeType: NodeType,
  config: Record<string, unknown> | undefined
): DynamicPortSet | undefined {
  if ((nodeType !== 'verification' && nodeType !== 'semif') || !config) return undefined;
  const outputs = deriveVerificationOptionPorts(config as unknown as VerificationConfig);
  return outputs.length > 0 ? { outputs } : undefined;
}

/** Merge registry ports with instance-level dynamic ports, de-duplicating by id. */
export function mergeNodePorts(base: NodePorts, dynamic?: DynamicPortSet): NodePorts {
  if (!dynamic) return base;
  const merge = (primary: PortDefinition[], extra?: PortDefinition[]): PortDefinition[] => {
    const seen = new Set(primary.map(port => port.id));
    const merged = [...primary];
    for (const port of extra ?? []) {
      if (seen.has(port.id)) continue;
      seen.add(port.id);
      merged.push(port);
    }
    return merged;
  };
  return {
    inputs: merge(base.inputs, dynamic.inputs),
    outputs: merge(base.outputs, dynamic.outputs),
  };
}
