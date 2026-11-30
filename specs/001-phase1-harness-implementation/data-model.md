# Data Model: Phase 1 Harness Implementation

**Generated**: 2025-11-23 | **Spec**: [spec.md](spec.md) | **Research**: [research.md](research.md)

---

## Entities

### Graph

**Description**: Executable visual architecture definition — the primary artifact users create and execute.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| id | ID | Yes | Unique identifier (e.g., `graph-abc123`) |
| name | string | Yes | Human-readable name |
| description | string | No | Optional description |
| version | integer | Yes | Schema version (starts at 1, increments on migration) |
| nodes | GraphNode[] | Yes | Array of nodes in the graph |
| edges | GraphEdge[] | Yes | Array of edges connecting nodes |
| viewport | Viewport | No | Editor camera position (x, y, zoom) |
| metadata | GraphMetadata | No | Author, tags, entryPoints, globalConfig, versionHistory |
| createdAt | timestamp | Yes | Unix ms when created |
| updatedAt | timestamp | Yes | Unix ms when last modified |

**Relationships**:
- Has many `GraphNode` (1:N)
- Has many `GraphEdge` (1:N)
- Belongs to `Project` (N:1) — via project's `.harness/graph.json`

**Validation Rules**:
- `version >= 1`
- All `metadata.entryPoints` must reference existing node IDs
- No cycles in `dependsOn` across nodes (validated separately)
- At least one entry point required
- All edge source/target must reference existing nodes

**State**: Persisted as JSON in `graphs/{id}.json` (built-in) or `{project}/.harness/graph.json` (project)

---

### GraphNode

**Description**: A typed processing unit in the graph with configuration, ports, and runtime state.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| id | ID | Yes | Unique within graph (e.g., `reasoner-1`) |
| type | NodeType | Yes | One of 15 MVP types (enum) |
| position | NodePosition | Yes | Canvas coordinates {x, y} |
| config | NodeConfig | Yes | Type-specific configuration object |
| inputValues | Record<string, unknown> | No | Runtime inputs (populated during execution) |
| outputValues | Record<string, unknown> | No | Runtime outputs (populated during execution) |
| status | NodeStatus | No | Execution status (idle/queued/running/completed/failed/waiting_approval/retrying/skipped) |
| error | string | No | Error message if failed |
| startedAt | timestamp | No | Execution start time |
| completedAt | timestamp | No | Execution completion time |
| subgraphId | ID | No | References subgraph definition if this node is a subgraph |
| dependsOn | ID[] | No | Implicit dependencies for fan-out (node IDs that must complete first) |
| label | string | No | Custom label override |
| disabled | boolean | No | If true, node skipped during execution |

**NodeType Enum** (15 values):
`prompt-engineer`, `planner`, `reasoner`, `coder`, `verification`, `file-getter`, `user-interaction`, `manipulate`, `build-run`, `task-planner`, `subagent-spawner`, `skill-loader`, `memory-manager`, `context-manager`, `human-in-the-loop`

**NodeStatus Enum**:
`idle` → `queued` → `running` → `completed` | `failed` | `waiting_approval` | `retrying` | `skipped`

**Validation Rules**:
- `type` must exist in `NODE_REGISTRY`
- `config` must match the node type's config schema
- `dependsOn` must reference existing node IDs in same graph
- `dependsOn` graph must be acyclic (validated at graph level)
- If `subgraphId` present, must reference valid subgraph definition

---

### GraphEdge

**Description**: Connection between two nodes with conditional execution semantics.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| id | ID | Yes | Unique within graph |
| source | ID | Yes | Source node ID |
| target | ID | Yes | Target node ID |
| sourceHandle | string | No | Output port ID on source node |
| targetHandle | string | No | Input port ID on target node |
| condition | EdgeCondition | No | Traversal condition (default: `always`) |
| label | string | No | Display label |
| type | EdgeType | No | Visual style: `default`, `smoothstep`, `step`, `straight`, `conditional` |
| animated | boolean | No | Show flowing animation when active |
| hidden | boolean | No | Hide from view |
| dataType | string | No | Description of data payload type |

**EdgeCondition Enum**:
- `success` — traverse when source status = `completed`
- `failure` — traverse when source status = `failed`
- `retry` — traverse when source transitions to `retrying`
- `always` — traverse regardless of source status (default)

**Validation Rules**:
- `source` and `target` must exist in graph nodes
- If `sourceHandle` specified, must match source node output port
- If `targetHandle` specified, must match target node input port
- Handle data types must be compatible (output → input)

---

### Project

