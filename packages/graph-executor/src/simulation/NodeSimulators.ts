import type {
  NodeType,
  NodeConfig,
  SimulationResult,
  NodeSimulator,
  ExecutionContext,
  VerificationConfig,
  SemifConfig,
  TextInputConfig,
  TextAppendConfig,
  ArrayFanoutConfig,
  ContextManagerConfig,
} from '@graphiteweaver/shared';
import { isErrorPayload } from '@graphiteweaver/shared';
import {
  PROMPT_ENGINEER_LOG,
  PLANNER_LOG,
  REASONER_LOG,
  CODER_LOG,
  VERIFICATION_FIRST_FAIL,
  VERIFICATION_VERIFIED,
  FILE_GETTER_LOG,
  USER_INTERACTION_LOG,
  MANIPULATE_LOG,
  BUILD_RUN_LOG,
  TASK_PLANNER_LOG,
  SUBAGENT_REPORT_LOG,
  SUBAGENT_SPAWNER_LOG,
  SKILL_LOADER_FRONTMATTER_LOG,
  SKILL_LOADER_FULL_LOG,
  MEMORY_MANAGER_LOAD_LOG,
  MEMORY_MANAGER_UPDATE_LOG,
  MEMORY_MANAGER_OFFLOAD_LOG,
  CONTEXT_MANAGER_REPO_MAP_LOG,
  CONTEXT_MANAGER_COMPRESS_LOG,
  CONTEXT_MANAGER_ISOLATE_LOG,
  HUMAN_IN_THE_LOOP_AWAITING,
  HUMAN_IN_THE_LOOP_APPROVED,
  HUMAN_IN_THE_LOOP_DENIED,
  STRING_TO_NUMBER_LOG,
  NUMBER_TO_STRING_LOG,
  STRING_TO_OBJECT_LOG,
  OBJECT_TO_STRING_LOG,
  OBJECT_TO_ARRAY_LOG,
  ARRAY_TO_OBJECT_LOG,
  SEMIF_DECISION_LOG,
  SEMIF_DECISION_LOW_CONFIDENCE,
  SEMIF_DECISION_UNAVAILABLE,
} from './SimulationStrings.js';

/**
 * NodeSimulators implements the deterministic Phase 1 simulators.
 *
 * Per-run state is stored in ExecutionContext to avoid cross-run contamination
 * (T556: use per-run call count in execution context, not class/module variable).
 */

// Per-run state keys
const VERIFICATION_CALL_COUNT_KEY = '__verification_call_count';
const SEMIF_CALL_COUNT_KEY = '__semif_call_count';
const HITL_CALL_COUNT_KEY = '__hitl_call_count';
const SKILL_LOADER_CALL_COUNT_KEY = '__skill_loader_call_count';
const FANOUT_SEED_KEY = '__fanout_seed';

function getRunState(context: ExecutionContext | undefined, key: string): number {
  if (!context) return 0;
  const state = (context as any)[key];
  if (typeof state === 'number') return state;
  // If state is not initialized but we have a fanout seed, use it as initial value
  const seed = (context as any)[FANOUT_SEED_KEY];
  if (typeof seed === 'number') return seed;
  return 0;
}

function setRunState(context: ExecutionContext | undefined, key: string, value: number): void {
  if (!context) return;
  (context as any)[key] = value;
}

export function resetSimulatorState(context?: ExecutionContext): void {
  if (context) {
    delete (context as any)[VERIFICATION_CALL_COUNT_KEY];
    delete (context as any)[SEMIF_CALL_COUNT_KEY];
    delete (context as any)[HITL_CALL_COUNT_KEY];
    delete (context as any)[SKILL_LOADER_CALL_COUNT_KEY];
    delete (context as any)[FANOUT_SEED_KEY];
  }
}

/**
 * FR-051: the disabled converters keep their implementations behind this flag
 * so they can be re-enabled later.
 */
export const DISABLED_NODE_IMPLEMENTATIONS_ENABLED = false;

