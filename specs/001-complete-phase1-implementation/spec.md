# Feature Specification: Complete Phase 1 Implementation

**Feature Branch**: `001-complete-phase1-implementation`

**Created**: 2026-12-05

**Status**: Draft

**Input**: User description: Design critique identifying 12 CRITICAL gaps blocking GraphiteWeaver from being a functional product. The project has exceptional specifications but ~40% implementation completeness. Critical gaps include: missing NDJSON stdio transport (Constitution VII violation), 9/10 CLI command groups as stubs, checkpoint resume not wired, maxParallelNodes not enforced, CODER-FIRST/LoopBreaker forced node injection not implemented, handle compatibility validation missing, graph migration not integrated, HITL protocol not connected, backend protocol handlers as stubs, subgraph execution incomplete, extended flow using duplicate node types, and no automated acceptance tests.

## User Scenarios & Testing

### User Story 1 - Execute Graphs via CLI (Priority: P1)

As a developer, I want to run graph workflows from the command line so that I can automate and script graph execution without a GUI.

**Why this priority**: CLI is the primary interface for automation, CI/CD, and headless operation. Without it, the product cannot be used in production workflows.

**Independent Test**: Can be fully tested by running `harness run --graph core-flow.json` and observing successful execution with proper NDJSON output, delivering a complete graph execution from start to finish.

**Acceptance Scenarios**:
1. **Given** a valid graph file (core-flow.json), **When** user runs `harness run --graph core-flow.json`, **Then** the graph executes to completion and outputs NDJSON protocol messages to stdout
2. **Given** a graph with checkpoints, **When** user runs `harness run --graph core-flow.json --resume <checkpoint-id>`, **Then** execution resumes from the checkpoint with restored state
3. **Given** an invalid graph, **When** user runs `harness run --graph invalid.json`, **Then** the CLI exits with non-zero code and displays validation errors
4. **Given** a long-running graph, **When** user presses Ctrl+C, **Then** the CLI sends `graph:stop` and gracefully shuts down

---

### User Story 2 - Execute Graphs via Frontend (Priority: P1)

As a developer, I want to visually design and execute graphs in a web-based editor so that I can iterate on agent workflows interactively.

**Why this priority**: The visual editor is the primary interface for graph authoring and debugging. It must connect to the same backend as the CLI.

**Independent Test**: Can be fully tested by opening the frontend, loading core-flow.json, clicking "Run", and observing real-time node status updates, execution logs, and final results in the UI.

**Acceptance Scenarios**:
1. **Given** the frontend is running and connected to the daemon, **When** user loads core-flow.json and clicks Run, **Then** the graph executes with real-time visual feedback on node states (pending/running/complete/failed)
2. **Given** a running graph, **When** user clicks Pause, **Then** execution pauses at the next node boundary and UI shows paused state
3. **Given** a paused graph, **When** user clicks Resume, **Then** execution continues from the pause point
4. **Given** a node requires human approval (HITL), **When** execution reaches that node, **Then** the UI displays an approval dialog and waits for user input

---

### User Story 3 - Graph Validation and Migration (Priority: P2)

As a developer, I want graphs to be validated on load/save with automatic migration so that version drift doesn't break execution.

**Why this priority**: Graph schema evolution is inevitable. Without validation and migration, users lose work or face cryptic errors.

**Independent Test**: Can be tested by loading a v1.0 graph file into a v1.1 system and observing automatic migration with user notification.

**Acceptance Scenarios**:
1. **Given** a graph file with an older schema version, **When** user loads it in the frontend or CLI, **Then** the system auto-migrates to current schema and shows a toast/notification
2. **Given** a graph with invalid handle connections (type mismatch), **When** user saves or runs the graph, **Then** validation fails with specific error messages identifying the incompatible edges
3. **Given** a graph with missing required node config, **When** user attempts to run, **Then** validation catches the issue before execution starts

---

### User Story 4 - Parallel Execution with Resource Limits (Priority: P2)

As a developer, I want the system to respect maxParallelNodes configuration so that resource usage stays bounded.

**Why this priority**: Unbounded parallelism causes OOM kills, API rate limits, and system instability. The default of 4 must be enforced.

**Independent Test**: Can be tested by creating a graph with 10 independent nodes and verifying only 4 run concurrently.

