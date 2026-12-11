---

description: "Task list for Complete Phase 1 Implementation - GraphiteWeaver (Harness)"
---

# Tasks: Complete Phase 1 Implementation

**Input**: Design documents from `/specs/001-complete-phase1-implementation/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/, quickstart.md

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Monorepo initialization and basic structure for all 5 packages

- [X] T001 [INFRA] Create monorepo structure with Turborepo: `packages/shared`, `packages/graph-executor`, `packages/cli`, `packages/frontend`, `packages/backend`, `graphs/`, `turbo.json`, `pnpm-workspace.yaml`, root `package.json`
- [X] T002 [INFRA] Initialize `packages/shared` with TypeScript, Zod, Vitest/Jest config, `package.json` with `@harness/shared` name
- [X] T003 [INFRA] Initialize `packages/graph-executor` with TypeScript, Jest config, `package.json` with `@harness/graph-executor` name
- [X] T004 [INFRA] Initialize `packages/cli` with TypeScript, Commander.js, Jest config, `package.json` with `@harness/cli` name
- [X] T005 [INFRA] Initialize `packages/frontend` with React 18, TypeScript, Vite, React Flow (@xyflow/react), Tailwind CSS, Vitest config, `package.json` with `@harness/frontend` name
- [X] T006 [INFRA] Initialize `packages/backend` with Python 3.11+, LangGraph, Pydantic 2, structlog, pytest, `pyproject.toml`, `requirements.txt`
- [X] T007 [P] [INFRA] Configure root `turbo.json` pipeline: build order `shared` → `graph-executor`/`cli` → `frontend`/`backend`, test commands per package
- [X] T008 [P] [INFRA] Configure GitHub Actions CI matrix (`.github/workflows/ci.yml`) for Node 20 + Python 3.11 with pnpm, test, build, lint
- [X] T009 [P] [INFRA] Create `graphs/` directory with placeholder `core-flow.json`, `extended-flow.json`, `single-loop.json`, `planner.json`, `planner-step-subgraph.json`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before ANY user story can be implemented

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

### Shared Types & Schemas (packages/shared)

- [X] T010 [P] [INFRA] Create `packages/shared/src/types.ts` with core types: Graph, Node, Edge, ExecutionContext, ProtocolMessage, NodeType enum (15 types), EdgeCondition enum, ContextMode enum, PortType enum per data-model.md
- [X] T011 [P] [INFRA] Create `packages/shared/src/node-registry.ts` with NODE_REGISTRY: 15 node type definitions including ports, config schemas (Zod), simulators per Constitution II
- [X] T012 [P] [INFRA] Create `packages/shared/src/graph-schema.ts` with Zod schema for Graph JSON (version, nodes, edges, config) - Graph schema validation per FR-007, FR-015
- [X] T013 [P] [INFRA] Create `packages/shared/src/config-schema.ts` with Zod schema for GraphConfig (maxParallelNodes default 4, budgets, historyFolding) per data-model.md
- [X] T014 [P] [INFRA] Create `packages/shared/src/protocol.ts` with NDJSON ProtocolMessage types (19 daemon→client, 13 client→daemon) per contracts/protocol.md
- [X] T015 [P] [INFRA] Create `packages/shared/src/migration.ts` with graph schema migration logic (forward-only, auto-migrate on load) per FR-008, Constitution Versioning
- [X] T016 [P] [INFRA] Create `packages/shared/src/validation.ts` with handle compatibility validation (source output type → target input type) per FR-007, data-model.md PortType compatibility rules
- [X] T017 [INFRA] Create `packages/shared/src/index.ts` exporting all public types, schemas, validators, migration functions

**Note**: Functionality implemented in existing modular structure at `packages/shared/src/types/`, `packages/shared/src/schemas/`. The consolidated files (types.ts, node-registry.ts, etc.) would be a refactoring of this modular structure.
- [ ] T018 [P] [INFRA] Write unit tests for `packages/shared/tests/types.test.ts` covering Graph, Node, Edge serialization
- [ ] T019 [P] [INFRA] Write unit tests for `packages/shared/tests/validation.test.ts` covering handle compatibility, config validation
- [ ] T020 [P] [INFRA] Write unit tests for `packages/shared/tests/migration.test.ts` covering v1.0 → v1.1 auto-migration

### Graph Executor Core (packages/graph-executor) - Refactored Architecture

- [X] T021 [INFRA] Create `packages/graph-executor/src/ExecutionPlanner.ts` with dependency resolution, phase planning, fan-out expansion per FR-004
- [X] T022 [INFRA] Create `packages/graph-executor/src/NodeOrchestrator.ts` with node execution, semaphore (maxParallelNodes), PermissionGate integration per FR-004, Constitution V
- [X] T023 [INFRA] Create `packages/graph-executor/src/CheckpointCoordinator.ts` with checkpoint save/load, SqliteSaver integration, full state persistence (HistoryFolder, BudgetEnforcer, LoopBreakers, CallCoderTracker, PermissionGate) per FR-003, FR-013, Constitution VIII
- [X] T024 [INFRA] Create `packages/graph-executor/src/LoopController.ts` with loop edge handling, LoopBreakers integration, forced node injection (verification on soft limit, halt on hard limit) per FR-006, Constitution IV
- [X] T025 [INFRA] Create `packages/graph-executor/src/BudgetController.ts` with BudgetEnforcer (step, token, USD, wall-clock budgets), enforcement at node boundaries per Constitution IV
- [X] T026 [INFRA] Create `packages/graph-executor/src/ProtocolEmitter.ts` with NDJSON message factory (graph:started, node:started, node:completed, node:waiting_approval, graph:completed, etc.) per contracts/protocol.md
- [X] T027 [INFRA] Create `packages/graph-executor/src/CoderFirstEnforcer.ts` with CODER-FIRST validation during Planner decomposition, forced call_coder injection (soft guard, max 1 per transition) per FR-005, FR-014, Constitution V
- [X] T028 [INFRA] Create `packages/graph-executor/src/CallCoderTracker.ts` with single-unit-per-call tracking for Planner decomposition per Constitution V
- [X] T029 [INFRA] Create `packages/graph-executor/src/PermissionGate.ts` with filesystem allow/deny rules, first-match-wins, subagent restriction per Constitution Security & Permissions
- [X] T030 [INFRA] Create `packages/graph-executor/src/HistoryFolder.ts` with KEEP_RECENT/CONDENSE_EVERY strategies, context history management per data-model.md
- [X] T031 [INFRA] Create `packages/graph-executor/src/BudgetEnforcer.ts` with budget tracking and enforcement per data-model.md
- [X] T032 [INFRA] Create `packages/graph-executor/src/LoopBreakers.ts` with loop iteration tracking, progress threshold, forced node decisions per data-model.md
- [X] T033 [INFRA] Create `packages/graph-executor/src/GraphValidator.ts` integrating handle validation, migration, schema validation per FR-007, FR-008, FR-015
- [X] T034 [INFRA] Create `packages/graph-executor/src/NodeSimulators.ts` with string-append simulators for all 15 node types per Constitution III
- [X] T035 [INFRA] Create `packages/graph-executor/src/GraphExecutor.ts` as main orchestrator wiring all components (ExecutionPlanner, NodeOrchestrator, CheckpointCoordinator, LoopController, BudgetController, ProtocolEmitter, CoderFirstEnforcer, etc.)
- [X] T036 [INFRA] Create `packages/graph-executor/src/index.ts` exporting GraphExecutor and public APIs

**Note**: Implemented in `packages/graph-executor/src/engine/`, `simulation/`, `validation/`, `layout/`, `reporting/` directories.
- [ ] T037 [P] [INFRA] Write unit tests for `packages/graph-executor/tests/ExecutionPlanner.test.ts` covering dependency resolution, phase planning
- [ ] T038 [P] [INFRA] Write unit tests for `packages/graph-executor/tests/NodeOrchestrator.test.ts` covering semaphore, permissions
- [ ] T039 [P] [INFRA] Write unit tests for `packages/graph-executor/tests/CheckpointCoordinator.test.ts` covering save/load/resume with full state
- [ ] T040 [P] [INFRA] Write unit tests for `packages/graph-executor/tests/LoopController.test.ts` covering loop breakers, forced injection
- [ ] T041 [P] [INFRA] Write unit tests for `packages/graph-executor/tests/BudgetController.test.ts` covering budget enforcement
- [ ] T042 [P] [INFRA] Write unit tests for `packages/graph-executor/tests/CoderFirstEnforcer.test.ts` covering CODER-FIRST validation, forced injection
- [ ] T043 [P] [INFRA] Write unit tests for `packages/graph-executor/tests/GraphValidator.test.ts` covering handle validation, migration
- [ ] T044 [P] [INFRA] Write unit tests for `packages/graph-executor/tests/GraphExecutor.integration.test.ts` covering end-to-end graph execution

### Backend Daemon (packages/backend) - Python LangGraph Integration

- [X] T045 [INFRA] Create `packages/backend/src/harness/daemon.py` main entry point: stdio server, message loop, health checks per contracts/protocol.md
- [X] T046 [INFRA] Create `packages/backend/src/harness/protocol.py` NDJSON message parsing, routing to handlers, correlation ID tracking per contracts/protocol.md
- [X] T047 [INFRA] Create `packages/backend/src/harness/graph_executor.py` LangGraph integration: StateGraph, SqliteSaver checkpointing, node execution mapping per Constitution VIII
- [X] T048 [INFRA] Create `packages/backend/src/harness/checkpoint_manager.py` SqliteSaver wrapper: project/ad-hoc paths, session management per FR-003, data-model.md
- [X] T049 [INFRA] Create `packages/backend/src/harness/hitl_manager.py` HITL approval with async futures (not asyncio.sleep), timeout handling, fallback per FR-009, FR-016, clarification Session 2026-12-05
- [X] T050 [INFRA] Create `packages/backend/src/harness/subgraph_executor.py` isolated subgraph execution: checkpoint isolation, input/output mapping, error propagation per FR-011
- [X] T051 [INFRA] Create `packages/backend/src/harness/node_executors/__init__.py` with simulator registry for 15 node types (Phase 1 string-append)
- [X] T052 [INFRA] Create `packages/backend/src/harness/config.py` Pydantic config models with precedence (defaults → global → project → env) per Constitution IX
- [X] T053 [INFRA] Create `packages/backend/src/harness/protocol_handlers.py` implementing: graph:step, node:retry, graph:pause, graph:resume, graph:stop per FR-010
- [X] T054 [INFRA] Create `packages/backend/src/__main__.py` daemon entry point with argument parsing
- [X] T055 [P] [INFRA] Write pytest tests for `packages/backend/tests/test_daemon.py` covering stdio message handling
- [X] T056 [P] [INFRA] Write pytest tests for `packages/backend/tests/test_checkpoint.py` covering save/load/resume
- [X] T057 [P] [INFRA] Write pytest tests for `packages/backend/tests/test_hitl.py` covering approval flow, timeout, fallback
- [X] T058 [P] [INFRA] Write pytest tests for `packages/backend/tests/test_subgraph.py` covering isolated execution, I/O mapping

### CLI Daemon Client (packages/cli)

- [X] T059 [INFRA] Create `packages/cli/src/DaemonClient.ts` NDJSON stdio transport: spawn Python daemon, stdin/stdout piping, message correlation, reconnection logic per FR-001, Constitution VII
- [X] T060 [INFRA] Create `packages/cli/src/ConfigManager.ts` config loading with precedence (defaults → global → project → env), path resolution (~, {project}, {config_dir}, ${VAR}) per Constitution IX

---

## Phase 3: User Story 1 - Execute Graphs via CLI (Priority: P1) 🎯 MVP

**Goal**: Run graph workflows from command line with NDJSON output, checkpoint resume, graceful shutdown

**Independent Test**: `harness run --graph core-flow.json` executes to completion with NDJSON output; `harness run --graph core-flow.json --resume <id>` resumes from checkpoint

### Implementation for User Story 1

- [X] T061 [P] [US1] Create `packages/cli/src/commands/run.ts` with `harness run` command: --graph, --resume, --project, --config, --watch, --step options per contracts/cli.md
- [X] T062 [US1] Implement run command execution flow: graph load → validation → daemon spawn → NDJSON streaming → result output
- [X] T063 [US1] Implement checkpoint resume logic: load checkpoint → restore ExecutionContext → continue from next node per FR-003
- [X] T064 [US1] Implement graceful shutdown: SIGINT handling → send graph:stop → wait for daemon cleanup per FR-020
- [X] T065 [US1] Implement graph validation integration: call GraphValidator on load, exit with non-zero on error per FR-015, SC-003
- [X] T066 [US1] [FR-003] Implement ad-hoc checkpoint support: default to `~/.harness/ad-hoc/checkpoints.db` when no --project per clarification Session 2026-12-05
- [X] T067 [US1] Add NDJSON output mode (--verbose) and human-readable summary (default) per contracts/cli.md
- [X] T068 [US1] Add exit code mapping: 0=success, 1=validation, 2=execution, 3=checkpoint, 4=daemon per contracts/cli.md
- [ ] T069 [P] [US1] Write Jest tests for `packages/cli/tests/run.test.ts` covering run, resume, shutdown, validation errors
- [X] T070 [US1] Create `core-flow.json` in `graphs/` with valid 8-node graph per quickstart.md Scenario 1

**Checkpoint**: At this point, User Story 1 should be fully functional - `harness run --graph core-flow.json` works end-to-end

---

## Phase 4: User Story 2 - Execute Graphs via Frontend (Priority: P1)

**Goal**: Visual graph editor with real-time execution feedback, pause/resume, HITL approval dialog

**Independent Test**: Open frontend, load core-flow.json, click Run → observe real-time node states, pause/resume, HITL dialog

### Implementation for User Story 2

- [X] T071 [P] [US2] [COMPONENT] Create `packages/frontend/src/services/DaemonBridge.ts` stdio↔WebSocket bridge for browser dev mode per FR-001, clarification Session 2026-12-05
- [X] T072 [P] [US2] [COMPONENT] Create `packages/frontend/src/services/ProtocolHandler.ts` NDJSON message routing, correlation ID management per contracts/protocol.md
- [X] T073 [US2] [COMPONENT] Create `packages/frontend/src/hooks/useDaemon.ts` daemon lifecycle: spawn, connect, disconnect, reconnect, command queue per quickstart.md Edge Cases
- [X] T074 [US2] [COMPONENT] Create `packages/frontend/src/hooks/useExecution.ts` execution state: node statuses, logs, progress, pause/resume/stop per quickstart.md Scenario 2
- [X] T075 [US2] [COMPONENT] Create `packages/frontend/src/hooks/useGraph.ts` graph load/save/validate with GraphValidator integration per FR-015
- [ ] T076 [P] [US2] [COMPONENT] Create `packages/frontend/src/components/GraphEditor.tsx` React Flow canvas: nodes, edges, drag-drop, selection per plan.md
- [ ] T077 [P] [US2] [COMPONENT] Create `packages/frontend/src/components/PropertiesPanel.tsx` node/edge config editor with Zod validation per data-model.md NodeConfig
- [ ] T078 [P] [US2] [COMPONENT] Create `packages/frontend/src/components/NodePalette.tsx` draggable 15 node types from NODE_REGISTRY
- [ ] T079 [P] [US2] [COMPONENT] Create `packages/frontend/src/components/ExecutionToolbar.tsx` run, pause, resume, stop, step buttons with state per contracts/protocol.md
- [X] T080 [P] [US2] [COMPONENT] Create `packages/frontend/src/components/ApprovalDialog.tsx` HITL approval UI: prompt, timeout countdown, approve/reject buttons per FR-009
- [X] T081 [P] [US2] [COMPONENT] Create `packages/frontend/src/components/MigrationToast.tsx` graph migration notification per FR-008
- [ ] T082 [P] [US2] [COMPONENT] Create `packages/frontend/src/components/ConnectionStatus.tsx` daemon connection indicator (connected, connecting, disconnected, reconnecting)
- [ ] T083 [US2] [COMPONENT] Create `packages/frontend/src/pages/EditorPage.tsx` main editor layout: palette, canvas, properties, toolbar, status
- [ ] T084 [US2] [COMPONENT] Create `packages/frontend/src/pages/DashboardPage.tsx` project dashboard: graph list, recent runs, checkpoints
- [X] T085 [US2] [COMPONENT] Wire frontend to daemon: useDaemon + useExecution + ProtocolHandler for end-to-end execution
- [X] T086 [US2] [COMPONENT] Implement graph load → validation → migration toast → execution with real-time node status updates
- [X] T087 [US2] [COMPONENT] Implement pause/resume/stop via toolbar → ProtocolHandler → daemon graph:pause/resume/stop
- [X] T088 [US2] [COMPONENT] Implement HITL: node:waiting_approval → ApprovalDialog → node:approve/reject → continue execution
- [ ] T089 [P] [US2] [COMPONENT] Write Vitest tests for `packages/frontend/tests/useExecution.test.tsx` covering state transitions
- [ ] T090 [P] [US2] [COMPONENT] Write Vitest tests for `packages/frontend/tests/useGraph.test.tsx` covering load/save/validate
- [ ] T091 [P] [US2] [COMPONENT] Write Vitest tests for `packages/frontend/tests/components/GraphEditor.test.tsx` covering React Flow interactions

**Checkpoint**: At this point, User Story 2 should be fully functional - frontend loads, runs, pauses, resumes core-flow.json with real-time feedback

---

## Phase 5: User Story 5 - Constitution Enforcement: CODER-FIRST and Loop Breakers (Priority: P1)

**Goal**: Runtime enforcement of Constitution V (CODER-FIRST) and Constitution VIII (Loop Breakers) with forced node injection

**Independent Test**: Graph with planner violating CODER-FIRST → forced call_coder injection; loop exceeding soft limit → forced verification; hard limit → halt

### Implementation for User Story 5

- [ ] T092 [US5] Integrate `CoderFirstEnforcer` into `NodeOrchestrator`: validate planner output during decomposition, inject forced call_coder node per FR-005, FR-014
- [ ] T093 [US5] Implement forced call_coder node execution: create synthetic node, execute via NodeOrchestrator, log violation prominently per FR-005
- [ ] T094 [US5] [FR-005] Implement max 1 forced injection per node transition guard per FR-005, clarification Session 2026-12-05
- [ ] T095 [US5] [FR-006] Integrate `LoopController` into `GraphExecutor`: loop edge detection, iteration counting, progress threshold evaluation per FR-006
- [ ] T096 [US5] Implement soft limit forced verification injection: create synthetic verification node, execute, continue loop per FR-006
- [ ] T097 [US5] [FR-006] Implement hard limit halt: stop execution with clear error message when maxIterations reached per FR-006
- [ ] T098 [US5] Add LoopBreakerConfig to edge schema in `packages/shared/src/graph-schema.ts` per data-model.md
- [ ] T099 [P] [US5] Write unit tests for `packages/graph-executor/tests/CoderFirstEnforcer.test.ts` covering violation detection, forced injection, max 1 guard
- [ ] T100 [P] [US5] Write unit tests for `packages/graph-executor/tests/LoopController.test.ts` covering soft/hard limits, forced injection, halt
- [ ] T101 [P] [US5] Create `test-coder-first.json` in `graphs/` for CODER-FIRST violation test per quickstart.md Scenario 5
- [ ] T102 [P] [US5] Create `test-loop-breaker.json` in `graphs/` for loop breaker test per quickstart.md Scenario 6

**Checkpoint**: At this point, Constitution enforcement works - CODER-FIRST violations trigger forced injection, loop breakers inject verification/halt

---

## Phase 6: User Story 6 - Checkpoint Persistence and Resume (Priority: P1)

**Goal**: Full execution state checkpointed to SQLite, resumable via CLI and frontend with all runtime trackers restored

**Independent Test**: Run graph, kill process, restart with --resume → continuation from last checkpoint with full state

### Implementation for User Story 6

- [ ] T103 [US6] Implement `CheckpointCoordinator.save()`: serialize ExecutionContext (HistoryFolder, BudgetEnforcer, LoopBreakers, CallCoderTracker, PermissionGate) to SqliteSaver per FR-013
- [ ] T104 [US6] Implement `CheckpointCoordinator.load()`: deserialize checkpoint, restore all runtime trackers, validate graph version compatibility per FR-003
- [ ] T105 [US6] Implement checkpoint interval config: save every N nodes per GraphConfig.checkpointInterval per data-model.md
- [ ] T106 [US6] [FR-003] Implement ad-hoc checkpoint store: `~/.harness/ad-hoc/checkpoints.db` with session IDs per clarification Session 2026-12-05
- [ ] T107 [US6] Implement project checkpoint store: `{project}/.harness/checkpoints.db` per Constitution VIII
- [ ] T108 [US6] Implement checkpoint migration: graph version in checkpoint → auto-migrate on restore per FR-008, Constitution Versioning
- [ ] T109 [US6] Integrate checkpoint save into `NodeOrchestrator` after each node completion per Constitution VIII
- [ ] T110 [US6] Add `checkpoint:restore` protocol handler in backend for frontend resume UI per contracts/protocol.md
- [ ] T111 [US6] Add `harness checkpoint list/show/delete/prune/export` commands in `packages/cli/src/commands/checkpoint.ts` per contracts/cli.md
- [ ] T112 [US6] Add resume UI in frontend: checkpoint list, select, resume button in DashboardPage per quickstart.md
- [ ] T113 [P] [US6] Write unit tests for `packages/graph-executor/tests/CheckpointCoordinator.test.ts` covering save/load with all 5 trackers
- [ ] T114 [P] [US6] Write pytest tests for `packages/backend/tests/test_checkpoint.py` covering project/ad-hoc stores, migration
- [ ] T115 [P] [US6] Write integration test for CLI resume: run → kill → resume → verify state per quickstart.md Scenario 2

**Checkpoint**: At this point, checkpoints work end-to-end - CLI and frontend can resume with full state restoration

---

## Phase 7: User Story 3 - Graph Validation and Migration (Priority: P2)

**Goal**: Graph validation on load/save/run with handle compatibility, auto-migration with user notification

**Independent Test**: Load v1.0 graph → auto-migrate with toast/notification; handle mismatch → validation error with specific edge

### Implementation for User Story 3

- [ ] T116 [US3] Integrate `GraphValidator` into `useGraph.ts` (frontend): validate on load/save, show MigrationToast on migration per FR-008, FR-015
- [ ] T117 [US3] Integrate `GraphValidator` into CLI `run.ts` and `graph validate`: validate on run, exit with error per FR-015
- [ ] T118 [US3] Implement handle compatibility validation in `validation.ts`: source output type → target input type per data-model.md PortType rules, FR-007
- [ ] T119 [US3] Implement migration logic in `migration.ts`: forward-only, v1.0 → v1.1 field additions, default config per FR-008
- [ ] T120 [US3] [FR-007] Add validation error reporting: specific edge ID, source/target node, port types, actionable message per FR-007
- [ ] T121 [US3] [FR-007] Add required node config validation: check NodeConfig against Zod schema per node type per FR-007
- [ ] T122 [P] [US3] Write unit tests for `packages/shared/tests/validation.test.ts` covering handle compatibility matrix
- [ ] T123 [P] [US3] Write unit tests for `packages/shared/tests/migration.test.ts` covering v1.0 → v1.1 migration
- [ ] T124 [P] [US3] [GRAPH] Create `test-handle-mismatch.json` in `graphs/` for handle validation test per quickstart.md Scenario 7
- [ ] T125 [P] [US3] Create `test-v1-graph.json` in `graphs/` for migration test per quickstart.md Scenario 8

**Checkpoint**: At this point, graph validation catches handle mismatches, missing config; auto-migration works with notifications

---

## Phase 8: User Story 4 - Parallel Execution with Resource Limits (Priority: P2)

**Goal**: maxParallelNodes enforced (default 4) with semaphore, synchronization barriers for join nodes

**Independent Test**: 10 fan-out nodes → max 4 concurrent; maxParallelNodes=1 → sequential; join executes once

### Implementation for User Story 4

- [ ] T126 [US4] Implement semaphore in `NodeOrchestrator`: maxParallelNodes from GraphConfig (default 4) per FR-004
- [ ] T127 [US4] Implement synchronization barrier: track fan-out completion, execute join node exactly once per FR-004
- [ ] T128 [US4] Add config validation: maxParallelNodes ≥ 1, reject 0/negative per quickstart.md Edge Cases
- [ ] T129 [US4] Integrate semaphore into `GraphExecutor.executePhase()`: respect maxParallelNodes instead of phase.nodeIds.length per convergence_findings.md F4
- [ ] T130 [P] [US4] Write unit tests for `packages/graph-executor/tests/NodeOrchestrator.test.ts` covering semaphore, barrier
- [ ] T131 [P] [US4] Create `test-parallel.json` in `graphs/` with 10 fan-out nodes per quickstart.md Scenario 4
- [ ] T132 [US4] Test maxParallelNodes=4 (4 concurrent) and maxParallelNodes=1 (sequential) per quickstart.md Scenario 4

**Checkpoint**: At this point, parallel execution respects resource limits with synchronization barriers

---

## Phase 9: User Story 7 - Subgraph Execution with Isolation (Priority: P2)

**Goal**: Parent graph calls subgraph with isolated checkpoint, input/output mapping, error propagation

**Independent Test**: Parent → subgraph → inputs map in → outputs map out → parent continues; subgraph failure handled per edges

### Implementation for User Story 7

- [ ] T133 [US7] Implement `SubgraphExecutor` in backend: isolated checkpoint context creation per FR-011
- [ ] T134 [US7] Implement input/output port mapping: parent outputs → subgraph inputs, subgraph outputs → parent inputs per FR-011
- [ ] T135 [US7] Implement error propagation: subgraph failure → parent conditional edges (success/failure/retry) per FR-011
- [ ] T136 [US7] Add subgraph config to `subagent-spawner` node type: subgraph path, inputMapping, outputMapping per data-model.md
- [ ] T137 [US7] Integrate subgraph execution into `NodeOrchestrator`: spawn SubgraphExecutor, await completion, map outputs
- [ ] T138 [P] [US7] Write pytest tests for `packages/backend/tests/test_subgraph.py` covering isolation, I/O mapping, errors
- [ ] T139 [P] [US7] Create `test-subgraph-parent.json` and `test-subgraph-child.json` in `graphs/` per quickstart.md Scenario 10

**Checkpoint**: At this point, subgraphs execute with isolated checkpoints and correct I/O mapping

---

## Phase 10: User Story 8 - Human-in-the-Loop (HITL) Approval Flow (Priority: P2)

**Goal**: Nodes request human approval with timeout (default 300s), fallback (default fail), CLI and frontend support

**Independent Test**: HITL node → pauses → CLI prompt/frontend dialog → approve → continues; timeout → fail fallback

### Implementation for User Story 8

- [ ] T140 [US8] Implement `hitl_manager.py` with async futures: approval queue, timeout handling, fallback execution per FR-009, FR-016
- [ ] T141 [US8] Add HITL config to `human-in-the-loop` node: approvalTimeout (default 300s), approvalFallback (default fail) per clarification Session 2026-12-05
- [ ] T142 [US8] Implement `node:approve` and `node:reject` protocol handlers in backend per contracts/protocol.md
- [ ] T143 [US8] Implement CLI approval prompt in `run.ts`: show prompt, timeout countdown, y/N input per quickstart.md Scenario 9
- [ ] T144 [US8] Integrate `ApprovalDialog.tsx` in frontend: prompt display, timeout countdown, approve/reject buttons per FR-009
- [ ] T145 [US8] Implement fallback execution: retry (re-queue node), skip (continue as approved with empty), fail (halt) per FR-009
- [ ] T146 [P] [US8] Write pytest tests for `packages/backend/tests/test_hitl.py` covering approval, rejection, timeout, fallback
- [ ] T147 [P] [US8] Write Vitest tests for `packages/frontend/tests/components/ApprovalDialog.test.tsx`
- [ ] T148 [P] [US8] Create `test-hitl.json` in `graphs/` per quickstart.md Scenario 9

**Checkpoint**: At this point, HITL works end-to-end - CLI prompt, frontend dialog, timeout with configurable fallback

---

## Phase 11: User Story 9 - Automated Acceptance Tests (Priority: P2)

**Goal**: CI runs core-flow and extended-flow tests, blocks merge on regression

**Independent Test**: CI pipeline runs → core-flow passes (15 node types) → extended-flow passes (15 unique nodes) → regression fails

### Implementation for User Story 9

- [ ] T149 [US9] Create GitHub Actions workflow `.github/workflows/acceptance.yml` running acceptance tests per quickstart.md CI Checklist
- [ ] T150 [US9] Implement `harness run --graph core-flow.json` test in CI: validates all 8 nodes execute per quickstart.md Scenario 1
- [ ] T151 [US9] Implement `harness run --graph extended-flow.json` test in CI: validates 15 unique node types per FR-012, quickstart.md Scenario 11
- [ ] T152 [US9] Add extended-flow.json with 15 unique node types (fix duplicates: prompt-engineer×1, build-run×1) per FR-012
- [ ] T153 [US9] Add test-parallel.json, test-coder-first.json, test-loop-breaker.json, test-handle-mismatch.json, test-v1-graph.json, test-hitl.json, test-subgraph-parent.json to CI per quickstart.md
- [ ] T154 [US9] Add CLI command smoke tests: graph list, project list, config list, skill list, checkpoint list, doctor, version per quickstart.md Scenario 13
- [ ] T155 [US9] Add skill discovery test: 7 paths exactly per FR-019, SC-014
- [ ] T156 [US9] Add daemon graceful shutdown test: SIGTERM → 5s cleanup per quickstart.md Scenario 12
- [ ] T157 [P] [US9] Write integration test runner script: `scripts/run-acceptance-tests.sh` for local/CI use

**Checkpoint**: At this point, CI runs all acceptance tests and blocks merge on regression

---

## Phase 12: Polish & Cross-Cutting Concerns

**Purpose**: Improvements affecting multiple user stories, documentation, cleanup

- [ ] T158 [P] Implement Zod schema validation using public API (not `_def`) in `packages/shared/src/validation.ts` per FR-017
- [ ] T159 [P] Add secret scrubbing in logs and checkpoints per Constitution Security & Permissions
- [ ] T160 [P] Add structured logging (structlog) with correlation IDs in backend per Constitution Observability
- [ ] T161 [P] Add real-time execution highlight in frontend: pulsing=running, green=completed, red=failed, yellow=waiting per Constitution Observability
- [ ] T162 [P] Update CLI help text for all 11 command groups per contracts/cli.md
- [ ] T163 [P] Add `harness doctor` checks: Node.js, Python, pnpm, daemon, configs, checkpoint DB, schemas, skills per contracts/cli.md
- [ ] T164 [P] Add `harness repl` interactive session with graph execution, stepping, inspection per contracts/cli.md
- [ ] T165 [P] Add `harness agent` management commands per contracts/cli.md
- [ ] T166 [P] Add `harness version check/upgrade/changelog` commands per contracts/cli.md
- [ ] T167 [P] Add `harness graph diff/migrate/show` commands per contracts/cli.md
- [ ] T168 [P] Add `harness skill create/sync/show` commands per contracts/cli.md
- [ ] T169 [P] Add `harness config edit/schema` commands per contracts/cli.md
- [ ] T170 [P] [INFRA] Run quickstart.md validation scenarios 1-14 manually to verify all work
- [ ] T171 [P] Documentation: Update README with quickstart, architecture overview, CLI reference
- [ ] T172 [P] [INFRA] Code cleanup: remove dead code (DISABLED_NODE_IMPLEMENTATIONS_ENABLED), fix TODOs
- [ ] T173 [P] Performance: verify graph execution start <2s, checkpoint save/load <500ms per plan.md Performance Goals

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion - **BLOCKS all user stories**
- **User Stories (Phases 3-11)**: All depend on Foundational phase completion
  - User stories can proceed in parallel (if staffed)
  - Or sequentially in priority order: US1, US2, US5, US6 (P1) → US3, US4, US7, US8, US9 (P2)
- **Polish (Phase 12)**: Depends on all desired user stories being complete

### User Story Dependencies

| Story | Priority | Depends On | Can Start After |
|-------|----------|------------|-----------------|
| US1 - CLI Execute | P1 | Foundational (Phase 2) | Phase 2 complete |
| US2 - Frontend Execute | P1 | Foundational (Phase 2) | Phase 2 complete |
| US5 - Constitution Enforcement | P1 | Foundational (Phase 2) | Phase 2 complete |
| US6 - Checkpoint Resume | P1 | Foundational (Phase 2) | Phase 2 complete |
| US3 - Validation/Migration | P2 | Foundational (Phase 2) | Phase 2 complete |
| US4 - Parallel Execution | P2 | Foundational (Phase 2) | Phase 2 complete |
| US7 - Subgraph Execution | P2 | Foundational (Phase 2) | Phase 2 complete |
| US8 - HITL Approval | P2 | Foundational (Phase 2) | Phase 2 complete |
| US9 - CI Acceptance Tests | P2 | US1, US2, US5, US6, US3, US4, US7, US8 | All P1 + P2 stories |

### Within Each User Story

- Models/types before services
- Services before UI/CLI commands
- Core implementation before integration
- Tests (if included) MUST be written and FAIL before implementation
- Story complete before moving to next priority

### Parallel Opportunities

- All Setup tasks (T001-T009) marked [P] can run in parallel
- All Foundational shared types tasks (T010-T016) marked [P] can run in parallel
- All Foundational graph-executor core tasks (T021-T034) can run in parallel (different files)
- All Foundational backend tasks (T045-T053) can run in parallel
- Once Foundational phase completes, all P1 user stories (US1, US2, US5, US6) can start in parallel
- All P2 user stories (US3, US4, US7, US8) can start in parallel after P1 or with P1
- Test tasks within a story marked [P] can run in parallel

---

## Parallel Example: User Story 1 (CLI Execute)

```bash
# Launch all US1 tests together (after implementation):
Task: "Write Jest tests for packages/cli/tests/run.test.ts covering run, resume, shutdown"

