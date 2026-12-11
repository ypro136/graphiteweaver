import type {
  GraphDefinition,
  GraphNode,
  GraphEdge,
  ExecutionContext,
  ExecutionPlan,
  ExecutionPhase,
  NodeStatus,
  ProtocolMessage,
  ID,
  BudgetConfig,
  PermissionRule,
  GraphGlobalConfig,
  CheckpointManager as CheckpointManagerInterface,
  FileOperation,
  NodeType,
  SimulationResult,
} from '@graphiteweaver/shared';
import { DependencyResolver } from './DependencyResolver.js';
import { EdgeRouter } from './EdgeRouter.js';
import { CheckpointManager } from './CheckpointManager.js';
import { NodeExecutor } from './NodeExecutor.js';
import { FanoutExpander, type FanoutElementOutcome } from './FanoutExpander.js';
import { LoopBreakers } from '../simulation/LoopBreakers.js';
import { BudgetEnforcer } from '../simulation/BudgetEnforcer.js';
import { HistoryFolder } from '../simulation/HistoryFolder.js';
import { CoderFirstEnforcer } from '../simulation/CoderFirstEnforcer.js';
import { CallCoderTracker } from '../simulation/CallCoderTracker.js';
import {
  PermissionGate,
  exportPermissionGate,
  importPermissionGate,
} from '../simulation/PermissionGate.js';

interface ExecutionControl {
  paused: boolean;
  stopped: boolean;
  stepMode: boolean;
  stepCredits: number;
  waiters: Array<() => void>;
}

/**
 * GraphExecutor orchestrates node execution, dependency resolution, edge routing,
 * and checkpoint integration. This is the core execution engine.
 */
export class GraphExecutor {
  private dependencyResolver: DependencyResolver;
  private edgeRouter: EdgeRouter;
  private checkpointManager: CheckpointManager;
  private nodeExecutor: NodeExecutor;
  private loopBreakers: LoopBreakers;
  private budgetEnforcer: BudgetEnforcer;
  private historyFolder: HistoryFolder;
  private globalConfig: GraphGlobalConfig | undefined;
  private coderFirstEnforcer: CoderFirstEnforcer;
  private callCoderTracker: CallCoderTracker;
  private permissionGate: PermissionGate;
  private executionControls = new Map<string, ExecutionControl>();
  /** Per-run node outputs, keyed by run id and source node id (FR-047/FR-068). */
  private runNodeOutputs = new Map<string, Map<string, Record<string, unknown>>>();
  /** Per-run loop-edge traversal counts, keyed by run id then target node id (FR-084). */
  private loopTraversals = new Map<string, Map<string, number>>();

  constructor(
    projectRoot: string,
    budgetConfig?: BudgetConfig,
    permissionRules?: PermissionRule[],
    globalConfig?: GraphGlobalConfig
  ) {
    this.dependencyResolver = new DependencyResolver();
    this.edgeRouter = new EdgeRouter();
    this.checkpointManager = new CheckpointManager(projectRoot);
    this.nodeExecutor = new NodeExecutor(permissionRules);
    this.loopBreakers = new LoopBreakers();
    this.budgetEnforcer = budgetConfig
      ? BudgetEnforcer.fromBudgetConfig(budgetConfig)
      : new BudgetEnforcer();
    this.historyFolder = new HistoryFolder();
    this.globalConfig = globalConfig;
    this.coderFirstEnforcer = new CoderFirstEnforcer();
    this.callCoderTracker = new CallCoderTracker();

    // Initialize PermissionGate with default rules
    const defaultRules: PermissionRule[] = [
      // Specific denies first (declaration-order first-match, FR-021).
      { action: 'read', path: '/etc/**', allow: false, priority: 10, subagentAllowed: false },
      { action: 'write', path: '/etc/**', allow: false, priority: 10, subagentAllowed: false },
      { action: 'read', path: '/root/**', allow: false, priority: 10, subagentAllowed: false },
      { action: 'write', path: '/root/**', allow: false, priority: 10, subagentAllowed: false },
      { action: 'read', path: '~/.ssh/**', allow: false, priority: 10, subagentAllowed: false },
      { action: 'write', path: '~/.ssh/**', allow: false, priority: 10, subagentAllowed: false },
      { action: 'read', path: '~/.aws/**', allow: false, priority: 10, subagentAllowed: false },
      { action: 'write', path: '~/.aws/**', allow: false, priority: 10, subagentAllowed: false },
      { action: 'network', path: '**', allow: false, priority: 50, subagentAllowed: false },
      { action: 'read', path: '**', allow: true, priority: 100, subagentAllowed: true },
      { action: 'write', path: '**', allow: true, priority: 100, subagentAllowed: false },
      { action: 'execute', path: '**', allow: true, priority: 100, subagentAllowed: false },
    ];
    this.permissionGate = new PermissionGate({
      rules: defaultRules,
      subagentRestriction: true,
    });
  }

  /**
   * Sets permission rules for the node executor.
   */
  setPermissionRules(rules: PermissionRule[]): void {
    this.nodeExecutor.setPermissionRules(rules);
  }

  /**
   * Sets the subagent restriction setting.
   */
  setSubagentRestriction(enabled: boolean): void {
    this.nodeExecutor.setSubagentRestriction(enabled);
    this.permissionGate.setSubagentRestriction(enabled);
  }

  /**
   * Sets permission rules for the permission gate.
   */
  setPermissionGateRules(rules: PermissionRule[]): void {
    this.permissionGate.updateRules(rules);
  }

