import { Command } from 'commander';
import { createDaemonClient } from '../utils/daemon-client.js';
import { resolveProjectRoot } from '../utils/project-resolver.js';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

export function pidFilePath(): string {
  return (
    process.env.GRAPHITEWEAVER_PID_FILE ||
    path.join(os.homedir(), '.config', 'harness', 'backend.pid')
  );
}

export function daemonLogPath(): string {
  return (
    process.env.GRAPHITEWEAVER_DAEMON_LOG ||
    path.join(os.homedir(), '.config', 'harness', 'daemon.log')
  );
}

export async function readPid(): Promise<number | undefined> {
  try {
    const content = await fs.readFile(pidFilePath(), 'utf-8');
    const pid = parseInt(content.trim(), 10);
    return Number.isNaN(pid) ? undefined : pid;
  } catch {
    return undefined;
  }
}

export function isProcessRunning(pid: number | undefined): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function stopDaemon(): Promise<{ stopped: boolean; pid?: number }> {
  const pid = await readPid();
  if (!isProcessRunning(pid) || !pid) {
    await fs.unlink(pidFilePath()).catch(() => undefined);
    return { stopped: false };
  }

  process.kill(pid, 'SIGTERM');
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && isProcessRunning(pid)) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (isProcessRunning(pid)) {
    process.kill(pid, 'SIGKILL');
  }
  await fs.unlink(pidFilePath()).catch(() => undefined);
  return { stopped: true, pid };
}

async function runForegroundDaemon(
  projectRoot: string,
  isJson: boolean,
  restarted: boolean
): Promise<void> {
  const existing = await readPid();
  if (isProcessRunning(existing)) {
    console.error(`Daemon already running (PID: ${existing})`);
    process.exitCode = 1;
    return;
  }

  const client = createDaemonClient({ projectRoot });
  try {
    await client.start();
    const pid = client.getDaemonInfo().pid;
    const pidFile = pidFilePath();
    await fs.mkdir(path.dirname(pidFile), { recursive: true });
    await fs.writeFile(pidFile, String(pid), { mode: 0o600 });
    await fs.chmod(pidFile, 0o600).catch(() => undefined);

    if (isJson) {
      console.log(JSON.stringify({ success: true, pid, restarted, foreground: true }, null, 2));
    } else {
      console.log(
        `Daemon ${restarted ? 'restarted' : 'started'} (PID: ${pid}) — foreground, Ctrl+C to stop`
      );
    }

    // A stdio daemon is owned by this process; stay alive until signalled.
    await new Promise<void>(resolve => {
      const stop = () => resolve();
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    });
  } catch (err) {
    console.error(`Failed to start daemon: ${err}`);
    process.exitCode = 1;
  } finally {
    await client.stop().catch(() => undefined);
    await fs.unlink(pidFilePath()).catch(() => undefined);
    if (!isJson) console.log('Daemon stopped');
  }
}

export const daemonCommand = new Command('daemon')
  .description('Backend daemon control (NDJSON stdio, foreground)')
  .addCommand(
    new Command('start')
      .description('Start the backend daemon in the foreground')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const projectRoot = await resolveProjectRoot(options.project);
        await runForegroundDaemon(projectRoot, options.json || false, false);
      })
  )
  .addCommand(
    new Command('stop')
      .description('Stop the foreground backend daemon')
      .option('--json', 'Output as JSON')
      .action(async options => {
        try {
          const result = await stopDaemon();
          if (options.json) {
            console.log(JSON.stringify({ success: true, ...result }, null, 2));
          } else if (result.stopped) {
            console.log(`Daemon stopped (PID: ${result.pid})`);
          } else {
            console.log('Daemon is not running');
          }
        } catch (err) {
          console.error(`Failed to stop daemon: ${err}`);
          process.exitCode = 1;
        }
      })
  )
  .addCommand(
    new Command('restart')
      .description('Restart the backend daemon')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async options => {
        await stopDaemon();
        const projectRoot = await resolveProjectRoot(options.project);
        await runForegroundDaemon(projectRoot, options.json || false, true);
      })
  )
  .addCommand(
    new Command('status')
      .description('Show daemon status')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const pid = await readPid();
        const running = isProcessRunning(pid);
        const logFile = daemonLogPath();

        if (options.json) {
          console.log(JSON.stringify({ running, pid: running ? pid : null, logFile }, null, 2));
          return;
        }

        if (running) {
          console.log('Daemon Status: running');
          console.log(`  PID: ${pid}`);
          console.log('  Transport: NDJSON stdio (per-client processes)');
          console.log(`  Log: ${logFile}`);
        } else {
          console.log('Daemon Status: not running');
          console.log(`  Log: ${logFile}`);
        }
      })
  )
  .addCommand(
    new Command('logs')
      .description('Show daemon logs')
      .option('-f, --follow', 'Follow log output')
      .option('-n, --lines <number>', 'Number of lines to show', '50')
      .action(async options => {
        const logFile = daemonLogPath();

        let content = '';
        try {
          content = await fs.readFile(logFile, 'utf-8');
        } catch {
          console.log('No daemon log file found. Run a graph first (daemon stderr is logged).');
          return;
        }

        const lines = content.split('\n');
        const numLines = Math.max(1, parseInt(options.lines, 10) || 50);
        console.log(lines.slice(-numLines).join('\n'));

        if (!options.follow) return;

        console.log(`\nFollowing ${logFile} (Ctrl+C to stop)...`);
        let position = Buffer.byteLength(content);
        const timer = setInterval(async () => {
          try {
            const stat = await fs.stat(logFile);
            if (stat.size < position) position = 0;
            if (stat.size > position) {
              const handle = await fs.open(logFile, 'r');
              try {
                const length = stat.size - position;
                const buffer = Buffer.alloc(length);
                await handle.read(buffer, 0, length, position);
                process.stdout.write(buffer.toString());
              } finally {
                await handle.close();
              }
              position = stat.size;
            }
          } catch {
            // Log rotation or deletion; keep waiting.
          }
        }, 300);

        await new Promise<void>(resolve => {
          const stop = () => {
            clearInterval(timer);
            resolve();
          };
          process.once('SIGINT', stop);
          process.once('SIGTERM', stop);
        });
      })
  );
