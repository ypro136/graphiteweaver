# Research: Dark Mode, Canvas Context Actions, and Connection Semantics

**Branch**: `002-dark-mode-canvas-ux` | **Date**: 2026-11-28

This document resolves the implementation unknowns behind the feature specification. It is intentionally frontend-focused: the feature changes editor presentation and interaction, not the graph format, execution engine, daemon protocol, or backend.

## Findings That Drive the Design

- `packages/frontend/src/styles/globals.css` already defines light and `.dark` HSL variables, but `packages/frontend/tailwind.config.js` has an empty `extend` block and no `darkMode` setting. Utilities such as `bg-background`, `bg-card`, `border-border`, and `text-muted-foreground` are therefore absent from the compiled CSS. The theme cannot be considered implemented until those tokens are mapped.
- `packages/frontend/src/stores/graphStore.ts` handles node position/remove/add and edge remove/add but ignores React Flow `select` changes. Multi-selection, edge selection through React Flow, and selection-aware copy/delete need a single source of truth.
- `@xyflow/react` 12.12.1 already provides `onReconnect`, `edgesReconnectable`, `onPaneContextMenu`, `onNodeContextMenu`, `onEdgeContextMenu`, `onSelectionContextMenu`, `selectionKeyCode`, `multiSelectionKeyCode`, and `screenToFlowPosition`. No new graph editor dependency is needed.
- `GraphEdge` already has `condition`, `dataType`, `label`, `sourceHandle`, and `targetHandle`; the graph JSON Schema already permits `dataType`. No shared-schema or Python Pydantic change is required.
- The Electron shell hard-codes a dark window background (`#0b0f14`) and shows the window immediately, so a saved light theme can flash dark before the renderer applies the saved preference.
- Hard-coded light-only colors exist in toasts, checkpoint/error banners, tooltips, dialogs, node status styles, the canvas background, and the minimap. These must be audited along with the new connection colors.

---

## R-001: Theme State, Persistence, and First Paint

**Decision**: Add a small frontend `themeStore` with three user modes (`system`, `light`, `dark`) persisted under `harness-theme` in `localStorage`. Resolve the effective theme from `prefers-color-scheme` when the mode is `system`, reflect it on `document.documentElement` as both a `dark` class and `data-theme`, and set `style.colorScheme`. Add an inline bootstrap script in `index.html` that applies the saved/system theme before the React bundle mounts. In Electron, create the window hidden, set its background from `nativeTheme.shouldUseDarkColors`, and show it on `ready-to-show`.

**Rationale**: The renderer already uses `localStorage` for graph and viewport persistence. A renderer-local preference is the only way to apply the correct theme before the first paint without waiting for the daemon or configuration loader. Electron's `ready-to-show` prevents the hard-coded dark window background from flashing before the renderer is painted.

**Scope note**: `CliConfig.theme` is a CLI-only preference and does not control the editor. The editor theme is an explicit renderer-local UI preference; this does not add or change a configuration-precedence path.

**Alternatives considered**:
- Use a future editor-specific config field: not available today; `CliConfig.theme` is CLI-only and cannot drive the editor's first paint.
- CSS-only `prefers-color-scheme`: cannot support an explicit Light or Dark override independent of the OS.
- Apply theme after React mounts: produces the flash of the wrong theme that the specification forbids.

---

## R-002: Tailwind Token Foundation

**Decision**: Configure `darkMode: 'class'`, map the existing semantic variables into `theme.extend.colors` using `hsl(var(--token) / <alpha-value>)`, and add the graph/semantic tokens used by this feature. Keep the CSS variables in `globals.css` as the single runtime source for both themes. Verify the production build actually emits `bg-background`, `text-foreground`, `border-border`, `bg-card`, `bg-popover`, and the new connection tokens.

**Rationale**: The current empty Tailwind theme is a latent theming bug. Mapping the variables once makes existing utility classes work, keeps Tailwind opacity modifiers functional, and ensures the new connection/status tokens follow the same light/dark mechanism.

