import type { OnNodesChange, OnEdgesChange, OnConnect } from '@xyflow/react';
import {
  ReactFlow,
  Background,
  Controls,
  useReactFlow,
  type Node,
  type Edge,
  type Connection,
} from '@xyflow/react';
import { NODE_REGISTRY } from '@graphiteweaver/shared';
import { createNodeData } from '../../utils/create-node-data';
import { useGraphStore } from '../../stores/graphStore';
import { useThemeStore } from '../../stores/themeStore';
import { useUIStore } from '../../stores/uiStore';
import { useClipboardStore } from '../../stores/clipboardStore';
import { useExecutionStore } from '../../stores/executionStore';
import { useToastStore } from '../../stores/toastStore';
import { computeParallelMetadata } from '../../utils/parallel-edges';
import { CanvasContextMenu } from './CanvasContextMenu';
import { LoopOfferDialog } from './LoopOfferDialog';
import { CanvasLegend } from './CanvasLegend';
import { ConnectionTooltip } from './ConnectionTooltip';
import { GraphMiniMap } from './GraphMiniMap';
import { customNodeTypes } from '../../stores/graphStore';
import { customEdgeTypes } from '../../stores/graphStore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

interface GraphCanvasProps {
  onNodesChange?: OnNodesChange;
  onEdgesChange?: OnEdgesChange;
  onConnect?: OnConnect;
}

/**
 * Fit the graph once whenever a different graph is loaded. The persisted
 * viewport may be panned far away, which otherwise makes a loaded graph look
 * empty and puts newly added nodes off-screen.
 */
