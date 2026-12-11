import type {
  GraphDefinition,
  GraphNode,
  GraphEdge,
  ExecutionContext,
  ProtocolMessage,
  NodeType,
} from '@graphiteweaver/shared';
import { GraphExecutor } from '../engine/GraphExecutor.js';
import { HistoryFolder } from '../simulation/HistoryFolder.js';
import { FanoutExpander } from '../engine/FanoutExpander.js';
import type { FanoutElementOutcome } from '../engine/FanoutExpander.js';

export interface RunReportOptions {
  /** Output file path for the report */
  outputPath?: string;
  /** Whether to include full context in report */
  includeFullContext?: boolean;
  /** Random seed for reproducible runs (optional) */
  randomSeed?: number;
  /** Simulation config per node type */
  simulationConfig?: SimulationConfig;
  /** Maximum log entries to keep in memory (0 = unlimited) */
  maxLogEntries?: number;
}

export interface SimulationConfig {
  /** Per-node-type simulation configuration */
  nodeTypes: Record<string, NodeSimulationConfig>;
  /** Global random seed for reproducibility */
  seed?: number;
}

export interface NodeSimulationConfig {
  /** For semif: probability of selecting each option (key = option id, value = probability 0-1) */
  optionProbabilities?: Record<string, number>;
  /** For verification: failure probability (0-1) */
  failureRate?: number;
  /** For verification: fail N times before passing */
  failTimesBeforePass?: number;
  /** For any node: custom simulator function name */
  customSimulator?: string;
}

export interface RunLogEntry {
  timestamp: number;
  phase:
    | 'START'
    | 'NODE_START'
    | 'NODE_COMPLETED'
    | 'NODE_FAILED'
    | 'EDGE_TRAVERSED'
    | 'LOOP_TRAVERSAL'
    | 'FANOUT_EXPANSION'
    | 'CHECKPOINT'
    | 'END';
  nodeId?: string;
  nodeType?: string;
  message: string;
  contextSnapshot?: Record<string, unknown>;
  outputValues?: Record<string, unknown>;
  edgeInfo?: { source: string; target: string; handle: string; loop?: boolean };
  metadata?: Record<string, unknown>;
}

export interface RunReport {
  runId: string;
  graphId: string;
  graphName: string;
  startTime: number;
  endTime?: number;
  duration?: number;
  status: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'STOPPED';
  finalStatus: string;
  nodes: Map<string, NodeExecutionSummary>;
  logEntries: RunLogEntry[];
  finalContext: Record<string, unknown>;
  stats: RunStats;
}

export interface NodeExecutionSummary {
  nodeId: string;
  nodeType: string;
  executions: number;
  lastStatus: 'idle' | 'running' | 'completed' | 'failed' | 'skipped';
  totalDuration: number;
  firstStartTime?: number;
  lastEndTime?: number;
  outputs: Map<string, unknown>;
  contextUsed: string[];
  errors: string[];
}

export interface RunStats {
  totalNodes: number;
  completedNodes: number;
  failedNodes: number;
  totalEdges: number;
  loopTraversals: number;
  fanoutExpansions: number;
  totalDuration: number;
  totalLogEntries: number;
}

export interface ReportingExecutorResult {
  messages: ProtocolMessage[];
  report: string;
}

/**
 * Comprehensive Run Reporter - tracks execution, generates human-readable reports
 * Wraps GraphExecutor to capture all events and generate detailed reports
 */
export class RunReporter {
  private runId: string;
  private graph: GraphDefinition;
  private options: RunReportOptions;
  private logEntries: RunLogEntry[] = [];
  private nodeSummaries: Map<string, NodeExecutionSummary> = new Map();
  private contextHistory: Array<{ timestamp: number; context: Record<string, unknown> }> = [];
  private random: () => number;
  private simulationConfig: SimulationConfig;
  private semifCallCounts: Map<string, number> = new Map();
  private verificationCallCounts: Map<string, number> = new Map();
  private fanoutExpansions = 0;
  private loopTraversals = 0;
  private startTime: number;
  private endTime?: number;
  private status: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'STOPPED' = 'RUNNING';
  private currentPhase: string = 'INIT';
  private finalContext: Record<string, unknown> = {};
  private stats!: RunStats;

