# Quickstart Validation Guide: Phase 1 Harness Implementation

**Generated**: 2025-11-23 | **Spec**: [spec.md](spec.md) | **Data Model**: [data-model.md](data-model.md) | **Contracts**: [contracts/](contracts/)

---

## Prerequisites

- Node.js 20+ and pnpm 8+
- Python 3.11+
- Git
- Terminal with ANSI color support

## Setup

```bash
# Clone and install
git clone https://github.com/harness/harness
cd harness
pnpm install

# Build all packages
pnpm build

# Start development (runs frontend + backend daemon)
pnpm dev
```

---

## Validation Scenarios

### 1. Core Flow Acceptance Test

**Purpose**: Verify the minimal 5-node loop-back graph executes with exact log match.

**Steps**:
1. Open frontend at `http://localhost:5173`
2. Create new graph
3. Add nodes in order: `prompt-engineer` → `planner` → `reasoner` → `coder` → `verification`
4. Connect edges:
   - `prompt-engineer` (success) → `planner`
   - `planner` (success) → `reasoner`
   - `reasoner` (success) → `coder`
   - `coder` (success) → `verification`
   - `verification` (failure) → `reasoner` (loop-back)
   - `verification` (retry) → `reasoner` (loop-back)
   - `verification` (success) → (end)
5. Save graph as `core-flow`
6. Click "Run" with prompt: "Add two numbers"
7. Observe execution log

**Expected Log** (exact match):
```
prompt engineer(user prompt + Q&A) + planner produced a plan + reasoner reasoned + coder called + verification first fail + reasoner reasoned + coder called + verification verified
```

**Pass Criteria**: Log matches exactly (order, spacing, punctuation).

---

### 2. Extended Flow Acceptance Test

**Purpose**: Verify all 15 node types execute in sequence with correct string-append messages.

**Steps**:
1. Create graph with all 15 nodes per Extended Flow in spec (User Story 3)
2. Key nodes in order:
   - `session-manager` → `agent-selector` → `prompt-engineer` → `task-planner` → `planner`
   - `context-manager` (build_repo_map) → `memory-manager` (load) → `skill-loader` (frontmatter)
   - `reasoner` → `subagent-spawner` (async, isolated) → `coder`
   - `file-getter` (read_function) → `manipulate` (write_file)
   - `build-run` (bash pytest) → `build-run` (lint-test)
   - `git-integration` (commit) → `verification` (fail) → `human-in-the-loop` (approve)
   - `checkpoint-resume` (save) → loop back to `reasoner` → final `verification` (verified)
3. Save as `extended-flow`
4. Run with prompt: "Implement Matrix class"
5. Observe execution log

**Expected Messages** (all present in order):
- `session: created "test-session"`
- `agent-selector: using "coder"`
- `prompt engineer(user prompt + Q&A)`
- `task-planner added todo: "Implement Matrix class"`
- `planner produced a plan`
- `context: repo map built (247 symbols)`
- `memory loaded: AGENTS.md`
- `skill loaded: "python-oop" (frontmatter)`
- `reasoner reasoned`
- `subagent spawned: "Write tests for Matrix" (isolated)`
- `subagent report: "Tests written, all passing"`
- `coder called`
- `get-file read function Matrix.__init__`
- `manipulate wrote file matrix.py`
- `code-executor: bash "pytest -q" (exit 0)`
- `lint-test: pytest -q (12 passed)`
- `git: commit "feat: add Matrix class" (3 files)`
- `verification first fail`
- `human-in-the-loop: awaiting approval for edit_file(matrix.py)`
- `human-in-the-loop: approved`
- `checkpoint: saved at step 15 (verification)`
- `reasoner reasoned`
- `coder called`
- `verification verified`

**Pass Criteria**: All 22+ messages appear in log in correct relative order.

---

### 3. CLI Project Workflow

**Purpose**: Verify CLI creates projects, runs graphs, manages checkpoints.

**Steps**:
```bash
# Create project
harness project create my-app ~/tmp/my-app
# Should create ~/tmp/my-app/.harness/ with config.yaml, graph.json

# Run with built-in planner graph
harness run --graph planner "Add user auth" --project ~/tmp/my-app
# Should execute planner graph, return success

# List checkpoints
harness checkpoint list --project ~/tmp/my-app
# Should show checkpoints with timestamps

# Resume from checkpoint
harness run --resume <checkpoint-id> --project ~/tmp/my-app
# Should resume execution

# Config management
harness config get roles.reasoning
harness config set roles.reasoning anthropic/claude-3.5-sonnet
harness config validate
```

**Pass Criteria**: All commands exit 0, output valid JSON with `--json`, project structure created correctly.

---

### 4. Built-in Graph Execution (No Custom Graph)

**Purpose**: Verify fallback to built-in graphs works.

**Steps**:
```bash
# In empty directory (no .harness/)
mkdir ~/tmp/test-empty && cd ~/tmp/test-empty

# Single-Loop (default)
harness run "Fix typo in README"
# Should execute single-loop graph

# Planner (with env var)
HARNESS_PLANNER=1 harness run "Implement user dashboard"
# Should execute planner graph (two-phase)
```

**Pass Criteria**: Graph executes without project graph, uses correct built-in graph based on env var.

---

### 5. Graph Persistence & Reload

**Purpose**: Verify graph save/load preserves all data.