  /**
   * Executes a graph with a custom checkpoint manager (for subgraph execution).
   */
  async *executeWithCheckpointManager(
    graph: GraphDefinition,
    context: ExecutionContext,
    checkpointManager: CheckpointManagerInterface
  ): AsyncIterable<ProtocolMessage> {
    // Validate graph first
    const validation = this.validateGraph(graph);
    if (!validation.valid) {
      yield this.createErrorMessage(
        'GRAPH_VALIDATION_FAILED',
        validation.errors.map(e => e.message).join('; '),
        context.runId
      );
      return;
    }

    // Resolve execution plan with maxParallelNodes config. Tagged fan-out group
    // nodes execute only as per-element copies, never as top-level nodes.
    const fanoutGroupNodeIds = this.getFanoutGroupNodeIds(graph);
    const planNodes = graph.nodes.filter(node => !fanoutGroupNodeIds.has(node.id));
    const planEdges = graph.edges.filter(
      edge => !fanoutGroupNodeIds.has(edge.source) && !fanoutGroupNodeIds.has(edge.target)
    );
    const plan = this.dependencyResolver.resolve(
      planNodes,
      planEdges,
      graph.metadata?.entryPoints || [],
      graph.metadata?.globalConfig
    );

    yield this.createGraphStartedMessage(graph, plan, context);

    // Configure loop breakers with graph's retry policy if specified
    const globalConfig = graph.metadata?.globalConfig as Record<string, unknown> | undefined;
    if (globalConfig?.defaultRetryPolicy) {
      const rp = globalConfig.defaultRetryPolicy as {
        maxAttempts?: number;
        baseDelayMs?: number;
        maxDelayMs?: number;
        backoffMultiplier?: number;
      };
      this.loopBreakers = new LoopBreakers({
        retryPolicy: {
          maxAttempts: rp.maxAttempts ?? 3,
          baseDelayMs: rp.baseDelayMs ?? 1000,
          maxDelayMs: rp.maxDelayMs ?? 30000,
          backoffMultiplier: rp.backoffMultiplier ?? 2,
        },
      });
    }

    // Reset CODER-FIRST enforcer for new execution
    this.coderFirstEnforcer.reset();
    this.callCoderTracker.reset();
    this.loopBreakers.reset();
    this.loopBreakers.setGraphHasVerification(
      graph.nodes.some(node => node.type === 'verification')
    );

    // FR-070: fresh per-run state and node-output map for this run.
    const nodeStatuses = new Map<string, NodeStatus>();
    const unhandledFailures: Array<{ nodeId: string; error: Error }> = [];
    this.runNodeOutputs.set(context.runId, new Map());
    this.loopTraversals.set(context.runId, new Map());

    // Execute nodes in phases
    for (const phase of plan.phases) {
      // In single-step mode, split the phase into one-node units so the engine
      // pauses between individual nodes. The split is re-evaluated per unit so
      // a step request that arrives mid-phase is honoured too.
      const units: ExecutionPhase[] = [phase];

      for (let unitIndex = 0; unitIndex < units.length; unitIndex++) {
        const unit = units[unitIndex];
        if (this.getControl(context.runId).stepMode && unit.nodeIds.length > 1) {
          units.splice(
            unitIndex,
            1,
            ...unit.nodeIds.map(nodeId => ({ ...unit, nodeIds: [nodeId] }))
          );
          unitIndex -= 1;
          continue;
        }

        // Wait for pause/stop/step control before executing this unit.
        yield* this.waitForControlMessages(context);
        if (this.getControl(context.runId).stopped) {
          yield this.createGraphStoppedMessage(context);
          return;
        }

        // Execute nodes in this unit in parallel (up to maxParallel)
        const results = await this.executePhase(
          unit,
          graph,
          context,
          nodeStatuses,
          checkpointManager
        );

        if (this.getControl(context.runId).stopped) {
          yield this.createGraphStoppedMessage(context);
          return;
        }

        // Check for failures and route edges
        for (const result of results) {
          const {
            nodeId,
            status,
            outputValues,
            logMessage,
            extraLogMessages,
            error,
            forcedNodeType,
            forcedNodeConfig,
            elementCheckpoints,
          } = result;
          const nodeType = graph.nodes.find(n => n.id === nodeId)?.type || 'unknown';
          nodeStatuses.set(nodeId, status);

          if (status === 'skipped') {
            yield this.createExecutionLogMessage({
              timestamp: Date.now(),
              nodeId,
              nodeType,
              message: logMessage || 'skipped: no incoming condition matched',
              level: 'info',
              metadata: { skipped: true },
            });
            continue;
          }

          if (status === 'failed') {
            const failureError = error ?? new Error(`Node '${nodeId}' failed`);
            // FR-047/FR-050: merge the failure payloads into the live context so
            // connected failure/always branches can receive them.
            Object.assign(context.variables, outputValues);
            this.recordNodeOutputs(context.runId, nodeId, outputValues);

            const failureCheckpointId = checkpointManager.save(
              context.runId,
              nodeId,
              {
                ...context,
                variables: { ...context.variables },
                history: this.historyFolder.export(),
                budgetEnforcer: this.budgetEnforcer.export(),
                loopBreakers: this.loopBreakers.export(),
                callCoderTracker: this.callCoderTracker.export(),
                permissionGate: exportPermissionGate(this.permissionGate),
              },
              graph.id
            );
            this.historyFolder.addCheckpoint(failureCheckpointId, nodeId, '');
            yield this.createCheckpointMessage(failureCheckpointId, nodeId, context.runId);

            const failureLogEntry = {
              timestamp: Date.now(),
              nodeId,
              nodeType,
              message: failureError.message,
              level: 'error',
              metadata: { output: outputValues, error: { message: failureError.message } },
            };
            yield this.createExecutionLogMessage(failureLogEntry);
            for (const extraMessage of extraLogMessages ?? []) {
              yield this.createExecutionLogMessage({
                ...failureLogEntry,
                message: extraMessage,
              });
            }

            yield this.createNodeFailedMessage(nodeId, failureError, context.runId, outputValues);

            // Check for failure edges
            const failureEdges = this.edgeRouter.getMatchingEdges(graph.edges, nodeId, 'failed');

            if (failureEdges.length === 0) {
              // FR-050: record the unhandled failure but keep executing
              // branches unrelated to this node; fail the run at the end.
              unhandledFailures.push({ nodeId, error: failureError });
            } else {
              // FR-018/FR-018: re-queue target nodes of failure edges for re-execution
              for (const edge of failureEdges) {
                const targetNode = graph.nodes.find(n => n.id === edge.target);
                if (targetNode) {
                  // Re-queue the target node for re-execution
                  // by adding it to the current phase's nodeIds if not already present
                  const currentPhase = plan.phases.find(p => p.nodeIds.includes(nodeId));
                  if (currentPhase && !currentPhase.nodeIds.includes(edge.target)) {
                    currentPhase.nodeIds.push(edge.target);
                  }
                }
              }
            }
            continue;
          }

          if (status === 'completed') {
            // Reset retry count on successful completion
            this.loopBreakers.resetRetry(nodeId);

            // FR-048: propagate outputs before downstream phases read them.
            Object.assign(context.variables, outputValues);
            this.recordNodeOutputs(context.runId, nodeId, outputValues);

            // Per-element fan-out checkpoints (Constitution VIII).
            for (const elementCheckpointId of elementCheckpoints ?? []) {
              this.historyFolder.addCheckpoint(elementCheckpointId, nodeId, '');
              yield this.createCheckpointMessage(elementCheckpointId, nodeId, context.runId);
            }

            // Save checkpoint using the provided checkpoint manager
            const checkpointId = checkpointManager.save(
              context.runId,
              nodeId,
              {
                ...context,
                variables: { ...context.variables },
                // Persist full execution state for resume (FR-003, FR-013, Constitution VIII)
                history: this.historyFolder.export(),
                budgetEnforcer: this.budgetEnforcer.export(),
                loopBreakers: this.loopBreakers.export(),
                callCoderTracker: this.callCoderTracker.export(),
                permissionGate: exportPermissionGate(this.permissionGate),
              },
              graph.id
            );

            // Record checkpoint in history
            this.historyFolder.addCheckpoint(checkpointId, nodeId, '');

            yield this.createCheckpointMessage(checkpointId, nodeId, context.runId);

            // Create log entry
            const logEntry = {
              timestamp: Date.now(),
              nodeId,
              nodeType,
              message: logMessage || outputValues.logMessage || 'completed',
              level: 'info',
              metadata: { output: outputValues },
            };
            yield this.createExecutionLogMessage(logEntry);
            for (const extraMessage of extraLogMessages ?? []) {
              yield this.createExecutionLogMessage({ ...logEntry, message: extraMessage });
            }

            yield this.createNodeCompletedMessage(
              nodeId,
              outputValues,
              logEntry,
              0,
              checkpointId,
              context.runId,
              nodeType
            );

            // Emit fan-out element events for reporting (after array-fanout block so elementEvents is populated)
            const elementEvents = (
              result as SimulationResult & {
                elementEvents?: Array<{
                  nodeId: string;
                  nodeType: string;
                  message: string;
                  outputValues: Record<string, unknown>;
                }>;
              }
            ).elementEvents;
            if (elementEvents && elementEvents.length > 0) {
              for (const evt of elementEvents) {
                yield this.createExecutionLogMessage({
                  timestamp: Date.now(),
                  nodeId: evt.nodeId,
                  nodeType: evt.nodeType,
                  message: evt.message,
                  level: 'info',
                  metadata: { output: evt.outputValues, fanoutElement: true },
                });
                yield this.createNodeCompletedMessage(
                  evt.nodeId,
                  evt.outputValues,
                  {
                    timestamp: Date.now(),
                    nodeId: evt.nodeId,
                    nodeType: evt.nodeType,
                    message: evt.message,
                    level: 'info',
                    metadata: { output: evt.outputValues, fanoutElement: true },
                  },
                  0,
                  undefined,
                  context.runId,
                  evt.nodeType
                );
              }
            }

            // Check for forced node injection from real-time loop breaker check (executePhase)
            // or from post-completion check
            let finalForcedNodeType = forcedNodeType;
            let finalForcedNodeConfig = forcedNodeConfig;

            if (!finalForcedNodeType) {
              // Fallback: check loop breakers at node transition (post-completion)
              const node = graph.nodes.find(n => n.id === nodeId)!;
              const loopBreakerCheck = this.loopBreakers.validateAtNodeTransition(
                nodeId,
                node.type,
                'completed' as NodeStatus,
                context
              );
              if (!loopBreakerCheck.allowed && loopBreakerCheck.forcedNodeType) {
                finalForcedNodeType = loopBreakerCheck.forcedNodeType;
                finalForcedNodeConfig = loopBreakerCheck.forcedNodeConfig;
              }
            }

            if (finalForcedNodeType) {
              // Forced node injection - execute the forced node type
              yield* this.executeForcedNode(
                finalForcedNodeType as any,
                finalForcedNodeConfig || {},
                graph,
                context,
                checkpointManager
              );
            }
          }
        }

        // FR-082/FR-084: traverse active loop edges without having scheduled
        // them statically. Each traversal re-runs the target as a new step and
        // counts as one retry, bounded by the loop breaker/budget cap.
        yield* this.processLoopEdges(
          results.map(result => result.nodeId),
          graph,
          context,
          nodeStatuses,
          checkpointManager
        );
      }
    }

    // FR-050: surface an unhandled node failure only after independent
    // branches have finished, so they are not aborted by the failure.
    if (unhandledFailures.length > 0) {
      const primary = unhandledFailures[0];
      const message =
        unhandledFailures.length > 1
          ? `${primary.error.message} (and ${unhandledFailures.length - 1} more unhandled failure(s))`
          : primary.error.message;
      yield this.createGraphFailedMessage(primary.nodeId, new Error(message), context);
      return;
    }

    // Validate CODER-FIRST compliance at execution end (Constitution V MUST principle)
    const coderFirstResult = this.coderFirstEnforcer.validate();
    if (!coderFirstResult.compliant) {
      const message = `CODER-FIRST compliance failed: ${coderFirstResult.violations.join('; ')}`;
      console.error(
        '[CoderFirstEnforcer] CODER-FIRST policy violations:',
        coderFirstResult.violations
      );
      yield this.createGraphFailedMessage('coder-first-policy', new Error(message), context);
      return;
    }

    // Validate call_coder single-unit sizing
    const callCoderResult = this.callCoderTracker.validate();
    if (!callCoderResult.compliant) {
      const message = `call_coder sizing violations: ${callCoderResult.violations.join('; ')}`;
      console.error('[CallCoderTracker] call_coder sizing violations:', callCoderResult.violations);
      yield this.createGraphFailedMessage('call-coder-policy', new Error(message), context);
      return;
    }

    yield this.createGraphCompletedMessage(context);
  }

