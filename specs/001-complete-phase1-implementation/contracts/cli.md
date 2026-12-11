# CLI Command Contract

**Tool Name**: `harness`  
**Framework**: Commander.js (TypeScript)  
**Transport**: NDJSON over stdio to Python daemon (child_process.spawn)

---

## Global Options

| Option | Short | Description |
|--------|-------|-------------|
| `--version` | `-V` | Show version and exit |
| `--help` | `-h` | Show help |
| `--config <path>` | `-c` | Config file path (overrides precedence) |
| `--project <path>` | `-p` | Project directory (default: cwd) |
| `--verbose` | `-v` | Verbose output (debug logs) |
| `--quiet` | `-q` | Suppress non-error output |
| `--no-color` | | Disable colored output |

---

## Command Groups (11 Total)

### 1. `harness run` — Execute Graph

```bash
harness run --graph <file|id> [options]
```

**Options**:
| Option | Short | Description |
|--------|-------|-------------|
| `--graph <file|id>` | `-g` | Graph file path or built-in graph ID (required) |
| `--resume <checkpoint-id>` | `-r` | Resume from checkpoint |
| `--project <path>` | `-p` | Project directory (for checkpoint storage) |
| `--config <overrides>` | | JSON config overrides (e.g., '{"maxParallelNodes":2}') |
| `--watch` | `-w` | Watch graph file for changes, re-run |
| `--step` | | Step mode: pause after each node |

**Exit Codes**:
- `0` — Success
- `1` — Graph validation error
- `2` — Execution failed
- `3` — Checkpoint not found
- `4` — Daemon connection failed

**Output**: NDJSON protocol messages to stdout (when `--verbose`), human-readable summary to stderr

---

### 2. `harness graph` — Graph Management

```bash
harness graph <subcommand> [options]
```

**Subcommands**:

| Subcommand | Description |
|------------|-------------|
| `list` | List built-in and project graphs |
| `validate <file>` | Validate graph file (schema, handles, cycles) |
| `migrate <file> [--output <file>]` | Migrate graph to current schema |
| `show <file|id>` | Display graph summary (nodes, edges, config) |
| `diff <file1> <file2>` | Diff two graphs |

**Options**:
| Option | Description |
|--------|-------------|
| `--format <json|yaml|table>` | Output format (default: table) |
| `--project <path>` | Project directory |

---

### 3. `harness project` — Project Management

```bash
harness project <subcommand> [options]
```

**Subcommands**:

| Subcommand | Description |
|------------|-------------|
| `init [name]` | Initialize new project in current directory |
| `list` | List known projects |
| `info [path]` | Show project info (config, graphs, checkpoints) |
| `clean` | Remove checkpoints and cache |

**Options**:
| Option | Description |
|--------|-------------|
| `--template <name>` | Project template (default: empty) |
| `--force` | Overwrite existing |

---

### 4. `harness config` — Configuration Management

```bash
harness config <subcommand> [options]
```

**Subcommands**:

| Subcommand | Description |
|------------|-------------|
| `get [key]` | Get config value(s) (all if no key) |
| `set <key> <value>` | Set config value |
| `unset <key>` | Remove config value |
| `list` | List all config with sources |
| `edit` | Open config in $EDITOR |
| `schema` | Show config JSON schema |

**Options**:
| Option | Description |
|--------|-------------|
| `--scope <global|project>` | Config scope (default: effective) |
| `--project <path>` | Project for project-scoped config |
| `--format <json|yaml|toml>` | Output format |

**Config Keys** (dot notation):
- `execution.maxParallelNodes` (number, default: 4)
- `execution.stepBudget` (number, default: 60)
- `execution.tokenBudget` (number, default: 300000)
- `execution.usdBudget` (number, default: 1.0)
- `execution.wallClockBudget` (number, default: 3600)
- `execution.checkpointInterval` (number, default: 1)
- `execution.historyFolding.strategy` (KEEP_RECENT|CONDENSE_EVERY)
- `execution.historyFolding.keepCount` (number, default: 50)
- `daemon.pythonPath` (string, default: "python3")
- `daemon.startTimeout` (number, default: 5000)
- `cli.outputFormat` (json|table|text, default: table)
- `skills.cacheTTL` (number, default: 3600)

---

### 5. `harness skill` — Skill Management

```bash
harness skill <subcommand> [options]
```

**Subcommands**:

| Subcommand | Description |
|------------|-------------|
| `list` | List all discovered skills (7 paths) |
| `sync` | Reload skill cache from disk |
| `show <name>` | Show skill details |
| `create <name> [--template <type>]` | Create new skill file |

**Options**:
| Option | Description |
|--------|-------------|
| `--project <path>` | Project for project-scoped skills |
| `--scope <all|builtin|global|project|claude|opencode>` | Filter by scope |
| `--format <json|table>` | Output format |

---

### 6. `harness checkpoint` — Checkpoint Management

```bash
harness checkpoint <subcommand> [options]
```

**Subcommands**:

