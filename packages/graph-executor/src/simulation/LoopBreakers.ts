import type { NodeType, NodeStatus, RetryPolicy, ExecutionContext } from '@graphiteweaver/shared';

/**
 * LoopBreakers implements all deterministic guards per FR-020, Constitution IV:
 * - RetryLimiter: max 3 retries per node (configurable via RetryPolicy)
 * - ToolRepetitionGuard: 3× same tool call without verification → force VerificationNode
 * - SuccessWithoutVerifyGuard: 5× successful node executions without VerificationNode → force BuildRunNode + VerificationNode
 * - ReadBeforeEditGate: ReasonerNode must call FileGetterNode before any ManipulateNode/Write operation
 * - AntiReadRules: Prevent re-reading unchanged files within same context window
 */

export interface LoopBreakerConfig {
  retryPolicy: RetryPolicy;
  maxSameToolWithoutVerify: number;
  maxSuccessWithoutVerify: number;
  requireReadBeforeEdit: boolean;
  antiReadEnabled: boolean;
  /** Maximum loop iterations before hard halt (FR-006). Default: 10. */
  maxLoopIterations: number;
}

export interface LoopBreakerResult {
  allowed: boolean;
  reason?: string;
  forcedNodeType?: NodeType;
  forcedNodeConfig?: Record<string, unknown>;
}

interface ToolCallRecord {
  toolName: string;
  timestamp: number;
  nodeId: string;
  argsHash: string;
}

interface FileReadRecord {
  path: string;
  timestamp: number;
  contentHash: string;
}

interface NodeExecutionRecord {
  nodeId: string;
  nodeType: NodeType;
  timestamp: number;
  status: NodeStatus;
}

export class LoopBreakers {
  private config: LoopBreakerConfig;
  private retryCounts: Map<string, number> = new Map();
  private toolCallHistory: ToolCallRecord[] = [];
  private nodeExecutionHistory: NodeExecutionRecord[] = [];
  private fileReadHistory: FileReadRecord[] = [];
  private successfulExecutionsSinceVerify: number = 0;
  private lastVerificationNodeIndex: number = -1;
  /** FR-020: the success guard only applies when the graph has no verification. */
  private graphHasVerification: boolean = false;
  /** Loop iteration tracking for hard limit (FR-006). */
  private loopIterationCounts: Map<string, number> = new Map();

  constructor(config?: Partial<LoopBreakerConfig>) {
    this.config = {
      retryPolicy: config?.retryPolicy || {
        maxAttempts: 3,
        baseDelayMs: 1000,
        maxDelayMs: 30000,
        backoffMultiplier: 2,
      },
      maxSameToolWithoutVerify: config?.maxSameToolWithoutVerify ?? 3,
      maxSuccessWithoutVerify: config?.maxSuccessWithoutVerify ?? 5,
      requireReadBeforeEdit: config?.requireReadBeforeEdit ?? true,
      antiReadEnabled: config?.antiReadEnabled ?? true,
      maxLoopIterations: config?.maxLoopIterations ?? 10,
    };
  }

  /**
   * Checks if a node can be retried based on retry policy.
   */
  checkRetryLimit(nodeId: string): LoopBreakerResult {
    const currentRetries = this.retryCounts.get(nodeId) || 0;
    const maxRetries = this.config.retryPolicy.maxAttempts - 1; // maxAttempts includes first attempt

    if (currentRetries >= maxRetries) {
      return {
        allowed: false,
        reason: `Node ${nodeId} exceeded max retries (${maxRetries})`,
      };
    }

    return { allowed: true };
  }

  /**
   * Increments retry count for a node.
   */
  incrementRetry(nodeId: string): void {
    const current = this.retryCounts.get(nodeId) || 0;
    this.retryCounts.set(nodeId, current + 1);
  }

  /**
   * Resets retry count for a node (e.g., on successful completion).
   */
  resetRetry(nodeId: string): void {
    this.retryCounts.delete(nodeId);
  }

  /**
   * Records a tool call for repetition tracking.
   */
  recordToolCall(toolName: string, nodeId: string, args: unknown): void {
    const argsHash = this.hashArgs(args);
    this.toolCallHistory.push({
      toolName,
      timestamp: Date.now(),
      nodeId,
      argsHash,
    });

    // Keep only recent history (last 50 calls)
    if (this.toolCallHistory.length > 50) {
      this.toolCallHistory = this.toolCallHistory.slice(-50);
    }
  }

  /**
   * Checks if the same tool has been called too many times without verification.
   */
  checkToolRepetition(): LoopBreakerResult {
    if (this.toolCallHistory.length < this.config.maxSameToolWithoutVerify) {
      return { allowed: true };
    }

    // Check last N calls for same tool
    const recentCalls = this.toolCallHistory.slice(-this.config.maxSameToolWithoutVerify);
    const firstTool = recentCalls[0].toolName;

    const allSameTool = recentCalls.every(call => call.toolName === firstTool);
    const allSameArgs = recentCalls.every(call => call.argsHash === firstTool);

    if (allSameTool && allSameArgs) {
      return {
        allowed: false,
        reason: `Tool ${firstTool} called ${this.config.maxSameToolWithoutVerify} times with same arguments without verification`,
        forcedNodeType: 'verification',
        forcedNodeConfig: {
          reason: `Forced verification due to repeated ${firstTool} calls`,
          checkType: 'tool_repetition',
        },
      };
    }

    return { allowed: true };
  }

