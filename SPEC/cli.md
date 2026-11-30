# CLI Specification

This document defines the command-line interface for the Harness system. The CLI is secondary to the graph editor but provides full project management, graph execution, and configuration capabilities.

---

## Design Principles

- **Graph-first**: Primary interface is the visual editor; CLI for automation/CI
- **OpenCode-inspired**: Familiar commands and flags
- **Global install**: Single binary, manages projects anywhere
- **Config-driven**: Uses `~/.config/harness/config.yaml`
- **Daemon-aware**: Communicates with backend daemon via NDJSON

---

## Installation

```bash
# Via pipx (recommended)
pipx install harness

# Or via pip
pip install harness

# Or download binary
curl -fsSL https://github.com/harness/harness/releases/latest/download/harness-linux-x64 -o ~/.local/bin/harness
chmod +x ~/.local/bin/harness
```

---

## Global Options

```bash
harness [GLOBAL_OPTIONS] <COMMAND> [ARGS...]

GLOBAL_OPTIONS:
  -c, --config <PATH>        Config file path (default: ~/.config/harness/config.yaml)
  -p, --project <PATH>       Project root path (default: auto-detect)
  -g, --graph <ID>           Graph ID to use (default: from project or 'single-loop')
  -v, --verbose              Verbose output
  -q, --quiet                Quiet mode (errors only)
  --no-color                 Disable color output
  --json                     Output as JSON
  --help                     Show help
  --version                  Show version
```

---

## Commands

### `harness run` - Execute a Graph

```bash
harness run [OPTIONS] [TASK_PROMPT]

Execute a graph with optional task prompt.

OPTIONS:
  -g, --graph <ID>           Graph ID (default: project default or 'single-loop')
  -r, --resume <CHECKPOINT_ID>  Resume from checkpoint
  --continue                 Continue last run in project
  --vars <KEY=VALUE>...      Initial variables (repeatable)
  --watch                    Watch mode: re-run on file changes
  --dry-run                  Validate graph without executing

EXAMPLES:
  harness run "Add user authentication"
  harness run --graph planner "Refactor database layer"
  harness run --resume chk-abc123
  harness run --continue
  harness run --vars "ISSUE_NUMBER=42" --vars "PRIORITY=high"
```

### `harness graph` - Graph Management

```bash
harness graph <SUBCOMMAND> [OPTIONS]

SUBCOMMANDS:
  list                       List available graphs
  show <GRAPH_ID>            Show graph definition
  create <NAME>              Create new graph (opens editor)
  edit <GRAPH_ID>            Edit graph in editor
  delete <GRAPH_ID>          Delete graph
  export <GRAPH_ID> [FILE]   Export graph to JSON file
  import <FILE>              Import graph from JSON file
  validate <GRAPH_ID>        Validate graph structure
  template <NAME>            Create graph from template

EXAMPLES:
  harness graph list
  harness graph show single-loop
  harness graph create my-custom-graph
  harness graph edit my-custom-graph
  harness graph export single-loop graphs/single-loop.json
  harness graph import graphs/custom.json
  harness graph validate my-graph
  harness graph template planner
```

### `harness project` - Project Management

```bash
harness project <SUBCOMMAND> [OPTIONS]

SUBCOMMANDS:
  list                       List all projects
  create <NAME> [PATH]       Create new project
  open <NAME>                Open project (set as current)
  close                      Close current project
  info [NAME]                Show project info
  delete <NAME>              Delete project
  init [PATH]                Initialize harness in existing directory
  graph <NAME>               Set default graph for project

EXAMPLES:
  harness project list
  harness project create my-app ~/projects/my-app
  harness project open my-app
  harness project close
  harness project info
  harness project init .
  harness project graph planner
```

### `harness config` - Configuration Management

```bash
harness config <SUBCOMMAND> [OPTIONS]

SUBCOMMANDS:
  init                       Create default config file
  edit                       Open config in $EDITOR
  show                       Show effective config (all overrides resolved)
  get <PATH>                 Get config value (dot notation)
  set <PATH> <VALUE>         Set config value
  unset <PATH>               Reset config value to default
  validate                   Validate config file
  paths                      Show config file locations
  schema                     Output JSON schema

EXAMPLES:
  harness config init
  harness config edit
  harness config show
  harness config get roles.reasoning
  harness config get providers.0.models.0.id
  harness config set roles.reasoning anthropic/claude-3.5-sonnet
  harness config set budgets.max_usd_per_task 5.0
  harness config unset roles.planner
  harness config validate
  harness config paths
  harness config schema > harness-config-schema.json
```

### `harness skill` - Skill Management

```bash
harness skill <SUBCOMMAND> [OPTIONS]

SUBCOMMANDS:
  list                       List discovered skills
  show <SKILL_NAME>          Show skill frontmatter
  load <SKILL_NAME>          Load and show full skill content
  discover                   Re-scan for skills
  create <NAME> [PATH]       Create new skill file
  edit <SKILL_NAME>          Edit skill in $EDITOR

EXAMPLES:
  harness skill list
  harness skill show react-component
  harness skill load react-component
  harness skill discover
  harness skill create my-skill ~/.config/harness/skills/my-skill.md
  harness skill edit my-skill
```

