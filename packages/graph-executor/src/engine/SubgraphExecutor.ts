import type {
  GraphDefinition,
  GraphEdge,
  ExecutionContext,
  ValidationResult,
  ID,
  NodeStatus,
  CheckpointInfo,
  CheckpointManager as CheckpointManagerInterface,
} from '@graphiteweaver/shared';
import { GraphExecutor } from './GraphExecutor.js';
import { GraphValidator } from '../validation/GraphValidator.js';
import { SubgraphCheckpointManager } from './SubgraphCheckpointManager.js';
import { SubgraphErrorHandler } from './SubgraphErrorHandler.js';
import * as fs from 'fs';
import * as path from 'path';

/**
 * SubgraphExecutor handles nested graph execution with input/output mapping
 * and isolated checkpoint namespace per research.md R-008 and FR-010.
 */
export interface SubgraphInputMapping {
  [subgraphInput: string]: string; // subgraph input name <- parent variable name
}

export interface SubgraphOutputMapping {
  [subgraphOutput: string]: string; // subgraph output name -> parent variable name
}

export interface SubgraphConfig {
  id: ID;
  inputMapping?: SubgraphInputMapping;
  outputMapping?: SubgraphOutputMapping;
  isolatedContext?: boolean;
  timeoutMs?: number;
}

export class SubgraphExecutor {
  private graphExecutor: GraphExecutor;
  private checkpointManager: SubgraphCheckpointManager | null = null;
  private errorHandler: SubgraphErrorHandler | null = null;
  private subgraphConfigs: Map<ID, SubgraphConfig> = new Map();

  constructor(projectRoot: string) {
    this.graphExecutor = new GraphExecutor(projectRoot);
  }

  /**
   * Registers a subgraph configuration for execution.
   */
  registerSubgraph(config: SubgraphConfig): void {
    this.subgraphConfigs.set(config.id, config);
  }

  /**
   * Executes a subgraph with mapped inputs and returns mapped outputs.
   * Subgraph has isolated context and own checkpoints.
   */
  async execute(
    subgraphId: string,
    inputs: Record<string, unknown>,
    parentContext: ExecutionContext,
    parentNodeId: ID,
    parentGraphEdges: GraphEdge[]
  ): Promise<Record<string, unknown>> {
    const config = this.subgraphConfigs.get(subgraphId) || {
      id: subgraphId,
      isolatedContext: true,
    };
    const subgraph = await this.loadSubgraph(subgraphId);

    // Create isolated checkpoint manager for subgraph
    this.checkpointManager = new SubgraphCheckpointManager({
      projectRoot: parentContext.projectRoot,
      parentRunId: parentContext.runId,
      subgraphId,
    });

    // Create error handler for subgraph
    this.errorHandler = new SubgraphErrorHandler({
      parentGraphEdges,
      parentNodeId,
      subgraphId,
    });

    // Apply input mapping from parent context to subgraph inputs
    const mappedInputs = this.applyInputMapping(inputs, config, parentContext);

    // Create isolated context for subgraph
    const subgraphContext: ExecutionContext = {
      ...parentContext,
      runId: `sub-${parentContext.runId}-${subgraphId}` as ID,
      graphId: subgraphId,
      variables: { ...parentContext.variables, ...mappedInputs },
      // Isolate fileOps, checkpoints, etc. if configured
      fileOps: config.isolatedContext ? [] : [...parentContext.fileOps],
    };

    try {
      // Execute subgraph using custom checkpoint manager
      let lastNodeStatus: NodeStatus = 'idle';

      for await (const message of this.graphExecutor.executeWithCheckpointManager(
        subgraph,
        subgraphContext,
        this.checkpointManager as CheckpointManagerInterface
      )) {
        if (message.type === 'node:completed') {
          lastNodeStatus = 'completed';
        } else if (message.type === 'node:failed') {
          lastNodeStatus = 'failed';
        }
      }

      // Check subgraph final status
      if (lastNodeStatus === 'failed') {
        const errorResult = this.errorHandler!.handleSubgraphError(
          new Error(`Subgraph ${subgraphId} failed`),
          false
        );
        throw errorResult.error || new Error(`Subgraph ${subgraphId} failed`);
      }

      // Handle success - collect outputs from subgraph context
      const subgraphOutputs = this.collectSubgraphOutputs(subgraph, subgraphContext);

      // Apply output mapping from subgraph to parent context
      const mappedOutputs = this.applyOutputMapping(subgraphOutputs, config);

      // Handle success edges
      this.errorHandler!.handleSuccess();

      return mappedOutputs;
    } catch (error) {
      // Handle subgraph error
      const errorResult = this.errorHandler!.handleSubgraphError(
        error as Error,
        (error as Error).message.includes('timeout') ||
          (error as Error).message.includes('timed out')
      );

      if (errorResult.shouldFailParent) {
        throw (
          errorResult.error ||
          new Error(`Subgraph ${subgraphId} failed: ${(error as Error).message}`)
        );
      }

      // If not failing parent, return partial results
      return this.applyOutputMapping(
        this.collectSubgraphOutputs(subgraph, subgraphContext),
        config
      );
    }
  }

