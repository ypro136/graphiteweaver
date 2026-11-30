import { useCallback } from 'react';
import { useGraphStore } from '../stores/graphStore';
import type { Edge } from '@xyflow/react';

export function useEdges() {
  const { edges, addEdge, updateEdge, deleteEdge, onEdgesChange, onConnect } = useGraphStore();

  const addNewEdge = useCallback(
    (edge: Edge) => {
      addEdge(edge);
    },
    [addEdge]
  );

  const updateEdgeById = useCallback(
    (id: string, data: Partial<any>) => {
      updateEdge(id, data);
    },
    [updateEdge]
  );

  const deleteEdgeById = useCallback(
    (id: string) => {
      deleteEdge(id);
    },
    [deleteEdge]
  );

  return {
    edges,
    onEdgesChange,
    onConnect,
    addEdge: addNewEdge,
    updateEdge: updateEdgeById,
    deleteEdge: deleteEdgeById,
  };
}
