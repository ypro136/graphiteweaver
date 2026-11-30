import { describe, it, expect, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { ExecutionContext, GraphDefinition, GraphNode, ProtocolMessage } from '@graphiteweaver/shared';
import { DependencyResolver } from '../src/engine/DependencyResolver';
import { GraphValidator } from '../src/validation/GraphValidator';
import { GraphExecutor } from '../src/engine/GraphExecutor';

function node(id: string, type: GraphNode['type'] = 'reasoner'): GraphNode {
  return { id, type, position: { x: 0, y: 0 }, config: {} };
}

function loopGraph(): GraphDefinition {
  return {
    id: 'loop-edges',
    name: 'Loop edges',
    version: 5,
    nodes: [node('a'), node('b')],
    edges: [
      { id: 'e1', source: 'a', target: 'b', condition: 'success' },
      { id: 'e2', source: 'b', target: 'a', condition: 'success', loop: true },
    ],
    metadata: { entryPoints: ['a'] },
    createdAt: 0,
    updatedAt: 0,
  };
}

let projectRoot: string | null = null;
afterEach(() => {
  if (projectRoot) {
    fs.rmSync(projectRoot, { recursive: true, force: true });
    projectRoot = null;
  }
});

describe('loop edges (FR-082/FR-084)', () => {
  it('resolves a plan without scheduling loop edges', () => {
    const plan = new DependencyResolver().resolve(
      loopGraph().nodes,
      loopGraph().edges,
      ['a'],
      {}
    );
    expect(plan.phases.map(phase => phase.nodeIds)).toEqual([['a'], ['b']]);
  });

  it('detects no success/always cycle for a loop edge', () => {
    const cycles = new DependencyResolver().detectCycles(loopGraph().nodes, loopGraph().edges);
    expect(cycles).toEqual([]);
  });

  it('validates a graph whose only cycle is a loop edge', () => {
    const result = new GraphValidator().validateGraph(loopGraph());
    expect(result.valid).toBe(true);
    expect(result.errors.join(' ')).not.toContain('Cycle detected');
  });

  it('re-runs the loop target as a new step on each activation', async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-loop-'));
    fs.mkdirSync(path.join(projectRoot, '.graphiteweaver'), { recursive: true });
    const executor = new GraphExecutor(projectRoot);
    const context: ExecutionContext = {
      runId: 'run-loop',
      graphId: 'loop-edges',
      projectRoot,
      variables: {},
      fileOps: [],
      skills: [],
      subagents: [],
    };
    const messages: ProtocolMessage[] = [];
    for await (const message of executor.execute(loopGraph(), context)) {
      messages.push(message);
    }
    const completedA = messages.filter(
      message =>
        message.type === 'node:completed' &&
        (message.payload as { nodeId?: string }).nodeId === 'a'
    );
    const completedB = messages.filter(
      message =>
        message.type === 'node:completed' &&
        (message.payload as { nodeId?: string }).nodeId === 'b'
    );
    // Initial A, then one B-initiated loop traversal re-runs A.
    expect(completedA).toHaveLength(2);
    expect(completedB).toHaveLength(1);
    expect(
      messages.some(
        message =>
          message.type === 'execution:log' &&
          Boolean((message.payload as { metadata?: { loopTraversal?: number } }).metadata?.loopTraversal)
      )
    ).toBe(true);
    expect(messages.some(message => message.type === 'graph:completed')).toBe(true);
  });

  it('stops a repeated loop traversal at the retry cap', async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-loop-cap-'));
    fs.mkdirSync(path.join(projectRoot, '.graphiteweaver'), { recursive: true });
    const graph: GraphDefinition = {
      id: 'self-loop',
      name: 'Self loop',
      version: 5,
      nodes: [node('a')],
      edges: [
        { id: 'e-loop', source: 'a', target: 'a', sourceHandle: 'reasoning', condition: 'success', loop: true },
      ],
      metadata: { entryPoints: ['a'] },
      createdAt: 0,
      updatedAt: 0,
    };
    const executor = new GraphExecutor(projectRoot);
    const context: ExecutionContext = {
      runId: 'run-self-loop',
      graphId: 'self-loop',
      projectRoot,
      variables: {},
      fileOps: [],
      skills: [],
      subagents: [],
    };
    const messages: ProtocolMessage[] = [];
    for await (const message of executor.execute(graph, context)) {
      messages.push(message);
    }
    const completedA = messages.filter(
      message =>
        message.type === 'node:completed' &&
        (message.payload as { nodeId?: string }).nodeId === 'a'
    );
    // Initial run plus two bounded traversals (maxAttempts - 1).
    expect(completedA).toHaveLength(3);
    expect(
      messages.some(
        message =>
          message.type === 'execution:log' &&
          /traversal cap/.test((message.payload as { message?: string }).message ?? '')
      )
    ).toBe(true);
  });
});
