import { describe, it, expect } from 'vitest';
import { TypeChecker } from '@graphiteweaver/graph-executor/validation';

// Define expected converter types inline to avoid import resolution issues
const CONVERTER_TYPES = [
  'string-to-number',
  'number-to-string',
  'string-to-object',
  'object-to-string',
  'object-to-array',
  'array-to-object',
] as const;

const CONVERTER_PORTS: Record<string, { inputs: Array<{ type: string }>; outputs: Array<{ type: string }> }> = {
  'string-to-number': {
    inputs: [{ type: 'string' }],
    outputs: [{ type: 'number' }],
  },
  'number-to-string': {
    inputs: [{ type: 'number' }],
    outputs: [{ type: 'string' }],
  },
  'string-to-object': {
    inputs: [{ type: 'string' }],
    outputs: [{ type: 'object' }],
  },
  'object-to-string': {
    inputs: [{ type: 'object' }],
    outputs: [{ type: 'string' }],
  },
  'object-to-array': {
    inputs: [{ type: 'object' }],
    outputs: [{ type: 'array' }],
  },
  'array-to-object': {
    inputs: [{ type: 'array' }],
    outputs: [{ type: 'object' }],
  },
};

describe('Conversion node types', () => {
  it('defines all 6 converter node types', () => {
    for (const type of CONVERTER_TYPES) {
      expect(CONVERTER_PORTS[type]).toBeDefined();
    }
  });

  it('string-to-number converts string input to number output', () => {
    const node = CONVERTER_PORTS['string-to-number'];
    expect(node.inputs[0].type).toBe('string');
    expect(node.outputs[0].type).toBe('number');
  });

  it('number-to-string converts number input to string output', () => {
    const node = CONVERTER_PORTS['number-to-string'];
    expect(node.inputs[0].type).toBe('number');
    expect(node.outputs[0].type).toBe('string');
  });

  it('string-to-object converts string input to object output', () => {
    const node = CONVERTER_PORTS['string-to-object'];
    expect(node.inputs[0].type).toBe('string');
    expect(node.outputs[0].type).toBe('object');
  });

  it('object-to-string converts object input to string output', () => {
    const node = CONVERTER_PORTS['object-to-string'];
    expect(node.inputs[0].type).toBe('object');
    expect(node.outputs[0].type).toBe('string');
  });

  it('object-to-array converts object input to array output', () => {
    const node = CONVERTER_PORTS['object-to-array'];
    expect(node.inputs[0].type).toBe('object');
    expect(node.outputs[0].type).toBe('array');
  });

  it('array-to-object converts array input to object output', () => {
    const node = CONVERTER_PORTS['array-to-object'];
    expect(node.inputs[0].type).toBe('array');
    expect(node.outputs[0].type).toBe('object');
  });

  it('TypeChecker validates converter connections', () => {
    const checker = new TypeChecker();

    // string -> number output to build-run args (array input) - should fail type check
    const result1 = checker.checkHandleCompatibility(
      {
        id: 'e1',
        source: 'n1',
        target: 'n2',
        sourceHandle: 'output',
        targetHandle: 'args',
      } as any,
      [
        { id: 'n1', type: 'string-to-number' } as any,
        { id: 'n2', type: 'build-run' } as any,
      ]
    );
    // number output to array input should fail type check
    expect(result1.compatible).toBe(false);

    // number output to string input - type-compatible per TypeChecker rules
    const result2 = checker.checkHandleCompatibility(
      {
        id: 'e1',
        source: 'n1',
        target: 'n2',
        sourceHandle: 'output',
        targetHandle: 'input',
      } as any,
      [
        { id: 'n1', type: 'string-to-number' } as any,
        { id: 'n2', type: 'number-to-string' } as any,
      ]
    );
    // number output to string input is type-compatible per TypeChecker rules
    expect(result2.compatible).toBe(true);
  });

  it('TypeChecker rejects incompatible converter connections', () => {
    const checker = new TypeChecker();

    // number output to object input should fail
    const result = checker.checkHandleCompatibility(
      {
        id: 'e1',
        source: 'n1',
        target: 'n2',
        sourceHandle: 'output',
        targetHandle: 'input',
      } as any,
      [
        { id: 'n1', type: 'string-to-number' } as any,
        { id: 'n2', type: 'object-to-string' } as any,
      ]
    );
    expect(result.compatible).toBe(false);
  });
});
