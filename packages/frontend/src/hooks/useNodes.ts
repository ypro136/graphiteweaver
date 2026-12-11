import { useCallback } from 'react';
import { useGraphStore } from '../stores/graphStore';
import type { Node as XYFlowNode } from '@xyflow/react';
import type { GraphNode } from '@graphiteweaver/shared';

export function useNodes() {
  const { nodes, addNode, updateNode, deleteNode, onNodesChange } = useGraphStore();

  const addNewNode = useCallback(
    (node: import('@graphiteweaver/shared').GraphNode) => {
      // @ts-ignore - TypeScript incorrectly infers GraphNode and XYFlowNode incompatibility
      addNode(node as import('@xyflow/react').Node);
    },
    [addNode]
  );

  const updateNodeById = useCallback(
    (id: string, data: Partial<import('@graphiteweaver/shared').Node>) => {
      updateNode(id, data);
    },
    [updateNode]
  );

  const deleteNodeById = useCallback(
    (id: string) => {
      deleteNode(id);
    },
    [deleteNode]
  );

  return {
    nodes,
    onNodesChange,
    addNode: addNewNode,
    updateNode: updateNodeById,
    deleteNode: deleteNodeById,
  };
}
