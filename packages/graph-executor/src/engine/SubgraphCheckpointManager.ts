import Database from 'better-sqlite3';
import type { CheckpointInfo } from '@graphiteweaver/shared';
import { getProjectGraphiteweaverDir, resolvePath } from '@graphiteweaver/shared/utils';
import * as fs from 'fs';

/**
 * SubgraphCheckpointManager implements isolated checkpoint namespace per subgraph execution.
 * Uses separate SQLite namespace (checkpoint_ns prefix) to isolate subgraph checkpoints from parent.
 * Per FR-010 and research.md R-008.
 */

export interface SubgraphCheckpointConfig {
  projectRoot: string;
  parentRunId: string;
  subgraphId: string;
}

export class SubgraphCheckpointManager {
  private db: Database.Database;
  private projectRoot: string;
  private parentRunId: string;
  private subgraphId: string;
  private checkpointNs: string;

  /**
   * Creates a new SubgraphCheckpointManager for the given subgraph execution.
   * Uses checkpoint_ns = 'subgraph-{parentRunId}-{subgraphId}' for isolation.
   */
  constructor(config: SubgraphCheckpointConfig) {
    this.projectRoot = resolvePath(config.projectRoot, { projectRoot: config.projectRoot });
    this.parentRunId = config.parentRunId;
    this.subgraphId = config.subgraphId;
    this.checkpointNs = `subgraph-${config.parentRunId}-${config.subgraphId}`;

    const graphiteweaverDir = getProjectGraphiteweaverDir(this.projectRoot);
    // Ensure the .graphiteweaver directory exists
    if (!fs.existsSync(graphiteweaverDir)) {
      fs.mkdirSync(graphiteweaverDir, { recursive: true });
    }
    const dbPath = `${graphiteweaverDir}/checkpoints.db`;

    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');

    // Initialize schema (same as main CheckpointManager)
    this.initializeSchema();
  }

  /**
   * Initializes the database schema for subgraph checkpoints.
   * Uses the same schema as main CheckpointManager for compatibility.
   */
  private initializeSchema(): void {
    // Main checkpoints table - compatible with LangGraph schema
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS checkpoints (
        thread_id TEXT NOT NULL,
        checkpoint_ns TEXT NOT NULL DEFAULT '',
        checkpoint_id TEXT NOT NULL,
        parent_checkpoint_id TEXT,
        type TEXT,
        checkpoint BLOB NOT NULL,
        metadata BLOB NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL DEFAULT (strftime('%s', 'now') * 1000),
        PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
      )
    `);

    // Blobs table for large checkpoint data
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS checkpoint_blobs (
        thread_id TEXT NOT NULL,
        checkpoint_ns TEXT NOT NULL DEFAULT '',
        checkpoint_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        version TEXT NOT NULL,
        type TEXT NOT NULL,
        blob BLOB NOT NULL,
        PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, channel, version)
      )
    `);