  /**
   * Executes a forced node (injected by LoopBreakers).
   * Creates a synthetic node execution for verification, build-run, or file-getter.
   */
  private async *executeForcedNode(
    forcedNodeType: NodeType,
    forcedConfig: Record<string, unknown>,
    graph: GraphDefinition,
    context: ExecutionContext,
    checkpointManager: CheckpointManagerInterface
  ): AsyncIterable<ProtocolMessage> {
    const forcedNodeId = `forced-${forcedNodeType}-${Date.now()}`;
    const forcedNode: GraphNode = {
      id: forcedNodeId,
      type: forcedNodeType,
      position: { x: 0, y: 0 },
      config: forcedConfig,
      inputValues: forcedConfig,
    };

    console.log(`[GraphExecutor] Executing forced node: ${forcedNodeType} (${forcedNodeId})`);

    // Execute the forced node
    try {
      const result = await this.nodeExecutor.execute(forcedNode, forcedConfig, context);
      // FR-048: forced outputs participate in downstream data flow too.
      Object.assign(context.variables, result.outputValues);
      this.recordNodeOutputs(context.runId, forcedNodeId, result.outputValues);

      // Record file operations for CODER-FIRST
      if (result.outputValues.files) {
        const files = result.outputValues.files as FileOperation[];
        for (const file of files) {
          this.coderFirstEnforcer.recordFileWrite(file, forcedNodeType);
        }
      }

      // Record in loop breakers
      this.loopBreakers.recordNodeExecution(forcedNodeId, forcedNodeType, 'completed');
      this.budgetEnforcer.recordStep();

      // Create log entry
      this.historyFolder.addLogEntry(forcedNodeId, forcedNodeType, result.logMessage);

      // Save checkpoint
      const checkpointId = checkpointManager.save(
        context.runId,
        forcedNodeId,
        {
          ...context,
          variables: { ...context.variables },
          history: this.historyFolder.export(),
          budgetEnforcer: this.budgetEnforcer.export(),
          loopBreakers: this.loopBreakers.export(),
          callCoderTracker: this.callCoderTracker.export(),
          permissionGate: exportPermissionGate(this.permissionGate),
        },
        graph.id
      );
      this.historyFolder.addCheckpoint(checkpointId, forcedNodeId, '');

      yield this.createCheckpointMessage(checkpointId, forcedNodeId, context.runId);

      const logEntry = {
        timestamp: Date.now(),
        nodeId: forcedNodeId,
        nodeType: forcedNodeType,
        message: result.logMessage,
        level: 'info',
        metadata: { output: result.outputValues },
      };
      yield this.createExecutionLogMessage(logEntry);

      yield this.createNodeCompletedMessage(
        forcedNodeId,
        result.outputValues,
        logEntry,
        0,
        checkpointId,
        context.runId,
        forcedNodeType
      );
    } catch (error) {
      // Record failed forced node execution
      this.loopBreakers.recordNodeExecution(forcedNodeId, forcedNodeType, 'failed');
      this.budgetEnforcer.recordStep();
      this.loopBreakers.incrementRetry(forcedNodeId);

      yield this.createNodeFailedMessage(forcedNodeId, error as Error, context.runId);
    }
  }

  /**
   * Creates a node completed message for forced nodes.
   */
  private createNodeCompletedMessage(
    nodeId: string,
    outputValues: Record<string, unknown>,
    logEntry: any,
    durationMs: number,
    checkpointId: string | undefined,
    runId: string,
    nodeType?: string
  ): ProtocolMessage {
    return {
      type: 'node:completed',
      id: `msg-${Date.now()}` as ID,
      timestamp: Date.now(),
      payload: {
        runId,
        nodeId,
        nodeType,
        outputValues,
        executionLogEntry: logEntry,
        durationMs,
        checkpointId,
      },
    };
  }

  /**
   * Creates an execution log message.
   */
  private createExecutionLogMessage(logEntry: any): ProtocolMessage {
    return {
      type: 'execution:log',
      id: `msg-${Date.now()}` as ID,
      timestamp: Date.now(),
      payload: logEntry,
    };
  }

  /**
   * Executes a graph and yields protocol messages for each step.
   */
  async *execute(
    graph: GraphDefinition,
    context: ExecutionContext
  ): AsyncIterable<ProtocolMessage> {
    // Use the default checkpoint manager
    yield* this.executeWithCheckpointManager(graph, context, this.checkpointManager);
  }

  /**
   * Restores execution state from a loaded checkpoint.
   * This method should be called before resuming execution from a checkpoint.
   */
  restoreFromCheckpoint(checkpointState: unknown): void {
    if (!checkpointState || typeof checkpointState !== 'object') {
      return;
    }
    const state = checkpointState as Record<string, unknown>;

    // Restore history folder
    if (state.history && typeof state.history === 'string') {
      this.historyFolder.import(state.history);
    }

    // Restore budget enforcer
    if (state.budgetEnforcer && typeof state.budgetEnforcer === 'string') {
      this.budgetEnforcer.import(state.budgetEnforcer);
    }

    // Restore loop breakers
    if (state.loopBreakers && typeof state.loopBreakers === 'string') {
      this.loopBreakers.import(state.loopBreakers);
    }

    // Restore call coder tracker
    if (state.callCoderTracker && typeof state.callCoderTracker === 'string') {
      this.callCoderTracker.import(state.callCoderTracker);
    }

    // Restore permission gate
    if (state.permissionGate && typeof state.permissionGate === 'string') {
      importPermissionGate(this.permissionGate, state.permissionGate);
    }
  }

