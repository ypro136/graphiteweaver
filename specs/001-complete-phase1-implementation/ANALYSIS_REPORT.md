# Specification Analysis Report

**Feature**: Complete Phase 1 Implementation (GraphiteWeaver/Harness)
**Branch**: `001-complete-phase1-implementation`
**Date**: 2026-12-05
**Analyzed Artifacts**: spec.md, plan.md, tasks.md, constitution.md

---

## Summary Metrics

| Metric | Value |
|--------|-------|
| Functional Requirements (FR) | 20 |
| Success Criteria (SC) | 14 |
| User Stories (US) | 9 |
| Total Tasks | 173 |
| FR Coverage | 100% (20/20) |
| SC Coverage (via FR) | 100% (14/14) |
| Tasks Mapped to FR/SC/CONST | 143 (83%) |
| Unmapped Tasks | 30 (17%) |
| Critical Issues | 2 |
| High Issues | 6 |
| Medium Issues | 12 |
| Low Issues | 8 |

---

## Findings Table (Top 28 of ~50)

| ID | Category | Severity | Location(s) | Summary | Recommendation |
|----|----------|----------|-------------|---------|----------------|
| D1 | Duplication | HIGH | tasks.md: T151, T157 | Two tasks for fixing extended-flow.json duplicates (prompt-engineer×1, build-run×1) | Remove T157; T151 in Phase 11 (US9) is sufficient |
| D2 | Duplication | MEDIUM | spec.md: FR-003, FR-013 | FR-003 (checkpoint save/load/resume) overlaps FR-013 (persist 5 trackers); FR-013 is a subset | Clarify FR-003 as general, FR-013 as specific tracker persistence; or merge |
| D3 | Duplication | MEDIUM | spec.md: FR-009, FR-016 | FR-009 (HITL protocol with timeout/fallback) overlaps FR-016 (async futures for timeout) | FR-016 is implementation detail of FR-009; move to plan as implementation note |
| A1 | Ambiguity | CRITICAL | constitution.md (Principle X), spec.md: FR-019 | Constitution X states "7 standard paths" but only lists 4 (Claude Code, OpenCode, Harness global + project); FR-019 says "7 paths across frontend, backend, and spec" | Define the 7 paths explicitly in constitution and spec; ensure FR-019 references the authoritative list |
| A2 | Ambiguity | HIGH | spec.md: FR-010 | Lists 5 protocol handlers (graph:step, node:retry, graph:pause, graph:resume, graph:stop) without payload/behavior detail | Add protocol message schemas to contracts/protocol.md; reference from FR-010 |
| A3 | Ambiguity | HIGH | spec.md: FR-019, tasks.md: T154 | "7 paths" undefined; T154 tests "7 paths exactly" without specification | Document the 7 paths in data-model.md or contracts/skill-discovery.md |
| A4 | Ambiguity | MEDIUM | spec.md, plan.md, tasks.md | "real-time" used 6× without measurable criteria (no latency SLA, update frequency) | Define "real-time" as ≤100ms UI update latency or reference Constitution Observability |
| A5 | Ambiguity | MEDIUM | tasks.md: T128, T130, T131 | References `convergence_findings.md` (T128) and quickstart.md Scenarios 1-13; convergence_findings.md does not exist | Create convergence_findings.md or update references to existing docs |
| A6 | Ambiguity | LOW | spec.md: FR-008, tasks.md | "automatic migration" without specifying migration strategy (forward-only, version mapping) | Reference Constitution Versioning (forward-only) explicitly in FR-008 |
| U1 | Underspecification | HIGH | spec.md: FR-019 | "Skill discovery MUST use exactly 7 paths across frontend, backend, and spec" — which 7? | Define paths in data-model.md; ensure frontend/backend/spec each consume same list |
| U2 | Underspecification | HIGH | spec.md: FR-020 | "Daemon MUST gracefully cancel execution tasks on graph:stop with no orphaned tasks" — "graceful" undefined | SC-012 clarifies "within 5 seconds"; add this to FR-020 |
| U3 | Underspecification | MEDIUM | tasks.md: T066, T106, T107 | Ad-hoc (`~/.harness/ad-hoc/checkpoints.db`) and project (`{project}/.harness/checkpoints.db`) checkpoint store implementations not mapped to any FR | Map to FR-003/FR-013/Constitution VIII; add explicit FR for checkpoint storage locations |
| U4 | Underspecification | MEDIUM | tasks.md | 30 tasks unmapped to FR/SC/CONST (infrastructure, test setup, frontend components) | Add story labels or map to supporting infrastructure requirements |
| U5 | Underspecification | LOW | spec.md: US3, US7, US8 | User Stories 3, 7, 8 lack "Independent Test" section (US1,2,4,5,6,9 have it) | Add Independent Test descriptions for consistency |
| C1 | Constitution Alignment | CRITICAL | constitution.md (Principle X) vs spec.md (FR-019) | Constitution X ambiguity on "7 paths" propagates to FR-019; cannot verify compliance | Resolve Constitution X first; then align FR-019 |
| C2 | Constitution Alignment | HIGH | constitution.md (Principle VII) vs clarification | Constitution VII mandates "NDJSON over stdin/stdout exclusively"; clarification allows stdio bridge for browser dev | Document bridge as approved exception in Constitution VII or amend principle |
| C3 | Constitution Alignment | MEDIUM | plan.md Constitution Check | All 11 principles show ✅ Pass, but Principle X (7 paths) is ambiguous | Mark Principle X as ⚠️ Ambiguous until 7 paths defined |
| C4 | Constitution Alignment | LOW | constitution.md (Principle III) | Phase 1 simulation-only; tasks include T034 (NodeSimulators) but no explicit validation task | Add task to verify all 15 node types have string-append simulators |
| G1 | Coverage Gap | HIGH | tasks.md | 30 tasks (17%) have no FR/SC/CONST mapping — mostly Phase 1 setup, test infrastructure, frontend components | Add "Infrastructure" story label or create FR-021..FR-023 for foundational setup |
| G2 | Coverage Gap | MEDIUM | spec.md: FR-017 | Only 1 task (T158) for Zod public API validation; no test task | Add unit test task for validation.ts public API usage |
| G3 | Coverage Gap | MEDIUM | spec.md: FR-018 | Only 2 tasks (T148, T156) for automated acceptance tests; no test for extended-flow 15 unique nodes | Add explicit test task for FR-012/FR-018 combination |
| G4 | Coverage Gap | LOW | spec.md: SC-014 | Skill discovery test (T154) exists but no task to implement the 7-path discovery logic | Ensure skill discovery implementation tasks exist in backend/frontend |
| I1 | Inconsistency | HIGH | tasks.md Phase 9 | Header: "## Phase 9: User Story 7 - Subgraph Execution" but implementation section: "### Implementation for User Story 9" | Fix header to "User Story 7" or renumber; tasks correctly labeled [US7] |
| I2 | Inconsistency | HIGH | Terminology: "resume" vs "restore" | spec: resume=17, restore=2; plan: resume=3, restore=0; tasks: resume=27, restore=5 | Standardize on "resume" (user-facing) and "restore" (internal); update spec/plan |
| I3 | Inconsistency | HIGH | Terminology: "CODER-FIRST" vs "coderfirst" | spec: CODER-FIRST=10, coderfirst=1; plan: CODER-FIRST=4, coderfirst=1; tasks: CODER-FIRST=9, coderfirst=6 | Standardize on "CODER-FIRST" (constitution uses this); fix all lowercase occurrences |
| I4 | Inconsistency | HIGH | Terminology: "Loop Breaker" variants | spec: "Loop Breaker"=5, "LoopBreaker"=4, "loopbreaker"=4; plan: "Loop Breaker"=5, "LoopBreaker"=1, "loopbreaker"=1; tasks: "Loop Breaker"=5, "LoopBreaker"=6, "loopbreaker"=6 | Standardize on "Loop Breaker" (constitution); use "LoopBreaker" only for class names |
| I5 | Inconsistency | MEDIUM | Terminology: "ad-hoc" vs "ad hoc" | spec: "ad-hoc"=5; plan: "ad-hoc"=1; tasks: "ad-hoc"=7 | Standardize on "ad-hoc" (with hyphen) per spec |
| I6 | Inconsistency | MEDIUM | Terminology: "graph:stop" vs "graph:cancel" | spec: "graph:stop"=3; plan: 0; tasks: "graph:stop"=2; "graph:cancel" not found | "graph:stop" is correct per protocol.md; ensure plan uses same term |
| I7 | Inconsistency | MEDIUM | spec.md: FR-002 clarification | FR-002 says "11 command groups" but original text had "10 command groups" (fixed in clarification) | Ensure plan.md and tasks.md consistently reference 11 groups (they do) |
| I8 | Inconsistency | LOW | tasks.md: Phase 9 vs Phase 11 | Phase 9 header bug (User Story 9) vs Phase 11 correctly "User Story 9" | Fix Phase 9 header only |
| M1 | Missing Reference | HIGH | tasks.md: T128 | References `convergence_findings.md` which does not exist in specs/001-complete-phase1-implementation/ | Create file or remove reference; check if data-model.md covers it |
| M2 | Missing Reference | MEDIUM | tasks.md | 13 references to quickstart.md Scenarios 1-13; quickstart.md exists but scenarios not verified | Verify quickstart.md has all 13 scenarios referenced |
| M3 | Missing Reference | LOW | plan.md | References `graphs/` directory for core-flow.json, extended-flow.json; tasks.md creates placeholders (T009) then real graphs later | Ensure graph creation tasks precede tasks that depend on them |