  /**
   * Executes a subgraph with timeout support.
   */
  async executeWithTimeout(
    subgraphId: string,
    inputs: Record<string, unknown>,
    parentContext: ExecutionContext,
    parentNodeId: ID,
    parentGraphEdges: GraphEdge[],
    timeoutMs: number = 300000
  ): Promise<Record<string, unknown>> {
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(
        () => reject(new Error(`Subgraph ${subgraphId} timed out after ${timeoutMs}ms`)),
        timeoutMs
      );
    });

    try {
      return await Promise.race([
        this.execute(subgraphId, inputs, parentContext, parentNodeId, parentGraphEdges),
        timeoutPromise,
      ]);
    } catch (error) {
      if ((error as Error).message.includes('timed out')) {
        const timeoutResult = this.errorHandler!.handleTimeout();
        if (timeoutResult.shouldFailParent) {
          throw timeoutResult.error || new Error(`Subgraph ${subgraphId} timed out`);
        }
      }
      throw error;
    }
  }

  /**
   * Validates a subgraph definition.
   */
  validate(subgraph: GraphDefinition): ValidationResult {
    const validator = new GraphValidator();
    return validator.validateGraph(subgraph);
  }

  /**
   * Gets the isolated checkpoint manager for a subgraph.
   */
  getCheckpointManager(): SubgraphCheckpointManager | null {
    return this.checkpointManager;
  }

  /**
   * Lists checkpoints for a subgraph execution.
   */
  listSubgraphCheckpoints(parentRunId: string): CheckpointInfo[] {
    return this.checkpointManager?.list(parentRunId) || [];
  }

  private async loadSubgraph(subgraphId: string): Promise<GraphDefinition> {
    // Try to load from registered configs first
    const config = this.subgraphConfigs.get(subgraphId);

    // Try to load from filesystem (graphs directory)
    const graphsDir = path.resolve(process.cwd(), 'graphs');
    const subgraphPath = path.join(graphsDir, `${subgraphId}.json`);

    if (fs.existsSync(subgraphPath)) {
      try {
        const content = fs.readFileSync(subgraphPath, 'utf-8');
        const graph = JSON.parse(content) as GraphDefinition;
        // Validate loaded graph
        const validator = new GraphValidator();
        const validation = validator.validateGraph(graph);
        if (!validation.valid) {
          throw new Error(`Invalid subgraph ${subgraphId}: ${validation.errors.join(', ')}`);
        }
        return graph;
      } catch (error) {
        throw new Error(
          `Failed to load subgraph ${subgraphId} from ${subgraphPath}: ${(error as Error).message}`
        );
      }
    }

    // Try to load from project .graphiteweaver/graphs directory
    const projectGraphsDir = path.resolve(process.cwd(), '.graphiteweaver', 'graphs');
    const projectSubgraphPath = path.join(projectGraphsDir, `${subgraphId}.json`);

    if (fs.existsSync(projectSubgraphPath)) {
      try {
        const content = fs.readFileSync(projectSubgraphPath, 'utf-8');
        const graph = JSON.parse(content) as GraphDefinition;
        const validator = new GraphValidator();
        const validation = validator.validateGraph(graph);
        if (!validation.valid) {
          throw new Error(`Invalid subgraph ${subgraphId}: ${validation.errors.join(', ')}`);
        }
        return graph;
      } catch (error) {
        throw new Error(
          `Failed to load subgraph ${subgraphId} from ${projectSubgraphPath}: ${(error as Error).message}`
        );
      }
    }

    // Fallback to mock for backward compatibility
    return {
      id: subgraphId as ID,
      name: config?.id || subgraphId,
      version: 1,
      nodes: [],
      edges: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
      metadata: {
        entryPoints: [],
        globalConfig: {},
      },
    };
  }

  private applyInputMapping(
    inputs: Record<string, unknown>,
    config: SubgraphConfig,
    parentContext: ExecutionContext
  ): Record<string, unknown> {
    const mapped: Record<string, unknown> = {};

    if (config.inputMapping) {
      // Map parent variables to subgraph inputs
      for (const [subgraphInput, parentVariable] of Object.entries(config.inputMapping)) {
        if (parentVariable in parentContext.variables) {
          mapped[subgraphInput] = parentContext.variables[parentVariable];
        }
      }
    }

    // Also include direct inputs
    Object.assign(mapped, inputs);

    return mapped;
  }

  private collectSubgraphOutputs(
    subgraph: GraphDefinition,
    context: ExecutionContext
  ): Record<string, unknown> {
    const outputs: Record<string, unknown> = {};

    // Collect variables from subgraph context
    for (const [key, value] of Object.entries(context.variables)) {
      outputs[key] = value;
    }

    // Collect file operations
    outputs.fileOps = context.fileOps;

    // Collect checkpoints
    outputs.checkpoints = context.fileOps; // Placeholder

    return outputs;
  }

  private applyOutputMapping(
    outputs: Record<string, unknown>,
    config: SubgraphConfig
  ): Record<string, unknown> {
    const mapped: Record<string, unknown> = {};

    if (config.outputMapping) {
      // Map subgraph outputs to parent variables
      for (const [subgraphOutput, parentVariable] of Object.entries(config.outputMapping)) {
        if (subgraphOutput in outputs) {
          mapped[parentVariable] = outputs[subgraphOutput];
        }
      }
    }

    // Include all outputs by default
    Object.assign(mapped, outputs);

    return mapped;
  }
}
