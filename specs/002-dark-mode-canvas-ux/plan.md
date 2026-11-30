# Implementation Plan: Dark Mode, Canvas Context Actions, and Connection Semantics

**Branch**: `002-dark-mode-canvas-ux` | **Date**: 2026-11-28 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/002-dark-mode-canvas-ux/spec.md`

## Summary

Deliver a fully themed graph editor with a correct first paint in Light, Dark, or Follow System; contrast-safe, token-driven surfaces with no per-item color overrides; a right-click context menu for multi-selection, copy, paste, duplicate, and delete; direct editing, reconnection, and deletion of connections; and a shape-plus-color language for five payload families with separate condition badges, a legend, tooltips, and parallel routing.

The continuation adds a typed-port and failure-routing layer, a cleaned-up node registry, text composition nodes, array fan-out with per-node duplication tags, and a multiple-choice Verification node with dynamically created option outputs. Editor presentation stays in `packages/frontend`; the node registry and dynamic port declarations live in `packages/shared`; fan-out and conversion execution live in `packages/graph-executor`. Two optional graph fields (`fanoutGroup` on a node, and an instance-level dynamic port set) are added with safe defaults, so the daemon protocol, backend, and checkpoint storage are unchanged.

The second continuation makes a fan-out group a lexical scope: each copy captures a frozen deep copy of the outer context (flattened variables plus a namespaced `scope.<nodeId>.<portId>` map), tagged constants are valid members, and membership is the tag rather than reachability. It adds connect-time auto-tagging in both directions, a unique group name on the `array-fanout` controller, an explicit forward/loop edge kind for decision-driven back-routes, and splits Verification into `semif` (SemIf Decision: route only) and `verification` (Verification Gate: correct-option scoring). Loop traversals count as retries of the target and stop at the loop-breaker/budget cap; an unavailable SemIf marks the node failed and enters the fan-out failure aggregate, while low confidence stays completed and routes. Per-element results unwrap one terminal, key multiple terminals by node id, and return an empty result with a warning for none. These are additive schema changes (a node type and an edge flag) plus a backend parity port required for the desktop Run path.

## Technical Context

**Language/Version**: TypeScript 5.3, React 18.2

**Primary Dependencies**: `@xyflow/react` 12.12.1, Zustand 4.5, Tailwind CSS 3.4, Vite 5, Lucide React, Testing Library 14, Vitest 1.2

**Storage**: `localStorage` for `harness-theme` and the in-memory clipboard for the session; existing graph persistence (`project/.harness/graph.json`) is unchanged; no SQLite changes

**Testing**: Vitest + Testing Library (jsdom for component tests) for the frontend, a token-contrast script, and the existing Electron smoke test; manual visual/accessibility walks per `quickstart.md`. The constitution now records the repository split: frontend uses Vitest; shared, CLI, and graph-executor use Jest; backend uses pytest. This feature uses only the frontend runner and introduces no second test stack.

**Target Platform**: Electron desktop renderer on Chromium/Node 20 on Linux, macOS, and Windows; browser-only Vite development is supported

**Project Type**: Desktop application with a React single-page renderer inside a Turborepo monorepo

**Performance Goals**:
- Theme switch under 1 second, with no wrong-theme first paint
- Context menu opens under 150 ms
- 60 fps canvas with 100 nodes and 200 connections
- Paste of 20 nodes and 25 connections under 2 seconds
- Zero contrast failures in both themes

**Constraints**:
- The fan-out scope, loop-edge, and SemIf Decision/Gate changes are additive to the graph schema: a new `semif` node type, an edge `loop` flag, a fan-out group name, and a `GroupScopeSnapshot` at execution. The snapshot exposes flattened variables plus a read-only `scope.<nodeId>.<portId>` map; group names are unique per graph; per-element results unwrap one terminal or key multiple terminals by node id. These changes do not alter the daemon protocol messages or checkpoint storage layout
- The TypeScript engine implements the new semantics first; the Python daemon requires a parity port before the desktop Run path can exercise fan-out scope, loop edges, and SemIf Decisions
- Graph validation remains the gate for save/load; no edit may silently create an invalid graph. Forward edges are checked for success/always cycles; loop edges are excluded from that check and bounded by loop breakers
- WCAG 2.1 AA: 4.5:1 normal text, 3:1 large text and non-text UI, including connection strokes and markers
- Clipboard is in-application only; external node references are dropped and reported
- Active run is immutable; condition/label edits are staged for the next run with a visible notice
- No per-item color overrides exist for nodes or connections; all colors come from theme tokens, except where forced-colors mode requires system colors
- Connection state remains distinguishable without color; condition is a badge, not a payload family
- Auto-tagging never tags the `array-fanout` controller; tag changes and edge creation are one undoable action

**Scale/Scope**:
- 22 enabled node types (15 original + 3 retained converters + `text-input`, `text-append`, `array-fanout`, `semif`) and 3 disabled-but-retained converters (`string-to-number`, `number-to-string`, `array-to-object`)
- 3 retained converters (`string-to-object`, `object-to-string`, `object-to-array`)
- 4 conditions, 5 payload families, a success/failure/always trio on every node type that declares it can fail, and an additive `semif` decision node with no correctness trio
- 5 application screens, the canvas, dialogs, menus, tooltips, and notifications
- Up to 100 nodes and 200 connections; up to 10 parallel connections per node pair; fan-out element count bounded by a configurable maximum concurrency; snapshot size bounded or explicitly scoped
- One frontend feature slice plus additions to `packages/shared` (node types, dynamic port declarations, loop edge flag), `packages/graph-executor` (fan-out scope/expansion, converter failure routing, verification scoring, SemIf decisions), and a parity port in `packages/backend`; no new packages

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Notes |
|-----------|--------|-------|
| I. Graph-First Architecture | ✅ Pass | Editing and fan-out both operate on the declared graph; a fan-out group is declared data on the graph, not an implicit execution path |
| II. Typed Node Architecture | ✅ Pass | New node types (`text-input`, `text-append`, `array-fanout`) and the redefined Verification node are declared in `NODE_REGISTRY` with ports and config schemas; `GraphMigrator` records a forward-only, no-op migration entry so existing graphs load unchanged |
| III. Simulation-First Development | ✅ Pass (extended) | Phase 1 keeps zero model calls: fan-out and verification remain deterministic simulators that append to the execution log; the verification model is a Phase 2 hook behind the same contract |
| IV. Deterministic Loop Breakers | ✅ Pass | Condition semantics remain success/failure/retry/always; fan-out is bounded by a maximum concurrency and an element count, so it cannot create an unbounded loop |
| V. CODER-FIRST Code Production | ✅ Pass (unaffected) | This is editor presentation/interaction and deterministic simulation, not Reasoner code production |
| VI. Shared Types as Source of Truth | ✅ Pass | New node types, the error payload, the `fanoutGroup` tag, and the instance-level dynamic port set are all declared in `packages/shared`; frontend and executor consume those types, with no duplicate type system |
| VII. NDJSON Daemon Protocol | ✅ Pass | No protocol message, field, or version changes; fan-out and verification events use the existing log/node event shapes |
| VIII. Checkpointing & Durability | ✅ Pass | Fan-out copies each checkpoint under the existing run; active runs are not mutated and resume behavior is unchanged |
| IX. Configuration-Driven | ✅ Pass | Theme, append position, fan-out concurrency, group name, loop edges, and decision/gate questions are declared node/editor settings; configuration precedence is unchanged and backend schema changes are additive/parity-ported |
| X. Skill Discovery & Progressive Disclosure | ✅ Pass (unaffected) | No skill discovery or loading changes |
| XI. Monorepo Modularity | ✅ Pass | Node types and dynamic port declarations live in `shared`; fan-out and verification execution live in `graph-executor`; the editor stays in `frontend` |

**Additional-constraint note — testing stack**: The constitution records frontend Vitest and shared/CLI/graph-executor Jest. This feature uses the existing frontend Vitest + Testing Library suite and introduces no second runner.

**Quality gates**: `tsc --noEmit`, frontend Vitest, ESLint, Prettier, the token-contrast script, production build, and the Electron smoke test must pass.

**Post-design re-check (after Phase 1)**: All feature-specific gates pass. The design introduces no new package, protocol message, backend route, checkpoint behavior, configuration-precedence change, or per-item color override. It adds three enabled node types, disables three lossy/redundant converters, redefines the Verification node, and adds two optional graph fields (`fanoutGroup`, instance dynamic ports) declared in `packages/shared`; because both are optional with safe defaults, no user migration is required. Theme state remains renderer-local, the clipboard remains frontend-only, and the connection language continues to consume `NODE_PORTS` and `GraphEdge` data.

**Post-design re-check (fan-out scope, loop edges, and SemIf split)**: The additive changes are a new `semif` node type, an edge `loop` flag, a group name on `array-fanout`, and a frozen `GroupScopeSnapshot` at execution. They extend `packages/shared` and the graph schema additively (forward-only migration entry) and do not change the daemon protocol or checkpoint layout. The TypeScript executor implements the semantics; the Python daemon needs a parity port for desktop Run, which is a planned work item rather than a hidden divergence. Loop edges are explicit and bounded by loop breakers (Constitution IV), the new node type is registered and migrated (Constitution II), and the snapshot/deep-copy rules are part of the data model (Constitution VI/VIII). Existing Verification graphs with a correct option keep Gate behavior, so no user migration is required.

## Project Structure

### Documentation (this feature)

```text
specs/002-dark-mode-canvas-ux/
├── plan.md                               # This file
├── research.md                           # Phase 0 output
├── data-model.md                         # Phase 1 output
├── quickstart.md                         # Phase 1 output
├── contracts/
│   ├── editor-ui-contract.md             # UI behavior contract
│   └── clipboard-fragment.schema.json    # In-app clipboard shape
└── tasks.md                              # Phase 2 output (/speckit.tasks)
```

### Source Code (repository root)

```text
packages/frontend/
├── index.html                            # Inline first-paint theme bootstrap
├── tailwind.config.js                    # darkMode + semantic token mapping
├── package.json                          # check:contrast script
├── electron/
│   └── main.cjs                          # native background + ready-to-show
├── scripts/
│   └── check-contrast.mjs                # token contrast gate
├── src/
│   ├── components/
│   │   ├── editor/
│   │   │   ├── GraphCanvas.tsx           # selection, context-menu callbacks, enriched edges
│   │   │   ├── CanvasContextMenu.tsx     # action matrix + disabled reasons
│   │   │   ├── CanvasLegend.tsx          # node/status/connection/condition legend
│   │   │   ├── GraphMiniMap.tsx          # nodes + connection families + viewport
│   │   │   ├── ConnectionTooltip.tsx     # hover/focus connection and port details
│   │   │   ├── PropertiesPanel.tsx       # primary node/edge dispatcher
│   │   │   └── EdgePropertiesPanel.tsx   # endpoints, condition, label, delete, notice
│   │   ├── edges/
│   │   │   └── ConditionalEdge.tsx       # family/marker/line, condition badge, halos
│   │   ├── layout/
│   │   │   ├── Header.tsx                # always-visible theme control
│   │   │   └── ThemeToggle.tsx
│   │   └── ui/
│   │       ├── ContextMenu.tsx           # portal, keyboard, clamping
│   │       └── NoticeLabel.tsx           # "Applies to next run"
│   ├── stores/
│   │   ├── graphStore.ts                 # apply changes, bulk selection/edit actions
│   │   ├── themeStore.ts                 # mode/effective theme/media listener
│   │   ├── clipboardStore.ts             # in-app fragment
│   │   ├── uiStore.ts                    # sidebar tab/context menu state
│   │   └── connectionTooltipStore.ts     # hovered/focused connection or port
│   ├── utils/
│   │   ├── clipboard.ts                  # fragment build/remap/paste helpers
│   │   ├── connection-style.ts           # port type -> family/marker/line
│   │   ├── edge-metadata.ts              # port lookup, dataType/form, PortDescriptor
│   │   ├── parallel-edges.ts             # stable groups/offsets/buckets
│   │   └── theme.ts                      # apply/persist/resolve helpers
│   └── styles/
│       └── globals.css                    # token values, canvas/connection tokens
└── tests/
    ├── clipboard.test.ts
    ├── connectionStyle.test.ts
    ├── parallelEdges.test.ts
    ├── theme.test.tsx
    ├── contextMenu.test.tsx
    ├── edgeEditing.test.tsx
    ├── connectionLegend.test.tsx
    ├── graphStore.selection.test.ts
    └── contrast.test.ts
