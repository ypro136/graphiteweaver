import { useEffect, useState } from 'react';
import { Header } from '../components/layout/Header';
import { Sidebar } from '../components/layout/Sidebar';
import { StatusBar } from '../components/layout/StatusBar';
import { GraphEditor } from '../components/editor/GraphEditor';
import { ApprovalDialog } from '../components/dialogs/ApprovalDialog';
import { GraphSettings } from '../components/dialogs/GraphSettings';
import { useExecution } from '../hooks/useExecution';
import { useGraphStore } from '../stores/graphStore';
import { useProjectStore } from '../stores/projectStore';
import { useExecutionStore } from '../stores/executionStore';
import { useToastStore } from '../stores/toastStore';
import { graphService } from '../services/graph';
import type { GraphDefinition } from '@graphiteweaver/shared';

export function EditorPage() {
  const {
    approvalPending,
    run,
    pause,
    stop,
    step,
    isExecuting,
    status,
    isDaemonConnected,
    resumeCheckpointId,
    resumeFromCheckpoint,
    approve,
    deny,
    modify,
  } = useExecution();
  const { saveGraph, graphMeta, setGraphMeta, loadGraph } = useGraphStore();
  const nodeCount = useGraphStore(state => state.nodes.length);
  const edgeCount = useGraphStore(state => state.edges.length);
  const { currentProject } = useProjectStore();
  const addToast = useToastStore(state => state.addToast);
  const setApprovalPending = useExecutionStore(state => state.setApprovalPending);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [runPrompt, setRunPrompt] = useState('');

  // Load the project's default graph whenever the active project changes.
  // Falls back to localStorage when the project file is missing (e.g. first run
  // before any successful save) so the user's graph is not lost on reopen.
  useEffect(() => {
    if (!currentProject?.path) return;

    let cancelled = false;
    const graphId = currentProject.graphId || '';

    const loadGraphWithFallback = async () => {
      if (cancelled) return;
      try {
        const graph = await graphService.loadFromProject(graphId, currentProject.path);
        if (cancelled) return;
        if (graph) {
          loadGraph(graph);
          addToast({ message: `Loaded graph ${graph.name}`, type: 'success' });
          return;
        }
      } catch (error) {
        if (cancelled) return;
        // Project file missing or unreadable — fall back to localStorage.
        addToast({
          message: error instanceof Error ? error.message : 'Project graph not found, using local copy',
          type: 'warning'
        });
      }

      if (cancelled) return;
      let localGraph: GraphDefinition | null = null;
      try {
        localGraph = await graphService.get(graphId);
      } catch {
        localGraph = null;
      }
      if (cancelled) return;
      if (localGraph) {
        loadGraph(localGraph);
        addToast({ message: `Loaded graph ${localGraph.name} (local)`, type: 'info' });
      } else if (!cancelled) {
        addToast({ message: 'No saved graph found. Create nodes and save to begin.', type: 'info' });
      }
    };

    void loadGraphWithFallback();

    return () => {
      cancelled = true;
    };
  }, [currentProject?.path, currentProject?.graphId, loadGraph, addToast]);

  const handleCloseApproval = () => {
    setApprovalPending(null);
  };

  const handleSaveSettings = async (settings: Partial<GraphDefinition>) => {
    // Merge the dialog's metadata into the store, then serialize and validate.
    setGraphMeta({
      name: settings.name ?? graphMeta.name,
      description: settings.description ?? graphMeta.description,
      metadata: settings.metadata ?? graphMeta.metadata,
    });

    const graph = {
      ...saveGraph(),
      ...settings,
      id: graphMeta.id,
      name: settings.name ?? graphMeta.name,
      metadata: settings.metadata ?? graphMeta.metadata,
    };

    // Persist locally first (offline-friendly), then to the project file.
    try {
      await graphService.save(graph);
      addToast({ message: 'Graph saved locally', type: 'info' });
    } catch (error) {
      addToast({ message: error instanceof Error ? error.message : 'Failed to save graph locally', type: 'error' });
      // Do not proceed to project save if the local save failed validation.
      return;
    }

    if (currentProject?.path) {
      try {
        await graphService.saveToProject(graph, currentProject.path);
        addToast({ message: 'Graph saved to project', type: 'success' });
      } catch (error) {
        addToast({
          message: error instanceof Error ? error.message : 'Failed to save graph to project',
          type: 'error'
        });
      }
    }
  };

  return (
    <div className="flex h-screen w-full flex-col bg-background">
      <Header
        projectName={currentProject?.name || 'No Project'}
        graphName={graphMeta.name}
        runPrompt={runPrompt}
        onRunPromptChange={setRunPrompt}
        onRunClick={() => void run(undefined, undefined, { task: runPrompt })}
        onPauseClick={() => void pause()}
        onStopClick={() => void stop()}
        onStepClick={() => void step()}
        onSettingsClick={() => setIsSettingsOpen(true)}
        isRunning={isExecuting || status === 'running'}
        isConnected={isDaemonConnected}
      />
      <div className="flex-1 flex overflow-hidden">
        <Sidebar />
        <main className="flex-1 flex flex-col overflow-hidden">
          {resumeCheckpointId && (
            <div className="flex items-center justify-between gap-3 border-b border-yellow-500/40 bg-yellow-500/10 px-4 py-2 text-sm text-yellow-200">
              <span>
                Daemon disconnected. Resume from checkpoint{' '}
                <code>{resumeCheckpointId.slice(0, 8)}</code>?
              </span>
              <button
                type="button"
                className="rounded bg-yellow-500/20 px-3 py-1 font-medium hover:bg-yellow-500/30"
                onClick={() => void resumeFromCheckpoint()}
              >
                Resume
              </button>
            </div>
          )}
          <GraphEditor />
          <StatusBar nodeCount={nodeCount} edgeCount={edgeCount} />
        </main>
      </div>
      <GraphSettings
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        graph={saveGraph()}
        onSave={handleSaveSettings}
      />
      <ApprovalDialog
        isOpen={!!approvalPending}
        onClose={handleCloseApproval}
        nodeId={approvalPending?.nodeId}
        operation={approvalPending?.operation}
        details={approvalPending?.details}
        timeoutMs={approvalPending?.timeoutMs}
        timeoutAction={approvalPending?.timeoutAction}
        approvalFallback={approvalPending?.approvalFallback}
        onApprove={approve}
        onDeny={deny}
        onModify={modify}
      />
    </div>
  );
}
