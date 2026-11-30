# Data Model: Dark Mode, Canvas Context Actions, and Connection Semantics

**Feature**: `002-dark-mode-canvas-ux` | **Date**: 2026-11-28

This feature adds editor presentation and interaction state. It does not add a persisted graph field: `GraphEdge` already carries `condition`, `dataType`, `label`, `sourceHandle`, and `targetHandle`, and the graph JSON Schema already permits them. No backend, protocol, or checkpoint model changes are required.

## Entity Overview

| Entity | Purpose | Persistence |
|--------|---------|-------------|
| ThemePreference | User's Light/Dark/System choice and the resolved effective theme | `localStorage` key `harness-theme` |
| ThemeTokenSet | Light/dark token values used by Tailwind, canvas, connections, and status states | `globals.css` `:root` and `.dark` |
| Selection | Current primary item and all selected nodes/connections | In-memory graph store; React Flow `selected` flags |
| ClipboardFragment | Self-contained nodes and internal connections copied from a graph | In-memory clipboard store for the session |
| Connection | A directed edge with condition, payload type, visual family, parallel routing metadata, and forward/loop kind | Existing `GraphEdge` plus transient React Flow data |
| PayloadFamily | Mapping from a port type to color, marker, and line treatment | Frontend presentation constant |
| Decision | Branch condition (success/failure/retry/always) shown as a badge | Existing `GraphEdge.condition` |
| PendingNextRunEdit | Condition/label change staged while a run is active | In-memory editor state until applied |
| ContextMenuState | Open menu target, selection snapshot, position, and action availability | In-memory UI store |
| LegendEntry | Human-readable explanation of a family/status/condition | Presentation data derived from constants |
| ParallelGroup | Deterministic grouping and offset/bucket assignment for connections sharing endpoints | Derived at render time |
| GroupScopeSnapshot | Frozen, deep-copied outer variables/config visible read-only in each fan-out copy | In-memory run state |
| AutoTagRule | Connect-time rule that tags an untagged endpoint into the other endpoint's group | In-memory editor behavior; tag persists on the node |
| LoopEdge | A routable edge excluded from static scheduling and success/always cycle checks | `GraphEdge.loop` |
| SemIfDecision | Question/options router with per-option handles, confidence, error, and always; no correctness success/failure | Node config + dynamic ports |
| VerificationGate | Question/options checker with correct option, threshold, ratio success/failure, confidence, error, and always | Node config + dynamic ports |
| GroupResult | Per-element terminal outputs plus the fan-out aggregate results/errors/counts | Derived at render/run time |

## ThemePreference

| Field | Type | Rules |
|-------|------|-------|
| `mode` | `'system' \| 'light' \| 'dark'` | Default `system`; persisted; invalid values reset to `system` |
| `effectiveTheme` | `'light' \| 'dark'` | Derived from `mode` and `prefers-color-scheme`; never persisted as user intent |
| `storageKey` | `'harness-theme'` | Single renderer-local key; `CliConfig.theme` is CLI-only and no project/global editor sync occurs in this release |
| `source` | `'system' \| 'user'` | `user` once the user chooses a mode; used to explain why a theme is active |

**Validation and lifecycle**:
- On startup, the inline bootstrap reads `harness-theme`; if absent or invalid, use `system`.
- `system` reacts to `matchMedia('(prefers-color-scheme: dark)')` changes; explicit modes ignore OS changes.
- Applying a theme writes the `dark` class, `data-theme`, and `style.colorScheme` on `document.documentElement`.
- `index.html` applies the theme before React mounts; Electron shows the window only after the renderer is ready.

## ThemeTokenSet

