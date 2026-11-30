import { useCallback, useRef, useState, useEffect } from 'react';
import { useExecutionStore } from '../stores/executionStore';
import { useToastStore } from '../stores/toastStore';
import { executeGraphOnClient, createDaemonClient } from '@graphiteweaver/frontend/services/daemonClient';
import type {
  ExecutionLogEntry,
  GraphStartedPayload,
  NodeWaitingApprovalPayload,
} from '@graphiteweaver/shared';
import { useGraphStore } from '../stores/graphStore';
import { useProjectStore } from '../stores/projectStore';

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
  const daemonClientRef = useRef<ReturnType<typeof createDaemonClient> | null>(null);
  const [isExecuting, setIsExecuting] = useState(false);
  const [resumeCheckpointId, setResumeCheckpointId] = useState<string | null>(null);
  const [isDaemonConnected, setIsDaemonConnected] = useState(false);

  // The desktop shell runs the daemon as a child process and speaks NDJSON
  // over stdio (Constitution VII); there is no browser WebSocket transport.
  const transport = 'stdio' as const;

  // (Re)create the client when the active project changes so graph
  // execution, checkpoints and config resolve against the right root.
  useEffect(() => {
    const client = createDaemonClient({
      projectRoot,
      transport,
    });
    daemonClientRef.current = client;

    // Connect eagerly so the editor can show a real Connected state and the
    // daemon is ready before the first Run.
    let disposed = false;
    void client
      .connect()
      .then(() => {
        if (!disposed) setIsDaemonConnected(true);
      })
      .catch(() => {
        if (!disposed) setIsDaemonConnected(false);
      });

    return () => {
      disposed = true;
      void client.disconnect();
      if (daemonClientRef.current === client) {
        daemonClientRef.current = null;
      }
    };
  }, [projectRoot, transport]);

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

        const client = daemonClientRef.current;
        if (!client) {
          throw new Error('Daemon client is not initialized');
        }
        if (!client.isConnectedToDaemon()) {
          await client.connect();
        }
        setIsDaemonConnected(true);

        // Persist the current in-memory graph so Run executes what the user
        // just edited, not the last saved project graph (US2/AC1, SC-003).
        if (!resumeFromCheckpoint) {
          try {
            if (projectRoot) {
              await client.saveGraph(graph, projectRoot);
            } else {
              addToast('No project root set — graph will not be persisted', 'warning');
            }
          } catch (error) {
            addToast(
              error instanceof Error ? error.message : 'Failed to save graph before run',
              'error'
            );
            completeExecution(false);
            return;
          }
        }

        // Execute on the same client used for pause/resume/retry/approval so
        // control messages reach the daemon that is running the graph.
        const result = await executeGraphOnClient(
          client,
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
    ]
  );

  const pause = useCallback(async () => {
    if (daemonClientRef.current && runId) {
      await daemonClientRef.current.pauseGraph(runId);
      pauseExecution();
    }
  }, [runId, pauseExecution]);

  const resume = useCallback(async () => {
    if (daemonClientRef.current && runId) {
      await daemonClientRef.current.resumeGraph(runId);
      resumeExecution();
    }
  }, [runId, resumeExecution]);

  const stop = useCallback(async () => {
    if (daemonClientRef.current && runId) {
      await daemonClientRef.current.stopGraph(runId);
      stopExecution();
    }
  }, [runId, stopExecution]);

  const step = useCallback(async () => {
    if (daemonClientRef.current && runId) {
      await daemonClientRef.current.stepGraph(runId);
    }
  }, [runId]);

  const retry = useCallback(
    async (nodeId: string) => {
      if (daemonClientRef.current && runId) {
        await daemonClientRef.current.retryNode(runId, nodeId);
      }
    },
    [runId]
  );

  const approve = useCallback(
    async (
      nodeId: string,
      modifiedConfig?: Record<string, unknown>,
      modifiedInputValues?: Record<string, unknown>
    ) => {
      if (daemonClientRef.current && runId) {
        await daemonClientRef.current.approveNode(
          runId,
          nodeId,
          modifiedConfig,
          modifiedInputValues
        );
        setApprovalPending(null);
      }
    },
    [runId, setApprovalPending]
  );

  const deny = useCallback(
    async (nodeId: string, reason: string) => {
      if (daemonClientRef.current && runId) {
        await daemonClientRef.current.denyNode(runId, nodeId, reason);
        setApprovalPending(null);
      }
    },
    [runId, setApprovalPending]
  );

  const modify = useCallback(
    async (
      nodeId: string,
      modifiedConfig: Record<string, unknown>,
      modifiedInputValues?: Record<string, unknown>
    ) => {
      if (daemonClientRef.current && runId) {
        await daemonClientRef.current.modifyNode(
          runId,
          nodeId,
          modifiedConfig,
          modifiedInputValues
        );
        setApprovalPending(null);
      }
    },
    [runId, setApprovalPending]
  );

  // Listen for daemon events to update store
  useEffect(() => {
    const client = daemonClientRef.current;
    if (!client) return;

    setIsDaemonConnected(client.isConnectedToDaemon());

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
                graphState.updateNode(tagged.id, {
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
                  },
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

    client.on('graph:started', handleGraphStarted);
    client.on('graph:paused', handleGraphPaused);
    client.on('graph:failed', handleGraphFailed);
    client.on('heartbeat', handleDaemonConnected);
    client.on('heartbeat:failed', handleHeartbeatFailed);
    client.on('close', handleDaemonDisconnected);
    client.on('log', handleLog);
    client.on('node:started', handleNodeStarted);
    client.on('node:completed', handleNodeCompleted);
    client.on('node:failed', handleNodeFailed);
    client.on('checkpoint', handleCheckpoint);
    client.on('node:waiting_approval', handleWaitingApproval);
    client.on('graph:completed', handleGraphCompleted);

    return () => {
      client.off('graph:started', handleGraphStarted);
      client.off('graph:paused', handleGraphPaused);
      client.off('graph:failed', handleGraphFailed);
      client.off('heartbeat', handleDaemonConnected);
      client.off('heartbeat:failed', handleHeartbeatFailed);
      client.off('close', handleDaemonDisconnected);
      client.off('log', handleLog);
      client.off('node:started', handleNodeStarted);
      client.off('node:completed', handleNodeCompleted);
      client.off('node:failed', handleNodeFailed);
      client.off('checkpoint', handleCheckpoint);
      client.off('node:waiting_approval', handleWaitingApproval);
      client.off('graph:completed', handleGraphCompleted);
    };
  }, [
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
    const client = daemonClientRef.current;
    if (client) {
      try {
        if (!client.isConnectedToDaemon()) {
          await client.connect();
        }
        const response = await client.sendAndWait<{ graphId?: string }>('checkpoint:show', {
          checkpointId: resumeCheckpointId,
        });
        graphId = (response.payload as { graphId?: string })?.graphId;
      } catch {
        // Fall back to the current graph if the checkpoint cannot be inspected.
      }
    }
    return run(graphId, resumeCheckpointId);
  }, [run, resumeCheckpointId]);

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
