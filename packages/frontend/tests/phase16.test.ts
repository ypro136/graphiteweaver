import { describe, it, expect, beforeEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';
import type { GraphDefinition } from '@graphiteweaver/shared';
import { useGraphStore } from '../src/stores/graphStore';
import { hydrateProjectFromEnv, useProjectStore } from '../src/stores/projectStore';
import { useToastStore } from '../src/stores/toastStore';
import { graphService } from '../src/services/graph';

function invalidGraph(): GraphDefinition {
  return {
    id: 'invalid',
    name: 'Invalid',
    version: 3,
    nodes: [
      {
        id: 'a',
        type: 'reasoner',
        position: { x: 0, y: 0 },
        config: {},
        dependsOn: ['b'],
      },
      {
        id: 'b',
        type: 'reasoner',
        position: { x: 0, y: 0 },
        config: {},
        dependsOn: ['a'],
      },
    ],
    edges: [],
    metadata: { entryPoints: ['a'], globalConfig: {} },
    createdAt: 0,
    updatedAt: 0,
  } as GraphDefinition;
}

describe('load/save validation (FR-017, T673/T679)', () => {
  beforeEach(() => {
    useToastStore.setState({ toasts: [] });
  });

  it('surfaces validation errors when loading an invalid graph', () => {
    useGraphStore.getState().loadGraph(invalidGraph());

    const toasts = useToastStore.getState().toasts;
    expect(toasts.some(toast => /validation failed/i.test(toast.message))).toBe(true);
  });

  it('refuses to persist an invalid graph to a project', async () => {
    await expect(graphService.saveToProject(invalidGraph(), '/tmp/graphiteweaver-project')).rejects.toThrow(
      /validation failed/i
    );
  });
});

describe('Electron shell runtime (FR-005, T665)', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

  it('configures a Node-enabled window that loads the built editor', () => {
    const main = fs.readFileSync(path.join(root, 'electron', 'main.cjs'), 'utf-8');
    expect(main).toContain('nodeIntegration: true');
    expect(main).toContain("'dist', 'index.html'");
    expect(main).toContain('GRAPHITEWEAVER_BACKEND_PATH');
    expect(main).toContain('GRAPHITEWEAVER_PROJECT_ROOT');
  });

  it('builds a relative bundle and shims node built-ins', () => {
    const vite = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf-8');
    expect(vite).toContain("base: './'");
    expect(vite).toContain('src/shims/child_process.ts');
    expect(vite).toContain('src/shims/events.ts');
    expect(vite).toContain('src/shims/fs.ts');
  });

  it('exposes desktop scripts', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8'));
    expect(pkg.scripts.electron).toContain('electron/main.cjs');
    expect(pkg.scripts.desktop).toContain('electron');
    expect(pkg.devDependencies.electron).toBeDefined();
  });
});


describe('desktop project hydration (T702)', () => {
  it('sets the active project from GRAPHITEWEAVER_PROJECT_ROOT', () => {
    useProjectStore.setState({ currentProject: null });
    hydrateProjectFromEnv({ GRAPHITEWEAVER_PROJECT_ROOT: '/tmp/example-project' });
    const project = useProjectStore.getState().currentProject;
    expect(project?.path).toBe('/tmp/example-project');
    expect(project?.name).toBe('example-project');
  });

  it('falls back to the explicit desktop shell argument', () => {
    useProjectStore.setState({ currentProject: null });
    hydrateProjectFromEnv({}, [
      'electron',
      '--graphiteweaver-project-root=/tmp/from-argument',
    ]);
    expect(useProjectStore.getState().currentProject?.path).toBe('/tmp/from-argument');
  });

  it('does nothing without the environment variable or argument', () => {
    useProjectStore.setState({ currentProject: null });
    hydrateProjectFromEnv({}, []);
    expect(useProjectStore.getState().currentProject).toBeNull();
  });
});
