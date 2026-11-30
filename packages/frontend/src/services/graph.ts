import type { GraphDefinition } from '@graphiteweaver/shared';
import { GraphMigrator, GraphValidator } from '@graphiteweaver/graph-executor/validation';
import { createDaemonClient } from '@graphiteweaver/frontend/services/daemonClient';

export interface GraphListItem {
  id: string;
  name: string;
  description?: string;
  version: number;
  createdAt: number;
  updatedAt: number;
}

export interface MigrationNotification {
  migrated: boolean;
  fromVersion: number;
  toVersion: number;
  changes: string[];
}

export const graphService = {
  async list(): Promise<GraphListItem[]> {
    // In a real implementation, this would call the daemon
    return [];
  },

  async get(id: string): Promise<GraphDefinition | null> {
    // In a real implementation, this would call the daemon
    // For now, simulate loading from localStorage or project file
    const saved = localStorage.getItem(`graphiteweaver-graph-${id}`);
    if (saved) {
      try {
        const graph = JSON.parse(saved) as GraphDefinition;
        // Auto-migrate on load
        const migrationResult = GraphMigrator.migrate(graph);
        if (migrationResult.migrated) {
          console.log(
            `[GraphMigrator] Auto-migrated graph ${id} from v${migrationResult.fromVersion} to v${migrationResult.toVersion}:`,
            migrationResult.changes
          );
        }
        return migrationResult.graph;
      } catch {
        return null;
      }
    }
    return null;
  },

  async save(graph: GraphDefinition): Promise<void> {
    // Validate at the save boundary so invalid graphs are never persisted
    // (FR-017, SC-007). saveToProject performs the same check before writing
    // to {project}/.graphiteweaver/graph.json.
    const validation = new GraphValidator().validateGraph(graph);
    if (!validation.valid) {
      throw new Error(
        `Graph validation failed: ${validation.errors.map(e => e.message).join('; ')}`
      );
    }
    localStorage.setItem(`graphiteweaver-graph-${graph.id}`, JSON.stringify(graph));
  },

  /**
   * Validate and persist a graph to `project/.graphiteweaver/graph.json` through the
   * backend daemon (FR-004). Throws if the graph is invalid so callers can
   * surface validation errors instead of silently writing a broken graph.
   */
  async saveToProject(graph: GraphDefinition, projectRoot: string): Promise<void> {
    const validation = new GraphValidator().validateGraph(graph);
    if (!validation.valid) {
      throw new Error(
        `Graph validation failed: ${validation.errors.map(e => e.message).join('; ')}`
      );
    }

    const client = createDaemonClient({ projectRoot });
    try {
      await client.connect();
      await client.saveGraph(graph, projectRoot);
    } finally {
      await client.disconnect();
    }
  },

  /** Load a graph from `project/.graphiteweaver/graph.json` through the daemon. */
  async loadFromProject(graphId: string, projectRoot: string): Promise<GraphDefinition | null> {
    const client = createDaemonClient({ projectRoot });
    try {
      await client.connect();
      const graph = (await client.loadGraph(graphId, projectRoot)) as GraphDefinition;
      if (!graph) return null;
      // Migration happens once at the store's load boundary (T659), which also
      // surfaces the version-change toast.
      return graph;
    } finally {
      await client.disconnect();
    }
  },

  async delete(_id: string): Promise<void> {
    // In a real implementation, this would call the daemon
    console.log('Deleting graph:', _id);
  },

  async validate(id: string): Promise<{ valid: boolean; errors: string[] }> {
    const graph = await this.get(id);
    if (!graph) {
      return { valid: false, errors: ['Graph not found'] };
    }
    const validation = GraphMigrator.validate(graph);
    return { valid: validation.valid, errors: validation.errors };
  },

  async export(_id: string): Promise<string> {
    // In a real implementation, this would call the daemon
    return '{}';
  },

  async import(json: string): Promise<GraphDefinition> {
    // In a real implementation, this would call the daemon
    const graph = JSON.parse(json) as GraphDefinition;
    // Auto-migrate on import
    const migrationResult = GraphMigrator.migrate(graph);
    if (migrationResult.migrated) {
      console.log(
        `[GraphMigrator] Auto-migrated imported graph from v${migrationResult.fromVersion} to v${migrationResult.toVersion}:`,
        migrationResult.changes
      );
    }
    return migrationResult.graph;
  },

  /**
   * Checks if a graph needs migration and returns migration info.
   */
  checkMigrationNeeded(graph: GraphDefinition): MigrationNotification {
    return GraphMigrator.migrate(graph);
  },
};