### `harness agent` - Agent Management

```bash
harness agent <SUBCOMMAND> [OPTIONS]

SUBCOMMANDS:
  list                       List configured agents
  show <AGENT_ID>            Show agent configuration
  create <ID>                Create new agent config
  edit <AGENT_ID>            Edit agent in $EDITOR
  delete <AGENT_ID>          Delete agent config

EXAMPLES:
  harness agent list
  harness agent show coder
  harness agent create reviewer
  harness agent edit coder
  harness agent delete old-agent
```

### `harness checkpoint` - Checkpoint Management

```bash
harness checkpoint <SUBCOMMAND> [OPTIONS]

SUBCOMMANDS:
  list [GRAPH_ID]            List checkpoints
  show <CHECKPOINT_ID>       Show checkpoint details
  restore <CHECKPOINT_ID>    Restore from checkpoint
  delete <CHECKPOINT_ID>     Delete checkpoint
  prune [DAYS]               Delete checkpoints older than N days (default: 30)

EXAMPLES:
  harness checkpoint list
  harness checkpoint list single-loop
  harness checkpoint show chk-abc123
  harness checkpoint restore chk-abc123
  harness checkpoint delete chk-abc123
  harness checkpoint prune 7
```

### `harness daemon` - Backend Daemon Control

```bash
harness daemon <SUBCOMMAND> [OPTIONS]

SUBCOMMANDS:
  start                      Start backend daemon
  stop                       Stop backend daemon
  restart                    Restart backend daemon
  status                     Show daemon status
  logs                       Show daemon logs

EXAMPLES:
  harness daemon start
  harness daemon stop
  harness daemon status
  harness daemon logs -f
```

### `harness doctor` - Diagnostics

```bash
harness doctor [OPTIONS]

Run diagnostics and health checks.

OPTIONS:
  --fix                      Attempt to fix issues
  --json                     Output as JSON

EXAMPLES:
  harness doctor
  harness doctor --fix
  harness doctor --json
```

### `harness version` - Version Info

```bash
harness version [OPTIONS]

OPTIONS:
  --json                     Output as JSON

EXAMPLES:
  harness version
  harness version --json
```

---

## REPL Mode

```bash
harness repl [OPTIONS]

Start interactive REPL session.

OPTIONS:
  --project <PATH>           Project to use
  --graph <ID>               Graph to use

INTERACTIVE COMMANDS:
  > run "task prompt"        Execute task
  > graph <ID>               Switch graph
  > project <NAME>           Switch project
  > config <PATH> <VALUE>    Set config
  > skill <NAME>             Load skill
  > checkpoint <ID>          Restore checkpoint
  > history                  Show execution history
  > clear                    Clear screen
  > exit                     Exit REPL

EXAMPLES:
  harness repl
  harness repl --project ~/my-project --graph planner
```

---

## Slash Commands (in REPL/Editor)

```bash
/speccit.specify <FEATURE>   Create specification
/speccit.plan <SPEC>         Create plan from spec
/speccit.tasks <PLAN>        Break plan into tasks
/skill <NAME>                Load skill
/agent <ID>                  Switch agent
/model <MODEL_ID>            Switch model
/budget <LIMIT>              Set budget for session
/help                        Show slash commands
```

---

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | Success |
| 1 | General error |
| 2 | Invalid arguments |
| 3 | Config error |
| 4 | Project not found |
| 5 | Graph not found |
| 6 | Graph validation failed |
| 7 | Execution failed |
| 8 | Budget exceeded |
| 9 | Permission denied |
| 10 | Daemon error |
| 11 | Checkpoint error |
| 12 | Skill error |
| 13 | Agent error |
| 130 | Interrupted (SIGINT) |

---

## Output Formats

### Default (Human)

```
$ harness run "Add user auth"
📊 Graph: single-loop
📁 Project: /home/user/my-app
▶️  Running...

  ✓ session: created "feature-auth"
  ✓ agent-selector: using "coder"
  ✓ context: repo map built (247 symbols)
  ✓ reasoner reasoned
  ✓ coder called
  ✓ manipulate wrote file auth.py
  ✓ build passed
  ✓ run_tests passed (12 tests)
  ✓ verification verified

✅ Completed in 3.2s
```

### Verbose (`-v`)

```
$ harness run -v "Add user auth"
[DEBUG] Loading config from ~/.config/harness/config.yaml
[DEBUG] Loading project config from /home/user/my-app/.harness/config.yaml
[DEBUG] Resolved graph: single-loop
[DEBUG] Starting daemon (pid: 12345)
[DEBUG] Connected to daemon via NDJSON
[INFO] Graph execution started: run-abc123
  ✓ session: created "feature-auth" (8ms)
  ✓ agent-selector: using "coder" (5ms)
  ✓ context: repo map built (247 symbols) (45ms)
  ✓ reasoner reasoned (120ms)
  ✓ coder called (230ms)
  ✓ manipulate wrote file auth.py (12ms)
  ✓ build passed (1500ms)
  ✓ run_tests passed (12 tests) (800ms)
  ✓ verification verified (95ms)
[INFO] Graph completed: run-abc123 (3245ms)
```

