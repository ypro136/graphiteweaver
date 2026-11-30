import type { ID } from '../types/execution.js';

export function createId(prefix = 'id'): ID {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 10);
  return `${prefix}-${timestamp}-${random}` as ID;
}

export function createGraphId(): ID {
  return createId('graph');
}

export function createNodeId(): ID {
  return createId('node');
}

export function createEdgeId(): ID {
  return createId('edge');
}

export function createRunId(): ID {
  return createId('run');
}

export function createCheckpointId(): ID {
  return createId('chk');
}

export function createProjectId(): ID {
  return createId('proj');
}

export function createSkillId(): ID {
  return createId('skill');
}

export function createAgentId(): ID {
  return createId('agent');
}

export function isValidId(id: string): id is ID {
  return /^[a-z]+-[a-z0-9]+-[a-z0-9]+$/.test(id);
}

export function getIdPrefix(id: ID): string {
  return id.split('-')[0];
}

export function getIdTimestamp(id: ID): number {
  const parts = id.split('-');
  if (parts.length >= 2) {
    return parseInt(parts[1], 36);
  }
  return 0;
}
