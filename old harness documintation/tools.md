# Tools Reference

The harness provides a comprehensive set of built-in tools for file operations, code navigation, building, testing, and interacting with the environment. Each tool returns a tuple of `(signal_class, detail, result)` where:
- `signal_class`: `"semantic"` (success), `"soft"` (degraded/retryable), or `"hard"` (deterministic failure)
- `detail`: One-line summary (≤200 chars)
- `result`: Full output (capped in the prompt, full in the log)

## Environment Variables

| Variable | Description |
|----------|-------------|
| `HARNESS_WS` | Workspace directory (default: `./workspace`) |
| `HARNESS_PROJECT_DIR` | Project directory (default: `./projects/default`) |
| `HARNESS_PLAN` | Path to plan.md (default: `$PROJECT_DIR/plan.md`) |
| `HARNESS_INDEX` | Path to symbol index (default: `$PROJECT_DIR/symbol_index.json`) |
| `HARNESS_PASS_ENV` | Comma-separated env vars to pass to subprocesses |
| `HARNESS_SANDBOX` | Set to `bwrap` to enable bubblewrap sandbox |
| `HARNESS_SANDBOX_NET` | Set to `1` to allow network in sandbox |
| `HARNESS_NO_BATHO` | Set to `1` to disable Batho (tree-sitter) indexer |

## Core Tools

### Plan Management

#### `get_plan(new_text?: str)`
The persistent plan artifact that lives **outside the workspace** so it survives compaction, rebuilds, and workspace wipes.

- **Read**: `get_plan()` → returns current plan or "plan is empty"
- **Write**: `get_plan(new_text="...")` → replaces the entire plan

Keep it short: task goal, current phase, remaining steps, last verified state.

---

### File Operations

#### `read_file(path: str, max_bytes?: int, start_line?: int, end_line?: int)`
Read a workspace file. Whole file by default (no cap); pass `max_bytes` to limit; with `start_line`/`end_line` returns that 1-based inclusive range with `N: ` line prefixes.

**Read-before-edit gate**: Reading a file marks it as "read" in the current context, allowing subsequent `write_file`/`replace_in_file` on that file.

#### `smart_read(path: str, question: str)`
Ask a question about a file's content; get a terse answer (1-3 sentences) + up to 3 quoted proof lines prefixed with `> `. Uses the condenser model. Falls back to raw excerpt on failure (flagged as soft).

#### `write_file(path: str, content: str)`
Create a NEW file or OVERWRITE an existing one.

**GATE**: If the file already exists, it **MUST** have been read via `read_file` or `read_function` in this context first. Blind overwrites are refused. New files have no read requirement.

After write: invalidates the read cache for that file (forces re-read before next edit).

#### `replace_in_file(path: str, old: str, new: str, replace_all?: bool)`
Edit part of an existing file: replace exact text `old` with `new`. `old` must match exactly once unless `replace_all=true`.

**GATE**: The file **MUST** have been read via `read_file` or `read_function` in this context first. Blind edits from memory are refused.

After edit: invalidates the read cache for that file.

#### `list_dir(path?: str)`
List a directory in the workspace (sub-directories end with `/`).

---

### Code Navigation & Symbol Index

#### `symbols()`
List indexed symbols (functions/classes/structs) with **full signatures** across the workspace. Cheap navigation: find where a thing is defined AND its parameter list before opening any file.

#### `grep(pattern: str, path?: str)`
Regex search across the workspace (or one file). Returns matched lines with `file:line` prefixes — capped at 400 hits.

#### `search_workspace(query: str)`
RAG-as-a-tool: retrieve workspace passages relevant to the query, then filter through local SemIf relevance scoring.
- Stage 1: Lexical recall (candidates ranked by query word hits, best 60 kept)
- Stage 2: SemIf relevance scoring — only what passes reaches the model

#### `map_workspace()`
One line per file: size, symbol count + names **with signatures**. Injected into the reasoner prompt so it never has to wander asking "what files exist" OR "what's the signature of X" — both answered here.

#### `read_function(path: str, name: str)`
Read ONE function/class/object from a file by name. Returns exact source text with line numbers. **This is the RIGHT way to get text for `replace_in_file`'s `old_str`** — instead of reading the whole file or guessing line ranges, you get just the function you want to edit in ONE call.

Uses the symbol index for the start line + brace matching for the end. Handles nested braces, strings, and comments correctly.

#### `file_outline(path: str)`
Get a compact outline of one file: every function/class/object with its line range (start-end). Use this FIRST when you need to understand a file's layout WITHOUT reading its content — then `read_function` to get the specific function's body.

---

### Code Production (Coder-First Policy)

#### `call_coder(prompt: str, context_path?: str)`
**PRIMARY code-production tool**. Delegate a SMALL coding task (ONE function OR ONE class, max) to the CODER model. Returns the model's raw source code (no prose, no fences).

The harness enforces a **coder-first policy**: 90-100% of code should come from `call_coder`. If the current step is larger than one function/class, the PLANNER (or the reasoner via `get_plan`) must split it into substeps small enough for a single coder call — NOT fall back to hand-writing code.

The coder refuses larger tasks by replying with the token `TOO_LARGE`; that is a SIGNAL to split the work, not to switch to hand-writing.

---

### Build & Run

#### `build(target?: str)`
Build the workspace project. Auto-detects:
- `Makefile`/`makefile` → `make -j4`
- `CMakeLists.txt` → `cmake -S . -B build && cmake --build build`
- `build.sh` → `bash build.sh`
- `package.json` → `npm install && npm run build`
- `pyproject.toml`/`setup.py` → `python3 -m pip install -e .`
- `Cargo.toml` → `cargo build`
- `go.mod` → `go build ./...`
- `gradlew`/`build.gradle*` → `./gradlew assembleDebug --no-daemon`
- Bare source files → compiles C/C++/Kotlin

