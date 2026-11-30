import type { GraphNode, GraphEdge } from '@graphiteweaver/shared';

/**
 * CycleDetector implements Kahn's algorithm for dependsOn cycle detection.
 * O(V+E) complexity per research.md R-005.
 */
export class CycleDetector {
  /**
   * Detects cycles in the graph using Kahn's topological sort.
   * Returns array of cycles found (each cycle is an array of node IDs).
   */
  detectCycles(nodes: GraphNode[], edges: GraphEdge[]): string[][] {
    const nodeMap = new Map(nodes.map(n => [n.id, n]));
    const adjacency = new Map<string, string[]>();
    const inDegree = new Map<string, number>();

    for (const node of nodes) {
      adjacency.set(node.id, []);
      inDegree.set(node.id, 0);
    }

    // Build adjacency from dependsOn
    for (const node of nodes) {
      if (node.dependsOn) {
        for (const depId of node.dependsOn) {
          if (nodeMap.has(depId)) {
            adjacency.get(depId)!.push(node.id);
            inDegree.set(node.id, (inDegree.get(node.id) || 0) + 1);
          }
        }
      }
    }

    // Also build adjacency from edges (for conditional edges, we only consider 'always' and 'success')
    for (const edge of edges) {
      if (edge.condition === 'always' || edge.condition === 'success') {
        if (!adjacency.get(edge.source)!.includes(edge.target)) {
          adjacency.get(edge.source)!.push(edge.target);
          inDegree.set(edge.target, (inDegree.get(edge.target) || 0) + 1);
        }
      }
    }

    const queue: string[] = [];
    for (const node of nodes) {
      if (inDegree.get(node.id) === 0) {
        queue.push(node.id);
      }
    }

    const processed = new Set<string>();
    while (queue.length > 0) {
      const nodeId = queue.shift()!;
      processed.add(nodeId);
      for (const neighbor of adjacency.get(nodeId) || []) {
        const newDegree = (inDegree.get(neighbor) || 0) - 1;
        inDegree.set(neighbor, newDegree);
        if (newDegree === 0) {
          queue.push(neighbor);
        }
      }
    }

    // Find cycles in remaining nodes
    const remaining = nodes.filter(n => !processed.has(n.id));
    const cycles: string[][] = [];
    const visited = new Set<string>();

    for (const node of remaining) {
      if (!visited.has(node.id)) {
        const cycle = this.findCycle(node.id, adjacency, visited);
        if (cycle.length > 0) {
          cycles.push(cycle);
        }
      }
    }

    return cycles;
  }

  /**
   * Checks if the graph has any cycles.
   */
  hasCycles(nodes: GraphNode[], edges: GraphEdge[]): boolean {
    return this.detectCycles(nodes, edges).length > 0;
  }

  /**
   * Gets a topological ordering of nodes (if acyclic).
   * Throws if cycles detected.
   */
  topologicalSort(nodes: GraphNode[], edges: GraphEdge[]): string[] {
    const cycles = this.detectCycles(nodes, edges);
    if (cycles.length > 0) {
      throw new Error(`Cycle detected: ${cycles.map(c => c.join(' -> ')).join(', ')}`);
    }

    const nodeMap = new Map(nodes.map(n => [n.id, n]));
    const adjacency = new Map<string, string[]>();
    const inDegree = new Map<string, number>();

    for (const node of nodes) {
      adjacency.set(node.id, []);
      inDegree.set(node.id, 0);
    }

    for (const node of nodes) {
      if (node.dependsOn) {
        for (const depId of node.dependsOn) {
          if (nodeMap.has(depId)) {
            adjacency.get(depId)!.push(node.id);
            inDegree.set(node.id, (inDegree.get(node.id) || 0) + 1);
          }
        }
      }
    }

    for (const edge of edges) {
      if (edge.condition === 'always' || edge.condition === 'success') {
        if (!adjacency.get(edge.source)!.includes(edge.target)) {
          adjacency.get(edge.source)!.push(edge.target);
          inDegree.set(edge.target, (inDegree.get(edge.target) || 0) + 1);
        }
      }
    }

    const queue: string[] = [];
    for (const node of nodes) {
      if (inDegree.get(node.id) === 0) {
        queue.push(node.id);
      }
    }

    const result: string[] = [];
    while (queue.length > 0) {
      const nodeId = queue.shift()!;
      result.push(nodeId);
      for (const neighbor of adjacency.get(nodeId) || []) {
        const newDegree = (inDegree.get(neighbor) || 0) - 1;
        inDegree.set(neighbor, newDegree);
        if (newDegree === 0) {
          queue.push(neighbor);
        }
      }
    }

    return result;
  }

  private findCycle(
    startId: string,
    adjacency: Map<string, string[]>,
    visited: Set<string>
  ): string[] {
    const path: string[] = [];
    const pathSet = new Set<string>();

    function dfs(nodeId: string): string[] | null {
      if (pathSet.has(nodeId)) {
        const idx = path.indexOf(nodeId);
        return path.slice(idx);
      }
      if (visited.has(nodeId)) {
        return null;
      }

      visited.add(nodeId);
      path.push(nodeId);
      pathSet.add(nodeId);

      for (const neighbor of adjacency.get(nodeId) || []) {
        const cycle = dfs(neighbor);
        if (cycle) return cycle;
      }

      path.pop();
      pathSet.delete(nodeId);
      return null;
    }

    return dfs(startId) || [];
  }
}
