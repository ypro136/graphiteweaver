# Quickstart Validation Guide

**Feature**: Complete Phase 1 Implementation  
**Purpose**: Runnable validation scenarios proving Phase 1 works end-to-end

---

## Prerequisites

### System Requirements
- Node.js ≥ 20.0.0
- Python ≥ 3.11
- pnpm ≥ 8.0.0
- Git ≥ 2.30
- SQLite ≥ 3.35 (usually bundled)

### Installation
```bash
# Clone repository
git clone <repo-url>
cd harness

# Install dependencies
pnpm install

# Build all packages
pnpm build

# Verify installation
harness doctor
```

### Expected `harness doctor` Output (All Green)
```
✓ Node.js 20.x
✓ Python 3.11+
✓ pnpm 8.x
✓ TypeScript packages compiled
✓ Python backend importable
✓ Config files valid
✓ Checkpoint DB accessible
✓ Graph schemas valid
✓ 7 skill paths discovered
✓ 15 node types registered
```

---

## Validation Scenario 1: Core Flow Execution (CLI)

**Tests**: FR-001, FR-002, FR-003, FR-004, SC-001, SC-013

```bash
# Run core acceptance graph
harness run --graph core-flow.json
```

**Expected Output**:
```
🚀 Starting graph: core-flow
📋 Execution plan: 3 phases, 8 nodes
⚡ Running with maxParallelNodes=4

[node:started] prompt-engineer (prompt-engineer)
[node:completed] prompt-engineer → output: "Simulated prompt engineering..."
[node:started] planner (planner)
[node:completed] planner → output: "Simulated planning..."
[node:started] reasoner (reasoner)
[node:completed] reasoner → output: "Simulated reasoning..."
[node:started] coder (coder)
[node:completed] coder → output: "Simulated code generation..."
[node:started] verification (verification)
[node:completed] verification → output: "Simulated verification..."
[node:started] file-getter (file-getter)
[node:completed] file-getter → output: "Simulated file read..."
[node:started] build-run (build-run)
[node:completed] build-run → output: "Simulated build/run..."

✅ Graph completed successfully in 2.3s
📊 Checkpoints created: 8
💾 Final checkpoint: chk_abc123...
```

**Validation Criteria**:
- [ ] Exit code 0
- [ ] All 8 nodes execute
- [ ] NDJSON messages on stdout (with `--verbose`)
- [ ] Human-readable progress on stderr
- [ ] Completion within 30 seconds (SC-001)
- [ ] Checkpoint created for each node

---

## Validation Scenario 2: Checkpoint Resume (CLI)

**Tests**: FR-003, FR-013, SC-002

```bash
# 1. Start extended flow, interrupt at node 5
harness run --graph extended-flow.json &
RUN_PID=$!
sleep 3
kill -INT $RUN_PID

# 2. List checkpoints
harness checkpoint list

# 3. Resume from last checkpoint
CHECKPOINT_ID=$(harness checkpoint list --format json | jq -r '.[0].id')
harness run --graph extended-flow.json --resume $CHECKPOINT_ID
```

**Expected Output (Resume)**:
```
🔄 Resuming from checkpoint: chk_xyz789...
📋 Restored state: 5/15 nodes completed
📦 Restored: HistoryFolder (42 entries), BudgetEnforcer (12/60 steps), LoopBreakers, CallCoderTracker, PermissionGate

[node:started] task-planner (task-planner)
[node:completed] task-planner → output: "Simulated task planning..."
... continues to completion ...

✅ Graph completed successfully
```

**Validation Criteria**:
- [ ] Resume restores all 5 runtime trackers (FR-013)
- [ ] Continues from next node (not re-executing completed)
- [ ] Budgets/counters preserved
- [ ] LoopBreakers state preserved
- [ ] CallCoderTracker state preserved

---

## Validation Scenario 3: Ad-hoc Execution Resume

**Tests**: FR-003, Ad-hoc checkpoint storage clarification

```bash
# Run without project (uses ~/.harness/ad-hoc/checkpoints.db)
harness run --graph core-flow.json &
sleep 2
kill -INT $!

# Resume by session ID (no --project needed)
harness checkpoint list --all
harness run --graph core-flow.json --resume <ad-hoc-checkpoint-id>
```

