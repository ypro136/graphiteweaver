import type { FileOperation } from '@graphiteweaver/shared';

/**
 * HistoryFolder implements history folding per FR-022:
 * - KEEP_RECENT=24 (configurable): Keep the most recent N entries uncompressed
 * - CONDENSE_EVERY=16 (configurable): Compress history every N entries
 */

export interface HistoryEntry {
  id: string;
  timestamp: number;
  nodeId: string;
  nodeType: string;
  type: 'log' | 'fileOp' | 'checkpoint' | 'state';
  content: string;
  compressed: boolean;
  compressedContent?: string;
  metadata?: Record<string, unknown>;
}

export interface HistoryFolderConfig {
  keepRecent: number;
  condenseEvery: number;
  compressionRatio: number; // Target compression ratio (0.4 = 40% of original)
}

export interface HistoryStats {
  totalEntries: number;
  recentEntries: number;
  compressedEntries: number;
  totalSizeBytes: number;
  compressedSizeBytes: number;
  compressionRatio: number;
}

export class HistoryFolder {
  private config: HistoryFolderConfig;
  private entries: HistoryEntry[] = [];
  private entryCounter: number = 0;

  constructor(config?: Partial<HistoryFolderConfig>) {
    this.config = {
      keepRecent: config?.keepRecent ?? 24,
      condenseEvery: config?.condenseEvery ?? 16,
      compressionRatio: config?.compressionRatio ?? 0.4,
    };
  }

  /**
   * Adds a log entry to history.
   */
  addLogEntry(
    nodeId: string,
    nodeType: string,
    message: string,
    metadata?: Record<string, unknown>
  ): void {
    this.addEntry({
      type: 'log',
      nodeId,
      nodeType,
      content: message,
      compressed: false,
      metadata,
    });
  }

  /**
   * Adds a file operation to history.
   */
  addFileOperation(op: FileOperation): void {
    this.addEntry({
      type: 'fileOp',
      nodeId: op.nodeId,
      nodeType: 'file-operation',
      content: `${op.operation} ${op.path}${op.success ? '' : ` (failed: ${op.error})`}`,
      compressed: false,
      metadata: { operation: op.operation, path: op.path, success: op.success },
    });
  }

  /**
   * Adds a checkpoint entry to history.
   */
  addCheckpoint(checkpointId: string, nodeId: string, nodeType: string): void {
    this.addEntry({
      type: 'checkpoint',
      nodeId,
      nodeType,
      content: `Checkpoint saved: ${checkpointId}`,
      compressed: false,
      metadata: { checkpointId },
    });
  }

  /**
   * Adds a state snapshot entry to history.
   */
  addStateSnapshot(nodeId: string, nodeType: string, state: unknown): void {
    this.addEntry({
      type: 'state',
      nodeId,
      nodeType,
      content: JSON.stringify(state),
      compressed: false,
      metadata: { snapshot: true },
    });
  }

  private addEntry(entry: Omit<HistoryEntry, 'id' | 'timestamp'>): void {
    this.entryCounter++;
    this.entries.push({
      ...entry,
      id: `hist-${Date.now()}-${this.entryCounter}`,
      timestamp: Date.now(),
      compressed: false,
    });

    // Check if we need to condense
    this.maybeCondense();
  }

  /**
   * Condenses history if threshold reached.
   * Keeps KEEP_RECENT entries uncompressed, compresses older ones.
   */
  private maybeCondense(): void {
    const uncompressedCount = this.entries.filter(e => !e.compressed).length;

    if (uncompressedCount >= this.config.condenseEvery) {
      this.condense();
    }
  }

  /**
   * Performs history condensation: compresses older entries.
   */
  condense(): number {
    // Sort by timestamp (oldest first)
    const sortedEntries = [...this.entries].sort((a, b) => a.timestamp - b.timestamp);

    // Determine which entries to compress (older than keepRecent)
    const olderEntries = sortedEntries.slice(0, -this.config.keepRecent);

    let compressedCount = 0;

    for (const entry of olderEntries) {
      if (!entry.compressed) {
        const compressedContent = this.compressEntry(entry.content);
        entry.compressed = true;
        entry.compressedContent = compressedContent;
        compressedCount++;
      }
    }

    // Rebuild entries array maintaining original order
    const entryMap = new Map(this.entries.map(e => [e.id, e]));
    for (const entry of sortedEntries) {
      entryMap.set(entry.id, entry);
    }
    this.entries = Array.from(entryMap.values()).sort((a, b) => a.timestamp - b.timestamp);

    return compressedCount;
  }

  /**
   * Compresses a single entry's content.
   * In Phase 1, uses simple truncation. Phase 2+ could use LLM summarization.
   */
  private compressEntry(content: string): string {
    const targetLength = Math.max(100, Math.floor(content.length * this.config.compressionRatio));

    if (content.length <= targetLength) {
      return content;
    }

    // Keep first and last portions, truncate middle
    const keepStart = Math.floor(targetLength * 0.6);
    const keepEnd = targetLength - keepStart - 20; // 20 chars for "...[condensed]..."

    return content.slice(0, keepStart) + '...[condensed]...' + content.slice(-keepEnd);
  }

  /**
   * Gets history entries, optionally decompressing compressed ones.
   */
  getEntries(decompress = false): HistoryEntry[] {
    if (!decompress) {
      return [...this.entries];
    }

    return this.entries.map(entry => {
      if (entry.compressed && entry.compressedContent) {
        return {
          ...entry,
          content: entry.compressedContent,
          compressed: false,
        };
      }
      return entry;
    });
  }

  /**
   * Gets history for a specific node.
   */
  getEntriesForNode(nodeId: string, decompress = false): HistoryEntry[] {
    return this.getEntries(decompress).filter(e => e.nodeId === nodeId);
  }

  /**
   * Gets recent uncompressed entries (for context injection).
   */
  getRecentContext(maxEntries?: number): HistoryEntry[] {
    const recent = this.entries
      .filter(e => !e.compressed)
      .slice(-(maxEntries ?? this.config.keepRecent));

    return recent;
  }

  /**
   * Gets statistics about history state.
   */
  getStats(): HistoryStats {
    const totalEntries = this.entries.length;
    const recentEntries = this.entries.filter(e => !e.compressed).length;
    const compressedEntries = this.entries.filter(e => e.compressed).length;

    const totalSizeBytes = this.entries.reduce(
      (sum, e) => sum + Buffer.byteLength(e.content, 'utf8'),
      0
    );

    const compressedSizeBytes = this.entries.reduce((sum, e) => {
      if (e.compressed && e.compressedContent) {
        return sum + Buffer.byteLength(e.compressedContent, 'utf8');
      }
      return sum + Buffer.byteLength(e.content, 'utf8');
    }, 0);

    return {
      totalEntries,
      recentEntries,
      compressedEntries,
      totalSizeBytes,
      compressedSizeBytes,
      compressionRatio: totalSizeBytes > 0 ? compressedSizeBytes / totalSizeBytes : 1,
    };
  }

  /**
   * Exports history for persistence.
   */
  export(): string {
    return JSON.stringify(this.entries, null, 2);
  }

  /**
   * Imports history from persistence.
   */
  import(json: string): void {
    this.entries = JSON.parse(json);
  }

  /**
   * Resets history.
   */
  reset(): void {
    this.entries = [];
    this.entryCounter = 0;
  }
}
