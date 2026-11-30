import { describe, it, expect, beforeEach } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';
import type { GraphDefinition, NodeType } from '@graphiteweaver/shared';
import { NODE_REGISTRY } from '@graphiteweaver/shared';
import { GraphValidator } from '../src/validation/GraphValidator';
import { Phase1Simulator } from '../src/simulation/Phase1Simulator';

const GRAPHS_DIR = path.resolve(__dirname, '../../../graphs');

function loadGraph(name: string): GraphDefinition {
  const file = path.join(GRAPHS_DIR, `${name}.json`);
  return JSON.parse(fs.readFileSync(file, 'utf-8')) as GraphDefinition;
}

function countNodeTypes(graph: GraphDefinition): Map<NodeType, number> {
  const counts = new Map<NodeType, number>();
  for (const node of graph.nodes) {
    counts.set(node.type, (counts.get(node.type) ?? 0) + 1);
  }
  return counts;
}

const MVP_NODE_TYPES = Object.keys(NODE_REGISTRY) as NodeType[];

const CORE_NODE_TYPES: NodeType[] = [
  'prompt-engineer',
  'planner',
  'reasoner',
  'coder',
  'verification',
  'file-getter',
  'user-interaction',
  'manipulate',
  'build-run',
  'task-planner',
  'subagent-spawner',
  'skill-loader',
  'memory-manager',
  'context-manager',
  'human-in-the-loop',
];

describe('Core Flow acceptance (FR-001, FR-006, FR-007, FR-008, SC-001, SC-002)', () => {
  let validator: GraphValidator;

  beforeEach(() => {
    validator = new GraphValidator();
  });

  it('defines the 15 MVP node types plus the retained converters and new nodes', () => {
    for (const type of CORE_NODE_TYPES) {
      expect(MVP_NODE_TYPES).toContain(type);
    }
    expect(MVP_NODE_TYPES).not.toContain('string-to-number');
    expect(MVP_NODE_TYPES).not.toContain('number-to-string');
    expect(MVP_NODE_TYPES).not.toContain('array-to-object');
    expect(MVP_NODE_TYPES).toEqual(expect.arrayContaining(['text-input', 'text-append', 'array-fanout']));
  });

  it('core-flow contains the five core node types and validates cleanly', () => {
    const graph = loadGraph('core-flow');
    const counts = countNodeTypes(graph);

    for (const type of [
      'prompt-engineer',
      'planner',
      'reasoner',
      'coder',
      'verification',
    ] as NodeType[]) {
      expect(counts.get(type)).toBe(1);
    }

    const result = validator.validateGraph(graph);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('extended-flow uses each of the 15 MVP node types exactly once', () => {
    const graph = loadGraph('extended-flow');
    const counts = countNodeTypes(graph);

    expect(graph.nodes).toHaveLength(15);
    for (const type of CORE_NODE_TYPES) {
      expect(counts.get(type)).toBe(1);
    }
  });

  it('extended-flow validates without errors or orphan nodes', () => {
    const graph = loadGraph('extended-flow');
    const result = validator.validateGraph(graph);

    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('every node type in extended-flow has a phase 1 simulator', () => {
    const simulator = new Phase1Simulator();
    const graph = loadGraph('extended-flow');

    expect(simulator.getRegisteredTypes().sort()).toEqual([...MVP_NODE_TYPES].sort());
    for (const node of graph.nodes) {
      expect(simulator.hasSimulator(node.type)).toBe(true);
    }
  });

  it('simulates every node in extended-flow without throwing', () => {
    const simulator = new Phase1Simulator();
    const graph = loadGraph('extended-flow');

    for (const node of graph.nodes) {
      const result = simulator.simulateNode(node.type, {}, node.config);
      expect(typeof result.logMessage).toBe('string');
      expect(result.logMessage.length).toBeGreaterThan(0);
      expect(result.outputValues).toBeDefined();
    }
  });
});