| Field | Type | Rules |
|-------|------|-------|
| `background`, `foreground` | HSL triplet | Normal text contrast ≥ 4.5:1 |
| `card`, `popover`, `muted`, `accent`, `secondary` | HSL triplet | Surfaces and states; paired foregrounds |
| `mutedForeground`, `primaryForeground`, `destructiveForeground` | HSL triplet | Paired with the corresponding surface |
| `border`, `input`, `ring` | HSL triplet | Non-text contrast ≥ 3:1 against adjacent surfaces |
| `connectionText`, `connectionNumeric`, `connectionStructured`, `connectionCollection`, `connectionUnknown` | HSL triplet | Stroke/marker contrast ≥ 3:1 against canvas/card in both themes |
| `conditionBadgeBackground`, `conditionBadgeForeground` | HSL triplet | Condition badge text ≥ 4.5:1 |
| `statusIdle`, `statusQueued`, `statusRunning`, `statusCompleted`, `statusFailed`, `statusWaiting`, `statusRetrying`, `statusSkipped` | HSL triplet | Status shapes/icons ≥ 3:1; always paired with an icon or text |
| `canvasGrid`, `canvasSelection`, `canvasMinimap` | HSL triplet | Canvas-specific surfaces and patterns |

**Validation**:
- The contrast script checks every declared pair; a below-threshold result fails the build/test gate.
- Connection colors are theme-specific and must not be reused as the sole condition signal.
- No per-item color overrides are supported for nodes or connections. A fixed token or registry color that fails contrast is corrected at the palette level or with label treatment; forced-colors mode may substitute system colors.
- Theme changes, including forced-colors mode, never create a second per-item color source.

## Selection

| Field | Type | Rules |
|-------|------|-------|
| `selectedNodeIds` | string[] | Derived from React Flow node `selected` flags |
| `selectedEdgeIds` | string[] | Derived from React Flow edge `selected` flags |
| `primaryId` | string \| null | The item shown in the properties panel |
| `primaryType` | `'node' \| 'edge' \| null` | Must agree with `primaryId` |
| `anchorId` | string \| null | Optional shift-click anchor |

**Relationships**:
- A mixed selection can contain nodes and connections.
- Selecting a connection clears the primary node; selecting a node clears the primary connection.
- Copying includes selected nodes and every connection whose endpoints are both selected.
- Deleting includes selected nodes, selected connections, and every connection incident to a selected node.
- Undo/redo restores selection flags; a primary ID that no longer exists is cleared.

**Transitions**:
1. Empty → single click selects one item.
2. Single → multi via Command/Ctrl+click or Shift+drag marquee.
3. Multi → single by clicking an unmodified item.
4. Any → empty by clicking empty canvas, pressing Escape, or deleting the selection.
5. Right-click on an unselected item selects it first; right-click on a selected item preserves the group.

## ClipboardFragment

| Field | Type | Rules |
|-------|------|-------|
| `version` | `1` | Required for future compatibility |
| `sourceGraphId` | string | Recorded for diagnostics; never used to link graphs |
| `nodes` | FragmentNode[] | Each has `id`, `type`, `position`, `data`; transient React Flow fields removed |
| `edges` | FragmentEdge[] | Only edges whose two endpoints are copied; includes condition, label, handles, and dataType |
| `counts.nodes` | number | Number of copied nodes |
| `counts.edges` | number | Number of copied connections |
| `counts.droppedEdges` | number | Connections excluded because one endpoint was outside the selection |
| `counts.droppedReferences` | number | Internal node references dropped because their target was outside the selection |
| `origin` | `{ x, y }` | Top-left of the copied fragment; used to preserve relative placement |

**Validation and paste rules**:
- Node IDs and edge IDs are unique within the fragment; paste creates new IDs.
- Connections reference only nodes in the fragment; external connections are excluded.
- `data.dependsOn` and `data.subgraphId` are remapped when their target is copied and dropped when it is not; dropped counts are reported.
- Node types are validated against `NODE_REGISTRY`; unknown types are skipped with a report.
- Handle compatibility is validated with the shared `TypeChecker`; incompatible connections are skipped with a report.
- Unsupported condition values fall back to `success` with a warning, or the edge is skipped if it cannot be made valid.
- Pasting never mutates the clipboard; repeated paste creates independent copies with a new diagonal offset.
- The full persisted shape is defined in `contracts/clipboard-fragment.schema.json`.

## Connection

A connection is an existing `GraphEdge` with presentation metadata derived at render time.

