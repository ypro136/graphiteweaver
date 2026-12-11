import { useCallback } from 'react';
import { useGraphStore } from '../stores/graphStore';
import { graphService } from '../services/graph';
import { useProjectStore } from '../stores/projectStore';
import { useToastStore } from '../stores/toastStore';
import { useDaemonContext } from '../contexts/DaemonContext';
import type { GraphDefinition } from '@graphiteweaver/shared';
import type { MigrationNotification } from '../services/graph';

export function useGraph() {
  const { loadGraph, saveGraph } = useGraphStore();
  const projectRoot = useProjectStore(state => state.currentProject?.path);
  const addToast = useToastStore(state => state.addToast);
  const { client } = useDaemonContext();

  // Create a client adapter for graphService
  const graphClient = client
    ? {
        saveGraph: client.saveGraph,
        loadGraph: client.loadGraph,
        connect: client.connect.bind(client),
        disconnect: client.disconnect.bind(client),
        isConnectedToDaemon: client.isConnectedToDaemon.bind(client),
      }
    : undefined;

  const createGraph = useCallback(async (name: string): Promise<GraphDefinition | null> => {
    if (!client) {
      addToast({ message: 'Daemon client not available', type: 'error' });
      return null;
    }
    try {
      if (!client.isConnectedToDaemon()) {
        await client.connect();
      }
      const result = await client.createProject(name, projectRoot || '') as { graphId?: string };
      // After creating project, load its default graph
      const graphId = result.graphId || 'single-loop';
      const graph = await graphService.loadFromProject(graphId, projectRoot || '', graphClient);
      if (graph) {
        loadGraph(graph);
        return graph;
      }
      return null;
    } catch (error) {
      addToast({ message: error instanceof Error ? error.message : 'Failed to create graph', type: 'error' });
      return null;
    }
  }, [loadGraph, projectRoot, addToast, client, graphClient]);

  const loadGraphById = useCallback(
    async (id: string): Promise<GraphDefinition | null> => {
      try {
        const graph = projectRoot
          ? await graphService.loadFromProject(id, projectRoot, graphClient)
          : await graphService.get(id);
        if (graph) {
          loadGraph(graph);
          // Check for migration and show toast if migrated
          const migration = graphService.checkMigrationNeeded(graph);
          if (migration.migrated) {
            addToast({
              title: 'Graph Migrated',
              message: `Graph auto-migrated from v${migration.fromVersion} to v${migration.toVersion}`,
              type: 'warning',
              customData: { migration },
            });
          }
          return graph;
        }
        return null;
      } catch (error) {
        addToast({ message: error instanceof Error ? error.message : 'Failed to load graph', type: 'error' });
        return null;
      }
    },
    [loadGraph, projectRoot, addToast, graphClient]
  );

  const saveCurrentGraph = useCallback(async (): Promise<GraphDefinition | null> => {
    const graph = saveGraph();
    // Validate before save (FR-017)
    const validation = await graphService.validate(graph.id);
    if (!validation.valid) {
      addToast({ message: `Graph validation failed: ${validation.errors.join('; ')}`, type: 'error' });
      return null;
    }
    // Persist to {project}/.graphiteweaver/graph.json when a project is active
    // (FR-004); the localStorage path validates and only serves drafts.
    try {
      if (projectRoot) {
        await graphService.saveToProject(graph, projectRoot, graphClient);
      } else {
        await graphService.save(graph);
      }
      addToast({ message: 'Graph saved successfully', type: 'success' });
      return graph;
    } catch (error) {
      addToast({ message: error instanceof Error ? error.message : 'Failed to save graph', type: 'error' });
      return null;
    }
  }, [saveGraph, projectRoot, addToast, graphClient]);

  const validateGraph = useCallback(async () => {
    const graph = saveGraph();
    return graphService.validate(graph.id);
  }, [saveGraph]);

  const exportGraph = useCallback(async (id: string) => {
    return graphService.export(id);
  }, []);

  const importGraph = useCallback(
    async (json: string): Promise<GraphDefinition | null> => {
      try {
        const graph = await graphService.import(json);
        loadGraph(graph);
        // Check for migration and show toast if migrated
        const migration = graphService.checkMigrationNeeded(graph);
        if (migration.migrated) {
          addToast({
            title: 'Graph Migrated',
            message: `Imported graph auto-migrated from v${migration.fromVersion} to v${migration.toVersion}`,
            type: 'warning',
            customData: { migration },
          });
        }
        return graph;
      } catch (error) {
        addToast({ message: error instanceof Error ? error.message : 'Failed to import graph', type: 'error' });
        return null;
      }
    },
    [loadGraph, addToast]
  );

  const checkMigration = useCallback((graph: GraphDefinition): MigrationNotification => {
    return graphService.checkMigrationNeeded(graph);
  }, []);

  const migrateGraph = useCallback(async (graph: GraphDefinition): Promise<GraphDefinition> => {
    const { GraphMigrator } = await import('@graphiteweaver/graph-executor/validation');
    const result = GraphMigrator.migrate(graph);
    if (result.migrated) {
      addToast({
        title: 'Graph Migrated',
        message: `Graph migrated from v${result.fromVersion} to v${result.toVersion}: ${result.changes.join(', ')}`,
        type: 'warning',
        customData: { migration: { fromVersion: String(result.fromVersion), toVersion: String(result.toVersion), changes: result.changes } },
      });
    }
    return result.graph;
  }, [addToast]);

  return {
    createGraph,
    loadGraph: loadGraphById,
    saveGraph: saveCurrentGraph,
    validateGraph,
    exportGraph,
    importGraph,
    checkMigration,
    migrateGraph,
  };
}
