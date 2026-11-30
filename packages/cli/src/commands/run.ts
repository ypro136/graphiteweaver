import * as path from 'path';
import * as fs from 'fs';
import { createInterface } from 'node:readline/promises';
import { Command } from 'commander';
import { createInteractiveApprovalHandler } from '../utils/approval.js';
import { createDaemonClient, executeGraphViaDaemon } from '../utils/daemon-client.js';
import { createProjectResolver } from '../utils/project-resolver.js';
import type { ExecutionLogEntry } from '@graphiteweaver/shared';

interface RunResult {
  success: boolean;
  log: ExecutionLogEntry[];
  error?: string;
}

interface CheckpointInfoPayload {
  id: string;
  graphId?: string;
}

interface ValidationPayload {
  valid: boolean;
  errors?: Array<{ message: string }>;
  warnings?: Array<{ message: string }>;
}

function printResult(result: RunResult, duration: number, isJson: boolean): void {
  if (isJson) {
    console.log(
      JSON.stringify({
        success: result.success,
        duration,
        log: result.log,
        error: result.error,
      })
    );
    return;
  }

  if (result.success) {
    console.log(`\n✅ Graph completed successfully in ${duration}ms`);
  } else {
    console.log(`\n❌ Graph failed after ${duration}ms`);
    if (result.error) console.log(`   Error: ${result.error}`);
  }

  if (result.log.length > 0) {
    console.log('\n📋 Execution Log:');
    for (const entry of result.log) {
      const time = new Date(entry.timestamp).toLocaleTimeString();
      console.log(`  [${time}] ${entry.nodeType}: ${entry.message}`);
    }
  }
}

/** Watch the project and invoke `onChange` after a debounced file change. */
async function watchProject(projectRoot: string, onChange: () => Promise<void>): Promise<void> {
  let timer: NodeJS.Timeout | null = null;
  let running = false;

  const watcher = fs.watch(projectRoot, { recursive: true }, (_event, filename) => {
    if (!filename) return;
    const name = filename.toString();
    if (
      name.includes('.graphiteweaver') ||
      name.includes('node_modules') ||
      name.includes('.git') ||
      name.includes('dist') ||
      name.includes('.turbo')
    ) {
      return;
    }

    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      if (running) return;
      running = true;
      try {
        await onChange();
      } finally {
        running = false;
      }
    }, 300);
  });

  await new Promise<void>(resolve => {
    const stop = () => {
      watcher.close();
      if (timer) clearTimeout(timer);
      resolve();
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  });
}