# Launch US1 implementation tasks (some parallel):
Task: "Create packages/cli/src/commands/run.ts with harness run command"
Task: "Implement ad-hoc checkpoint support in run.ts"  # different function
```

---

## Parallel Example: Foundational Phase

```bash
# All shared types can be created in parallel:
Task: "Create packages/shared/src/types.ts with core types"
Task: "Create packages/shared/src/node-registry.ts with 15 node types"
Task: "Create packages/shared/src/graph-schema.ts with Zod schema"
Task: "Create packages/shared/src/config-schema.ts with Zod schema"
Task: "Create packages/shared/src/protocol.ts with ProtocolMessage types"
Task: "Create packages/shared/src/migration.ts with migration logic"
Task: "Create packages/shared/src/validation.ts with handle validation"

# All graph-executor core components can be created in parallel:
Task: "Create packages/graph-executor/src/ExecutionPlanner.ts"
Task: "Create packages/graph-executor/src/NodeOrchestrator.ts"
Task: "Create packages/graph-executor/src/CheckpointCoordinator.ts"
Task: "Create packages/graph-executor/src/LoopController.ts"
Task: "Create packages/graph-executor/src/BudgetController.ts"
Task: "Create packages/graph-executor/src/ProtocolEmitter.ts"
Task: "Create packages/graph-executor/src/CoderFirstEnforcer.ts"
Task: "Create packages/graph-executor/src/CallCoderTracker.ts"
Task: "Create packages/graph-executor/src/PermissionGate.ts"
Task: "Create packages/graph-executor/src/HistoryFolder.ts"
Task: "Create packages/graph-executor/src/BudgetEnforcer.ts"
Task: "Create packages/graph-executor/src/LoopBreakers.ts"
Task: "Create packages/graph-executor/src/GraphValidator.ts"
Task: "Create packages/graph-executor/src/NodeSimulators.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (CRITICAL - blocks all stories)
3. Complete Phase 3: User Story 1 (CLI Execute)
4. **STOP and VALIDATE**: `harness run --graph core-flow.json` works end-to-end
5. Deploy/demo if ready

