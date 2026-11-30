# GraphiteWeaver

**Graph-first LLM harness for software development** — a framework for building AI agents that operate on graph-structured workflows.

> ⚠️ **Early Alpha — Not Production Ready**
> - **No Windows support** (Linux/macOS only)
> - **No actual LLM API calls** — all node types are simulated/test doubles
> - This is a **graph execution engine + CLI + GUI**, not yet a full LLM harness

---

## ✅ What Works (Graph Engine + CLI + GUI)

| Feature | Status | Description |
|---------|--------|-------------|
| **Graph Execution Engine** | ✅ | Topological scheduling, parallel node execution (configurable), checkpoint/resume |
| **Node Types** | ✅ | 15 built-in node types: `prompt-engineer`, `planner`, `reasoner`, `coder`, `verification`, `semif`, `text-input`, `text-append`, `array-fanout`, `build-run`, `file-getter`, `manipulate`, `task-planner`, `subagent-spawner`, `skill-loader` |
| **Condition Handling** | ✅ | Success/failure/always edges, semantic condition evaluation on node outputs |
| **Fan-out / Fan-in** | ✅ | Array fan-out with per-element subgraph copies, group result aggregation |
| **Loop Edges** | ✅ | Configurable retry limits, loop breaker with forced node injection |
| **Checkpoints** | ✅ | SQLite-backed, per-node + per-fanout-element, full resume support |
| **Subgraph Execution** | ✅ | Isolated context, input/output mapping, timeout enforcement |
| **Verification Gates** | ✅ | Structured success/failure/always outputs with confidence scoring |
| **SemIf Decisions** | ✅ | Multi-option routing with confidence scoring |
| **Human-in-the-Loop** | ✅ | Configurable timeouts, approval/deny/escalate actions |
| **CODER-FIRST Enforcement** | ✅ | Real-time validation of planner→coder sizing |
| **Call-Coder Sizing** | ✅ | Single-unit-of-work enforcement for file operations |
| **Context Mode Control** | ✅ | Per-edge context filtering (full/lastMessage/custom/none) |
| **History Folding** | ✅ | Configurable keep/condense for execution logs |
| **CLI** | ✅ | `graphiteweaver` command with subcommands: `run`, `run:report`, `graph`, `project`, `config`, `skill`, `agent`, `checkpoint`, `daemon`, `doctor`, `repl`, `version` |
| **Desktop GUI** | ✅ | Electron app with React Flow graph editor, live execution log |
| **Install Script** | ✅ | `./install.sh --user` / `--system` with desktop entry |
| **Tests** | ✅ | 189 frontend + 29 CLI + backend tests passing |

---

## ❌ What Doesn't Work (Known Gaps)

| Area | Gap | Priority |
|------|-----|----------|
| **No Windows Support** | Linux/macOS only; paths, process spawn, symlinks untested on Windows | Won't Fix (for now) |
| **No Actual LLM Calls** | All node types are simulated/test doubles — no OpenAI/Anthropic/etc. API calls | High |
| **No Remote Backend** | No support for remote daemon execution (only local `python -m harness.daemon`) | Medium |
| **Authentication** | No built-in auth for daemon API (local-only) | Medium |
| **Remote Graph Repo** | No built-in graph registry / marketplace | Low |
| **Multi-user** | Single-user, local-only (no RBAC) | Low |
| **Cloud Sync** | No built-in project sync / collaboration | Low |
| **Language Server** | No LSP for graph/config editing | Low |
| **Visual Debugger** | No step-through debugger UI (only logs) | Medium |
| **Graph Migration** | v3→v5 auto-migration works, but no manual migration tool | Low |
| **Telemetry** | No built-in metrics / tracing export | Low |
| **Plugin System** | Interface defined but no examples / marketplace | Low |
| **ARM64** | Untested on ARM64 | Low |
| **Backend Swagger** | No OpenAPI spec for daemon API | Low |

