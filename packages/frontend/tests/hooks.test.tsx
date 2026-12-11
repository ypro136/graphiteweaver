// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';
import { DaemonProvider, useDaemonContext } from '../src/contexts/DaemonContext';
import type { DaemonClient } from '@harness/frontend/services/daemonClient';
import { ReactNode } from 'react';

const harness = vi.hoisted(() => {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const client = {
    connect: vi.fn(async () => undefined),
    disconnect: vi.fn(async () => undefined),
    isConnectedToDaemon: vi.fn(() => true),
    on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      const set = listeners.get(event) ?? new Set();
      set.add(listener);
      listeners.set(event, set);
    }),
    off: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.get(event)?.delete(listener);
    }),
    pauseGraph: vi.fn(async () => undefined),
    resumeGraph: vi.fn(async () => undefined),
    stopGraph: vi.fn(async () => undefined),
    stepGraph: vi.fn(async () => undefined),
    retryNode: vi.fn(async () => undefined),
    approveNode: vi.fn(async () => undefined),
    denyNode: vi.fn(async () => undefined),
    modifyNode: vi.fn(async () => undefined),
    sendAndWait: vi.fn(async (type: string) => {
      if (type === 'project:list') {
        return { payload: [{ name: 'demo', path: '/tmp/demo', lastOpened: 0, hasGraph: true, hasConfig: true }] };
      }
      if (type === 'skill:discover') {
        return { payload: [{ name: 's1', path: '/tmp/s1', scope: 'project', frontmatter: {}, hasContent: true }] };
      }
      if (type === 'skill:load') {
        return { payload: { name: 's1', content: 'body' } };
      }
      if (type === 'checkpoint:show') {
        return { payload: { graphId: 'checkpoint-graph', checkpointId: 'cp-latest' } };
      }
      return { payload: {} };
    }),
    saveGraph: vi.fn(async () => undefined),
    loadGraph: vi.fn(async () => undefined),
    healthCheck: vi.fn(async () => undefined),
    listCheckpoints: vi.fn(async () => []),
    showCheckpoint: vi.fn(async () => ({})),
    deleteCheckpoint: vi.fn(async () => undefined),
    pruneCheckpoints: vi.fn(async () => ({ deleted: 0 })),
    restoreCheckpoint: vi.fn(async () => undefined),
    deleteProject: vi.fn(async () => undefined),
    createProject: vi.fn(async () => ({ name: 'demo', path: '/tmp/demo', lastOpened: 0, hasGraph: true, hasConfig: true })),
    discoverSkills: vi.fn(async () => []),
    emit: (event: string, payload: unknown) => {
      for (const listener of listeners.get(event) ?? []) listener(payload);
    },
  } as unknown as DaemonClient;
  const executeGraphOnClient = vi.fn(async () => ({ success: true, log: [], runId: 'test-run' }));
  return { client, executeGraphOnClient, listeners };
});

// Mock the daemonClient module to return our harness client
vi.mock('@harness/frontend/services/daemonClient', () => ({
  createDaemonClient: () => harness.client,
  executeGraphOnClient: harness.executeGraphOnClient,
}));

import { useExecution } from '../src/hooks/useExecution';
import { useDaemon } from '../src/hooks/useDaemon';
import { useExecutionStore } from '../src/stores/executionStore';
import { useProjectStore } from '../src/stores/projectStore';

// Wrapper component that provides DaemonContext
const TestWrapper = ({ children }: { children: ReactNode }) => (
  <DaemonProvider>{children}</DaemonProvider>
);

const renderHookWithProvider = <T,>(hook: () => T) => {
  return renderHook(hook, { wrapper: TestWrapper });
};

