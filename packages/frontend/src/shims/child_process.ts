/** Electron renderer shim for child_process (requires nodeIntegration). */
const nodeRequire = (globalThis as unknown as { require?: (id: string) => unknown }).require;

export function spawn(...args: unknown[]): unknown {
  if (!nodeRequire) {
    throw new Error('child_process is only available in the desktop shell');
  }
  return (nodeRequire('child_process') as { spawn: (...a: unknown[]) => unknown }).spawn(...args);
}
