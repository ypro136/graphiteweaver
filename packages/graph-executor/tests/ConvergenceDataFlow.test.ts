import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type {
  ExecutionContext,
  GraphDefinition,
  GraphEdge,
  GraphNode,
  NodeConfig,
  ProtocolMessage,
} from '@graphiteweaver/shared';
import { NODE_REGISTRY, deriveDynamicPorts } from '@graphiteweaver/shared';
import { GraphExecutor } from '../src/engine/GraphExecutor';
import { NodeExecutor } from '../src/engine/NodeExecutor';
import { CheckpointManager } from '../src/engine/CheckpointManager';
import { GraphValidator } from '../src/validation/GraphValidator';

function makeContext(graphId: string, projectRoot: string, runId: string): ExecutionContext {
  return {
    runId,
    graphId,
    projectRoot,
    variables: {},
    fileOps: [],
    skills: [],
    subagents: [],
  };
}

function graph(nodes: GraphNode[], edges: GraphEdge[], entryPoints: string[]): GraphDefinition {
  return {
    id: 'conv-graph',
    name: 'Convergence',
    version: 4,
    nodes,
    edges,
    metadata: { entryPoints },
    createdAt: 0,
    updatedAt: 0,
  };
}

function node(
  id: string,
  type: GraphNode['type'],
  config: Record<string, unknown> = {},
  extra: Partial<GraphNode> = {}
): GraphNode {
  return { id, type, position: { x: 0, y: 0 }, config, ...extra };
}

function edge(
  id: string,
  source: string,
  target: string,
  condition: GraphEdge['condition'],
  sourceHandle?: string,
  targetHandle?: string
): GraphEdge {
  return { id, source, target, condition, sourceHandle, targetHandle };
}

function completed(events: ProtocolMessage[], nodeId: string): any {
  return events.find(
    event => event.type === 'node:completed' && (event.payload as any).nodeId === nodeId
  )?.payload;
}

