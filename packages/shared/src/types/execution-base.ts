export type ID = string;

export function createId(prefix = 'id'): ID {
  return `${prefix}-${Math.random().toString(36).substring(2, 15)}`;
}

export interface NodePosition {
  x: number;
  y: number;
}

export type NodeStatus =
  | 'idle'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'waiting_approval'
  | 'retrying'
  | 'skipped';

export type EdgeCondition = 'success' | 'failure' | 'retry' | 'always';

export type RunStatus = 'running' | 'completed' | 'failed' | 'paused';

export interface PortDefinition {
  id: string;
  name: string;
  type: string;
  required?: boolean;
  description?: string;
}

// Re-export for convenience
export type {
  ID as ExecutionID,
  NodePosition as ExecutionNodePosition,
  NodeStatus as ExecutionNodeStatus,
  EdgeCondition as ExecutionEdgeCondition,
};
