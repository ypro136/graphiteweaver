export { GraphValidator } from './GraphValidator.js';
export { CycleDetector } from './CycleDetector.js';
export { TypeChecker } from './TypeChecker.js';
// Fan-out group rules are validation logic used by both the validator and the
// editor. Re-export the class here so the renderer can import it without
// pulling the engine barrel (which depends on the native checkpoint module).
export { FanoutExpander, createDefaultFanoutRunner } from '../engine/FanoutExpander.js';
export type {
  FanoutGroupResolution,
  FanoutElementOutcome,
  FanoutElementRunner,
  FanoutSummary,
  FanoutAggregate,
  FanoutSnapshotMetadata,
} from '../engine/FanoutExpander.js';
export {
  GraphMigrator,
  migrateGraph,
  validateGraphSchema,
  createDefaultGraph,
  getLatestVersion,
} from './GraphMigrator.js';
export type { MigrationResult, VersionMigration } from './GraphMigrator.js';
