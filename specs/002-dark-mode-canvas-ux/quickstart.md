# Quickstart & Validation Guide

**Feature**: `002-dark-mode-canvas-ux` | **Date**: 2026-11-28

This guide proves the feature works end to end. It describes runnable checks and manual acceptance walks; it does not contain implementation code or a full test suite.

## Prerequisites

- Node.js 20.19+ and pnpm 8.15+
- Repository dependencies installed
- A graph with nodes and at least one connection (load an existing project graph or create nodes from the palette)
- For the desktop smoke test: Electron dependencies and a display (use `xvfb-run` on headless Linux)

```bash
cd /media/ypro136/data/progs/harness
pnpm install

# Fast checks
pnpm --filter @harness/frontend typecheck
pnpm --filter @harness/frontend test
pnpm --filter @harness/frontend check:contrast

# Build and run the desktop shell
pnpm --filter @harness/frontend build
pnpm --filter @harness/frontend desktop
```

For browser-only development:

```bash
pnpm --filter @harness/frontend dev
# open the Vite URL, usually http://localhost:5173
```

## Scenario 1: Theme and First Paint

1. Clear the editor preference in DevTools: `localStorage.removeItem('harness-theme')`.
2. Set the OS to dark mode, then reload the editor.
   - Expected: the first painted screen is dark; no light flash.
3. Set the OS to light mode while **Follow System** is active.
   - Expected: the application updates live without reload.
4. Choose **Dark**, restart the application.
   - Expected: the saved dark theme is restored and the first frame is dark.
5. Choose **Light**, restart.
   - Expected: the saved light theme is restored; Electron does not flash a dark window.
6. Visit Editor, Projects, Settings, Skills, and Checkpoints; open every dialog, menu, tooltip, toast, and the approval dialog.
   - Expected: no light-only surface; all text/controls remain readable.
7. Run the contrast check.
   - Expected: zero failures for all declared text and non-text pairs in both themes.
8. Enable the operating system's forced-colors/high-contrast mode.
   - Expected: system colors are honored, focus remains visible, and non-color connection/status indicators remain distinguishable.
9. Confirm there is no per-item color override control and that changing the theme does not produce a second color source.
   - Expected: nodes/connections follow theme tokens; forced-colors may substitute system colors only.

Success criteria: SC-001, SC-002.

## Scenario 2: Selection, Copy, Paste, Duplicate, Delete

1. Create four nodes and connect them with three connections.
2. Command/Ctrl+click three nodes; right-click one selected node.
   - Expected: selection is preserved and the menu offers Copy, Duplicate, Delete.
3. Choose Copy, then right-click empty canvas and choose Paste.
   - Expected: three nodes and the internal connections appear offset, selected, with the original configuration and labels.
4. Paste again.
   - Expected: a second independent copy appears with a new offset; the first copy is unchanged.
5. Repeat inside a different project graph.
   - Expected: the fragment is pasted there, or a clear report lists unsupported nodes/connections.
6. Copy a node whose dependency points outside the selection, then paste.
   - Expected: the external dependency is dropped and reported; internal dependencies are remapped.
7. Marquee-select several nodes and press Delete.
   - Expected: selected nodes and all incident connections are removed in one action.
8. Undo once.
   - Expected: every deleted node/connection returns with its configuration and selection relationships.
9. Select all with Command/Ctrl+A.
   - Expected: all nodes and connections are selected.
10. Build or load a graph with at least 50 mixed items, delete the selection, and undo once.
    - Expected: all selected nodes, selected connections, and incident connections are removed in one action; one undo restores 100% of them.
11. Empty the clipboard and open the canvas menu.
    - Expected: Paste is disabled; Select all is available.

Success criteria: SC-003, SC-004, SC-005, SC-006.

## Scenario 3: Context Menu Accessibility and Dismissal

1. Tab to a node or connection, then press Shift+F10 (or the Context Menu key).
   - Expected: the menu opens for that item, focus moves into it.
2. Use Up/Down/Home/End, Enter, and Escape.
   - Expected: navigation, activation, and dismissal work without a pointer; focus returns to the invoking item.
3. Open the menu near each window edge.
   - Expected: it flips/shifts to remain fully visible.
4. Narrow the selection or change it while the menu is open.
   - Expected: the menu closes and focus returns appropriately.
5. Verify each applicable action displays its keyboard shortcut.
   - Expected: shortcut hints match the implemented bindings.
6. While a run is active, open the menu.
   - Expected: Copy and inspection are available; Paste/Duplicate/Delete/reconnect are disabled with a reason readable by assistive technology.

