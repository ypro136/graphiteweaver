/**
 * Exact string constants for all 15 node simulators.
 * These replace the nodes.md reference and must match exactly for acceptance tests.
 */

// Agent nodes
export const PROMPT_ENGINEER_LOG = 'prompt engineer(user prompt + Q&A)';
export const PLANNER_LOG = 'planner produced a plan';
export const REASONER_LOG = 'reasoner reasoned';
export const CODER_LOG = 'coder called';
export const VERIFICATION_FIRST_FAIL = 'verification first fail';
export const VERIFICATION_VERIFIED = 'verification verified';

// Tool nodes
export const FILE_GETTER_LOG = 'get-file read';
export const USER_INTERACTION_LOG = 'user interaction';
export const MANIPULATE_LOG = 'manipulate wrote file';
export const BUILD_RUN_LOG = 'build-run executed';
export const TASK_PLANNER_LOG = 'task-planner updated todo';

// Control nodes
export const SUBAGENT_SPAWNER_LOG = 'subagent spawned: "Write tests for Matrix" (isolated)';
export const SUBAGENT_REPORT_LOG = 'subagent report: "Tests written, all passing"';
export const SKILL_LOADER_FRONTMATTER_LOG = 'skill loaded: "python-oop" (frontmatter)';
export const SKILL_LOADER_FULL_LOG = 'skill loaded: "python-oop" (full)';
export const MEMORY_MANAGER_LOAD_LOG = 'memory loaded: AGENTS.md';
export const MEMORY_MANAGER_UPDATE_LOG = 'memory updated: "Implement Matrix class"';
export const MEMORY_MANAGER_OFFLOAD_LOG = 'context offloaded: "Matrix implementation complete"';
export const CONTEXT_MANAGER_REPO_MAP_LOG = 'context: repo map built (247 symbols)';
export const CONTEXT_MANAGER_COMPRESS_LOG = 'context: compressed history to 40%';
export const CONTEXT_MANAGER_ISOLATE_LOG = 'context: isolated for subagent';

// Human in the Loop
export const HUMAN_IN_THE_LOOP_AWAITING =
  'human-in-the-loop: awaiting approval for edit_file(matrix.py)';
export const HUMAN_IN_THE_LOOP_APPROVED = 'human-in-the-loop: approved';
export const HUMAN_IN_THE_LOOP_DENIED = 'human-in-the-loop: denied';

// Checkpoint
export const CHECKPOINT_SAVED_LOG = 'checkpoint: saved at step 15 (verification)';

// Session/Agent selector (for extended flow)
export const SESSION_CREATED_LOG = 'session: created "test-session"';
export const AGENT_SELECTOR_LOG = 'agent-selector: using "coder"';
export const TASK_PLANNER_TODO_LOG = 'task-planner added todo: "Implement Matrix class"';

// Extended flow specific
export const GET_FILE_READ_FUNCTION = 'get-file read function Matrix.__init__';
export const MANIPULATE_WROTE_FILE = 'manipulate wrote file matrix.py';
export const CODE_EXECUTOR_PYTEST = 'code-executor: bash "pytest -q" (exit 0)';
export const LINT_TEST_PYTEST = 'lint-test: pytest -q (12 passed)';
export const GIT_COMMIT = 'git: commit "feat: add Matrix class" (3 files)';

// Converters
export const STRING_TO_NUMBER_LOG = 'string-to-number: parsed number from string';
export const NUMBER_TO_STRING_LOG = 'number-to-string: converted number to string';
export const STRING_TO_OBJECT_LOG = 'string-to-object: parsed JSON string to object';
export const OBJECT_TO_STRING_LOG = 'object-to-string: serialized object to JSON string';
export const OBJECT_TO_ARRAY_LOG = 'object-to-array: wrapped object in array';
export const ARRAY_TO_OBJECT_LOG = 'array-to-object: extracted first element as object';

// SemIf Decision (FR-086/FR-087/FR-088)
export const SEMIF_DECISION_LOG = 'semif: routing decision simulated (no model call)';
export const SEMIF_DECISION_LOW_CONFIDENCE =
  'semif: routed with low-confidence error (no model call)';
export const SEMIF_DECISION_UNAVAILABLE = 'semif: unavailable, no route';
