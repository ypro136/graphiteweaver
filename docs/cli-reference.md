# Harness CLI Reference

The `harness` binary is a TypeScript CLI (`packages/cli`). It can run graphs
headlessly by spawning the Python daemon and speaking NDJSON over
stdin/stdout.

```bash
harness [global options] <command> [options]
```

Global options: `-c, --config <PATH>`, `-p, --project <PATH>`,
`-g, --graph <ID>`, `-v, --verbose`, `-q, --quiet`, `--no-color`, `--json`.

## run — execute a graph

```bash
harness run [OPTIONS] [TASK_PROMPT]

  -g, --graph <ID>              Graph ID (default: project default or 'single-loop')
  -r, --resume <CHECKPOINT_ID>  Resume from a checkpoint
      --continue                Continue the last run in the project
      --vars <KEY=VALUE>...     Initial variables (repeatable)
      --watch                   Re-run on file changes
      --dry-run                 Validate the graph without executing
      --json                    JSON output
```

If no project graph exists, `single-loop` runs. With `HARNESS_PLANNER=1` the
planner graph is selected and reported instead.

```bash
harness run "Add user authentication"
harness run --graph planner "Refactor database layer"
harness run --resume chk-abc123
HARNESS_PLANNER=1 harness run "Implement dashboard"
```

## graph — graph management

```bash
harness graph list
harness graph show <GRAPH_ID>
harness graph create <NAME>
harness graph edit <GRAPH_ID>
harness graph delete <GRAPH_ID>
harness graph export <GRAPH_ID> [FILE]
harness graph import <FILE>
harness graph validate <GRAPH_ID>
harness graph template <NAME>
```

## project — project management

```bash
harness project list
harness project create <NAME> [PATH]
harness project open <NAME>
harness project close
harness project info [NAME]
harness project delete <NAME>
harness project init [PATH]
harness project graph <NAME>
```

`project init` creates the `.harness/` structure (`graph.json`, `config.yaml`,
`checkpoints.db`, skills directory).

## config — configuration management

```bash
harness config init                 # write a default config file
harness config edit                 # open in $EDITOR
harness config show                 # effective config with source paths
harness config get <PATH>           # dot notation, e.g. execution.max_parallel_nodes
harness config set <PATH> <VALUE>
harness config unset <PATH>
harness config validate
harness config paths                # list config sources (defaults/global/project/env)
harness config schema               # print the JSON schema
```

Precedence: defaults → global → project → env (`HARNESS_*`, nested with `__`).

## skill — skill discovery

```bash
harness skill list
harness skill show <NAME>
harness skill load <NAME> [--full]
harness skill discover [--refresh]
harness skill create <NAME>
harness skill edit <NAME>
```

Seven discovery paths; project paths override global paths; discovery returns
frontmatter and `--full` loads the body.

## agent — agent configurations

```bash
harness agent list
harness agent show <ID>
harness agent create <ID>
harness agent edit <ID>
harness agent delete <ID>
```

## checkpoint — checkpoint management

```bash
harness checkpoint list [GRAPH_ID]
harness checkpoint show <CHECKPOINT_ID>
harness checkpoint restore <CHECKPOINT_ID>
harness checkpoint delete <CHECKPOINT_ID>
harness checkpoint prune [DAYS]
```

Checkpoints are LangGraph `SqliteSaver` rows in
`{project}/.harness/checkpoints.db`.

## daemon — backend daemon control

```bash
harness daemon start
harness daemon stop
harness daemon restart
harness daemon status
harness daemon logs
```

The daemon uses NDJSON over stdin/stdout. PID files live in `.harness/`.

## doctor — diagnostics

```bash
harness doctor [--fix] [--json]
```

Checks Node/Python versions, backend imports, project structure, config
validity, the checkpoint database and skill paths.

## repl — interactive mode

```bash
harness repl [--project <PATH>] [--graph <ID>]
```

Slash commands: `/help`, `/exit`, `/graph <id>`, `/run [prompt]`,
`/resume <checkpoint>`, `/pause`, `/resume-run`, `/stop`, `/step`, `/status`,
`/checkpoints [graph]`, `/config`, `/skills`, `/projects`, `/clear`.

## version

```bash
harness version [--json]
```

## Exit codes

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