Success criteria: SC-006.

## Scenario 4: Edit and Delete Connections

1. Create success and failure connections between the same two nodes.
   - Expected: they render as separate paths; each is visible.
2. Click the failure connection.
   - Expected: it is selected with a halo; the properties panel shows both endpoints, port names, payload family, form, condition, and label.
3. Change its condition from success/failure to retry and add a label.
   - Expected: in normal mode, the canvas updates immediately, one undo step restores the prior value, and the values survive save and reload.
   - Expected: while a run is active, the same edit is staged for the next run with the persistent notice and does not alter the active run.
4. Clear the optional label.
   - Expected: the empty label is valid and persists after save/reload.
5. Drag an endpoint to a compatible port.
   - Expected: the edge reroutes, `dataType` re-derives, and the change survives save/reload.
6. Drag an endpoint to an incompatible port.
   - Expected: the drop is refused with a clear reason; the original edge remains intact.
7. Delete the connection via Delete, the context menu, and the properties panel.
   - Expected: only that connection is removed; the selection clears; undo restores it.
8. Click a shared-offset bucket repeatedly.
   - Expected: selection cycles through the connections in that bucket with a visible indicator.
9. Save and reload the graph.
   - Expected: 100% of condition, label, endpoint, and payload changes persist; no invalid connection is silently created.

Success criteria: SC-009.

## Scenario 5: Connection Visual Language

1. Create connections from a text (`string`), numeric (`number`), structured (`object`), collection (`array`), and legacy/unknown port.
   - Expected: text = blue/solid/circle; numeric = teal/solid/square; structured = violet/double-solid/diamond; collection = amber/dashed/stacked bars; unknown = neutral/dash-dot/hollow ring.
2. Inspect the condition badges.
   - Expected: every connection shows the decision glyph and text (success/failure/retry/always) independent of payload color.
3. Open the legend.
   - Expected: every family, marker, line treatment, status, and condition is explained in words; the legend is keyboard operable and readable in both themes.
4. Hover and keyboard-focus a connection and a port.
   - Expected: the connection tooltip states endpoint labels, port names, payload family, form, condition, and label; port focus reveals the same descriptor information rather than only a native title.
5. Apply a color-blindness simulation (for example, browser DevTools rendering emulation).
   - Expected: all five payload families and all four condition badges remain distinguishable by shape/pattern/text.
6. Inspect the minimap.
   - Expected: node rectangles and connection polylines use the same family colors as the canvas; click-to-center works.
7. Zoom from 50% to 200% and inspect.
   - Expected: family/form remain distinguishable, or the selected/focused connection shows an accessible label instead of an ambiguous mark.
8. Load an older graph whose edges lack `dataType`.
   - Expected: families are inferred from source ports where possible; otherwise unknown style; all edges remain visible, selectable, editable, and persistable.
9. Confirm there is no per-item connection color override.
   - Expected: family colors remain token-driven in both themes.

Success criteria: SC-007, SC-008, SC-010, SC-011, SC-012. SC-007 and SC-008 are evaluated with representative users after implementation; the visual and non-color matrix above is the implementation-time gate.

## Scenario 6: Active Run Edits

1. Start a graph run.
2. Change a connection condition or label while the run is active.
   - Expected: the edit updates the editor and shows a persistent "Applies to next run" notice label.
   - Expected: the active run's displayed path, log, and snapshot do not change.
3. Try Paste, Duplicate, Delete, and reconnection.
   - Expected: each is disabled with a reason; Copy and inspection remain available.
4. End or cancel the run.
   - Expected: the notice clears; the edit remains staged for the next run.
5. Start the next run.
   - Expected: the edited condition/label is used.

Success criteria: SC-013.

## Scenario 8: Typed Ports, Failure Routing, and Text Composition

1. Add a Reasoner node and a Build & Run node; zoom to 50% and 200%.
   - Expected: every input/output row reads `Name · type` (for example `Task · string`, `Exit Code · number`).
2. Truncate a label by narrowing the canvas, then hover and keyboard-focus its handle.
   - Expected: the full type and description remain available in the tooltip/title and the accessible name.
3. Connect `String → Object` to a source that emits malformed JSON and run the graph.
   - Expected: the node fails with a structured error payload on `output_failure`; `output_success` is empty; `output_always` carries the same error; no exception is thrown and unrelated branches continue.
4. Inspect a node that can fail.
   - Expected: each data output exposes `_success`, `_failure`, and `_always`; the failure variant is typed as an error payload.
5. Inspect `text-input`, `text-append`, and `object-to-array`.
   - Expected: they expose only their data ports, with no condition variants.
