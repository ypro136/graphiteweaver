# Harness Documentation Index

This directory contains markdown documentation for each core module of the harness, extracted from the original Python source files.

## Core Modules

| File | Module | Description |
|------|--------|-------------|
| [tools.md](tools.md) | `tools.py` | Built-in tool set: file ops, code navigation, build/run, coder delegation, web search, user interaction, skills/references |
| [harness.md](harness.md) | `harness.py` | Main orchestration loop: single-loop and planner modes, prompt building, guards, budgets, audit phase |
| [config.md](config.md) | `config.py` | Configuration: providers, role models, budgets, reasoning suppression, prompt shaping, storage, secrets |
| [router.md](router.md) | `router.py` | Multi-provider model client: fallback chains, throttling, rate limits, JSON extraction/repair, native tools, replay cache |
| [log.md](log.md) | `log.py` | Append-only compressed log: entry types, secret scrubbing, rotation, budget usage |
| [planner.md](planner.md) | `planner.py` | Planner + Prompt Builder agents: decomposition rules, coder-first sizing, step reasoner, work log, audit |
| [semif.md](semif.md) | `semif.py` | Semantic Interface Filter: recovery classification (rules + runtime), relevance scoring |
| [mcp_client.md](mcp_client.md) | `mcp_client.py` | Generic MCP client: auto-discovery, stdio/HTTP, Batho integration |
| [plugins.md](plugins.md) | `plugins.py` | Python/JS plugin system: hooks (tool.before/after, chat, session), custom tools, bridge runtime |
| [commands.md](commands.md) | `commands.py` | Slash-commands: discovery, frontmatter, template expansion ($ARGUMENTS, $1..$9) |
| [opencode_config.md](opencode_config.md) | `opencode_config.py` | OpenCode config discovery: opencode.json/.jsonc, JSONC parser, merge rules |
| [instructions.md](instructions.md) | `instructions.py` | AGENTS.md/CLAUDE.md/opencode.json instructions loader |
| [references.md](references.md) | `references.py` | Named external directories: local paths, Git repos, sandboxed read-only tools |
| [skills.md](skills.md) | `skills.py` | Agent Skills (SKILL.md): discovery, frontmatter, auto-invoke, @mentions |
| [interact.md](interact.md) | `interact.py` | Model↔User interaction: msg_user, ask_user, terminal handler, timeouts |
| [cli.md](cli.md) | `cli.py` | One-command CLI: project management, REPL, live rendering, slash-commands |
| [tail.md](tail.md) | `tail.py` | Log rendering for CLI: incremental reading, ANSI colors, planner step badges |
| [evals.md](evals.md) | `evals.py` | Test runner: fixture cases, seed files, checks (file_exists, output_contains, log_verdict), replay cache |

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                         CLI (cli.py)                            │
│  Project mgmt · REPL · Live rendering · Slash-commands          │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                      HARNESS CORE (harness.py)                  │
│  Single-loop / Planner mode · Prompt building · Guards · Budgets│
└──────────────────────────┬──────────────────────────────────────┘
                           │
           ┌───────────────┼───────────────┐
           ▼               ▼               ▼
    ┌────────────┐  ┌────────────┐  ┌────────────┐
    │  ROUTER    │  │   TOOLS    │  │    LOG     │
    │ (router.py)│  │(tools.py)  │  │ (log.py)   │
    └────────────┘  └────────────┘  └────────────┘
           │               │               │
           ▼               ▼               ▼
    ┌────────────┐  ┌────────────┐  ┌────────────┐
    │  PROVIDERS │  │  BUILT-IN  │  │  ENTRIES   │
    │ (OpenRouter│  │  TOOLS     │  │  tool_call │
    │  Gemini,   │  │  read_file │  │  reasoner  │
    │  Groq,     │  │  write_file│  │  summary   │
    │  etc.)     │  │  call_coder│  │  condense  │
    │            │  │  build     │  │            │
    │            │  │  run_bash  │  │            │
    │            │  │  ...       │  │            │
    └────────────┘  └────────────┘  └────────────┘
                           │
           ┌───────────────┼───────────────┐
           ▼               ▼               ▼
    ┌────────────┐  ┌────────────┐  ┌────────────┐
    │  PLUGINS   │  │   MCP      │  │   SKILLS   │
    │ (plugins.py)│  │ (mcp_client)│ │ (skills.py)│
    └────────────┘  └────────────┘  └────────────┘
           │               │               │
           ▼               ▼               ▼
    ┌────────────┐  ┌────────────┐  ┌────────────┐
    │   REFERENCES   │  │  INSTRUCTIONS │ │  COMMANDS  │
    │ (references.py)│  │(instructions.py)│ │(commands.py)│
    └────────────┘  └────────────┘  └────────────┘
