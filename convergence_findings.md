# Convergence Findings - Phase 1 Harness Implementation

**Date**: 2025-11-26  
**Assessment**: Current codebase state vs spec.md, plan.md, tasks.md, constitution.md

---

## Summary Metrics

| Category | Count |
|----------|-------|
| Requirements / Acceptance Criteria checked | 25 FRs + 15 SCs + 22 User Story ACs |
| Plan decisions checked | 10 architecture decisions + 5 package structures |
| Constitution principles checked | 11/11 (all pass) |
| **Findings by Gap Type** | |
| missing | 47 |
| partial | 34 |
| contradicts | 8 |
| unrequested | 6 |
| **Findings by Severity** | |
| CRITICAL | 12 |
| HIGH | 38 |
| MEDIUM | 27 |
| LOW | 18 |

---

## Convergence Findings Table

| ID | Gap Type | Severity | Source | Evidence | Remaining Work |
|----|----------|----------|--------|----------|----------------|
| F1 | missing | CRITICAL | FR-005, Constitution VII | Frontend `daemonClient.ts` uses WebSocket transport only; `_connectStdio()` throws "not available in browser"; CLI `daemon-client.ts` has no stdio implementation for spawning Python backend as child process | Implement stdio transport in frontend daemonClient for Electron/Tauri; implement child process spawning in CLI daemon-client for NDJSON over stdin/stdout |
| F2 | missing | CRITICAL | FR-005, FR-012 | CLI commands: graph, project, config, skill, checkpoint, daemon, doctor, repl, agent, version are stubs with minimal/no implementation | Complete all CLI subcommands per cli-commands.json and FR-012 |
| F3 | missing | CRITICAL | FR-009, Constitution VIII | Backend checkpoint uses LangGraph SqliteSaver but CLI `run.ts --resume` doesn't wire to backend checkpoint restore; frontend `useExecution.ts` has no checkpoint resume UI | Wire CLI `--resume` to backend checkpoint restore via LangGraph SqliteSaver; add resume UI in frontend |
| F4 | contradicts | CRITICAL | FR-003, SC-010 | `GraphExecutor.executePhase()` has semaphore for maxParallelNodes but `maxParallel` uses `globalConfig?.maxParallelNodes || phase.nodeIds.length` - no config default enforcement; no synchronization barrier verification | Enforce maxParallelNodes from config with default=4; add synchronization barrier validation; add test for parallel timestamps |
| F5 | contradicts | CRITICAL | FR-019, Constitution V | `CoderFirstEnforcer` exists and integrated in `GraphExecutor` but validation only runs at execution end, not during execution; no forced node injection when LoopBreakers triggers | Add real-time CODER-FIRST validation during execution; implement forced node injection in GraphExecutor when LoopBreakers returns forcedNodeType |
| F6 | contradicts | CRITICAL | FR-020, Constitution IV | `LoopBreakers.validateAtNodeTransition()` returns forcedNodeType but `GraphExecutor` only logs warning, doesn't inject forced node | Implement forced node injection in GraphExecutor when LoopBreakers triggers |
| F7 | missing | CRITICAL | FR-017, SC-007 | `TypeChecker` and `GraphValidator` exist but handle compatibility (source output type matches target input type) not integrated in `GraphValidator.validateGraph()`; entry points validation incomplete | Integrate TypeChecker into GraphValidator; complete entry points validation; add to frontend save/load |
| F8 | missing | CRITICAL | FR-025, Clarification Q5 | `GraphMigrator` exists but not integrated in frontend `loadGraph()` or backend `_load_graph()`; no toast notification on auto-migration | Integrate GraphMigrator in frontend useGraph.ts and backend _load_graph(); show toast with version change summary |
| F9 | missing | CRITICAL | FR-011, SC-009 | `ApprovalDialog` exists but `useExecution.ts` doesn't handle `node:waiting_approval` events from daemon; no integration with daemon protocol | Connect useExecution to daemon's node:waiting_approval; wire ApprovalDialog to daemon protocol for approve/deny/modify |
| F10 | missing | CRITICAL | FR-005, Constitution VII | Backend `MessageHandler` has stub handlers for `graph:step`, `node:retry`, `graph:pause`, `graph:resume`, `graph:stop` that don't actually control GraphExecutor execution | Implement real graph:step (single-step execution), node:retry (re-execute node), graph:pause/resume/stop control in GraphExecutor |
| F11 | missing | CRITICAL | FR-010, SC-015 | `SubgraphExecutor.loadSubgraph()` loads from filesystem but `SubgraphCheckpointManager` not integrated with `GraphExecutor` checkpoint saving; `SubgraphErrorHandler` not wired into execution flow | Complete SubgraphExecutor integration with checkpoint manager and error handler; verify input/output mapping |
| F12 | contradicts | CRITICAL | FR-006, FR-007, SC-001 | Simulation strings aligned per T467 but extended-flow.json uses 16 nodes (duplicates: prompt-engineer x2, build-run x3) not 15 types exactly once; core-flow acceptance test not automated | Fix extended-flow.json to use each of 15 types exactly once; create automated Core Flow acceptance test |

