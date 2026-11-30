import { describe, it, expect, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type {
  ExecutionContext,
  GraphDefinition,
  GraphNode,
  ProtocolMessage,
  SemifConfig,
} from '@graphiteweaver/shared';
import { Phase1Simulator } from '../src/simulation/Phase1Simulator';
import { GraphExecutor } from '../src/engine/GraphExecutor';

function semifConfig(overrides: Partial<SemifConfig> = {}): SemifConfig {
  return {
    question: {
      id: 'q',
      prompt: 'Which way?',
      options: [
        { id: 'opt-a', label: 'A' },
        { id: 'opt-b', label: 'B' },
      ],
    },
    minConfidence: 0,
    ...overrides,
  };
}

function decisionNode(config: SemifConfig): GraphNode {
  return {
    id: 'decision',
    type: 'semif',
    position: { x: 0, y: 0 },
    config,
    dynamicPorts: {
      outputs: [
        { id: 'opt-a', name: 'A', type: 'any' },
        { id: 'opt-b', name: 'B', type: 'any' },
      ],
    },
  };
}

describe('SemIf Decision deterministic routing (FR-086..FR-088)', () => {
  it('routes exactly one option without correctness success/failure', () => {
    const simulator = new Phase1Simulator();
    const result = simulator.simulateNode(
      'semif',
      { semif_answer: 'opt-b' },
      semifConfig(),
      {}
    );
    expect(result.outputValues['opt-b']).toBeDefined();
    expect(result.outputValues['opt-a']).toBeUndefined();
    expect(result.outputValues.confidence).toBe(100);
    expect(result.outputValues.success).toBeUndefined();
    expect(result.outputValues.failure).toBeUndefined();
  });

  it('reports low confidence while still routing', () => {
    const simulator = new Phase1Simulator();
    const result = simulator.simulateNode(
      'semif',
      { semif_answer: 'opt-a', semif_confidence: 10 },
      semifConfig({ minConfidence: 90 }),
      {}
    );
    expect(result.outputValues['opt-a']).toBeDefined();
    expect((result.outputValues.error as { cause?: string }).cause).toBe('low-confidence');
  });

  it('fails with semif-unavailable and no route', () => {
    const simulator = new Phase1Simulator();
    const result = simulator.simulateNode(
      'semif',
      { semif_status: 'unavailable' },
      semifConfig(),
      {}
    );
    expect(result.status).toBe('failed');
    expect((result.outputValues.error as { cause?: string }).cause).toBe('semif-unavailable');
    expect(result.outputValues['opt-a']).toBeUndefined();
  });

  it('fails with invalid-answer when the answer is not configured', () => {
    const simulator = new Phase1Simulator();
    const result = simulator.simulateNode(
      'semif',
      { semif_answer: 'nope' },
      semifConfig(),
      {}
    );
    expect(result.status).toBe('failed');
    expect((result.outputValues.error as { cause?: string }).cause).toBe('invalid-answer');
  });
});

let projectRoot: string | null = null;
afterEach(() => {
  if (projectRoot) {
    fs.rmSync(projectRoot, { recursive: true, force: true });
    projectRoot = null;
  }
});

describe('SemIf branch activation', () => {
  it('executes only the selected option branch', async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-semif-'));
    fs.mkdirSync(path.join(projectRoot, '.graphiteweaver'), { recursive: true });
    const graph: GraphDefinition = {
      id: 'semif-branches',
      name: 'SemIf branches',
      version: 5,
      nodes: [
        decisionNode(semifConfig()),
        { id: 'accept', type: 'reasoner', position: { x: 100, y: 0 }, config: {} },
        { id: 'revise', type: 'reasoner', position: { x: 100, y: 100 }, config: {} },
      ],
      edges: [
        {
          id: 'e-a',
          source: 'decision',
          target: 'accept',
          sourceHandle: 'opt-a',
          targetHandle: 'task',
          condition: 'success',
        },
        {
          id: 'e-b',
          source: 'decision',
          target: 'revise',
          sourceHandle: 'opt-b',
          targetHandle: 'task',
          condition: 'success',
        },
      ],
      metadata: { entryPoints: ['decision'] },
      createdAt: 0,
      updatedAt: 0,
    };
    const executor = new GraphExecutor(projectRoot);
    const context: ExecutionContext = {
      runId: 'run-semif',
      graphId: 'semif-branches',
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
    const nodeIdOf = (message: ProtocolMessage) =>
      (message.payload as { nodeId?: string }).nodeId;
    const completed = messages
      .filter(message => message.type === 'node:completed')
      .map(nodeIdOf);
    expect(completed).toContain('accept');
    expect(completed).not.toContain('revise');
  });
});
