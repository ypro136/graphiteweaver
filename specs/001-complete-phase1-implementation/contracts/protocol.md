# NDJSON Protocol Contract

**Version**: 1.0  
**Transport**: stdin/stdout (newline-delimited JSON)  
**Encoding**: UTF-8  
**Correlation**: Request/response via `correlationId`

---

## Message Envelope

All messages share this base structure:

```typescript
interface ProtocolMessage {
  id: string;                    // UUID v4
  type: MessageType;             // Discriminator
  timestamp: number;             // Unix milliseconds
  correlationId?: string;        // For request/response pairing
  payload: unknown;              // Type-specific payload
}
```

---

## Client → Daemon Messages

### 1. `graph:start`

Start graph execution.

```typescript
interface GraphStartPayload {
  graphId: string;               // Graph identifier or path
  graph?: Graph;                 // Inline graph (alternative to graphId)
  config?: Partial<GraphConfig>; // Override config
  initialContext?: Record<string, unknown>; // Initial context values
  checkpointId?: string;         // Resume from checkpoint
  projectPath?: string;          // Project for checkpoint storage
}
```

**Response**: `graph:started` (immediate) then streaming `node:*` events

---

### 2. `graph:pause`

Pause execution at next node boundary.

```typescript
interface GraphPausePayload {
  runId: string;                 // Active run ID
}
```

**Response**: `graph:paused` when paused

---

### 3. `graph:resume`

Resume from paused state.

```typescript
interface GraphResumePayload {
  runId: string;                 // Active run ID
}
```

**Response**: `graph:resumed` then streaming `node:*` events

---

### 4. `graph:stop`

Stop execution gracefully.

```typescript
interface GraphStopPayload {
  runId: string;                 // Active run ID
  reason?: string;               // Optional reason for logging
}
```

**Response**: `graph:stopped` when fully stopped

---

### 5. `graph:step`

Execute single node (debug stepping).

```typescript
interface GraphStepPayload {
  runId: string;                 // Active run ID (must be paused)
  nodeId?: string;               // Specific node to step (optional, defaults to next ready)
}
```

**Response**: `node:started`, `node:completed`/`node:failed`, `graph:paused`

---

### 6. `node:retry`

Retry a failed node.

```typescript
interface NodeRetryPayload {
  runId: string;                 // Active run ID
  nodeId: string;                // Failed node to retry
  modifiedConfig?: Partial<NodeConfig>; // Optional config changes for retry
}
```

**Response**: `node:started`, `node:completed`/`node:failed`

---

### 7. `node:approve`

Approve a HITL node.

```typescript
interface NodeApprovePayload {
  runId: string;                 // Active run ID
  nodeId: string;                // Node waiting for approval
  approvedParams?: Record<string, unknown>; // Optional parameter overrides
}
```

**Response**: `node:started`, `node:completed`/`node:failed`

---

### 8. `node:reject`

Reject a HITL node.

```typescript
interface NodeRejectPayload {
  runId: string;                 // Active run ID
  nodeId: string;                // Node waiting for approval
  reason: string;                // Rejection reason
}
```

**Response**: `node:failed` (with rejection reason)

---

### 9. `checkpoint:restore`

Resume execution from a checkpoint.

```typescript
interface CheckpointRestorePayload {
  checkpointId: string;          // Checkpoint to restore
  projectPath?: string;          // Project path (if not ad-hoc)
}
```

**Response**: `graph:started` then streaming `node:*` events

---

### 10. `config:get`

Get configuration value(s).

```typescript
interface ConfigGetPayload {
  keys?: string[];               // Specific keys (dot notation), or all if omitted
  scope?: 'global' | 'project' | 'effective'; // Config scope
  projectPath?: string;          // Project for project-scoped config
}
```

**Response**: `config:values`

---

### 11. `config:set`

Set configuration value.

```typescript
interface ConfigSetPayload {
  key: string;                   // Dot-notation key (e.g., "execution.maxParallelNodes")
  value: unknown;                // Value to set
  scope: 'global' | 'project';   // Where to persist
  projectPath?: string;          // Project for project-scoped config
}
```

