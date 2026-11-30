# Harness SPEC Documents

This directory contains the complete specification for the Harness Phase 1 implementation.

---

## Document Index

| Document | Description |
|----------|-------------|
| [`types.ts`](./types.ts) | Shared TypeScript types (source of truth for both frontend/backend) |
| [`nodes.md`](./nodes.md) | 15 MVP node specifications with config, ports, simulation behavior |
| [`graph-schema.md`](./graph-schema.md) | Graph JSON schema with React Flow compatibility, conditional edges, dependsOn |
| [`config-schema.md`](./config-schema.md) | Configuration schema (YAML + env overrides), all sections |
| [`protocol.md`](./protocol.md) | NDJSON protocol for frontend↔backend daemon communication |
| [`cli.md`](./cli.md) | CLI command specification (secondary interface) |
| [`monorepo.md`](./monorepo.md) | Turborepo/Nx monorepo structure and package definitions |

---

## Quick Reference

### 15 MVP Node Types

| # | Node Type | Category | Phase 1 String-Append |
|---|-----------|----------|----------------------|
| 1 | `prompt-engineer` | Agent | `prompt engineer(user prompt + Q&A)` |
| 2 | `planner` | Agent | `planner produced a plan` |
| 3 | `reasoner` | Agent | `reasoner reasoned` |
| 4 | `coder` | Agent | `coder called` |
| 5 | `verification` | Agent | `verification first fail` / `verification verified` |
| 6 | `file-getter` | Tool | `get-file read function X` |
| 7 | `user-interaction` | I/O | `user-interaction asked: "..."` |
| 8 | `manipulate` | Tool | `manipulate wrote file X` |
| 9 | `build-run` | Tool | `build passed` / `run_tests failed: ...` |
| 10 | `task-planner` | Tool | `task-planner added todo: "..."` |
| 11 | `subagent-spawner` | Control | `subagent spawned: "..." (isolated)` |
| 12 | `skill-loader` | Tool | `skill loaded: "..." (frontmatter)` |
| 13 | `memory-manager` | Tool | `memory loaded: AGENTS.md` |
| 14 | `context-manager` | Tool | `context: repo map built (247 symbols)` |
| 15 | `human-in-the-loop` | Control | `human-in-the-loop: awaiting approval for ...` |

### Core Acceptance Tests

**Core Flow**:
```
[Prompt Engineer] → [Planner] → [Reasoner] → [Coder] → [Verification] ↘
                                                      ↖ (loop back on fail)
```
Expected log:
```
prompt engineer(user prompt + Q&A) + planner produced a plan + reasoner reasoned + coder called + verification first fail + reasoner reasoned + coder called + verification verified
```

**Extended Flow** (all 15 nodes):
```
session: created "test-session" + agent-selector: using "coder" + prompt engineer(user prompt + Q&A) 
+ task-planner added todo: "Implement Matrix class" + planner produced a plan 
+ repo-mapper: built map (12 files, 89 symbols) + context: repo map built (247 symbols) 
+ memory loaded: AGENTS.md + skill loaded: "python-oop" (frontmatter) 
+ reasoner reasoned + subagent spawned: "Write tests for Matrix" (isolated) 
+ subagent report: "Tests written, all passing" + coder called 
+ get-file read function Matrix.__init__ + manipulate wrote file matrix.py 
+ code-executor: bash "pytest -q" (exit 0) + lint-test: pytest -q (12 passed) 
+ git: commit "feat: add Matrix class" (3 files) 
+ verification first fail + human-in-the-loop: awaiting approval for edit_file(matrix.py) 
+ human-in-the-loop: approved + checkpoint: saved at step 15 (verification) 
+ reasoner reasoned + coder called + verification verified
```

---

## Key Architectural Decisions

