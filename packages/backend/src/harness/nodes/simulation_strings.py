"""Shared simulation string constants for all 15 node types.

These MUST match exactly with packages/graph-executor/src/simulation/SimulationStrings.ts
for acceptance tests to pass.
"""

# Agent nodes
PROMPT_ENGINEER_LOG = "prompt engineer(user prompt + Q&A)"
PLANNER_LOG = "planner produced a plan"
REASONER_LOG = "reasoner reasoned"
CODER_LOG = "coder called"
VERIFICATION_FIRST_FAIL = "verification first fail"
VERIFICATION_VERIFIED = "verification verified"

# Tool nodes
FILE_GETTER_LOG = "get-file read"
USER_INTERACTION_LOG = "user interaction"
MANIPULATE_LOG = "manipulate wrote file"
BUILD_RUN_LOG = "build-run executed"
TASK_PLANNER_LOG = "task-planner updated todo"

# Control nodes
SUBAGENT_SPAWNER_LOG = 'subagent spawned: "Write tests for Matrix" (isolated)'
SUBAGENT_REPORT_LOG = 'subagent report: "Tests written, all passing"'
SKILL_LOADER_FRONTMATTER_LOG = 'skill loaded: "python-oop" (frontmatter)'
SKILL_LOADER_FULL_LOG = 'skill loaded: "python-oop" (full)'
MEMORY_MANAGER_LOAD_LOG = "memory loaded: AGENTS.md"
MEMORY_MANAGER_UPDATE_LOG = 'memory updated: "Implement Matrix class"'
MEMORY_MANAGER_OFFLOAD_LOG = "context offloaded: \"Matrix implementation complete\""
CONTEXT_MANAGER_REPO_MAP_LOG = "context: repo map built (247 symbols)"
CONTEXT_MANAGER_COMPRESS_LOG = "context: compressed history to 40%"
CONTEXT_MANAGER_ISOLATE_LOG = "context: isolated for subagent"

# Human in the Loop
HUMAN_IN_THE_LOOP_AWAITING = "human-in-the-loop: awaiting approval for edit_file(matrix.py)"
HUMAN_IN_THE_LOOP_APPROVED = "human-in-the-loop: approved"
HUMAN_IN_THE_LOOP_DENIED = "human-in-the-loop: denied"

# Checkpoint
CHECKPOINT_SAVED_LOG = "checkpoint: saved at step 15 (verification)"

# Session/Agent selector (for extended flow)
SESSION_CREATED_LOG = 'session: created "test-session"'
AGENT_SELECTOR_LOG = 'agent-selector: using "coder"'
TASK_PLANNER_TODO_LOG = 'task-planner added todo: "Implement Matrix class"'

# Extended flow specific
GET_FILE_READ_FUNCTION = "get-file read function Matrix.__init__"
MANIPULATE_WROTE_FILE = "manipulate wrote file matrix.py"
CODE_EXECUTOR_PYTEST = 'code-executor: bash "pytest -q" (exit 0)'
LINT_TEST_PYTEST = "lint-test: pytest -q (12 passed)"
GIT_COMMIT = 'git: commit "feat: add Matrix class" (3 files)'