  /**
   * Semaphore implementation for limiting concurrent executions.
   * Runs tasks with a maximum concurrency limit.
   */
  private async executeWithSemaphore<T>(
    tasks: Array<() => Promise<T>>,
    maxConcurrency: number
  ): Promise<T[]> {
    if (maxConcurrency <= 0) maxConcurrency = 1;
    if (maxConcurrency >= tasks.length) {
      // No limit needed, run all in parallel
      return Promise.all(tasks.map(t => t()));
    }

    const results: T[] = new Array(tasks.length);
    let nextTaskIndex = 0;
    const executing: Promise<void>[] = [];

    // Start initial batch
    while (nextTaskIndex < tasks.length && executing.length < maxConcurrency) {
      const taskIndex = nextTaskIndex++;
      const promise = tasks[taskIndex]().then(result => {
        results[taskIndex] = result;
      });
      executing.push(promise);
    }

    // Process remaining tasks
    while (executing.length > 0) {
      // Wait for one to complete
      await Promise.race(executing);

      // Remove completed promises
      const completedIndices: number[] = [];
      for (let i = 0; i < executing.length; i++) {
        try {
          await executing[i];
          completedIndices.push(i);
        } catch {
          completedIndices.push(i);
        }
      }

      // Remove completed from executing array (in reverse order to maintain indices)
      for (const idx of completedIndices.reverse()) {
        executing.splice(idx, 1);
      }

      // Start new tasks
      while (nextTaskIndex < tasks.length && executing.length < maxConcurrency) {
        const taskIndex = nextTaskIndex++;
        const promise = tasks[taskIndex]().then(result => {
          results[taskIndex] = result;
        });
        executing.push(promise);
      }
    }

    return results;
  }

