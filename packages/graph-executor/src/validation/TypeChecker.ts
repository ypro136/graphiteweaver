import type { GraphNode, GraphEdge, PortDefinition, NodeType } from '@graphiteweaver/shared';
import { NODE_PORTS, mergeNodePorts } from '@graphiteweaver/shared';

/**
 * TypeChecker verifies port type compatibility for edges.
 * Ensures output port types match input port types per research.md R-005.
 */
export class TypeChecker {
  extractConditionFromHandle(handleId: string): 'success' | 'failure' | 'retry' | 'always' | null {
    // Explicit trio handles (Verification, array-fanout) are spelled in full.
    if (
      handleId === 'success' ||
      handleId === 'failure' ||
      handleId === 'retry' ||
      handleId === 'always'
    ) {
      return handleId;
    }
    if (handleId.endsWith('_success')) return 'success';
    if (handleId.endsWith('_failure')) return 'failure';
    if (handleId.endsWith('_retry')) return 'retry';
    if (handleId.endsWith('_always')) return 'always';
    return null;
  }

  /**
   * Returns a node's ports, including any instance-level dynamic ports such as
   * the Verification node's per-option outputs (FR-066).
   */
  getPortsForNode(node: GraphNode): { inputs: PortDefinition[]; outputs: PortDefinition[] } {
    const base = NODE_PORTS[node.type] ?? { inputs: [], outputs: [] };
    const dynamic =
      node.dynamicPorts ??
      (node as unknown as { data?: { dynamicPorts?: unknown } }).data?.dynamicPorts;
    const merged = mergeNodePorts(
      base,
      dynamic as { inputs?: PortDefinition[]; outputs?: PortDefinition[] } | undefined
    );
    if (node.type !== 'array-fanout') return merged;
    const config = (node.config ??
      (node as unknown as { data?: Record<string, unknown> }).data ??
      {}) as Record<string, unknown>;
    const itemType = typeof config.itemType === 'string' ? config.itemType : 'any';
    return {
      inputs: merged.inputs,
      outputs: merged.outputs.map(port =>
        port.id === 'item' ? { ...port, type: itemType } : port
      ),
    };
  }
  /**
   * Checks if an edge's source and target handles are type-compatible.
   */
  checkHandleCompatibility(
    edge: GraphEdge,
    nodes: GraphNode[]
  ): { compatible: boolean; error?: string } {
    const sourceNode = nodes.find(n => n.id === edge.source);
    const targetNode = nodes.find(n => n.id === edge.target);

    if (!sourceNode || !targetNode) {
      return { compatible: false, error: 'Source or target node not found' };
    }

    const sourcePorts = this.getPortsForNode(sourceNode).outputs;
    const targetPorts = this.getPortsForNode(targetNode).inputs;

    // If no handles specified, assume compatible
    if (!edge.sourceHandle && !edge.targetHandle) {
      return { compatible: true };
    }

    // Check source handle
    if (edge.sourceHandle) {
      const sourcePort = sourcePorts.find(p => p.id === edge.sourceHandle);
      if (!sourcePort) {
        return {
          compatible: false,
          error: `Source handle '${edge.sourceHandle}' not found on node type '${sourceNode.type}'`,
        };
      }
    }

    // Check target handle
    if (edge.targetHandle) {
      const targetPort = targetPorts.find(p => p.id === edge.targetHandle);
      if (!targetPort) {
        return {
          compatible: false,
          error: `Target handle '${edge.targetHandle}' not found on node type '${targetNode.type}'`,
        };
      }
    }

    // If both handles specified, check type compatibility
    if (edge.sourceHandle && edge.targetHandle) {
      const sourcePort = sourcePorts.find(p => p.id === edge.sourceHandle)!;
      const targetPort = targetPorts.find(p => p.id === edge.targetHandle)!;

      if (!this.areTypesCompatible(sourcePort.type, targetPort.type)) {
        const sourceCondition = this.extractConditionFromHandle(edge.sourceHandle);
        const conditionHint = sourceCondition ? ` (source condition: ${sourceCondition})` : '';
        return {
          compatible: false,
          error: `Type mismatch: source handle '${edge.sourceHandle}' (${sourcePort.type}${conditionHint}) -> target handle '${edge.targetHandle}' (${targetPort.type})`,
        };
      }

      // Validate converter-specific edge compatibility
      const converterCheck = this.validateConverterEdge(edge, nodes);
      if (!converterCheck.compatible) {
        return converterCheck;
      }
    }

    return { compatible: true };
  }

