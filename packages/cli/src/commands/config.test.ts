import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as yaml from 'js-yaml';
import { createDaemonClient } from '../utils/daemon-client';
import { buildDefaultConfigYaml } from './config';

/**
 * Integration test for the config subcommands' backend contract (FR-013).
 * Exercises config:set, config:get and config:unset through the real daemon.
 */
describe('config subcommands integration', () => {
  let projectRoot: string;
  let client: ReturnType<typeof createDaemonClient>;

  beforeAll(async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-config-'));
    fs.mkdirSync(path.join(projectRoot, '.graphiteweaver'), { recursive: true });
    client = createDaemonClient({ projectRoot });
    await client.start();
  }, 30000);

  afterAll(async () => {
    if (client) {
      await client.stop();
    }
    if (projectRoot) {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  }, 30000);

  it('persists a set value and unsets it', async () => {
    const setResponse = await client.sendAndWait('config:set', {
      path: 'roles.coder',
      value: 'test-coder',
      projectRoot,
    });
    expect((setResponse.payload as { file?: string }).file).toContain(
      '.graphiteweaver/config.yaml'
    );

    const getResponse = await client.sendAndWait('config:get', {});
    const config = (getResponse.payload as { config: Record<string, unknown> }).config;
    expect((config.roles as Record<string, unknown>).coder).toBe('test-coder');

    const unsetResponse = await client.sendAndWait('config:unset', {
      path: 'roles.coder',
      projectRoot,
    });
    expect((unsetResponse.payload as { success?: boolean }).success).not.toBe(false);

    const yaml = fs.readFileSync(path.join(projectRoot, '.graphiteweaver', 'config.yaml'), 'utf8');
    expect(yaml).not.toContain('test-coder');
  }, 30000);

  it('validates the effective configuration', async () => {
    const response = await client.sendAndWait('config:validate', {});
    const payload = response.payload as { valid?: boolean; errors?: unknown[] };

    expect(payload.valid).toBe(true);
    expect(payload.errors).toEqual([]);
  }, 30000);

  it('builds a complete default config with all sections', async () => {
    const previous = process.env.GRAPHITEWEAVER_BUDGETS__MAX_STEPS_PER_TASK;
    process.env.GRAPHITEWEAVER_BUDGETS__MAX_STEPS_PER_TASK = '5';
    const text = await buildDefaultConfigYaml();
    if (previous === undefined) delete process.env.GRAPHITEWEAVER_BUDGETS__MAX_STEPS_PER_TASK;
    else process.env.GRAPHITEWEAVER_BUDGETS__MAX_STEPS_PER_TASK = previous;

    const parsed = yaml.load(text) as Record<string, unknown>;
    for (const section of ['permissions', 'execution', 'loopBreakers', 'history', 'hitl']) {
      expect(parsed).toHaveProperty(section);
    }
    const budgets = parsed.budgets as { max_steps_per_task?: number };
    expect(budgets.max_steps_per_task).toBe(60);
  }, 30000);
});
