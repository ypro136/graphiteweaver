# Graph Schema Specification

This document defines the complete JSON schema for graph definitions, compatible with React Flow (@xyflow/react) and the LangGraph backend.

---

## Overview

The graph schema extends React Flow's native node/edge format with:
- Typed node definitions (15 MVP node types)
- Conditional edges (success/failure/retry/always)
- Implicit dependency-based fan-out (`dependsOn` on nodes)
- Subgraph support
- Checkpointing metadata
- Execution state tracking

---

## Complete Graph Definition

```typescript
interface GraphDefinition {
  /** Unique graph identifier */
  id: ID;
  /** Human-readable name */
  name: string;
  /** Description */
  description?: string;
  /** Version for migration/versioning */
  version: number;
  /** Nodes in the graph */
  nodes: GraphNode[];
  /** Edges connecting nodes */
  edges: GraphEdge[];
  /** Editor viewport state */
  viewport?: Viewport;
  /** Metadata */
  metadata?: GraphMetadata;
  /** Creation timestamp (Unix ms) */
  createdAt: number;
  /** Last update timestamp (Unix ms) */
  updatedAt: number;
}
```

---

## Node Definition

```typescript
interface GraphNode {
  /** Unique node ID within graph */
  id: ID;
  /** Node type (must be registered in NODE_REGISTRY) */
  type: NodeType;
  /** Position in editor canvas */
  position: NodePosition;
  /** Node-specific configuration */
  config: NodeConfig;
  /** Runtime input values (populated during execution) */
  inputValues?: Record<string, unknown>;
  /** Runtime output values (populated during execution) */
  outputValues?: Record<string, unknown>;
  /** Current execution status */
  status?: NodeStatus;
  /** Error message if failed */
  error?: string;
  /** Execution start timestamp */
  startedAt?: number;
  /** Execution completion timestamp */
  completedAt?: number;
  /** Subgraph ID if this node represents a subgraph */
  subgraphId?: ID;
  /** Implicit dependencies for fan-out (node IDs that must complete first) */
  dependsOn?: ID[];
  /** Custom label override */
  label?: string;
  /** Whether node is disabled */
  disabled?: boolean;
  /** Z-index for rendering */
  zIndex?: number;
  /** Extent restrictions (React Flow) */
  extent?: 'parent' | [number, number, number, number];
  /** Whether node is selectable */
  selectable?: boolean;
  /** Whether node is draggable */
  draggable?: boolean;
  /** Whether node is connectable */
  connectable?: boolean;
  /** Custom style */
  style?: React.CSSProperties;
  /** Class name for styling */
  className?: string;
  /** Data for custom node components */
  data?: Record<string, unknown>;
}
```

### NodePosition

```typescript
interface NodePosition {
  x: number;
  y: number;
}
```

### NodeStatus

```typescript
type NodeStatus =
  | 'idle'              // Not yet executed
  | 'queued'            // Waiting for dependencies
  | 'running'           // Currently executing
  | 'completed'         // Finished successfully
  | 'failed'            // Execution failed
  | 'waiting_approval'  // Paused at Human-in-the-Loop
  | 'retrying'          // Retrying after failure
  | 'skipped';          // Skipped due to conditional edge
```

---

## Edge Definition

```typescript
interface GraphEdge {
  /** Unique edge ID within graph */
  id: ID;
  /** Source node ID */
  source: ID;
  /** Target node ID */
  target: ID;
  /** Source handle (output port ID) */
  sourceHandle?: string;
  /** Target handle (input port ID) */
  targetHandle?: string;
  /** Condition for traversing this edge */
  condition?: EdgeCondition;
  /** Label for display */
  label?: string;
  /** Edge type (React Flow) */
  type?: 'default' | 'smoothstep' | 'step' | 'straight' | 'conditional';
  /** Animated (for running state visualization) */
  animated?: boolean;
  /** Hidden from view */
  hidden?: boolean;
  /** Data payload type description */
  dataType?: string;
  /** Edge style */
  style?: React.CSSProperties;
  /** Marker end (arrowhead) */
  markerEnd?: MarkerType;
  /** Z-index */
  zIndex?: number;
  /** Whether edge is selectable */
  selectable?: boolean;
  /** Whether edge is deletable */
  deletable?: boolean;
}
```

