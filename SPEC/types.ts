// Shared TypeScript types for the Harness Graph System
// These types are used by both frontend (React Flow) and backend (Python/Pydantic)
// Source of truth for code generation

// ============================================================================
// CORE GRAPH TYPES
// ============================================================================

/** Unique identifier for nodes, edges, graphs, projects */
export type ID = string & { readonly __brand: unique symbol };

/** Create a branded ID */
export function createId(prefix: string = ''): ID {
  return `${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 11)}` as ID;
}

// ============================================================================
// NODE TYPES (15 MVP NODES)
// ============================================================================

export type NodeType =
  // Agent nodes (use LLM in Phase 2)
  | 'prompt-engineer'
  | 'planner'
  | 'reasoner'
  | 'coder'
  | 'verification'
  // Tool nodes (deterministic)
  | 'file-getter'
  | 'user-interaction'
  | 'manipulate'
  | 'build-run'
  | 'task-planner'
  | 'subagent-spawner'
  | 'skill-loader'
  | 'memory-manager'
  | 'context-manager'
  | 'human-in-the-loop';

/** Category for UI grouping and execution semantics */
export type NodeCategory = 'agent' | 'tool' | 'control' | 'io';

export const NODE_CATEGORY: Record<NodeType, NodeCategory> = {
  'prompt-engineer': 'agent',
  'planner': 'agent',
  'reasoner': 'agent',
  'coder': 'agent',
  'verification': 'agent',
  'file-getter': 'tool',
  'user-interaction': 'io',
  'manipulate': 'tool',
  'build-run': 'tool',
  'task-planner': 'tool',
  'subagent-spawner': 'control',
  'skill-loader': 'tool',
  'memory-manager': 'tool',
  'context-manager': 'tool',
  'human-in-the-loop': 'control',
};

// ============================================================================
// PORT DEFINITIONS
// ============================================================================

export interface PortDefinition {
  id: string;
  name: string;
  type: 'data' | 'control' | 'context';
  dataType?: string; // e.g., 'string', 'file[]', 'plan', 'verification-result'
  required: boolean;
  description: string;
}

export interface NodePorts {
  inputs: PortDefinition[];
  outputs: PortDefinition[];
}

// ============================================================================
// NODE CONFIGURATION SCHEMAS
// ============================================================================

// Base config all nodes share
export interface BaseNodeConfig {
  /** Human-readable label for the node in the editor */
  label?: string;
  /** Description shown in tooltip */
  description?: string;
  /** If true, node is disabled in execution */
  disabled?: boolean;
  /** Retry policy for this specific node */
  retry?: RetryPolicy;
  /** Timeout in seconds (0 = use global default) */
  timeout?: number;
}

export interface RetryPolicy {
  maxAttempts: number;
  backoffMs: number;
  backoffMultiplier: number;
  retryOn: ('failure' | 'timeout' | 'rate-limit')[];
}

// Agent Node Configs
export interface PromptEngineerConfig extends BaseNodeConfig {
  /** Model to use for prompting (references agent config) */
  model?: string;
  /** Temperature for Q&A generation */
  temperature?: number;
  /** Max questions to ask */
  maxQuestions?: number;
  /** Pre-defined questions to always ask */
  predefinedQuestions?: PredefinedQuestion[];
}

export interface PredefinedQuestion {
  id: string;
  question: string;
  type: 'single-choice' | 'multi-choice' | 'text' | 'confirm';
  options?: string[];
  required: boolean;
}

export interface PlannerConfig extends BaseNodeConfig {
  model?: string;
  temperature?: number;
  /** Max steps in generated plan */
  maxSteps?: number;
  /** Min steps in generated plan */
  minSteps?: number;
  /** Enforce CODER-FIRST sizing */
  coderFirstSizing?: boolean;
}

