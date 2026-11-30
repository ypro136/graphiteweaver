# Feature Specification: Dark Mode, Canvas Context Actions, and Connection Semantics

**Feature Branch**: `002-dark-mode-canvas-ux`

**Created**: 2026-11-28

**Status**: Draft

**Input**: User description: "dark mode with attention to color contrast, a way to select and delete copy and paste so a right click context menu, a way to edit or delete connections between nodes, connection types shape and color to tell what data it is and in what form."

## Clarifications

### Session 2026-11-28

- Q: Should a decision be shown as a badge on a data connection, or should the decision itself become the primary shape/color of the connection? → A: Data type owns color and shape; the decision is a persistent condition badge on the connection.
- Q: When a copied node references a node outside the selection, what should paste do with that reference? → A: Remap references when both ends are copied; drop external references with a notice.
- Q: When two connections follow the same route between the same nodes, how should the user select the specific one? → A: Automatically offset parallel connections into separate visible paths, with repeated-click cycling as a fallback.
- Q: While a graph is running, what should happen when the user changes a connection's condition or label? → A: Allow the edit for the next run and show a visible notice label that it will not affect the current run.
- Q: Should user-defined color overrides apply only to nodes, to both nodes and connections, or not at all? → A: No user-defined color overrides; all node, connection, status, and surface colors come from the theme token set.

### Session 2026-11-28 (Continuation)

