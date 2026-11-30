# Configuration

All configuration is driven by environment variables, with a `.env` loader (no python-dotenv dependency). The `.env` file is loaded from the current directory or the harness root.

## .env Format
```
KEY=value
# Comments supported
export KEY=value  # Also accepted
```
Real environment variables **win over** `.env`; empty values are ignored.

## Provider Registry (`PROVIDERS`)

Each provider exposes an OpenAI-compatible chat endpoint. Configuration per provider:

| Field | Description |
|-------|-------------|
| `url` | API endpoint |
| `key_env` | Environment variable for API key |
| `daily_marks` | Substrings (case-insensitive) that identify daily-limit errors in error message AND raw body |
| `min_interval` | Client-side throttle (seconds) between requests to this provider |
| `native_json` | Whether provider supports `response_format: json_object` (default: true) |
| `native_json_models` | Substring match list for per-model opt-in to native JSON |
| `native_tools` | Whether provider supports native OpenAI tool calling (default: false) |
| `native_tools_models` | Substring match list for per-model opt-in to native tool calling |
| `otp_cap` | Per-request output token cap (e.g., Groq free tier = 1000) |

### Default Providers
- **openrouter** — `https://openrouter.ai/api/v1/chat/completions`, key: `OPENROUTER_API_KEY`, daily marks: "per-day", "per day", "free-models-per-day", "per month", min_interval: 3.2s, native_tools_models: ["flint"]
- **gemini** — `https://generativelanguage.googleapis.com/v1beta/openai/chat/completions`, key: `GOOGLE_API_KEY`, daily marks: "perday", "per day", "daily", min_interval: 6.5s
- **groq** — `https://api.groq.com/openai/v1/chat/completions`, key: `GROQ_API_KEY`, daily marks: "per day", "(tpd)", "(rpd)", "daily", native_json: false, native_tools_models: ["gpt-oss"], min_interval: 6.0s, **otp_cap: 1000**
- **cerebras** — `https://api.cerebras.ai/v1/chat/completions`, key: `CEREBRAS_API_KEY`, daily marks: "per day", "daily", "tokens per day", min_interval: 2.2s
- **github** — `https://models.github.ai/inference/chat/completions`, key: `GITHUB_TOKEN`, daily marks: "per day", "daily", "byday", min_interval: 4.5s
- **mistral** — `https://api.mistral.ai/v1/chat/completions`, key: `MISTRAL_API_KEY`, daily marks: "per day", "daily", "monthly", min_interval: 1.2s

Override per-provider interval: `HARNESS_MIN_INTERVAL_<PROVIDER>=seconds`

## Role Models

Role model refs: `"provider:model"` or fallback chain `"provider:model|provider2:model2"`.

| Role | Env Var | Default |
|------|---------|---------|
| Reasoning | `HARNESS_REASONING_MODEL` | `openrouter:deepseek/deepseek-r1:free` |
| Coder | `HARNESS_CODER_MODEL` | `openrouter:qwen/qwen-2.5-coder-32b-instruct:free` |
| Condense | `HARNESS_CONDENSE_MODEL` | `openrouter:meta-llama/llama-3.3-70b-instruct:free` |

Run `check_openrouter.sh` to discover working free models and write your picks.

## Local SemIf
- `SEMIF_PATH` — Path to semif runtime (default: `./semif`), kept for compat; runtime is imported directly

## Budgets (Hard Caps, Enforced by Harness Code)

| Env Var | Default | Description |
|---------|---------|-------------|
| `HARNESS_MAX_RETRIES` | 3 | Identical failing call refused after this many |
| `HARNESS_MAX_STEPS` | 60 | Max reasoning steps per task |
| `HARNESS_MAX_PROMPT_TOKENS` | 32,000 | Estimated prompt token budget (chars/4) |
| `HARNESS_MAX_TOKENS` | 300,000 | Total token budget per run |
| `HARNESS_MAX_USD` | 1.00 | USD budget per run (0 disables) |
| `HARNESS_MAX_WALLCLOCK_S` | 3600 | Wall-clock timeout in seconds |

## Planner Mode
| Env Var | Default | Description |
|---------|---------|-------------|
| `HARNESS_PLANNER` | 0 | Set to "1" to enable multi-agent planner mode |
| `HARNESS_MAX_STEPS_PER_STEP` | 15 | Max reasoning calls per step in planner mode |
| `HARNESS_USD_PER_MTOK_IN` | 0 | USD per 1M input tokens for reasoning model (free=0) |
| `HARNESS_USD_PER_MTOK_OUT` | 0 | USD per 1M output tokens for reasoning model (free=0) |

## Output Budgets (Per-Response)

| Env Var | Default | Description |
|---------|---------|-------------|
| `HARNESS_REASONER_MAX_TOKENS` | 8192 | Reasoner per-response output budget |
| `HARNESS_PLANNER_MAX_TOKENS` | 8192 | Planner per-response output budget |
| `HARNESS_CODER_MAX_TOKENS` | 8192 | `call_coder` per-response output budget |
| `HARNESS_MAX_BUMP_TOKENS` | 16384 | Ceiling for `call_json`'s progressive truncation-bump retries |

## Reasoning (Chain-of-Thought) Suppression for OpenRouter

OpenRouter reasoning models (DeepSeek-R1, Nemotron-Ultra, flint-style) can burn the entire `max_tokens` budget on 思考 text as ordinary content and never reach the JSON action.

