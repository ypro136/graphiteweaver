import { create } from 'zustand';
import type { ExecutionLogEntry, NodeWaitingApprovalPayload } from '@graphiteweaver/shared';

interface ExecutionState {
  runId: string | null;
  status: 'idle' | 'running' | 'paused' | 'completed' | 'failed';
  logEntries: ExecutionLogEntry[];
  currentNodeId: string | null;
  checkpoints: string[];
  // HITL approval state
  approvalPending: NodeWaitingApprovalPayload | null;
  setApprovalPending: (payload: NodeWaitingApprovalPayload | null) => void;
  startExecution: (runId: string) => void;
  setRunId: (runId: string) => void;
  pauseExecution: () => void;
  resumeExecution: () => void;
  stopExecution: () => void;
  addLogEntry: (entry: ExecutionLogEntry) => void;
  clearLogs: () => void;
  setCurrentNode: (nodeId: string | null) => void;
  addCheckpoint: (checkpointId: string) => void;
  completeExecution: (success: boolean) => void;
}

export const useExecutionStore = create<ExecutionState>(set => ({
  runId: null,
  status: 'idle',
  logEntries: [],
  currentNodeId: null,
  checkpoints: [],
  approvalPending: null,

  startExecution: runId =>
    set({
      runId,
      status: 'running',
      logEntries: [],
      currentNodeId: null,
      checkpoints: [],
      approvalPending: null,
    }),
  setRunId: runId => set({ runId }),
  pauseExecution: () => set(_state => ({ status: 'paused' })),
  resumeExecution: () => set(_state => ({ status: 'running' })),
  stopExecution: () =>
    set({ status: 'idle', runId: null, currentNodeId: null, approvalPending: null }),

  addLogEntry: entry => set(_state => ({ logEntries: [..._state.logEntries, entry] })),
  clearLogs: () => set({ logEntries: [] }),

  setCurrentNode: nodeId => set({ currentNodeId: nodeId }),

  addCheckpoint: checkpointId =>
    set(_state => ({ checkpoints: [..._state.checkpoints, checkpointId] })),

  completeExecution: success => set({ status: success ? 'completed' : 'failed' }),

  setApprovalPending: payload => set({ approvalPending: payload }),
}));
