import type { ID } from './execution.js';

export type { ID } from './execution.js';

export type ProtocolMessageType =
  // Requests
  | 'graph:execute'
  | 'graph:pause'
  | 'graph:resume'
  | 'graph:stop'
  | 'graph:step'
  | 'graph:validate'
  | 'graph:save'
  | 'graph:load'
  | 'node:retry'
  | 'node:approve'
  | 'node:deny'
  | 'node:modify'
  | 'config:get'
  | 'config:set'
  | 'config:validate'
  | 'config:unset'
  | 'project:create'
  | 'project:list'
  | 'project:open'
  | 'project:close'
  | 'project:graph'
  | 'project:delete'
  | 'skill:discover'
  | 'skill:load'
  | 'checkpoint:list'
  | 'checkpoint:show'
  | 'checkpoint:restore'
  | 'checkpoint:delete'
  | 'checkpoint:prune'
  | 'log:subscribe'
  | 'log:unsubscribe'
  | 'health:check'
  // Responses/Events
  | 'graph:started'
  | 'graph:completed'
  | 'graph:failed'
  | 'graph:paused'
  | 'graph:ack'
  | 'graph:saved'
  | 'graph:loaded'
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
  | 'project:deleted'
  | 'skill:discovered'
  | 'skill:loaded'
  | 'checkpoint:list_result'
  | 'checkpoint:show_result'
  | 'health:status'
  | 'error';

export interface ProtocolMessage<T = unknown> {
  type: ProtocolMessageType;
  /** Explicit protocol version (Constitution VII). */
  protocolVersion?: number;
  id: ID;
  timestamp: number;
  payload: T;
  error?: ProtocolError;
  /** Echo of the originating request id, used for request/response correlation. */
  requestId?: string;
}

export interface ProtocolError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  recoverable: boolean;
}

export interface GraphExecutePayload {
  graphId: string;
  projectRoot: string;
  initialVariables?: Record<string, unknown>;
  resumeFromCheckpoint?: string;
  configOverrides?: Record<string, unknown>;
}

export interface GraphStartedPayload {
  runId: ID;
  graphId: string;
  entryNodes: string[];
  estimatedDuration?: number;
}

export interface GraphCompletedPayload {
  runId: ID;
  graphId: string;
  finalVariables: Record<string, unknown>;
  executionLog: ExecutionLogEntry[];
  durationMs: number;
  finalCheckpointId?: string;
}

export interface GraphFailedPayload {
  runId: ID;
  graphId: string;
  error: ProtocolError;
  failedNodeId: string;
  executionLog: ExecutionLogEntry[];
  durationMs: number;
  lastCheckpointId?: string;
}

export interface NodeStartedPayload {
  runId: ID;
  nodeId: string;
  nodeType: string;
  inputValues: Record<string, unknown>;
  config: Record<string, unknown>;
}

export interface NodeCompletedPayload {
  runId: ID;
  nodeId: string;
  outputValues: Record<string, unknown>;
  executionLogEntry: ExecutionLogEntry;
  durationMs: number;
  checkpointId?: string;
}

export interface NodeFailedPayload {
  runId: ID;
  nodeId: string;
  error: ProtocolError;
  retryable: boolean;
  retryAfterMs?: number;
  partialOutput?: Record<string, unknown>;
}

export interface NodeWaitingApprovalPayload {
  runId: ID;
  nodeId: string;
  operation: string;
  details: ApprovalDetails;
  timeoutMs: number;
  timeoutAction: 'approve' | 'deny' | 'escalate';
  // Spec-compliant fallback action (FR-009, FR-016)
  approvalFallback?: 'retry' | 'skip' | 'fail';
}

export interface ApprovalDetails {
  type: 'read' | 'write' | 'execute' | 'delete' | 'expensive_api';
  path?: string;
  command?: string;
  estimatedCost?: number;
  description: string;
}

export interface GraphAckPayload {
  runId: ID;
  action: 'pause' | 'resume' | 'stop' | 'step' | 'log:subscribe' | 'log:unsubscribe';
  status?: string;
}

export interface GraphPausedPayload {
  runId: ID;
}

export interface GraphSavedPayload {
  success: boolean;
  path: string;
  graphId: string;
}

export interface GraphValidatePayload {
  valid: boolean;
  errors: Array<{ code: string; message: string }>;
  warnings: Array<{ code: string; message: string }>;
}

export interface ExecutionVariablesPayload {
  runId: ID;
  variables: Record<string, unknown>;
}

export interface NodeRetryingPayload {
  runId: ID;
  nodeId: string;
  attempt: number;
  maxAttempts: number;
  previousError: ProtocolError;
}

export interface NodeApprovePayload {
  nodeId: string;
  runId: ID;
  modifiedConfig?: Record<string, unknown>;
  modifiedInputValues?: Record<string, unknown>;
}

export interface NodeDenyPayload {
  nodeId: string;
  runId: ID;
  reason: string;
}