  private async executePhase(
    phase: ExecutionPhase,
    graph: GraphDefinition,
    context: ExecutionContext,
    nodeStatuses: Map<string, NodeStatus>,
    checkpointManager: CheckpointManagerInterface
  ): Promise<
    Array<{
      nodeId: string;
      status: NodeStatus;
      outputValues: Record<string, unknown>;
      logMessage?: string;
      extraLogMessages?: string[];
      error?: Error;
      forcedNodeType?: string;
      forcedNodeConfig?: Record<string, unknown>;
      elementCheckpoints?: string[];
    }>
  > {
    // Get maxParallelNodes from config (default to 4 per FR-003, SC-010)
    const maxParallel = this.globalConfig?.maxParallelNodes || 4;

    const tasks = phase.nodeIds.map((nodeId: string) => async () => {
      // Honour pause/stop control before executing this node.
      const allowed = await this.waitForPauseOrStop(context.runId);
      if (!allowed) {
        return {
          nodeId,
          status: 'idle' as NodeStatus,
          outputValues: {},
        };
      }

      const node = graph.nodes.find(n => n.id === nodeId)!;
      const inputs = this.gatherInputs(node, graph, context, nodeStatuses);

      // FR-037/FR-050: do not execute a branch whose incoming conditions did
      // not match. Failure/retry branches therefore run only after a failure.
      const gate = this.evaluateNodeGate(nodeId, graph, nodeStatuses, context.runId);
      if (!gate.execute) {
        return {
          nodeId,
          status: 'skipped' as NodeStatus,
          outputValues: {},
          logMessage: `Skipped: ${gate.reason}`,
        };
      }

      // Check budgets before node execution
      const budgetCheck = this.budgetEnforcer.validateAll();
      if (!budgetCheck.overall.allowed) {
        return {
          nodeId,
          status: 'failed' as NodeStatus,
          outputValues: {},
          error: new Error(`Budget exceeded: ${budgetCheck.overall.violatedBudgets.join(', ')}`),
        };
      }

      // Check loop breakers at node start
      const loopBreakerCheck = this.loopBreakers.validateAtNodeTransition(
        nodeId,
        node.type,
        'running' as NodeStatus,
        context
      );
      if (!loopBreakerCheck.allowed) {
        // If loop breaker forces a different node, we could handle it here
        // For now, fail the node with the reason
        return {
          nodeId,
          status: 'failed' as NodeStatus,
          outputValues: {},
          error: new Error(`Loop breaker: ${loopBreakerCheck.reason}`),
        };
      }

      // Check permissions for nodes that perform file/process operations
      const nodesRequiringPermission: NodeType[] = [
        'file-getter',
        'manipulate',
        'build-run',
        'user-interaction',
      ];
      if (nodesRequiringPermission.includes(node.type)) {
        // Determine the paths being accessed from inputs
        const paths = this.extractPathsFromInputs(node, inputs);
        const isSubagent = node.type === 'subagent-spawner'; // subagent-spawner creates subagents

        for (const path of paths) {
          const action = this.getActionForNodeType(node.type);
          const permCheck = this.permissionGate.checkFileOperation(action, path, isSubagent);
          if (!permCheck.allowed) {
            return {
              nodeId,
              status: 'failed' as NodeStatus,
              outputValues: {},
              error: new Error(`Permission denied: ${permCheck.reason}`),
            };
          }
        }
      }

      try {
        // Start a call_coder unit before the coder executes so every file
        // operation is attributed to the invocation in real time.
        const callId = node.type === 'coder' ? `call-${nodeId}-${Date.now()}` : null;
        if (callId) {
          this.callCoderTracker.startCall(callId, []);
        }

        const result = await this.nodeExecutor.execute(node, inputs, context);

        // FR-050: a forced failure is routed to the failure output rather than
        // aborting with an exception.
        if (result.status === 'failed') {
          this.loopBreakers.recordNodeExecution(nodeId, node.type, 'failed');
          this.budgetEnforcer.recordStep();
          this.loopBreakers.incrementRetry(nodeId);
          return {
            nodeId,
            status: 'failed' as NodeStatus,
            outputValues: result.outputValues,
            logMessage: result.logMessage,
            extraLogMessages: result.extraLogMessages,
            error: new Error(
              result.error?.message ?? result.errorMessage ?? `Node '${nodeId}' failed`
            ),
          };
        }

        // FR-058: an array-fanout node expands its tagged group once per item
        // and emits aggregate success/failure/always outputs.
        if (node.type === 'array-fanout') {
          const items = Array.isArray(inputs.items) ? (inputs.items as unknown[]) : [];
          // Constitution VIII: restore completed elements from per-element
          // checkpoints so an interrupted fan-out can resume.
          const resumeElements: FanoutElementOutcome[] = [];
          for (const info of checkpointManager.list(graph.id, context.runId)) {
            if (!info.nodeId.startsWith(`${node.id}::element:`)) continue;
            const state = checkpointManager.load(info.id) as
              { element?: FanoutElementOutcome } | undefined;
            if (state?.element) resumeElements.push(state.element);
          }

          const elementCheckpoints: string[] = [];
          const elementEvents: Array<{
            nodeId: string;
            nodeType: string;
            message: string;
            outputValues: Record<string, unknown>;
          }> = [];
          const fanoutConfig = node.config as Record<string, unknown> | undefined;
          const baseSeed =
            typeof fanoutConfig?.baseSeed === 'number' ? fanoutConfig.baseSeed : undefined;
          const aggregate = await new FanoutExpander().expand(graph, node.id, items, undefined, {
            completedElements: resumeElements,
            // FR-074: capture the frozen outer scope before expansion.
            scopeVariables: { ...context.variables },
            scopeNodeOutputs: this.runNodeOutputs.get(context.runId),
            globalConfig: (this.globalConfig ??
              (graph.metadata?.globalConfig as GraphGlobalConfig | undefined) ??
              {}) as Record<string, unknown>,
            baseSeed,
            onElementComplete: outcome => {
              const checkpointId = checkpointManager.save(
                context.runId,
                `${node.id}::element:${outcome.index}`,
                {
                  ...context,
                  variables: { ...context.variables, ...outcome.outputValues },
                  element: outcome,
                  history: this.historyFolder.export(),
                },
                graph.id
              );
              elementCheckpoints.push(checkpointId);

              // Collect element events for reporting
              const terminalNodeIds = outcome.terminals ?? [];
              for (const terminalId of terminalNodeIds) {
                const originalNode = graph.nodes.find(n => n.id === terminalId);
                if (originalNode) {
                  elementEvents.push({
                    nodeId: `${terminalId}__fanout_${outcome.index}`,
                    nodeType: originalNode.type,
                    message: `Fan-out element ${outcome.index}: ${outcome.status}${outcome.error ? ` — ${outcome.error.message}` : ''}${outcome.warning ? ` — ${outcome.warning}` : ''}`,
                    outputValues: outcome.outputValues,
                  });
                }
              }
            },
          });
          result.outputValues = {
            ...result.outputValues,
            success: aggregate.success,
            failure: aggregate.failure,
            always: aggregate.always,
            // FR-092: per-element terminal outputs plus the aggregate.
            groupResult: {
              elements: aggregate.elements.map(element => ({
                index: element.index,
                status: element.status,
                result: element.outputValues,
                terminals: element.terminals ?? [],
                ...(element.warning ? { warning: element.warning } : {}),
              })),
              aggregate: aggregate.always,
              warnings: aggregate.warnings ?? [],
              // T156/T184: snapshot keys and tagged constants for the scope panel.
              ...(aggregate.snapshot ? { snapshot: aggregate.snapshot } : {}),
            },
          };
          result.logMessage = `Array fan-out: ${aggregate.always.total} element(s), ${aggregate.always.succeeded} succeeded, ${aggregate.always.failed} failed`;
          // FR-063: report every element outcome individually as well.
          result.extraLogMessages = [
            ...(result.extraLogMessages ?? []),
            ...(aggregate.warnings ?? []),
            ...aggregate.elements.map(
              element =>
                `Fan-out element ${element.index}: ${element.status}${
                  element.error ? ` — ${element.error.message}` : ''
                }${element.warning ? ` — ${element.warning}` : ''}`
            ),
          ];
          // Store element events for later emission
          (
            result as SimulationResult & {
              elementCheckpoints?: string[];
              elementEvents?: typeof elementEvents;
            }
          ).elementCheckpoints = elementCheckpoints;
          (result as SimulationResult & { elementEvents?: typeof elementEvents }).elementEvents =
            elementEvents;
        }

        // Execute a referenced subgraph with input/output mapping, isolated
        // context and isolated checkpoints (FR-010, T649). A failure throws,
        // which is caught below and marks the parent node failed so failure
        // edges traverse.
        const subgraphId = (node.config as Record<string, unknown> | undefined)?.subgraphId;
        if (typeof subgraphId === 'string' && subgraphId.length > 0) {
          const { SubgraphExecutor } = await import('./SubgraphExecutor.js');
          const subgraphExecutor = new SubgraphExecutor(context.projectRoot);
          const timeoutMs = Number(
            (node.config as Record<string, unknown> | undefined)?.timeoutMs ?? 300000
          );
          const subgraphOutputs = await subgraphExecutor.executeWithTimeout(
            subgraphId,
            inputs,
            context,
            node.id,
            graph.edges,
            timeoutMs
          );
          result.outputValues = { ...result.outputValues, subgraphOutputs };
        }

        // Record successful execution
        this.loopBreakers.recordNodeExecution(nodeId, node.type, 'completed');
        this.budgetEnforcer.recordStep();

        // Record log in history
        this.historyFolder.addLogEntry(nodeId, node.type, result.logMessage);

        // Record file operations in history and loop breakers
        if (result.outputValues.files) {
          const files = result.outputValues.files as Array<{ path: string; operation: string }>;
          for (const file of files) {
            const fileOp = {
              path: file.path,
              operation: file.operation as 'read' | 'write' | 'edit' | 'delete',
              timestamp: Date.now(),
              nodeId,
              success: true,
            };
            this.historyFolder.addFileOperation(fileOp);

            // Record for CODER-FIRST enforcement
            this.coderFirstEnforcer.recordFileWrite(fileOp, node.type);

            // Record for call_coder tracking
            if (node.type === 'coder') {
              this.callCoderTracker.recordFileOperation(fileOp);
            }
          }
        }

        // Planner decomposition must be single-unit-sized (FR-019).
        if (node.type === 'planner' && result.outputValues.plan) {
          this.callCoderTracker.recordPlannerDecomposition(result.outputValues.plan);

          // Check for CODER-FIRST violation: planner step targets > 1 file
          // If violation, inject forced call_coder node (max 1 per transition, FR-014)
          const callCoderStats = this.callCoderTracker.getStats();
          if (callCoderStats.violations.length > 0) {
            const plannerViolations = callCoderStats.violations.filter(v =>
              v.startsWith('[planner]')
            );
            if (plannerViolations.length > 0) {
              // Check if we've already injected a forced call_coder in this transition
              const lastForcedCallCoder = (context as any).lastForcedCallCoderNodeId;
              if (!lastForcedCallCoder || lastForcedCallCoder !== nodeId) {
                // Log the violation
                console.error(
                  '[CoderFirstEnforcer] CODER-FIRST violation during planner decomposition:',
                  plannerViolations
                );

                // Inject forced call_coder node (max 1 per transition)
                (context as any).lastForcedCallCoderNodeId = nodeId;

                return {
                  nodeId,
                  status: 'completed' as NodeStatus,
                  outputValues: result.outputValues,
                  logMessage: result.logMessage,
                  extraLogMessages: result.extraLogMessages,
                  forcedNodeType: 'coder',
                  forcedNodeConfig: {
                    reason: `Forced call_coder due to planner violation: ${plannerViolations.join('; ')}`,
                    singleUnit: true,
                  },
                  elementCheckpoints: [],
                };
              }
            }
          }
        }

        // Real-time CODER-FIRST validation during execution (per Constitution V)
        const coderFirstCheck = this.coderFirstEnforcer.validate();
        if (!coderFirstCheck.compliant) {
          console.error(
            '[CoderFirstEnforcer] Real-time CODER-FIRST violation:',
            coderFirstCheck.violations
          );
          // Per Constitution V MUST principle, fail execution on violation
          return {
            nodeId,
            status: 'failed' as NodeStatus,
            outputValues: result.outputValues,
            error: new Error(
              `CODER-FIRST policy violated: ${coderFirstCheck.violations.join('; ')}`
            ),
          };
        }

        // Real-time call_coder single-unit validation
        if (node.type === 'coder') {
          this.callCoderTracker.endCall(
            result.outputValues.files
              ? (result.outputValues.files as Array<{ path: string }>).map(f => f.path)
              : []
          );
          const callCoderCheck = this.callCoderTracker.validate();
          if (!callCoderCheck.compliant) {
            console.error(
              '[CallCoderTracker] Real-time call_coder sizing violation:',
              callCoderCheck.violations
            );
            return {
              nodeId,
              status: 'failed' as NodeStatus,
              outputValues: result.outputValues,
              error: new Error(
                `call_coder sizing violation: ${callCoderCheck.violations.join('; ')}`
              ),
            };
          }
        }

        // Check for loop breaker forced nodes after successful completion
        const loopBreakerCheck = this.loopBreakers.validateAtNodeTransition(
          nodeId,
          node.type,
          'completed' as NodeStatus,
          context
        );
        if (!loopBreakerCheck.allowed && loopBreakerCheck.forcedNodeType) {
          // Forced node injection - execute the forced node type
          // We'll handle this at the phase level by returning a special marker
          return {
            nodeId,
            status: 'completed' as NodeStatus,
            outputValues: result.outputValues,
            logMessage: result.logMessage,
            extraLogMessages: result.extraLogMessages,
            forcedNodeType: loopBreakerCheck.forcedNodeType,
            forcedNodeConfig: loopBreakerCheck.forcedNodeConfig,
            elementCheckpoints: (result as SimulationResult & { elementCheckpoints?: string[] })
              .elementCheckpoints,
            elementEvents: (
              result as SimulationResult & {
                elementEvents?: Array<{
                  nodeId: string;
                  nodeType: string;
                  message: string;
                  outputValues: Record<string, unknown>;
                }>;
              }
            ).elementEvents,
          };
        }

        return {
          nodeId,
          status: 'completed' as NodeStatus,
          outputValues: result.outputValues,
          logMessage: result.logMessage,
          extraLogMessages: result.extraLogMessages,
          elementCheckpoints: (result as SimulationResult & { elementCheckpoints?: string[] })
            .elementCheckpoints,
          elementEvents: (
            result as SimulationResult & {
              elementEvents?: Array<{
                nodeId: string;
                nodeType: string;
                message: string;
                outputValues: Record<string, unknown>;
              }>;
            }
          ).elementEvents,
        };
      } catch (error) {
        // Record failed execution
        this.loopBreakers.recordNodeExecution(nodeId, node.type, 'failed');
        this.budgetEnforcer.recordStep();
        this.loopBreakers.incrementRetry(nodeId);

        return {
          nodeId,
          status: 'failed' as NodeStatus,
          outputValues: {},
          error: error as Error,
        };
      }
    });

    return this.executeWithSemaphore(tasks, maxParallel);
  }

