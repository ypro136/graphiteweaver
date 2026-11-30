import { Zap, GitBranch, Database, Wifi } from 'lucide-react';
import { useGraphStore } from '../../stores/graphStore';

interface StatusBarProps {
  nodeCount?: number;
  edgeCount?: number;
  version?: string;
  isExecuting?: boolean;
  currentNode?: string;
  executionTime?: number;
}

export function StatusBar({
  nodeCount = 0,
  edgeCount = 0,
  version = '0.1.0',
  isExecuting = false,
  currentNode,
  executionTime,
}: StatusBarProps) {
  const { nodes, edges, selectedNodeId, selectedEdgeId } = useGraphStore();
  const selectedCount =
    nodes.filter(n => n.selected).length +
    edges.filter(e => e.selected).length +
    (selectedNodeId != null ? 1 : 0) +
    (selectedEdgeId != null ? 1 : 0);
  return (
    <footer className="h-8 border-t border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 flex items-center justify-between px-4 text-xs text-muted-foreground">
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-1">
          <Database className="h-3 w-3" />
          <span>Nodes: {nodeCount}</span>
        </div>
        <div className="flex items-center gap-1">
          <GitBranch className="h-3 w-3" />
          <span>Edges: {edgeCount}</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="font-medium">{selectedCount} selected</span>
        </div>
        {isExecuting && (
          <div className="flex items-center gap-1 text-primary">
            <Zap className="h-3 w-3 animate-pulse" />
            <span>Executing: {currentNode}</span>
            {executionTime && <span>({executionTime}ms)</span>}
          </div>
        )}
      </div>
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-1">
          <Wifi className="h-3 w-3" />
          <span>v{version}</span>
        </div>
      </div>
    </footer>
  );
}