```

### Continuation additions (typed ports, error routing, fan-out, verification)

```text
packages/shared/src/
├── types/nodes.ts                     # new node ports, ErrorPayload, dynamic port set type
├── types/graph.ts                     # optional fanoutGroup on GraphNode
├── constants/node-types.ts            # text-input, text-append, array-fanout; disabled converters
└── constants/node-display-names.ts    # labels/icons/categories for new nodes

packages/graph-executor/src/
├── engine/GraphExecutor.ts            # fan-out expansion of tagged subgraphs
├── engine/FanoutExpander.ts           # NEW: per-element subgraph instantiation
├── simulation/NodeSimulators.ts       # per-condition outputs, appendix + verification scoring
└── validation/TypeChecker.ts          # dynamic ports + condition-port checks

packages/frontend/src/
├── components/nodes/BaseNode.tsx       # typed port labels, duplication badge, expanded config
├── components/nodes/ConversionNode.tsx # typed port labels, failure routing
├── components/nodes/TextInputNode.tsx  # NEW: output-only text node
├── components/nodes/AppendNode.tsx     # NEW: two-input text composition
├── components/nodes/FanoutNode.tsx     # NEW: array fan-out node
├── components/nodes/VerificationNode.tsx # redefined: question/option authoring
├── components/dialogs/VerificationEditor.tsx # NEW: questions, options, threshold
├── components/nodes/InlineNodeConfig.tsx # expanded by default, dynamic fields
├── utils/port-labels.ts                # NEW: name + type label formatting
└── stores/graphStore.ts                # fanoutGroup tag, dynamicPorts persistence

