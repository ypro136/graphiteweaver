# Node Specifications — 15 MVP Nodes

This document defines all 15 MVP node types for Phase 1. Each node includes:
- TypeScript interface (from `types.ts`)
- Pydantic model (for Python backend)
- Port definitions (inputs/outputs)
- Config schema
- Execution behavior (Phase 1 string-append simulation + Phase 2 real behavior)
- Acceptance criteria

---

## 1. Prompt Engineer (`prompt-engineer`)

**Category**: Agent  
**Purpose**: Asks clarifying Q&A to refine the task before planning

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `task` | Task Prompt | `string` | Yes | Original user task/goal |
| `context` | Context | `object` | No | Previous Q&A, project context |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `clarified_task` | Clarified Task | `string` | Yes | Refined task with Q&A answers |
| `questions` | Questions Asked | `PredefinedQuestion[]` | No | Questions that were asked |
| `answers` | User Answers | `Record<string, string>` | No | Answers received |

### Config Schema (PromptEngineerConfig)

```typescript
interface PromptEngineerConfig extends BaseNodeConfig {
  model?: string;              // Agent model reference (default: 'reasoning')
  temperature?: number;        // Default: 0.3
  maxQuestions?: number;       // Default: 5
  predefinedQuestions?: PredefinedQuestion[];
}
```

### Phase 1 Simulation Behavior

```
prompt engineer(user prompt + Q&A)
```

**Execution**:
1. Read `task` input
2. If `predefinedQuestions` exist, append them to log
3. If `maxQuestions > 0`, simulate asking up to N questions
4. Output `clarified_task` = original task + simulated Q&A
5. Append log string

### Phase 2 Real Behavior

1. Call LLM with system prompt for prompt engineering
2. Present questions to user via `ask_user` tool
3. Incorporate answers into refined task
4. Output structured clarified task

### Acceptance Criteria

- [ ] Node appears in editor with correct icon/label
- [ ] Config panel shows model selector, temperature, maxQuestions, predefined questions editor
- [ ] Simulation outputs correct string format
- [ ] Ports connect correctly in graph

---

## 2. Planner (`planner`)

**Category**: Agent  
**Purpose**: Produces a structured plan with steps, dependencies, verification criteria

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `task` | Clarified Task | `string` | Yes | Refined task from Prompt Engineer |
| `context` | Context | `object` | No | Workspace map, symbol index, memory |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `plan` | Plan | `Plan` | Yes | Structured plan with steps |
| `steps` | Plan Steps | `PlanStep[]` | Yes | Individual steps for execution |

### Config Schema (PlannerConfig)

```typescript
interface PlannerConfig extends BaseNodeConfig {
  model?: string;              // Default: 'planner'
  temperature?: number;        // Default: 0.2
  maxSteps?: number;           // Default: 15
  minSteps?: number;           // Default: 2
  coderFirstSizing?: boolean;  // Default: true
}
```

### Plan Types

```typescript
interface Plan {
  steps: PlanStep[];
  metadata?: {
    estimatedDuration?: number;
    complexity?: 'low' | 'medium' | 'high';
  };
}

interface PlanStep {
  step: number;
  goal: string;
  files: string[];
  verification: string;
  depends_on: number[];  // Step numbers (1-indexed)
  agent_type?: 'coder' | 'reasoner' | 'planner';
  estimated_calls?: number;
}
```

### Phase 1 Simulation Behavior

```
planner produced a plan
```

**Execution**:
1. Read `task` input
2. Generate mock plan with 3-5 steps based on `minSteps`/`maxSteps`
3. Each step has goal, files[], verification, depends_on
4. Output `plan` and `steps`
5. Append log string

### Phase 2 Real Behavior

1. Call Planner LLM with full context (task, workspace map, symbol index, memory)
2. Enforce CODER-FIRST sizing rules
3. Output structured JSON plan
4. Validate: no "read existing files" steps, proper depends_on, verification criteria

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows model, temperature, step limits, coder-first toggle
- [ ] Simulation outputs valid plan structure
- [ ] Plan steps have proper dependency structure for fan-out

---

## 3. Reasoner (`reasoner`)

