# Tasks: Dark Mode, Canvas Context Actions, and Connection Semantics

**Input**: Design documents from `/specs/002-dark-mode-canvas-ux/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: The feature specification does not request TDD, so test-first tasks are not generated. Verification tasks are consolidated in the final Polish phase to match `plan.md` and `quickstart.md`. Use the repository's existing frontend Vitest + Testing Library suite; shared/CLI/graph-executor use Jest, and this feature adds no second runner.

**Organization**: Tasks are grouped by user story so each P1 story can be implemented and validated as an independent increment. Shared files (`GraphCanvas.tsx`, `graphStore.ts`, `graph-executor`, `shared`, `backend`) require coordination when stories are worked in parallel.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: `[US1]` dark theme, `[US2]` selection/context menu/clipboard, `[US3]` connection editing, `[US4]` connection visual language, `[US5]` fan-out network, `[US6]` typed ports/failure routing, `[US7]` verification authoring, `[US8]` fan-out scope/constants/auto-tagging, `[US9]` SemIf Decision/Gate and loop edges
- Every task includes an exact repository-relative file path

## Path Conventions

This is an existing Turborepo monorepo. Paths stay under `packages/frontend/` for editor presentation, `packages/shared/` for types/registry/schema, `packages/graph-executor/` for execution/validation, and `packages/backend/` for the Python daemon. Built-in graphs live under `graphs/`, and feature artifacts under `specs/002-dark-mode-canvas-ux/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Add the theme-token and verification scaffolding required before story work.

- [x] T001 Add `"check:contrast": "node scripts/check-contrast.mjs"` to `packages/frontend/package.json` and create `packages/frontend/scripts/check-contrast.mjs` to parse `src/styles/globals.css`, assert required token names, and compute WCAG ratios for declared pairs (4.5:1 text, 3:1 non-text)
- [x] T002 [P] Configure `packages/frontend/tailwind.config.js` with `darkMode: 'class'` and `theme.extend.colors` mappings using `hsl(var(--token) / <alpha-value>)` for background, foreground, card, popover, primary, secondary, muted, accent, destructive, border, input, and ring
- [x] T003 [P] Extend `packages/frontend/src/styles/globals.css` for both `:root` and `.dark` with `--connection-text`, `--connection-numeric`, `--connection-structured`, `--connection-collection`, `--connection-unknown`, `--condition-badge-*`, `--status-*`, and `--canvas-*` tokens; set `color-scheme` to match the active theme and add a `@media (forced-colors: active)` baseline that honors system colors

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared helpers and state used by multiple user stories.

**⚠️ CRITICAL**: Complete this phase before starting any user story.

- [x] T004 [P] Create `packages/frontend/src/utils/edge-metadata.ts` with `getPortDefinition(nodeType, handleId, direction)`, `buildPortDescriptor(nodeId, handleId, direction)`, `deriveEdgeDataType(nodes, sourceNodeId, sourceHandle)` returning the source port type or `undefined`, and label/port-name lookup helpers used by clipboard, editing, presentation, and port-focus tooltips
- [x] T005 [P] Create `packages/frontend/src/stores/uiStore.ts` with `sidebarTab: 'palette' | 'properties' | 'log'`, `setSidebarTab`, and the context-menu state shape (`isOpen`, `target: 'canvas' | 'node' | 'edge' | 'selection'`, `targetIds`, `position`, `returnFocusTo`)

**Checkpoint**: Token mappings and shared helpers exist; user story phases can begin.

---

## Phase 3: User Story 1 - Work Comfortably in a Readable Dark Theme (Priority: P1) 🎯 MVP

**Goal**: Light, Dark, and Follow System work across the whole app with correct first paint, persisted preference, and WCAG AA contrast.

**Independent Test**: Switch themes, restart, visit every screen/dialog/menu, and run `check:contrast`; the saved theme must be restored without a wrong-theme flash and all pairs must pass.

### Implementation for User Story 1

- [x] T006 [US1] Create `packages/frontend/src/utils/theme.ts` implementing `ThemeMode = 'system' | 'light' | 'dark'` (default `system`), `resolveTheme(mode, systemDark)`, `applyTheme(theme)`, `readStoredMode()`, and `persistMode(mode)` using the `harness-theme` key; apply the `dark` class, `data-theme`, and `style.colorScheme`
- [x] T007 [US1] Create `packages/frontend/src/stores/themeStore.ts` with `mode`, `effectiveTheme`, `setMode`, initialization from localStorage, and a `matchMedia('(prefers-color-scheme: dark)')` listener that updates only while mode is `system`; mount initialization from `packages/frontend/src/App.tsx` so the store and listener live for the app lifetime
- [x] T008 [US1] Add the inline first-paint bootstrap to `packages/frontend/index.html` before the module script: read `harness-theme`, resolve system dark, set the `dark` class/`data-theme`/`color-scheme`, and wrap storage access in `try/catch`
- [x] T009 [US1] Create `packages/frontend/src/components/layout/ThemeToggle.tsx` with three keyboard-operable choices (Light, Dark, Follow System) using `aria-pressed`, accessible labels, and Lucide Sun/Moon/Monitor icons; wire it into `packages/frontend/src/components/layout/Header.tsx`
- [x] T010 [US1] Update `packages/frontend/electron/main.cjs` to import `nativeTheme`, create the window with `show: false`, choose the native background from `nativeTheme.shouldUseDarkColors`, and show the window on `ready-to-show`
- [x] T011 [P] [US1] Replace hard-coded light-only colors in `packages/frontend/src/components/ui/ToastContainer.tsx`, `packages/frontend/src/components/ui/Tooltip.tsx`, `packages/frontend/src/components/ui/Modal.tsx`, and `packages/frontend/src/components/dialogs/ApprovalDialog.tsx` with semantic tokens or theme-aware variants
- [x] T012 [P] [US1] Replace hard-coded light-only colors in `packages/frontend/src/pages/CheckpointsPage.tsx`, `packages/frontend/src/components/dialogs/GraphSettings.tsx`, `packages/frontend/src/components/dialogs/ProjectPicker.tsx`, `packages/frontend/src/components/dialogs/NodeConfigPanel.tsx`, and `packages/frontend/src/components/editor/ExecutionLog.tsx`
- [x] T013 [US1] Replace status and canvas hard-coded colors in `packages/frontend/src/components/nodes/BaseNode.tsx` and `packages/frontend/src/components/editor/GraphCanvas.tsx` with `--status-*` and `--canvas-*` tokens, including the `Background` color, minimap mask, and selection/focus states

**Checkpoint**: US1 is independently testable by switching themes, restarting, auditing screens, and running the contrast script.

---

## Phase 4: User Story 2 - Select, Copy, Paste, Duplicate, and Delete from a Right-Click Menu (Priority: P1)

**Goal**: Multi-select nodes and connections, then copy, paste, duplicate, or delete from a keyboard-accessible context menu with one-step undo.

**Independent Test**: Build a connected graph, multi-select a subset, copy/paste it, verify node/connection counts and configuration, delete the selection, undo once, and repeat across a second graph.

### Implementation for User Story 2

