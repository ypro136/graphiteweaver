# Data Model: Complete Phase 1 Implementation

**Date**: 2026-12-05  
**Feature**: Complete Phase 1 Implementation

---

## Entity Definitions

### 1. Graph

**Description**: A directed graph (cyclic with breakers) defining an executable workflow. Serialized to JSON.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `string` | Yes | Unique identifier (UUID) |
| `version` | `string` | Yes | Schema version (e.g., "1.0.0") |
| `name` | `string` | Yes | Human-readable name |
| `description` | `string` | No | Optional description |
| `nodes` | `Node[]` | Yes | Array of node definitions |
| `edges` | `Edge[]` | Yes | Array of edge connections |
| `config` | `GraphConfig` | No | Graph-level configuration |
| `metadata` | `Record<string, unknown>` | No | Extensible metadata |

**Validation Rules**:
- No orphan nodes (every node reachable from entry or has `dependsOn`)
- Cycles only allowed with valid `LoopBreakerConfig` on loop-back edges
- All node IDs unique within graph
- All edge source/target references valid node IDs and port IDs
- Handle compatibility: source output type assignable to target input type

**Relationships**:
- Contains many `Node` (1:N)
- Contains many `Edge` (1:N)
- Has one `GraphConfig` (1:1 optional)

---

### 2. Node

**Description**: A typed unit of work (Agent, Tool, Control, I/O category). One of 15 fixed MVP types.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `string` | Yes | Unique within graph (UUID) |
| `type` | `NodeType` | Yes | One of 15 enum values |
| `name` | `string` | Yes | Display name |
| `position` | `{x: number, y: number}` | Yes | React Flow canvas position |
| `config` | `NodeConfig` | Yes | Type-specific configuration |
| `inputs` | `Port[]` | Yes | Input port definitions |
| `outputs` | `Port[]` | Yes | Output port definitions |
| `metadata` | `Record<string, unknown>` | No | Extensible metadata |

**NodeType Enum** (15 values):
- `prompt-engineer` — Agent: Crafts prompts for LLMs
- `planner` — Agent: Decomposes tasks into work units
- `reasoner` — Agent: Analyzes, decides, selects actions
- `coder` — Agent: Generates code via `call_coder`
- `verification` — Agent: Verifies outputs, runs tests
- `file-getter` — Tool: Reads files from filesystem
- `user-interaction` — I/O: Human input/output
- `manipulate` — Tool: Writes/edits files
- `build-run` — Tool: Builds and executes code
- `task-planner` — Control: Plans sub-task graphs
- `subagent-spawner` — Control: Delegates to subagents
- `skill-loader` — Control: Loads skills into context
- `memory-manager` — Control: Manages memory/context
- `context-manager` — Control: Manages context windows
- `human-in-the-loop` — I/O: Approval gates

**Validation Rules**:
- `type` must be one of 15 enum values
- `config` must conform to type-specific Zod schema
- `inputs`/`outputs` must match type definition in `NODE_REGISTRY`
- Position coordinates finite numbers

**Relationships**:
- Belongs to one `Graph` (N:1)
- Source/target of many `Edge` (N:M)

---

### 3. Edge

**Description**: A typed connection between node ports with conditional execution semantics.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `string` | Yes | Unique within graph (UUID) |
| `source` | `string` | Yes | Source node ID |
| `sourceHandle` | `string` | Yes | Source output port ID |
| `target` | `string` | Yes | Target node ID |
| `targetHandle` | `string` | Yes | Target input port ID |
| `condition` | `EdgeCondition` | Yes | When to traverse: `success` \| `failure` \| `retry` \| `always` |
| `contextMode` | `ContextMode` | No | Context handling: `append` \| `replace` \| `isolated` (default: `append`) |
| `loopBreaker` | `LoopBreakerConfig` | No | Required if edge creates a cycle |