6. Add a Text Input with `Hello`, a Text Append with separator `, `, and a Text Input with `world`; wire them into `first`/`second`; run.
   - Expected: the append output is `Hello, world`; empty inputs produce an empty string.
7. Set Context Manager `appendPosition` to `start` and then `end`; run.
   - Expected: the query text is prepended/appended to the produced context, and `none` replaces the default behavior.

Success criteria: SC-014, SC-015, SC-018.

## Scenario 9: Array Fan-out and Duplication Tags

1. Add an Array Fan-out node, a Text Append node tagged `group-a`, and connect `item` to the append node's `first` input.
   - Expected: the tagged node shows a duplication badge naming `group-a`.
2. Set `itemType` to `string`, `maxConcurrency` to 2, and run with an array of 6 strings.
   - Expected: the tagged group executes once per element; at most two copies run at once; surplus elements queue.
3. Inspect the aggregate outputs.
   - Expected: `success` is an array of per-element results, `failure` an array of per-element error payloads, and `always` a summary with results, errors, and succeeded/failed/total counts. A one-terminal copy unwraps its outputs; a multi-terminal copy keys by node id; a copy with no terminals is empty with a warning.
4. Run with an empty array.
   - Expected: zero copies, a successful completion, and a report with total 0.
5. Connect a tagged node to a different tagged group.
   - Expected: the connection is rejected with a group-mismatch reason; connecting to an untagged node auto-tags it instead.
6. Remove the `item` edge, duplicate it, or point it at an untagged node or a non-exact input type.
   - Expected: each case is rejected with a clear reason.
7. Add a tagged node unreachable from the item target.
   - Expected: the group still runs; the disconnected tagged node is copied and a warning names it (membership is the tag, not reachability).
8. Add a tagged `text-input` constant inside the group and an outer variable produced before the fan-out.
   - Expected: every copy sees the constant and a frozen snapshot of the outer state through flattened keys and `scope.<nodeId>.<portId>`; writes inside one copy do not leak to another copy or the outer run.
9. Connect a tagged node to an untagged node, then the reverse.
   - Expected: the untagged endpoint is auto-tagged with the same group in one undoable action; the controller is never tagged.
10. Set the fan-out's group name, clear it, and reconnect the item edge; then declare the same name on a second fan-out.
   - Expected: the name is used (or derived/generated) for the item binding and auto-tagging; the duplicate name is rejected at save/connect.
11. Enable `stopOnFirstError` and force one element to fail.
   - Expected: remaining elements are not scheduled and the failure is reported individually.

Success criteria: SC-016, SC-022, SC-023, SC-027, SC-028, SC-029.

## Scenario 10: SemIf Decision and Verification Gate

1. Add a **SemIf Decision** node and open its editor.
   - Expected: it edits one prompt, 2-16 options, and a minimum confidence; there is no correct-option radio and no threshold.
2. Add and remove options; rename a label.
   - Expected: each option has an immutable id and its own handle; renaming keeps the handle and edges.
3. Run with a valid selection.
   - Expected: exactly one option handle emits the annotated input, `confidence` emits, and `always` emits; there are no correctness success/failure handles.
4. Run with confidence below the minimum.
   - Expected: `error` carries `low-confidence` and the selected option still routes.
5. Make SemIf unavailable or return an invalid option.
   - Expected: `error` carries `semif-unavailable`/`invalid-answer`, no option handle routes, the node is marked failed, and the element appears in the fan-out failure aggregate.
6. Add a **Verification Gate**, set a correct option and threshold, and run.
   - Expected: it keeps success/failure by correct-answer ratio, plus confidence/error/always and option handles; existing gate graphs behave the same.
7. Connect a Decision option back to an earlier node.
   - Expected: the editor offers **make this a loop edge**; the graph saves, the edge is visually distinct, each traversal counts as a retry of the target, and loop breakers/budgets stop it at the cap.
8. Connect a Decision option to an untagged target.
   - Expected: the target is auto-tagged; a shared outside target must use the group result/aggregate.
9. Feed an upstream error payload into `errors`.
   - Expected: the selected answer and confidence are annotated onto the passed-through payload.
10. Read the execution log.
   - Expected: the question, selected option, and simulated marker are logged; no model or API call occurs.

Success criteria: SC-024, SC-025, SC-026, SC-027.

## Scenario 11: Fan-out Scope, Constants, and Auto-Tagging

1. Build an outer chain that produces data before a fan-out, then add a tagged `text-input` inside the group.
   - Expected: each copy reads the frozen outer snapshot through flattened keys and the namespaced `scope.<nodeId>.<portId>` map, plus the constant; local writes stay local.
