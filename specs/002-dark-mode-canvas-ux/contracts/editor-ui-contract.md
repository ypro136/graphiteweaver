# Editor UI Contract: Theme, Context Actions, and Connections

**Feature**: `002-dark-mode-canvas-ux` | **Date**: 2026-11-28

This contract defines the user-visible behavior the frontend must present. Implementation internals may vary, but these states, labels, action availability, and visual mappings are acceptance-testable.

## 1. Theme Contract

### Preference

| Item | Contract |
|------|----------|
| Storage key | `harness-theme` |
| Values | `system`, `light`, `dark` |
| Default | `system` when absent or invalid |
| Persistence | Survives application restart |
| Source | Renderer-local preference; `CliConfig.theme` is CLI-only and is not wired to the editor in this release |
| Control location | Header, always visible; three keyboard-reachable choices with `aria-pressed` |
| Applied state | `<html class="dark">` when dark, `data-theme="light\|dark"`, `style.colorScheme="light\|dark"` |

### First paint

1. The inline bootstrap in `index.html` reads the saved mode and the OS preference before React mounts.
2. The document already has the correct class/`data-theme` on the first painted frame.
3. Electron creates the window hidden, sets a matching native background, and shows it on `ready-to-show`.
4. No request to the daemon is required to choose the initial theme.

### Theme change

- Light/Dark/System changes apply to the entire application without reload.
- `system` listens to `prefers-color-scheme` changes and updates live.
- `color-scheme` is set so native scrollbars, form controls, and select menus match.
- Theme changes do not alter graph data, selection, clipboard contents, or the current run.

### Contrast

| Element | Minimum |
|---------|---------|
| Normal text | 4.5:1 |
| Large text | 3:1 |
| Borders, focus rings, icons, status shapes, connection strokes and markers | 3:1 |
| Condition badge text | 4.5:1 |
| Connection family colors against canvas/card | 3:1 in both themes |

- Status, selection, errors, and connection states also use an icon, outline, pattern, or text.
- No per-item color overrides are available for nodes or connections. If a fixed token/registry color fails contrast, correct the palette or label treatment rather than adding a local override.
- In forced-colors mode the operating system supplies colors; the no-override rule still applies.
- Hard-coded light-only color utilities are not permitted in themed surfaces.

## 2. Selection Contract

| Interaction | Result |
|-------------|--------|
| Click node/connection | Select it; make it the primary properties item |
| Command/Ctrl+click | Add/remove item from the selection |
| Shift+drag empty canvas | Marquee-select nodes; connections whose endpoints are both selected join the mixed selection |
| Command/Ctrl+A | Select all nodes and connections |
| Click empty canvas | Clear selection |
| Escape | Close menu first; otherwise clear selection |
| Right-click unselected item | Select that item, replacing the previous selection |
| Right-click selected item | Preserve the current selection and open the multi-selection menu |
| Delete/Backspace | Delete selected nodes, selected connections, and all incident connections; clear the selection after the action |

- Selected nodes have a visible ring; selected connections have a wider halo and enlarged endpoints.
- The properties panel shows the primary node or connection. For a mixed multi-selection, the context menu exposes bulk actions.
- Undo/redo restores selection flags; a primary ID that no longer exists is cleared.

## 3. Context Menu Contract

### Targets and actions

| Target | Actions in order | Notes |
|--------|------------------|-------|
| Empty canvas | Paste, Select all | Paste at pointer; disabled if clipboard empty or run active |
| Node | Copy, Duplicate, Delete | Duplicate creates an offset copy |
| Connection | Edit connection, Delete connection | Edit opens the properties panel |
| Multi-selection | Copy, Duplicate, Delete | Applies to all selected nodes/connections |
| No selection | Paste, Select all | Canvas menu only |

### Availability

| State | Copy | Paste | Duplicate | Delete | Reconnect | Edit condition/label |
|-------|------|-------|-----------|--------|-----------|----------------------|
| Idle | Yes, if selected | Yes, if fragment exists | Yes, if selected | Yes, if selected | Yes | Yes |
| Running/paused | Yes | No | No | No | No | Yes, with notice |
| No selection | No | Canvas only | No | No | No | No |
| No clipboard | — | No | — | — | — | — |

- Disabled items use `aria-disabled="true"`, remain focusable for explanation, and expose a reason to assistive technology.
- Applicable keyboard shortcuts are shown next to the corresponding menu item.

### Keyboard and dismissal

- Shift+F10 or the Context Menu key opens the menu for the focused/primary item; on empty canvas it opens at the canvas center.
- Up/Down/Home/End move focus; Enter/Space invoke; Escape dismisses.
- The menu is clamped to the viewport, flips near edges, and never renders off-screen.
- Outside pointer-down, Escape, selection change, or action invocation closes it.
- Focus returns to the invoking element or the canvas.