**Category**: Agent  
**Purpose**: Reasons about the task, selects actions, drives the coding loop

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `task` | Current Task | `string` | Yes | Current step goal or overall task |
| `plan` | Plan | `Plan` | No | Full plan (for context) |
| `step` | Current Step | `PlanStep` | No | Current step being executed |
| `context` | Execution Context | `ExecutionContext` | Yes | Workspace, symbols, memory, history |
| `verification_result` | Verification Result | `VerificationResult` | No | Previous verification output |
| `subagent_reports` | Subagent Reports | `SubagentReport[]` | No | Reports from spawned subagents |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `action` | Reasoner Action | `ReasonerAction` | Yes | Next action to take |
| `thought` | Reasoning Trace | `string` | Yes | Internal reasoning |
| `done_summary` | Done Summary | `DoneSummary` | No | When declaring done |

### Config Schema (ReasonerConfig)

```typescript
interface ReasonerConfig extends BaseNodeConfig {
  model?: string;              // Default: 'reasoning'
  temperature?: number;        // Default: 0.1
  maxSteps?: number;           // Default: 15
  tokenBudget?: number;        // Default: 32000
  structuredOutput?: boolean;  // Default: true
  systemPrompt?: string;       // Custom system prompt
}
```

### Action Types

```typescript
type ReasonerAction =
  | { type: 'call_coder'; prompt: string; contextPath?: string }
  | { type: 'read_file'; path: string }
  | { type: 'read_function'; path: string; name: string }
  | { type: 'smart_read'; path: string; question: string }
  | { type: 'grep'; pattern: string }
  | { type: 'symbols'; query: string }
  | { type: 'file_outline'; path: string }
  | { type: 'write_file'; path: string; content: string }
  | { type: 'replace_in_file'; path: string; oldStr: string; newStr: string }
  | { type: 'build'; command?: string }
  | { type: 'run_tests'; command?: string }
  | { type: 'run_bash'; command: string }
  | { type: 'spawn_subagent'; task: string; isolation: 'full' | 'fork' | 'shared' }
  | { type: 'load_skill'; skillName: string }
  | { type: 'ask_user'; questions: Question[] }
  | { type: 'msg_user'; text: string }
  | { type: 'done'; summary: DoneSummary };
```

### Phase 1 Simulation Behavior

```
reasoner reasoned
```

**Execution**:
1. Read inputs
2. Simulate reasoning loop (1-3 iterations)
3. Output mock action (alternating between coder call and verification)
4. Append log string

### Phase 2 Real Behavior

1. Main reasoning loop with structured JSON action selection
2. Enforce CODER-FIRST policy (90-100% code from call_coder)
3. Enforce READ-BEFORE-EDIT gate
4. Enforce ANTI-READ rules
5. History folding (KEEP_RECENT=24, CONDENSE_EVERY=16)
6. Token budget management
7. Loop guards (repeated calls, 3x same tool, 5x no verify, done validation)

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows model, temperature, maxSteps, tokenBudget, structuredOutput toggle
- [ ] Simulation outputs correct string
- [ ] Ports support all input/output types

---

## 4. Coder (`coder`)

**Category**: Agent  
**Purpose**: Generates code via `call_coder` tool (primary code production)

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `prompt` | Code Prompt | `string` | Yes | What to write |
| `context_path` | Context File | `string` | No | Related file for context |
| `language` | Language | `string` | No | Target language |
| `spec` | Specification | `string` | No | Detailed spec |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `code` | Generated Code | `string` | Yes | Code output from coder |
| `file_path` | Suggested Path | `string` | No | Where to write |
| `metadata` | Coder Metadata | `object` | No | Tokens, model, etc. |

### Config Schema (CoderConfig)

```typescript
interface CoderConfig extends BaseNodeConfig {
  model?: string;              // Default: 'coder'
  temperature?: number;        // Default: 0.1
  maxTokens?: number;          // Default: 8192
  singleUnitPerCall?: boolean; // Default: true
  contextFiles?: string[];     // Default: []
}
```

### Phase 1 Simulation Behavior

```
coder called
```

**Execution**:
1. Read `prompt` input
2. Generate mock code based on prompt keywords
3. Output `code` and suggested `file_path`
4. Append log string

### Phase 2 Real Behavior

1. Call `call_coder` tool with prompt and context
2. Enforce single function/class per call
3. Return generated code
4. Handle TOO_LARGE signal (split step)

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows model, temperature, maxTokens, singleUnitPerCall
- [ ] Simulation outputs mock code
- [ ] Integrates with Manipulate node for file writes

