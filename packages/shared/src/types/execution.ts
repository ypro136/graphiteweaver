import type { ID, NodeStatus } from './execution-base.js';
import type { GraphDefinition, GraphNode, GraphEdge } from './graph.js';
import type { ProtocolMessage } from './protocol.js';
import type { ErrorPayload } from './errors.js';

export type { ID, NodeStatus } from './execution-base.js';
export type { ProtocolMessage };
// ExecutionPhase, ValidationError, NodeSimulator, SimulationResult are exported as interfaces

export interface FileOperation {
  path: string;
  operation: 'read' | 'write' | 'edit' | 'delete' | 'execute';
  timestamp: number;
  nodeId: string;
  success: boolean;
  error?: string;
}

export interface Symbol {
  name: string;
  type: 'function' | 'class' | 'interface' | 'type' | 'variable' | 'constant' | 'method';
  file: string;
  line: number;
  column: number;
  signature?: string;
  docstring?: string;
}

export interface SymbolFile {
  path: string;
  symbols: Symbol[];
  language: string;
  lastModified: number;
}

export interface SymbolIndex {
  files: SymbolFile[];
  updatedAt: number;
}

export interface RepoMapFile {
  path: string;
  imports: string[];
  exports: string[];
  symbols: Symbol[];
}

export interface RepoMap {
  files: RepoMapFile[];
  entryPoints: string[];
  updatedAt: number;
}

export interface SkillFrontmatter {
  name: string;
  description: string;
  version?: string;
  author?: string;
  tags?: string[];
  autoInvoke?: boolean;
  triggers?: string[];
}

export interface LoadedSkill {
  name: string;
  path: string;
  source: 'global' | 'project' | 'claude' | 'opencode' | 'graphiteweaver';
  frontmatter: SkillFrontmatter;
  content?: string;
  loadedAt: number;
  hasContent: boolean;
  mtime: number;
}

export interface SubagentRun {
  id: ID;
  parentRunId: ID;
  subgraphId: string;
  task: string;
  inputMapping: Record<string, string>;
  outputMapping: Record<string, string>;
  status: 'running' | 'completed' | 'failed' | 'paused';
  startedAt: number;
  completedAt?: number;
  outputValues?: Record<string, unknown>;
  error?: string;
  checkpoints: string[];
}

export interface ExecutionContext {
  runId: ID;
  graphId: string;
  projectRoot: string;
  variables: Record<string, unknown>;
  fileOps: FileOperation[];
  symbolIndex?: SymbolIndex;
  repoMap?: RepoMap;
  memory?: string;
  skills: LoadedSkill[];
  subagents: SubagentRun[];
  currentNodeId?: string;
}

export interface SimulationResult {
  outputValues: Record<string, unknown>;
  logMessage: string;
  delayMs?: number;
  /** Additional deterministic log lines after the primary message. */
  extraLogMessages?: string[];
  /**
   * A forced failure is routed to the failure output instead of being thrown
   * (FR-050). Defaults to `completed`.
   */
  status?: 'completed' | 'failed';
  /** Human-readable failure reason used to build the ErrorPayload. */
  errorMessage?: string;
  /** Optional structured context for the ErrorPayload. */
  errorDetails?: Record<string, unknown>;
  /** Structured error filled by the node executor when status is failed. */
  error?: ErrorPayload;
}

export interface NodeSimulator {
  (
    inputs: Record<string, unknown>,
    config: Record<string, unknown>,
    context?: ExecutionContext
  ): SimulationResult;
}

export interface GraphExecutor {
  execute(graph: GraphDefinition, context: ExecutionContext): AsyncIterable<ProtocolMessage>;
  pause(runId: ID): Promise<void>;
  resume(runId: ID): Promise<void>;
  stop(runId: ID): Promise<void>;
  step(runId: ID): Promise<void>;
}

export interface NodeExecutor {
  execute(
    node: GraphNode,
    inputs: Record<string, unknown>,
    context: ExecutionContext
  ): Promise<SimulationResult>;
  validate(node: GraphNode): ValidationResult;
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
  save(runId: ID, nodeId: string, state: unknown, graphId?: string): string;
  load(checkpointId: string): unknown;
  list(graphId: string, runId?: string): CheckpointInfo[];
  delete(checkpointId: string): void;
  prune(olderThanDays: number): number;
}

export interface CheckpointInfo {
  id: string;
  graphId: string;
  runId: string;
  nodeId: string;
  createdAt: number;
  sizeBytes: number;
}

export interface ExecutionPlan {
  phases: ExecutionPhase[];
  entryPoints: string[];
  maxParallel: number;
}

export interface ExecutionPhase {
  nodeIds: string[];
  dependsOn: string[];
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: ValidationError[];
}

export interface ValidationError {
  code: string;
  message: string;
  path?: string;
  severity: 'error' | 'warning';
}

export interface PortDefinition {
  id: string;
  name: string;
  type: string;
  required?: boolean;
  description?: string;
}
