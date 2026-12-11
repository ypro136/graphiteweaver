import { useMemo } from 'react';
import { useExecutionStore } from '../../stores/executionStore';
import { useGraphStore } from '../../stores/graphStore';

/**
 * Execution status colors per Constitution Observability:
 * - pulsing=running (blue pulse)
 * - green=completed (emerald)
 * - red=failed (red)
 * - yellow=waiting (amber)
 * - gray=pending/idle (slate)
 */

export type ExecutionNodeStatus =
  | 'running'
  | 'completed'
  | 'failed'
  | 'waiting_approval'
  | 'retrying'
  | 'queued'
  | 'idle'
  | 'skipped';

export const EXECUTION_STATUS_COLORS: Record<ExecutionNodeStatus, { border: string; bg: string; pulse: string }> = {
  running: {
    border: 'border-blue-500 dark:border-blue-400',
    bg: 'bg-blue-500/10 dark:bg-blue-500/20',
    pulse: 'animate-pulse-blue',
  },
  completed: {
    border: 'border-emerald-500 dark:border-emerald-400',
    bg: 'bg-emerald-500/10 dark:bg-emerald-500/20',
    pulse: '',
  },
  failed: {
    border: 'border-red-500 dark:border-red-400',
    bg: 'bg-red-500/10 dark:bg-red-500/20',
    pulse: '',
  },
  waiting_approval: {
    border: 'border-amber-500 dark:border-amber-400',
    bg: 'bg-amber-500/10 dark:bg-amber-500/20',
    pulse: 'animate-pulse-amber',
  },
  retrying: {
    border: 'border-orange-500 dark:border-orange-400',
    bg: 'bg-orange-500/10 dark:bg-orange-500/20',
    pulse: 'animate-pulse-orange',
  },
  queued: {
    border: 'border-slate-500 dark:border-slate-400',
    bg: 'bg-slate-500/10 dark:bg-slate-500/20',
    pulse: '',
  },
  skipped: {
    border: 'border-slate-400 dark:border-slate-500',
    bg: 'bg-slate-400/10 dark:bg-slate-500/10',
    pulse: '',
  },
  idle: {
    border: 'border-slate-300 dark:border-slate-600',
    bg: 'bg-transparent',
    pulse: '',
  },
};

/** Hook to get execution highlight styles for a node. */
export function useNodeExecutionHighlight(nodeId: string) {
  const { currentNodeId, status: runStatus } = useExecutionStore();
  const node = useGraphStore(state => state.nodes.find(n => n.id === nodeId));

  // Node status from graph store (if available)
  const nodeStatus = node?.data?.status as
    | 'idle'
    | 'queued'
    | 'running'
    | 'completed'
    | 'failed'
    | 'waiting_approval'
    | 'retrying'
    | 'skipped'
    | undefined;

  const executionStatus = useMemo((): ExecutionNodeStatus => {
    // If this is the currently executing node and the run is active, it's running
    if (nodeId === currentNodeId && runStatus === 'running') {
      return 'running';
    }
    // Fall back to node's own status
    if (nodeStatus) return nodeStatus;
    return 'idle';
  }, [nodeId, currentNodeId, runStatus, nodeStatus]);

  const styles = EXECUTION_STATUS_COLORS[executionStatus] ?? EXECUTION_STATUS_COLORS.idle;

  const className = useMemo(() => {
    const base = 'transition-all duration-200';
    const statusClasses = `${styles.border} ${styles.bg} ${styles.pulse}`;
    return `${base} ${statusClasses}`;
  }, [styles.border, styles.bg, styles.pulse]);

  return {
    status: executionStatus,
    className,
    borderColor: styles.border,
    bgColor: styles.bg,
    isPulsing: Boolean(styles.pulse),
    isRunning: executionStatus === 'running',
    isCompleted: executionStatus === 'completed',
    isFailed: executionStatus === 'failed',
    isWaiting: executionStatus === 'waiting_approval',
  };
}

/** CSS-in-JS styles for the pulse animations (to be added to global CSS). */
export const EXECUTION_HIGHLIGHT_CSS = `
@keyframes pulse-blue {
  0%, 100% { box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.7); }
  50% { box-shadow: 0 0 0 8px rgba(59, 130, 246, 0); }
}

@keyframes pulse-amber {
  0%, 100% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.7); }
  50% { box-shadow: 0 0 0 8px rgba(245, 158, 11, 0); }
}

@keyframes pulse-orange {
  0%, 100% { box-shadow: 0 0 0 0 rgba(249, 115, 22, 0.7); }
  50% { box-shadow: 0 0 0 8px rgba(249, 115, 22, 0); }
}

.animate-pulse-blue {
  animation: pulse-blue 2s ease-in-out infinite;
}

.animate-pulse-amber {
  animation: pulse-amber 2s ease-in-out infinite;
}

.animate-pulse-orange {
  animation: pulse-orange 2s ease-in-out infinite;
}
`;