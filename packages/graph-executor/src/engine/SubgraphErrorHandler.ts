import type { GraphEdge, ID } from '@graphiteweaver/shared';

/**
 * SubgraphErrorHandler implements error propagation for subgraph execution.
 * Per FR-010: subgraph failure → parent node failure → conditional "failure" edge traversal
 * Subgraph timeout → parent handles via conditional edges
 */

export interface SubgraphErrorConfig {
  parentGraphEdges: GraphEdge[];
  parentNodeId: ID;
  subgraphId: string;
}

export interface SubgraphErrorResult {
  shouldFailParent: boolean;
  failureEdgeTarget?: ID;
  error?: Error;
  timeoutAction?: 'fail' | 'retry' | 'continue';
}

export class SubgraphErrorHandler {
  private config: SubgraphErrorConfig;

  constructor(config: SubgraphErrorConfig) {
    this.config = config;
  }

  /**
   * Handles a subgraph execution error.
   * Determines if parent node should fail and which failure edge to traverse.
   */
  handleSubgraphError(error: Error, _isTimeout: boolean = false): SubgraphErrorResult {
    // Find failure edges from parent node
    const failureEdges = this.config.parentGraphEdges.filter(
      edge => edge.source === this.config.parentNodeId && edge.condition === 'failure'
    );

    if (failureEdges.length > 0) {
      // Traverse first failure edge
      const targetEdge = failureEdges[0];
      return {
        shouldFailParent: true,
        failureEdgeTarget: targetEdge.target as ID,
        error,
      };
    }

    // No failure edge - check for always edges as fallback
    const alwaysEdges = this.config.parentGraphEdges.filter(
      edge => edge.source === this.config.parentNodeId && edge.condition === 'always'
    );

    if (alwaysEdges.length > 0) {
      const targetEdge = alwaysEdges[0];
      return {
        shouldFailParent: true,
        failureEdgeTarget: targetEdge.target as ID,
        error,
      };
    }

    // No failure or always edge - parent graph fails
    return {
      shouldFailParent: true,
      error,
    };
  }

  /**
   * Handles subgraph timeout.
   */
  handleTimeout(): SubgraphErrorResult {
    // Find failure edges for timeout
    const failureEdges = this.config.parentGraphEdges.filter(
      edge => edge.source === this.config.parentNodeId && edge.condition === 'failure'
    );

    if (failureEdges.length > 0) {
      const targetEdge = failureEdges[0];
      return {
        shouldFailParent: true,
        failureEdgeTarget: targetEdge.target as ID,
        error: new Error(`Subgraph ${this.config.subgraphId} timed out`),
        timeoutAction: 'fail',
      };
    }

    // Check for retry edges
    const retryEdges = this.config.parentGraphEdges.filter(
      edge => edge.source === this.config.parentNodeId && edge.condition === 'retry'
    );

    if (retryEdges.length > 0) {
      const targetEdge = retryEdges[0];
      return {
        shouldFailParent: true,
        failureEdgeTarget: targetEdge.target as ID,
        error: new Error(`Subgraph ${this.config.subgraphId} timed out`),
        timeoutAction: 'retry',
      };
    }

    // Default to fail
    return {
      shouldFailParent: true,
      error: new Error(`Subgraph ${this.config.subgraphId} timed out`),
      timeoutAction: 'fail',
    };
  }

  /**
   * Handles successful subgraph completion.
   * Returns success edge target if exists.
   */
  handleSuccess(): { shouldContinue: boolean; successEdgeTarget?: ID } {
    const successEdges = this.config.parentGraphEdges.filter(
      edge => edge.source === this.config.parentNodeId && edge.condition === 'success'
    );

    if (successEdges.length > 0) {
      return {
        shouldContinue: true,
        successEdgeTarget: successEdges[0].target as ID,
      };
    }

    // Check always edges
    const alwaysEdges = this.config.parentGraphEdges.filter(
      edge => edge.source === this.config.parentNodeId && edge.condition === 'always'
    );

    if (alwaysEdges.length > 0) {
      return {
        shouldContinue: true,
        successEdgeTarget: alwaysEdges[0].target as ID,
      };
    }

    // No explicit success edge - continue to next node in execution plan
    return { shouldContinue: true };
  }

  /**
   * Updates the parent graph edges configuration.
   */
  updateParentEdges(edges: GraphEdge[]): void {
    this.config.parentGraphEdges = edges;
  }
}