- Q: What should the String → Object converter do when the input is not valid JSON? → A: Fail the node and emit a structured error on its failure output; never silently wrap the text.
- Q: Should converters that duplicate the built-in `string`/`number` compatibility rules ship? → A: No. `string-to-number`, `number-to-string`, and `array-to-object` are disabled, and a graph that references them has those nodes and their connections safely dropped on load with an explicit report.
- Q: What must a port label show? → A: Every input and output port on every node shows `Name · type` on the canvas, with the full type available on hover and focus.
- Q: How should one array drive work through a multi-node network more than once? → A: Add an `array-fanout` node plus a per-node `fanoutGroup` tag; the tagged subgraph is instantiated once per array element, and the element enters the group through the fan-out's single `item` edge to a tagged input.
- Q: How should two pieces of text be combined? → A: Add a `text-append` node (two text inputs, one text output, configurable separator, first then second), and give the Context Manager an append position (start/end/none).
- Q: What is the Verification node? → A: A single-question multiple-choice authoring surface. One Verification node represents exactly one question with its answer options, one of which may be marked correct, plus a success threshold expressed as a ratio of correct answers. Its per-option outputs are created dynamically, alongside success/failure/always and a confidence value; its input accepts error payloads from other nodes and is passed through annotated with the selected answer.
- Q: What is the "semif model" the Verification node will use? → A: A local SemIf/Jev-style decision model (SemIf, formerly OpenJev, is the open-model equivalent of TypeSafe's Jev). It takes a state/context plus a question (criterion) and 2–16 options, and returns the selected option, a probability per option, and a confidence value (0–100%). It is a decision model, not a generative LLM, and — like all model/API calls — it is **not** part of this phase; Phase 1 uses a deterministic selector behind the same contract.
- Q: After all array elements have finished, what should the fan-out node's own success, failure, and always outputs carry? → A: `success` emits an array of per-element results; `failure` emits an array of per-element errors; `always` emits a summary object with results, errors, and counts.
- Q: Which nodes run once per array element — every node carrying the fan-out tag, or only those reachable from the entry? → A: Only tagged nodes reachable from the `item` edge's target are copied; a tagged node that is not reachable is rejected with a reason.
- Q: How should the fan-out constrain the data type of each array element entering the tagged group? → A: The fan-out declares an `itemType` (`string`, `number`, `object`, `array`, or `any`); the `item` output carries that type and its edge's target input is validated against it at connect time.
- Q: The Verification node has two failure causes — no correct option configured, and confidence below a minimum. How should they map to output handles? → A: One `error` handle carries both causes. `success` and `failure` still report the scoring result, and low confidence never forces `failure`; the user routes the error output where they want it.
- Q: How is the array element actually bound into the tagged network? → A: Through the fan-out's single `item` edge: its target input is the entry binding and is type-checked at connect time, and the copy set is the tagged nodes reachable from that target. No separate entry-node configuration exists.
- Q: Can the disabled-node drop performed at load be undone? → A: Yes. The drop is a post-load editor action that pushes exactly one history entry; undo restores the dropped nodes and connections to the canvas, and the file on disk stays untouched until the user saves.
- Q: How do we know which node types must expose failure outputs? → A: Each node type declares `canFail` in the registry, and that declaration is the single source of truth. The non-failing types are `text-input`, `text-append`, and `object-to-array`; every other enabled type can fail.
- Q: What does renaming an answer option mean for its output handle? → A: Option identifiers are system-generated and immutable; only labels are editable. A label change keeps the handle and its connections, while removing an option removes its handle and edges with confirmation and a report.
- Q: How strictly is the fan-out `itemType` enforced on the entry edge? → A: Exact match — an identical declared type, or `any` on either side; the permissive `string`/`number` compatibility explicitly does not apply to the `item` edge.
- Q: What shape do condition outputs take on a node with several data outputs? → A: Each data output `X` gets `X_success`, `X_failure`, and `X_always`. A node whose result is an aggregate or a routing outcome may instead declare an explicit node-level `success`/`failure`/`always` trio, which replaces the per-port variants.
- Q: May the fan-out's `index` output leave the tagged group? → A: Yes. Only `item` is restricted to a single edge inside the group; `index` and the fan-out's condition ports may connect inside or outside the group.
- Q: What do an explicit trio's outputs carry when a node declares one? → A: The node documents all three payloads. `failure` carries an `ErrorPayload` or a documented aggregate error containing one, and `always` carries the documented outcome record — the aggregate result on success and the aggregate error on failure. For `array-fanout` that is results, errors, and a summary object; for Verification it is the annotated input on success and the error payload otherwise.
- Q: Should inline node configuration be collapsed? → A: No, it is expanded by default and may be collapsed per node.
- Q: Should configuration fields that do not affect execution remain? → A: No, decorative fields are removed.

### Session 2026-11-28 (Fan-out Scope, Loop Edges, and SemIf Decisions)

- Q: Should a fan-out group be able to read data or static text from outside the group? → A: Yes. Each copy captures a frozen snapshot of the outer execution context (variables and outputs produced before expansion, plus graph global config); the snapshot is read-only. Tagged constant/source nodes such as `text-input` are allowed inside the group and are copied per element. This supersedes the earlier reachability-only membership answer.
- Q: What defines fan-out group membership? → A: Every node carrying the group tag is a member. Reachability from the item target is no longer required; a disconnected tagged node produces a warning rather than rejecting the group. The `array-fanout` controller is never a member.
- Q: How does a node join a group? → A: Explicitly through the tag, or implicitly when the user connects an edge where exactly one endpoint is tagged — the untagged endpoint is auto-tagged in either direction, except for the fan-out controller. Connecting two different groups is rejected. Edge creation and auto-tagging are one undoable action and are reported.
- Q: Where does the group name come from? → A: The `array-fanout` node declares a group name; the item edge and auto-tagging use it. If it is empty, derive it from a tagged target or generate a stable name.
- Q: How can a decision route back to an earlier node without becoming an invalid cycle? → A: Edges carry an explicit forward/loop kind. Forward edges participate in static scheduling and success/always cycle detection; loop edges remain routable at run time but are excluded from those checks. The editor offers to mark a cycle-forming connection as a loop edge.
- Q: Should Verification remain one node type? → A: No. Split it into `semif` (SemIf Decision) and `verification` (Verification Gate). The Decision has no correct option and no threshold; it routes on the selected option and emits `error` only for operational failures and low confidence (low confidence still routes). The Gate keeps the correct option, ratio, success/failure, confidence, error, and always. Existing graphs with a correct option keep Gate semantics. A direction/weighted gate is deferred.
- Q: Where may a decision/verification output go? → A: To tagged targets (auto-tagged on connect) or to the fan-out group result/aggregate. A shared target outside the group is an explicit group-result/fan-in design, never an implicit per-element duplicate.
- Q: Should low confidence stop routing? → A: No. Emit `error` with `low-confidence` and still emit the selected option handle; only an unavailable, timed-out, or invalid SemIf response prevents an option from routing.
- Q: Is the snapshot live or frozen? → A: Frozen at fan-out expansion and deep-copied per copy; writes inside a copy do not leak to the outer run or to other copies.
- Q: How should a copy address the frozen outer snapshot when outer outputs share a key? → A: Keep flattened outer variables for backward-compatible input gathering and add a read-only, namespaced `scope.<nodeId>.<portId>` map for collision-free access; explicit namespaced access wins over a colliding flattened key.
- Q: When a loop edge's source is active, how should the loop target re-execute? → A: Re-run the target as a new execution step; each traversal counts as one retry of that target, and the existing loop breakers and budgets cap it. Reaching the cap stops the loop with the loop-breaker outcome.
- Q: When SemIf is unavailable, times out, or returns an invalid answer, is the Decision node failed or completed? → A: Mark it failed with the `error` payload and no option route, so the fan-out `failure` aggregate includes the element; low confidence remains a completed node with `error` and the selected option still routes.
- Q: What shape should a fan-out copy's per-element group result have across zero, one, or multiple terminal tagged nodes? → A: Unwrap a single terminal's outputs; key multiple terminals by terminal node id; return an empty result with a warning when there are no terminals.
- Q: Can two `array-fanout` controllers declare the same group name in one graph? → A: No. Group names are unique per graph; a duplicate is rejected at save/connect with a clear reason.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Work Comfortably in a Readable Dark Theme (Priority: P1)

A user opens the graph editor in a low-light environment, or simply prefers dark surfaces. The application follows the operating system by default, but the user can choose Light, Dark, or Follow System from a visible control. Every screen, panel, dialog, menu, graph surface, and status indicator remains legible, with strong contrast between text, controls, node content, connection lines, and their backgrounds.

**Why this priority**: Dark mode is requested as a first-class working mode, not a cosmetic toggle. Poor contrast in a graph editor makes node labels, connection paths, and execution states unreadable and is an accessibility failure. Delivering a correct dark theme is independently valuable even before the editing shortcuts are added.

**Independent Test**: Can be fully tested by switching to Dark, visiting every screen and opening every menu/dialog, restarting the application, and running an automated contrast check against all rendered text and non-text UI. The theme choice must persist, apply without a light flash, and meet the stated contrast thresholds.

**Acceptance Scenarios**:

1. **Given** a first launch with no saved preference, **When** the application opens, **Then** it follows the operating system theme and the first painted screen already matches that theme
2. **Given** the application is in Dark mode, **When** the user visits the editor, project, settings, skills, and checkpoints screens and opens dialogs, menus, tooltips, and notifications, **Then** no light-only surface remains and all text and controls meet the contrast requirements
3. **Given** the application is in Dark mode, **When** the user switches to Light or Follow System, **Then** the entire interface updates immediately without a reload
4. **Given** Follow System is selected, **When** the operating system theme changes, **Then** the application updates to match without a restart
5. **Given** a graph containing every node status and every connection type, **When** the user inspects it in both themes, **Then** statuses and connections remain distinguishable without relying on color alone
6. **Given** a saved theme choice, **When** the user restarts the application, **Then** the same theme is restored and no incorrect-theme flash is shown

---

### User Story 2 - Select, Copy, Paste, Duplicate, and Delete from a Right-Click Menu (Priority: P1)

While editing a graph, the user selects one or many nodes and connections, right-clicks for a context menu, and copies, pastes, duplicates, or deletes the selection. Copying a selection carries the internal connections between the copied nodes, including their configuration, labels, conditions, and connection meaning. The user can also use familiar keyboard shortcuts for the same actions.

**Why this priority**: The canvas currently has incomplete copy and paste behavior, no context menu, and deletion is limited to a keyboard path that ignores multi-selection. A reliable context menu with full selection semantics is the core editing convenience requested and is independently useful without the connection styling work.

**Independent Test**: Can be fully tested by building a graph with several connected nodes, multi-selecting a subset, copying it, pasting it, and verifying that node and internal connection counts, configurations, and relative positions are preserved; then deleting the selection and undoing it in one action.

**Acceptance Scenarios**:

1. **Given** a graph with nodes, **When** the user right-clicks a node, **Then** a context menu appears at the pointer with Copy, Duplicate, and Delete actions
2. **Given** three nodes selected with the keyboard modifier, **When** the user chooses Copy and then Paste on empty canvas, **Then** the pasted fragment contains all three nodes and every connection whose endpoints were both copied, offsets from the original, and becomes the active selection
3. **Given** the copied fragment, **When** the user pastes it repeatedly, **Then** each paste creates a distinct copy with new identities and the same configuration and connection meaning
4. **Given** selected nodes and connections, **When** the user chooses Delete or presses Delete/Backspace, **Then** the selected nodes, their incident connections, and the selected connections are removed as one undoable action
5. **Given** a deletion of a multi-item selection, **When** the user undoes once, **Then** every deleted node and connection returns with its prior configuration and selection relationships
6. **Given** an empty clipboard, **When** the user right-clicks empty canvas, **Then** Paste is disabled while Select all and other applicable actions remain available
7. **Given** a mixed selection, **When** the user right-clicks an item that is already selected, **Then** the existing selection is preserved and the menu offers the bulk actions
8. **Given** a clipboard fragment copied in one graph, **When** the user opens another graph in the same session and pastes, **Then** the fragment is inserted there or a clear report explains any items that cannot be inserted, including any references dropped from the fragment

---

### User Story 3 - Edit or Delete Connections Between Nodes (Priority: P1)

The user clicks a connection to select it, inspects and edits its condition and optional label in the properties panel, drags an endpoint to reconnect it to a different compatible port, or deletes it with the keyboard, context menu, or properties panel. Invalid target ports are refused with an explanation, and every change is undoable and persisted.

**Why this priority**: Connections define how execution and data move through the graph. Without a direct way to edit or remove them, users must delete and recreate whole nodes or rely on imprecise click behavior. This is independently testable and valuable.

**Independent Test**: Can be fully tested by selecting each connection in a graph, changing its condition and label, reconnecting an endpoint, attempting an incompatible reconnection, deleting a connection, undoing the deletion, then saving and reloading the graph to confirm every change persisted.

**Acceptance Scenarios**:

1. **Given** a connection on the canvas, **When** the user clicks it, **Then** it is visibly selected and the properties panel shows its source node and port, target node and port, condition, label, and connection meaning
2. **Given** a selected connection with condition "success", **When** the user changes the condition to "retry" and adds a label, **Then** the canvas updates immediately and the values survive save and reload
3. **Given** a selected connection, **When** the user drags its endpoint to a compatible port on another node, **Then** the connection is rerouted and saved with the new endpoint
4. **Given** a selected connection, **When** the user drags its endpoint to an incompatible port, **Then** the change is refused, the reason is shown, and the original connection remains intact
5. **Given** a selected connection, **When** the user deletes it through the Delete key, context menu, or properties panel, **Then** only that connection is removed and one undo restores it
6. **Given** two connections between the same pair of nodes, such as success and failure paths, **When** the user inspects and clicks them, **Then** the connections are offset into separately visible paths and each can be selected directly; where paths still overlap, repeated clicks cycle through them with a visible indication of the selected connection
7. **Given** an active execution, **When** the user opens the context menu for a node or connection, **Then** destructive and structural actions are disabled with a visible reason, while copying, inspection, and condition/label edits remain available with a visible “applies to next run” notice label

---

### User Story 4 - Read Connection Meaning from Shape and Color (Priority: P2)

The user glances at the graph and can tell what kind of data a connection carries and in what form it is carried. Text, numeric, structured, collection, and unknown connections each have a distinct, theme-aware color and an endpoint marker plus line treatment that identify their form. The branch decision — success, failure, retry, or always — remains visible as a condition badge rather than a payload family. A legend explains the language, tooltips confirm it, and everything remains readable without relying on color alone.

**Why this priority**: The visual language makes the graph faster to read and reduces connection mistakes, but the editor remains usable without it. It is independently valuable and can ship after the interaction and theme work.

**Independent Test**: Can be fully tested by creating connections from ports of every payload family, inspecting their color, marker, and line treatment in both themes, matching them against the legend, and verifying the same distinctions with a color-blindness simulation and with the legend hidden.

**Acceptance Scenarios**:

1. **Given** a connection created from a text output port, **When** it is rendered, **Then** it uses the text family color, a solid line, and the text form marker
2. **Given** connections of text, numeric, structured, collection, and unknown families, **When** they appear together, **Then** every family is distinguishable by both its color and its marker/line shape, and every decision is distinguishable by its condition badge
3. **Given** a connection selected or hovered, **When** the user reads its tooltip or properties, **Then** the payload type, form, condition, and source/target endpoints are stated in words
4. **Given** the legend is open, **When** the user reads it in either theme, **Then** every color, marker, line treatment, and condition glyph is explained in text and the legend is keyboard operable
5. **Given** a color-blindness simulation, **When** the user compares connections with the legend, **Then** each family and form remains identifiable without color
6. **Given** an older saved graph whose connections have no recorded payload type, **When** it is loaded, **Then** connections are inferred from their source ports where possible, fall back to an unknown style otherwise, and remain visible and editable

---

### User Story 5 - Route an Array Through a Reusable Node Network (Priority: P1)

A planner produces an array of independent tasks. The user wants each task handled by the same reasoner-and-friends network, running once per task rather than once overall. Rather than copying the network N times by hand, the user places an array fan-out node, tags the downstream network once, and lets the engine instantiate that tagged network for every element.

**Why this priority**: Without fan-out, an array can only be consumed by a node that accepts arrays. Every non-sequential multi-task graph is therefore impossible to express, which blocks the primary planning workflow.

**Independent Test**: Build an array producer (Task Planner), one `array-fanout` node, and a tagged Reasoner subgraph. Run with an array of five items and confirm the tagged subgraph executed five times with one result per item.

**Acceptance Scenarios**:

1. **Given** an array producer and a fan-out node, **When** the graph runs, **Then** the tagged downstream subgraph executes once per array element.
2. **Given** nodes tagged into the same fan-out group, **When** the user views the canvas, **Then** each tagged node shows a visible duplication badge naming the group and its element count.
3. **Given** a fan-out configured with a maximum concurrency, **When** the array is longer than that limit, **Then** only that many copies run at once and the remainder queue.
4. **Given** an empty array, **When** the graph runs, **Then** zero copies are produced, the run completes successfully, and the outcome is reported.
5. **Given** one element fails inside a tagged network, **When** the remaining elements are independent, **Then** the remaining elements still run and each element's outcome is reported separately.
6. **Given** a tagged node connected to an untagged node, **When** the connection is made, **Then** the untagged endpoint is auto-tagged into the same group (except for the controller); connecting to a different tagged group is rejected rather than silently duplicating external nodes.

---

### User Story 6 - Read Port Data Types and Route Failures (Priority: P1)

The user needs to know what data a port carries before wiring it, and needs failures to be routable instead of aborting a chain. Every port label states its data type, and nodes that can fail expose condition outputs for each of their data outputs so a failure path can be handled explicitly.

**Why this priority**: The current canvas shows port names only, so users guess types and hit avoidable mismatches. Unroutable failures force whole-graph aborts.

**Independent Test**: Inspect every node type and confirm each port label includes a type; force a failure in an error-prone node and confirm the failure port emits an error payload while the success port stays silent.

**Acceptance Scenarios**:

1. **Given** any node on the canvas, **When** the user reads its ports, **Then** every input and output label shows the port name and its data type in both themes.
2. **Given** a node that can fail, **When** it executes successfully, **Then** each data output's success variant emits its result and the matching failure variants emit nothing.
3. **Given** a node that can fail, **When** it fails, **Then** the matching failure variants emit a structured error and the success variants emit nothing.
4. **Given** either outcome, **When** the node has an `always` output, **Then** the `always` output emits the result or the error so cleanup paths still run.
5. **Given** a total, non-failing node such as a text input, **When** it is rendered, **Then** it is not forced to expose a failure output.

---

### User Story 7 - Author Multiple-Choice Verification (Priority: P1)

Instead of a fixed pass/fail check, the user authors verification as a multiple-choice question. **One Verification node represents exactly one question**: a prompt, a list of answer options, one option optionally marked correct, and a success threshold expressed as a ratio of correct answers. The verifier can also be fed the error payloads of upstream nodes, so it inspects what actually went wrong and returns that input annotated with the answer it selected and its confidence.

A network of several questions is built by wiring several Verification nodes, each with its own question and options.

**Why this priority**: Verification is the gate for every other node's correctness. A fixed simulator cannot express real verification, so this is required for the engine to be usable beyond the demo path.

**Independent Test**: Create one Verification node with a prompt and three options and mark one option correct. Confirm the node exposes one output handle per option plus success, failure, always, confidence, and error; run it; confirm exactly one option is selected, the match against the correct option sets success against the threshold, and the incoming error payload is forwarded with the selection attached.

**Acceptance Scenarios**:

1. **Given** a Verification node, **When** the user opens it, **Then** they can edit its single question prompt, add and remove answer options, mark one option as correct, and set a success threshold.
2. **Given** configured answer options, **When** the node renders, **Then** it exposes exactly one output handle per option plus success, failure, always, confidence, and error, and the handles appear in both themes.
3. **Given** a run, **When** the verifier answers the question, **Then** the incoming payload is emitted on the selected option's handle, the confidence is emitted, and success or failure is set by comparing the selected option against the correct option using the threshold.
4. **Given** an option is removed, **When** it had connections, **Then** its handle and those connections are removed with a confirmation and a report.
5. **Given** an upstream node produced an error payload, **When** it is wired into the Verification node, **Then** the verifier accepts it and passes it through on its outputs annotated with the selected answer and confidence.
6. **Given** a reserved handle name such as `success`, `always`, or `confidence` is offered as an option id, **When** the user saves, **Then** the id is rejected.
7. **Given** the phase provides no decision model, **When** the graph runs, **Then** a deterministic selector answers the question and the run records that the answer is simulated rather than model-derived.

> **Superseded in part by User Story 9**: the single-question authoring model now splits into `semif` (SemIf Decision: routing, no correct option) and `verification` (Verification Gate: correct option and threshold). The Gate retains the behavior in this story; the Decision adds the routing-only behavior.

### User Story 8 - Use Outer Context and Constants Inside a Fan-out Group (Priority: P1)

A fan-out copy should be able to read the state that existed before the fan-out and to use tagged constant text inside the group. The user should not have to prove that a constant node is reachable from the `item` edge, and connecting a node inside a group should be enough to include it.

**Why this priority**: Per-element work almost always needs both the element and a snapshot of the surrounding task, plus static prompts or constants. The previous reachability-only rule made the obvious graph impossible.

**Independent Test**: Create a fan-out group containing a tagged `text-input` and a Reasoner. Connect an outer text node before the fan-out. Run with three elements and confirm each copy sees the same frozen outer snapshot, the constant text, and its own item, while local writes do not leak.

**Acceptance Scenarios**:

1. **Given** a tagged constant/source node with no inputs, **When** the group runs, **Then** the node is copied per element without a reachability error.
2. **Given** outer variables/outputs produced before the fan-out, **When** each copy runs, **Then** it reads a frozen deep copy of that snapshot through flattened variables and the namespaced `scope.<nodeId>.<portId>` map; changes inside one copy are invisible to the outer run and to other copies.
3. **Given** two outer nodes emit the same output key, **When** a copy reads the snapshot, **Then** the flattened key resolves deterministically (last write wins) and the namespaced `scope` map still exposes both original values.
4. **Given** an edge between a tagged and an untagged node, **When** it is created, **Then** the untagged endpoint is auto-tagged in either direction (except the fan-out controller), and the edge plus tag change are one undoable, reported action.
5. **Given** two endpoints tagged with different groups, **When** the user connects them, **Then** the connection is rejected with a clear reason.
6. **Given** a tagged node not connected to the entry, **When** the graph validates, **Then** the user sees a warning, not a hard rejection.
7. **Given** a tagged target, **When** the fan-out completes, **Then** the group result unwraps a single terminal's outputs, keys multiple terminals by node id, and returns an empty result plus a warning when there are no terminals; the aggregate success/failure/always is also exposed.

### User Story 9 - Route Decisions and Loop Back Explicitly (Priority: P1)

The user should be able to use SemIf as a decision router — select an option and route on it — without pretending the answer is right or wrong. When a decision must return to an earlier step, the user should mark that connection as a loop edge instead of abusing a failure output.

**Why this priority**: Creative harness loops are decision-driven, not failure-driven. Without an explicit loop edge and a correctness-free decision node, the main loop cannot be expressed naturally.

**Independent Test**: Add a SemIf Decision with three options, route one forward and one back to the Reasoner as a loop edge. Add a Verification Gate with a correct option. Run and confirm the Decision routes on the selected option with confidence/error only, the loop edge is accepted, and the Gate still scores correctness.

**Acceptance Scenarios**:

1. **Given** a SemIf Decision node, **When** it renders, **Then** it exposes one handle per option plus `confidence`, `error`, and `always`, and it has no correctness-based `success`/`failure`.
2. **Given** a valid SemIf selection, **When** it runs, **Then** the selected option handle emits the annotated incoming payload, `confidence` emits, and `always` emits the annotated record.
3. **Given** confidence below `minConfidence`, **When** the decision runs, **Then** `error` emits with `low-confidence` and the selected option still routes.
4. **Given** SemIf is unavailable, times out, or returns no valid option, **When** the decision runs, **Then** `error` emits with `semif-unavailable` or `invalid-answer`, the node is marked failed, no option handle emits, and the element appears in the fan-out `failure` aggregate.
5. **Given** a connection that would create a success/always cycle, **When** the user completes it, **Then** the editor offers to create it as a loop edge; the graph saves, the edge is visually distinct, each traversal counts as a retry of the target, and loop breakers/budgets bound it.
6. **Given** an existing Verification node with a correct option, **When** the graph loads, **Then** it keeps Gate behavior: success/failure by ratio against the threshold.
7. **Given** a decision/verification output, **When** it is connected to an untagged target, **Then** the target is auto-tagged; a shared target must be expressed through the group result/aggregate instead of an implicit duplicate.

### Edge Cases

- Right-clicking an unselected item while several other items are selected targets that item and replaces the selection, unless the item is part of the current selection
- Copying a selection whose connection has only one endpoint inside the selection copies the nodes but excludes the dangling connection, with a notice
- Copying a node whose ordering dependency or subgraph reference points outside the selection drops that reference, keeps the node, and reports the drop; references with both ends inside the fragment are remapped to the new copies
- Pasting a fragment whose node type or port no longer exists skips only the incompatible items and reports exactly what was skipped
- Pasting at the pointer near a viewport edge or at low/high zoom keeps the fragment fully visible and usable
- Deleting every selected node also removes every incident connection and leaves a valid empty canvas rather than orphan connections
- Reconnecting a connection onto its own node, a duplicate port, or a port already used by the same connection is handled explicitly rather than silently
- Switching themes while a context menu, dialog, or tooltip is open keeps that surface readable and correctly themed
- The operating system theme changes while Follow System is active and a modal dialog is open
- A theme token or fixed node color fails contrast against its surface; the palette or node label treatment must be corrected without offering a per-item color override
- The context menu is opened near a window edge and must flip or shift so it remains fully visible
- The clipboard fragment references a connection condition that is no longer supported
- A run starts while a multi-selection exists; destructive actions become unavailable but the selection and copy remain usable
- A condition or label is edited during an active run and the run then ends or is cancelled; the notice label clears, and the edit remains staged for the next run
- Many parallel connections between the same pair of nodes are offset until the available space is exhausted; the remaining connections stay selectable through click cycling rather than becoming hidden
- Zooming out until connection markers would collide; the type must remain identifiable or degrade to an accessible label on selection/hover
- A port label and its data type exceed the node width at 50% zoom; the type must remain available on focus/hover rather than being clipped silently
- Malformed JSON is wired into String → Object; the node fails, emits an error on its failure output, and does not throw or abort unrelated branches
- A text-append input is empty; the append still produces a valid string and reports which input was empty
- An option is removed from a Verification node while it has connections; the handle and edges are removed only after confirmation, and the removal is reported
- Every answer option is removed from a Verification node; the node keeps success/failure/always/confidence/error, emits `error` with `missing-correct-option`, and reports that it cannot score
- An array-fanout receives an empty array; zero copies run and the run succeeds with a report
- An array-fanout receives more elements than its maximum concurrency; the surplus queues instead of being dropped
- Tagged fan-out nodes connect to untagged nodes; the untagged endpoint is auto-tagged into the same group in one undoable action (except the controller), while a different-group connection is rejected with a reason
- A tagged fan-out group reads a frozen snapshot of the outer context and tagged constants; a disconnected tagged node warns instead of rejecting the group
- The fan-out's `item` output has no edge, more than one edge, an edge whose target is untagged, or an edge into an input incompatible with `itemType`; the group is rejected with a reason instead of running
- A nested fan-out tags an already-tagged node; nesting is rejected with a reason in this release
- A saved graph references a disabled node type; it loads with an unsupported-node warning and is not deleted
- A Verification option id collides with a reserved handle id (`success`, `failure`, `always`, `confidence`); the id is rejected at save time
- Inline config is expanded on a node with many fields; the node remains readable and scrolls rather than growing without bound
- A tagged constant/source node has no path from the item target; it is copied per element and only warns, because membership is the tag rather than reachability
- A fan-out group captures a large outer state; the snapshot is deep-copied and frozen, and a size limit or explicit scope selection prevents unbounded copies
- Two outer nodes emit the same output key; the flattened snapshot resolves deterministically (last write wins) while the namespaced `scope.<nodeId>.<portId>` map keeps both values available
- A fan-out copy references an outer snapshot value both by a colliding flattened key and by its namespaced `scope` path; the explicit namespaced access takes precedence
- An edge is drawn between a tagged node and an untagged node; the untagged endpoint is auto-tagged with the same group, in either direction, except for the fan-out controller
- An edge is drawn between nodes tagged with different groups; the connection is rejected with a clear group-mismatch reason
- An edge that auto-tagged a node is deleted; the tag remains until the user explicitly removes the node from the group, and the original edge+tag creation is one undo step
- The fan-out's group name is empty and the item edge targets an untagged node; a stable name is derived or generated and used for the item binding and auto-tagging
- A second `array-fanout` declares a group name already used by another controller; the duplicate is rejected at save/connect with a clear reason instead of merging two fan-outs' member sets
- A decision option routes back to an earlier node; the connection is offered as a loop edge, saves successfully, and is bounded by loop breakers instead of being rejected as a cycle; each traversal counts as a retry of the target, and reaching the retry cap stops the loop with the loop-breaker outcome
- A loop edge is changed back to a forward edge; validation re-runs and may reject it if it still forms a success/always cycle
- A SemIf Decision selects an option with confidence below the minimum; `error` emits and the option still routes
- SemIf is unavailable or returns an answer that is not one of the configured options; `error` emits, no option handle routes, the node is marked failed, and the element is counted in the fan-out failure aggregate
- A SemIf Decision is used where a pass/fail gate is intended; the user must use the Verification Gate, which retains correct-option scoring
- A Verification Gate has a correct option and a threshold; it keeps success/failure behavior and option handles
- A decision/verification output is connected to a shared node outside the group; the target is auto-tagged per element, or the user routes through the group result/aggregate for a single shared execution
- A fan-out copy ends at multiple terminal tagged nodes; the per-element result is keyed by terminal node id instead of flat-merging colliding output keys
- A fan-out copy has no terminal tagged nodes; the result is empty, the aggregate still reports the element, and a warning names the missing terminal

## Requirements *(mandatory)*

### Functional Requirements

**Theme and Contrast**

- **FR-001**: The application MUST offer three theme choices: Light, Dark, and Follow System, with Follow System as the default when no preference has been saved
- **FR-002**: The application MUST apply the chosen theme to every screen, panel, dialog, menu, tooltip, notification, empty state, status indicator, graph canvas, minimap, legend, and execution log without requiring a reload
- **FR-003**: The application MUST persist the theme choice across restarts and MUST render the first visible screen in the saved or system-matching theme, without a flash of the wrong theme
- **FR-004**: While Follow System is selected, the application MUST react to operating system theme changes without a restart
- **FR-005**: In both themes, normal text MUST have a contrast ratio of at least 4.5:1 against its background, large text at least 3:1, and non-text UI boundaries, focus indicators, icons, connection strokes, markers, and state shapes at least 3:1 against adjacent surfaces
- **FR-006**: Node status, selection, validation warnings, and connection state MUST be conveyed by at least one non-color signal such as an icon, label, outline, pattern, or text, in addition to color
- **FR-007**: Focus indicators MUST remain visible against both the focused element and its surrounding surface and MUST NOT be clipped by containers
- **FR-008**: Except where forced-colors mode requires system colors (FR-009a), the editor MUST NOT support user-defined color overrides for nodes or connections; node, connection, status, and surface colors MUST come from the theme token set
- **FR-009**: Connection labels, condition badges, and markers MUST remain legible against the canvas, grid, and overlapping connections in both themes
- **FR-009a**: When the operating system provides a forced-colors or high-contrast mode, the application MUST honor system colors for text, controls, focus, and boundaries, and MUST retain non-color connection and status indicators
- **FR-010**: The theme control MUST be reachable from an always-visible part of the interface and MUST be operable by keyboard and assistive technology with a clear accessible name

**Selection and Context Menu**

- **FR-011**: Users MUST be able to select a node or connection with a single pointer action, add or remove items with Command/Ctrl+click, marquee-select multiple items by Shift+dragging on empty canvas, select all with Command/Ctrl+A, and clear the selection by clicking empty canvas or pressing Escape
- **FR-012**: Selected nodes and connections MUST be visually distinct in both themes through a selection ring, halo, or outline and enlarged endpoints, and the current selection count MUST be available without relying on color alone
- **FR-013**: Right-clicking a node, connection, empty canvas, or a multi-selection MUST open a context menu at the pointer; right-clicking an item outside the current selection MUST first target and select it, while right-clicking an item inside the selection MUST preserve the selection
- **FR-014**: The context menu MUST offer context-appropriate actions: on empty canvas, Paste and Select all; on a node, Copy, Duplicate, and Delete; on a connection, Edit connection and Delete connection; on a multi-selection, Copy, Duplicate, and Delete
- **FR-015**: Actions that cannot currently apply MUST be visibly disabled with an explanation available to assistive technology
- **FR-016**: The context menu MUST reposition or flip to remain fully visible near window and panel edges, MUST close on outside click, Escape, selection change, or action invocation, and MUST return focus to the invoking element
- **FR-017**: The context menu MUST be fully keyboard operable through the standard context-menu key or Shift+F10, arrow-key navigation, Enter to invoke, and Escape to dismiss, with every action available without a pointer
- **FR-018**: Copy MUST capture the selected nodes, their configuration and labels, and every connection whose both endpoints are selected, including condition, label, payload type, form, and relative positions; a notice MUST report the copied node and connection counts
- **FR-019**: Paste MUST create new identities for the copied nodes and connections, remap connection endpoints to the new identities, offset the fragment so it does not exactly overlap the original, select the pasted items, and produce one undoable action per paste
- **FR-019a**: When a copied node references another node that is also copied, such as an execution-order dependency or subgraph membership, paste MUST remap the reference to the new copy; when the referenced node is outside the fragment, paste MUST drop the reference, keep the node, and report the dropped reference in the paste notice
- **FR-020**: Repeated pastes MUST create independent copies, and copy/paste MUST work across graphs and projects within the same session
- **FR-021**: Duplicate MUST perform copy-and-paste of the current selection with the same fidelity and undo behavior as copy followed by paste
- **FR-022**: Delete and Backspace MUST remove all selected connections, all selected nodes, and all connections incident to selected nodes as one undoable action, then clear the selection
- **FR-023**: Copy MUST remain available during an active run; paste, duplicate, delete, and structural connection edits MUST be disabled during an active run with a visible explanation, and the active run's displayed execution path MUST NOT be altered
- **FR-023a**: Condition and label edits MUST remain available during an active run and MUST apply only to the next run; the connection properties view MUST show a persistent notice label stating that the change applies to the next run and will not affect the current execution
- **FR-024**: The context menu MUST paste at the pointer when invoked on canvas and use a deterministic offset for keyboard paste; Command/Ctrl+C, Command/Ctrl+V, Command/Ctrl+D, Command/Ctrl+A, Delete, and Backspace MUST perform copy, paste, duplicate, select all, and delete respectively, and each applicable shortcut MUST be shown in the menu
- **FR-025**: Keyboard shortcuts MUST NOT fire while the user is typing in an input, text area, select, or editable region

**Connection Editing**

- **FR-026**: A single click on a connection MUST select it and show a properties view containing source node and port, target node and port, payload type and form, condition, optional label, and delete action
- **FR-027**: Users MUST be able to change a connection's condition among success, failure, retry, and always, and MUST be able to add, change, or clear its optional label, with the canvas updating immediately
- **FR-028**: Users MUST be able to reconnect a connection by dragging either endpoint to another port, subject to port compatibility validation
- **FR-029**: Incompatible ports MUST be refused during reconnection with a clear reason and visual indication, and the original connection MUST remain unchanged
- **FR-030**: A connection MUST be deletable through the Delete key, the context menu, and the properties view, and every deletion MUST be undoable
- **FR-031**: Multiple connections between the same pair of nodes MUST remain allowed so that differing conditions, ports, or payloads can coexist; parallel connections MUST be visually offset into separate paths where geometry permits, and where paths still overlap, repeated clicks at the same point MUST cycle through the overlapping connections with a visible indication of the current one
- **FR-031a**: A connection whose source and target are the same node MUST be accepted when its ports are compatible, MUST render as a visible loop rather than an ambiguous straight line, and MUST remain selectable, editable, and deletable
- **FR-032**: Every connection edit, reconnection, and deletion MUST be included in undo and redo with the same endpoints, ports, condition, label, and payload meaning as before the action
- **FR-033**: An invalid existing connection, such as a missing port after a schema change, MUST be flagged with a clear warning and repair guidance and MUST NOT be silently removed or hidden
- **FR-034**: The properties view MUST identify endpoints by both node label and port name so that similarly named nodes or ports are not confused

**Connection Meaning and Visual Language**

- **FR-035**: Every connection MUST carry a payload family (text, numeric, structured, collection, or unknown) derived from its source output port and a form derived from that family, and the target input port MUST be compatible at creation and reconnection time; the branch decision MUST be represented separately as a condition rather than as a payload family
- **FR-036**: Connections MUST use the following visual language, with distinct variants for Light and Dark themes:

  | Payload family | Color family | Endpoint marker | Line treatment |
  |----------------|--------------|-----------------|----------------|
  | Text | Blue | Filled circle | Solid |
  | Numeric | Teal | Filled square | Solid |
  | Structured object | Violet | Diamond | Double solid |
  | Collection or list | Amber | Stacked bars | Dashed |
  | Unknown or mixed | Outlined neutral | Hollow ring | Dash-dot |

- **FR-037**: The branch decision MUST remain readable independently of payload color, using a persistent condition badge with a glyph and accessible text for success, failure, retry, or always, so that changing payload color does not erase decision meaning
- **FR-038**: During an active run, execution emphasis such as animation or glow MUST overlay the base type and form treatment without replacing or obscuring it
- **FR-039**: A collapsible legend MUST be available from the graph canvas and MUST explain every color, marker, line treatment, and condition glyph in words; it MUST be readable in both themes and operable by keyboard
- **FR-040**: Hovering or focusing a connection or port MUST reveal a tooltip stating the payload type, form, condition, and endpoint names; the same information MUST be available without hover through selection or keyboard focus
- **FR-041**: The type and form MUST remain distinguishable at zoom levels from 50% to 200%; when space is too limited, the interface MUST fall back to an accessible label on selection or focus rather than showing an ambiguous mark
- **FR-042**: Every payload family and form MUST be distinguishable without color through marker shape, line treatment, or text; color MUST be a reinforcement, not the sole signal; family/form and condition-badge checks use the same non-color verification matrix as FR-037
- **FR-043**: Older connections without recorded payload information MUST be inferred from their source port when possible, otherwise receive the unknown style, and MUST remain visible, selectable, editable, and persistable
- **FR-044**: The connection visual language MUST remain consistent across the canvas, minimap, legend, tooltips, and properties view, and MUST be tuned per theme for contrast

**Port Typing and Error Routing**

- **FR-045**: Every input and output port label on every node MUST display both the port name and its data type in both themes; when horizontal space is insufficient the type MUST remain available on focus or hover instead of being clipped silently
- **FR-046**: Each node type MUST declare whether it can fail in the node registry, and that declaration is the single source of truth. For a node that can fail, every data output port `X` MUST have three condition variants — `X_success`, `X_failure`, and `X_always` — unless the node explicitly declares a node-level `success`/`failure`/`always` trio for an aggregate or routing result, in which case the explicit trio replaces the per-port variants. A `_success` variant carries the port's declared type, a `_failure` variant carries an `ErrorPayload`, and a `_always` variant carries whichever of the two occurred. The current non-failing types are `text-input`, `text-append`, `object-to-array`, and the routing-only `semif`, which declares `canFail: false` and exposes an explicit `error`/`always` pair instead of a correctness trio; every other enabled node type can fail. A node that declares an explicit trio MUST document the payload of each of its three outputs; its `failure` output MUST carry an `ErrorPayload` or a documented aggregate error containing one, and its `always` output MUST carry a documented outcome record rather than an implicitly typed result
- **FR-047**: A failed node MUST emit a structured error payload on the relevant failure output containing at least the node id, a message, and a timestamp, and MUST NOT emit the matching success payload
- **FR-048**: Every derived `_always` variant MUST emit its matching `_success` payload on success and its matching `_failure` payload on failure. An explicitly declared `always` output MUST emit the node's documented outcome record: the aggregate result on success and the aggregate error on failure
- **FR-049**: Node types declared as unable to fail MUST expose only their own data ports — no `_success`, `_failure`, or `_always` variants and no explicit correctness trio — so the absence of condition ports is itself meaningful. The routing-only `semif` is the exception: it exposes explicit `error`/`always` outputs without a correctness success/failure trio
- **FR-050**: A forced failure (for example malformed input) MUST be routed to the failure output rather than thrown, and MUST NOT abort unrelated branches

**Node Registry Hygiene**

- **FR-051**: The `string-to-number`, `number-to-string`, and `array-to-object` node types MUST be disabled — removed from the palette and registry — because string and number are already mutually type-compatible and array-to-object is lossy; their implementations MUST be retained in code for later re-enablement
- **FR-052**: Disabled node types referenced by a previously saved graph MUST be removed by a post-load editor action that deletes those nodes and their incident connections, pushes exactly one undoable history entry, and shows an explicit report naming each dropped node. Undo MUST restore the dropped nodes and connections to the canvas. The saved graph file MUST NOT be rewritten until the user saves
- **FR-053**: Decorative configuration fields that do not affect execution MUST be removed from node definitions and inline configuration
- **FR-054**: A `text-input` node MUST exist with no input ports, exactly one string output, and a single editable text value
- **FR-055**: A `text-append` node MUST exist with two string inputs and one string output producing the first input followed by the second input
- **FR-056**: The append node MUST support a configurable separator (default empty); the first input is always followed by the second, so no separate order setting is needed
- **FR-057**: The Context Manager MUST gain an append position setting of none, start, or end so context can be prepended or appended instead of only replaced

**Array Fan-out and Duplication**

- **FR-058**: An `array-fanout` node MUST accept an array input and expose item, index, success, failure, and always outputs. The node MUST declare an `itemType` of `string`, `number`, `object`, `array`, or `any`. The `item` output MUST be typed `itemType` and MUST connect by exactly one edge to an input inside the tagged group; that edge is the group's entry binding, and its target input MUST satisfy exact-match rules — an identical declared type, or `any` on either side — with the permissive `string`/`number` compatibility explicitly not applying to this edge. Because the fan-out's result is an aggregate, it declares the explicit node-level trio `success`, `failure`, and `always` instead of per-port variants. Only `item` is restricted to a single edge inside the tagged group; `index` and the fan-out's condition ports may connect inside or outside the group. `item` and `index` describe the element currently being processed; after the last element completes, `success` MUST emit an array of per-element results, `failure` MUST emit an array of per-element error payloads, and `always` MUST emit a summary object containing the results, the errors, and the succeeded/failed/total counts
- **FR-059**: Any node MUST be taggable with a `fanoutGroup` tag, and a tag names its group. The `array-fanout` controller declares the group name and is never a member. The group's entry is the target node of the fan-out's single `item` edge, and the copy set is every node carrying the tag, including tagged constants/source nodes such as `text-input`. At execution the engine MUST instantiate one copy per array element of that copy set, bind the element to the `item` edge's target input, and give each copy a frozen snapshot of the outer execution context. It MUST reject the group with a clear reason when the `item` output has no edge, has more than one edge, has an edge whose target is not tagged in the group, or has a target input incompatible with `itemType`; a tagged node that is not reachable from the target MUST produce a warning, not a rejection
- **FR-060**: Tagged nodes MUST be rendered with a visible duplication badge naming their group, and the element count once known
- **FR-061**: Fan-out MUST support a maximum concurrency; elements beyond the limit MUST queue and run after earlier elements complete rather than being dropped
- **FR-062**: An empty array MUST produce zero copies, complete successfully, and report the outcome
- **FR-063**: Per-element failures MUST be reported individually and MUST NOT abort remaining elements unless stop-on-first-error is enabled
- **FR-064**: Connecting a tagged node to an untagged node MUST auto-tag the untagged endpoint with the same group in one undoable action, except for the `array-fanout` controller; connecting endpoints tagged with different groups MUST be rejected with a reason rather than silently duplicating the external node. The fan-out's `item` edge is the sanctioned entry into the group

**Verification Gate (Multiple Choice)**

> The requirements in this subsection describe the **Verification Gate**. The routing-only **SemIf Decision** is defined in FR-086–FR-088 and FR-090; it has no correct option, threshold, or correctness success/failure.

- **FR-065**: One Verification Gate node MUST represent exactly one question, authored as a prompt, an ordered list of 2–16 answer options, an optional correct option, and a success threshold expressed as the required ratio of correct answers. The routing-only SemIf Decision is defined in FR-086
- **FR-066**: The Verification Gate node MUST expose exactly one output handle per configured answer option, created dynamically from configuration, in addition to success, failure, always, confidence, and error outputs
- **FR-067**: At execution the verifier MUST select exactly one option, emit the incoming payload on that option's handle, compare the selection against the correct option to set success or failure against the threshold, and emit a confidence value
- **FR-068**: The Verification Gate and SemIf Decision inputs MUST be an `errors` input accepting the error payloads produced by other nodes and a `context` string, and the received input MUST be passed through on their outputs annotated with the selected answer and the confidence
- **FR-069**: Answer-option identifiers on SemIf Decision and Verification Gate MUST be system-generated and immutable, while option labels remain editable. Renaming a label MUST keep the option's handle and its connections. Removing an option MUST remove its handle and its connections only after confirmation, and the removal MUST be reported. Reserved handle ids exposed by the node type (`success`, `failure`, `always`, `confidence`, `error`) MUST NOT be usable as option identifiers
- **FR-070**: Phase 1 SemIf Decision and Verification Gate MUST use a deterministic selection policy with no model calls, MUST log the question, the selected option, and that the outcome is simulated, and MUST emit deterministic confidence (100 when the selection matches the configured correct option for a Gate, 0 otherwise; Decision confidence follows the same deterministic policy without a correctness score). Phase 2 MUST allow a local SemIf/Jev-style decision model to answer. That model takes a state/context plus the question and its 2–16 options and returns the selected option, a probability per option, and a confidence from 0 to 100 percent; it is a decision model rather than a generative LLM, and it is out of scope for this phase together with all other model and API calls

**Inline Configuration**

- **FR-071**: Inline node configuration MUST be expanded by default and MUST be collapsible per node
- **FR-072**: A duplicated node under a fan-out group MUST show its group tag in the node body so the duplication is visible without opening a dialog
- **FR-073**: The Verification Gate MUST expose a single `error` output carrying an `ErrorPayload` with a `cause` of `missing-correct-option` or `low-confidence`. A missing correct option emits nothing on `success` or `failure` because no score exists; a confidence below the configurable `minConfidence` (default 0, meaning disabled) emits on `error` and MUST NOT force `failure`; `success` and `failure` MUST otherwise always reflect the correct-answer ratio. Its explicit trio is documented as: `success` carries the received input annotated with the selected answer and confidence; `failure` carries an `ErrorPayload`; `always` carries the annotated record when a score exists and the `ErrorPayload` otherwise

**Fan-out Scope, Auto-Tagging, Loop Edges, and SemIf Decisions**

- **FR-074**: A fan-out group MUST capture a frozen snapshot of the outer execution context for each copy — the variables/outputs produced before expansion plus the graph global config. The snapshot MUST be deep-copied, read-only inside the copy, and writes inside one copy MUST NOT mutate the outer run or another copy. Each copy MUST expose both the flattened outer variables (for backward-compatible input gathering, last write wins on duplicate keys) and a read-only namespaced `scope.<nodeId>.<portId>` map; explicit namespaced access MUST take precedence over a colliding flattened key
- **FR-075**: Fan-out membership MUST be the set of nodes carrying the group tag. Tagged constant/source nodes with no inputs, such as `text-input`, MUST be allowed and copied per element; reachability from the item target MUST NOT be required for membership
- **FR-076**: A tagged node that is disconnected from the entry MUST produce a warning, not reject the group; it MUST still be copied and executed per element
- **FR-077**: The `array-fanout` node MUST declare a group name used by its item binding and auto-tagging. The fan-out controller MUST NOT be a group member. If the name is empty, it MUST be derived from a tagged target or generated as a stable name. Group names MUST be unique per graph; a duplicate name MUST be rejected at save/connect with a clear reason
- **FR-078**: Connecting an edge where exactly one endpoint is tagged MUST auto-tag the untagged endpoint with the same group, in either direction, except for the `array-fanout` controller. The connection and tag change MUST be one undoable action and MUST be reported to the user
- **FR-079**: The `item` edge MUST auto-tag its target and use the fan-out's group name; connecting endpoints tagged with different groups MUST be rejected with a clear reason
- **FR-080**: Deleting an edge MUST NOT automatically remove a group tag. A separate explicit remove-from-group action MUST exist, and it MUST be undoable
- **FR-081**: Each copy MUST bind `item`/`index` at the entry, execute against its snapshot and tagged constants, and publish per-element terminal outputs to the group result. Local outputs and writes MUST NOT leak to the outer state or other copies
- **FR-082**: Every edge MUST carry an explicit forward/loop kind. Forward edges participate in static scheduling and success/always cycle detection; loop edges MUST remain routable at run time but MUST be excluded from those checks
- **FR-083**: When a new connection would create a success/always cycle, the editor MUST offer to create it as a loop edge. Loop edges MUST be visually distinct, MUST be changeable back to forward edges, and MUST trigger re-validation
- **FR-084**: Loop edges MUST be bounded by the existing loop breakers and retry/budget limits; they MUST NOT be reported as invalid success/always cycles. Each loop-edge traversal MUST re-run the target as a new execution step and MUST count as one retry of that target; reaching the configured retry/budget limit MUST stop the loop and surface the loop-breaker outcome rather than continuing
- **FR-085**: Undo/redo, save/load, and clipboard fragments MUST preserve each edge's forward/loop kind
- **FR-086**: A `semif` (SemIf Decision) node type MUST exist for routing. It MUST hold one question and 2–16 options, MUST NOT have a correct option or a success threshold, and MUST expose one output handle per option plus `confidence`, `error`, and `always`. It MUST NOT expose correctness-based `success`/`failure` outputs. It is declared unable to fail in the condition-trio sense; its explicit `error` output carries operational failures
- **FR-087**: On a valid SemIf selection, the Decision node MUST emit the incoming payload on the selected option handle, emit `confidence`, and emit `always` with the annotated record. Decision outputs MUST route to tagged targets (auto-tagged on connect) or to the group result/aggregate
- **FR-088**: If confidence is below `minConfidence`, the SemIf Decision MUST emit `error` with cause `low-confidence` and MUST still emit the selected option handle. If SemIf is unavailable, times out, or returns no valid configured option, it MUST emit `error` with `semif-unavailable` or `invalid-answer` and MUST NOT emit an option handle; these are logical failures, distinct from an answer that is merely not the preferred direction. A logical SemIf failure MUST mark the node failed and MUST be included in the fan-out `failure` aggregate; low confidence MUST remain a completed node with `error`
- **FR-089**: The `verification` node MUST remain the Verification Gate: correct option plus threshold, success/failure by correct-answer ratio, confidence, error, always, and option handles. Existing graphs that contain a correct option MUST retain Gate semantics
- **FR-090**: The palette, labels, editors, and properties MUST distinguish SemIf Decision and Verification Gate. The Decision editor MUST NOT show a correct-option radio or a threshold; the Gate editor MUST retain them
- **FR-091**: Verification/decision outputs MUST connect only to tagged targets or the group result/aggregate. A shared target that must run once MUST be expressed through the group result/fan-in design, never as an implicit per-element duplicate
- **FR-092**: The graph result MUST expose per-element terminal outputs and the aggregate `success`/`failure`/`always`; the aggregate MUST carry results, errors, and succeeded/failed/total counts. A copy with exactly one terminal tagged node MUST expose that node's outputs directly; a copy with multiple terminals MUST expose an object keyed by terminal node id; a copy with no terminal tagged nodes MUST expose an empty result and a warning
- **FR-093**: A direction/weighted gate MUST NOT be introduced in this release. A future direction gate requires a separate node or an opt-in mode with its own schema, editor, and validation
- **FR-094**: Loading an existing graph with a Verification node that has a correct option MUST preserve Gate behavior without user action. Adding the `semif` node and the forward/loop edge property MUST be additive and MUST NOT require a user migration

### Key Entities *(include if feature involves data)*

- **Theme Preference**: The user's chosen mode (Light, Dark, or Follow System), its saved persistence, and the effective theme currently applied
- **Selection**: The set of selected nodes and connections, the anchor item, and the modifiers or marquee used to build it; supports mixed selections and one undoable delete
- **Clipboard Fragment**: A copied set of nodes and the connections fully contained within them, including configuration, relative positions, and connection meaning; internal node references are remapped on paste, external references are dropped with a notice, and repeated paste creates new identities
- **Connection**: A directed link between a source node port and a target node port, with condition, optional label, payload family, form, visual style, parallel-path offset, execution emphasis, and a forward/loop kind
- **Payload Family and Form**: The kind of data carried (text, numeric, structured, collection, unknown) and how it is carried (single value, structured object, collection, unknown), derived from port definitions
- **Decision**: The branch condition for a connection — success, failure, retry, or always — conveyed by a persistent badge and accessible text, independent of the payload family
- **Pending Next-Run Edit**: A condition or label change made during an active run, shown with a persistent notice label, staged for the next run, and excluded from the current execution
- **Context Menu Action**: A command available for the current target, its enabled or disabled state, its keyboard shortcut, and its explanation when unavailable
- **Legend Entry**: The human-readable explanation of a color family, endpoint marker, line treatment, or condition glyph, available in both themes and without color
- **Port Descriptor**: A port's name, raw data type, direction, form, and owning node; the single source for port labels, tooltips, and properties
- **Error Payload**: A structured failure value containing at least node id, message, timestamp, and optional details, emitted on a node's failure output
- **Text Input Value**: The single editable string carried by a text-input node and emitted on its only output
- **Append Step**: A text composition that joins two string inputs with an optional separator, the second following the first
- **Fan-out Group**: A named group declared on an `array-fanout` node, linking it to every node carrying that group tag; membership is the tag, constants are allowed, the controller is excluded, names are unique per graph, and each copy receives a frozen outer-scope snapshot
- **Node Instance Tag**: A per-node marker recording the fan-out group a node belongs to, rendered as a duplication badge
- **Dynamic Port Set**: An optional per-node-instance set of ports that supplements the node type's registry ports, used by SemIf Decision and Verification Gate per-option outputs
- **Verification Question**: A prompt with an ordered list of answer options and the mapping from each option to an output handle
- **Verification Option**: One selectable answer belonging to a question, with a stable id that becomes an output handle when the node is rendered
- **Fan-out Scope Snapshot**: The frozen, deep-copied outer variables, pre-expansion outputs, and graph global config visible read-only inside each fan-out copy; exposes flattened keys plus a namespaced `scope.<nodeId>.<portId>` map, with explicit namespaced access taking precedence over a colliding flattened key
- **Auto-Tag Rule**: The connect-time rule that joins an untagged endpoint to the other endpoint's group, in either direction, except for the fan-out controller
- **Loop Edge**: A routable connection excluded from static scheduling and success/always cycle detection, used for decision-driven back-routes and bounded by loop breakers
- **SemIf Decision**: A routing node with one question, 2–16 options, no correct option, no threshold, per-option handles, confidence, error, and always; low confidence emits error but still routes, and operational failure emits error without a route
- **Verification Gate**: The correctness-checking node with a correct option, threshold, ratio-based success/failure, confidence, error, always, and option handles
- **Group Result**: The per-element terminal outputs and the aggregate success/failure/always published by a fan-out group and consumed by shared downstream work; one terminal unwraps, multiple terminals key by node id, zero terminals is empty with a warning

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A contrast audit of every screen, dialog, menu, tooltip, notification, and graph surface reports zero failures against the 4.5:1 text and 3:1 non-text thresholds in both themes
- **SC-002**: Switching themes updates the entire interface in under one second with no reload, and a restart restores the chosen theme with no visible flash of the wrong theme
- **SC-003**: A user can multi-select five nodes, copy them, and paste an identical fragment including internal connections in under ten seconds, with 100% of node configurations and labels, relative positions, and connection conditions preserved, except that references to uncopied nodes are dropped and reported
- **SC-004**: Copying and pasting a fragment of at least twenty nodes and twenty-five connections completes in under two seconds and reproduces 100% of the copied structure and configuration, except for dropped external references, which are reported
- **SC-005**: Deleting a mixed selection of fifty items removes every selected node, selected connection, and incident connection in one action, and one undo restores 100% of them
- **SC-006**: A keyboard-only user can open the context menu, copy, paste, duplicate, delete, and reach every connection editing action in 100% of tested workflows
- **SC-007**: A first-time user can correctly identify the payload family and form of at least 9 of 10 sample connections using the legend, in both themes
- **SC-008**: With a common color-blindness simulation applied, users correctly distinguish all five payload families and all four condition badges in at least 95% of trials, without relying on color
- **SC-009**: Editing a connection's condition, label, or endpoint and reloading the graph preserves 100% of those changes with zero silently invalid connections
- **SC-010**: In both themes, 100% of node statuses and connection states remain identifiable from icon, label, outline, or pattern when color is removed
- **SC-011**: No existing saved graph loses connections or becomes unreadable after the feature ships; 100% of connections render with an inferred or unknown style when payload information is absent
- **SC-012**: In a graph with ten parallel connection pairs between the same nodes, 100% of the individual connections are visible on distinct paths or reachable by no more than three repeated clicks at the shared path
- **SC-013**: In 100% of condition or label edits made during an active run, a visible “applies to next run” notice label is shown, the current run's displayed path is unchanged, and the edit is present on the next run
- **SC-014**: 100% of input and output port labels on every enabled node display a data type in both themes, and the type remains retrievable at 50–200% zoom when the label is truncated
- **SC-015**: Every node type declared as able to fail exposes, for each data output `X`, the variants `X_success`/`X_failure`/`X_always` (or a documented explicit trio); in 100% of forced-failure runs the failure variant carries an error payload and the matching success variant carries nothing
- **SC-016**: A graph with one array of N items and one fan-out-tagged network executes that tagged network exactly N times, producing N per-element results, in 100% of runs
- **SC-017**: A Verification Gate or SemIf Decision configured with K options exposes exactly K option outputs plus its required non-option handles (Gate: success/failure/always/confidence/error; Decision: always/confidence/error); deleting an option removes exactly one handle and its connections and is reported
- **SC-018**: Malformed JSON into String → Object produces a failure outcome with an error payload and no thrown exception in 100% of runs
- **SC-019**: A graph saved before this change that references a disabled node type loads with that node and its connections dropped as one undoable action; the report names every dropped node, and one undo restores them to the canvas
- **SC-020**: In 100% of Verification Gate runs, exactly one option handle emits, the confidence output is present, and success is set from the correct-option ratio against the threshold
- **SC-021**: A Verification Gate with no correct option emits on `error` with `missing-correct-option` and nothing on `success`/`failure`; a run below `minConfidence` emits on `error` with `low-confidence` while success/failure still reflect the ratio; `always` carries the annotated record when a score exists and the error payload otherwise, in 100% of runs
- **SC-022**: A fan-out group containing tagged constants and reading an outer snapshot executes N elements as N copies, with 100% of the snapshot and constant values visible in every copy and zero writes leaking between copies or to the outer run
- **SC-023**: Connecting an edge where exactly one endpoint is tagged auto-tags the other endpoint in one undoable action in 100% of cases, in both directions, except the fan-out controller; group mismatches are rejected 100% of the time
- **SC-024**: A connection that would close a success/always cycle can be saved as a loop edge; 100% of loop edges are excluded from cycle errors, remain routable, and are bounded by loop breakers
- **SC-025**: A SemIf Decision with K options exposes exactly K option handles plus confidence/error/always and no success/failure; 100% of valid selections emit exactly one option, low confidence emits error while still routing, and an unavailable/invalid response emits error with no option handle, marks the node failed, and appears in the fan-out failure aggregate
- **SC-026**: 100% of existing Verification graphs with a correct option keep Gate behavior (success/failure by ratio, threshold), while Decision nodes never expose correctness-based success/failure
- **SC-027**: 100% of decision/verification outputs reach either a tagged target or the group result/aggregate; no shared outside node is silently duplicated per element
- **SC-028**: In 100% of fan-out runs, a single terminal yields its outputs directly, multiple terminals yield a result keyed by terminal node id, and zero terminals yield an empty result with a warning; the aggregate counts remain correct in all three cases
- **SC-029**: In 100% of graphs, group names are unique; a duplicate group name is rejected at save/connect with a clear reason and never merges two controllers' member sets

## Assumptions

- This is a local, single-user desktop editor; theme and clipboard preferences do not need account-level or cloud synchronization
- The clipboard for graph fragments is an in-application clipboard; interoperability with the operating system's plain-text clipboard for graph data is out of scope
- Pasted fragments are self-contained: references with both ends inside the fragment are remapped, while references to uncopied nodes are dropped and reported rather than linked across graphs
- Parallel connections are laid out with a visible offset; click cycling is the fallback when the offset space is exhausted, not the primary way to discover a second connection
- Condition and label edits made during a run are staged in the editor for the next run and clearly labeled; they are never applied to the running snapshot
- Selecting all selects all nodes and all connections in the current graph; mixed selections are supported throughout
- Standard platform shortcuts are used, with Command on macOS and Control on other platforms, and shortcut hints adapt to the platform
- All destructive actions are undoable; no confirmation dialog is required for deletions, but the undo affordance must be visible
- Connection payload families come from the existing port type definitions; unsupported or future port types use the unknown style until they are mapped
- Node, connection, status, and surface colors are theme-defined only; user-defined color overrides are out of scope for this release
- The existing graph conditions success, failure, retry, and always keep their meaning; only their visual presentation changes from condition-colored lines to condition badges plus payload-colored lines
- A branch decision is not a payload family; the decision is a condition carried by a condition-specific port or badge. Condition-specific output ports already exist on the node types, so the decision itself adds no new payload type
- The existing saved graph format can carry the new payload information without requiring users to manually migrate graphs; older graphs are inferred or shown as unknown
- This continuation adds two optional graph fields — a per-node `fanoutGroup` tag and a per-node-instance dynamic port set — plus node types. Both fields are optional with safe defaults, so current graphs load unchanged; adding node types is additive and needs no user action
- Fan-out is evaluated in-process by the graph executor; it does not require a new daemon message or an external scheduler
- Phase 1 SemIf Decision and Verification Gate answer deterministically without any model: the single-question authoring surface, the per-option routing, the correct-option ratio, and the confidence output are fully functional
- Phase 2 may replace the deterministic selector with a local SemIf/Jev-style decision model behind the same node contract: state/context plus question plus 2–16 options in, selected option plus per-option probabilities plus confidence out. Like all model and API calls, that integration is outside this phase
- Implementations of the disabled converters remain in the codebase behind a flag so they can be re-enabled later; nodes of those types found in saved graphs are dropped from the canvas with a report, while the on-disk graph is left untouched until the user saves
- Array fan-out treats each element as independent; ordered or sequential composition is expressed by chaining fan-outs rather than by a new sequential mode in this release
- Dark mode applies to the whole application rather than per-screen, and printing or exporting themed documents is out of scope
- Touch gestures, mobile layouts, and collaborative editing are out of scope for this feature
- SC-007 and SC-008 are post-implementation usability-study outcomes; they are evaluated with representative users after release and are not implementation tasks
- The graph canvas currently uses its own visual conventions; this feature standardizes the new connection language and legend across canvas, minimap, and properties view without changing node taxonomy
- Fan-out scope is frozen at expansion time and deep-copied; live outer-state updates during a fan-out run do not appear inside already-started copies, and a configurable size limit or explicit scope subset may bound the snapshot
- A fan-out group is defined by tags, not reachability; a tagged node with no inputs is a valid per-element constant, and a disconnected tagged node is a warning rather than an error
- Auto-tagging applies on connect in both directions, except for the `array-fanout` controller; deleting an edge does not remove a tag, and the explicit remove-from-group action is undoable
- Loop edges are explicit and opt-in; a success/always connection that forms a cycle is offered as a loop edge, and loop edges remain subject to the existing loop breakers and budgets
- `semif` is an additive node type; `verification` keeps gate semantics for existing graphs with a correct option. A direction/weighted gate is deferred and must not be smuggled into the Decision node
- SemIf Decision has no correct answer; low confidence is an operational signal that emits `error` but still routes the selected option, while an unavailable or invalid SemIf response emits `error` and routes nothing
- Decision/verification outputs stay inside the tagged group or reach the group result/aggregate; shared downstream work is a group-result/fan-in concern, not an implicit per-element edge
- The TypeScript graph executor implements these semantics first; the Python daemon requires a parity port before the desktop Run button can exercise fan-out scope, loop edges, and SemIf Decisions
