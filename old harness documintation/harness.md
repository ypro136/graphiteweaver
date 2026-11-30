# Harness Core Loop

The main orchestration engine. Two execution modes:

## Modes

### Single-Loop Mode (Default)
`run_single()` — one reasoning loop for the whole task.

### Planner Mode (Multi-Agent)
`HARNESS_PLANNER=1` → `run_with_planner()` decomposes task into steps via the planner agent, runs each step with a **FRESH context**, carries the work log (done summaries) forward between steps.

## Entry Point

```python
harness.run(task: str, tools_dict: dict, prior_context: str = "")
```

Dispatches based on `config.USE_PLANNER` (set via `HARNESS_PLANNER=1` env var).

## Reasoner System Prompt

The reasoner sees a compressed log of prior tool calls (one line each) and the current task. It must choose EXACTLY ONE next action as JSON:

```json
{"thought": "<=2 lines", "action": "tool", "tool": "<name>", "args": {...}, "goal": "<why>"}
{"thought": "<=2 lines", "action": "done", "summary": "<=2 lines"}
```

Key directives:
- **CODER-FIRST**: 90-100% of code from `call_coder` (one function/class per call)
- **STOP RULE**: When last verification succeeded (exit 0) and matches task goal → DONE
- **READ-BEFORE-EDIT GATE**: `replace_in_file`/`write_file` on existing files require prior read
- **ANTI-READ RULES**: Symbol index in prompt = no exploration reads needed
- **THOUGHT**: One short line of why alongside every tool call

## Prompt Building

### Context Blocks (Injected Every Prompt)
1. **Project Instructions** — AGENTS.md / CLAUDE.md / opencode.json instructions (binding)
2. **References** — Named external directories (use `list_reference`/`read_reference`/`grep_reference`)
3. **Available Skills** — Call `skill(id=...)` to load instructions before acting when relevant
4. **Skills Referenced in Task** — `@skill-id` mentions expanded automatically

### History Folding
- `KEEP_RECENT` (default 24): Newest log entries always shown raw
- `CONDENSE_EVERY` (default 16): Older entries folded into condensation summary in batches
- **Exception**: `read_function`, `file_outline`, `read_file`, `read_reference`, `call_coder`, `skill`, `get_plan` results are **NEVER compressed** — they contain exact source text needed for `replace_in_file`

### Result Rendering
- Content tools (above): Delivered verbatim up to `VERBATIM_RESULT_CHARS` (64K) with paging marker beyond
- Other tools: Condensed via condenser model to `PROMPT_RESULT_CHARS` (24K), hard-truncated with marker if condenser fails
- Full results always preserved in log (1MB cap)

### Token Budget
Prompt built to fit `MAX_TOKENS_PER_PROMPT` (32K estimated). Older entries omitted with note.

## Guards & Nudges

### Auto-Nudge (Deterministic Loop Breakers)
1. **Repeated identical call**: Same tool + args twice in a row → warning to not repeat
2. **3x same tool success**: No new info → if goal verified, output done; else pick different tool
3. **5x success no verification**: Reading/rewriting ≠ progress → next step must be build/run/verify or done

### Done Validation (`_done_problem`)
Rejects `done` when:
- No tool calls performed yet
- Code files changed since last successful verification (build/compile/run_bash)
- **Exception**: Doc/config files (markdown, JSON, YAML, .toml, etc.) = deliverable itself, no build needed
- `_BAD_DONE_CAP` (2): Accept after 2 rejections for unverified code writes

### Read-Only Loop Guards
1. **Exact duplicate read**: Same tool + args + identical result run 2+ times → refused
2. **Trailing reads**: ≥`_MAX_TRAILING_READS` (4) read-only calls in a row with zero changes → refused, must change state
3. **Re-read own write**: `read_file` on file just written, unchanged → refused

### Write Deduplication
- `write_file` with identical content to last write → refused
- `replace_in_file` on unchanged file → refused

## Single-Loop Execution (`run_single`)

### Per-Step Flow
1. Check budgets (tokens, USD, wallclock)
2. Build prompt (workspace map, plan, schemas, history, nudges)
3. Call reasoning model (`router.call_json`)
4. Parse action (lenient: accepts tool name in `action` field)
5. Validate args + plugin `fire_before` hook
6. Anti-loop guards (retry cap, duplicate reads, trailing reads, re-read own write, duplicate write)
7. Execute tool
8. Plugin `fire_after` hook
9. Grade result:
   - `semantic` → success, reset attempt counter
   - `soft`/`hard` → `classify_recovery` (SemIf) → `retry`/`fix_and_retry`/`escalate`/`abort`
