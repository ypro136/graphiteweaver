# harness plan
## inspiration:
Claude Code, Codex CLI ,Codex, Gemini CLI, OpenCode, DeepSeek Harness, Pi, Aider, OpenHands, Cursor, Hermes Agent  , and my old harness
  ## constitution:  
  impicit functionality , oop , quality , maintainabilty , debuging.
  ## arch: 
  graph-first LLM harness for software development where each project starts by defining an executable visual architecture, not just a prompt or config, + a local semif based verification like my old harness; runneble from any directory as its working directory and project name.

### design:

* Every project opens with a node-based graph editor that controls how the harness routes work and manipulates context/data — files, indexes, RAG sources, databases, etc.

* The graph is built from typed nodes such as agent, semantic/verification, manipulate, get-file, and user-interaction nodes.

* A typical flow is: prompt engineer asks clarifying questions → planner produces a plan → reasoner calls coders → semantic/verification node checks the result, possibly using typed questions with answer options → output loops back to the reasoner → repeat until verified.

* The user can inspect and edit this architecture, then confirm the graph, after which the harness executes it to drive development.
     
* every node can have a user defined input like what model to use if its a agent node or a q and a multiple answer in case of the semif verification

So the core idea is: the project's agent architecture is a visible, editable, per-project node graph that defines both control flow and context/data flow — and that graph becomes the runtime blueprint for the harness.

## Old Harness Reference Documentation
The old harness (`old harness documintation/`) provides the complete feature set that the new harness must match or exceed. Key capabilities include:

### Core Execution Modes
All execution modes are **predefined node graphs** that define both control flow and context/data flow. The harness ships with three built-in graphs; users can also create custom graphs in Node Graph Mode.

- **Single-Loop Graph** (`graphs/single-loop.json` → `run_graph("single-loop")`): A minimal predefined graph for straightforward tasks. Control flow: `[Session Manager] → [Agent Selector: "coder"] → [Context Manager: load repo map + memory] → [Reasoner] → [Coder] → [File Getter/Manipulate/Code Executor as needed] → [Linter/Test Runner] → [Git Integration] → [Semantic/Verification] → [Checkpoint/Resume]`. Context flow: Task prompt → repo map + AGENTS.md memory → reasoning context → code changes → verification results → commit. Single continuous reasoning loop with all guards (done validation, read-before-edit, anti-read, loop breakers) enforced at the Reasoner node. No planner decomposition, no subagents, no human-in-the-loop by default. Best for: small edits, bug fixes, single-file tasks.

- **Planner Graph** (`graphs/planner.json` → `run_graph("planner")`): A two-phase predefined graph for complex multi-step tasks. **Phase 1 (Decomposition)**: `[Session Manager] → [Agent Selector: "planner"] → [Context Manager] → [Prompt Engineer] → [Task Planner] → [Planner] → [Memory Manager: save plan]`. Output: `plan.md` with steps (goal, files, verification, depends_on). **Phase 2 (Execution)**: For each step, a fresh subgraph executes: `[Context Manager: fresh workspace map] → [Reasoner] → [Subagent Spawner (optional)] → [Coder] → [File Getter/Manipulate/Code Executor] → [Linter/Test Runner] → [Git Integration] → [Semantic/Verification] → [Human-in-the-Loop (on verification fail)] → [Memory Manager: append work log] → [Checkpoint/Resume]`. Context flow: Plan steps carry forward via work log (structured summaries: Files, Bugs, Architecture, Next step needs). After all steps: `[Audit Phase]` subgraph runs for human audit recommendations. Best for: multi-file features, refactors, new projects.