| Field | Type | Source | Rules |
|-------|------|--------|-------|
| `id` | string | GraphEdge | Unique within graph |
| `source`, `target` | string | GraphEdge | Must reference existing nodes |
| `sourceHandle`, `targetHandle` | string \| undefined | GraphEdge | Must exist on the node type when specified |
| `condition` | `'success' \| 'failure' \| 'retry' \| 'always'` | GraphEdge | Decision badge; defaults to `success` |
| `loop` | boolean | GraphEdge | False by default. Forward edges participate in scheduling and success/always cycle checks; loop edges are routable but excluded from both and bounded by loop breakers |
| `dataType` | string \| undefined | GraphEdge | Raw source port type (`string`, `number`, `object`, `array`, or custom); inferred/backfilled when possible |
| `label` | string \| undefined | GraphEdge | Optional user label; shown separately from the condition badge |
| `animated` | boolean | GraphEdge/React Flow | Execution emphasis; overlays base style |
| `payloadFamily` | `'text' \| 'numeric' \| 'structured' \| 'collection' \| 'unknown'` | Derived | Never persisted separately |
| `form` | `'value' \| 'structured' \| 'collection' \| 'unknown'` | Derived | Drives line treatment |
| `parallelGroup` | string | Derived | `source|target|sourceHandle|targetHandle` |
| `parallelOffset` | number | Derived | Stable perpendicular offset; 0 for a single edge |
| `parallelBucket` | number | Derived | Shared bucket after the offset cap |
| `runActive` | boolean | Derived | Controls destructive-action availability |

**Validation**:
- Source and target exist; handles exist; `TypeChecker` compatibility passes for creation and reconnection.
- Self-connections are allowed only when their ports are compatible and render as a visible loop.
- Multiple connections between the same nodes are allowed; differing conditions, handles, or payloads are distinct.
- `dataType` is derived from the source port; if unavailable, the connection uses the unknown family.
- A legacy edge without `dataType` remains visible, selectable, editable, and is backfilled on save when its source port is known.
- Deleting a node removes every incident connection in the same undoable action.
- A normal-mode condition or label edit updates the connection immediately, re-renders the canvas, and pushes one history entry; persistence uses the existing `saveGraph` path. The active-run path is `PendingNextRunEdit`, not this normal edit path.

## PayloadFamily and Decision

| Family | Port type(s) | Color token | Marker | Line | Form |
|--------|--------------|-------------|--------|------|------|
| `text` | `string` | `--connection-text` | filled circle | solid | value |
| `numeric` | `number` | `--connection-numeric` | filled square | solid | value |
| `structured` | `object` | `--connection-structured` | diamond | double solid | structured |
| `collection` | `array` | `--connection-collection` | stacked bars | dashed | collection |
| `unknown` | anything else | `--connection-unknown` | hollow ring | dash-dot | unknown |

| Condition | Badge glyph | Accessible text | Notes |
|-----------|-------------|-----------------|-------|
| `success` | `✓` | success | Default new connection |
| `failure` | `✗` | failure | Failure branch |
| `retry` | `⟳` | retry | Retry branch |
| `always` | `→` | always | Unconditional branch |

**Rules**:
- Color and marker identify payload family; the condition badge identifies the decision.
- Condition meaning is never conveyed by color alone.
- The same family/condition tokens are used on the canvas, in the legend, in tooltips, and in the properties view.
- Status state uses icons/text/outline in addition to color.

## PendingNextRunEdit

| Field | Type | Rules |
|-------|------|-------|
| `edgeId` | string | Existing connection |
| `field` | `'condition' \| 'label'` | The only editable fields while a run is active |
| `previousValue` | string \| undefined | Used for undo/inspection |
| `nextValue` | string \| undefined | Staged for the next run |
| `runId` | string \| null | Active run that must remain untouched |
| `noticeVisible` | boolean | Persistent while a run is active |

**Transitions**:
1. No run → edit applies immediately to the editor and graph state.
2. Active run → edit updates the editor, shows "Applies to next run", and does not alter the run snapshot.
3. Run ends/cancels → notice clears; the edit remains staged for the next run.
4. Undo → removes the pending edit and restores the previous value; the notice updates or clears.

## ContextMenuState

| Field | Type | Rules |
|-------|------|-------|
| `isOpen` | boolean | One menu at a time |
| `target` | `'canvas' \| 'node' \| 'edge' \| 'selection'` | Determines the action set |
| `targetIds` | string[] | Snapshot at open time; re-read selection if it changes |
| `position` | `{ x, y }` | Fixed screen coordinates; clamped to the viewport |
| `runActive` | boolean | Disables structural actions |
| `returnFocusTo` | HTMLElement \| null | Focus target after dismissal |

