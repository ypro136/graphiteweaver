// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { ApprovalDialog } from '../src/components/dialogs/ApprovalDialog';
import type { ApprovalDetails } from '@graphiteweaver/shared';

const details: ApprovalDetails = { type: 'write', path: 'src/main.py', description: 'edit' };

function renderDialog(overrides: Partial<React.ComponentProps<typeof ApprovalDialog>> = {}) {
  const onApprove = vi.fn(async () => undefined);
  const onDeny = vi.fn(async () => undefined);
  const onModify = vi.fn(async () => undefined);
  render(
    <ApprovalDialog
      isOpen
      onClose={vi.fn()}
      nodeId="hitl"
      operation="edit_file"
      details={details}
      onApprove={onApprove}
      onDeny={onDeny}
      onModify={onModify}
      {...overrides}
    />
  );
  return { onApprove, onDeny, onModify };
}

describe('ApprovalDialog (T725/T726, SC-009)', () => {
  afterEach(() => cleanup());

  it('submits approval through the injected callback (no private daemon client)', async () => {
    const { onApprove } = renderDialog();
    fireEvent.click(screen.getByText('Approve'));
    await Promise.resolve();
    expect(onApprove).toHaveBeenCalledWith('hitl', undefined, undefined);
  });

  it('submits denial through the injected callback', async () => {
    const { onDeny } = renderDialog();
    fireEvent.click(screen.getByText('Deny'));
    await Promise.resolve();
    expect(onDeny).toHaveBeenCalledWith('hitl', 'Denied by user');
  });

  it('sends added modified configuration fields (FR-011(3))', async () => {
    const { onModify } = renderDialog();
    fireEvent.click(screen.getByText('Modify Config'));
    fireEvent.change(screen.getByLabelText('Modified config key'), {
      target: { value: 'timeoutMs' },
    });
    fireEvent.change(screen.getByLabelText('Modified config value'), {
      target: { value: '123' },
    });
    fireEvent.click(screen.getByText('Add field'));
    fireEvent.click(screen.getByText('Modify & Re-execute'));
    await Promise.resolve();
    expect(onModify).toHaveBeenCalledWith('hitl', { timeoutMs: 123 }, { timeoutMs: 123 });
  });

  it('treats an escalate timeout as a deny with a warning (R-009)', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { onDeny } = renderDialog({ timeoutMs: 10, timeoutAction: 'escalate' });

    await act(async () => {
      vi.advanceTimersByTime(1000);
      await Promise.resolve();
    });

    expect(warn).toHaveBeenCalled();
    expect(onDeny).toHaveBeenCalledWith('hitl', expect.stringContaining('escalated'));
    warn.mockRestore();
    vi.useRealTimers();
  });
});