**Response**: `config:updated` or `error`

---

### 12. `skill:list`

List discovered skills.

```typescript
interface SkillListPayload {
  projectPath?: string;          // Project for project-scoped skills
  includeBuiltin?: boolean;      // Include built-in skills (default: true)
}
```

**Response**: `skill:list`

---

### 13. `skill:sync`

Sync skill cache (reload from disk).

```typescript
interface SkillSyncPayload {
  projectPath?: string;          // Project for project-scoped skills
}
```

**Response**: `skill:synced`

---

## Daemon → Client Messages

### 1. `graph:started`

Graph execution started.

```typescript
interface GraphStartedPayload {
  runId: string;                 // New run ID
  graphId: string;               // Graph being executed
  plan: ExecutionPlan;           // Execution plan (phases, dependencies)
}
```

---

### 2. `graph:paused`

Graph execution paused.

```typescript
interface GraphPausedPayload {
  runId: string;
  nextNodeIds: string[];         // Nodes ready to run on resume
  checkpointId: string;          // Auto-saved checkpoint
}
```

---

### 3. `graph:resumed`

Graph execution resumed.

```typescript
interface GraphResumedPayload {
  runId: string;
}
```

---

### 4. `graph:completed`

Graph execution completed successfully.

```typescript
interface GraphCompletedPayload {
  runId: string;
  finalOutputs: Record<string, unknown>; // Output node results
  executionTime: number;         // Total ms
  checkpointsCreated: number;    // Count of checkpoints
}
```

---

### 5. `graph:failed`

Graph execution failed.

```typescript
interface GraphFailedPayload {
  runId: string;
  error: {
    message: string;
    code: string;
    nodeId?: string;             // Node where failure originated
    recoverable: boolean;        // Whether retry/resume possible
  };
  checkpointId?: string;         // Last checkpoint if recoverable
}
```

---

### 6. `graph:stopped`

Graph execution stopped by request.

```typescript
interface GraphStoppedPayload {
  runId: string;
  reason: string;
  checkpointId: string;          // Final checkpoint
}
```

---

### 7. `node:started`

Node execution started.

```typescript
interface NodeStartedPayload {
  runId: string;
  nodeId: string;
  nodeType: NodeType;
  inputs: Record<string, unknown>; // Resolved input values
}
```

---

### 8. `node:completed`

Node execution completed successfully.

```typescript
interface NodeCompletedPayload {
  runId: string;
  nodeId: string;
  nodeType: NodeType;
  outputs: Record<string, unknown>; // Output values by port ID
  executionTime: number;         // Node execution ms
  logEntries: LogEntry[];        // String-append log entries
}
```

---

### 9. `node:failed`

Node execution failed.

```typescript
interface NodeFailedPayload {
  runId: string;
  nodeId: string;
  nodeType: NodeType;
  error: {
    message: string;
    code: string;
    recoverable: boolean;
  };
  logEntries: LogEntry[];
}
```

---

### 10. `node:waiting_approval`

HITL node waiting for human approval.

```typescript
interface NodeWaitingApprovalPayload {
  runId: string;
  nodeId: string;
  nodeType: 'human-in-the-loop';
  prompt: string;                // Approval prompt message
  context: Record<string, unknown>; // Context for decision
  timeout: number;               // Seconds until fallback
  fallback: 'retry' | 'skip' | 'fail'; // Timeout action
  approvalId: string;            // Unique approval identifier
}
```

---

### 11. `node:log`

Streaming log entry from node (string-append simulation).

```typescript
interface NodeLogPayload {
  runId: string;
  nodeId: string;
  nodeType: NodeType;
  level: 'info' | 'warn' | 'error';
  message: string;               // String-append format
  metadata?: Record<string, unknown>;
}
```

---

### 12. `checkpoint:created`

Checkpoint saved.

