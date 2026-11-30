# Tail — Log Rendering for CLI

Formats `compressed_log.jsonl` entries for terminal display. In planner mode, also renders step boundaries (`[STEP N/M]`) and plan entries distinctly so the user can see the multi-agent flow in the live output.

## Core Functions

### `read_new(path, pos)` → `(new_pos, entries)`
Read new JSONL entries from the log file since byte position `pos`. Returns `(new_pos, entries)`. Handles partial lines (appends in progress) by catching `JSONDecodeError`.

### `render(e, idx)` → `string`
Format a log entry for terminal display. Returns an ANSI-colored string.

## Entry Type Rendering

### Plan Entries (Planner Mode)
```python
if kind == "plan":
    # Purple
    "\033[95m{step} PLAN {text}\033[0m"
```

### Decision Entries (Reasoning Model's Thought)
```python
if kind == "decision":
    # Check if planner-mode step entry
    if _is_step_entry(e):
        # Yellow with step badge
        "\033[93m[STEP {num}/{total}] \033[0m{text}"
    # Dim
    "\033[2m{step} THINK {text}\033[0m"
```

### Tool Call Entries
```python
if kind == "tool_call":
    # Color by verdict
    success    → Green  (\033[92m)
    soft_fail  → Yellow (\033[93m)
    hard_fail  → Red    (\033[91m)
    other      → Reset  (\033[0m)

    Format:
    "{color}{step} {verdict:>10} {tool}: {target}\033[0m"
    "          └ {detail}"                    (dim)
    "          | {result}"                    (dim, truncated to 60 chars)
```

### Malformed Action (Harness Nudges)
```python
# Red
"\033[91m{step} WARN {text}\033[0m"
```

### Summary (Done / Stopped)
```python
if kind == "summary":
    if _is_step_entry(e):
        # Green with step badge
        "\033[92m[STEP {num}/{total}] DONE {text}\033[0m"
    elif "completed all" in text:
        "\033[92m{step} DONE {text}\033[0m"
    elif "stopped" in text:
        "\033[91m{step} DONE {text}\033[0m"
    else:
        "\033[92m{step} DONE {text}\033[0m"
```

### Condensation
```python
# Dim
"\033[2m{step} FOLD {summary[:100]}\033[0m"
```

### Unknown Kind
```python
"{step} {kind}: {text[:80]}"
```

## Planner Mode Helpers

### `_is_step_entry(e)` → bool
Check if log entry belongs to a planner-mode step (task field contains `'[step N/M'`).

### `_step_info(e)` → `(step_num, total_steps)` or `(None, None)`
Extract step number and total from step entry's task field.
Pattern: `"... [step 3/5: ..."`

## Used By

- `cli.py` — `live()` thread for incremental rendering, `stats()` ticker for status line
- `cli.py` — `-n` tail mode and `--log` for manual viewing

## ANSI Colors Used

| Code | Color | Usage |
|------|-------|-------|
| `\033[95m` | Magenta | Plan entries |
| `\033[93m` | Yellow | Step badges, soft_fail |
| `\033[92m` | Green | Success, step done |
| `\033[91m` | Red | Hard_fail, warnings, stopped |
| `\033[2m` | Dim | Details, results, condensations |
| `\033[0m` | Reset | End color |

## Incremental Reading

`read_new()` enables efficient tail -f style rendering:
- Opens file, seeks to last position
- Reads only new bytes
- Handles partial lines gracefully (continues on next call)
- Returns updated position for next call