### EdgeCondition

```typescript
type EdgeCondition = 
  | 'success'   // Traverse when source completes successfully
  | 'failure'   // Traverse when source fails
  | 'retry'     // Traverse when source retries (after failure)
  | 'always';   // Always traverse (default)
```

### Conditional Edge Semantics

- **success**: Target executes only if source status === 'completed'
- **failure**: Target executes only if source status === 'failed'
- **retry**: Target executes when source transitions to 'retrying'
- **always**: Target executes regardless of source status (default)

### Edge Routing Logic

```
Source Node Completes
       │
       ▼
   ┌───────┐
   │success│──yes──▶ Target (condition: 'success')
   └───────┘
       │ no
       ▼
   ┌────────┐
   │failure │──yes──▶ Target (condition: 'failure')
   └────────┘
       │ no
       ▼
   ┌───────┐
   │ retry │──yes──▶ Target (condition: 'retry')
   └───────┘
       │ no
       ▼
  ┌────────┐
  │ always │──yes──▶ Target (condition: 'always' or undefined)
  └────────┘
```

---

## Implicit Dependency Fan-Out (`dependsOn`)

Nodes can declare implicit dependencies for automatic parallel fan-out:

```typescript
interface GraphNode {
  // ... other fields
  /** Node IDs that must complete before this node can execute */
  dependsOn?: ID[];
}
```

### Fan-Out Execution Model

1. **Dependency Resolution**: Before executing a node, check all `dependsOn` nodes
2. **Ready Queue**: Nodes with all dependencies satisfied enter ready queue
3. **Parallel Execution**: Ready nodes execute in parallel (up to `maxParallelNodes`)
4. **Synchronization**: Nodes waiting on multiple predecessors wait for ALL
5. **Cycle Detection**: Graph validation rejects cycles in `dependsOn`

### Example: Planner → Parallel Reasoners

```json
{
  "nodes": [
    { "id": "planner-1", "type": "planner", "dependsOn": [] },
    { "id": "reasoner-1", "type": "reasoner", "dependsOn": ["planner-1"] },
    { "id": "reasoner-2", "type": "reasoner", "dependsOn": ["planner-1"] },
    { "id": "reasoner-3", "type": "reasoner", "dependsOn": ["planner-1"] },
    { "id": "verification-1", "type": "verification", "dependsOn": ["reasoner-1", "reasoner-2", "reasoner-3"] }
  ],
  "edges": [
    { "id": "e1", "source": "planner-1", "target": "reasoner-1", "condition": "success" },
    { "id": "e2", "source": "planner-1", "target": "reasoner-2", "condition": "success" },
    { "id": "e3", "source": "planner-1", "target": "reasoner-3", "condition": "success" },
    { "id": "e4", "source": "reasoner-1", "target": "verification-1", "condition": "success" },
    { "id": "e5", "source": "reasoner-2", "target": "verification-1", "condition": "success" },
    { "id": "e6", "source": "reasoner-3", "target": "verification-1", "condition": "success" }
  ]
}
```

In this example:
- Planner runs first
- 3 Reasoners run in parallel after planner succeeds
- Verification waits for ALL 3 reasoners to complete

---

## Subgraph Support

```typescript
interface GraphNode {
  // ... other fields
  /** If this node is a subgraph, reference to subgraph definition */
  subgraphId?: ID;
}
```

### Subgraph Definition

```typescript
interface SubgraphDefinition {
  id: ID;
  name: string;
  graph: GraphDefinition;  // Nested graph
  /** Input port mappings */
  inputMapping: Record<string, string>;   // subgraphInput -> parentOutput
  /** Output port mappings */
  outputMapping: Record<string, string>;  // parentInput -> subgraphOutput
}
```

### Subgraph Execution

1. Parent node with `subgraphId` triggers subgraph execution
2. Input mapping transfers data from parent to subgraph entry nodes
3. Subgraph executes to completion
4. Output mapping transfers data from subgraph exit nodes to parent
5. Parent continues with subgraph results

---

## Viewport

```typescript
interface Viewport {
  x: number;
  y: number;
  zoom: number;
}
```

---

## Graph Metadata

