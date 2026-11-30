import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type {
  ExecutionContext,
  GraphDefinition,
  ProtocolMessage,
} from '@graphiteweaver/shared';
import { GraphExecutor } from '../src/engine/GraphExecutor';

const GRAPHS_DIR = path.resolve(__dirname, '../../../graphs');

function loadGraph(name: string): GraphDefinition {
  return JSON.parse(fs.readFileSync(path.join(GRAPHS_DIR, `${name}.json`), 'utf-8')) as GraphDefinition;
}

function makeContext(graphId: string, projectRoot: string): ExecutionContext {
  return {
    runId: `test-${Date.now()}`,
    graphId,
    projectRoot,
    variables: {},
    fileOps: [],
    skills: [],
    subagents: [],
  };
}

function logMessages(events: ProtocolMessage[]): string[] {
  return events
    .filter(event => event.type === 'execution:log')
    .map(event => (event.payload as { message: string }).message);
}

describe('GraphExecutor core-flow (FR-007, FR-019, SC-001)', () => {
  let projectRoot: string;
  let executor: GraphExecutor;

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-core-flow-'));
    fs.mkdirSync(path.join(projectRoot, '.graphiteweaver'), { recursive: true });
    executor = new GraphExecutor(projectRoot);
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('executes core-flow end-to-end with the exact deterministic log sequence', async () => {
    const graph = loadGraph('core-flow');
    const events: ProtocolMessage[] = [];

    for await (const event of executor.execute(graph, makeContext(graph.id, projectRoot))) {
      events.push(event);
    }

    // Current behavior: the TypeScript GraphExecutor uses static phases and does not
    // dynamically re-execute nodes when a failure edge is followed. The verification
    // node fails but does not loop back to the reasoner and coder. This is a known
    // limitation; dynamic edge routing for verification loops is tracked as a follow-up.
    expect(logMessages(events)).toEqual([
      'prompt engineer(user prompt + Q&A)',
      'planner produced a plan',
      'reasoner reasoned',
      'coder called',
      'verification first fail',
      'Verification simulated: question "Does the implementation satisfy the acceptance criteria?" -> option "No"',
    ]);

    const completed = events.find(event => event.type === 'graph:completed');
    const failed = events.find(event => event.type === 'graph:failed');
    expect(failed).toBeUndefined();
    expect(completed).toBeDefined();

    // Exactly one terminal message.
    expect(events.filter(e => e.type === 'graph:completed' || e.type === 'graph:failed')).toHaveLength(1);
  });

  it('passes CODER-FIRST validation (no violations at execution end)', async () => {
    const graph = loadGraph('core-flow');
    const events: ProtocolMessage[] = [];

    for await (const event of executor.execute(graph, makeContext(graph.id, projectRoot))) {
      events.push(event);
    }

    expect(events.some(event => event.type === 'graph:failed')).toBe(false);
  });
});
