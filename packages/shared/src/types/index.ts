// Core types - single source of truth for all packages
// Re-export from execution-base (primitive types)
export type {
  ID,
  NodePosition,
  NodeStatus,
  EdgeCondition,
  RunStatus,
  PortDefinition,
} from './execution-base.js';
// Note: createId is exported from utils/index.js

// Re-export from graph (graph-related types)
export type {
  Viewport,
  GraphMetadata,
  VersionHistoryEntry,
  GraphDefinition,
  NodeType,
  GraphNode,
  GraphNode as Node, // Alias for frontend compatibility
  GraphEdge,
  GraphGlobalConfig,
  LoopBreakerConfig,
  NodeConfig,
  RetryPolicy,
  BudgetConfig,
  ExecutionContext,
  SimulationResult,
  ValidationResult,
  ExecutionPlan,
  CheckpointInfo,
  FileOperation,
  Symbol,
  SymbolFile,
  SymbolIndex,
  RepoMapFile,
  RepoMap,
  SkillFrontmatter,
  LoadedSkill,
  SubagentRun,
} from './graph.js';

// Re-export from nodes (node-specific types)
export type {
  NodeCategory,
  BaseNodeConfig,
  NodeConfig as NodeConfigType,
  NodePorts,
  DynamicPortSet,
  VerificationOption,
  VerificationQuestion,
  VerificationConfig,
  SemifConfig,
  TextInputConfig,
  TextAppendConfig,
  ArrayFanoutConfig,
  FanoutItemType,
  ContextAppendPosition,
  ContextManagerConfig,
} from './nodes.js';
export {
  NODE_CATEGORY,
  NODE_PORTS,
  NODE_CAN_FAIL,
  NON_FAILING_NODE_TYPES,
  EXPLICIT_TRIO_NODE_TYPES,
  VERIFICATION_RESERVED_HANDLE_IDS,
  SEMIF_RESERVED_HANDLE_IDS,
  isReservedVerificationHandle,
  isReservedSemifHandle,
  isReservedOptionHandle,
  createVerificationOptionId,
  createVerificationOption,
  deriveVerificationOptionPorts,
  deriveDynamicPorts,
  mergeNodePorts,
} from './nodes.js';

// Re-export structured failure and Phase 2 decision-model contracts
export type {
  ErrorPayload,
  VerificationErrorCause,
  SemifErrorCause,
  VerificationErrorPayload,
} from './errors.js';
export { isErrorPayload } from './errors.js';
export type { DecisionOption, DecisionQuery, DecisionResult, DecisionModel } from './decision.js';

// Re-export fan-out lexical scope and group-result contracts (FR-074/FR-092)
export type {
  GroupScopeSnapshot,
  GroupElementResult,
  FanoutAggregateResult,
  GroupResult,
} from './fanout.js';

// Re-export from config (configuration types)
export type {
  ProviderConfig,
  ProviderModel,
  RoleConfig,
  BudgetConfig as BudgetConfigType,
  ProjectConfig,
  AgentConfig,
  PermissionRule,
  SandboxConfig,
  SkillConfig,
  McpConfig,
  McpServerConfig,
  PluginConfig,
  CliConfig,
  HarnessConfig,
  PermissionsConfig,
  ExecutionConfig,
  LoopBreakersConfig,
  HistoryConfig,
  HitlConfig,
  RetryPolicy as RetryPolicyType,
} from './config.js';

// Re-export from protocol (protocol types)
export type {
  ProtocolMessageType,
  ProtocolMessage,
  ProtocolError,
  GraphExecutePayload,
  GraphStartedPayload,
  GraphCompletedPayload,
  GraphFailedPayload,
  NodeStartedPayload,
  NodeCompletedPayload,
  NodeFailedPayload,
  NodeWaitingApprovalPayload,
  NodeRetryingPayload,
  NodeApprovePayload,
  NodeDenyPayload,
  NodeModifyPayload,
  ExecutionLogEntry,
  ConfigCurrentPayload,
  ProjectInfo,
  DiscoveredSkill,
  CheckpointInfo as ProtocolCheckpointInfo,
  HealthStatusPayload,
  RequestPayload,
  ResponsePayload,
  ApprovalDetails,
  GraphPausedPayload,
  GraphSavedPayload,
  GraphValidatePayload,
  GraphValidateResultPayload,
  CheckpointShowPayload,
  CheckpointDeletePayload,
  CheckpointPrunePayload,
  CheckpointPruneResultPayload,
  ProjectGraphPayload,
  ConfigUnsetPayload,
} from './protocol.js';

// Re-export protocol utilities (functions and constants)
export {
  ProtocolMessageTypeValues,
  createProtocolMessage,
  createProtocolError,
  isRequestMessage,
  isResponseMessage,
} from './protocol.js';

// Re-export from execution (execution engine types)
export type {
  GraphExecutor,
  NodeExecutor,
  EdgeRouter,
  DependencyResolver,
  SubgraphExecutor,
  CheckpointManager,
  CheckpointInfo as ExecutionCheckpointInfo,
  ProtocolMessage as ExecutionProtocolMessage,
  ExecutionPhase,
  ValidationError,
  NodeSimulator,
} from './execution.js';

// Re-export from executor (executor interfaces)
export type {
  GraphExecutor as GraphExecutorInterface,
  NodeExecutor as NodeExecutorInterface,
  EdgeRouter as EdgeRouterInterface,
  DependencyResolver as DependencyResolverInterface,
  SubgraphExecutor as SubgraphExecutorInterface,
  CheckpointManager as CheckpointManagerInterface,
  PortDefinition as ExecutorPortDefinition,
} from './executor.js';
