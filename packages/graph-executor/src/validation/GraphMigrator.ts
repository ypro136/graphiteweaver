import type { GraphDefinition, GraphMetadata, VersionHistoryEntry } from '@graphiteweaver/shared';
import { createId, NODE_PORTS } from '@graphiteweaver/shared';
import { GraphValidator } from './GraphValidator.js';

/**
 * Graph version migration utilities.
 * Handles auto-migration of graph definitions on load, preserving version history.
 * Per FR-025 and Clarification Q5: automatic with notification.
 */

export interface MigrationResult {
  graph: GraphDefinition;
  migrated: boolean;
  fromVersion: number;
  toVersion: number;
  changes: string[];
}

export interface VersionMigration {
  fromVersion: number;
  toVersion: number;
  migrate: (graph: GraphDefinition) => GraphDefinition;
  description: string;
}

// Migration registry - add new migrations here as versions evolve
const MIGRATIONS: VersionMigration[] = [
  {
    fromVersion: 1,
    toVersion: 2,
    description: 'Add node label field and edge type field',
    migrate: (graph: GraphDefinition) => {
      // v1 -> v2: Ensure all nodes have label field, edges have type field
      const migratedNodes = graph.nodes.map(node => ({
        ...node,
        label: node.label || node.type,
      }));
      const migratedEdges = graph.edges.map(edge => ({
        ...edge,
        type: edge.type || 'smoothstep',
      }));
      return { ...graph, nodes: migratedNodes, edges: migratedEdges, version: 2 };
    },
  },
  {
    fromVersion: 2,
    toVersion: 3,
    description: 'Add dependsOn field to nodes and condition field validation',
    migrate: (graph: GraphDefinition) => {
      // v2 -> v3: Ensure dependsOn is array, validate edge conditions
      const migratedNodes = graph.nodes.map(node => ({
        ...node,
        dependsOn: node.dependsOn || [],
      }));
      const migratedEdges = graph.edges.map(edge => ({
        ...edge,
        condition: edge.condition || 'success',
      }));
      return { ...graph, nodes: migratedNodes, edges: migratedEdges, version: 3 };
    },
  },
  {
    fromVersion: 3,
    toVersion: 4,
    description:
      'Add optional fanoutGroup/dynamicPorts and the additive text/array fan-out node types',
    migrate: (graph: GraphDefinition) => {
      // Forward-only no-op: both fields are optional with safe defaults and the
      // node types are additive, so existing graphs load unchanged (FR-059).
      return { ...graph, version: 4 };
    },
  },
  {
    fromVersion: 4,
    toVersion: 5,
    description:
      'Add the semif decision node, the edge loop flag, and the fan-out group name (additive)',
    migrate: (graph: GraphDefinition) => {
      // Forward-only no-op: `semif` is additive, `loop` defaults to false, and
      // the group name is derived when absent, so no user migration is needed
      // (FR-094, Constitution II).
      return { ...graph, version: 5 };
    },
  },
];

/**
 * Migrates a graph definition to the latest version.
 * Returns the migrated graph and migration metadata.
 */
export function migrateGraph(graph: GraphDefinition): MigrationResult {
  const currentVersion = graph.version || 1;
  const latestVersion = getLatestVersion();

  if (currentVersion >= latestVersion) {
    return {
      graph,
      migrated: false,
      fromVersion: currentVersion,
      toVersion: latestVersion,
      changes: [],
    };
  }

  let migratedGraph = { ...graph };
  const changes: string[] = [];

  for (const migration of MIGRATIONS) {
    if (migration.fromVersion >= currentVersion && migration.toVersion <= latestVersion) {
      migratedGraph = migration.migrate(migratedGraph);
      changes.push(`v${migration.fromVersion}→v${migration.toVersion}: ${migration.description}`);
    }
  }

  // Create version history entry
  const historyEntry: VersionHistoryEntry = {
    version: latestVersion,
    timestamp: Date.now(),
    changes: changes.join('; '),
  };

  // Update version and the single top-level version history (FR-025, T659).
  const existingHistory =
    migratedGraph.versionHistory ??
    (migratedGraph.metadata as GraphMetadata & { versionHistory?: VersionHistoryEntry[] })
      ?.versionHistory ??
    [];
  migratedGraph = {
    ...migratedGraph,
    version: latestVersion,
    versionHistory: [...existingHistory, historyEntry],
    updatedAt: Date.now(),
  };

  return {
    graph: migratedGraph,
    migrated: true,
    fromVersion: currentVersion,
    toVersion: latestVersion,
    changes,
  };
}

/**
 * Gets the latest supported graph schema version.
 */
export function getLatestVersion(): number {
  return Math.max(...MIGRATIONS.map(m => m.toVersion), 1);
}

/**
 * Validates a graph definition against the current schema.
 * Returns validation errors if any.
 * This includes handle compatibility validation (FR-007, FR-015, SC-007).
 */
export function validateGraphSchema(graph: GraphDefinition): { valid: boolean; errors: string[] } {
  // Use the comprehensive GraphValidator which includes:
  // - Schema validation (required fields, node/edge structure)
  // - Handle compatibility (source output type → target input type)
  // - Entry points, cycles, orphans
  // - Node type registry
  // - dependsOn references
  // - Fan-out group rules
  const validator = new GraphValidator();
  const result = validator.validateGraph(graph);

  return { valid: result.valid, errors: result.errors.map(e => e.message) };
}

/**
 * Checks if a node type is valid.
 */
function isValidNodeType(type: string): boolean {
  // All structurally known types (including retained-but-disabled converters)
  // are accepted here; the editor drops disabled types as a post-load action.
  return type in NODE_PORTS;
}

/**
 * Checks if an edge condition is valid.
 */
function isValidEdgeCondition(condition: string): boolean {
  return ['success', 'failure', 'retry', 'always'].includes(condition);
}

/**
 * Creates a default graph definition with current version.
 */
export function createDefaultGraph(name = 'Untitled'): GraphDefinition {
  return {
    id: createId('graph'),
    name,
    version: getLatestVersion(),
    nodes: [],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    metadata: {
      entryPoints: [],
      globalConfig: {},
      versionHistory: [
        {
          version: getLatestVersion(),
          timestamp: Date.now(),
          changes: 'Initial creation',
        },
      ],
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/**
 * GraphMigrator class providing a convenient API for graph migration operations.
 */
export class GraphMigrator {
  /**
   * Migrates a graph to the latest version.
   */
  static migrate(graph: GraphDefinition): MigrationResult {
    return migrateGraph(graph);
  }

  /**
   * Validates a graph against the current schema.
   */
  static validate(graph: GraphDefinition): { valid: boolean; errors: string[] } {
    return validateGraphSchema(graph);
  }

  /**
   * Creates a default graph with the current version.
   */
  static createDefault(name?: string): GraphDefinition {
    return createDefaultGraph(name);
  }

  /**
   * Gets the latest supported graph schema version.
   */
  static getLatestVersion(): number {
    return getLatestVersion();
  }
}