describe('useExecution hook (T712, FR-005/FR-011)', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    vi.clearAllMocks();
    useExecutionStore.setState({ runId: null, status: 'idle', logEntries: [], approvalPending: null });
  });

  it('connects the daemon eagerly so the editor reports Connected', () => {
    renderHookWithProvider(() => useExecution());
    expect(harness.client.connect).toHaveBeenCalled();
  });

  it('runs a graph and forwards pause/step/stop/approval calls', async () => {
    const { result } = renderHookWithProvider(() => useExecution());

    await act(async () => {
      await result.current.run('core-flow');
    });
    // The daemon's graph:started event supplies the authoritative run id.
    act(() => {
      harness.client.emit('graph:started', {
        runId: 'run-real',
        graphId: 'core-flow',
        entryNodes: ['prompt-engineer'],
      });
    });
    expect(useExecutionStore.getState().runId).toBe('run-real');
    expect(result.current.isDaemonConnected).toBe(true);
    expect(harness.executeGraphOnClient).toHaveBeenCalledWith(
      harness.client,
      'core-flow',
      { task: '' },
      undefined,
      undefined
    );

    await act(async () => {
      await result.current.pause();
    });
    expect(harness.client.sendAndWait).toHaveBeenCalledWith('graph:pause', { runId: 'run-real' }, 30000);

    await act(async () => {
      await result.current.step();
    });
    expect(harness.client.sendAndWait).toHaveBeenCalledWith('graph:step', { runId: 'run-real' }, 30000);

    await act(async () => {
      await result.current.approve('node-1', { x: 1 });
    });
    expect(harness.client.sendAndWait).toHaveBeenCalledWith('node:approve', {
      runId: 'run-real',
      nodeId: 'node-1',
      modifiedConfig: { x: 1 },
      modifiedInputValues: undefined,
    }, 30000);

    await act(async () => {
      await result.current.deny('node-1', 'no');
    });
    expect(harness.client.sendAndWait).toHaveBeenCalledWith('node:deny', { runId: 'run-real', nodeId: 'node-1', reason: 'no' }, 30000);

    await act(async () => {
      await result.current.stop();
    });
    expect(harness.client.sendAndWait).toHaveBeenCalledWith('graph:stop', { runId: 'run-real' }, 30000);
  });

  it('updates the store from streamed daemon events', async () => {
    renderHookWithProvider(() => useExecution());
    act(() => {
      harness.client.emit('node:started', { nodeId: 'n1', nodeType: 'reasoner' });
      harness.client.emit('log', { timestamp: 1, nodeId: 'n1', nodeType: 'reasoner', message: 'x' });
    });
    const state = useExecutionStore.getState();
    expect(state.currentNodeId).toBe('n1');
    expect(state.logEntries).toHaveLength(1);
  });

  it('offers a resume from the latest checkpoint when the heartbeat fails', () => {
    const { result } = renderHookWithProvider(() => useExecution());

    act(() => {
      harness.client.emit('graph:started', {
        runId: 'run-heartbeat',
        graphId: 'core-flow',
        entryNodes: ['prompt-engineer'],
      });
      harness.client.emit('node:completed', {
        nodeId: 'n1',
        checkpointId: 'cp-latest',
      });
    });
    act(() => {
      harness.client.emit('heartbeat:failed', new Error('daemon dead'));
    });

    expect(result.current.resumeCheckpointId).toBe('cp-latest');
    expect(result.current.isDaemonConnected).toBe(false);
    expect(result.current.approvalPending).toBeNull();
  });

  it('resumes from the checkpoint graph and clears a pending approval', async () => {
    const { result } = renderHookWithProvider(() => useExecution());

    act(() => {
      harness.client.emit('graph:started', {
        runId: 'run-resume',
        graphId: 'core-flow',
        entryNodes: ['prompt-engineer'],
      });
      harness.client.emit('node:completed', { nodeId: 'n1', checkpointId: 'cp-latest' });
      harness.client.emit('node:waiting_approval', {
        runId: 'run-resume',
        nodeId: 'hitl',
        operation: 'edit_file',
        details: { type: 'write', description: 'edit' },
        timeoutMs: 300000,
        timeoutAction: 'deny',
      });
      harness.client.emit('heartbeat:failed', new Error('daemon dead'));
    });

    expect(result.current.resumeCheckpointId).toBe('cp-latest');
    expect(result.current.approvalPending).toBeNull();

    await act(async () => {
      await result.current.resumeFromCheckpoint();
    });

    expect(harness.executeGraphOnClient).toHaveBeenCalledWith(
      harness.client,
      'checkpoint-graph',
      { task: '' },
      'cp-latest',
      undefined
    );
  });

  it('persists the edited graph to the project before running', async () => {
    useProjectStore.setState({
      currentProject: {
        name: 'demo',
        path: '/tmp/demo',
        lastOpened: 0,
        hasGraph: true,
        hasConfig: true,
      },
    });
    const { result } = renderHookWithProvider(() => useExecution());

    await act(async () => {
      await result.current.run('core-flow');
    });

    expect(harness.client.saveGraph).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'current-graph' }),
      '/tmp/demo'
    );
    useProjectStore.setState({ currentProject: null });
  });

  it('passes the run prompt as the initial task variable', async () => {
    const { result } = renderHookWithProvider(() => useExecution());

    await act(async () => {
      await result.current.run('core-flow', undefined, { task: 'fix the bug' });
    });

    expect(harness.executeGraphOnClient).toHaveBeenCalledWith(
      harness.client,
      'core-flow',
      { task: 'fix the bug' },
      undefined,
      undefined
    );
  });

  it('clears the pending approval after a decision', async () => {
    const { result } = renderHookWithProvider(() => useExecution());

    act(() => {
      harness.client.emit('graph:started', {
        runId: 'run-approval',
        graphId: 'core-flow',
        entryNodes: ['prompt-engineer'],
      });
      harness.client.emit('node:waiting_approval', {
        runId: 'run-approval',
        nodeId: 'hitl',
        operation: 'edit_file',
        details: { type: 'write', description: 'edit' },
        timeoutMs: 300000,
        timeoutAction: 'deny',
      });
    });
    expect(result.current.approvalPending?.nodeId).toBe('hitl');

    await act(async () => {
      await result.current.approve('hitl');
    });

    expect(result.current.approvalPending).toBeNull();
  });
});

describe('useDaemon hook (T712, FR-012/FR-014)', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists projects and discovers/loads skills through the daemon', async () => {
    const { result } = renderHookWithProvider(() => useDaemon());

    const projects = await result.current.listProjects();
    expect(harness.client.sendAndWait).toHaveBeenCalledWith('project:list', {}, 30000);
    expect(projects[0].name).toBe('demo');

    const skills = await result.current.discoverSkills('/tmp/demo');
    expect(skills[0].name).toBe('s1');

    const loaded = await result.current.loadSkill('s1', '/tmp/demo', true);
    expect(loaded.content).toBe('body');
  });
});