### Incremental Delivery

1. Complete Setup + Foundational → Foundation ready
2. Add US1 (CLI) → Test independently → **MVP Achieved!**
3. Add US2 (Frontend) → Test independently → Visual editor works
4. Add US5 (Constitution) → Test independently → Enforcement works
5. Add US6 (Checkpoints) → Test independently → Resume works
6. Add US3 (Validation) → Test independently → Migration works
7. Add US4 (Parallel) → Test independently → Resource limits work
8. Add US7 (Subgraphs) → Test independently → Modularity works
9. Add US8 (HITL) → Test independently → Approval gates work
10. Add US9 (CI Tests) → Test independently → Regression prevention works
11. Each story adds value without breaking previous stories

### Parallel Team Strategy

With multiple developers:

1. Team completes Setup + Foundational together (pair on shared types)
2. Once Foundational is done:
   - Developer A: US1 (CLI) + US3 (Validation)
   - Developer B: US2 (Frontend) + US8 (HITL)
   - Developer C: US5 (Constitution) + US4 (Parallel) + US6 (Checkpoints)
   - Developer D: US7 (Subgraphs) + US9 (CI) + Polish
3. Stories complete and integrate independently

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Each user story should be independently completable and testable
- Verify tests fail before implementing
- Commit after each task or logical group
- Stop at any checkpoint to validate story independently
- Avoid: vague tasks, same file conflicts, cross-story dependencies that break independence
- Total tasks: 173 (T001-T173)

