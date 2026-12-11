import type { GraphDefinition, ValidationError } from '@graphiteweaver/shared';
import { GraphValidator, GraphMigrator, TypeChecker } from '@graphiteweaver/graph-executor/validation';
import type { DaemonClient } from '@harness/frontend/services/daemonClient';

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

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  handleErrors: string[];
}

export interface DetailedValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: ValidationError[];
  handleCompatibility: Array<{ edgeId: string; compatible: boolean; error?: string }>;
}

interface GraphServiceClient {
  saveGraph: (graph: unknown, projectRoot?: string) => Promise<unknown>;
  loadGraph: (graphId: string, projectRoot?: string) => Promise<unknown>;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  isConnectedToDaemon: () => boolean;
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
  async saveToProject(
    graph: GraphDefinition, 
    projectRoot: string,
    client?: GraphServiceClient
  ): Promise<void> {
    const validation = new GraphValidator().validateGraph(graph);
    if (!validation.valid) {
      throw new Error(
        `Graph validation failed: ${validation.errors.map(e => e.message).join('; ')}`
      );
    }

    if (client) {
      if (!client.isConnectedToDaemon()) {
        await client.connect();
      }
      await client.saveGraph(graph, projectRoot);
    } else {
      // Fallback: create a temporary client (for backwards compatibility)
      const { createDaemonClient } = await import('@harness/frontend/services/daemonClient');
      const tempClient = createDaemonClient({ projectRoot });
      try {
        await tempClient.connect();
        await tempClient.saveGraph(graph, projectRoot);
      } finally {
        await tempClient.disconnect();
      }
    }
  },

  /** Load a graph from `project/.graphiteweaver/graph.json` through the daemon. */
  async loadFromProject(
    graphId: string, 
    projectRoot: string,
    client?: GraphServiceClient
  ): Promise<GraphDefinition | null> {
    if (client) {
      if (!client.isConnectedToDaemon()) {
        await client.connect();
      }
      const graph = (await client.loadGraph(graphId, projectRoot)) as GraphDefinition;
      if (!graph) return null;
      // Migration happens once at the store's load boundary (T659), which also
      // surfaces the version-change toast.
      return graph;
    } else {
      // Fallback: create a temporary client (for backwards compatibility)
      const { createDaemonClient } = await import('@harness/frontend/services/daemonClient');
      const tempClient = createDaemonClient({ projectRoot });
      try {
        await tempClient.connect();
        const graph = (await tempClient.loadGraph(graphId, projectRoot)) as GraphDefinition;
        if (!graph) return null;
        return graph;
      } finally {
        await tempClient.disconnect();
      }
    }
  },

  async delete(_id: string): Promise<void> {
    // In a real implementation, this would call the daemon
    console.log('Deleting graph:', _id);
  },

  async validate(id: string): Promise<ValidationResult> {
    const graph = await this.get(id);
    if (!graph) {
      return { valid: false, errors: ['Graph not found'], warnings: [], handleErrors: [] };
    }
    const validator = new GraphValidator();
    const validation = validator.validateGraph(graph);
    const handleErrors = validation.errors
      .filter(e => e.code === 'HANDLE_TYPE_MISMATCH')
      .map(e => e.message);
    return {
      valid: validation.valid,
      errors: validation.errors.map(e => e.message),
      warnings: validation.warnings.map(w => w.message),
      handleErrors,
    };
  },

  /**
   * Detailed validation including handle compatibility results (FR-007, FR-015).
   * Returns structured validation with explicit handle compatibility checks.
   */
  async validateDetailed(id: string): Promise<DetailedValidationResult> {
    const graph = await this.get(id);
    if (!graph) {
      return {
        valid: false,
        errors: [{ code: 'GRAPH_NOT_FOUND', message: 'Graph not found', severity: 'error' }],
        warnings: [],
        handleCompatibility: [],
      };
    }
    const validator = new GraphValidator();
    const validation = validator.validateGraph(graph);
    // Extract handle compatibility results from TypeChecker
    const typeChecker = new TypeChecker();
    const handleCompatibility = typeChecker.checkGraphEdges(graph.nodes, graph.edges);
    return {
      valid: validation.valid,
      errors: validation.errors,
      warnings: validation.warnings,
      handleCompatibility,
    };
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
