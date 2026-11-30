import Database from 'better-sqlite3';
import type { CheckpointInfo } from '@graphiteweaver/shared';
import { getProjectGraphiteweaverDir, resolvePath } from '@graphiteweaver/shared/utils';

/**
 * CheckpointManager integrates with LangGraph SQLite checkpointing per research.md R-002.
 * Uses better-sqlite3 for synchronous, fast SQLite operations compatible with LangGraph's schema.
 * Stores checkpoints per-project at `{project}/.graphiteweaver/checkpoints.db`.
 */
export class CheckpointManager {
  private db: Database.Database;
  private projectRoot: string;

  /**
   * Creates a new CheckpointManager for the given project root.
   * Initializes the SQLite database with LangGraph-compatible schema.
   */
  constructor(projectRoot: string) {
    this.projectRoot = resolvePath(projectRoot, { projectRoot });
    const graphiteweaverDir = getProjectGraphiteweaverDir(this.projectRoot);
    const dbPath = `${graphiteweaverDir}/checkpoints.db`;

    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.initializeSchema();
  }

  /**
   * Initializes the database schema compatible with LangGraph's SqliteSaver.
   * Creates tables: checkpoints, checkpoint_blobs, checkpoint_writes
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
        checkpoint BLOB,
        metadata BLOB,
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

    // Index for efficient listing by graph_id (stored in metadata)
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_checkpoints_thread_id 
      ON checkpoints (thread_id)
    `);
  }

  /**
   * Saves a checkpoint for the given run and node.
   * Uses LangGraph-compatible format: thread_id = runId, checkpoint_id = unique ID
   */
  save(runId: string, nodeId: string, state: unknown, graphId: string = ''): string {
    const checkpointId = `chk-${runId}-${nodeId}-${Date.now()}`;
    const checkpointNs = `graph-${nodeId}`;
    const timestamp = Date.now();

    // Serialize state for LangGraph compatibility
    const checkpointBlob = this.serializeCheckpoint(state, nodeId, runId, timestamp);
    const metadataBlob = JSON.stringify({
      graphId,
      graph_id: graphId,
      nodeId,
      node_id: nodeId,
      runId,
      run_id: runId,
      version: 1,
      // LangGraph's checkpoints table has no created_at column, so the
      // timestamp lives in metadata (Constitution VIII).
      created_at: timestamp,
      createdAt: timestamp,
    });

    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO checkpoints
      (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    stmt.run(
      runId, // thread_id
      checkpointNs, // checkpoint_ns
      checkpointId, // checkpoint_id
      null, // parent_checkpoint_id (could be set for resume)
      'checkpoint', // type
      checkpointBlob, // checkpoint
      metadataBlob // metadata
    );

    return checkpointId;
  }

  /**
   * Loads a checkpoint by ID.
   * Searches across all thread_ids since checkpointId is unique per run+node+timestamp
   */
  load(checkpointId: string): unknown {
    const stmt = this.db.prepare(`
      SELECT checkpoint, metadata FROM checkpoints
      WHERE checkpoint_id = ?
      ORDER BY rowid DESC
      LIMIT 1
    `);

    const row = stmt.get(checkpointId) as { checkpoint: Buffer; metadata: Buffer } | undefined;
    if (!row) {
      throw new Error(`Checkpoint not found: ${checkpointId}`);
    }

    const checkpoint = this.deserializeCheckpoint(row.checkpoint);
    return checkpoint;
  }

  /**
   * Lists checkpoints for a graph, optionally filtered by runId.
   * Queries metadata for graphId matching.
   */
  list(graphId: string, runId?: string): CheckpointInfo[] {
    let query = `
      SELECT thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, metadata
      FROM checkpoints
      WHERE 1=1
    `;
    const params: (string | number)[] = [];

    if (runId) {
      query += ` AND thread_id = ?`;
      params.push(runId);
    }

    query += ` ORDER BY rowid DESC`;

    const stmt = this.db.prepare(query);
    const rows = stmt.all(...params) as Array<{
      thread_id: string;
      checkpoint_ns: string;
      checkpoint_id: string;
      parent_checkpoint_id: string | null;
      metadata: Buffer;
    }>;

    const results: CheckpointInfo[] = [];

    for (const row of rows) {
      try {
        const metadata = JSON.parse(row.metadata.toString());
        // Filter by graphId if present in metadata
        if (metadata.graphId && metadata.graphId !== graphId) {
          continue;
        }

        results.push({
          id: row.checkpoint_id,
          graphId: metadata.graphId || graphId,
          runId: row.thread_id,
          nodeId: metadata.nodeId || row.checkpoint_ns.replace('graph-', ''),
          createdAt: Number(metadata.created_at ?? metadata.createdAt ?? 0),
          sizeBytes: row.metadata.length,
        });
      } catch {
        // Skip rows with invalid metadata
        continue;
      }
    }

    return results;
  }

  /**
   * Deletes a checkpoint by ID.
   */
  delete(checkpointId: string): void {
    // LangGraph's checkpoint_blobs table has no checkpoint_id column; delete
    // the checkpoint row and its pending writes only.
    this.db.prepare('DELETE FROM checkpoints WHERE checkpoint_id = ?').run(checkpointId);
    this.db.prepare('DELETE FROM checkpoint_writes WHERE checkpoint_id = ?').run(checkpointId);
  }

  /**
   * Prunes checkpoints older than the given number of days.
   */
  prune(olderThanDays: number): number {
    const cutoff = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;

    const rows = this.db
      .prepare(
        "SELECT checkpoint_id, metadata FROM checkpoints WHERE json_extract(metadata, '$.created_at') < ?"
      )
      .all(cutoff) as Array<{ checkpoint_id: string; metadata: Buffer }>;

    for (const row of rows) {
      this.delete(row.checkpoint_id);
    }

    return rows.length;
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
    runId: string,
    timestamp: number
  ): Buffer {
    const checkpointData = {
      v: 1,
      ts: timestamp,
      id: `chk-${runId}-${nodeId}-${timestamp}`,
      channel_values: state,
      channel_versions: {},
      versions_seen: {},
      pending_sends: [],
    };

    return Buffer.from(JSON.stringify(checkpointData));
  }

  /**
   * Deserializes a checkpoint from LangGraph-compatible format.
   */
  private deserializeCheckpoint(blob: Buffer): unknown {
    try {
      const data = JSON.parse(blob.toString());
      return data.channel_values || data;
    } catch {
      return {};
    }
  }
}