**Steps**:
1. In frontend, create graph with 5+ nodes, conditional edges, `dependsOn` fan-out
2. Configure each node with non-default values
3. Save graph
4. Refresh browser
5. Open graph from list
6. Verify: nodes, edges, positions, configs, viewport all match

**Pass Criteria**: Zero data loss on save/load cycle.

---

### 6. Checkpoint Resume

**Purpose**: Verify exact state restoration after interruption.

**Steps**:
1. Run Extended Flow graph (long-running)
2. During execution (e.g., at verification node), kill backend: `pkill -f harness.daemon`
3. Restart: `pnpm dev`
4. Resume: `harness run --resume <last-checkpoint-id> --project <path>`
5. Verify execution continues from interrupted node

**Pass Criteria**: Execution resumes at correct node, variables/log intact, no duplicate work.

---

### 7. Configuration Precedence

**Purpose**: Verify 4-level config precedence works.

**Steps**:
```bash
# 1. Global default (in ~/.config/harness/config.yaml)
harness config get roles.reasoning
# → anthropic/claude-3.5-sonnet

# 2. Project override ({project}/.harness/config.yaml)
harness config set roles.reasoning google/gemini-pro-1.5 --project ~/tmp/my-app
harness config get roles.reasoning --project ~/tmp/my-app
# → google/gemini-pro-1.5

# 3. Environment override
HARNESS_ROLES__REASONING=groq/llama-3.1-70b-versatile harness config get roles.reasoning --project ~/tmp/my-app
# → groq/llama-3.1-70b-versatile

# 4. Show effective config with sources
harness config show --project ~/tmp/my-app --json
# Should show each value with source: default/global/project/env
```

**Pass Criteria**: Precedence order respected: env > project > global > default.

---

### 8. Skill Discovery

**Purpose**: Verify skills found in all 7 paths with progressive disclosure.

**Steps**:
```bash
# Add test skills to each path
mkdir -p ~/.claude/skills ~/.config/opencode/skills ~/.config/harness/skills
mkdir -p ~/tmp/my-app/.claude/skills ~/tmp/my-app/.opencode/skills ~/tmp/my-app/.harness/skills ~/tmp/my-app/.config/harness/skills

echo -e "---\nname: test-global\n---\nGlobal skill" > ~/.config/harness/skills/test-global.md
echo -e "---\nname: test-project\n---\nProject skill" > ~/tmp/my-app/.harness/skills/test-project.md

# Discover
harness skill discover --project ~/tmp/my-app --json
# Should list skills from all 7 paths with source tags

# Load frontmatter only (progressive)
harness skill show test-project --project ~/tmp/my-app
# Shows frontmatter only

# Load full content
harness skill load test-project --project ~/tmp/my-app
# Shows full markdown
```

**Pass Criteria**: All 7 paths scanned; frontmatter loads first; full content on demand; project skills override global.

---

### 9. Parallel Fan-Out Execution

**Purpose**: Verify `dependsOn` fan-out runs nodes concurrently.

**Steps**:
1. Create graph:
   - `planner` (no deps)
   - `reasoner-1` (dependsOn: ["planner"])
   - `reasoner-2` (dependsOn: ["planner"])
   - `reasoner-3` (dependsOn: ["planner"])
   - `verification` (dependsOn: ["reasoner-1", "reasoner-2", "reasoner-3"])
2. Run graph
3. Check execution log timestamps

**Expected**: `reasoner-1`, `reasoner-2`, `reasoner-3` start within ~100ms of each other after planner completes. Verification starts after all three complete.

**Pass Criteria**: Concurrent start verified by timestamps; synchronization at verification.

---

### 10. Human-in-the-Loop

**Purpose**: Verify HITL pauses execution, shows approval, resumes on decision.

**Steps**:
1. Create graph with `human-in-the-loop` node after `verification` (failure edge)
2. Configure HITL: `requireApprovalFor: ["edit_file"]`
3. Run graph
4. When HITL triggers:
   - **UI**: Modal appears with operation details, Approve/Deny/Modify buttons
   - **CLI/REPL**: Prompt appears with same options
5. Click "Approve" (or type "approve")
6. Verify execution continues

**Pass Criteria**: Execution pauses at HITL; approval dialog shows correct details; resume works on approve/deny/modify.

---

## Running All Validations

```bash
# Automated tests
pnpm test                    # All packages
cd packages/backend && python -m pytest  # Backend tests

# Manual validation (run in order)
# 1. Core Flow → 2. Extended Flow → 3. CLI → 4. Built-in → 5. Persistence → 6. Resume → 7. Config → 8. Skills → 9. Parallel → 10. HITL
```

## Troubleshooting

| Issue | Resolution |
|-------|------------|
| Backend won't start | Check `~/.config/harness/backend.pid`, kill stale process, check port 0 (stdio) |
| Frontend can't connect | Verify daemon running: `harness daemon status`; check PID file permissions |
| Graph validation fails | Run `harness graph validate <id>` for details; check orphans, cycles, handles |
| Checkpoint resume fails | Verify checkpoint exists: `harness checkpoint list`; check graph version matches |
| Skills not found | Run `harness skill discover --json`; verify paths exist and have .md files |

---

## References

- [Graph Schema](contracts/graph-schema.json) — for graph JSON validation
- [Protocol Messages](contracts/protocol-messages.json) — for NDJSON message formats
- [Config Schema](contracts/config-schema.json) — for config validation
- [CLI Commands](contracts/cli-commands.json) — for command reference