import { describe, it, expect } from 'vitest';
import type { ErrorPayload, ExecutionContext, GraphNode } from '@graphiteweaver/shared';
import { NodeExecutor } from '@graphiteweaver/graph-executor/engine';
import { Phase1Simulator } from '@graphiteweaver/graph-executor/simulation';
import {
  createErrorPayload,
  expandConditionOutputs,
} from '@graphiteweaver/graph-executor/simulation';

const payload: ErrorPayload = {
  nodeId: 'n1',
  message: 'boom',
  timestamp: 123,
};

describe('failure routing and condition outputs (FR-046..FR-050, T096/T097)', () => {
  it('emits _success and _always on success and never _failure', () => {
    const output = expandConditionOutputs('reasoner', { reasoning: 'ok' }, { status: 'completed' });
    expect(output.reasoning_success).toBe('ok');
    expect(output.reasoning_always).toBe('ok');
    expect(output.reasoning_failure).toBeUndefined();
  });

  it('emits the ErrorPayload on _failure and _always on failure, never _success', () => {
    const output = expandConditionOutputs(
      'reasoner',
      { reasoning: 'should not leak' },
      { status: 'failed', error: payload }
    );
    expect(output.reasoning_failure).toEqual(payload);
    expect(output.reasoning_always).toEqual(payload);
    expect(output.reasoning_success).toBeUndefined();
  });

  it('does not derive condition variants for explicit-trio nodes', () => {
    const output = expandConditionOutputs(
      'verification',
      { success: { ok: true }, confidence: 100 },
      { status: 'failed', error: payload }
    );
    expect(output).toEqual({ success: { ok: true }, confidence: 100 });
  });

  it('routes malformed JSON in String → Object to the failure output without throwing', async () => {
    const simulator = new Phase1Simulator();
    const result = simulator.simulateNode('string-to-object', { input: '{not json' }, {} as never);
    expect(result.status).toBe('failed');
    expect(result.errorMessage).toContain('String → Object');

    const node: GraphNode = {
      id: 'converter-1',
      type: 'string-to-object',
      position: { x: 0, y: 0 },
      config: { description: 'converter' },
    };
    const executor = new NodeExecutor();
    const context: ExecutionContext = {
      runId: 'run-1',
      graphId: 'graph-1',
      projectRoot: '/tmp',
      variables: {},
      fileOps: [],
      skills: [],
      subagents: [],
    };
    const executed = await executor.execute(node, { input: '{not json' }, context);
    expect(executed.status).toBe('failed');
    expect(executed.error?.nodeId).toBe('converter-1');
    expect(executed.outputValues.output_failure).toEqual(executed.error);
    expect(executed.outputValues.output_always).toEqual(executed.error);
    expect(executed.outputValues.output_success).toBeUndefined();
  });

  it('still parses valid JSON on the success output', () => {
    const simulator = new Phase1Simulator();
    const result = simulator.simulateNode('string-to-object', { input: '{"a":1}' }, {} as never);
    expect(result.status).toBeUndefined();
    expect(result.outputValues.output).toEqual({ a: 1 });
  });

  it('builds an ErrorPayload with node id, message, and timestamp', () => {
    const error = createErrorPayload('n1', 'boom', { input: 'x' });
    expect(error.nodeId).toBe('n1');
    expect(error.message).toBe('boom');
    expect(typeof error.timestamp).toBe('number');
    expect(error.details).toEqual({ input: 'x' });
  });
});