**Validation Criteria**:
- [ ] Ad-hoc checkpoints stored in `~/.harness/ad-hoc/checkpoints.db`
- [ ] Resume works without `--project` flag
- [ ] Session ID isolation between concurrent ad-hoc runs

---

## Validation Scenario 4: Parallel Execution Limit

**Tests**: FR-004, SC-004

```bash
# Create test graph with 10 fan-out nodes (save as test-parallel.json)
cat > test-parallel.json << 'EOF'
{
  "id": "test-parallel",
  "version": "1.0.0",
  "name": "Parallel Test",
  "nodes": [
    {"id": "start", "type": "prompt-engineer", "position": {"x": 0, "y": 0}, "config": {}, "inputs": [], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "n1", "type": "file-getter", "position": {"x": 200, "y": -200}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "n2", "type": "file-getter", "position": {"x": 200, "y": -150}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "n3", "type": "file-getter", "position": {"x": 200, "y": -100}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "n4", "type": "file-getter", "position": {"x": 200, "y": -50}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "n5", "type": "file-getter", "position": {"x": 200, "y": 0}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "n6", "type": "file-getter", "position": {"x": 200, "y": 50}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "n7", "type": "file-getter", "position": {"x": 200, "y": 100}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "n8", "type": "file-getter", "position": {"x": 200, "y": 150}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "n9", "type": "file-getter", "position": {"x": 200, "y": 200}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "join", "type": "verification", "position": {"x": 400, "y": 0}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": [{"id": "out", "type": "string", "name": "out"}]}
  ],
  "edges": [
    {"id": "e1", "source": "start", "sourceHandle": "out", "target": "n1", "targetHandle": "in", "condition": "success"},
    {"id": "e2", "source": "start", "sourceHandle": "out", "target": "n2", "targetHandle": "in", "condition": "success"},
    {"id": "e3", "source": "start", "sourceHandle": "out", "target": "n3", "targetHandle": "in", "condition": "success"},
    {"id": "e4", "source": "start", "sourceHandle": "out", "target": "n4", "targetHandle": "in", "condition": "success"},
    {"id": "e5", "source": "start", "sourceHandle": "out", "target": "n5", "targetHandle": "in", "condition": "success"},
    {"id": "e6", "source": "start", "sourceHandle": "out", "target": "n6", "targetHandle": "in", "condition": "success"},
    {"id": "e7", "source": "start", "sourceHandle": "out", "target": "n7", "targetHandle": "in", "condition": "success"},
    {"id": "e8", "source": "start", "sourceHandle": "out", "target": "n8", "targetHandle": "in", "condition": "success"},
    {"id": "e9", "source": "start", "sourceHandle": "out", "target": "n9", "targetHandle": "in", "condition": "success"},
    {"id": "e10", "source": "n1", "sourceHandle": "out", "target": "join", "targetHandle": "in", "condition": "success"},
    {"id": "e11", "source": "n2", "sourceHandle": "out", "target": "join", "targetHandle": "in", "condition": "success"},
    {"id": "e12", "source": "n3", "sourceHandle": "out", "target": "join", "targetHandle": "in", "condition": "success"},
    {"id": "e13", "source": "n4", "sourceHandle": "out", "target": "join", "targetHandle": "in", "condition": "success"},
    {"id": "e14", "source": "n5", "sourceHandle": "out", "target": "join", "targetHandle": "in", "condition": "success"},
    {"id": "e15", "source": "n6", "sourceHandle": "out", "target": "join", "targetHandle": "in", "condition": "success"},
    {"id": "e16", "source": "n7", "sourceHandle": "out", "target": "join", "targetHandle": "in", "condition": "success"},
    {"id": "e17", "source": "n8", "sourceHandle": "out", "target": "join", "targetHandle": "in", "condition": "success"},
    {"id": "e18", "source": "n9", "sourceHandle": "out", "target": "join", "targetHandle": "in", "condition": "success"}
  ],
  "config": {"maxParallelNodes": 4}
}
EOF

# Run with default maxParallelNodes=4
harness run --graph test-parallel.json --verbose 2>&1 | grep -E "node:started|node:completed" | head -20
```

**Expected**: Only 4 `node:started` messages before first `node:completed` (semaphore limit)

