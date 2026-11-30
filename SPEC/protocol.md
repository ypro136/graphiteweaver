# NDJSON Protocol Specification

This document defines the communication protocol between the React frontend and Python backend daemon using newline-delimited JSON (NDJSON) over stdin/stdout.

---

## Transport

- **Frontend** spawns **Backend** as child process via `child_process.spawn()`
- **Communication**: stdin (frontend→backend) / stdout (backend→frontend)
- **Format**: NDJSON (each line = complete JSON message)
- **Encoding**: UTF-8
- **Line ending**: `\n` (LF)

---

## Message Structure

```typescript
interface ProtocolMessage<T = unknown> {
  /** Message type (determines payload structure) */
  type: ProtocolMessageType;
  /** Correlation ID for request/response matching */
  id: string;
  /** Unix timestamp in milliseconds */
  timestamp: number;
  /** Message payload */
  payload: T;
  /** Error info (only on error responses) */
  error?: ProtocolError;
}

interface ProtocolError {
  /** Machine-readable error code */
  code: string;
  /** Human-readable message */
  message: string;
  /** Additional details */
  details?: unknown;
  /** Whether error is recoverable */
  recoverable: boolean;
}
```

---

## Message Types

### Frontend → Backend (Requests)

| Type | Description | Response Type |
|------|-------------|---------------|
| `graph:execute` | Start graph execution | `graph:started` |
| `graph:pause` | Pause running graph | `graph:paused` |
| `graph:resume` | Resume paused graph | `graph:started` |
| `graph:stop` | Stop graph execution | `graph:completed` / `graph:failed` |
| `graph:step` | Single-step execution | `node:started` |
| `node:retry` | Retry failed node | `node:started` |
| `node:approve` | Approve Human-in-the-Loop | `node:completed` |
| `node:deny` | Deny Human-in-the-Loop | `node:failed` |
| `node:modify` | Modify and retry node | `node:started` |
| `config:get` | Get configuration | `config:current` |
| `config:set` | Set configuration value | `config:current` |
| `config:validate` | Validate configuration | `config:current` |
| `project:create` | Create new project | `project:current` |
| `project:list` | List projects | `project:list_result` |
| `project:open` | Open project | `project:current` |
| `project:close` | Close project | `config:current` |
| `skill:discover` | Discover skills | `skill:discovered` |
| `skill:load` | Load skill content | `skill:loaded` |
| `checkpoint:list` | List checkpoints | `checkpoint:list_result` |
| `checkpoint:restore` | Restore from checkpoint | `graph:started` |
| `log:subscribe` | Subscribe to log stream | `execution:log` (stream) |
| `log:unsubscribe` | Unsubscribe from log stream | - |
| `health:check` | Health check | `health:status` |

### Backend → Frontend (Responses/Events)

| Type | Description | Trigger |
|------|-------------|---------|
| `graph:started` | Graph execution started | `graph:execute`, `graph:resume`, `checkpoint:restore` |
| `graph:completed` | Graph completed successfully | Graph finishes |
| `graph:failed` | Graph failed | Graph fails |
| `graph:paused` | Graph paused | `graph:pause` |
| `node:started` | Node execution started | Node begins |
| `node:completed` | Node completed successfully | Node finishes |
| `node:failed` | Node failed | Node fails |
| `node:waiting_approval` | Node waiting for human approval | Human-in-the-Loop |
| `node:retrying` | Node retrying | `node:retry` or auto-retry |
| `execution:log` | Execution log entry | Continuous during execution |
| `execution:checkpoint` | Checkpoint saved | Periodic / on node complete |
| `execution:variables` | Variables updated | Variable changes |
| `config:current` | Current configuration | `config:get`, `config:set`, `config:validate` |
| `project:current` | Current project info | `project:create`, `project:open` |
| `project:list_result` | Project list | `project:list` |
| `skill:discovered` | Discovered skills | `skill:discover` |
| `skill:loaded` | Skill loaded | `skill:load` |
| `checkpoint:list_result` | Checkpoint list | `checkpoint:list` |
| `health:status` | Health status | `health:check` |
| `error` | Protocol error | Any error |

---

## Request/Response Payloads

### Graph Execution

#### `graph:execute`
```typescript
interface GraphExecutePayload {
  /** Graph ID to execute */
  graphId: ID;
  /** Project root path */
  projectRoot: string;
  /** Initial variables */
  initialVariables?: Record<string, unknown>;
  /** Resume from checkpoint ID */
  resumeFromCheckpoint?: ID;
  /** Override graph config */
  configOverrides?: Partial<GraphGlobalConfig>;
}
```