**Acceptance Scenarios**:
1. **Given** a graph with 10 fan-out nodes and config maxParallelNodes=4, **When** graph executes, **Then** no more than 4 nodes run simultaneously
2. **Given** maxParallelNodes=1 in config, **When** graph with parallel branches executes, **Then** nodes execute sequentially
3. **Given** a synchronization barrier (join node), **When** all parallel branches complete, **Then** the join node executes exactly once

---

### User Story 5 - Constitution Enforcement: CODER-FIRST and Loop Breakers (Priority: P1)

As a developer, I want the runtime to enforce Constitution V (CODER-FIRST) and Constitution VIII (Loop Breakers) so that architectural principles are not optional.

**Why this priority**: These are "MUST" requirements in the Constitution. Violations should fail execution, not just warn.

**Independent Test**: Can be tested by creating a graph that violates CODER-FIRST (e.g., planner decomposing into multiple units without call_coder) and verifying execution fails.

**Acceptance Scenarios**:
1. **Given** a graph where a planner node outputs multiple work units without call_coder, **When** execution reaches that node, **Then** the system injects a forced `call_coder` node and logs the violation
2. **Given** a loop that exceeds maxIterations without progress, **When** the loop breaker triggers, **Then** the system injects the forced verification node and pauses for approval
3. **Given** a loop that exceeds hard maxIterations, **When** the limit is reached, **Then** execution halts with a clear error message

---

### User Story 6 - Checkpoint Persistence and Resume (Priority: P1)

As a developer, I want execution state to be checkpointed and resumable so that long-running workflows survive interruptions.

**Why this priority**: Without checkpoints, any failure or restart loses all progress. This is essential for production use.

**Independent Test**: Can be tested by running a graph, killing the process mid-execution, restarting with --resume, and verifying continuation from the last checkpoint.

**Acceptance Scenarios**:
1. **Given** a running graph with checkpointing enabled, **When** the process is terminated, **Then** checkpoints are saved to SQLite with full state (HistoryFolder, BudgetEnforcer, LoopBreakers, CallCoderTracker)
2. **Given** a checkpoint exists, **When** user runs `harness run --resume <id>`, **Then** execution restores all runtime state and continues from the next node
3. **Given** a checkpoint from an older graph version, **When** resuming after migration, **Then** state is correctly migrated and execution proceeds

---

### User Story 7 - Subgraph Execution with Isolation (Priority: P2)

As a developer, I want to compose graphs as reusable subgraphs with isolated checkpoints and explicit I/O mapping so that complex workflows are maintainable.

**Why this priority**: Subgraphs enable modularity and reuse. Without them, graphs become monolithic and unmaintainable.

**Independent Test**: Can be tested by creating a parent graph that calls a subgraph, passing inputs, and verifying outputs map correctly with isolated checkpoint.

**Acceptance Scenarios**:
1. **Given** a parent graph with a subgraph node, **When** execution enters the subgraph, **Then** a new isolated checkpoint context is created
2. **Given** a subgraph with defined input/output ports, **When** the parent passes data, **Then** inputs are mapped to subgraph ports and outputs are mapped back
3. **Given** a subgraph failure, **When** error handling is configured, **Then** the parent can catch and handle the error per conditional edge semantics

---

### User Story 8 - Human-in-the-Loop (HITL) Approval Flow (Priority: P2)

As a developer, I want nodes to request human approval with timeout handling so that sensitive operations are gated.

**Why this priority**: Production systems need human gates for destructive operations, cost control, and compliance.

**Acceptance Scenarios**:
1. **Given** a node configured with `requiresApproval: true`, **When** execution reaches that node, **Then** the system emits `node:waiting_approval` and pauses
2. **Given** a pending approval, **When** user approves via CLI or frontend, **Then** execution continues with the approved parameters
3. **Given** a pending approval, **When** the timeout expires, **Then** the system executes the configured fallback (retry/skip/fail)

---

### User Story 9 - Automated Acceptance Tests (Priority: P2)

As a developer, I want automated tests for core-flow and extended-flow so that regressions are caught in CI.

**Why this priority**: Without automated tests, the 15-node extended flow and core flow cannot be verified consistently.

**Acceptance Scenarios**:
1. **Given** the test suite, **When** CI runs, **Then** core-flow.json executes successfully with all 15 node types
2. **Given** the test suite, **When** CI runs, **Then** extended-flow.json executes successfully using each of 15 node types exactly once
3. **Given** a regression in graph execution, **When** CI runs, **Then** the test fails and blocks merge

---

### Edge Cases

