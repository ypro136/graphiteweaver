/** Electron renderer shim for fs (requires nodeIntegration). */
const nodeRequire = (globalThis as unknown as { require?: (id: string) => unknown }).require;

function nodeFs(): Record<string, (...args: any[]) => any> {
  if (!nodeRequire) {
    throw new Error('fs is only available in the desktop shell');
  }
  return nodeRequire('fs') as Record<string, (...args: any[]) => any>;
}

export function existsSync(path: string): boolean {
  if (!nodeRequire) return false;
  return (nodeRequire('fs') as { existsSync: (p: string) => boolean }).existsSync(path);
}

export function mkdirSync(...args: any[]): any {
  return nodeFs().mkdirSync(...args);
}

export function statSync(...args: any[]): any {
  return nodeFs().statSync(...args);
}

export function renameSync(...args: any[]): any {
  return nodeFs().renameSync(...args);
}

export function appendFileSync(...args: any[]): any {
  return nodeFs().appendFileSync(...args);
}