- **Node Graph Mode (Default)** (`run_graph("custom")` or `run_graph("<project-graph>")`): **The new default execution mode** — executes a user-defined, per-project node graph that defines both control flow and context/data flow. The graph is built visually in the React Flow editor, serialized to JSON, and executed by the LangGraph backend. Key characteristics:
  - **Graph-First Architecture**: Every project starts by defining an executable visual architecture (not just a prompt or config)
  - **Typed Nodes**: Agent nodes (Prompt Engineer, Planner, Reasoner, Coder, etc.), Semantic/Verification nodes, Manipulate nodes (file ops), Get-File nodes (code nav), User-Interaction nodes, Build/Run nodes, Subagent Spawner, Task Planner, Skill Loader, Memory Manager, Context Manager, Human-in-the-Loop, Code Executor, Repo Mapper, Git Integration, LSP Diagnostics, MCP Tool Connector, Custom Command Runner, Session Manager, Multimodal Handler, Voice Input, Linter/Test Runner, Web Fetcher, Structured Output, Checkpoint/Resume, Streaming Event Emitter, Subgraph, Agent Selector
  - **Edges = Data & Control Flow**: Connections carry both execution order and typed data payloads (context, files, symbols, verification results, subagent reports)
  - **Conditional Branching**: Verification nodes route to "success" or "retry" edges; Human-in-the-Loop nodes route to "approved"/"denied"/"modified"
  - **Parallel Fan-Out**: Subagent Spawner can launch multiple isolated subagents in parallel; results join via synchronization barrier
  - **Cycles with Guards**: Reasoner→Coder→Verification→Reasoner loops bounded by max-retries, verification success, or human intervention
  - **Per-Node Configuration**: Each node stores user-defined inputs (model selection, temperature, tool allowlist, verification questions, permission rules, sandbox config, etc.)
  - **Persistent Graph State**: Graph definition saved as `graph.json` in project dir; execution checkpoints saved at every node via LangGraph durability
  - **Visual Debugging**: Frontend shows real-time execution highlight (running node = pulsing, completed = green, failed = red, waiting = yellow); click any node to inspect inputs/outputs/state
  - **Graph Versioning**: Each graph edit creates a version; can diff, rollback, or branch graphs like code
  - **Fallback to Planner/Single Graph**: If no project graph exists (`graph.json`), harness falls back to the Planner Graph (if `HARNESS_PLANNER=1`) or Single-Loop Graph 

### Reasoner System
- Structured JSON action selection: `{"thought": "...", "action": "tool|done", "tool": "...", "args": {...}, "goal": "..."}`
- **CODER-FIRST Policy**: 90-100% of code from `call_coder` (one function/class per call)
- **STOP RULE**: When last verification succeeded (exit 0) and matches task goal → DONE
- **READ-BEFORE-EDIT GATE**: `replace_in_file`/`write_file` on existing files require prior read
- **ANTI-READ RULES**: Symbol index in prompt = no exploration reads needed
- **History Folding**: `KEEP_RECENT` (24) raw entries, `CONDENSE_EVERY` (16) batch condensation
- **Token Budget**: `MAX_TOKENS_PER_PROMPT` (32K), `MAX_TOKENS_PER_TASK` (300K)
- **Budgets**: `MAX_STEPS_PER_TASK` (60), `MAX_USD_PER_TASK` ($1.00), `MAX_WALLCLOCK_S` (3600)

### Guards & Nudges (Deterministic Loop Breakers)
- Repeated identical call detection
- 3x same tool success → must verify or pick different tool
- 5x success no verification → must build/run/verify or done
- Done validation: rejects if no tool calls, code changed since last verify, etc.
- Read-only loop guards: duplicate reads, trailing reads, re-read own write
- Write deduplication

### Planner Mode Details
- **Phase 1**: Planner decomposition → steps with goal, files, verification, depends_on
- **Phase 2**: Per-step execution with fresh workspace map, work log, structured done summaries
- **No-Op Step Guard**: Fix-ish steps without writes AND not verified → rejected, retry once
- **Work Log**: Structured summaries (Files, Bugs, Architecture, Next step needs)
- **Audit Phase**: Post-completion human audit recommendations (security, concurrency, edge cases, resource leaks, OEM quirks, compliance, testing, architecture)

### Tools (Must All Be Supported)
- **File Operations**: `read_file`, `smart_read`, `write_file`, `replace_in_file`, `list_dir`
- **Code Navigation**: `symbols`, `grep`, `search_workspace`, `map_workspace`, `read_function`, `file_outline`
- **Code Production**: `call_coder` (primary, coder-first policy)
- **Build & Run**: `build` (auto-detects Makefile, CMake, package.json, pyproject.toml, Cargo.toml, go.mod, gradlew), `run_tests`, `compile_cpp`, `run_bash`
- **Android**: `adb_install`, `adb_logcat`
- **Web Search**: `search_web`
- **User Interaction**: `msg_user`, `ask_user`
- **Skills & References**: `skill`, `list_reference`, `read_reference`, `grep_reference`
- **Plan Management**: `get_plan` (persistent plan artifact outside workspace)
- **MCP Tools**: Auto-discovered from `HARNESS_MCP_SERVERS`
- **Plugin Tools**: Auto-discovered from `.opencode/plugins/*.py`

