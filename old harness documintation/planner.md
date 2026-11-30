# Planner + Prompt Builder — Multi-Agent Decomposition

When `HARNESS_PLANNER=1`, `harness.run()` delegates to `run_with_planner()`:
1. **Planner Agent** decomposes task into discrete steps
2. **Prompt Builder** constructs per-step context
3. **Reasoning Agent** (run_single) executes each step with FRESH context
4. **Work Log** (done summaries) carries context forward
5. **Audit Phase** recommends human review items after completion

## Planner Agent (`decompose_task`)

### System Prompt (PLANNER_SYSTEM)

**CRITICAL: CODER-FIRST SIZING** — Overrides everything below.
- 90-100% of code MUST come from `call_coder` (ONE function/class per call, max_tokens=8192)
- Size steps so each file produced fits ONE coder call
- If file > 1 class or 300+ lines → SPLIT across multiple steps
- Step 1: write skeleton + first class via `write_file`
- Steps 2..N: `read_function` → `call_coder` → `replace_in_file` to append

**Decomposition Rules:**
1. **NEVER create "read existing files" step** — Symbol index in every step prompt shows every existing function/class WITH signatures
2. **One cohesive unit per step** (function/class sized for ONE call_coder call)
3. **Group by logical phase** — but ONLY when each phase is one coder call
4. **Non-coding tasks**: Decompose by logical phases (diagnose → fix → verify)
5. **Step budget**: 4-10 tool calls per step (reasoning agent has MAX_STEPS_PER_STEP=15)
6. **Separate build and run/verify steps** — NEVER combine
7. **Minimum 2 steps**; multi-file projects: 6-15 steps
8. **Verification field**: Must describe HOW to verify (file exists, function defined, build passes)
9. **Idempotent**: If earlier step already applied change and state builds/passes → VERIFY and declare done
10. **depends_on**: Lists step numbers this step depends on (edits must depend on creator step)

### Output Format
```json
{
  "steps": [
    {"step": 1, "goal": "...", "files": ["..."], "verification": "...", "depends_on": []},
    {"step": 2, "goal": "...", "files": ["..."], "verification": "...", "depends_on": [1]}
  ]
}
```

### User Interaction During Planning
- `msg_user(text)` — Flag scope/direction issue
- `ask_user(questions=[...])` — When genuine ambiguity (target platform, tech stack, what "done" means)
- Batch related questions in ONE call
- Max 12 tool turns

### Fallback Plan
On any failure: single-step plan with the whole task.

### Post-Processing
- Strips any "read existing files" steps (belt-and-suspenders)
- Renumbers steps, ensures all fields exist

## Prompt Builder (`build_step_prompt`)

Constructs the user-message for the reasoning agent executing ONE step.

### Includes:
1. Original task
2. Full plan (with "← YOU ARE HERE" marker)
3. Current step: goal, files, verification, depends_on
4. Work log from previous steps (structured summaries)
5. Workspace map + **Symbol Index** (every existing API WITH signatures)
6. Tool schemas
7. Step budget reminder

### Symbol Index Reinforcement
Both `map_workspace()` (inline sigs) and `symbols()` (dedicated block) included — they reinforce each other. If `symbols()` fails, workspace map still has inline sigs.

## Step Reasoner System (STEP_REASONER_SYSTEM)

### Structured Done Summary (MANDATORY)
When declaring done, summary MUST follow:
```
Files: <comma-separated list or "none">
Bugs: <bugs/errors and how solved, or "none">
Architecture: <key decisions, data structures, algorithms, API signatures>
Next step needs: <what next step should know, or "nothing">
```

**Minimum 50 chars** — too short = next step lacks context.

### CODER-FIRST POLICY (Critical)
```
TO WRITE A NEW FILE:
  1. call_coder(prompt="Write <lang> <class/func> that <spec>.", context_path=<related file>)
  2. write_file(path=<new file>, content=<coder output>)

TO EDIT EXISTING FUNCTION:
  1. read_function(path=<file>, name=<function>) → exact current source with line numbers
  2. call_coder(prompt="Rewrite <function> to <new spec>. Current:\n<read output>", context_path=<file>)
  3. replace_in_file(path=<file>, old=<read output>, new=<coder output>)

TOO_LARGE SIGNAL:
  If call_coder returns "SPLIT the step into smaller substeps" →
  get_plan(new_text="<split current step>") and execute each substep

HAND-WRITING CODE = LAST RESORT:
  Only after coder fails 2+ times on SAME well-scoped function
  Glue code (one-line imports, trivial config) exempt
```

