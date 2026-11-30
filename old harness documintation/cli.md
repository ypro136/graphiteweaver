# CLI — One-Command Harness Interface

Like a mini claude CLI. Loads `.env` from cwd or harness root BEFORE config import.

## Usage

```bash
# Run a task
python3 cli.py "Create hello.py with add(a,b). Verify with run_bash."

# Interactive session
python3 cli.py

# List projects
python3 cli.py --projects

# Open/create a project
python3 cli.py --project NAME [task]

# Reopen by name or list number
python3 cli.py --resume NAME-or-N [task]

# Reopen most recent project + restore earlier-session context
python3 cli.py --continue [task]

# Show context (AGENTS.md, references, skills, commands, plugins)
python3 cli.py --context

# List discovered Agent Skills
python3 cli.py --skills

# List discovered slash-commands
python3 cli.py --commands

# Show loaded plugins and hooks
python3 cli.py --plugins

# Compact multi-session log viewer
python3 cli.py --view [TEXT] [--log PATH]

# Show last N log entries and exit
python3 cli.py -n 20 [--log PATH]
```

## Interactive Session (REPL)

```
┌─ harness ───────────────────────────────────┐
│ type a task, Enter to run. /quit or Ctrl-C. │
└─────────────────────────────────────────────┘

❯ your task here
```

### REPL Commands
| Command | Description |
|---------|-------------|
| `/quit`, `/exit`, `/q` | Exit |
| `/help`, `?` | Show help |
| `/log` | Show log path |
| `/context` | Show AGENTS.md, references, skills, plugins |
| `/commands` | List slash-commands |
| `/<command> [args]` | Run slash-command (e.g. `/speckit.specify ...`) |
| *(anything else)* | Run as task |

## Project Management

Each project: `projects/<name>/{workspace, plan.md, symbol_index.json, compressed_log.jsonl}`

### `list_projects()`
Returns `[(name, created_ts, last_edit_ts, files)]` sorted by last-edit descending.

### `use_project(name)`
Points config/tools at a project BEFORE importing harness. Idempotent. Sets:
- `HARNESS_PROJECT_DIR`
- `HARNESS_WS`
- `HARNESS_LOG`
- `HARNESS_PROJECT`
- `SEMIF_LOG` (for semif runtime)

## Command Details

### `--projects`
Lists all projects with created/last-edit timestamps and file counts.

### `--project NAME`
Opens/creates project. If task provided, runs it; else enters REPL.

### `--resume NAME-or-N`
Reopens project by name or list number (from `--projects`). Carries over plan.md + workspace.

### `--continue`
Reopens most recent project AND restores earlier-session context via `harness.prior_session_block()` — injects compact history of earlier sessions (plan, outcome, recent verified calls) into the new run.

### `--context`
Prints:
- PROJECT INSTRUCTIONS (AGENTS.md/CLAUDE.md)
- REFERENCES (from opencode.json)
- SKILLS (discovered)
- COMMANDS (slash-commands)
- PLUGINS (hooks and tools)

### `--skills`
Lists all discovered skills with ID, name, description, path.

### `--plugins`
Shows loaded plugins, hooks per event, and custom tools.

### `--commands`
Lists slash-commands with ID, description, source (agent/model).

### `--view [TEXT] [--log PATH]`
Compact multi-session viewer for current project's log:
- One block per session (grouped by base task, planner steps folded into parent)
- Shows calls, cost, outcome, last N entries per session
- Filter by TEXT in task name

### `-n N [--log PATH]`
Shows last N raw log entries with rendered output and exits.

## Slash-Commands

Tasks starting with `/` dispatched through commands registry:
- `/commands` or `/cmds` → lists commands
- `/<id> [args]` → expands command template, runs as task

Command expansion handles agent/model specification from command definition.

## Live Rendering

During task execution, two background threads:

### `live()` — Incremental Log Follow
- Follows log from task start (incremental reads, no full-file re-read)
- Renders each entry via `tail.render()` — shows reasoning thoughts, tool calls, verdicts, SemIf recovery decisions

### `stats()` — Status Ticker (every 2s)
Shows: `[N calls | M tok | $X.XXXX/$MAX] [STEP X/Y | Z calls] phase description`
- Detects planner mode: counts calls within current step
- Phase detection: "starting...", "acting on: ...", "success tool -> result", "finished: ...", "waiting for model..."

### Rendering Output (`tail.render`)
Color-coded:
- Tool calls: Green=success/semantic, Yellow=soft, Red=hard/fail
- Reasoner entries: Cyan
- Condensations: Magenta
- Timestamps: Dim

## Task Execution (`_run_one`)

1. If `--continue`: Build prior session context via `harness.prior_session_block()`
2. Start live + stats threads
3. Call `harness.run(task, tools.get_tools(), prior_context=prior)`
4. On Ctrl-C: Clean stop, threads joined
5. Return outcome string

## Main Entry Point (`main()`)

Argument parsing:
- `--project`, `--resume`, `--continue`, `--projects`
- `--context`, `--skills`, `--plugins`, `--commands`, `--view`
- `-n`, `--log`
- Remaining args = task

Project resolution priority: `--resume` > `--project` > most-recent (`--continue`) > `default`

If no task args:
- `--context/--skills/--plugins/--commands/--view` → run and exit
- `-n` alone → tail mode
- Otherwise → REPL

## Environment

### .env Loading
Before config import, loads `.env` from:
1. Current working directory
2. Harness script directory
Format: `KEY=value` per line (docker/shell compatible). `override=False` — real env wins.

Use for:
```
HARNESS_MCP_SERVERS=batho:batho mcp
HARNESS_REASONING_MODEL=groq:qwen/qwen3.8-27b|openrouter:...
GROQ_API_KEY=gsk_...
OPENROUTER_API_KEY=sk-or-...
YDC_API_KEY=...
```

## Dependencies

- `python-dotenv` (optional) — for .env loading
- `tail.py` — log rendering and incremental reading
- `config.py` — configuration
- `harness.py` — core loop
- `tools.py` — tool registry
- `plugins.py`, `commands.py`, `instructions.py`, `references.py`, `skills.py` — context systems