export interface ReasonerConfig extends BaseNodeConfig {
  model?: string;
  temperature?: number;
  /** Max reasoning steps per task */
  maxSteps?: number;
  /** Token budget for this reasoner invocation */
  tokenBudget?: number;
  /** Enable structured output enforcement */
  structuredOutput?: boolean;
  /** Custom system prompt override */
  systemPrompt?: string;
}

export interface CoderConfig extends BaseNodeConfig {
  model?: string;
  temperature?: number;
  /** Max tokens for code generation */
  maxTokens?: number;
  /** Enforce single function/class per call */
  singleUnitPerCall?: boolean;
  /** Context files to include */
  contextFiles?: string[];
}

export interface VerificationConfig extends BaseNodeConfig {
  model?: string;
  temperature?: number;
  /** Verification questions for human-in-the-loop fallback */
  questions?: VerificationQuestion[];
  /** Auto-verify on build/test pass */
  autoVerifyOnPass?: boolean;
  /** Strict mode: fail on any warning */
  strictMode?: boolean;
}

export interface VerificationQuestion {
  id: string;
  question: string;
  type: 'confirm' | 'single-choice' | 'multi-choice';
  options?: string[];
  blocking: boolean; // If true, execution pauses for answer
}

// Tool Node Configs
export interface FileGetterConfig extends BaseNodeConfig {
  /** Default read mode */
  defaultMode?: 'read_file' | 'read_function' | 'smart_read' | 'grep' | 'symbols' | 'file_outline';
  /** Max file size to read (lines) */
  maxFileSize?: number;
  /** Include symbol index in output */
  includeSymbols?: boolean;
}

export interface UserInteractionConfig extends BaseNodeConfig {
  /** Default interaction type */
  defaultType?: 'msg_user' | 'ask_user';
  /** Timeout for user response (seconds, 0 = no timeout) */
  responseTimeout?: number;
}

export interface ManipulateConfig extends BaseNodeConfig {
  /** Default operation */
  defaultOp?: 'write_file' | 'replace_in_file';
  /** Require read-before-edit gate */
  enforceReadBeforeEdit?: boolean;
  /** Auto-format after write */
  autoFormat?: boolean;
}

export interface BuildRunConfig extends BaseNodeConfig {
  /** Default command type */
  defaultCommand?: 'build' | 'run_tests' | 'compile_cpp' | 'run_bash';
  /** Build system auto-detection */
  autoDetectBuild?: boolean;
  /** Test command override */
  testCommand?: string;
  /** Build command override */
  buildCommand?: string;
  /** Working directory relative to project root */
  workingDir?: string;
}

export interface TaskPlannerConfig extends BaseNodeConfig {
  /** Initial todo items */
  initialTodos?: TodoItem[];
  /** Auto-add todos from plan steps */
  autoSyncWithPlan?: boolean;
  /** Persist todos to file */
  persistTodos?: boolean;
}

export interface TodoItem {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'completed' | 'blocked';
  dependencies?: string[]; // Other todo IDs
  assignee?: string; // Node ID or 'human'
}

export interface SubagentSpawnerConfig extends BaseNodeConfig {
  /** Default spawn mode */
  defaultMode?: 'sync' | 'async';
  /** Context isolation level */
  isolation?: 'full' | 'fork' | 'shared';
  /** Max parallel subagents */
  maxParallel?: number;
  /** Subagent agent type (references agent config) */
  subagentType?: string;
  /** Subagent task timeout (seconds) */
  subagentTimeout?: number;
}

export interface SkillLoaderConfig extends BaseNodeConfig {
  /** Discovery paths (relative to project/global config) */
  discoveryPaths?: string[];
  /** Load frontmatter only initially */
  progressiveDisclosure?: boolean;
  /** Cache TTL (seconds) */
  cacheTtl?: number;
  /** Auto-load skills matching task keywords */
  autoLoad?: boolean;
}