- [x] T014 [US2] Update `packages/frontend/src/stores/graphStore.ts` to use `applyNodeChanges` and `applyEdgeChanges` from `@xyflow/react`, preserve position/remove/add behavior, synchronize `selectedNodeId`/`selectedEdgeId` with React Flow selection flags, and normalize dangling primary IDs after load/undo/redo
- [x] T015 [US2] Add bulk selection actions to `packages/frontend/src/stores/graphStore.ts`: `deleteSelection()` removing selected nodes, selected edges, and incident edges as one undoable action and clearing the selection; `selectAll()` selecting all nodes and connections; `clearSelection()`; each pushes exactly one history entry
- [x] T016 [P] [US2] Create `packages/frontend/src/utils/clipboard.ts` implementing fragment `version: 1`, node/edge capture, stripping of `selected`/`dragging`/`measured`/dimension fields, ID remapping, internal `dependsOn`/`subgraphId` remapping, external-reference dropping with counts, and paste offset
- [x] T017 [US2] Create `packages/frontend/src/stores/clipboardStore.ts` holding the current `ClipboardFragment` or `null`, `copyFragment`, `clearFragment`, and repeated-paste offset tracking; use the shape in `contracts/clipboard-fragment.schema.json`
- [x] T018 [US2] Add `copySelection()` and `pasteFragment()` to `packages/frontend/src/stores/graphStore.ts`; copy only connections whose two endpoints are selected, paste with new IDs and one history entry, and select pasted items
- [x] T019 [P] [US2] Create `packages/frontend/src/components/ui/ContextMenu.tsx` as a portal menu with `role="menu"`/`role="menuitem"`, roving focus, Arrow/Home/End navigation, Enter/Space activation, Escape/outside-pointer/selection-change dismissal, viewport-edge clamping, `aria-disabled` reasons, and focus return
- [x] T020 [US2] Create `packages/frontend/src/components/editor/CanvasContextMenu.tsx` implementing the action matrix from `contracts/editor-ui-contract.md`: canvas Paste/Select all; node Copy/Duplicate/Delete; connection Edit connection/Delete connection; multi-selection Copy/Duplicate/Delete; display applicable keyboard shortcut labels
- [x] T021 [US2] Wire `packages/frontend/src/components/editor/GraphCanvas.tsx` to `onPaneContextMenu`, `onNodeContextMenu`, `onEdgeContextMenu`, and `onSelectionContextMenu`; right-click an unselected item replaces selection, right-click a selected item preserves the group, and open the menu at the pointer
- [x] T022 [US2] Add keyboard handling in `packages/frontend/src/components/editor/GraphCanvas.tsx` for Shift+drag marquee, Command/Ctrl+click multi-select, Command/Ctrl+A select all, Command/Ctrl+C/V/D, Delete/Backspace, Escape, and Shift+F10/Context Menu key; skip shortcuts while typing in inputs/editables
- [x] T023 [US2] Add paste placement in `packages/frontend/src/components/editor/GraphCanvas.tsx` using `useReactFlow().screenToFlowPosition()` for canvas-menu paste and a deterministic diagonal offset for keyboard paste; select the pasted fragment and keep it in view
- [x] T024 [US2] Add copy/paste notices and validation reports to `packages/frontend/src/stores/graphStore.ts` using `useToastStore`: copied node/connection counts, dropped edges, dropped external references, skipped unknown node types, and skipped incompatible connections
- [x] T025 [US2] Implement cross-graph session paste in `packages/frontend/src/stores/graphStore.ts` and `packages/frontend/src/stores/clipboardStore.ts`: validate node types against `NODE_REGISTRY`, validate handles with `TypeChecker`, preserve valid items, and report every skipped item
- [x] T026 [US2] Add the active-run guard to `packages/frontend/src/components/editor/CanvasContextMenu.tsx` and `packages/frontend/src/components/editor/GraphCanvas.tsx`: allow Copy and inspection; disable Paste, Duplicate, Delete, and structural edits when `executionStore.status` is `running` or `paused`, with an accessible reason
- [x] T027 [US2] Add selection feedback to `packages/frontend/src/components/editor/GraphCanvas.tsx` and `packages/frontend/src/components/layout/StatusBar.tsx`: visible node/edge selection rings or halos, a selection count, and disabled states when the clipboard or selection is empty
- [x] T028 [US2] Add duplicate handling to `packages/frontend/src/stores/graphStore.ts`: `duplicateSelection()` must perform copy-and-paste fidelity, select the copies, offset them, and create one undo entry

**Checkpoint**: US2 is independently testable by multi-selecting, copying across graphs, pasting repeatedly, deleting, undoing, and using the menu by keyboard.

---

## Phase 5: User Story 3 - Edit or Delete Connections Between Nodes (Priority: P1)

**Goal**: Select a connection, edit its condition/label, reconnect endpoints with validation, delete it, and handle parallel/self-loop connections.

**Independent Test**: Click each connection, change condition/label, reconnect to compatible and incompatible ports, delete and undo, save/reload, and select each member of a parallel pair.

### Implementation for User Story 3

- [x] T029 [US3] Update `onConnect` in `packages/frontend/src/stores/graphStore.ts` to validate source/target handles with `TypeChecker`, derive `dataType` from `deriveEdgeDataType` in `packages/frontend/src/utils/edge-metadata.ts`, reject incompatible connections with a toast, and only then add the edge
- [x] T030 [US3] Add `reconnectEdge(edgeId, connection)` to `packages/frontend/src/stores/graphStore.ts`; validate the prospective edge with `TypeChecker`, re-derive `dataType`, preserve the original on failure, update on success, and push history once
- [x] T031 [US3] Add `updateEdgeData(edgeId, patch)` to `packages/frontend/src/stores/graphStore.ts` for normal-mode condition (`success`/`failure`/`retry`/`always`) and optional label edits: update the edge immediately, push one history entry, and persist through `saveGraph`; active-run edits stage `PendingNextRunEdit` instead
- [x] T032 [US3] Enable `edgesReconnectable` and `onReconnect` in `packages/frontend/src/components/editor/GraphCanvas.tsx`; call `reconnectEdge` and surface a clear error without mutating state when validation fails or when a run is active
- [x] T033 [US3] Create `packages/frontend/src/components/editor/EdgePropertiesPanel.tsx` showing source node label + output port name, target node label + input port name, payload family/form, condition select (`success`/`failure`/`retry`/`always`), optional label input, delete action, and the next-run notice slot; wire condition and label changes to `updateEdgeData` for normal mode
- [x] T034 [US3] Update `packages/frontend/src/components/editor/PropertiesPanel.tsx` to dispatch to `EdgePropertiesPanel` when `selectedEdgeId` is primary; use `uiStore.sidebarTab` so "Edit connection" opens the properties tab
- [x] T035 [US3] Add connection deletion through `packages/frontend/src/components/editor/GraphCanvas.tsx` (Delete/Backspace), `packages/frontend/src/components/editor/CanvasContextMenu.tsx`, and `packages/frontend/src/components/editor/EdgePropertiesPanel.tsx`; each path must delete only the target edge, be disabled while a run is active, and be undoable
- [x] T036 [US3] Implement stable parallel routing in `packages/frontend/src/utils/parallel-edges.ts`: group by `source|target|sourceHandle|targetHandle`, sort by edge ID, assign `(index - (count - 1) / 2) * step` offsets, cap the spread, and assign shared buckets
- [x] T037 [US3] Apply parallel offsets to rendered paths in `packages/frontend/src/components/editor/GraphCanvas.tsx` and `packages/frontend/src/components/edges/ConditionalEdge.tsx` using smooth-step path center/offset controls; ensure a single edge has offset 0
- [x] T038 [US3] Add overlapping-connection click cycling in `packages/frontend/src/components/editor/GraphCanvas.tsx`: a direct click selects the intended path; when a bucket holds multiple edges, repeated clicks select the next edge in that bucket with a visible selected halo
- [x] T039 [US3] Add self-connection rendering and selection in `packages/frontend/src/components/edges/ConditionalEdge.tsx` and `packages/frontend/src/utils/parallel-edges.ts`: compatible self-loops render as a visible loop and remain selectable, editable, and deletable
- [x] T040 [US3] Add `PendingNextRunEdit` state to `packages/frontend/src/stores/uiStore.ts` with `edgeId`, `field: 'condition' | 'label'`, `previousValue`, `nextValue`, `runId`, and `noticeVisible`; stage condition/label edits for the next run while a run is active and never change the running snapshot
- [x] T041 [US3] Create `packages/frontend/src/components/ui/NoticeLabel.tsx` and render the persistent "Applies to next run" label in `packages/frontend/src/components/editor/EdgePropertiesPanel.tsx` whenever a run is active; clear it when the run ends or is cancelled
- [x] T042 [US3] Add invalid-existing-edge warnings to `packages/frontend/src/stores/graphStore.ts` on load and in `packages/frontend/src/components/editor/EdgePropertiesPanel.tsx` using `TypeChecker`; warn with repair guidance and never silently hide or remove the edge
- [x] T043 [US3] Ensure every edge edit, reconnection, self-loop change, and deletion is included in undo/redo in `packages/frontend/src/stores/graphStore.ts`, restoring endpoints, handles, condition, label, and `dataType`

**Checkpoint**: US3 is independently testable by editing condition/label, reconnecting valid/invalid ports, deleting/undoing, and selecting parallel and self-loop edges.

---

## Phase 6: User Story 4 - Read Connection Meaning from Shape and Color (Priority: P2)

**Goal**: Show five payload families with distinct theme-aware colors, markers, and line treatments; keep decisions as badges; provide legend, tooltips, and a connection-aware minimap.