**Action availability**:
- `Copy` requires a non-empty selection.
- `Paste` requires a non-empty clipboard and no active run.
- `Duplicate`/`Delete` require selection and no active run.
- `Edit connection` requires one selected edge.
- `Select all` is always available.
- Disabled items use `aria-disabled` and a reason accessible to assistive technology, not only a tooltip.
- Applicable keyboard shortcuts are displayed next to menu items.
- The menu closes on selection change as well as outside pointer-down, Escape, and action invocation.

## PortDescriptor

| Field | Type | Rules |
|-------|------|-------|
| `nodeId` | string | Owning node |
| `portId` | string | Handle ID from `NODE_PORTS` |
| `direction` | `'input' \| 'output'` | Determines source/target role |
| `name` | string | Human-readable port name |
| `type` | string | Raw port type (`string`, `number`, `object`, `array`, custom) |
| `form` | `'value' \| 'structured' \| 'collection' \| 'unknown'` | Derived from type |
| `description` | string \| undefined | Optional port description |

**Rules**:
- Port descriptors are derived from `NODE_PORTS` and `edge-metadata`; they are not persisted separately.
- The properties view and the port-focus tooltip use the same descriptor, so keyboard and pointer users see identical endpoint/type/form information.
- A missing or unknown port renders the unknown family/metadata rather than hiding the port.

## ParallelGroup

| Field | Type | Rules |
|-------|------|-------|
| `groupKey` | string | Endpoint + handle tuple; stable across renders |
| `index` | number | Stable order sorted by edge ID |
| `count` | number | Number of connections in the group |
| `offset` | number | `(index - (count - 1) / 2) * step`, capped |
| `bucket` | number | Shared offset bucket after the cap |

**Rules**:
- A single connection has offset 0.
- The path is offset perpendicular to the source/target direction.
- Reordering edges never changes an edge's offset while its ID and group remain stable.
- When several connections share a bucket, repeated clicks select the next one in that bucket; the selected connection gets a visible halo.

## State Transitions

```text
Theme: system/light/dark -> effective light|dark -> applied to document
Selection: empty -> single -> multi -> cleared
Clipboard: empty -> copied -> pasted (repeatable) -> replaced/cleared
Connection: created -> selected -> condition/label edited -> reconnected -> deleted
Legacy connection: loaded (unknown) -> inferred at render -> backfilled on save
Active run edit: no run -> immediate -> run starts -> pending -> run ends -> applied next run
Parallel group: derived per render -> stable offset -> bucket cycle when dense
```

## Invariants

1. No connection exists without two existing endpoint nodes.
2. No persisted graph becomes invalid because of copy/paste or connection edits.
3. No active execution is altered by editor-only changes.
4. Every selected node/connection can be inspected in either theme.
5. Every connection family and condition remains distinguishable without color.
6. Every destructive action is undoable in one step per user action.
7. Unknown/legacy data is surfaced, never silently discarded.
8. Theme changes do not change graph data, selection, or clipboard contents.
9. No per-item color overrides exist; all colors come from theme tokens, except forced-colors system colors.
10. A port-focus tooltip and the properties view expose the same port descriptor.

## Continuation Entities

### ErrorPayload

| Field | Type | Rules |
|-------|------|-------|
| `nodeId` | string | The node that failed |
| `message` | string | Human-readable failure reason |
| `timestamp` | number | Epoch milliseconds |
| `details` | Record<string, unknown> \| undefined | Optional structured context |

Rules:
- Emitted only on a node's `failure` output; never alongside a success payload.
- Also emitted on `always` when the node failed, replacing the success payload for that outcome.

### Condition Outputs

| Form | Shape | Rules |
|------|-------|-------|
| Derived (default) | For each data output `X`: `X_success`, `X_failure`, `X_always` | `X_success` carries `X`'s declared type; `X_failure` carries an `ErrorPayload`; `X_always` carries either |
| Explicit (aggregate or routing result) | Node-level `success`, `failure`, `always` | Replaces the derived variants; the node documents each payload; `failure` carries an `ErrorPayload` or a documented aggregate error containing one; `always` carries the documented outcome record |

