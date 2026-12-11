/** Secret scrubbing for frontend console output (Constitution: Security).

Mirrors ``packages/backend/src/harness/utils/secrets.py`` so secrets are
scrubbed consistently across the frontend and backend.
*/

export const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/(api[_-]?key|apikey)["']?\s*[:=]\s*["']?([a-zA-Z0-9_-]{20,})/gi, '$1="***"'],
  [/(secret|password|token)["']?\s*[:=]\s*["']?([a-zA-Z0-9_-]{8,})/gi, '$1="***"'],
  [/(authorization|bearer)\s+([a-zA-Z0-9_-]{20,})/gi, '$1 ***'],
  [/sk-[a-zA-Z0-9]{32,}/g, 'sk-***'],
  [/gh[pousr]_[a-zA-Z0-9]{36,}/g, 'gh***'],
];

/**
 * Recursively scrub secrets from strings, objects, and arrays without
 * mutating the input. Non-secret values pass through unchanged.
 */
export function scrubSecrets(data: unknown): unknown {
  if (typeof data === 'string') {
    return _scrubString(data);
  }
  if (Array.isArray(data)) {
    return data.map(scrubSecrets);
  }
  if (data !== null && typeof data === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      result[key] = scrubSecrets(value);
    }
    return result;
  }
  return data;
}

function _scrubString(text: string): string {
  let result = text;
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}