**Description**: Workspace directory with harness-specific structure for graphs, config, memory, and checkpoints.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| name | string | Yes | Project name (directory name) |
| path | string | Yes | Absolute path to project root |
| graphId | ID | No | Default graph ID for this project |
| config | HarnessConfig | No | Project-level config overrides |
| lastOpened | timestamp | Yes | Last access time |
| hasGraph | boolean | Yes | Whether `.harness/graph.json` exists |
| hasConfig | boolean | Yes | Whether `.harness/config.yaml` exists |

**Directory Structure** (`{project}/.harness/`):
```
.harness/
├── config.yaml          # Project config overrides
├── graph.json           # Project graph definition
├── skills/              # Project-specific skills
├── plugins/             # Project-specific plugins
├── AGENTS.md            # Persistent memory across sessions
├── plan.md              # Current execution plan
├── work_log.md          # Structured work summaries
├── symbol_index.json    # Symbol index cache
├── compressed_log.jsonl # Compressed conversation history
└── checkpoints.db       # SQLite checkpoint database (per clarification Q1)
```

**Validation Rules**:
- `path` must exist and be a directory
- `.harness/` created on project init
- `graphId` if present must reference valid graph

---

### ExecutionRun

**Description**: Single graph execution instance with full state for resume/checkpoint.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| runId | ID | Yes | Unique execution identifier |
| graphId | ID | Yes | Graph being executed |
| projectRoot | string | Yes | Project root path |
| variables | Record<string, unknown> | Yes | Runtime variables (initial + accumulated) |
| fileOps | FileOperation[] | Yes | Files read/written during execution |
| symbolIndex | SymbolIndex | No | Code symbol index for anti-read rules |
| repoMap | RepoMap | No | Repository map for context |
| memory | string | No | AGENTS.md content |
| skills | LoadedSkill[] | No | Skills loaded during execution |
| subagents | SubagentRun[] | No | Active/completed subagent runs |
| status | RunStatus | Yes | `running`, `completed`, `failed`, `paused` |
| startedAt | timestamp | Yes | Execution start |
| completedAt | timestamp | No | Execution end |
| currentNodeId | ID | No | Currently executing node (for pause/resume) |

**RunStatus Enum**: `running`, `completed`, `failed`, `paused`

**FileOperation**:
```typescript
{ path, operation: 'read'|'write'|'edit'|'delete', timestamp, nodeId, success, error? }
```

---

### Checkpoint

**Description**: Serialized LangGraph state at a node boundary enabling exact resume.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| id | ID | Yes | Unique checkpoint ID |
| graphId | ID | Yes | Graph ID |
| runId | ID | Yes | Execution run ID |
| nodeId | ID | Yes | Node where checkpoint created |
| createdAt | timestamp | Yes | Creation time |
| state | unknown | Yes | Serialized LangGraph state (JSON) |
| sizeBytes | integer | Yes | State size in bytes |
| metadata | Record<string, unknown> | No | Additional info (graph version, etc.) |

**Storage**: SQLite table `checkpoints` in `{project}/.harness/checkpoints.db`
- Indexed by `runId`, `graphId`, `createdAt`
- `state` column stores full LangGraph checkpoint blob

**Resume Logic**: 
1. Load checkpoint by ID
2. Deserialize LangGraph state
3. Restore graph executor to that node
4. Continue execution from next node per edges

---

### Skill

**Description**: Domain knowledge module discoverable from 7 standard paths.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| name | string | Yes | Skill identifier (directory or file name) |
| path | string | Yes | Absolute path to skill file/directory |
| source | SkillSource | Yes | Origin: `global`, `project`, `claude`, `opencode`, `harness` |
| frontmatter | SkillFrontmatter | Yes | Parsed YAML frontmatter |
| content | string | No | Full markdown content (loaded on demand) |
| loadedAt | timestamp | Yes | When loaded into memory |
| hasContent | boolean | Yes | Whether full content is cached |
| mtime | timestamp | Yes | File modification time (for cache invalidation) |

**SkillSource Enum**: `global`, `project`, `claude`, `opencode`, `harness`

**SkillFrontmatter**:
```typescript
{
  name: string;
  description: string;
  version?: string;
  author?: string;
  tags?: string[];
  autoInvoke?: boolean;
  triggers?: string[]; // Keywords for auto-invoke at graph-build
}
```

**Discovery Paths** (priority order, later overrides):
1. `~/.claude/skills/`
2. `~/.config/opencode/skills/`
3. `~/.config/harness/skills/`
4. `{project}/.claude/skills/`
5. `{project}/.opencode/skills/`
6. `{project}/.harness/skills/`
7. `{project}/.config/harness/skills/`

**Cache**: TTL 3600s (configurable), invalidated on mtime change

---

### AgentConfig