| Subcommand | Description |
|------------|-------------|
| `list` | List checkpoints for project/ad-hoc |
| `show <checkpoint-id>` | Show checkpoint details |
| `delete <checkpoint-id>` | Delete checkpoint |
| `prune [--keep <n>]` | Keep only N most recent |
| `export <checkpoint-id> <file>` | Export checkpoint to JSON |

**Options**:
| Option | Description |
|--------|-------------|
| `--project <path>` | Project directory (default: ad-hoc store) |
| `--format <json|table>` | Output format |
| `--all` | Include ad-hoc checkpoints |

---

### 7. `harness daemon` — Daemon Management

```bash
harness daemon <subcommand> [options]
```

**Subcommands**:

| Subcommand | Description |
|------------|-------------|
| `start` | Start daemon in background |
| `stop` | Stop background daemon |
| `status` | Show daemon status (PID, uptime, runs) |
| `logs` | Stream daemon logs |
| `restart` | Restart daemon |

**Options**:
| Option | Description |
|--------|-------------|
| `--project <path>` | Project for daemon context |
| `--foreground` | Run in foreground (for debugging) |

---

### 8. `harness doctor` — Environment Diagnostics

```bash
harness doctor [options]
```

**Checks**:
- Node.js version (≥20)
- Python version (≥3.11)
- pnpm version (≥8)
- Required packages installed
- Daemon executable found
- Config files valid
- Checkpoint DB accessible
- Graph schemas valid
- Skills discoverable

**Options**:
| Option | Description |
|--------|-------------|
| `--fix` | Attempt to auto-fix issues |
| `--json` | Output as JSON |
| `--verbose` | Show all checks |

**Exit Codes**:
- `0` — All checks pass
- `1` — Warnings only
- `2` — Errors found

---

### 9. `harness repl` — Interactive REPL

```bash
harness repl [options]
```

**Features**:
- Interactive graph execution
- Node-by-node stepping
- Context inspection
- History navigation

**Options**:
| Option | Description |
|--------|-------------|
| `--graph <file|id>` | Pre-load graph |
| `--project <path>` | Project directory |

**Commands** (inside REPL):
- `run` — Execute loaded graph
- `step [nodeId]` — Step next/selected node
- `pause` — Pause execution
- `resume` — Resume execution
- `stop` — Stop execution
- `inspect <nodeId>` — Show node state
- `context` — Show current context
- `history` — Show execution history
- `checkpoints` — List checkpoints
- `help` — Show commands
- `exit` — Exit REPL

---

### 10. `harness agent` — Agent Management

```bash
harness agent <subcommand> [options]
```

**Subcommands**:

| Subcommand | Description |
|------------|-------------|
| `list` | List configured agents |
| `show <name>` | Show agent details |
| `create <name>` | Create agent configuration |
| `edit <name>` | Edit agent configuration |
| `delete <name>` | Delete agent configuration |

**Agent Config**:
- `model` — Model identifier (Phase 2)
- `role` — System prompt / role
- `tools` — Allowed tool names
- `budgets` — Per-agent budget overrides

---

### 11. `harness version` — Version Management

```bash
harness version <subcommand> [options]
```

**Subcommands**:

| Subcommand | Description |
|------------|-------------|
| (no args) | Show current version |
| `check` | Check for updates |
| `upgrade` | Upgrade to latest version |
| `changelog` | Show changelog |

**Options**:
| Option | Description |
|--------|-------------|
| `--channel <stable|beta|nightly>` | Update channel (default: stable) |
| `--dry-run` | Show what would change |

---

## Built-in Graph IDs

| ID | Description |
|----|-------------|
| `core-flow` | Core acceptance test (subset of node types) |
| `extended-flow` | Full 15-node-type acceptance test |
| `single-loop` | Simple loop with breaker |
| `planner` | Planner → Coder → Verification |
| `planner-step-subgraph` | Planner with subgraph delegation |

---

## Environment Variables

| Variable | Description |
|----------|-------------|
| `HARNESS_CONFIG` | Global config file path |
| `HARNESS_PROJECT` | Default project directory |
| `HARNESS_DAEMON_PYTHON` | Python executable for daemon |
| `HARNESS_LOG_LEVEL` | Log level (debug, info, warn, error) |
| `HARNESS_NO_COLOR` | Disable colors (1/true) |
| `HARNESS_SKILL_PATHS` | Additional skill paths (colon-separated) |

---

## Configuration Precedence (Highest to Lowest)

1. CLI `--config` overrides (JSON)
2. Environment variables (`HARNESS_*`)
3. Project config (`{project}/.harness/config.yaml`)
4. Global config (`~/.config/harness/config.yaml`)
5. Defaults (hardcoded)

Path resolution supports: `~`, `{project}`, `{config_dir}`, `${VAR}`

---

## Output Formats

| Format | Description |
|--------|-------------|
| `table` | Human-readable tables (default) |
| `json` | Machine-readable JSON |
| `yaml` | YAML output |
| `text` | Simple text (for scripting) |

---

## Error Handling

All commands follow consistent error format:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable message",
    "details": {},
    "suggestions": ["Try X", "Check Y"]
  }
}
```

Exit code mapping:
- Validation errors → 1
- Execution errors → 2
- Not found → 3
- Connection/daemon → 4
- Permission → 5
- Internal → 255