export interface NodeModifyPayload {
  nodeId: string;
  runId: ID;
  modifiedConfig: Record<string, unknown>;
  modifiedInputValues?: Record<string, unknown>;
}

export interface ExecutionLogEntry {
  timestamp: number;
  nodeId: string;
  nodeType: string;
  message: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  metadata?: Record<string, unknown>;
}

export interface ConfigCurrentPayload {
  config: Record<string, unknown>;
  sources: Record<string, 'default' | 'global' | 'project' | 'env'>;
}

export interface ProjectInfo {
  name: string;
  path: string;
  graphId?: string;
  lastOpened: number;
  hasGraph: boolean;
  hasConfig: boolean;
}

export interface DiscoveredSkill {
  name: string;
  path: string;
  scope: 'builtin' | 'global' | 'project' | 'claude-global' | 'claude-project' | 'opencode-global' | 'opencode-project';
  frontmatter: Record<string, unknown>;
  hasContent: boolean;
}

export interface CheckpointInfo {
  id: ID;
  graphId: string;
  runId: ID;
  nodeId: string;
  createdAt: number;
  metadata?: Record<string, unknown>;
  sizeBytes: number;
}

export interface HealthStatusPayload {
  status: 'healthy' | 'degraded' | 'unhealthy';
  backendVersion: string;
  langGraphVersion: string;
  pythonVersion: string;
  uptimeSeconds: number;
  activeRuns: number;
  memoryUsageMb: number;
  databaseStatus: 'connected' | 'disconnected' | 'error';
  checkpointStore: 'sqlite' | 'memory' | 'postgres';
}

export interface GraphValidatePayload {
  graphId: string;
  projectRoot: string;
}

export interface GraphValidateResultPayload {
  valid: boolean;
  errors?: Array<{ code: string; message: string }>;
}

export interface CheckpointShowPayload {
  checkpointId: string;
}

// CheckpointShowResultPayload uses CheckpointInfo directly (no additional fields)
export type CheckpointShowResultPayload = CheckpointInfo;

export interface CheckpointDeletePayload {
  checkpointId: string;
}

export interface CheckpointPrunePayload {
  days: number;
}

export interface CheckpointPruneResultPayload {
  deleted: number;
}

export interface ProjectGraphPayload {
  name: string;
}

export interface ConfigUnsetPayload {
  path: string;
}

// Union types for all request payloads
export type RequestPayload =
  | GraphExecutePayload
  | GraphValidatePayload
  | { runId: ID }
  | { runId: ID; nodeId: string }
  | { runId: ID; nodeId: string; config?: Record<string, unknown> }
  | { path: string; value?: unknown }
  | { name: string; path?: string }
  | { graphId: string }
  | { checkpointId: string }
  | { days: number }
  | Record<string, unknown>;

// Union types for all response payloads
export type ResponsePayload =
  | GraphStartedPayload
  | GraphCompletedPayload
  | GraphFailedPayload
  | GraphValidateResultPayload
  | NodeStartedPayload
  | NodeCompletedPayload
  | NodeFailedPayload
  | NodeWaitingApprovalPayload
  | NodeRetryingPayload
  | ExecutionLogEntry
  | ConfigCurrentPayload
  | ProjectInfo
  | ProjectInfo[]
  | DiscoveredSkill
  | DiscoveredSkill[]
  | CheckpointInfo
  | CheckpointInfo[]
  | CheckpointShowResultPayload
  | CheckpointPruneResultPayload
  | HealthStatusPayload
  | ProtocolError;