    // Writes table for pending writes
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS checkpoint_writes (
        thread_id TEXT NOT NULL,
        checkpoint_ns TEXT NOT NULL DEFAULT '',
        checkpoint_id TEXT NOT NULL,
        task_id TEXT NOT NULL,
        idx INTEGER NOT NULL,
        channel TEXT NOT NULL,
        type TEXT NOT NULL,
        blob BLOB NOT NULL,
        PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
      )
    `);

    // Index for efficient listing
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_checkpoints_created_at 
      ON checkpoints (created_at DESC)
    `);

    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_checkpoints_thread_id 
      ON checkpoints (thread_id)
    `);
  }

  /**
   * Saves a checkpoint for the subgraph execution.
   * Uses isolated checkpoint_ns to separate from parent graph checkpoints.
   */
  save(runId: string, nodeId: string, state: unknown, graphId?: string): string {
    const checkpointId = `chk-${runId}-${this.subgraphId}-${nodeId}-${Date.now()}`;
    const timestamp = Date.now();

    const checkpointBlob = this.serializeCheckpoint(
      state,
      nodeId,
      runId,
      this.subgraphId,
      timestamp
    );
    const metadataBlob = JSON.stringify({
      graphId: graphId || this.subgraphId,
      nodeId,
      runId,
      parentRunId: this.parentRunId,
      subgraphId: this.subgraphId,
      version: 1,
      isSubgraph: true,
    });

    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO checkpoints 
      (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      this.parentRunId, // thread_id (same as parent for correlation)
      this.checkpointNs, // checkpoint_ns (isolated namespace)
      checkpointId, // checkpoint_id
      null, // parent_checkpoint_id
      'checkpoint', // type
      checkpointBlob, // checkpoint
      metadataBlob, // metadata
      timestamp // created_at
    );

    return checkpointId;
  }

  /**
   * Loads a checkpoint by ID from the subgraph namespace.
   */
  load(checkpointId: string): unknown {
    const stmt = this.db.prepare(`
      SELECT checkpoint, metadata FROM checkpoints 
      WHERE checkpoint_id = ? AND checkpoint_ns = ?
      ORDER BY created_at DESC 
      LIMIT 1
    `);

    const row = stmt.get(checkpointId, this.checkpointNs) as
      { checkpoint: Buffer; metadata: Buffer } | undefined;
    if (!row) {
      throw new Error(
        `Subgraph checkpoint not found: ${checkpointId} in namespace ${this.checkpointNs}`
      );
    }

    return this.deserializeCheckpoint(row.checkpoint);
  }

  /**
   * Lists checkpoints for the subgraph execution.
   */
  list(parentRunId?: string): CheckpointInfo[] {
    let query = `
      SELECT thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, metadata, created_at
      FROM checkpoints
      WHERE checkpoint_ns = ?
    `;
    const params: (string | number)[] = [this.checkpointNs];

    if (parentRunId) {
      query += ` AND thread_id = ?`;
      params.push(parentRunId);
    }

    query += ` ORDER BY created_at DESC`;

    const stmt = this.db.prepare(query);
    const rows = stmt.all(...params) as Array<{
      thread_id: string;
      checkpoint_ns: string;
      checkpoint_id: string;
      parent_checkpoint_id: string | null;
      metadata: Buffer;
      created_at: number;
    }>;

    const results: CheckpointInfo[] = [];

    for (const row of rows) {
      try {
        const metadata = JSON.parse(row.metadata.toString());
        results.push({
          id: row.checkpoint_id,
          graphId: metadata.graphId || this.subgraphId,
          runId: row.thread_id,
          nodeId: metadata.nodeId || '',
          createdAt: row.created_at,
          sizeBytes: row.metadata.length,
        });
      } catch {
        continue;
      }
    }

    return results;
  }

  /**
   * Deletes a checkpoint from the subgraph namespace.
   */
  delete(checkpointId: string): void {
    this.db
      .prepare('DELETE FROM checkpoints WHERE checkpoint_id = ? AND checkpoint_ns = ?')
      .run(checkpointId, this.checkpointNs);
    this.db
      .prepare('DELETE FROM checkpoint_blobs WHERE checkpoint_id = ? AND checkpoint_ns = ?')
      .run(checkpointId, this.checkpointNs);
    this.db
      .prepare('DELETE FROM checkpoint_writes WHERE checkpoint_id = ? AND checkpoint_ns = ?')
      .run(checkpointId, this.checkpointNs);
  }

  /**
   * Prunes checkpoints older than the given number of days.
   */
  prune(olderThanDays: number): number {
    const cutoff = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;

    const checkpointResult = this.db
      .prepare('DELETE FROM checkpoints WHERE checkpoint_ns = ? AND created_at < ?')
      .run(this.checkpointNs, cutoff);
    this.db
      .prepare(
        'DELETE FROM checkpoint_blobs WHERE checkpoint_ns = ? AND checkpoint_id IN (SELECT checkpoint_id FROM checkpoints WHERE checkpoint_ns = ? AND created_at < ?)'
      )
      .run(this.checkpointNs, this.checkpointNs, cutoff);
    this.db
      .prepare(
        'DELETE FROM checkpoint_writes WHERE checkpoint_ns = ? AND checkpoint_id IN (SELECT checkpoint_id FROM checkpoints WHERE checkpoint_ns = ? AND created_at < ?)'
      )
      .run(this.checkpointNs, this.checkpointNs, cutoff);

    return checkpointResult.changes;
  }

  /**
   * Gets the isolated checkpoint namespace.
   */
  getCheckpointNamespace(): string {
    return this.checkpointNs;
  }

  /**
   * Closes the database connection.
   */
  close(): void {
    this.db.close();
  }

  /**
   * Serializes a checkpoint state in LangGraph-compatible format.
   */
  private serializeCheckpoint(
    state: unknown,
    nodeId: string,
    parentRunId: string,
    subgraphId: string,
    timestamp: number
  ): Buffer {
    const checkpointData = {
      v: 1,
      ts: timestamp,
      id: `chk-${parentRunId}-${subgraphId}-${nodeId}-${timestamp}`,
      channel_values: state,
      channel_versions: {},
      versions_seen: {},
      pending_sends: [],
    };

    return Buffer.from(JSON.stringify(checkpointData));
  }

  /**
   * Deserializes a checkpoint from LangGraph-compatible format.
   * Returns only the channel_values for user-facing API.
   */
  private deserializeCheckpoint(blob: Buffer): unknown {
    try {
      const data = JSON.parse(blob.toString());
      return data.channel_values !== undefined ? data.channel_values : data;
    } catch {
      return {};
    }
  }
}