**Independent Test**: Create connections from string/number/object/array/unknown ports, verify family colors/markers/lines in both themes, read the legend/tooltips, and repeat with a color-blindness simulation.

### Implementation for User Story 4

- [x] T044 [P] [US4] Complete `packages/frontend/src/utils/connection-style.ts`: map `string → text`, `number → numeric`, `object → structured`, `array → collection`, everything else → `unknown`; export family labels, CSS token names, marker kinds, line treatments, form labels, and condition glyph/label metadata
- [x] T045 [P] [US4] Create `packages/frontend/src/stores/connectionTooltipStore.ts` with `hoveredEdgeId`, `hoveredPort`, `anchor`, `visible`, `showEdgeTooltip`, `showPortTooltip`, and `hideTooltip` for hover and keyboard focus
- [x] T046 [US4] Rewrite `packages/frontend/src/components/edges/ConditionalEdge.tsx` to render family-colored paths, per-family markers, solid/double/dashed/dash-dot lines, a persistent condition badge (glyph + accessible text), a selected halo, focus/`aria-label`, and an execution-emphasis overlay that preserves the base style
- [x] T047 [US4] Add SVG marker definitions for filled circle, filled square, diamond, stacked bars, and hollow ring; use unique marker IDs and CSS-variable fills
- [x] T048 [US4] Build the enriched edge list in `packages/frontend/src/components/editor/GraphCanvas.tsx` containing payload family, form, source/target labels and port names, condition, dataType, parallel offset/bucket, and run state; pass enriched data to edges
- [x] T049 [US4] Create `packages/frontend/src/components/editor/CanvasLegend.tsx` covering node types, node statuses, all five connection families (swatch + marker + line + text), and all four condition badges; make it collapsible, keyboard operable with `aria-expanded`, and remove the node-only `MiniMapLegend` from `GraphCanvas.tsx` while preserving the `NODE_LEGEND` export
- [x] T050 [US4] Create `packages/frontend/src/components/editor/ConnectionTooltip.tsx` showing source node/port, target node/port, payload family, form, condition, and label; wire hover and keyboard focus from `ConditionalEdge.tsx` through `connectionTooltipStore.ts`
- [x] T051 [US4] Add `PortDescriptor`-backed accessible port names, titles, and keyboard-focus tooltip handling to `packages/frontend/src/components/nodes/BaseNode.tsx` handles, including port name, type, and form; keep focus indicators visible in both themes and do not rely on native `title` for focus details
- [x] T052 [US4] Create `packages/frontend/src/components/editor/GraphMiniMap.tsx` rendering node rectangles, connection polylines in family colors, and a viewport indicator; use `getNodesBounds`/`getViewportForBounds` from `@xyflow/react` and implement click-to-center
- [x] T053 [US4] Replace the built-in `MiniMap` in `packages/frontend/src/components/editor/GraphCanvas.tsx` with `GraphMiniMap`; verify node/edge alignment at 50–200% zoom in both themes
- [x] T054 [US4] Update `saveGraph` in `packages/frontend/src/stores/graphStore.ts` to backfill missing `dataType` from the source port and keep legacy connections inferable on load; ensure no schema migration is required
- [x] T055 [US4] Add zoom fallback behavior in `packages/frontend/src/components/edges/ConditionalEdge.tsx`: at 50–200%, keep family/form distinguishable; when space is insufficient, show an accessible label on selection/focus rather than an ambiguous mark
- [x] T056 [US4] Ensure condition badges, family colors, and status colors remain distinguishable without color in `packages/frontend/src/components/editor/CanvasLegend.tsx` and `packages/frontend/src/components/edges/ConditionalEdge.tsx`; use glyph, text, marker shape, and line pattern as independent signals and apply the shared FR-037/FR-042 non-color verification matrix
- [x] T057 [US4] Style the active-run edge animation/glow in `packages/frontend/src/components/edges/ConditionalEdge.tsx` so it overlays but does not replace the family color/marker/line, and verify reduced-motion behavior

**Checkpoint**: US4 is independently testable by creating every payload family, comparing canvas/legend/tooltip/minimap, and repeating under a color-blindness simulation.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Verification, performance, accessibility, and regression checks across all stories.

- [x] T058 [P] Add unit tests for family mapping in `packages/frontend/tests/connectionStyle.test.ts`, parallel grouping/offset stability in `packages/frontend/tests/parallelEdges.test.ts`, clipboard remapping/dropped references in `packages/frontend/tests/clipboard.test.ts`, and bulk deletion of 50 mixed items with one-step undo in `packages/frontend/tests/graphStore.selection.test.ts`
- [x] T059 [P] Add component tests for the context menu in `packages/frontend/tests/contextMenu.test.tsx` (keyboard, disabled states, shortcut labels, selection-change close), theme toggle/first-paint behavior in `packages/frontend/tests/theme.test.tsx`, normal and active-run edge property edits/reconnection in `packages/frontend/tests/edgeEditing.test.tsx`, port-focus tooltips, and legend/next-run notice in `packages/frontend/tests/connectionLegend.test.tsx`
- [x] T060 [P] Add the token contrast test in `packages/frontend/tests/contrast.test.ts` and make `packages/frontend/scripts/check-contrast.mjs` fail on missing tokens or below-threshold pairs in either theme
- [x] T061 Run `pnpm --filter @harness/frontend typecheck`, `test`, `lint`, `build`, and `check:contrast` from the repository root; fix TypeScript, ESLint, Tailwind, and test failures in `packages/frontend/src/` and `packages/frontend/tailwind.config.js`
- [x] T062 Run the Electron smoke test (`xvfb-run -a pnpm --filter @harness/frontend smoke:electron` where needed) and verify the existing `graphs/core-flow.json` and `graphs/planner.json` behavior still works
- [x] T063 Walk every scenario in `specs/002-dark-mode-canvas-ux/quickstart.md` in both themes and at 50–200% zoom; fix any mismatch with the UI contract
- [x] T064 Profile the canvas with 100 nodes and 200 connections; confirm 60 fps, menu open under 150 ms, paste of 20 nodes/25 connections under 2 s, and theme switch under 1 s; memoize hot paths in `packages/frontend/src/components/editor/GraphCanvas.tsx` and `packages/frontend/src/utils/parallel-edges.ts`
- [x] T065 Audit keyboard-only and assistive-technology flows in `packages/frontend/src/components/ui/ContextMenu.tsx`, `packages/frontend/src/components/editor/CanvasLegend.tsx`, `packages/frontend/src/components/editor/ConnectionTooltip.tsx`, and `packages/frontend/src/components/edges/ConditionalEdge.tsx`: menu focus/return, edge and port focus/aria, legend, theme toggle, contrast, forced-colors, reduced motion, and non-color status/condition indicators
- [x] T066 Clean up unused code and confirm no changes to `packages/shared`, `packages/backend`, `packages/graph-executor`, the graph JSON Schema, the daemon protocol, or checkpoint behavior; confirm no per-item color-override state/UI was added and no duplicate test runner was introduced; update affected test imports such as `NODE_LEGEND` in `packages/frontend/tests/components.test.tsx`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; can start immediately.
- **Foundational (Phase 2)**: Depends on Setup; blocks all user stories.
- **User Story 1 (Phase 3)**: Depends on Foundational.
- **User Story 2 (Phase 4)**: Depends on Foundational.
- **User Story 3 (Phase 5)**: Depends on Foundational and shares selection/menu code with US2; sequence after or coordinate with US2.
- **User Story 4 (Phase 6)**: Depends on Foundational; also consumes parallel routing from US3 and theme tokens from US1.
- **Polish (Phase 7)**: Depends on all desired user stories.

### User Story Dependencies

- **US1 (P1)**: Independent after Foundational; supplies theme tokens used by later stories.
- **US2 (P1)**: Independent after Foundational; establishes the selection and context-menu patterns.
- **US3 (P1)**: Can start after Foundational, but its context-menu entry point and multi-selection behavior integrate with US2.
- **US4 (P2)**: Can start after Foundational; needs US3's parallel offsets and US1's color tokens for full acceptance.

### Shared-File Coordination

`packages/frontend/src/components/editor/GraphCanvas.tsx` and `packages/frontend/src/stores/graphStore.ts` are touched by US2, US3, and US4. Do not assign those files to parallel workers without a merge plan. Sequence US2 → US3 → US4 for a single developer; a multi-worker split should give one owner to `GraphCanvas.tsx` and `graphStore.ts`.

### Within Each Story