Rules:
- A node type declares `canFail`. When false it exposes only its data ports, with no condition variants and no explicit trio.
- `array-fanout` and the Verification node use the explicit form; other failing nodes use the derived form.

### TextInputValue

| Field | Type | Rules |
|-------|------|-------|
| `text` | string | The single editable value; defaults to an empty string |

Rules: the `text-input` node has no inputs and exactly one `text` (string) output.

### AppendStep

| Field | Type | Rules |
|-------|------|-------|
| `first` | string | Receiving text |
| `second` | string | Text appended after the first |
| `separator` | string | Default empty string |

Rules: the `text-append` node has two string inputs and one string output; the result is `first + separator + second`; it is a total node and has no failure output.

### FanoutGroup and NodeInstanceTag

| Field | Type | Rules |
|-------|------|-------|
| `GraphNode.fanoutGroup` | string \| undefined | Optional tag naming the array-fanout group this node belongs to |
| `itemType` | `string` \| `number` \| `object` \| `array` \| `any` | Declared on the `array-fanout` node; the `item` output carries this type, and its single edge's target input must match exactly — identical type or `any` on either side; permissive string/number compatibility does not apply |
| item edge | derived from the graph | The single edge leaving `item`; its target node is the group entry, and its target input receives the array element |
| group max concurrency | number | Configured on the `array-fanout` node; surplus elements queue |
| element count | number | Known at run time; shown on the duplication badge once known |

Rules:
- Membership is the set of nodes carrying the tag. Reachability from the `item` target is not required; a tagged node that is disconnected from the entry produces a warning, not a rejection.
- Tagged source/constant nodes with no inputs (`text-input`) are valid members and are copied per element.
- The `array-fanout` controller declares a **group name** used by the item binding and auto-tagging; the controller itself is never a member. An empty name is derived from a tagged target or generated as a stable name. Group names MUST be unique per graph; a duplicate is rejected at save/connect.
- At most one group per node in this release; nesting is rejected with a reason.
- The `item` output must have exactly one edge into a tagged node. Zero edges, more than one edge, an untagged target, or a target input incompatible with `itemType` rejects the group with a reason.
- `index` and the fan-out's condition ports may connect inside or outside the group; only `item` is restricted.
- Auto-tagging: connecting an edge where exactly one endpoint is tagged tags the untagged endpoint with the same group, in either direction, except for the fan-out controller. The edge plus tag is one undoable action. Group mismatches are rejected.
- Deleting an edge does not remove a tag; an explicit remove-from-group action exists and is undoable.
- A tagged node may not connect to a node tagged with a different group; the connection is rejected with a reason.
- Each copy receives a frozen `GroupScopeSnapshot`; local writes do not leak to the outer run or other copies.
- The tag survives copy/paste and save/load because it is part of node data.
- Aggregate outputs after the last element: `success` carries an array of per-element results, `failure` an array of per-element errors, and `always` a summary object with results, errors, and succeeded/failed/total counts. Terminal tagged-node outputs form the group result.

### DynamicPortSet

| Field | Type | Rules |
|-------|------|-------|
| `GraphNode.dynamicPorts.outputs` | PortDefinition[] | Supplementary instance-level outputs, merged after registry ports |
| reserved ids | `success`, `failure`, `always`, `confidence`, `error` | May not be used by an option id |

Rules:
- Derived from configuration (SemIf Decision or Verification Gate option handles) and persisted on the node so handles are stable across reload.
- Merging is additive: registry ports always remain available.
- Removing a derived port removes its edges only after confirmation and as one undoable action.

### VerificationQuestion and VerificationOption

A `semif` or `verification` node represents **exactly one** question. A multi-question check is built by wiring several nodes. `semif` uses the question/options for routing (no correct option); `verification` uses them for correctness scoring (optional correct option + threshold).

