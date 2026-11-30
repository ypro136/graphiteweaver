import { useCallback } from 'react';
import { useGraphStore } from '../stores/graphStore';
import type { Node } from '@xyflow/react';

export function useNodes() {
  const { nodes, addNode, updateNode, deleteNode, onNodesChange } = useGraphStore();

  const addNewNode = useCallback(
    (node: Node) => {
      addNode(node);
    },
    [addNode]
  );

  const updateNodeById = useCallback(
    (id: string, data: Partial<any>) => {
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
