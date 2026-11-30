import type { ErrorPayload } from './errors.js';

/**
 * FR-074/FR-081: frozen lexical scope visible inside every fan-out copy.
 *
 * The snapshot is captured once at expansion and deep-copied per element. It
 * exposes the flattened outer variables (last write wins) for backward-
 * compatible input gathering plus a read-only namespaced `scope.<nodeId>.
 * <portId>` map that wins on collisions.
 */
export interface GroupScopeSnapshot {
  capturedAt: number;
  /** Deep copy of outer variables/outputs produced before expansion. */
  variables: Record<string, unknown>;
  /** Namespaced outer node outputs: nodeId -> portId -> value. */
  scope: Record<string, Record<string, unknown>>;
  /** Deep copy of the graph global config. */
  globalConfig: Record<string, unknown>;
  /** Read-only inside a copy; local writes never leak outward. */
  frozen: true;
  /** Optional size bound; exceeding it is reported rather than copied. */
  sizeLimit?: number;
}

/** FR-092: one element's terminal result shape and status. */
export interface GroupElementResult {
  index: number;
  status: 'completed' | 'failed';
  /**
   * Per-element result: a single terminal's outputs directly, an object keyed
   * by terminal node id when several terminate, or `{}` when none does.
   */
  result: unknown;
  /** Ids of the terminal tagged nodes whose outputs formed the result. */
  terminals: string[];
  /** Present when no terminal node existed. */
  warning?: string;
}

/** FR-092/FR-063: aggregate results, errors, and counts for the group. */
export interface FanoutAggregateResult {
  results: unknown[];
  errors: ErrorPayload[];
  succeeded: number;
  failed: number;
  total: number;
}

/** FR-092: the group result exposed to shared downstream work. */
export interface GroupResult {
  elements: GroupElementResult[];
  aggregate: FanoutAggregateResult;
  warnings: string[];
}
