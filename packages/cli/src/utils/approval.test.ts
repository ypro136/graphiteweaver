import { describe, it, expect, jest } from '@jest/globals';
import { createInteractiveApprovalHandler } from './approval.js';
import type { NodeWaitingApprovalPayload } from '@graphiteweaver/shared';

const payload: NodeWaitingApprovalPayload = {
  runId: 'run-1',
  nodeId: 'hitl',
  operation: 'edit_file',
  details: { type: 'write', path: 'src/main.py', description: 'edit file' },
  timeoutMs: 300000,
  timeoutAction: 'deny',
};

function handlerWith(answers: string[], options?: { showTimeoutCountdown?: boolean; onTimeout?: (action: string) => void }) {
  let index = 0;
  return createInteractiveApprovalHandler(
    async () => answers[index++] ?? '',
    options
  );
}

describe('interactive HITL approval (FR-011, plan R-009)', () => {
  it('approves on y', async () => {
    await expect(handlerWith(['y'])(payload)).resolves.toEqual({ action: 'approve' });
  });

  it('denies with a reason', async () => {
    await expect(handlerWith(['n', 'not safe'])(payload)).resolves.toEqual({
      action: 'deny',
      reason: 'not safe',
    });
  });

  it('modifies with JSON config and inputs', async () => {
    await expect(
      handlerWith(['m', '{"path":"src/other.py"}', '{"value":1}'])(payload)
    ).resolves.toEqual({
      action: 'modify',
      modifiedConfig: { path: 'src/other.py' },
      modifiedInputValues: { value: 1 },
    });
  });

  it('denies when the modification JSON is invalid', async () => {
    await expect(handlerWith(['m', '{oops', ''])(payload)).resolves.toEqual({
      action: 'deny',
      reason: 'Invalid JSON supplied for modification',
    });
  });

  it('auto-approves on timeout when timeoutAction is approve', async () => {
    const timeoutPayload = { ...payload, timeoutMs: 10, timeoutAction: 'approve' as const };
    const onTimeout = jest.fn();
    const handler = createInteractiveApprovalHandler(
      async () => {
        // Simulate waiting longer than timeout
        await new Promise(r => setTimeout(r, 50));
        return 'y';
      },
      { showTimeoutCountdown: true, onTimeout }
    );
    await expect(handler(timeoutPayload)).resolves.toEqual({ 
      action: 'approve', 
      reason: 'Auto-approved on timeout' 
    });
    expect(onTimeout).toHaveBeenCalledWith('approve');
  });

  it('auto-denies on timeout when timeoutAction is deny', async () => {
    const timeoutPayload = { ...payload, timeoutMs: 10, timeoutAction: 'deny' as const };
    const handler = createInteractiveApprovalHandler(
      async () => {
        await new Promise(r => setTimeout(r, 50));
        return 'y';
      },
      { showTimeoutCountdown: true }
    );
    await expect(handler(timeoutPayload)).resolves.toEqual({ 
      action: 'deny', 
      reason: 'Timeout after 10ms' 
    });
  });

  it('escalates to deny with warning on timeout when timeoutAction is escalate', async () => {
    const timeoutPayload = { ...payload, timeoutMs: 10, timeoutAction: 'escalate' as const };
    const handler = createInteractiveApprovalHandler(
      async () => {
        await new Promise(r => setTimeout(r, 50));
        return 'y';
      },
      { showTimeoutCountdown: true }
    );
    await expect(handler(timeoutPayload)).resolves.toEqual({ 
      action: 'deny', 
      reason: 'Timeout after 10ms (escalated to deny)' 
    });
  });
});
