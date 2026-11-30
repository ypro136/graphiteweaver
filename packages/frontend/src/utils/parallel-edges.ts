import type { Edge } from '@xyflow/react';

export interface ParallelGroup {
  groupKey: string;
  index: number;
  count: number;
  offset: number;
  bucket: number;
}

/** Perpendicular step between adjacent parallel paths (px). */
const STEP = 24;
/** Maximum absolute offset before edges share a bucket (px). */
const MAX_OFFSET = 96;

/**
 * Compute stable parallel-routing metadata for every edge.
 *
 * Edges are grouped by `(source, target, sourceHandle, targetHandle)`, sorted by
 * edge ID for stability, and assigned a perpendicular offset. The spread is
 * capped; edges beyond the cap share an offset bucket so dense graphs remain
 * usable and click-cycling can select among them.
 */
export function computeParallelMetadata(edges: Edge[]): Map<string, ParallelGroup> {
  const byKey = new Map<string, Edge[]>();
  for (const edge of edges) {
    const key = `${edge.source}|${edge.target}|${edge.sourceHandle ?? ''}|${edge.targetHandle ?? ''}`;
    const group = byKey.get(key);
    if (group) group.push(edge);
    else byKey.set(key, [edge]);
  }

  const result = new Map<string, ParallelGroup>();
  for (const groupEdges of byKey.values()) {
    const sorted = groupEdges.slice().sort((a, b) => a.id.localeCompare(b.id));
    const count = sorted.length;
    const half = (count - 1) / 2;
    const offsetToBucket = new Map<number, number>();
    let nextBucket = 0;

    for (let i = 0; i < count; i++) {
      let offset = (i - half) * STEP;
      offset = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, offset));
      let bucket = offsetToBucket.get(offset);
      if (bucket === undefined) {
        bucket = nextBucket++;
        offsetToBucket.set(offset, bucket);
      }
      result.set(sorted[i].id, {
        groupKey: '',
        index: i,
        count,
        offset,
        bucket,
      } as ParallelGroup);
    }
    // Backfill the group key on every entry in this group.
    const groupKey = `${sorted[0].source}|${sorted[0].target}|${sorted[0].sourceHandle ?? ''}|${sorted[0].targetHandle ?? ''}`;
    for (const edge of sorted) {
      const entry = result.get(edge.id);
      if (entry) entry.groupKey = groupKey;
    }
  }
  return result;
}
