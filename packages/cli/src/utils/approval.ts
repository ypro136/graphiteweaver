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
  question: (prompt: string) => Promise<string>,
  options?: {
    /** Show timeout countdown in prompt (default: true). */
    showTimeoutCountdown?: boolean;
    /** Callback when timeout occurs (for testing). */
    onTimeout?: (action: 'approve' | 'deny' | 'escalate') => void;
  }
): ApprovalHandler {
  return async payload => {
    const detail =
      payload.details?.path || payload.details?.command || payload.details?.description;
    const summary = `${payload.operation} on ${payload.nodeId}${detail ? ` (${detail})` : ''}`;
    
    const timeoutMs = payload.timeoutMs || 300000;
    const timeoutAction = payload.timeoutAction || 'deny';
    const timeoutSeconds = Math.ceil(timeoutMs / 1000);
    // Spec-compliant fallback (FR-009, FR-016)
    const approvalFallback = (payload as any).approvalFallback || 'fail';
    
    // Build the prompt with timeout info
    const fallbackDisplay = approvalFallback !== 'fail' ? approvalFallback : timeoutAction;
    const timeoutInfo = options?.showTimeoutCountdown !== false 
      ? ` (timeout: ${timeoutSeconds}s, fallback: ${fallbackDisplay})` 
      : '';
    const prompt = `Approve ${summary}?${timeoutInfo} [y]es/[n]o/[m]odify: `;
    
    // Implement timeout with Promise.race and a real timeout
    let timeoutTriggered = false;
    
    const answerPromise = question(prompt);
    
    // Create a timeout promise that resolves after timeoutMs
    const timeoutPromise = new Promise<string>((resolve) => {
      const timeoutId = setTimeout(() => {
        timeoutTriggered = true;
        if (options?.onTimeout) {
          options.onTimeout(timeoutAction as 'approve' | 'deny' | 'escalate');
        }
        resolve('__TIMEOUT__');
      }, timeoutMs);
      
      // Clean up timeout when answer resolves
      answerPromise.finally(() => clearTimeout(timeoutId));
    });
    
    const answer = (await Promise.race([answerPromise, timeoutPromise])).trim().toLowerCase();

    // Handle timeout
    if (timeoutTriggered || answer === '__TIMEOUT__') {
      if (timeoutAction === 'approve') {
        return { action: 'approve', reason: 'Auto-approved on timeout' };
      } else if (timeoutAction === 'escalate') {
        // Escalate is treated as deny with a warning
        console.warn(`[HITL] Timeout escalated to deny for ${payload.nodeId}`);
        return { action: 'deny', reason: `Timeout after ${timeoutMs}ms (escalated to deny)` };
      } else {
        return { action: 'deny', reason: `Timeout after ${timeoutMs}ms` };
      }
    }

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
