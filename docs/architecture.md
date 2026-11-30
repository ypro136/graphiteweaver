# Harness Architecture (Phase 1)

Harness is a graph-first LLM harness: a project starts by defining an executable
node graph that controls both control flow and the context/data that flows
between steps. Phase 1 is **simulation-only** — every node performs a
deterministic string-append simulation so the whole graph engine (execution,
routing, checkpoints, guards) can be validated before any LLM is connected.

## 1. Principles

| Principle | Implementation |
|-----------|----------------|
| Graph-first | The graph is the executable blueprint; the executor never invents steps absent from the graph. |
| Typed nodes | Exactly 15 MVP node types, each with ports and a config schema (`packages/shared`). |
| Simulation-first | No LLM calls in Phase 1; node output is deterministic. |
| Deterministic loop breakers | Retry limit, tool repetition, success-without-verify, read-before-edit, anti-read. |
| CODER-FIRST | File writes originate from CoderNode output; Manipulate/BuildRun apply that output. |
| Shared types | `packages/shared` is the single source of truth for graphs, protocol and config. |
| NDJSON daemon | The Python daemon speaks newline-delimited JSON over stdin/stdout only. |
| Checkpointing | LangGraph `SqliteSaver` at `{project}/.harness/checkpoints.db`. |
| Configuration-driven | defaults → global → project → env, with `HARNESS_*__*` overrides. |
| Monorepo | `shared`, `graph-executor`, `frontend`, `backend`, `cli`. |

## 2. Packages

```text
packages/
  shared/          types, JSON schemas, node registry/ports, protocol constants
  graph-executor/  TypeScript GraphExecutor (phases, conditional edges, guards)
  frontend/        React + React Flow editor (15 node components)
  backend/         Python LangGraph daemon (primary execution engine)
  cli/            TypeScript `harness` command line
graphs/            built-in graphs (core-flow, extended-flow, single-loop, planner, ...)
```

## 3. Node types (15 MVP)

Agent: `prompt-engineer`, `planner`, `reasoner`, `coder`, `verification`.
Tool: `file-getter`, `manipulate`, `build-run`, `skill-loader`, `memory-manager`,
`context-manager`. Control: `task-planner`, `subagent-spawner`, `human-in-the-loop`.
I/O: `user-interaction`.

Ports and default config live in `packages/shared/src/types/nodes.ts`
(`NODE_PORTS`, `NODE_CATEGORY`) and `packages/shared/src/constants/node-types.ts`
(`NODE_REGISTRY`).

## 4. Execution model

The backend builds a LangGraph `StateGraph`:

- one node per graph node, wrapped with permission checks, loop breakers and
  CODER-FIRST tracking;
- conditional edges for `success` / `failure` / `retry` / `always`;
- `dependsOn` adds implicit join edges: independent dependencies run in
  parallel (bounded by `execution.maxParallelNodes`, default 4) and the
  dependent node waits for all of them (synchronization barrier);
- state channels use reducers (`operator.add` for lists, merge for dicts) so
  concurrent branches can update the same channel in one super-step;
- the per-run step and wall-clock budgets are checked at every transition.

### Deterministic loop breakers (FR-020)

Configured under `loopBreakers`:

| Guard | Default | Behaviour |
|-------|---------|-----------|
| `maxRetries` | 3 | A node may run `maxRetries + 1` times; the next transition fails. |
| `maxSameToolWithoutVerify` | 3 | Repeated write/execute calls without verification fail. |
| `maxSuccessWithoutVerify` | 5 | Applies when the graph contains no verification node. |
| `requireReadBeforeEdit` | true | Manipulate must be preceded by a FileGetter. |
| `antiReadEnabled` | true | Re-reading an unchanged file within a context window fails. |

A tripped guard yields exactly one `graph:failed` with
`error.code = "LOOP_BREAKER_TRIGGERED"`.

## 5. CODER-FIRST policy

- CoderNode writes are recorded as coder-originated.
- Manipulate/BuildRun writes are attributed to the preceding coder output (they
  apply it), so they do not count as independent writes.
- Direct Reasoner writes and unattributable writes are violations.
- Validation runs in real time and at graph completion; a violation fails the
  run (`CODER_FIRST_VIOLATION`). The 90% threshold is enforced.

## 6. Human-in-the-loop

