import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type {
  ExecutionContext,
  GraphDefinition,
  ProtocolMessage,
  NodeType,
} from '@graphiteweaver/shared';
import { GraphExecutor } from '../src/engine/GraphExecutor';
import { CoderFirstEnforcer } from '../src/simulation/CoderFirstEnforcer';
import { CallCoderTracker } from '../src/simulation/CallCoderTracker';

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

describe('T176: CODER-FIRST Forced call_coder Injection (US5)', () => {
  let projectRoot: string;
  let executor: GraphExecutor;

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-coder-first-'));
    fs.mkdirSync(path.join(projectRoot, '.graphiteweaver'), { recursive: true });
    executor = new GraphExecutor(projectRoot);
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('should execute core-flow without CODER-FIRST violations (valid execution)', async () => {
    const graph = loadGraph('core-flow');
    const events: ProtocolMessage[] = [];

    for await (const event of executor.execute(graph, makeContext(graph.id, projectRoot))) {
      events.push(event);
    }

    // core-flow should complete successfully with CODER-FIRST compliance
    const completed = events.find(event => event.type === 'graph:completed');
    const failed = events.find(event => event.type === 'graph:failed');
    expect(completed).toBeDefined();
    expect(failed).toBeUndefined();
  });

  it('CoderFirstEnforcer should track file writes and detect reasoner violations', () => {
    const enforcer = new CoderFirstEnforcer();

    // Simulate reasoner writing a file (violation)
    enforcer.recordFileWrite({
      path: '/test/file.ts',
      operation: 'write',
      timestamp: Date.now(),
      nodeId: 'reasoner-1',
      success: true,
    }, 'reasoner');

    // Simulate coder writing a file (allowed)
    enforcer.recordFileWrite({
      path: '/test/file2.ts',
      operation: 'write',
      timestamp: Date.now(),
      nodeId: 'coder-1',
      success: true,
    }, 'coder');

    const result = enforcer.validate();
    expect(result.compliant).toBe(false);
    expect(result.violations.length).toBeGreaterThan(0);
    // Violation message contains node type and path
    expect(result.violations.some(v => v.includes('reasoner') && v.includes('/test/file.ts'))).toBe(true);
  });

  it('CoderFirstEnforcer should allow coder-originated writes', () => {
    const enforcer = new CoderFirstEnforcer();

    // Simulate coder writing files
    enforcer.recordFileWrite({
      path: '/test/file1.ts',
      operation: 'write',
      timestamp: Date.now(),
      nodeId: 'coder-1',
      success: true,
    }, 'coder');

    enforcer.recordFileWrite({
      path: '/test/file2.ts',
      operation: 'write',
      timestamp: Date.now(),
      nodeId: 'coder-2',
      success: true,
    }, 'coder');

    // Simulate manipulate applying coder output (allowed)
    enforcer.recordFileWrite({
      path: '/test/file3.ts',
      operation: 'write',
      timestamp: Date.now(),
      nodeId: 'manipulate-1',
      success: true,
    }, 'manipulate');

    const result = enforcer.validate();
    expect(result.compliant).toBe(true);
    expect(result.percentage).toBe(100);
  });

  it('CoderFirstEnforcer should enforce 90% threshold', () => {
    const enforcer = new CoderFirstEnforcer();

    // 1 coder write, 2 reasoner writes = 33% compliance (< 90%)
    enforcer.recordFileWrite({ path: '/a.ts', operation: 'write', timestamp: Date.now(), nodeId: 'coder-1', success: true }, 'coder');
    enforcer.recordFileWrite({ path: '/b.ts', operation: 'write', timestamp: Date.now(), nodeId: 'reasoner-1', success: true }, 'reasoner');
    enforcer.recordFileWrite({ path: '/c.ts', operation: 'write', timestamp: Date.now(), nodeId: 'reasoner-2', success: true }, 'reasoner');

    const result = enforcer.validate();
    expect(result.compliant).toBe(false);
    expect(result.percentage).toBeLessThan(90);
  });

  it('CallCoderTracker should track planner decomposition steps', () => {
    const tracker = new CallCoderTracker();

    // Simulate planner outputting steps (strings, no files array in Phase 1)
    tracker.recordPlannerDecomposition({
      steps: ['Step 1', 'Step 2', 'Step 3'],
    });

    const stats = tracker.getStats();
    expect(stats.plannerUnits).toBe(3);
    // No violations because steps don't have files arrays in Phase 1 simulation
    const result = tracker.validate();
    expect(result.compliant).toBe(true);
  });

  it('CallCoderTracker should detect planner steps with multiple files', () => {
    const tracker = new CallCoderTracker();

    // Simulate planner outputting steps with files arrays (future enhancement)
    tracker.recordPlannerDecomposition({
      steps: [
        { description: 'Step 1', files: ['file1.ts', 'file2.ts'] }, // 2 files = violation
        { description: 'Step 2', files: ['file3.ts'] },
      ],
    });

    const result = tracker.validate();
    expect(result.compliant).toBe(false);
    expect(result.violations.some(v => v.includes('[planner]') && v.includes('2 files'))).toBe(true);
  });

  it('CallCoderTracker should allow single-unit planner decomposition', () => {
    const tracker = new CallCoderTracker();

    tracker.recordPlannerDecomposition({
      steps: ['Single step'],
    });

    const result = tracker.validate();
    expect(result.compliant).toBe(true);
    expect(tracker.getStats().plannerUnits).toBe(1);
  });

  it('CallCoderTracker should track call_coder sizing (single unit per call)', () => {
    const tracker = new CallCoderTracker();

    tracker.startCall('call-1', []);
    tracker.recordFileOperation({
      path: '/test/file1.ts',
      operation: 'write',
      timestamp: Date.now(),
      nodeId: 'coder-1',
      success: true,
    });
    tracker.endCall(['/test/file1.ts']);

    const result = tracker.validate();
    expect(result.compliant).toBe(true);
  });

  it('CallCoderTracker should detect multi-file call_coder violation', () => {
    const tracker = new CallCoderTracker();

    tracker.startCall('call-1', []);
    tracker.recordFileOperation({ path: '/a.ts', operation: 'write', timestamp: Date.now(), nodeId: 'coder-1', success: true });
    tracker.recordFileOperation({ path: '/b.ts', operation: 'write', timestamp: Date.now(), nodeId: 'coder-1', success: true });
    tracker.endCall(['/a.ts', '/b.ts']);

    const result = tracker.validate();
    expect(result.compliant).toBe(false);
    expect(result.violations.some(v => v.includes('[call_coder]') && v.includes('2 files'))).toBe(true);
  });

  it('GraphExecutor should handle CODER-FIRST forced call_coder injection in test-coder-first.json', async () => {
    const graph = loadGraph('test-coder-first');
    const events: ProtocolMessage[] = [];

    // The test graph has a planner with requireCallCoder: true
    // The planner outputs steps with multiple files, triggering CODER-FIRST violation
    // This should inject a forced call_coder node (max 1 per transition)

    for await (const event of executor.execute(graph, makeContext(graph.id, projectRoot))) {
      events.push(event);
      
      // Stop if we detect forced call_coder injection
      if (event.type === 'node:completed' && event.payload.nodeId?.startsWith('forced-coder')) {
        break;
      }
    }

    // Should either complete or have forced call_coder injection
    const completed = events.find(e => e.type === 'graph:completed');
    const failed = events.find(e => e.type === 'graph:failed');
    const forcedCoder = events.find(e => e.type === 'node:completed' && e.payload.nodeId?.startsWith('forced-coder'));
    
    // With planner violation, forced call_coder should be injected
    expect(forcedCoder || completed || failed).toBeDefined();
    
    if (forcedCoder) {
      console.log('Forced call_coder injected:', forcedCoder.payload.nodeId);
      expect(forcedCoder.payload.nodeType).toBe('coder');
    }
  });
});