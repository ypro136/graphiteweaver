import { describe, it, expect } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { GraphDefinition, ValidationResult } from '@graphiteweaver/shared';
import { GraphValidator } from '../src/validation/GraphValidator';
import { TypeChecker } from '../src/validation/TypeChecker';

const GRAPHS_DIR = path.resolve(__dirname, '../../../graphs');

function loadGraph(name: string): GraphDefinition {
  return JSON.parse(fs.readFileSync(path.join(GRAPHS_DIR, `${name}.json`), 'utf-8')) as GraphDefinition;
}

describe('T175: Handle Compatibility Validation (US3)', () => {
  const validator = new GraphValidator();
  const typeChecker = new TypeChecker();

  it('should detect handle type mismatch in test-handle-mismatch.json', () => {
    const graph = loadGraph('test-handle-mismatch');
    const result = validator.validateGraph(graph);

    // Should fail validation due to handle mismatch
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.code === 'HANDLE_TYPE_MISMATCH')).toBe(true);
    expect(result.errors.some(e => e.message.includes('Type mismatch'))).toBe(true);
  });

  it('should validate core-flow.json without handle errors', () => {
    const graph = loadGraph('core-flow');
    const result = validator.validateGraph(graph);

    // Should pass validation (no handle mismatches)
    expect(result.valid).toBe(true);
    expect(result.errors.some(e => e.code === 'HANDLE_TYPE_MISMATCH')).toBe(false);
  });

  it('should validate extended-flow.json without handle errors', () => {
    const graph = loadGraph('extended-flow');
    const result = validator.validateGraph(graph);

    // Should pass validation (no handle mismatches)
    expect(result.valid).toBe(true);
    expect(result.errors.some(e => e.code === 'HANDLE_TYPE_MISMATCH')).toBe(false);
  });

  it('TypeChecker should correctly identify compatible types', () => {
    // Exact match
    expect(typeChecker.areTypesCompatible('string', 'string')).toBe(true);
    expect(typeChecker.areTypesCompatible('number', 'number')).toBe(true);
    expect(typeChecker.areTypesCompatible('object', 'object')).toBe(true);
    expect(typeChecker.areTypesCompatible('array', 'array')).toBe(true);

    // 'any' is compatible with anything
    expect(typeChecker.areTypesCompatible('any', 'string')).toBe(true);
    expect(typeChecker.areTypesCompatible('string', 'any')).toBe(true);

    // String/number compatibility
    expect(typeChecker.areTypesCompatible('string', 'number')).toBe(true);
    expect(typeChecker.areTypesCompatible('number', 'string')).toBe(true);

    // Error to string compatibility
    expect(typeChecker.areTypesCompatible('error', 'string')).toBe(true);
    expect(typeChecker.areTypesCompatible('error', 'error')).toBe(true);

    // Incompatible types
    expect(typeChecker.areTypesCompatible('string', 'object')).toBe(false);
    expect(typeChecker.areTypesCompatible('number', 'object')).toBe(false);
    expect(typeChecker.areTypesCompatible('array', 'string')).toBe(false);
  });

  it('TypeChecker should validate converter edges', () => {
    // string-to-number: input string -> output number
    const sourcePorts = typeChecker.getPorts('string-to-number');
    const targetPorts = typeChecker.getPorts('number-to-string');
    expect(sourcePorts.outputs[0].type).toBe('number');
    expect(targetPorts.inputs[0].type).toBe('number');
  });

  it('should validate fan-out item edge with exact match', () => {
    // Fan-out item edge requires exact type match or 'any'
    expect(typeChecker.areTypesExactMatch('string', 'string')).toBe(true);
    expect(typeChecker.areTypesExactMatch('any', 'string')).toBe(true);
    expect(typeChecker.areTypesExactMatch('string', 'any')).toBe(true);
    expect(typeChecker.areTypesExactMatch('string', 'number')).toBe(false);
    expect(typeChecker.areTypesExactMatch('number', 'string')).toBe(false);
  });
});

describe('T175: GraphValidator integration', () => {
  const validator = new GraphValidator();

  it('should run validation with GraphValidator.validateGraph() and return ValidationResult', () => {
    const graph = loadGraph('test-handle-mismatch');
    const result: ValidationResult = validator.validateGraph(graph);

    expect(result).toHaveProperty('valid');
    expect(result).toHaveProperty('errors');
    expect(result).toHaveProperty('warnings');
    expect(typeof result.valid).toBe('boolean');
    expect(Array.isArray(result.errors)).toBe(true);
    expect(Array.isArray(result.warnings)).toBe(true);
  });

  it('should include specific edge ID in handle mismatch error', () => {
    const graph = loadGraph('test-handle-mismatch');
    const result = validator.validateGraph(graph);

    const handleError = result.errors.find(e => e.code === 'HANDLE_TYPE_MISMATCH');
    expect(handleError).toBeDefined();
    expect(handleError!.message).toContain('e1'); // edge ID
    expect(handleError!.message).toContain('source handle');
    expect(handleError!.message).toContain('target handle');
  });
});