function FitOnGraphLoad({ graphId, nodeCount }: { graphId: string; nodeCount: number }) {
  const { fitView, getViewport } = useReactFlow();
  const fitted = useRef<string | null>(null);

  useEffect(() => {
    if (!graphId || nodeCount === 0 || fitted.current === graphId) return;
    fitted.current = graphId;
    const frame = requestAnimationFrame(() => {
      void fitView({ padding: 0.2, duration: 0 }).then(() => {
        // Keep the controlled viewport in sync with the fitted view.
        useGraphStore.getState().setViewport(getViewport());
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [fitView, getViewport, graphId, nodeCount]);

  return null;
}

export const NODE_LEGEND = Object.values(NODE_REGISTRY).map(definition => ({
  type: definition.type,
  label: definition.label,
  color: definition.color,
}));

export function GraphCanvas({ onNodesChange, onEdgesChange, onConnect }: GraphCanvasProps) {
  const {
    nodes,
    edges,
    viewport,
    setViewport,
    nodeTypes,
    edgeTypes,
    setSelectedNodeId,
    selectedEdgeId,
    addNode,
    graphMeta,
    undo,
    redo,
    canUndo,
    canRedo,
    confirmLoopConnection,
    cancelLoopConnection,
  } = useGraphStore();
  const { effectiveTheme } = useThemeStore();
  const containerRef = useRef<HTMLDivElement>(null);
  const [legendOpen, setLegendOpen] = useState(false);

  // Canvas grid color read from the --canvas-grid theme token so the grid
  // stays visible in both themes (no hard-coded light-only grid).
  const canvasGridColor = useMemo(() => {
    const token = getComputedStyle(document.documentElement)
      .getPropertyValue('--canvas-grid')
      .trim();
    return token ? `hsl(${token})` : effectiveTheme === 'dark' ? '#374151' : '#e5e7eb';
  }, [effectiveTheme]);

  const { contextMenu, openContextMenu, pendingLoopConnection } = useUIStore(state => ({
    contextMenu: state.contextMenu,
    openContextMenu: state.openContextMenu,
    pendingLoopConnection: state.pendingLoopConnection,
  }));

  const fragment = useClipboardStore(state => state.fragment);
  const runActive = useExecutionStore(
    state => state.status === 'running' || state.status === 'paused'
  );
  const addToast = useToastStore(state => state.addToast);

  // Enrich edges with stable parallel-routing offsets so parallel connections
  // render as separate visible paths (single edge keeps offset 0).
  const parallelMeta = useMemo(() => computeParallelMetadata(edges), [edges]);
  const edgesWithParallel = useMemo(
    () =>
      edges.map(edge => {
        const offset = parallelMeta.get(edge.id)?.offset ?? 0;
        return {
          ...edge,
          selected: edge.id === selectedEdgeId,
          data: { ...edge.data, parallelOffset: offset },
        };
      }),
    [edges, parallelMeta, selectedEdgeId]
  );

  const handlePaneContextMenu = useCallback(
    (event: React.MouseEvent | MouseEvent) => {
      event.preventDefault();
      useGraphStore.getState().clearSelection();
      openContextMenu('canvas', [], { x: event.clientX, y: event.clientY }, null);
    },
    [openContextMenu]
  );

  const handleNodeContextMenu = useCallback(
    (event: React.MouseEvent, node: Node) => {
      event.preventDefault();
      const state = useGraphStore.getState();
      const isSelected = state.selectedNodeId === node.id || node.selected;
      if (!isSelected) {
        state.setSelectedNodeId(node.id);
        state.setSelectedEdgeId(null);
      }
      const nodeIds = state.nodes.filter(n => n.selected).map(n => n.id);
      const edgeIds = state.edges.filter(e => e.selected).map(e => e.id);
      if (state.selectedNodeId && !nodeIds.includes(state.selectedNodeId)) {
        nodeIds.push(state.selectedNodeId);
      }
      const total = nodeIds.length + edgeIds.length;
      let target: 'node' | 'edge' | 'selection' = 'node';
      let ids = nodeIds;
      if (total > 1) {
        target = 'selection';
        ids = [...nodeIds, ...edgeIds];
      } else if (edgeIds.length === 1) {
        target = 'edge';
        ids = edgeIds;
      }
      openContextMenu(
        target,
        ids.filter(Boolean),
        { x: event.clientX, y: event.clientY },
        event.currentTarget as HTMLElement
      );
    },
    [openContextMenu]
  );

  const handleEdgeContextMenu = useCallback(
    (event: React.MouseEvent, edge: Edge) => {
      event.preventDefault();
      const state = useGraphStore.getState();
      const isSelected = state.selectedEdgeId === edge.id || edge.selected;
      if (!isSelected) {
        state.setSelectedEdgeId(edge.id);
        state.setSelectedNodeId(null);
      }
      const edgeIds = state.edges.filter(e => e.selected).map(e => e.id);
      const nodeIds = state.nodes.filter(n => n.selected).map(n => n.id);
      if (state.selectedEdgeId && !edgeIds.includes(state.selectedEdgeId)) {
        edgeIds.push(state.selectedEdgeId);
      }
      const total = edgeIds.length + nodeIds.length;
      let target: 'node' | 'edge' | 'selection' = 'edge';
      let ids = edgeIds;
      if (total > 1) {
        target = 'selection';
        ids = [...edgeIds, ...nodeIds];
      } else if (nodeIds.length === 1) {
        target = 'node';
        ids = nodeIds;
      }
      openContextMenu(
        target,
        ids.filter(Boolean),
        { x: event.clientX, y: event.clientY },
        event.currentTarget as HTMLElement
      );
    },
    [openContextMenu]
  );

  const handleSelectionContextMenu = useCallback(
    (event: React.MouseEvent, nodes: Node[]) => {
      event.preventDefault();
      openContextMenu(
        'selection',
        nodes.map(n => n.id),
        { x: event.clientX, y: event.clientY },
        null
      );
    },
    [openContextMenu]
  );

  const handleReconnect = useCallback(
    (oldEdge: Edge, connection: Connection) => {
      if (runActive) {
        addToast({ message: 'Reconnection is disabled while a run is active', type: 'warning' });
        return;
      }
      useGraphStore.getState().reconnectEdge(oldEdge.id, {
        source: connection.source,
        target: connection.target,
        sourceHandle: connection.sourceHandle,
        targetHandle: connection.targetHandle,
      });
    },
    [runActive, addToast]
  );

  // FR-026/T182: structural edits, including new connections, are disabled
  // while a run is active. Inspection and copy remain available.
  const handleConnect = useCallback(
    (connection: Connection) => {
      if (runActive) {
        addToast({ message: 'Connections cannot be created while a run is active', type: 'warning' });
        return;
      }
      onConnect?.(connection);
    },
    [runActive, addToast, onConnect]
  );

  const handleEdgeClick = useCallback(
    (_event: React.MouseEvent, edge: Edge) => {
      const group = parallelMeta.get(edge.id);
      const state = useGraphStore.getState();
      // When a bucket holds multiple edges, repeated clicks cycle through them.
      if (group && group.count > 1) {
        const bucketEdges = edges
          .filter(e => {
            const g = parallelMeta.get(e.id);
            return Boolean(g && g.groupKey === group.groupKey && g.bucket === group.bucket);
          })
          .sort((a, b) => a.id.localeCompare(b.id));
        const current = bucketEdges.findIndex(e => e.id === edge.id);
        const next = bucketEdges[(current + 1) % bucketEdges.length];
        state.setSelectedEdgeId(next.id);
        state.setSelectedNodeId(null);
      } else {
        state.setSelectedEdgeId(edge.id);
        state.setSelectedNodeId(null);
      }
    },
    [edges, parallelMeta]
  );

  // Handle canvas click (deselect)
  const handleCanvasClick = useCallback(() => {
    setSelectedNodeId(null);
  }, [setSelectedNodeId]);

  // Allow dropping a node type from the palette onto the canvas.
  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const nodeType = event.dataTransfer.getData('application/x-graphiteweaver-node-type');
      if (!nodeType || !containerRef.current) return;

      const bounds = containerRef.current.getBoundingClientRect();
      const position = {
        x: (event.clientX - bounds.left - viewport.x) / viewport.zoom,
        y: (event.clientY - bounds.top - viewport.y) / viewport.zoom,
      };

      // Apply the registry default config so a newly dropped node starts with
      // a valid, type-specific configuration (T656, FR-001).
      addNode({
        id: `${nodeType}-${Date.now()}`,
        type: nodeType,
        position,
        data: createNodeData(nodeType),
      });
    },
    [addNode, viewport]
  );

  // Keyboard shortcuts (T551)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Ignore shortcuts when typing in inputs
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement ||
        event.target instanceof HTMLSelectElement ||
        (event.target as HTMLElement).isContentEditable
      ) {
        return;
      }

      const isMac = navigator.platform.toUpperCase().includes('MAC');
      const modKey = isMac ? event.metaKey : event.ctrlKey;

      // Delete / Backspace - delete the current selection (nodes, edges, and
      // incident edges) as one undoable action.
      if (event.key === 'Delete' || event.key === 'Backspace') {
        const state = useGraphStore.getState();
        const hasSelection =
          state.nodes.some(n => n.selected) ||
          state.edges.some(e => e.selected) ||
          state.selectedNodeId != null ||
          state.selectedEdgeId != null;
        if (hasSelection) {
          event.preventDefault();
          if (runActive) {
            addToast({ message: 'Delete is disabled while a run is active', type: 'warning' });
          } else {
            state.deleteSelection();
          }
        }
      }

      // Ctrl/Cmd + Z - Undo
      if (modKey && event.key === 'z' && !event.shiftKey) {
        event.preventDefault();
        if (canUndo) undo();
      }

      // Ctrl/Cmd + Shift + Z or Ctrl/Cmd + Y - Redo
      if ((modKey && event.shiftKey && event.key === 'z') || (modKey && event.key === 'y')) {
        event.preventDefault();
        if (canRedo) redo();
      }

      // Ctrl/Cmd + C - Copy the selection to the in-application clipboard.
      if (modKey && event.key === 'c') {
        event.preventDefault();
        useGraphStore.getState().copySelection();
      }

      // Ctrl/Cmd + V - Paste the clipboard fragment at the cursor / canvas.
      if (modKey && event.key === 'v') {
        event.preventDefault();
        if (fragment) {
          if (runActive) {
            addToast({ message: 'Paste is disabled while a run is active', type: 'warning' });
          } else {
            useGraphStore.getState().pasteFragment(fragment);
          }
        }
      }

      // Ctrl/Cmd + D - Duplicate the selection.
      if (modKey && event.key === 'd') {
        event.preventDefault();
        if (runActive) {
          addToast({ message: 'Duplicate is disabled while a run is active', type: 'warning' });
        } else {
          useGraphStore.getState().duplicateSelection();
        }
      }

      // Ctrl/Cmd + A - Select all nodes and connections.
      if (modKey && event.key === 'a') {
        event.preventDefault();
        useGraphStore.getState().selectAll();
      }

      // Escape - close the menu first, otherwise clear the selection.
      if (event.key === 'Escape') {
        event.preventDefault();
        useGraphStore.getState().clearSelection();
        useUIStore.getState().closeContextMenu();
      }

      // Shift + F10 or the Context Menu key - open the context menu for the
      // primary item, or at the canvas center when nothing is selected.
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
        event.preventDefault();
        const state = useGraphStore.getState();
        const center = containerRef.current
          ? {
              x: containerRef.current.clientWidth / 2,
              y: containerRef.current.clientHeight / 2,
            }
          : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
        if (state.selectedNodeId) {
          openContextMenu('node', [state.selectedNodeId], center, null);
        } else if (state.selectedEdgeId) {
          openContextMenu('edge', [state.selectedEdgeId], center, null);
        } else {
          openContextMenu('canvas', [], center, null);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canUndo, canRedo, undo, redo, fragment, openContextMenu, runActive, addToast]);

  // Memoize nodeTypes and edgeTypes to prevent unnecessary re-renders
  const mergedNodeTypes = useMemo(
    () => ({
      ...nodeTypes,
      ...customNodeTypes,
    }),
    [nodeTypes]
  );

  const mergedEdgeTypes = useMemo(
    () => ({
      ...edgeTypes,
      ...customEdgeTypes,
    }),
    [edgeTypes]
  );

  return (
    <div
      ref={containerRef}
      className="flex-1 relative w-full h-full bg-background"
      onClick={handleCanvasClick}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <ReactFlow
        nodes={nodes}
        edges={edgesWithParallel}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={handleConnect}
        nodeTypes={mergedNodeTypes}
        edgeTypes={mergedEdgeTypes}
        viewport={viewport}
        onViewportChange={setViewport}
        fitView={false}
        defaultViewport={{ x: 0, y: 0, zoom: 1 }}
        nodeOrigin={[0.5, 0.5]}
        panOnScrollSpeed={0.5}
        minZoom={0.1}
        maxZoom={2}
        snapToGrid={false}
        snapGrid={[16, 16]}
        onPaneClick={handleCanvasClick}
        onEdgeClick={handleEdgeClick}
        onPaneContextMenu={handlePaneContextMenu}
        onNodeContextMenu={handleNodeContextMenu}
        onEdgeContextMenu={handleEdgeContextMenu}
        onSelectionContextMenu={handleSelectionContextMenu}
        edgesReconnectable={true}
        onReconnect={handleReconnect}
        style={{ width: '100%', height: '100%' }}
      >
        <FitOnGraphLoad graphId={graphMeta.id} nodeCount={nodes.length} />
        <Background color={canvasGridColor} gap={16} style={{ zIndex: -1 }} />
        <Controls showZoom={true} showFitView={true} showInteractive={true} />
        <GraphMiniMap />
      </ReactFlow>
      <CanvasContextMenu
        target={contextMenu.target}
        targetIds={contextMenu.targetIds}
        position={contextMenu.position}
        returnFocusTo={contextMenu.returnFocusTo}
      />
      <LoopOfferDialog
        isOpen={Boolean(pendingLoopConnection)}
        onConfirm={confirmLoopConnection}
        onCancel={cancelLoopConnection}
      />
      <CanvasLegend isOpen={legendOpen} onToggle={() => setLegendOpen(!legendOpen)} />
      <ConnectionTooltip />
    </div>
  );
}

// Export custom node and edge types for registration
export { customNodeTypes, customEdgeTypes };