export interface MemoryManagerConfig extends BaseNodeConfig {
  /** Memory file path relative to project */
  memoryFile?: string;
  /** Auto-load on graph start */
  autoLoad?: boolean;
  /** Auto-save interval (seconds) */
  autoSaveInterval?: number;
  /** Max memory size (tokens) */
  maxMemoryTokens?: number;
  /** Summarization threshold (tokens) */
  summarizeThreshold?: number;
}

export interface ContextManagerConfig extends BaseNodeConfig {
  /** Enable repo map building */
  buildRepoMap?: boolean;
  /** Repo map max symbols */
  repoMapMaxSymbols?: number;
  /** Context compression enabled */
  compressContext?: boolean;
  /** Compression target ratio (0-1) */
  compressionRatio?: number;
  /** Isolate context for subagents */
  isolateSubagents?: boolean;
}

export interface HumanInTheLoopConfig extends BaseNodeConfig {
  /** Operations requiring approval */
  requireApprovalFor?: ('edit_file' | 'bash' | 'delete' | 'expensive_api' | 'write_file')[];
  /** Approval timeout (seconds, 0 = no timeout) */
  approvalTimeout?: number;
  /** Default action on timeout */
  timeoutAction?: 'approve' | 'deny' | 'escalate';
  /** Custom approval message template */
  approvalMessageTemplate?: string;
}

// Union of all node configs
export type NodeConfig =
  | PromptEngineerConfig
  | PlannerConfig
  | ReasonerConfig
  | CoderConfig
  | VerificationConfig
  | FileGetterConfig
  | UserInteractionConfig
  | ManipulateConfig
  | BuildRunConfig
  | TaskPlannerConfig
  | SubagentSpawnerConfig
  | SkillLoaderConfig
  | MemoryManagerConfig
  | ContextManagerConfig
  | HumanInTheLoopConfig;

// ============================================================================
// GRAPH SCHEMA
// ============================================================================

/** Edge condition for conditional branching */
export type EdgeCondition = 'success' | 'failure' | 'retry' | 'always';

/** React Flow compatible edge with extensions */
export interface GraphEdge {
  id: ID;
  source: ID;
  target: ID;
  sourceHandle?: string; // Output port ID
  targetHandle?: string; // Input port ID
  /** Condition for traversing this edge */
  condition?: EdgeCondition;
  /** Label for display */
  label?: string;
  /** Edge style/type */
  type?: 'default' | 'smoothstep' | 'step' | 'straight';
  /** Animated (for running state) */
  animated?: boolean;
  /** Hidden from view */
  hidden?: boolean;
  /** Data payload type */
  dataType?: string;
}

/** Node position in editor viewport */
export interface NodePosition {
  x: number;
  y: number;
}

/** Viewport state for React Flow */
export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

/** Graph node with full configuration */
export interface GraphNode {
  id: ID;
  type: NodeType;
  position: NodePosition;
  /** Node-specific configuration */
  config: NodeConfig;
  /** Input port values (set at runtime) */
  inputValues?: Record<string, unknown>;
  /** Output port values (set at runtime) */
  outputValues?: Record<string, unknown>;
  /** Execution status */
  status?: NodeStatus;
  /** Error message if failed */
  error?: string;
  /** Start/end timestamps */
  startedAt?: number;
  completedAt?: number;
  /** Subgraph ID if this node is a subgraph */
  subgraphId?: ID;
  /** Dependencies for implicit fan-out (node IDs that must complete first) */
  dependsOn?: ID[];
}

/** Node execution status */
export type NodeStatus =
  | 'idle'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'waiting_approval'
  | 'retrying'
  | 'skipped';

/** Complete graph definition */
export interface GraphDefinition {
  id: ID;
  name: string;
  description?: string;
  version: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  viewport?: Viewport;
  /** Metadata */
  metadata?: GraphMetadata;
  /** Created/updated timestamps */
  createdAt: number;
  updatedAt: number;
}

export interface GraphMetadata {
  author?: string;
  tags?: string[];
  /** Entry point node IDs */
  entryPoints?: ID[];
  /** Global graph config */
  globalConfig?: GraphGlobalConfig;
}