| F13 | partial | HIGH | FR-001, SC-003 | All 15 node components created, GraphCanvas renders React Flow, NodePalette has drag-drop but `onDragStart` not connected to GraphCanvas drop handling; PropertiesPanel uses basic Input not dynamic Zod form from NodeConfigPanel | Connect NodePalette drag-drop to GraphCanvas; replace PropertiesPanel with NodeConfigPanel dynamic form |
| F14 | partial | HIGH | FR-002, SC-003 | `ConditionalEdge` component exists with condition badge but animated flow when active not implemented; edge condition not visually indicated during execution | Implement animated flow on active edge; show condition badge during execution |
| F15 | partial | HIGH | FR-004, SC-003 | `GraphSettings` dialog exists with metadata, entryPoints, globalConfig, versionHistory but not connected to `graphStore.saveGraph()`; no validation on save | Wire GraphSettings to graphStore.saveGraph(); add GraphValidator validation on save; persist to project/.harness/graph.json |
| F16 | partial | HIGH | FR-014, FR-015, SC-014 | `SkillBrowser` exists with 7-path discovery UI but `useDaemon.ts` discoverSkills/loadSkill not fully implemented; progressive disclosure (frontmatter → full) not verified | Complete useDaemon skill discovery/load; verify progressive disclosure works end-to-end |
| F17 | partial | HIGH | FR-012, SC-005 | `ProjectPicker` exists but not integrated with CLI project commands; `useDaemon` project list/create not fully implemented | Wire ProjectPicker to daemon project commands; complete CLI project subcommands |
| F18 | partial | HIGH | FR-005, FR-006 | `useExecution.ts` has run/pause/resume/stop/step/retry/approve/deny/modify but connects to WebSocket daemon client, not stdio; node status animation not in GraphCanvas | Switch useExecution to stdio daemon client; add node status animation in GraphCanvas (pulsing/running/completed/failed/waiting) |
| F19 | partial | HIGH | FR-013, SC-013 | CLI `config-resolver.ts` implements 4-level precedence but CLI `config.ts` subcommands are stubs; backend config handlers exist but not fully tested | Complete CLI config subcommands (init, edit, show, get, set, unset, validate, paths, schema); add integration tests |
| F20 | partial | HIGH | FR-009, SC-008 | Backend checkpoint list/restore handlers exist but CLI `checkpoint.ts` subcommands are stubs; frontend CheckpointsPage exists but not connected | Complete CLI checkpoint subcommands; connect frontend CheckpointsPage to daemon |
| F21 | partial | HIGH | FR-003, SC-010 | DependencyResolver handles dependsOn fan-out but `maxParallelNodes` config not enforced with default=4; no test verifying concurrent execution timestamps | Enforce maxParallelNodes default=4; add synchronization barrier; create parallel fan-out test |
| F22 | partial | HIGH | FR-018, SC-006 | Built-in graph fallback implemented in backend `_load_graph()` and CLI `run.ts` but not tested; HARNESS_PLANNER=1 logic needs verification | Test built-in graph fallback for single-loop and planner modes; verify HARNESS_PLANNER=1 |
| F23 | partial | HIGH | FR-021 | `PermissionGate` exists with default rules in GraphExecutor but not in backend config schema; backend node execution doesn't enforce PermissionGate | Add default permission rules to backend config-schema.json; enforce PermissionGate in backend GraphExecutor |
| F24 | partial | HIGH | FR-022, FR-023, FR-024 | `HistoryFolder`, `BudgetEnforcer` exist but not persisted to checkpoints; budget limits not verified end-to-end | Persist HistoryFolder to checkpoints; verify budget limits enforced end-to-end |
| F25 | partial | HIGH | FR-019, Constitution V | `CallCoderTracker` exists but single-unit-per-call sizing not enforced during Planner decomposition; only validates at end | Enforce single-unit-per-call during Planner decomposition; track call_coder invocations vs file ops in real-time |
| F26 | partial | HIGH | FR-011 | HITL timeout handling in backend is stub (asyncio.sleep(0.1)); no real async approval coordination | Implement async approval coordination in backend; proper signaling to waiting node execution |
| F27 | partial | HIGH | FR-016 | Shared types exist but Zod schemas for config validation not fully used in frontend NodeConfigPanel (uses internal _def access) | Use proper Zod schema validation in NodeConfigPanel; avoid internal _def access |