### Configuration & Environment
- Provider registry with OpenAI-compatible endpoints (OpenRouter, Gemini, Groq, Cerebras, GitHub, Mistral)
- Role models: Reasoning, Coder, Condense (with fallback chains)
- Budgets via env vars: `HARNESS_MAX_STEPS`, `HARNESS_MAX_TOKENS`, `HARNESS_MAX_USD`, `HARNESS_MAX_WALLCLOCK_S`
- Output budgets: `HARNESS_REASONER_MAX_TOKENS`, `HARNESS_CODER_MAX_TOKENS`, `HARNESS_MAX_BUMP_TOKENS`
- Reasoning suppression for OpenRouter: `HARNESS_REASONING_EFFORT`, `HARNESS_REASONING_MAX_THINK_TOKENS`, `HARNESS_REASONING_EXCLUDE`
- Prompt shaping: `HARNESS_PROMPT_RESULT_CHARS`, `HARNESS_VERBATIM_RESULT_CHARS`, `HARNESS_KEEP_RECENT`, `HARNESS_CONDENSE_EVERY`
- Project storage: `projects/<name>/{workspace, plan.md, symbol_index.json, compressed_log.jsonl}`
- Log rotation, secret scrubbing, tool scoping, sandbox support
- Replay cache for deterministic evals
- SemIf integration with fallback modes

### CLI Interface
- One-command harness: `python3 cli.py "task"` or interactive REPL
- Project management: `--projects`, `--project`, `--resume`, `--continue`
- Context inspection: `--context`, `--skills`, `--plugins`, `--commands`, `--view`, `-n`
- Slash-commands: `/speckit.specify`, `/speckit.plan`, etc.
- Live rendering: Incremental log follow + status ticker (every 2s)
- Color-coded output: Green=success, Yellow=soft, Red=hard, Cyan=reasoner, Magenta=condensation

### Skills System
- OpenCode-compatible SKILL.md format with frontmatter
- Discovery from multiple sources (Claude Code, agents, opencode configs)
- Auto-invoke metadata, @skill mentions expansion
- Caching by mtime

### Commands System
- Slash-commands from markdown files with frontmatter (description, agent, model, subtask, argument-hint)
- Template syntax: `$ARGUMENTS`, `$1`..`$9`
- Discovery from global and project `.opencode/commands/`

## Phase 1: Full Functional Front-End Node Graph Editor (No API Calls)

**Goal**: Build a complete, working React + React Flow node-graph editor that implements the entire visual architecture — every node type, every connection, every user interaction — but with **zero API/LLM calls**. Instead of calling models, each node execution **appends a deterministic string** to a visible execution log, so the user can:
1. Design the graph visually
2. Hit "Run" 
3. See the exact execution trace as string append operations
4. Verify the flow logic works end-to-end before any model integration

### Required Node Types (All Must Be Implemented in Phase 1)
| Node Type | Purpose | String Append Format |
|-----------|---------|---------------------|
| **Prompt Engineer** | Asks clarifying Q&A | `prompt engineer(user prompt + Q&A)` |
| **Planner** | Produces a plan | `planner produced a plan` |
| **Reasoner** | Reasons about the task | `reasoner reasoned` |
| **Coder** | Writes code via call_coder | `coder called` |
| **Semantic/Verification** | Checks result, typed Q&A | `verification first fail` / `verification verified` |
| **File Getter** | Reads files, symbols, grep | `get-file read function X` |
| **User Interaction** | msg_user, ask_user | `user-interaction asked: ...` |
| **Manipulate** | write_file, replace_in_file | `manipulate wrote file X` |
| **Build/Run** | build, run_tests, run_bash | `build passed` / `run_tests failed: ...` |