export interface GraphGlobalConfig {
  /** Default retry policy for all nodes */
  defaultRetry?: RetryPolicy;
  /** Global timeout (seconds) */
  globalTimeout?: number;
  /** Max parallel nodes */
  maxParallelNodes?: number;
  /** Checkpoint every N nodes */
  checkpointInterval?: number;
  /** Enable debug logging */
  debug?: boolean;
}

// ============================================================================
// EXECUTION TYPES
// ============================================================================

/** Execution context passed between nodes */
export interface ExecutionContext {
  /** Graph being executed */
  graphId: ID;
  /** Current execution run ID */
  runId: ID;
  /** Project root path */
  projectRoot: string;
  /** Workspace path (may differ from project) */
  workspacePath: string;
  /** Global configuration */
  config: HarnessConfig;
  /** Variables stored during execution */
  variables: Record<string, unknown>;
  /** Files read/written during execution */
  fileOps: FileOperation[];
  /** Symbol index for code navigation */
  symbolIndex?: SymbolIndex;
  /** Repo map */
  repoMap?: RepoMap;
  /** Memory content */
  memory?: string;
  /** Loaded skills */
  skills?: LoadedSkill[];
  /** Active subagent runs */
  subagents?: SubagentRun[];
}

export interface FileOperation {
  path: string;
  operation: 'read' | 'write' | 'edit' | 'delete';
  timestamp: number;
  nodeId: ID;
  success: boolean;
  error?: string;
}

export interface SymbolIndex {
  files: SymbolFile[];
  builtAt: number;
}

export interface SymbolFile {
  path: string;
  symbols: Symbol[];
}

export interface Symbol {
  name: string;
  type: 'function' | 'class' | 'interface' | 'type' | 'variable' | 'constant';
  signature: string;
  lineStart: number;
  lineEnd: number;
  docstring?: string;
}

export interface RepoMap {
  files: RepoMapFile[];
  builtAt: number;
}

export interface RepoMapFile {
  path: string;
  symbols: string[]; // Symbol names only
  imports: string[];
  exports: string[];
}

export interface LoadedSkill {
  name: string;
  path: string;
  frontmatter: SkillFrontmatter;
  content?: string; // Full content if loaded
  loadedAt: number;
}

export interface SkillFrontmatter {
  name: string;
  description: string;
  version?: string;
  author?: string;
  tags?: string[];
  autoInvoke?: boolean;
  triggers?: string[];
}

export interface SubagentRun {
  id: ID;
  parentNodeId: ID;
  task: string;
  status: 'spawning' | 'running' | 'completed' | 'failed';
  result?: unknown;
  error?: string;
  startedAt: number;
  completedAt?: number;
}

// ============================================================================
// CONFIGURATION TYPES
// ============================================================================

export interface HarnessConfig {
  /** Provider registry */
  providers: ProviderConfig[];
  /** Role model assignments */
  roles: RoleConfig;
  /** Budget limits */
  budgets: BudgetConfig;
  /** Project settings */
  projects: ProjectConfig;
  /** Agent configurations */
  agents: AgentConfig[];
  /** Skill settings */
  skills: SkillConfig;
  /** MCP server configurations */
  mcp: McpConfig;
  /** Plugin settings */
  plugins: PluginConfig;
  /** Sandbox settings */
  sandbox: SandboxConfig;
  /** CLI settings */
  cli: CliConfig;
}

export interface ProviderConfig {
  id: string;
  name: string;
  type: 'openai' | 'anthropic' | 'openrouter' | 'gemini' | 'groq' | 'cerebras' | 'github' | 'mistral' | 'custom';
  apiKeyEnv?: string;
  baseUrl?: string;
  models: ProviderModel[];
  defaultHeaders?: Record<string, string>;
}