## 4. Clipboard Contract

The fragment shape is defined in [`clipboard-fragment.schema.json`](clipboard-fragment.schema.json).

### Copy

- Includes selected nodes and every connection whose two endpoints are selected.
- Excludes connections with only one endpoint in the selection; their count is reported.
- Preserves node configuration, labels, relative positions, connection condition, label, handles, and raw `dataType`.
- Strips transient React Flow fields (`selected`, `dragging`, `measured`, width/height/positionAbsolute).
- Reports "N nodes, M connections copied" and any dropped items.

### Paste

- Creates new node/edge identities and remaps endpoints.
- Remaps internal `dependsOn` and `subgraphId` references; drops external references and reports the count.
- Offsets the fragment diagonally from the original; repeated paste offsets again.
- Selects the pasted items and pushes one history entry.
- Skips unknown node types and incompatible connections with a report; never creates an invalid graph.
- Works across graphs/projects in the same session; the fragment is not written to the OS clipboard.
- Disabled while a run is active; copy remains available.

### Duplicate

- Equivalent to copy followed by paste for the current selection, including fidelity, offset, selection, and one-step undo.

## 5. Connection Presentation Contract

### Family mapping (derived from the source output port)

| Family | Port type | Color token | Marker | Line | Form label |
|--------|-----------|-------------|--------|------|------------|
| Text | `string` | `--connection-text` | Filled circle | Solid | Single value |
| Numeric | `number` | `--connection-numeric` | Filled square | Solid | Single value |
| Structured | `object` | `--connection-structured` | Diamond | Double solid | Structured object |
| Collection | `array` | `--connection-collection` | Stacked bars | Dashed | Collection |
| Unknown | missing/other | `--connection-unknown` | Hollow ring | Dash-dot | Unknown |

- The raw port type remains `GraphEdge.dataType`; the family is presentation-only.
- Legacy edges without `dataType` infer the family from the source port; otherwise they use unknown.
- `saveGraph` backfills `dataType` from the source port when known.
- Colors are theme-specific; the same token names are used in light and dark.
- The marker is visible at the target end; the line treatment reinforces the family without relying on color.

### Condition badges

| Condition | Glyph | Text shown | Access rule |
|-----------|-------|------------|-------------|
| success | ✓ | success | Never color-only |
| failure | ✗ | failure | Never color-only |
| retry | ⟳ | retry | Never color-only |
| always | → | always | Never color-only |

- A condition badge is persistent and separate from the optional user label.
- During an active run, execution animation or glow overlays the base family treatment; it does not replace it.
- The properties view and tooltip spell out the condition word, not only the glyph.

### Parallel connections

- Connections sharing `(source, target, sourceHandle, targetHandle)` are offset into separate visible paths.
- Offsets are deterministic for stable edge IDs.
- The offset is capped; additional edges share a bucket.
- When a bucket is shared, repeated clicks cycle through its connections with a visible selected halo.
- A self-connection renders as a visible loop and remains selectable, editable, and deletable when ports are compatible.

### Tooltips

Hovering or focusing a connection or port shows:

- Source node label and output port name.
- Target node label and input port name.
- Payload family and form (for example, "Text — single value").
- Decision condition and optional label.

Port focus uses the same `PortDescriptor` data as the properties view; native `title` text alone is not sufficient. Equivalent information is available in the properties view for keyboard users.

### Mini-map

- The mini-map renders node rectangles and connection polylines using the same family colors as the canvas.
- It is not a node-only surface; connection colors remain consistent with the legend and properties view.
- Click-to-center and theme contrast behavior match the canvas.

## 6. Connection Editing Contract

### Properties view for a selected connection

- Source node label + output port name.
- Target node label + input port name.
- Payload family, form, and condition.
- Editable condition: success, failure, retry, always.
- Editable optional label; empty label is valid.
- Delete action with a clear label.
- "Applies to next run" notice label while a run is active.

### Normal and active-run edit behavior

- Normal mode: changing condition or label updates the selected connection immediately, re-renders the canvas, pushes one history entry, and persists through the existing save path.
- Active run: condition/label changes are staged for the next run, display the persistent notice, and do not alter the active run or its displayed path.
- Clearing the optional label is a valid edit and is persisted as an empty/absent label.
- Undo restores the previous condition/label and its prior persisted state.

### Reconnection

- Drag either endpoint to a compatible port; validate with the shared `TypeChecker`.
- Reject incompatible ports, missing ports, and invalid self-connections with a clear reason.
- The original connection remains unchanged after a rejected drop.
- A successful reconnection updates source/target handles, re-derives `dataType`, and is undoable.
- Parallel connections remain allowed; reconnection never merges or silently deletes another connection.

### Validation and persistence