**EdgeCondition Enum**:
- `success` — Traverse when source completes successfully (default)
- `failure` — Traverse when source fails
- `retry` — Traverse on retry (after failure, before giving up)
- `always` — Traverse regardless of source outcome

**ContextMode Enum**:
- `append` — Append source output to target context (default)
- `replace` — Replace target context with source output
- `isolated` — Target receives only this edge's output

**Validation Rules**:
- `source` and `target` must reference existing node IDs
- `sourceHandle` must exist in source node's `outputs`
- `targetHandle` must exist in target node's `inputs`
- Handle type compatibility: source output type → target input type
- If `loopBreaker` present, edge must be part of a cycle
- `contextMode` defaults to `append`

**Relationships**:
- Connects one source `Node` to one target `Node` (N:M via ports)

---

### 4. LoopBreakerConfig

**Description**: Guard configuration for cyclic edges preventing infinite loops.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `maxIterations` | `number` | Yes | Hard limit on loop iterations (default: 60) |
| `progressThreshold` | `number` | Yes | Min progress per iteration to avoid forced node (default: 0.1) |
| `forcedNodeType` | `ForcedNodeType` | Yes | Node to inject on soft limit: `verification` \| `call_coder` |
| `softLimit` | `number` | No | Iterations before forced node injection (default: maxIterations - 5) |
| `progressMetric` | `ProgressMetric` | No | How to measure progress (default: `outputChange`) |

**ForcedNodeType Enum**:
- `verification` — Inject verification node to check progress
- `call_coder` — Inject coder node to make progress

**ProgressMetric Enum**:
- `outputChange` — Output differs from previous iteration
- `tokenUsage` — Tokens consumed indicates progress
- `stepCount` — Steps executed indicates progress

**Validation Rules**:
- `maxIterations` ≥ 1, ≤ 1000
- `softLimit` < `maxIterations` if specified
- `progressThreshold` ≥ 0, ≤ 1
- `forcedNodeType` must be valid enum

---

### 5. GraphConfig

**Description**: Graph-level execution configuration.

**Fields**:
| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `maxParallelNodes` | `number` | No | 4 | Max concurrent node executions |
| `stepBudget` | `number` | No | 60 | Max node executions per graph run |
| `tokenBudget` | `number` | No | 300000 | Max tokens across all nodes |
| `usdBudget` | `number` | No | 1.0 | Max USD cost (Phase 2) |
| `wallClockBudget` | `number` | No | 3600 | Max wall-clock seconds |
| `checkpointInterval` | `number` | No | 1 | Checkpoint every N nodes |
| `historyFolding` | `HistoryFoldingConfig` | No | See below | Context history management |

**HistoryFoldingConfig**:
| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `strategy` | `KEEP_RECENT` \| `CONDENSE_EVERY` | No | `KEEP_RECENT` | Folding strategy |
| `keepCount` | `number` | No | 50 | Keep N recent entries (KEEP_RECENT) |
| `condenseInterval` | `number` | No | 10 | Condense every N entries (CONDENSE_EVERY) |
| `condensePrompt` | `string` | No | Built-in | Prompt for condensation |

**Validation Rules**:
- `maxParallelNodes` ≥ 1, ≤ 100
- `stepBudget` ≥ 1, ≤ 10000
- `tokenBudget` ≥ 1000, ≤ 10000000
- Budgets enforced by `BudgetController`

---

### 6. NodeConfig (Per-Type Schemas)

Each node type has a specific configuration schema defined in `NODE_REGISTRY`. Common fields:

**BaseNodeConfig**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `timeout` | `number` | No | Node execution timeout (ms) |
| `retries` | `number` | No | Retry count on failure (default: 0) |
| `requiresApproval` | `boolean` | No | HITL gate before execution (default: false) |
| `approvalTimeout` | `number` | No | HITL timeout seconds (default: 300) |
| `approvalFallback` | `retry` \| `skip` \| `fail` | No | HITL timeout action (default: `fail`) |

**Type-Specific Examples**:

*PlannerConfig*:
- `decompositionStrategy`: `sequential` \| `parallel` \| `adaptive`
- `maxWorkUnits`: `number` (default: 10)
- `requireCallCoder`: `boolean` (default: true) — CODER-FIRST enforcement

*CoderConfig*:
- `language`: `string` (e.g., "typescript", "python")
- `singleUnitPerCall`: `boolean` (default: true) — Constitution V
- `allowedPaths`: `string[]` — Filesystem allowlist

*BuildRunConfig*:
- `command`: `string` — Build/run command template
- `workingDir`: `string` — Working directory
- `timeout`: `number` — Command timeout

*HumanInTheLoopConfig*:
- `prompt`: `string` — Approval prompt message
- `timeout`: `number` — Override default approvalTimeout
- `fallback`: `retry` \| `skip` \| `fail` — Override default approvalFallback

---

### 7. Port

**Description**: Typed input/output interface for a node.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `string` | Yes | Unique within node |
| `name` | `string` | Yes | Display name |
| `type` | `PortType` | Yes | Data type |
| `required` | `boolean` | No | Whether connection required (default: true) |
| `description` | `string` | No | Human-readable description |

**PortType Enum**:
- `string` — Text data
- `number` — Numeric data
- `boolean` — Boolean data
- `object` — JSON object
- `array` — JSON array
- `any` — Any type (disable checking)
- `file` — File path reference
- `code` — Code snippet
- `prompt` — LLM prompt
- `context` — Execution context

**Handle Compatibility Rules**:
- `string` → `string`, `any`, `prompt`, `context`
- `number` → `number`, `any`
- `boolean` → `boolean`, `any`
- `object` → `object`, `any`
- `array` → `array`, `any`
- `file` → `file`, `string`, `any`
- `code` → `code`, `string`, `any`
- `prompt` → `prompt`, `string`, `any`
- `context` → `context`, `object`, `any`
- `any` → any type

---

### 8. ExecutionContext

**Description**: Per-run mutable state container passed through graph execution.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `runId` | `string` | Yes | Unique run identifier (UUID) |
| `graphId` | `string` | Yes | Graph being executed |
| `checkpointId` | `string` | No | Resumed checkpoint ID |
| `nodeOutputs` | `Map<string, unknown>` | Yes | Node ID → output value |
| `nodeStates` | `Map<string, NodeState>` | Yes | Node ID → execution state |
| `historyFolder` | `HistoryFolder` | Yes | Context history management |
| `budgetEnforcer` | `BudgetEnforcer` | Yes | Budget tracking and enforcement |
| `loopBreakers` | `LoopBreakers` | Yes | Loop iteration tracking |
| `callCoderTracker` | `CallCoderTracker` | Yes | CODER-FIRST call tracking |
| `permissionGate` | `PermissionGate` | Yes | Filesystem permission state |
| `runState` | `Map<string, unknown>` | Yes | Dynamic per-run keys (e.g., `__verification_call_count`) |
| `startTime` | `number` | Yes | Unix timestamp of run start |
| `currentNodeId` | `string` | No | Currently executing node |

**NodeState Enum**:
- `pending` — Not yet eligible
- `ready` — Dependencies met, waiting for semaphore
- `running` — Currently executing
- `completed` — Finished successfully
- `failed` — Failed (error in output)
- `waiting_approval` — HITL gate pending
- `skipped` — Skipped due to condition/fallback

---

### 9. Checkpoint

**Description**: Serialized execution state for resume capability. Stored in SQLite via LangGraph SqliteSaver.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `checkpointId` | `string` | Yes | Unique identifier (UUID) |
| `runId` | `string` | Yes | Associated run ID |
| `graphId` | `string` | Yes | Graph ID |
| `graphVersion` | `string` | Yes | Graph schema version at checkpoint |
| `executionContext` | `ExecutionContext` | Yes | Full runtime state |
| `completedNodeIds` | `string[]` | Yes | Nodes completed at checkpoint |
| `nextNodeIds` | `string[]` | Yes | Nodes eligible to run next |
| `createdAt` | `number` | Yes | Unix timestamp |
| `metadata` | `Record<string, unknown>` | No | Additional metadata |

