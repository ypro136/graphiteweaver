import { describe, it, expect } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ensureProjectHarness, ensureGlobalConfig } from './doctor';

describe('doctor fixes (FR-012, T686)', () => {
  it('creates a project .graphiteweaver structure with an owner-only config', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-doctor-'));
    try {
      await ensureProjectHarness(root);
      const configPath = path.join(root, '.graphiteweaver', 'config.yaml');
      expect(fs.existsSync(configPath)).toBe(true);
      expect(fs.statSync(configPath).mode & 0o777).toBe(0o600);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('creates a global config with owner-only permissions', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-doctor-global-'));
    try {
      const configPath = path.join(root, 'harness', 'config.yaml');
      await ensureGlobalConfig(configPath);
      expect(fs.statSync(configPath).mode & 0o777).toBe(0o600);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