- New connections are validated before creation.
- Invalid existing connections are flagged with a warning and repair guidance; they are not hidden or removed.
- Condition, label, endpoint, and `dataType` changes survive save/reload.
- Migrations are forward-only; no user action is required for legacy graphs.

## 7. Active Run Contract

- "Run active" means status `running` or `paused`.
- Allowed during an active run: select, inspect, copy, edit condition/label.
- Disabled during an active run: paste, duplicate, delete, reconnect, node deletion, structural edits; each disabled action explains why.
- Condition/label edits show a persistent "Applies to next run" notice in the connection properties view and next to the edited control.
- The active run's displayed path, execution log, and snapshot do not change.
- When the run ends or is cancelled, the notice clears and the edit remains staged for the next run.
- Undo removes the pending edit and restores its previous value.

## 8. Legend and Accessibility Contract

- The canvas legend is collapsible and keyboard operable.
- The legend contains:
  - Node types (from `NODE_REGISTRY`).
  - Node statuses (icon + label + color).
  - Connection families (color swatch + marker + line + text label).
  - Condition badges (glyph + word + description).
- Legend content is readable in both themes and does not rely on color alone.
- A single non-color verification matrix covers connection family, marker, line, and condition badges; FR-037 and FR-042 share it and must not diverge.
- Edges are keyboard focusable with accessible names and described-by details.
- Ports expose accessible names/titles with type and form.
- Focus indicators are visible against both element and surface; they are not clipped.
- Any animation respects the user's reduced-motion preference where applicable.

## 9. Typed Port Labels

- Every input and output port on every node shows `Name · type`, for example `Task · string` or `Plan · object`.
- The full type and description are available on hover and keyboard focus, and in the accessible name, so a truncated label never loses its type.
- Port labels are readable in both themes and meet the non-text contrast requirement when rendered as a chip.
- Condition-specific ports keep their condition glyph or name in addition to the type.

## 10. Failure Routing

- Each node type declares whether it can fail. For a node that can fail, every data output `X` exposes the variants `X_success`, `X_failure`, and `X_always`. A node whose result is an aggregate or routing outcome may instead declare an explicit node-level `success`/`failure`/`always` trio, which replaces the per-port variants; `array-fanout` and the Verification node use this form.
- `X_success` carries the port's declared type; `X_failure` carries an `ErrorPayload`; `X_always` carries whichever of the two occurred.
- A failed node emits an `ErrorPayload` on the matching failure variant and nothing on the matching success variant.
- A successful node emits its result on the matching success variant and nothing on the failure variant.
- Every derived `_always` variant emits its matching success payload on success and its matching failure payload on failure. An explicitly declared `always` emits the node's documented outcome record: the aggregate result on success and the aggregate error on failure.
- Nodes declared unable to fail expose only their own data ports, with no condition variants and no explicit trio.
- A forced failure (for example malformed JSON in String → Object) is routed to the failure variant and never thrown.

## 11. Fan-out and Duplication

- The `array-fanout` node accepts an array, declares a **unique group name**, and exposes `item`, `index`, `success`, `failure`, and `always`. The controller is never a group member; a duplicate group name is rejected at save/connect.
- Tagged nodes show a duplication badge naming their group and, once known, the element count.
- The fan-out's single `item` edge is the entry binding: its target node is the entry, its target input receives the element, and that input must match the declared `itemType` exactly (identical type, or `any` on either side) when the connection is made. Zero or multiple `item` edges, an untagged target, or a non-exact-match target input reject the group with a reason. The target is auto-tagged.
- **Membership is the tag, not reachability.** Every node carrying the group tag is copied; tagged constants/source nodes such as `text-input` are valid members. A tagged node disconnected from the entry produces a warning, not a rejection.
- Each copy receives a frozen, deep-copied `GroupScopeSnapshot` of the outer variables/outputs produced before expansion plus graph global config; it exposes flattened variables (last write wins) and a read-only `scope.<nodeId>.<portId>` map that wins on collisions. Local writes do not leak.
- At run time the tagged network executes once per element with `item` and `index` bound, the snapshot, and the tagged constants.
- A maximum concurrency limits simultaneous copies; surplus elements queue.
- An empty array produces zero copies and a successful report.
- After the last element, `success` emits an array of per-element results, `failure` an array of per-element errors, and `always` a summary object with results, errors, and counts. A copy with one terminal unwraps its outputs; multiple terminals key by node id; zero terminals returns an empty result with a warning.
- Only the fan-out's `item` edge is restricted to the group; `index` and the condition ports may connect inside or outside it.
- A connection to a different tagged group is rejected with a reason. Auto-tagging (section 15) makes the intended in-group target belong to the same group instead of rejecting it.
- Per-element failures are reported individually and do not abort independent elements.
- Decision/verification outputs end at a tagged target or the group result/aggregate; a shared outside target must use the group result rather than being implicitly duplicated.