---

## 5. Verification (`verification`)

**Category**: Agent  
**Purpose**: Checks result, runs verification, supports typed Q&A for human fallback

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `task` | Task/Step Goal | `string` | Yes | What to verify |
| `files` | Files to Verify | `string[]` | Yes | Files changed |
| `verification_criteria` | Criteria | `string` | Yes | How to verify |
| `build_result` | Build Result | `BuildResult` | No | Build/test output |
| `context` | Context | `ExecutionContext` | No | Full context |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `verified` | Verified | `boolean` | Yes | Pass/fail |
| `verification_result` | Details | `VerificationResult` | Yes | Detailed results |
| `questions` | Questions | `VerificationQuestion[]` | No | For human-in-the-loop |

### Config Schema (VerificationConfig)

```typescript
interface VerificationConfig extends BaseNodeConfig {
  model?: string;                    // Default: 'verification'
  temperature?: number;              // Default: 0.1
  questions?: VerificationQuestion[]; // Blocking questions
  autoVerifyOnPass?: boolean;        // Default: true
  strictMode?: boolean;              // Default: false
}
```

### Verification Result

```typescript
interface VerificationResult {
  verified: boolean;
  checks: VerificationCheck[];
  summary: string;
  buildPassed?: boolean;
  testsPassed?: boolean;
  lintPassed?: boolean;
}

interface VerificationCheck {
  name: string;
  passed: boolean;
  details: string;
  severity: 'error' | 'warning' | 'info';
}
```

### Phase 1 Simulation Behavior

```
verification first fail
// or
verification verified
```

**Execution**:
1. Read inputs
2. Simulate verification (alternate fail/pass on retries)
3. Output `verified` boolean and `verification_result`
4. If `questions` configured and first fail, output questions for Human-in-the-Loop
5. Append log string

### Phase 2 Real Behavior

1. Run build/test/lint via Build/Run node (or direct)
2. Call verification LLM with results
3. If fail and questions configured → route to Human-in-the-Loop
4. Output structured result

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows model, temperature, questions editor, autoVerify, strictMode
- [ ] Simulation alternates fail/pass correctly
- [ ] Outputs questions for Human-in-the-Loop on first fail

---

## 6. File Getter (`file-getter`)

**Category**: Tool  
**Purpose**: Reads files, symbols, grep, search, outlines

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `operation` | Operation | `string` | Yes | One of: read_file, read_function, smart_read, grep, symbols, file_outline, map_workspace |
| `path` | File Path | `string` | Conditional | Required for file operations |
| `pattern` | Pattern | `string` | Conditional | Required for grep/symbols |
| `question` | Question | `string` | Conditional | Required for smart_read |
| `name` | Symbol Name | `string` | Conditional | Required for read_function |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `content` | File Content | `string` | Yes | File/symbol content |
| `symbols` | Symbols | `Symbol[]` | No | For symbols/map_workspace |
| `matches` | Grep Matches | `GrepMatch[]` | No | For grep |
| `outline` | File Outline | `FileOutline` | No | For file_outline |

### Config Schema (FileGetterConfig)

```typescript
interface FileGetterConfig extends BaseNodeConfig {
  defaultMode?: 'read_file' | 'read_function' | 'smart_read' | 'grep' | 'symbols' | 'file_outline';
  maxFileSize?: number;      // Default: 500 lines
  includeSymbols?: boolean;  // Default: true
}
```

### Phase 1 Simulation Behavior

```
get-file read function Matrix.__init__
```

**Execution**:
1. Read `operation` and parameters
2. Generate mock output based on operation
3. Append log string with operation details

### Phase 2 Real Behavior

1. Execute actual file operations
2. Return real content/symbols/matches
3. Enforce read-before-edit gate (track reads)

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows defaultMode, maxFileSize, includeSymbols
- [ ] Ports handle all operation types
- [ ] Simulation outputs correct string format

---

## 7. User Interaction (`user-interaction`)

**Category**: I/O  
**Purpose**: Sends messages to user, asks questions

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `type` | Interaction Type | `string` | Yes | 'msg_user' or 'ask_user' |
| `text` | Message Text | `string` | Conditional | For msg_user |
| `questions` | Questions | `Question[]` | Conditional | For ask_user |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `answers` | User Answers | `Record<string, string>` | Yes | For ask_user |
| `acknowledged` | Acknowledged | `boolean` | Yes | For msg_user |