**Pick ONE** (all map to OpenRouter's unified `reasoning` param):

| Env Var | Effect |
|---------|--------|
| `HARNESS_REASONING_EFFORT=low` | `reasoning: {effort: "low"}` (or "minimal"/"none") |
| `HARNESS_REASONING_MAX_THINK_TOKENS=512` | `reasoning: {max_tokens: 512}` (reliable cap) |
| `HARNESS_REASONING_EXCLUDE=1` | `reasoning: {exclude: true}` (hide think output) |

Sent only for `provider=openrouter` and only on the reasoning role. Auto-popped and retried if model rejects it.

Optional frequency penalty for reasoning role (OpenRouter honors for llama-family like flint-v1.0):
- `HARNESS_REASONING_FREQUENCY_PENALTY=0.0` — Modest positive value breaks repetition loops

## Prompt Shaping

| Env Var | Default | Description |
|---------|---------|-------------|
| `HARNESS_PROMPT_RESULT_CHARS` | 24,000 | Per-result cap in the PROMPT (log keeps 1MB); results exceeding this go through the condenser |
| `HARNESS_VERBATIM_RESULT_CHARS` | 64,000 | Content tools (`read_file`/`read_function`/`call_coder`/...) are NEVER condensed; cap in the prompt, with a paging marker beyond this |
| `HARNESS_KEEP_RECENT` | 24 | Newest log entries always shown raw |
| `HARNESS_CONDENSE_EVERY` | 16 | Fold older entries into a summary in batches of this size |

## Condenser Control
- `HARNESS_CONDENSE=0` — Disable condenser entirely (hard-truncate with marker)

## Storage: Projects

Each project = its own directory:
```
projects/<name>/
  workspace/
  plan.md
  symbol_index.json
  compressed_log.jsonl
```

| Env Var | Default | Description |
|---------|---------|-------------|
| `HARNESS_PROJECTS_DIR` | `./projects` | Root for all projects |
| `HARNESS_PROJECT` | `default` | Project name |
| `HARNESS_PROJECT_DIR` | `$PROJECTS_DIR/$PROJECT` | Project directory (resolved) |
| `HARNESS_WS` | `$PROJECT_DIR/workspace` | Workspace directory |
| `HARNESS_LOG` | `$PROJECT_DIR/compressed_log.jsonl` | Log file path |

## Log Rotation
- `HARNESS_LOG_MAX_BYTES` (default 25,000,000 / 25 MB) — When log grows past cap, rotated to `<log>.1` (one generation kept). `0` disables rotation. `read_log()` reads both generations.

## Secret Scrubbing
On write, any environment variable matching `(API_KEY|TOKEN|SECRET|PASSWORD)` (case-insensitive, length ≥8) is replaced with `[REDACTED]` in the log/prompt.

## Tool Scoping
- `HARNESS_TOOL_SCOPE=1` (default) — Drop tool groups with no keyword hint in task text
- `HARNESS_TOOL_SCOPE=0` — Disable, keep every tool

Keyword classes:
- `adb_*` : only when task mentions `android|adb|device|phone|apk|logcat|emulator`
- `mcp__*` : only when task mentions `batho|graph|knowledge|mcp`

## User Tools Visibility
- `HARNESS_ALLOW_USER_TOOLS=0` — Hides `msg_user`/`ask_user` completely (automation mode)

## HTTP Timeout
- `HARNESS_HTTP_TIMEOUT=120` — Request timeout in seconds

## Replay Cache (Deterministic Evals)
- `HARNESS_REPLAY=record|replay` — Record or replay mode
- `HARNESS_REPLAY_FILE=path` — Cache file (default: `replay_cache.jsonl`)

## Instructions/References/Skills Limits
- `HARNESS_MAX_INSTRUCTIONS_CHARS=32000` — Max chars for combined instructions
- `HARNESS_REFERENCE_MAX_BYTES=2000000` — Max bytes to read from a reference file
- `HARNESS_REFERENCE_MAX_GREP_MATCHES=200` — Max grep matches in references
- `HARNESS_REFERENCE_PATTERN_MAX=200` — Max pattern length for reference grep

## Sandbox
- `HARNESS_SANDBOX=bwrap` — Enable bubblewrap sandbox (opt-in)
- `HARNESS_SANDBOX_NET=1` — Allow network in sandbox
- `HARNESS_PASS_ENV=A,B` — Comma-separated env vars to pass to subprocesses

## Batho (Tree-Sitter Indexer)
- `HARNESS_NO_BATHO=1` — Disable Batho (used by smoke tests to keep them fast)

## Model Keys (Required)
At least one provider API key must be set:
```
OPENROUTER_API_KEY=sk-or-...
GOOGLE_API_KEY=AIza...
GROQ_API_KEY=gsk_...
CEREBRAS_API_KEY=csk-...
GITHUB_TOKEN=github_pat_...
MISTRAL_API_KEY=...
```

## Web Search
- `YDC_API_KEY` — You.com API key for `search_web` (falls back to free profile: 100 queries/day, no key)
- `YOUCOM_MCP_URL` — MCP endpoint override (default: `https://api.you.com/mcp`)

## Android
- `ANDROID_HOME` — Required for `adb_install`/`adb_logcat` (passed via `HARNESS_PASS_ENV`)

## SemIf Log
- `SEMIF_LOG` — Path to semif log (default: `$PROJECT_DIR/semif_log.jsonl`)