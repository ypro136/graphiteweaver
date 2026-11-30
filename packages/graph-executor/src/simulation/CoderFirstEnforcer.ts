import type { FileOperation, NodeType } from '@graphiteweaver/shared';

/**
 * CoderFirstEnforcer implements CODER-FIRST policy per Constitution V and FR-019.
 * Tracks file writes and validates that 90-100% originate from CoderNode output.
 * Rejects ReasonerNode direct writes.
 */
export class CoderFirstEnforcer {
  private fileWrites: FileOperation[] = [];
  private coderCalls: string[] = [];
  private totalWrites = 0;
  private coderOriginatedWrites = 0;
  private directViolations: string[] = [];
  private coderOwnedPaths = new Set<string>();
  private lastCoderPaths: string[] = [];

  /**
   * Records a file write operation with its originating node.
   *
   * Manipulate/BuildRun nodes apply a CoderNode's output; their writes are
   * attributed to the coder call that produced the file. Only writes that
   * cannot be traced to a coder output are violations (FR-019, Constitution V).
   */
  recordFileWrite(operation: FileOperation, nodeType: NodeType): void {
    if (
      operation.operation !== 'write' &&
      operation.operation !== 'edit' &&
      operation.operation !== 'delete'
    ) {
      // Reads/executes are not file writes and never count as violations.
      return;
    }

    this.fileWrites.push(operation);

    if (nodeType === 'coder') {
      this.totalWrites++;
      this.coderOriginatedWrites++;
      this.coderCalls.push(operation.path);
      this.coderOwnedPaths.add(operation.path);
      this.lastCoderPaths.push(operation.path);
      return;
    }

    if ((nodeType === 'manipulate' || nodeType === 'build-run') && this.lastCoderPaths.length > 0) {
      this.totalWrites++;
      this.coderOriginatedWrites++;
      this.coderOwnedPaths.add(operation.path);
      return;
    }

    this.totalWrites++;
    this.directViolations.push(
      `${nodeType} node '${operation.nodeId}' wrote '${operation.path}' (${operation.operation}) without a CoderNode output`
    );

    if (
      nodeType === 'reasoner' &&
      (operation.operation === 'write' ||
        operation.operation === 'edit' ||
        operation.operation === 'delete')
    ) {
      console.warn(
        `[CoderFirstEnforcer] ReasonerNode direct file write detected: ${operation.path} (${operation.operation}). This violates CODER-FIRST policy.`
      );
    }
  }

  /** Returns true when the path is owned by a CoderNode output. */
  ownsPath(path: string): boolean {
    return this.coderOwnedPaths.has(path);
  }

  /**
   * Records a call_coder invocation.
   */
  recordCoderCall(callId: string): void {
    this.coderCalls.push(callId);
  }

  /**
   * Validates CODER-FIRST compliance.
   * Returns true if >= 90% of writes originate from CoderNode.
   */
  validate(): { compliant: boolean; percentage: number; violations: string[] } {
    const violations: string[] = [];

    if (this.totalWrites === 0) {
      return { compliant: true, percentage: 100, violations: [] };
    }

    const percentage = (this.coderOriginatedWrites / this.totalWrites) * 100;

    if (percentage < 90) {
      violations.push(
        `CODER-FIRST compliance: only ${percentage.toFixed(1)}% of file writes originate from CoderNode (required: >= 90%)`
      );
    }

    // Writes that could not be attributed to a CoderNode output.
    violations.push(...this.directViolations);

    return {
      compliant: percentage >= 90 && violations.length === 0,
      percentage,
      violations,
    };
  }

  /**
   * Gets current statistics.
   */
  getStats(): { totalWrites: number; coderWrites: number; percentage: number } {
    return {
      totalWrites: this.totalWrites,
      coderWrites: this.coderOriginatedWrites,
      percentage:
        this.totalWrites > 0 ? (this.coderOriginatedWrites / this.totalWrites) * 100 : 100,
    };
  }

  /**
   * Resets the enforcer state.
   */
  reset(): void {
    this.fileWrites = [];
    this.coderCalls = [];
    this.totalWrites = 0;
    this.coderOriginatedWrites = 0;
    this.directViolations = [];
    this.coderOwnedPaths = new Set<string>();
    this.lastCoderPaths = [];
  }
}