**Validation Criteria**:
- [ ] Max 4 concurrent nodes at any time
- [ ] Join node executes exactly once after all 9 complete
- [ ] Total execution time ≈ sequential_time / 4 (within overhead)
- [ ] Test with `maxParallelNodes=1` → fully sequential

---

## Validation Scenario 5: CODER-FIRST Enforcement

**Tests**: FR-005, FR-014, SC-005

```bash
# Create graph with planner outputting multiple work units without call_coder
cat > test-coder-first.json << 'EOF'
{
  "id": "test-coder-first",
  "version": "1.0.0",
  "name": "CODER-FIRST Test",
  "nodes": [
    {"id": "planner", "type": "planner", "position": {"x": 0, "y": 0}, "config": {"requireCallCoder": true, "maxWorkUnits": 3}, "inputs": [], "outputs": [{"id": "units", "type": "array", "name": "units"}]},
    {"id": "coder1", "type": "coder", "position": {"x": 200, "y": -100}, "config": {}, "inputs": [{"id": "unit", "type": "object", "name": "unit"}], "outputs": [{"id": "code", "type": "code", "name": "code"}]},
    {"id": "coder2", "type": "coder", "position": {"x": 200, "y": 100}, "config": {}, "inputs": [{"id": "unit", "type": "object", "name": "unit"}], "outputs": [{"id": "code", "type": "code", "name": "code"}]}
  ],
  "edges": [
    {"id": "e1", "source": "planner", "sourceHandle": "units", "target": "coder1", "targetHandle": "unit", "condition": "success"},
    {"id": "e2", "source": "planner", "sourceHandle": "units", "target": "coder2", "targetHandle": "unit", "condition": "success"}
  ]
}
EOF

harness run --graph test-coder-first.json
```

**Expected Output**:
```
⚠️  CODER-FIRST VIOLATION: Planner produced 2 work units without call_coder
🔧 Injecting forced call_coder node: forced_call_coder_1
📝 Forced call_coder executing...
✅ Forced call_coder completed
⚠️  CODER-FIRST violation logged (1 total)
```

**Validation Criteria**:
- [ ] Violation detected during planner decomposition (real-time, FR-014)
- [ ] Forced `call_coder` node injected
- [ ] Execution continues (soft guard, not hard halt)
- [ ] Violation prominently logged
- [ ] Max 1 forced injection per transition

---

## Validation Scenario 6: Loop Breaker Forced Injection

**Tests**: FR-006, SC-006

```bash
# Create graph with loop exceeding soft limit
cat > test-loop-breaker.json << 'EOF'
{
  "id": "test-loop-breaker",
  "version": "1.0.0",
  "name": "Loop Breaker Test",
  "nodes": [
    {"id": "reasoner", "type": "reasoner", "position": {"x": 0, "y": 0}, "config": {}, "inputs": [{"id": "context", "type": "context", "name": "context"}], "outputs": [{"id": "action", "type": "object", "name": "action"}]},
    {"id": "coder", "type": "coder", "position": {"x": 200, "y": 0}, "config": {}, "inputs": [{"id": "action", "type": "object", "name": "action"}], "outputs": [{"id": "code", "type": "code", "name": "code"}]},
    {"id": "verification", "type": "verification", "position": {"x": 400, "y": 0}, "config": {}, "inputs": [{"id": "code", "type": "code", "name": "code"}], "outputs": [{"id": "result", "type": "boolean", "name": "result"}]}
  ],
  "edges": [
    {"id": "e1", "source": "reasoner", "sourceHandle": "action", "target": "coder", "targetHandle": "action", "condition": "success"},
    {"id": "e2", "source": "coder", "sourceHandle": "code", "target": "verification", "targetHandle": "code", "condition": "success"},
    {"id": "e3", "source": "verification", "sourceHandle": "result", "target": "reasoner", "targetHandle": "context", "condition": "success", "loopBreaker": {"maxIterations": 5, "progressThreshold": 0.1, "forcedNodeType": "verification"}}
  ]
}
EOF

harness run --graph test-loop-breaker.json
```