  /**
   * Records a node execution for success tracking.
   */
  recordNodeExecution(nodeId: string, nodeType: NodeType, status: NodeStatus): void {
    this.nodeExecutionHistory.push({
      nodeId,
      nodeType,
      timestamp: Date.now(),
      status,
    });

    // Keep only recent history
    if (this.nodeExecutionHistory.length > 100) {
      this.nodeExecutionHistory = this.nodeExecutionHistory.slice(-100);
    }

    // Track successful executions since last verification
    if (status === 'completed') {
      if (nodeType === 'verification') {
        this.successfulExecutionsSinceVerify = 0;
        this.lastVerificationNodeIndex = this.nodeExecutionHistory.length - 1;
      } else {
        this.successfulExecutionsSinceVerify++;
      }
    }
  }

  /**
   * Tells the guards whether the graph contains a Verification node. Graphs with
   * verification are bounded by the retry limiter instead of the success-streak
   * escape hatch (FR-020, matching the Python backend).
   */
  setGraphHasVerification(value: boolean): void {
    this.graphHasVerification = value;
  }

  /**
   * Checks if too many successful executions occurred without verification.
   */
  checkSuccessWithoutVerify(): LoopBreakerResult {
    if (this.graphHasVerification) {
      return { allowed: true };
    }
    if (this.successfulExecutionsSinceVerify < this.config.maxSuccessWithoutVerify) {
      return { allowed: true };
    }

    return {
      allowed: false,
      reason: `${this.successfulExecutionsSinceVerify} successful node executions without verification (max: ${this.config.maxSuccessWithoutVerify})`,
      forcedNodeType: 'build-run',
      forcedNodeConfig: {
        reason: 'Forced build-run + verification due to success streak without verification',
        command: 'npm test',
        captureOutput: true,
        requireApproval: false,
      },
    };
  }

  /**
   * Records a file read for anti-read tracking.
   */
  recordFileRead(path: string, content: string): void {
    if (!this.config.antiReadEnabled) return;

    const contentHash = this.hashContent(content);
    this.fileReadHistory.push({
      path,
      timestamp: Date.now(),
      contentHash,
    });

    // Keep only recent history
    if (this.fileReadHistory.length > 200) {
      this.fileReadHistory = this.fileReadHistory.slice(-200);
    }
  }

  /**
   * Checks if a file has been read recently with unchanged content (anti-read rule).
   */
  checkAntiRead(path: string, currentContent: string): LoopBreakerResult {
    if (!this.config.antiReadEnabled) return { allowed: true };

    const currentHash = this.hashContent(currentContent);
    const recentRead = this.fileReadHistory.find(
      r => r.path === path && r.contentHash === currentHash
    );

    if (recentRead) {
      const timeSinceRead = Date.now() - recentRead.timestamp;
      // Consider it a duplicate read if within 5 minutes
      if (timeSinceRead < 5 * 60 * 1000) {
        return {
          allowed: false,
          reason: `File ${path} was read recently with unchanged content (anti-read rule)`,
        };
      }
    }

    return { allowed: true };
  }

  /**
   * Checks read-before-edit gate for ReasonerNode.
   */
  checkReadBeforeEdit(
    nodeType: NodeType,
    fileOps: Array<{ path: string; operation: string }>
  ): LoopBreakerResult {
    if (!this.config.requireReadBeforeEdit) return { allowed: true };

    // Only applies to ReasonerNode attempting write/edit/delete
    if (nodeType !== 'reasoner') return { allowed: true };

    const writeOps = fileOps.filter(
      op => op.operation === 'write' || op.operation === 'edit' || op.operation === 'delete'
    );

    for (const op of writeOps) {
      const hasRead = this.fileReadHistory.some(r => r.path === op.path);
      if (!hasRead) {
        return {
          allowed: false,
          reason: `ReasonerNode attempting ${op.operation} on ${op.path} without prior read (read-before-edit gate)`,
          forcedNodeType: 'file-getter',
          forcedNodeConfig: {
            operation: 'read_file',
            path: op.path,
            reason: 'Required read before edit',
          },
        };
      }
    }

    return { allowed: true };
  }

  /**
   * Validates all loop breakers at a node transition point.
   * Returns the first violation found, or allowed if all pass.
   */
  validateAtNodeTransition(
    nodeId: string,
    nodeType: NodeType,
    status: NodeStatus,
    _context: ExecutionContext
  ): LoopBreakerResult {
    // Check retry limit on failure
    if (status === 'failed') {
      const retryCheck = this.checkRetryLimit(nodeId);
      if (!retryCheck.allowed) return retryCheck;
    }

    // Check tool repetition
    const toolCheck = this.checkToolRepetition();
    if (!toolCheck.allowed) return toolCheck;

    // Check success streak without verification
    const successCheck = this.checkSuccessWithoutVerify();
    if (!successCheck.allowed) return successCheck;

    return { allowed: true };
  }