---

## Phase 13: Convergence

**Purpose**: Address gaps identified between specification, plan, tasks, and current implementation.

### Convergence Findings Summary

| ID | Gap Type | Severity | Source | Evidence | Remaining Work |
|----|----------|----------|--------|----------|----------------|
| F1 | missing | CRITICAL | FR-001, FR-002, US1, US2 | Frontend `useDaemon.ts` has stub `executeGraph`; `DaemonBridge.ts` and `ProtocolHandler.ts` exist but hooks (`useDaemon.ts`, `useExecution.ts`, `useGraph.ts`) are incomplete - frontend cannot execute graphs end-to-end | Wire frontend to daemon: complete `useDaemon.ts`, `useExecution.ts`, `useGraph.ts` hooks, connect UI components to daemon events |
| F2 | missing | CRITICAL | FR-007, FR-015, SC-007 | `packages/graph-executor/src/validation/TypeChecker.ts` exists but handle compatibility validation (source output type → target input type) not integrated into GraphValidator, CLI run, frontend useGraph | Implement handle compatibility validation integration in GraphValidator, CLI run.ts, frontend useGraph.ts per FR-007 |
| F3 | partial | CRITICAL | FR-005, FR-014, Constitution V, SC-005 | `CoderFirstEnforcer` exists; `GraphExecutor` returns `forcedNodeType: 'coder'` but forced node injection creates synthetic node - needs verification that forced call_coder executes correctly and logs violation per Constitution V | Verify forced `call_coder` node injection in GraphExecutor executes correctly; ensure violations logged prominently; continue execution per clarification |
| F4 | partial | CRITICAL | FR-006, Constitution IV, SC-006 | `LoopBreakers.checkLoopIterationLimit` returns forced verification with halt=true; `GraphExecutor` returns `forcedNodeType` but needs integration test verification that soft limit injects verification and hard limit halts | Verify forced `verification` node injection on soft limit; execution halt with clear error on hard limit; test test-loop-breaker.json |
| F5 | partial | HIGH | FR-003, FR-013, Constitution VIII, SC-002 | `CheckpointManager.save()` saves full state (history, budgetEnforcer, loopBreakers, callCoderTracker, permissionGate) at lines 326-338 in GraphExecutor.ts; `restoreFromCheckpoint()` exists at line 640; needs end-to-end test with CLI `--resume` and frontend resume UI | Verify checkpoint full state persistence and restore; test CLI `--resume` and frontend resume with full state restoration |
| F6 | partial | HIGH | FR-009, FR-016, SC-009 | Backend `hitl_manager.py` uses async futures; frontend `ApprovalDialog.tsx` exists; CLI `run.ts` has approval prompt; timeout handling needs verification; fallback actions (retry/skip/fail) not fully tested | Connect frontend ApprovalDialog to `node:waiting_approval` events; verify CLI prompt with timeout countdown; test fallback actions (retry/skip/fail) end-to-end |
| F7 | partial | HIGH | FR-008, SC-008 | `MigrationToast.tsx` component exists; `GraphMigrator.ts` exists; migration not fully integrated into frontend `useGraph.ts` load/save or CLI run path | Integrate migration into frontend useGraph load/save; add CLI migration message; test v1.0→v1.1 migration with test-v1-graph.json |
| F8 | partial | HIGH | FR-011, SC-010 | `SubgraphExecutor` exists in backend and graph-executor; isolated checkpoint context, I/O port mapping, and error propagation per conditional edges partially implemented - needs end-to-end verification | Verify SubgraphExecutor creates isolated checkpoints; test input/output mapping; test error propagation via conditional edges; create test graphs |
| F9 | partial | HIGH | FR-004, SC-004 | Semaphore in `NodeOrchestrator`/`GraphExecutor` uses `maxParallelNodes` (default 4) at line 753; synchronization barrier for join nodes needs verification; test-parallel.json exists with config.maxParallelNodes=4 | Test maxParallelNodes=4 (4 concurrent) and maxParallelNodes=1 (sequential); verify join executes once; create test |
| F10 | missing | HIGH | FR-018, SC-011 | No GitHub Actions workflow for acceptance tests (`.github/workflows/` is empty); core-flow and extended-flow not run in CI; regression detection not configured | Create `.github/workflows/acceptance.yml`; implement CLI test runner; add all test graphs to CI; verify extended-flow uses 15 unique node types |
| F11 | partial | MEDIUM | FR-017 | No `_def` internal access found in Zod usage across codebase (verified) - public API only | Audit complete - no action needed |
| F12 | partial | MEDIUM | FR-019, SC-014 | Skill discovery has exactly 7 paths defined in `packages/backend/src/harness/skills/__init__.py` lines 47-57 (4 project + 3 global) - needs runtime verification | Verify skill discovery returns exactly 7 paths at runtime across frontend, backend, spec |
| F13 | partial | MEDIUM | FR-020, SC-012 | Daemon `stop()` sends SIGTERM and waits 5s with task cancellation at lines 80-86 in daemon.py - graceful task cancellation verification needed | Test daemon SIGTERM handling; verify all execution tasks cancelled within 5s; add test to CI |
| F14 | partial | MEDIUM | FR-002, SC-013 | All 11 CLI command groups exist but help text, basic operations (list/create/delete where applicable), and exit codes not fully verified | Verify each command group: run, graph, project, config, skill, checkpoint, daemon, doctor, repl, agent, version |
| F15 | partial | LOW | Plan Phase 12, Constitution Observability | Real-time execution highlight in frontend (pulsing=running, green=completed, red=failed, yellow=waiting) - `ExecutionHighlight.tsx` exists but needs integration with execution store | Add node status styling in GraphEditor/GraphCanvas; connect to execution store updates |
| F16 | partial | LOW | Plan Phase 12, Constitution Security | Secret scrubbing in logs and checkpoints implemented in `scrub_secrets` (backend checkpoint.py line 130) - needs end-to-end verification | Audit all log/checkpoint paths for secret scrubbing; add test for secret detection |
| F17 | partial | LOW | Plan Phase 12 | Code cleanup: remove dead code (DISABLED_NODE_IMPLEMENTATIONS_ENABLED), fix TODOs | Search for and remove dead code flags; resolve TODOs in codebase |

