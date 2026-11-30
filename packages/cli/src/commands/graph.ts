import { Command } from 'commander';
import { spawn, spawnSync } from 'child_process';
import { existsSync } from 'fs';
import { createDaemonClient } from '../utils/daemon-client.js';
import { resolveProjectRoot } from '../utils/project-resolver.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import type { GraphDefinition } from '@graphiteweaver/shared';

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const GRAPHS_DIR = path.join(REPO_ROOT, 'graphs');

/** Check that the Electron desktop runtime is installed. */
export function desktopRuntimeAvailable(root: string = REPO_ROOT): boolean {
  return (
    existsSync(path.join(root, 'node_modules', 'electron')) &&
    existsSync(path.join(root, 'node_modules', 'electron', 'dist'))
  );
}

/** Remap node/edge ids, including edge endpoints and entry points. */
export function remapTemplateGraph(template: GraphDefinition, suffix: string): GraphDefinition {
  const idMap = new Map(template.nodes.map(node => [node.id, `${node.id}-${suffix}`]));
  return {
    ...template,
    id: `${template.id}-${suffix}`,
    nodes: template.nodes.map(node => ({ ...node, id: idMap.get(node.id) as string })),
    edges: template.edges.map(edge => ({
      ...edge,
      id: `${edge.id}-${suffix}`,
      source: idMap.get(edge.source) ?? edge.source,
      target: idMap.get(edge.target) ?? edge.target,
    })),
    metadata: template.metadata
      ? {
          ...template.metadata,
          entryPoints: (template.metadata.entryPoints ?? []).map(
            entry => idMap.get(entry) ?? entry
          ),
        }
      : template.metadata,
  };
}