  /**
   * Maximum loop-edge traversals allowed for a target before the loop breaker
   * stops the back-route (FR-084). Mirrors the configured retry allowance.
   */
  getMaxLoopTraversals(): number {
    return Math.max(1, this.config.retryPolicy.maxAttempts - 1);
  }

  /**
   * Records a loop iteration for a target node.
   */
  recordLoopIteration(targetNodeId: string): number {
    const current = this.loopIterationCounts.get(targetNodeId) || 0;
    const newCount = current + 1;
    this.loopIterationCounts.set(targetNodeId, newCount);
    return newCount;
  }

  /**
   * Checks if loop iteration has exceeded the hard limit (FR-006).
   * Returns a result indicating halt if maxLoopIterations is reached.
   * Accepts optional per-edge maxIterations override.
   */
  checkLoopIterationLimit(targetNodeId: string, maxIterations?: number): LoopBreakerResult {
    const count = this.loopIterationCounts.get(targetNodeId) || 0;
    const limit = maxIterations ?? this.config.maxLoopIterations;
    if (count >= limit) {
      return {
        allowed: false,
        reason: `Loop iteration limit reached for node ${targetNodeId}: ${count}/${limit}`,
        forcedNodeType: 'verification',
        forcedNodeConfig: {
          reason: `Hard halt: Loop iteration limit (${limit}) reached`,
          checkType: 'loop_hard_limit',
          halt: true,
        },
      };
    }
    return { allowed: true };
  }

  /**
   * Gets current loop iteration count for a node.
   */
  getLoopIterationCount(targetNodeId: string): number {
    return this.loopIterationCounts.get(targetNodeId) || 0;
  }

  /**
   * Resets loop iteration count for a node (e.g., on successful exit from loop).
   */
  resetLoopIteration(targetNodeId: string): void {
    this.loopIterationCounts.delete(targetNodeId);
  }

  /**
   * Gets current statistics for debugging/monitoring.
   */
  getStats(): {
    retryCounts: Record<string, number>;
    toolCallHistoryLength: number;
    nodeExecutionHistoryLength: number;
    successfulExecutionsSinceVerify: number;
    fileReadHistoryLength: number;
    loopIterationCounts: Record<string, number>;
  } {
    return {
      retryCounts: Object.fromEntries(this.retryCounts),
      toolCallHistoryLength: this.toolCallHistory.length,
      nodeExecutionHistoryLength: this.nodeExecutionHistory.length,
      successfulExecutionsSinceVerify: this.successfulExecutionsSinceVerify,
      fileReadHistoryLength: this.fileReadHistory.length,
      loopIterationCounts: Object.fromEntries(this.loopIterationCounts),
    };
  }

  /**
   * Resets all loop breaker state.
   */
  reset(): void {
    this.retryCounts.clear();
    this.toolCallHistory = [];
    this.nodeExecutionHistory = [];
    this.fileReadHistory = [];
    this.successfulExecutionsSinceVerify = 0;
    this.lastVerificationNodeIndex = -1;
    this.loopIterationCounts.clear();
  }

  private hashArgs(args: unknown): string {
    return JSON.stringify(args).slice(0, 100);
  }

  private hashContent(content: string): string {
    // Simple hash for content comparison
    let hash = 0;
    for (let i = 0; i < content.length; i++) {
      hash = (hash << 5) - hash + content.charCodeAt(i);
      hash |= 0;
    }
    return hash.toString(16);
  }

  /**
   * Exports loop breaker state for checkpoint persistence.
   */
  export(): string {
    return JSON.stringify({
      retryCounts: Object.fromEntries(this.retryCounts),
      toolCallHistory: this.toolCallHistory,
      nodeExecutionHistory: this.nodeExecutionHistory,
      fileReadHistory: this.fileReadHistory,
      successfulExecutionsSinceVerify: this.successfulExecutionsSinceVerify,
      lastVerificationNodeIndex: this.lastVerificationNodeIndex,
      graphHasVerification: this.graphHasVerification,
      loopIterationCounts: Object.fromEntries(this.loopIterationCounts),
      config: this.config,
    });
  }

  /**
   * Imports loop breaker state from checkpoint.
   */
  import(json: string): void {
    const data = JSON.parse(json);
    this.retryCounts = new Map(Object.entries(data.retryCounts || {}));
    this.toolCallHistory = data.toolCallHistory || [];
    this.nodeExecutionHistory = data.nodeExecutionHistory || [];
    this.fileReadHistory = data.fileReadHistory || [];
    this.successfulExecutionsSinceVerify = data.successfulExecutionsSinceVerify || 0;
    this.lastVerificationNodeIndex = data.lastVerificationNodeIndex || -1;
    this.graphHasVerification = data.graphHasVerification || false;
    this.loopIterationCounts = new Map(Object.entries(data.loopIterationCounts || {}));
    if (data.config) {
      this.config = { ...this.config, ...data.config };
    }
  }
}