### Config Schema (UserInteractionConfig)

```typescript
interface UserInteractionConfig extends BaseNodeConfig {
  defaultType?: 'msg_user' | 'ask_user';
  responseTimeout?: number;  // Default: 300 seconds
}
```

### Phase 1 Simulation Behavior

```
user-interaction asked: "Which database to use?"
```

**Execution**:
1. Read `type` and content
2. Simulate user response (auto-answer for msg_user, mock for ask_user)
3. Output answers/acknowledged
4. Append log string

### Phase 2 Real Behavior

1. Display message or prompt user via CLI/UI
2. Wait for response (with timeout)
3. Return answers

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows defaultType, responseTimeout
- [ ] Simulation outputs correct string
- [ ] Supports both msg_user and ask_user

---

## 8. Manipulate (`manipulate`)

**Category**: Tool  
**Purpose**: Writes files, replaces content in files

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `operation` | Operation | `string` | Yes | 'write_file' or 'replace_in_file' |
| `path` | File Path | `string` | Yes | Target file |
| `content` | Content | `string` | Conditional | For write_file |
| `old_str` | Old String | `string` | Conditional | For replace_in_file |
| `new_str` | New String | `string` | Conditional | For replace_in_file |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `success` | Success | `boolean` | Yes | Operation result |
| `path` | File Path | `string` | Yes | Written file |
| `diff` | Diff | `string` | No | For replace_in_file |

### Config Schema (ManipulateConfig)

```typescript
interface ManipulateConfig extends BaseNodeConfig {
  defaultOp?: 'write_file' | 'replace_in_file';
  enforceReadBeforeEdit?: boolean;  // Default: true
  autoFormat?: boolean;              // Default: true
}
```

### Phase 1 Simulation Behavior

```
manipulate wrote file matrix.py
```

**Execution**:
1. Read operation and parameters
2. Simulate write/edit
3. Output success, path, diff
4. Append log string

### Phase 2 Real Behavior

1. Enforce read-before-edit gate (check File Getter reads)
2. Write/replace file
3. Auto-format if enabled
4. Track for git integration

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows defaultOp, enforceReadBeforeEdit, autoFormat
- [ ] Simulation outputs correct string
- [ ] Ports handle both operations

---

## 9. Build/Run (`build-run`)

**Category**: Tool  
**Purpose**: Builds project, runs tests, executes commands

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `command` | Command | `string` | Yes | 'build', 'run_tests', 'compile_cpp', 'run_bash' |
| `args` | Arguments | `string[]` | No | Command arguments |
| `working_dir` | Working Dir | `string` | No | Override working directory |
| `env` | Environment | `Record<string, string>` | No | Env vars |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `exit_code` | Exit Code | `number` | Yes | Process exit code |
| `stdout` | Stdout | `string` | Yes | Standard output |
| `stderr` | Stderr | `string` | Yes | Standard error |
| `passed` | Passed | `boolean` | Yes | Success (exit_code === 0) |

### Config Schema (BuildRunConfig)

```typescript
interface BuildRunConfig extends BaseNodeConfig {
  defaultCommand?: 'build' | 'run_tests' | 'compile_cpp' | 'run_bash';
  autoDetectBuild?: boolean;    // Default: true
  testCommand?: string;         // Override
  buildCommand?: string;        // Override
  workingDir?: string;          // Relative to project root
}
```

### Phase 1 Simulation Behavior

```
build passed
// or
run_tests failed: 2 tests failed
```

**Execution**:
1. Read command
2. Simulate result (pass for build, alternate for tests)
3. Output exit_code, stdout, stderr, passed
4. Append log string

### Phase 2 Real Behavior

1. Auto-detect build system (Makefile, CMake, package.json, pyproject.toml, Cargo.toml, go.mod, gradlew)
2. Execute command in workspace
3. Capture output
4. Return structured result

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows defaultCommand, autoDetectBuild, testCommand, buildCommand, workingDir
- [ ] Simulation outputs correct string format
- [ ] Supports all command types

---

## 10. Task Planner (`task-planner`)