  /**
   * FR-082/FR-084: route active loop edges after a unit completes. Loop edges
   * never appear in the static plan; this pass re-runs each target as a new
   * execution step and bounds traversals with the loop-breaker cap.
   */
  private async *processLoopEdges(
    sources: string[],
    graph: GraphDefinition,
    context: ExecutionContext,
    nodeStatuses: Map<string, NodeStatus>,
    checkpointManager: CheckpointManagerInterface
  ): AsyncIterable<ProtocolMessage> {
    const frontier = [...sources];
    let traversals = this.loopTraversals.get(context.runId);
    if (!traversals) {
      traversals = new Map<string, number>();
      this.loopTraversals.set(context.runId, traversals);
    }
    const visited = new Set<string>();

    while (frontier.length > 0) {
      const sourceId = frontier.shift()!;
      const sourceStatus = nodeStatuses.get(sourceId);
      if (!sourceStatus) continue;
      const loopEdges = graph.edges.filter(edge => edge.source === sourceId && edge.loop === true);
      for (const edge of loopEdges) {
        if (!this.isEdgeActive(edge, sourceStatus, context.runId)) continue;
        const targetId = edge.target;
        const count = traversals.get(targetId) ?? 0;
        const nodeType = graph.nodes.find(node => node.id === targetId)?.type ?? 'unknown';

        // Use per-edge loopBreaker config for traversal cap, fall back to retry-based limit
        const edgeLoopBreaker = (edge as any).loopBreaker;
        const maxTraversals = this.loopBreakers.getMaxLoopTraversals();

        if (count >= maxTraversals) {
          yield this.createExecutionLogMessage({
            timestamp: Date.now(),
            nodeId: targetId,
            nodeType,
            message: `Loop breaker: '${targetId}' reached the ${maxTraversals}-traversal cap; loop stopped`,
            level: 'warn',
            metadata: { loopBreaker: true, traversals: count },
          });
          continue;
        }
        if (!this.budgetEnforcer.validateAll().overall.allowed) {
          yield this.createExecutionLogMessage({
            timestamp: Date.now(),
            nodeId: targetId,
            nodeType,
            message: `Loop breaker: budget exhausted before re-running '${targetId}'`,
            level: 'warn',
            metadata: { loopBreaker: true },
          });
          continue;
        }

        // Check loop breaker hard limit (FR-006, Constitution IV)
        // Use per-edge loopBreaker config if available, otherwise fall back to global config
        const maxIterations = edgeLoopBreaker?.maxIterations;
        const loopLimitCheck = this.loopBreakers.checkLoopIterationLimit(targetId, maxIterations);
        if (!loopLimitCheck.allowed && loopLimitCheck.forcedNodeConfig?.halt) {
          yield this.createExecutionLogMessage({
            timestamp: Date.now(),
            nodeId: targetId,
            nodeType,
            message: `Loop breaker HARD LIMIT: '${targetId}' reached max loop iterations (${this.loopBreakers.getLoopIterationCount(targetId)}/${maxIterations ?? (this.loopBreakers as any).config?.maxLoopIterations ?? 10}); execution halted`,
            level: 'error',
            metadata: { loopBreaker: true, hardLimit: true },
          });
          // Halt execution by yielding graph:failed message and returning
          yield this.createGraphFailedMessage(targetId, new Error(loopLimitCheck.reason), context);
          return;
        }

        // Record loop iteration for tracking
        this.loopBreakers.recordLoopIteration(targetId);

        traversals.set(targetId, count + 1);
        // Don't increment retry for loop traversals - they are not retries
        // this.loopBreakers.incrementRetry(targetId);
        const visitKey = `${targetId}#${count + 1}`;
        if (visited.has(visitKey)) continue;
        visited.add(visitKey);

        yield this.createExecutionLogMessage({
          timestamp: Date.now(),
          nodeId: targetId,
          nodeType,
          message: `Loop edge traversal ${count + 1}/${maxTraversals}: re-running '${targetId}'`,
          level: 'info',
          metadata: { loopTraversal: count + 1, source: sourceId },
        });

        const results = await this.executePhase(
          { nodeIds: [targetId], dependsOn: [] },
          graph,
          context,
          nodeStatuses,
          checkpointManager
        );

        for (const result of results) {
          nodeStatuses.set(result.nodeId, result.status);
          if (result.status === 'skipped' || result.status === 'idle') {
            yield this.createExecutionLogMessage({
              timestamp: Date.now(),
              nodeId: result.nodeId,
              nodeType,
              message: result.logMessage || `Loop target '${result.nodeId}' was skipped`,
              level: 'info',
              metadata: { skipped: true },
            });
            continue;
          }

          Object.assign(context.variables, result.outputValues);
          this.recordNodeOutputs(context.runId, result.nodeId, result.outputValues);

          let checkpointId = '';
          if (result.status === 'completed') {
            checkpointId = checkpointManager.save(
              context.runId,
              result.nodeId,
              {
                ...context,
                variables: { ...context.variables },
                history: this.historyFolder.export(),
              },
              graph.id
            );
            this.historyFolder.addCheckpoint(checkpointId, result.nodeId, '');
            yield this.createCheckpointMessage(checkpointId, result.nodeId, context.runId);
          }

          const logEntry = {
            timestamp: Date.now(),
            nodeId: result.nodeId,
            nodeType,
            message:
              result.logMessage ||
              (result.status === 'failed' ? `Loop target '${result.nodeId}' failed` : 'completed'),
            level: result.status === 'failed' ? 'error' : 'info',
            metadata: { output: result.outputValues, loopTraversal: count + 1 },
          };
          yield this.createExecutionLogMessage(logEntry);

          if (result.status === 'failed') {
            const failureError = result.error ?? new Error(`Loop target '${result.nodeId}' failed`);
            yield this.createNodeFailedMessage(
              result.nodeId,
              failureError,
              context.runId,
              result.outputValues
            );
          } else {
            yield this.createNodeCompletedMessage(
              result.nodeId,
              result.outputValues,
              logEntry,
              0,
              checkpointId,
              context.runId,
              nodeType
            );
          }
          frontier.push(result.nodeId);
        }
      }
    }
  }