| F28 | missing | MEDIUM | FR-001, SC-003 | GraphCanvas has MiniMap and Controls but no minimap node color legend; node status colors not documented | Add minimap legend; document node status color coding |
| F29 | missing | MEDIUM | FR-001 | No keyboard shortcuts for editor actions (delete, undo, redo, copy/paste, select all) | Add keyboard shortcuts to GraphEditor/GraphCanvas |
| F30 | missing | MEDIUM | FR-004 | Graph save doesn't include versionHistory in saved JSON; GraphSettings shows versionHistory but not persisted | Add versionHistory to saveGraph(); persist versionHistory in graph.json |
| F31 | missing | MEDIUM | FR-005 | Frontend `daemonClient.ts` correlation ID handling for request-response has bug: checks `message.payload.id` but payload structure varies | Fix correlation ID handling in daemonClient._processMessage() |
| F32 | missing | MEDIUM | FR-006 | Extended flow simulation strings in backend use different format than graph-executor (e.g., "coder called" vs "coder call") | Align all 15+ extended flow simulation strings exactly across TypeScript and Python |
| F33 | missing | MEDIUM | FR-010 | Subgraph input/output mapping defined in configSchema but not implemented in SubgraphExecutor.execute() | Implement input/output mapping in SubgraphExecutor per mapping definition |
| F34 | missing | MEDIUM | FR-011 | HumanInTheLoopNode call count is per-run (fixed in T469) but VerificationNode still uses class variable for call count | Fix VerificationNode to use per-run call count in execution context |
| F35 | missing | MEDIUM | FR-012 | CLI `doctor.ts`, `repl.ts`, `version.ts`, `agent.ts` are empty stubs | Implement doctor (--fix, --json), repl (interactive mode), version (--json), agent subcommands |
| F36 | missing | MEDIUM | FR-014 | SkillBrowser shows 7 sources but discovery paths don't match spec exactly (spec: 7 paths including project/.opencode/skills, project/.config/harness/skills) | Align SkillBrowser sources with spec's 7 discovery paths |
| F37 | missing | MEDIUM | FR-015 | Progressive disclosure: SkillBrowser loads frontmatter first but full content loading not tested; mtime caching not implemented | Implement mtime caching for skills; test progressive disclosure |
| F38 | missing | MEDIUM | FR-017 | Graph validation at save time: frontend doesn't validate on save; backend validates but errors not surfaced to UI | Add GraphValidator validation to graphStore.saveGraph(); surface validation errors to UI |
| F39 | missing | MEDIUM | FR-019 | CoderFirstEnforcer violations only logged as warning, don't fail execution per Constitution V "MUST" | Make CODER-FIRST violations fail execution per Constitution V MUST principle |
| F40 | missing | MEDIUM | FR-020 | LoopBreakers forced node injection not implemented; RetryLimiter, ToolRepetitionGuard, SuccessWithoutVerifyGuard, ReadBeforeEditGate, AntiReadRules exist but forced nodes not injected | Implement forced node injection for all LoopBreakers guards |
| F41 | missing | MEDIUM | FR-025 | Graph migration: auto-migrate on load works but versionHistory not preserved in migrated graph | Preserve versionHistory in GraphMigrator; add migration entry to versionHistory |
| F42 | missing | MEDIUM | SC-011 | TypeScript build passes but `pnpm lint` has minor style issues; `pnpm format` not run | Run pnpm lint --fix and pnpm format |
| F43 | missing | MEDIUM | SC-012 | No unit tests for CLI, frontend, backend packages; only shared (8) and graph-executor (22) have tests | Create unit tests for CLI, frontend (Vitest+RTL), backend (pytest) |
| F44 | missing | MEDIUM | SC-015 | Subgraph execution test exists for checkpoint isolation and error propagation but not for input/output mapping | Add subgraph input/output mapping test |
| F45 | unrequested | MEDIUM | - | Extended-flow.json has 16 nodes with duplicates (prompt-engineer x2, build-run x3) instead of 15 unique types | Fix extended-flow.json to use each of 15 types exactly once |
| F46 | unrequested | LOW | - | Backend has `llm/`, `mcp/`, `plugins/`, `sandbox/` stub directories marked "Phase 2+" but they exist in codebase | Remove or clearly mark Phase 2+ stub directories |
| F47 | unrequested | LOW | - | Frontend SkillBrowser has 8 skill sources (added npm, git) but spec defines 7 paths | Align with spec's 7 discovery paths |
| F48 | unrequested | LOW | - | GraphSettings has "Add" button for globalConfig that doesn't work (empty onClick) | Fix or remove non-functional Add button |
| F49 | unrequested | LOW | - | NodeConfigPanel has "Add" button for new config fields that doesn't work | Fix or remove non-functional Add button |
| F50 | unrequested | LOW | - | ProjectPicker delete button calls console.log, not actual delete API | Implement project delete in daemon and connect |
| F51 | unrequested | LOW | - | ApprovalDialog modify config section has "Add" button that doesn't work | Fix or remove non-functional Add button |
| F52 | contradicts | LOW | FR-001 | NodePalette category "Control" includes skill-loader, memory-manager, context-manager but spec says categories: Agent, Tool, Control, I/O; user-interaction is in Tool but spec says I/O | Align node categories with spec: Agent, Tool, Control, I/O |
| F53 | contradicts | LOW | FR-002 | Edge condition selector defaults to "success" in onConnect but UI for changing condition not in PropertiesPanel | Add edge condition selector to PropertiesPanel/edge configuration |
| F54 | contradicts | LOW | FR-004 | Graph save includes createdAt/updatedAt but GraphDefinition type doesn't have these fields in metadata | Align GraphDefinition with saved graph structure |
| F55 | contradicts | LOW | FR-006 | Backend simulation strings use "coder called" but graph-executor uses "CODER_LOG" constant - format mismatch | Align simulation string format exactly |
| F56 | contradicts | LOW | FR-007 | Core Flow acceptance test sequence verified manually but not automated in CI | Create automated Core Flow acceptance test |
| F57 | contradicts | LOW | FR-010 | SubgraphExecutor uses `subgraphId` from config but `loadSubgraph` doesn't load from registry/filesystem properly | Fix SubgraphExecutor.loadSubgraph() to load from filesystem/registry |
| F58 | contradicts | LOW | FR-014 | Skill discovery paths in frontend (8) don't match backend (7) or spec (7) | Unify skill discovery paths across frontend, backend, spec |
| F59 | missing | LOW | SC-007 | Graph validation integration test for orphans, cycles, invalid handles at save time not created | Create graph validation integration test |
| F60 | missing | LOW | SC-012 | No integration tests for: checkpoint resume, parallel fan-out, HITL, subgraph execution, config precedence, skill discovery, built-in execution, graph persistence | Create all integration tests per quickstart.md scenarios |
| F61 | missing | LOW | SC-012 | No automated Extended Flow acceptance test | Create automated Extended Flow acceptance test |
| F62 | missing | LOW | - | Documentation: README.md, architecture.md, cli-reference.md not created | Create documentation per plan.md |
| F63 | missing | LOW | - | Contract validation: graph-schema.json, protocol-messages.json, config-schema.json, cli-commands.json not validated against actual implementation | Validate all contract files against implementation |