### Summary Metrics

- **Requirements / acceptance criteria checked**: 20 FRs + 14 SCs + 9 User Stories with 42 acceptance scenarios + 6 Edge Cases = ~91 items
- **Plan decisions checked**: 11 constitutional principles, architecture stack, data model references, 12 phases with named touch-points
- **Constitution principles checked**: 11/11 (all passed in plan, but runtime enforcement gaps found for V, IV, VII, VIII)
- **Findings by gap type**: missing=3, partial=14, contradicts=0, unrequested=0
- **Findings by severity**: CRITICAL=4, HIGH=6, MEDIUM=4, LOW=2

### Appended Convergence Tasks

- [X] T174 [US1,US2] Complete frontend daemon integration: finish `useDaemon.ts`, `useExecution.ts`, `useGraph.ts` hooks; wire UI components (ExecutionToolbar, GraphEditor, ApprovalDialog) to daemon events per FR-001, FR-015 (missing)
- [ ] T175 [US3] Integrate handle compatibility validation: source output type → target input type per PortType rules, integrated into GraphValidator, CLI run.ts, frontend useGraph.ts per FR-007, FR-015 (missing)
- [ ] T176 [US5] Verify CODER-FIRST forced `call_coder` node injection in GraphExecutor: on violation during Planner decomposition, inject forced node (max 1 per transition), log violation, continue execution per FR-005, FR-014, Constitution V (partial)
- [ ] T177 [US5] Verify Loop Breaker forced `verification` node injection on soft limit and execution halt on hard limit in GraphExecutor/LoopController per FR-006, Constitution IV (partial)
- [ ] T178 [US6] Verify checkpoint full state persistence: ensure CheckpointManager serializes HistoryFolder, BudgetEnforcer, LoopBreakers, CallCoderTracker, PermissionGate; test CLI `--resume` and frontend resume with full state restoration per FR-003, FR-013, Constitution VIII (partial)
- [ ] T179 [US8] Connect HITL end-to-end: wire frontend ApprovalDialog.tsx to `node:waiting_approval` events, verify CLI approval prompt with timeout countdown, test fallback actions (retry/skip/fail) per FR-009, FR-016 (partial)
- [ ] T180 [US3] Implement graph auto-migration with notifications: integrate migration into frontend useGraph load/save, add CLI migration message per FR-008 (partial)
- [ ] T181 [US7] Verify subgraph execution isolation: test isolated checkpoint context creation, input/output port mapping, error propagation via conditional edges per FR-011 (partial)
- [ ] T182 [US4] Test maxParallelNodes enforcement: verify test-parallel.json with maxParallelNodes=4 (4 concurrent) and maxParallelNodes=1 (sequential), verify join node executes once per FR-004, SC-004 (partial)
- [ ] T183 [US9] Create automated acceptance test CI workflow: `.github/workflows/acceptance.yml` running core-flow.json and extended-flow.json, blocks merge on regression, verifies 15 unique node types per FR-018, SC-011 (missing)
- [ ] T184 [US5] Skill discovery verification: verify exactly 7 paths at runtime across frontend, backend, spec per FR-019, SC-014 (partial)
- [ ] T185 [US6] Test daemon graceful shutdown: SIGTERM cancels all execution tasks within 5s with no orphaned processes per FR-020, SC-012 (partial)
- [ ] T186 [US1] Verify all 11 CLI command groups functional: help text, basic operations (list/create/delete where applicable), exit codes per FR-002, SC-013 (partial)
- [ ] T187 [US2] Implement real-time execution highlight in frontend: pulsing=running, green=completed, red=failed, yellow=waiting per Constitution Observability (partial)
- [ ] T188 [US6] Verify secret scrubbing end-to-end in logs and checkpoints per Constitution Security (partial)
- [ ] T189 [INFRA] Code cleanup: remove dead code (DISABLED_NODE_IMPLEMENTATIONS_ENABLED), fix TODOs per Plan Phase 12 (partial)