/**
 * Deterministic Phase 1 verification selection (FR-070): selects exactly one
 * option. When a correct option is configured, odd calls select an incorrect
 * option and even calls select the correct one, mirroring the historical
 * verify-then-pass cadence. No model is called.
 */
function simulateVerification(
  inputs: Record<string, unknown>,
  config: NodeConfig,
  context?: ExecutionContext
): SimulationResult {
  const count = getRunState(context, VERIFICATION_CALL_COUNT_KEY) + 1;
  setRunState(context, VERIFICATION_CALL_COUNT_KEY, count);

  const vconfig = config as unknown as VerificationConfig;
  const options = vconfig.question?.options ?? [];
  const correctOption = vconfig.correctOptionId
    ? options.find(option => option.id === vconfig.correctOptionId)
    : undefined;

  let selectedOption = options[0];
  if (correctOption && options.length > 1) {
    const passRun = count % 2 === 0;
    selectedOption = passRun
      ? correctOption
      : (options.find(option => option.id !== correctOption.id) ?? options[0]);
  }

  const selectedOptionId = selectedOption?.id ?? '';
  const selectedAnswer = selectedOption?.label ?? '';
  const confidence = correctOption && selectedOptionId === correctOption.id ? 100 : 0;
  const hasScore = Boolean(correctOption && selectedOption);
  const ratio = hasScore ? (selectedOptionId === correctOption!.id ? 1 : 0) : undefined;
  const threshold = typeof vconfig.threshold === 'number' ? vconfig.threshold : 0;
  const passed = ratio !== undefined ? ratio >= threshold : undefined;
  const minConfidence = typeof vconfig.minConfidence === 'number' ? vconfig.minConfidence : 0;

  // FR-068: pass the received input through, annotated with the selection.
  const received = inputs.errors ?? inputs.context ?? inputs;
  const annotation = {
    selectedOptionId,
    selectedAnswer,
    confidence,
  };
  const annotatedRecord = isErrorPayload(received)
    ? { ...received, ...annotation }
    : { input: received, ...annotation };

  const outputValues: Record<string, unknown> = {
    confidence,
  };
  if (selectedOption) {
    outputValues[selectedOption.id] = annotatedRecord;
  }

  const extraLogMessages: string[] = [
    `Verification simulated: question "${vconfig.question?.prompt ?? '(none)'}" -> option "${selectedAnswer}"`,
  ];

  if (!hasScore) {
    // FR-073: no score exists, so success/failure stay silent.
    outputValues.error = {
      nodeId: '',
      message: 'No correct option is configured',
      timestamp: Date.now(),
      cause: 'missing-correct-option',
      details: { selectedOptionId, confidence },
    };
    outputValues.always = outputValues.error;
    return {
      outputValues,
      logMessage: VERIFICATION_FIRST_FAIL,
      extraLogMessages,
      delayMs: 100,
    };
  }

  if (passed) {
    outputValues.success = annotatedRecord;
  } else {
    outputValues.failure = {
      nodeId: '',
      message: `Correct-answer ratio ${ratio} is below the threshold ${threshold}`,
      timestamp: Date.now(),
      details: { ratio, threshold, selectedOptionId },
    };
  }
  outputValues.always = annotatedRecord;

  if (minConfidence > 0 && confidence < minConfidence) {
    outputValues.error = {
      nodeId: '',
      message: `Confidence ${confidence} is below the configured minimum ${minConfidence}`,
      timestamp: Date.now(),
      cause: 'low-confidence',
      confidence,
      minConfidence,
      details: { selectedOptionId },
    };
  }

  return {
    outputValues,
    logMessage: passed ? VERIFICATION_VERIFIED : VERIFICATION_FIRST_FAIL,
    extraLogMessages,
    delayMs: 100,
  };
}

