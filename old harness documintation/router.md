# Router — Multi-Provider Model Client

Handles all LLM calls for three roles: **reasoning**, **coder**, **condense**. Supports multiple providers with automatic fallback chains, client-side throttling, rate-limit handling, and JSON extraction/repair.

## Architecture

### Provider Fallback Chains
Each role uses a fallback chain: `"provider:model|provider2:model2"`. The router walks the chain on provider failures.

### Client-Side Throttle
Per-provider `min_interval` (from config) enforced via `_throttle()` — prevents 429s on free tiers.

### Error Handling
| HTTP Code | Behavior |
|-----------|----------|
| 429 (daily limit) | `DailyLimitError` → fail fast, skip to next ref in chain |
| 429 (per-minute) | Back off (Retry-After header or "Please try again in X" message), retry |
| 400/402/404/413/422 | Never retried → next ref in chain (400 on `response_format` falls back to prompt-based JSON once) |
| 5xx | Quick retries (3x), then next ref |

### Daily Limit Exhaustion Tracking
Once a `provider:model` hits its daily limit during a run, it's added to `_DAILY_EXHAUSTED` and **skipped for ALL subsequent calls** — no point retrying, daily limits don't reset mid-run. Cleared by `reset_prompt_log()` at start of each run.

## Core Functions

### `call(role, messages, max_tokens=2000, temperature=0.2, json_mode=False, retries=5, tool_specs=None, min_otp=None)`
Low-level call. Returns `(text, prompt_tokens, completion_tokens)`.

**Parameters:**
- `role`: `"reasoning"`, `"coder"`, or `"condense"`
- `messages`: List of `{"role": "...", "content": "..."}`
- `tool_specs`: Optional OpenAI-format tools array. When provided AND `(provider, model)` matches `native_tools_models`, sends `tools` + `tool_choice: 'required'` and synthesizes harness JSON action from model's `tool_calls`.
- `min_otp`: Skip providers whose `otp_cap` < this value. Used by `call_json` when JSON-truncation retry needs bigger `max_tokens` than first provider can accept (e.g., Groq caps at 1000 → skip to OpenRouter).

### `call_json(role, messages, max_tokens=2000, tool_specs=None, temperature=0.2)`
Call and parse JSON. Returns `(dict, prompt_tokens, completion_tokens)` with tokens summed over every attempt.

**Retry Logic:**
1. Empty content (hidden reasoning ate budget) → retry with `max_tokens * 3`
2. Truncated (finish_reason="length" or token/brace heuristic) → progressive bump: 2x, 4x, 8x... capped at `MAX_BUMP_TOKENS` (16384). When bumped exceeds chain's `otp_cap`, passes `min_otp=bumped` to skip cap-limited providers.
3. Malformed but not truncated → one "JSON only" repair round at largest budget tried
4. Repetition loop detected → repair with temperature 0.6 and explicit "STOP analyzing" hint

## JSON Extraction (`_extract_json`)

Robust parsing that handles:
- `思考` blocks (stripped via `_THINK` regex)
- Markdown fences (only stripped if they WRAP the reply; fences inside string values preserved)
- Raw newlines/tabs inside JSON strings (repaired via `_repair_json`)
- Flint-style spurious empty strings between comma and next key: `," "key":`, `,""key":`, `,"{"key":` (fixed via `_sanitize_json` fixpoint iteration)
- Prose around the object — finds top-level `{...}` spans string/escape aware (`_balanced_objects`)
- Prefers last object that looks like a harness action (has `action` or `tool`)

## Native Tool Calling

When `tool_specs` provided AND `(provider, model)` matches `native_tools_models`:
1. Sends `tools` + `tool_choice: 'required'`
2. Model emits structured `tool_calls`
3. `_synthesize_action_from_tool_calls` converts to harness JSON action:
   - `done` tool_call → `{"action":"done","summary":...,"thought":content}`
   - Other tool_call → `{"tool":name,"args":{...},"thought":content}`
4. Takes FIRST tool_call only (one action per reasoning step)
5. Tolerates empty/malformed arguments via `_raw_arguments` passthrough

If provider/model doesn't support native tools → falls back to text-based JSON (`json_mode`).

## Native JSON Mode

When `json_mode=True` (and no `tool_specs`):
- `native_json=True` providers → sends `response_format: {type: "json_object"}`
- `native_json=False` (Groq) → appends `_JSON_SYS` system message for prompt-based JSON
- Per-model opt-in via `native_json_models`

400 handler already pops `response_format` and retries with prompt-based JSON if model rejects it.

## Reasoning Params (OpenRouter)

Only for `role="reasoning"` and `provider="openrouter"`. All opt-in via env:
- `HARNESS_REASONING_EFFORT` → `reasoning: {effort: "low"}`
- `HARNESS_REASONING_MAX_THINK_TOKENS` → `reasoning: {max_tokens: N}`
- `HARNESS_REASONING_EXCLUDE` → `reasoning: {exclude: true}`
- `HARNESS_REASONING_FREQUENCY_PENALTY` → `frequency_penalty` (breaks repetition loops on llama-family)

Auto-popped on 400 if model rejects.

## Prompt Logging

Every `call()`/`call_json()` records full message list + response to `_PROMPT_LOG` for end-of-run dump.

**Dump format** (`router.dump_prompts(dir_path)`):
```
<dir>/001_reasoning.txt
<dir>/002_condense.txt
...
<dir>/_summary.txt  (totals + per-call listing + per-role breakdown)
```

Each file contains the exact messages the model saw (including retries).

## Record/Replay Cache (Deterministic Evals)

- `HARNESS_REPLAY=record` — Record all calls to cache file
- `HARNESS_REPLAY=replay` — Replay from cache (fails if miss)
- `HARNESS_REPLAY_FILE=path` — Cache file (default: `replay_cache.jsonl`)
- Cache keyed by `(role, messages, max_tokens, json_mode)` SHA256

## Rate-Limit Backoff (`_record_429_and_compute_wait`)

Per-(provider, model) consecutive-429 streak. **Reset on any successful reply** — next 429 starts backover from minimum (5s).

Wait priority:
1. `is_exact=True` (parsed from "Please try again in X" message, +0.3s buffer): Use as-is, uncapped
2. `Retry-After` header > 0: `min(header, exp_backoff)` — cap at our backoff level
3. No retry_after: Exponential backoff (5, 10, 20, 40, 60 — capped at 60s), RESET on success

## Groq OTPM Handling

Groq free tier caps every request at 1000 `max_tokens`. Pre-clamped before send. If dynamic cap is even smaller, `_OTPM_RE` detects "Request too large ... Limit N, Requested M" 429, auto-lowers `max_tokens` to `limit - 50` and retries **immediately (no sleep)** — this is NOT a time-based rate limit.

## Error Classes

| Class | Meaning |
|-------|---------|
| `OpenRouterError` / `RouterError` | Base exception |
| `ChainFallback` | Server overloaded — move to next ref in chain |
| `BadRequestError` | Request can never succeed on this ref (bad model id, no endpoints, no credits) |
| `DailyLimitError` | Daily limit hit — fail fast, switch provider |

## Free Requests Left (OpenRouter)

`_free_requests_left("openrouter")` → queries `https://openrouter.ai/api/v1/key` for `free_model_daily_requests.remaining` and `limit`. Best-effort.

## Finish Reason Tracking

`_LAST_FINISH` set on every 200 response. `"length"` = definitely truncated by output cap; any other known value = model stopped on its own (bigger budget won't help). None = unknown (some providers omit it) → callers fall back to token/brace heuristic.