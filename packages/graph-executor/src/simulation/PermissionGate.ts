import type { PermissionRule } from '@graphiteweaver/shared';

/**
 * PermissionGate implements filesystem permission gates per FR-021.
 * Provides declarative allow/deny rules with first-match-wins evaluation
 * and subagent restriction enforcement.
 */

export interface PermissionGateConfig {
  rules: PermissionRule[];
  subagentRestriction: boolean;
}

export interface PermissionCheckResult {
  allowed: boolean;
  reason?: string;
  matchedRule?: PermissionRule;
}

export class PermissionGate {
  private rules: PermissionRule[];
  private subagentRestriction: boolean;

  constructor(config: PermissionGateConfig) {
    // FR-021: evaluation is declaration-order first-match-wins.
    this.rules = [...config.rules];
    this.subagentRestriction = config.subagentRestriction;
  }

  /**
   * Checks if an action is allowed for the given path and context.
   * Uses first-match-wins evaluation.
   */
  check(
    action: 'read' | 'write' | 'execute' | 'delete' | 'network',
    path: string,
    isSubagent: boolean = false
  ): PermissionCheckResult {
    // Check subagent restriction first
    if (isSubagent && this.subagentRestriction) {
      // Find if there's an explicit subagentAllowed rule
      const subagentRule = this.rules.find(
        rule =>
          rule.action === action &&
          this.matchPath(rule.path, path) &&
          this.ruleAllows(rule) &&
          rule.subagentAllowed === true
      );

      if (!subagentRule) {
        // No explicit permission for subagents, check if any rule explicitly denies
        const denyRule = this.rules.find(
          rule =>
            rule.action === action && this.matchPath(rule.path, path) && !this.ruleAllows(rule)
        );

        if (denyRule) {
          return {
            allowed: false,
            reason: 'Subagent restricted by deny rule',
            matchedRule: denyRule,
          };
        }

        // Check if there's an allow rule but without subagentAllowed
        const allowRule = this.rules.find(
          rule => rule.action === action && this.matchPath(rule.path, path) && this.ruleAllows(rule)
        );

        if (allowRule && !allowRule.subagentAllowed) {
          return {
            allowed: false,
            reason: 'Subagent not explicitly allowed for this action',
            matchedRule: allowRule,
          };
        }
      }
    }

    // First-match-wins evaluation (declaration order, FR-021)
    for (const rule of this.rules) {
      if (rule.action === action && this.matchPath(rule.path, path)) {
        if (this.ruleAllows(rule)) {
          // Check subagentAllowed if this is a subagent
          if (isSubagent && rule.subagentAllowed === false) {
            return {
              allowed: false,
              reason: 'Subagent explicitly denied for this action',
              matchedRule: rule,
            };
          }
          return { allowed: true, matchedRule: rule };
        } else {
          return {
            allowed: false,
            reason: `Explicitly denied by rule: ${rule.path}`,
            matchedRule: rule,
          };
        }
      }
    }

    // Default deny if no matching rule
    return { allowed: false, reason: 'No matching permission rule (default deny)' };
  }

  /**
   * Checks if a file operation is allowed.
   */
  checkFileOperation(
    operation: 'read' | 'write' | 'edit' | 'delete' | 'execute',
    path: string,
    isSubagent: boolean = false
  ): PermissionCheckResult {
    // Map file operations (including the *_file tool names emitted by the
    // Coder/Manipulate simulators) to permission actions.
    const actionMap: Record<string, 'read' | 'write' | 'execute' | 'delete' | 'network'> = {
      read: 'read',
      read_file: 'read',
      write: 'write',
      write_file: 'write',
      edit: 'write',
      edit_file: 'write',
      delete: 'delete',
      delete_file: 'delete',
      execute: 'execute',
      run: 'execute',
      run_command: 'execute',
    };

    const action = actionMap[operation];
    if (!action) {
      return { allowed: false, reason: `Unknown file operation: ${operation}` };
    }

    return this.check(action, path, isSubagent);
  }

