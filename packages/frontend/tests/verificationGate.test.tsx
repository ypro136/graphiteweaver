// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import type { ExecutionContext, VerificationConfig } from '@graphiteweaver/shared';
import { NODE_REGISTRY, NODE_PORTS } from '@graphiteweaver/shared';
import { Phase1Simulator } from '@graphiteweaver/graph-executor/simulation';

function config(): VerificationConfig {
  return {
    question: {
      id: 'q1',
      prompt: 'Pass?',
      options: [
        { id: 'option-yes', label: 'Yes' },
        { id: 'option-no', label: 'No' },
      ],
    },
    correctOptionId: 'option-yes',
    threshold: 0.5,
    minConfidence: 0,
  };
}

describe('Verification Gate compatibility (FR-089/FR-090, T166)', () => {
  it('keeps the correctness trio, confidence, error, and option handles', () => {
    const ids = NODE_PORTS.verification.outputs.map(port => port.id);
    expect(ids).toEqual(
      expect.arrayContaining(['success', 'failure', 'always', 'confidence', 'error'])
    );
  });

  it('preserves correct-option and threshold config on the registry default', () => {
    const defaults = NODE_REGISTRY.verification.defaultConfig as VerificationConfig;
    expect(defaults.correctOptionId).toBeTruthy();
    expect(defaults.threshold).toBeGreaterThanOrEqual(0);
  });

  it('scores the correct-option ratio (fail then pass deterministically)', () => {
    const simulator = new Phase1Simulator();
    const context = {} as ExecutionContext;
    const first = simulator.simulateNode('verification', { context: 'x' }, config(), context);
    expect(first.outputValues.failure).toBeDefined();
    expect(first.outputValues.success).toBeUndefined();

    const second = simulator.simulateNode('verification', { context: 'x' }, config(), context);
    expect(second.outputValues.success).toBeDefined();
    expect(second.outputValues.failure).toBeUndefined();
    expect(second.outputValues.confidence).toBe(100);
  });

  it('emits missing-correct-option without forcing failure when unscoreable', () => {
    const simulator = new Phase1Simulator();
    const unscoreable = config();
    delete unscoreable.correctOptionId;
    const result = simulator.simulateNode('verification', { context: 'x' }, unscoreable, {} as ExecutionContext);
    expect((result.outputValues.error as { cause?: string }).cause).toBe('missing-correct-option');
    expect(result.outputValues.success).toBeUndefined();
    expect(result.outputValues.failure).toBeUndefined();
  });
});