**Alternatives considered**:
- Replace every utility with arbitrary values: noisy, hard to audit, and easy to miss in conditional states.
- Put raw hex values in component classes: cannot switch themes consistently and breaks contrast validation.
- Add a CSS-in-JS theme library: unnecessary dependency for a single app-wide theme.

---

## R-003: Contrast Verification and Theme Audit

**Decision**: Treat the CSS variables as the theme token contract. Add a frontend script that parses the light and dark token blocks in `globals.css`, computes WCAG relative-luminance ratios for a declared set of foreground/background pairs, and fails below 4.5:1 for normal text and 3:1 for non-text strokes, icons, borders, and focus rings. Audit and replace hard-coded light-only colors in `ToastContainer`, checkpoint and error banners, `Tooltip`, `ApprovalDialog`, `GraphSettings`, `ProjectPicker`, `NodeConfigPanel`, `BaseNode`, `ExecutionLog`, the canvas background, and the minimap.

**Rationale**: A token-level contrast check catches systematic failures before manual screen review, while the audit addresses the places where color is currently hard-coded outside the token system. The specification's result is user-visible contrast, not a particular audit tool.

**Alternatives considered**:
- Rely on manual review: does not produce a repeatable pass/fail signal.
- Add a browser-based axe runner: useful but heavier, and jsdom cannot evaluate rendered contrast reliably.
- Change only the dark variables: leaves light-mode failures such as `text-blue-100` toasts and light-only banners.

**Initial token intent** (exact values are finalized by the contrast script):

| Role | Light direction | Dark direction |
|------|-----------------|----------------|
| Canvas / card / popover | near-white | near-black blue-gray |
| Foreground | near-black | near-white |
| Muted foreground | dark gray | light blue-gray |
| Primary | saturated dark blue | light blue |
| Destructive | dark red | light red |
| Success / running / failed / waiting / retry | darkened semantic colors | lightened semantic colors |
| Connection families | blue, teal, violet, amber, slate | lightened equivalents |
| Condition badge | light neutral surface, dark text | dark neutral surface, light text |

---

## R-004: Selection Model

**Decision**: Use React Flow's controlled `nodes`/`edges` selection flags as the source of truth for multi-selection. Replace the hand-written change reducers with `applyNodeChanges` and `applyEdgeChanges`, keep `selectedNodeId`/`selectedEdgeId` as the primary selection used by the properties panel, and synchronize them from selection changes. Support Shift+drag marquee selection, Command/Ctrl+click addition, Command/Ctrl+A select-all (nodes plus edges), and Escape/empty-canvas clear. A mixed selection is represented by selected nodes and selected edges together.

**Rationale**: React Flow already computes selection for clicks, modifier clicks, and the selection box. Reimplementing that logic in the store is why the current `selected` flags and keyboard paths disagree. A primary ID plus the selection flags preserves the existing properties panel behavior without introducing a second selection model.

**Alternatives considered**:
- Separate `selectedNodeIds`/`selectedEdgeIds` arrays: duplicates React Flow state and risks divergence on box selection and undo.
- Only support `selectedNodeId`: cannot satisfy multi-selection copy, bulk delete, or mixed selections.
- Disable box selection: fails the required selection workflow and keyboard parity.

---

## R-005: Context Menu Architecture

**Decision**: Implement one custom React context-menu component rendered in a portal. Feed it from React Flow's `onPaneContextMenu`, `onNodeContextMenu`, `onEdgeContextMenu`, and `onSelectionContextMenu` callbacks; read the current selection from the graph store at open time. The menu uses `role="menu"`/`role="menuitem"`, roving focus, arrow/Home/End navigation, Enter/Space activation, Escape dismissal, outside-pointer dismissal, viewport-edge clamping, and focus return. Paste coordinates come from `useReactFlow().screenToFlowPosition()`.

**Rationale**: A custom menu is themeable, keyboard-accessible, and graph-aware. A native Electron menu cannot expose the required hover/focus states, in-app shortcuts, or `aria-disabled` explanations. Relying on the browser menu would expose irrelevant page actions.