| Field | Type | Rules |
|-------|------|-------|
| `inputs.errors` | any | Accepts an upstream error payload (array or object); passed through |
| `inputs.context` | string | State/context forwarded to the decision model |
| `question.id` | string | Stable, unique within the node |
| `question.prompt` | string | The question/criterion text sent to the decision model |
| `question.options` | Option[] | Ordered; 2–16 entries (SemIf/Jev choice limit); at least 2 to score |
| `Option.id` | string | System-generated and immutable; becomes an output handle; cannot collide with reserved ids |
| `Option.label` | string | Editable display text and the option name sent to the model; editing it does not change the handle |
| `correctOptionId` | string \| undefined | Optional; enables the correct-answer ratio |
| `threshold` | number | 0..1; required ratio of correct selections to succeed |
| `minConfidence` | number | 0..100; default 0 (disabled). Below it, an `error` with cause `low-confidence` is emitted |
| `confidence` | number | 0..100, emitted output; see the model contract below |

Rules:
- One output handle per option, plus `success`, `failure`, `always`, `confidence`, and `error`.
- Exactly one option is selected per run, so exactly one option handle emits.
- Success is decided by the correct-answer ratio against `threshold`.
- With no `correctOptionId`, neither `success` nor `failure` emits; `error` emits `{ cause: 'missing-correct-option' }` and the option handle still emits so routing works.
- A confidence below `minConfidence` emits `{ cause: 'low-confidence', confidence, minConfidence }` on `error` and does not force `failure`.
- The received input (including an upstream error payload) is passed through on the selected option handle, annotated with the selected answer and confidence.
- Deleting an option deletes its handle and edges in one undoable, reported action.

### SemIf Decision vs Verification Gate

The single-question model splits into two node types.

| Aspect | `semif` (SemIf Decision) | `verification` (Verification Gate) |
|--------|--------------------------|------------------------------------|
| Purpose | Route a decision | Check correctness |
| Question/options | 1 question, 2–16 options | 1 question, 2–16 options |
| Correct option | None | Optional; enables the ratio |
| Threshold | None | 0..1 required ratio |
| Outputs | One handle per option, `confidence`, `error`, `always`; **no correctness success/failure** | One handle per option, `success`, `failure`, `always`, `confidence`, `error` |
| Selection | Exactly one option on a valid answer | Exactly one option on a valid answer |
| Success/failure | Absent; routing is the outcome | Ratio against the threshold |
| Low confidence | `error` cause `low-confidence`; selected option still emits | `error` cause `low-confidence`; success/failure still reflect the ratio |
| SemIf unavailable/invalid | `error` cause `semif-unavailable` or `invalid-answer`; no option emits; node marked failed; included in the fan-out failure aggregate | Existing error/failure behavior |
| Existing graphs | New node type | Correct-option graphs keep Gate behavior |
| Reserved ids | `confidence`, `error`, `always` (and no `success`/`failure`) | `success`, `failure`, `always`, `confidence`, `error` |
| Failure declaration | `canFail: false` (no condition trio); explicit `error` for operational failure | `canFail: true` with the explicit trio |

Direction/weighted gates are deferred and must not be emulated by adding a fake correct option to a Decision.

### GroupScopeSnapshot

| Field | Type | Rules |
|-------|------|-------|
| `capturedAt` | number | Epoch ms at fan-out expansion |
| `variables` | Record<string, unknown> | Deep copy of outer execution variables/outputs produced before expansion; flattened keys, last write wins |
| `scope` | Record<nodeId, Record<portId, unknown>> | Read-only namespaced copy of each outer node's output ports; explicit `scope.<nodeId>.<portId>` access takes precedence over a colliding flattened key |
| `globalConfig` | Record<string, unknown> | Deep copy of graph global config |
| `frozen` | true | Read-only inside a copy; local writes stay local |
| `sizeLimit` | number \| undefined | Optional bound; exceeding it reports an error rather than copying unbounded state |

Rules:
- One snapshot is captured per fan-out expansion and cloned per element.
- Outer writes after expansion are not visible inside already-started copies.
- No copy can mutate the outer run or another copy.
- The flattened `variables` map preserves existing input gathering; when two outer nodes share a key, the later write wins. The `scope` map always retains both values by node/port and wins over a colliding flattened key.

### AutoTagRule

