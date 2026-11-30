/**
 * Structured failure value emitted on a node's failure output.
 *
 * FR-047: a failed node emits at least the node id, a message, and a timestamp
 * on the relevant failure output, and never the matching success payload.
 */
export interface ErrorPayload {
  nodeId: string;
  message: string;
  timestamp: number;
  details?: Record<string, unknown>;
}

/** Causes carried by the Verification node's single `error` output (FR-073). */
export type VerificationErrorCause = 'missing-correct-option' | 'low-confidence';

/**
 * Causes carried by the SemIf Decision node's `error` output (FR-088).
 * `semif-unavailable`/`invalid-answer` are logical failures (no route); low
 * confidence is a completed node that still routes.
 */
export type SemifErrorCause = 'low-confidence' | 'semif-unavailable' | 'invalid-answer';

export interface VerificationErrorPayload extends ErrorPayload {
  cause: VerificationErrorCause;
  confidence?: number;
  minConfidence?: number;
}

export function isErrorPayload(value: unknown): value is ErrorPayload {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.nodeId === 'string' &&
    typeof candidate.message === 'string' &&
    typeof candidate.timestamp === 'number'
  );
}