- Foundational helpers before story implementation.
- Store actions before UI wiring.
- Core rendering before accessibility polish.
- Story checkpoint before moving to the next priority.

### Parallel Opportunities

- Setup T002/T003 use different files and can run together.
- Foundational T004/T005 use different files and can run together.
- US1 T011/T012 touch different component groups and can run together.
- US2 T016 builds clipboard fragment helpers while T019 builds the menu; T017 follows T016 for the typed store.
- US3 T033 builds the edge panel against the T031 `updateEdgeData` contract; T029/T030 can proceed independently.
- US4 T044/T045/T051 touch independent helper/store/node files.
- Polish T058/T059/T060 add separate test files and can run together.

---

## Parallel Example: User Story 1

```bash
# Theme assets (after T006/T007 choose the token/API names):
Task: "T011 [P] [US1] Replace hard-coded colors in toasts, tooltip, modal, approval dialog"
Task: "T012 [P] [US1] Replace hard-coded colors in checkpoints, settings, project picker, config panel, log"
```

## Parallel Example: User Story 2

```bash
# Start clipboard helpers and menu work together:
Task: "T016 [P] [US2] Create clipboard fragment helpers in packages/frontend/src/utils/clipboard.ts"
Task: "T019 [P] [US2] Create the generic context menu in packages/frontend/src/components/ui/ContextMenu.tsx"

# T017 follows T016:
Task: "T017 [US2] Create clipboard store in packages/frontend/src/stores/clipboardStore.ts"
```

## Parallel Example: User Story 4

