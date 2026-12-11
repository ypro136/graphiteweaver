/** Wraps console methods so secrets are scrubbed before printing (dev mode only).

Intended for browser dev mode so developers never accidentally leak API keys,
tokens, or passwords through browser devtools console output. Production builds
are unaffected: the call site is gated on ``import.meta.env.DEV``.
*/

import { scrubSecrets } from './secrets';

const CONSOLE_METHODS = ['log', 'warn', 'error', 'info', 'debug'] as const;

let installed = false;

/**
 * Scrub secrets from every console call. Idempotent and safe to call multiple
 * times. Only effective in dev mode; production builds should not invoke this.
 */
export function setupConsoleSecretScrubbing(): void {
  if (installed || typeof console === 'undefined') {
    return;
  }
  installed = true;

  for (const method of CONSOLE_METHODS) {
    const original = console[method];
    if (typeof original !== 'function') {
      continue;
    }
    console[method] = ((...args: unknown[]): void => {
      original.apply(console, args.map(scrubSecrets));
    }) as unknown as Console[typeof method];
  }
}
