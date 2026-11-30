import type {
  GraphNode,
  GraphEdge,
  ExecutionPlan,
  ExecutionPhase,
  GraphGlobalConfig,
} from '@graphiteweaver/shared';

/**
 * DependencyResolver implements Kahn's topological sort for dependsOn cycle detection
 * and ready queue management. O(V+E) complexity per research.md R-005.
 */
export class DependencyResolver {
  /**
   * Resolves the execution plan from graph nodes and edges.
   * Returns phases of nodes that can run in parallel, respecting maxParallelNodes config.
   */
  resolve(
    nodes: GraphNode[],
    edges: GraphEdge[],
    entryPoints: string[],
    globalConfig?: GraphGlobalConfig
  ): ExecutionPlan {
    const nodeMap = new Map(nodes.map(n => [n.id, n]));
    const adjacency = new Map<string, string[]>();
    const reverseAdjacency = new Map<string, string[]>();
    const inDegree = new Map<string, number>();

    // Initialize
    for (const node of nodes) {
      adjacency.set(node.id, []);
      reverseAdjacency.set(node.id, []);
      inDegree.set(node.id, 0);
    }

    // Build adjacency from dependsOn
    for (const node of nodes) {
      if (node.dependsOn) {
        for (const depId of node.dependsOn) {
          if (nodeMap.has(depId)) {
            adjacency.get(depId)!.push(node.id);
            reverseAdjacency.get(node.id)!.push(depId);
            inDegree.set(node.id, (inDegree.get(node.id) || 0) + 1);
          }
        }
      }
    }

    const addSchedulingEdge = (sourceId: string, targetId: string): void => {
      if (!adjacency.has(sourceId) || !adjacency.has(targetId)) return;
      if (adjacency.get(sourceId)!.includes(targetId)) return;
      adjacency.get(sourceId)!.push(targetId);
      reverseAdjacency.get(targetId)!.push(sourceId);
      inDegree.set(targetId, (inDegree.get(targetId) || 0) + 1);
    };

    // Also build adjacency from edges. Success/always edges are unconditional
    // scheduling dependencies. Failure/retry edges are added too so conditional
    // branches run after their source, unless the edge closes a cycle (a
    // retry/failure back-edge), which remains the loop breaker's concern.
    for (const edge of edges) {
      if (edge.loop) continue; // FR-082: loop edges are not scheduling dependencies.
      if (edge.condition === 'always' || edge.condition === 'success' || !edge.condition) {
        addSchedulingEdge(edge.source, edge.target);
      }
    }
    for (const edge of edges) {
      if (edge.loop) continue; // FR-082: loop edges are routable only.
      if (edge.condition !== 'failure' && edge.condition !== 'retry') continue;
      // FR-082/FR-018: failure/retry edges are added as scheduling dependencies
      // even if they create cycles; the loop breaker handles cycles at runtime.
      addSchedulingEdge(edge.source, edge.target);
    }

    // Kahn's algorithm
    const queue: string[] = [];
    const phases: ExecutionPhase[] = [];

    // Find initial nodes (entry points or nodes with no dependencies)
    for (const node of nodes) {
      if (inDegree.get(node.id) === 0) {
        queue.push(node.id);
      }
    }

    let processed = 0;
    while (queue.length > 0) {
      const currentPhase: ExecutionPhase = {
        nodeIds: [...queue],
        dependsOn: [],
      };

      // Collect dependencies for this phase
      for (const nodeId of queue) {
        currentPhase.dependsOn.push(...(reverseAdjacency.get(nodeId) || []));
      }
      // Remove duplicates
      currentPhase.dependsOn = [...new Set(currentPhase.dependsOn)];

      phases.push(currentPhase);
      processed += queue.length;

      const nextQueue: string[] = [];
      for (const nodeId of queue) {
        for (const neighbor of adjacency.get(nodeId) || []) {
          const newDegree = (inDegree.get(neighbor) || 0) - 1;
          inDegree.set(neighbor, newDegree);
          if (newDegree === 0) {
            nextQueue.push(neighbor);
          }
        }
      }
      queue.length = 0;
      queue.push(...nextQueue);
    }

    // Check for cycles
    if (processed !== nodes.length) {
      const remaining = nodes.filter(n => inDegree.get(n.id)! > 0).map(n => n.id);
      // FR-018: cycles formed by failure/retry edges are expected (e.g., verification loops).
      // Add remaining nodes as a final phase; the loop breaker will handle cycles at runtime.
      if (remaining.length > 0) {
        phases.push({
          nodeIds: remaining,
          dependsOn: [],
        });
      }
    }

    // Apply maxParallelNodes config - split phases that exceed the limit
    // Default to 4 per FR-003, SC-010
    const maxParallelNodes = globalConfig?.maxParallelNodes || 4;

    const limitedPhases: ExecutionPhase[] = [];
    for (const phase of phases) {
      if (phase.nodeIds.length <= maxParallelNodes) {
        limitedPhases.push(phase);
      } else {
        // Split phase into chunks of maxParallelNodes
        for (let i = 0; i < phase.nodeIds.length; i += maxParallelNodes) {
          const chunk = phase.nodeIds.slice(i, i + maxParallelNodes);
          limitedPhases.push({
            nodeIds: chunk,
            dependsOn: phase.dependsOn,
          });
        }
      }
    }

    // Determine max parallel (should not exceed config)
    const maxParallel = Math.min(
      maxParallelNodes,
      Math.max(...limitedPhases.map(p => p.nodeIds.length), 1)
    );

    return {
      phases: limitedPhases,
      entryPoints,
      maxParallel,
    };
  }

