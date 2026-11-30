import { describe, it, expect, afterEach } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { isProcessRunning, readPid } from './daemon';

describe('daemon lifecycle helpers (FR-012, T695)', () => {
  const previous = process.env.GRAPHITEWEAVER_PID_FILE;

  afterEach(() => {
    if (previous === undefined) delete process.env.GRAPHITEWEAVER_PID_FILE;
    else process.env.GRAPHITEWEAVER_PID_FILE = previous;
  });

  it('reads a PID file and detects the live process', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-pid-'));
    const pidFile = path.join(dir, 'backend.pid');
    process.env.GRAPHITEWEAVER_PID_FILE = pidFile;
    fs.writeFileSync(pidFile, String(process.pid));

    expect(await readPid()).toBe(process.pid);
    expect(isProcessRunning(process.pid)).toBe(true);
    expect(isProcessRunning(999999)).toBe(false);
  });

  it('returns undefined for a missing or invalid PID file', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-pid-'));
    process.env.GRAPHITEWEAVER_PID_FILE = path.join(dir, 'missing.pid');
    expect(await readPid()).toBeUndefined();

    fs.writeFileSync(process.env.GRAPHITEWEAVER_PID_FILE, 'not-a-pid');
    expect(await readPid()).toBeUndefined();
  });
});