  private gatherInputs(
    node: GraphNode,
    graph: GraphDefinition,
    context: ExecutionContext,
    nodeStatuses?: Map<string, NodeStatus>
  ): Record<string, unknown> {
    const inputs: Record<string, unknown> = { ...node.inputValues };

    // FR-047/FR-068: map each incoming edge's source output to its target input
    // so failure/always/condition payloads and verification inputs flow.
    const nodeOutputs = this.runNodeOutputs.get(context.runId);
    const executionLog = JSON.parse(this.historyFolder.export()) as Array<{
      nodeId: string;
      message: string;
      timestamp: number;
      nodeType: string;
      level: string;
      metadata?: Record<string, unknown>;
    }>;

    for (const edge of graph.edges) {
      if (edge.target !== node.id) continue;
      if (!edge.sourceHandle) continue;
      const sourceStatus = nodeStatuses?.get(edge.source);
      if (!this.isEdgeActive(edge, sourceStatus, context.runId)) continue;
      const sourceOutputs = nodeOutputs?.get(edge.source);
      const value = sourceOutputs?.[edge.sourceHandle];
      if (value === undefined) continue;
      const targetKey = edge.targetHandle ?? edge.sourceHandle;
      inputs[targetKey] = value;

      // Context flow control via edge.contextMode
      const contextMode = (edge as any).contextMode ?? 'full';
      const contextKeys = (edge as any).contextKeys ?? [];
      const includeLastMessage = (edge as any).includeLastMessage ?? false;

      // Get context to pass based on edge.contextMode
      let contextToPass: Record<string, unknown> = {};

      switch (contextMode) {
        case 'full':
          // Full context (backward compatible)
          for (const [key, value] of Object.entries(context.variables)) {
            if (!(key in inputs)) {
              contextToPass[key] = value;
            }
          }
          break;

        case 'lastMessage':
          // Only the last execution log message
          const lastLog = executionLog.filter(e => e.nodeId === edge.source).pop();
          if (lastLog) {
            contextToPass.lastMessage = lastLog.message;
            contextToPass.lastLogTimestamp = lastLog.timestamp;
            contextToPass.lastLogNodeId = lastLog.nodeId;
          }
          break;

        case 'custom':
          // Only specified keys
          for (const key of (edge as any).contextKeys ?? []) {
            if (context.variables[key] !== undefined && !(key in inputs)) {
              contextToPass[key] = context.variables[key];
            }
          }
          break;

        case 'none':
        default:
          // No context passed
          contextToPass = {};
          break;
      }

      // Merge context into inputs (edge-specific)
      for (const [key, value] of Object.entries(contextToPass)) {
        if (!(key in inputs)) {
          inputs[key] = value;
        }
      }

      // Include last message if requested
      if (includeLastMessage) {
        const lastLog = executionLog.filter(e => e.nodeId === edge.source).pop();
        if (lastLog) {
          inputs.__lastMessage = lastLog.message;
          inputs.__lastLogTimestamp = lastLog.timestamp;
          inputs.__lastLogNodeId = lastLog.nodeId;
        }
      }
    }

    return inputs;
  }

  private recordNodeOutputs(
    runId: string,
    nodeId: string,
    outputValues: Record<string, unknown>
  ): void {
    let outputs = this.runNodeOutputs.get(runId);
    if (!outputs) {
      outputs = new Map();
      this.runNodeOutputs.set(runId, outputs);
    }
    outputs.set(nodeId, outputValues);
  }

  /**
   * FR-037/FR-050: a node executes only when at least one incoming condition
   * matches the source's emitted payload. Nodes with no incoming edges (or with
   * no source status yet) are entry-like and execute.
   */
  private evaluateNodeGate(
    nodeId: string,
    graph: GraphDefinition,
    nodeStatuses: Map<string, NodeStatus>,
    runId: string
  ): { execute: boolean; reason?: string } {
    const incoming = graph.edges.filter(edge => edge.target === nodeId);
    if (incoming.length === 0) return { execute: true };

    const known = incoming.filter(edge => nodeStatuses.has(edge.source));
    if (known.length === 0) return { execute: true };

    const active = known.filter(edge =>
      this.isEdgeActive(edge, nodeStatuses.get(edge.source), runId)
    );
    if (active.length > 0) return { execute: true };

    if (known.length < incoming.length) {
      return { execute: false, reason: 'incoming source conditions are not settled' };
    }
    return { execute: false, reason: 'no incoming condition matched' };
  }

  /**
   * FR-058/FR-067/FR-069/FR-073: decide whether an edge carries a value from
   * the source node. Explicit-trio handles and instance-level dynamic handles
   * (`success`, `failure`, `always`, `error`, option ids, ordinary data ports)
   * must be judged by the payload actually emitted, not by node status alone.
   */
  private isEdgeActive(
    edge: GraphEdge,
    sourceStatus: NodeStatus | undefined,
    runId: string
  ): boolean {
    const outputs = this.runNodeOutputs.get(runId)?.get(edge.source);
    const handle = edge.sourceHandle;

    if (outputs && handle) {
      if (handle === 'success') return outputs.success !== undefined;
      if (handle === 'failure') {
        const value = outputs.failure;
        return Array.isArray(value) ? value.length > 0 : value !== undefined;
      }
      if (handle === 'always') return outputs.always !== undefined;
      if (handle === 'retry') return outputs.retry !== undefined;
      // A non-trio handle may still carry an explicit condition override
      // (for example a legacy failure edge from a data port).
      if (edge.condition === 'failure' || edge.condition === 'retry') {
        return sourceStatus ? this.edgeRouter.route(edge, sourceStatus) : false;
      }
      if (edge.condition === 'always') return true;
      // Derived variants (`X_success`/`X_failure`/`X_always`) and ordinary data,
      // option, confidence, and error handles: active when emitted.
      return outputs[handle] !== undefined;
    }

    return sourceStatus ? this.edgeRouter.route(edge, sourceStatus) : true;
  }

  /**
   * Node ids that belong to a valid tagged fan-out group. They execute only as
   * per-element copies, never in the top-level plan.
   */
  private getFanoutGroupNodeIds(graph: GraphDefinition): Set<string> {
    const expander = new FanoutExpander();
    const ids = new Set<string>();
    for (const node of graph.nodes) {
      if (node.type !== 'array-fanout') continue;
      const resolution = expander.resolveGroup(graph, node.id);
      if (!resolution.valid) continue;
      for (const groupNodeId of resolution.groupNodeIds ?? []) ids.add(groupNodeId);
    }
    return ids;
  }

  /**
   * Extracts file paths from node inputs based on node type.
   */
  private extractPathsFromInputs(node: GraphNode, inputs: Record<string, unknown>): string[] {
    const paths: string[] = [];

    switch (node.type) {
      case 'file-getter':
        // file-getter reads files
        if (inputs.path && typeof inputs.path === 'string') paths.push(inputs.path);
        if (inputs.pattern && typeof inputs.pattern === 'string') paths.push(inputs.pattern);
        break;
      case 'manipulate':
        // manipulate writes/edits/deletes files
        if (inputs.path && typeof inputs.path === 'string') paths.push(inputs.path);
        break;
      case 'build-run':
        // build-run executes commands - check for paths in args
        if (inputs.args && Array.isArray(inputs.args)) {
          for (const arg of inputs.args) {
            if (
              typeof arg === 'string' &&
              (arg.startsWith('/') || arg.startsWith('./') || arg.startsWith('~'))
            ) {
              paths.push(arg);
            }
          }
        }
        break;
      case 'user-interaction':
        // user-interaction may access files
        break;
    }

    // If no specific paths found, use current working directory
    if (paths.length === 0) {
      paths.push('.');
    }

    return paths;
  }

  /**
   * Extracts file operations from inputs for a given node type.
   */
  private extractFileOpsFromInputs(
    node: GraphNode,
    inputs: Record<string, unknown>
  ): Array<{ path: string; operation: string }> {
    const ops: Array<{ path: string; operation: string }> = [];

    switch (node.type) {
      case 'file-getter':
        // file-getter reads files
        if (inputs.path && typeof inputs.path === 'string')
          ops.push({ path: inputs.path, operation: 'read' });
        if (inputs.pattern && typeof inputs.pattern === 'string')
          ops.push({ path: inputs.pattern, operation: 'read' });
        break;
      case 'manipulate':
        // manipulate writes/edits/deletes files
        if (inputs.path && typeof inputs.path === 'string') {
          const operation = (inputs.operation as string) || 'write';
          ops.push({ path: inputs.path, operation });
        }
        break;
      case 'build-run':
        // build-run executes commands
        break;
      case 'user-interaction':
        break;
      case 'reasoner':
        // reasoner may perform file operations via config
        if (inputs.path && typeof inputs.path === 'string') {
          const operation = (inputs.operation as string) || 'write';
          ops.push({ path: inputs.path, operation });
        }
        break;
    }

    return ops;
  }

  /**
   * Gets the file operation action for a node type.
   */
  private getActionForNodeType(
    nodeType: NodeType
  ): 'read' | 'write' | 'edit' | 'delete' | 'execute' {
    switch (nodeType) {
      case 'file-getter':
        return 'read';
      case 'manipulate':
        return 'write'; // covers write, edit, delete
      case 'build-run':
        return 'execute';
      case 'user-interaction':
        return 'read'; // user interaction may read files
      default:
        return 'read';
    }
  }

