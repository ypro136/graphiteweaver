import { describe, it, expect, beforeEach } from '@jest/globals';
import { SubgraphErrorHandler } from '../src/engine/SubgraphErrorHandler';
import type { GraphEdge, ID } from '@graphiteweaver/shared';

describe('SubgraphErrorHandler', () => {
  const parentNodeId = 'parent-node-1' as ID;
  const subgraphId = 'subgraph-test';
  
  let parentGraphEdges: GraphEdge[];
  let errorHandler: SubgraphErrorHandler;

  beforeEach(() => {
    parentGraphEdges = [
      {
        id: 'edge-1',
        source: parentNodeId,
        target: 'success-node' as ID,
        condition: 'success',
      },
      {
        id: 'edge-2',
        source: parentNodeId,
        target: 'failure-node' as ID,
        condition: 'failure',
      },
      {
        id: 'edge-3',
        source: parentNodeId,
        target: 'retry-node' as ID,
        condition: 'retry',
      },
      {
        id: 'edge-4',
        source: parentNodeId,
        target: 'always-node' as ID,
        condition: 'always',
      },
    ];

    errorHandler = new SubgraphErrorHandler({
      parentGraphEdges,
      parentNodeId,
      subgraphId,
    });
  });

  describe('handleSubgraphError', () => {
    it('should return failure edge target when failure edge exists', () => {
      const result = errorHandler.handleSubgraphError(new Error('Subgraph failed'));
      
      expect(result.shouldFailParent).toBe(true);
      expect(result.failureEdgeTarget).toBe('failure-node');
      expect(result.error).toBeInstanceOf(Error);
      expect(result.error?.message).toBe('Subgraph failed');
    });

    it('should fall back to always edge when no failure edge', () => {
      // Remove failure edge
      const edgesWithoutFailure = parentGraphEdges.filter(e => e.condition !== 'failure');
      errorHandler.updateParentEdges(edgesWithoutFailure);
      
      const result = errorHandler.handleSubgraphError(new Error('Subgraph failed'));
      
      expect(result.shouldFailParent).toBe(true);
      expect(result.failureEdgeTarget).toBe('always-node');
    });

    it('should fail parent with no failure or always edge', () => {
      // Remove failure and always edges
      const edgesWithoutFailureOrAlways = parentGraphEdges.filter(e => e.condition !== 'failure' && e.condition !== 'always');
      errorHandler.updateParentEdges(edgesWithoutFailureOrAlways);
      
      const result = errorHandler.handleSubgraphError(new Error('Subgraph failed'));
      
      expect(result.shouldFailParent).toBe(true);
      expect(result.failureEdgeTarget).toBeUndefined();
    });
  });

  describe('handleTimeout', () => {
    it('should return failure edge for timeout', () => {
      const result = errorHandler.handleTimeout();
      
      expect(result.shouldFailParent).toBe(true);
      expect(result.failureEdgeTarget).toBe('failure-node');
      expect(result.timeoutAction).toBe('fail');
      expect(result.error?.message).toContain('timed out');
    });

    it('should return retry edge when no failure edge but retry exists', () => {
      const edgesWithoutFailure = parentGraphEdges.filter(e => e.condition !== 'failure');
      errorHandler.updateParentEdges(edgesWithoutFailure);
      
      const result = errorHandler.handleTimeout();
      
      expect(result.shouldFailParent).toBe(true);
      expect(result.failureEdgeTarget).toBe('retry-node');
      expect(result.timeoutAction).toBe('retry');
    });

    it('should default to fail when no failure or retry edge', () => {
      const edgesWithoutFailureOrRetry = parentGraphEdges.filter(e => e.condition !== 'failure' && e.condition !== 'retry');
      errorHandler.updateParentEdges(edgesWithoutFailureOrRetry);
      
      const result = errorHandler.handleTimeout();
      
      expect(result.shouldFailParent).toBe(true);
      expect(result.timeoutAction).toBe('fail');
    });
  });

  describe('handleSuccess', () => {
    it('should return success edge target', () => {
      const result = errorHandler.handleSuccess();
      
      expect(result.shouldContinue).toBe(true);
      expect(result.successEdgeTarget).toBe('success-node');
    });

    it('should fall back to always edge when no success edge', () => {
      const edgesWithoutSuccess = parentGraphEdges.filter(e => e.condition !== 'success');
      errorHandler.updateParentEdges(edgesWithoutSuccess);
      
      const result = errorHandler.handleSuccess();
      
      expect(result.shouldContinue).toBe(true);
      expect(result.successEdgeTarget).toBe('always-node');
    });

    it('should continue with no explicit edge', () => {
      const edgesWithoutSuccessOrAlways = parentGraphEdges.filter(e => e.condition !== 'success' && e.condition !== 'always');
      errorHandler.updateParentEdges(edgesWithoutSuccessOrAlways);
      
      const result = errorHandler.handleSuccess();
      
      expect(result.shouldContinue).toBe(true);
      expect(result.successEdgeTarget).toBeUndefined();
    });
  });

  describe('edge priority', () => {
    it('should prioritize failure edge over always edge for errors', () => {
      const result = errorHandler.handleSubgraphError(new Error('test'));
      expect(result.failureEdgeTarget).toBe('failure-node');
    });

    it('should prioritize failure edge over retry edge for timeouts', () => {
      const result = errorHandler.handleTimeout();
      expect(result.failureEdgeTarget).toBe('failure-node');
      expect(result.failureEdgeTarget).not.toBe('retry-node');
    });

    it('should prioritize success edge over always edge for success', () => {
      const result = errorHandler.handleSuccess();
      expect(result.successEdgeTarget).toBe('success-node');
      expect(result.successEdgeTarget).not.toBe('always-node');
    });
  });

  describe('updateParentEdges', () => {
    it('should update edges and use new edges for subsequent calls', () => {
      const newEdges: GraphEdge[] = [
        {
          id: 'new-edge-1',
          source: parentNodeId,
          target: 'new-failure' as ID,
          condition: 'failure',
        },
      ];
      
      errorHandler.updateParentEdges(newEdges);
      
      const result = errorHandler.handleSubgraphError(new Error('test'));
      expect(result.failureEdgeTarget).toBe('new-failure');
    });
  });
});