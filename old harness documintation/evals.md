# Evals — Test Runner for Harness

Replay fixture cases against the harness and grade outcomes. Each case gets its own project dir `projects/eval-<name>/`, **wiped before every run** (log, plan, index, workspace) so runs never cross-contaminate.

## Usage

```bash
# Run all cases
python3 evals.py

# Run one case
python3 evals.py hello-add

# List cases
python3 evals.py --list

# Record mode: reuse cached model replies, store new ones
python3 evals.py --record

# Replay mode: offline + deterministic, ONLY cached replies, no API calls
python3 evals.py --replay
```

## Case Format (evals/cases.json)

```json
{
  "name": "case-name",
  "task": "Harness task description",
  "seed_files": {
    "path/to/file.py": "initial content"
  },
  "seed": "bash command to run in workspace before task",
  "checks": [
    {"type": "file_exists", "path": "path/to/expected/file"},
    {"type": "output_contains", "cmd": "python3 test.py", "expect": "expected output"},
    {"type": "no_seed_remnant", "path": "path/to/file", "forbid": "forbidden_string"},
    {"type": "log_verdict", "tool": "write_file", "verdict": "success"}
  ]
}
```

## Check Types

| Type | Description |
|------|-------------|
| `file_exists` | `workspace/<path>` exists |
| `output_contains` | Run `cmd` in workspace; stdout/stderr must contain `expect` |
| `no_seed_remnant` | Workspace file must NOT contain the forbidden string |
| `log_verdict` | Log has at least one tool call with that tool+verdict |

A case passes iff **ALL** its checks pass.

## Replay Cache

- `--record`: Sets `HARNESS_REPLAY=record`, cache file `evals/replay_cache.jsonl`
- `--replay`: Sets `HARNESS_REPLAY=replay`, uses same cache file
- Enables deterministic offline evaluation

## Exit Status

Exit code 1 if any case fails (usable in CI).

## Implementation

Each case:
1. Creates/cleans `projects/eval-<name>/`
2. Writes seed files, runs seed command
3. Reloads config-dependent modules (`config`, `log`, `tools`, `harness`) to target this project
4. Runs `harness.run(task, tools.get_tools())`
5. Grades all checks
6. Returns result with pass/fail, timing, details

## Example Case

```json
{
  "name": "hello-add",
  "task": "Create hello.py with add(a,b) function. Verify it works.",
  "checks": [
    {"type": "file_exists", "path": "hello.py"},
    {"type": "output_contains", "cmd": "python3 -c \"import hello; print(hello.add(2,3))\"", "expect": "5"}
  ]
}
```