### Additional Node Types (From Inspiration Sources — Phase 1 Must Also Implement)
| Node Type | Source | Purpose | String Append Format |
|-----------|--------|---------|---------------------|
| **Task Planner** | Deep Agents (TodoListMiddleware) | Creates/maintains structured todo list with status tracking (pending/in_progress/completed) | `task-planner added todo: "Write Matrix class"` / `task-planner completed: "Write Matrix class"` |
| **Subagent Spawner** | Deep Agents, OpenCode (`agent` tool), LangGraph | Spawns ephemeral child agents for isolated/parallel subtasks; supports sync (blocking) and async (parallel) modes; configurable context isolation vs fork | `subagent spawned: "Write tests for Matrix" (isolated)` / `subagent report: "Tests written, all passing"` |
| **Skill Loader** | Deep Agents, OpenCode/Opencode skills | Loads on-demand domain knowledge from SKILL.md files (progressive disclosure: frontmatter first, full body on demand) | `skill loaded: "react-component" (frontmatter)` / `skill loaded: "react-component" (full)` |
| **Memory Manager** | Deep Agents, OpenCode auto-compact, LangGraph memory | Manages AGENTS.md persistent memory across sessions; handles summarization, context offloading, prompt caching | `memory loaded: AGENTS.md` / `memory updated: "Prefer functional style"` / `context offloaded: summarized 1500 tokens` |
| **Context Manager** | Deep Agents, Aider (repo map), LangGraph | Manages virtual filesystem, repo map (symbol index), context compression, isolation for subagents | `context: repo map built (247 symbols)` / `context: compressed history to 40%` / `context: isolated for subagent` |
| **Human-in-the-Loop** | Deep Agents (interrupts), LangGraph, OpenCode (permission dialog) | Pauses execution for human approval on sensitive operations (edit_file, bash, delete, expensive API calls) | `human-in-the-loop: awaiting approval for edit_file(matrix.py)` / `human-in-the-loop: approved` / `human-in-the-loop: denied` |
| **Filesystem Permission Gate** | Deep Agents (declarative permissions) | Enforces path-level read/write allow/deny rules evaluated first-match-wins; can restrict subagents more narrowly | `fs-permission: allow read /workspace/**` / `fs-permission: deny write .env` / `fs-permission: subagent restricted to /workspace/tests/**` |
| **Code Executor** | Deep Agents (sandbox/interpreter), OpenCode (bash), Old Harness (run_bash) | Runs shell commands in sandboxed env or lightweight JS interpreter (QuickJS); supports package installs, test runs, CLIs | `code-executor: bash "pytest -q" (exit 0)` / `code-executor: eval "const x = 2+2" → 4` |
| **Repo Mapper** | Aider (repomap) | Builds and maintains a compact map of the entire codebase (symbols, relationships) for LLM context | `repo-mapper: built map (12 files, 89 symbols)` / `repo-mapper: updated for new file auth.py` |
| **Git Integration** | Aider | Auto-commits changes with sensible messages; supports diff, undo, branch management | `git: commit "feat: add Matrix class" (3 files)` / `git: diff HEAD~1` / `git: undo last commit` |
| **LSP Diagnostics** | OpenCode | Integrates Language Server Protocol for real-time error checking, linting, type information | `lsp: diagnostics for matrix.py (2 errors, 1 warning)` / `lsp: hover Matrix::multiply → fn multiply(&self, other: &Matrix) -> Matrix` |
| **MCP Tool Connector** | Deep Agents, OpenCode, LangGraph, Old Harness | Connects to Model Context Protocol servers (stdio/SSE) for external tools, databases, APIs, file systems | `mcp: connected to "postgres" (tools: query, schema)` / `mcp: called query "SELECT * FROM users"` |
| **Custom Command Runner** | OpenCode, Old Harness (slash-commands) | Executes predefined prompt templates from markdown files with named arguments ($ARGUMENTS, $1..$9) | `command: user:prime-context (args: ISSUE_NUMBER=42)` / `command: project:generate-test` |
| **Session Manager** | OpenCode, Old Harness (--continue, --resume) | Manages multiple conversation sessions; save/load/switch; auto-compact at 95% context window | `session: created "feature-auth"` / `session: switched to "bug-fix-123"` / `session: auto-compacted (summary created)` |
| **Multimodal Handler** | Aider (images/web), Deep Agents | Processes images, video, audio, PDFs, PPTX as multimodal content blocks in context | `multimodal: added image screenshot.png` / `multimodal: added pdf spec.pdf` |
| **Voice Input** | Aider | Accepts voice-to-code input for feature requests, test cases, bug fixes | `voice: transcribed "Add validation to Matrix constructor"` |
| **Linter/Test Runner** | Aider (auto lint/test), Old Harness (build, run_tests) | Automatically runs linters and test suites after every change; fixes detected problems | `lint-test: ruff check (0 errors)` / `lint-test: pytest -q (12 passed)` / `lint-test: fixed 3 ruff violations` |
| **Web Fetcher** | Aider, Deep Agents, Old Harness (search_web, fetch) | Fetches web pages, documentation, API references; adds to context | `web-fetch: https://docs.python.org/3/library/asyncio.html` |
| **Structured Output** | Deep Agents (response_format), LangGraph | Enforces JSON schema / Pydantic model output for type-safe results | `structured-output: validated against Schema{v1.2}` |
| **Checkpoint/Resume** | LangGraph (durable execution), Old Harness | Persists graph state at every step; resumes exactly from interruption point after failure/pause | `checkpoint: saved at step 7 (reasoner)` / `resume: restored from step 7` |
| **Streaming Event Emitter** | LangGraph, Deep Agents | Emits typed event streams for messages, tool calls, values, subagent output — enables real-time UI updates | `stream: message delta "The Matrix class..."` / `stream: tool call write_file` / `stream: subagent started` |
| **Subgraph** | LangGraph | Composes reusable sub-workflows as nodes; enables hierarchical graph architecture | `subgraph: entered "code-review-workflow"` / `subgraph: exited "code-review-workflow" (approved)` |
| **Agent Selector** | OpenCode (agents: coder, task, title) | Routes to specialized agent configurations (different models, prompts, tools) per task type | `agent-selector: using "coder" (claude-3.7-sonnet, maxTokens=5000)` / `agent-selector: using "task" (claude-3.7-sonnet)` |