#### `graph:started`
```typescript
interface GraphStartedPayload {
  /** Unique run ID */
  runId: ID;
  /** Graph ID */
  graphId: ID;
  /** Entry node IDs */
  entryNodes: ID[];
  /** Estimated duration (ms) */
  estimatedDuration?: number;
}
```

#### `graph:completed`
```typescript
interface GraphCompletedPayload {
  runId: ID;
  graphId: ID;
  /** Final variables */
  finalVariables: Record<string, unknown>;
  /** Complete execution log */
  executionLog: ExecutionLogEntry[];
  /** Total duration (ms) */
  durationMs: number;
  /** Checkpoint ID for resume */
  finalCheckpointId?: ID;
}
```

#### `graph:failed`
```typescript
interface GraphFailedPayload {
  runId: ID;
  graphId: ID;
  /** Error details */
  error: ProtocolError;
  /** Failed node ID */
  failedNodeId: ID;
  /** Execution log up to failure */
  executionLog: ExecutionLogEntry[];
  /** Duration until failure (ms) */
  durationMs: number;
  /** Checkpoint ID for resume */
  lastCheckpointId?: ID;
}
```

#### `graph:paused`
```typescript
interface GraphPausedPayload {
  runId: ID;
  graphId: ID;
  /** Paused node ID */
  pausedNodeId: ID;
  /** Reason */
  reason: 'user_requested' | 'human_in_loop' | 'breakpoint';
}
```

### Node Execution

#### `node:started`
```typescript
interface NodeStartedPayload {
  runId: ID;
  nodeId: ID;
  nodeType: NodeType;
  /** Resolved input values */
  inputValues: Record<string, unknown>;
  /** Node config (with overrides) */
  config: NodeConfig;
}
```

#### `node:completed`
```typescript
interface NodeCompletedPayload {
  runId: ID;
  nodeId: ID;
  /** Output values */
  outputValues: Record<string, unknown>;
  /** Execution log entry for this node */
  executionLogEntry: ExecutionLogEntry;
  /** Duration (ms) */
  durationMs: number;
  /** Checkpoint ID if saved */
  checkpointId?: ID;
}
```

#### `node:failed`
```typescript
interface NodeFailedPayload {
  runId: ID;
  nodeId: ID;
  /** Error details */
  error: ProtocolError;
  /** Whether retry is possible */
  retryable: boolean;
  /** Suggested retry delay (ms) */
  retryAfterMs?: number;
  /** Partial output values (if any) */
  partialOutput?: Record<string, unknown>;
}
```

#### `node:waiting_approval`
```typescript
interface NodeWaitingApprovalPayload {
  runId: ID;
  nodeId: ID;
  /** Operation requiring approval */
  operation: string;
  /** Operation details */
  details: {
    type: 'edit_file' | 'bash' | 'delete' | 'expensive_api' | 'write_file';
    path?: string;
    command?: string;
    estimatedCost?: number;
    description: string;
  };
  /** Approval timeout (ms), 0 = no timeout */
  timeoutMs?: number;
  /** Default action on timeout */
  timeoutAction?: 'approve' | 'deny' | 'escalate';
}
```

#### `node:retrying`
```typescript
interface NodeRetryingPayload {
  runId: ID;
  nodeId: ID;
  /** Attempt number (1-based) */
  attempt: number;
  /** Max attempts */
  maxAttempts: number;
  /** Previous error */
  previousError: ProtocolError;
}
```

### Human-in-the-Loop Responses

#### `node:approve`
```typescript
interface NodeApprovePayload {
  nodeId: ID;
  runId: ID;
  /** Optional modified config */
  modifiedConfig?: NodeConfig;
  /** Optional modified input values */
  modifiedInputValues?: Record<string, unknown>;
}
```

#### `node:deny`
```typescript
interface NodeDenyPayload {
  nodeId: ID;
  runId: ID;
  /** Denial reason */
  reason: string;
}
```

#### `node:modify`
```typescript
interface NodeModifyPayload {
  nodeId: ID;
  runId: ID;
  /** Modified config */
  modifiedConfig: NodeConfig;
  /** Modified input values */
  modifiedInputValues?: Record<string, unknown>;
}
```

### Configuration

#### `config:get`
```typescript
interface ConfigGetPayload {
  /** Section to get (empty = all) */
  section?: string;
}
```

