# Harness Constitution

## Core Principles

### I. Graph-First Architecture
Every project begins by defining an executable visual architecture — a node graph that controls both control flow and context/data flow. The graph is the runtime blueprint; no implicit execution paths exist outside the declared graph. Graphs are serialized to JSON, versioned, and executable by the LangGraph backend.

### II. Typed Node Architecture
All execution is decomposed into typed nodes (Agent, Tool, Control, I/O categories). The 15 MVP node types — Prompt Engineer, Planner, Reasoner, Coder, Verification, File Getter, User Interaction, Manipulate, Build/Run, Task Planner, Subagent Spawner, Skill Loader, Memory Manager, Context Manager, Human-in-the-Loop — form a closed set for Phase 1. Each node declares its input/output ports, configuration schema, and simulation behavior. New node types require graph schema migration.

### III. Simulation-First Development (Phase 1)
Phase 1 executes graphs with zero LLM calls. Every node appends a deterministic string to a visible execution log. This validates the entire graph execution engine — conditional branching, loop-back logic, state management, subagent delegation, context isolation, human-in-the-loop interrupts, and checkpointing — before any model integration. Phase 2 replaces string-append simulators with real tool/LLM executors behind the same interfaces.

### IV. Deterministic Loop Breakers
All cycles (Reasoner → Coder → Verification → Reasoner) are bounded by explicit guards: max retries (3), verification success, human intervention, step budgets (60), token budgets (300K), USD budgets ($1.00), and wall-clock limits (3600s). Repeated identical calls, 3× same-tool success without verification, and 5× success without build/run/verify trigger mandatory escape hatches. Read-before-edit and anti-read rules are enforced at the Reasoner node.

### V. CODER-FIRST Code Production
90–100% of code originates from `call_coder` tool invocations (one function/class per call). The Reasoner selects actions via structured JSON; direct file writes by the Reasoner are prohibited. Manipulate nodes execute writes only after Coder output. Single-unit-per-call sizing is enforced by the Planner during decomposition.

### VI. Shared Types as Source of Truth
The `packages/shared` TypeScript definitions (`types.ts`) are the single source of truth for node types, port definitions, configuration schemas, graph schema, protocol messages, and execution context. Frontend (React Flow), backend (Python/Pydantic), CLI, and graph-executor all consume these types. Schema drift is a build-breaking error.

### VII. NDJSON Daemon Protocol
Frontend and backend communicate exclusively via newline-delimited JSON over stdin/stdout. The frontend spawns the backend as a long-running daemon; messages are correlated by ID. Protocol versioning is explicit; backward compatibility is mandatory. Health checks and heartbeats detect backend liveness.

### VIII. Checkpointing & Durability from Phase 1
Full LangGraph SQLite checkpointing is enabled from Phase 1. Every node execution creates a checkpoint; graphs resume exactly from interruption points. Checkpoints are stored per-project (`{project}/.harness/checkpoints.db`) and survive daemon restarts. Graph version migration preserves checkpoint compatibility.

### IX. Configuration-Driven with Explicit Precedence
Configuration loads in order: defaults → global (`~/.config/harness/config.yaml`) → project (`{project}/.harness/config.yaml`) → environment (`HARNESS_*`). All values are overridable. Provider registry, role models, budgets, agents, skills, MCP, plugins, sandbox, and CLI settings are declarative. Path resolution supports `~`, `{project}`, `{config_dir}`, and `${VAR}`.

### X. Skill Discovery & Progressive Disclosure
Skills are discovered from 7 standard paths:
1. **Claude Code** — `~/.claude/skills/`
2. **OpenCode** — `~/.opencode/skills/`
3. **Harness Global** — `~/.config/harness/skills/`
4. **Harness Project** — `{project}/.harness/skills/`
5. **Project Specs** — `{project}/.specify/skills/`
6. **Workspace Skills** — `{workspace}/.skills/`
7. **Built-in Skills** — bundled with Harness distribution
Frontmatter loads first; full content loads on demand. Caching by mtime with configurable TTL. Auto-invoke metadata and `@skill` mentions expand at graph-build time, not runtime.

