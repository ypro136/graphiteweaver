# SemIf — Semantic Interface Filter

Harness-facing shim over `semif_runtime`. Works **without** the runtime too (rule-based recovery + lexical relevance), so a missing GGUF/llama-cpp install degrades the harness instead of killing it. Check `semif.AVAILABLE`.

## Recovery Policy (`HARNESS_SEMIF_RECOVERY`)

| Mode | Behavior |
|------|----------|
| `fallback` (default) | Deterministic rules first for known failure patterns (permission denied, segfault, compile errors, flaky network...), local SemIf only for the rest |
| `always` | Always ask the SemIf runtime (old behavior) |
| `rules` | Never ask SemIf |

The ≥3-attempt escalation cap is enforced here AND inside the runtime.

## Recovery Classification

`classify_recovery(signal_class, detail, attempt)` → `"retry" | "fix_and_retry" | "escalate"`

- `retry` → re-run unchanged
- `fix_and_retry` / `escalate` → reasoner gets the compressed error

### Rule-Based Recovery (fallback/default mode)

```python
_FLAKY = re.compile(r"rate limit|429|temporar|connection (reset|refused|error)|\b50[023]\b|"
                    r"condenser returned no answer|try again|network is unreachable", re.I)
_NEEDS_CHANGE = re.compile(
    r"permission denied|exit 126|exit 127|command not found|no such file|not found|"
    r"segmentation fault|exit 139|core dumped|compile failed|build failed|undefined reference|"
    r"syntaxerror|nameerror|importerror|modulenotfounderror|traceback|assertionerror|"
    r"timeout after|exit [1-9]\d*|\berror\b", re.I)
```

Logic:
1. If `attempt >= 3` → `"escalate"`
2. If `_FLAKY` matches detail → `"retry"` (flaky network/rate limit)
3. If `_NEEDS_CHANGE` matches detail → `"fix_and_retry"` (code change needed)
4. If SemIf available and mode != "rules" → call runtime
5. Fallback: `"retry"` if soft, `"fix_and_retry"` if hard

### SemIf Runtime Recovery

When available (`AVAILABLE=True`), calls `semif_runtime.api.classify_recovery()`. Maps:
- `"retry"` → `"retry"`
- `"retry_with_tweak"` → `"fix_and_retry"`
- `"escalate"` → `"escalate"`

Falls back to rule-based on any exception.

## Relevance Scoring

`relevance(query, chunks)` → `[(chunk, score)]` best-first

Uses local SemIf runtime when available; lexical overlap fallback when missing or raises.

`relevance_scores(query, chunks)` → scores **ALIGNED with input order** (relevance() returns best-first, which silently breaks callers that index back into their own list).

### Lexical Fallback

```python
_STOP = {"the", "a", "an", "of", "in", "is", "to", "for", "and", "on", "it", "this", "that", "what", "how", "where"}

def _lexical(query, chunks):
    qw = {w for w in re.findall(r"[a-z0-9_]+", query.lower())} - _STOP
    out = []
    for c in chunks:
        cw = set(re.findall(r"[a-z0-9_]+", str(c).lower()))
        out.append((c, (len(qw & cw) / max(1, len(qw))) if cw else 0.0))
    return sorted(out, key=lambda x: -x[1])
```

## Grading Passthroughs (Unused by harness.py Today)

| Function | Runtime | Fallback |
|----------|---------|----------|
| `verdict(goal, tool, signal_class, detail)` | `_verdict()` | `"ok"` if semantic else `"fail"` |
| `gate(chunk, current_goal)` | `_gate()` | `True` (let it through) |

## Availability

- `AVAILABLE`: `True` if `semif_runtime` imported successfully
- `IMPORT_ERROR`: Error string if import failed

Tries to reuse the venv llama-cpp install from `semif/venv/lib/python*/site-packages` so system python can load the local engine.

## Environment

- `HARNESS_SEMIF_RECOVERY` — `fallback|always|rules` (default: fallback)