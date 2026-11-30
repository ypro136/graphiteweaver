# Feature Specification: Phase 1 Harness Implementation

**Feature Branch**: `001-phase1-harness-implementation`

**Created**: 2025-11-23

**Status**: Draft

**Input**: User description: "use plan and SPEC"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Design Graph Visually in Editor (Priority: P1)

A developer opens the harness frontend, creates a new project, and uses the React Flow node-graph editor to design a visual architecture by dragging 15 typed node types onto the canvas, connecting them with conditional edges (success/failure/retry/always), and configuring each node via type-specific configuration panels.

**Why this priority**: This is the core "graph-first" promise — the primary interface for defining executable architectures. Without a working editor, no graphs can be created or executed.

**Independent Test**: Can be fully tested by opening the frontend, creating a graph with all 15 node types, connecting them with conditional edges, configuring each node, saving the graph to JSON, and reloading it — all without any backend running.

**Acceptance Scenarios**:

1. **Given** the frontend is running, **When** the user creates a new graph, **Then** the editor shows an empty canvas with a node palette containing all 15 node types grouped by category (Agent, Tool, Control, I/O)
2. **Given** the node palette, **When** the user drags a "reasoner" node onto the canvas, **Then** the node appears with correct icon, label, input/output handles, and default configuration
3. **Given** two nodes on canvas, **When** the user connects an output handle to an input handle, **Then** an edge is created with condition selector (success/failure/retry/always) defaulting to "success"
4. **Given** a node on canvas, **When** the user clicks it, **Then** a properties panel opens showing all configuration fields for that node type with validation
5. **Given** a completed graph, **When** the user clicks "Save", **Then** the graph serializes to React Flow-compatible JSON with all nodes, edges, viewport, and metadata

---

### User Story 2 - Execute Graph with String-Append Simulation (Priority: P1)

A developer hits "Run" on a designed graph, the frontend spawns the Python backend daemon via NDJSON protocol, the backend executes the graph node-by-node using Phase 1 simulators, and the execution log streams back showing deterministic string-append messages for each node.

**Why this priority**: This validates the entire graph execution engine — conditional branching, loop-back logic, state management, subagent delegation, context isolation, human-in-the-loop interrupts, and checkpointing — before any LLM integration.

**Independent Test**: Can be fully tested by running the Core Flow acceptance test graph and verifying the exact execution log matches the expected string-append sequence.

**Acceptance Scenarios**:

1. **Given** a valid graph with entry points, **When** the user clicks "Run" with a test prompt, **Then** the frontend spawns the backend daemon, sends `graph:execute`, and receives `graph:started` with a runId
2. **Given** a running graph, **When** each node executes, **Then** the backend sends `node:started`, `execution:log` (with string-append message), and `node:completed` in sequence
3. **Given** the Core Flow graph (Prompt Engineer → Planner → Reasoner → Coder → Verification with loop-back on failure), **When** the graph runs, **Then** the execution log shows exactly: `prompt engineer(user prompt + Q&A) + planner produced a plan + reasoner reasoned + coder called + verification first fail + reasoner reasoned + coder called + verification verified`
4. **Given** a verification node fails, **When** the conditional "failure" edge is traversed, **Then** the reasoner node re-executes and the loop continues until verification passes
5. **Given** a human-in-the-loop node, **When** it executes, **Then** the backend sends `node:waiting_approval`, the frontend shows an approval dialog, and on user approval sends `node:approve` to continue

---

### User Story 3 - Run Extended Flow with All 15 Node Types (Priority: P1)

A developer creates a comprehensive graph using all 15 MVP node types, executes it, and verifies the execution log includes traces from every node type in the correct order demonstrating fan-out, subagent spawning, skill loading, memory management, context management, and checkpointing.

**Why this priority**: This proves the full node registry works end-to-end and all node simulators produce correct string-append output.