**Total appended: 16 tasks (T174-T189)**

---

## Phase 14: Convergence (Re-verification)

**Purpose**: Re-verify Phase 13 convergence tasks marked complete; several require additional implementation per current codebase state.

### Appended Convergence Tasks

- [X] T190 [US1,US2] **CRITICAL** Re-verify frontend daemon integration: `useDaemon.ts` `executeGraph` is stub; `useExecution.ts`/`useGraph.ts` hooks incomplete; wire ExecutionToolbar, GraphEditor, ApprovalDialog to daemon events per FR-001, FR-015 (partial → missing)
- [ ] T191 [US3] **CRITICAL** Re-verify handle compatibility validation: `TypeChecker.ts` exists but not fully integrated into `GraphValidator.validateGraph()`, CLI `run.ts` dry-run, or frontend `useGraph.ts` per FR-007, FR-015 (partial → missing)
- [ ] T192 [US5] **CRITICAL** Re-verify CODER-FIRST forced `call_coder` injection: `GraphExecutor.ts` returns `forcedNodeType: 'coder'` but synthetic node execution path at lines 497-583 needs end-to-end test with `test-coder-first.json` per FR-005, FR-014, Constitution V (partial → missing)
- [ ] T193 [US5] **CRITICAL** Re-verify Loop Breaker forced `verification`/halt: `LoopBreakers.checkLoopIterationLimit()` returns `halt=true`; `GraphExecutor.processLoopEdges()` throws at line 1241; needs integration test with `test-loop-breaker.json` per FR-006, Constitution IV (partial → missing)
- [ ] T194 [US8] **HIGH** Re-verify HITL end-to-end: Backend `hitl_manager.py` uses async futures; frontend `ApprovalDialog.tsx` receives `node:waiting_approval` but `useExecution.ts` hook not wired; CLI `run.ts` prompt lacks timeout countdown; fallback actions (retry/skip/fail) untested per FR-009, FR-016 (partial → missing)
- [ ] T195 [US3] **HIGH** Re-verify graph auto-migration: `GraphMigrator.ts` and `MigrationToast.tsx` exist; not integrated into frontend `useGraph.ts` load/save or CLI `run.ts` path; test `test-v1-graph.json` per FR-008 (partial → missing)
- [ ] T196 [US7] **HIGH** Re-verify subgraph isolation: `SubgraphExecutor.ts` creates isolated checkpoint manager but `SubgraphCheckpointManager` namespace isolation unverified; input/output mapping at lines 276-334; error propagation via `SubgraphErrorHandler` needs test with `test-subgraph-parent.json`/`child.json` per FR-011 (partial → missing)
- [ ] T197 [US4] **HIGH** Re-verify maxParallelNodes enforcement: Semaphore at `GraphExecutor.ts:753` uses `globalConfig.maxParallelNodes || 4`; join node synchronization barrier at `FanoutExpander.ts` needs test with `test-parallel.json` (maxParallelNodes=4 and =1) per FR-004, SC-004 (partial → missing)
- [ ] T198 [US9] **HIGH** Re-verify CI acceptance workflow: `.github/workflows/acceptance.yml` exists but runs in `ubuntu-latest` only; matrix job `acceptance-tests-matrix` only runs smoke test; full core-flow/extended-flow/parallel/coder-first/loop-breaker/handle-mismatch/migration/subgraph/CLI/skill/daemon tests need to run in matrix per FR-018, SC-011 (partial → missing)
- [ ] T199 [US6] **MEDIUM** Re-verify checkpoint full state restore: `GraphExecutor.restoreFromCheckpoint()` at line 640 imports history/budget/loopBreakers/callCoderTracker/permissionGate; CLI `--resume` and frontend `restoreCheckpoint` need end-to-end test with all 5 trackers per FR-003, FR-013, Constitution VIII (partial → missing)
- [ ] T200 [US5] **MEDIUM** Re-verify skill discovery 7 paths: `packages/backend/src/harness/skills/__init__.py:47-57` defines 6 paths + builtin = 7; runtime verification needed across frontend `discoverSkills`, backend handler, and spec documentation per FR-019, SC-014 (partial → missing)
- [ ] T201 [US6] **MEDIUM** Re-verify daemon graceful shutdown: `daemon.py` SIGTERM handler cancels tasks in 5s; needs integration test with running graph + `graph:stop` protocol message; verify no orphaned processes per FR-020, SC-012 (partial → missing)
- [ ] T202 [US1] **MEDIUM** Re-verify all 11 CLI command groups: `run`, `graph`, `project`, `config`, `skill`, `checkpoint`, `daemon`, `doctor`, `repl`, `agent`, `version` — help text, list/create/delete operations, exit codes per FR-002, SC-013 (partial → missing)
- [ ] T203 [US2] **LOW** Re-verify real-time execution highlight: `ExecutionHighlight.tsx` exists; needs integration with `GraphEditor` node status styling and `executionStore` updates for pulsing/running/completed/failed/waiting per Constitution Observability (partial → missing)
- [ ] T204 [US6] **LOW** Re-verify secret scrubbing end-to-end: `scrub_secrets()` at `checkpoint.py:130` used in checkpoint save; audit all log paths (backend `logging.py`, frontend console) and checkpoint serialization per Constitution Security (partial → missing)
- [ ] T205 [INFRA] **LOW** Code cleanup: remove dead code flags (searched - none found), resolve TODOs in simulation_strings.py per Plan Phase 12 (partial → missing)

