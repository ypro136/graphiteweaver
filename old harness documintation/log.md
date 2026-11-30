# Log System — Append-Only Compressed Log

The single source the reasoner prompt is built from. Secrets scrubbed on write. Size-capped with one-generation rotation.

## Log Entry Types

### Tool Call (`tool_call`)
```json
{
  "kind": "tool_call",
  "task": "task_name",
  "step": 5,
  "goal": "why this tool",
  "tool": "write_file",
  "target": {"object": "path/to/file", "type": "call"},
  "args_digest": "sha256_16chars",
  "verdict": "success|soft_fail|hard_fail",
  "signal_class": "semantic|soft|hard",
  "detail": "one-line summary",
  "recovery": "continue|retry|fix_and_retry|escalate|abort",
  "attempt": 1,
  "result": "full output (capped at 1MB, newlines kept)",
  "tokens_in": 123,
  "tokens_out": 456,
  "usd": 0.000123,
  "semif_input": "...",
  "semif_conf": 0.95,
  "path": "path/to/file"  // only for write tools
}
```

### Reasoner Entry (`reasoner_entry`)
```json
{
  "kind": "plan|decision|summary|malformed_action",
  "task": "task_name",
  "step": 5,
  "text": "compressed text (≤300 chars)",
  "tokens_in": 123,
  "tokens_out": 456,
  "usd": 0.000123
}
```
- `plan`: Planner output
- `decision`: Reasoner thought + action
- `summary`: Final outcome / done summary
- `malformed_action`: Invalid model output

### Condensation (`condensation`)
```json
{
  "kind": "condensation",
  "task": "task_name",
  "source": "harness",
  "summary": "condensed history text",
  "kept_refs": [...],
  "dropped": 16,
  "covered": 40
}
```

## Secret Scrubbing

On write, any environment variable matching `(API_KEY|TOKEN|SECRET|PASSWORD)` (case-insensitive, length ≥8) is replaced with `[REDACTED]`.

## Log Rotation

- `HARNESS_LOG_MAX_BYTES` (default 25 MB, 0 disables)
- When log grows past cap: rotated to `<log>.1` (one generation kept)
- `read_log()` reads **both generations** (`.1` then current) so budgets/prompts stay coherent across rotation

## Result Normalization

- Keeps newlines/indentation (code!)
- Trims trailing spaces and blank runs (max 2 consecutive newlines)
- Capped at `RESULT_CAP` (1 MB) with truncation marker

## Budget Usage

`budget_usage(entries)` — Budgets derived from log, never tracked separately. Pass entries of current RUN (harness filters by task + start time) so earlier runs don't eat this run's budget.

Returns:
```python
{
  "steps": max_step,
  "tokens": sum(tokens_in + tokens_out),
  "usd": sum(usd)
}
```

## Functions

| Function | Description |
|----------|-------------|
| `tool_call(...)` | Log a tool call with all metadata |
| `reasoner_entry(task, step, kind, text, tokens...)` | Log reasoner decision/plan/summary |
| `condensation(task, source, summary, kept_refs, dropped, covered)` | Log history condensation |
| `read_log()` | Read both log generations, return list of parsed entries |
| `budget_usage(entries)` | Compute token/USD/step budgets from entries |
| `recent_tool_calls(task, limit=200)` | Tool calls for a task in current log file |
| `scrub(text)` | Redact secrets from text (uses current env) |
| `digest(obj)` | SHA256 of JSON-serialized args (16 chars) — full args never enter log |

## Log File Path

`config.LOG_PATH` → `$PROJECT_DIR/compressed_log.jsonl`

Set via `HARNESS_LOG` env var or `cli.py --project/--resume/--continue`.