**Independent Test**: Can be fully tested by creating the Extended Flow graph from the SPEC, running it, and verifying the log contains all expected messages.

**Acceptance Scenarios**:

1. **Given** the Extended Flow graph with all 15 nodes, **When** the graph executes, **Then** the log includes: session creation, agent selection, prompt engineering, task planning, repo mapping, context management, memory loading, skill loading, reasoning, subagent spawning, subagent report, coder call, file getter read, manipulate write, code executor bash, lint/test run, git commit, verification fail, human-in-the-loop approval, checkpoint save, and final verification pass
2. **Given** parallel reasoner nodes via `dependsOn` fan-out, **When** the planner completes, **Then** all dependent reasoners execute in parallel (up to `maxParallelNodes`)
3. **Given** a subagent spawner in async mode, **When** it spawns a subagent, **Then** the parent continues while the subagent runs independently and reports back via context

---

### User Story 4 - Manage Projects, Graphs, and Configuration via CLI (Priority: P2)

A developer uses the `harness` CLI to create projects, manage graphs, configure providers/models/budgets, discover skills, and control the daemon — enabling automation and CI/CD integration.

**Why this priority**: The CLI is the secondary interface for automation, CI/CD, and headless operation. Core graph execution works via the editor, but CLI enables scripting.

**Independent Test**: Can be fully tested by running CLI commands against a running daemon and verifying correct JSON/human output.

**Acceptance Scenarios**:

1. **Given** the CLI is installed, **When** the user runs `harness project create my-app ~/projects/my-app`, **Then** a project directory is created with `.harness/` structure and default graph
2. **Given** a project, **When** the user runs `harness run --graph planner "Add user auth"`, **Then** the graph executes and returns success with execution log
3. **Given** a running execution, **When** the user runs `harness checkpoint list`, **Then** all checkpoints for the graph are listed with timestamps and metadata
4. **Given** a config change needed, **When** the user runs `harness config set roles.reasoning anthropic/claude-3.5-sonnet`, **Then** the global config is updated and validated

---

### User Story 5 - Built-in Graphs Work Out of the Box (Priority: P2)

A developer runs `harness run "task"` without creating a custom graph, and the harness falls back to the Single-Loop graph (or Planner graph if `HARNESS_PLANNER=1`) which executes successfully for simple and complex tasks respectively.

**Why this priority**: Built-in graphs provide immediate value without requiring graph design. They are predefined node graphs that ship with the harness.

**Independent Test**: Can be fully tested by running the CLI with no project graph and verifying the correct built-in graph executes.

**Acceptance Scenarios**:

1. **Given** no project graph exists, **When** the user runs `harness run "Fix typo in README"`, **Then** the Single-Loop graph executes with nodes: PromptEngineer → Planner → Reasoner → Coder → Verification (loop-back on failure) → FileGetter → Manipulate → BuildRun → Verification → Checkpoint (uses HumanInTheLoop for approval gates)
2. **Given** `HARNESS_PLANNER=1` and no project graph, **When** the user runs `harness run "Implement user dashboard"`, **Then** the Planner graph executes Phase 1 (PromptEngineer → TaskPlanner → Planner → MemoryManager → SubagentSpawner) then Phase 2 (per-step planner-step-subgraph execution with HumanInTheLoop audit)

---

### Edge Cases