### XI. Monorepo Modularity
The codebase is a Turborepo with five packages: `shared` (types), `frontend` (React Flow editor), `backend` (Python LangGraph daemon), `cli` (TypeScript CLI), `graph-executor` (TypeScript execution engine). Package boundaries are strict; `shared` has no dependencies on other packages. Build pipeline: `shared` → `graph-executor`/`cli` → `frontend`/`backend`.

## Additional Constraints

### Technology Stack
- **Frontend**: React 18 + TypeScript + React Flow (@xyflow/react) + Vite + Tailwind CSS
- **Backend**: Python 3.11+ + LangGraph + SQLite + Pydantic 2
- **Communication**: NDJSON over child_process spawn (no HTTP, no WebSockets)
- **Package Manager**: pnpm 8+ with Turborepo
- **Testing**: Vitest (frontend), Jest (shared/CLI/graph-executor), pytest (backend)
- **CI/CD**: GitHub Actions with matrix for Node 20 + Python 3.11

The frontend package uses Vitest; shared, CLI, and graph-executor use Jest. Both runners are supported by the monorepo; packages do not introduce a second runner.

### Security & Permissions
- No authentication for local daemon (PID file 600, config 600, checkpoints 600)
- Path traversal protection: all file paths resolved against allowed paths
- Filesystem permission gates: declarative allow/deny rules, first-match-wins, subagent restriction
- Human-in-the-Loop mandatory for: file edits, bash execution, deletions, expensive API calls
- Secret scrubbing in logs and checkpoints

### Observability
- Structured logging (structlog) with correlation IDs
- Real-time execution highlight in editor (pulsing=running, green=completed, red=failed, yellow=waiting)
- Streaming event emitter for message deltas, tool calls, subagent output
- Execution log entries include timestamp, nodeId, nodeType, message (string-append format), level, metadata

## Development Workflow

### Graph-Driven Development
1. **Design**: Create/edit graph in visual editor (React Flow)
2. **Validate**: Client-side structural validation (orphan nodes, cycles, handle compatibility)
3. **Simulate**: Run graph in Phase 1 mode; verify execution log matches acceptance test
4. **Iterate**: Modify graph, re-run, confirm behavior
5. **Promote**: When Phase 1 passes, integrate Phase 2 executors per node type

### Quality Gates
- All TypeScript packages: `tsc --noEmit` passes
- All Python packages: `mypy` strict + `ruff` clean
- Unit tests pass for `shared`, `graph-executor`, `cli`, `frontend`, `backend`
- Graph validation runs on every graph save/load
- Acceptance tests (Core Flow + Extended Flow) pass before Phase 2 work begins

### Versioning & Releases
- Semantic versioning for `@harness/shared` (types schema changes = MINOR/MAJOR)
- Monorepo version bump via `pnpm version` (all packages version together)
- Built-in graphs (`single-loop`, `planner`, `planner-step-subgraph`) versioned in `graphs/`
- Graph schema migrations are forward-only; old versions auto-migrate on load

## Governance

This constitution supersedes all other practices. Amendments require:
1. **Documentation**: Update this file with rationale
2. **Approval**: Team consensus (or single maintainer sign-off)
3. **Migration Plan**: If graph schema or protocol changes, provide migration scripts
4. **Version Bump**: Follow semantic versioning (MAJOR for breaking governance changes, MINOR for new principles, PATCH for clarifications)

All PRs and reviews must verify compliance with this constitution. Complexity must be justified against the graph-first, simulation-first, and CODER-FIRST principles. Use `SPEC/` documents for runtime development guidance.

**Version**: 1.0.1 | **Ratified**: 2025-11-23 | **Last Amended**: 2026-11-28