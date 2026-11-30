import { describe, it, expect } from '@jest/globals';
import { normalizeAgents, upsertAgent, removeAgent } from './agent';

const agent = {
  id: 'coder',
  name: 'Coder',
  model: 'anthropic/claude-3.5-sonnet',
  temperature: 0.1,
  max_tokens: 8192,
  tool_allowlist: [],
  tool_blocklist: [],
  permission_rules: [],
};

describe('agent config helpers (FR-012, FR-013)', () => {
  it('keeps the agents list shape', () => {
    const agents = upsertAgent([], agent);
    expect(Array.isArray(agents)).toBe(true);
    expect(agents).toHaveLength(1);
  });

  it('normalizes a legacy dict-shaped agents section', () => {
    expect(normalizeAgents({ coder: agent })).toEqual([agent]);
    expect(normalizeAgents(undefined)).toEqual([]);
  });

  it('updates an existing agent without duplicating it', () => {
    const updated = upsertAgent([agent], { ...agent, name: 'Coder 2' });
    expect(updated).toHaveLength(1);
    expect(updated[0].name).toBe('Coder 2');
  });

  it('removes an agent by id', () => {
    expect(removeAgent([agent], 'coder')).toEqual([]);
  });
});
