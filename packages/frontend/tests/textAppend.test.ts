import { describe, it, expect } from 'vitest';
import { NODE_PORTS, NODE_REGISTRY } from '@graphiteweaver/shared';
import { Phase1Simulator } from '@graphiteweaver/graph-executor/simulation';

const simulator = new Phase1Simulator();

describe('text composition nodes (FR-054..FR-056, T102/T103)', () => {
  it('text-input emits its editable value on one string output', () => {
    const result = simulator.simulateNode('text-input', {}, { text: 'hello' } as never);
    expect(result.outputValues.text).toBe('hello');
    expect(NODE_PORTS['text-input'].inputs).toHaveLength(0);
    expect(NODE_PORTS['text-input'].outputs.map(port => port.id)).toEqual(['text']);
    expect(NODE_PORTS['text-input'].outputs[0].type).toBe('string');
    expect(NODE_REGISTRY['text-input'].canFail).toBe(false);
  });

  it('text-append joins first + separator + second in order', () => {
    const result = simulator.simulateNode(
      'text-append',
      { first: 'Hello', second: 'world' },
      { separator: ', ' } as never
    );
    expect(result.outputValues.text).toBe('Hello, world');
  });

  it('defaults the separator to empty', () => {
    const result = simulator.simulateNode(
      'text-append',
      { first: 'a', second: 'b' },
      {} as never
    );
    expect(result.outputValues.text).toBe('ab');
  });

  it('preserves first-then-second order even when the inputs look sortable', () => {
    const result = simulator.simulateNode(
      'text-append',
      { first: 'z', second: 'a' },
      { separator: '|' } as never
    );
    expect(result.outputValues.text).toBe('z|a');
  });

  it('handles empty inputs', () => {
    const empty = simulator.simulateNode('text-append', {}, {} as never);
    expect(empty.outputValues.text).toBe('');
    const onlySecond = simulator.simulateNode(
      'text-append',
      { second: 'tail' },
      { separator: '-' } as never
    );
    expect(onlySecond.outputValues.text).toBe('-tail');
  });

  it('declares two string inputs and no failure variants', () => {
    const ports = NODE_PORTS['text-append'];
    expect(ports.inputs.map(port => port.id)).toEqual(['first', 'second']);
    expect(ports.inputs.every(port => port.type === 'string')).toBe(true);
    expect(ports.outputs.map(port => port.id)).toEqual(['text']);
    expect(NODE_REGISTRY['text-append'].canFail).toBe(false);
  });

  it('applies the Context Manager append position', () => {
    const start = simulator.simulateNode(
      'context-manager',
      { query: 'PREFIX' },
      { operation: 'build_repo_map', appendPosition: 'start' } as never
    );
    expect(String(start.outputValues.context).startsWith('PREFIX')).toBe(true);

    const end = simulator.simulateNode(
      'context-manager',
      { query: 'SUFFIX' },
      { operation: 'build_repo_map', appendPosition: 'end' } as never
    );
    expect(String(end.outputValues.context).endsWith('SUFFIX')).toBe(true);
  });
});