**Category**: Tool  
**Purpose**: Creates/maintains structured todo list with status tracking

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `action` | Action | `string` | Yes | 'add', 'complete', 'update', 'list', 'sync_plan' |
| `todo` | Todo Item | `TodoItem` | Conditional | For add/update |
| `todo_id` | Todo ID | `string` | Conditional | For complete/update |
| `plan` | Plan | `Plan` | Conditional | For sync_plan |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `todos` | Todo List | `TodoItem[]` | Yes | Current todo list |
| `updated_todo` | Updated Todo | `TodoItem` | No | For add/complete/update |

### Config Schema (TaskPlannerConfig)

```typescript
interface TaskPlannerConfig extends BaseNodeConfig {
  initialTodos?: TodoItem[];
  autoSyncWithPlan?: boolean;  // Default: true
  persistTodos?: boolean;      // Default: true
}
```

### Phase 1 Simulation Behavior

```
task-planner added todo: "Write Matrix class"
task-planner completed: "Write Matrix class"
```

**Execution**:
1. Read action and parameters
2. Update internal todo list
3. Output current todos
4. Append log string

### Phase 2 Real Behavior

1. Maintain persistent todo list (in memory + checkpoint)
2. Sync with plan steps when `autoSyncWithPlan`
3. Support status transitions: pending → in_progress → completed/blocked
4. Display in UI

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows initialTodos editor, autoSyncWithPlan, persistTodos
- [ ] Simulation outputs correct string format
- [ ] Maintains state across node executions

---

## 11. Subagent Spawner (`subagent-spawner`)

**Category**: Control  
**Purpose**: Spawns ephemeral child agents for isolated/parallel subtasks

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `task` | Subagent Task | `string` | Yes | Task description |
| `mode` | Spawn Mode | `string` | No | 'sync' or 'async' (default: async) |
| `isolation` | Isolation | `string` | No | 'full', 'fork', 'shared' (default: fork) |
| `context` | Context | `ExecutionContext` | No | Parent context to inherit |
| `agent_type` | Agent Type | `string` | No | Agent config to use |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `subagent_id` | Subagent ID | `string` | Yes | Unique identifier |
| `report` | Subagent Report | `SubagentReport` | No | On completion (sync mode) |
| `status` | Status | `string` | Yes | 'spawned', 'running', 'completed', 'failed' |

### Config Schema (SubagentSpawnerConfig)

```typescript
interface SubagentSpawnerConfig extends BaseNodeConfig {
  defaultMode?: 'sync' | 'async';           // Default: 'async'
  isolation?: 'full' | 'fork' | 'shared';   // Default: 'fork'
  maxParallel?: number;                     // Default: 4
  subagentType?: string;                    // Agent config reference
  subagentTimeout?: number;                 // Default: 600 seconds
}
```

### Subagent Report

```typescript
interface SubagentReport {
  subagentId: string;
  task: string;
  status: 'completed' | 'failed';
  result?: unknown;
  error?: string;
  filesChanged: string[];
  durationMs: number;
}
```

### Phase 1 Simulation Behavior

```
subagent spawned: "Write tests for Matrix" (isolated)
subagent report: "Tests written, all passing"
```

**Execution**:
1. Read task and config
2. Simulate spawn (generate subagent_id)
3. If sync: simulate execution and return report
4. If async: return spawned status, report comes later via context
5. Append log string

### Phase 2 Real Behavior

1. Spawn child process or LangGraph subgraph
2. Isolate context per config
3. Execute subagent with own reasoning loop
4. Collect report
5. Support parallel fan-out with synchronization barrier

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows defaultMode, isolation, maxParallel, subagentType, subagentTimeout
- [ ] Simulation outputs correct string format
- [ ] Supports both sync and async modes

---

## 12. Skill Loader (`skill-loader`)

**Category**: Tool  
**Purpose**: Loads on-demand domain knowledge from SKILL.md files

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `skill_name` | Skill Name | `string` | Yes | Skill to load |
| `load_full` | Load Full | `boolean` | No | Load full content vs frontmatter only |
| `project_root` | Project Root | `string` | No | Override project for discovery |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `skill` | Loaded Skill | `LoadedSkill` | Yes | Skill with frontmatter/content |
| `frontmatter` | Frontmatter | `SkillFrontmatter` | Yes | Skill metadata |
| `content` | Full Content | `string` | No | Full skill markdown |