2. Two outer nodes emit the same output key.
   - Expected: the flattened key resolves last-write-wins and the `scope` map still exposes both values; explicit namespaced access wins.
2. Connect a tagged node to an untagged node and undo.
   - Expected: auto-tag and edge are one undo step; undo removes both.
3. Connect two nodes tagged with different groups.
   - Expected: rejected with a clear group-mismatch reason.
4. Delete an auto-tagging edge.
   - Expected: the tag remains; remove-from-group is explicit and undoable.
5. Load an older graph with a tagged group that used reachability-only membership.
   - Expected: it still runs; disconnected tagged nodes warn instead of rejecting.

Success criteria: SC-022, SC-023.

## Scenario 12: Loop Edges and Decision Routing

1. Create a Decision option that points back to an earlier Reasoner.
   - Expected: the editor offers a loop edge; accepting it saves the graph and marks the edge.
2. Run the loop.
   - Expected: the edge routes at run time, is excluded from static cycle errors, each traversal re-runs the target and counts as one retry of that target, and the loop stops at the loop-breaker/budget cap.
3. Toggle the loop edge back to forward.
   - Expected: validation re-runs and rejects the graph if the success/always cycle remains.
4. Save, reload, copy/paste a fragment containing the loop edge.
   - Expected: the loop flag survives all three.
5. Connect a Decision output to a shared node outside the group.
   - Expected: the target auto-tags per element, or the user routes through the group result for one shared execution.

Success criteria: SC-024, SC-027, SC-028, SC-029.

## Scenario 7: Regression and Quality Gates

```bash
pnpm --filter @harness/frontend typecheck
pnpm --filter @harness/frontend test
pnpm --filter @harness/frontend lint
pnpm --filter @harness/frontend build
pnpm --filter @harness/frontend check:contrast
```

1. Load the existing built-in `graphs/core-flow.json` and run it.
   - Expected: the execution log matches the acceptance sequence, including the FR-070 simulated-verification line that names the question, selected option, and that the answer is simulated.
2. Load the Extended Flow graph.
   - Expected: all enabled node types render and execute as before; disabled converters (`string-to-number`, `number-to-string`, `array-to-object`) never appear in the palette.
3. Save a graph that references a disabled node type and reload it.
   - Expected: the node and its connections are dropped as one reported, undoable action; one undo restores them and the file on disk is untouched until save.
3. Run the Electron smoke test (with a display):
   ```bash
   xvfb-run -a pnpm --filter @harness/frontend smoke:electron
   ```
   - Expected: the editor loads, the project graph loads, and core-flow executes.
4. Verify the theme does not change graph JSON, selection, or clipboard contents.
5. Verify the context menu, edge editing, and connection styles do not introduce console errors or React warnings.

## Built-in Example: SemIf Decision, Fan-out Scope, and Loop Edge

Load `graphs/semif-loop.json` to exercise the clarified continuation end to end:

1. The `tasks` node emits three task objects; the `fan` controller expands the `review-group` tagged subgraph exactly once per task. The tagged `constant` (`text-input`) is copied per element, and the `reasoner` + `append` + `verification` gate produce the per-element outcomes.
2. Each copy sees a frozen snapshot of the outer variables plus the read-only `scope.<nodeId>.<portId>` map; local writes do not leak to the outer run or other copies. The scope panel on the tagged nodes shows the captured keys and tagged constants after the run.
3. The top-level SemIf Decision routes the accepted batch to `done` and the revise branch through `reconsider` back into the Decision as explicit loop edges. Loop edges are excluded from static scheduling and success/always cycle checks and are bounded by the loop breaker. Phase 1 is deterministic and selects the first option (Revise), so a normal run takes the revise loop; the accept branch is the alternate route.
4. The fan-out aggregate (`success`/`failure`/`always`) and the group result are consumed once by `collector`; `always` reports the results, errors, and succeeded/failed/total counts.

Expected: the graph loads without user migration, the loop edges render with their loop badge, the fan-out reports three elements, and a run stops at the loop-breaker cap with a clear outcome. A run that should also exercise the accept branch can be produced by reordering the Decision options (Accept first) or supplying an accept answer in Phase 2.

## Expected Artifacts

- `research.md`: implementation decisions and rejected alternatives.
- `data-model.md`: entities, validation, and state transitions.
- `contracts/editor-ui-contract.md`: user-visible behavior contract.
- `contracts/clipboard-fragment.schema.json`: in-app fragment shape.
- `plan.md`: technical context, constitution check, structure, and implementation phases.
