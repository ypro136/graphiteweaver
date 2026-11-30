import { describe, it, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';

const SRC_DIR = path.resolve(__dirname, '../src');

function sourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...sourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

/**
 * The renderer must never import the Node-only graph-executor entry points.
 * `@graphiteweaver/graph-executor/engine` (and the root barrel) pulls in
 * CheckpointManager -> better-sqlite3, which produces a blank window in the
 * Electron renderer/browser because the native module cannot be loaded there.
 */
describe('renderer bundle safety', () => {
  it('does not import the node-only graph-executor barrels', () => {
    const offenders = sourceFiles(SRC_DIR).filter(file => {
      const text = fs.readFileSync(file, 'utf8');
      return (
        /from\s+['"]@graphiteweaver\/graph-executor\/engine['"]/.test(text) ||
        /from\s+['"]@graphiteweaver\/graph-executor['"]/.test(text) ||
        /import\(\s*['"]@graphiteweaver\/graph-executor\/(engine)?['"]\s*\)/.test(text)
      );
    });
    expect(offenders).toEqual([]);
  });

  it('does not import better-sqlite3 directly', () => {
    const offenders = sourceFiles(SRC_DIR).filter(file =>
      /better-sqlite3/.test(fs.readFileSync(file, 'utf8'))
    );
    expect(offenders).toEqual([]);
  });
});