**Expected Output**:
```
🔄 Loop iteration 1: reasoner → coder → verification
🔄 Loop iteration 2: reasoner → coder → verification
🔄 Loop iteration 3: reasoner → coder → verification
🔄 Loop iteration 4: reasoner → coder → verification
⚠️  Loop breaker soft limit reached (4/5), no progress detected
🔧 Injecting forced verification node
📝 Forced verification executing...
✅ Forced verification completed
🔄 Loop iteration 5: reasoner → coder → verification
⛔ Loop breaker hard limit reached (5/5)
❌ Execution halted: Loop breaker hard limit exceeded
```

**Validation Criteria**:
- [ ] Soft limit triggers forced verification injection
- [ ] Forced node executes and loop continues
- [ ] Hard limit halts execution with clear error
- [ ] Progress threshold evaluated correctly

---

## Validation Scenario 7: Handle Compatibility Validation

**Tests**: FR-007, SC-007

```bash
# Create graph with type mismatch: string output → number input
cat > test-handle-mismatch.json << 'EOF'
{
  "id": "test-handle-mismatch",
  "version": "1.0.0",
  "name": "Handle Mismatch Test",
  "nodes": [
    {"id": "source", "type": "prompt-engineer", "position": {"x": 0, "y": 0}, "config": {}, "inputs": [], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "target", "type": "build-run", "position": {"x": 200, "y": 0}, "config": {}, "inputs": [{"id": "in", "type": "number", "name": "in"}], "outputs": []}
  ],
  "edges": [
    {"id": "e1", "source": "source", "sourceHandle": "out", "target": "target", "targetHandle": "in", "condition": "success"}
  ]
}
EOF

harness run --graph test-handle-mismatch.json
```

**Expected Output**:
```
❌ Graph validation failed:
  Edge e1: Handle type mismatch
  Source: prompt-engineer.out (type: string)
  Target: build-run.in (type: number)
  Error: string not assignable to number
```

**Validation Criteria**:
- [ ] Validation fails at load/run time (not during execution)
- [ ] Specific edge and types identified
- [ ] Clear actionable error message

---

## Validation Scenario 8: Graph Migration Notification

**Tests**: FR-008, SC-008

```bash
# Create v1.0 graph (missing new required field)
cat > test-v1-graph.json << 'EOF'
{
  "id": "test-v1",
  "version": "1.0.0",
  "name": "V1 Graph",
  "nodes": [
    {"id": "n1", "type": "prompt-engineer", "position": {"x": 0, "y": 0}, "config": {}, "inputs": [], "outputs": [{"id": "out", "type": "string", "name": "out"}]}
  ],
  "edges": []
}
EOF

# Run with current version (should auto-migrate)
harness run --graph test-v1-graph.json
```

**Expected CLI Output**:
```
🔄 Migrating graph from v1.0.0 → v1.1.0
✅ Migration complete: added default config fields
🚀 Starting graph: test-v1
...
```

**Expected Frontend**: Toast notification "Graph migrated from v1.0.0 to v1.1.0"

**Validation Criteria**:
- [ ] Auto-migration on load
- [ ] Toast in frontend, log message in CLI
- [ ] Migrated graph executes correctly
- [ ] No data loss

---

## Validation Scenario 9: HITL Approval Flow

**Tests**: FR-009, FR-016, SC-009

```bash
# Create graph with HITL node
cat > test-hitl.json << 'EOF'
{
  "id": "test-hitl",
  "version": "1.0.0",
  "name": "HITL Test",
  "nodes": [
    {"id": "prompt", "type": "prompt-engineer", "position": {"x": 0, "y": 0}, "config": {}, "inputs": [], "outputs": [{"id": "out", "type": "prompt", "name": "out"}]},
    {"id": "approval", "type": "human-in-the-loop", "position": {"x": 200, "y": 0}, "config": {"prompt": "Approve this prompt?", "approvalTimeout": 10, "approvalFallback": "fail"}, "inputs": [{"id": "prompt", "type": "prompt", "name": "prompt"}], "outputs": [{"id": "approved", "type": "prompt", "name": "approved"}]},
    {"id": "coder", "type": "coder", "position": {"x": 400, "y": 0}, "config": {}, "inputs": [{"id": "prompt", "type": "prompt", "name": "prompt"}], "outputs": [{"id": "code", "type": "code", "name": "code"}]}
  ],
  "edges": [
    {"id": "e1", "source": "prompt", "sourceHandle": "out", "target": "approval", "targetHandle": "prompt", "condition": "success"},
    {"id": "e2", "source": "approval", "sourceHandle": "approved", "target": "coder", "targetHandle": "prompt", "condition": "success"}
  ]
}
EOF

# Run in CLI (will prompt for approval)
harness run --graph test-hitl.json
```

