import type { FileOperation } from '@graphiteweaver/shared';

/**
 * CallCoderTracker tracks call_coder invocations vs file ops in real time and
 * enforces single-unit-per-call sizing during Planner decomposition.
 *
 * Constitution V / FR-019: a coder call may produce one unit of work. The
 * Planner must decompose the task into single-unit steps, and every
 * `call_coder` invocation must map to at most one file operation.
 */
export interface CallCoderInvocation {
  callId: string;
  requestedFiles: string[];
  actualFiles: string[];
  startedAt: number;
  endedAt?: number;
}

export interface CallCoderStats {
  calls: number;
  completedCalls: number;
  totalFileOperations: number;
  plannerUnits: number;
  violations: string[];
}

export interface PlannerStep {
  description?: string;
  files?: string[];
  [key: string]: unknown;
}

export class CallCoderTracker {
  private invocations: CallCoderInvocation[] = [];
  private currentCall: CallCoderInvocation | null = null;
  private currentFiles: string[] = [];
  private plannerUnits = 0;
  private violations: string[] = [];

  /**
   * Records the Planner's decomposition and validates that each step is a
   * single unit of work (at most one file per step).
   */
  recordPlannerDecomposition(plan: unknown): void {
    this.plannerUnits = 0;
    this.violations = this.violations.filter(v => !v.startsWith('[planner]'));

    const steps = this.extractSteps(plan);
    if (steps.length === 0) {
      this.violations.push('[planner] Plan did not contain any decomposition steps');
      return;
    }

    this.plannerUnits = steps.length;
    steps.forEach((step, index) => {
      const files = Array.isArray(step.files) ? step.files : [];
      if (files.length > 1) {
        this.violations.push(
          `[planner] Step ${index + 1} targets ${files.length} files; single-unit sizing requires at most 1`
        );
      }
    });
  }

  /** Starts tracking a new call_coder invocation. */
  startCall(callId: string, requestedFiles: string[] = []): void {
    if (this.currentCall) {
      // A previous call was never closed; close it with what we have.
      this.endCall();
    }
    this.currentCall = {
      callId,
      requestedFiles: [...requestedFiles],
      actualFiles: [],
      startedAt: Date.now(),
    };
    this.currentFiles = [];
  }

  /** Records a file operation against the current call_coder invocation. */
  recordFileOperation(operation: FileOperation): void {
    if (!this.currentCall) {
      this.violations.push(
        `[call_coder] File operation ${operation.operation} ${operation.path} occurred outside a call_coder invocation`
      );
      return;
    }
    if (!this.currentFiles.includes(operation.path)) {
      this.currentFiles.push(operation.path);
    }
  }

  /** Ends the current call and returns its record. */
  endCall(actualFiles?: string[]): CallCoderInvocation | null {
    if (!this.currentCall) return null;

    const files = actualFiles && actualFiles.length > 0 ? actualFiles : [...this.currentFiles];
    const invocation: CallCoderInvocation = {
      ...this.currentCall,
      actualFiles: [...new Set(files)],
      endedAt: Date.now(),
    };

    if (invocation.actualFiles.length > 1) {
      this.violations.push(
        `[call_coder] ${invocation.callId} produced ${invocation.actualFiles.length} files; single-unit sizing requires at most 1`
      );
    }

    this.invocations.push(invocation);
    this.currentCall = null;
    this.currentFiles = [];
    return invocation;
  }

  /** Returns the tracked calls. */
  getInvocations(): CallCoderInvocation[] {
    return [...this.invocations];
  }

  /** Returns aggregate tracking statistics. */
  getStats(): CallCoderStats {
    return {
      calls: this.invocations.length,
      completedCalls: this.invocations.filter(i => i.endedAt !== undefined).length,
      totalFileOperations: this.invocations.reduce((sum, i) => sum + i.actualFiles.length, 0),
      plannerUnits: this.plannerUnits,
      violations: [...this.violations],
    };
  }

  /** Validates single-unit sizing across all tracked calls. */
  validate(): { compliant: boolean; violations: string[] } {
    const violations = [...this.violations];
    if (this.currentCall) {
      violations.push(`[call_coder] ${this.currentCall.callId} was not completed`);
    }
    return { compliant: violations.length === 0, violations };
  }

  /** Resets all tracking state. */
  reset(): void {
    this.invocations = [];
    this.currentCall = null;
    this.currentFiles = [];
    this.plannerUnits = 0;
    this.violations = [];
  }

  /**
   * Exports call coder tracker state for checkpoint persistence.
   */
  export(): string {
    return JSON.stringify({
      invocations: this.invocations,
      currentCall: this.currentCall,
      currentFiles: this.currentFiles,
      plannerUnits: this.plannerUnits,
      violations: this.violations,
    });
  }

  /**
   * Imports call coder tracker state from checkpoint.
   */
  import(json: string): void {
    const data = JSON.parse(json);
    this.invocations = data.invocations || [];
    this.currentCall = data.currentCall || null;
    this.currentFiles = data.currentFiles || [];
    this.plannerUnits = data.plannerUnits || 0;
    this.violations = data.violations || [];
  }

  private extractSteps(plan: unknown): PlannerStep[] {
    if (!plan || typeof plan !== 'object') return [];
    const candidate = plan as Record<string, unknown>;
    const rawSteps = candidate.steps ?? candidate.tasks ?? candidate.units;
    if (!Array.isArray(rawSteps)) return [];
    return rawSteps.map(step => {
      if (typeof step === 'string') return { description: step };
      if (step && typeof step === 'object') return step as PlannerStep;
      return { description: String(step) };
    });
  }
}