- What happens when a graph contains cycles without loop breakers? → Validation should reject at load time
- How does system handle daemon crash mid-execution? → Checkpoints must survive; resume must work after daemon restart
- What happens when maxParallelNodes is set to 0 or negative? → Config validation should reject with clear error
- How does system handle corrupted checkpoint data? → Resume should fail gracefully with option to start fresh
- What happens when a forced node (call_coder/verification) itself fails? → Should not create infinite forced-node loops; max 1 forced injection per transition
- How does frontend handle daemon disconnection? → Should show connection status and queue commands for replay on reconnect

## Requirements

### Functional Requirements

- **FR-001**: System MUST implement NDJSON-over-stdio transport for all frontend/backend/CLI communication per Constitution VII
- **FR-002**: CLI MUST implement all 11 command groups: `run`, `graph`, `project`, `config`, `skill`, `checkpoint`, `daemon`, `doctor`, `repl`, `agent`, `version`
- **FR-003**: System MUST support checkpoint save/load/resume via both CLI (`--resume`) and frontend (resume UI)
- **FR-004**: System MUST enforce `maxParallelNodes` (default: 4) during graph execution with synchronization barriers
- **FR-005**: System MUST enforce CODER-FIRST principle: violations trigger forced `call_coder` node injection and continue execution; fail only if forced node fails or violation recurs (max 1 forced injection per transition); log violations prominently
- **FR-006**: System MUST enforce Loop Breakers: forced `verification` node injection on soft limit, execution halt on hard limit
- **FR-007**: System MUST validate handle compatibility (source output type → target input type) on graph load/save/run
- **FR-008**: System MUST auto-migrate graphs on load with user notification (toast in frontend, message in CLI)
- **FR-009**: System MUST connect HITL protocol: `node:waiting_approval` events handled in frontend UI and CLI; default approval timeout 300s with `fail` fallback (overridable per-node via `approvalTimeout`/`approvalFallback`)
- **FR-010**: Backend protocol handlers MUST implement: `graph:step`, `node:retry`, `graph:pause`, `graph:resume`, `graph:stop`
- **FR-011**: Subgraph execution MUST support: isolated checkpoints, input/output port mapping, error propagation
- **FR-012**: Extended flow graph MUST use each of 15 node types exactly once (no duplicates)
- **FR-013**: System MUST persist HistoryFolder, BudgetEnforcer, LoopBreakers, CallCoderTracker, PermissionGate state to checkpoints
- **FR-014**: System MUST provide real-time CODER-FIRST validation during Planner decomposition (not just at end)
- **FR-015**: GraphValidator MUST integrate into frontend save/load and CLI run paths
- **FR-016**: HITL timeout handling MUST use proper async futures/promises (not `asyncio.sleep(0.1)` stub)
- **FR-017**: Zod schema validation MUST NOT use internal `_def` access; use public API
- **FR-018**: Automated acceptance tests MUST exist for core-flow.json and extended-flow.json in CI
- **FR-019**: Skill discovery MUST use exactly 7 paths across frontend, backend, and spec
- **FR-020**: Daemon MUST gracefully cancel execution tasks on `graph:stop` with no orphaned tasks

### Key Entities

- **Graph**: A directed acyclic (or cyclic with breakers) workflow definition containing nodes, edges, and metadata
- **Node**: A typed unit of work (agent, tool, control, IO) with input/output handles, config, and simulator/executor
- **Edge**: A typed connection between node handles with condition (success/failure/retry/always) and context mode
- **Checkpoint**: A serialized execution state including node outputs, history, budgets, loop counters, and runtime trackers
- **ExecutionContext**: Per-run state container carrying node outputs, budgets, history folder, and dynamic run-state keys
- **ProtocolMessage**: NDJSON message types for daemon communication (graph:started, node:started, node:completed, node:waiting_approval, graph:completed, etc.)
- **LoopBreakerConfig**: Per-loop-edge configuration with maxIterations, progressThreshold, forcedNodeType
- **CODERFirstViolation**: Record of a CODER-FIRST violation with node ID, expected vs actual call_coder usage

## Success Criteria

### Measurable Outcomes