### Read-Before-Edit Gate (Enforced)
- `replace_in_file` REFUSES if file not read via `read_file`/`read_function` in this context
- `write_file` on EXISTING file REFUSES if not read first
- After successful edit, read cache invalidated → second edit needs fresh read

### Anti-Read Rules
Symbol index in prompt = API surface already available. Only valid reads:
- `read_function` for exact text for `replace_in_file`'s `old_str`
- `read_file` for small files (<50 lines) or whole-file rewrites
- `smart_read` with precise question when signature truncated

### Tool Selection Guide
| Tool | When to Use |
|------|-------------|
| Symbol Index (in prompt) | "What's the signature of X?", "Does X exist?" — FREE |
| `file_outline(path)` | Understand file layout (function/class line ranges) — ONE call |
| `read_function(path, name)` | Get EXACT source for `replace_in_file` old_str — RIGHT WAY |
| `smart_read(path, question)` | "How does X handle case Y?" — ~50 tokens, precise |
| `grep(pattern)` | "Where is X called/referenced?" |
| `read_file(path)` | ONLY small files (<50 lines) or whole-file rewrites |

### Efficiency Budget
- Max `MAX_STEPS_PER_STEP` reasoning calls (default 15)
- Clean coder-first edit: 3 calls (`read_function` → `call_coder` → `replace_in_file`)
- Clean new-file write: 2 calls (`call_coder` → `write_file`)
- By call 4: at least one `call_coder` result applied
- Never read same file twice when editing: `read_function` once, apply, re-read for second edit

## No-Op Step Guard

After each step, `run_with_planner` checks:
- `goal_needs_writes(goal)` — True for fix/edit/change/modify/update/add/remove/create/implement/write/repair/overlap/bug/patch/rename/refactor/resolve/correct
- `step_made_writes(step_label)` — At least one successful `write_file`/`replace_in_file`
- `step_verified(step_label)` — Successful build/compile/test/run_bash
- `done_summary_admits_no_files(summary)` — "Files: none/nothing/n/a/-"

If fix-ish step declares done WITHOUT writes AND not verified → **REJECTED**, retry once with explicit nudge.

## Work Log

Accumulates after each step, saved to `work_log.md`:
```
--- Step 1: Write Matrix class ---
Files: matrix.h, matrix.cpp
Bugs: none
Architecture: Matrix class with vector<vector<double>> storage...
Next step needs: Matrix API is Matrix(int rows, int cols)...
```

## Audit Recommendations (`run_audit_recommendations`)

Runs AFTER all steps complete, BEFORE returning "done". Asks reasoning model to recommend what a HUMAN should audit — things automated verification CANNOT catch.

### Context Provided:
- Original task
- Work log (per-step summaries)
- Symbol index (every function/class with signatures)
- Recursive workspace listing (ls -R, build artifacts filtered, file sizes shown)

### Risk Categories:
- **Security**: SQL/URI/intent injection, missing input validation, permissions
- **Concurrency/Lifecycle**: Race conditions, AlarmManager+BroadcastReceiver, coroutines
- **Edge Cases**: Null handling, empty collections, timezone/DST, locale formatting
- **Resource Leaks**: Unclosed cursors, orphaned alarms, notification channels, unregistered receivers
- **OEM/Platform Quirks**: Battery optimization, Doze mode, notification permissions, background launch
- **Compliance**: Privacy policy, hardcoded keys, minSdk/targetSdk alignment
- **Testing/Verifiability**: Paths with no coverage, critical functions untested, manual-only flows
- **Architecture/Maintainability**: Dependency cycles, leaky abstractions, missing error paths, logging

### Output Format (Markdown):
```markdown
## [HIGH] Short title — file:line

**Why**: 2-3 sentences explaining risk and why harness couldn't catch it.

**What to check**: Concrete steps — files to open, questions, manual tests.

**Suggested fix**: One-line sketch of how to address.
```

Severities: HIGH / MEDIUM / LOW. 5-12 recommendations. Ordered by severity then file path. Ends with summary paragraph.

### Sanitization
Some models emit pseudo-tool-call XML instead of prose. Stripped; if < 120 letters remain → rejected, stub written instead.

## Configuration

| Env Var | Default | Description |
|---------|---------|-------------|
| `HARNESS_PLANNER` | 0 | Set to "1" to enable |
| `HARNESS_MAX_STEPS_PER_STEP` | 15 | Max reasoning calls per step |
| `HARNESS_PLANNER_MAX_TOKENS` | 8192 | Planner output budget |