packages/frontend/tests/
├── portLabels.test.ts                  # every port shows a type
├── errorRouting.test.ts               # success/failure/always semantics
├── textAppend.test.ts                 # append composition and separator
├── fanout.test.ts                     # per-element expansion, empty array, concurrency
├── verificationQuestions.test.tsx     # option outputs, scoring, reserved ids
└── disabledNodes.test.ts              # disabled types load without data loss
```

### Second continuation additions (fan-out scope, loop edges, SemIf split)

```text
packages/shared/src/
├── types/graph.ts                     # edge loop flag, fan-out group name field
├── types/nodes.ts                     # `semif` node config/ports, distinct from verification gate
├── constants/node-types.ts            # semif registry entry; additive migration version
└── utils/dynamic-ports.ts             # (existing helper) option handles for both decision and gate

packages/graph-executor/src/
├── engine/FanoutExpander.ts           # frozen scope snapshot, all-tagged membership, constants,
│                                      # deep-copy semantics, group result, loop-edge scheduling
├── engine/DependencyResolver.ts       # forward vs loop edges; loop edges excluded from scheduling
├── engine/GraphExecutor.ts            # loop-edge routing/gating, snapshot handoff, group result
├── simulation/NodeSimulators.ts       # SemIf Decision routing/errors vs Verification Gate scoring
└── validation/GraphValidator.ts       # loop edges excluded from cycles; group warnings

