import { Command } from 'commander';
import { spawnSync } from 'child_process';
import { createDaemonClient } from '../utils/daemon-client.js';
import { resolveProjectRoot } from '../utils/project-resolver.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import * as yaml from 'js-yaml';

export const configCommand = new Command('config')
  .description('Configuration management')
  .addCommand(
    new Command('init')
      .description('Create default config file')
      .option('-p, --project <path>', 'Project root path (default: global config)')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const projectRoot = options.project ? path.resolve(options.project) : undefined;
        const configDir = projectRoot
          ? path.join(projectRoot, '.graphiteweaver')
          : path.join(os.homedir(), '.config', 'graphiteweaver');
        const configPath = path.join(configDir, 'config.yaml');

        await fs.mkdir(configDir, { recursive: true });

        const defaultConfig = await buildDefaultConfigYaml();
        if (!defaultConfig) {
          console.error(
            'Failed to generate the default configuration (backend/dependencies unavailable).'
          );
          console.error('Ensure the backend is installed and retry.');
          process.exitCode = 1;
          return;
        }

        await fs.writeFile(configPath, defaultConfig, { mode: 0o600 });
        await fs.chmod(configPath, 0o600).catch(() => undefined);

        if (options.json) {
          console.log(JSON.stringify({ success: true, path: configPath }, null, 2));
        } else {
          console.log(`Created default config: ${configPath}`);
        }
      })
  )
  .addCommand(
    new Command('edit')
      .description('Open config in $EDITOR')
      .option('-p, --project <path>', 'Project root path (default: global config)')
      .action(async options => {
        const projectRoot = options.project ? path.resolve(options.project) : undefined;
        const configDir = projectRoot
          ? path.join(projectRoot, '.graphiteweaver')
          : path.join(os.homedir(), '.config', 'graphiteweaver');
        const configPath = path.join(configDir, 'config.yaml');

        const editor = process.env.EDITOR || process.env.VISUAL || 'vi';

        try {
          await fs.access(configPath);
        } catch {
          console.error(`Config file not found: ${configPath}`);
          console.log('Run "harness config init" first');
          process.exit(1);
        }

        console.log(`Opening ${configPath} in ${editor}...`);
        const result = spawnSync(editor, [configPath], { stdio: 'inherit', shell: true });
        if (result.error) {
          console.error(`Failed to launch editor: ${result.error.message}`);
          process.exit(1);
        }
        if (result.status !== 0) {
          process.exit(result.status ?? 1);
        }
      })
  )
  .addCommand(
    new Command('show')
      .description('Show effective config (all overrides resolved)')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('config:get', {});

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            const config = response.payload.config;
            const sources = response.payload.sources;
            console.log('Effective Configuration:');
            console.log('========================');
            printConfig(config, sources, '');
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('get')
      .description('Get config value (dot notation)')
      .argument('<path>', 'Config path (e.g., roles.reasoning)')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async (configPath, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('config:get', {});

          // Navigate to the requested path
          const keys = configPath.split('.');
          let value: any = response.payload.config;
          let source: any = response.payload.sources;

          for (const key of keys) {
            if (value && typeof value === 'object' && key in value) {
              value = value[key];
              source = source[key];
            } else {
              value = undefined;
              break;
            }
          }

          if (options.json) {
            console.log(JSON.stringify({ path: configPath, value, source }, null, 2));
          } else if (value !== undefined) {
            console.log(`${configPath} = ${JSON.stringify(value)} (source: ${source})`);
          } else {
            console.error(`Config path not found: ${configPath}`);
            process.exit(1);
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('set')
      .description('Set config value')
      .argument('<path>', 'Config path (e.g., roles.reasoning)')
      .argument('<value>', 'Config value (JSON)')
      .option('-p, --project <path>', 'Project root path (default: project config)')
      .option('--global', 'Set in global config')
      .option('--json', 'Output as JSON')
      .action(async (configPath, value, options) => {
        const projectRoot = options.global ? undefined : await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          // Parse value as JSON
          let parsedValue: any;
          try {
            parsedValue = JSON.parse(value);
          } catch {
            parsedValue = value; // Treat as string
          }

          const response = await client.sendAndWait('config:set', {
            path: configPath,
            value: parsedValue,
            projectRoot: options.global ? null : projectRoot,
          });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            console.log(`Set ${configPath} = ${JSON.stringify(parsedValue)}`);
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('unset')
      .description('Reset config value to default')
      .argument('<path>', 'Config path (e.g., roles.reasoning)')
      .option('-p, --project <path>', 'Project root path')
      .option('--global', 'Unset in global config')
      .option('--json', 'Output as JSON')
      .action(async (configPath, options) => {
        const projectRoot = options.global ? undefined : await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('config:unset', {
            path: configPath,
            projectRoot: options.global ? null : projectRoot,
          });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            console.log(`Unset ${configPath} (reset to default)`);
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('validate')
      .description('Validate config file')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('config:validate', {});

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else if (response.payload?.valid) {
            console.log('Configuration is valid');
          } else {
            console.error('Configuration validation failed:');
            for (const error of response.payload?.errors || []) {
              console.error(`  ${error.code}: ${error.message}`);
            }
            process.exit(1);
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('paths')
      .description('Show config file locations')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const projectRoot = await resolveProjectRoot(options.project);

        const paths = {
          default: 'built-in defaults',
          global: path.join(os.homedir(), '.config', 'graphiteweaver', 'config.yaml'),
          project: path.join(projectRoot, '.graphiteweaver', 'config.yaml'),
          env: 'GRAPHITEWEAVER_* environment variables',
        };

        if (options.json) {
          console.log(JSON.stringify(paths, null, 2));
        } else {
          console.log('Config file locations (precedence order, highest wins):');
          console.log(`  1. Default:     ${paths.default}`);
          console.log(
            `  2. Global:      ${paths.global} ${(await exists(paths.global)) ? '✓' : '✗'}`
          );
          console.log(
            `  3. Project:     ${paths.project} ${(await exists(paths.project)) ? '✓' : '✗'}`
          );
          console.log(`  4. Environment: ${paths.env}`);
        }
      })
  )
  .addCommand(
    new Command('schema')
      .description('Output JSON schema')
      .option('--json', 'Output as JSON (default)')
      .action(async () => {
        // Resolve the schema relative to this package (src or dist), with a
        // workspace-relative fallback for unusual invocation paths.
        const candidates = [
          path.resolve(__dirname, '../../../shared/src/schemas/config-schema.json'),
          path.resolve(process.cwd(), 'packages/shared/src/schemas/config-schema.json'),
        ];

        for (const schemaPath of candidates) {
          try {
            const content = await fs.readFile(schemaPath, 'utf-8');
            console.log(content);
            return;
          } catch {
            // Try the next candidate.
          }
        }

        console.error('Schema file not found');
        process.exit(1);
      })
  );

/** Build the complete default config (all sections) from the backend defaults. */
export async function buildDefaultConfigYaml(): Promise<string | null> {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'graphiteweaver-init-'));
  const client = createDaemonClient({
    projectRoot: tempRoot,
    env: { GRAPHITEWEAVER_IGNORE_OVERRIDES: '1' },
  });
  try {
    await client.start();
    const response = await client.sendAndWait<{ config?: Record<string, unknown> }>(
      'config:get',
      {}
    );
    const config = response.payload.config;
    if (config) {
      return yaml.dump(config, { noRefs: true, lineWidth: 100, sortKeys: false });
    }
  } catch {
    // Fall back to a minimal config; defaults fill the rest.
  } finally {
    await client.stop().catch(() => undefined);
    await fs.rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  }
  return null;
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function printConfig(obj: any, sources: any, prefix: string): void {
  for (const [key, value] of Object.entries(obj)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    const source = sources[key] || 'default';

    if (value && typeof value === 'object' && !Array.isArray(value)) {
      console.log(`${fullPath}: (object, source: ${source})`);
      printConfig(value, sources[key] || {}, fullPath);
    } else {
      console.log(`${fullPath} = ${JSON.stringify(value)} (source: ${source})`);
    }
  }
}