```typescript
interface CheckpointCreatedPayload {
  runId: string;
  checkpointId: string;
  nodeId: string;                // Node that triggered checkpoint
  completedCount: number;        // Total completed nodes
}
```

---

### 13. `checkpoint:restored`

Checkpoint restored for resume.

```typescript
interface CheckpointRestoredPayload {
  runId: string;                 // New run ID
  checkpointId: string;          // Restored checkpoint
  restoredNodes: string[];       // Nodes already completed
  nextNodes: string[];           // Nodes ready to run
}
```

---

### 14. `config:values`

Configuration values response.

```typescript
interface ConfigValuesPayload {
  values: Record<string, unknown>; // Key-value pairs
  scope: 'global' | 'project' | 'effective';
  sources: Record<string, 'default' | 'global' | 'project' | 'env'>; // Source of each value
}
```

---

### 15. `config:updated`

Configuration updated confirmation.

```typescript
interface ConfigUpdatedPayload {
  key: string;
  value: unknown;
  scope: 'global' | 'project';
}
```

---

### 16. `skill:list`

Discovered skills list.

```typescript
interface SkillListPayload {
  skills: SkillInfo[];
}

interface SkillInfo {
  name: string;
  path: string;                  // Source path
  scope: 'builtin' | 'global' | 'project' | 'claude-global' | 'claude-project' | 'opencode-global' | 'opencode-project';
  description: string;
  version: string;
  autoInvoke?: string[];         // Graph patterns that auto-invoke
}
```

---

### 17. `skill:synced`

Skill cache sync completed.

```typescript
interface SkillSyncedPayload {
  scannedPaths: string[];
  skillsFound: number;
  errors: string[];
}
```

---

### 18. `error`

Protocol/daemon error.

```typescript
interface ErrorPayload {
  code: string;                  // Error code
  message: string;               // Human-readable message
  details?: unknown;             // Additional context
  recoverable: boolean;          // Whether client can recover
}
```

**Error Codes**:
- `PROTOCOL_ERROR` — Malformed message
- `UNKNOWN_MESSAGE_TYPE` — Unrecognized message type
- `DAEMON_UNAVAILABLE` — Backend not responding
- `GRAPH_NOT_FOUND` — Graph file missing
- `CHECKPOINT_NOT_FOUND` — Checkpoint missing
- `VALIDATION_ERROR` — Graph/config validation failed
- `EXECUTION_ERROR` — Runtime execution error
- `PERMISSION_DENIED` — Filesystem access denied
- `BUDGET_EXCEEDED` — Budget limit reached

---

### 19. `heartbeat`

Liveness ping (sent periodically by daemon).

```typescript
interface HeartbeatPayload {
  daemonVersion: string;
  uptime: number;                // Daemon uptime ms
  activeRuns: number;            // Currently executing runs
}
```

---

## Correlation Patterns

| Client Request | Daemon Response(s) |
|----------------|-------------------|
| `graph:start` | `graph:started` → `node:started`* → `node:completed`* → `graph:completed` |
| `graph:pause` | `graph:paused` |
| `graph:resume` | `graph:resumed` → `node:started`* → ... |
| `graph:stop` | `graph:stopped` |
| `graph:step` | `node:started` → `node:completed`/`node:failed` → `graph:paused` |
| `node:retry` | `node:started` → `node:completed`/`node:failed` |
| `node:approve` | `node:started` → `node:completed`/`node:failed` |
| `node:reject` | `node:failed` |
| `checkpoint:restore` | `graph:started` → ... |
| `config:get` | `config:values` |
| `config:set` | `config:updated` |
| `skill:list` | `skill:list` |
| `skill:sync` | `skill:synced` |

*Streaming: multiple node events per graph execution

---

## Health Check Protocol

Client can send `{"type": "ping"}` (no correlationId) → Daemon responds `{"type": "pong", "timestamp": ...}`

---

## Versioning

- Protocol version in `graph:started` payload
- Backward compatibility mandatory (Constitution VII)
- New message types additive only
- Deprecated fields marked but not removed