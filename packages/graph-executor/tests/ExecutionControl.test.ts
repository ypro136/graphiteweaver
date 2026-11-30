import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type {
  GraphDefinition,
  ExecutionContext,
  ProtocolMessage,
  SimulationResult,
  GraphNode,
} from '@graphiteweaver/shared';
import { GraphExecutor } from '../src/engine/GraphExecutor';

interface NodeTiming {
  nodeId: string;
  start: number;
  end: number;
}

function makeGraph(nodes: Array<{ id: string; type: string }>, edges: Array<{ source: string; target: string }>): GraphDefinition {
  return {
    id: 'execution-control-test',
    name: 'Execution Control Test',
    version: 1,
    nodes: nodes.map((node) => ({
      id: node.id,
      type: node.type as GraphNode['type'],
      position: { x: 0, y: 0 },
      config: {},
    })),
    edges: edges.map((edge, index) => ({
      id: `e${index}`,
      source: edge.source,
      target: edge.target,
      condition: 'success' as const,
    })),
    metadata: {
      entryPoints: nodes.filter((n) => !edges.some((e) => e.target === n.id)).map((n) => n.id),
      globalConfig: {},
      versionHistory: [],
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

function makeContext(runId: string, projectRoot: string): ExecutionContext {
  return {
    runId,
    graphId: 'execution-control-test',
    projectRoot,
    variables: {},
    fileOps: [],
    skills: [],
    subagents: [],
  };
}

describe('GraphExecutor execution control (FR-003, FR-005, SC-010)', () => {
  let projectRoot: string;
  let executor: GraphExecutor;
  let timings: NodeTiming[];
  let active: number;
  let maxActive: number;

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-exec-control-'));
    fs.mkdirSync(path.join(projectRoot, '.graphiteweaver'), { recursive: true });
    executor = new GraphExecutor(projectRoot);
    timings = [];
    active = 0;
    maxActive = 0;

    // Replace the node executor with a deterministic, observable fake.
    (executor as unknown as { nodeExecutor: { execute: unknown } }).nodeExecutor.execute = async (
      node: GraphNode
    ): Promise<SimulationResult> => {
      const start = Date.now();
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 40));
      active -= 1;
      const end = Date.now();
      timings.push({ nodeId: node.id, start, end });
      return { outputValues: { logMessage: `completed ${node.id}` }, logMessage: `completed ${node.id}` };
    };
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('executes independent nodes in parallel up to the default maxParallelNodes=4', async () => {
    const graph = makeGraph(
      [
        { id: 'a', type: 'reasoner' },
        { id: 'b', type: 'reasoner' },
        { id: 'c', type: 'reasoner' },
        { id: 'd', type: 'reasoner' },
      ],
      []
    );

    const messages: ProtocolMessage[] = [];
    for await (const message of executor.execute(graph, makeContext('run-parallel', projectRoot))) {
      messages.push(message);
    }

    expect(timings).toHaveLength(4);
    expect(maxActive).toBe(4);

    // All four nodes should have started within a small window rather than
    // being serialized.
    const starts = timings.map((t) => t.start).sort((a, b) => a - b);
    expect(starts[starts.length - 1] - starts[0]).toBeLessThan(40);

    const completed = messages.filter((m) => m.type === 'graph:completed');
    expect(completed).toHaveLength(1);
  });

  it('pause blocks execution until resume is called', async () => {
    const graph = makeGraph(
      [
        { id: 'a', type: 'reasoner' },
        { id: 'b', type: 'reasoner' },
      ],
      [{ source: 'a', target: 'b' }]
    );

    const messages: ProtocolMessage[] = [];
    let paused = false;
    for await (const message of executor.execute(graph, makeContext('run-pause', projectRoot))) {
      messages.push(message);
      if (!paused && message.type === 'node:completed' && (message.payload as { nodeId: string }).nodeId === 'a') {
        paused = true;
        await executor.pause('run-pause');
        setTimeout(() => {
          void executor.resume('run-pause');
        }, 60);
      }
    }

    expect(paused).toBe(true);
    expect(messages.some((m) => m.type === 'graph:paused')).toBe(true);

    const a = timings.find((t) => t.nodeId === 'a');
    const b = timings.find((t) => t.nodeId === 'b');
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect(b!.start - a!.end).toBeGreaterThanOrEqual(50);
    expect(messages.some((m) => m.type === 'graph:completed')).toBe(true);
  });

  it('step executes one node per step request', async () => {
    const graph = makeGraph(
      [
        { id: 'a', type: 'reasoner' },
        { id: 'b', type: 'reasoner' },
      ],
      [{ source: 'a', target: 'b' }]
    );

    await executor.step('run-step');

    const messages: ProtocolMessage[] = [];
    let stepped = false;
    for await (const message of executor.execute(graph, makeContext('run-step', projectRoot))) {
      messages.push(message);
      if (!stepped && message.type === 'node:completed' && (message.payload as { nodeId: string }).nodeId === 'a') {
        stepped = true;
        setTimeout(() => {
          void executor.step('run-step');
        }, 60);
      }
    }

    expect(stepped).toBe(true);
    expect(messages.some((m) => m.type === 'graph:paused')).toBe(true);

    const a = timings.find((t) => t.nodeId === 'a');
    const b = timings.find((t) => t.nodeId === 'b');
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    expect(b!.start - a!.end).toBeGreaterThanOrEqual(50);
    expect(messages.some((m) => m.type === 'graph:completed')).toBe(true);
  });

  it('stop halts execution after the current node and reports GRAPH_STOPPED', async () => {
    const graph = makeGraph(
      [
        { id: 'a', type: 'reasoner' },
        { id: 'b', type: 'reasoner' },
      ],
      [{ source: 'a', target: 'b' }]
    );

    const messages: ProtocolMessage[] = [];
    let stopped = false;
    for await (const message of executor.execute(graph, makeContext('run-stop', projectRoot))) {
      messages.push(message);
      if (!stopped && message.type === 'node:completed' && (message.payload as { nodeId: string }).nodeId === 'a') {
        stopped = true;
        await executor.stop('run-stop');
      }
    }

    expect(stopped).toBe(true);
    expect(timings.map((t) => t.nodeId)).toEqual(['a']);

    const failed = messages.find((m) => m.type === 'graph:failed');
    expect(failed).toBeDefined();
    expect((failed!.payload as { error: { code: string } }).error.code).toBe('GRAPH_STOPPED');
    expect(messages.some((m) => m.type === 'graph:completed')).toBe(false);
  });
});
