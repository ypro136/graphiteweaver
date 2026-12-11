# Research: Complete Phase 1 Implementation

**Date**: 2026-12-05  
**Feature**: Complete Phase 1 Implementation

## Executive Summary

All technical context fields were resolved from the feature specification and Harness Constitution. No NEEDS CLARIFICATION markers remain. This document records the key architectural decisions and their rationale for traceability.

---

## Decision: NDJSON-over-stdio as Single Canonical Transport

**Decision**: All communication (CLI, frontend Electron/Tauri, frontend browser dev) uses NDJSON over stdin/stdout. Browser dev mode uses a lightweight Node.js bridge proxy that spawns the Python daemon and forwards WebSocket ↔ stdio.

**Rationale**: 
- Constitution VII explicitly mandates "NDJSON over stdin/stdout" with "no HTTP, no WebSockets"
- Single transport eliminates protocol drift between CLI and frontend
- Bridge proxy is a well-understood pattern (similar to VS Code language server protocol)
- Maintains Constitution VII compliance while enabling browser-based development

**Alternatives Considered**:
- WebSocket for browser, stdio for CLI/Electron → Rejected: violates Constitution VII, creates dual-protocol maintenance burden
- HTTP REST for all → Rejected: violates Constitution VII, adds latency/complexity
- Pure WebSocket with stdio adapter only for CLI → Rejected: Constitution VII says "exclusively via newline-delimited JSON over stdin/stdout"

---

## Decision: 11 CLI Command Groups (Not 10)

**Decision**: Implement 11 distinct command groups: `run`, `graph`, `project`, `config`, `skill`, `checkpoint`, `daemon`, `doctor`, `repl`, `agent`, `version`.

**Rationale**: 
- Clarification session confirmed each listed item is a distinct command group
- `version` as a group enables subcommands: `version` (show), `version check` (check for updates), `version upgrade` (self-upgrade)
- Matches modern CLI patterns (e.g., `npm version`, `cargo version`)

**Alternatives Considered**:
- 10 groups with `version` as global flag → Rejected: limits extensibility for version subcommands
- 10 groups with `agent` as subcommand of `repl` → Rejected: `agent` manages agent configurations independently

---

## Decision: Ad-hoc Checkpoint Storage at `~/.harness/ad-hoc/checkpoints.db`

**Decision**: CLI executions without `--project` flag use a global default SQLite database at `~/.harness/ad-hoc/checkpoints.db` with generated session IDs. `--resume` works by session ID. Optional `--project` links to project-local store.

**Rationale**:
- Enables quick experimentation without project initialization
- Global store persists across sessions for resume capability
- Session IDs provide isolation between concurrent ad-hoc runs
- `--project` flag allows promoting ad-hoc work to a project

**Alternatives Considered**:
- Require project for all runs → Rejected: blocks quick experimentation workflow
- In-memory only for ad-hoc → Rejected: loses resume capability on process restart
- Temp directory per run → Rejected: no cross-session resume

---

## Decision: HITL Default Timeout 300s with `fail` Fallback

**Decision**: Default approval timeout = 300 seconds (5 minutes). Default fallback = `fail` (execution halts with clear error). Both overridable per-node via `approvalTimeout` and `approvalFallback` config.

**Rationale**:
- 5 minutes balances human response time with resource holding costs
- `fail` fallback is safest default — requires explicit human action to proceed
- Per-node override allows cost-sensitive nodes to use shorter timeouts
- Matches Constitution IV (human intervention as loop breaker) and security requirements

**Alternatives Considered**:
- No defaults (require explicit config) → Rejected: verbose, error-prone, blocks out-of-box HITL
- 60s timeout with `skip` fallback → Rejected: too aggressive, `skip` could cause silent data loss
- Configurable global defaults only → Rejected: per-node control needed for different operation risk levels

---

## Decision: CODER-FIRST as Soft Guard (Forced Injection + Continue)

**Decision**: CODER-FIRST violations inject a forced `call_coder` node and continue execution. Graph only fails if forced node fails or violation recurs (max 1 forced injection per node transition). All violations logged prominently.

**Rationale**:
- Constitution V says "90-100% of code originates from call_coder" — not 100% mandatory for every action
- "Failure if unresolved" in spec interpreted as "failure if forced recovery fails"
- Soft guard enables recovery while maintaining architectural principle
- Max 1 forced injection prevents infinite loops
- Prominent logging ensures violations are visible for review

**Alternatives Considered**:
- Hard gate (immediate halt) → Rejected: too disruptive for iterative development; Constitution says "90-100%" not "100%"
- Configurable strict/lenient modes → Rejected: adds complexity; soft guard is reasonable default
- Warning only (no forced injection) → Rejected: violates Constitution V "MUST" enforcement requirement

---

## Decision: GraphExecutor Refactoring into 6 Focused Classes

**Decision**: Split the 1,354-line God Class into: `ExecutionPlanner`, `NodeOrchestrator`, `CheckpointCoordinator`, `LoopController`, `BudgetController`, `ProtocolEmitter`.

**Rationale**:
- Single Responsibility Principle violation in current implementation
- Each class maps to a distinct constitutional concern (loop breakers, budgets, checkpoints, CODER-FIRST)
- Enables isolated unit testing
- Reduces cognitive complexity for future maintenance
- ProtocolEmitter centralizes NDJSON message creation (already a good pattern in current code)

