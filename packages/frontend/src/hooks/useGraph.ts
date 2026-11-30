import { useCallback } from 'react';
import { useGraphStore } from '../stores/graphStore';
import { graphService } from '../services/graph';
import { useProjectStore } from '../stores/projectStore';

export function useGraph() {
  const { loadGraph, saveGraph } = useGraphStore();
  const projectRoot = useProjectStore(state => state.currentProject?.path);

  const createGraph = useCallback(async (name: string) => {
    // Implementation would create a new graph
    console.log('Creating graph:', name);
  }, []);

  const loadGraphById = useCallback(
    async (id: string) => {
      const graph = projectRoot
        ? await graphService.loadFromProject(id, projectRoot)
        : await graphService.get(id);
      if (graph) {
        loadGraph(graph);
      }
    },
    [loadGraph, projectRoot]
  );

  const saveCurrentGraph = useCallback(async () => {
    const graph = saveGraph();
    // Persist to {project}/.graphiteweaver/graph.json when a project is active
    // (FR-004); the localStorage path validates and only serves drafts.
    if (projectRoot) {
      await graphService.saveToProject(graph, projectRoot);
    } else {
      await graphService.save(graph);
    }
  }, [saveGraph, projectRoot]);

  const validateGraph = useCallback(async () => {
    const graph = saveGraph();
    return graphService.validate(graph.id);
  }, [saveGraph]);

  const exportGraph = useCallback(async (id: string) => {
    return graphService.export(id);
  }, []);

  const importGraph = useCallback(
    async (json: string) => {
      const graph = await graphService.import(json);
      loadGraph(graph);
    },
    [loadGraph]
  );

  return {
    createGraph,
    loadGraph: loadGraphById,
    saveGraph: saveCurrentGraph,
    validateGraph,
    exportGraph,
    importGraph,
  };
}
