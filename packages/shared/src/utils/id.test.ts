import {
  createId,
  createGraphId,
  createNodeId,
  createEdgeId,
  createRunId,
  createCheckpointId,
  isValidId,
  getIdPrefix,
} from './id';

describe('ID utilities', () => {
  test('createId generates unique IDs with prefix', () => {
    const id1 = createId('test');
    const id2 = createId('test');
    expect(id1).not.toBe(id2);
    expect(id1.startsWith('test-')).toBe(true);
  });

  test('createGraphId generates graph-prefixed IDs', () => {
    const id = createGraphId();
    expect(id.startsWith('graph-')).toBe(true);
  });

  test('createNodeId generates node-prefixed IDs', () => {
    const id = createNodeId();
    expect(id.startsWith('node-')).toBe(true);
  });

  test('createEdgeId generates edge-prefixed IDs', () => {
    const id = createEdgeId();
    expect(id.startsWith('edge-')).toBe(true);
  });

  test('createRunId generates run-prefixed IDs', () => {
    const id = createRunId();
    expect(id.startsWith('run-')).toBe(true);
  });

  test('createCheckpointId generates checkpoint-prefixed IDs', () => {
    const id = createCheckpointId();
    expect(id.startsWith('chk-')).toBe(true);
  });

  test('isValidId validates correct format', () => {
    expect(isValidId('graph-abc123-def456')).toBe(true);
    expect(isValidId('node-xyz789-uvw012')).toBe(true);
    expect(isValidId('invalid')).toBe(false);
    expect(isValidId('graph-abc')).toBe(false);
  });

  test('getIdPrefix extracts prefix', () => {
    expect(getIdPrefix('graph-abc123-def456')).toBe('graph');
    expect(getIdPrefix('node-xyz789-uvw012')).toBe('node');
  });
});
