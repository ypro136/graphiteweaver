// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { LoopOfferDialog } from '../src/components/editor/LoopOfferDialog';

afterEach(() => cleanup());

describe('loop offer dialog (T191)', () => {
  it('moves focus to the primary action and cancels on Escape', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    const before = document.createElement('button');
    before.textContent = 'before';
    document.body.appendChild(before);
    before.focus();

    render(<LoopOfferDialog isOpen onConfirm={onConfirm} onCancel={onCancel} />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Make loop edge');

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    before.remove();
  });

  it('restores focus to the previous element when closed', () => {
    const before = document.createElement('button');
    before.textContent = 'before';
    document.body.appendChild(before);
    before.focus();

    const { rerender } = render(
      <LoopOfferDialog isOpen onConfirm={() => undefined} onCancel={() => undefined} />
    );
    expect(document.activeElement?.textContent).toBe('Make loop edge');
    rerender(
      <LoopOfferDialog isOpen={false} onConfirm={() => undefined} onCancel={() => undefined} />
    );
    expect(document.activeElement).toBe(before);
    before.remove();
  });
});
