import { describe, it, expect } from 'vitest';
import { buildFragment, pasteFragment } from '../src/utils/clipboard';
import type { Node, Edge } from '@xyflow/react';

function node(id: string, type = 'prompt-engineer', x = 0, y = 0): Node {
  return {
    id,
    type,
    position: { x, y },
    data: { label: id, dependsOn: [] },
  } as unknown as Node;
}

function conn(
  id: string,
  source: string,
  target: string,
  sh?: string,
  th?: string,
): Edge {
  return {
    id,
    source,
    target,
    sourceHandle: sh ?? undefined,
    targetHandle: th ?? undefined,
  } as unknown as Edge;
}

describe('buildFragment', () => {
  it('captures selected nodes and fully-contained connections only', () => {
    const nodes = [node('n1'), node('n2'), node('n3')];
    const edges = [conn('e1', 'n1', 'n2'), conn('e2', 'n2', 'n3'), conn('e3', 'n1', 'n3')];
    const fragment = buildFragment([nodes[0], nodes[1]], edges, 'graph-1');
    expect(fragment.counts.nodes).toBe(2);
    expect(fragment.counts.edges).toBe(1); // only e1 has both endpoints
    expect(fragment.counts.droppedEdges).toBe(2);
    expect(fragment.version).toBe(1);
    expect(fragment.origin).toEqual({ x: 0, y: 0 });
  });

  it('computes the fragment origin as the top-left of copied nodes', () => {
    const nodes = [node('n1', 'prompt-engineer', 100, 200), node('n2', 'planner', 130, 170)];
    const fragment = buildFragment(nodes, [], 'graph-1');
    expect(fragment.origin).toEqual({ x: 100, y: 170 });
  });
});

describe('pasteFragment', () => {
  it('creates new IDs and offsets the fragment', () => {
    const fragment = buildFragment([node('n1')], [], 'graph-1');
    const known = new Set(['prompt-engineer']);
    const result = pasteFragment(fragment, known);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].id).not.toBe('n1');
    expect(result.nodes[0].position.x).toBeGreaterThan(0);
    expect(result.nodes[0].position.y).toBeGreaterThan(0);
  });

  it('repairs pasted verification configs and reports the repair', () => {
    const verification = {
      id: 'v1',
      type: 'verification',
      position: { x: 0, y: 0 },
      data: {
        label: 'Verification',
        question: {
          id: 'q',
          prompt: 'Check?',
          options: [
            { id: 'confidence', label: 'Reserved' },
            { id: 'option-ok', label: 'Real' },
          ],
        },
        correctOptionId: 'missing',
        threshold: 9,
        minConfidence: 500,
      },
    } as unknown as Node;
    const fragment = buildFragment([verification], [], 'graph-1');
    const result = pasteFragment(fragment, new Set(['verification']));
    const data = result.nodes[0].data as {
      question: { options: Array<{ id: string }> };
      correctOptionId?: string;
      threshold: number;
      minConfidence: number;
      dynamicPorts?: { outputs?: Array<{ id: string }> };
    };
    expect(data.question.options.length).toBeGreaterThanOrEqual(2);
    expect(data.question.options.some(option => option.id === 'confidence')).toBe(false);
    expect(new Set(data.question.options.map(option => option.id)).size).toBe(
      data.question.options.length
    );
    expect(data.correctOptionId).toBeUndefined();
    expect(data.threshold).toBe(0.5);
    expect(data.minConfidence).toBe(0);
    expect(data.dynamicPorts?.outputs?.length).toBe(data.question.options.length);
    expect(result.skipped.some(entry => entry.reason.includes('Verification config repaired'))).toBe(
      true
    );
  });

  it('remaps endpoints and drops references to uncopied nodes', () => {
    const nodes = [node('n1'), node('n2')];
    nodes[0].data = { ...nodes[0].data, dependsOn: ['n2'] };
    const edges = [conn('e1', 'n1', 'n2')];
    const fragment = buildFragment([nodes[0]], edges, 'graph-1');
    expect(fragment.counts.nodes).toBe(1);
    expect(fragment.counts.droppedReferences).toBe(1);
    const known = new Set(['prompt-engineer']);
    const result = pasteFragment(fragment, known);
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].data.dependsOn).toBeFalsy(); // dropped reference removed
    expect(result.counts.droppedReferences).toBe(1);
    expect(result.skipped.some(s => s.reason === 'Dropped external reference')).toBe(true);
  });

  it('skips unknown node types', () => {
    const fragment = buildFragment([node('n1', 'not-a-real-type')], [], 'graph-1');
    const known = new Set(['prompt-engineer']);
    const result = pasteFragment(fragment, known);
    expect(result.nodes).toHaveLength(0);
    expect(result.skipped.some(s => s.reason === 'Unknown node type')).toBe(true);
  });
});
