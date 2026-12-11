import { useCallback, useRef, useState, useEffect } from 'react';
import { useExecutionStore } from '../stores/executionStore';
import { useToastStore } from '../stores/toastStore';
import { useGraphStore } from '../stores/graphStore';
import { useProjectStore } from '../stores/projectStore';
import { useDaemonContext } from '../contexts/DaemonContext';
import type {
  ExecutionLogEntry,
  GraphStartedPayload,
  NodeWaitingApprovalPayload,
} from '@graphiteweaver/shared';
import type { ProtocolMessage } from '@graphiteweaver/shared';

export function useExecution() {
  const {
    runId,
    status,
    logEntries,
    currentNodeId,
    checkpoints,
    approvalPending,
    startExecution,
    setRunId,
    pauseExecution,
    resumeExecution,
    stopExecution,
    addLogEntry,
    setCurrentNode,
    addCheckpoint,
    completeExecution,
    clearLogs,
    setApprovalPending,
  } = useExecutionStore();

  const { saveGraph } = useGraphStore();
  const { setNodeStatus, setEdgeActive, resetExecutionState } = useGraphStore();
  const projectRoot = useProjectStore(state => state.currentProject?.path);
  const addToast = useToastStore(state => state.addToast);
  
  // Use the shared daemon context
  const {
    client,
    isConnected: isDaemonConnectedContext,
    executeGraphAndWait,
    sendAndWait,
    send,
  } = useDaemonContext();

  const [isExecuting, setIsExecuting] = useState(false);
  const [resumeCheckpointId, setResumeCheckpointId] = useState<string | null>(null);
  const [isDaemonConnected, setIsDaemonConnected] = useState(false);
  const runIdRef = useRef(runId);

  // Keep runIdRef in sync
  useEffect(() => {
    runIdRef.current = runId;
  }, [runId]);

  // Sync connection state from context
  useEffect(() => {
    setIsDaemonConnected(isDaemonConnectedContext);
  }, [isDaemonConnectedContext]);

  const run = useCallback(
    async (
      graphId?: string,
      resumeFromCheckpoint?: string,
      initialVariables?: Record<string, unknown>
    ) => {
      if (isExecuting) return;

      setIsExecuting(true);
      setResumeCheckpointId(null);
      const graph = saveGraph();
      const targetGraphId = graphId || graph.id || 'single-loop';

      try {
        startExecution('');
        clearLogs();

        const currentClient = client;
        if (!currentClient) {
          throw new Error('Daemon client is not initialized');
        }
        if (!currentClient.isConnectedToDaemon()) {
          await currentClient.connect();
        }
        setIsDaemonConnected(true);

        // Persist the current in-memory graph so Run executes what the user
        // just edited, not the last saved project graph (US2/AC1, SC-003).
        if (!resumeFromCheckpoint) {
          try {
            if (projectRoot) {
              // @ts-ignore - TypeScript incorrectly infers saveGraph signature
              await currentClient.saveGraph(graph, projectRoot);
            } else {
              addToast({ message: 'No project root set — graph will not be persisted', type: 'warning' });
            }
          } catch (error) {
            addToast({
              message: error instanceof Error ? error.message : 'Failed to save graph before run',
              type: 'error'
            });
            completeExecution(false);
            return;
          }
        }

        // Execute on the same client used for pause/resume/retry/approval so
        // control messages reach the daemon that is running the graph.
        const result = await executeGraphAndWait(
          targetGraphId,
          initialVariables ?? { task: '' },
          resumeFromCheckpoint
        );

        // The streamed graph:started event is authoritative; fall back to the
        // value captured while streaming in case the event listener raced.
        if (result.runId) {
          setRunId(result.runId);
        }
        completeExecution(result.success);

        return result;
      } catch (error) {
        completeExecution(false);
        throw error;
      } finally {
        setIsExecuting(false);
      }
    },
    [
      isExecuting,
      startExecution,
      setRunId,
      completeExecution,
      clearLogs,
      saveGraph,
      projectRoot,
      addToast,
      client,
      executeGraphAndWait,
    ]
  );

  const pause = useCallback(async () => {
    if (client && runIdRef.current) {
      await sendAndWait('graph:pause', { runId: runIdRef.current });
      pauseExecution();
    }
  }, [client, sendAndWait, pauseExecution]);

  const resume = useCallback(async () => {
    if (client && runIdRef.current) {
      await sendAndWait('graph:resume', { runId: runIdRef.current });
      resumeExecution();
    }
  }, [client, sendAndWait, resumeExecution]);

  const stop = useCallback(async () => {
    if (client && runIdRef.current) {
      await sendAndWait('graph:stop', { runId: runIdRef.current });
      stopExecution();
    }
  }, [client, sendAndWait, stopExecution]);

  const step = useCallback(async () => {
    if (client && runIdRef.current) {
      await sendAndWait('graph:step', { runId: runIdRef.current });
    }
  }, [client, sendAndWait]);

  const retry = useCallback(
    async (nodeId: string) => {
      if (client && runIdRef.current) {
        await sendAndWait('node:retry', { runId: runIdRef.current, nodeId });
      }
    },
    [client, sendAndWait]
  );

  const approve = useCallback(
    async (
      nodeId: string,
      modifiedConfig?: Record<string, unknown>,
      modifiedInputValues?: Record<string, unknown>
    ) => {
      if (client && runIdRef.current) {
        await sendAndWait('node:approve', {
          runId: runIdRef.current,
          nodeId,
          modifiedConfig,
          modifiedInputValues,
        });
        setApprovalPending(null);
      }
    },
    [client, sendAndWait, setApprovalPending]
  );

  const deny = useCallback(
    async (nodeId: string, reason: string) => {
      if (client && runIdRef.current) {
        await sendAndWait('node:deny', { runId: runIdRef.current, nodeId, reason });
        setApprovalPending(null);
      }
    },
    [client, sendAndWait, setApprovalPending]
  );

  const modify = useCallback(
    async (
      nodeId: string,
      modifiedConfig: Record<string, unknown>,
      modifiedInputValues?: Record<string, unknown>
    ) => {
      if (client && runIdRef.current) {
        await sendAndWait('node:modify', {
          runId: runIdRef.current,
          nodeId,
          modifiedConfig,
          modifiedInputValues,
        });
        setApprovalPending(null);
      }
    },
    [client, sendAndWait, setApprovalPending]
  );

  // Listen for daemon events to update store
  useEffect(() => {
    const currentClient = client;
    if (!currentClient) return;

    setIsDaemonConnected(currentClient.isConnectedToDaemon());

    const handleGraphStarted = (payload: GraphStartedPayload) => {
      setIsDaemonConnected(true);
      if (payload?.runId) {
        setRunId(payload.runId);
      }
    };

    const handleGraphPaused = () => {
      pauseExecution();
    };

    const handleGraphFailed = () => {
      setApprovalPending(null);
      completeExecution(false);
    };

    const handleHeartbeatFailed = () => {
      setIsDaemonConnected(false);
      setApprovalPending(null);
      // Plan R-003: a dead daemon offers a resume from the newest checkpoint.
      const state = useExecutionStore.getState();
      if (state.runId && state.checkpoints.length > 0) {
        setResumeCheckpointId(state.checkpoints[state.checkpoints.length - 1]);
      }
    };

    const handleLog = (entry: ExecutionLogEntry) => {
      addLogEntry(entry);
    };

    const handleNodeStarted = (payload: any) => {
      setCurrentNode(payload.nodeId);
      setNodeStatus(payload.nodeId, 'running');
      setEdgeActive(payload.nodeId, true);
    };

    const handleNodeCompleted = (payload: any) => {
      setNodeStatus(payload.nodeId, 'completed');
      setEdgeActive(payload.nodeId, false);
      setApprovalPending(null);
      if (payload.checkpointId) {
        addCheckpoint(payload.checkpointId);
      }
      // FR-060/T139: surface the known fan-out element count on every tagged
      // node in the expanded group (the badge lives on those nodes).
      const graphState = useGraphStore.getState();
      const completedNode = graphState.nodes.find(node => node.id === payload.nodeId);
      if (completedNode?.type === 'array-fanout') {
        const total = payload?.outputValues?.always?.total;
        if (typeof total === 'number') {
          const itemEdge = graphState.edges.find(
            edge => edge.source === payload.nodeId && edge.sourceHandle === 'item'
          );
          const entryNode = itemEdge
            ? graphState.nodes.find(node => node.id === itemEdge.target)
            : undefined;
          const group = (entryNode?.data as { fanoutGroup?: unknown } | undefined)?.fanoutGroup;
          const snapshot = payload?.outputValues?.groupResult?.snapshot as
            { variables?: string[]; scope?: string[]; constants?: string[] } | undefined;
          if (typeof group === 'string') {
            for (const tagged of graphState.nodes) {
              if ((tagged.data as { fanoutGroup?: unknown } | undefined)?.fanoutGroup === group) {
                graphState.updateNode(tagged.id, { // @ts-ignore
                  data: {
                    fanoutElementCount: total,
                    // T156/T184: captured snapshot keys and tagged constants.
                    ...(snapshot
                      ? {
                          fanoutScope: {
                            variables: snapshot.variables ?? [],
                            scope: snapshot.scope ?? [],
                            constants: snapshot.constants ?? [],
                          },
                        }
                      : {}),
                  } as Partial<import('@graphiteweaver/shared').Node>,
                });
              }
            }
          }
        }
      }
    };

    const handleNodeFailed = (payload: any) => {
      setNodeStatus(payload.nodeId, 'failed');
      setEdgeActive(payload.nodeId, false);
      setApprovalPending(null);
    };

    const handleCheckpoint = (payload: any) => {
      addCheckpoint(payload.id);
    };

    const handleWaitingApproval = (payload: NodeWaitingApprovalPayload) => {
      setApprovalPending(payload);
      setNodeStatus(payload.nodeId, 'waiting_approval');
    };

    const handleGraphCompleted = () => {
      setApprovalPending(null);
      completeExecution(true);
      resetExecutionState();
    };

    const handleDaemonConnected = () => {
      setIsDaemonConnected(true);
    };

    const handleDaemonDisconnected = () => {
      setIsDaemonConnected(false);
    };

    currentClient.on('graph:started', handleGraphStarted);
    currentClient.on('graph:paused', handleGraphPaused);
    currentClient.on('graph:failed', handleGraphFailed);
    currentClient.on('heartbeat', handleDaemonConnected);
    currentClient.on('heartbeat:failed', handleHeartbeatFailed);
    currentClient.on('close', handleDaemonDisconnected);
    currentClient.on('log', handleLog);
    currentClient.on('node:started', handleNodeStarted);
    currentClient.on('node:completed', handleNodeCompleted);
    currentClient.on('node:failed', handleNodeFailed);
    currentClient.on('checkpoint', handleCheckpoint);
    currentClient.on('node:waiting_approval', handleWaitingApproval);
    currentClient.on('graph:completed', handleGraphCompleted);

    return () => {
      currentClient.off('graph:started', handleGraphStarted);
      currentClient.off('graph:paused', handleGraphPaused);
      currentClient.off('graph:failed', handleGraphFailed);
      currentClient.off('heartbeat', handleDaemonConnected);
      currentClient.off('heartbeat:failed', handleHeartbeatFailed);
      currentClient.off('close', handleDaemonDisconnected);
      currentClient.off('log', handleLog);
      currentClient.off('node:started', handleNodeStarted);
      currentClient.off('node:completed', handleNodeCompleted);
      currentClient.off('node:failed', handleNodeFailed);
      currentClient.off('checkpoint', handleCheckpoint);
      currentClient.off('node:waiting_approval', handleWaitingApproval);
      currentClient.off('graph:completed', handleGraphCompleted);
    };
  }, [
    client,
    projectRoot,
    addLogEntry,
    setCurrentNode,
    addCheckpoint,
    setApprovalPending,
    setNodeStatus,
    setEdgeActive,
    resetExecutionState,
    setRunId,
    pauseExecution,
    completeExecution,
  ]);

  const resumeFromCheckpoint = useCallback(async () => {
    if (!resumeCheckpointId) return undefined;
    // Resolve the checkpoint's graph so resume targets the graph that was
    // actually interrupted, not whatever is currently open (FR-009, SC-008).
    let graphId: string | undefined;
    const currentClient = client;
    if (currentClient) {
      try {
        if (!currentClient.isConnectedToDaemon()) {
          await currentClient.connect();
        }
        const response = await sendAndWait<{ graphId?: string }>('checkpoint:show', {
          checkpointId: resumeCheckpointId,
        });
        graphId = (response.payload as { graphId?: string })?.graphId;
      } catch {
        // Fall back to the current graph if the checkpoint cannot be inspected.
      }
    }
    return run(graphId, resumeCheckpointId);
  }, [run, resumeCheckpointId, client, sendAndWait]);

  return {
    runId,
    status,
    logEntries,
    currentNodeId,
    checkpoints,
    approvalPending,
    isExecuting,
    isDaemonConnected,
    resumeCheckpointId,
    run,
    pause,
    resume,
    stop,
    step,
    retry,
    approve,
    deny,
    modify,
    resumeFromCheckpoint,
  };
}
