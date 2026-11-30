import type { GraphEdge, NodeStatus } from '@graphiteweaver/shared';

/**
 * EdgeRouter implements conditional edge traversal logic per graph-schema.md.
 * Handles success/failure/retry/always conditions.
 */
export class EdgeRouter {
  /**
   * Determines if an edge should be traversed based on the source node's status.
   */
  route(edge: GraphEdge, sourceStatus: NodeStatus): boolean {
    const condition = edge.condition || 'always';

    switch (condition) {
      case 'success':
        return sourceStatus === 'completed';
      case 'failure':
        return sourceStatus === 'failed';
      case 'retry':
        return sourceStatus === 'retrying';
      case 'always':
      default:
        return true;
    }
  }

  /**
   * Gets the next node IDs that should be executed based on completed node and edge conditions.
   */
  getNextNodes(edges: GraphEdge[], completedNodeId: string, status: NodeStatus): string[] {
    const nextNodes: string[] = [];

    for (const edge of edges) {
      if (edge.source === completedNodeId && this.route(edge, status)) {
        nextNodes.push(edge.target);
      }
    }

    return nextNodes;
  }

  /**
   * Gets all outgoing edges from a node that match the given status.
   */
  getMatchingEdges(edges: GraphEdge[], sourceNodeId: string, status: NodeStatus): GraphEdge[] {
    return edges.filter(edge => edge.source === sourceNodeId && this.route(edge, status));
  }
}