#### `config:set`
```typescript
interface ConfigSetPayload {
  /** Section path (dot notation) */
  section: string;
  /** Key within section */
  key: string;
  /** New value */
  value: unknown;
  /** Persist to config file */
  persist?: boolean;
}
```

#### `config:current`
```typescript
interface ConfigCurrentPayload {
  /** Full resolved configuration */
  config: HarnessConfig;
  /** Source of each value */
  sources: Record<string, 'default' | 'global' | 'project' | 'env'>;
}
```

### Projects

#### `project:create`
```typescript
interface ProjectCreatePayload {
  /** Project name */
  name: string;
  /** Project path (absolute) */
  path: string;
  /** Template to initialize from */
  template?: string;
  /** Initial graph ID */
  graphId?: ID;
}
```

#### `project:list_result`
```typescript
interface ProjectListResultPayload {
  projects: ProjectInfo[];
}

interface ProjectInfo {
  name: string;
  path: string;
  graphId?: ID;
  lastOpened: number;
  hasGraph: boolean;
  hasConfig: boolean;
}
```

#### `project:current`
```typescript
interface ProjectCurrentPayload {
  project: ProjectInfo;
  graph?: GraphDefinition;
  config: HarnessConfig;
}
```

### Skills

#### `skill:discover`
```typescript
interface SkillDiscoverPayload {
  /** Project root for project-scoped skills */
  projectRoot?: string;
}
```

#### `skill:discovered`
```typescript
interface SkillDiscoveredPayload {
  skills: DiscoveredSkill[];
}

interface DiscoveredSkill {
  name: string;
  path: string;
  source: 'global' | 'project' | 'claude' | 'opencode' | 'harness';
  frontmatter: SkillFrontmatter;
  /** Whether full content is cached */
  hasContent: boolean;
}
```

#### `skill:load`
```typescript
interface SkillLoadPayload {
  skillName: string;
  projectRoot?: string;
}
```

#### `skill:loaded`
```typescript
interface SkillLoadedPayload {
  skill: LoadedSkill;
}
```

### Checkpoints

#### `checkpoint:list`
```typescript
interface CheckpointListPayload {
  graphId?: ID;
  runId?: ID;
  limit?: number;
  offset?: number;
}
```

#### `checkpoint:list_result`
```typescript
interface CheckpointListResultPayload {
  checkpoints: CheckpointInfo[];
  total: number;
}

interface CheckpointInfo {
  id: ID;
  graphId: ID;
  runId: ID;
  nodeId: ID;
  createdAt: number;
  metadata?: Record<string, unknown>;
  /** Size in bytes */
  sizeBytes: number;
}
```

#### `checkpoint:restore`
```typescript
interface CheckpointRestorePayload {
  checkpointId: ID;
  graphId: ID;
  /** Override variables on restore */
  variableOverrides?: Record<string, unknown>;
}
```

### Logging

#### `log:subscribe`
```typescript
interface LogSubscribePayload {
  /** Run ID to subscribe to (empty = all) */
  runId?: ID;
  /** Minimum log level */
  level?: 'debug' | 'info' | 'warn' | 'error';
  /** Filter by node IDs */
  nodeIds?: ID[];
}
```

#### `execution:log` (streamed event)
```typescript
interface ExecutionLogPayload {
  runId: ID;
  entry: ExecutionLogEntry;
}
```

### Health Check

#### `health:check`
```typescript
interface HealthCheckPayload {
  /** Include detailed info */
  detailed?: boolean;
}
```

#### `health:status`
```typescript
interface HealthStatusPayload {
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
```

---

## Execution Log Entry

```typescript
interface ExecutionLogEntry {
  /** Unix timestamp (ms) */
  timestamp: number;
  /** Node ID that generated this entry */
  nodeId: ID;
  /** Node type */
  nodeType: NodeType;
  /** String-append format message (Phase 1 simulation) */
  message: string;
  /** Log level */
  level: 'debug' | 'info' | 'warn' | 'error';
  /** Additional metadata */
  metadata?: Record<string, unknown>;
}
```

### Phase 1 String-Append Messages