```

## Key Concepts

### Two Execution Modes
1. **Single-Loop** (default): One reasoning loop for entire task
2. **Planner Mode** (`HARNESS_PLANNER=1`): Multi-agent decomposition → per-step fresh context → work log carries forward

### Coder-First Policy
- 90-100% of code from `call_coder` (one function/class per call)
- Steps sized for ONE coder call
- `TOO_LARGE` signal → split via `get_plan`, don't hand-write

### Read-Before-Edit Gate
- `replace_in_file`/`write_file` on existing files **require** prior `read_file`/`read_function`
- Blind edits from memory **refused**
- After edit: read cache invalidated → next edit needs fresh read

### Symbol Index (Zero-Exploration Navigation)
- Every prompt includes `map_workspace()` + `symbols()` output
- Lists ALL functions/classes with **full signatures**
- No need to `read_file` to discover APIs

### Anti-Read Rules
- Symbol index = API surface already available
- Only valid reads: `read_function` for exact edit text, `smart_read` for precise questions, `grep` for references

### Budgets (Hard Caps)
- Steps, tokens, USD, wall-clock — enforced by harness code, never by model

### SemIf Recovery
- Rule-based for known patterns (flaky → retry, code errors → fix_and_retry)
- Local runtime for ambiguous cases
- ≥3 attempts → escalate to reasoner

### MCP Auto-Discovery
- `HARNESS_MCP_SERVERS="batho:batho mcp"` → 20 graph tools registered as `mcp__batho__*`
- No manual schema writing

### Project Isolation
- Each project = `projects/<name>/{workspace, plan.md, symbol_index.json, compressed_log.jsonl}`
- `--continue` restores prior session context from log

## Environment Variables Quick Reference

| Category | Key Variables |
|----------|---------------|
| **Providers** | `OPENROUTER_API_KEY`, `GOOGLE_API_KEY`, `GROQ_API_KEY`, `CEREBRAS_API_KEY`, `GITHUB_TOKEN`, `MISTRAL_API_KEY` |
| **Models** | `HARNESS_REASONING_MODEL`, `HARNESS_CODER_MODEL`, `HARNESS_CONDENSE_MODEL` |
| **Budgets** | `HARNESS_MAX_STEPS`, `HARNESS_MAX_TOKENS`, `HARNESS_MAX_USD`, `HARNESS_MAX_WALLCLOCK_S` |
| **Reasoning** | `HARNESS_REASONING_EFFORT`, `HARNESS_REASONING_MAX_THINK_TOKENS`, `HARNESS_REASONING_EXCLUDE` |
| **Planner** | `HARNESS_PLANNER=1`, `HARNESS_MAX_STEPS_PER_STEP` |
| **Tools** | `HARNESS_TOOL_SCOPE=1`, `HARNESS_ALLOW_USER_TOOLS=0` |
| **MCP** | `HARNESS_MCP_SERVERS` |
| **SemIf** | `HARNESS_SEMIF_RECOVERY=fallback\|always\|rules` |
| **Sandbox** | `HARNESS_SANDBOX=bwrap`, `HARNESS_PASS_ENV=A,B` |
| **Replay** | `HARNESS_REPLAY=record\|replay`, `HARNESS_REPLAY_FILE` |

## Related Specs

- `specs/001-baseline/` — Baseline spec
- `specs/002-large-project-speckit/` — Large project Speckit spec