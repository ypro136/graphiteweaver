import { Clock } from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';
import { useExecutionStore } from '../../stores/executionStore';

/**
 * Persistent "Applies to next run" notice shown while a run is active and a
 * condition/label edit has been staged. Clears when the run ends or is
 * cancelled; the staged edit remains for the next run.
 */
export function NoticeLabel({ edgeId }: { edgeId: string }) {
  const { pendingEdit } = useUIStore(state => ({ pendingEdit: state.pendingEdit }));
  const { status } = useExecutionStore(state => ({ status: state.status }));

  const runActive = status === 'running' || status === 'paused';
  const isPending = Boolean(
    pendingEdit && pendingEdit.edgeId === edgeId && pendingEdit.noticeVisible && runActive
  );

  if (!isPending) return null;

  return (
    <span
      className="inline-flex items-center gap-1 mt-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 text-amber-800 dark:text-amber-200 text-xs font-medium"
      role="status"
      aria-live="polite"
    >
      <Clock className="h-3 w-3" />
      Applies to next run
    </span>
  );
}
