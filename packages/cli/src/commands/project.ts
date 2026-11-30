import { Command } from 'commander';
import { createDaemonClient } from '../utils/daemon-client.js';
import { resolveProjectRoot } from '../utils/project-resolver.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

export const projectCommand = new Command('project')
  .description('Project management')
  .addCommand(
    new Command('list')
      .description('List all projects')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const client = createDaemonClient({ projectRoot: process.cwd() });
        await client.start();

        try {
          const response = await client.sendAndWait('project:list', {});
          const projects = response.payload;

          if (options.json) {
            console.log(JSON.stringify(projects, null, 2));
          } else {
            if (!projects || projects.length === 0) {
              console.log('No projects found');
            } else {
              console.log('Projects:');
              for (const p of projects) {
                console.log(`  ${p.name} (${p.path})`);
                console.log(`    Last opened: ${new Date(p.lastOpened).toLocaleString()}`);
                console.log(`    Has graph: ${p.hasGraph ? 'yes' : 'no'}`);
                console.log(`    Has config: ${p.hasConfig ? 'yes' : 'no'}`);
              }
            }
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('create')
      .description('Create new project')
      .argument('<name>', 'Project name')
      .argument('[path]', 'Project path')
      .option('-g, --graph <id>', 'Default graph ID')
      .option('--json', 'Output as JSON')
      .action(async (name, projectPath, options) => {
        const fullPath = projectPath
          ? path.resolve(projectPath)
          : path.join(os.homedir(), 'projects', name);
        const client = createDaemonClient({ projectRoot: fullPath });
        await client.start();

        try {
          const response = await client.sendAndWait('project:create', {
            name,
            path: fullPath,
            graphId: options.graph,
          });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            console.log(`Created project: ${name}`);
            console.log(`Path: ${fullPath}`);
            console.log(`Default graph: ${options.graph || 'single-loop'}`);
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('open')
      .description('Open project (set as current)')
      .argument('<name>', 'Project name')
      .option('--json', 'Output as JSON')
      .action(async (name, options) => {
        const client = createDaemonClient({ projectRoot: process.cwd() });
        await client.start();

        try {
          const response = await client.sendAndWait('project:open', { name });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            console.log(`Opened project: ${name}`);
            console.log(`Path: ${response.payload.path}`);
            console.log(`Default graph: ${response.payload.graphId || 'single-loop'}`);
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('close')
      .description('Close current project')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const client = createDaemonClient({ projectRoot: process.cwd() });
        await client.start();

        try {
          const response = await client.sendAndWait('project:close', {});

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            console.log('Project closed');
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('info')
      .description('Show project info')
      .argument('[name]', 'Project name')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async (name, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('project:open', { name });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            const p = response.payload;
            console.log(`Project: ${p.name}`);
            console.log(`Path: ${p.path}`);
            console.log(`Default graph: ${p.graphId || 'single-loop'}`);
            console.log(`Last opened: ${new Date(p.lastOpened).toLocaleString()}`);
            console.log(`Has graph: ${p.hasGraph ? 'yes' : 'no'}`);
            console.log(`Has config: ${p.hasConfig ? 'yes' : 'no'}`);

            // Show .graphiteweaver structure
            const graphiteweaverDir = path.join(p.path, '.graphiteweaver');
            try {
              const files = await fs.readdir(graphiteweaverDir);
              console.log('\n.graphiteweaver/ contents:');
              for (const f of files) {
                console.log(`  ${f}`);
              }
            } catch {
              console.log('\n.graphiteweaver/ directory not found');
            }
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('delete')
      .description('Delete project')
      .argument('<name>', 'Project name')
      .option('-f, --force', 'Force delete without confirmation')
      .action(async (name, options) => {
        if (!options.force) {
          console.log(`About to delete project: ${name}`);
          console.log('Use --force to confirm');
          process.exit(1);
        }

        const client = createDaemonClient({ projectRoot: process.cwd() });
        await client.start();

        try {
          const response = await client.sendAndWait('project:delete', { name });
          const payload = response.payload as { path?: string };

          if (options.json) {
            console.log(JSON.stringify(payload, null, 2));
          } else {
            console.log(`Deleted project: ${name}`);
            if (payload.path) {
              console.log(`Path: ${payload.path}`);
            }
          }
        } catch (err) {
          console.error(err instanceof Error ? err.message : `Project not found: ${name}`);
          process.exitCode = 1;
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('init')
      .description('Initialize graphiteweaver in existing directory')
      .argument('[path]', 'Project path')
      .option('-g, --graph <id>', 'Default graph ID (default: single-loop)')
      .option('--json', 'Output as JSON')
      .action(async (projectPath, options) => {
        const fullPath = projectPath ? path.resolve(projectPath) : process.cwd();
        const graphiteweaverDir = path.join(fullPath, '.graphiteweaver');

        try {
          await fs.mkdir(graphiteweaverDir, { recursive: true });

          // Create default config
          const configPath = path.join(graphiteweaverDir, 'config.yaml');
          const configContent = `version: 1
projects:
  default_project_root: ${fullPath}
`;
          await fs.writeFile(configPath, configContent);

          // Create default graph
          const graphPath = path.join(graphiteweaverDir, 'graph.json');
          const defaultGraphId = options.graph || 'single-loop';
          const graphContent = JSON.stringify(
            {
              id: defaultGraphId,
              name: defaultGraphId,
              version: 1,
              nodes: [],
              edges: [],
              metadata: {
                entryPoints: [],
                globalConfig: {},
                versionHistory: [],
              },
              createdAt: Date.now(),
              updatedAt: Date.now(),
            },
            null,
            2
          );
          await fs.writeFile(graphPath, graphContent);

          // Create project metadata
          const projectPath = path.join(graphiteweaverDir, 'project.json');
          const projectContent = JSON.stringify(
            {
              defaultGraph: defaultGraphId,
            },
            null,
            2
          );
          await fs.writeFile(projectPath, projectContent);

          // Create skills directory
          await fs.mkdir(path.join(graphiteweaverDir, 'skills'), { recursive: true });

          if (options.json) {
            console.log(JSON.stringify({ success: true, path: fullPath }, null, 2));
          } else {
            console.log(`Initialized graphiteweaver in: ${fullPath}`);
            console.log(`Created: ${configPath}`);
            console.log(`Created: ${graphPath}`);
            console.log(`Created: ${path.join(graphiteweaverDir, 'skills')}/`);
            console.log(`Default graph: ${defaultGraphId}`);
          }
        } catch (err) {
          console.error(`Failed to initialize: ${err}`);
          process.exit(1);
        }
      })
  )
  .addCommand(
    new Command('graph')
      .description('Set default graph for project')
      .argument('<graphId>', 'Graph name/ID')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async (graphId, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('project:graph', {
            path: projectRoot,
            graphId,
          });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            console.log(`Set default graph for project to: ${graphId}`);
          }
        } finally {
          await client.stop();
        }
      })
  );
