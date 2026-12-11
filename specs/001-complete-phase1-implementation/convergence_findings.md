# Convergence Findings

This document captures architectural decisions from the convergence analysis phase.

## F1: Graph Executor Architecture
**Decision**: Refactor monolithic `GraphExecutor.ts` into focused classes:
- `ExecutionPlanner` — dependency resolution, phase planning
- `NodeOrchestrator` — node execution, semaphore, permissions
- `CheckpointCoordinator` — checkpoint save/load, history
- `LoopController` — loop edges, breakers, forced nodes
- `BudgetController` — budget enforcement
- `ProtocolEmitter` — NDJSON message creation

**Rationale**: Separation of concerns, testability, Constitution XI modularity.

## F2: Backend Language Choice
**Decision**: Python (LangGraph) for backend daemon.
**Rationale**: LangGraph is Python-native; SQLite checkpointing via SqliteSaver is mature.

## F3: NDJSON Transport
**Decision**: stdio-only everywhere; browser dev uses stdio↔WebSocket bridge.
**Rationale**: Constitution VII mandates NDJSON over stdin/stdout exclusively.

## F4: maxParallelNodes Enforcement
**Decision**: Semaphore in `NodeOrchestrator`; integrate into `GraphExecutor.executePhase()`.
**Reference**: T128 in tasks.md

## F5: Checkpoint Storage Locations
**Decision**: 
- Project: `{project}/.harness/checkpoints.db`
- Ad-hoc: `~/.harness/ad-hoc/checkpoints.db` with session IDs
**Rationale**: Constitution VIII + clarification Session 2026-12-05

## F6: HITL Timeout Defaults
**Decision**: 300s default timeout, `fail` default fallback; overridable per-node.
**Rationale**: Clarification Session 2026-12-05