export interface ProviderModel {
  id: string;
  name: string;
  contextWindow: number;
  maxOutputTokens: number;
  supportsReasoning?: boolean;
  supportsTools?: boolean;
  supportsVision?: boolean;
  costPer1kInput?: number;
  costPer1kOutput?: number;
}

export interface RoleConfig {
  reasoning: string; // Model ID
  reasoningFallback?: string[];
  coder: string;
  coderFallback?: string[];
  condense: string;
  condenseFallback?: string[];
  planner?: string;
  plannerFallback?: string[];
  verification?: string;
  verificationFallback?: string[];
}

export interface BudgetConfig {
  maxStepsPerTask?: number;
  maxTokensPerTask?: number;
  maxUsdPerTask?: number;
  maxWallclockSeconds?: number;
  reasonerMaxTokens?: number;
  coderMaxTokens?: number;
  maxBumpTokens?: number;
  keepRecent?: number;
  condenseEvery?: number;
}

export interface ProjectConfig {
  /** Default project root */
  defaultProjectRoot?: string;
  /** Projects directory (for managed projects) */
  projectsDir?: string;
  /** Auto-create project dirs */
  autoCreateProjects?: boolean;
}

export interface AgentConfig {
  id: string;
  name: string;
  description?: string;
  model: string;
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
  toolAllowlist?: string[];
  toolBlocklist?: string[];
  permissionRules?: PermissionRule[];
  sandboxConfig?: SandboxConfig;
}

export interface PermissionRule {
  action: 'read' | 'write' | 'execute' | 'delete' | 'network';
  path: string; // Glob pattern
  effect: 'allow' | 'deny';
  priority: number;
}

export interface SkillConfig {
  /** Discovery paths */
  discoveryPaths: string[];
  /** Cache TTL */
  cacheTtl: number;
  /** Progressive disclosure */
  progressiveDisclosure: boolean;
}

export interface McpConfig {
  servers: McpServerConfig[];
  autoDiscover: boolean;
}

export interface McpServerConfig {
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  transport: 'stdio' | 'sse';
  enabled: boolean;
}

export interface PluginConfig {
  enabled: boolean;
  paths: string[];
  autoLoad: boolean;
}

export interface SandboxConfig {
  enabled: boolean;
  type: 'none' | 'docker' | 'firejail' | 'bubblewrap';
  image?: string;
  cpuLimit?: number;
  memoryLimit?: string;
  networkEnabled?: boolean;
  allowedPaths?: string[];
}

export interface CliConfig {
  theme: 'dark' | 'light' | 'auto';
  verbose: boolean;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  colorOutput: boolean;
  streamingEnabled: boolean;
}

// ============================================================================
// PROTOCOL TYPES (NDJSON)
// ============================================================================

/** Message types for frontend-backend communication */
export type ProtocolMessageType =
  // Frontend -> Backend
  | 'graph:execute'
  | 'graph:pause'
  | 'graph:resume'
  | 'graph:stop'
  | 'graph:step'
  | 'node:retry'
  | 'node:approve'
  | 'node:deny'
  | 'node:modify'
  | 'config:get'
  | 'config:set'
  | 'config:validate'
  | 'project:create'
  | 'project:list'
  | 'project:open'
  | 'project:close'
  | 'skill:discover'
  | 'skill:load'
  | 'checkpoint:list'
  | 'checkpoint:restore'
  | 'log:subscribe'
  | 'log:unsubscribe'
  | 'health:check'
  // Backend -> Frontend
  | 'graph:started'
  | 'graph:completed'
  | 'graph:failed'
  | 'graph:paused'
  | 'node:started'
  | 'node:completed'
  | 'node:failed'
  | 'node:waiting_approval'
  | 'node:retrying'
  | 'execution:log'
  | 'execution:checkpoint'
  | 'execution:variables'
  | 'config:current'
  | 'project:current'
  | 'project:list_result'
  | 'skill:discovered'
  | 'skill:loaded'
  | 'checkpoint:list_result'
  | 'health:status'
  | 'error';