```typescript
interface GraphMetadata {
  /** Author identifier */
  author?: string;
  /** Tags for categorization */
  tags?: string[];
  /** Entry point node IDs (where execution starts) */
  entryPoints?: ID[];
  /** Global graph configuration */
  globalConfig?: GraphGlobalConfig;
  /** Version history for rollback */
  versionHistory?: GraphVersion[];
}

interface GraphVersion {
  version: number;
  timestamp: number;
  author?: string;
  changes: string;
  graphSnapshot: GraphDefinition;  // Full snapshot at this version
}
```

---

## Graph Global Config

```typescript
interface GraphGlobalConfig {
  /** Default retry policy for all nodes */
  defaultRetry?: RetryPolicy;
  /** Global timeout in seconds (0 = no limit) */
  globalTimeout?: number;
  /** Maximum parallel node executions */
  maxParallelNodes?: number;
  /** Checkpoint interval (every N nodes) */
  checkpointInterval?: number;
  /** Enable debug logging */
  debug?: boolean;
  /** Default model for agent nodes */
  defaultModel?: string;
  /** Environment variable overrides */
  envOverrides?: Record<string, string>;
}
```

---

## React Flow Compatibility

The schema is fully compatible with React Flow's `Node` and `Edge` types:

```typescript
// React Flow Node (extended)
type RFNode = import('@xyflow/react').Node<GraphNode>;

// React Flow Edge (extended)
type RFEdge = import('@xyflow/react').Edge<GraphEdge>;
```

### Custom Node Types Registration

```typescript
// In frontend editor
import { NodeTypes } from '@xyflow/react';
import { PromptEngineerNode } from './nodes/PromptEngineerNode';
import { PlannerNode } from './nodes/PlannerNode';
// ... all 15 nodes

export const nodeTypes: NodeTypes = {
  'prompt-engineer': PromptEngineerNode,
  'planner': PlannerNode,
  'reasoner': ReasonerNode,
  'coder': CoderNode,
  'verification': VerificationNode,
  'file-getter': FileGetterNode,
  'user-interaction': UserInteractionNode,
  'manipulate': ManipulateNode,
  'build-run': BuildRunNode,
  'task-planner': TaskPlannerNode,
  'subagent-spawner': SubagentSpawnerNode,
  'skill-loader': SkillLoaderNode,
  'memory-manager': MemoryManagerNode,
  'context-manager': ContextManagerNode,
  'human-in-the-loop': HumanInTheLoopNode,
};
```

---

