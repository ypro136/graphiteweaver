import { describe, it, expect } from 'vitest';
import { computeParallelMetadata } from '../src/utils/parallel-edges';
import type { Edge } from '@xyflow/react';

function edge(id: string, source = 'a', target = 'b', sh?: string, th?: string): Edge {
  return {
    id,
    source,
    target,
    sourceHandle: sh ?? undefined,
    targetHandle: th ?? undefined,
  } as Edge;
}

describe('computeParallelMetadata', () => {
  it('assigns offset 0 to a single edge', () => {
    const meta = computeParallelMetadata([edge('e1')]);
    expect(meta.get('e1')).toMatchObject({ index: 0, count: 1, offset: 0, bucket: 0 });
  });

  it('sorts by edge ID and assigns symmetric offsets', () => {
    const meta = computeParallelMetadata([
      edge('e-b'),
      edge('e-a'),
      edge('e-c'),
    ]);
    const offsets = ['e-a', 'e-b', 'e-c'].map(id => meta.get(id)!.offset);
    expect(offsets[0]).toBeLessThan(offsets[1]);
    expect(offsets[1]).toBe(0);
    expect(offsets[2]).toBeGreaterThan(offsets[1]);
    // Under the cap each offset is its own bucket.
    expect(meta.get('e-a')!.bucket).not.toBe(meta.get('e-b')!.bucket);
  });

  it('keeps group key stable across renders', () => {
    const meta = computeParallelMetadata([edge('e1', 'a', 'b', 'h1', 'h2')]);
    expect(meta.get('e1')!.groupKey).toBe('a|b|h1|h2');
  });

  it('caps the spread and shares buckets beyond the cap', () => {
    const edges = Array.from({ length: 20 }, (_, i) => edge(`e${i}`));
    const meta = computeParallelMetadata(edges);
    const buckets = new Set([...meta.values()].map(g => g.bucket));
    // More edges than distinct capped offsets => multiple edges share a bucket.
    expect(buckets.size).toBeLessThan(edges.length);
    // Offsets never exceed the cap.
    for (const g of meta.values()) {
      expect(Math.abs(g.offset)).toBeLessThanOrEqual(96);
    }
  });

  it('treats different handle pairs as separate groups', () => {
    const meta = computeParallelMetadata([
      edge('e1', 'a', 'b', 'h1', 'h2'),
      edge('e2', 'a', 'b', 'h1', 'h3'),
    ]);
    expect(meta.get('e1')!.groupKey).not.toBe(meta.get('e2')!.groupKey);
  });
});
