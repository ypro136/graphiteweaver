import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { SubgraphCheckpointManager } from '../src/engine/SubgraphCheckpointManager';
import type { CheckpointInfo } from '@graphiteweaver/shared';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';

describe('SubgraphCheckpointManager', () => {
  let testProjectRoot: string;
  let parentRunId: string;
  let subgraphId: string;
  let checkpointManager: SubgraphCheckpointManager;

  beforeEach(() => {
    // Create a temporary test directory
    testProjectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-test-'));
    parentRunId = 'parent-run-123';
    subgraphId = 'subgraph-test';

    checkpointManager = new SubgraphCheckpointManager({
      projectRoot: testProjectRoot,
      parentRunId,
      subgraphId,
    });
  });

  afterEach(() => {
    checkpointManager.close();
    // Clean up test directory
    fs.rmSync(testProjectRoot, { recursive: true, force: true });
  });

  describe('checkpoint isolation', () => {
    it('should save checkpoints in isolated namespace', () => {
      const checkpointId = checkpointManager.save(parentRunId, 'node-1', { state: 'test-data' });
      
      expect(checkpointId).toContain(parentRunId);
      expect(checkpointId).toContain(subgraphId);
      expect(checkpointId).toContain('node-1');
    });

    it('should load checkpoints from isolated namespace', () => {
      const originalState = { variable: 'value', step: 1 };
      const checkpointId = checkpointManager.save(parentRunId, 'node-1', originalState);
      
      const loadedState = checkpointManager.load(checkpointId);
      
      expect(loadedState).toEqual(originalState);
    });

    it('should list checkpoints for subgraph', () => {
      checkpointManager.save(parentRunId, 'node-1', { step: 1 });
      checkpointManager.save(parentRunId, 'node-2', { step: 2 });
      checkpointManager.save(parentRunId, 'node-3', { step: 3 });
      
      const checkpoints = checkpointManager.list(parentRunId);
      
      expect(checkpoints).toHaveLength(3);
      expect(checkpoints.every(c => c.runId === parentRunId)).toBe(true);
      expect(checkpoints.every(c => c.graphId === subgraphId)).toBe(true);
    });

    it('should not interfere with parent graph checkpoints', () => {
      // This test would require a parent CheckpointManager to verify isolation
      // For now, verify the namespace is correctly set
      const ns = checkpointManager.getCheckpointNamespace();
      expect(ns).toBe(`subgraph-${parentRunId}-${subgraphId}`);
    });

    it('should delete checkpoints', () => {
      const checkpointId = checkpointManager.save(parentRunId, 'node-1', { data: 'test' });
      
      checkpointManager.delete(checkpointId);
      
      const checkpoints = checkpointManager.list(parentRunId);
      expect(checkpoints).toHaveLength(0);
    });

    it('should prune old checkpoints', async () => {
      checkpointManager.save(parentRunId, 'node-1', { step: 1 });
      checkpointManager.save(parentRunId, 'node-2', { step: 2 });
      
      // Wait a bit to ensure timestamps differ
      await new Promise(resolve => setTimeout(resolve, 10));
      
      // Prune checkpoints older than 0 days (should delete all)
      const deleted = checkpointManager.prune(0);
      
      expect(deleted).toBe(2);
      expect(checkpointManager.list(parentRunId)).toHaveLength(0);
    });

    it('should isolate checkpoints by namespace', () => {
      // Create another checkpoint manager with different subgraph
      const otherSubgraphId = 'subgraph-other';
      const otherManager = new SubgraphCheckpointManager({
        projectRoot: testProjectRoot,
        parentRunId,
        subgraphId: otherSubgraphId,
      });
      
      // Save in both namespaces
      checkpointManager.save(parentRunId, 'node-1', { graph: 'subgraph-1' });
      otherManager.save(parentRunId, 'node-1', { graph: 'subgraph-2' });
      
      // List should only show checkpoints from own namespace
      const checkpoints1 = checkpointManager.list(parentRunId);
      const checkpoints2 = otherManager.list(parentRunId);
      
      expect(checkpoints1).toHaveLength(1);
      expect(checkpoints2).toHaveLength(1);
      expect(checkpoints1[0].graphId).toBe(subgraphId);
      expect(checkpoints2[0].graphId).toBe(otherSubgraphId);
      
      otherManager.close();
    });
  });

  describe('checkpoint data integrity', () => {
    it('should preserve complex state objects', () => {
      const complexState = {
        variables: { x: 1, y: 'test', arr: [1, 2, 3] },
        nested: { a: { b: { c: 'deep' } } },
        nullValue: null,
        undefinedValue: undefined,
      };
      
      const checkpointId = checkpointManager.save(parentRunId, 'node-1', complexState);
      const loaded = checkpointManager.load(checkpointId);
      
      expect(loaded).toEqual(complexState);
    });

    it('should handle large state objects', () => {
      const largeState = {
        data: 'x'.repeat(10000),
        array: Array.from({ length: 1000 }, (_, i) => i),
      };
      
      const checkpointId = checkpointManager.save(parentRunId, 'node-1', largeState);
      const loaded = checkpointManager.load(checkpointId);
      
      expect(loaded).toEqual(largeState);
    });
  });
});