export interface ProtocolMessage<T = unknown> {
  type: ProtocolMessageType;
  id: string; // Correlation ID for request/response
  timestamp: number;
  payload: T;
  /** Error if message is error response */
  error?: ProtocolError;
}

export interface ProtocolError {
  code: string;
  message: string;
  details?: unknown;
  recoverable: boolean;
}

// Request payloads
export interface GraphExecutePayload {
  graphId: ID;
  projectRoot: string;
  initialVariables?: Record<string, unknown>;
  resumeFromCheckpoint?: ID;
}

export interface NodeApprovePayload {
  nodeId: ID;
  runId: ID;
  modifiedConfig?: NodeConfig;
}

export interface NodeDenyPayload {
  nodeId: ID;
  runId: ID;
  reason: string;
}

export interface NodeModifyPayload {
  nodeId: ID;
  runId: ID;
  modifiedConfig: NodeConfig;
  modifiedInputValues?: Record<string, unknown>;
}

export interface ConfigGetPayload {
  section?: string;
}

export interface ConfigSetPayload {
  section: string;
  key: string;
  value: unknown;
}

export interface ProjectCreatePayload {
  name: string;
  path: string;
  template?: string;
}

export interface SkillDiscoverPayload {
  projectRoot?: string;
}

export interface SkillLoadPayload {
  skillName: string;
  projectRoot?: string;
}

export interface CheckpointRestorePayload {
  checkpointId: ID;
  graphId: ID;
}

// Response payloads
export interface GraphStartedPayload {
  runId: ID;
  graphId: ID;
  entryNodes: ID[];
}

export interface GraphCompletedPayload {
  runId: ID;
  graphId: ID;
  finalVariables: Record<string, unknown>;
  executionLog: ExecutionLogEntry[];
  durationMs: number;
}

export interface GraphFailedPayload {
  runId: ID;
  graphId: ID;
  error: ProtocolError;
  failedNodeId: ID;
  executionLog: ExecutionLogEntry[];
}

export interface NodeStartedPayload {
  runId: ID;
  nodeId: ID;
  nodeType: NodeType;
  inputValues: Record<string, unknown>;
}

export interface NodeCompletedPayload {
  runId: ID;
  nodeId: ID;
  outputValues: Record<string, unknown>;
  executionLogEntry: ExecutionLogEntry;
  durationMs: number;
}

export interface NodeFailedPayload {
  runId: ID;
  nodeId: ID;
  error: ProtocolError;
  retryable: boolean;
}

export interface NodeWaitingApprovalPayload {
  runId: ID;
  nodeId: ID;
  operation: string;
  details: unknown;
  timeout?: number;
}

export interface ExecutionLogPayload {
  runId: ID;
  entry: ExecutionLogEntry;
}

export interface ExecutionCheckpointPayload {
  runId: ID;
  checkpointId: ID;
  nodeId: ID;
  state: unknown; // Serialized LangGraph state
}

export interface ExecutionVariablesPayload {
  runId: ID;
  variables: Record<string, unknown>;
}

export interface ConfigCurrentPayload {
  config: HarnessConfig;
}

export interface ProjectListResultPayload {
  projects: ProjectInfo[];
}

export interface ProjectInfo {
  name: string;
  path: string;
  graphId?: ID;
  lastOpened: number;
  hasGraph: boolean;
}

export interface SkillDiscoveredPayload {
  skills: DiscoveredSkill[];
}

export interface DiscoveredSkill {
  name: string;
  path: string;
  source: 'global' | 'project' | 'claude' | 'opencode' | 'harness';
  frontmatter: SkillFrontmatter;
}

export interface SkillLoadedPayload {
  skill: LoadedSkill;
}

export interface CheckpointListResultPayload {
  checkpoints: CheckpointInfo[];
}