### Config Schema (SkillLoaderConfig)

```typescript
interface SkillLoaderConfig extends BaseNodeConfig {
  discoveryPaths?: string[];       // Default: standard paths
  progressiveDisclosure?: boolean; // Default: true
  cacheTtl?: number;               // Default: 3600
  autoLoad?: boolean;              // Default: false
}
```

### Discovery Paths (7 paths)

1. `~/.claude/skills/`
2. `~/.config/opencode/skills/`
3. `~/.config/harness/skills/`
4. `{project}/.claude/skills/`
5. `{project}/.opencode/skills/`
6. `{project}/.harness/skills/`
7. `{project}/.config/harness/skills/`

### Phase 1 Simulation Behavior

```
skill loaded: "react-component" (frontmatter)
// or
skill loaded: "react-component" (full)
```

**Execution**:
1. Search discovery paths for skill
2. Return mock frontmatter/content
3. Append log string

### Phase 2 Real Behavior

1. Scan all discovery paths
2. Parse SKILL.md frontmatter
3. Progressive disclosure: frontmatter first, full body on demand
4. Cache by mtime
5. Auto-invoke metadata support

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows discoveryPaths editor, progressiveDisclosure, cacheTtl, autoLoad
- [ ] Simulation outputs correct string format
- [ ] Discovers skills from all 7 paths

---

## 13. Memory Manager (`memory-manager`)

**Category**: Tool  
**Purpose**: Manages AGENTS.md persistent memory across sessions

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `action` | Action | `string` | Yes | 'load', 'save', 'update', 'summarize', 'offload' |
| `content` | Content | `string` | Conditional | For update/save |
| `memory_file` | Memory File | `string` | No | Override default |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `memory` | Memory Content | `string` | Yes | Current memory |
| `summary` | Summary | `string` | No | Condensed version |
| `tokens_saved` | Tokens Saved | `number` | No | For offload/summarize |

### Config Schema (MemoryManagerConfig)

```typescript
interface MemoryManagerConfig extends BaseNodeConfig {
  memoryFile?: string;           // Default: 'AGENTS.md'
  autoLoad?: boolean;            // Default: true
  autoSaveInterval?: number;     // Default: 60 seconds
  maxMemoryTokens?: number;      // Default: 50000
  summarizeThreshold?: number;   // Default: 40000
}
```

### Phase 1 Simulation Behavior

```
memory loaded: AGENTS.md
memory updated: "Prefer functional style"
context offloaded: summarized 1500 tokens
```

**Execution**:
1. Read action
2. Simulate memory operation
3. Output memory/summary
4. Append log string

### Phase 2 Real Behavior

1. Load/save AGENTS.md from project root
2. Auto-save on interval
3. Summarize when exceeding threshold
4. Context offloading for long sessions
5. Prompt caching integration

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows memoryFile, autoLoad, autoSaveInterval, maxMemoryTokens, summarizeThreshold
- [ ] Simulation outputs correct string format
- [ ] Persists memory across graph runs

---

## 14. Context Manager (`context-manager`)

**Category**: Tool  
**Purpose**: Manages virtual filesystem, repo map, context compression, isolation

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `action` | Action | `string` | Yes | 'build_repo_map', 'compress', 'isolate', 'get_context' |
| `files` | Files | `string[]` | No | Files to include |
| `target_ratio` | Target Ratio | `number` | No | For compress (0-1) |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `repo_map` | Repo Map | `RepoMap` | No | Built repo map |
| `compressed_context` | Compressed | `string` | No | Compressed history |
| `isolated_context` | Isolated Context | `ExecutionContext` | No | For subagents |
| `symbol_index` | Symbol Index | `SymbolIndex` | No | Current symbol index |

### Config Schema (ContextManagerConfig)

```typescript
interface ContextManagerConfig extends BaseNodeConfig {
  buildRepoMap?: boolean;        // Default: true
  repoMapMaxSymbols?: number;    // Default: 500
  compressContext?: boolean;     // Default: true
  compressionRatio?: number;     // Default: 0.4
  isolateSubagents?: boolean;    // Default: true
}
```

### Phase 1 Simulation Behavior

```
context: repo map built (247 symbols)
context: compressed history to 40%
context: isolated for subagent
```

**Execution**:
1. Read action
2. Simulate context operation
3. Output relevant data
4. Append log string