| Decision | Choice |
|----------|--------|
| **Monorepo** | Turborepo/Nx with `packages/frontend`, `packages/backend`, `packages/shared`, `packages/cli`, `packages/graph-executor` |
| **Frontend** | React 18 + TypeScript + React Flow (@xyflow/react) + Vite + Tailwind |
| **Backend** | Python 3.11+ + LangGraph + SQLite checkpointing |
| **Communication** | NDJSON over stdin/stdout (Node.js child_process spawn) |
| **Project Structure** | Global install (`~/.local/bin/harness`), config in `~/.config/harness/`, projects anywhere |
| **Graph Storage** | Full React Flow JSON in `graphs/*.json` and project `.harness/graph.json` |
| **Config** | YAML (`~/.config/harness/config.yaml`) + env overrides (`HARNESS_*`) |
| **CLI** | Medium scope: project management + graph run + resume |
| **Testing** | Automated (Jest + pytest) for engine, manual for UI |
| **Checkpointing** | Full LangGraph SQLite from Phase 1 |
| **Daemon** | Long-running, PID file + health check |
| **Skill Discovery** | 7 paths (Claude, OpenCode, Harness global + project) |
| **Agent Configs** | Global `~/.config/harness/agents.yaml` with project overrides |
| **Error Handling** | Conditional edges (success/failure/retry/always) + Human-in-the-Loop on failure |
| **Parallelism** | Subagent Spawner handles explicit parallelism; Reasoner single-threaded |

---

## Phase 1 Scope Summary

### ✅ In Scope (Phase 1)
- Full-featured React Flow graph editor with all 15 node types
- Node-type-specific configuration panels
- Graph validation, save/load, basic versioning
- NDJSON daemon communication with full protocol
- LangGraph backend with SQLite checkpointing
- String-append simulation for all 15 nodes
- Core + extended acceptance tests
- Built-in graphs (single-loop, planner, custom)
- Global config + project overrides + CLI config commands
- Skill discovery from 7 paths (real filesystem scanning)
- Agent selector with full agent configurations
- Conditional edges + implicit dependsOn fan-out
- Automated tests for graph engine

### ❌ Out of Scope (Phase 2+)
- Real LLM integration (Phase 2)
- MCP server connections (stub only)
- Plugin system (stub only)
- Voice input / multimodal (deferred)
- Graph diff/rollback/branch versioning (basic save/load only)
- Sandbox execution (config only)
- Audit phase
- Streaming event emitter (basic log streaming only)

---

## Getting Started

```bash
# 1. Review SPEC documents in order:
#    types.ts → nodes.md → graph-schema.md → config-schema.md → protocol.md → cli.md → monorepo.md

# 2. Initialize monorepo
pnpm install
pnpm build

# 3. Start development
pnpm dev

# 4. Run acceptance tests
# Core flow test: Create graph in editor, hit Run, verify log matches expected
# Extended flow test: Create comprehensive graph, hit Run, verify log
```

---

## Specification Status

| Document | Status | Version |
|----------|--------|---------|
| types.ts | ✅ Complete | 1.0 |
| nodes.md | ✅ Complete | 1.0 |
| graph-schema.md | ✅ Complete | 1.0 |
| config-schema.md | ✅ Complete | 1.0 |
| protocol.md | ✅ Complete | 1.0 |
| cli.md | ✅ Complete | 1.0 |
| monorepo.md | ✅ Complete | 1.0 |

---

## Next Steps

1. **Review & Approve**: Team reviews all SPEC documents
2. **Initialize Monorepo**: Create Turborepo structure per `monorepo.md`
3. **Implement Shared Types**: Build `packages/shared` from `types.ts`
4. **Implement Graph Executor**: Build `packages/graph-executor` from `graph-schema.md` + `nodes.md`
5. **Implement Frontend Editor**: Build `packages/frontend` with all 15 node components
6. **Implement Backend Daemon**: Build `packages/backend` with LangGraph + protocol
7. **Implement CLI**: Build `packages/cli` with all commands
8. **Integration Testing**: Run acceptance tests
9. **Phase 2 Planning**: LLM integration, real tool execution