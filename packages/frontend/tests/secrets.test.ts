import { describe, it, expect } from 'vitest';
import { scrubSecrets, SECRET_PATTERNS } from '../src/utils/secrets';

describe('scrubSecrets (Constitution: Security)', () => {
  const sk = 'sk-' + 'a'.repeat(40);
  const gh = 'ghp_' + 'b'.repeat(40);

  it('scrubs sk- prefixed API keys from strings', () => {
    expect(scrubSecrets(`api_key=${sk}`)).toBe('api_key="***"');
    expect(scrubSecrets(sk)).toBe('sk-***');
    expect(scrubSecrets(`key=${sk}`)).not.toContain(sk);
  });

  it('scrubs GitHub tokens from strings', () => {
    expect(scrubSecrets(gh)).toBe('gh***');
    expect(scrubSecrets(`Bearer ${gh}`)).toBe('Bearer ***');
  });

  it('scrubs secrets nested in objects and arrays', () => {
    const input = {
      api_key: sk,
      auth: `Bearer ${gh}`,
      list: [sk, { password_hint: gh }],
    };
    const result = scrubSecrets(input);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(sk);
    expect(serialized).not.toContain(gh);
    expect(serialized).toContain('sk-***');
    expect(serialized).toContain('gh***');
  });

  it('does not mutate the input', () => {
    const input = { key: sk, nested: { token: gh } };
    scrubSecrets(input);
    expect(input.key).toBe(sk);
    expect((input.nested as { token: string }).token).toBe(gh);
  });

  it('leaves non-secret values untouched', () => {
    expect(scrubSecrets('hello world')).toBe('hello world');
    expect(scrubSecrets({ run_id: 'run-123', count: 5 })).toEqual({
      run_id: 'run-123',
      count: 5,
    });
    expect(scrubSecrets([1, 'two', null])).toEqual([1, 'two', null]);
  });

  it('exposes the same secret patterns as the backend', () => {
    expect(SECRET_PATTERNS.length).toBeGreaterThan(0);
    expect(SECRET_PATTERNS.some(([p]) => p.source.includes('sk-'))).toBe(true);
    expect(SECRET_PATTERNS.some(([p]) => p.source.includes('gh['))).toBe(true);
  });
});