/** Protocol message type values for runtime use. */
export const ProtocolMessageTypeValues = {
  // Requests
  GRAPH_EXECUTE: 'graph:execute' as ProtocolMessageType,
  GRAPH_PAUSE: 'graph:pause' as ProtocolMessageType,
  GRAPH_RESUME: 'graph:resume' as ProtocolMessageType,
  GRAPH_STOP: 'graph:stop' as ProtocolMessageType,
  GRAPH_STEP: 'graph:step' as ProtocolMessageType,
  GRAPH_VALIDATE: 'graph:validate' as ProtocolMessageType,
  GRAPH_SAVE: 'graph:save' as ProtocolMessageType,
  GRAPH_LOAD: 'graph:load' as ProtocolMessageType,
  NODE_RETRY: 'node:retry' as ProtocolMessageType,
  NODE_APPROVE: 'node:approve' as ProtocolMessageType,
  NODE_DENY: 'node:deny' as ProtocolMessageType,
  NODE_MODIFY: 'node:modify' as ProtocolMessageType,
  CONFIG_GET: 'config:get' as ProtocolMessageType,
  CONFIG_SET: 'config:set' as ProtocolMessageType,
  CONFIG_VALIDATE: 'config:validate' as ProtocolMessageType,
  CONFIG_UNSET: 'config:unset' as ProtocolMessageType,
  PROJECT_CREATE: 'project:create' as ProtocolMessageType,
  PROJECT_LIST: 'project:list' as ProtocolMessageType,
  PROJECT_OPEN: 'project:open' as ProtocolMessageType,
  PROJECT_CLOSE: 'project:close' as ProtocolMessageType,
  PROJECT_GRAPH: 'project:graph' as ProtocolMessageType,
  PROJECT_DELETE: 'project:delete' as ProtocolMessageType,
  SKILL_DISCOVER: 'skill:discover' as ProtocolMessageType,
  SKILL_LOAD: 'skill:load' as ProtocolMessageType,
  CHECKPOINT_LIST: 'checkpoint:list' as ProtocolMessageType,
  CHECKPOINT_SHOW: 'checkpoint:show' as ProtocolMessageType,
  CHECKPOINT_RESTORE: 'checkpoint:restore' as ProtocolMessageType,
  CHECKPOINT_DELETE: 'checkpoint:delete' as ProtocolMessageType,
  CHECKPOINT_PRUNE: 'checkpoint:prune' as ProtocolMessageType,
  LOG_SUBSCRIBE: 'log:subscribe' as ProtocolMessageType,
  LOG_UNSUBSCRIBE: 'log:unsubscribe' as ProtocolMessageType,
  HEALTH_CHECK: 'health:check' as ProtocolMessageType,
  HEALTH_STATUS: 'health:status' as ProtocolMessageType,
  // Responses/Events
  GRAPH_STARTED: 'graph:started' as ProtocolMessageType,
  GRAPH_COMPLETED: 'graph:completed' as ProtocolMessageType,
  GRAPH_FAILED: 'graph:failed' as ProtocolMessageType,
  GRAPH_PAUSED: 'graph:paused' as ProtocolMessageType,
  GRAPH_ACK: 'graph:ack' as ProtocolMessageType,
  GRAPH_SAVED: 'graph:saved' as ProtocolMessageType,
  GRAPH_LOADED: 'graph:loaded' as ProtocolMessageType,
  NODE_STARTED: 'node:started' as ProtocolMessageType,
  NODE_COMPLETED: 'node:completed' as ProtocolMessageType,
  NODE_FAILED: 'node:failed' as ProtocolMessageType,
  NODE_WAITING_APPROVAL: 'node:waiting_approval' as ProtocolMessageType,
  NODE_RETRYING: 'node:retrying' as ProtocolMessageType,
  EXECUTION_LOG: 'execution:log' as ProtocolMessageType,
  EXECUTION_CHECKPOINT: 'execution:checkpoint' as ProtocolMessageType,
  EXECUTION_VARIABLES: 'execution:variables' as ProtocolMessageType,
  CONFIG_CURRENT: 'config:current' as ProtocolMessageType,
  PROJECT_CURRENT: 'project:current' as ProtocolMessageType,
  PROJECT_LIST_RESULT: 'project:list_result' as ProtocolMessageType,
  PROJECT_DELETED: 'project:deleted' as ProtocolMessageType,
  SKILL_DISCOVERED: 'skill:discovered' as ProtocolMessageType,
  SKILL_LOADED: 'skill:loaded' as ProtocolMessageType,
  CHECKPOINT_LIST_RESULT: 'checkpoint:list_result' as ProtocolMessageType,
  CHECKPOINT_SHOW_RESULT: 'checkpoint:show_result' as ProtocolMessageType,
  HEARTBEAT: 'heartbeat' as ProtocolMessageType,
  ERROR: 'error' as ProtocolMessageType,
} as const;

/** Create a protocol message. */
export function createProtocolMessage<T = unknown>(
  type: ProtocolMessageType,
  payload: T,
  messageId?: string
): ProtocolMessage<T> {
  return {
    type,
    protocolVersion: 1,
    id: messageId || (`msg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}` as ID),
    timestamp: Date.now(),
    payload,
  };
}

/** Create an error protocol message. */
export function createProtocolError(
  code: string,
  message: string,
  recoverable: boolean = true
): ProtocolMessage {
  return {
    type: 'error',
    id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 9)}` as ID,
    timestamp: Date.now(),
    payload: {},
    error: { code, message, recoverable },
  };
}

/** Type guard for request message types. */
export function isRequestMessage(type: ProtocolMessageType): boolean {
  return [
    'graph:execute',
    'graph:pause',
    'graph:resume',
    'graph:stop',
    'graph:step',
    'node:retry',
    'node:approve',
    'node:deny',
    'node:modify',
    'config:get',
    'config:set',
    'config:validate',
    'project:create',
    'project:list',
    'project:open',
    'project:close',
    'skill:discover',
    'skill:load',
    'checkpoint:list',
    'checkpoint:restore',
    'log:subscribe',
    'log:unsubscribe',
    'health:check',
  ].includes(type);
}

/** Type guard for response message types. */
export function isResponseMessage(type: ProtocolMessageType): boolean {
  return !isRequestMessage(type);
}