- What happens when a graph has cycles without proper retry guards? → Validation rejects at save time; runtime enforces max 3 retries
- What happens when the backend daemon crashes mid-execution? → Frontend detects via heartbeat, offers to resume from last checkpoint
- What happens when a node times out? → Node status becomes "failed", conditional "failure" edges traverse, human-in-the-loop can approve retry
- What happens when project config conflicts with global config? → Project config takes precedence per explicit precedence rules
- What happens when a skill is not found in any of the 7 discovery paths? → Skill loader returns error, graph execution fails at that node
- What happens when a subagent exceeds its timeout? → Subagent report returns "failed" status, parent graph handles via conditional edges
- What happens when NDJSON message is malformed? → Protocol validation rejects with `INVALID_MESSAGE` error code

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST provide a React Flow-based visual node-graph editor with 15 typed node types (Prompt Engineer, Planner, Reasoner, Coder, Verification, File Getter, User Interaction, Manipulate, Build/Run, Task Planner, Subagent Spawner, Skill Loader, Memory Manager, Context Manager, Human-in-the-Loop)
- **FR-002**: System MUST support conditional edges with four conditions: success, failure, retry, always — controlling control flow based on node execution status
- **FR-003**: System MUST support implicit parallel fan-out via `dependsOn` node property — nodes with satisfied dependencies execute in parallel up to `maxParallelNodes` (config: `execution.maxParallelNodes`, default 4). Synchronization barrier: all parallel branches must complete before downstream nodes with `dependsOn` referencing multiple parallel nodes can execute
- **FR-004**: System MUST serialize graphs to React Flow-compatible JSON with nodes, edges, viewport, metadata, version history, and global config
- **FR-005**: System MUST execute graphs via a Python LangGraph backend daemon communicating over NDJSON on stdin/stdout
- **FR-006**: System MUST implement Phase 1 string-append simulation for all 15 node types — each node appends a deterministic string to the execution log instead of calling LLMs
- **FR-007**: System MUST pass the Core Flow acceptance test: Prompt Engineer → Planner → Reasoner → Coder → Verification (loop back on fail) produces exact log: `prompt engineer(user prompt + Q&A) + planner produced a plan + reasoner reasoned + coder called + verification first fail + reasoner reasoned + coder called + verification verified`
- **FR-008**: System MUST pass the Extended Flow acceptance test: comprehensive graph with all 15 nodes produces log containing all 15 node string-append messages in correct order
- **FR-009**: System MUST provide SQLite checkpointing via LangGraph — every node execution creates a checkpoint at `{project}/.harness/checkpoints.db`, graphs resume exactly from interruption points; checkpoints survive daemon restarts; graph version migration preserves checkpoint compatibility
- **FR-010**: System MUST support subgraphs — a node can reference a subgraph definition with input/output mapping, executing as a nested workflow. Subgraph execution provides: (1) context isolation — subgraph receives only mapped inputs, parent context unchanged; (2) checkpoint isolation — subgraph checkpoints stored under separate namespace/key prefix, independent of parent; (3) error propagation — subgraph failure maps to parent node failure, triggering conditional "failure" edges; subgraph timeout triggers parent conditional edges; (4) output mapping — subgraph outputs mapped to parent node output ports per mapping definition
- **FR-011**: System MUST implement Human-in-the-Loop nodes that pause execution, present approval dialog (UI) or prompt (CLI), and resume on approve/deny/modify. HITL behavior: (1) timeout — configurable via `hitl.timeoutSeconds` (default 300s), on timeout node status becomes "failed" and conditional "failure" edges traverse; (2) deny — node status "failed", conditional "failure" edges traverse; (3) modify — user provides updated node config, node re-executes with new config from same input; (4) approve — node continues with current config, status "completed"
- **FR-012**: System MUST provide a TypeScript CLI (`harness`) with commands: run, graph, project, config, skill, agent, checkpoint, daemon, doctor, repl, version
- **FR-013**: System MUST load configuration with precedence: defaults → global (`~/.config/harness/config.yaml`) → project (`{project}/.harness/config.yaml`) → environment (`HARNESS_*`)
- **FR-014**: System MUST discover skills from 7 paths: `~/.claude/skills`, `~/.config/opencode/skills`, `~/.config/harness/skills`, `{project}/.claude/skills`, `{project}/.opencode/skills`, `{project}/.harness/skills`, `{project}/.config/harness/skills`. Skill name conflicts resolved by path precedence (first match wins): project paths override global paths; within same scope, order as listed above
- **FR-015**: System MUST support progressive skill disclosure — frontmatter loads first, full content on demand, cached by mtime
- **FR-016**: System MUST define all types in `packages/shared` (TypeScript) as single source of truth for frontend, backend, CLI, and graph-executor
- **FR-017**: System MUST validate graphs structurally: no orphan nodes, no cycles in `dependsOn`, valid node types, valid edge references, handle compatibility, entry points exist
- **FR-018**: System MUST provide built-in graphs: `single-loop` (minimal), `planner` (two-phase with subgraph), and `planner-step-subgraph` (per-step executor)
- **FR-019**: System MUST enforce CODER-FIRST policy in simulation: every file write operation MUST originate from a CoderNode `call_coder` output (verified by CoderFirstEnforcer); ReasonerNode direct file writes are rejected; single-unit-per-call sizing enforced by Planner during decomposition (tracked via CallCoderTracker)
- **FR-020**: System MUST enforce deterministic loop breakers via config-driven guards: max retries (config: `loopBreakers.maxRetries`, default 3), tool repetition guard (config: `loopBreakers.maxSameToolWithoutVerify`, default 3), success without verification guard (config: `loopBreakers.maxSuccessWithoutVerify`, default 5), read-before-edit gate (config: `loopBreakers.requireReadBeforeEdit`, default true), anti-read rules (config: `loopBreakers.antiReadEnabled`, default true)
- **FR-021**: System MUST support filesystem permission gates: declarative allow/deny rules (config: `permissions.rules[]`), first-match-wins evaluation, subagent restriction (config: `permissions.subagentRestriction`, default true). PermissionRule schema: `{ action: "read"|"write"|"execute"|"delete", path: "glob-pattern", allow: boolean, subagentAllowed?: boolean }`. Example: `{ "action": "write", "path": "**/*.py", "allow": true, "subagentAllowed": false }`
- **FR-022**: System MUST implement history folding: KEEP_RECENT (config: `history.keepRecent`, default 24), CONDENSE_EVERY (config: `history.condenseEvery`, default 16)
- **FR-023**: System MUST implement token budgets: MAX_TOKENS_PER_PROMPT (config: `budgets.maxTokensPerPrompt`, default 32768), MAX_TOKENS_PER_TASK (config: `budgets.maxTokensPerTask`, default 300000)
- **FR-024**: System MUST implement budget limits: MAX_STEPS_PER_TASK (config: `budgets.maxStepsPerTask`, default 60), MAX_USD_PER_TASK (config: `budgets.maxUsdPerTask`, default 1.00), MAX_WALLCLOCK_S (config: `budgets.maxWallClockSeconds`, default 3600)
- **FR-025**: System MUST support graph versioning with migration — auto-migrate on load, preserve version history

