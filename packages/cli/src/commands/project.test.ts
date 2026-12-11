import { describe, it, expect, beforeAll, afterAll } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createDaemonClient } from '../utils/daemon-client';

/**
 * Integration test for project subcommands' backend contract (FR-012, SC-005).
 * Uses the real daemon and an isolated project directory.
 */
describe('project subcommands integration', () => {
  let workspace: string;
  let projectPath: string;
  let client: ReturnType<typeof createDaemonClient>;

  beforeAll(async () => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'graphiteweaver-project-'));
    projectPath = path.join(workspace, 'demo-project');
    client = createDaemonClient({ projectRoot: workspace });
    await client.start();
  }, 30000);

  afterAll(async () => {
    if (client) {
      await client.stop();
    }
    if (workspace) {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  }, 30000);

  it('creates the project at the requested path with a default graph', async () => {
    const response = await client.sendAndWait('project:create', {
      name: 'demo-project',
      path: projectPath,
      graphId: 'single-loop',
    });
    const payload = response.payload as {
      path?: string;
      graphId?: string;
      hasGraph?: boolean;
    };

    expect(payload.path).toBe(fs.realpathSync(projectPath));
    expect(payload.graphId).toBe('single-loop');
    expect(payload.hasGraph).toBe(true);

    const graphiteweaverDir = path.join(projectPath, '.graphiteweaver');
    expect(fs.existsSync(path.join(graphiteweaverDir, 'graph.json'))).toBe(true);
    expect(fs.existsSync(path.join(graphiteweaverDir, 'config.yaml'))).toBe(true);
    expect(fs.existsSync(path.join(graphiteweaverDir, 'skills'))).toBe(true);

    const graph = JSON.parse(fs.readFileSync(path.join(graphiteweaverDir, 'graph.json'), 'utf8'));
    expect(graph.id).toBe('single-loop');
    expect(graph.nodes.length).toBeGreaterThan(0);
  }, 30000);

  it('updates the default graph for the project', async () => {
    const response = await client.sendAndWait('project:graph', {
      path: projectPath,
      graphId: 'planner',
    });
    const payload = response.payload as { graphId?: string };

    expect(payload.graphId).toBe('planner');

    const graphiteweaverDir = path.join(projectPath, '.graphiteweaver');
    const metadata = JSON.parse(
      fs.readFileSync(path.join(graphiteweaverDir, 'project.json'), 'utf8')
    );
    expect(metadata.defaultGraph).toBe('planner');

    const graph = JSON.parse(fs.readFileSync(path.join(graphiteweaverDir, 'graph.json'), 'utf8'));
    expect(graph.id).toBe('planner');
  }, 30000);
});