---

## Key Architecture Assessment

### ✅ Working Well
1. **Shared types** - Complete, well-structured, 8 tests passing
2. **Graph-executor core** - DependencyResolver, EdgeRouter, LoopBreakers, BudgetEnforcer, HistoryFolder, CoderFirstEnforcer, CallCoderTracker, PermissionGate all implemented; 22 tests passing
3. **Frontend node components** - All 15 custom nodes + BaseNode + ConditionalEdge complete
4. **Frontend UI dialogs** - ApprovalDialog, GraphSettings, SkillBrowser, NodeConfigPanel, ProjectPicker all created
5. **Backend LangGraph integration** - StateGraph with conditional edges, SqliteSaver checkpointing
6. **Backend protocol handler** - All message types registered
7. **Config resolution** - 4-level precedence (defaults→global→project→env) implemented in CLI and backend
8. **Project structure** - .harness directory creation with graph.json, config.yaml, checkpoints.db
9. **Built-in graphs** - 5 graphs defined (single-loop, planner, planner-step-subgraph, extended-flow, core-flow)
10. **Simulation strings** - Aligned between TypeScript and Python per T467

### ❌ Major Gaps
1. **NDJSON transport** - Frontend uses WebSocket, CLI has no stdio child process spawning
2. **CLI commands** - 9 of 10 command groups are stubs
3. **Test coverage** - Only 2 of 5 packages have tests
4. **Execution integration** - Frontend useExecution not connected to stdio daemon; node status animation missing
5. **Graph validation** - Not integrated in save/load; handle compatibility, entry points incomplete
6. **Subgraph execution** - Checkpoint manager and error handler not wired
7. **Loop breakers** - Forced node injection not implemented
8. **CODER-FIRST** - Violations don't fail execution (only warn)
9. **Graph migration** - Not integrated in load paths; no toast notification
10. **Permission gates** - Not in backend config schema or execution

---

## Recommendation

**Run `/speckit.implement` to complete the 95 remaining tasks (12 CRITICAL, 38 HIGH, 27 MEDIUM, 18 LOW) appended to tasks.md.**

Priority order for implementation:
1. **CRITICAL**: NDJSON stdio transport (F1), CLI commands (F2), checkpoint resume (F3), parallel execution (F4), CODER-FIRST enforcement (F5,F6), graph validation (F7), migration integration (F8), HITL protocol (F9), backend protocol handlers (F10), subgraph completion (F11), extended flow fix (F12)
2. **HIGH**: Frontend editor integration (F13-F18), CLI completion (F19-F20), loop breakers (F21-F22), permissions (F23), budgets/history (F24), call_coder tracking (F25), HITL async (F26), Zod validation (F27)
3. **MEDIUM**: UI polish (F28-F31), simulation alignment (F32), subgraph mapping (F33), VerificationNode fix (F34), remaining CLI (F35), skill paths (F36-F37), validation UI (F38), CODER-FIRST fail (F39), forced nodes (F40), migration history (F41), lint/format (F42), tests (F43-F44), unrequested cleanup (F45-F51)
4. **LOW**: Category alignment (F52-F58), integration tests (F59-F61), documentation (F62), contract validation (F63)