  private validateGraph(graph: GraphDefinition): {
    valid: boolean;
    errors: Array<{ code: string; message: string }>;
  } {
    const errors: Array<{ code: string; message: string }> = [];

    // Check entry points exist
    const entryPoints = graph.metadata?.entryPoints || [];
    for (const ep of entryPoints) {
      if (!graph.nodes.some(n => n.id === ep)) {
        errors.push({
          code: 'GRAPH_ENTRY_POINTS_MISSING',
          message: `Entry point ${ep} not found in nodes`,
        });
      }
    }

    // Check for cycles
    try {
      this.dependencyResolver.detectCycles(graph.nodes, graph.edges);
    } catch (error) {
      errors.push({ code: 'GRAPH_CYCLE_DETECTED', message: (error as Error).message });
    }

    // Check orphans. Tagged fan-out members execute as per-element copies, so
    // they are not orphans even when unreachable from an entry point (FR-075).
    const fanoutMemberIds = this.getFanoutGroupNodeIds(graph);
    const orphans = this.dependencyResolver
      .findOrphans(graph.nodes, graph.edges, entryPoints)
      .filter(nodeId => !fanoutMemberIds.has(nodeId));
    if (orphans.length > 0) {
      errors.push({ code: 'GRAPH_ORPHAN_NODES', message: `Orphan nodes: ${orphans.join(', ')}` });
    }

    return { valid: errors.length === 0, errors };
  }

  private createGraphStartedMessage(
    graph: GraphDefinition,
    plan: ExecutionPlan,
    context: ExecutionContext
  ): ProtocolMessage {
    return {
      type: 'graph:started',
      id: `msg-${Date.now()}` as ID,
      timestamp: Date.now(),
      payload: {
        runId: context.runId,
        graphId: graph.id,
        entryNodes: plan.entryPoints,
      },
    };
  }

  private createGraphCompletedMessage(context: ExecutionContext): ProtocolMessage {
    return {
      type: 'graph:completed',
      id: `msg-${Date.now()}` as ID,
      timestamp: Date.now(),
      payload: {
        runId: context.runId,
        graphId: context.graphId,
        finalVariables: context.variables,
        executionLog: [],
        durationMs: 0,
      },
    };
  }

  private createGraphFailedMessage(
    nodeId: string,
    error: Error,
    context: ExecutionContext
  ): ProtocolMessage {
    return {
      type: 'graph:failed',
      id: `msg-${Date.now()}` as ID,
      timestamp: Date.now(),
      payload: {
        runId: context.runId,
        graphId: context.graphId,
        error: { code: 'EXECUTION_FAILED', message: error.message, recoverable: false },
        failedNodeId: nodeId,
        executionLog: [],
        durationMs: 0,
      },
    };
  }

  private createNodeFailedMessage(
    nodeId: string,
    error: Error,
    runId: string,
    partialOutput?: Record<string, unknown>
  ): ProtocolMessage {
    return {
      type: 'node:failed',
      id: `msg-${Date.now()}` as ID,
      timestamp: Date.now(),
      payload: {
        runId,
        nodeId,
        error: { code: 'NODE_EXECUTION_FAILED', message: error.message, recoverable: true },
        retryable: false,
        ...(partialOutput ? { partialOutput } : {}),
      },
    };
  }

  private createCheckpointMessage(
    checkpointId: string,
    nodeId: string,
    runId: string
  ): ProtocolMessage {
    return {
      type: 'execution:checkpoint',
      id: `msg-${Date.now()}` as ID,
      timestamp: Date.now(),
      payload: {
        checkpointId,
        nodeId,
        runId,
      },
    };
  }

  private createErrorMessage(code: string, message: string, _runId: string): ProtocolMessage {
    return {
      type: 'error',
      id: `msg-${Date.now()}` as ID,
      timestamp: Date.now(),
      payload: {},
      error: { code, message, recoverable: false },
    };
  }

  /** Get (or create) the control state for a run. */
  private getControl(runId: string): ExecutionControl {
    let control = this.executionControls.get(runId);
    if (!control) {
      control = {
        paused: false,
        stopped: false,
        stepMode: false,
        stepCredits: 0,
        waiters: [],
      };
      this.executionControls.set(runId, control);
    }
    return control;
  }

  /** Release every coroutine waiting on a control-state change. */
  private releaseControlWaiters(control: ExecutionControl): void {
    const waiters = control.waiters.splice(0);
    for (const waiter of waiters) {
      waiter();
    }
  }

  /** Pause a run after the nodes currently executing complete. */
  async pause(runId: string): Promise<void> {
    const control = this.getControl(runId);
    control.paused = true;
  }

  /** Resume a paused run. */
  async resume(runId: string): Promise<void> {
    const control = this.getControl(runId);
    control.paused = false;
    control.stepMode = false;
    this.releaseControlWaiters(control);
  }

  /** Stop a run. Nodes already executing are allowed to finish. */
  async stop(runId: string): Promise<void> {
    const control = this.getControl(runId);
    control.stopped = true;
    control.paused = false;
    this.releaseControlWaiters(control);
  }

  /** Enable single-step mode and grant one node execution. */
  async step(runId: string): Promise<void> {
    const control = this.getControl(runId);
    control.stepMode = true;
    control.stepCredits += 1;
    control.paused = false;
    this.releaseControlWaiters(control);
  }

  /** True when the run is paused. */
  isPaused(runId: string): boolean {
    return this.getControl(runId).paused;
  }

  /** True when the run has been stopped. */
  isStopped(runId: string): boolean {
    return this.getControl(runId).stopped;
  }

  /**
   * Block until the run is allowed to execute another node.
   * Returns false when the run has been stopped.
   */
  private async waitForControl(runId: string): Promise<boolean> {
    const control = this.getControl(runId);
    // eslint-disable-next-line no-constant-condition
    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (control.stopped) {
        return false;
      }
      if (control.stepMode) {
        if (control.stepCredits > 0) {
          control.stepCredits -= 1;
          return true;
        }
        control.paused = true;
      }
      if (!control.paused) {
        return true;
      }
      await new Promise<void>(resolve => control.waiters.push(resolve));
    }
  }

  /**
   * Block while the run is paused or stopped. Unlike {@link waitForControl},
   * this does not consume single-step credits; step credits are granted at the
   * execution-unit level.
   */
  private async waitForPauseOrStop(runId: string): Promise<boolean> {
    const control = this.getControl(runId);
    // eslint-disable-next-line no-constant-condition
    while (true) {
      if (control.stopped) {
        return false;
      }
      if (!control.paused) {
        return true;
      }
      await new Promise<void>(resolve => control.waiters.push(resolve));
    }
  }

  /**
   * Generator form of {@link waitForControl} that emits a `graph:paused`
   * message when the run is paused.
   */
  private async *waitForControlMessages(context: ExecutionContext): AsyncIterable<ProtocolMessage> {
    const control = this.getControl(context.runId);
    let pauseNotified = false;
    while (true) {
      if (control.stopped) {
        return;
      }
      if (control.stepMode) {
        if (control.stepCredits > 0) {
          control.stepCredits -= 1;
          return;
        }
        control.paused = true;
      }
      if (!control.paused) {
        return;
      }
      if (!pauseNotified) {
        pauseNotified = true;
        yield this.createGraphPausedMessage(context.runId);
      }
      // Re-check after yielding: a resume/step may have arrived while the
      // consumer was handling the paused message.
      if (!control.paused || control.stopped) {
        continue;
      }
      await new Promise<void>(resolve => control.waiters.push(resolve));
    }
  }

  private createGraphPausedMessage(runId: string): ProtocolMessage {
    return {
      type: 'graph:paused',
      id: `msg-${Date.now()}` as ID,
      timestamp: Date.now(),
      payload: { runId },
    };
  }

  private createGraphStoppedMessage(context: ExecutionContext): ProtocolMessage {
    return {
      type: 'graph:failed',
      id: `msg-${Date.now()}` as ID,
      timestamp: Date.now(),
      payload: {
        runId: context.runId,
        graphId: context.graphId,
        error: {
          code: 'GRAPH_STOPPED',
          message: 'Graph execution stopped by user',
          recoverable: true,
        },
        failedNodeId: '',
        executionLog: [],
        durationMs: 0,
      },
    };
  }
}