**Alternatives considered**:
- Electron `Menu.popup`: native look but no theme integration, no in-canvas focus management, and harder to test.
- A third-party context-menu package: unnecessary dependency for one menu with a fixed action matrix.
- Individual button toolbars instead of right-click: does not satisfy the requested interaction.

**Action matrix summary**:

| Target | Actions |
|--------|---------|
| Empty canvas | Paste, Select all |
| Node | Copy, Duplicate, Delete |
| Connection | Edit connection, Delete connection |
| Multi-selection | Copy, Duplicate, Delete |
| Active run | Copy and inspection remain available; Paste, Duplicate, Delete, reconnection, and node deletion are disabled with a reason |

---

## R-006: Clipboard Fragment and Paste Semantics

**Decision**: Keep graph fragments in an in-application `clipboardStore`; do not serialize graph data to the OS text clipboard. Copy captures selected nodes plus every connection whose two endpoints are selected, strips transient React Flow fields (`selected`, `dragging`, `measured`, dimensions), and records relative positions. Paste creates new IDs, remaps connection endpoints and internal `dependsOn`/`subgraphId` references, drops references to uncopied nodes with a count, offsets the fragment by a fixed diagonal step, selects the pasted items, and pushes one history entry. Unknown node types and incompatible endpoints are skipped with a report.

**Rationale**: The specification explicitly limits clipboard scope to the application session. A structured in-memory fragment avoids fragile JSON-on-text-clipboard behavior and makes reference remapping explicit. One history entry per paste matches the user's expectation that undo removes the whole paste.

**Alternatives considered**:
- Use the OS clipboard with JSON: cross-app paste is out of scope and version-sensitive.
- Keep external node references: creates dangling or cross-graph links and invalid graphs.
- Auto-include referenced nodes: surprising selection growth and harder undo semantics.

---

## R-007: Connection Creation, Reconnection, and Validation

**Decision**: Reuse `TypeChecker` from `@harness/graph-executor/validation` for both new connections and reconnections. Derive `dataType` from the source output port and reject a drop when the target input is incompatible. Add `onReconnect`/`edgesReconnectable` to the canvas, update the edge only after validation succeeds, and show a non-blocking error with the original edge intact on failure. `onConnect` must validate before adding. `saveGraph` backfills `dataType` from the source port when older edges lack it.

**Rationale**: The shared validator is the existing source of truth for handle compatibility (Constitution VI). Reimplementing type compatibility in the frontend would drift from execution validation. Backfilling on save makes legacy connections persistable without a schema migration.

**Alternatives considered**:
- Frontend-only string matching: duplicates validator logic and can disagree with execution.
- Allow invalid connections and rely on save-time validation: breaks the "refused with a reason" requirement and can lose work.
- Add a new schema field for payload family: unnecessary; `dataType` already carries the port type.

---

## R-008: Connection Presentation Model

**Decision**: Map the source port type to one of five payload families: `string → text`, `number → numeric`, `object → structured`, `array → collection`, everything else → `unknown`. Keep the raw port type in `GraphEdge.dataType`; derive the visual family in `connection-style.ts`. Encode data type with color plus marker shape and encode form with line treatment. Render the branch decision as a separate persistent condition badge (`✓ success`, `✗ failure`, `⟳ retry`, `→ always`) with accessible text. Use CSS variables for every connection color so the same edge definition renders correctly in both themes.

**Rationale**: This is the clarification recorded in the spec: data type owns color/shape, decision owns a badge. Keeping `dataType` as the actual port type avoids inventing a second persisted taxonomy and works with existing graphs.

**Alternatives considered**:
- Condition-colored edges: the current behavior; loses data-type readability and conflicts with the requested visual language.
- A new `payloadFamily` schema field: redundant with `dataType` and would require migration.
- Icon-only connection types: fails non-color and low-zoom readability.

**Visual contract**:

| Family | Port type | Color token | Marker | Line |
|--------|-----------|-------------|--------|------|
| Text | `string` | `--connection-text` | filled circle | solid |
| Numeric | `number` | `--connection-numeric` | filled square | solid |
| Structured | `object` | `--connection-structured` | diamond | double solid |
| Collection | `array` | `--connection-collection` | stacked bars | dashed |
| Unknown | other/missing | `--connection-unknown` | hollow ring | dash-dot |