A `human-in-the-loop` node emits `node:waiting_approval` with the operation and
details, then waits asynchronously. `node:approve`, `node:deny` and
`node:modify` resolve the wait; on timeout the configured
`hitl.timeoutAction` (`deny` by default) applies and the node becomes failed so
failure edges traverse.

## 7. Subgraphs

A node with `config.subgraphId` executes a nested graph:

- `inputMapping` / `outputMapping` map parent variables to subgraph inputs and
  back;
- context is isolated (only mapped inputs are visible);
- checkpoints are written under `.harness/subgraphs/{run}/{node}/` with a
  namespaced id, independent of the parent thread;
- failures and timeouts mark the parent node failed, so conditional failure
  edges traverse.

The planner graph uses this to run `planner-step-subgraph` once per plan step.

Nested subgraph nodes are visible as execution-log entries with namespaced ids
(`parentNodeId/childNodeId`). They intentionally do **not** emit their own
`node:started`/`node:completed` protocol events: the parent node owns the
protocol lifecycle, so the editor highlights the parent node while the nested
log entries show the child steps.

Subgraph checkpoint files are isolated per parent run/node for audit and
isolation. In Phase 1 a parent resume re-runs the parent subgraph node from the
subgraph entry point; internal subgraph progress is not replayed (this is a
documented limitation, not a resumable nested execution).

## 8. Protocol

NDJSON over stdin/stdout. A message is one JSON object per line:

```json
{"id":"req-1-1700000000000","type":"graph:execute","payload":{...},"requestId":null}
```

Correlation uses the echoed `requestId` (or a payload `id` matching `req-*`);
domain ids (checkpoints, graphs) are never treated as correlation ids.
`handle_graph_execute` emits exactly one terminal message per run
(`graph:completed` or `graph:failed`).

### Liveness and backpressure

The frontend polls `health:check` every 30 s with a 10 s timeout. A failed poll
marks the daemon disconnected, emits `heartbeat:failed`, and the editor offers
to resume the interrupted graph from its newest checkpoint (plan R-003). The
renderer bounds its in-memory stream queue at 1000 messages and emits a
`backpressure` event when it drops the oldest event.

The daemon writes each NDJSON line synchronously to stdout. A slow consumer
therefore applies OS pipe backpressure to the writer; the daemon has no
internal unbounded queue, so Phase 1 does not need a separate debug-log drop
threshold. Malformed JSON or an invalid message shape is rejected with the
`INVALID_MESSAGE` error code.

## 9. Checkpointing & resume

LangGraph's `SqliteSaver` stores a checkpoint after every node at
`{project}/.harness/checkpoints.db`. `harness run --resume <checkpoint>` loads
the checkpoint's thread and continues after the checkpointed node. The
TypeScript `CheckpointManager` reads and writes the same LangGraph schema (the
timestamp lives in metadata; there is no `created_at` column).

## 10. Configuration

Sections: `providers`, `roles`, `budgets`, `projects`, `agents`, `skills`,
`mcp`, `plugins`, `sandbox`, `permissions`, `execution`, `loopBreakers`,
`history`, `hitl`, `cli`.

Precedence: built-in defaults → `~/.config/harness/config.yaml` →
`{project}/.harness/config.yaml` → `HARNESS_*` environment variables.

```yaml
execution:
  max_parallel_nodes: 4
loopBreakers:
  max_retries: 3
history:
  keep_recent: 24
hitl:
  timeout_seconds: 300
```

## 11. Skills

Seven discovery paths, project paths before global paths so project skills
override same-named global skills:

1. `{project}/.claude/skills`
2. `{project}/.opencode/skills`
3. `{project}/.harness/skills`
4. `{project}/.config/harness/skills`
5. `~/.claude/skills`
6. `~/.config/opencode/skills`
7. `~/.config/harness/skills`

Discovery returns frontmatter only; full content loads on demand and is cached
by file mtime (progressive disclosure).

## 12. Graph persistence and migration

Graphs are React Flow-compatible JSON with nodes, edges, viewport, metadata,
`versionHistory` and `globalConfig`. Migration is forward-only and runs once at
the load boundary; a version-change summary is shown as a toast. `versionHistory`
is a single top-level array.

## 13. Built-in graphs

- `core-flow` — five agent nodes; verification fails once, retries, then passes.
- `extended-flow` — all 15 types once; verification loop then HITL (22 messages).
- `single-loop` — plan → implement → verify → (retry) → human approval.
- `planner` — two phases; the per-step subgraph runs for each plan step.
- `planner-step-subgraph` — one terminating per-step executor.
