# Research Findings: Phase 1 Harness Implementation

**Generated**: 2025-11-23 | **Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

---

## R-001: React Flow Custom Node Types for 15 Node Types

**Decision**: Use React Flow's `NodeTypes` registry with a base `BaseNode` component wrapping each custom node. Each node type gets a dedicated component (`PromptEngineerNode`, `PlannerNode`, etc.) that renders handles, label, icon, status indicator, and connects to a dynamic `NodeConfigPanel` for configuration.

**Rationale**: 
- React Flow's `NodeTypes` registry is the standard pattern for custom nodes
- Base component reduces duplication (handles, selection, drag, status styling)
- Separate config panel (sidebar) keeps node components lightweight
- 15 node types × ~50 lines each = maintainable

**Alternatives Considered**:
- Single generic node component with render props — rejected: too complex for 15 distinct configs
- HTML-based nodes (not React) — rejected: loses React ecosystem benefits

**Key Patterns**:
```typescript
// NodeTypes registration
export const nodeTypes: NodeTypes = {
  'prompt-engineer': PromptEngineerNode,
  'planner': PlannerNode,
  // ... all 15
};

// BaseNode provides: handles, status badge, selection ring, delete button
// Each custom node extends BaseNode, adds icon/label, renders config summary
```

---

## R-002: LangGraph Checkpointing with SQLite — Per-Project Isolation

**Decision**: Use `langgraph.checkpoint.sqlite.SqliteSaver` with one database per project at `{project}/.harness/checkpoints.db`. Connection string: `sqlite:///{project}/.harness/checkpoints.db`. Each graph execution creates a new thread_id (runId); checkpoints saved at every node via `checkpointInterval: 1`.

**Rationale**:
- Per-project isolation matches clarification Q1 and constitution Principle VIII
- SQLite is embedded, zero-config, survives daemon restarts
- LangGraph's `SqliteSaver` handles serialization automatically
- Thread-per-run enables `harness run --resume <checkpointId>`

**Alternatives Considered**:
- Global SQLite with project column — rejected: violates isolation, migration complexity
- In-memory with periodic dump — rejected: loses durability on crash
- PostgreSQL — rejected: Phase 1 scope excludes external DB

**Migration Compatibility**: Graph version stored in checkpoint metadata; `SqliteSaver` doesn't enforce schema, so migration is application-level (see R-008).

---

## R-003: NDJSON Protocol Over child_process stdin/stdout

**Decision**: 
- Frontend spawns backend: `spawn('python', ['-m', 'harness.daemon'], { stdio: ['pipe', 'pipe', 'pipe', 'ipc'] })`
- NDJSON reader: `readline` on stdout, parse each line as JSON
- NDJSON writer: `stdin.write(JSON.stringify(msg) + '\n')`
- Correlation ID (`id` field) matches requests to responses
- Heartbeat: frontend sends `health:check` every 30s; 10s timeout = backend dead

**Rationale**:
- stdin/stdout is standard for language server / daemon patterns
- Line-delimited JSON is simple, streaming-friendly, no framing overhead
- Child process IPC channel available for future extensions (file descriptors)
- Protocol.md specifies exact message types and payloads

**Alternatives Considered**:
- HTTP/WebSocket — rejected: constitution Principle VII mandates NDJSON over spawn
- Length-prefixed binary — rejected: overkill for text protocol
- Unix domain sockets — rejected: Windows compatibility issues

**Backpressure**: 
- Frontend buffers up to 1000 messages if backend slow
- Backend drops `debug` logs first if frontend falls behind (10k buffer)

---

## R-004: Turborepo Monorepo Configuration for 5 Packages

**Decision**: 
- `pnpm-workspace.yaml`: `packages: ["packages/*"]`
- `turbo.json` pipeline: build depends on `^build`; test depends on `build`; dev persistent
- Shared package exports: `main`, `types`, `schemas`, `utils` entry points
- Build order: `shared` → `graph-executor`/`cli` → `frontend`/`backend`
- Root `package.json` scripts delegate to turbo

**Rationale**:
- Turborepo is purpose-built for monorepos with caching
- pnpm workspaces handle hoisting and link resolution
- Explicit dependency graph ensures shared types build first
- `dev` persistent allows concurrent frontend/backend dev servers

**Package Dependency Graph**:
```
shared (no deps)
  ↑
graph-executor (depends on shared)
cli (depends on shared)
  ↑
frontend (depends on shared, graph-executor)
backend (depends on shared via Python bindings — see note)
```

**Note**: Backend is Python; shared types are TypeScript. Solution: Generate Pydantic models from TypeScript schemas at build time (codegen step in `shared/package.json` `build` script).

---

## R-005: Graph Validation Algorithms

**Decision**: Implement in `@harness/graph-executor` validation package:

1. **Cycle Detection (dependsOn)**: Kahn's topological sort on `dependsOn` adjacency list. O(V+E). Fail if nodes remain unprocessed.
2. **Orphan Detection**: BFS from entryPoints; any unvisited node = orphan.
3. **Handle Compatibility**: For each edge, verify source handle output type matches target handle input type using `NODE_REGISTRY` port definitions.
4. **Entry Points Exist**: All `metadata.entryPoints` reference valid node IDs.
5. **Node Type Registry**: All node types in `NODE_REGISTRY`.

**Rationale**: 
- Runs client-side (frontend) on save and server-side (backend) on execute
- Pure TypeScript, no React Flow dependency in graph-executor
- Dagre used only for auto-layout, not validation

**Alternatives Considered**:
- React Flow built-in validation — rejected: only validates React Flow internals, not semantic rules
- Zod schema validation only — rejected: catches structure but not graph topology