  constructor(graph: GraphDefinition, options: RunReportOptions = {}) {
    this.graph = graph;
    this.options = options;
    this.runId = options.randomSeed
      ? `run-${options.randomSeed}-${Date.now()}`
      : `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.startTime = Date.now();
    this.simulationConfig = options.simulationConfig || this.getDefaultSimulationConfig();
    this.random = this.createRandom(options.randomSeed);
  }

  private getDefaultSimulationConfig(): SimulationConfig {
    return {
      seed: undefined,
      nodeTypes: {
        reasoner: { failureRate: 0.1 },
        coder: { failureRate: 0.15 },
        verification: { failTimesBeforePass: 2, failureRate: 0.3 },
        semif: { optionProbabilities: {} }, // Will be populated from node config
        'file-getter': { failureRate: 0.05 },
        'build-run': { failureRate: 0.1 },
        'task-planner': { failureRate: 0.05 },
        'subagent-spawner': { failureRate: 0.1 },
        'skill-loader': { failureRate: 0.05 },
        'memory-manager': { failureRate: 0.05 },
        'context-manager': { failureRate: 0.05 },
        'user-interaction': { failureRate: 0.1 },
        manipulate: { failureRate: 0.1 },
        'human-in-the-loop': { failureRate: 0.1 },
        'text-input': { failureRate: 0 },
        'text-append': { failureRate: 0 },
        'array-fanout': { failureRate: 0 },
        'string-to-object': { failureRate: 0.2 },
        'object-to-string': { failureRate: 0 },
        'object-to-array': { failureRate: 0 },
      },
    };
  }

  private createRandom(seed?: number): () => number {
    let seedValue = seed ?? Math.floor(Math.random() * 0x100000000);
    return () => {
      // xorshift32
      seedValue ^= seedValue << 13;
      seedValue ^= seedValue >>> 17;
      seedValue ^= seedValue << 5;
      return (seedValue >>> 0) / 0x100000000;
    };
  }

  /**
   * Initialize the reporter with graph
   */
  initialize(graph: GraphDefinition): void {
    this.log('START', {
      message: `Run started: ${this.runId}`,
      metadata: {
        graphId: graph.id,
        graphName: graph.name,
        nodeCount: graph.nodes.length,
        edgeCount: graph.edges.length,
        entryPoints: graph.metadata?.entryPoints,
      },
    });
  }

  /**
   * Log an event
   */
  log(
    phase: RunLogEntry['phase'],
    options: {
      nodeId?: string;
      nodeType?: string;
      message?: string;
      contextSnapshot?: Record<string, unknown>;
      outputValues?: Record<string, unknown>;
      edgeInfo?: { source: string; target: string; handle: string; loop?: boolean };
      metadata?: Record<string, unknown>;
    }
  ): void {
    const entry: RunLogEntry = {
      timestamp: Date.now(),
      phase,
      nodeId: options.nodeId,
      nodeType: options.nodeType,
      message: options.message || '',
      contextSnapshot: options.contextSnapshot,
      outputValues: options.outputValues,
      edgeInfo: options.edgeInfo,
      metadata: options.metadata,
    };
    this.logEntries.push(entry);
  }

  /**
   * Record node execution start
   */
  recordNodeStart(
    nodeId: string,
    nodeType: string,
    contextSnapshot?: Record<string, unknown>
  ): void {
    let summary = this.nodeSummaries.get(nodeId);
    if (!summary) {
      summary = {
        nodeId,
        nodeType,
        executions: 0,
        lastStatus: 'idle',
        totalDuration: 0,
        outputs: new Map(),
        contextUsed: [],
        errors: [],
      };
      this.nodeSummaries.set(nodeId, summary);
    }
    summary.executions++;
    summary.lastStatus = 'running';
    if (!summary.firstStartTime) summary.firstStartTime = Date.now();

    this.log('NODE_START', {
      nodeId,
      nodeType,
      message: 'Node started',
      contextSnapshot,
      metadata: { nodeType },
    });
  }

  /**
   * Record node completion
   */
  recordNodeComplete(
    nodeId: string,
    nodeType: string,
    outputValues: Record<string, unknown>,
    duration: number,
    contextSnapshot?: Record<string, unknown>
  ): void {
    let summary = this.nodeSummaries.get(nodeId);
    if (!summary) {
      summary = {
        nodeId,
        nodeType,
        executions: 0,
        lastStatus: 'idle',
        totalDuration: 0,
        outputs: new Map(),
        contextUsed: [],
        errors: [],
      };
      this.nodeSummaries.set(nodeId, summary);
    }
    summary.executions++;
    summary.lastStatus = 'completed';
    summary.totalDuration += duration;
    summary.lastEndTime = Date.now();
    for (const [key, value] of Object.entries(outputValues || {})) {
      summary.outputs.set(key, value);
    }

    this.log('NODE_COMPLETED', {
      nodeId,
      nodeType,
      message: `Node completed in ${duration}ms`,
      outputValues,
      metadata: { duration },
    });
  }

  /**
   * Record node failure
   */
  recordNodeFailed(nodeId: string, nodeType: string, error: Error, duration: number): void {
    let summary = this.nodeSummaries.get(nodeId);
    if (!summary) {
      summary = {
        nodeId,
        nodeType,
        executions: 0,
        lastStatus: 'idle',
        totalDuration: 0,
        outputs: new Map(),
        contextUsed: [],
        errors: [],
      };
      this.nodeSummaries.set(nodeId, summary);
    }
    summary.executions++;
    summary.lastStatus = 'failed';
    summary.totalDuration += duration;
    summary.errors.push(error.message);
    this.log('NODE_FAILED', {
      nodeId,
      nodeType,
      message: `Node failed: ${error.message}`,
      metadata: { error: error.message, duration },
    });
  }

  /**
   * Record edge traversal
   */
  recordEdgeTraversal(
    edge: {
      source: string;
      target: string;
      sourceHandle?: string;
      targetHandle?: string;
      loop?: boolean;
    },
    contextSnapshot?: Record<string, unknown>
  ): void {
    if (edge.loop) this.loopTraversals++;
    this.log('EDGE_TRAVERSED', {
      message: `Edge traversed: ${edge.source} -> ${edge.target}`,
      edgeInfo: {
        source: edge.source,
        target: edge.target,
        handle: edge.sourceHandle || '',
        loop: edge.loop || false,
      },
      contextSnapshot,
      metadata: { loop: edge.loop },
    });
  }

  /**
   * Record fan-out expansion
   */
  recordFanoutExpansion(fanoutNodeId: string, itemCount: number, groupName: string): void {
    this.fanoutExpansions++;
    this.log('FANOUT_EXPANSION', {
      message: `Fan-out expanded: ${itemCount} items`,
      metadata: { fanoutNodeId, itemCount, groupName },
    });
  }

  /**
   * Record loop traversal
   */
  recordLoopTraversal(sourceNodeId: string, targetNodeId: string, traversalCount: number): void {
    this.loopTraversals++;
    this.log('LOOP_TRAVERSAL', {
      message: `Loop traversal ${traversalCount}`,
      metadata: { source: sourceNodeId, target: targetNodeId, traversalCount },
    });
  }

  /**
   * Record checkpoint
   */
  recordCheckpoint(nodeId: string, checkpointId: string): void {
    this.log('CHECKPOINT', { nodeId, message: `Checkpoint saved: ${checkpointId}` });
  }

  /**
   * Update context history
   */
  recordContextSnapshot(context: Record<string, unknown>): void {
    this.contextHistory.push({
      timestamp: Date.now(),
      context: { ...context },
    });
  }

  /**
   * Simulate node execution with randomness (for simulation mode)
   */
  simulateNode(
    nodeType: string,
    config: Record<string, unknown>,
    inputs: Record<string, unknown>,
    nodeId: string
  ): {
    outputValues: Record<string, unknown>;
    status: 'completed' | 'failed';
    logMessage: string;
    duration: number;
    error?: Error;
  } {
    const config_ =
      this.simulationConfig.nodeTypes[nodeId] ||
      this.simulationConfig.nodeTypes[config.type as string] ||
      {};
    const startTime = Date.now();

    let outputValues: Record<string, unknown> = {};
    let status: 'completed' | 'failed' = 'completed';
    let logMessage = '';
    let error: Error | undefined;

    switch (config.type) {
      case 'prompt-engineer':
        outputValues = { task: `Clarified: ${inputs.task || 'No task provided'}` };
        logMessage = 'prompt engineer(user prompt + Q&A)';
        break;
      case 'planner':
        outputValues = { plan: { steps: ['Analyze', 'Implement', 'Test'], task: inputs.task } };
        logMessage = 'planner produced a plan';
        break;
      case 'reasoner':
        outputValues = { reasoning: `Analysis for: ${inputs.task}`, context: inputs.context };
        logMessage = 'reasoner reasoned';
        break;
      case 'coder':
        outputValues = {
          files: [{ path: 'main.py', operation: 'write', content: '# Implementation' }],
        };
        logMessage = 'coder called';
        break;
      case 'verification': {
        // Deterministic: alternate fail/pass for first N calls, then pass
        const callCount = (this.verificationCallCounts.get(nodeId) || 0) + 1;
        this.verificationCallCounts.set(nodeId, callCount);
        const failTimes = config_.failTimesBeforePass || 2;
        const isFirstCall = callCount <= failTimes;
        const passed = !isFirstCall;
        if (passed) {
          outputValues = { success: { passed: true }, confidence: 100, always: { passed: true } };
          logMessage = 'verification verified';
        } else {
          outputValues = { failure: { passed: false }, confidence: 0, always: { passed: false } };
          logMessage = `verification fail ${callCount}/${failTimes}`;
        }
        break;
      }
      case 'semif': {
        // Random option selection based on config
        const semifConfig = config as any;
        const options = semifConfig.question?.options || [];
        const optionProbabilities =
          (this.simulationConfig.nodeTypes['semif'] as any)?.optionProbabilities || {};
        const optionsWithProb = options.map((opt: any) => ({
          ...opt,
          probability: optionProbabilities[opt.id] || 1 / options.length,
        }));
        // Normalize probabilities
        const totalProb = optionsWithProb.reduce((sum: number, o: any) => sum + o.probability, 0);
        const normalized = optionsWithProb.map((o: any) => ({
          ...o,
          probability: o.probability / totalProb,
        }));

        // Select option
        const rand = this.random();
        let cumProb = 0;
        let selectedOption = optionsWithProb[0];
        for (const opt of optionsWithProb) {
          cumProb += opt.probability;
          if (rand < cumProb) {
            selectedOption = opt;
            break;
          }
        }

        const annotation = {
          selectedOptionId: selectedOption.id,
          selectedAnswer: selectedOption.label,
          confidence: 100,
          simulated: true,
        };
        const received = {}; // would be inputs.errors or inputs.context
        const record = { ...received, semif: annotation };
        outputValues = {
          [selectedOption.id]: record,
          confidence: 100,
          always: record,
        };
        logMessage = `semif: routing decision simulated (${selectedOption.id})`;
        break;
      }
      case 'text-input':
        outputValues = { text: config.text || '' };
        logMessage = `text-input: ${config.text || ''}`;
        break;
      case 'text-append':
        outputValues = {
          text:
            String(inputs.first || '') +
            String(config.separator || '') +
            String(inputs.second || ''),
        };
        logMessage = `text-append: ${outputValues.text}`;
        break;
      case 'array-fanout':
        outputValues = {
          success: [],
          failure: [],
          always: { results: [], errors: [], succeeded: 0, failed: 0, total: 0 },
        };
        logMessage = 'Array fan-out: expanded';
        break;
      case 'build-run':
        outputValues = { stdout: 'Tests passed', stderr: '', exitCode: 0 };
        logMessage = `build-run: ${config.command || 'npm test'}`;
        break;
      case 'file-getter':
        outputValues = { content: `Content of ${inputs.path || config.path || 'unknown'}` };
        logMessage = `file-getter: read ${config.operation || 'read_file'}`;
        break;
      case 'manipulate':
        outputValues = {
          result: { success: true, path: inputs.path, operation: config.operation },
        };
        logMessage = `manipulate ${config.operation || 'write'}`;
        break;
      case 'task-planner':
        outputValues = { tasks: inputs.tasks || config.tasks || [] };
        logMessage = 'task-planner updated todo';
        break;
      case 'subagent-spawner':
        outputValues = { report: 'Subagent completed task successfully' };
        logMessage = 'subagent spawned';
        break;
      case 'skill-loader':
        outputValues = {
          skill: {
            name: inputs.skillName || config.skillName,
            content: config.loadFull ? 'Full content' : 'Frontmatter only',
          },
        };
        logMessage = 'skill-loader loaded skill';
        break;
      case 'memory-manager':
        outputValues = { memory: config.content || 'AGENTS.md content' };
        logMessage = 'memory-manager loaded';
        break;
      case 'context-manager':
        outputValues = { context: { symbols: 247 } };
        logMessage = 'context-manager: repo map built';
        break;
      case 'human-in-the-loop':
        outputValues = { decision: { approved: true } };
        logMessage = 'human-in-the-loop: awaiting approval';
        break;
      default:
        outputValues = {};
        logMessage = `${config.type} executed`;
    }

    const duration = Date.now() - startTime;
    const shouldFail = this.random() < (config_.failureRate || 0);

    if (shouldFail && config.type !== 'verification' && config.type !== 'semif') {
      const error = new Error(`Simulated failure for ${config.type}`);
      return {
        outputValues: {},
        status: 'failed',
        logMessage: `Simulated failure: ${error.message}`,
        duration: Date.now() - startTime,
        error,
      };
    }

    return { outputValues, status: 'completed', logMessage, duration: Date.now() - startTime };
  }

  /**
   * Process a protocol message from GraphExecutor and record it
   */
  processMessage(message: ProtocolMessage, context?: ExecutionContext): void {
    const timestamp = Date.now();
    const type = message.type;

    // Record context snapshot if available
    if (context?.variables && this.options.includeFullContext) {
      this.recordContextSnapshot(context.variables);
    }

    // Type-safe payload access using type guards
    const payload = message.payload as Record<string, unknown>;
    const nodeId = payload.nodeId as string | undefined;
    const nodeType = payload.nodeType as string | undefined;

    switch (type) {
      case 'graph:started': {
        const graphId = payload.graphId as string | undefined;
        this.log('START', { message: `Graph started: ${graphId}`, metadata: payload });
        break;
      }
      case 'graph:completed': {
        this.status = 'COMPLETED';
        this.finalContext = (payload.finalVariables as Record<string, unknown>) || {};
        this.log('END', { message: 'Graph completed successfully', metadata: payload });
        break;
      }
      case 'graph:failed': {
        this.status = 'FAILED';
        const error = payload.error as { message: string } | undefined;
        this.log('END', { message: `Graph failed: ${error?.message}`, metadata: payload });
        break;
      }
      case 'graph:paused': {
        this.status = 'STOPPED';
        this.log('END', { message: 'Graph paused', metadata: payload });
        break;
      }
      case 'node:completed': {
        const outputValues = (payload.outputValues as Record<string, unknown>) || {};
        // Extract nodeType from executionLogEntry if available
        const executionLogEntry = payload.executionLogEntry as { nodeType?: string } | undefined;
        const actualNodeType = executionLogEntry?.nodeType || nodeType || 'unknown';
        this.recordNodeComplete(nodeId!, actualNodeType, outputValues, 0, context?.variables);
        break;
      }
      case 'node:failed': {
        const error = payload.error as { message: string } | undefined;
        // For failed nodes, nodeType might be in the payload directly
        const actualNodeType = nodeType || 'unknown';
        this.recordNodeFailed(
          nodeId!,
          actualNodeType,
          new Error(error?.message || 'Unknown error'),
          0
        );
        break;
      }
      case 'execution:log': {
        // Execution log messages - we can record these as additional info
        const logEntry = payload as {
          nodeId?: string;
          nodeType?: string;
          message?: string;
          metadata?: Record<string, unknown>;
        };
        if (logEntry?.nodeId && logEntry?.message) {
          this.log('NODE_COMPLETED', {
            nodeId: logEntry.nodeId,
            nodeType: logEntry.nodeType,
            message: logEntry.message,
            metadata: logEntry.metadata,
          });
        }
        break;
      }
      case 'execution:checkpoint': {
        this.recordCheckpoint(nodeId || '', (payload.checkpointId as string) || '');
        break;
      }
    }
  }

  /**
   * Generate final human-readable report
   */
  generateReport(): string {
    const lines: string[] = [];
    const now = Date.now();
    const duration = this.endTime ? this.endTime - this.startTime : Date.now() - this.startTime;

    lines.push('='.repeat(80));
    lines.push(`HARNESS EXECUTION REPORT`);
    lines.push('='.repeat(80));
    lines.push('');
    lines.push(`Run ID:       ${this.runId}`);
    lines.push(`Graph ID:     ${this.graph.id}`);
    lines.push(`Graph Name:   ${this.graph.name}`);
    lines.push(`Status:       ${this.status}`);
    lines.push(`Started:      ${new Date(this.startTime).toLocaleString()}`);
    lines.push(`Ended:        ${this.endTime ? new Date(this.endTime!).toLocaleString() : 'N/A'}`);
    lines.push(
      `Duration:     ${this.formatDuration(this.endTime ? this.endTime - this.startTime : Date.now() - this.startTime)}`
    );
    lines.push('');

    lines.push('-'.repeat(80));
    lines.push('EXECUTION SUMMARY');
    lines.push('-'.repeat(80));
    lines.push(`Total Nodes:        ${this.stats.totalNodes}`);
    lines.push(`Completed Nodes:    ${this.stats.completedNodes}`);
    lines.push(`Failed Nodes:       ${this.stats.failedNodes}`);
    lines.push(`Total Edges:        ${this.stats.totalEdges}`);
    lines.push(`Loop Traversals:    ${this.stats.loopTraversals}`);
    lines.push(`Fan-out Expansions: ${this.stats.fanoutExpansions}`);
    lines.push(`Total Duration:     ${this.formatDuration(this.stats.totalDuration)}`);
    lines.push(`Total Log Entries:  ${this.stats.totalLogEntries}`);
    lines.push('');

    // Fan-out summary if applicable
    const fanoutNodes = Array.from(this.nodeSummaries.entries()).filter(([, s]) =>
      s.nodeId.includes('__fanout_')
    );
    if (fanoutNodes.length > 0) {
      lines.push('');
      lines.push('-'.repeat(80));
      lines.push('FAN-OUT ELEMENTS');
      lines.push('-'.repeat(80));
      for (const [nodeId, summary] of fanoutNodes) {
        const baseId = nodeId.replace(/__fanout_\d+$/, '');
        const elementNum = nodeId.match(/__fanout_(\d+)$/)?.[1] || '?';
        const decision = summary.outputs.get('decision') as { approved?: boolean } | undefined;
        const approved = decision?.approved === true ? '✓ APPROVED' : '✗ DENIED';
        lines.push(`  Element ${elementNum} (${baseId}): ${approved}`);
      }
    }

    lines.push('-'.repeat(80));
    lines.push('NODE EXECUTION SUMMARY');
    lines.push('-'.repeat(80));

    // Group by base node (without fanout suffix)
    const baseNodes = new Map<
      string,
      { summary: NodeExecutionSummary | null; elements: NodeExecutionSummary[] }
    >();
    for (const [nodeId, summary] of this.nodeSummaries) {
      if (nodeId.includes('__fanout_')) {
        const baseId = nodeId.replace(/__fanout_\d+$/, '');
        const existing = baseNodes.get(baseId) || {
          summary: this.nodeSummaries.get(baseId) ?? null,
          elements: [],
        };
        existing.elements.push(summary);
        baseNodes.set(baseId, existing);
      } else {
        baseNodes.set(nodeId, { summary, elements: [] });
      }
    }

    for (const [baseId, { summary, elements }] of baseNodes) {
      if (summary) {
        lines.push('');
        lines.push(`  ${summary.nodeId} (${summary.nodeType})`);
        lines.push(`    Executions:     ${summary.executions}`);
        lines.push(`    Status:         ${summary.lastStatus}`);
        lines.push(`    Total Duration: ${this.formatDuration(summary.totalDuration)}`);
        if (summary.firstStartTime) {
          lines.push(`    First Start:      ${new Date(summary.firstStartTime).toLocaleString()}`);
        }
        if (summary.lastEndTime) {
          lines.push(`    Last End:         ${new Date(summary.lastEndTime).toLocaleString()}`);
        }
        if (summary.errors.length > 0) {
          lines.push(`    Errors:           ${summary.errors.join('; ')}`);
        }
        // Show key outputs (skip _success/_always/_failure duplicates)
        const keyOutputs = new Map<string, unknown>();
        for (const [key, value] of summary.outputs) {
          if (!key.endsWith('_success') && !key.endsWith('_always') && !key.endsWith('_failure')) {
            keyOutputs.set(key, value);
          }
        }
        if (keyOutputs.size > 0) {
          lines.push(`    Outputs:`);
          for (const [key, value] of keyOutputs) {
            const valStr =
              typeof value === 'object'
                ? JSON.stringify(value, null, 2)
                    .split('\n')
                    .map(l => `      ${l}`)
                    .join('\n')
                : String(value);
            lines.push(`      ${key}: ${valStr}`);
          }
        }
      } else {
        // Base node never executed (only fan-out elements ran)
        lines.push('');
        lines.push(`  ${baseId} (fan-out group)`);
        lines.push(
          `    Note: This node only executed as fan-out elements (${elements.length} elements)`
        );
      }
      if (elements.length > 0) {
        lines.push(`    Fan-out Elements (${elements.length}):`);
        for (const el of elements) {
          const elNum = el.nodeId.match(/__fanout_(\d+)$/)?.[1] || '?';
          const decision = el.outputs.get('decision') as { approved?: boolean } | undefined;
          const approved = decision?.approved === true ? '✓' : '✗';
          const outputStr =
            typeof el.outputs.get('decision') === 'object'
              ? JSON.stringify(el.outputs.get('decision'))
              : String(el.outputs.get('decision') || '');
          lines.push(`      Element ${elNum}: ${approved} ${outputStr}`);
        }
      }
    }

    lines.push('');
    lines.push('-'.repeat(80));
    lines.push('EXECUTION TIMELINE');
    lines.push('-'.repeat(80));

    for (const entry of this.logEntries) {
      const time = new Date(entry.timestamp).toLocaleTimeString();
      const nodeInfo = entry.nodeId ? ` ${entry.nodeType || ''}:${entry.nodeId}` : '';
      const edgeInfo = entry.edgeInfo
        ? `  ${entry.edgeInfo.source} -> ${entry.edgeInfo.target}${entry.edgeInfo.loop ? ' (LOOP)' : ''}`
        : '';
      lines.push(`[${time}]${nodeInfo}${edgeInfo} ${entry.phase}: ${entry.message}`);
    }

    lines.push('');
    lines.push('-'.repeat(80));
    lines.push('FINAL CONTEXT (deduplicated)');
    lines.push('-'.repeat(80));

    // Deduplicate context: keep only base keys (not _success/_always/_failure)
    const dedupedContext: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(this.finalContext || {})) {
      if (!key.endsWith('_success') && !key.endsWith('_always') && !key.endsWith('_failure')) {
        dedupedContext[key] = value;
      }
    }

    for (const [key, value] of Object.entries(dedupedContext)) {
      const valStr =
        typeof value === 'object'
          ? JSON.stringify(value, null, 2)
              .split('\n')
              .map(l => `    ${l}`)
              .join('\n')
          : String(value);
      lines.push(`  ${key}:`);
      lines.push(valStr);
    }

    lines.push('');
    lines.push('='.repeat(80));
    lines.push(`END OF REPORT - ${new Date().toLocaleString()}`);
    lines.push('='.repeat(80));

    return lines.join('\n');
  }

  private formatDuration(ms: number): string {
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(2)}s`;
    const minutes = Math.floor(ms / 60000);
    const seconds = ((ms % 60000) / 1000).toFixed(2);
    return `${minutes}m ${seconds}s`;
  }