/**
 * FR-086/FR-087/FR-088: deterministic SemIf Decision routing.
 *
 * Selects exactly one option, emits the incoming payload on that option's
 * handle, emits `confidence` and `always`, and never emits correctness
 * success/failure. Low confidence emits `error` (`low-confidence`) but still
 * routes; unavailable/invalid input marks the node failed with no option route
 * so it enters the fan-out failure aggregate.
 */
function simulateSemif(
  inputs: Record<string, unknown>,
  config: NodeConfig,
  context?: ExecutionContext
): SimulationResult {
  const count = getRunState(context, SEMIF_CALL_COUNT_KEY) + 1;
  setRunState(context, SEMIF_CALL_COUNT_KEY, count);

  const sconfig = config as unknown as SemifConfig;
  const options = sconfig.question?.options ?? [];
  const received = inputs.errors ?? inputs.context ?? inputs;
  const forcedStatus = inputs.semif_status;
  const requested =
    typeof inputs.semif_answer === 'string'
      ? (inputs.semif_answer as string)
      : typeof inputs.answer === 'string'
        ? (inputs.answer as string)
        : undefined;
  const selected =
    requested !== undefined
      ? options.find(option => option.id === requested || option.label === requested)
      : options[0];

  const fail = (
    cause: 'semif-unavailable' | 'invalid-answer',
    message: string
  ): SimulationResult => {
    const error = {
      nodeId: '',
      message,
      timestamp: Date.now(),
      cause,
      details: { cause, requested, options: options.map(option => option.id) },
    } as Record<string, unknown>;
    return {
      outputValues: { error, always: error },
      status: 'failed',
      errorMessage: message,
      errorDetails: { cause },
      logMessage: SEMIF_DECISION_UNAVAILABLE,
      delayMs: 50,
    };
  };

  if (forcedStatus === 'unavailable') {
    return fail('semif-unavailable', 'SemIf decision model is unavailable');
  }
  if (forcedStatus === 'invalid' || options.length === 0) {
    return fail('invalid-answer', 'SemIf returned no valid configured option');
  }
  if (!selected) {
    return fail(
      'invalid-answer',
      `SemIf returned '${requested}' which is not one of the configured options`
    );
  }

  const requestedConfidence = inputs.semif_confidence ?? inputs.confidence;
  const confidence =
    typeof requestedConfidence === 'number' &&
    requestedConfidence >= 0 &&
    requestedConfidence <= 100
      ? requestedConfidence
      : 100;
  const minConfidence = typeof sconfig.minConfidence === 'number' ? sconfig.minConfidence : 0;

  const annotation = {
    selectedOptionId: selected.id,
    selectedAnswer: selected.label,
    confidence,
    simulated: true,
  };
  const annotatedRecord = isErrorPayload(received)
    ? { ...received, semif: annotation }
    : { input: received, semif: annotation };

  const outputValues: Record<string, unknown> = {
    [selected.id]: annotatedRecord,
    confidence,
    always: annotatedRecord,
  };

  const lowConfidence = minConfidence > 0 && confidence < minConfidence;
  if (lowConfidence) {
    outputValues.error = {
      nodeId: '',
      message: `Confidence ${confidence} is below the configured minimum ${minConfidence}`,
      timestamp: Date.now(),
      cause: 'low-confidence',
      confidence,
      minConfidence,
      details: { selectedOptionId: selected.id },
    };
  }

  return {
    outputValues,
    logMessage: lowConfidence ? SEMIF_DECISION_LOW_CONFIDENCE : SEMIF_DECISION_LOG,
    extraLogMessages: [
      `SemIf decision simulated: question "${sconfig.question?.prompt ?? '(none)'}" -> option "${selected.label}" (confidence ${confidence})`,
    ],
    delayMs: 50,
  };
}

function applyAppendPosition(
  result: Record<string, unknown>,
  config: ContextManagerConfig,
  query: unknown
): Record<string, unknown> {
  const position = config.appendPosition ?? 'none';
  if (position === 'none' || typeof query !== 'string' || query.length === 0) return result;
  const text =
    typeof result.context === 'string' ? result.context : JSON.stringify(result.context ?? result);
  return {
    ...result,
    context: position === 'start' ? `${query}\n${text}` : `${text}\n${query}`,
    appendPosition: position,
  };
}

