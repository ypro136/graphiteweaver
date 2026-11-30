import { homedir } from 'node:os';
import { resolve, join, isAbsolute } from 'node:path';

export interface PathResolutionContext {
  projectRoot?: string;
  configDir?: string;
  env?: Record<string, string>;
}

export function resolvePath(path: string, context: PathResolutionContext = {}): string {
  let resolved = path;

  // Expand ~
  if (resolved.startsWith('~/')) {
    resolved = join(homedir(), resolved.slice(2));
  } else if (resolved === '~') {
    resolved = homedir();
  }

  // Expand {project}
  if (resolved.includes('{project}')) {
    const projectRoot = context.projectRoot || process.cwd();
    resolved = resolved.replace(/{project}/g, projectRoot);
  }

  // Expand {config_dir}
  if (resolved.includes('{config_dir}')) {
    const configDir = context.configDir || join(homedir(), '.config', 'harness');
    resolved = resolved.replace(/{config_dir}/g, configDir);
  }

  // Expand ${VAR} environment variables
  const envVarRegex = /\$\{([A-Z_][A-Z0-9_]*)\}/g;
  resolved = resolved.replace(envVarRegex, (match, varName) => {
    return context.env?.[varName] || process.env[varName] || match;
  });

  // Expand $VAR environment variables
  const simpleEnvVarRegex = /\$([A-Z_][A-Z0-9_]*)/g;
  resolved = resolved.replace(simpleEnvVarRegex, (match, varName) => {
    return context.env?.[varName] || process.env[varName] || match;
  });

  // Make absolute if not already
  if (!isAbsolute(resolved)) {
    resolved = resolve(context.projectRoot || process.cwd(), resolved);
  }

  return resolved;
}

export function resolveConfigPaths(
  config: Record<string, unknown>,
  context: PathResolutionContext
): Record<string, unknown> {
  const resolved: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(config)) {
    if (typeof value === 'string') {
      resolved[key] = resolvePath(value, context);
    } else if (typeof value === 'object' && value !== null) {
      resolved[key] = resolveConfigPaths(value as Record<string, unknown>, context);
    } else {
      resolved[key] = value;
    }
  }

  return resolved;
}

export function getProjectGraphiteweaverDir(projectRoot: string): string {
  return join(projectRoot, '.graphiteweaver');
}

export function getGlobalConfigDir(): string {
  return join(homedir(), '.config', 'graphiteweaver');
}

export function getGlobalGraphiteweaverDir(): string {
  return join(homedir(), '.local', 'share', 'graphiteweaver');
}

export function getProjectsDir(globalGraphiteweaverDir?: string): string {
  return join(globalGraphiteweaverDir || getGlobalGraphiteweaverDir(), 'projects');
}

export function getProjectConfigPath(projectRoot: string): string {
  return join(getProjectGraphiteweaverDir(projectRoot), 'config.yaml');
}

export function getProjectGraphPath(projectRoot: string): string {
  return join(getProjectGraphiteweaverDir(projectRoot), 'graph.json');
}

export function getProjectCheckpointsDbPath(projectRoot: string): string {
  return join(getProjectGraphiteweaverDir(projectRoot), 'checkpoints.db');
}

export function getProjectSkillsDir(projectRoot: string): string {
  return join(getProjectGraphiteweaverDir(projectRoot), 'skills');
}

export function getProjectPluginsDir(projectRoot: string): string {
  return join(getProjectGraphiteweaverDir(projectRoot), 'plugins');
}

export function getProjectAgentsMdPath(projectRoot: string): string {
  return join(getProjectGraphiteweaverDir(projectRoot), 'AGENTS.md');
}

export function getProjectPlanPath(projectRoot: string): string {
  return join(getProjectGraphiteweaverDir(projectRoot), 'plan.md');
}

export function getProjectWorkLogPath(projectRoot: string): string {
  return join(getProjectGraphiteweaverDir(projectRoot), 'work_log.md');
}

export function getProjectSymbolIndexPath(projectRoot: string): string {
  return join(getProjectGraphiteweaverDir(projectRoot), 'symbol_index.json');
}

export function getProjectCompressedLogPath(projectRoot: string): string {
  return join(getProjectGraphiteweaverDir(projectRoot), 'compressed_log.jsonl');
}