  /**
   * True when `to` is reachable from `from` through the current scheduling
   * adjacency. Used to keep failure/retry back-edges out of the topological
   * sort without hiding them from validation.
   */
  private reaches(adjacency: Map<string, string[]>, from: string, to: string): boolean {
    const visited = new Set<string>();
    const queue = [from];
    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current === to) return true;
      if (visited.has(current)) continue;
      visited.add(current);
      for (const next of adjacency.get(current) ?? []) {
        if (!visited.has(next)) queue.push(next);
      }
    }
    return false;
  }

  /**
   * Detects cycles in the dependsOn graph using Kahn's algorithm.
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
      // FR-082: loop edges are excluded from success/always cycle detection.
      // FR-018: failure/retry edges are also excluded as they form expected cycles (e.g., verification loops).
      if (edge.loop || edge.condition === 'failure' || edge.condition === 'retry') continue;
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

  /**
   * Finds orphan nodes - nodes not reachable from entry points.
   */
  findOrphans(nodes: GraphNode[], edges: GraphEdge[], entryPoints: string[]): string[] {
    const adjacency = new Map<string, string[]>();

    for (const node of nodes) {
      adjacency.set(node.id, []);
    }

    // Build adjacency from edges (all conditions)
    for (const edge of edges) {
      adjacency.get(edge.source)!.push(edge.target);
    }

    // BFS from entry points
    const visited = new Set<string>();
    const queue = [...entryPoints];

    while (queue.length > 0) {
      const nodeId = queue.shift()!;
      if (visited.has(nodeId)) continue;
      visited.add(nodeId);

      for (const neighbor of adjacency.get(nodeId) || []) {
        if (!visited.has(neighbor)) {
          queue.push(neighbor);
        }
      }
    }

    // Also consider dependsOn as edges for reachability
    const dependsOnAdjacency = new Map<string, string[]>();
    for (const node of nodes) {
      dependsOnAdjacency.set(node.id, []);
    }
    for (const node of nodes) {
      for (const depId of node.dependsOn ?? []) {
        dependsOnAdjacency.get(depId)?.push(node.id);
      }
    }

    // BFS from entry points through dependsOn
    const dependsOnVisited = new Set<string>();
    const dependsOnQueue = [...entryPoints];

    while (dependsOnQueue.length > 0) {
      const nodeId = dependsOnQueue.shift()!;
      if (dependsOnVisited.has(nodeId)) continue;
      dependsOnVisited.add(nodeId);

      for (const neighbor of dependsOnAdjacency.get(nodeId) || []) {
        if (!dependsOnVisited.has(neighbor)) {
          dependsOnQueue.push(neighbor);
        }
      }
    }

    // Combine visited sets
    const allVisited = new Set([...visited, ...dependsOnVisited]);

    return nodes.filter(n => !allVisited.has(n.id)).map(n => n.id);
  }
}