**Storage**:
- Project: `{project}/.harness/checkpoints.db`
- Ad-hoc: `~/.harness/ad-hoc/checkpoints.db`
- Table: `checkpoints` (LangGraph SqliteSaver schema)

---

### 10. ProtocolMessage

**Description**: NDJSON message types for daemon communication. All messages have `id`, `type`, `timestamp`, `correlationId`.

**Base Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `id` | `string` | Yes | Message UUID |
| `type` | `MessageType` | Yes | Message type discriminator |
| `timestamp` | `number` | Yes | Unix ms timestamp |
| `correlationId` | `string` | No | Request correlation ID |

**MessageType Enum** (Client → Daemon):
- `graph:start` — Start graph execution
- `graph:pause` — Pause at next node boundary
- `graph:resume` — Resume from pause
- `graph:stop` — Stop execution gracefully
- `graph:step` — Execute single node (debug)
- `node:retry` — Retry failed node
- `node:approve` — Approve HITL node
- `node:reject` — Reject HITL node
- `checkpoint:restore` — Resume from checkpoint
- `config:get` — Get configuration
- `config:set` — Set configuration
- `skill:list` — List discovered skills
- `skill:sync` — Sync skill cache

**MessageType Enum** (Daemon → Client):
- `graph:started` — Execution started
- `graph:paused` — Execution paused
- `graph:resumed` — Execution resumed
- `graph:completed` — Execution completed
- `graph:failed` — Execution failed
- `graph:stopped` — Execution stopped
- `node:started` — Node execution started
- `node:completed` — Node completed
- `node:failed` — Node failed
- `node:waiting_approval` — HITL gate waiting
- `node:log` — Node log entry (string-append)
- `checkpoint:created` — Checkpoint saved
- `checkpoint:restored` — Checkpoint restored
- `error` — Protocol/daemon error
- `heartbeat` — Liveness ping

---

### 11. HistoryFolder

**Description**: Manages conversation/context history with folding strategies.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `entries` | `HistoryEntry[]` | Yes | Chronological entries |
| `strategy` | `HistoryFoldingStrategy` | Yes | Current folding strategy |
| `maxEntries` | `number` | Yes | Max before folding |

**HistoryEntry**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `nodeId` | `string` | Yes | Source node |
| `nodeType` | `NodeType` | Yes | Node type |
| `message` | `string` | Yes | String-append log message |
| `level` | `info` \| `warn` \| `error` | Yes | Log level |
| `timestamp` | `number` | Yes | Unix ms timestamp |
| `metadata` | `Record<string, unknown>` | No | Additional data |

---

### 12. BudgetEnforcer

**Description**: Tracks and enforces execution budgets.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `stepBudget` | `number` | Yes | Max steps allowed |
| `stepsUsed` | `number` | Yes | Steps consumed |
| `tokenBudget` | `number` | Yes | Max tokens allowed |
| `tokensUsed` | `number` | Yes | Tokens consumed |
| `usdBudget` | `number` | Yes | Max USD allowed |
| `usdUsed` | `number` | Yes | USD consumed |
| `wallClockBudget` | `number` | Yes | Max seconds allowed |
| `wallClockStart` | `number` | Yes | Run start timestamp |

**Methods**:
- `checkBudgets()`: Throws if any budget exceeded
- `recordStep()`: Increments step counter
- `recordTokens(n)`: Adds token usage
- `recordUsd(amount)`: Adds USD cost
- `getRemainingTime()`: Returns ms until wall-clock limit

---

### 13. LoopBreakers

