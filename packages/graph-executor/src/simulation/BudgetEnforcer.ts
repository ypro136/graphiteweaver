import type { BudgetConfig } from '@graphiteweaver/shared';

/**
 * BudgetEnforcer implements budget limits per FR-023, FR-024:
 * - StepBudget: MAX_STEPS_PER_TASK=60 (configurable)
 * - TokenBudget: MAX_TOKENS_PER_PROMPT=32K, MAX_TOKENS_PER_TASK=300K (configurable)
 * - USDBudget: MAX_USD_PER_TASK=1.00 (configurable)
 * - WallClockBudget: MAX_WALLCLOCK_S=3600 (configurable)
 */

export interface BudgetEnforcerConfig {
  maxStepsPerTask: number;
  maxTokensPerPrompt: number;
  maxTokensPerTask: number;
  maxUsdPerTask: number;
  maxWallclockSeconds: number;
}

export interface BudgetStatus {
  steps: { used: number; limit: number; percentage: number };
  tokensPerPrompt: { used: number; limit: number; percentage: number };
  tokensPerTask: { used: number; limit: number; percentage: number };
  usd: { used: number; limit: number; percentage: number };
  wallclock: { used: number; limit: number; percentage: number };
  overall: { allowed: boolean; violatedBudgets: string[] };
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export class BudgetEnforcer {
  private config: BudgetEnforcerConfig;
  private stepCount: number = 0;
  private totalTokens: number = 0;
  private promptTokens: number = 0;
  private usdCost: number = 0;
  private startTime: number = Date.now();
  private nodeStartTime: number = Date.now();

  constructor(config?: Partial<BudgetEnforcerConfig>) {
    this.config = {
      maxStepsPerTask: config?.maxStepsPerTask ?? 60,
      maxTokensPerPrompt: config?.maxTokensPerPrompt ?? 32768,
      maxTokensPerTask: config?.maxTokensPerTask ?? 300000,
      maxUsdPerTask: config?.maxUsdPerTask ?? 1.0,
      maxWallclockSeconds: config?.maxWallclockSeconds ?? 3600,
    };
  }

  /**
   * Records a step execution.
   */
  recordStep(): void {
    this.stepCount++;
  }

  /**
   * Records token usage from a node execution.
   */
  recordTokenUsage(usage: TokenUsage): void {
    this.promptTokens = usage.promptTokens;
    this.totalTokens += usage.totalTokens;
  }

  /**
   * Records USD cost (e.g., from LLM API calls).
   */
  recordCost(costUsd: number): void {
    this.usdCost += costUsd;
  }

  /**
   * Checks if step budget is exceeded.
   */
  checkStepBudget(): { allowed: boolean; reason?: string } {
    if (this.stepCount >= this.config.maxStepsPerTask) {
      return {
        allowed: false,
        reason: `Step budget exceeded: ${this.stepCount}/${this.config.maxStepsPerTask} steps`,
      };
    }
    return { allowed: true };
  }

  /**
   * Checks if token budget per prompt is exceeded.
   */
  checkPromptTokenBudget(): { allowed: boolean; reason?: string } {
    if (this.promptTokens >= this.config.maxTokensPerPrompt) {
      return {
        allowed: false,
        reason: `Prompt token budget exceeded: ${this.promptTokens}/${this.config.maxTokensPerPrompt} tokens`,
      };
    }
    return { allowed: true };
  }

  /**
   * Checks if total token budget per task is exceeded.
   */
  checkTaskTokenBudget(): { allowed: boolean; reason?: string } {
    if (this.totalTokens >= this.config.maxTokensPerTask) {
      return {
        allowed: false,
        reason: `Task token budget exceeded: ${this.totalTokens}/${this.config.maxTokensPerTask} tokens`,
      };
    }
    return { allowed: true };
  }

  /**
   * Checks if USD budget is exceeded.
   */
  checkUsdBudget(): { allowed: boolean; reason?: string } {
    if (this.usdCost >= this.config.maxUsdPerTask) {
      return {
        allowed: false,
        reason: `USD budget exceeded: $${this.usdCost.toFixed(4)}/$${this.config.maxUsdPerTask.toFixed(2)}`,
      };
    }
    return { allowed: true };
  }

  /**
   * Checks if wall-clock time budget is exceeded.
   */
  checkWallclockBudget(): { allowed: boolean; reason?: string } {
    const elapsedSeconds = (Date.now() - this.startTime) / 1000;
    if (elapsedSeconds >= this.config.maxWallclockSeconds) {
      return {
        allowed: false,
        reason: `Wall-clock budget exceeded: ${elapsedSeconds.toFixed(0)}/${this.config.maxWallclockSeconds}s`,
      };
    }
    return { allowed: true };
  }

  /**
   * Validates all budgets.
   * Returns overall status and individual budget statuses.
   */
  validateAll(): BudgetStatus {
    const stepCheck = this.checkStepBudget();
    const promptTokenCheck = this.checkPromptTokenBudget();
    const taskTokenCheck = this.checkTaskTokenBudget();
    const usdCheck = this.checkUsdBudget();
    const wallclockCheck = this.checkWallclockBudget();

    const violatedBudgets: string[] = [];
    if (!stepCheck.allowed) violatedBudgets.push(stepCheck.reason!);
    if (!promptTokenCheck.allowed) violatedBudgets.push(promptTokenCheck.reason!);
    if (!taskTokenCheck.allowed) violatedBudgets.push(taskTokenCheck.reason!);
    if (!usdCheck.allowed) violatedBudgets.push(usdCheck.reason!);
    if (!wallclockCheck.allowed) violatedBudgets.push(wallclockCheck.reason!);

    return {
      steps: {
        used: this.stepCount,
        limit: this.config.maxStepsPerTask,
        percentage: (this.stepCount / this.config.maxStepsPerTask) * 100,
      },
      tokensPerPrompt: {
        used: this.promptTokens,
        limit: this.config.maxTokensPerPrompt,
        percentage: (this.promptTokens / this.config.maxTokensPerPrompt) * 100,
      },
      tokensPerTask: {
        used: this.totalTokens,
        limit: this.config.maxTokensPerTask,
        percentage: (this.totalTokens / this.config.maxTokensPerTask) * 100,
      },
      usd: {
        used: this.usdCost,
        limit: this.config.maxUsdPerTask,
        percentage: (this.usdCost / this.config.maxUsdPerTask) * 100,
      },
      wallclock: {
        used: (Date.now() - this.startTime) / 1000,
        limit: this.config.maxWallclockSeconds,
        percentage: ((Date.now() - this.startTime) / 1000 / this.config.maxWallclockSeconds) * 100,
      },
      overall: {
        allowed: violatedBudgets.length === 0,
        violatedBudgets,
      },
    };
  }

  /**
   * Gets current budget status without enforcement.
   */
  getStatus(): BudgetStatus {
    return this.validateAll();
  }

  /**
   * Resets budget tracking for a new task.
   */
  reset(): void {
    this.stepCount = 0;
    this.totalTokens = 0;
    this.promptTokens = 0;
    this.usdCost = 0;
    this.startTime = Date.now();
  }

  /**
   * Creates a BudgetEnforcer from BudgetConfig.
   */
  static fromBudgetConfig(config: BudgetConfig): BudgetEnforcer {
    return new BudgetEnforcer({
      maxStepsPerTask: config.maxStepsPerTask,
      maxTokensPerPrompt: config.maxTokensPerPrompt ?? config.reasonerMaxTokens ?? 32768,
      maxTokensPerTask: config.maxTokensPerTask,
      maxUsdPerTask: config.maxUsdPerTask,
      maxWallclockSeconds: config.maxWallclockSeconds,
    });
  }

  /**
   * Exports budget enforcer state for checkpoint persistence.
   */
  export(): string {
    return JSON.stringify({
      config: this.config,
      stepCount: this.stepCount,
      totalTokens: this.totalTokens,
      promptTokens: this.promptTokens,
      usdCost: this.usdCost,
      startTime: this.startTime,
    });
  }

  /**
   * Imports budget enforcer state from checkpoint.
   */
  import(json: string): void {
    const data = JSON.parse(json);
    this.config = { ...this.config, ...data.config };
    this.stepCount = data.stepCount || 0;
    this.totalTokens = data.totalTokens || 0;
    this.promptTokens = data.promptTokens || 0;
    this.usdCost = data.usdCost || 0;
    this.startTime = data.startTime || Date.now();
  }
}
