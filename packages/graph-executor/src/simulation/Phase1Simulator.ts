import type {
  NodeType,
  NodeConfig,
  SimulationResult,
  NodeSimulator,
  ExecutionContext,
} from '@graphiteweaver/shared';
import { NodeSimulators, resetSimulatorState } from './NodeSimulators.js';

/**
 * Phase1Simulator provides a registry of NodeSimulator functions for all 15 node types.
 * Returns deterministic string-append simulation results per research.md R-010.
 */
export class Phase1Simulator {
  private simulators: Map<NodeType, NodeSimulator>;

  constructor() {
    this.simulators = new Map(NodeSimulators);
  }

  /**
   * Simulates a node execution and returns the result with log message.
   */
  simulateNode(
    nodeType: NodeType,
    inputs: Record<string, unknown>,
    config: NodeConfig,
    context?: ExecutionContext
  ): SimulationResult {
    const simulator = this.simulators.get(nodeType);
    if (!simulator) {
      throw new Error(`No simulator registered for node type: ${nodeType}`);
    }
    return simulator(inputs, config as Record<string, unknown>, context);
  }

  /**
   * Checks if a simulator exists for the given node type.
   */
  hasSimulator(nodeType: NodeType): boolean {
    return this.simulators.has(nodeType);
  }

  /**
   * Gets all registered node types.
   */
  getRegisteredTypes(): NodeType[] {
    return Array.from(this.simulators.keys());
  }

  /**
   * Gets the port definitions for a node type.
   */
  getPorts(nodeType: NodeType): {
    inputs: Array<{ id: string; name: string; type: string }>;
    outputs: Array<{ id: string; name: string; type: string }>;
  } {
    // Import from shared constants (using dynamic require to avoid circular deps)
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { NODE_PORTS } = require('@graphiteweaver/shared');
    return NODE_PORTS[nodeType] || { inputs: [], outputs: [] };
  }

  /**
   * Resets internal state (for testing).
   */
  reset(): void {
    resetSimulatorState();
  }
}
