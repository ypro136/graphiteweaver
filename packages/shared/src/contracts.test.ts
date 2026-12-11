/** Contract schema validation against the implementation (FR-016, T664). */

import { describe, it, expect } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';
import { ProtocolMessageTypeValues } from './types/protocol.js';
import { EXPLICIT_TRIO_NODE_TYPES, NODE_CAN_FAIL, NODE_PORTS } from './types/nodes.js';
import { NODE_REGISTRY } from './constants/node-types.js';

function readSchema(name: string): object {
  const file = path.join(__dirname, 'schemas', name);
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}

const GRAPHS_DIR = path.resolve(__dirname, '../../../graphs');

describe('FR-046 failure declaration contract', () => {
  it('derives registry canFail and condition ports from one declaration', () => {
    for (const definition of Object.values(NODE_REGISTRY)) {
      const type = definition.type;
      expect(definition.canFail).toBe(NODE_CAN_FAIL[type]);

      const outputs = NODE_PORTS[type].outputs;
      const ids = outputs.map(port => port.id);
      const hasDerivedVariants = ids.some(id => id.endsWith('_success'));
      const hasExplicitTrio = ids.includes('success') && ids.includes('failure');

      if (!definition.canFail) {
        expect(hasDerivedVariants).toBe(false);
        expect(hasExplicitTrio).toBe(false);
        continue;
      }

      if (EXPLICIT_TRIO_NODE_TYPES.includes(type)) {
        expect(hasExplicitTrio).toBe(true);
        expect(ids).toContain('always');
        expect(hasDerivedVariants).toBe(false);
        expect(ids.some(id => id.endsWith('_failure'))).toBe(false);
      } else {
        expect(hasDerivedVariants).toBe(true);
        expect(ids.some(id => id.endsWith('_failure'))).toBe(true);
        expect(ids.some(id => id.endsWith('_always'))).toBe(true);
        for (const port of outputs) {
          if (port.id.endsWith('_failure')) {
            expect(port.type).toBe('error');
          }
        }
      }
    }
  });
});

describe('protocol-messages.json contract', () => {
  it('lists exactly the protocol message types the implementation uses', () => {
    const schema = readSchema('protocol-messages.json');
    const contractTypes = [...schema.properties.type.enum].sort();
    const actualTypes = Object.values(ProtocolMessageTypeValues).sort();

    expect(contractTypes).toEqual(actualTypes);
    expect(new Set(actualTypes).size).toBe(actualTypes.length);
  });
});

describe('graph-schema.json contract', () => {
  const schema = readSchema('graph-schema.json');
  const builtInGraphs = fs
    .readdirSync(GRAPHS_DIR)
    .filter(file => file.endsWith('.json'))
    // Exclude migration test graphs which intentionally use string version for testing
    .filter(file => file !== 'test-v1-graph.json' && file !== 'test-hitl.json');

  it('declares the top-level fields used by every built-in graph', () => {
    for (const required of schema.required as string[]) {
      expect(schema.properties).toHaveProperty(required);
    }
    expect(schema.properties).toHaveProperty('versionHistory');

    for (const file of builtInGraphs) {
      const graph = JSON.parse(fs.readFileSync(path.join(GRAPHS_DIR, file), 'utf-8'));
      for (const required of schema.required as string[]) {
        expect(graph).toHaveProperty(required);
      }
      expect(typeof graph.version).toBe('number');
      expect(Array.isArray(graph.nodes)).toBe(true);
      expect(Array.isArray(graph.edges)).toBe(true);
    }
  });

  it('matches node and edge required fields and condition values', () => {
    const nodeRequired: string[] = schema.definitions.node.required;
    const edgeRequired: string[] = schema.definitions.edge.required;
    const conditions: string[] = schema.definitions.edge.properties.condition.enum;

    expect(conditions.sort()).toEqual(['always', 'failure', 'retry', 'success']);

    for (const file of builtInGraphs) {
      const graph = JSON.parse(fs.readFileSync(path.join(GRAPHS_DIR, file), 'utf-8'));
      for (const node of graph.nodes) {
        for (const field of nodeRequired) expect(node).toHaveProperty(field);
      }
      for (const edge of graph.edges) {
        for (const field of edgeRequired) expect(edge).toHaveProperty(field);
        if (edge.condition) expect(conditions).toContain(edge.condition);
      }
    }
  });
});

describe('config-schema.json contract', () => {
  const schema = readSchema('config-schema.json');

  it('defines the execution, loop breakers, history and HITL sections', () => {
    for (const section of ['execution', 'loopBreakers', 'history', 'hitl', 'permissions']) {
      expect(schema.properties).toHaveProperty(section);
    }
    expect(schema.definitions.loop_breakers.properties.max_retries.default).toBe(3);
    expect(schema.definitions.execution.properties.max_parallel_nodes.default).toBe(4);
    expect(schema.definitions.history.properties.keep_recent.default).toBe(24);
    expect(schema.definitions.hitl.properties.timeout_seconds.default).toBe(300);
  });
});

describe('cli-commands.json contract', () => {
  const schema = readSchema('cli-commands.json');

  it('lists every implemented command group', () => {
    const names = schema.properties.commands.map((command: { name: string }) => command.name);
    expect(names.sort()).toEqual(
      [
        'agent',
        'checkpoint',
        'config',
        'daemon',
        'doctor',
        'graph',
        'project',
        'repl',
        'run',
        'run:report',
        'skill',
        'version',
      ].sort()
    );
  });
});