- **SC-001**: Developer can execute `harness run --graph core-flow.json` and observe successful completion with NDJSON output within 30 seconds
- **SC-002**: Developer can execute `harness run --graph extended-flow.json --resume <id>` and resume from any checkpoint with full state restoration
- **SC-003**: Frontend loads, runs, pauses, resumes, and displays real-time status for core-flow.json and extended-flow.json
- **SC-004**: Graph with 10 parallel nodes respects maxParallelNodes=4 (only 4 concurrent) and maxParallelNodes=1 (sequential)
- **SC-005**: CODER-FIRST violation in a test graph causes forced call_coder injection and visible warning in logs
- **SC-006**: Loop exceeding soft limit triggers forced verification node; loop exceeding hard limit halts execution
- **SC-007**: Handle type mismatch (e.g., string output → number input) caught at graph load with specific error message
- **SC-008**: Loading v1.0 graph in v1.1 system shows migration toast/notification and executes correctly
- **SC-009**: HITL node pauses execution; frontend shows approval dialog; CLI shows prompt; approval continues execution
- **SC-010**: Subgraph executes with isolated checkpoint; inputs map in; outputs map out; parent continues on success
- **SC-011**: CI pipeline runs automated tests for core-flow and extended-flow; passes on main branch
- **SC-012**: Daemon shutdown (SIGTERM) cancels all execution tasks within 5 seconds with no orphaned processes
- **SC-013**: All 11 CLI command groups functional with help text and basic operations (list, create, delete where applicable)
- **SC-014**: Skill discovery returns exactly 7 paths in frontend, backend, and spec documentation

## Assumptions

- Target users are developers building LLM agent workflows; they have Node.js 20+, Python 3.11+, and Git installed
- Phase 1 uses string-append simulation (no real LLM calls); Phase 2 will add LLM provider abstraction
- The daemon runs as a local child process spawned by CLI/frontend via stdio; no remote/network daemon in Phase 1
- Graph files are JSON conforming to the graph-schema.md specification
- Checkpoint storage uses SQLite via LangGraph's SqliteSaver; file location configurable via config; ad-hoc executions (without `--project`) use `~/.harness/ad-hoc/checkpoints.db` with generated session IDs
- Frontend is a React + TypeScript + React Flow application served via Vite; communicates with daemon via stdio in all modes (Electron/Tauri directly; browser dev mode via a local stdio↔WebSocket bridge proxy)
- Configuration follows config-schema.md with TOML files; CLI config command manages user/project/global configs
- PermissionGate uses a simple allowlist/denylist for file system paths; no sandboxing in Phase 1 (planned for Phase 2)
- The 15 node types are fixed per nodes.md; no dynamic node type registration in Phase 1

## Clarifications

### Session 2026-12-05

- Q: The specification states "CLI MUST implement all 10 command groups" (FR-002) but then lists 11 items: `run`, `graph`, `project`, `config`, `skill`, `checkpoint`, `daemon`, `doctor`, `repl`, `agent`, `version`. Which is correct — 10 groups (with one being a subcommand of another), or 11 distinct groups? → A: 11 command groups — each listed item is a distinct command group; `version` group handles `harness version`, `harness version check`, `harness version upgrade`
- Q: The spec states the frontend "communicates with daemon via stdio in Electron/Tauri or WebSocket in browser dev mode" (Assumption 7). However, Constitution VII mandates "NDJSON over stdin/stdout" exclusively. Should browser dev mode also use stdio (via a local proxy/bridge), or is WebSocket an accepted exception for development? → A: Browser dev mode uses stdio via a local bridge/proxy (single canonical transport: NDJSON over stdio everywhere)
- Q: Constitution VIII states checkpoints are stored per-project at `{project}/.harness/checkpoints.db`. The CLI `run` command can execute arbitrary graph files without an explicit project context. Where should checkpoints be stored for ad-hoc executions? → A: Ad-hoc executions use a global default checkpoint store at `~/.harness/ad-hoc/checkpoints.db` with generated session IDs; `--resume` works by ID; optional `--project` links to project store
- Q: FR-009 and FR-016 require HITL protocol with timeout handling using proper async futures. What is the default approval timeout, and what is the default fallback action when timeout expires (retry/skip/fail)? → A: Default timeout: 300s (5 min); Default fallback: `fail`; Both overridable per-node via `approvalTimeout` and `approvalFallback` config
- Q: FR-005 states "CODER-FIRST principle: violations trigger forced `call_coder` node injection and execution failure if unresolved." Should a CODER-FIRST violation immediately fail the entire graph execution, or should it inject the forced node and continue (with failure only if the forced node also fails)? → A: Inject forced `call_coder` node and continue execution; only fail the graph if the forced node itself fails or the violation recurs (max 1 forced injection per node transition); log all violations prominently