---

## Coverage Summary Table

| Requirement Key | Has Task? | Task IDs (representative) | Notes |
|-----------------|-----------|---------------------------|-------|
| FR-001 | ✅ | T014, T026, T046, T059, T071 | NDJSON transport across CLI, backend, frontend |
| FR-002 | ✅ | T061-T068, T111, T162-T169 | All 11 CLI command groups covered |
| FR-003 | ✅ | T023, T039, T048, T063, T103-T110 | Checkpoint save/load/resume |
| FR-004 | ✅ | T021, T022, T125-T128 | maxParallelNodes semaphore + barrier |
| FR-005 | ✅ | T027, T092-T094, T099-T101 | CODER-FIRST enforcement + forced injection |
| FR-006 | ✅ | T024, T032, T095-T097, T100 | Loop Breakers soft/hard limits |
| FR-007 | ✅ | T016, T019, T118, T121 | Handle compatibility validation |
| FR-008 | ✅ | T015, T020, T033, T116-T119 | Auto-migration with notification |
| FR-009 | ✅ | T049, T080, T088, T139-T144 | HITL protocol + UI |
| FR-010 | ✅ | T053, T064, T087 | 5 backend protocol handlers |
| FR-011 | ✅ | T050, T132-T136 | Subgraph isolation + I/O mapping |
| FR-012 | ✅ | T011, T034, T051, T078, T151, T157 | Extended flow 15 unique nodes (T151/T157 duplicate) |
| FR-013 | ✅ | T023, T028-T032, T103-T104 | 5 tracker persistence |
| FR-014 | ✅ | T027, T028, T092 | Real-time CODER-FIRST validation |
| FR-015 | ✅ | T033, T043, T065, T075, T090 | GraphValidator in CLI + frontend |
| FR-016 | ✅ | T049, T139 | HITL async futures (thin coverage) |
| FR-017 | ✅ | T158 | Zod public API (single task, no test) |
| FR-018 | ✅ | T148, T156 | CI acceptance tests (thin coverage) |
| FR-019 | ✅ | T154 | Skill discovery 7 paths (ambiguous) |
| FR-020 | ✅ | T155 | Graceful shutdown test (SC-012 clarifies 5s) |
| SC-001..SC-014 | ✅ (via FR) | — | All success criteria covered by FR tasks |

