// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { NodeConfigPanel } from '../src/components/dialogs/NodeConfigPanel';

describe('NodeConfigPanel object fields (T737, FR-010, SC-015)', () => {
  afterEach(() => cleanup());

  it('parses subgraph mapping fields as JSON objects on save', async () => {
    const onSave = vi.fn();
    render(
      <NodeConfigPanel
        isOpen
        onClose={vi.fn()}
        nodeType="subagent-spawner"
        initialConfig={{ subgraphId: 'step-subgraph' }}
        onSave={onSave}
      />
    );

    const mappingAreas = screen.getAllByPlaceholderText('{ }');
    expect(mappingAreas.length).toBeGreaterThanOrEqual(2);
    fireEvent.change(mappingAreas[0], { target: { value: '{"task":"build"}' } });
    fireEvent.click(screen.getByText('Save Configuration'));

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const config = onSave.mock.calls[0][0] as Record<string, unknown>;
    expect(config.inputMapping).toEqual({ task: 'build' });
  });

  it('rejects invalid mapping JSON instead of saving', async () => {
    const onSave = vi.fn();
    render(
      <NodeConfigPanel
        isOpen
        onClose={vi.fn()}
        nodeType="subagent-spawner"
        initialConfig={{ subgraphId: 'step-subgraph' }}
        onSave={onSave}
      />
    );

    const mappingAreas = screen.getAllByPlaceholderText('{ }');
    fireEvent.change(mappingAreas[0], { target: { value: '{oops' } });
    fireEvent.click(screen.getByText('Save Configuration'));

    await waitFor(() => expect(screen.getByText('Invalid JSON')).toBeTruthy());
    expect(onSave).not.toHaveBeenCalled();
  });
});