**Expected CLI Interaction**:
```
🚀 Starting graph: test-hitl
[node:started] prompt-engineer
[node:completed] prompt-engineer
⏸️  Node 'approval' waiting for approval:
    Prompt: "Approve this prompt?"
    Timeout: 10s (fallback: fail)
    Approve? [y/N]: y
[node:started] human-in-the-loop (approved)
[node:completed] human-in-the-loop
[node:started] coder
[node:completed] coder
✅ Graph completed
```

**Validation Criteria**:
- [ ] Execution pauses at HITL node
- [ ] CLI shows prompt with timeout/fallback
- [ ] Approval continues execution
- [ ] Rejection fails with fallback behavior
- [ ] Timeout (10s) triggers `fail` fallback
- [ ] Frontend shows approval dialog (test in browser)

---

## Validation Scenario 10: Subgraph Execution

**Tests**: FR-011, SC-010

```bash
# Create parent graph with subgraph
cat > test-subgraph-parent.json << 'EOF'
{
  "id": "test-subgraph-parent",
  "version": "1.0.0",
  "name": "Subgraph Parent",
  "nodes": [
    {"id": "start", "type": "prompt-engineer", "position": {"x": 0, "y": 0}, "config": {}, "inputs": [], "outputs": [{"id": "out", "type": "string", "name": "out"}]},
    {"id": "subgraph", "type": "subagent-spawner", "position": {"x": 200, "y": 0}, "config": {"subgraph": "test-subgraph-child.json", "inputMapping": {"topic": "out"}, "outputMapping": {"result": "result"}}, "inputs": [{"id": "topic", "type": "string", "name": "topic"}], "outputs": [{"id": "result", "type": "string", "name": "result"}]},
    {"id": "end", "type": "verification", "position": {"x": 400, "y": 0}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": []}
  ],
  "edges": [
    {"id": "e1", "source": "start", "sourceHandle": "out", "target": "subgraph", "targetHandle": "topic", "condition": "success"},
    {"id": "e2", "source": "subgraph", "sourceHandle": "result", "target": "end", "targetHandle": "in", "condition": "success"}
  ]
}
EOF

# Create child subgraph
cat > test-subgraph-child.json << 'EOF'
{
  "id": "test-subgraph-child",
  "version": "1.0.0",
  "name": "Subgraph Child",
  "nodes": [
    {"id": "input", "type": "user-interaction", "position": {"x": 0, "y": 0}, "config": {}, "inputs": [{"id": "topic", "type": "string", "name": "topic"}], "outputs": [{"id": "processed", "type": "string", "name": "processed"}]},
    {"id": "process", "type": "reasoner", "position": {"x": 200, "y": 0}, "config": {}, "inputs": [{"id": "in", "type": "string", "name": "in"}], "outputs": [{"id": "out", "type": "string", "name": "out"}]}
  ],
  "edges": [
    {"id": "e1", "source": "input", "sourceHandle": "processed", "target": "process", "targetHandle": "in", "condition": "success"}
  ],
  "config": {"entryNode": "input", "exitNode": "process"}
}
EOF

harness run --graph test-subgraph-parent.json
```

**Validation Criteria**:
- [ ] Subgraph gets isolated checkpoint context
- [ ] Input mapping: parent `out` → child `topic`
- [ ] Output mapping: child `out` → parent `result`
- [ ] Parent continues on subgraph success
- [ ] Subgraph failure propagates per conditional edges

---

## Validation Scenario 11: Extended Flow (15 Unique Nodes)

**Tests**: FR-012, SC-011

```bash
harness run --graph extended-flow.json
```

**Validation Criteria**:
- [ ] All 15 node types execute exactly once
- [ ] No duplicate node types in graph
- [ ] Completes successfully
- [ ] CI runs this test on every commit

**Node Types Checklist**:
- [ ] prompt-engineer
- [ ] planner
- [ ] reasoner
- [ ] coder
- [ ] verification
- [ ] file-getter
- [ ] user-interaction
- [ ] manipulate
- [ ] build-run
- [ ] task-planner
- [ ] subagent-spawner
- [ ] skill-loader
- [ ] memory-manager
- [ ] context-manager
- [ ] human-in-the-loop