> **⚠️ Critical:** The "LLM" in "LLM harness" is currently aspirational. Node types like `reasoner`, `coder`, `verification`, `semif` are **simulated** — they return deterministic/fake outputs for testing the graph engine. Actual LLM provider integration is the **#1 priority**.

---

## 🗺️ Plan (Roadmap)

### Phase 1: LLM Integration (v0.2) — **Critical**
- [ ] **LLM Provider Abstraction** — Pluggable provider interface (OpenAI, Anthropic, Gemini, local via Ollama/vLLM)
- [ ] **Real LLM Node Implementations** — Replace simulators in `reasoner`, `coder`, `verification`, `semif`, `prompt-engineer`
- [ ] **Streaming Support** — Token streaming for long-running LLM calls
- [ ] **Token/Cost Tracking** — Per-node + per-run budgets with real usage

### Phase 2: Stabilize & Harden (v0.3)
- [ ] Daemon health check endpoint + CLI `doctor` auto-fix
- [ ] Graph validation CLI (`graphiteweaver graph validate`)
- [ ] Deterministic test seeds for all simulators
- [ ] CI pipeline with Linux/macOS matrices (no Windows)

### Phase 3: Developer Experience (v0.4)
- [ ] VS Code extension: graph visualizer + inline config
- [ ] Language Server Protocol for `.graphiteweaver` files
- [ ] Interactive `repl` with autocomplete + history
- [ ] `graphiteweaver graph migrate` for manual migrations
- [ ] Structured logging (JSONL) + OpenTelemetry export

### Phase 4: Remote & Collaboration (v0.5)
- [ ] Remote daemon protocol (gRPC + mTLS)
- [ ] Project sync via Git remote
- [ ] Shared graph registry (local-first, optional cloud)
- [ ] Team projects with RBAC

### Phase 5: Ecosystem (v1.0)
- [ ] Plugin SDK + example plugins (GitHub, Jira, Linear, Slack)
- [ ] Graph marketplace / registry
- [ ] Hosted cloud option (optional, self-hostable)
- [ ] Language Server Protocol + VS Code extension marketplace

---

## 🚀 Quick Start

```bash
# Install (Linux/macOS only)
./install.sh --user
source ~/.bashrc  # or ~/.zshrc

# Initialize a project
mkdir my-project && cd my-project
graphiteweaver project init -g single-loop

# Run a task (currently uses SIMULATED nodes)
graphiteweaver run "Add user authentication"

# Or open the GUI
graphiteweaver-gui
```

## 📁 Project Structure

```
my-project/
├── .graphiteweaver/
│   ├── config.yaml          # Project + global config
│   ├── graph.json           # Current graph definition
│   ├── project.json         # Metadata (defaultGraph, etc.)
│   ├── checkpoints.db       # SQLite checkpoints
│   ├── skills/              # Project skills
│   ├── plugins/             # Project plugins
│   └── logs/                # Execution logs
├── .config/graphiteweaver/  # Global config
└── .local/share/graphiteweaver/projects/  # Managed projects
```

## 📝 Configuration (`.graphiteweaver/config.yaml`)

```yaml
version: 1
providers:
  - id: openai
    name: OpenAI
    type: openai
    api_key_env: OPENAI_API_KEY
    models:
      - id: gpt-4-turbo
        name: GPT-4 Turbo
        context_window: 128000
        max_output_tokens: 4096
        supports_tools: true
        supports_vision: true
roles:
  reasoning: openai/gpt-4-turbo
  coder: openai/gpt-4-turbo
  verification: openai/gpt-4o
budgets:
  max_steps_per_task: 60
  max_usd_per_task: 1.0
projects:
  projects_dir: ~/.local/share/graphiteweaver/projects
```

---

## 🤝 Contributing

```bash
# Dev setup
pnpm install
pnpm build
pnpm test

# Run dev GUI
pnpm dev  # starts frontend + backend
```

---

## 📄 License

MIT License — see [LICENSE](LICENSE) for details.