import type { GraphDefinition, ValidationResult, ValidationError } from '@graphiteweaver/shared';
import { DependencyResolver } from '../engine/DependencyResolver.js';
import { FanoutExpander } from '../engine/FanoutExpander.js';
import { getNodeDefinition } from '@graphiteweaver/shared';
import { TypeChecker } from './TypeChecker.js';

/**
 * GraphValidator implements comprehensive graph validation:
 * - Cycle detection (dependsOn)
 * - Orphan detection (BFS from entryPoints)
 * - Handle compatibility (source output type matches target input type)
 * - Entry points exist
 * - Node type registry
 */
export class GraphValidator {
  private dependencyResolver: DependencyResolver;
  private typeChecker: TypeChecker;

  constructor() {
    this.dependencyResolver = new DependencyResolver();
    this.typeChecker = new TypeChecker();
  }

  /**
   * Validates a graph definition and returns validation result.
   */
  validateGraph(graph: GraphDefinition): ValidationResult {
    const errors: ValidationError[] = [];
    const warnings: ValidationError[] = [];

    // 1. Check version
    if (!graph.version || graph.version < 1) {
      errors.push({
        code: 'GRAPH_VERSION_INVALID',
        message: 'Graph version must be >= 1',
        severity: 'error',
      });
    }

    // 2. Check entry points exist
    const entryPoints = graph.metadata?.entryPoints || [];
    for (const ep of entryPoints) {
      if (!graph.nodes.some(n => n.id === ep)) {
        errors.push({
          code: 'GRAPH_ENTRY_POINTS_MISSING',
          message: `Entry point '${ep}' not found in nodes`,
          severity: 'error',
        });
      }
    }

    // 3. Check at least one entry point
    if (entryPoints.length === 0) {
      errors.push({
        code: 'GRAPH_ENTRY_POINTS_MISSING',
        message: 'At least one entry point required',
        severity: 'error',
      });
    }

    // 4. Check all edge source/target exist
    const nodeIds = new Set(graph.nodes.map(n => n.id));
    for (const edge of graph.edges) {
      if (!nodeIds.has(edge.source)) {
        errors.push({
          code: 'EDGE_SOURCE_TARGET_MISSING',
          message: `Edge source '${edge.source}' not found`,
          severity: 'error',
        });
      }
      if (!nodeIds.has(edge.target)) {
        errors.push({
          code: 'EDGE_SOURCE_TARGET_MISSING',
          message: `Edge target '${edge.target}' not found`,
          severity: 'error',
        });
      }
    }

    // 5. Check node types in registry
    for (const node of graph.nodes) {
      if (!getNodeDefinition(node.type)) {
        errors.push({
          code: 'NODE_TYPE_UNKNOWN',
          message: `Unknown node type: ${node.type}`,
          severity: 'error',
        });
      }
    }

    // 6. Check dependsOn references
    for (const node of graph.nodes) {
      if (node.dependsOn) {
        for (const depId of node.dependsOn) {
          if (!nodeIds.has(depId)) {
            errors.push({
              code: 'NODE_DEPENDS_ON_INVALID',
              message: `Node '${node.id}' depends on non-existent node '${depId}'`,
              severity: 'error',
            });
          }
        }
      }
    }

    // 7. Cycle detection (dependsOn + success/always edges)
    const cycles = this.dependencyResolver.detectCycles(graph.nodes, graph.edges);
    for (const cycle of cycles) {
      errors.push({
        code: 'GRAPH_CYCLE_DETECTED',
        message: `Cycle detected: ${cycle.join(' -> ')}`,
        severity: 'error',
      });
    }

    // 8. Orphan detection. Tagged fan-out members execute as per-element
    // copies, so they are not orphans even when unreachable from an entry point.
    const fanoutExpander = new FanoutExpander();
    const fanoutMemberIds = new Set<string>();
    for (const node of graph.nodes) {
      if (node.type !== 'array-fanout') continue;
      const resolution = fanoutExpander.resolveGroup(graph, node.id);
      if (resolution.valid) {
        for (const memberId of resolution.groupNodeIds ?? []) fanoutMemberIds.add(memberId);
      }
    }
    const orphans = this.dependencyResolver
      .findOrphans(graph.nodes, graph.edges, entryPoints)
      .filter(nodeId => !fanoutMemberIds.has(nodeId));
    if (orphans.length > 0) {
      warnings.push({
        code: 'GRAPH_ORPHAN_NODES',
        message: `Orphan nodes (not reachable from entry points): ${orphans.join(', ')}`,
        severity: 'warning',
      });
    }

    // 9. Handle compatibility - check source output type matches target input type
    const handleCompatResults = this.typeChecker.checkGraphEdges(graph.nodes, graph.edges);
    for (const result of handleCompatResults) {
      if (!result.compatible && result.error) {
        errors.push({
          code: 'HANDLE_TYPE_MISMATCH',
          message: `Edge ${result.edgeId}: ${result.error}`,
          severity: 'error',
        });
      }
    }

    // 10. Fan-out group rules (FR-058/FR-064/FR-075/FR-076, T112/T154) at the
    // save/load gate. A disconnected tagged node is a warning, not an error.
    for (const node of graph.nodes) {
      if (node.type !== 'array-fanout') continue;
      const resolution = fanoutExpander.resolveGroup(graph, node.id);
      for (const message of resolution.errors) {
        errors.push({
          code: 'FANOUT_GROUP_INVALID',
          message: `Fan-out '${node.id}': ${message}`,
          path: node.id,
          severity: 'error',
        });
      }
      for (const message of resolution.warnings) {
        warnings.push({
          code: 'FANOUT_GROUP_WARNING',
          message: `Fan-out '${node.id}': ${message}`,
          path: node.id,
          severity: 'warning',
        });
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }
}
