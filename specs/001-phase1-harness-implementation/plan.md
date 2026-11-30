# Implementation Plan: Phase 1 Harness Implementation

**Branch**: `001-phase1-harness-implementation` | **Date**: 2025-11-23 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-phase1-harness-implementation/spec.md`

## Summary

Build a graph-first LLM harness for software development where every project starts by defining an executable visual architecture (node graph) that controls both control flow and context/data flow. Phase 1 delivers a complete React Flow node-graph editor with 15 typed node types and a Python LangGraph backend daemon, communicating via NDJSON protocol, with zero LLM calls — each node executes a deterministic string-append simulation to validate the entire graph execution engine before Phase 2 LLM integration.

## Technical Context

**Language/Version**: TypeScript 5.3+ (frontend, CLI, shared, graph-executor), Python 3.11+ (backend)

**Primary Dependencies**: 
- Frontend: React 18, React Flow (@xyflow/react), Vite, Tailwind CSS, Zustand, TanStack Query, Lucide React
- Backend: LangGraph, LangChain Core, Pydantic 2, PyYAML, SQLite3, httpx, OpenAI/Anthropic/Google/Groq SDKs, MCP, Docker, Watchdog, Click, Rich, structlog, tenacity
- Shared: Zod, UUID
- CLI: Commander, Chalk, Ora, Inquirer, js-yaml, Conf
- Graph-Executor: Zustand, Dagre
- Build: Turborepo, pnpm 8+, TypeScript, ESLint, Prettier, Jest, Vitest, pytest, Ruff, MyPy

**Storage**: SQLite (LangGraph checkpointing per-project at `{project}/.harness/checkpoints.db`), YAML config files, JSON graph definitions, Markdown memory (AGENTS.md), filesystem for skills/plugins

**Testing**: Jest (frontend, CLI, shared, graph-executor), Vitest (frontend components), pytest (backend), automated graph engine tests, manual UI testing for editor

**Target Platform**: Linux/macOS/Windows (Node.js 20+, Python 3.11+), runs locally as development tool

**Project Type**: Monorepo with 5 packages (shared, frontend, backend, cli, graph-executor) + global CLI binary

**Performance Goals**: 
- Editor: 60fps canvas with 100+ nodes
- Daemon startup: <2s cold start
- Graph execution (simulation): <500ms for Core Flow
- Checkpoint save/load: <100ms
- NDJSON message latency: <10ms

**Constraints**: 
- Zero LLM calls in Phase 1 (string-append simulation only)
- NDJSON over stdin/stdout only (no HTTP/WebSocket)
- SQLite only for checkpoints (no PostgreSQL)
- 15 MVP node types only (no additional types from plan.md)
- Graph schema migrations forward-only
- Config precedence: defaults → global → project → env

**Scale/Scope**: 
- 15 node types, 4 edge conditions, 3 built-in graphs
- 5 CLI command groups with ~20 subcommands
- 7 skill discovery paths
- ~50 TypeScript types in shared package
- ~30 Python modules in backend

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Notes |
|-----------|--------|-------|
| I. Graph-First Architecture | ✅ Pass | Core to spec — graphs are executable blueprints |
| II. Typed Node Architecture | ✅ Pass | 15 MVP types defined with ports/config |
| III. Simulation-First Development | ✅ Pass | Phase 1 explicitly string-append only |
| IV. Deterministic Loop Breakers | ✅ Pass | FR-020, FR-022, FR-023, FR-024 codified |
| V. CODER-FIRST Code Production | ✅ Pass | FR-019 enforces in simulation |
| VI. Shared Types as Source of Truth | ✅ Pass | FR-016 mandates packages/shared |
| VII. NDJSON Daemon Protocol | ✅ Pass | FR-005, protocol.md defines |
| VIII. Checkpointing & Durability | ✅ Pass | FR-009 mandates per-project SQLite at `{project}/.harness/checkpoints.db` |
| IX. Configuration-Driven | ✅ Pass | FR-013, config-schema.md defines |
| X. Skill Discovery & Progressive Disclosure | ✅ Pass | FR-014, FR-015, 7 paths defined |
| XI. Monorepo Modularity | ✅ Pass | SPEC/monorepo.md defines 5 packages |

**All gates pass** — no violations requiring justification.

## Project Structure

### Documentation (this feature)

```text
specs/001-phase1-harness-implementation/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output
├── quickstart.md        # Phase 1 output
├── contracts/           # Phase 1 output
│   ├── graph-schema.json
│   ├── protocol-messages.json
│   ├── config-schema.json
│   └── cli-commands.json
└── tasks.md             # Phase 2 output (/speckit.tasks command)
```

### Source Code (repository root)

```text
harness/
├── .github/
│   └── workflows/           # CI/CD pipelines
├── .turbo/                  # Turborepo cache
├── apps/                    # (empty - no standalone apps)
├── packages/
│   ├── shared/              # Shared types, utilities, schemas
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── types/
│   │   │   │   ├── graph.ts
│   │   │   │   ├── nodes.ts
│   │   │   │   ├── config.ts
│   │   │   │   ├── protocol.ts
│   │   │   │   └── execution.ts
│   │   │   ├── schemas/
│   │   │   │   ├── graph.schema.json
│   │   │   │   ├── config.schema.json
│   │   │   │   └── protocol.schema.json
│   │   │   ├── utils/
│   │   │   │   ├── id.ts
│   │   │   │   ├── path.ts
│   │   │   │   ├── validation.ts
│   │   │   │   └── serialization.ts
│   │   │   └── constants/
│   │   │       ├── node-types.ts
│   │   │       ├── node-registry.ts
│   │   │       └── error-codes.ts
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   ├── frontend/            # React + React Flow editor
│   │   ├── public/
│   │   ├── src/
│   │   │   ├── main.tsx
│   │   │   ├── App.tsx
│   │   │   ├── styles/
│   │   │   ├── components/
│   │   │   │   ├── ui/
│   │   │   │   ├── editor/
│   │   │   │   ├── nodes/      # 15 custom node components
│   │   │   │   ├── edges/
│   │   │   │   ├── layout/
│   │   │   │   └── dialogs/
│   │   │   ├── hooks/
│   │   │   ├── stores/
│   │   │   ├── services/
│   │   │   ├── pages/
│   │   │   ├── utils/
│   │   │   └── types/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── vite.config.ts
│   │   └── tailwind.config.js
│   │
│   ├── backend/             # Python LangGraph daemon
│   │   ├── pyproject.toml
│   │   ├── src/
│   │   │   └── harness/
│   │   │       ├── __init__.py
│   │   │       ├── main.py
│   │   │       ├── daemon.py
│   │   │       ├── config/
│   │   │       ├── graph/
│   │   │       ├── nodes/
│   │   │       ├── protocol/
│   │   │       ├── llm/              # STUB ONLY — Phase 2+ (real LLM integration)
│   │   │       ├── tools/
│   │   │       ├── projects/
│   │   │       ├── skills/
│   │   │       ├── agents/
│   │   │       ├── mcp/              # STUB ONLY — Phase 2+ (MCP server connections)
│   │   │       ├── plugins/          # STUB ONLY — Phase 2+ (plugin system)
│   │   │       ├── sandbox/          # STUB ONLY — Phase 2+ (config only in Phase 1)
│   │   │       └── utils/
│   │   ├── tests/
│   │   └── requirements*.txt
│   │
│   ├── cli/                 # TypeScript CLI
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── commands/
│   │   │   ├── utils/
│   │   │   └── types/
│   │   ├── package.json
│   │   └── tsconfig.json
│   │
│   └── graph-executor/      # Graph execution engine (TypeScript)
│       ├── src/
│       │   ├── index.ts
│       │   ├── engine/
│       │   ├── simulation/
│       │   ├── validation/
│       │   ├── layout/
│       │   └── types/
│       ├── package.json
│       └── tsconfig.json
│
├── specs/                   # SPEC documents
├── graphs/                  # Built-in graph definitions
├── turbo.json
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── .eslintrc.js
├── .prettierrc
└── .gitignore
```

**Structure Decision**: Monorepo Option 2 (Web application with separate frontend/backend) as defined in SPEC/monorepo.md — 5 packages under `packages/` with `shared` as the foundation consumed by all others.

## Complexity Tracking

> No constitution violations — all principles satisfied by design.

---

## Phase 0: Research Tasks

Based on the spec and technical context, the following research tasks will be executed to resolve implementation details:

| Task ID | Research Topic | Output |
|---------|----------------|--------|
| R-001 | React Flow custom node type patterns for 15 node types with config panels | Best practices for node components, handle placement, config panel integration |
| R-002 | LangGraph checkpointing with SQLite — per-project isolation, migration compatibility | Checkpointer configuration, serialization format, version handling |
| R-003 | NDJSON protocol implementation over child_process stdin/stdout | Framing, correlation IDs, backpressure, heartbeat patterns |
| R-004 | Turborepo monorepo configuration for 5 packages with shared types | Pipeline definitions, dependency graph, caching strategy |
| R-005 | Graph validation algorithms: cycle detection (dependsOn), orphan detection, handle compatibility | Dagre/topological sort, React Flow validation integration |
| R-006 | Skill discovery from 7 paths with progressive disclosure and mtime caching | File watching, frontmatter parsing, cache invalidation |
| R-007 | Configuration loading with 4-level precedence and path resolution | YAML merge strategy, env override parsing, ~/{project}/{config_dir} expansion |
| R-008 | Subgraph execution with input/output mapping in LangGraph | Nested graph invocation, state transfer, checkpoint isolation |
| R-009 | Human-in-the-loop integration: NDJSON pause/resume, approval dialog patterns | node:waiting_approval protocol, UI dialog, CLI prompt, timeout handling |
| R-010 | String-append simulation framework for 15 node types with deterministic logs | Simulation registry, log format compliance, acceptance test harness |

**Output**: `research.md` with Decision/Rationale/Alternatives for each topic.

---

## Phase 1: Design Artifacts

### 1. Data Model (`data-model.md`)

Entities derived from spec Key Entities section:

| Entity | Key Fields | Relationships | Validation Rules |
|--------|------------|---------------|------------------|
| Graph | id, name, version, nodes[], edges[], viewport, metadata, createdAt, updatedAt | Has many Nodes, Edges; belongs to Project | Version >= 1; entryPoints exist in nodes; no cycles in dependsOn |
| Node | id, type (15 enum), position, config, inputValues?, outputValues?, status, dependsOn[] | Belongs to Graph; has subgraphId? | Type in NODE_REGISTRY; config matches node type schema; dependsOn acyclic |
| Edge | id, source, target, sourceHandle?, targetHandle?, condition (4 enum), dataType? | Connects two Nodes in Graph | Source/target exist; handles compatible; condition valid |
| Project | name, path, graphId?, config?, lastOpened, hasGraph, hasConfig | Has Graph, Config, Skills, Plugins, Checkpoints | Path exists; .harness/ structure created |
| ExecutionRun | runId, graphId, projectRoot, variables, fileOps[], symbolIndex?, repoMap?, memory?, skills?, subagents?, status, startedAt, completedAt | Belongs to Graph; has Checkpoints, LogEntries | runId unique; status in {running, completed, failed, paused} |
| Checkpoint | id, graphId, runId, nodeId, createdAt, state (serialized LangGraph), sizeBytes | Belongs to ExecutionRun | nodeId exists in graph; state valid JSON |
| Skill | name, path, source (5 enum), frontmatter, content?, loadedAt, hasContent | Discovered from 7 paths | Frontmatter valid; name unique per source |
| AgentConfig | id, name, model, systemPrompt?, temperature, maxTokens, toolAllowlist[], toolBlocklist[], permissionRules[], sandboxConfig | Referenced by agent nodes | model exists in providers; toolAllowlist/Blocklist valid |
| Configuration | providers[], roles, budgets, projects, agents[], skills, mcp, plugins, sandbox, cli | Global + Project + Env layers | Schema valid; roles reference existing models; budgets >= 0 |

State Transitions:
- NodeStatus: idle → queued → running → completed/failed/waiting_approval/retrying/skipped
- ExecutionRun: created → running → completed/failed/paused → (resume) → running...

### 2. Contracts (`contracts/`)

| Contract File | Description | Format |
|---------------|-------------|--------|
| `graph-schema.json` | GraphDefinition, GraphNode, GraphEdge, GraphMetadata JSON Schema | JSON Schema Draft-07 |
| `protocol-messages.json` | All NDJSON ProtocolMessage types with payloads | JSON Schema Draft-07 |
| `config-schema.json` | HarnessConfig with all sections | JSON Schema Draft-07 |
| `cli-commands.json` | CLI command definitions, arguments, options | JSON (commander.js compatible) |

### 3. Quickstart Guide (`quickstart.md`)

Validation scenarios proving feature works end-to-end:

1. **Core Flow Acceptance Test**: Create graph in editor → Run → Verify exact log match
2. **Extended Flow Acceptance Test**: Create 15-node graph → Run → Verify all 15 messages
3. **CLI Project Workflow**: `harness project create` → `harness run` → `harness checkpoint list`
4. **Built-in Graph Execution**: `harness run "task"` (no project graph) → Single-Loop executes
5. **Graph Persistence**: Save graph → Reload → Verify nodes/edges/config intact
6. **Checkpoint Resume**: Run graph → Kill daemon → `harness run --resume <chk>` → Continues
7. **Config Precedence**: Set global → Override project → Override env → Verify effective config
8. **Skill Discovery**: Add skill to 7 paths → `harness skill list` → Verify all found
9. **Parallel Fan-out**: Create graph with dependsOn → Run → Verify concurrent execution timestamps
10. **Human-in-the-Loop**: Run graph with HITL node → Approve via UI → Verify continuation

---

## Phase 2 Preview (for `/speckit.tasks`)

The implementation will be broken into tasks across 5 packages:

| Package | Key Tasks |
|---------|-----------|
| `shared` | Types, schemas, validation, node registry, constants |
| `graph-executor` | GraphExecutor, NodeExecutor, EdgeRouter, DependencyResolver, CheckpointManager, Phase1Simulator, GraphValidator |
| `frontend` | Editor, Canvas, 15 Node Components, PropertiesPanel, ExecutionLog, DaemonClient, Stores |
| `backend` | Daemon, ConfigLoader, GraphExecutor (LangGraph), 15 Node Implementations, ProtocolHandler, CheckpointStore |
| `cli` | Commands (run, graph, project, config, skill, agent, checkpoint, daemon, doctor, repl), DaemonClient |

**Estimated Task Count**: ~250 tasks across packages (detailed breakdown in tasks.md)