**Alternatives Considered**:
- Keep as-is with private methods → Rejected: 15+ private fields, high coupling, hard to test
- Split into 2-3 classes only → Rejected: doesn't fully separate concerns; 6 aligns with constitutional principles

---

## Decision: Skill Discovery — Exactly 7 Paths

**Decision**: Implement exactly 7 discovery paths across frontend, backend, and spec:
1. Claude Code global (`~/.claude/skills/`)
2. Claude Code project (`.claude/skills/`)
3. OpenCode global (`~/.opencode/skills/`)
4. OpenCode project (`.opencode/skills/`)
5. Harness global (`~/.harness/skills/`)
6. Harness project (`{project}/.harness/skills/`)
7. Built-in/packaged skills (bundled with Harness)

**Rationale**:
- Constitution X explicitly lists "7 standard paths"
- FR-019 requires exactly 7 paths across frontend, backend, and spec
- Frontend currently has 8, backend has 7 — must unify
- Progressive disclosure: frontmatter loads first, full content on demand

**Alternatives Considered**:
- More paths (e.g., npm packages) → Rejected: Constitution X says "7 standard paths"
- Fewer paths → Rejected: breaks compatibility with Claude Code/OpenCode ecosystems

---

## Decision: Extended Flow Uses Each of 15 Node Types Exactly Once

**Decision**: Fix `extended-flow.json` to use all 15 node types exactly once (no duplicates). Current version has 16 nodes with duplicates (prompt-engineer ×2, build-run ×3).

**Rationale**:
- Constitution II: "15 MVP node types form a closed set for Phase 1"
- Acceptance test must exercise every node type
- Duplicates waste test coverage; missing types leave gaps
- Extended flow serves as comprehensive regression test

**Alternatives Considered**:
- Keep duplicates, add missing types → Rejected: 16 nodes means one type appears twice, another not at all
- Multiple extended flows → Rejected: single comprehensive flow is simpler for CI

---

## Decision: Frontend Daemon Bridge for Browser Dev Mode

**Decision**: Implement `DaemonBridge.ts` — a Node.js process that spawns the Python backend daemon via stdio and exposes a WebSocket server for the Vite dev server frontend to connect to.

**Rationale**:
- Constitution VII: "Frontend and backend communicate exclusively via newline-delimited JSON over stdin/stdout"
- Browser cannot directly access stdin/stdout of child process
- Bridge maintains NDJSON protocol integrity while enabling browser development
- Bridge is dev-only; Electron/Tauri production uses direct stdio

**Alternatives Considered**:
- Backend HTTP/WebSocket server → Rejected: violates Constitution VII
- Electron-only dev (no browser) → Rejected: slower iteration, no hot reload
- Backend runs as HTTP server in dev, stdio in prod → Rejected: protocol drift risk

---

## Decision: Checkpoint State Persistence Scope

**Decision**: Persist all runtime state to checkpoints: HistoryFolder, BudgetEnforcer, LoopBreakers, CallCoderTracker, PermissionGate (FR-013). Use LangGraph SqliteSaver with custom checkpoint channels.

**Rationale**:
- Constitution VIII: "Full LangGraph SQLite checkpointing enabled from Phase 1"
- Resume must restore exact execution state, not just node outputs
- LoopBreakers state critical for loop continuation correctness
- CallCoderTracker state needed for CODER-FIRST enforcement across resume
- BudgetEnforcer state prevents budget reset on resume

**Alternatives Considered**:
- Persist only node outputs → Rejected: loses runtime guards on resume
- Separate checkpoint per component → Rejected: LangGraph SqliteSaver expects single checkpoint object

---

## Decision: Handle Compatibility Validation at Load/Save/Run

**Decision**: Validate source output type → target input type compatibility in `GraphValidator.ts` integrated into frontend save/load and CLI run paths (FR-007, FR-015). Fail fast with specific edge identification.

**Rationale**:
- Type mismatches cause runtime errors that are hard to debug
- Early validation catches schema drift
- Shared types (Constitution VI) provide canonical port type definitions
- Zod schemas enable programmatic validation

**Alternatives Considered**:
- Runtime validation only → Rejected: late discovery, wasted execution
- Frontend-only validation → Rejected: CLI must also validate
- Warning only → Rejected: type mismatches are execution-blocking errors

---

## Decision: Graph Migration with User Notification

**Decision**: Auto-migrate on load in `GraphValidator.ts`; show toast in frontend, log message in CLI (FR-008). Migration is forward-only per Constitution Versioning.

**Rationale**:
- Constitution: "Graph schema migrations are forward-only; old versions auto-migrate on load"
- User notification prevents silent data transformation
- Toast in frontend is non-blocking; CLI message is visible in output
- Migration logic lives in shared `GraphValidator` for consistency

**Alternatives Considered**:
- Manual migration command only → Rejected: Constitution says "auto-migrate on load"
- Silent migration → Rejected: users lose track of schema version
- Block execution until manual migration → Rejected: breaks workflow

---

## Summary

All critical technical decisions are resolved and documented. The architecture aligns with all 11 constitutional principles. No NEEDS CLARIFICATION items remain. Ready for Phase 1 design artifacts.

---

**Next Steps**: 
1. Generate `data-model.md` with entity definitions
2. Generate `contracts/` for NDJSON protocol and CLI commands
3. Generate `quickstart.md` for validation scenarios