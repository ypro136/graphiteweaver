import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import Database from 'better-sqlite3';
import { CheckpointManager } from '../src/engine/CheckpointManager';

/**
 * T648 / FR-009 / Constitution VIII: the TypeScript checkpoint reader must be
 * able to open a checkpoints.db created by the Python LangGraph backend, whose
 * checkpoints table has no `created_at` column (the timestamp lives in
 * metadata). Regression: previously this threw "no such column: created_at".
 */

function createLangGraphSchema(dbPath: string): void {
  const db = new Database(dbPath);
  db.exec(`
    CREATE TABLE checkpoints (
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
  db.exec(`
    CREATE TABLE checkpoint_blobs (
      thread_id TEXT NOT NULL,
      checkpoint_ns TEXT NOT NULL DEFAULT '',
      channel TEXT NOT NULL,
      version TEXT NOT NULL,
      type TEXT NOT NULL,
      blob BLOB,
      PRIMARY KEY (thread_id, checkpoint_ns, channel, version)
    )
  `);
  db.exec(`
    CREATE TABLE checkpoint_writes (
      thread_id TEXT NOT NULL,
      checkpoint_ns TEXT NOT NULL DEFAULT '',
      checkpoint_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      idx INTEGER NOT NULL,
      channel TEXT NOT NULL,
      type TEXT,
      blob BLOB,
      task_path TEXT NOT NULL DEFAULT '',
      PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
    )
  `);
  db.prepare(
    `INSERT INTO checkpoints (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, type, checkpoint, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'py-run',
    'graph-reasoner',
    'chk-python-1',
    null,
    'checkpoint',
    Buffer.from(JSON.stringify({ v: 1, channel_values: { completed_nodes: ['prompt-engineer'] } })),
    Buffer.from(
      JSON.stringify({
        graph_id: 'core-flow',
        node_id: 'reasoner',
        run_id: 'py-run',
        created_at: 1700000000000,
      })
    )
  );
  db.close();
}

describe('CheckpointManager LangGraph compatibility (FR-009, Constitution VIII)', () => {
  let projectRoot: string;

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-chk-'));
    fs.mkdirSync(path.join(projectRoot, '.graphiteweaver'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('opens a Python-created checkpoints.db without a created_at column', () => {
    const dbPath = path.join(projectRoot, '.graphiteweaver', 'checkpoints.db');
    createLangGraphSchema(dbPath);

    const manager = new CheckpointManager(projectRoot);

    // Must not throw "no such column: created_at".
    const checkpoints = manager.list('core-flow');
    expect(checkpoints).toHaveLength(1);
    expect(checkpoints[0].id).toBe('chk-python-1');
    expect(checkpoints[0].nodeId).toBe('reasoner');
    expect(checkpoints[0].createdAt).toBe(1700000000000);

    manager.close();
  });

  it('saves a checkpoint into a Python-created database', () => {
    const dbPath = path.join(projectRoot, '.graphiteweaver', 'checkpoints.db');
    createLangGraphSchema(dbPath);

    const manager = new CheckpointManager(projectRoot);
    const id = manager.save('ts-run', 'coder', { completed_nodes: [] }, 'core-flow');
    expect(id).toMatch(/^chk-ts-run-coder-/);

    const listed = manager.list('core-flow');
    expect(listed.some(c => c.id === id)).toBe(true);

    manager.close();
  });
});