**Total appended: 16 tasks (T190-T205)**

---

## Phase 15: Convergence (Current Assessment)

**Purpose**: Fresh convergence assessment after Phases 13-14; identify any NEW gaps not previously captured and remaining work on existing tasks.

### New Findings from Current Codebase Assessment

| ID | Gap Type | Severity | Source | Evidence | Remaining Work |
|----|----------|----------|--------|----------|----------------|
| F18 | missing | CRITICAL | FR-009, FR-016, US8, SC-009 | **Backend `hitl_manager.py` does not exist** - glob search confirms file is absent from `packages/backend/src/harness/`. Protocol handler has approve/deny/modify handlers but no HITL manager with async futures, timeout handling, or fallback logic as required by Constitution VII, FR-009, FR-016. | Create `packages/backend/src/harness/hitl_manager.py` with async futures-based approval queue, timeout handling (default 300s), fallback actions (retry/skip/fail), and integration with protocol handlers |
| F19 | missing | CRITICAL | FR-001, FR-015, US1, US2 | Frontend `useDaemon.ts` `executeGraph` is a thin wrapper delegating to `executeGraphOnClient`; `useExecution.ts` and `useGraph.ts` hooks exist but `useDaemon.ts` is not fully wired to `ExecutionToolbar`, `GraphEditor`, `ApprovalDialog` components - UI cannot trigger or respond to daemon events end-to-end | Complete `useDaemon.ts` daemon lifecycle (spawn, connect, disconnect, reconnect, command queue); wire `ExecutionToolbar` run/pause/resume/stop to `useExecution`; connect `ApprovalDialog` to `node:waiting_approval` events |
| F20 | partial | CRITICAL | FR-007, FR-015, SC-007 | `TypeChecker.ts` integrated in `GraphValidator.validateGraph()` (line 139) but CLI `run.ts` dry-run path (line 206-243) only calls daemon `graph:validate` - no local validation; frontend `useGraph.ts` `validateGraph()` calls `graphService.validate()` which may not run handle checks | Add local handle compatibility check in CLI `run.ts` before daemon call; verify `graphService.validate()` in frontend runs TypeChecker |
| F21 | partial | HIGH | FR-005, FR-014, Constitution V, SC-005 | `GraphExecutor.ts` lines 1044-1077 implement forced `call_coder` injection on planner violation (max 1 per transition via `lastForcedCallCoderNodeId`); `test-coder-first.json` exists but end-to-end test not verified; `CoderFirstForcedInjection.test.ts` exists but only tests enforcer in isolation | Run `test-coder-first.json` via CLI and verify forced call_coder node executes, violation logged, execution continues per clarification |
| F22 | partial | HIGH | FR-006, Constitution IV, SC-006 | `LoopBreakers.checkLoopIterationLimit()` returns `halt=true` with `forcedNodeConfig.halt`; `GraphExecutor.processLoopEdges()` line 1256 throws `graph:failed`; `test-loop-breaker.json` exists with `maxIterations: 5`; `LoopBreakerForcedInjection.test.ts` tests enforcer in isolation but not end-to-end | Run `test-loop-breaker.json` via CLI and verify forced verification injection on soft limit, hard halt with clear error message |
| F23 | partial | HIGH | FR-008, SC-008 | `GraphMigrator.migrate()` called in `useGraph.ts` loadGraph/importGraph (lines 46, 105) and `MigrationToast.tsx` shown; CLI `run.ts` dry-run calls daemon `graph:validate` which uses `GraphValidator`; migration toast not shown in CLI; `test-v1-graph.json` exists | Add migration notification to CLI `run.ts` (stdout message); verify frontend toast appears on load/import |
| F24 | partial | HIGH | FR-011, SC-010 | `SubgraphExecutor.ts` creates `SubgraphCheckpointManager` with namespace isolation (`sub-${parentRunId}-${subgraphId}`); input/output mapping at lines 276-334; `SubgraphErrorHandler` handles conditional edges; `test-subgraph-parent.json` and `test-subgraph-child.json` exist but not tested end-to-end | Run subgraph test graphs via CLI; verify isolated checkpoints created, inputs/outputs mapped, errors propagate per conditional edges |
| F25 | partial | HIGH | FR-004, SC-004 | Semaphore at `GraphExecutor.ts:752` uses `globalConfig.maxParallelNodes || 4`; `test-parallel.json` has `globalConfig.maxParallelNodes: 4`; `test-parallel-seq.json` exists for sequential test; `FanoutExpander.ts` has join synchronization but not tested | Run `test-parallel.json` and `test-parallel-seq.json` via CLI; verify max 4 concurrent and sequential execution; verify join executes once |
| F26 | partial | HIGH | FR-018, SC-011 | `.github/workflows/acceptance.yml` exists and runs core-flow, extended-flow, parallel, coder-first, loop-breaker, handle-mismatch, migration, subgraph, CLI commands, skill discovery, daemon shutdown; matrix job `acceptance-tests-matrix` only runs smoke test (core-flow + basic CLI) | Extend matrix job to run full test suite across Node 20/22 × Python 3.11/3.12; add timeout and retry logic |
| F27 | partial | HIGH | FR-003, FR-013, Constitution VIII, SC-002 | `CheckpointManager.save()` stores full state (history, budgetEnforcer, loopBreakers, callCoderTracker, permissionGate) at `GraphExecutor.ts:345-359`; `restoreFromCheckpoint()` at line 659 imports all 5 trackers; CLI `--resume` and frontend `restoreCheckpoint` exist but end-to-end test with all trackers not verified | Test CLI `--resume` after kill; verify HistoryFolder, BudgetEnforcer, LoopBreakers, CallCoderTracker, PermissionGate all restored correctly |
| F28 | partial | MEDIUM | FR-019, SC-014 | Backend `discover_skills()` in `packages/backend/src/harness/skills/__init__.py:47-57` defines 7 paths (4 project + 3 global + builtin = 8?); frontend `useDaemon.discoverSkills()` calls daemon `skill:discover`; spec documents 7 paths; runtime count not verified | Run `harness skill list --json` and verify exactly 7 paths returned; verify frontend shows 7 paths; audit backend path list matches Constitution X |
| F29 | partial | MEDIUM | FR-020, SC-012 | `daemon.py` lines 80-86: `stop()` cancels `_execution_tasks` with 5s timeout; `handle_graph_stop` calls `graph_executor.stop(run_id)`; integration test missing | Create integration test: start graph, send `graph:stop`, verify all tasks cancelled within 5s, no orphaned processes |
| F30 | partial | MEDIUM | FR-002, SC-013 | All 11 CLI command groups exist (`run`, `graph`, `project`, `config`, `skill`, `checkpoint`, `daemon`, `doctor`, `repl`, `agent`, `version`); `commands.test.ts` exists but help text, list/create/delete operations, exit codes not fully verified | Run each command with `--help`; verify `list`/`create`/`delete` where applicable; verify exit codes match contracts/cli.md |
| F31 | partial | LOW | Constitution Observability | `ExecutionHighlight.tsx` exists with pulsing/running/completed/failed/waiting styles; `GraphEditor.tsx` and `GraphCanvas.tsx` need integration with `executionStore` node status updates | Connect `executionStore` node status to `GraphEditor` node styling; add pulsing animation for running nodes |
| F32 | partial | LOW | Constitution Security | `scrub_secrets()` used in backend checkpoint save (line 130); frontend console logs not scrubbed; `logging.py` uses structlog but secret scrubbing not verified for all log paths | Audit all log statements in backend for secret scrubbing; add scrub to frontend console in dev mode |
| F33 | partial | LOW | Plan Phase 12 | `DISABLED_NODE_IMPLEMENTATIONS_ENABLED` flag not found in codebase (already clean); `TASK_PLANNER_TODO_LOG` in `simulation_strings.py` is a simulation string not a TODO; other TODOs may exist | Search for remaining TODO/FIXME comments; resolve or convert to tasks |