  /**
   * Finalize and write report
   */
  async finalize(
    status: 'COMPLETED' | 'FAILED' | 'STOPPED',
    finalContext: Record<string, unknown>
  ): Promise<string> {
    this.endTime = Date.now();
    this.status = status;
    this.finalContext = finalContext;

    // Calculate stats
    this.stats = {
      totalNodes: this.graph.nodes.length,
      completedNodes: Array.from(this.nodeSummaries.values()).filter(
        s => s.lastStatus === 'completed'
      ).length,
      failedNodes: Array.from(this.nodeSummaries.values()).filter(s => s.lastStatus === 'failed')
        .length,
      totalEdges: this.graph.edges.length,
      loopTraversals: this.loopTraversals,
      fanoutExpansions: this.fanoutExpansions,
      totalDuration: this.endTime - this.startTime,
      totalLogEntries: this.logEntries.length,
    };

    const report = this.generateReport();

    // Write to file if outputPath specified
    if (this.options.outputPath) {
      const fs = await import('fs');
      const path = await import('path');
      const dir = path.dirname(this.options.outputPath);
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.writeFile(this.options.outputPath, report, 'utf-8');
      console.log(`Report written to: ${this.options.outputPath}`);
    }

    return this.generateReport();
  }
}

/**
 * Wrapper that runs a graph with the GraphExecutor and captures all events for reporting
 */
export class ReportingExecutor {
  private executor: GraphExecutor;
  private reporter: RunReporter;
  private messages: ProtocolMessage[] = [];

  constructor(executor: GraphExecutor, reporter: RunReporter) {
    this.executor = executor;
    this.reporter = reporter;
  }

  /**
   * Execute the graph and capture all events
   */
  async *execute(
    graph: GraphDefinition,
    context: ExecutionContext
  ): AsyncIterable<ProtocolMessage> {
    for await (const message of this.executor.execute(graph, context)) {
      this.messages.push(message);
      this.reporter.processMessage(message, context);
      yield message;
    }
  }

  getMessages(): ProtocolMessage[] {
    return this.messages;
  }

  getReporter(): RunReporter {
    return this.reporter;
  }
}