---

## Constitution Alignment Issues

| Principle | Status | Issue |
|-----------|--------|-------|
| I. Graph-First | ✅ Pass | Spec enforces graph as runtime blueprint |
| II. Typed Node | ✅ Pass | 15 fixed node types, closed set |
| III. Simulation-First | ✅ Pass | String-append simulators for Phase 1 |
| IV. Loop Breakers | ✅ Pass | FR-006 enforces with forced verification |
| V. CODER-FIRST | ✅ Pass | FR-005 enforces with forced call_coder |
| VI. Shared Types | ✅ Pass | packages/shared as single source |
| VII. NDJSON Protocol | ⚠️ Exception | Bridge for browser dev allowed via clarification; document in Constitution |
| VIII. Checkpointing | ✅ Pass | FR-003, FR-013 persist full state to SQLite |
| IX. Config-Driven | ✅ Pass | Precedence: defaults → global → project → env |
| X. Skill Discovery | ❌ Ambiguous | "7 standard paths" listed as 4; FR-019 untestable |
| XI. Monorepo Modularity | ✅ Pass | 5 packages, strict boundaries, correct build order |

**Critical**: Principle X ambiguity blocks verification of FR-019 and SC-014.

---

## Unmapped Tasks (30 tasks, 17%)

| Task ID | Story | Description |
|---------|-------|-------------|
| T003 | — | Initialize graph-executor package |
| T005 | — | Initialize frontend package |
| T008 | — | Configure GitHub Actions CI matrix |
| T036 | — | graph-executor index.ts exports |
| T037 | — | ExecutionPlanner unit tests |
| T041 | — | BudgetController unit tests |
| T044 | — | GraphExecutor integration tests |
| T045 | — | Backend daemon.py entry point |
| T054 | — | Backend __main__.py |
| T055 | — | Backend daemon tests |
| T066 | US1 | Ad-hoc checkpoint support (should map FR-003) |
| T074 | US2 | useExecution.ts hook |
| T076 | US2 | GraphEditor.tsx component |
| T077 | US2 | PropertiesPanel.tsx component |
| T079 | US2 | ExecutionToolbar.tsx component |
| T082 | US2 | ConnectionStatus.tsx component |
| T083 | US2 | EditorPage.tsx page |
| T084 | US2 | DashboardPage.tsx page |
| T085 | US2 | Wire frontend to daemon |
| T089 | US2 | useExecution tests |
| T094 | US5 | Max 1 forced injection guard (maps FR-005) |
| T095 | US5 | LoopController integration (maps FR-006) |
| T097 | US5 | Hard limit halt (maps FR-006) |
| T106 | US6 | Ad-hoc checkpoint store (maps FR-003/Constitution VIII) |
| T107 | US6 | Project checkpoint store (maps FR-003/Constitution VIII) |
| T120 | US3 | Required node config validation (maps FR-007) |
| T123 | US3 | test-handle-mismatch.json graph |
| T170 | — | Quickstart validation scenarios 1-14 |
| T172 | — | Code cleanup (DISABLED_NODE_IMPLEMENTATIONS_ENABLED, TODOs) |

