import type {
  GraphDefinition,
  GraphNode,
  GraphEdge,
  NodeStatus,
  ExecutionContext,
  SimulationResult,
  ValidationResult,
  ExecutionPlan,
  CheckpointInfo,
  PortDefinition as GraphPortDefinition,
} from './graph.js';

import type { ProtocolMessage as ProtocolMessageType } from './protocol.js';

// Re-export PortDefinition for consumers
export type { GraphPortDefinition as PortDefinition };

export interface GraphExecutor {
  execute(graph: GraphDefinition, context: ExecutionContext): AsyncIterable<ProtocolMessageType>;
  pause(runId: string): Promise<void>;
  resume(runId: string): Promise<void>;
  stop(runId: string): Promise<void>;
  step(runId: string): Promise<void>;
}

export interface NodeExecutor {
  execute(
    node: GraphNode,
    inputs: Record<string, unknown>,
    context: ExecutionContext
  ): Promise<SimulationResult>;
  validate(node: GraphNode): ValidationResult;
  getPorts(nodeType: string): { inputs: GraphPortDefinition[]; outputs: GraphPortDefinition[] };
}

export interface EdgeRouter {
  route(edge: GraphEdge, sourceStatus: NodeStatus): boolean;
  getNextNodes(edges: GraphEdge[], completedNodeId: string, status: NodeStatus): string[];
}

export interface DependencyResolver {
  resolve(nodes: GraphNode[], edges: GraphEdge[], entryPoints: string[]): ExecutionPlan;
  detectCycles(nodes: GraphNode[], edges: GraphEdge[]): string[][];
  findOrphans(nodes: GraphNode[], edges: GraphEdge[], entryPoints: string[]): string[];
}

export interface SubgraphExecutor {
  execute(
    subgraphId: string,
    inputs: Record<string, unknown>,
    parentContext: ExecutionContext
  ): Promise<Record<string, unknown>>;
  validate(subgraph: GraphDefinition): ValidationResult;
}

export interface CheckpointManager {
  save(runId: string, nodeId: string, state: unknown, graphId?: string): string;
  load(checkpointId: string): unknown;
  list(graphId: string, runId?: string): CheckpointInfo[];
  delete(checkpointId: string): void;
  prune(olderThanDays: number): number;
}

// PortDefinition is imported from graph.js
