import type { NodeType, NodeCategory, NodeConfig, NodePorts } from '../types/nodes.js';
import type { ID } from '../types/execution-base.js';
import { NODE_CAN_FAIL, NODE_PORTS, createVerificationOption } from '../types/nodes.js';

/** FR-051: disabled node types keep their implementations but leave the registry. */
export const DISABLED_NODE_TYPES = [
  'string-to-number',
  'number-to-string',
  'array-to-object',
] as const;

export type DisabledNodeType = (typeof DISABLED_NODE_TYPES)[number];
export type EnabledNodeType = Exclude<NodeType, DisabledNodeType>;

export interface NodeDefinition {
  type: EnabledNodeType;
  category: NodeCategory;
  label: string;
  description: string;
  icon: string;
  color: string;
  ports: NodePorts;
  defaultConfig: NodeConfig;
  configSchema: Record<string, unknown>;
  inlineFields: string[];
  phase1Simulation: string;
  phase2Executor?: string;
  /** FR-046: the single source of truth for condition ports. */
  canFail: boolean;
}

function createDefaultVerificationConfig(): NodeConfig {
  const yes = createVerificationOption('Yes');
  const no = createVerificationOption('No');
  return {
    description: 'Answers one multiple-choice question (Phase 1 deterministic)',
    question: {
      id: `question-${Date.now().toString(36)}`,
      prompt: 'Does the input satisfy the acceptance criterion?',
      options: [yes, no],
    },
    correctOptionId: yes.id,
    threshold: 0.5,
    minConfidence: 0,
  };
}

/** FR-086: the Decision shares the question model but has no correctness data. */
function createDefaultSemifConfig(): NodeConfig {
  const first = createVerificationOption('Option A');
  const second = createVerificationOption('Option B');
  return {
    description: 'Routes the flow to one of several options (Phase 1 deterministic)',
    question: {
      id: `question-${Date.now().toString(36)}`,
      prompt: 'Which direction should the flow take?',
      options: [first, second],
    },
    minConfidence: 0,
  };
}