---

## R-009: Parallel Connection Routing and Overlap

**Decision**: Group edges by `(source, target, sourceHandle, targetHandle)` and assign a stable index per edge ID. Render parallel groups with a visual perpendicular offset (using the smooth-step path's center/offset controls), capped at a maximum spread. When the cap is reached, edges share an offset bucket; clicking a shared bucket selects the next connection in that bucket, with the first click selecting the topmost. The selected connection is visually distinguished so cycling is discoverable.

**Rationale**: Parallel success/failure edges currently draw on top of each other, so users cannot tell they exist. A deterministic offset makes the common case directly clickable and preserves a fallback for dense graphs. Stable ordering prevents edges from swapping positions between renders.

**Alternatives considered**:
- Leave overlaps and cycle only: keeps the graph unreadable in the common two-condition case.
- Random jitter: unstable layout and non-reproducible tests.
- Unlimited spread: pushes paths away from nodes and makes dense graphs unusable.
- A separate edge chooser dialog: extra interaction for a common case; can be added later if cycling proves insufficient.

---

## R-010: Legend, Tooltips, and Non-Color Accessibility

**Decision**: Replace the current node-only minimap legend with a canvas legend that lists node types, node statuses, all connection families (swatch + marker + line), and all condition badges. Add a connection tooltip on hover and keyboard focus that states source/target node and port, payload type, form, condition, and label. Make edges and handles focusable with accessible names, and ensure statuses use icons/text as well as color. Keep the legend button keyboard operable with `aria-expanded` and a labelled region.

**Rationale**: The legend is the discoverability surface for the new visual language. A tooltip on focus, not only hover, is required by the accessibility acceptance criteria. Text plus shape/pattern provides the fallback when color is unavailable or when a user has color-vision differences.

**Alternatives considered**:
- SVG `<title>` only: native tooltip is not reliably available on keyboard focus.
- Color-only legend swatches: fails the non-color requirement.
- A separate documentation page: too far from the graph for quick reference.

---

## R-011: Active Run Guard and Pending Next-Run Edits

**Decision**: Derive "run active" from `useExecutionStore.status === 'running' || 'paused'`. In normal mode, condition/label edits update the selected connection immediately, push one history entry, and persist through the existing save path. During an active run, allow selection, inspection, copying, and condition/label edits; disable paste, duplicate, delete, reconnection, and node deletion. Condition/label edits stage for the next run, display a persistent "Applies to next run" notice label in the edge properties view, and leave the active run's displayed path and snapshot unchanged. Clear the notice when no run is active.

**Rationale**: The user explicitly chose this behavior. It preserves useful preparation and inspection while keeping the running execution immutable. The notice is a first-class requirement, not a toast that disappears before the user reads it.

**Alternatives considered**:
- Disable every edit during a run: simpler but blocks useful preparation, rejected by the clarification.
- Apply edits to the running graph: can diverge from the checkpointed run and violate the displayed-path requirement.
- Queue edits invisibly: the user would not know when they take effect.

---

## R-012: Performance and Re-render Strategy

**Decision**: Build an enriched edge list once per nodes/edges change with `useMemo`, grouping parallel edges in `O(E log E)` and computing presentation/offset data there. Do not subscribe each edge component to the whole graph store; pass only edge-local data. Clamp/offset calculations are pure and deterministic. Target 60fps with 100 nodes and 200 edges, context-menu open under 150ms, paste of 20 nodes/25 edges under 2s, and theme change under 1s.

**Rationale**: Parallel grouping and style derivation on every edge render would be redundant. A single enriched list keeps edge components cheap and makes regression tests for offsets and families straightforward.

**Alternatives considered**:
- Compute grouping inside each edge component: repeated work and potential inconsistent offsets.
- Move graph data into React context and re-render all edges: worsens the current store pattern.
- Use a layout engine for routing: overkill for parallel offsets.

---

## R-013: Verification Strategy

**Decision**: Add unit tests for payload-family mapping, contrast-token parsing, clipboard fragment remapping, parallel grouping/offset, bulk selection deletion with one-step undo, and selection reducers; component tests with Testing Library for the context menu (keyboard, disabled states, selection-change close), edge properties and normal-mode condition/label updates, reconnection, legend, port-focus tooltip, theme toggle/first paint, and next-run notice; an automated token contrast script; and the existing Electron smoke test for regression. Manual visual checks cover the full screen inventory, color-blindness simulation, forced-colors, and keyboard-only flows.

**Rationale**: Pure functions carry most of the correctness risk and are cheap to test. Component tests cover focus, disabled states, and notices. The token script catches contrast regressions, while the smoke test ensures the editor still loads and executes.

**Alternatives considered**:
- Only manual testing: insufficient for the many interaction states.
- Full browser E2E for every flow: heavier than needed for this local editor; the existing Electron smoke test covers the critical path.
- Screenshot-only tests: do not verify focus/action semantics or numeric contrast.

---

## R-014: Mini-Map Connection Layer

**Decision**: Replace the built-in node-only `MiniMap` with a small `GraphMiniMap` component that renders node rectangles, connection polylines using the same family color tokens, and a viewport indicator. Use `getNodesBounds` and `getViewportForBounds` to map graph coordinates into the minimap and implement click-to-center/pan. Keep the component presentational and memoized from the enriched edge list.

**Rationale**: `@xyflow/react` 12.12.1's minimap renders nodes only, so the spec's requirement that the connection language remain consistent across the minimap cannot be met by the built-in component. A small custom SVG avoids a hidden inconsistency and also gives the theme tokens a single implementation path.

**Alternatives considered**:
- Keep the built-in minimap and accept that edges are invisible there: leaves a listed surface unexplained and risks an implicit exception to FR-044.
- Overlay edges on the built-in minimap by guessing its internal transform: fragile across library updates and hard to align.
- Add a second minimap just for connections: redundant and visually confusing.
- Drop the minimap entirely: removes an existing navigation affordance.

---

## R-015: No Per-Item Color Overrides

**Decision**: Support no user-defined color overrides for nodes or connections. All node, connection, status, and surface colors come from the theme token set; forced-colors mode may substitute system colors. If a fixed token or registry color fails contrast, correct the palette or label treatment rather than accepting a local override. Do not add color fields, pickers, or override state to the graph model.

**Rationale**: Connection color is a semantic signal for payload family. A per-item override would let a user erase that meaning or create an unreadable connection. Theme-level tokens keep light/dark/forced-colors consistent and make contrast auditable in one place.

**Alternatives considered**:
- Node-only overrides: tempting because node colors exist in the registry, but the clarified scope removes all user overrides; fixed registry colors are corrected at the palette level.
- Both node and connection overrides: conflicts with the connection family language and creates a second contrast source.
- Connection-only overrides: worst case; breaks family identification while leaving node labels unaffected.

---

## R-016: Testing-Stack Alignment

**Decision**: Use the repository's existing package-level runners: Vitest 1.2 + Testing Library for the frontend, and Jest for shared/CLI/graph-executor. This feature uses only the frontend Vitest suite. The constitution records the same split, so no second runner and no test-framework migration are introduced.

**Rationale**: The repository already has frontend Vitest and Jest in the other packages. Reusing each package's existing runner keeps commands, configuration, and CI behavior stable; the constitution now matches the actual package split.

**Alternatives considered**:
- Introduce Jest in the frontend alongside Vitest: two runners, duplicated configuration, and inconsistent test commands.
- Migrate the whole frontend suite to Jest in this feature: scope explosion and risk to existing tests.
- Add a second runner only for this feature: rejected; it would violate the monorepo test split without improving coverage.

---

## R-017: Fan-out Lexical Scope and Tag-Based Membership

**Decision**: Treat a fan-out group as a lexical closure. At expansion, capture a frozen, deep-copied `GroupScopeSnapshot` of the outer variables/pre-expansion outputs and graph global config, and provide it read-only to every copy. The snapshot exposes flattened variables (last write wins) plus a namespaced `scope.<nodeId>.<portId>` map that wins on collisions. Membership is the group tag, not reachability; tagged source/constant nodes (`text-input`) are valid members, and a disconnected tagged node produces a warning rather than rejecting the group. The `array-fanout` controller declares a unique group name and is never a member.

**Rationale**: Users think “tag the nodes I want duplicated” and “the copy can see the task context,” not “prove reachability from the item edge.” A frozen snapshot gives deterministic copies without leaking writes; allowing constants makes static prompts natural. Keeping a warning for disconnected tags preserves a useful sanity check without blocking the obvious graph.

**Alternatives considered**:
- Keep reachability-only membership: rejects constants and forces config-only prompts; rejected as unintuitive.
- Live outer state inside copies: nondeterministic and prone to cross-copy interference; rejected.
- Snapshot only, no constants: forces every constant into config; rejected.

---

## R-018: Explicit Loop Edges

**Decision**: Add `GraphEdge.loop` (forward by default). Forward edges participate in static scheduling and success/always cycle detection; loop edges are routable at run time but excluded from both and bounded by loop breakers. When a new connection would close a success/always cycle, the editor offers to create it as a loop edge. Each traversal re-runs the target as a new execution step and counts as one retry of that target; reaching the loop-breaker/budget cap stops the loop with the loop-breaker outcome. Loop edges are visually distinct and can be toggled back to forward with re-validation.

**Rationale**: Decision-driven harness loops need back-routes that are not failures. Treating only `failure`/`retry` conditions as loop-capable forces users to misuse failure outputs. An explicit loop kind keeps the static plan acyclic while preserving runtime routing and the existing loop-breaker guarantees.

**Alternatives considered**:
- Allow all cycles: breaks deterministic scheduling and makes validation meaningless.
- Require a separate loop node: more indirection and a worse mental model than an edge property.
- Keep failure-only loops: the limitation that triggered this change.

---

## R-019: SemIf Decision vs Verification Gate

**Decision**: Split the single Verification node into `semif` (SemIf Decision) and `verification` (Verification Gate). The Decision has one question and 2–16 options, no correct option/threshold, and exposes per-option handles plus `confidence`, `error`, and `always`; it has no correctness success/failure. A valid selection routes one option; low confidence emits `error` but still routes; unavailable/timeout/invalid answer marks the node failed, emits `error`, and routes nothing, so the element enters the fan-out failure aggregate. The Gate retains correct-option ratio success/failure, confidence/error/always, and option handles. Existing gates keep behavior. A direction/weighted gate is deferred.

**Rationale**: Routing and grading are different jobs. Conflating them makes users set a “correct” answer just to branch and makes low confidence look like a wrong answer. Splitting the nodes gives a clean router and a clean gate while preserving compatibility.

**Alternatives considered**:
- One node with a mode toggle: fewer node types but a more complex editor and implicit semantics; rejected in favor of explicit types.
- Router only: loses the existing gate and tests; rejected.
- Direction/weighted gate in the same release: more schema/editor work; deferred.

---

## R-020: Backend Parity for the Desktop Run Path

**Decision**: Implement the TypeScript semantics first, then port the schema, ports, executor, and node simulators to the Python backend as an explicit Phase N. The desktop Run path must exercise the same snapshot, membership, auto-tag persistence, loop-edge routing, group result, and SemIf Decision semantics before the feature is called complete.

**Rationale**: The desktop Run uses the Python daemon. Leaving the backend generic would make the validated graph behave differently from the editor's model. A planned parity phase is more honest than claiming the feature works end-to-end when only the test engine implements it.

**Alternatives considered**:
- Ship TypeScript-only and document the gap: rejected; the user-visible Run would not match the graph.
- Route desktop Run through the TypeScript executor: a larger architecture change (process/transport) than a parity port.
- Add protocol messages for the new semantics: unnecessary; existing message shapes carry logs, outputs, and errors.