function starterGraph(id: string, name: string): GraphDefinition {
  return {
    id,
    name,
    description: 'Starter graph created by the CLI',
    version: 3,
    nodes: [
      {
        id: 'prompt-engineer',
        type: 'prompt-engineer',
        position: { x: 100, y: 100 },
        config: { description: 'Clarifies user intent through Q&A' },
        label: 'Prompt Engineer',
      },
    ],
    edges: [],
    viewport: { x: 0, y: 0, zoom: 1 },
    metadata: {
      author: 'Harness CLI',
      tags: ['cli-created'],
      entryPoints: ['prompt-engineer'],
      globalConfig: {},
      versionHistory: [],
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  } as GraphDefinition;
}

async function saveGraphViaDaemon(
  projectRoot: string,
  graph: GraphDefinition
): Promise<{ success: boolean; error?: string; path?: string }> {
  const client = createDaemonClient({ projectRoot });
  await client.start();
  try {
    const response = await client.sendAndWait<{ path?: string }>('graph:save', {
      graph,
      projectRoot,
    });
    return { success: true, path: (response.payload as { path?: string })?.path };
  } catch (error) {
    return { success: false, error: (error as Error).message };
  } finally {
    await client.stop();
  }
}

export const graphCommand = new Command('graph')
  .description('Graph management')
  .addCommand(
    new Command('list')
      .description('List available graphs')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          // For list, we check built-in graphs and project graph
          const graphsDir = path.join(process.cwd(), 'graphs');
          const builtinGraphs: string[] = [];

          try {
            const files = await fs.readdir(graphsDir);
            for (const file of files) {
              if (file.endsWith('.json')) {
                builtinGraphs.push(file.replace('.json', ''));
              }
            }
          } catch {
            // graphs dir might not exist
          }

          // Check project graph
          const projectGraphPath = path.join(projectRoot, '.graphiteweaver', 'graph.json');
          let projectGraph: GraphDefinition | null = null;
          try {
            const content = await fs.readFile(projectGraphPath, 'utf-8');
            projectGraph = JSON.parse(content);
          } catch {
            // No project graph
          }

          const allGraphs = [
            ...builtinGraphs.map(id => ({ id, source: 'builtin' as const })),
            ...(projectGraph ? [{ id: projectGraph.id, source: 'project' as const }] : []),
          ];

          if (options.json) {
            console.log(JSON.stringify(allGraphs, null, 2));
          } else {
            if (allGraphs.length === 0) {
              console.log('No graphs found');
            } else {
              console.log('Available graphs:');
              for (const g of allGraphs) {
                console.log(`  ${g.id} (${g.source})`);
              }
            }
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('show')
      .description('Show graph definition')
      .argument('<graph_id>', 'Graph ID')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async (graphId, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          let graph: GraphDefinition | null = null;

          // Try project graph first
          const projectGraphPath = path.join(projectRoot, '.graphiteweaver', 'graph.json');
          try {
            const content = await fs.readFile(projectGraphPath, 'utf-8');
            const parsed = JSON.parse(content);
            if (parsed.id === graphId) {
              graph = parsed;
            }
          } catch {
            // Not in project
          }

          // Try built-in graphs
          if (!graph) {
            const builtinPath = path.join(process.cwd(), 'graphs', `${graphId}.json`);
            try {
              const content = await fs.readFile(builtinPath, 'utf-8');
              graph = JSON.parse(content);
            } catch {
              // Not found
            }
          }

          if (!graph) {
            console.error(`Graph not found: ${graphId}`);
            process.exit(1);
          }

          if (options.json) {
            console.log(JSON.stringify(graph, null, 2));
          } else {
            console.log(`Graph: ${graph.name} (${graph.id})`);
            console.log(`Version: ${graph.version}`);
            console.log(`Nodes: ${graph.nodes.length}`);
            console.log(`Edges: ${graph.edges.length}`);
            if (graph.metadata?.entryPoints) {
              console.log(`Entry points: ${graph.metadata.entryPoints.join(', ')}`);
            }
            console.log('\nNodes:');
            for (const node of graph.nodes) {
              console.log(`  ${node.id}: ${node.type} at (${node.position.x}, ${node.position.y})`);
            }
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('create')
      .description('Create new graph (opens editor)')
      .argument('<name>', 'Graph name')
      .option('-p, --project <path>', 'Project root path')
      .option('-t, --template <name>', 'Template to use')
      .action(async (name, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const id = name.toLowerCase().replace(/\s+/g, '-');

        // Start with a valid graph (an entry point is required by validation).
        let graph = starterGraph(id, name);
        if (options.template) {
          const templatePath = path.join(GRAPHS_DIR, `${options.template}.json`);
          try {
            const template = JSON.parse(
              await fs.readFile(templatePath, 'utf-8')
            ) as GraphDefinition;
            graph = {
              ...remapTemplateGraph(template, String(Date.now())),
              id,
              name,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
          } catch {
            console.error(`Template not found: ${options.template}`);
            process.exitCode = 1;
            return;
          }
        }

        const saved = await saveGraphViaDaemon(projectRoot, graph);
        if (!saved.success) {
          console.error(`Failed to create graph: ${saved.error}`);
          process.exitCode = 1;
          return;
        }

        console.log(`Created graph: ${graph.id}`);
        console.log(`Saved to: ${saved.path}`);
        console.log('Run "harness graph edit <id>" to open the desktop editor');
      })
  )
  .addCommand(
    new Command('edit')
      .description('Edit graph in editor')
      .argument('<graph_id>', 'Graph ID')
      .option('-p, --project <path>', 'Project root path')
      .action(async (graphId, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const projectGraph = path.join(projectRoot, '.graphiteweaver', 'graph.json');
        try {
          const graph = JSON.parse(await fs.readFile(projectGraph, 'utf-8'));
          if (graph.id !== graphId) {
            console.error(
              `Graph ${graphId} is not the project graph (found ${graph.id}). ` +
                'Use "harness graph import" or the editor project picker.'
            );
            process.exitCode = 1;
            return;
          }
        } catch {
          console.error(`No project graph found at ${projectGraph}`);
          process.exitCode = 1;
          return;
        }

        // Preflight the desktop runtime so failures are visible (T706).
        const command = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';
        const pnpmCheck = spawnSync(command, ['--version'], { encoding: 'utf-8' });
        if (pnpmCheck.error || pnpmCheck.status !== 0 || !desktopRuntimeAvailable()) {
          console.error('Desktop runtime is unavailable (pnpm or Electron is missing).');
          console.error(
            'Run "pnpm install && pnpm --filter @graphiteweaver/frontend build", then retry; ' +
              'or use "pnpm --filter @graphiteweaver/frontend dev" for browser-only editing.'
          );
          process.exitCode = 1;
          return;
        }

        // Launch the Electron shell (stdio runtime) for this project.
        const child = spawn(command, ['--filter', '@graphiteweaver/frontend', 'desktop'], {
          cwd: REPO_ROOT,
          env: { ...process.env, GRAPHITEWEAVER_PROJECT_ROOT: projectRoot },
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
        console.log(`Opening desktop editor for graph ${graphId} (project: ${projectRoot})`);
      })
  )
  .addCommand(
    new Command('delete')
      .description('Delete graph')
      .argument('<graph_id>', 'Graph ID')
      .option('-p, --project <path>', 'Project root path')
      .option('-f, --force', 'Force delete without confirmation')
      .action(async (graphId, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const projectGraphPath = path.join(projectRoot, '.graphiteweaver', 'graph.json');

        try {
          const content = await fs.readFile(projectGraphPath, 'utf-8');
          const graph = JSON.parse(content);
          if (graph.id !== graphId) {
            console.error(`Graph ID mismatch: ${graphId} != ${graph.id}`);
            process.exit(1);
          }

          if (!options.force) {
            console.log(`About to delete graph: ${graphId}`);
            console.log('Use --force to confirm');
            process.exit(1);
          }

          await fs.unlink(projectGraphPath);
          console.log(`Deleted graph: ${graphId}`);
        } catch {
          console.error(`Graph not found: ${graphId}`);
          process.exit(1);
        }
      })
  )
  .addCommand(
    new Command('export')
      .description('Export graph to JSON file')
      .argument('<graph_id>', 'Graph ID')
      .argument('[file]', 'Output file')
      .option('-p, --project <path>', 'Project root path')
      .action(async (graphId, file, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          let graph: GraphDefinition | null = null;

          // Try project graph first
          const projectGraphPath = path.join(projectRoot, '.graphiteweaver', 'graph.json');
          try {
            const content = await fs.readFile(projectGraphPath, 'utf-8');
            const parsed = JSON.parse(content);
            if (parsed.id === graphId) {
              graph = parsed;
            }
          } catch {
            // Not in project
          }

          // Try built-in graphs
          if (!graph) {
            const builtinPath = path.join(process.cwd(), 'graphs', `${graphId}.json`);
            try {
              const content = await fs.readFile(builtinPath, 'utf-8');
              graph = JSON.parse(content);
            } catch {
              // Not found
            }
          }

          if (!graph) {
            console.error(`Graph not found: ${graphId}`);
            process.exit(1);
          }

          const outputPath = file || `${graphId}.json`;
          await fs.writeFile(outputPath, JSON.stringify(graph, null, 2));
          console.log(`Exported graph to: ${outputPath}`);
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('import')
      .description('Import graph from JSON file')
      .argument('<file>', 'Input file')
      .option('-p, --project <path>', 'Project root path')
      .option('-f, --force', 'Overwrite existing graph')
      .action(async (file, options) => {
        const projectRoot = await resolveProjectRoot(options.project);

        try {
          const graph = JSON.parse(await fs.readFile(file, 'utf-8')) as GraphDefinition;
          const graphPath = path.join(projectRoot, '.graphiteweaver', 'graph.json');

          if (!options.force) {
            try {
              await fs.access(graphPath);
              console.error('Graph already exists. Use --force to overwrite');
              process.exitCode = 1;
              return;
            } catch {
              // File doesn't exist, OK to proceed.
            }
          }

          const saved = await saveGraphViaDaemon(projectRoot, graph);
          if (!saved.success) {
            console.error(`Failed to import graph: ${saved.error}`);
            process.exitCode = 1;
            return;
          }
          console.log(`Imported graph: ${graph.id} (${graph.name})`);
          console.log(`Saved to: ${saved.path}`);
        } catch (err) {
          console.error(`Failed to import graph: ${err}`);
          process.exitCode = 1;
        }
      })
  )
  .addCommand(
    new Command('validate')
      .description('Validate graph structure')
      .argument('<graph_id>', 'Graph ID')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async (graphId, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('graph:validate', { graphId, projectRoot });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else if (response.payload?.valid) {
            console.log(`Graph ${graphId} is valid`);
          } else {
            console.error(`Graph ${graphId} validation failed:`);
            for (const error of response.payload?.errors || []) {
              console.error(`  ${error.code}: ${error.message}`);
            }
            process.exit(1);
          }
        } catch (err) {
          console.error(`Validation error: ${err}`);
          process.exit(1);
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('template')
      .description('Create graph from template (or list templates)')
      .argument('[name]', 'Template name')
      .option('-p, --project <path>', 'Project root path')
      .option('-o, --output <id>', 'Output graph ID')
      .option('--json', 'Output as JSON')
      .action(async (name, options) => {
        const graphsDir = path.join(process.cwd(), 'graphs');

        // No template name: list available templates.
        if (!name) {
          try {
            const files = await fs.readdir(graphsDir);
            const templates = files
              .filter(file => file.endsWith('.json'))
              .map(file => file.replace('.json', ''));
            if (options.json) {
              console.log(JSON.stringify(templates, null, 2));
            } else {
              console.log('Available templates:');
              for (const template of templates) {
                console.log(`  ${template}`);
              }
            }
          } catch {
            if (options.json) {
              console.log(JSON.stringify([], null, 2));
            } else {
              console.log('  (no templates found)');
            }
          }
          return;
        }

        const projectRoot = await resolveProjectRoot(options.project);
        const templatePath = path.join(graphsDir, `${name}.json`);

        try {
          const content = await fs.readFile(templatePath, 'utf-8');
          const template = JSON.parse(content);

          const graphId = options.output || `${name}-${Date.now()}`;
          const graph = {
            ...template,
            id: graphId,
            name: `${template.name} (from ${name})`,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };

          const saved = await saveGraphViaDaemon(projectRoot, graph as GraphDefinition);
          if (!saved.success) {
            throw new Error(saved.error);
          }

          if (options.json) {
            console.log(JSON.stringify({ id: graph.id, path: saved.path }, null, 2));
          } else {
            console.log(`Created graph from template: ${graph.id}`);
            console.log(`Saved to: ${saved.path}`);
          }
        } catch {
          if (options.json) {
            console.log(JSON.stringify({ error: `Template not found: ${name}` }));
          } else {
            console.error(`Template not found: ${name}`);
            console.log('Available templates:');
            try {
              const files = await fs.readdir(graphsDir);
              for (const file of files) {
                if (file.endsWith('.json')) {
                  console.log(`  ${file.replace('.json', '')}`);
                }
              }
            } catch {
              console.log('  (no templates found)');
            }
          }
          process.exitCode = 1;
        }
      })
  );