10. Log tool call with verdict, tokens, USD, recovery
11. Loop until `done` or max steps

### Budgets (Per-Run)
- `MAX_STEPS_PER_TASK` (60)
- `MAX_TOKENS_PER_TASK` (300K)
- `MAX_USD_PER_TASK` (1.00, 0 disables)
- `MAX_WALLCLOCK_S` (3600)
- `MAX_RETRIES_PER_CALL` (3): Identical failing call refused after this many

### Temperature Control
- Default: 0.2
- Raised to 0.5 on repeated identical failure or no-tool-count ≥1

### Prompt Log Dump
At end of every run: writes all recorded prompts (system+user+assistant per call) to `PROJECT_DIR/prompts/` for token-savings analysis, debugging, audit.

## Planner Mode (`run_with_planner`)

### Phase 1: Planner Decomposition
Calls `planner.decompose_task()` → list of steps with:
- `goal`: What to do
- `files`: Files to create/modify
- `verification`: How to verify success
- `depends_on`: Step numbers this depends on

Saved to `plan.md` (persistent).

### Phase 2: Step Execution
For each step:
1. Fresh workspace map
2. Build step context: goal + files + verification + deps + work log + tool schemas
3. Run `run_single` with:
   - `system_prompt=planner.STEP_REASONER_SYSTEM` (coder-first, structured done summary)
   - `max_steps_override=MAX_STEPS_PER_STEP` (default 15)
   - `work_log`: Notes from previous steps
   - `extra_context`: Project instructions + step context
4. Capture done summary as work log entry
5. **No-op guard**: Fix-ish step that declares done WITHOUT successful writes → rejected, retry once with explicit nudge
6. Retry once on failure with "previous attempt failed" nudge + higher temperature (0.6)

### Work Log
Accumulates after each step, saved to `work_log.md`. Contains structured summaries:
```
Files: matrix.h, matrix.cpp
Bugs: none
Architecture: Matrix class with vector<vector<double>> storage...
Next step needs: Matrix API is Matrix(int rows, int cols)...
```

### Audit Phase (After All Steps Complete)
Runs `planner.run_audit_recommendations()` — asks reasoning model to recommend what a HUMAN reviewer should audit (security, edge cases, OEM quirks, missing test coverage — things automated verification CANNOT catch). Output saved to `audit.md`. Best-effort: failure does NOT undo project completion.

## Prior Session Context (`--continue`)

`harness.prior_session_block()` builds compact context from this project's log:
- Groups entries by base task (planner steps folded into parent)
- Summarizes most recent sessions: plan, outcome, recent verified calls
- Injected into prompts so new runs can build on verified history

## Tool Scoping

`get_schemas(scope)` filters tools by task keywords:
- `adb_*` only when task mentions android/adb/device/phone/apk/logcat/emulator
- `mcp__*` only when task mentions batho/graph/knowledge/mcp
- Saves thousands of prompt tokens per turn

Set `HARNESS_TOOL_SCOPE=0` to disable.

## Configuration Constants

| Constant | Default | Description |
|----------|---------|-------------|
| `MAX_STEPS_PER_TASK` | 60 | Max reasoning steps per task |
| `MAX_STEPS_PER_STEP` | 15 | Max steps per planner step |
| `MAX_TOKENS_PER_PROMPT` | 32,000 | Estimated prompt token budget |
| `MAX_TOKENS_PER_TASK` | 300,000 | Total token budget per run |
| `MAX_USD_PER_TASK` | 1.00 | USD budget per run (0=disabled) |
| `MAX_WALLCLOCK_S` | 3600 | Wall-clock timeout |
| `KEEP_RECENT` | 24 | Raw log entries kept |
| `CONDENSE_EVERY` | 16 | Batch size for history condensation |
| `PROMPT_RESULT_CHARS` | 24,000 | Per-result cap in prompt |
| `VERBATIM_RESULT_CHARS` | 64,000 | Cap for content tools in prompt |
| `REASONER_MAX_TOKENS` | 8192 | Reasoner output budget |
| `CODER_MAX_TOKENS` | 8192 | Coder output budget |
| `MAX_BUMP_TOKENS` | 16384 | Ceiling for JSON truncation bump retries |