const ENABLED_SIMULATORS: Array<[NodeType, NodeSimulator]> = [
  [
    'prompt-engineer',
    (inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => ({
      outputValues: { task: inputs.prompt || 'Clarified task from user prompt' },
      logMessage: PROMPT_ENGINEER_LOG,
      delayMs: 100,
    }),
  ],
  [
    'planner',
    (inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => ({
      outputValues: { plan: { steps: ['Step 1', 'Step 2', 'Step 3'], task: inputs.task } },
      logMessage: PLANNER_LOG,
      delayMs: 150,
    }),
  ],
  [
    'reasoner',
    (inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => ({
      outputValues: { reasoning: `Analysis for: ${inputs.task}`, context: inputs.context },
      logMessage: REASONER_LOG,
      delayMs: 200,
    }),
  ],
  [
    'coder',
    (_inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => ({
      outputValues: {
        files: [{ path: 'matrix.py', operation: 'write_file', content: 'class Matrix...' }],
      },
      logMessage: CODER_LOG,
      delayMs: 300,
    }),
  ],
  ['verification', simulateVerification],
  ['semif', simulateSemif],
  [
    'file-getter',
    (inputs: Record<string, unknown>, config: NodeConfig): SimulationResult => {
      const operation = (config as any).operation || 'read_file';
      const path = inputs.path || (config as any).path || 'unknown';
      return {
        outputValues: { content: `Content of ${path}` },
        logMessage: `${FILE_GETTER_LOG} ${operation} ${path}`,
        delayMs: 50,
      };
    },
  ],
  [
    'user-interaction',
    (inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => ({
      outputValues: { response: inputs.prompt || 'User response' },
      logMessage: USER_INTERACTION_LOG,
      delayMs: 1000, // Simulate user thinking time
    }),
  ],
  [
    'manipulate',
    (inputs: Record<string, unknown>, config: NodeConfig): SimulationResult => {
      const operation = (config as any).operation || 'write_file';
      let path = inputs.path || (config as any).path;
      if (!path && Array.isArray(inputs.files)) {
        const fromCoder = (inputs.files as Array<{ path?: string }>).find(file => file?.path);
        path = fromCoder?.path;
      }
      path = path || 'unknown';
      return {
        outputValues: { result: { success: true, path, operation } },
        logMessage: `${MANIPULATE_LOG} ${operation} ${path}`,
        delayMs: 100,
      };
    },
  ],
  [
    'build-run',
    (_inputs: Record<string, unknown>, config: NodeConfig): SimulationResult => {
      const command = (config as any).command || 'npm test';
      return {
        outputValues: { stdout: 'Tests passed', stderr: '', exitCode: 0 },
        logMessage: `${BUILD_RUN_LOG}: ${command}`,
        delayMs: 500,
      };
    },
  ],
  [
    'task-planner',
    (inputs: Record<string, unknown>, config: NodeConfig): SimulationResult => {
      const operation = (config as any).operation || 'list';
      const tasks = Array.isArray(inputs.tasks)
        ? inputs.tasks
        : Array.isArray((config as any).tasks)
          ? (config as any).tasks
          : [];
      return {
        outputValues: { tasks },
        logMessage: `${TASK_PLANNER_LOG}: ${operation}`,
        delayMs: 50,
      };
    },
  ],
  [
    'subagent-spawner',
    (_inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => ({
      outputValues: { report: 'Subagent completed task successfully' },
      logMessage: SUBAGENT_SPAWNER_LOG,
      delayMs: 1000,
      extraLogMessages: [SUBAGENT_REPORT_LOG],
    }),
  ],
  [
    'skill-loader',
    (
      inputs: Record<string, unknown>,
      config: NodeConfig,
      context?: ExecutionContext
    ): SimulationResult => {
      const count = getRunState(context, SKILL_LOADER_CALL_COUNT_KEY) + 1;
      setRunState(context, SKILL_LOADER_CALL_COUNT_KEY, count);
      const loadFull = (config as any).loadFull || false;
      const skillName = inputs.skillName || (config as any).skillName || 'unknown';
      return {
        outputValues: {
          skill: { name: skillName, content: loadFull ? 'Full content' : 'Frontmatter only' },
        },
        logMessage: loadFull
          ? SKILL_LOADER_FULL_LOG.replace('python-oop', skillName)
          : SKILL_LOADER_FRONTMATTER_LOG.replace('python-oop', skillName),
        delayMs: 100,
      };
    },
  ],
  [
    'memory-manager',
    (_inputs: Record<string, unknown>, config: NodeConfig): SimulationResult => {
      const operation = (config as any).operation || 'load';
      switch (operation) {
        case 'load':
          return {
            outputValues: { memory: 'AGENTS.md content' },
            logMessage: MEMORY_MANAGER_LOAD_LOG,
            delayMs: 50,
          };
        case 'update':
          return {
            outputValues: { memory: 'Updated AGENTS.md' },
            logMessage: MEMORY_MANAGER_UPDATE_LOG,
            delayMs: 50,
          };
        case 'offload':
          return {
            outputValues: { memory: 'Offloaded context' },
            logMessage: MEMORY_MANAGER_OFFLOAD_LOG,
            delayMs: 50,
          };
        default:
          return { outputValues: { memory: '' }, logMessage: MEMORY_MANAGER_LOAD_LOG, delayMs: 50 };
      }
    },
  ],
  [
    'context-manager',
    (inputs: Record<string, unknown>, config: NodeConfig): SimulationResult => {
      const operation = (config as any).operation || 'build_repo_map';
      const managerConfig = config as unknown as ContextManagerConfig;
      let result: Record<string, unknown>;
      let logMessage: string;
      let delayMs: number;
      switch (operation) {
        case 'build_repo_map':
          result = { repoMap: { symbols: 247 } };
          logMessage = CONTEXT_MANAGER_REPO_MAP_LOG;
          delayMs = 200;
          break;
        case 'compress_history':
          result = { compressedHistory: 'Compressed to 40%' };
          logMessage = CONTEXT_MANAGER_COMPRESS_LOG;
          delayMs = 100;
          break;
        case 'isolate_subagent':
          result = { isolatedContext: {} };
          logMessage = CONTEXT_MANAGER_ISOLATE_LOG;
          delayMs = 50;
          break;
        default:
          result = { context: {} };
          logMessage = CONTEXT_MANAGER_REPO_MAP_LOG;
          delayMs = 200;
      }
      return {
        outputValues: applyAppendPosition(result, managerConfig, inputs.query),
        logMessage,
        delayMs,
      };
    },
  ],
  [
    'human-in-the-loop',
    (
      _inputs: Record<string, unknown>,
      _config: NodeConfig,
      context?: ExecutionContext
    ): SimulationResult => {
      const count = getRunState(context, HITL_CALL_COUNT_KEY) + 1;
      setRunState(context, HITL_CALL_COUNT_KEY, count);
      const callMod = count % 3;
      if (callMod === 1) {
        return {
          outputValues: { decision: { approved: false } },
          logMessage: HUMAN_IN_THE_LOOP_AWAITING,
          delayMs: 5000,
        };
      } else if (callMod === 2) {
        return {
          outputValues: { decision: { approved: true } },
          logMessage: HUMAN_IN_THE_LOOP_APPROVED,
          delayMs: 100,
        };
      } else {
        return {
          outputValues: { decision: { approved: false } },
          logMessage: HUMAN_IN_THE_LOOP_DENIED,
          delayMs: 100,
        };
      }
    },
  ],
  [
    'text-input',
    (_inputs: Record<string, unknown>, config: NodeConfig): SimulationResult => {
      const text = (config as unknown as TextInputConfig).text ?? '';
      return {
        outputValues: { text: String(text) },
        logMessage: `Text input: ${String(text)}`,
        delayMs: 20,
      };
    },
  ],
  [
    'text-append',
    (inputs: Record<string, unknown>, config: NodeConfig): SimulationResult => {
      const first = inputs.first === undefined ? '' : String(inputs.first);
      const second = inputs.second === undefined ? '' : String(inputs.second);
      const separator = (config as unknown as TextAppendConfig).separator ?? '';
      const text = `${first}${separator}${second}`;
      return {
        outputValues: { text },
        logMessage: `Text append: ${text}`,
        delayMs: 20,
      };
    },
  ],
  [
    'array-fanout',
    (inputs: Record<string, unknown>, config: NodeConfig): SimulationResult => {
      const items = Array.isArray(inputs.items) ? inputs.items : [];
      const fanoutConfig = config as unknown as Partial<ArrayFanoutConfig>;
      // Standalone simulation without a tagged group: identity per element.
      const results = items.map((item, index) => ({ index, item }));
      const errors: unknown[] = [];
      return {
        outputValues: {
          success: results,
          failure: errors,
          always: {
            results,
            errors,
            succeeded: results.length,
            failed: 0,
            total: items.length,
          },
        },
        logMessage: `Array fan-out: ${items.length} element(s), maxConcurrency ${
          fanoutConfig.maxConcurrency ?? 4
        }`,
        delayMs: 50,
      };
    },
  ],
  [
    'string-to-object',
    (inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => {
      const input = inputs.input;
      const text = typeof input === 'string' ? input : input === undefined ? '' : String(input);
      try {
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Parsed JSON is not an object');
        }
        return {
          outputValues: { output: parsed },
          logMessage: STRING_TO_OBJECT_LOG,
          delayMs: 50,
        };
      } catch (error) {
        // FR-050/SC-018: malformed JSON fails the node with a structured error
        // on its failure output; it is never thrown.
        return {
          outputValues: {},
          logMessage: `${STRING_TO_OBJECT_LOG} failed: invalid JSON`,
          status: 'failed',
          errorMessage: `String → Object failed: ${(error as Error).message}`,
          errorDetails: { input: text },
          delayMs: 50,
        };
      }
    },
  ],
  [
    'object-to-string',
    (_inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => ({
      outputValues: { output: JSON.stringify(_inputs.input) },
      logMessage: OBJECT_TO_STRING_LOG,
      delayMs: 50,
    }),
  ],
  [
    'object-to-array',
    (_inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => ({
      outputValues: { output: [_inputs.input] },
      logMessage: OBJECT_TO_ARRAY_LOG,
      delayMs: 50,
    }),
  ],
];

/**
 * Retained implementations of the disabled converters (FR-051). They are not
 * registered unless DISABLED_NODE_IMPLEMENTATIONS_ENABLED is turned on.
 */
const DISABLED_SIMULATORS: Array<[NodeType, NodeSimulator]> = [
  [
    'string-to-number',
    (inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => ({
      outputValues: { output: Number(inputs.input) || 0 },
      logMessage: STRING_TO_NUMBER_LOG,
      delayMs: 50,
    }),
  ],
  [
    'number-to-string',
    (inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => ({
      outputValues: { output: String(inputs.input) },
      logMessage: NUMBER_TO_STRING_LOG,
      delayMs: 50,
    }),
  ],
  [
    'array-to-object',
    (inputs: Record<string, unknown>, _config: NodeConfig): SimulationResult => {
      const arr = inputs.input as unknown[];
      return {
        outputValues: { output: arr[0] ?? {} },
        logMessage: ARRAY_TO_OBJECT_LOG,
        delayMs: 50,
      };
    },
  ],
];

export const NodeSimulators: Map<NodeType, NodeSimulator> = new Map([
  ...ENABLED_SIMULATORS,
  ...(DISABLED_NODE_IMPLEMENTATIONS_ENABLED ? DISABLED_SIMULATORS : []),
]);