---

## R-006: Skill Discovery from 7 Paths with Progressive Disclosure

**Decision**: 
- Scan all 7 paths at daemon startup and on `skill:discover` request
- Parse frontmatter with `gray-matter` (YAML frontmatter parser)
- Cache: `Map<skillName, { frontmatter, content?, mtime, loadedAt }>`
- TTL: 3600s (configurable); invalidate on mtime change
- Progressive: `skill:load` returns full content; `skill:discover` returns frontmatter only
- Auto-invoke: skills with `autoInvoke: true` and matching `triggers` keywords expand at graph-build time

**Rationale**:
- 7 paths match OpenCode/Claude Code conventions for compatibility
- Frontmatter-only first load is fast; full content on demand
- mtime-based cache invalidation is simple and reliable
- Auto-invoke at graph-build (not runtime) avoids surprises

**Paths** (in priority order, later overrides earlier):
1. `~/.claude/skills/`
2. `~/.config/opencode/skills/`
3. `~/.config/harness/skills/`
4. `{project}/.claude/skills/`
5. `{project}/.opencode/skills/`
6. `{project}/.harness/skills/`
7. `{project}/.config/harness/skills/`

---

## R-007: Configuration Loading with 4-Level Precedence

**Decision**: 
- Config schema: Pydantic `BaseSettings` with `model_config = SettingsConfigDict(env_prefix='HARNESS_', env_nested_delimiter='__')`
- Load order: defaults → global YAML → project YAML → env vars
- Path resolution: `~` → home, `{project}` → project root, `{config_dir}` → `~/.config/harness`, `${VAR}` → env
- Merge strategy: deep merge for objects, replace for arrays/primitives
- Validation: Pydantic validates final merged config; errors show source (global/project/env)

**Rationale**:
- Pydantic Settings handles env parsing natively with nested delimiter
- Explicit precedence matches constitution Principle IX
- Path resolution enables portable configs across machines
- Deep merge allows partial overrides (e.g., add one provider without redefining all)

**Alternatives Considered**:
- Single flat YAML with env overrides only — rejected: no project-level config
- TOML — rejected: YAML more common in dev tools, spec uses YAML

---

## R-008: Subgraph Execution with Input/Output Mapping

**Decision**: 
- Subgraph node has `subgraphId` referencing a separate `GraphDefinition`
- Input mapping: `subgraphInputPort → parentNodeOutputPort` (e.g., `subgraph.task ← parent.clarified_task`)
- Output mapping: `parentNodeInputPort ← subgraphOutputPort` (e.g., `parent.plan ← subgraph.plan`)
- Execution: Parent pauses, subgraph runs to completion with mapped inputs, outputs mapped back, parent resumes
- Checkpointing: Subgraph has own checkpoints; parent checkpoints at subgraph boundary
- Isolation: Subgraph gets isolated context if `context-manager.isolateSubagents=true`

**Rationale**:
- LangGraph supports subgraphs natively via `StateGraph` composition
- Explicit mapping avoids implicit coupling
- Planner graph uses this for per-step subgraph execution (plan.md)

**Alternatives Considered**:
- Inline subgraph nodes in parent graph — rejected: loses reusability, complicates validation
- Shared state (no isolation) — rejected: violates context isolation principle

---

## R-009: Human-in-the-Loop Integration

**Decision**: 
- Protocol: Backend sends `node:waiting_approval` with `operation`, `details`, `timeoutMs`, `timeoutAction`
- Frontend: Shows modal dialog (UI) or prompts stdin (CLI/REPL)
- User actions: `node:approve` (with optional `modifiedConfig`/`modifiedInputValues`), `node:deny` (with reason), `node:modify` (with config/input changes)
- Timeout: Default 300s; `timeoutAction: escalate` → treat as deny, log warning
- Checkpoint: Saved before HITL node; resume restores to HITL node

**Rationale**:
- Protocol.md defines exact message flow
- Modal dialog for UI, prompt for CLI covers both interfaces
- Modified config/input allows user to fix issues without graph edit
- Checkpoint before HITL enables retry after deny

**Alternatives Considered**:
- Auto-approve after timeout — rejected: security risk for destructive ops
- Separate approval service — rejected: overkill for local tool

---

## R-010: String-Append Simulation Framework

**Decision**: 
- `@harness/graph-executor/simulation/Phase1Simulator.ts` with registry: `Map<NodeType, NodeSimulator>`
- Each simulator: `(inputs: Record<string, unknown>, config: NodeConfig) => SimulationResult`
- `SimulationResult = { outputValues: Record<string, unknown>, logMessage: string, delayMs?: number }`
- Simulators append exact strings from spec (nodes.md table) to execution log
- Deterministic: same inputs → same outputs/log; no randomness
- Core/Extended acceptance tests verify exact log match

**Rationale**:
- Centralized simulation registry makes it easy to verify all 15 nodes
- String-append format is the contract between frontend log display and backend
- Delay simulation (optional) makes UI feel realistic
- Zero LLM dependency — pure TypeScript/Python

**Node Simulator Examples**:
```typescript
// PromptEngineer: log = 'prompt engineer(user prompt + Q&A)'
// Coder: log = 'coder called'
// Verification: alternates 'verification first fail' / 'verification verified' on retries
// HumanInTheLoop: alternates 'awaiting approval' → 'approved' / 'denied'
```

---

## Summary

All 10 research topics resolved with concrete decisions. No remaining NEEDS CLARIFICATION items. Ready for Phase 1 design artifacts (data-model.md, contracts/, quickstart.md).