| Node Type | Message Format |
|-----------|----------------|
| `prompt-engineer` | `prompt engineer(user prompt + Q&A)` |
| `planner` | `planner produced a plan` |
| `reasoner` | `reasoner reasoned` |
| `coder` | `coder called` |
| `verification` | `verification first fail` / `verification verified` |
| `file-getter` | `get-file read function Matrix.__init__` |
| `user-interaction` | `user-interaction asked: "Which database?"` |
| `manipulate` | `manipulate wrote file matrix.py` |
| `build-run` | `build passed` / `run_tests failed: 2 tests failed` |
| `task-planner` | `task-planner added todo: "Write Matrix class"` / `task-planner completed: "Write Matrix class"` |
| `subagent-spawner` | `subagent spawned: "Write tests" (isolated)` / `subagent report: "Tests written"` |
| `skill-loader` | `skill loaded: "react-component" (frontmatter)` / `skill loaded: "react-component" (full)` |
| `memory-manager` | `memory loaded: AGENTS.md` / `memory updated: "Prefer functional style"` / `context offloaded: summarized 1500 tokens` |
| `context-manager` | `context: repo map built (247 symbols)` / `context: compressed history to 40%` / `context: isolated for subagent` |
| `human-in-the-loop` | `human-in-the-loop: awaiting approval for edit_file(matrix.py)` / `human-in-the-loop: approved` / `human-in-the-loop: denied` |

---

## Connection Lifecycle

### Frontend Startup

```typescript
// 1. Check for existing backend
const pidFile = path.join(configDir, 'backend.pid');
if (fs.existsSync(pidFile)) {
  const pid = parseInt(fs.readFileSync(pidFile, 'utf-8'));
  if (await isProcessAlive(pid)) {
    // Health check
    const healthy = await healthCheck(pid);
    if (healthy) {
      connectToExistingBackend(pid);
      return;
    }
  }
}

// 2. Spawn new backend
const backend = spawn('python', ['-m', 'harness.backend.daemon'], {
  stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
  env: { ...process.env, HARNESS_DAEMON: '1' }
});

// 3. Write PID file
fs.writeFileSync(pidFile, backend.pid.toString());

// 4. Set up NDJSON readers
const reader = createNDJSONReader(backend.stdout);
const writer = createNDJSONWriter(backend.stdin);

// 5. Health check
await sendRequest({ type: 'health:check', id: uuid(), timestamp: Date.now(), payload: {} });
```

### Backend Daemon Main Loop

```python
# packages/backend/src/daemon.py

async def main():
    # Initialize LangGraph checkpoint store (SQLite)
    checkpoint_store = SqliteSaver.from_conn_string("~/.config/harness/checkpoints.db")
    
    # Initialize config
    config = load_config()
    
    # Set up stdin/stdout NDJSON
    reader = NDJSONReader(sys.stdin.buffer)
    writer = NDJSONWriter(sys.stdout.buffer)
    
    # Active runs
    runs: Dict[RunID, GraphRun] = {}
    
    # Message handler loop
    async for message in reader:
        await handle_message(message, runs, writer, checkpoint_store)
    
    # Cleanup
    await checkpoint_store.close()

async def handle_message(message: ProtocolMessage, runs: Dict, writer: NDJSONWriter, checkpoints):
    msg_type = message.type
    
    if msg_type == 'graph:execute':
        await handle_graph_execute(message, runs, writer, checkpoints)
    elif msg_type == 'graph:pause':
        await handle_graph_pause(message, runs, writer)
    # ... other handlers
    
    # Always respond to requests
    if message_requires_response(msg_type):
        await writer.write(response)
```

---

## Error Handling

### Protocol Errors

```typescript
// Standard error codes
const ERROR_CODES = {
  // Connection
  'CONNECTION_FAILED': 'Failed to connect to backend',
  'BACKEND_UNAVAILABLE': 'Backend process not running',
  'BACKEND_CRASHED': 'Backend process exited unexpectedly',
  
  // Protocol
  'INVALID_MESSAGE': 'Message format invalid',
  'UNKNOWN_MESSAGE_TYPE': 'Unknown message type',
  'MISSING_FIELD': 'Required field missing',
  'INVALID_PAYLOAD': 'Payload validation failed',
  
  // Graph
  'GRAPH_NOT_FOUND': 'Graph definition not found',
  'GRAPH_INVALID': 'Graph validation failed',
  'GRAPH_EXECUTION_FAILED': 'Graph execution failed',
  'NODE_NOT_FOUND': 'Node not found in graph',
  'NODE_EXECUTION_FAILED': 'Node execution failed',
  'NODE_TIMEOUT': 'Node execution timed out',
  
  // Config
  'CONFIG_NOT_FOUND': 'Configuration file not found',
  'CONFIG_INVALID': 'Configuration validation failed',
  'CONFIG_READONLY': 'Configuration value is read-only',
  
  // Project
  'PROJECT_NOT_FOUND': 'Project not found',
  'PROJECT_ALREADY_EXISTS': 'Project already exists',
  'PROJECT_INVALID': 'Project path invalid',
  
  // Skills
  'SKILL_NOT_FOUND': 'Skill not found',
  'SKILL_INVALID': 'Skill file invalid',
  
  // Checkpoints
  'CHECKPOINT_NOT_FOUND': 'Checkpoint not found',
  'CHECKPOINT_CORRUPT': 'Checkpoint data corrupt',
  'CHECKPOINT_VERSION_MISMATCH': 'Checkpoint version incompatible',
  
  // Permissions
  'PERMISSION_DENIED': 'Operation denied by permission rules',
  'APPROVAL_TIMEOUT': 'Human approval timed out',
  'APPROVAL_DENIED': 'Human denied approval',
  
  // Budget
  'BUDGET_EXCEEDED_STEPS': 'Max steps per task exceeded',
  'BUDGET_EXCEEDED_TOKENS': 'Max tokens per task exceeded',
  'BUDGET_EXCEEDED_USD': 'Max USD per task exceeded',
  'BUDGET_EXCEEDED_WALLCLOCK': 'Max wallclock time exceeded',
};
```