describe('convergence: data flow, gating, context, checkpoints', () => {
  let projectRoot: string;

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-convergence-'));
    fs.mkdirSync(path.join(projectRoot, '.graphiteweaver'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('maps a source output to the connected target input (FR-047/FR-068)', async () => {
    const g = graph(
      [
        node('a', 'text-input', { text: 'hello' }),
        node('b', 'text-append', { separator: '' }),
      ],
      [edge('e1', 'a', 'b', 'success', 'text', 'first')],
      ['a']
    );
    const executor = new GraphExecutor(projectRoot);
    const events: ProtocolMessage[] = [];
    for await (const event of executor.execute(
      g,
      makeContext(g.id, projectRoot, 'run-flow')
    )) {
      events.push(event);
    }
    // b received 'hello' on `first`; without edge mapping it would be empty.
    expect(completed(events, 'b')?.outputValues.text).toBe('hello');
  });

  it('delivers an ErrorPayload to a downstream failure branch', async () => {
    const g = graph(
      [
        node('s', 'string-to-object', {}, { inputValues: { input: '{bad json' } }),
        node('f', 'object-to-string', {}),
      ],
      [edge('e1', 's', 'f', 'failure', 'output_failure', 'input')],
      ['s']
    );
    const executor = new GraphExecutor(projectRoot);
    const events: ProtocolMessage[] = [];
    for await (const event of executor.execute(
      g,
      makeContext(g.id, projectRoot, 'run-failure')
    )) {
      events.push(event);
    }
    const failed = events.find(
      event => event.type === 'node:failed' && (event.payload as any).nodeId === 's'
    ) as any;
    expect(failed?.payload.partialOutput.output_failure.message).toContain('String → Object');
    const failureBranch = completed(events, 'f');
    expect(failureBranch?.outputValues.output).toContain('String → Object');
  });

  it('skips a failure branch when the source succeeds', async () => {
    const g = graph(
      [
        node('s', 'text-input', { text: 'ok' }),
        node('f', 'text-append', { separator: '' }),
      ],
      [edge('e1', 's', 'f', 'failure', 'text', 'first')],
      ['s']
    );
    const executor = new GraphExecutor(projectRoot);
    const events: ProtocolMessage[] = [];
    for await (const event of executor.execute(
      g,
      makeContext(g.id, projectRoot, 'run-skip')
    )) {
      events.push(event);
    }
    expect(completed(events, 'f')).toBeUndefined();
    const skipped = events.find(
      event =>
        event.type === 'execution:log' &&
        (event.payload as any).metadata?.skipped === true &&
        (event.payload as any).nodeId === 'f'
    );
    expect(skipped).toBeDefined();
  });

  it('routes Verification branches by emitted success/failure payloads', async () => {
    const config = NODE_REGISTRY.verification.defaultConfig as unknown as NodeConfig;
    const g = graph(
      [
        node('v', 'verification', config as Record<string, unknown>),
        node('ok', 'text-append', { separator: '' }),
        node('bad', 'text-append', { separator: '' }),
      ],
      [
        edge('vs', 'v', 'ok', 'success', 'success', 'first'),
        edge('vf', 'v', 'bad', 'failure', 'failure', 'first'),
      ],
      ['v']
    );
    const executor = new GraphExecutor(projectRoot);
    const events: ProtocolMessage[] = [];
    for await (const event of executor.execute(
      g,
      makeContext(g.id, projectRoot, 'run-verification-fail')
    )) {
      events.push(event);
    }
    // First deterministic call selects an incorrect option: failure emits.
    expect(completed(events, 'bad')).toBeDefined();
    expect(completed(events, 'ok')).toBeUndefined();
  });

  it('routes Verification success when the selection matches the correct option', async () => {
    const config = NODE_REGISTRY.verification.defaultConfig as unknown as NodeConfig;
    const g = graph(
      [
        node('v', 'verification', config as Record<string, unknown>),
        node('ok', 'text-append', { separator: '' }),
        node('bad', 'text-append', { separator: '' }),
      ],
      [
        edge('vs', 'v', 'ok', 'success', 'success', 'first'),
        edge('vf', 'v', 'bad', 'failure', 'failure', 'first'),
      ],
      ['v']
    );
    const context = makeContext(g.id, projectRoot, 'run-verification-pass');
    (context as any).__verification_call_count = 1;
    const executor = new GraphExecutor(projectRoot);
    const events: ProtocolMessage[] = [];
    for await (const event of executor.execute(g, context)) {
      events.push(event);
    }
    expect(completed(events, 'ok')).toBeDefined();
    expect(completed(events, 'bad')).toBeUndefined();
  });

  it('routes only the selected Verification option handle', async () => {
    const config = NODE_REGISTRY.verification.defaultConfig as unknown as NodeConfig;
    const verificationConfig = config as unknown as {
      question: { options: Array<{ id: string; label: string }> };
      correctOptionId?: string;
    };
    const selectedOther = verificationConfig.question.options.find(
      option => option.id !== verificationConfig.correctOptionId
    )!;
    const dynamicPorts = deriveDynamicPorts('verification', config as Record<string, unknown>);
    const g = graph(
      [
        node('v', 'verification', config as Record<string, unknown>, { dynamicPorts }),
        node('correct-branch', 'text-append', { separator: '' }),
        node('other-branch', 'text-append', { separator: '' }),
      ],
      [
        edge(
          'e-correct',
          'v',
          'correct-branch',
          'success',
          verificationConfig.correctOptionId,
          'first'
        ),
        edge('e-other', 'v', 'other-branch', 'success', selectedOther.id, 'first'),
      ],
      ['v']
    );
    const executor = new GraphExecutor(projectRoot);
    const events: ProtocolMessage[] = [];
    for await (const event of executor.execute(
      g,
      makeContext(g.id, projectRoot, 'run-option-route')
    )) {
      events.push(event);
    }
    // Odd call selects an incorrect option (the `selectedOther` one).
    expect(completed(events, 'other-branch')).toBeDefined();
    expect(completed(events, 'correct-branch')).toBeUndefined();
  });

  it('routes the fan-out failure branch when any element fails', async () => {
    const fanout = node(
      'fan',
      'array-fanout',
      { itemType: 'string', maxConcurrency: 2, stopOnFirstError: false },
      { inputValues: { items: ['{bad one', '{bad two'] } }
    );
    const worker = node('worker', 'string-to-object', {}, { fanoutGroup: 'group-a' });
    const g = graph(
      [
        fanout,
        worker,
        node('on-success', 'build-run', { command: 'echo ok' }),
        node('on-failure', 'build-run', { command: 'echo fail' }),
      ],
      [
        edge('item-edge', 'fan', 'worker', 'success', 'item', 'input'),
        edge('ok-edge', 'fan', 'on-success', 'success', 'success', 'args'),
        edge('fail-edge', 'fan', 'on-failure', 'failure', 'failure', 'args'),
      ],
      ['fan']
    );
    const executor = new GraphExecutor(projectRoot);
    const events: ProtocolMessage[] = [];
    for await (const event of executor.execute(
      g,
      makeContext(g.id, projectRoot, 'run-fanout-branch')
    )) {
      events.push(event);
    }
    expect(completed(events, 'on-failure')).toBeDefined();
    expect(completed(events, 'worker')).toBeUndefined();
  });

  it('continues unrelated branches after an unhandled failure, then fails', async () => {
    const g = graph(
      [
        node('bad', 'string-to-object', {}, { inputValues: { input: '{bad json' } }),
        node('ok', 'text-input', { text: 'x' }),
        node('after', 'text-append', { separator: '' }),
      ],
      [edge('e1', 'ok', 'after', 'success', 'text', 'first')],
      ['bad', 'ok']
    );
    const executor = new GraphExecutor(projectRoot);
    const events: ProtocolMessage[] = [];
    for await (const event of executor.execute(
      g,
      makeContext(g.id, projectRoot, 'run-unhandled')
    )) {
      events.push(event);
    }
    expect(completed(events, 'after')).toBeDefined();
    expect(events.some(event => event.type === 'graph:failed')).toBe(true);
    expect(events.some(event => event.type === 'graph:completed')).toBe(false);
  });

  it('persists verification run state through NodeExecutor for the whole run', async () => {
    const config = NODE_REGISTRY.verification.defaultConfig as unknown as NodeConfig;
    const verification = node('v', 'verification', config as Record<string, unknown>);
    const executor = new NodeExecutor();
    const context = makeContext('g', projectRoot, 'run-state');
    const first = await executor.execute(verification, {}, context);
    const second = await executor.execute(verification, {}, context);
    expect(first.outputValues.failure).toBeDefined();
    expect(second.outputValues.success).toBeDefined();
  });

  it('writes a checkpoint per fan-out element and resumes without re-running', async () => {
    const fanout = node('fan', 'array-fanout', {
      itemType: 'string',
      maxConcurrency: 2,
      stopOnFirstError: false,
    }, { inputValues: { items: ['a', 'b', 'c'] } });
    const worker = node('worker', 'text-append', { separator: '' }, { fanoutGroup: 'group-a' });
    const g = graph(
      [fanout, worker],
      [edge('item-edge', 'fan', 'worker', 'success', 'item', 'first')],
      ['fan']
    );

    const checkpointManager = new CheckpointManager(projectRoot);
    const executor = new GraphExecutor(projectRoot);
    const context = makeContext(g.id, projectRoot, 'run-fanout');

    const run = async () => {
      const events: ProtocolMessage[] = [];
      for await (const event of executor.executeWithCheckpointManager(
        g,
        context,
        checkpointManager
      )) {
        events.push(event);
      }
      return events;
    };

    const firstRun = await run();
    expect(completed(firstRun, 'worker')).toBeUndefined();
    expect(completed(firstRun, 'fan')?.outputValues.always.total).toBe(3);
    const elementCheckpoints = checkpointManager
      .list(g.id, context.runId)
      .filter(info => info.nodeId.startsWith('fan::element:'));
    expect(elementCheckpoints).toHaveLength(3);

    const secondRun = await run();
    expect(completed(secondRun, 'fan')?.outputValues.always.succeeded).toBe(3);
    const afterResume = checkpointManager
      .list(g.id, context.runId)
      .filter(info => info.nodeId.startsWith('fan::element:'));
    expect(afterResume).toHaveLength(3);
  });

  it('reports invalid fan-out groups at the save/load validation gate', () => {
    const fanout = node('fan', 'array-fanout', {
      itemType: 'string',
      maxConcurrency: 1,
      stopOnFirstError: false,
    });
    const worker = node('worker', 'text-append', {}, { fanoutGroup: 'group-a' });
    const invalid = graph([fanout, worker], [], ['fan']);
    const result = new GraphValidator().validateGraph(invalid);
    expect(result.valid).toBe(false);
    expect(
      result.errors.some(error => error.code === 'FANOUT_GROUP_INVALID')
    ).toBe(true);
  });
});