  /**
   * Validates converter-specific edge compatibility.
   * Checks that converter input type matches source output type,
   * and converter output type matches target input type.
   */
  validateConverterEdge(
    edge: GraphEdge,
    nodes: GraphNode[]
  ): { compatible: boolean; error?: string } {
    const sourceNode = nodes.find(n => n.id === edge.source);
    const targetNode = nodes.find(n => n.id === edge.target);

    if (!sourceNode || !targetNode) {
      return { compatible: true }; // Not our concern if nodes don't exist
    }

    const sourcePorts = this.getPortsForNode(sourceNode).outputs;
    const targetPorts = this.getPortsForNode(targetNode).inputs;

    const sourcePort = edge.sourceHandle
      ? sourcePorts.find(p => p.id === edge.sourceHandle)
      : sourcePorts[0];
    const targetPort = edge.targetHandle
      ? targetPorts.find(p => p.id === edge.targetHandle)
      : targetPorts[0];

    if (!sourcePort || !targetPort) {
      return { compatible: true };
    }

    const sourceType = sourcePort.type;
    const targetType = targetPort.type;

    // If source is a converter, its output type should match target input type
    if (this.isConverterNode(sourceNode.type)) {
      if (!this.areTypesCompatible(sourceType, targetType)) {
        return {
          compatible: false,
          error: `Type mismatch: converter '${sourceNode.type}' output '${sourcePort.type}' (${sourceType}) does not match target input '${targetPort.type}'`,
        };
      }
    }

    // If target is a converter, source output type should match converter input type
    if (this.isConverterNode(targetNode.type)) {
      if (!this.areTypesCompatible(sourceType, targetType)) {
        return {
          compatible: false,
          error: `Type mismatch: source output '${sourcePort.type}' (${sourceType}) does not match converter '${targetNode.type}' input '${targetType}'`,
        };
      }
    }

    return { compatible: true };
  }

  /**
   * Checks if a node type is a converter (type translation node).
   */
  isConverterNode(nodeType: string): boolean {
    const converterTypes: NodeType[] = [
      'string-to-number',
      'number-to-string',
      'string-to-object',
      'object-to-string',
      'object-to-array',
      'array-to-object',
    ];
    return converterTypes.includes(nodeType as NodeType);
  }

  /**
   * Checks all edges in a graph for handle compatibility.
   */
  checkGraphEdges(
    nodes: GraphNode[],
    edges: GraphEdge[]
  ): Array<{ edgeId: string; compatible: boolean; error?: string }> {
    return edges.map(edge => {
      const result = this.checkHandleCompatibility(edge, nodes);
      return { edgeId: edge.id, ...result };
    });
  }

  /**
   * Gets the port definitions for a node type.
   */
  getPorts(nodeType: NodeType): { inputs: PortDefinition[]; outputs: PortDefinition[] } {
    const ports = NODE_PORTS[nodeType];
    if (!ports) {
      return { inputs: [], outputs: [] };
    }
    return {
      inputs: ports.inputs.map(p => ({ ...p, required: p.required ?? false })),
      outputs: ports.outputs.map(p => ({ ...p })),
    };
  }

  /**
   * Checks if two types are compatible.
   * For Phase 1, we use simple string matching.
   * In Phase 2+, this could be enhanced with actual type system.
   */
  private areTypesCompatible(sourceType: string, targetType: string): boolean {
    // Exact match
    if (sourceType === targetType) return true;

    // Any type is compatible with anything
    if (sourceType === 'any' || targetType === 'any') return true;

    // Object types are compatible with each other
    if (sourceType === 'object' && targetType === 'object') return true;

    // Array types
    if (sourceType === 'array' && targetType === 'array') return true;

    // A structured ErrorPayload may be consumed as a readable string as well
    // as by another error input.
    if (sourceType === 'error' && (targetType === 'error' || targetType === 'string')) return true;

    // String/number compatibility
    if (
      (sourceType === 'string' || sourceType === 'number') &&
      (targetType === 'string' || targetType === 'number')
    )
      return true;

    return false;
  }

  /**
   * FR-058/FR-064: the fan-out `item` edge uses exact-match typing — identical
   * declared types, or `any` on either side. The permissive string/number rule
   * explicitly does not apply.
   */
  areTypesExactMatch(sourceType: string, targetType: string): boolean {
    return sourceType === targetType || sourceType === 'any' || targetType === 'any';
  }
}