### Phase 1 Acceptance Test (Core Flow)
When the user creates this graph in the editor:
```
[Prompt Engineer] → [Planner] → [Reasoner] → [Coder] → [Verification] ↘
                                                      ↖ (loop back on fail)
```
And hits "Run" with a test prompt, the execution log should show exactly:
```
prompt engineer(user prompt + Q&A) + planner produced a plan + reasoner reasoned + coder called + verification first fail + reasoner reasoned + coder called + verification verified
```

### Phase 1 Extended Acceptance Test (Full Node Type Coverage)
When the user creates this comprehensive graph demonstrating all major node types:
```
[Session Manager] → [Agent Selector] → [Prompt Engineer] → [Task Planner] → [Planner] 
    → [Repo Mapper] → [Context Manager] → [Memory Manager] → [Skill Loader] 
    → [Reasoner] → [Subagent Spawner] → [Coder] → [File Getter] → [Manipulate] 
    → [Code Executor] → [Linter/Test Runner] → [Git Integration] → [Semantic/Verification] 
    → [Human-in-the-Loop] → [Checkpoint/Resume] ↘
                                                         ↖ (loop back on fail)
```
The execution log should show a trace including (order may vary based on graph wiring):
```
session: created "test-session" + agent-selector: using "coder" + prompt engineer(user prompt + Q&A) 
+ task-planner added todo: "Implement Matrix class" + planner produced a plan 
+ repo-mapper: built map (12 files, 89 symbols) + context: repo map built (247 symbols) 
+ memory loaded: AGENTS.md + skill loaded: "python-oop" (frontmatter) 
+ reasoner reasoned + subagent spawned: "Write tests for Matrix" (isolated) 
+ subagent report: "Tests written, all passing" + coder called 
+ get-file read function Matrix.__init__ + manipulate wrote file matrix.py 
+ code-executor: bash "pytest -q" (exit 0) + lint-test: pytest -q (12 passed) 
+ git: commit "feat: add Matrix class" (3 files) 
+ verification first fail + human-in-the-loop: awaiting approval for edit_file(matrix.py) 
+ human-in-the-loop: approved + checkpoint: saved at step 15 (verification) 
+ reasoner reasoned + coder called + verification verified
```

This string-append simulation lets us test and debug the **entire graph execution engine, node wiring, conditional branching, loop-back logic, state management, subagent delegation, context isolation, human-in-the-loop interrupts, checkpointing, and UI/UX** without waiting on API calls or LLM models. Only after Phase 1 passes both tests do we integrate real model calls in Phase 2.

## Frontend for the Node-Graph Editor:
Use: TypeScript + React + React Flow (@xyflow/react)

React Flow is the de-facto standard for node-based UIs; it is TypeScript-native, MIT-licensed, and explicitly recommended as the "ОДНОЗНАЧНЫЙ ЛИДЕР" for workflow editors. It lets you define custom node types (agent, semantic, file-getter, user-interaction, etc.) and serialize the graph to JSON.

## Backend: Graph Execution & LLM Orchestration
Use: Python + LangGraph

LangGraph treats agents as nodes in a stateful directed graph and is the mature choice for production graph-based orchestration with cycles — exactly what you need for the "reasoner → coders → semantic verify → loop back" pattern. It handles checkpointing, conditional branching, and parallel fan-out.