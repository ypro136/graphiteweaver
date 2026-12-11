# Implementation Plan: Complete Phase 1 Implementation

**Branch**: `001-complete-phase1-implementation` | **Date**: 2026-12-05 | **Spec**: specs/001-complete-phase1-implementation/spec.md

**Input**: Feature specification from `/specs/001-complete-phase1-implementation/spec.md`

**Note**: This template is filled in by the `/speckit.plan` command; its definition describes the execution workflow.

## Summary

Complete Phase 1 of the GraphiteWeaver (Harness) graph-first LLM orchestration framework by addressing 12 CRITICAL implementation gaps. The project has exceptional specifications but ~40% implementation completeness. This plan covers: NDJSON-over-stdio transport (Constitution VII), all 11 CLI command groups, checkpoint save/load/resume, maxParallelNodes enforcement, CODER-FIRST and Loop Breaker forced node injection, handle compatibility validation, graph migration integration, HITL protocol connection, backend protocol handlers, subgraph execution, extended-flow.json with 15 unique node types, and automated acceptance tests.

## Technical Context

**Language/Version**: TypeScript 5.x (frontend, CLI, graph-executor, shared), Python 3.11+ (backend)

**Primary Dependencies**: 
- Frontend: React 18, @xyflow/react (React Flow), Vite, Tailwind CSS, Vitest
- Backend: LangGraph, SQLite (via LangGraph SqliteSaver), Pydantic 2, structlog
- Shared: Zod (schema validation), pnpm 8+, Turborepo
- CLI: Node.js child_process for daemon spawn, Commander.js for CLI framework

**Storage**: SQLite via LangGraph SqliteSaver for checkpoints (`{project}/.harness/checkpoints.db` and `~/.harness/ad-hoc/checkpoints.db`); file-based graph JSON storage

**Testing**: Vitest (frontend), Jest (shared, CLI, graph-executor), pytest (backend), GitHub Actions CI matrix (Node 20 + Python 3.11)

**Target Platform**: Linux/macOS/Windows (desktop via Electron/Tauri, CLI, browser dev mode)

**Project Type**: Monorepo with desktop app (Electron/Tauri), CLI tool, and local daemon

**Performance Goals**: Graph execution start <2s; checkpoint save/load <500ms; maxParallelNodes=4 enforced with <5% overhead; daemon startup <1s

**Constraints**: NDJSON over stdio only (no HTTP/WebSocket per Constitution VII); Phase 1 simulation-only (no LLM calls); 15 fixed node types; single-process daemon; no sandboxing in Phase 1; Constitution V (CODER-FIRST) and VIII (Loop Breakers) enforced at runtime

**Scale/Scope**: 5 packages (shared, frontend, backend, cli, graph-executor); ~15 node types; 11 CLI command groups; 2 built-in acceptance graphs (core-flow, extended-flow); 7 skill discovery paths

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Notes |
|-----------|--------|-------|
| I. Graph-First Architecture | ✅ Pass | Spec enforces graph as runtime blueprint |
| II. Typed Node Architecture | ✅ Pass | 15 fixed node types, closed set for Phase 1 |
| III. Simulation-First Development | ✅ Pass | Phase 1 uses string-append simulators |
| IV. Deterministic Loop Breakers | ✅ Pass | FR-006 enforces with forced verification injection |
| V. CODER-FIRST Code Production | ✅ Pass | FR-005 enforces with forced call_coder injection (soft guard) |
| VI. Shared Types as Source of Truth | ✅ Pass | packages/shared is single source; schema drift = build error |
| VII. NDJSON Daemon Protocol | ✅ Pass | FR-001 mandates stdio transport; frontend uses bridge in dev |
| VIII. Checkpointing & Durability | ✅ Pass | FR-003, FR-013 persist full state to SQLite |
| IX. Configuration-Driven | ✅ Pass | Assumptions reference config-schema.md with precedence |
| X. Skill Discovery | ✅ Pass | FR-019 requires exactly 7 paths |
| XI. Monorepo Modularity | ✅ Pass | 5 packages with strict boundaries |

**No violations detected** — all 11 constitutional principles are satisfied by the specification.

## Project Structure

### Documentation (this feature)

