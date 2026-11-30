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

function handlerWith(answers: string[]) {
  let index = 0;
  return createInteractiveApprovalHandler(async () => answers[index++] ?? '');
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
});
