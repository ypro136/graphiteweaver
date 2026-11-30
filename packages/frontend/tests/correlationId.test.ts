import { describe, it, expect } from 'vitest';
import type { ProtocolMessage } from '@graphiteweaver/shared';
import { resolveCorrelationId } from '../src/services/daemonClient.node';

function message(partial: Partial<ProtocolMessage>): ProtocolMessage {
  return { type: 'health:status', payload: {}, ...partial } as ProtocolMessage;
}

describe('daemon client correlation IDs (FR-005, FR-012, T661)', () => {
  it('uses an echoed requestId', () => {
    expect(resolveCorrelationId(message({ requestId: 'req-42-123' }))).toBe('req-42-123');
  });

  it('accepts a payload id that matches the req-* pattern', () => {
    expect(resolveCorrelationId(message({ payload: { id: 'req-7-999' } }))).toBe('req-7-999');
  });

  it('never treats a domain object id as a correlation id', () => {
    expect(resolveCorrelationId(message({ payload: { id: 'chk-abc-123' } }))).toBeUndefined();
    expect(resolveCorrelationId(message({ payload: { id: 'core-flow' } }))).toBeUndefined();
    expect(resolveCorrelationId(message({ payload: { id: 123 } }))).toBeUndefined();
  });

  it('returns undefined when there is no correlation id', () => {
    expect(resolveCorrelationId(message({}))).toBeUndefined();
  });
});