### Key Entities

- **Graph**: Executable visual architecture definition (nodes, edges, config, metadata, version)
- **Node**: Typed processing unit with input/output ports, configuration, and execution logic (15 types)
- **Edge**: Connection between nodes with condition (success/failure/retry/always) and data type
- **Project**: Workspace with `.harness/` directory containing graph.json, config.yaml, AGENTS.md, plan.md, checkpoints
- **Execution Run**: Single graph execution instance with runId, variables, log, checkpoints, status
- **Checkpoint**: Serialized LangGraph state at a node boundary enabling resume
- **Skill**: Domain knowledge module with frontmatter and content, discoverable from 7 paths
- **Agent Config**: Named LLM configuration (model, prompt, tools, permissions, sandbox) referenced by nodes
- **Configuration**: Hierarchical settings (providers, roles, budgets, agents, skills, MCP, plugins, sandbox, CLI)

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Core Flow acceptance test passes — exact log match for 5-node loop-back graph
- **SC-002**: Extended Flow acceptance test passes — all 15 node types produce correct string-append messages in sequence
- **SC-003**: Graph editor loads, allows creation of graphs with all 15 node types, conditional edges, and `dependsOn` fan-out — saves/loads JSON without data loss
- **SC-004**: Backend daemon starts, accepts NDJSON connections, executes graphs, streams logs, and checkpoints every node
- **SC-005**: CLI executes all commands successfully: project create/run, graph list/create/edit/validate, config get/set/validate, skill list/load, checkpoint list/restore
- **SC-006**: Built-in graphs (`single-loop`, `planner`) execute successfully via CLI with no custom graph
- **SC-007**: Graph validation catches structural errors (orphans, cycles, invalid handles) at save time
- **SC-008**: Checkpoint resume restores exact execution state — graph continues from interrupted node
- **SC-009**: Human-in-the-loop pauses execution, shows approval dialog, resumes on user decision
- **SC-010**: Parallel fan-out executes dependent nodes concurrently (verified by timestamps in log)
- **SC-011**: All TypeScript packages pass `tsc --noEmit`, all Python packages pass `mypy` strict and `ruff`
- **SC-012**: Unit tests pass for shared, graph-executor, cli, frontend, backend packages
- **SC-013**: Configuration precedence works — project overrides global, env overrides both
- **SC-014**: Skill discovery finds skills in all 7 paths, progressive disclosure loads frontmatter then full content
- **SC-015**: Subgraph execution transfers input/output correctly via mapping

