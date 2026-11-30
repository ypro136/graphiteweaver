/** Project resolver for finding and creating project directories with .graphiteweaver structure. */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import type { ProjectInfo } from '@graphiteweaver/shared';

export interface ProjectResolverOptions {
  projectsDir?: string;
  defaultProjectRoot?: string;
}

export interface HarnessProjectStructure {
  projectPath: string;
  graphiteweaverDir: string;
  graphPath: string;
  configPath: string;
  checkpointsPath: string;
  skillsDir: string;
  agentsDir: string;
  pluginsDir: string;
  logsDir: string;
}

const DEFAULT_OPTIONS: Required<ProjectResolverOptions> = {
  projectsDir: path.join(os.homedir(), '.local', 'share', 'graphiteweaver', 'projects'),
  defaultProjectRoot: path.join(os.homedir(), 'projects'),
};

export class ProjectResolver {
  private options: Required<ProjectResolverOptions>;

  constructor(options: ProjectResolverOptions = {}) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
  }

  /** Find project by name or path. */
  findProject(nameOrPath: string): ProjectInfo | null {
    // Try as absolute/relative path first
    const absolutePath = path.resolve(nameOrPath);
    if (fs.existsSync(absolutePath) && this._isGraphiteweaverProject(absolutePath)) {
      return this._createProjectInfo(absolutePath);
    }

    // Try in projects directory
    const projectPath = path.join(this.options.projectsDir, nameOrPath);
    if (fs.existsSync(projectPath) && this._isGraphiteweaverProject(projectPath)) {
      return this._createProjectInfo(projectPath);
    }

    // Try in default project root
    const defaultPath = path.join(this.options.defaultProjectRoot, nameOrPath);
    if (fs.existsSync(defaultPath) && this._isGraphiteweaverProject(defaultPath)) {
      return this._createProjectInfo(defaultPath);
    }

    return null;
  }

  /** Find project by name in standard locations. */
  findProjectByName(name: string): ProjectInfo | null {
    // Check projects directory
    const projectPath = path.join(this.options.projectsDir, name);
    if (fs.existsSync(projectPath)) {
      return this._createProjectInfo(projectPath);
    }

    // Check default project root
    const defaultPath = path.join(this.options.defaultProjectRoot, name);
    if (fs.existsSync(defaultPath)) {
      return this._createProjectInfo(defaultPath);
    }

    return null;
  }

  /** List all projects in standard locations. */
  listProjects(): ProjectInfo[] {
    const projects: ProjectInfo[] = [];
    const seen = new Set<string>();

    const scanDir = (dir: string) => {
      if (!fs.existsSync(dir)) return;

      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          const fullPath = path.join(dir, entry.name);
          if (this._isGraphiteweaverProject(fullPath)) {
            const realPath = fs.realpathSync(fullPath);
            if (!seen.has(realPath)) {
              seen.add(realPath);
              projects.push(this._createProjectInfo(fullPath));
            }
          }
        }
      }
    };

    scanDir(this.options.projectsDir);
    scanDir(this.options.defaultProjectRoot);

    return projects.sort((a, b) => b.lastOpened - a.lastOpened);
  }

  /** Create a new project with .graphiteweaver structure. */
  createProject(name: string, projectPath?: string): HarnessProjectStructure {
    const targetPath = projectPath
      ? path.resolve(projectPath, name)
      : path.join(this.options.projectsDir, name);

    // Ensure parent directory exists
    const parentDir = path.dirname(targetPath);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }

    // Create project directory
    if (fs.existsSync(targetPath)) {
      throw new Error(`Project already exists: ${targetPath}`);
    }
    fs.mkdirSync(targetPath, { recursive: true });

    // Create .graphiteweaver structure
    const structure = this._createHarnessStructure(targetPath);

    // Initialize default graph.json
    this._writeDefaultGraph(structure.graphPath);

    // Initialize default config.yaml
    this._writeDefaultConfig(structure.configPath);

    // Initialize AGENTS.md
    this._writeDefaultAgentsMd(targetPath);

    return structure;
  }

  /** Initialize .graphiteweaver in existing directory. */
  initProject(projectPath: string): HarnessProjectStructure {
    const absolutePath = path.resolve(projectPath);

    if (!fs.existsSync(absolutePath)) {
      throw new Error(`Directory does not exist: ${absolutePath}`);
    }

    const structure = this._createHarnessStructure(absolutePath);

    // Only write defaults if they don't exist
    if (!fs.existsSync(structure.graphPath)) {
      this._writeDefaultGraph(structure.graphPath);
    }
    if (!fs.existsSync(structure.configPath)) {
      this._writeDefaultConfig(structure.configPath);
    }
    if (!fs.existsSync(path.join(absolutePath, 'AGENTS.md'))) {
      this._writeDefaultAgentsMd(absolutePath);
    }

    return structure;
  }

  /** Get project structure paths. */
  getStructure(projectPath: string): HarnessProjectStructure {
    return this._createHarnessStructure(path.resolve(projectPath));
  }

  /** Check if directory is a Harness project. */
  isHarnessProject(projectPath: string): boolean {
    return this._isGraphiteweaverProject(path.resolve(projectPath));
  }

  /** Get default graph for project (built-in fallback). */
  getDefaultGraph(projectPath: string, usePlanner: boolean = false): string {
    return usePlanner ? 'planner' : 'single-loop';
  }

  /** Validate project structure. */
  validateProject(projectPath: string): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const absolutePath = path.resolve(projectPath);

    if (!fs.existsSync(absolutePath)) {
      errors.push(`Project path does not exist: ${absolutePath}`);
      return { valid: false, errors };
    }

    const graphiteweaverDir = path.join(absolutePath, '.graphiteweaver');
    if (!fs.existsSync(graphiteweaverDir)) {
      errors.push('Missing .graphiteweaver directory');
    }

    const graphPath = path.join(graphiteweaverDir, 'graph.json');
    if (!fs.existsSync(graphPath)) {
      errors.push('Missing graph.json');
    } else {
      try {
        JSON.parse(fs.readFileSync(graphPath, 'utf-8'));
      } catch {
        errors.push('Invalid graph.json format');
      }
    }

    const configPath = path.join(graphiteweaverDir, 'config.yaml');
    if (!fs.existsSync(configPath)) {
      errors.push('Missing config.yaml');
    }

    return { valid: errors.length === 0, errors };
  }

  /** Open project (set as current, update lastOpened). */
  async openProject(nameOrPath: string): Promise<ProjectInfo | null> {
    const project = this.findProject(nameOrPath);
    if (project) {
      // Update lastOpened timestamp in a metadata file
      const metaPath = path.join(project.path, '.graphiteweaver', 'project.meta.json');
      const meta = { lastOpened: Date.now() };
      fs.writeFileSync(metaPath, JSON.stringify(meta));
      return { ...project, lastOpened: meta.lastOpened };
    }
    return null;
  }

  /** Close current project. */
  closeProject(): void {
    // No-op for CLI, but could clear a "current project" file
  }

  /** Delete project. */
  deleteProject(nameOrPath: string, force: boolean = false): boolean {
    const project = this.findProject(nameOrPath);
    if (!project) {
      return false;
    }

    const validation = this.validateProject(project.path);
    if (!validation.valid && !force) {
      throw new Error(`Project validation failed: ${validation.errors.join(', ')}`);
    }

    fs.rmSync(project.path, { recursive: true, force: true });
    return true;
  }

  // Private methods

  private _isGraphiteweaverProject(dir: string): boolean {
    return fs.existsSync(path.join(dir, '.graphiteweaver'));
  }

  private _createHarnessStructure(projectPath: string): HarnessProjectStructure {
    const graphiteweaverDir = path.join(projectPath, '.graphiteweaver');

    return {
      projectPath,
      graphiteweaverDir,
      graphPath: path.join(graphiteweaverDir, 'graph.json'),
      configPath: path.join(graphiteweaverDir, 'config.yaml'),
      checkpointsPath: path.join(graphiteweaverDir, 'checkpoints.db'),
      skillsDir: path.join(graphiteweaverDir, 'skills'),
      agentsDir: path.join(graphiteweaverDir, 'agents'),
      pluginsDir: path.join(graphiteweaverDir, 'plugins'),
      logsDir: path.join(graphiteweaverDir, 'logs'),
    };
  }

  private _createProjectInfo(projectPath: string): ProjectInfo {
    const graphiteweaverDir = path.join(projectPath, '.graphiteweaver');
    const metaPath = path.join(graphiteweaverDir, 'project.meta.json');
    let lastOpened = 0;

    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
        lastOpened = meta.lastOpened || 0;
      } catch {
        // Ignore parse errors
      }
    }

    // Fallback to directory mtime
    if (lastOpened === 0) {
      try {
        lastOpened = fs.statSync(graphiteweaverDir).mtimeMs;
      } catch {
        lastOpened = Date.now();
      }
    }

    return {
      name: path.basename(projectPath),
      path: projectPath,
      graphId: this._getProjectGraphId(graphiteweaverDir),
      lastOpened,
      hasGraph: fs.existsSync(path.join(graphiteweaverDir, 'graph.json')),
      hasConfig: fs.existsSync(path.join(graphiteweaverDir, 'config.yaml')),
    };
  }

  private _getProjectGraphId(graphiteweaverDir: string): string | undefined {
    const graphPath = path.join(graphiteweaverDir, 'graph.json');
    if (fs.existsSync(graphPath)) {
      try {
        const graph = JSON.parse(fs.readFileSync(graphPath, 'utf-8'));
        return graph.id || 'default';
      } catch {
        return 'default';
      }
    }
    return undefined;
  }

  private _writeDefaultGraph(graphPath: string): void {
    const defaultGraph = {
      id: 'default',
      name: 'Default Graph',
      description: 'Auto-generated default graph',
      version: 1,
      nodes: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
      metadata: {
        entryPoints: [],
        globalConfig: {},
      },
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    fs.writeFileSync(graphPath, JSON.stringify(defaultGraph, null, 2));
  }

  private _writeDefaultConfig(configPath: string): void {
    const defaultConfig = `version: 1
# Harness project configuration
# See https://harness.dev/config for schema

# Providers (inherited from global)
# providers: []

# Roles (inherited from global)
# roles: {}

# Budgets (inherited from global)
# budgets: {}

# Project settings
projects:
  autoCreateProjects: true

# Agents (inherited from global)
# agents: []

# Skills
skills:
  discoveryPaths: []
  cacheTtl: 3600
  progressiveDisclosure: true

# MCP
mcp:
  servers: []
  autoDiscover: true

# Plugins
plugins:
  enabled: true
  paths: []
  autoLoad: true

# Sandbox
sandbox:
  enabled: false
  type: none

# CLI
cli:
  theme: dark
  verbose: false
  logLevel: info
  colorOutput: true
  streamingEnabled: true
`;
    fs.writeFileSync(configPath, defaultConfig);
  }

  private _writeDefaultAgentsMd(projectPath: string): void {
    const agentsMd = `# AGENTS.md

## Project Instructions

This file contains persistent instructions for AI agents working on this project.

## Project Overview

<!-- Add project description here -->

## Coding Standards

<!-- Add coding standards here -->

## Architecture

<!-- Add architecture notes here -->

## Testing

<!-- Add testing instructions here -->

## Deployment

<!-- Add deployment notes here -->
`;
    fs.writeFileSync(path.join(projectPath, 'AGENTS.md'), agentsMd);
  }
}

/** Create project resolver with default options. */
export function createProjectResolver(options?: ProjectResolverOptions): ProjectResolver {
  return new ProjectResolver(options);
}

/** Get default projects directory. */
export function getDefaultProjectsDir(): string {
  return DEFAULT_OPTIONS.projectsDir;
}

/** Get default project root. */
export function getDefaultProjectRoot(): string {
  return DEFAULT_OPTIONS.defaultProjectRoot;
}

/** Resolve project root from options or auto-detect. */
export async function resolveProjectRoot(projectPath?: string): Promise<string> {
  if (projectPath) {
    return path.resolve(projectPath);
  }

  const resolver = createProjectResolver();
  const project = resolver.findProject('.');
  if (project) {
    return project.path;
  }

  return process.cwd();
}