**Description**: Tracks loop iterations and triggers forced node injection.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `loopCounts` | `Map<string, number>` | Yes | Loop edge ID → iteration count |
| `loopOutputs` | `Map<string, unknown[]>` | Yes | Loop edge ID → recent outputs |
| `forcedInjections` | `Map<string, number>` | Yes | Node transition → forced injection count |

**Methods**:
- `validateAtNodeTransition(fromNodeId, toNodeId)`: Returns `ForcedNodeType` or `null`
- `recordIteration(loopEdgeId, output)`: Increments counter, stores output
- `resetLoop(loopEdgeId)`: Clears counter for loop

---

### 14. CoderFirstEnforcer

**Description**: Validates CODER-FIRST compliance during execution.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `violations` | `CODERFirstViolation[]` | Yes | Recorded violations |
| `callCoderTracker` | `CallCoderTracker` | Yes | Reference to tracker |

**Methods**:
- `validatePlannerOutput(nodeId, workUnits)`: Checks for `call_coder` in multi-unit output
- `recordViolation(violation)`: Logs violation, returns forced node decision
- `getViolations()`: Returns all violations

---

### 15. CallCoderTracker

**Description**: Tracks `call_coder` invocations for single-unit enforcement.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `callCount` | `number` | Yes | Total calls in current decomposition |
| `workUnitCount` | `number` | Yes | Work units in current decomposition |
| `violations` | `number` | Yes | Single-unit violations |

**Methods**:
- `startDecomposition(unitCount)`: Begins tracking
- `recordCall()`: Increments call count
- `endDecomposition()`: Validates 1:1 ratio, returns violations

---

### 16. PermissionGate

**Description**: Filesystem access control with allow/deny rules.

**Fields**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `rules` | `PermissionRule[]` | Yes | Ordered rules (first-match-wins) |
| `subagentRestriction` | `boolean` | Yes | Subagents inherit restricted rules |

**PermissionRule**:
| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `action` | `allow` \| `deny` | Yes | Allow or deny |
| `pathPattern` | `string` | Yes | Glob pattern (e.g., `src/**`, `!src/secrets/**`) |
| `operations` | `string[]` | Yes | Operations: `read`, `write`, `delete`, `execute` |

**Methods**:
- `checkAccess(path, operation)`: Returns `allowed` \| `denied`

---

## State Transitions

### Graph Execution Lifecycle

```
IDLE → STARTING → RUNNING → [PAUSED ↔ RUNNING] → COMPLETED/FAILED/STOPPED
                    ↓
              CHECKPOINTING (periodic)
```

### Node Execution Lifecycle

```
PENDING → READY → RUNNING → COMPLETED/FAILED/WAITING_APPROVAL
                              ↓
                         (if WAITING_APPROVAL)
                              ↓
                        APPROVED/REJECTED/TIMEOUT
                              ↓
                        RUNNING → COMPLETED/FAILED
```

### Checkpoint Lifecycle

```
CREATED → STORED → [RESTORED] → RESUMED
```

### Loop Breaker Lifecycle

```
ITERATION_1 → ... → ITERATION_N (soft limit) → FORCED_NODE_INJECTED → CONTINUE
                                                                ↓
                                                         ITERATION_N+1...HARD_LIMIT → HALT
```

---

## Serialization Formats

| Entity | Format | Location |
|--------|--------|----------|
| Graph | JSON | `.json` files, `graphs/` |
| Checkpoint | SQLite (LangGraph) | `{project}/.harness/checkpoints.db` |
| Config | TOML | `config.yaml` (global/project) |
| Protocol | NDJSON | stdin/stdout |
| Skill | Markdown + frontmatter | 7 discovery paths |

---

## Versioning & Migration

- Graph schema version in `Graph.version` (semver)
- Migrations: forward-only, auto-applied on load via `GraphValidator.migrate()`
- Checkpoint compatibility: `graphVersion` stored in checkpoint; migration on restore
- `@harness/shared` version bump: MINOR for additive schema, MAJOR for breaking