```text
specs/001-complete-phase1-implementation/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output (/speckit.plan command)
├── data-model.md        # Phase 1 output (/speckit.plan command)
├── quickstart.md        # Phase 1 output (/speckit.plan command)
├── contracts/           # Phase 1 output (/speckit.plan command)
└── tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
# Monorepo structure (Turborepo with 5 packages)
packages/
├── shared/                    # TypeScript types, Zod schemas, protocol messages
│   ├── src/
│   │   ├── types.ts           # Core types: Graph, Node, Edge, ExecutionContext, ProtocolMessage
│   │   ├── node-registry.ts   # 15 node type definitions with ports/config/simulators
│   │   ├── graph-schema.ts    # Graph JSON schema with Zod validation
│   │   ├── config-schema.ts   # Configuration schema (maxParallelNodes, budgets, etc.)
│   │   ├── protocol.ts        # NDJSON protocol message types
│   │   └── index.ts           # Public exports
│   ├── tests/
│   └── package.json
│
├── graph-executor/            # TypeScript execution engine
│   ├── src/
│   │   ├── GraphExecutor.ts   # Main orchestrator (to be refactored into focused classes)
│   │   ├── ExecutionPlanner.ts      # Dependency resolution, phase planning
│   │   ├── NodeOrchestrator.ts      # Node execution, semaphore, permissions
│   │   ├── CheckpointCoordinator.ts # Checkpoint save/load, history
│   │   ├── LoopController.ts        # Loop edges, loop breakers, forced nodes
│   │   ├── BudgetController.ts      # Budget enforcement, token tracking
│   │   ├── ProtocolEmitter.ts       # NDJSON message creation
│   │   ├── NodeSimulators.ts        # String-append simulators for 15 node types
│   │   ├── GraphValidator.ts        # Handle compatibility, migration, validation
│   │   ├── HistoryFolder.ts         # Context history management (KEEP_RECENT/CONDENSE_EVERY)
│   │   ├── BudgetEnforcer.ts        # Token/step/USD/wall-clock budgets
│   │   ├── LoopBreakers.ts          # Loop breaker guards with forced node injection
│   │   ├── CoderFirstEnforcer.ts    # CODER-FIRST validation with forced call_coder
│   │   ├── CallCoderTracker.ts      # Single-unit-per-call tracking
│   │   ├── PermissionGate.ts        # Filesystem allow/deny rules
│   │   └── index.ts
│   ├── tests/
│   └── package.json
│
├── cli/                       # TypeScript CLI (Commander.js)
│   ├── src/
│   │   ├── commands/
│   │   │   ├── run.ts           # harness run --graph --resume
│   │   │   ├── graph.ts         # harness graph (list, validate, migrate)
│   │   │   ├── project.ts       # harness project (init, list)
│   │   │   ├── config.ts        # harness config (get, set, list)
│   │   │   ├── skill.ts         # harness skill (list, sync)
│   │   │   ├── checkpoint.ts    # harness checkpoint (list, show, delete)
│   │   │   ├── daemon.ts        # harness daemon (start, stop, status)
│   │   │   ├── doctor.ts        # harness doctor (validate env, deps)
│   │   │   ├── repl.ts          # harness repl (interactive session)
│   │   │   ├── agent.ts         # harness agent (manage agents)
│   │   │   └── version.ts       # harness version (show, check, upgrade)
│   │   ├── DaemonClient.ts      # NDJSON stdio transport to backend
│   │   ├── ConfigManager.ts     # Config loading with precedence
│   │   └── index.ts
│   ├── tests/
│   └── package.json
│
├── frontend/                  # React + React Flow editor (Vite)
│   ├── src/
│   │   ├── components/
│   │   │   ├── GraphEditor.tsx      # React Flow canvas with drag-drop
│   │   │   ├── PropertiesPanel.tsx  # Node/edge config editor
│   │   │   ├── NodePalette.tsx      # Draggable node types
│   │   │   ├── ExecutionToolbar.tsx # Run, pause, resume, stop, step
│   │   │   ├── ApprovalDialog.tsx   # HITL approval UI
│   │   │   ├── MigrationToast.tsx   # Graph migration notification
│   │   │   └── ConnectionStatus.tsx # Daemon connection indicator
│   │   ├── hooks/
│   │   │   ├── useExecution.ts      # Execution state, NDJSON handling
│   │   │   ├── useDaemon.ts         # Daemon lifecycle, stdio bridge
│   │   │   └── useGraph.ts          # Graph load/save/validate
│   │   ├── pages/
│   │   │   ├── EditorPage.tsx
│   │   │   └── DashboardPage.tsx
│   │   ├── services/
│   │   │   ├── DaemonBridge.ts      # stdio↔WebSocket bridge for browser dev
│   │   │   └── ProtocolHandler.ts   # NDJSON message routing
│   │   ├── App.tsx
│   │   └── main.tsx
│   ├── tests/
│   └── package.json
│
├── backend/                   # Python LangGraph daemon
│   ├── src/
│   │   ├── harness/
│   │   │   ├── daemon.py            # Main daemon entry, stdio server
│   │   │   ├── protocol.py          # NDJSON message parsing/handling
│   │   │   ├── graph_executor.py    # LangGraph integration, checkpointing
│   │   │   ├── node_executors/      # Real executors (Phase 2) / simulators (Phase 1)
│   │   │   ├── checkpoint_manager.py # SqliteSaver wrapper
│   │   │   ├── subgraph_executor.py # Isolated subgraph execution
│   │   │   ├── hitl_manager.py      # HITL approval with async futures
│   │   │   └── config.py            # Pydantic config models
│   │   └── __main__.py
│   ├── tests/
│   ├── pyproject.toml
│   └── requirements.txt
│
├── graphs/                    # Built-in graph definitions
│   ├── core-flow.json           # Core acceptance test graph
│   ├── extended-flow.json       # Extended acceptance test (15 unique nodes)
│   ├── single-loop.json
│   ├── planner.json
│   └── planner-step-subgraph.json
│
├── turbo.json                 # Turborepo pipeline config
├── package.json               # Root package.json with workspaces
├── pnpm-workspace.yaml
└── .github/workflows/ci.yml   # GitHub Actions CI matrix
```

**Structure Decision**: Monorepo (Option 2 variant) — 5 packages matching Constitution XI: `shared`, `graph-executor`, `cli`, `frontend`, `backend`. The `backend` is Python (not Node.js) per Constitution Technology Stack. Built-in graphs live in `graphs/` at repo root.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| (none) | All constitutional principles satisfied | N/A |