| Aspect | Rule |
|--------|------|
| Trigger | Connect/reconnect where exactly one endpoint carries a group tag |
| Direction | Either direction; tagged → untagged or untagged → tagged |
| Exception | The `array-fanout` controller is never tagged |
| Name source | The fan-out's group name for its item edge; otherwise the tagged endpoint's group |
| Group mismatch | Rejected with a clear reason |
| Undo | Edge creation and tag change are one history entry |
| Deletion | Deleting the edge does not remove the tag; remove-from-group is explicit and undoable |
| Reporting | A toast/badge reports the auto-tag |

### LoopEdge

| Aspect | Rule |
|--------|------|
| Field | `GraphEdge.loop: boolean` (default false) |
| Forward edge | Participates in static scheduling and success/always cycle detection |
| Loop edge | Routable at run time, excluded from static scheduling and success/always cycle checks, bounded by loop breakers |
| Runtime | Each traversal re-runs the target as a new execution step and counts as one retry of that target; reaching the retry/budget cap stops the loop with the loop-breaker outcome |
| Creation | When a connection would close a success/always cycle, the editor offers to make it a loop edge |
| Visual | Distinct loop badge/line treatment; togglable back to forward with re-validation |
| Persistence | Save/load, undo/redo, and clipboard fragments preserve the flag |

### GroupResult

| Aspect | Rule |
|--------|------|
| Per-element result | If exactly one terminal tagged node, its outputs directly; if multiple, an object keyed by terminal node id; if none, an empty result plus a warning |
| Aggregate | `success` array of per-element results, `failure` array of per-element errors, `always` summary with results/errors/counts |
| Shared downstream | Consumes the aggregate/group result; not an implicit per-element edge |
| Output boundary | Decision/verification outputs go to tagged targets (auto-tag on connect) or the group result |

### Decision Model Contract (Phase 2, not in this phase)

| Aspect | Rule |
|--------|------|
| Shape | Local SemIf/Jev-style decision model (SemIf, formerly OpenJev, is the open-model equivalent of TypeSafe's Jev) |
| Input | state/context, question (criterion), and 2–16 labeled options |
| Output | selected option id, a probability per option, and a confidence value |
| Confidence | Reported as 0–100 percent in the node output; the underlying model reports 0–1 normalized confidence |
| Availability | Not wired in this phase, together with all other model and API calls |
| Phase 1 substitute | Deterministic selector behind the same contract; the run log states the answer is simulated |
| Decision use | `semif`: selected option routes; no correctness score; confidence/error/always only |
| Gate use | `verification`: selected option plus correct-option ratio, threshold, success/failure, confidence/error/always |

### Additional invariants

11. A failure output carries an ErrorPayload and never a success payload.
12. Every port label exposes both a name and a data type on the canvas, with the full type available on hover and focus.
13. A tagged fan-out node never silently duplicates a node outside its group.
14. A disabled node type found in a saved graph is dropped by a post-load editor action that pushes exactly one history entry; the report names each dropped node, undo restores them to the canvas, and the on-disk graph is untouched until save.
15. Inline configuration is expanded by default and collapsible per node.
16. Exactly one option handle emits per verification run, the confidence output is always present, and every unscoreable or below-minimum-confidence run emits exactly one `error` cause.
17. A node type declares `canFail`; when true it exposes derived `X_success`/`X_failure`/`X_always` variants for every data port `X`, or a documented explicit trio, and when false it exposes only its data ports.
18. A fan-out copy sees a frozen deep copy of the pre-expansion outer scope plus its tagged constants; no copy write leaks outward or across copies.
19. Fan-out membership is the group tag, not reachability; the fan-out controller is never a member, and a disconnected tagged node is a warning.
20. Auto-tagging joins an untagged endpoint to the other endpoint's group in either direction (except the controller); edge plus tag is one undo step, and deleting the edge does not untag.
21. A loop edge is routable but never participates in static scheduling or success/always cycle rejection; loop breakers bound it.
22. A SemIf Decision never emits correctness success/failure; it routes the selected option, emits confidence/always, emits `low-confidence` error while still routing, and emits `semif-unavailable`/`invalid-answer` with no route when it cannot answer.
23. A Verification Gate retains correct-option ratio success/failure and is not converted into a Decision by loading or saving.
24. Decision/verification outputs end at a tagged target or the group result; shared downstream work is an explicit fan-in, never an implicit per-element duplicate.
