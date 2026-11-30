// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render, cleanup } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import type { ExecutionContext, SemifConfig } from '@graphiteweaver/shared';
import { NODE_PORTS, mergeNodePorts } from '@graphiteweaver/shared';
import { Phase1Simulator } from '@graphiteweaver/graph-executor/simulation';
import SemifNode from '../src/components/nodes/SemifNode';
import { SemifEditor } from '../src/components/dialogs/SemifEditor';
import { useGraphStore } from '../src/stores/graphStore';
import { sanitizeSemifConfig, validateSemifConfig } from '../src/utils/verification';

afterEach(() => cleanup());

function makeConfig(overrides: Partial<SemifConfig> = {}): SemifConfig {
  return {
    question: {
      id: 'q1',
      prompt: 'Which direction?',
      options: [
        { id: 'option-a', label: 'Forward' },
        { id: 'option-b', label: 'Back' },
      ],
    },
    minConfidence: 0,
    ...overrides,
  };
}

const simulator = new Phase1Simulator();
const context = () => ({}) as ExecutionContext;

describe('SemIf Decision (FR-086..FR-090, T164..T167)', () => {
  it('has option, confidence, error, and always ports but no success/failure', () => {
    const merged = mergeNodePorts(NODE_PORTS.semif);
    const ids = merged.outputs.map(port => port.id);
    expect(ids).toEqual(expect.arrayContaining(['always', 'confidence', 'error']));
    expect(ids).not.toContain('success');
    expect(ids).not.toContain('failure');
  });

  it('routes exactly one selected option with confidence and always', () => {
    const result = simulator.simulateNode(
      'semif',
      { context: 'state', semif_answer: 'option-b' },
      makeConfig(),
      context()
    );
    expect(result.status).toBeUndefined();
    expect(result.outputValues.confidence).toBe(100);
    expect(result.outputValues['option-b']).toBeDefined();
    expect(result.outputValues['option-a']).toBeUndefined();
    expect(result.outputValues.always).toBeDefined();
    expect(result.outputValues.success).toBeUndefined();
    expect(result.outputValues.failure).toBeUndefined();
  });

  it('emits low-confidence error while still routing', () => {
    const result = simulator.simulateNode(
      'semif',
      { semif_answer: 'option-a', semif_confidence: 20 },
      makeConfig({ minConfidence: 80 }),
      context()
    );
    expect(result.status).toBeUndefined();
    expect(result.outputValues['option-a']).toBeDefined();
    expect((result.outputValues.error as { cause?: string }).cause).toBe('low-confidence');
  });

  it('marks the node failed with no route when SemIf is unavailable', () => {
    const result = simulator.simulateNode(
      'semif',
      { semif_status: 'unavailable' },
      makeConfig(),
      context()
    );
    expect(result.status).toBe('failed');
    expect((result.outputValues.error as { cause?: string }).cause).toBe('semif-unavailable');
    expect(result.outputValues['option-a']).toBeUndefined();
    expect(result.outputValues['option-b']).toBeUndefined();
  });

  it('rejects reserved and duplicate ids, and preserves ids when labels change', () => {
    const reserved = makeConfig({
      question: {
        id: 'q',
        prompt: 'Q',
        options: [
          { id: 'confidence', label: 'A' },
          { id: 'option-b', label: 'B' },
        ],
      },
    });
    expect(validateSemifConfig(reserved).valid).toBe(false);
    const sanitized = sanitizeSemifConfig(reserved);
    expect(sanitized.config.question.options.map(option => option.id)).not.toContain('confidence');

    const renamed = sanitizeSemifConfig(
      makeConfig({
        question: {
          id: 'q',
          prompt: 'Q',
          options: [
            { id: 'option-a', label: 'Renamed A' },
            { id: 'option-b', label: 'B' },
          ],
        },
      })
    );
    expect(renamed.config.question.options[0]).toEqual({
      id: 'option-a',
      label: 'Renamed A',
    });
  });

  it('renders per-option handles without success/failure', () => {
    const config = makeConfig();
    const html = renderToStaticMarkup(
      <ReactFlowProvider>
        <SemifNode id="semif-1" type="semif" data={{ ...config, label: 'SemIf Decision' }} />
      </ReactFlowProvider>
    );
    for (const handle of ['option-a', 'option-b', 'always', 'confidence', 'error']) {
      expect(html).toContain(`data-handleid="${handle}"`);
    }
    expect(html).not.toContain('data-handleid="success"');
    expect(html).not.toContain('data-handleid="failure"');
  });

  it('shows no correct-option radio or threshold in the Decision editor', () => {
    useGraphStore.setState({
      nodes: [
        {
          id: 'semif-1',
          type: 'semif',
          position: { x: 0, y: 0 },
          data: { ...makeConfig(), label: 'SemIf Decision' },
        } as never,
      ],
    });
    const { container } = render(
      <SemifEditor nodeId="semif-1" isOpen onClose={() => undefined} />
    );
    // The editor portals to the document body (viewport-relative).
    const root = document.body;
    expect(root.querySelector('[data-testid="semif-editor"]')).not.toBeNull();
    expect(root.querySelector('input[type="radio"]')).toBeNull();
    expect(root.textContent).not.toMatch(/threshold \(ratio/i);
    void container;
  });
});
