import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, Trash2, RotateCcw, Archive, Play } from 'lucide-react';
import { Button } from '../components/ui/Button';
import { useDaemon } from '../hooks/useDaemon';
import { useExecution } from '../hooks/useExecution';
import { useGraphStore } from '../stores/graphStore';
import { useToastStore } from '../stores/toastStore';

interface CheckpointInfo {
  id: string;
  graphId?: string;
  runId?: string;
  nodeId?: string;
  createdAt?: number;
  sizeBytes?: number;
}

export function CheckpointsPage() {
  const { isConnected, listCheckpoints, deleteCheckpoint, pruneCheckpoints, restoreCheckpoint } =
    useDaemon();
  const { run, isExecuting } = useExecution();
  const { graphMeta } = useGraphStore();
  const addToast = useToastStore(state => state.addToast);
  const [checkpoints, setCheckpoints] = useState<CheckpointInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await listCheckpoints(graphMeta.id);
      setCheckpoints(Array.isArray(result) ? result : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load checkpoints');
    } finally {
      setLoading(false);
    }
  }, [graphMeta.id, listCheckpoints]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleDelete = async (checkpointId: string) => {
    try {
      await deleteCheckpoint(checkpointId);
      addToast({ message: 'Checkpoint deleted', type: 'success' });
      await load();
    } catch (err) {
      addToast({ message: err instanceof Error ? err.message : 'Failed to delete checkpoint', type: 'error' });
    }
  };

  const handleRestore = async (checkpointId: string) => {
    try {
      await restoreCheckpoint(checkpointId);
      addToast({ message: 'Checkpoint restored', type: 'success' });
    } catch (err) {
      addToast({ message: err instanceof Error ? err.message : 'Failed to restore checkpoint', type: 'error' });
    }
  };

  const handleResume = async (checkpointId: string) => {
    try {
      // Resume graph execution from checkpoint
      await run(graphMeta.id, checkpointId);
      addToast({ message: `Resumed from checkpoint ${checkpointId}`, type: 'success' });
    } catch (err) {
      addToast({ message: err instanceof Error ? err.message : 'Failed to resume from checkpoint', type: 'error' });
    }
  };

  const handlePrune = async () => {
    try {
      await pruneCheckpoints(30);
      addToast({ message: 'Checkpoints older than 30 days pruned', type: 'success' });
      await load();
    } catch (err) {
      addToast({ message: err instanceof Error ? err.message : 'Failed to prune checkpoints', type: 'error' });
    }
  };

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-3xl font-bold">Checkpoints</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Run history for graph <span className="font-mono">{graphMeta.id}</span>
            {!isConnected && ' (daemon disconnected)'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-1 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void handlePrune()}>
            <Archive className="h-4 w-4 mr-1" />
            Prune &gt;30d
          </Button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded border border-red-400/60 dark:border-red-800 bg-red-50 dark:bg-red-900/30 p-3 text-sm text-red-800 dark:text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-64">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      ) : checkpoints.length === 0 ? (
        <div className="rounded border border-dashed p-10 text-center text-muted-foreground">
          No checkpoints recorded for this graph yet.
        </div>
      ) : (
        <div className="divide-y rounded border">
          {checkpoints.map(checkpoint => (
            <div key={checkpoint.id} className="flex items-center justify-between gap-4 p-4">
              <div className="min-w-0">
                <p className="font-mono text-sm truncate">{checkpoint.id}</p>
                <p className="text-xs text-muted-foreground">
                  node {checkpoint.nodeId || '\u2014'} \u00b7 run {checkpoint.runId || '\u2014'}
                  {checkpoint.createdAt
                    ? ` \u00b7 ${new Date(checkpoint.createdAt).toLocaleString()}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  title="Resume from checkpoint"
                  onClick={() => void handleResume(checkpoint.id)}
                  disabled={isExecuting}
                >
                  <Play className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  title="Restore checkpoint state"
                  onClick={() => void handleRestore(checkpoint.id)}
                >
                  <RotateCcw className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  title="Delete checkpoint"
                  onClick={() => void handleDelete(checkpoint.id)}
                >
                  <Trash2 className="h-4 w-4 text-red-500" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