### Error Response Format

```typescript
// All error responses include:
{
  "type": "error",
  "id": "correlation-id",
  "timestamp": 1234567890,
  "payload": {},
  "error": {
    "code": "NODE_EXECUTION_FAILED",
    "message": "Node 'reasoner-1' failed: LLM API error",
    "details": {
      "nodeId": "reasoner-1",
      "runId": "run-123",
      "attempt": 1,
      "llmError": "Rate limit exceeded"
    },
    "recoverable": true
  }
}
```

---

## Backpressure & Flow Control

### Frontend → Backend

- Frontend buffers messages if backend stdout not ready
- Max buffer: 1000 messages
- On buffer full: pause sending, show "backend busy" UI

### Backend → Frontend

- Backend streams `execution:log` events continuously
- Frontend processes asynchronously
- If frontend falls behind: buffer in memory (max 10000 entries)
- On buffer full: drop `debug` level logs first, then `info`

### Heartbeat

```typescript
// Frontend sends periodic heartbeat
setInterval(() => {
  sendRequest({ type: 'health:check', id: uuid(), timestamp: Date.now(), payload: {} });
}, 30000); // Every 30 seconds

// Backend responds with health:status
// If no response within 10s → backend considered dead
```

---

## Security

- **No authentication** (local process communication)
- **PID file permissions**: 600 (owner read/write only)
- **Config file permissions**: 600
- **Checkpoint database**: 600
- **Input validation**: All payloads validated against JSON schemas
- **Path traversal protection**: All file paths resolved and checked against allowed paths

---

## Example Session

```bash
# Frontend → Backend
{"type":"graph:execute","id":"req-1","timestamp":1700000000000,"payload":{"graphId":"single-loop","projectRoot":"/home/user/project","initialVariables":{}}}

# Backend → Frontend
{"type":"graph:started","id":"req-1","timestamp":1700000000001,"payload":{"runId":"run-1","graphId":"single-loop","entryNodes":["session-mgr"]}}
{"type":"node:started","id":"evt-1","timestamp":1700000000002,"payload":{"runId":"run-1","nodeId":"session-mgr","nodeType":"session-manager","inputValues":{},"config":{}}}
{"type":"execution:log","id":"evt-2","timestamp":1700000000003,"payload":{"runId":"run-1","entry":{"timestamp":1700000000003,"nodeId":"session-mgr","nodeType":"session-manager","message":"session: created \"feature-auth\"","level":"info"}}}
{"type":"node:completed","id":"evt-3","timestamp":1700000000010,"payload":{"runId":"run-1","nodeId":"session-mgr","outputValues":{"sessionId":"ses-123"},"executionLogEntry":{"timestamp":1700000000003,"nodeId":"session-mgr","nodeType":"session-manager","message":"session: created \"feature-auth\"","level":"info"},"durationMs":8}}
{"type":"node:started","id":"evt-4","timestamp":1700000000011,"payload":{"runId":"run-1","nodeId":"agent-sel","nodeType":"agent-selector","inputValues":{},"config":{"agent":"coder"}}}
...
{"type":"graph:completed","id":"req-1","timestamp":1700000005000,"payload":{"runId":"run-1","graphId":"single-loop","finalVariables":{},"executionLog":[...],"durationMs":5000}}
```