```bash
# Build independent presentation pieces after T048's enriched edge contract:
Task: "T044 [P] [US4] Complete connection family mapping in packages/frontend/src/utils/connection-style.ts"
Task: "T045 [P] [US4] Create connection tooltip store in packages/frontend/src/stores/connectionTooltipStore.ts"
Task: "T051 [US4] Add PortDescriptor-backed port names and focus tooltip handling in packages/frontend/src/components/nodes/BaseNode.tsx"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1 and Phase 2.
2. Complete US1: correct first paint, theme switching, contrast, and whole-app surface audit.
3. **STOP and VALIDATE**: restart, switch themes, run `check:contrast`, and visit every screen.
4. Ship the dark-mode increment if desired; it is independently valuable.

### Incremental Delivery

1. Setup + Foundational → token and helper foundation ready.
2. US1 → validate and demo dark mode.
3. US2 → validate selection/context menu/copy/paste/delete and demo.
4. US3 → validate connection editing/reconnection/deletion and demo.
5. US4 → validate connection language, legend, tooltips, minimap, and demo.
6. Polish → tests, contrast gate, performance, accessibility, regression.

### Parallel Team Strategy

1. One owner completes Setup + Foundational.
2. After foundation:
   - Developer A: US1 theme files and audits.
   - Developer B: US2 clipboard/menu; coordinate `GraphCanvas.tsx` and `graphStore.ts` with the US3 owner.
   - Developer C: US3 edge panel/validation; coordinate shared files with US2.
3. Merge US2 before US3 changes to the same canvas/store paths.
4. US4 follows US3 for parallel routing and US1 for token values.
5. Polish is shared; split test files by story.

---

## Notes

- Every task is specific enough to execute without additional design context; use the linked contract/data-model sections for field constraints.
- Do not add a new graph schema field, daemon message, backend module, shared package, or per-item color-override state/UI for this feature.
- Preserve existing `NODE_LEGEND` imports or update `packages/frontend/tests/components.test.tsx` when refactoring the legend.
- Keep the active run immutable: condition/label changes are editor state with a visible next-run notice; structural actions are disabled. Normal-mode edits go through `updateEdgeData` and history.
- Use the repository's existing frontend Vitest suite; shared/CLI/graph-executor use Jest, and this feature does not add a second runner.
- SC-007/SC-008 are post-implementation usability evaluations; no implementation task is assigned, and the shared non-color matrix covers the implementation-time check.
- Commit after each task or logical group; stop at each story checkpoint to validate independently.

## Phase 8: Convergence

- [x] T067 [P] Wire canvas context-menu paste to place the fragment at the pointer via `useReactFlow().screenToFlowPosition()` while keeping deterministic diagonal offset for keyboard paste, per FR-024 (partial: paste works but canvas-menu placement is not pointer-based)
- [x] T068 [P] Enlarge selected connection endpoints/markers so selected connections are visually distinct via enlarged endpoints in both themes, per FR-012 (partial: halo/ring exists but endpoints not enlarged)
- [x] T069 [P] Add zoom-based accessible label fallback in `ConditionalEdge.tsx` so type/form remain identifiable or degrade to an accessible label on selection/focus at extreme zoom (50–200%), per FR-041 (partial: badge always renders with no zoom-dependent degradation)

## Phase 9: Convergence

- [x] T070 Fix `EditorPage.tsx` graph load to fall back to `graphService.get()` (localStorage) when `loadFromProject` returns null/errors, so graph persists across reopen and does not clear on restart (FR-003, SC-011)
- [x] T071 Fix `EditorPage.tsx` `handleSaveSettings` to wrap `graphService.save()` in try/catch and surface validation/save errors as toasts, so save failures do not silently prevent `saveToProject` from writing `graph.json` (FR-017, FR-003)
- [x] T072 Fix `useExecution.ts` `run()` to ensure the graph is saved before execution and surface save failures as toasts, so runs do not proceed against an empty graph producing no log output and all-idle nodes (FR-003, SC-011)

## Phase 10: Feature Expansion — Condition Ports, Inline Node Config, Type Translators

### Feature 2: Condition-Duplicated Output Ports

- [x] T073 [US6] Extend port definitions in `NODE_REGISTRY` (`packages/shared/src/constants/node-types.ts`) with conditional output variants — e.g., Reasoner gets `success` (string) and `failure` (string) output ports; Planner gets `success` (object) and `failure` (object); so edges connect to a condition-specific handle rather than carrying condition as edge data
- [x] T074 [US6] Render conditional handles on nodes in `packages/frontend/src/components/nodes/BaseNode.tsx` — separate output handles per condition with visual distinction (different marker/color per condition handle)
- [x] T075 [US6] Update `TypeChecker` (`packages/graph-executor/src/validation/TypeChecker.ts`) for condition-port validation — validate that an edge's source handle condition matches target expectations when handles are condition-specific
- [x] T076 [US6] Update `onConnect`/`reconnectEdge` in `packages/frontend/src/stores/graphStore.ts` to route edges by source handle (condition) rather than edge-level `condition` data field
- [x] T077 [US6] Update `saveGraph`/`loadGraph` in `packages/frontend/src/stores/graphStore.ts` to persist condition via source handle ID instead of edge `condition` field; backfill legacy connections inferable on load; ensure no schema migration is required
- [x] T078 [US6] Update context menu / edge properties (`CanvasContextMenu.tsx`, `EdgePropertiesPanel.tsx`) so "Edit connection" selects source handle (condition port) instead of a condition dropdown

### Feature 1: Inline Node Configuration (Shader-Node Style)

- [x] T079 Design inline node config schema — per-node-type "inline fields" declaration defining which config fields are editable inline on the node body vs. kept in the dialog
- [x] T080 Create inline config UI component — renders input fields (text, number, select, boolean, JSON) directly on each node body in `packages/frontend/src/components/nodes/`
- [x] T081 Wire node UI ↔ store — connect inline field changes to `graphStore.updateNode` so edits persist and undo/redo works
- [x] T082 Collapsible config section on nodes — toggle to expand/collapse inline config so small graphs stay readable
- [x] T083 Visual distinction for edited inline fields — highlight nodes with non-default inline config (border accent or dot indicator)

### Feature 3: Type Translation Node Group

- [x] T084 [US6] Define translator node types in `NODE_REGISTRY` (`packages/shared/src/constants/node-types.ts`) — `string-to-number`, `number-to-string`, `string-to-object`, `object-to-array`, `array-to-string`, etc., each with typed input/output ports
- [x] T085 [US6] Create `ConversionNode` component (`packages/frontend/src/components/nodes/ConversionNode.tsx`) — generic node rendering input field + output handle, visually distinct from agent/tool nodes
- [x] T086 [US6] Add simulation logic for conversion nodes — Phase 1 string-append simulators (e.g., append `"converted: <input>"`) in graph-executor simulation
- [x] T087 [US6] Add validation rules for conversion compatibility — `TypeChecker` rules ensuring input/output type pairs are valid for each translator
- [x] T088 [US6] Add Conversion category to node palette — new "Conversion" category in `NodePalette.tsx` with translator nodes
- [x] T089 [US6] Add unit tests for conversion types — `packages/frontend/tests/conversionNodes.test.ts` covering each conversion type's input/output mapping
- [x] T090 [US6] Add component tests for conversion node UI — `packages/frontend/tests/conversionNode.test.tsx` covering rendering and field editing

## Phase 11: Typed Ports, Failure Routing, Fan-out, and Verification Authoring

### Typed Ports and Failure Routing

- [x] T091 [P] [US6] Add `packages/frontend/src/utils/port-labels.ts` providing a single `formatPortLabel(port)` helper that returns `Name · type`, plus a hover/focus and accessible variant carrying the full type and description, per FR-045
- [x] T092 [US6] Update `packages/frontend/src/components/nodes/BaseNode.tsx` so every input and output label row shows port name plus data type, with the handle still centered on its own row, per FR-045
- [x] T093 [US6] Update `packages/frontend/src/components/nodes/ConversionNode.tsx` so its input and output label rows show name plus data type, per FR-045
- [x] T094 [US6] Add an `ErrorPayload` type (nodeId, message, timestamp, optional details) to `packages/shared/src/types/` and export it, per FR-047
- [x] T095 [US6] Declare `canFail` on every node type in `packages/shared/src/types/nodes.ts` and `packages/shared/src/constants/node-types.ts` and derive condition ports from it: each data output `X` gains `X_success`/`X_failure`/`X_always`, except `array-fanout` and the Verification node, which declare an explicit `success`/`failure`/`always` trio with each payload documented (failure: `ErrorPayload` or aggregate error; always: documented outcome record). `text-input`, `text-append`, and `object-to-array` are `canFail: false` and expose only their data ports; every other enabled type is `canFail: true`, per FR-046, FR-048, and FR-049
- [x] T096 [US6] Extend the simulator result shape to emit per-condition outputs so `always` carries the result or the error and the opposite condition port stays empty, per FR-048
- [x] T097 [US6] Route forced failures to the failure output instead of throwing, and cover the failing branch with a structured error, per FR-050
- [x] T098 [US6] Change `String → Object` so malformed JSON fails the node with an `ErrorPayload` on its failure output instead of falling back to `{ value: input }`, per FR-050

### Node Registry Hygiene and Text Composition

- [x] T099 [US5] Disable `string-to-number`, `number-to-string`, and `array-to-object` by removing them from the palette and registry maps and gating their implementations behind a named disabled-node flag, retaining the code for re-enablement, per FR-051
- [x] T100 [US5] Drop nodes of a disabled type, and their incident connections, both when a saved graph is loaded and when a clipboard fragment is pasted: perform it as a post-load editor action that pushes exactly one history entry, report every dropped node, keep the on-disk graph untouched until the user saves, and make undo restore the dropped nodes and connections, per FR-052
- [x] T101 [US5] Remove decorative configuration fields (for example `defaultValue` on the string converters and `prefix` on number-to-string) from node definitions and inline config, per FR-053
- [x] T102 [US5] Add the `text-input` node type (no inputs, one string output, one editable value) with simulator and `packages/frontend/src/components/nodes/TextInputNode.tsx`, per FR-054
- [x] T103 [US5] Add the `text-append` node type (two string inputs `first` and `second`, one string output `text`, configurable separator, result `first + separator + second`) with simulator and `AppendNode.tsx`, per FR-055 and FR-056
- [x] T104 [US5] Add `appendPosition` (`none` | `start` | `end`) to the Context Manager config schema and inline fields and apply it in its simulator, per FR-057
- [x] T105 [US5] Register all new node types across display names, icons, categories, palette, and `customNodeTypes` so they render with their own components rather than blank boxes

### Array Fan-out and Duplication

- [x] T106 [US5] Add the `array-fanout` node type with an `items` array input, `item` and `index` data outputs, and an explicit `success`/`failure`/`always` trio whose payloads are documented as results array, errors array, and summary object; add config for `itemType`, `maxConcurrency`, and `stopOnFirstError`; the group entry is the target of the single `item` edge, per FR-058 and FR-061
- [x] T107 [US5] Add the optional `fanoutGroup` field to `GraphNode` in `packages/shared` plus its optional graph JSON schema property, and add one forward-only no-op `GraphMigrator` entry covering the two optional fields and the additive node types (Constitution II), per FR-059
- [x] T108 [US5] Persist `fanoutGroup` and instance dynamic ports through `saveGraph`/`loadGraph`, carry them in the clipboard fragment, and update `contracts/clipboard-fragment.schema.json` accordingly, per FR-059 and FR-066
- [x] T109 [US5] Implement `packages/graph-executor/src/engine/FanoutExpander.ts` to resolve a tagged subgraph, require exactly one `item` edge into a tagged node, instantiate one copy per array element, bind `item` and `index`, and emit the aggregate outputs — an array of results on `success`, an array of errors on `failure`, and a summary on `always` — per FR-058, FR-059, and FR-063
- [x] T110 [US5] Enforce the fan-out maximum concurrency and queue surplus elements instead of dropping them, per FR-061
- [x] T111 [US5] Complete an empty-array fan-out with zero copies and a success report, per FR-062
- [x] T112 [US5] Reject connections that leave a tagged fan-out group, reject a group whose `item` edge is missing, duplicated, targets an untagged node, or targets an input that is not an exact type match for `itemType`, and reject a tagged node that is unreachable from the `item` target, each with a clear reason, per FR-058, FR-059, and FR-064
- [x] T113 [US5] Render a duplication badge naming the group and element count on tagged nodes, and expose the `fanoutGroup` tag selector in inline config, per FR-060 and FR-072

### Multiple-Choice Verification

- [x] T114 [US7] Replace the Verification config schema with a single question: prompt, 2–16 ordered options, an optional `correctOptionId`, a success threshold expressed as a required ratio of correct answers, and a `minConfidence` (default 0, disabled), per FR-065 and FR-073
- [x] T115 [US7] Add an optional instance-level `dynamicPorts` set to `GraphNode` in `packages/shared` and merge it with registry ports during rendering and validation, per FR-066
- [x] T116 [US7] Derive one output handle per configured answer option with system-generated immutable ids, keep the explicit `success`, `failure`, `always`, `confidence`, and `error` handles (replacing per-port variants), validate the option count stays within 2–16, and reject option ids that collide with reserved handle ids, per FR-066 and FR-069
- [x] T117 [US7] Build `packages/frontend/src/components/dialogs/VerificationEditor.tsx` to edit the single question prompt, add and remove options, mark the correct option, and set the threshold, per FR-065
- [x] T118 [US7] Handle option removal with confirmation, remove the corresponding handle and its edges as one undoable action, report the removal, and keep the handle and edges intact when only the option label changes, per FR-069
- [x] T119 [US7] Implement deterministic Phase 1 verification simulation: select exactly one option, emit the incoming payload on that option's handle, emit `confidence`, set success/failure by the correct-option ratio against the threshold, emit `error` with `missing-correct-option` when no correct option is configured and with `low-confidence` when confidence is below `minConfidence` (without forcing failure), emit the annotated record on `success` and on `always` when a score exists, emit the `ErrorPayload` on `failure` and on `always` otherwise, and log that the answer is simulated, per FR-067, FR-070, and FR-073
- [x] T120 [US7] Pass a received error payload through the Verification outputs annotated with the selected answer and confidence, per FR-068
- [x] T121 [US7] Wire the redefined Verification node component to render the dynamic option handles and open the single-question authoring editor, per FR-065 and FR-066

### Inline Configuration

- [x] T122 Expand inline node configuration by default while keeping the per-node collapse control, per FR-071

### Documentation, Tests, and Validation

- [x] T123 [P] Update `specs/002-dark-mode-canvas-ux/data-model.md` with `ErrorPayload`, `fanoutGroup` with its single `item` edge binding and `itemType`, `dynamicPorts`, the single-question Verification model with `correctOptionId`, `minConfidence`, confidence and the `error` causes, the SemIf/Jev decision-model contract, text input value, and append step
- [x] T124 [P] Update `specs/002-dark-mode-canvas-ux/contracts/editor-ui-contract.md` with typed port labels and hover detail, failure routing, fan-out duplication badges, entry binding and `itemType`, and single-question verification authoring with confidence and the two `error` causes
- [x] T125 [P] Update `specs/002-dark-mode-canvas-ux/quickstart.md` with scenarios for typed port labels, forced failure routing, text append, array fan-out, and single-question multiple-choice verification scored by correct-option ratio with confidence
- [x] T126 [P] [US6] Add `packages/frontend/tests/portLabels.test.ts` and `packages/frontend/tests/errorRouting.test.ts` covering `Name · type` labels with hover/focus detail, derived `_success`/`_failure`/`_always` semantics, and explicit-trio `always` outcome records
- [x] T127 [P] [US5] Add `packages/frontend/tests/textAppend.test.ts` covering the separator, the first-then-second order, and empty-input behavior
- [x] T128 [P] [US5] Add `packages/frontend/tests/fanout.test.ts` covering per-element expansion, empty arrays, concurrency limits, external-connection rejection, and rejection of a missing, duplicated, untagged, or non-exact-type `item` edge
- [x] T129 [P] [US7] Add `packages/frontend/tests/verificationQuestions.test.tsx` covering single-question option handles, reserved-id rejection including `confidence` and `error`, immutable option ids with label-rename preserving handles, correct-option ratio scoring, confidence output, the `missing-correct-option` and `low-confidence` error causes, and error pass-through
- [x] T130 [P] [US5] Add `packages/frontend/tests/disabledNodes.test.ts` covering the safe drop of disabled nodes and their connections, the report, and undo
- [x] T131 [US7] Define a `DecisionModel` interface and an inert adapter stub for a local SemIf/Jev-style choice query (state/context + question + 2–16 options → selected option, per-option probabilities, confidence 0–100%), wired to nothing in Phase 1, per FR-070
- [x] T132 Run `typecheck`, `lint`, `test`, `build`, and `check:contrast` for `shared`, `graph-executor`, and `frontend`, then walk the updated quickstart scenarios to confirm no regression

## Phase 12: Convergence

- [x] T133 Propagate each completed or failed node's outputs (base values, `_success`/`_failure`/`_always`, explicit trio payloads, and selected option handles) into the live `ExecutionContext.variables` before downstream phases run, and include failure payloads in the checkpoint and `node:failed` state so connected failure/always branches receive the `ErrorPayload` per FR-047, FR-048, FR-050, FR-068 (missing)
- [x] T134 Persist a checkpoint for every instantiated fan-out group copy (or an equivalent resumable per-element record) under the active run so interrupted fan-out work can resume without losing completed elements, per Constitution VIII and plan: fan-out durability (missing)
- [x] T135 Pass the full `ExecutionContext` from `GraphExecutor` through `NodeExecutor` into `Phase1Simulator` (including the forced-node path) so verification, HITL, and skill-loader per-run counters persist across a run per FR-070 and plan: per-run simulator state (partial)
- [x] T136 Gate node execution on incoming edge conditions at run time (`success`/`failure`/`retry`/`always`) so failure and retry branches do not execute unconditionally or before their source, and route only matched branch outputs downstream per FR-037, FR-050 and Constitution I/III (missing)
- [x] T137 Resolve the `array-fanout` `item` port type from the node's configured `itemType` in `deriveEdgeDataType`, `PortDescriptor`/`TypeChecker` lookups, and `saveGraph` so item connections carry the declared payload family per FR-058 and FR-035 (partial)
- [x] T138 Add fan-out group validation to `GraphValidator` — missing, duplicated, untagged, or non-exact-match `item` edges, connections leaving the tagged group, and unreachable tagged nodes — so save/load reports invalid groups with reasons instead of failing only at run time per T112, FR-058, FR-064 (partial)
- [x] T139 Surface the fan-out element count to tagged nodes after expansion so the duplication badge shows `×N` once the count is known per FR-060 and FR-072 (partial)
- [x] T140 Emit individual execution-log entries for each fan-out element outcome, including every per-element failure, in addition to the aggregate summary per FR-063 (partial)
- [x] T141 Validate loaded Verification configs (2–16 options, unique ids, no reserved handle ids, valid correct option, threshold, and `minConfidence`) and reject or report invalid ones during load/normalization per FR-065 and FR-069 (partial)
- [x] T142 Update `quickstart.md` Scenario 7 to expect the FR-070 simulated-verification log line instead of an unchanged core-flow execution log per T125 and FR-070 (contradicts)

## Phase 13: Convergence

- [x] T143 Make runtime edge activation consider the source node's emitted payload for explicit-trio and dynamic/data handles (`success`, `failure`, `always`, `error`, option ids, and ordinary data ports) instead of node status alone, and use that decision for both branch gating and input mapping so Verification and array-fanout branches follow the payloads they actually emitted, per FR-058, FR-067, FR-069, FR-073 and T136 (partial)
- [x] T144 Keep executing branches unrelated to a node that fails without a failure edge, record the failure, and fail the run only after independent work completes instead of returning `graph:failed` immediately, per FR-050 (partial)
- [x] T145 Apply the Verification config sanitization and repair reporting to pasted/duplicated clipboard fragments as well as loaded graphs so reserved/duplicate option ids and invalid option counts cannot re-enter the canvas, per T141 and FR-069 (partial)

## Phase 14: Convergence

- [x] T146 Derive condition ports and registry `canFail` values from one shared declaration (for example `NODE_CAN_FAIL`), correct the misleading derivation comment above `BASE_NODE_PORTS`, and add a consistency test so changing a node's failure capability cannot silently desynchronize its ports, per FR-046 and plan: Phase G.3 (partial)
- [x] T147 Remove the unused `isPortDefinition` helper (and its now-unused `PortDefinition` import) from `packages/frontend/src/utils/port-labels.ts`, or justify/use it, per T066 cleanup (unrequested)

## Phase 15: Convergence

- [x] T148 Render the Verification authoring dialog outside the React Flow node transform (portal `VerificationEditor` to `document.body` or make `Modal` portal-aware) so the fixed-position dialog/backdrop is viewport-relative, not clipped or mispositioned by the node's `transform`, and keep open/close and focus behavior intact per FR-065, T117, and T121 (partial)

## Phase 16: Setup for Fan-out Scope and SemIf Split

**Purpose**: Additive shared types, ports, and migration for the clarified continuation.

- [x] T149 Add `loop: boolean` to `GraphEdge` in `packages/shared/src/types/graph.ts`, the graph JSON schema, and the clipboard fragment types/schema; persist it through `saveGraph`/`loadGraph`, `buildFragment`/`pasteFragment`, and undo/redo, per FR-082/FR-085
- [x] T150 Add the `semif` node type to `NodeType`, `NODE_REGISTRY`, display names/icons/categories, `SemifConfig` (question with 2–16 options, `minConfidence`, no `correctOptionId`/`threshold`), and its ports (option handles + `confidence`/`error`/`always`, no `success`/`failure`), declaring it `canFail: false` in the condition-trio sense with an explicit `error` output, per FR-086/FR-090 Files: `packages/shared/src/types/nodes.ts`, `packages/shared/src/constants/node-types.ts`, `packages/shared/src/constants/node-display-names.ts`.
- [x] T151 Add the `array-fanout` group name to `ArrayFanoutConfig` and the graph schema, enforce unique group names per graph at save/connect, and add a forward-only no-op `GraphMigrator` entry covering the `semif` node, the `loop` edge flag, and the group name, per FR-077/FR-094 and Constitution II Files: `packages/shared/src/types/nodes.ts`, `packages/shared/src/schemas/graph-schema.json`, `packages/graph-executor/src/validation/GraphMigrator.ts`.
- [x] T152 Add the shared `GroupScopeSnapshot` and group-result types (per-element terminal outputs plus aggregate results/errors/counts) in `packages/shared`, per FR-074/FR-092 Files: `packages/shared/src/types/nodes.ts`.

## Phase 17: User Story 8 - Fan-out Scope, Constants, and Auto-Tagging (Priority: P1)

**Goal**: Each fan-out copy sees a frozen outer snapshot and tagged constants; connecting inside a group auto-tags the other endpoint.

**Independent Test**: Build a tagged group with a constant and a pre-fan-out variable; run three elements and confirm the frozen snapshot/constants are visible per copy, local writes do not leak, auto-tagging works in both directions, and the group result follows the terminal shape rules.

- [x] T153 [US8] Capture a frozen deep copy of the outer `ExecutionContext.variables`, pre-expansion outputs, and graph global config at fan-out expansion in `FanoutExpander`/`GraphExecutor`; expose flattened variables (last write wins) plus a read-only `scope.<nodeId>.<portId>` map that wins on collisions, give every copy an isolated snapshot with a size limit, and prevent local writes from leaking, per FR-074/FR-081 Files: `packages/graph-executor/src/engine/FanoutExpander.ts`, `packages/graph-executor/src/engine/GraphExecutor.ts`.
- [x] T154 [US8] Change fan-out membership to every tagged node, allow tagged source/constant nodes such as `text-input`, and downgrade a disconnected tagged node to a warning in both the TypeScript and Python validators, per FR-075/FR-076 Files: `packages/graph-executor/src/validation/GraphValidator.ts`, `packages/backend/src/harness/graph/validation.py`.
- [x] T155 [US8] Make the group result the terminal tagged-node outputs: unwrap a single terminal, key multiple terminals by node id, and return an empty result plus a warning for none; keep the `success`/`failure`/`always` aggregate (results, errors, counts) and ensure shared downstream work can consume the aggregate without implicit per-element duplication, per FR-092/SC-028 Files: `packages/graph-executor/src/engine/FanoutExpander.ts`, `packages/graph-executor/src/engine/GraphExecutor.ts`.
- [x] T156 [US8] Add a fan-out scope panel and badges showing the captured snapshot keys, tagged constants, group name, and element count, per FR-077/FR-092 Files: `packages/frontend/src/components/nodes/FanoutNode.tsx`, `packages/frontend/src/components/nodes/BaseNode.tsx`, `packages/frontend/src/components/nodes/InlineNodeConfig.tsx`.
- [x] T157 [US8] Auto-tag on connect/reconnect when exactly one endpoint is tagged, in either direction, except the `array-fanout` controller; use the fan-out group name for the item edge, make edge+tag one undo step, and report the auto-tag, per FR-078/FR-079 Files: `packages/frontend/src/stores/graphStore.ts`.
- [x] T158 [US8] Reject connections between different groups, keep tags when an edge is deleted, and add an explicit undoable remove-from-group action, per FR-079/FR-080 Files: `packages/frontend/src/stores/graphStore.ts`, `packages/graph-executor/src/engine/FanoutExpander.ts`.
- [x] T159 [US8] Add the group name field to the `FanoutNode` inline config and use it in item binding and auto-tagging; derive a stable name or generate one when empty, per FR-077 Files: `packages/frontend/src/components/nodes/FanoutNode.tsx`, `packages/frontend/src/components/nodes/InlineNodeConfig.tsx`.

## Phase 18: User Story 9 - Route Decisions and Loop Back Explicitly (Priority: P1)

**Goal**: Separate the SemIf Decision router from the Verification Gate, and allow explicit loop edges for decision-driven back-routes.

**Independent Test**: Add a SemIf Decision with three options and a Gate with a correct option; route one option forward and one back as a loop edge; confirm the Decision emits no correctness success/failure, low confidence routes with error, unavailable marks the node failed, the loop counts retries and stops at the cap, and the Gate still scores normally.

- [x] T160 [US9] Exclude `loop` edges from `DependencyResolver` scheduling and success/always cycle detection in `GraphValidator` and the Python validator, while keeping them in runtime routing and loop-breaker accounting, per FR-082/FR-084 Files: `packages/graph-executor/src/engine/DependencyResolver.ts`, `packages/graph-executor/src/validation/GraphValidator.ts`, `packages/backend/src/harness/graph/validation.py`.
- [x] T161 [US9] Route loop edges in `GraphExecutor` gating/input mapping and include them in execution without scheduling them statically; re-run the target as a new execution step, count each traversal as one retry of the target, stop at the loop-breaker/budget cap, and preserve snapshots and group results, per FR-082/FR-084 Files: `packages/graph-executor/src/engine/GraphExecutor.ts`.
- [x] T162 [US9] Detect a cycle-forming connection in `GraphCanvas`/`graphStore.onConnect` and offer "make this a loop edge"; add the edge-property toggle, visual loop badge/line, and re-validation when toggled back to forward, per FR-083 Files: `packages/frontend/src/components/editor/GraphCanvas.tsx`, `packages/frontend/src/stores/graphStore.ts`, `packages/frontend/src/components/editor/EdgePropertiesPanel.tsx`.
- [x] T163 [US9] Preserve the loop flag through save/load, undo/redo, and clipboard fragments, with tests for each, per FR-085 Files: `packages/frontend/src/stores/graphStore.ts`, `packages/frontend/src/utils/clipboard.ts`, `packages/shared/src/types/graph.ts`.
- [x] T164 [US9] Create `SemifNode.tsx` and `SemifEditor.tsx` with a question, 2–16 options, per-option handles, and `minConfidence`; remove the correct-option radio and threshold from the Decision editor, per FR-086/FR-090 Files: `packages/frontend/src/components/nodes/SemifNode.tsx`, `packages/frontend/src/components/dialogs/SemifEditor.tsx`.
- [x] T165 [US9] Implement deterministic SemIf Decision routing: one selected option emits, `confidence` and `always` emit, low confidence emits `low-confidence` while still routing, and unavailable/timeout/invalid answer marks the node failed and emits `semif-unavailable`/`invalid-answer` with no route so the element is included in the fan-out failure aggregate, per FR-087/FR-088 Files: `packages/graph-executor/src/simulation/NodeSimulators.ts`, `packages/graph-executor/src/engine/GraphExecutor.ts`.
- [x] T166 [US9] Keep `verification` as the Gate: correct option, threshold, ratio-based `success`/`failure`, `confidence`/`error`/`always`, and option handles; preserve existing graphs with a correct option and add migration/back-compat tests, per FR-089/FR-094 Files: `packages/shared/src/constants/node-types.ts`, `packages/frontend/src/components/dialogs/VerificationEditor.tsx`, `packages/graph-executor/src/validation/GraphMigrator.ts`.
- [x] T167 [US9] Update `NODE_REGISTRY`, palette, `BaseNode`/`SemifNode` bodies, `TypeChecker`, and reserved-id validation so Decision and Gate ports and labels are distinct and option handles work for both, per FR-086/FR-090 Files: `packages/shared/src/constants/node-types.ts`, `packages/shared/src/types/nodes.ts`, `packages/graph-executor/src/validation/TypeChecker.ts`, `packages/frontend/src/components/editor/NodePalette.tsx`.
- [x] T168 [US9] Enforce the decision/verification output boundary: auto-tag an untagged target on connect; reject a shared outside target unless it is the group result/aggregate; document the fan-in path in the properties view, per FR-091 Files: `packages/frontend/src/stores/graphStore.ts`, `packages/graph-executor/src/validation/GraphValidator.ts`.

## Phase 19: Backend Parity, Tests, and Verification

**Purpose**: Clipboard/persistence, templates, Python parity, tests, and full gates.

- [x] T169 Carry `loop`, the fan-out group name, `semif` dynamic ports, and the new node type through the clipboard fragment schema/helpers and save/load, with round-trip tests, per FR-085/FR-094 Files: `packages/frontend/src/utils/clipboard.ts`, `specs/002-dark-mode-canvas-ux/contracts/clipboard-fragment.schema.json`, `packages/frontend/src/stores/graphStore.ts`.
- [x] T170 Add a built-in or template graph demonstrating a fan-out with a frozen outer snapshot, a tagged constant, a SemIf Decision, and a loop edge, and reference it from the quickstart, per SC-022/SC-024/SC-025 Files: `graphs/semif-loop.json`, `specs/002-dark-mode-canvas-ux/quickstart.md`.
- [x] T171 Mirror the `semif` node type, `loop` edge flag, group name, snapshot/group-result fields, and port definitions in `packages/backend/src/harness/graph/schema.py` and `ports.py`; exclude loop edges from the backend cycle checks, per FR-082/FR-086/FR-089
- [x] T172 Implement frozen snapshot copies, all-tagged membership, tagged constants, group result, loop-edge routing, and SemIf Decision routing in the Python executor, per FR-074/FR-082/FR-087 Files: `packages/backend/src/harness/graph/executor.py`.
- [x] T173 Register SemIf Decision and Verification Gate node classes/simulators in the Python backend, preserving gate behavior and adding save/load compatibility for the new fields, per FR-088/FR-089 Files: `packages/backend/src/harness/nodes/agent_nodes.py`, `packages/backend/src/harness/nodes/registry.py`.
- [x] T174 Add backend tests for saving/loading `semif`, loop edges, group scope snapshots, auto-tag fields, and gate compatibility, per SC-022/SC-024/SC-025/SC-026 Files: `packages/backend/tests/test_new_node_types_schema.py`.
- [x] T175 [P] Add frontend tests for `fanoutScope`, `autoTag`, `loopEdges`, `semifDecision`, and `verificationGate` covering snapshot isolation, both-direction auto-tagging, the controller exception, loop-edge scheduling/validation, low-confidence routing, operational errors, and gate compatibility, per SC-022–SC-027 Files: `packages/frontend/tests/fanoutScope.test.ts`, `autoTag.test.ts`, `loopEdges.test.ts`, `semifDecision.test.tsx`, `verificationGate.test.tsx`.
- [x] T176 [P] Add graph-executor tests for frozen snapshots, all-tagged membership, constants, terminal group results, loop-edge routing, and SemIf Decision deterministic selection/error causes, per FR-074/FR-082/FR-087 Files: `packages/graph-executor/tests/FanoutScope.test.ts`, `LoopEdges.test.ts`, `SemifDecision.test.ts`.
- [x] T177 Run `typecheck`, `lint`, `test`, `build`, and `check:contrast` for `shared`, `graph-executor`, `frontend`, and `backend`; walk the updated quickstart scenarios and confirm the desktop Run path exercises the new semantics, per SC-022–SC-027 Files: `specs/002-dark-mode-canvas-ux/quickstart.md`.

## Clarified Continuation Dependencies & Execution Order

### Phase Dependencies

- **Phase 16** blocks Phases 17 and 18 (shared `semif` type, loop flag, group name, snapshot/result types).
- **US8 (Phase 17)** and **US9 (Phase 18)** are independent after Phase 16.
- **Phase 19** depends on US8 and US9 (backend parity exercises both).
- Tests T175/T176 can run in parallel with each other after their corresponding implementation tasks.

### Within Each Story

- US8: snapshot/membership (T153-T154) → group result (T155) → scope UI (T156) → auto-tag/mismatch/group name (T157-T159).
- US9: loop scheduling/routing/UI/persistence (T160-T163) and SemIf/Gate node/editor/routing/registry/boundary (T164-T168); the loop work and the SemIf work can proceed in parallel with a file owner per area.
- Backend parity (T171-T174) follows the TypeScript semantics; T175-T177 follow.

### Parallel Opportunities

- US8 and US9 can be split across two developers after Phase 16; do not let both edit `graphStore.ts` or `GraphExecutor.ts` without coordination.
- T175 (frontend tests) and T176 (graph-executor tests) are parallel.
- Backend schema/ports (T171) and backend node registration (T173) can be sequenced with T172 to avoid touching the same executor file simultaneously.

### Parallel Example: Fan-out Scope and SemIf Split

```bash
# After Phase 16 (shared types/schema), US8 and US9 can start together:
Task: "T153 [US8] Capture the frozen snapshot in FanoutExpander/GraphExecutor"
Task: "T160 [US9] Exclude loop edges from DependencyResolver and GraphValidator"
Task: "T164 [US9] Create SemifNode.tsx and SemifEditor.tsx"
```

### Suggested MVP

- The original MVP remains **US1 (theme)**. The clarified continuation's first deliverable is **US8 (fan-out scope/constants/auto-tag)**, followed by **US9 (SemIf Decision/Gate + loop edges)**; backend parity (T171-T174) is required before desktop Run support is claimed.


## Phase 20: Convergence

- [x] T178 Detect duplicate effective fan-out group names — configured `groupName` or a name derived from the controller's tagged item target — in `FanoutExpander.resolveGroup`, `GraphValidator`, and connect/reconnect auto-tagging, and reject duplicates with a clear reason per FR-077, SC-029, T151 (partial)
- [x] T179 Auto-tag the item-edge target and persist the controller group name when reconnecting the `item` edge in `packages/frontend/src/stores/graphStore.ts`, so reconnection to an untagged node succeeds as one undoable action per FR-079, T157 (partial)
- [x] T180 Deep-freeze the group scope snapshot in the TypeScript `FanoutExpander` and Python `fanout.py`, and apply a default size bound when `GraphExecutor` and the Python executor expand a group, so snapshot values are read-only inside each copy per FR-074, T153 (partial)
- [x] T181 Allow the fan-out controller's non-item outputs (`index` and condition ports) to connect into its own tagged group in `FanoutExpander.validateConnection` and `graphStore.onConnect`, while still rejecting group-leaving, cross-group, and duplicate-item edges per FR-064 and data-model: FanoutGroup/index (contradicts)
- [x] T182 Guard new connection creation while `executionStore.status` is `running` or `paused` in `GraphEditor.tsx`/`GraphCanvas.tsx` (or `graphStore.onConnect`), keep inspection allowed, and update the conflicting edge-editing test per T026 and US2 (contradicts)
- [x] T183 Use the full SemIf decision semantics inside Python fan-out copies (`packages/backend/src/harness/nodes/special_nodes.py`): honor answer selection, low confidence, and unavailable/invalid status, and include logical failures in the failure aggregate per FR-088, SC-025, T172 (partial)
- [x] T184 Replace the silent cycle-to-loop conversion in `graphStore.onConnect` with an explicit "make this a loop edge" offer (undoable choice), keeping the edge-property toggle and re-validation, per FR-083 and T162 (contradicts)
- [x] T185 Surface the captured snapshot keys and tagged constants in the fan-out scope panel by carrying snapshot metadata through the run result into tagged-node data in `useExecution.ts`, `GraphExecutor`/backend fan-out, and `InlineNodeConfig.tsx` per T156 (partial)
- [x] T186 Add an undo/redo test proving the edge `loop` flag survives both directions in `packages/frontend/tests/loopEdges.test.ts` per T149, T163 (partial)

## Phase 21: Convergence

- [x] T187 CRITICAL: Keep the Python group scope snapshot read-only without putting non-serializable `MappingProxyType`/tuple values into node outputs — copy frozen values back to plain JSON-safe values before publishing or checkpointing — and add a regression test where a fan-out copy with nested outer variables serializes and checkpoints, per FR-074, FR-081, FR-092, Constitution VIII, T180 (contradicts)
- [x] T188 Make the Python fan-out element runner execute the registered node classes (or a complete simulator map) for every tagged node type instead of `_simple_simulate`, covering at least `file-getter`, `manipulate`, `build-run`, `task-planner`, and the retained converters, and add a tagged-network test that asserts a tool node's real output ports, per T172, FR-092, SC-016 (partial)
- [x] T189 Give `graphs/semif-loop.json` a real `items` source and a deterministic path that actually traverses the revise loop (for example, a `task-planner`/`coder` array edge plus an option order or input that selects revise), then update the quickstart's built-in-example expected result, per T170, SC-016, SC-024 (partial)
- [x] T190 Add a backend executor integration test that runs `graphs/semif-loop.json` (or an equivalent graph) through `GraphExecutor.execute` and asserts per-element fan-out results, the SemIf branch, and the loop traversal/cap on the desktop Run path, per T177 and plan: Phase N (partial)
- [x] T191 Make the cycle/loop offer dialog keyboard-accessible by moving focus into it, trapping/restoring focus, and dismissing with Escape/Cancel like the app's other dialogs, per T162, SC-006, T065 (partial)
- [x] T192 Clear `pendingLoopConnection` on graph load and when either endpoint disappears so a stale loop offer cannot survive a graph switch, per FR-083, T162 (partial)

## Phase 22: Convergence

- [x] T193 Make the backend `VerificationNode` emit condition variants (`success`, `failure`, `always`, `confidence`, `error`, and option handles) by applying `expandConditionOutputs` to its base outputs, so `success`/`failure`/`always` edge routing and option-handle routing work per FR-065, FR-073, FR-086, SC-020 (missing)
 - [x] T194 Register the retained converters (`string-to-object`, `object-to-string`, `object-to-array`) in the backend node registry (`packages/backend/src/harness/nodes/registry.py`) with their simulator implementations, so they are accepted by the validator and executable on the desktop Run path per FR-051, FR-053, T151 (missing)
 - [x] T195 Implement the missing converter node classes in the backend (`StringToObjectNode`, `ObjectToStringNode`, `ObjectToArrayNode`) with proper simulation and validation, mirroring the frontend `ConversionNode`, per FR-051, FR-053, T151 (missing)