### JSON (`--json`)

```json
{
  "success": true,
  "runId": "run-abc123",
  "graphId": "single-loop",
  "projectRoot": "/home/user/my-app",
  "durationMs": 3245,
  "executionLog": [
    {"timestamp": 1700000000000, "nodeId": "session-mgr", "nodeType": "session-manager", "message": "session: created \"feature-auth\"", "level": "info"},
    {"timestamp": 1700000000008, "nodeId": "agent-sel", "nodeType": "agent-selector", "message": "agent-selector: using \"coder\"", "level": "info"},
    ...
  ],
  "finalVariables": {},
  "checkpoints": ["chk-1", "chk-2"]
}
```

---

## Configuration Files

### Global Config

```
~/.config/harness/
├── config.yaml           # Main configuration
├── agents.yaml           # Agent definitions (can be separate)
├── skills/               # Global skills
├── plugins/              # Global plugins
├── checkpoints.db        # SQLite checkpoint store
├── backend.pid           # Daemon PID file
└── logs/
    └── daemon.log        # Daemon logs
```

### Project Config

```
{project}/
├── .harness/
│   ├── config.yaml       # Project overrides
│   ├── graph.json        # Project graph (or graph.yaml)
│   ├── skills/           # Project skills
│   ├── plugins/          # Project plugins
│   ├── AGENTS.md         # Project memory
│   ├── plan.md           # Current plan
│   ├── work_log.md       # Work log
│   ├── symbol_index.json # Symbol index cache
│   └── compressed_log.jsonl  # Compressed history
└── ... (source files)
```

---

## Shell Completion

```bash
# Bash
source <(harness completion bash)

# Zsh
source <(harness completion zsh)

# Fish
harness completion fish | source

# PowerShell
harness completion powershell | Out-String | Invoke-Expression
```

---

## Environment Variables

| Variable | Description |
|----------|-------------|
| `HARNESS_CONFIG` | Config file path |
| `HARNESS_PROJECT` | Project root path |
| `HARNESS_GRAPH` | Default graph ID |
| `HARNESS_DAEMON` | Set to '1' when running as daemon |
| `HARNESS_LOG_LEVEL` | Log level (debug/info/warn/error) |
| `HARNESS_NO_COLOR` | Disable color output |
| `OPENROUTER_API_KEY` | OpenRouter API key |
| `ANTHROPIC_API_KEY` | Anthropic API key |
| `GOOGLE_API_KEY` | Google/Gemini API key |
| `GROQ_API_KEY` | Groq API key |
| `MISTRAL_API_KEY` | Mistral API key |
| `CEREBRAS_API_KEY` | Cerebras API key |
| `GITHUB_TOKEN` | GitHub Models token |

---

## CI/CD Integration

```yaml
# .github/workflows/harness.yml
name: Harness CI
on: [push, pull_request]
jobs:
  harness:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Install Harness
        run: pipx install harness
      - name: Run Harness
        run: |
          harness run --graph planner "Run tests and verify build" \
            --vars "CI=true" \
            --vars "GITHUB_SHA=${{ github.sha }}"
        env:
          OPENROUTER_API_KEY: ${{ secrets.OPENROUTER_API_KEY }}
```

---

## Examples

### Daily Development Workflow

```bash
# Start project
harness project create my-feature ~/work/my-feature
harness project open my-feature

# Run with planner for complex feature
harness run --graph planner "Implement user dashboard with charts"

# Continue after interruption
harness run --continue

# Quick bug fix with single-loop
harness run "Fix login redirect loop"

# Check status
harness checkpoint list
harness project info
```

### Automation Script

```bash
#!/bin/bash
# auto-fix.sh

set -e

PROJECT=$1
ISSUE=$2

harness project open "$PROJECT"
harness run --graph planner "Fix issue #$ISSUE" \
  --vars "ISSUE_NUMBER=$ISSUE" \
  --vars "AUTO_FIX=true" \
  --json > result.json

# Check result
if jq -e '.success' result.json > /dev/null; then
  echo "Fix applied successfully"
  harness checkpoint list --json | jq -r '.[0].id' > last-checkpoint.txt
else
  echo "Fix failed, check logs"
  exit 1
fi
```

### Graph Development

```bash
# Create custom graph
harness graph create feature-workflow

# Edit in visual editor (opens browser)
harness graph edit feature-workflow

# Export for version control
harness graph export feature-workflow graphs/feature-workflow.json

# Validate before commit
harness graph validate feature-workflow

# Use in project
harness project graph feature-workflow
harness run "Implement new API endpoint"
```