**Description**: Named LLM configuration referenced by agent nodes.

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| id | string | Yes | Unique identifier (e.g., `coder`, `task`, `title`) |
| name | string | Yes | Display name |
| description | string | No | Purpose description |
| model | string | Yes | Model ID from provider registry (e.g., `coder` role) |
| systemPrompt | string | No | Custom system prompt |
| temperature | number | No | Sampling temperature (default: 0.1) |
| maxTokens | integer | No | Max output tokens (default: 8192) |
| toolAllowlist | string[] | No | Allowed tools (default: `[]` = all) |
| toolBlocklist | string[] | No | Blocked tools (default: `[]`) |
| permissionRules | PermissionRule[] | No | Filesystem/network permissions |
| sandboxConfig | SandboxConfig | No | Execution sandbox settings |

**PermissionRule**:
```typescript
{ action: 'read'|'write'|'execute'|'delete'|'network', path: string, effect: 'allow'|'deny', priority: number }
```

**SandboxConfig**:
```typescript
{ enabled: boolean, type: 'none'|'docker'|'firejail'|'bubblewrap', image?, cpuLimit?, memoryLimit?, networkEnabled?, allowedPaths? }
```

---

### Configuration (HarnessConfig)

**Description**: Hierarchical settings loaded with 4-level precedence.

| Section | Type | Description |
|---------|------|-------------|
| providers | ProviderConfig[] | LLM provider registry |
| roles | RoleConfig | Model assignments per role |
| budgets | BudgetConfig | Token/step/USD/wallclock limits |
| projects | ProjectConfig | Project directory settings |
| agents | AgentConfig[] | Named agent configurations |
| skills | SkillConfig | Discovery paths, cache, disclosure |
| mcp | McpConfig | MCP server definitions |
| plugins | PluginConfig | Plugin paths, auto-load |
| sandbox | SandboxConfig | Default sandbox settings |
| cli | CliConfig | CLI theme, verbosity, logging |

**Precedence** (highest wins):
1. Defaults (hardcoded)
2. Global: `~/.config/harness/config.yaml`
3. Project: `{project}/.harness/config.yaml`
4. Environment: `HARNESS_*` (nested with `__`)

**Path Resolution**: `~`, `{project}`, `{config_dir}`, `${VAR}`

---

## Relationships Summary

```
Project (1) ──┬── Graph (1) ──┬── GraphNode (N)
              │               ├── GraphEdge (N)
              │               └── GraphMetadata (1)
              ├── Config (1)  ← overrides global
              ├── Skill (N)   ← discovered from 7 paths
              ├── Checkpoint (N) ← per execution run
              └── AGENTS.md (1) ← memory file

ExecutionRun (1) ──┬── Checkpoint (N)
                   ├── FileOperation (N)
                   ├── SubagentRun (N)
                   └── variables, symbols, repoMap, memory, skills

AgentConfig (N) ← referenced by agent nodes (prompt-engineer, planner, reasoner, coder, verification)
```

---

## State Machines

### NodeStatus Transitions

```
idle 
  → queued (dependencies met)
  → running (executor starts)
  → completed (success)
  → failed (error) → retrying (if retries left) → queued
  → waiting_approval (HITL node) → completed/failed (on approve/deny)
  → skipped (conditional edge not taken)
```

### ExecutionRun Transitions

```
created 
  → running (graph:execute)
  → paused (graph:pause or HITL) → running (graph:resume or approve)
  → completed (all nodes done)
  → failed (node failed + no failure edge)
```

---

## Serialization Formats

| Entity | Format | Location |
|--------|--------|----------|
| Graph | JSON (React Flow compatible) | `graphs/{id}.json`, `{project}/.harness/graph.json` |
| Project Config | YAML | `~/.config/harness/config.yaml`, `{project}/.harness/config.yaml` |
| Checkpoint | SQLite blob (LangGraph) | `{project}/.harness/checkpoints.db` |
| Skill | Markdown + YAML frontmatter | 7 discovery paths |
| Agent Config | YAML (in config) | Global/Project config |
| Execution Log | NDJSON (stream) + JSON (final) | Protocol stream, run metadata |

---

## Validation Rules (Cross-Entity)

1. **Graph → Node**: All node types in registry; configs valid per type
2. **Graph → Edge**: Source/target exist; handles compatible; conditions valid
3. **Graph → dependsOn**: Acyclic; all referenced nodes exist
4. **Project → Graph**: graphId references valid graph
5. **ExecutionRun → Checkpoint**: nodeId exists in graph; state deserializable
6. **Skill → Frontmatter**: Required fields present; autoInvoke triggers valid
7. **AgentConfig → Model**: Model ID exists in providers
8. **Config → Roles**: All role models exist in providers