import { Command } from 'commander';
import { createDaemonClient } from '../utils/daemon-client.js';
import { resolveProjectRoot } from '../utils/project-resolver.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

/** Create the project .graphiteweaver structure (and a minimal config) if missing. */
export async function ensureProjectHarness(projectRoot: string): Promise<void> {
  const graphiteweaverDir = path.join(projectRoot, '.graphiteweaver');
  await fs.mkdir(graphiteweaverDir, { recursive: true });
  const configPath = path.join(graphiteweaverDir, 'config.yaml');
  try {
    await fs.access(configPath);
  } catch {
    await fs.writeFile(configPath, 'version: 1\n', { mode: 0o600 });
    await fs.chmod(configPath, 0o600).catch(() => undefined);
  }
}

/** Create a minimal global config with owner-only permissions. */
export async function ensureGlobalConfig(configPath: string): Promise<void> {
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  try {
    await fs.access(configPath);
  } catch {
    await fs.writeFile(configPath, 'version: 1\n', { mode: 0o600 });
    await fs.chmod(configPath, 0o600).catch(() => undefined);
  }
}

export const doctorCommand = new Command('doctor')
  .description('Run diagnostics and health checks')
  .option('--fix', 'Attempt to fix issues')
  .option('--json', 'Output as JSON')
  .action(async options => {
    const checks: Array<{
      name: string;
      status: 'pass' | 'fail' | 'warn';
      message: string;
      fix?: string;
    }> = [];

    // Check 1: Node.js version
    const nodeVersion = process.version;
    const nodeMajor = parseInt(nodeVersion.slice(1).split('.')[0], 10);
    if (nodeMajor >= 20) {
      checks.push({
        name: 'Node.js version',
        status: 'pass',
        message: `Node.js ${nodeVersion} (>=20 required)`,
      });
    } else {
      checks.push({
        name: 'Node.js version',
        status: 'fail',
        message: `Node.js ${nodeVersion} (>=20 required)`,
      });
    }

    // Check 2: Python version
    try {
      const { spawn } = await import('child_process');
      const pythonVersion = await new Promise<string>((resolve, reject) => {
        const proc = spawn('python3', ['--version']);
        let output = '';
        proc.stdout.on('data', (data: Buffer) => {
          output += data.toString();
        });
        proc.on('close', code => {
          if (code === 0) resolve(output.trim());
          else reject();
        });
        proc.on('error', reject);
      });
      const pyMatch = pythonVersion.match(/(\d+)\.(\d+)/);
      if (pyMatch && parseInt(pyMatch[1], 10) >= 3 && parseInt(pyMatch[2], 10) >= 11) {
        checks.push({ name: 'Python version', status: 'pass', message: pythonVersion });
      } else {
        checks.push({
          name: 'Python version',
          status: 'fail',
          message: `${pythonVersion} (>=3.11 required)`,
        });
      }
    } catch {
      checks.push({ name: 'Python version', status: 'fail', message: 'Python 3.11+ not found' });
    }

    // Check 3: pnpm
    try {
      const { spawn } = await import('child_process');
      const pnpmVersion = await new Promise<string>((resolve, reject) => {
        const proc = spawn('pnpm', ['--version']);
        let output = '';
        proc.stdout.on('data', (data: Buffer) => {
          output += data.toString();
        });
        proc.on('close', code => {
          if (code === 0) resolve(output.trim());
          else reject();
        });
        proc.on('error', reject);
      });
      checks.push({ name: 'pnpm', status: 'pass', message: `pnpm ${pnpmVersion}` });
    } catch {
      checks.push({ name: 'pnpm', status: 'fail', message: 'pnpm not found' });
    }

    // Check 4: Config files
    const globalConfigPath = path.join(os.homedir(), '.config', 'graphiteweaver', 'config.yaml');
    try {
      await fs.access(globalConfigPath);
      checks.push({
        name: 'Global config',
        status: 'pass',
        message: `Found at ${globalConfigPath}`,
      });
    } catch {
      checks.push({
        name: 'Global config',
        status: 'warn',
        message: `Not found at ${globalConfigPath} (run 'graphiteweaver config init')`,
        fix: 'create-global-config',
      });
    }

    // Check 4b: project .graphiteweaver structure
    const cwdProjectRoot = process.cwd();
    const projectGraphiteweaver = path.join(cwdProjectRoot, '.graphiteweaver');
    try {
      await fs.access(projectGraphiteweaver);
      checks.push({
        name: 'Project structure',
        status: 'pass',
        message: `Found ${projectGraphiteweaver}`,
      });
    } catch {
      checks.push({
        name: 'Project structure',
        status: 'warn',
        message: `Missing ${projectGraphiteweaver}`,
        fix: 'create-project-harness',
      });
    }

    // Check 5: Backend daemon
    const pidFile = path.join(os.homedir(), '.config', 'graphiteweaver', 'backend.pid');
    let daemonRunning = false;
    try {
      const pidContent = await fs.readFile(pidFile, 'utf-8');
      const pid = parseInt(pidContent.trim(), 10);
      if (!isNaN(pid)) {
        try {
          process.kill(pid, 0);
          daemonRunning = true;
        } catch {
          // Process not running
        }
      }
    } catch {
      // PID file not found
    }
    if (daemonRunning) {
      checks.push({ name: 'Backend daemon', status: 'pass', message: 'Running' });
    } else {
      checks.push({
        name: 'Backend daemon',
        status: 'warn',
        message: "Not running (run 'graphiteweaver daemon start')",
      });
    }

    // Check 6: Backend dependencies
    try {
      const { spawn } = await import('child_process');
      await new Promise<string>((resolve, reject) => {
        const proc = spawn('python3', [
          '-c',
          'import langgraph, langchain_core, pydantic, yaml, httpx; print("OK")',
        ]);
        let output = '';
        proc.stdout.on('data', (data: Buffer) => {
          output += data.toString();
        });
        proc.stderr.on('data', (data: Buffer) => {
          output += data.toString();
        });
        proc.on('close', code => {
          if (code === 0) resolve(output.trim());
          else reject(output);
        });
        proc.on('error', reject);
      });
      checks.push({
        name: 'Backend dependencies',
        status: 'pass',
        message: 'All required packages installed',
      });
    } catch (err) {
      checks.push({
        name: 'Backend dependencies',
        status: 'fail',
        message: `Missing dependencies: ${err}`,
      });
    }

    // Check 7: Built-in graphs
    const graphsDir = path.join(process.cwd(), 'graphs');
    try {
      const files = await fs.readdir(graphsDir);
      const jsonFiles = files.filter(f => f.endsWith('.json'));
      if (jsonFiles.length > 0) {
        checks.push({
          name: 'Built-in graphs',
          status: 'pass',
          message: `${jsonFiles.length} graphs found`,
        });
      } else {
        checks.push({
          name: 'Built-in graphs',
          status: 'warn',
          message: 'No graphs found in graphs/',
        });
      }
    } catch {
      checks.push({
        name: 'Built-in graphs',
        status: 'fail',
        message: 'graphs/ directory not found',
      });
    }

    // Check 8: Daemon health check (if running)
    if (daemonRunning) {
      try {
        const client = createDaemonClient({ projectRoot: process.cwd() });
        await client.start();
        const response = await client.sendAndWait('health:check', {}, 5000);
        await client.stop();
        const status = response.payload;
        if (status.status === 'healthy') {
          checks.push({ name: 'Daemon health', status: 'pass', message: 'Healthy' });
        } else {
          checks.push({
            name: 'Daemon health',
            status: 'warn',
            message: `Degraded: ${status.status}`,
          });
        }
      } catch {
        checks.push({ name: 'Daemon health', status: 'fail', message: 'Health check failed' });
      }
    }

    // Check 9: Project structure (if in project)
    const projectRoot = await resolveProjectRoot().catch(() => process.cwd());
    const graphiteweaverDir = path.join(projectRoot, '.graphiteweaver');
    try {
      await fs.access(graphiteweaverDir);
      const hasGraph = await fs
        .access(path.join(graphiteweaverDir, 'graph.json'))
        .then(() => true)
        .catch(() => false);
      const hasConfig = await fs
        .access(path.join(graphiteweaverDir, 'config.yaml'))
        .then(() => true)
        .catch(() => false);
      if (hasGraph && hasConfig) {
        checks.push({
          name: 'Project structure',
          status: 'pass',
          message: 'Complete (.graphiteweaver/graph.json, config.yaml)',
        });
      } else {
        checks.push({
          name: 'Project structure',
          status: 'warn',
          message: `Incomplete (graph: ${hasGraph}, config: ${hasConfig})`,
        });
      }
    } catch {
      checks.push({
        name: 'Project structure',
        status: 'warn',
        message: "Not in a harness project (run 'harness project init')",
      });
    }

    // Output results
    const passed = checks.filter(c => c.status === 'pass').length;
    const failed = checks.filter(c => c.status === 'fail').length;
    const warned = checks.filter(c => c.status === 'warn').length;

    if (options.json) {
      console.log(JSON.stringify({ checks, summary: { passed, failed, warned } }, null, 2));
    } else {
      console.log('Harness Diagnostics');
      console.log('===================');
      for (const check of checks) {
        const icon = check.status === 'pass' ? '✓' : check.status === 'fail' ? '✗' : '⚠';
        console.log(`  ${icon} ${check.name}: ${check.message}`);
      }
      console.log('\nSummary:');
      console.log(`  Passed: ${passed}`);
      console.log(`  Failed: ${failed}`);
      console.log(`  Warnings: ${warned}`);

      if (failed > 0) {
        console.log('\nSome checks failed. Run with --fix to attempt automatic fixes.');
        process.exit(1);
      }
    }

    // Attempt fixes if requested
    if (options.fix) {
      console.log('\nApplying fixes...');
      let fixed = 0;
      for (const check of checks) {
        if (check.status === 'pass' || !check.fix) continue;
        try {
          switch (check.fix) {
            case 'create-global-config':
              await ensureGlobalConfig(globalConfigPath);
              break;
            case 'create-project-harness':
              await ensureProjectHarness(cwdProjectRoot);
              break;
            default:
              continue;
          }
          fixed += 1;
          console.log(`  Fixed: ${check.name}`);
        } catch (error) {
          console.error(`  Failed to fix ${check.name}: ${(error as Error).message}`);
        }
      }
      console.log(
        fixed > 0
          ? `${fixed} fix(es) applied. Re-run doctor to verify.`
          : 'No automatic fixes were needed.'
      );
    }
  });