## JSON Schema (for validation)

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "Harness Graph Definition",
  "type": "object",
  "required": ["id", "name", "version", "nodes", "edges", "createdAt", "updatedAt"],
  "properties": {
    "id": { "type": "string", "pattern": "^[a-z0-9-]+$" },
    "name": { "type": "string", "minLength": 1 },
    "description": { "type": "string" },
    "version": { "type": "integer", "minimum": 1 },
    "nodes": {
      "type": "array",
      "items": { "$ref": "#/definitions/node" }
    },
    "edges": {
      "type": "array",
      "items": { "$ref": "#/definitions/edge" }
    },
    "viewport": { "$ref": "#/definitions/viewport" },
    "metadata": { "$ref": "#/definitions/metadata" },
    "createdAt": { "type": "integer", "minimum": 0 },
    "updatedAt": { "type": "integer", "minimum": 0 }
  },
  "definitions": {
    "node": {
      "type": "object",
      "required": ["id", "type", "position", "config"],
      "properties": {
        "id": { "type": "string" },
        "type": { "type": "string", "enum": ["prompt-engineer", "planner", "reasoner", "coder", "verification", "file-getter", "user-interaction", "manipulate", "build-run", "task-planner", "subagent-spawner", "skill-loader", "memory-manager", "context-manager", "human-in-the-loop"] },
        "position": { "$ref": "#/definitions/position" },
        "config": { "type": "object" },
        "inputValues": { "type": "object" },
        "outputValues": { "type": "object" },
        "status": { "type": "string", "enum": ["idle", "queued", "running", "completed", "failed", "waiting_approval", "retrying", "skipped"] },
        "error": { "type": "string" },
        "startedAt": { "type": "integer" },
        "completedAt": { "type": "integer" },
        "subgraphId": { "type": "string" },
        "dependsOn": { "type": "array", "items": { "type": "string" } },
        "label": { "type": "string" },
        "disabled": { "type": "boolean" }
      }
    },
    "edge": {
      "type": "object",
      "required": ["id", "source", "target"],
      "properties": {
        "id": { "type": "string" },
        "source": { "type": "string" },
        "target": { "type": "string" },
        "sourceHandle": { "type": "string" },
        "targetHandle": { "type": "string" },
        "condition": { "type": "string", "enum": ["success", "failure", "retry", "always"] },
        "label": { "type": "string" },
        "type": { "type": "string", "enum": ["default", "smoothstep", "step", "straight", "conditional"] },
        "animated": { "type": "boolean" },
        "hidden": { "type": "boolean" },
        "dataType": { "type": "string" }
      }
    },
    "position": {
      "type": "object",
      "required": ["x", "y"],
      "properties": {
        "x": { "type": "number" },
        "y": { "type": "number" }
      }
    },
    "viewport": {
      "type": "object",
      "required": ["x", "y", "zoom"],
      "properties": {
        "x": { "type": "number" },
        "y": { "type": "number" },
        "zoom": { "type": "number", "minimum": 0.1, "maximum": 10 }
      }
    },
    "metadata": {
      "type": "object",
      "properties": {
        "author": { "type": "string" },
        "tags": { "type": "array", "items": { "type": "string" } },
        "entryPoints": { "type": "array", "items": { "type": "string" } },
        "globalConfig": { "type": "object" }
      }
    }
  }
}
```

---

## Built-in Graphs

### Single-Loop Graph (`graphs/single-loop.json`)

Minimal graph for straightforward tasks:

```json
{
  "id": "single-loop",
  "name": "Single Loop",
  "description": "Minimal graph for small edits, bug fixes, single-file tasks",
  "version": 1,
  "nodes": [
    { "id": "session-mgr", "type": "session-manager", "position": { "x": 100, "y": 100 }, "config": {} },
    { "id": "agent-sel", "type": "agent-selector", "position": { "x": 300, "y": 100 }, "config": { "agent": "coder" } },
    { "id": "ctx-mgr", "type": "context-manager", "position": { "x": 500, "y": 100 }, "config": { "action": "build_repo_map" } },
    { "id": "reasoner", "type": "reasoner", "position": { "x": 700, "y": 100 }, "config": {} },
    { "id": "coder", "type": "coder", "position": { "x": 900, "y": 100 }, "config": {} },
    { "id": "file-getter", "type": "file-getter", "position": { "x": 900, "y": 250 }, "config": {} },
    { "id": "manipulate", "type": "manipulate", "position": { "x": 1100, "y": 100 }, "config": {} },
    { "id": "build-run", "type": "build-run", "position": { "x": 1100, "y": 250 }, "config": {} },
    { "id": "git", "type": "git-integration", "position": { "x": 1300, "y": 100 }, "config": {} },
    { "id": "verification", "type": "verification", "position": { "x": 1500, "y": 100 }, "config": {} },
    { "id": "checkpoint", "type": "checkpoint-resume", "position": { "x": 1700, "y": 100 }, "config": {} }
  ],
  "edges": [
    { "id": "e1", "source": "session-mgr", "target": "agent-sel", "condition": "success" },
    { "id": "e2", "source": "agent-sel", "target": "ctx-mgr", "condition": "success" },
    { "id": "e3", "source": "ctx-mgr", "target": "reasoner", "condition": "success" },
    { "id": "e4", "source": "reasoner", "target": "coder", "condition": "success" },
    { "id": "e5", "source": "reasoner", "target": "file-getter", "condition": "success" },
    { "id": "e6", "source": "coder", "target": "manipulate", "condition": "success" },
    { "id": "e7", "source": "manipulate", "target": "build-run", "condition": "success" },
    { "id": "e8", "source": "build-run", "target": "git", "condition": "success" },
    { "id": "e9", "source": "git", "target": "verification", "condition": "success" },
    { "id": "e10", "source": "verification", "target": "checkpoint", "condition": "success" },
    { "id": "e11", "source": "verification", "target": "reasoner", "condition": "failure" },
    { "id": "e12", "source": "verification", "target": "reasoner", "condition": "retry" }
  ],
  "metadata": {
    "entryPoints": ["session-mgr"],
    "globalConfig": { "maxParallelNodes": 1 }
  },
  "createdAt": 0,
  "updatedAt": 0
}
```

### Planner Graph (`graphs/planner.json`)

Two-phase graph for complex multi-step tasks:

```json
{
  "id": "planner",
  "name": "Planner",
  "description": "Two-phase graph: decomposition then per-step execution with audit",
  "version": 1,
  "nodes": [
    { "id": "session-mgr-1", "type": "session-manager", "position": { "x": 100, "y": 100 }, "config": {} },
    { "id": "agent-sel-1", "type": "agent-selector", "position": { "x": 300, "y": 100 }, "config": { "agent": "planner" } },
    { "id": "ctx-mgr-1", "type": "context-manager", "position": { "x": 500, "y": 100 }, "config": {} },
    { "id": "prompt-eng", "type": "prompt-engineer", "position": { "x": 700, "y": 100 }, "config": {} },
    { "id": "task-planner", "type": "task-planner", "position": { "x": 700, "y": 250 }, "config": {} },
    { "id": "planner", "type": "planner", "position": { "x": 900, "y": 100 }, "config": {} },
    { "id": "memory-mgr-1", "type": "memory-manager", "position": { "x": 900, "y": 250 }, "config": { "action": "save" } },
    { "id": "subgraph-executor", "type": "subgraph", "position": { "x": 1100, "y": 100 }, "config": { "subgraphId": "planner-step-subgraph" } },
    { "id": "audit", "type": "audit-phase", "position": { "x": 1300, "y": 100 }, "config": {} },
    { "id": "checkpoint-1", "type": "checkpoint-resume", "position": { "x": 1500, "y": 100 }, "config": {} }
  ],
  "edges": [
    { "id": "e1", "source": "session-mgr-1", "target": "agent-sel-1" },
    { "id": "e2", "source": "agent-sel-1", "target": "ctx-mgr-1" },
    { "id": "e3", "source": "ctx-mgr-1", "target": "prompt-eng" },
    { "id": "e4", "source": "ctx-mgr-1", "target": "task-planner" },
    { "id": "e5", "source": "prompt-eng", "target": "planner" },
    { "id": "e6", "source": "task-planner", "target": "planner" },
    { "id": "e7", "source": "planner", "target": "memory-mgr-1" },
    { "id": "e8", "source": "memory-mgr-1", "target": "subgraph-executor" },
    { "id": "e9", "source": "subgraph-executor", "target": "audit" },
    { "id": "e10", "source": "audit", "target": "checkpoint-1" }
  ],
  "metadata": {
    "entryPoints": ["session-mgr-1"]
  },
  "createdAt": 0,
  "updatedAt": 0
}
```

### Planner Step Subgraph (`graphs/planner-step-subgraph.json`)

Executed per plan step:

```json
{
  "id": "planner-step-subgraph",
  "name": "Planner Step Executor",
  "description": "Subgraph for executing a single plan step",
  "version": 1,
  "nodes": [
    { "id": "ctx-mgr", "type": "context-manager", "position": { "x": 100, "y": 100 }, "config": { "action": "build_repo_map" } },
    { "id": "reasoner", "type": "reasoner", "position": { "x": 300, "y": 100 }, "config": {} },
    { "id": "subagent-spawner", "type": "subagent-spawner", "position": { "x": 300, "y": 250 }, "config": {} },
    { "id": "coder", "type": "coder", "position": { "x": 500, "y": 100 }, "config": {} },
    { "id": "file-getter", "type": "file-getter", "position": { "x": 500, "y": 250 }, "config": {} },
    { "id": "manipulate", "type": "manipulate", "position": { "x": 700, "y": 100 }, "config": {} },
    { "id": "code-executor", "type": "code-executor", "position": { "x": 700, "y": 250 }, "config": {} },
    { "id": "lint-test", "type": "linter-test-runner", "position": { "x": 900, "y": 100 }, "config": {} },
    { "id": "git", "type": "git-integration", "position": { "x": 900, "y": 250 }, "config": {} },
    { "id": "verification", "type": "verification", "position": { "x": 1100, "y": 100 }, "config": {} },
    { "id": "human-loop", "type": "human-in-the-loop", "position": { "x": 1100, "y": 250 }, "config": {} },
    { "id": "memory-mgr", "type": "memory-manager", "position": { "x": 1300, "y": 100 }, "config": { "action": "update" } },
    { "id": "checkpoint", "type": "checkpoint-resume", "position": { "x": 1500, "y": 100 }, "config": {} }
  ],
  "edges": [
    { "id": "e1", "source": "ctx-mgr", "target": "reasoner" },
    { "id": "e2", "source": "reasoner", "target": "subagent-spawner" },
    { "id": "e3", "source": "reasoner", "target": "coder" },
    { "id": "e4", "source": "reasoner", "target": "file-getter" },
    { "id": "e5", "source": "coder", "target": "manipulate" },
    { "id": "e6", "source": "manipulate", "target": "code-executor" },
    { "id": "e7", "source": "code-executor", "target": "lint-test" },
    { "id": "e8", "source": "lint-test", "target": "git" },
    { "id": "e9", "source": "git", "target": "verification" },
    { "id": "e10", "source": "verification", "target": "human-loop", "condition": "failure" },
    { "id": "e11", "source": "verification", "target": "memory-mgr", "condition": "success" },
    { "id": "e12", "source": "human-loop", "target": "memory-mgr", "condition": "success" },
    { "id": "e13", "source": "memory-mgr", "target": "checkpoint" },
    { "id": "e14", "source": "verification", "target": "reasoner", "condition": "failure" },
    { "id": "e15", "source": "human-loop", "target": "reasoner", "condition": "success" }
  ],
  "metadata": {
    "entryPoints": ["ctx-mgr"]
  },
  "createdAt": 0,
  "updatedAt": 0
}
```

---

## Graph Validation Rules

### Structural Validation

1. **No orphan nodes**: Every node must be reachable from an entry point
2. **No cycles in dependsOn**: `dependsOn` graph must be acyclic
3. **Valid node types**: All node types must be registered
4. **Valid edge references**: Source/target must exist in nodes
5. **Handle compatibility**: Source handle output type must match target handle input type
6. **Entry points exist**: All entryPoints must reference valid nodes

### Conditional Edge Validation

1. **At least one success edge**: Every node should have at least one success-path edge (unless it's a terminal node)
2. **Failure handling**: Nodes that can fail should have failure edges or connect to Human-in-the-Loop
3. **Retry limits**: Retry edges should not create infinite loops (max 3 retries enforced at runtime)

### Subgraph Validation

1. **Subgraph exists**: `subgraphId` must reference a valid subgraph definition
2. **Input/output mapping**: All mapped ports must exist in both parent and subgraph
3. **No recursive subgraphs**: Subgraph cannot contain itself (directly or indirectly)

---

## Serialization Format

### File Extension

- `.graph.json` for graph definitions
- `.graph.meta.json` for metadata-only (version history, etc.)

### Example File

```json
{
  "id": "my-custom-graph",
  "name": "My Custom Graph",
  "description": "Custom graph for feature development",
  "version": 3,
  "nodes": [...],
  "edges": [...],
  "viewport": { "x": 0, "y": 0, "zoom": 1 },
  "metadata": {
    "author": "user@example.com",
    "tags": ["feature", "backend"],
    "entryPoints": ["session-mgr"],
    "globalConfig": {
      "maxParallelNodes": 4,
      "checkpointInterval": 5
    },
    "versionHistory": [
      { "version": 1, "timestamp": 1700000000000, "changes": "Initial version" },
      { "version": 2, "timestamp": 1700001000000, "changes": "Added verification loop" },
      { "version": 3, "timestamp": 1700002000000, "changes": "Added subagent spawner" }
    ]
  },
  "createdAt": 1700000000000,
  "updatedAt": 1700002000000
}
```

---

## Migration Strategy

When graph schema version changes:

1. **Backward compatibility**: New backend reads old graph versions
2. **Migration function**: `migrateGraph(oldGraph: any, fromVersion: number): GraphDefinition`
3. **Auto-migrate on load**: Editor/backend automatically migrates
4. **Version history preserved**: Original graph saved in versionHistory

```typescript
function migrateGraph(graph: any): GraphDefinition {
  let current = { ...graph };
  while (current.version < LATEST_VERSION) {
    current = MIGRATIONS[current.version](current);
    current.version++;
  }
  return current;
}
```