// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { ReactFlowProvider } from '@xyflow/react';
import type { ExecutionContext, VerificationConfig } from '@graphiteweaver/shared';
import {
  NODE_PORTS,
  createVerificationOption,
  deriveDynamicPorts,
  deriveVerificationOptionPorts,
  isReservedVerificationHandle,
  mergeNodePorts,
} from '@graphiteweaver/shared';
import { Phase1Simulator } from '@graphiteweaver/graph-executor/simulation';
import VerificationNode from '../src/components/nodes/VerificationNode';
import { useGraphStore } from '../src/stores/graphStore';
import {
  sanitizeVerificationConfig,
  validateVerificationConfig,
} from '../src/utils/verification';

afterEach(() => cleanup());

function makeConfig(overrides: Partial<VerificationConfig> = {}): VerificationConfig {
  return {
    description: 'test question',
    question: {
      id: 'q1',
      prompt: 'Is it valid?',
      options: [
        { id: 'option-a', label: 'Yes' },
        { id: 'option-b', label: 'No' },
      ],
    },
    correctOptionId: 'option-a',
    threshold: 0.5,
    minConfidence: 0,
    ...overrides,
  };
}

const simulator = new Phase1Simulator();
const context = () => ({}) as ExecutionContext;

describe('multiple-choice verification (FR-065..FR-073, T114..T121)', () => {
  it('derives one output handle per configured option plus the reserved handles', () => {
    const ports = deriveVerificationOptionPorts(makeConfig());
    expect(ports.map(port => port.id)).toEqual(['option-a', 'option-b']);
    expect(mergeNodePorts(NODE_PORTS.verification, { outputs: ports }).outputs.map(p => p.id))
      .toEqual(expect.arrayContaining([
        'option-a',
        'option-b',
        'success',
        'failure',
        'always',
        'confidence',
        'error',
      ]));
  });

  it('rejects reserved, duplicate, and out-of-range option ids', () => {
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
    expect(validateVerificationConfig(reserved).valid).toBe(false);
    expect(validateVerificationConfig(reserved).errors.join(' ')).toContain('reserved');

    const duplicate = makeConfig({
      question: {
        id: 'q',
        prompt: 'Q',
        options: [
          { id: 'duplicate', label: 'A' },
          { id: 'duplicate', label: 'B' },
        ],
      },
    });
    expect(validateVerificationConfig(duplicate).valid).toBe(false);

    const oneOption = makeConfig({
      question: { id: 'q', prompt: 'Q', options: [{ id: 'a', label: 'A' }] },
    });
    expect(validateVerificationConfig(oneOption).valid).toBe(false);

    for (const id of ['success', 'failure', 'always', 'confidence', 'error']) {
      expect(isReservedVerificationHandle(id)).toBe(true);
    }
  });

  it('system-generates option ids and keeps them when a label is renamed', () => {
    const option = createVerificationOption('First');
    expect(option.id).toMatch(/^option-/);
    const before = deriveVerificationOptionPorts(makeConfig());
    const renamed = makeConfig({
      question: {
        id: 'q1',
        prompt: 'Is it valid?',
        options: [
          { id: before[0].id, label: 'Absolutely' },
          before[1],
        ],
      },
    });
    expect(deriveVerificationOptionPorts(renamed).map(p => p.id)).toEqual(
      before.map(p => p.id)
    );
    expect(deriveVerificationOptionPorts(renamed)[0].name).toBe('Absolutely');
  });

  it('selects exactly one option and sets success/failure from the ratio', () => {
    const config = makeConfig();
    const ctx = context();
    const first = simulator.simulateNode('verification', {}, config as never, ctx);
    // Odd call selects an incorrect option: ratio 0 < threshold 0.5.
    expect(first.outputValues.confidence).toBe(0);
    expect(first.outputValues.success).toBeUndefined();
    expect(first.outputValues.failure).toBeDefined();
    expect(first.outputValues.always).toBeDefined();
    expect(first.outputValues['option-b']).toBeDefined();
    expect(first.outputValues['option-a']).toBeUndefined();

    const second = simulator.simulateNode('verification', {}, config as never, ctx);
    expect(second.outputValues.confidence).toBe(100);
    expect(second.outputValues.success).toBeDefined();
    expect(second.outputValues.failure).toBeUndefined();
    expect(second.outputValues['option-a']).toBeDefined();
    expect(second.outputValues['option-b']).toBeUndefined();
    expect(second.extraLogMessages?.join(' ')).toContain('simulated');
  });

  it('emits missing-correct-option and stays silent on success/failure', () => {
    const config = makeConfig({ correctOptionId: undefined });
    const result = simulator.simulateNode('verification', {}, config as never, context());
    const error = result.outputValues.error as { cause?: string };
    expect(error.cause).toBe('missing-correct-option');
    expect(result.outputValues.success).toBeUndefined();
    expect(result.outputValues.failure).toBeUndefined();
    expect(result.outputValues.always).toEqual(result.outputValues.error);
    expect(result.outputValues['option-a']).toBeDefined();
  });

  it('emits low-confidence without forcing failure', () => {
    const config = makeConfig({ minConfidence: 100 });
    const result = simulator.simulateNode('verification', {}, config as never, context());
    const error = result.outputValues.error as { cause?: string; confidence?: number };
    expect(error.cause).toBe('low-confidence');
    expect(error.confidence).toBe(0);
    // Ratio still decides success/failure: the odd call selects the wrong option.
    expect(result.outputValues.failure).toBeDefined();
    expect(result.outputValues.success).toBeUndefined();
  });

  it('passes a received error payload through, annotated with answer and confidence', () => {
    const config = makeConfig();
    const received = { nodeId: 'upstream', message: 'upstream failed', timestamp: 42 };
    const first = simulator.simulateNode(
      'verification',
      { errors: received },
      config as never,
      context()
    );
    const annotated = first.outputValues['option-b'] as Record<string, unknown>;
    expect(annotated.nodeId).toBe('upstream');
    expect(annotated.message).toBe('upstream failed');
    expect(annotated.selectedAnswer).toBe('No');
    expect(annotated.confidence).toBe(0);
  });

  it('derives instance-level dynamic ports for persistence and rendering', () => {
    const dynamic = deriveDynamicPorts('verification', makeConfig() as unknown as Record<string, unknown>);
    expect(dynamic?.outputs?.map(port => port.id)).toEqual(['option-a', 'option-b']);
    expect(deriveDynamicPorts('reasoner', {})).toBeUndefined();
  });

  it('renders one handle per option plus success/failure/always/confidence/error', () => {
    const config = makeConfig();
    const html = renderToStaticMarkup(
      <ReactFlowProvider>
        <VerificationNode
          id="verification-1"
          type="verification"
          data={{ ...config, label: 'Verification' }}
        />
      </ReactFlowProvider>
    );
    for (const handle of [
      'option-a',
      'option-b',
      'success',
      'failure',
      'always',
      'confidence',
      'error',
    ]) {
      expect(html).toContain(`data-handleid="${handle}"`);
    }
  });

  it('repairs loaded configs with reserved, duplicate, or too few options', () => {
    const reservedAndDuplicate = makeConfig({
      question: {
        id: 'q',
        prompt: '',
        options: [
          { id: 'confidence', label: 'Reserved' },
          { id: 'option-a', label: 'Yes' },
          { id: 'option-a', label: 'Duplicate' },
        ],
      },
      correctOptionId: 'missing',
      threshold: 5,
      minConfidence: 500,
    });
    const repaired = sanitizeVerificationConfig(reservedAndDuplicate);
    expect(repaired.errors.length).toBeGreaterThan(0);
    expect(repaired.config.question.options.length).toBeGreaterThanOrEqual(2);
    expect(repaired.config.question.options.some(o => o.id === 'confidence')).toBe(false);
    expect(
      new Set(repaired.config.question.options.map(o => o.id)).size
    ).toBe(repaired.config.question.options.length);
    expect(repaired.config.correctOptionId).toBeUndefined();
    expect(repaired.config.threshold).toBe(0.5);
    expect(repaired.config.minConfidence).toBe(0);
    expect(validateVerificationConfig(repaired.config).valid).toBe(true);
  });

  it('portals the authoring dialog outside the node and closes it', () => {
    const config = makeConfig();
    useGraphStore.setState({
      nodes: [
        {
          id: 'verification-1',
          type: 'verification',
          position: { x: 0, y: 0 },
          data: { ...config, label: 'Verification' },
        },
      ],
      edges: [],
      history: [{ nodes: [], edges: [] }],
      historyIndex: 0,
      selectedNodeId: null,
      selectedEdgeId: null,
    });

    const { container } = render(
      <ReactFlowProvider>
        <VerificationNode
          id="verification-1"
          type="verification"
          data={{ ...config, label: 'Verification' }}
        />
      </ReactFlowProvider>
    );

    fireEvent.click(screen.getByLabelText('Edit verification question'));
    const dialog = screen.getByRole('dialog');
    // T148: the dialog must not live inside the transformed node container.
    expect(container.contains(dialog)).toBe(false);
    expect(document.body.contains(dialog)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