## 12. SemIf Decision and Verification Gate Authoring

The single-question model has two node types.

### `semif` — SemIf Decision (routing)
- One question, 2–16 options, **no correct option and no threshold**.
- Outputs: one handle per option, `confidence`, `error`, `always`. There are **no correctness-based `success`/`failure` handles**.
- A valid selection emits exactly one option handle with the annotated incoming payload, emits `confidence`, and emits `always`.
- Low confidence emits `error` (`low-confidence`) and **still routes** the selected option.
- Unavailable/timeout/invalid answer emits `error` (`semif-unavailable`/`invalid-answer`), marks the node failed, routes nothing, and places the element in the fan-out failure aggregate.
- Existing option-id rules apply: system-generated immutable ids, editable labels, handles preserved on label changes, confirmation and undo on option removal.
- Phase 1 selection is deterministic and logged as simulated; Phase 2 may use a local SemIf/Jev-style decision model.

### `verification` — Verification Gate (checking)
- One question, 2–16 options, an optional correct option, and a success threshold expressed as a required ratio of correct answers.
- Outputs: one handle per option, `success`, `failure`, `always`, `confidence`, `error`.
- A run selects exactly one option, emits the incoming payload (including an upstream error payload) on that option's handle, emits `confidence`, and sets `success`/`failure` from the correct-option ratio against the threshold.
- The explicit trio is documented as: `success` carries the received input annotated with the selected answer and confidence; `failure` carries an `ErrorPayload`; `always` carries the annotated record when a score exists and the `ErrorPayload` otherwise.
- One `error` handle carries `missing-correct-option` (no correct option configured; `success`/`failure` stay silent) and `low-confidence` (confidence below `minConfidence`; `success`/`failure` still reflect the ratio). Low confidence never forces `failure`.
- Existing graphs with a correct option keep Gate behavior without migration.

### Both
- Each option id is system-generated and immutable and becomes an output handle; labels are editable and a label change keeps the handle. Reserved ids are the handles each node type exposes (`success`, `failure`, `always`, `confidence`, `error` for the Gate; `always`, `confidence`, `error` for the Decision) and are never valid option ids.
- Removing an option with connections requires confirmation, removes one handle and its edges, and is reported.
- The palette, labels, node bodies, and editors distinguish Decision from Gate. The Decision editor has no correct radio or threshold; the Gate editor keeps both.

## 13. Inline Configuration

- Inline configuration is expanded by default on every node.
- It remains collapsible per node and never pushes the node wider than its ports require.
- Decorative fields that do not affect execution are absent.

## 14. Fan-out Scope and Constants

- A pre-expansion text/constant node tagged into the group is copied per element and its value is available to that copy.
- The outer snapshot is captured at expansion and frozen; the UI exposes a scope panel listing captured flattened keys, namespaced `scope.<nodeId>.<portId>` entries, and constants on the fan-out.
- Flattened keys use last-write-wins; explicit namespaced access wins over a colliding flattened key.
- Outer writes during the run are not visible inside already-started copies.
- A snapshot size limit or explicit scope subset is reported when it prevents a copy.

## 15. Auto-Tagging

- Connecting an edge where exactly one endpoint is tagged auto-tags the untagged endpoint with the other endpoint's group, in either direction.
- The `array-fanout` controller is never auto-tagged.
- The item edge auto-tags its target and uses the fan-out's unique group name.
- A duplicate group name is rejected at save/connect with a clear reason.
- Connecting endpoints tagged with different groups is rejected with a clear reason.
- Edge creation and the tag change are one undoable action and produce a visible report/toast.
- Deleting an edge does **not** remove the tag; a separate remove-from-group action is undoable.

## 16. Loop Edges

- Every edge is forward by default; a loop edge is visually distinct.
- When a new connection would close a success/always cycle, the editor offers "make this a loop edge"; the graph then saves and the edge remains routable.
- Loop edges are excluded from static scheduling and cycle rejection but are still routed at run time and bounded by loop breakers/budgets. Each traversal re-runs the target as a new step and counts as one retry of that target; reaching the cap stops the loop with the loop-breaker outcome.
- A loop edge can be toggled back to forward; validation re-runs and may reject the graph if the cycle remains.
- Save/load, undo/redo, and clipboard fragments preserve the loop flag.

## 17. Group Result and Output Boundary

- The per-element result is the output of the copy's terminal tagged nodes: one terminal unwraps its outputs, multiple terminals key by node id, and zero terminals returns an empty result with a warning. The fan-out aggregate exposes `success`, `failure`, and `always`.
- Decision/verification outputs connect to tagged targets (auto-tagged on connect) or to the group result/aggregate.
- A shared target that must run once consumes the aggregate/group result; it is not implicitly duplicated per element.