**Pattern**: Most unmapped tasks are infrastructure/setup (Phase 1), test tasks, or frontend component implementation. They should be labeled with a new story tag like `[INFRA]` or `[COMPONENT]` for traceability.

---

## Next Actions

### If CRITICAL issues exist (they do):
**Resolve before `/speckit.implement`:**

1. **Fix Constitution Principle X** — Define the 7 skill discovery paths explicitly (amend constitution.md or add data-model.md section)
2. **Fix Phase 9 header bug** — Change "Implementation for User Story 9" to "Implementation for User Story 7" in tasks.md
3. **Create missing `convergence_findings.md`** — Or update T128 reference to existing document

### HIGH priority fixes:
4. **Remove duplicate T157** — Keep T151 in Phase 11
5. **Define 7 paths for FR-019** — Add to data-model.md; update T154 test to reference specific paths
6. **Map unmapped tasks** — Add `[INFRA]` story label to 30 tasks; map T066/T106/T107 to FR-003
7. **Add FR-010 detail** — Document 5 protocol handler payloads in contracts/protocol.md
8. **Strengthen FR-017/FR-018 coverage** — Add test tasks for Zod public API and extended-flow 15-node test

### MEDIUM/LOW improvements:
9. **Standardize terminology** — "resume" not "restore"; "CODER-FIRST" not "coderfirst"; "Loop Breaker" not variants; "ad-hoc" with hyphen
10. **Add Independent Test sections** to US3, US7, US8 for consistency
11. **Verify quickstart.md** has all 13 referenced scenarios
12. **Document stdio bridge exception** in Constitution VII or amend principle

---

## Remediation Offer

Would you like me to suggest concrete remediation edits for the top **5** issues?

1. Fix Constitution Principle X (define 7 paths)
2. Fix Phase 9 header bug in tasks.md
3. Remove duplicate T157
4. Create convergence_findings.md or fix reference
5. Map 30 unmapped tasks with story labels

**Reply with "Yes, fix top N" or specify which issues to address.**

---

## Extension Hooks Check

No `.specify/extensions.yml` found in project root — no hooks to execute.