## Clarifications

### Session 2025-11-23

- Q: Where should the SQLite checkpoint database be stored — globally at `~/.config/harness/checkpoints.db` (per constitution) or per-project at `{project}/.harness/checkpoints.db` (per spec FR-009)? → A: Per-project: `{project}/.harness/checkpoints.db` (isolated per project)
- Q: The built-in graphs (`single-loop.json`, `planner.json`) in `plan.md` reference node types not in the 15 MVP list: `session-manager`, `agent-selector`, `git-integration`, `code-executor`, `linter-test-runner`, `audit-phase`, `checkpoint-resume`. Should Phase 1 implement these additional node types, or only the 15 MVP types from SPEC/nodes.md? → A: Only 15 MVP types — built-in graphs updated in SPEC/graph-schema.md to use only these
- Q: Should the Phase 1 graph editor be a web app (served via Vite dev server, accessible in browser) or a desktop app (Electron/Tauri wrapper)? → A: Both — web app for Phase 1, desktop wrapper added in Phase 2
- Q: The protocol spec says "each line = complete JSON message" with LF line endings. Should the backend also support streaming partial JSON (for large responses) or is strict line-delimited JSON sufficient for Phase 1? → A: Strict line-delimited JSON only — sufficient for Phase 1
- Q: The spec requires graph version migration (FR-025) with auto-migrate on load and version history preserved. Should migration be: (a) automatic silent migration, (b) automatic with user notification, or (c) manual user-initiated via CLI command? → A: Automatic with notification — migrate on load, show toast with version change summary

## Assumptions

- Target users are software developers building LLM-powered development tools
- Users have Node.js 20+, pnpm 8+, Python 3.11+ installed
- Users are familiar with node-based visual programming (React Flow, n8n, LangGraph concepts)
- Phase 1 explicitly excludes real LLM calls — all simulation is deterministic string-append
- Phase 1 excludes MCP server connections (stub only), plugin system (stub only), voice/multimodal (deferred)
- Phase 1 excludes graph diff/rollback/branch versioning (basic save/load only)
- Phase 1 excludes sandbox execution (config only), audit phase, streaming event emitter (basic log streaming only)
- Monorepo uses Turborepo for build orchestration with pnpm workspaces
- Frontend communicates with backend only via spawned child process NDJSON (no HTTP/WebSocket)
- Configuration files use YAML with environment variable overrides
- SQLite is sufficient for checkpoint storage in Phase 1 (no PostgreSQL needed)
- The 15 MVP node types are complete for Phase 1; new types require schema migration
- Graph schema version starts at 1; migrations are forward-only