---

## Validation Scenario 12: Daemon Graceful Shutdown

**Tests**: FR-020, SC-012

```bash
# Start daemon
harness daemon start --foreground &
DAEMON_PID=$!

# Start a long-running graph
harness run --graph extended-flow.json &
RUN_PID=$!

sleep 2

# Send SIGTERM to daemon
kill -TERM $DAEMON_PID

# Verify cleanup
wait $DAEMON_PID
```

**Expected**:
```
🛑 Daemon received SIGTERM
🔄 Cancelling 1 active execution...
✅ Execution cancelled gracefully
💾 Final checkpoints saved
👋 Daemon stopped
```

**Validation Criteria**:
- [ ] Daemon stops within 5 seconds
- [ ] No orphaned processes
- [ ] Active execution checkpoints saved
- [ ] Clean exit code

---

## Validation Scenario 13: All 11 CLI Command Groups

**Tests**: FR-002, SC-013

```bash
# Test each command group has help and basic functionality
harness run --help
harness graph --help
harness project --help
harness config --help
harness skill --help
harness checkpoint --help
harness daemon --help
harness doctor --help
harness repl --help
harness agent --help
harness version --help

# Basic functionality smoke tests
harness graph list
harness project list
harness config list
harness skill list
harness checkpoint list
harness daemon status
harness doctor
harness version
```

**Validation Criteria**:
- [ ] All 11 groups show help without error
- [ ] Basic subcommands work (list, status, etc.)
- [ ] Exit code 0 for help/info commands

---

## Validation Scenario 14: Skill Discovery (7 Paths)

**Tests**: FR-019, SC-014

```bash
# Check all 7 paths discovered
harness skill list --format json | jq '.skills | group_by(.scope) | map({scope: .[0].scope, count: length})'
```

**Expected Output**:
```json
[
  {"scope": "builtin", "count": 5},
  {"scope": "global", "count": 2},
  {"scope": "project", "count": 3},
  {"scope": "claude-global", "count": 1},
  {"scope": "claude-project", "count": 2},
  {"scope": "opencode-global", "count": 1},
  {"scope": "opencode-project", "count": 1}
]
```

**Validation Criteria**:
- [ ] Exactly 7 scopes reported
- [ ] Frontend, backend, and spec agree on 7 paths
- [ ] Skills load from all paths

---

## CI Validation Checklist

Add to `.github/workflows/ci.yml`:

```yaml
- name: Phase 1 Acceptance Tests
  run: |
    # Core flow
    harness run --graph core-flow.json
    
    # Extended flow (15 unique nodes)
    harness run --graph extended-flow.json
    
    # Parallel limit
    harness run --graph test-parallel.json
    
    # CODER-FIRST
    harness run --graph test-coder-first.json
    
    # Loop breaker
    harness run --graph test-loop-breaker.json
    
    # Handle validation
    harness run --graph test-handle-mismatch.json 2>&1 | grep -q "Handle type mismatch"
    
    # Migration
    harness run --graph test-v1-graph.json
    
    # Subgraph
    harness run --graph test-subgraph-parent.json
    
    # CLI commands
    harness graph list && harness project list && harness config list
    harness skill list && harness checkpoint list
    harness doctor --json
    harness version
    
    # Skills
    harness skill list --format json | jq -e '.skills | group_by(.scope) | length == 7'
```

---

## Troubleshooting

| Issue | Resolution |
|-------|------------|
| `harness: command not found` | Run `pnpm build && pnpm link --global` |
| Daemon connection failed | Check Python 3.11+, `harness doctor` |
| Checkpoint resume fails | Verify `~/.harness/ad-hoc/checkpoints.db` exists |
| Graph validation errors | Run `harness graph validate <file>` |
| Skill discovery empty | Check 7 paths exist, run `harness skill sync` |
| Frontend can't connect | Verify daemon bridge running (dev mode) |

---

## Next Steps After Validation

1. All 14 scenarios pass → Phase 1 complete ✅
2. Any failures → Create tasks via `/speckit.tasks` for remediation
3. Ready for Phase 2: LLM Provider Abstraction & Real Node Executors