packages/frontend/src/
├── components/editor/GraphCanvas.tsx   # loop-edge affordance on cycle-forming connect
├── components/editor/EdgePropertiesPanel.tsx # loop/forward edge toggle and badge
├── components/nodes/BaseNode.tsx       # group tag/auto-tag badge, loop marker, scope hints
├── components/nodes/FanoutNode.tsx     # group name field
├── components/nodes/SemifNode.tsx      # NEW: decision node, no success/failure
├── components/dialogs/SemifEditor.tsx  # NEW: question/options/confidence, no correct/threshold
├── components/dialogs/VerificationEditor.tsx # gate-only editor (correct/threshold)
└── stores/graphStore.ts                # auto-tag on connect, group name, loop flag, group result

packages/backend/src/harness/
├── graph/schema.py                    # semif NodeType, edge loop flag, group name/dynamic ports
├── graph/ports.py                     # semif + gate ports, dynamic option handles
├── graph/validation.py                # loop edges excluded from cycle checks
├── graph/executor.py                   # fan-out scope/copies, loop routing, group result
├── nodes/agent_nodes.py               # SemIf Decision and Verification Gate simulators
└── nodes/tool_nodes.py                # snapshot/constants/fan-out support

packages/frontend/tests/
├── fanoutScope.test.ts                # frozen snapshot, constants, no leaks
├── autoTag.test.ts                    # both-direction auto-tag, controller exception, undo
├── loopEdges.test.ts                  # cycle offer, scheduling exclusion, loop breaker bound
├── semifDecision.test.tsx             # routing, low confidence, unavailable, no success/failure
└── verificationGate.test.tsx          # gate compatibility and option routing
```

**Structure Decision**: All changes stay inside the existing `packages/frontend` package. No new workspace package, backend module, shared schema, or protocol contract is needed. Shared types remain the source of truth for nodes, ports, conditions, and edges.

**Structure Decision (continuation)**: Node definitions and the two optional graph fields are declared in `packages/shared`; fan-out expansion and simulation live in `packages/graph-executor`; all authoring and rendering stay in `packages/frontend`. No new package, daemon message, backend module, or checkpoint change is introduced.

## Complexity Tracking

> No feature-introduced constitution violations and no additional projects, packages, services, migrations, or per-item color overrides are introduced.

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| None | — | — |

## Phase 0: Research Tasks

Research is complete in [`research.md`](research.md). The decisions resolve every unknown in the Technical Context.

| Task | Research Topic | Output |
|------|----------------|--------|
| R-001 | Theme persistence, system preference, first paint, Electron window flash | `themeStore`, inline bootstrap, hidden window/`ready-to-show` |
| R-002 | Tailwind token mapping and dark-mode class strategy | `darkMode: 'class'` + `hsl(var(--token))` colors |
| R-003 | Contrast verification and hard-coded color audit | token contrast script + component audit list |
| R-004 | Multi-selection model with React Flow controlled state | `applyNodeChanges`/`applyEdgeChanges`, primary selection |
| R-005 | Context menu architecture, keyboard, position, action matrix | custom portal menu + callback mapping |
| R-006 | Clipboard fragment shape, reference remapping, paste history | in-app `clipboardStore` + pure fragment helpers |
| R-007 | Connection creation/reconnection validation | shared `TypeChecker` + `onReconnect` |
| R-008 | Payload family visual language and condition badge separation | `connection-style.ts` + CSS token mapping |
| R-009 | Parallel connection routing and overlap fallback | stable groups, perpendicular offsets, bucket cycling |
| R-010 | Legend, tooltips, focus, non-color accessibility | canvas legend + focus-aware connection tooltip |
| R-011 | Active run guard and pending next-run edits | status selector + persistent notice |
| R-012 | Re-render/performance strategy | memoized enriched edge list + pure grouping |
| R-013 | Test and verification strategy | unit/component/contrast/Electron checks |
| R-014 | Minimap connection layer | custom `GraphMiniMap` with node + connection polylines |
| R-015 | No per-item color overrides | token/system colors only; no color fields or pickers |
| R-016 | Testing-stack alignment | frontend Vitest + shared/CLI/graph-executor Jest; no second runner |
| R-017 | Fan-out lexical scope and tag membership | `GroupScopeSnapshot` (flattened + `scope` map), constants, all-tagged membership, unique group name |
| R-018 | Explicit loop edges | `edge.loop`, cycle offer, scheduling/validation exclusion, retry counting, loop breakers |
| R-019 | SemIf Decision vs Verification Gate | `semif` routing node (failed-on-unavailable), gate compatibility, error causes, output boundary |
| R-020 | Backend parity | Python schema/ports/executor/node port for desktop Run |

## Phase 1: Design Artifacts

### Data Model

[`data-model.md`](data-model.md) defines ThemePreference, ThemeTokenSet, Selection, ClipboardFragment, Connection, PayloadFamily, Decision, PendingNextRunEdit, ContextMenuState, PortDescriptor, ParallelGroup, and LegendEntry, including validation rules and state transitions. The second continuation adds GroupScopeSnapshot, AutoTagRule, LoopEdge, SemIfDecision, VerificationGate, and GroupResult. Key invariants:

- The graph JSON format changes additively: an optional edge `loop` flag, an optional fan-out group name, and the `semif` node type; existing graphs load unchanged and `dataType` is backfilled on save when absent.
- A clipboard fragment is self-contained; external references are dropped and reported; loop flags are preserved.
- Condition badges and payload families are independent signals.
- Active runs are immutable; pending edits are staged and labelled.
- No per-item color overrides exist; fixed token/registry contrasts are corrected at the palette or label-treatment level.
- Port focus and the properties view share the same `PortDescriptor` data.
- Fan-out copies see a frozen outer snapshot and tagged constants; membership is the tag, not reachability.
- Loop edges are routable but excluded from static scheduling and success/always cycle rejection.
- SemIf Decision routes without correctness scoring; Verification Gate keeps scoring.

### Contracts

- [`contracts/editor-ui-contract.md`](contracts/editor-ui-contract.md): theme/first-paint, no per-item color overrides, selection, context-menu action matrix and shortcut labels, clipboard, connection presentation, normal versus active-run editing, port-focus tooltips, legend, minimap, fan-out scope/auto-tagging, loop edges, SemIf Decision versus Verification Gate, group result, and accessibility behavior.
- [`contracts/clipboard-fragment.schema.json`](contracts/clipboard-fragment.schema.json): Draft-07 schema for the in-application clipboard fragment, including the edge `loop` flag.

### Quickstart

[`quickstart.md`](quickstart.md) contains runnable/manual validation scenarios, including theme first paint, contrast checks, copy/paste fidelity, context-menu keyboard access, reconnection, connection visual language, active-run pending edits, fan-out scope/constants, auto-tagging, loop edges, SemIf Decision versus Gate, and the Electron smoke test.

## Implementation Strategy

### Phase A — Theme Foundation

1. Map `globals.css` HSL variables into `tailwind.config.js` (`darkMode: 'class'`, semantic colors, radius), and verify the built CSS contains `bg-background`, `text-foreground`, `border-border`, `bg-card`, and `bg-popover`.
2. Add `utils/theme.ts`, `themeStore.ts`, `ThemeToggle`, and the inline bootstrap in `index.html`; apply `class`, `data-theme`, and `color-scheme`.
3. Update `electron/main.cjs` to create the window hidden with a nativeTheme-aware background and show it on `ready-to-show`.
4. Add the contrast token matrix and `scripts/check-contrast.mjs`; add `check:contrast` to `package.json`; enforce the no-per-item-override policy by fixing palette/token contrast rather than accepting local color exceptions.
5. Replace hard-coded light-only colors in toasts, banners, tooltips, dialogs, node status styles, canvas background, and minimap with tokens or `dark:` equivalents.

### Phase B — Selection and Context Menu

1. Switch `onNodesChange`/`onEdgesChange` to `applyNodeChanges`/`applyEdgeChanges`; synchronize primary selection and selection flags.
2. Add `deleteSelection`, `selectAll`, `clearSelection`, and bulk-safe history behavior to the graph store.
3. Implement the generic `ContextMenu` portal with roles, roving focus, keyboard shortcuts, outside dismissal, focus return, and viewport clamping.
4. Wire `onPaneContextMenu`, `onNodeContextMenu`, `onEdgeContextMenu`, and `onSelectionContextMenu` in `GraphCanvas`; open at the pointer and preserve or replace selection correctly.
5. Implement the action matrix and disabled reasons, including the active-run guard; show applicable keyboard shortcuts, open the properties tab for "Edit connection", and clear selection after a bulk delete.
6. Add `Shift+F10`/Context Menu key support for the primary item and canvas-center fallback; close the menu on selection change as well as outside click/Escape/action.

### Phase C — Clipboard

1. Implement `utils/clipboard.ts` for fragment building, Stripping transient fields, ID remapping, reference remapping/drop counts, and paste offset.
2. Implement `clipboardStore` and `copySelection`/`pasteFragment`/`duplicateSelection` in the graph store; push one history entry per paste/duplicate.
3. Wire context-menu and keyboard shortcuts; paste at `screenToFlowPosition` from the canvas menu and at a deterministic offset from the keyboard.
4. Validate node types and handle compatibility on paste; skip invalid items with a report.
5. Add copy/paste/duplicate counters and cross-graph session behavior.

### Phase D — Connection Editing

1. Add `reconnectEdge` and validated `onConnect` to the graph store using shared `TypeChecker`; derive/backfill `dataType`.
2. Enable `onReconnect`/`edgesReconnectable` on the canvas; reject invalid drops without mutating state.
3. Build `EdgePropertiesPanel` with endpoint labels + port names, payload family/form, condition select, label input, delete action, and the next-run notice label.
4. Add store actions for normal-mode condition/label edits (`updateEdgeData`): update the selected edge immediately, re-render the canvas, push one history entry, and persist through the existing save path. The active-run path remains `PendingNextRunEdit`.
5. Lift the sidebar tab into `uiStore` so "Edit connection" opens the properties view.
6. Add delete via key/menu/panel, clear the selection after deletion, undo/redo coverage, self-loop rendering, and parallel-edge selection.
7. Disable structural actions during running/paused runs; allow condition/label edits with the pending notice.

### Phase E — Connection Presentation, Legend, Tooltips

1. Implement `utils/connection-style.ts` for `string/number/object/array/unknown` families, CSS token names, markers, and line treatments.
2. Replace `ConditionalEdge` with family-colored, marker-ended paths (smooth-step with perpendicular offset), condition badge, selected halo, focus/aria support, and execution-emphasis overlay.
3. Implement `utils/parallel-edges.ts` for stable grouping, capped offsets, buckets, and click cycling.
4. Pass an enriched edge list from `GraphCanvas`; do not subscribe each edge to the whole store.
5. Build `CanvasLegend` with node types, statuses, connection families, and condition badges; make it keyboard operable in both themes.
6. Build `ConnectionTooltip` for hover and keyboard focus on both connections and ports; add endpoint/port accessible names and port descriptors. Port focus must open the same tooltip content as connection focus, not rely on native `title`.
7. Replace the built-in node-only minimap with `GraphMiniMap`, a small SVG that renders node rectangles, connection polylines in their family colors, a viewport indicator, and click-to-center behavior; reuse `getNodesBounds`/`getViewportForBounds` and verify alignment at 50–200% zoom.

### Phase F — Verification and Hardening

1. Add unit tests for family mapping, parallel grouping/offset stability, clipboard remapping, and bulk selection deletion with one-step undo.
2. Add component tests for the context menu (keyboard/disabled states/selection-change close), theme toggle and first-paint application, edge properties and normal-mode condition/label updates, reconnection errors, legend, port-focus tooltip, and the next-run notice.
3. Add `check:contrast` and adjust tokens until all pairs pass; include forced-colors and no-per-item-override checks.
4. Run `typecheck`, `test`, `lint`, `build`, and the Electron smoke test.
5. Walk every scenario in `quickstart.md`, including 50-item bulk delete/undo, color-blindness simulation, forced-colors, port focus, and zoom 50–200%; use one shared non-color matrix for FR-037/FR-042 and treat SC-007/SC-008 as post-implementation usability evaluations.
6. Confirm no backend/shared/schema diff beyond the additive second-continuation changes (semif node, loop flag, group name, snapshot result) and no regression in core-flow or extended-flow execution; complete the backend parity phase before claiming desktop Run support.

### Phase G — Typed Ports and Failure Routing

1. Add `utils/port-labels.ts` that renders every port label as name plus data type, with an accessible fallback when the label is truncated at low zoom.
2. Update `BaseNode` and `ConversionNode` to use those labels for both input and output rows, keeping each handle centered on its own label row.
3. Declare `canFail` on every node type in `NODE_REGISTRY` and derive condition ports from it: each data output `X` gains `X_success`/`X_failure`/`X_always`, except nodes whose result is an aggregate or routing outcome (`array-fanout`, Verification), which declare an explicit `success`/`failure`/`always` trio. The non-failing types are `text-input`, `text-append`, and `object-to-array`.
4. Add the shared `ErrorPayload` type and emit it on the failure output, never alongside a success payload. Derived `_always` variants mirror their matching success/failure payload; an explicitly declared `always` emits the node's documented outcome record.
5. Route forced failures (for example malformed JSON) to the failure output instead of throwing.

### Phase H — Node Registry Hygiene and Text Composition

1. Disable `string-to-number`, `number-to-string`, and `array-to-object` in the registry, ports, simulator map, and palette while retaining implementations behind a flag.
2. Drop nodes of a disabled type and their connections when a graph is loaded or a fragment is pasted: one undoable action, a report naming each node, and no rewrite of the file on disk until save.
3. Remove decorative configuration fields from node definitions and inline config.
4. Add `text-input` (no inputs, one string output) and `text-append` (two string inputs `first`/`second`, one string output `first + separator + second`) with components and simulators.
5. Add an append position (`none`/`start`/`end`) to the Context Manager and implement it in its simulator.

### Phase I — Array Fan-out and Duplication Tags

1. Add the `array-fanout` node with `items` input, `item`/`index`/`success`/`failure`/`always` outputs, and config for `itemType`, `maxConcurrency`, and `stopOnFirstError`; the group's entry is the target of the single `item` edge.
2. Declare an optional `fanoutGroup` on `GraphNode` in `packages/shared` and persist it and instance dynamic ports through `saveGraph`/`loadGraph` and the clipboard fragment.
3. Implement `FanoutExpander` in `graph-executor`: resolve the tagged set (membership is the tag, constants allowed), require exactly one `item` edge into a tagged node with an exact type match against `itemType`, instantiate one copy per element, bind `item` and `index`, and honor maximum concurrency.
4. Report per-element outcomes, handle empty arrays, and reject with a reason: a missing or multiple `item` edge, an untagged edge target, and a target input incompatible with `itemType`. A tagged node unreachable from the `item` target is a warning; connecting to a different group is rejected and connecting to an untagged node auto-tags it (Phase L).
5. Render a duplication badge naming the group on tagged nodes, and expose the group tag and group name (Phase K) in inline config.

### Phase J — Multiple-Choice Verification

> The single Verification node described here becomes the **Verification Gate**. The routing-only **SemIf Decision** is added in Phase M; existing behavior in this phase is preserved for graphs with a correct option.

1. Replace the Verification config schema with a single question (prompt, 2–16 ordered options, optional correct option) plus a success threshold expressed as a required ratio of correct answers and a confidence output.
2. Derive instance-level dynamic output ports from the configured options and merge them with the registry ports for rendering and validation; reserve `success`, `failure`, `always`, and `confidence`.
3. Persist the dynamic port set on the node and reject option ids that collide with reserved handles.
4. Build the single-question authoring UI (edit prompt, add/remove options with system-generated immutable ids, edit option labels, mark the correct option, set the threshold) with confirmation and a report when an option with connections is removed.
5. Implement deterministic Phase 1 scoring: select exactly one option, route the incoming payload to that option's handle, emit the confidence, set success/failure from the correct-option ratio against the threshold, and emit `error` with `missing-correct-option` or `low-confidence` as appropriate without forcing `failure`; log that the answer is simulated.
6. Pass a received error payload through the Verification outputs annotated with the selected answer and confidence.
7. Expand inline configuration by default and keep the collapse control per node.
8. Leave a documented seam for the Phase 2 local SemIf/Jev-style decision model; do not call any model in this phase.

### Phase K — Fan-out Lexical Scope and Constants

1. Capture a `GroupScopeSnapshot` at fan-out expansion: deep-copied outer variables, pre-expansion outputs, and graph global config; expose flattened variables (last write wins) plus a read-only `scope.<nodeId>.<portId>` map that wins on collisions. Each copy gets an isolated snapshot and local writes.
2. Membership is the group tag, not reachability; allow tagged source/constant nodes (`text-input`) and warn (do not reject) disconnected tagged nodes.
3. Add a group name field to the `array-fanout` controller; derive or generate a stable name when empty; enforce unique names per graph; keep the controller out of the membership set.
4. Define the group result as per-element terminal outputs (single terminal unwrapped, multiple keyed by terminal node id, none empty with a warning) plus the aggregate `success`/`failure`/`always`; shared downstream work consumes the aggregate.
5. Update duplication badges and the inline config to show the group name and scope/constant status, including captured flattened keys and namespaced scope entries.

### Phase L — Auto-Tagging and Loop Edges

1. Auto-tag on connect when exactly one endpoint is tagged, in either direction, except for the `array-fanout` controller; edge plus tag is one undoable action with a report.
2. Reject group-mismatched connections; keep tags when an edge is deleted and add an explicit, undoable remove-from-group action.
3. Add an `edge.loop` (forward/loop) flag to the shared type, graph schema, clipboard fragment, and persistence.
4. When a connection would create a success/always cycle, offer to create it as a loop edge; mark loop edges visually and allow toggling back to forward with re-validation.
5. Exclude loop edges from static scheduling and success/always cycle checks while keeping them routable; each traversal re-runs the target as a new execution step, counts as one retry of that target, and loop breakers/budgets stop the loop at the cap.

### Phase M — SemIf Decision and Verification Gate Split

1. Add the `semif` node type: one question, 2–16 options, no correct option/threshold, per-option handles, `confidence`, `error`, `always`; no correctness-based success/failure. Declare it `canFail: false` in the condition-trio sense and handle its explicit `error` output separately.
2. Implement deterministic Phase 1 SemIf routing: exactly one selected option emits; low confidence emits `error` (`low-confidence`) but still routes; unavailable/timeout/invalid answer marks the node failed and emits `error` (`semif-unavailable`/`invalid-answer`) with no route, so the element appears in the fan-out failure aggregate.
3. Keep `verification` as the Gate: correct option, threshold, ratio-based success/failure, confidence/error/always, and option handles; preserve existing graph behavior.
4. Add distinct palette entries, labels, node bodies, and editors. The Decision editor has no correct radio or threshold; the Gate editor keeps both.
5. Route decision/option outputs to tagged targets or the group result; auto-tag the target on connect; document the shared-target/fan-in path.
6. Add a forward-only no-op migration for the additive `semif` node and optional fields; no user migration for existing gates.

### Phase N — Backend Parity and Verification

1. Mirror the schema, ports, loop flag, group name, and SemIf/Gate split in the Python backend.
2. Implement the frozen snapshot, all-tagged membership, constants, auto-tag persistence, loop-edge scheduling/routing, group result, and SemIf Decision deterministic routing in the Python executor.
3. Add backend tests for save/load with `semif`, loop edges, snapshot isolation, and gate compatibility.
4. Run frontend/graph-executor/backend gates and the quickstart scenarios; confirm desktop Run exercises the new semantics.

## Risks and Mitigations

| Risk | Mitigation |
|------|------------|
| Tailwind token classes remain absent because the config is incomplete | Add the mapping in Phase A and assert generated CSS/utility behavior in build/tests |
| Wrong-theme flash from the Electron window | Hidden window + nativeTheme background + inline bootstrap + `ready-to-show` |
| React Flow selection and the store disagree | One controlled change pipeline, primary selection derived from flags, selection tests |
| Clipboard produces invalid graphs | Pure fragment functions, node-type/handle validation, single undo per paste, explicit reports |
| Parallel offsets unstable or dense graphs unusable | Stable ID ordering, pure offset function, capped buckets, click cycling tests |
| Edge edits diverge from shared validation | Reuse `TypeChecker`; never duplicate compatibility logic |
| Active run is mutated by editor changes | Read-only run snapshot semantics, status guard, pending notice, next-run tests |
| Built-in minimap has no connection layer | Replace it with `GraphMiniMap` rendering nodes and connection families; verify alignment at 50–200% zoom |
| Existing hard-coded colors break dark mode | Token audit and contrast script in Phase A, before feature styling |
| No per-item color overrides means the palette alone must carry contrast | Contrast script, forced-colors baseline, and palette-level corrections; no override UI/state |
| Mixed frontend/backend test runners | Frontend uses Vitest; shared/CLI/graph-executor use Jest; this feature uses only the frontend runner and adds no second runner |
| Dynamic per-option handles destabilize React Flow measurement | Derive handles from a memoized dynamic port set keyed by option ids; keep reserved ids separate; re-measure only when the option list changes |
| Verification option churn deletes user connections silently | Require confirmation, report removed edges, and keep an undo entry for the removal |
| Fan-out multiplies runtime and checkpoints without bound | Cap maximum concurrency and element count, queue the surplus, and report per-element outcomes |
| Tagged nodes connect outside their group | Auto-tag the untagged endpoint in one undoable action (except the controller); reject only different-group connections, and expose the group result for shared targets |
| A tagged group's `item` edge is missing, duplicated, untagged, or type-incompatible | Require exactly one `item` edge into a tagged node; reject the group with a reason otherwise, and validate the target input against `itemType` at connect time |
| Disabled node types disappear from saved graphs | Drop them and their connections from the canvas as one reported, undoable action and leave the file on disk untouched until save |
| Port labels with types overflow narrow nodes | Truncate the visible label but keep name and type in the tooltip, focus state, and accessible name; verify at 50–200% zoom |
| Phase 1 verification determinism is mistaken for real verification | Label the simulator output as simulated, keep the SemIf/Jev model behind the same contract, and log the deterministic policy |
| SemIf/Jev option limits are exceeded | Constrain Verification to 2–16 options per question, matching the single-token letter limit of SemIf-style choice queries |
| Frozen outer-scope snapshots are large or stale | Deep-copy with a documented size limit, expose captured keys in the fan-out scope panel, and freeze at expansion so copies cannot leak writes |
| Auto-tagging surprises the user by expanding a group | Auto-tag in one undoable action, show a toast and badge, never tag the fan-out controller, reject group mismatches, and keep an explicit remove-from-group action |
| A decision back-route is mistakenly treated as a scheduling cycle | Add an explicit loop edge kind; offer it at connect time; exclude loop edges from cycle/scheduling checks and bound them with loop breakers |
| SemIf Decision is confused with a pass/fail gate | Split node types and editors; the Decision has no correct option or threshold, and the Gate keeps scoring; existing gates stay compatible |
| A shared outside node is duplicated per element | Route through the group result/aggregate or auto-tag the target; document the fan-in choice and test it |
| Backend and TypeScript semantics diverge for the desktop Run path | Treat backend parity as an explicit Phase N task, with save/load, snapshot, loop-edge, and SemIf tests before calling the feature complete |
| Flattened snapshot keys collide | Preserve flattened variables for compatibility but expose the namespaced `scope.<nodeId>.<portId>` map and let it win; test colliding keys |
| Group result shape is ambiguous for multiple or zero terminals | Unwrap one terminal, key multiple terminals by node id, and return an empty result with a warning for none; test all three |
| Duplicate fan-out group names merge member sets | Require unique group names per graph and reject duplicates at save/connect with a clear reason |

## Phase 2 Preview (for `/speckit.tasks`)

The task breakdown follows the phases above and stays inside `packages/frontend` for presentation, with additive shared types, graph-executor semantics, and a backend parity phase:

| Area | Key Tasks |
|------|-----------|
| Theme | token mapping, bootstrap, store, toggle, Electron first paint, contrast script, hard-coded color audit, no-override policy |
| Selection/context menu | controlled selection, store bulk actions, menu component, canvas callbacks, keyboard, shortcut labels, selection-change close, active-run matrix |
| Clipboard | fragment builder/remapper, clipboard store, copy/paste/duplicate, cross-graph validation, reports |
| Connection editing | validated connect/reconnect, edge properties, normal-mode updateEdgeData, pending next-run edits, delete/undo, self-loop, parallel selection, sidebar tab |
| Presentation | family mapping, marker/line rendering, condition badges, parallel offsets/cycling, legend, connection/port tooltip, minimap overlay |
| Verification | unit/component tests, 50-item delete/undo, contrast and forced-colors gates, port focus, regression, Electron smoke, quickstart walk |
| Typed ports | name + type on every port label, truncation fallback |
| Failure routing | success/failure/always ports, structured ErrorPayload, forced-failure routing |
| Registry hygiene | disable three converters, unsupported-node load path, remove decorative fields, `text-input`, `text-append`, context append position |
| Fan-out | `array-fanout` node, `fanoutGroup` tag, `FanoutExpander`, concurrency cap, per-element reporting, duplication badge |
| Verification MCQ | question/option schema, dynamic option handles, reserved-id guard, deterministic scoring, pass-through of error input, authoring UI |
| Scope/auto-tag | frozen `GroupScopeSnapshot`, all-tagged membership, constants, group name, both-direction auto-tagging, group result |
| Loop edges | edge kind, cycle-time offer, scheduling/validation exclusion, visual badge, persistence, loop-breaker bounds |
| SemIf split | `semif` decision node and editor, Verification Gate compatibility, low-confidence/unavailable errors, output boundary |
| Backend parity | schema/ports/executor/nodes for scope, auto-tag persistence, loop edges, group result, and SemIf routing |

**Estimated task count**: 65–80 tasks for the original scope, roughly 30 for the first continuation, and 29 for the fan-out scope, loop-edge, and SemIf split continuation (T149–T177, including backend parity and tests).