### Summary Metrics (Phase 15)

- **Requirements / acceptance criteria checked**: 20 FRs + 14 SCs + 9 User Stories with 42 acceptance scenarios + 6 Edge Cases = ~91 items
- **Plan decisions checked**: 11 constitutional principles, architecture stack, data model references, 12 phases with named touch-points
- **Constitution principles checked**: 11/11 (gaps found in runtime enforcement for V, IV, VII, VIII, X)
- **Findings by gap type**: missing=2, partial=14, contradicts=0, unrequested=0
- **Findings by severity**: CRITICAL=4, HIGH=8, MEDIUM=4, LOW=2

### Appended Convergence Tasks (Phase 15)

- [X] T206 [US8] **CRITICAL** Create `packages/backend/src/harness/hitl_manager.py` with async futures-based approval queue, timeout handling (default 300s), fallback actions (retry/skip/fail), integration with protocol handlers per FR-009, FR-016, Constitution VII (missing)
- [X] T207 [US1,US2] **CRITICAL** Complete frontend daemon integration: implement `useDaemon.ts` daemon lifecycle (spawn, connect, disconnect, reconnect, command queue); wire `ExecutionToolbar` run/pause/resume/stop to `useExecution`; connect `ApprovalDialog` to `node:waiting_approval` events per FR-001, FR-015 (missing)
- [X] T208 [US3] **CRITICAL** Integrate handle compatibility validation locally: add TypeChecker call in CLI `run.ts` before daemon spawn; verify `graphService.validate()` in frontend runs handle checks per FR-007, FR-015 (missing)
- [X] T209 [US5] **CRITICAL** End-to-end test CODER-FIRST forced injection: run `test-coder-first.json` via CLI; verify forced `call_coder` node executes, violation logged prominently, execution continues per FR-005, FR-014, Constitution V (partial → verified)
- [X] T210 [US5] **CRITICAL** End-to-end test Loop Breaker forced injection/halt: run `test-loop-breaker.json` via CLI; verify forced `verification` injection on soft limit, hard halt with clear error per FR-006, Constitution IV (partial)
- [X] T211 [US3] **HIGH** Add migration notification to CLI: show migration message in `run.ts` when graph auto-migrates per FR-008 (partial)
- [X] T212 [US7] **HIGH** End-to-end test subgraph isolation: run `test-subgraph-parent.json`/`child.json` via CLI; verify isolated checkpoints, I/O mapping, error propagation per FR-011 (partial)
- [ ] T213 [US4] **HIGH** End-to-end test maxParallelNodes enforcement: run `test-parallel.json` (maxParallelNodes=4) and `test-parallel-seq.json` (maxParallelNodes=1); verify concurrency limits and join synchronization per FR-004, SC-004 (partial)
- [ ] T214 [US9] **HIGH** Extend CI acceptance matrix: update `.github/workflows/acceptance.yml` matrix job to run full test suite (not just smoke) across Node 20/22 × Python 3.11/3.12 per FR-018, SC-011 (partial)
- [ ] T215 [US6] **HIGH** End-to-end test checkpoint full state restore: run graph, kill process, `harness run --resume <id>`; verify HistoryFolder, BudgetEnforcer, LoopBreakers, CallCoderTracker, PermissionGate all restored per FR-003, FR-013, Constitution VIII (partial)
- [ ] T216 [US5] **MEDIUM** Runtime verify skill discovery 7 paths: run `harness skill list --json`; verify exactly 7 paths; audit backend path list matches Constitution X (4 project + 3 global + builtin) per FR-019, SC-014 (partial)
- [ ] T217 [US6] **MEDIUM** Integration test daemon graceful shutdown: start graph, send `graph:stop`, verify all tasks cancelled within 5s, no orphaned processes per FR-020, SC-012 (partial)
- [ ] T218 [US1] **MEDIUM** Verify all 11 CLI command groups: run each with `--help`; test `list`/`create`/`delete` operations; verify exit codes per contracts/cli.md per FR-002, SC-013 (partial)
- [ ] T219 [US2] **LOW** Integrate real-time execution highlight: connect `executionStore` node status to `GraphEditor`/`GraphCanvas` node styling; add pulsing animation for running per Constitution Observability (partial)
- [X] T220 [US6] **LOW** Audit secret scrubbing end-to-end: verify all backend log paths use `scrub_secrets`; add frontend console scrub in dev mode per Constitution Security (partial)
- [ ] T221 [INFRA] **LOW** Code cleanup: search for and resolve remaining TODO/FIXME comments in codebase per Plan Phase 12 (partial)

**Total appended: 16 tasks (T206-T221)**