### Phase 2 Real Behavior

1. Build/maintain repo map (Aider-style)
2. Compress conversation history
3. Isolate context for subagents
4. Provide symbol index for anti-read rules
5. Virtual filesystem for sandbox

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows buildRepoMap, repoMapMaxSymbols, compressContext, compressionRatio, isolateSubagents
- [ ] Simulation outputs correct string format
- [ ] Provides repo map and symbol index to other nodes

---

## 15. Human-in-the-Loop (`human-in-the-loop`)

**Category**: Control  
**Purpose**: Pauses execution for human approval on sensitive operations

### Ports

**Inputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `operation` | Operation | `string` | Yes | Operation requiring approval |
| `details` | Details | `object` | Yes | Operation details (file, command, etc.) |
| `message` | Custom Message | `string` | No | Override default message |

**Outputs**:
| Port ID | Name | Type | Required | Description |
|---------|------|------|----------|-------------|
| `approved` | Approved | `boolean` | Yes | User decision |
| `modified_config` | Modified Config | `NodeConfig` | No | User-modified node config |
| `modified_input` | Modified Input | `object` | No | User-modified input values |

### Config Schema (HumanInTheLoopConfig)

```typescript
interface HumanInTheLoopConfig extends BaseNodeConfig {
  requireApprovalFor?: ('edit_file' | 'bash' | 'delete' | 'expensive_api' | 'write_file')[]; // Default: all
  approvalTimeout?: number;       // Default: 300 seconds
  timeoutAction?: 'approve' | 'deny' | 'escalate'; // Default: 'escalate'
  approvalMessageTemplate?: string;
}
```

### Phase 1 Simulation Behavior

```
human-in-the-loop: awaiting approval for edit_file(matrix.py)
human-in-the-loop: approved
// or
human-in-the-loop: denied
```

**Execution**:
1. Read operation and details
2. Simulate approval (alternate approve/deny on retries)
3. Output approved + optional modifications
4. Append log string

### Phase 2 Real Behavior

1. Pause graph execution
2. Present approval dialog (UI) or prompt (CLI)
3. Wait for user response (with timeout)
4. On approve: continue with optional modifications
5. On deny: route to failure edge
6. On timeout: execute timeoutAction

### Acceptance Criteria

- [ ] Node appears in editor
- [ ] Config panel shows requireApprovalFor (multi-select), approvalTimeout, timeoutAction, approvalMessageTemplate
- [ ] Simulation outputs correct string format
- [ ] Integrates with conditional edges (success/failure/retry)

---

## Node Registration

All nodes must be registered in the node registry for the editor and backend:

```typescript
// packages/shared/src/nodes/registry.ts
export const NODE_REGISTRY: Record<NodeType, NodeDefinition> = {
  'prompt-engineer': { ... },
  'planner': { ... },
  'reasoner': { ... },
  'coder': { ... },
  'verification': { ... },
  'file-getter': { ... },
  'user-interaction': { ... },
  'manipulate': { ... },
  'build-run': { ... },
  'task-planner': { ... },
  'subagent-spawner': { ... },
  'skill-loader': { ... },
  'memory-manager': { ... },
  'context-manager': { ... },
  'human-in-the-loop': { ... },
};

interface NodeDefinition {
  type: NodeType;
  category: NodeCategory;
  label: string;
  description: string;
  icon: string;           // Lucide icon name
  color: string;          // Hex color for UI
  ports: NodePorts;
  defaultConfig: NodeConfig;
  configSchema: JSONSchema;  // For config panel generation
  phase1Simulation: (inputs: Record<string, unknown>) => SimulationResult;
  phase2Executor: (inputs: Record<string, unknown>, context: ExecutionContext) => Promise<NodeOutput>;
}
```

---

## Acceptance Test: Core Flow

When user creates this graph:
```
[Prompt Engineer] → [Planner] → [Reasoner] → [Coder] → [Verification] ↘
                                                      ↖ (loop back on fail)
```

And hits "Run", the execution log shows:
```
prompt engineer(user prompt + Q&A) + planner produced a plan + reasoner reasoned + coder called + verification first fail + reasoner reasoned + coder called + verification verified
```

---

## Acceptance Test: Extended Flow

When user creates comprehensive graph with all 15 nodes, execution log includes:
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