export interface CheckpointInfo {
  id: ID;
  graphId: ID;
  runId: ID;
  nodeId: ID;
  createdAt: number;
  metadata?: Record<string, unknown>;
}

export interface HealthStatusPayload {
  status: 'healthy' | 'degraded' | 'unhealthy';
  backendVersion: string;
  langGraphVersion: string;
  uptimeSeconds: number;
  activeRuns: number;
  memoryUsageMb: number;
}

/** Execution log entry for string-append simulation */
export interface ExecutionLogEntry {
  timestamp: number;
  nodeId: ID;
  nodeType: NodeType;
  message: string; // The string-append format from plan
  level: 'info' | 'warn' | 'error' | 'debug';
  metadata?: Record<string, unknown>;
}

// ============================================================================
// UTILITY TYPES
// ============================================================================

/** Type guard for node configs */
export function isAgentNode(type: NodeType): boolean {
  return NODE_CATEGORY[type] === 'agent';
}

export function isToolNode(type: NodeType): boolean {
  return NODE_CATEGORY[type] === 'tool';
}

export function isControlNode(type: NodeType): boolean {
  return NODE_CATEGORY[type] === 'control';
}

export function isIoNode(type: NodeType): boolean {
  return NODE_CATEGORY[type] === 'io';
}

/** Get default config for a node type */
export function getDefaultConfig(type: NodeType): NodeConfig {
  const base: BaseNodeConfig = {
    retry: { maxAttempts: 3, backoffMs: 1000, backoffMultiplier: 2, retryOn: ['failure', 'timeout'] },
    timeout: 0,
  };

  switch (type) {
    case 'prompt-engineer':
      return { ...base, model: 'reasoning', temperature: 0.3, maxQuestions: 5 };
    case 'planner':
      return { ...base, model: 'planner', temperature: 0.2, maxSteps: 15, minSteps: 2, coderFirstSizing: true };
    case 'reasoner':
      return { ...base, model: 'reasoning', temperature: 0.1, maxSteps: 15, tokenBudget: 32000, structuredOutput: true };
    case 'coder':
      return { ...base, model: 'coder', temperature: 0.1, maxTokens: 8192, singleUnitPerCall: true };
    case 'verification':
      return { ...base, model: 'verification', temperature: 0.1, autoVerifyOnPass: true, strictMode: false };
    case 'file-getter':
      return { ...base, defaultMode: 'read_function', maxFileSize: 500, includeSymbols: true };
    case 'user-interaction':
      return { ...base, defaultType: 'ask_user', responseTimeout: 300 };
    case 'manipulate':
      return { ...base, defaultOp: 'replace_in_file', enforceReadBeforeEdit: true, autoFormat: true };
    case 'build-run':
      return { ...base, defaultCommand: 'build', autoDetectBuild: true };
    case 'task-planner':
      return { ...base, autoSyncWithPlan: true, persistTodos: true };
    case 'subagent-spawner':
      return { ...base, defaultMode: 'async', isolation: 'fork', maxParallel: 4, subagentTimeout: 600 };
    case 'skill-loader':
      return { ...base, progressiveDisclosure: true, cacheTtl: 3600, autoLoad: false };
    case 'memory-manager':
      return { ...base, memoryFile: 'AGENTS.md', autoLoad: true, autoSaveInterval: 60, maxMemoryTokens: 50000, summarizeThreshold: 40000 };
    case 'context-manager':
      return { ...base, buildRepoMap: true, repoMapMaxSymbols: 500, compressContext: true, compressionRatio: 0.4, isolateSubagents: true };
    case 'human-in-the-loop':
      return { ...base, requireApprovalFor: ['edit_file', 'bash', 'delete', 'expensive_api'], approvalTimeout: 300, timeoutAction: 'escalate' };
  }
}

/** Get port definitions for a node type */
export function getNodePorts(type: NodeType): NodePorts {
  // Defined in nodes.md spec
  return { inputs: [], outputs: [] };
}