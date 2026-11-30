/** Interactive human-in-the-loop approval prompt (FR-011, plan R-009). */

import type { NodeWaitingApprovalPayload } from '@graphiteweaver/shared';

export interface ApprovalDecision {
  action: 'approve' | 'deny' | 'modify';
  reason?: string;
  modifiedConfig?: Record<string, unknown>;
  modifiedInputValues?: Record<string, unknown>;
}

export type ApprovalHandler = (payload: NodeWaitingApprovalPayload) => Promise<ApprovalDecision>;

/**
 * Build an approval handler around an async question function so the `run`
 * and `repl` commands can share the same prompt semantics.
 */
export function createInteractiveApprovalHandler(
  question: (prompt: string) => Promise<string>
): ApprovalHandler {
  return async payload => {
    const detail =
      payload.details?.path || payload.details?.command || payload.details?.description;
    const summary = `${payload.operation} on ${payload.nodeId}${detail ? ` (${detail})` : ''}`;
    const answer = (await question(`Approve ${summary}? [y]es/[n]o/[m]odify: `))
      .trim()
      .toLowerCase();

    if (answer === 'm' || answer === 'modify') {
      const rawConfig = (await question('Modified config JSON (blank keeps current): ')).trim();
      const rawInputs = (await question('Modified inputs JSON (blank keeps current): ')).trim();
      const modifiedConfig = parseJsonObject(rawConfig);
      const modifiedInputValues = parseJsonObject(rawInputs);
      if (modifiedConfig === null || modifiedInputValues === null) {
        return { action: 'deny', reason: 'Invalid JSON supplied for modification' };
      }
      return {
        action: 'modify',
        modifiedConfig: modifiedConfig || {},
        modifiedInputValues: modifiedInputValues || undefined,
      };
    }

    if (answer === 'n' || answer === 'no') {
      const reason = (await question('Reason for denial: ')).trim();
      return { action: 'deny', reason: reason || 'Denied by user' };
    }

    return { action: 'approve' };
  };
}

function parseJsonObject(raw: string): Record<string, unknown> | null {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