  /**
   * Checks if a network operation is allowed.
   */
  checkNetworkOperation(host: string, isSubagent: boolean = false): PermissionCheckResult {
    return this.check('network', host, isSubagent);
  }

  /**
   * Checks if an execute operation is allowed.
   */
  checkExecuteOperation(command: string, isSubagent: boolean = false): PermissionCheckResult {
    return this.check('execute', command, isSubagent);
  }

  /**
   * Gets all rules.
   */
  getRules(): PermissionRule[] {
    return [...this.rules];
  }

  /**
   * Updates the rules.
   */
  updateRules(rules: PermissionRule[]): void {
    this.rules = [...rules];
  }

  /** FR-021 allows either `allow: boolean` or the legacy `effect` field. */
  private ruleAllows(rule: PermissionRule): boolean {
    if (typeof rule.allow === 'boolean') {
      return rule.allow;
    }
    return rule.effect === 'allow';
  }

  /**
   * Updates subagent restriction setting.
   */
  setSubagentRestriction(enabled: boolean): void {
    this.subagentRestriction = enabled;
  }

  /**
   * Matches a glob pattern against a path.
   * Supports *, **, ?, and character classes [...]
   */
  private matchPath(pattern: string, path: string): boolean {
    // Convert glob to regex
    const regexPattern = pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&') // Escape special regex chars
      .replace(/\*\*/g, '___DOUBLE_STAR___') // Placeholder for **
      .replace(/\*/g, '[^/]*') // * matches anything except /
      .replace(/\?/g, '[^/]') // ? matches single char except /
      .replace(/___DOUBLE_STAR___/g, '.*') // ** matches anything including /
      .replace(/\[!([^\]]+)\]/g, '[^$1]') // [!abc] -> [^abc]
      .replace(/\[([^\]]+)\]/g, '[$1]'); // [abc] -> [abc]

    const regex = new RegExp(`^${regexPattern}$`);
    return regex.test(path);
  }
}

/**
 * Creates a default PermissionGate with sensible defaults.
 */
export function createDefaultPermissionGate(): PermissionGate {
  const defaultRules: PermissionRule[] = [
    // Specific denies first (first-match-wins).
    { action: 'read', path: '/etc/**', allow: false, priority: 10, subagentAllowed: false },
    { action: 'write', path: '/etc/**', allow: false, priority: 10, subagentAllowed: false },
    { action: 'read', path: '/root/**', allow: false, priority: 10, subagentAllowed: false },
    { action: 'write', path: '/root/**', allow: false, priority: 10, subagentAllowed: false },
    { action: 'read', path: '~/.ssh/**', allow: false, priority: 10, subagentAllowed: false },
    { action: 'write', path: '~/.ssh/**', allow: false, priority: 10, subagentAllowed: false },
    { action: 'read', path: '~/.aws/**', allow: false, priority: 10, subagentAllowed: false },
    { action: 'write', path: '~/.aws/**', allow: false, priority: 10, subagentAllowed: false },
    { action: 'network', path: '**', allow: false, priority: 50, subagentAllowed: false },
    // Project-scoped allows.
    { action: 'read', path: '**', allow: true, priority: 100, subagentAllowed: true },
    { action: 'write', path: '**', allow: true, priority: 100, subagentAllowed: false },
    { action: 'execute', path: '**', allow: true, priority: 100, subagentAllowed: false },
  ];

  return new PermissionGate({
    rules: defaultRules,
    subagentRestriction: true,
  });
}

/**
 * Exports permission gate state for checkpoint persistence.
 */
export function exportPermissionGate(gate: PermissionGate): string {
  return JSON.stringify({
    rules: gate.getRules(),
    subagentRestriction: (gate as any).subagentRestriction,
  });
}

/**
 * Imports permission gate state from checkpoint.
 */
export function importPermissionGate(gate: PermissionGate, json: string): void {
  const data = JSON.parse(json);
  gate.updateRules(data.rules || []);
  gate.setSubagentRestriction(data.subagentRestriction ?? true);
}