export const runCommand = new Command('run')
  .description('Execute a graph with optional task prompt')
  .argument('[task_prompt]', 'Task description')
  .option('-g, --graph <ID>', "Graph ID (default: project default or 'single-loop')")
  .option('-r, --resume <CHECKPOINT_ID>', 'Resume from checkpoint')
  .option('--continue', 'Continue last run in project')
  .option('--vars <KEY=VALUE>...', 'Initial variables (repeatable)')
  .option('--watch', 'Watch mode: re-run on file changes')
  .option('--dry-run', 'Validate graph without executing')
  .option('--json', 'Output as JSON')
  .option('-y, --yes', 'Auto-approve human-in-the-loop prompts (non-interactive)')
  .option('--project <PATH>', 'Project root path (default: auto-detect)')
  .action(async (taskPrompt, options) => {
    const isJson = options.json || false;

    try {
      // Resolve project root
      const projectResolver = createProjectResolver();
      const projectRoot = options.project
        ? path.resolve(options.project)
        : projectResolver.findProject('.')?.path || process.cwd();

      // Determine graph ID
      let graphId = options.graph;
      if (!graphId) {
        const projectInfo = projectResolver.findProject(projectRoot);
        graphId = projectInfo?.graphId || 'single-loop';
      }
      // GRAPHITEWEAVER_PLANNER=1 upgrades the default single-loop mode to the planner
      // (FR-018, SC-006). Report the graph that will actually run.
      if (
        graphId === 'single-loop' &&
        ['1', 'true', 'yes'].includes((process.env.GRAPHITEWEAVER_PLANNER || '').toLowerCase())
      ) {
        graphId = 'planner';
      }

      // --continue resumes the latest checkpoint in the project (FR-012).
      let resumeFrom: string | undefined = options.resume;
      if (options.continue && !resumeFrom) {
        const listClient = createDaemonClient({ projectRoot });
        try {
          await listClient.start();
          const response = await listClient.sendAndWait<CheckpointInfoPayload[]>(
            'checkpoint:list',
            {}
          );
          const checkpoints = (response.payload as CheckpointInfoPayload[]) || [];
          if (checkpoints.length === 0) {
            const message = 'No checkpoints found to continue';
            if (isJson) console.log(JSON.stringify({ success: false, error: message }));
            else console.error(`❌ ${message}`);
            process.exit(1);
          }
          resumeFrom = checkpoints[0].id;
          if (!options.graph && checkpoints[0].graphId) {
            graphId = checkpoints[0].graphId;
          }
        } finally {
          await listClient.stop();
        }
      }

      // When resuming without an explicit graph, use the graph recorded in the
      // checkpoint so the restored run continues the correct graph.
      if (resumeFrom && !options.graph) {
        const infoClient = createDaemonClient({ projectRoot });
        try {
          await infoClient.start();
          const response = await infoClient.sendAndWait<{ graphId?: string }>('checkpoint:show', {
            checkpointId: resumeFrom,
          });
          const info = response.payload as { graphId?: string };
          if (info?.graphId) {
            graphId = info.graphId;
          }
        } catch {
          // Fall back to the project/default graph if the checkpoint is missing.
        } finally {
          await infoClient.stop();
        }
      }

      // Parse variables
      const initialVariables: Record<string, unknown> = { task: taskPrompt || '' };
      if (options.vars) {
        for (const varStr of options.vars) {
          const [key, ...valueParts] = varStr.split('=');
          if (key && valueParts.length > 0) {
            let value: unknown = valueParts.join('=');
            // Try to parse as JSON
            try {
              value = JSON.parse(value as string);
            } catch {
              // Keep as string
            }
            initialVariables[key] = value;
          }
        }
      }

      if (options.dryRun) {
        // Validate the graph through the daemon (real GraphValidator run).
        const client = createDaemonClient({ projectRoot });
        try {
          await client.start();
          const response = await client.sendAndWait<ValidationPayload>('graph:validate', {
            graphId,
            projectRoot,
          });
          const payload = response.payload as ValidationPayload;
          const errors = (payload.errors || []).map(error => error.message);
          const warnings = (payload.warnings || []).map(warning => warning.message);

          if (isJson) {
            console.log(
              JSON.stringify({
                success: payload.valid,
                dryRun: true,
                graphId,
                variables: initialVariables,
                errors,
                warnings,
              })
            );
          } else {
            if (payload.valid) {
              console.log(`✓ Dry run successful for graph: ${graphId}`);
            } else {
              console.log(`❌ Dry run failed for graph: ${graphId}`);
            }
            for (const warning of warnings) console.log(`   ⚠ ${warning}`);
            for (const error of errors) console.log(`   ✗ ${error}`);
          }
          process.exitCode = payload.valid ? 0 : 1;
          return;
        } finally {
          await client.stop();
        }
      }

      if (!isJson) {
        console.log(`🚀 Executing graph: ${graphId}`);
        console.log(`📁 Project: ${projectRoot}`);
        if (taskPrompt) console.log(`📝 Task: ${taskPrompt}`);
      }

      const executeOnce = async (): Promise<{ result: RunResult; duration: number }> => {
        const startTime = Date.now();
        // Interactive sessions answer approvals; --yes/--json/non-TTY runs are
        // explicitly headless and auto-approve (FR-011, plan R-009).
        const interactive = !options.yes && !isJson && !!process.stdin.isTTY;
        const rl = interactive
          ? createInterface({ input: process.stdin, output: process.stdout })
          : null;
        try {
          const approvalHandler = rl
            ? createInteractiveApprovalHandler(prompt => rl.question(prompt))
            : undefined;
          const result = await executeGraphViaDaemon(
            graphId,
            projectRoot,
            initialVariables,
            resumeFrom,
            approvalHandler
          );
          return { result, duration: Date.now() - startTime };
        } finally {
          rl?.close();
        }
      };

      const first = await executeOnce();
      printResult(first.result, first.duration, isJson);

      if (options.watch) {
        if (!isJson) {
          console.log('\n👀 Watching for changes (Ctrl+C to stop)...');
        }
        await watchProject(projectRoot, async () => {
          const next = await executeOnce();
          printResult(next.result, next.duration, isJson);
        });
        return;
      }

      process.exit(first.result.success ? 0 : 1);
    } catch (error) {
      const err = error as Error;

      if (isJson) {
        console.log(
          JSON.stringify({
            success: false,
            error: err.message,
          })
        );
      } else {
        console.error(`\n❌ Error: ${err.message}`);
      }

      process.exit(1);
    }
  });