export const NODE_REGISTRY: Record<EnabledNodeType, NodeDefinition> = {
  'prompt-engineer': {
    type: 'prompt-engineer',
    category: 'agent',
    label: 'Prompt Engineer',
    description: 'Clarifies user intent through Q&A, produces structured task',
    icon: 'MessageSquare',
    color: '#8B5CF6',
    ports: NODE_PORTS['prompt-engineer'],
    defaultConfig: {
      description: 'Clarifies user intent through Q&A',
      temperature: 0.3,
      maxTokens: 2048,
      requireClarification: true,
    },
    inlineFields: ['description', 'temperature', 'maxTokens', 'requireClarification'],
    configSchema: {
      type: 'object',
      properties: {
        systemPrompt: { type: 'string' },
        temperature: { type: 'number', minimum: 0, maximum: 2, default: 0.3 },
        maxTokens: { type: 'integer', minimum: 1, default: 2048 },
        agentId: { type: 'string' },
        requireClarification: { type: 'boolean', default: true },
        clarificationPrompt: { type: 'string' },
      },
    },
    phase1Simulation: 'PROMPT_ENGINEER_LOG',
    phase2Executor: 'PromptEngineerNode',
    canFail: true,
  },
  planner: {
    type: 'planner',
    category: 'agent',
    label: 'Planner',
    description: 'Creates execution plan from clarified task',
    icon: 'ListTodo',
    color: '#3B82F6',
    ports: NODE_PORTS.planner,
    defaultConfig: {
      description: 'Creates execution plan from clarified task',
      temperature: 0.2,
      maxTokens: 4096,
      planningDepth: 3,
      includeConstraints: true,
    },
    inlineFields: [
      'description',
      'temperature',
      'maxTokens',
      'planningDepth',
      'includeConstraints',
    ],
    configSchema: {
      type: 'object',
      properties: {
        systemPrompt: { type: 'string' },
        temperature: { type: 'number', minimum: 0, maximum: 2, default: 0.2 },
        maxTokens: { type: 'integer', minimum: 1, default: 4096 },
        agentId: { type: 'string' },
        planningDepth: { type: 'integer', minimum: 1, maximum: 10, default: 3 },
        includeConstraints: { type: 'boolean', default: true },
      },
    },
    phase1Simulation: 'PLANNER_LOG',
    phase2Executor: 'PlannerNode',
    canFail: true,
  },
  reasoner: {
    type: 'reasoner',
    category: 'agent',
    label: 'Reasoner',
    description: 'Analyzes context, produces reasoning for implementation',
    icon: 'Brain',
    color: '#06B6D4',
    ports: NODE_PORTS.reasoner,
    defaultConfig: {
      description: 'Analyzes context, produces reasoning for implementation',
      temperature: 0.1,
      maxTokens: 8192,
      reasoningMode: 'analytical',
    },
    inlineFields: ['description', 'temperature', 'maxTokens', 'reasoningMode'],
    configSchema: {
      type: 'object',
      properties: {
        systemPrompt: { type: 'string' },
        temperature: { type: 'number', minimum: 0, maximum: 2, default: 0.1 },
        maxTokens: { type: 'integer', minimum: 1, default: 8192 },
        agentId: { type: 'string' },
        reasoningMode: {
          type: 'string',
          enum: ['analytical', 'creative', 'critical'],
          default: 'analytical',
        },
        contextWindow: { type: 'integer', minimum: 1000, default: 32000 },
      },
    },
    phase1Simulation: 'REASONER_LOG',
    phase2Executor: 'ReasonerNode',
    canFail: true,
  },
  coder: {
    type: 'coder',
    category: 'agent',
    label: 'Coder',
    description: 'Implements code changes based on plan and reasoning',
    icon: 'Code',
    color: '#10B981',
    ports: NODE_PORTS.coder,
    defaultConfig: {
      description: 'Implements code changes based on plan and reasoning',
      temperature: 0.1,
      maxTokens: 8192,
      enforceSingleUnit: true,
    },
    inlineFields: ['description', 'temperature', 'maxTokens', 'enforceSingleUnit'],
    configSchema: {
      type: 'object',
      properties: {
        systemPrompt: { type: 'string' },
        temperature: { type: 'number', minimum: 0, maximum: 2, default: 0.1 },
        maxTokens: { type: 'integer', minimum: 1, default: 8192 },
        agentId: { type: 'string' },
        language: { type: 'string' },
        framework: { type: 'string' },
        testCommand: { type: 'string' },
        lintCommand: { type: 'string' },
        enforceSingleUnit: { type: 'boolean', default: true },
        maxFileSize: { type: 'integer', minimum: 100, default: 50000 },
      },
    },
    phase1Simulation: 'CODER_LOG',
    phase2Executor: 'CoderNode',
    canFail: true,
  },
  verification: {
    type: 'verification',
    category: 'agent',
    label: 'Verification',
    description: 'Answers one multiple-choice question and routes the result',
    icon: 'CheckCircle',
    color: '#F59E0B',
    ports: NODE_PORTS.verification,
    defaultConfig: createDefaultVerificationConfig(),
    inlineFields: ['description', 'threshold', 'minConfidence'],
    configSchema: {
      type: 'object',
      required: ['question', 'threshold', 'minConfidence'],
      properties: {
        description: { type: 'string' },
        question: {
          type: 'object',
          required: ['id', 'prompt', 'options'],
          properties: {
            id: { type: 'string' },
            prompt: { type: 'string' },
            options: {
              type: 'array',
              minItems: 2,
              maxItems: 16,
              items: {
                type: 'object',
                required: ['id', 'label'],
                properties: {
                  id: { type: 'string' },
                  label: { type: 'string' },
                },
              },
            },
          },
        },
        correctOptionId: { type: 'string' },
        threshold: { type: 'number', minimum: 0, maximum: 1, default: 0.5 },
        minConfidence: { type: 'number', minimum: 0, maximum: 100, default: 0 },
      },
    },
    phase1Simulation: 'VERIFICATION_LOG',
    phase2Executor: 'VerificationNode',
    canFail: true,
  },
  semif: {
    type: 'semif',
    category: 'agent',
    label: 'SemIf Decision',
    description: 'Routes the flow to one of 2–16 options without correctness scoring',
    icon: 'GitFork',
    color: '#A855F7',
    ports: NODE_PORTS.semif,
    defaultConfig: createDefaultSemifConfig(),
    inlineFields: ['description', 'minConfidence'],
    configSchema: {
      type: 'object',
      required: ['question', 'minConfidence'],
      properties: {
        description: { type: 'string' },
        question: {
          type: 'object',
          required: ['id', 'prompt', 'options'],
          properties: {
            id: { type: 'string' },
            prompt: { type: 'string' },
            options: {
              type: 'array',
              minItems: 2,
              maxItems: 16,
              items: {
                type: 'object',
                required: ['id', 'label'],
                properties: {
                  id: { type: 'string' },
                  label: { type: 'string' },
                },
              },
            },
          },
        },
        minConfidence: { type: 'number', minimum: 0, maximum: 100, default: 0 },
      },
    },
    phase1Simulation: 'SEMIF_DECISION_LOG',
    phase2Executor: 'SemifNode',
    canFail: false,
  },
  'file-getter': {
    type: 'file-getter',
    category: 'tool',
    label: 'File Getter',
    description: 'Reads files, functions, classes, or searches codebase',
    icon: 'FileText',
    color: '#6366F1',
    ports: NODE_PORTS['file-getter'],
    defaultConfig: {
      description: 'Reads files, functions, classes, or searches codebase',
      operation: 'read_file',
      includeTests: false,
      maxResults: 50,
    },
    inlineFields: ['description', 'operation', 'includeTests', 'maxResults'],
    configSchema: {
      type: 'object',
      required: ['operation'],
      properties: {
        operation: {
          type: 'string',
          enum: ['read_file', 'read_function', 'read_class', 'glob', 'grep', 'list_dir'],
        },
        path: { type: 'string' },
        pattern: { type: 'string' },
        symbol: { type: 'string' },
        includeTests: { type: 'boolean', default: false },
        maxResults: { type: 'integer', minimum: 1, default: 50 },
      },
    },
    phase1Simulation: 'FILE_GETTER_LOG',
    phase2Executor: 'FileGetterNode',
    canFail: true,
  },
  'user-interaction': {
    type: 'user-interaction',
    category: 'io',
    label: 'User Interaction',
    description: 'Prompts user for input, confirmation, or selection',
    icon: 'User',
    color: '#EC4899',
    ports: NODE_PORTS['user-interaction'],
    defaultConfig: {
      description: 'Prompts user for input, confirmation, or selection',
      prompt: 'Please provide input',
      type: 'input',
    },
    inlineFields: ['description', 'prompt', 'type'],
    configSchema: {
      type: 'object',
      required: ['prompt', 'type'],
      properties: {
        prompt: { type: 'string' },
        type: { type: 'string', enum: ['input', 'confirm', 'select', 'multiselect'] },
        options: { type: 'array', items: { type: 'string' } },
        default: { type: ['string', 'array'] },
        validate: { type: 'string' },
        timeoutMs: { type: 'integer', minimum: 1000, default: 300000 },
      },
    },
    phase1Simulation: 'USER_INTERACTION_LOG',
    phase2Executor: 'UserInteractionNode',
    canFail: true,
  },
  manipulate: {
    type: 'manipulate',
    category: 'tool',
    label: 'Manipulate',
    description: 'Writes, edits, or deletes files',
    icon: 'Edit',
    color: '#EF4444',
    ports: NODE_PORTS.manipulate,
    defaultConfig: {
      description: 'Writes, edits, or deletes files',
      operation: 'write_file',
      backup: true,
      requireApproval: true,
    },
    inlineFields: ['description', 'operation', 'backup', 'requireApproval'],
    configSchema: {
      type: 'object',
      required: ['operation'],
      properties: {
        operation: {
          type: 'string',
          enum: ['write_file', 'edit_file', 'delete_file', 'create_dir'],
        },
        path: { type: 'string' },
        content: { type: 'string' },
        edits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              oldText: { type: 'string' },
              newText: { type: 'string' },
            },
            required: ['oldText', 'newText'],
          },
        },
        backup: { type: 'boolean', default: true },
        requireApproval: { type: 'boolean', default: true },
      },
    },
    phase1Simulation: 'MANIPULATE_LOG',
    phase2Executor: 'ManipulateNode',
    canFail: true,
  },
  'build-run': {
    type: 'build-run',
    category: 'tool',
    label: 'Build & Run',
    description: 'Executes build commands, tests, linting',
    icon: 'Terminal',
    color: '#84CC16',
    ports: NODE_PORTS['build-run'],
    defaultConfig: {
      description: 'Executes build commands, tests, linting',
      command: '',
      captureOutput: true,
      requireApproval: false,
    },
    inlineFields: ['description', 'command', 'captureOutput', 'requireApproval'],
    configSchema: {
      type: 'object',
      required: ['command'],
      properties: {
        command: { type: 'string' },
        args: { type: 'array', items: { type: 'string' } },
        workingDir: { type: 'string' },
        env: { type: 'object', additionalProperties: { type: 'string' } },
        timeoutMs: { type: 'integer', minimum: 1000, default: 120000 },
        requireApproval: { type: 'boolean', default: false },
        captureOutput: { type: 'boolean', default: true },
      },
    },
    phase1Simulation: 'BUILD_RUN_LOG',
    phase2Executor: 'BuildRunNode',
    canFail: true,
  },
  'task-planner': {
    type: 'task-planner',
    category: 'control',
    label: 'Task Planner',
    description: 'Manages todo list with status tracking',
    icon: 'ClipboardList',
    color: '#F97316',
    ports: NODE_PORTS['task-planner'],
    defaultConfig: {
      description: 'Manages todo list with status tracking',
      operation: 'list',
      autoSync: true,
    },
    inlineFields: ['description', 'operation', 'autoSync'],
    configSchema: {
      type: 'object',
      required: ['operation'],
      properties: {
        planId: { type: 'string' },
        operation: { type: 'string', enum: ['add', 'update', 'complete', 'block', 'list', 'sync'] },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              title: { type: 'string' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'completed', 'blocked'] },
              dependencies: { type: 'array', items: { type: 'string' } },
            },
            required: ['id', 'title', 'status'],
          },
        },
        autoSync: { type: 'boolean', default: true },
      },
    },
    phase1Simulation: 'TASK_PLANNER_LOG',
    phase2Executor: 'TaskPlannerNode',
    canFail: true,
  },
  'subagent-spawner': {
    type: 'subagent-spawner',
    category: 'control',
    label: 'Subagent Spawner',
    description: 'Spawns isolated subagent for parallel task execution',
    icon: 'Users',
    color: '#6366F1',
    ports: NODE_PORTS['subagent-spawner'],
    defaultConfig: {
      description: 'Spawns isolated subagent for parallel task execution',
      subgraphId: 'subgraph-undefined' as ID,
      isolatedContext: true,
      timeoutMs: 300000,
      maxRetries: 1,
    },
    inlineFields: ['description', 'subgraphId', 'isolatedContext', 'timeoutMs'],
    configSchema: {
      type: 'object',
      required: ['subgraphId'],
      properties: {
        subgraphId: { type: 'string' },
        task: { type: 'string' },
        inputMapping: { type: 'object', additionalProperties: { type: 'string' } },
        outputMapping: { type: 'object', additionalProperties: { type: 'string' } },
        isolatedContext: { type: 'boolean', default: true },
        timeoutMs: { type: 'integer', minimum: 1000, default: 300000 },
        maxRetries: { type: 'integer', minimum: 0, default: 1 },
      },
    },
    phase1Simulation: 'SUBAGENT_SPAWNER_LOG',
    phase2Executor: 'SubagentSpawnerNode',
    canFail: true,
  },
  'skill-loader': {
    type: 'skill-loader',
    category: 'tool',
    label: 'Skill Loader',
    description: 'Loads skills from 7 discovery paths with progressive disclosure',
    icon: 'BookOpen',
    color: '#8B5CF6',
    ports: NODE_PORTS['skill-loader'],
    defaultConfig: {
      description: 'Loads skills from 7 discovery paths with progressive disclosure',
      skillName: '',
      loadFull: false,
      autoInvoke: false,
    },
    inlineFields: ['description', 'skillName', 'loadFull', 'autoInvoke'],
    configSchema: {
      type: 'object',
      required: ['skillName'],
      properties: {
        skillName: { type: 'string' },
        loadFull: { type: 'boolean', default: false },
        autoInvoke: { type: 'boolean', default: false },
        triggers: { type: 'array', items: { type: 'string' } },
      },
    },
    phase1Simulation: 'SKILL_LOADER_LOG',
    phase2Executor: 'SkillLoaderNode',
    canFail: true,
  },
  'memory-manager': {
    type: 'memory-manager',
    category: 'tool',
    label: 'Memory Manager',
    description: 'Manages persistent memory (AGENTS.md) across sessions',
    icon: 'Database',
    color: '#06B6D4',
    ports: NODE_PORTS['memory-manager'],
    defaultConfig: {
      description: 'Manages persistent memory (AGENTS.md) across sessions',
      operation: 'load',
      autoSaveIntervalMs: 60000,
    },
    inlineFields: ['description', 'operation', 'autoSaveIntervalMs'],
    configSchema: {
      type: 'object',
      required: ['operation'],
      properties: {
        operation: {
          type: 'string',
          enum: ['load', 'save', 'update', 'summarize', 'offload', 'clear'],
        },
        content: { type: 'string' },
        section: { type: 'string' },
        threshold: { type: 'number', minimum: 0, maximum: 1, default: 0.8 },
        autoSaveIntervalMs: { type: 'integer', minimum: 1000, default: 60000 },
      },
    },
    phase1Simulation: 'MEMORY_MANAGER_LOG',
    phase2Executor: 'MemoryManagerNode',
    canFail: true,
  },
  'context-manager': {
    type: 'context-manager',
    category: 'tool',
    label: 'Context Manager',
    description: 'Builds repo map, compresses history, isolates subagent context',
    icon: 'GitBranch',
    color: '#10B981',
    ports: NODE_PORTS['context-manager'],
    defaultConfig: {
      description: 'Builds repo map, compresses history, isolates subagent context',
      operation: 'build_repo_map',
      includeTests: false,
      compressionRatio: 0.4,
      appendPosition: 'none',
    },
    inlineFields: [
      'description',
      'operation',
      'includeTests',
      'compressionRatio',
      'appendPosition',
    ],
    configSchema: {
      type: 'object',
      required: ['operation'],
      properties: {
        operation: {
          type: 'string',
          enum: [
            'build_repo_map',
            'compress_history',
            'isolate_subagent',
            'get_symbols',
            'get_dependencies',
          ],
        },
        includeTests: { type: 'boolean', default: false },
        maxSymbols: { type: 'integer', minimum: 10, default: 500 },
        compressionRatio: { type: 'number', minimum: 0.1, maximum: 0.9, default: 0.4 },
        targetNodeId: { type: 'string' },
        appendPosition: { type: 'string', enum: ['none', 'start', 'end'], default: 'none' },
      },
    },
    phase1Simulation: 'CONTEXT_MANAGER_LOG',
    phase2Executor: 'ContextManagerNode',
    canFail: true,
  },
  'human-in-the-loop': {
    type: 'human-in-the-loop',
    category: 'control',
    label: 'Human in the Loop',
    description: 'Requires human approval for sensitive operations',
    icon: 'ShieldAlert',
    color: '#F59E0B',
    ports: NODE_PORTS['human-in-the-loop'],
    defaultConfig: {
      description: 'Requires human approval for sensitive operations',
      requireApprovalFor: ['write', 'execute', 'delete'],
      approvalTimeout: 300,
      approvalFallback: 'fail',
      timeoutMs: 300000,
      timeoutAction: 'deny',
      allowModify: true,
    },
    inlineFields: ['description', 'requireApprovalFor', 'approvalTimeout', 'approvalFallback'],
    configSchema: {
      type: 'object',
      required: ['requireApprovalFor'],
      properties: {
        requireApprovalFor: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['read', 'write', 'execute', 'delete', 'network', 'expensive_api'],
          },
        },
        operation: { type: 'string' },
        details: { type: 'object' },
        // Spec-compliant config (FR-009, FR-016)
        approvalTimeout: { type: 'integer', minimum: 1, default: 300, description: 'Approval timeout in seconds' },
        approvalFallback: { type: 'string', enum: ['retry', 'skip', 'fail'], default: 'fail', description: 'Action on timeout: retry node, skip node, or fail graph' },
        // Legacy config names (backward compatibility)
        timeoutMs: { type: 'integer', minimum: 1000, default: 300000 },
        timeoutAction: { type: 'string', enum: ['approve', 'deny', 'escalate'], default: 'deny' },
        allowModify: { type: 'boolean', default: true },
      },
    },
    phase1Simulation: 'HUMAN_IN_THE_LOOP_LOG',
    phase2Executor: 'HumanInTheLoopNode',
    canFail: true,
  },
  'text-input': {
    type: 'text-input',
    category: 'io',
    label: 'Text Input',
    description: 'Emits a single editable text value; no inputs',
    icon: 'Type',
    color: '#0EA5E9',
    ports: NODE_PORTS['text-input'],
    defaultConfig: {
      description: 'Emits a single editable text value',
      text: '',
    },
    inlineFields: ['text'],
    configSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', default: '' },
      },
    },
    phase1Simulation: 'TEXT_INPUT_LOG',
    phase2Executor: 'TextInputNode',
    canFail: false,
  },
  'text-append': {
    type: 'text-append',
    category: 'control',
    label: 'Text Append',
    description: 'Joins two string inputs as first + separator + second',
    icon: 'Plus',
    color: '#0EA5E9',
    ports: NODE_PORTS['text-append'],
    defaultConfig: {
      description: 'Joins two string inputs as first + separator + second',
      separator: '',
    },
    inlineFields: ['separator'],
    configSchema: {
      type: 'object',
      properties: {
        separator: { type: 'string', default: '' },
      },
    },
    phase1Simulation: 'TEXT_APPEND_LOG',
    phase2Executor: 'AppendNode',
    canFail: false,
  },
  'array-fanout': {
    type: 'array-fanout',
    category: 'control',
    label: 'Array Fan-out',
    description: 'Runs a tagged subgraph once per array element and aggregates the results',
    icon: 'Split',
    color: '#8B5CF6',
    ports: NODE_PORTS['array-fanout'],
    defaultConfig: {
      description: 'Runs a tagged subgraph once per array element',
      itemType: 'any',
      maxConcurrency: 4,
      stopOnFirstError: false,
      groupName: '',
    },
    inlineFields: ['groupName', 'itemType', 'maxConcurrency', 'stopOnFirstError'],
    configSchema: {
      type: 'object',
      required: ['itemType', 'maxConcurrency', 'stopOnFirstError'],
      properties: {
        groupName: {
          type: 'string',
          description:
            'Unique fan-out group name used by the item binding and auto-tagging; derived when empty',
        },
        itemType: {
          type: 'string',
          enum: ['string', 'number', 'object', 'array', 'any'],
          default: 'any',
        },
        maxConcurrency: { type: 'integer', minimum: 1, default: 4 },
        stopOnFirstError: { type: 'boolean', default: false },
      },
    },
    phase1Simulation: 'ARRAY_FANOUT_LOG',
    phase2Executor: 'FanoutNode',
    canFail: true,
  },
  // The three lossy/redundant converters are disabled (FR-051) and absent from
  // the registry and palette. Only the retained converters are enabled.
  'string-to-object': {
    type: 'string-to-object',
    category: 'control',
    label: 'String → Object',
    description: 'Parses a JSON string into an object; malformed JSON fails the node',
    icon: 'Code',
    color: '#06B6D4',
    ports: NODE_PORTS['string-to-object'],
    defaultConfig: {
      description: 'String to Object converter (JSON parse)',
    },
    inlineFields: ['description'],
    configSchema: {
      type: 'object',
      properties: {
        description: { type: 'string' },
      },
    },
    phase1Simulation: 'STRING_TO_OBJECT_LOG',
    phase2Executor: 'StringToObjectNode',
    canFail: true,
  },
  'object-to-string': {
    type: 'object-to-string',
    category: 'control',
    label: 'Object → String',
    description: 'Serializes an object to a JSON string',
    icon: 'Code',
    color: '#06B6D4',
    ports: NODE_PORTS['object-to-string'],
    defaultConfig: {
      description: 'Object to String converter (JSON stringify)',
    },
    inlineFields: ['description'],
    configSchema: {
      type: 'object',
      properties: {
        description: { type: 'string' },
      },
    },
    phase1Simulation: 'OBJECT_TO_STRING_LOG',
    phase2Executor: 'ObjectToStringNode',
    canFail: true,
  },
  'object-to-array': {
    type: 'object-to-array',
    category: 'control',
    label: 'Object → Array',
    description: 'Wraps an object into an array',
    icon: 'Layout',
    color: '#06B6D4',
    ports: NODE_PORTS['object-to-array'],
    defaultConfig: {
      description: 'Object to Array converter',
    },
    inlineFields: ['description'],
    configSchema: {
      type: 'object',
      properties: {
        description: { type: 'string' },
      },
    },
    phase1Simulation: 'OBJECT_TO_ARRAY_LOG',
    phase2Executor: 'ObjectToArrayNode',
    canFail: false,
  },
};

/**
 * FR-046: the shared failure declaration is the single source of truth. The
 * literal `canFail` fields above are immediately replaced by the derived map so
 * the registry, port generation, and condition-output expansion cannot drift.
 */
for (const definition of Object.values(NODE_REGISTRY)) {
  definition.canFail = NODE_CAN_FAIL[definition.type];
}

export function isDisabledNodeType(type: string): boolean {
  return (DISABLED_NODE_TYPES as readonly string[]).includes(type);
}

export function getNodeDefinition(type: NodeType): NodeDefinition | undefined {
  if (isDisabledNodeType(type)) return undefined;
  return NODE_REGISTRY[type as EnabledNodeType];
}
