import type {
  GraphNode,
  SimulationResult,
  ValidationResult,
  ValidationError,
  NodeType,
  FileOperation,
  PermissionRule,
  ExecutionContext,
} from '@graphiteweaver/shared';
import { Phase1Simulator } from '../simulation/Phase1Simulator.js';
import { createErrorPayload, expandConditionOutputs } from '../simulation/ConditionOutputs.js';
import { CoderFirstEnforcer } from '../simulation/CoderFirstEnforcer.js';
import { CallCoderTracker } from '../simulation/CallCoderTracker.js';
import { PermissionGate, createDefaultPermissionGate } from '../simulation/PermissionGate.js';

/**
 * Base NodeExecutor class for executing individual nodes with input/output handling.
 * In Phase 1, this uses the Phase1Simulator for deterministic string-append simulation.
 * Integrates CoderFirstEnforcer, CallCoderTracker, and PermissionGate per Constitution V, FR-019, FR-021.
 */
export class NodeExecutor {
  private simulator: Phase1Simulator;
  private coderFirstEnforcer: CoderFirstEnforcer;
  private callCoderTracker: CallCoderTracker;
  private permissionGate: PermissionGate;

  constructor(permissionRules?: PermissionRule[]) {
    this.simulator = new Phase1Simulator();
    this.coderFirstEnforcer = new CoderFirstEnforcer();
    this.callCoderTracker = new CallCoderTracker();
    this.permissionGate = permissionRules
      ? new PermissionGate({ rules: permissionRules, subagentRestriction: true })
      : createDefaultPermissionGate();
  }

  /**
   * Sets the permission rules for the permission gate.
   */
  setPermissionRules(rules: PermissionRule[]): void {
    this.permissionGate.updateRules(rules);
  }

  /**
   * Sets the subagent restriction setting.
   */
  setSubagentRestriction(enabled: boolean): void {
    this.permissionGate.setSubagentRestriction(enabled);
  }

  /**
   * Executes a node with the given inputs and context.
   * In Phase 1, this delegates to the Phase1Simulator.
   * Intercepts file write operations to enforce CODER-FIRST policy.
   * Checks permission gates per FR-021.
   */
  async execute(
    node: GraphNode,
    inputs: Record<string, unknown>,
    context: ExecutionContext
  ): Promise<SimulationResult> {
    // FR-070 / plan per-run state: the full run context must reach the
    // simulator so verification/HITL/skill-loader counters persist for the run.
    const simulated = await this.simulator.simulateNode(node.type, inputs, node.config, context);
    // FR-047/FR-050: turn a forced failure into a structured ErrorPayload on the
    // failure/always outputs instead of throwing.
    const error =
      simulated.status === 'failed'
        ? createErrorPayload(
            node.id,
            simulated.errorMessage ?? `Node '${node.id}' failed`,
            simulated.errorDetails
          )
        : undefined;
    const result: SimulationResult = {
      ...simulated,
      error,
      outputValues: expandConditionOutputs(node.type, simulated.outputValues, {
        status: simulated.status,
        error,
        dynamicPorts: node.dynamicPorts,
      }),
    };

    // Check if this is a subagent node
    const isSubagent = node.type === 'subagent-spawner';

    // Intercept file operations from CoderNode output to track CODER-FIRST compliance
    if (node.type === 'coder' && result.outputValues.files) {
      const files = result.outputValues.files as Array<{ path: string; operation: string }>;
      const callId = `call_${Date.now()}_${Math.random().toString(36).substring(7)}`;

      this.callCoderTracker.startCall(
        callId,
        files.map(f => f.path)
      );

      for (const file of files) {
        // Check permission gate for file operation
        const permCheck = this.permissionGate.checkFileOperation(
          file.operation as 'read' | 'write' | 'edit' | 'delete',
          file.path,
          isSubagent
        );
        if (!permCheck.allowed) {
          throw new Error(`Permission denied: ${permCheck.reason}`);
        }

        const fileOp: FileOperation = {
          path: file.path,
          operation: file.operation as 'read' | 'write' | 'edit' | 'delete' | 'execute',
          timestamp: Date.now(),
          nodeId: node.id,
          success: true,
        };
        this.coderFirstEnforcer.recordFileWrite(fileOp, 'coder');
      }

      this.callCoderTracker.endCall(files.map(f => f.path));
    }

    // Track file operations from other nodes (Manipulate, FileGetter, BuildRun, UserInteraction)
    const fileOpNodes = ['manipulate', 'file-getter', 'build-run', 'user-interaction'];
    if (fileOpNodes.includes(node.type) && result.outputValues.result) {
      const fileOp = result.outputValues.result as {
        success: boolean;
        path: string;
        command?: string;
      };
      if (fileOp.success && fileOp.path) {
        let operation: 'read' | 'write' | 'edit' | 'delete' | 'execute' = 'read';

        if (node.type === 'manipulate') {
          operation = 'write';
        } else if (node.type === 'build-run' && fileOp.command) {
          // Check execute permission for build-run commands
          const permCheck = this.permissionGate.checkExecuteOperation(fileOp.command, isSubagent);
          if (!permCheck.allowed) {
            throw new Error(`Permission denied: ${permCheck.reason}`);
          }
          operation = 'execute';
        } else if (node.type === 'user-interaction') {
          // User interaction might need read/write depending on config
          operation = 'read';
        }

        // Check permission gate for file operation
        const permCheck = this.permissionGate.checkFileOperation(
          operation,
          fileOp.path,
          isSubagent
        );
        if (!permCheck.allowed) {
          throw new Error(`Permission denied: ${permCheck.reason}`);
        }

        const op: FileOperation = {
          path: fileOp.path,
          operation,
          timestamp: Date.now(),
          nodeId: node.id,
          success: true,
        };
        this.coderFirstEnforcer.recordFileWrite(op, node.type);
      }
    }

    return result;
  }

  /**
   * Validates a node's configuration against its type's schema.
   */
  validate(node: GraphNode): ValidationResult {
    const errors: ValidationError[] = [];

    // Basic validation - check required fields
    if (!node.type) {
      errors.push({
        code: 'NODE_TYPE_MISSING',
        message: 'Node type is required',
        severity: 'error',
      });
    }

    if (!node.config) {
      errors.push({
        code: 'NODE_CONFIG_MISSING',
        message: 'Node config is required',
        severity: 'error',
      });
    }

    // Validate against simulator registry
    if (node.type && !this.simulator.hasSimulator(node.type)) {
      errors.push({
        code: 'NODE_TYPE_UNKNOWN',
        message: `Unknown node type: ${node.type}`,
        severity: 'error',
      });
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings: [],
    };
  }

  /**
   * Gets the port definitions for a node type.
   */
  getPorts(nodeType: string): {
    inputs: Array<{ id: string; name: string; type: string }>;
    outputs: Array<{ id: string; name: string; type: string }>;
  } {
    return this.simulator.getPorts(nodeType as NodeType);
  }
}