Returns hard signal with first error on failure.

#### `run_tests(runner?: str, args?: str)`
Run the project's test suite. Auto-detects:
- `package.json` → `npm test --silent`
- `Cargo.toml` → `cargo test`
- `go.mod` → `go test ./...`
- `Makefile` → `make test`
- CMake build dir → `ctest --test-dir build --output-on-failure`
- Python project → `pytest -q` (falls back to `unittest`)

`runner` overrides the command (e.g. `pytest -q`), `args` are appended.

#### `compile_cpp(source: str, out?: str, std?: str)`
Compile a C++ file in the workspace with g++. Returns hard signal on compile error with the first error as detail; warnings in result.

Default: `std=c++17`, `out=a.out`

#### `run_bash(cmd: str, timeout_s?: int)`
Run a shell command inside the workspace (scrubbed environment, no API keys). Captures stdout+stderr. Exit code 0 → semantic; nonzero or timeout → hard with error tail.

Default timeout: 120s (max 900s).

---

### Android Device Tools

#### `adb_install(apk_path?: str, activity?: str)`
Install an APK on a connected Android device via adb, optionally launch an activity.
- `apk_path`: path to .apk (default: auto-detect `app/build/outputs/apk/debug/*.apk`)
- `activity`: fully-qualified activity to start (e.g., `com.example.app/.MainActivity`)

Requires `ANDROID_HOME/platform-tools/adb` in PATH (set `HARNESS_PASS_ENV=ANDROID_HOME`).

#### `adb_logcat(package?: str, duration_s?: int)`
Capture logcat output from a connected Android device for a specific package.
- `package`: app package name (e.g., `com.example.app`) — filters logcat to that package
- `duration_s`: how long to capture logs (default 10s, max 60s)

Detects crashes (FATAL EXCEPTION).

---

### Web Search

#### `search_web(query: str, max_results?: int)`
Search the web via you.com's MCP server (the `you-search` tool).
- Uses `YDC_API_KEY` env var for auth; if missing, falls back to you.com's free profile (100 queries/day, no key needed)
- Returns formatted search results (title, URL, snippet)

Use for: current API docs, library versions, recent error messages. **Use sparingly** — your training knowledge is enough for self-contained coding tasks.

---

### User Interaction

#### `msg_user(message: str)`
Deliver a message from the model to the human user (planner/reasoning only). Fire-and-forget; does not wait for a reply.

#### `ask_user(questions: list)`
Ask the human user questions and BLOCK until they answer. Accepts an array of 1-50 items, each a string or `{"question": "...", "options": ["a", "b"]}`. Returns formatted Q/A text. Ask everything you need in ONE call.

---

### Skills & References

#### `skill(id: str)`
Load an Agent Skill by exact ID (OpenCode-compatible SKILL.md format). Returns the skill's instructions, base directory, and supporting file names.

#### `list_reference(alias: str, path?: str)`
List an attached reference directory (read-only). References are named external directories from opencode.json.

#### `read_reference(alias: str, path?: str, max_bytes?: int, start_line?: int, end_line?: int)`
Read a file from an attached reference directory (read-only). Supports `start_line`/`end_line` like `read_file`.

#### `grep_reference(alias: str, pattern: str, path?: str)`
Regex search inside an attached reference directory; returns `alias/path:line` matches, capped at 200.

---

## Tool Schema

All tools are registered in `TOOL_SCHEMA` with argument specifications and descriptions. The schema is used for:
- Validation via `validate_args(tool, args)` → `(clean_args, error_or_None)`
- OpenAI function calling specs via `get_openai_tool_specs(scope?)`
- Planner user tool specs via `get_user_tool_specs()` (only `msg_user`/`ask_user`)

### Tool Scoping (Token Savings)

Set `HARNESS_TOOL_SCOPE=1` (default) to drop tool groups irrelevant to the current task:
- `adb_*` tools only shown when task mentions `android|adb|device|phone|apk|logcat|emulator`
- `mcp__*` tools only shown when task mentions `batho|graph|knowledge|mcp`

Set `HARNESS_TOOL_SCOPE=0` to disable (keep every tool).

---

## Plugin Tools

Python plugins in `.opencode/plugins/*.py` can register additional tools via `plugins.py`. They are auto-discovered at startup and merged into the tool registry. Collisions with built-in tools are skipped.

---

## MCP Tools

External MCP servers (configured via `HARNESS_MCP_SERVERS`) are auto-discovered. Tools are namespaced as `mcp__{server}__{tool}` to avoid collisions. No manual schema writing needed — discovered via MCP `list_tools()`.

---

## Signal Classes

| Class | Meaning | Retry? |
|-------|---------|--------|
| `semantic` | Success path | No |
| `soft` | Degraded / worth a plain retry | Yes (doesn't count against retry cap) |
| `hard` | Deterministic failure/exception | No (counts against retry cap) |

Tools **must never raise** for expected failures — return `hard` signals instead.

---

## Shell Safety

For `run_bash`, `build`, `compile_cpp`:
- Subprocesses get a **scrubbed environment** (no API keys); extra vars via `HARNESS_PASS_ENV=A,B`
- The whole process group is killed on timeout
- Optional bubblewrap sandbox: `HARNESS_SANDBOX=bwrap` (network off unless `HARNESS_SANDBOX_NET=1`)