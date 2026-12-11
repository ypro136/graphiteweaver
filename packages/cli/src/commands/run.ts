import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { createInterface } from 'node:readline/promises';
import { Command } from 'commander';
import { createInteractiveApprovalHandler } from '../utils/approval.js';
import { createDaemonClient } from '../utils/daemon-client.js';
import { createProjectResolver } from '../utils/project-resolver.js';
import { GraphValidator, migrateGraph } from '@graphiteweaver/graph-executor/validation';
import type { GraphDefinition } from '@graphiteweaver/shared';
import type { ExecutionLogEntry, GraphStartedPayload } from '@graphiteweaver/shared';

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

/**
 * Load graph from project's .graphiteweaver/graph.json
 */
async function loadProjectGraph(projectRoot: string): Promise<GraphDefinition | null> {
  const graphPath = path.join(projectRoot, '.graphiteweaver', 'graph.json');
  if (!fs.existsSync(graphPath)) {
    return null;
  }
  try {
    const content = fs.readFileSync(graphPath, 'utf-8');
    return JSON.parse(content) as GraphDefinition;
  } catch {
    return null;
  }
}

/**
 * Validate graph locally before daemon spawn.
 * Returns validation errors if any, empty array if valid.
 * Includes handle compatibility checks (FR-007, FR-015).
 */
async function validateGraphLocally(graph: GraphDefinition): Promise<{ valid: boolean; errors: string[]; warnings: string[] }> {
  const validator = new GraphValidator();
  const result = validator.validateGraph(graph);
  return {
    valid: result.valid,
    errors: result.errors.map(e => e.message),
    warnings: result.warnings.map(w => w.message),
  };
}

function printResult(
  result: RunResult,
  duration: number,
  isJson: boolean,
  isVerbose: boolean = false
): void {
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

  if (result.log.length > 0 && !isVerbose) {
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
  .option('-v, --verbose', 'Verbose NDJSON output')
  .option('-y, --yes', 'Auto-approve human-in-the-loop prompts (non-interactive)')
  .option('--project <PATH>', 'Project root path (default: auto-detect)')
  .option('--config <OVERRIDES>', 'JSON config overrides (e.g., \'{"maxParallelNodes":2}\')')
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

      // Local graph validation before daemon spawn (FR-007, FR-015).
      // Load graph from project, auto-migrate older schemas on load (FR-008),
      // then run handle compatibility checks locally. Skip if resuming
      // (checkpoint restore handles validation).
      if (!resumeFrom) {
        const graph = await loadProjectGraph(projectRoot);
        if (graph) {
          // Auto-migrate the graph to the current schema on load (FR-008).
          const migration = migrateGraph(graph);
          const workingGraph = migration.graph;
          if (migration.migrated && !isJson && !options.verbose) {
            console.log(
              `🔄 Graph auto-migrated from v${migration.fromVersion} to v${migration.toVersion}: ${migration.changes.join(
                '; '
              )}`
            );
          }
          const validation = await validateGraphLocally(workingGraph);
          if (!validation.valid) {
            if (isJson) {
              console.log(
                JSON.stringify({
                  success: false,
                  error: 'Graph validation failed',
                  validationErrors: validation.errors,
                  validationWarnings: validation.warnings,
                })
              );
            } else {
              console.error(`❌ Graph validation failed for: ${graphId}`);
              for (const warning of validation.warnings) console.error(`   ⚠ ${warning}`);
              for (const error of validation.errors) console.error(`   ✗ ${error}`);
            }
            process.exit(1);
          }
          if (!isJson && !options.verbose && validation.warnings.length > 0) {
            for (const warning of validation.warnings) console.log(`   ⚠ ${warning}`);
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

      if (!isJson && !options.verbose) {
        console.log(`🚀 Executing graph: ${graphId}`);
        console.log(`📁 Project: ${projectRoot}`);
        if (taskPrompt) console.log(`📝 Task: ${taskPrompt}`);
      }

      // Determine if using ad-hoc checkpoint (no --project specified)
      const isAdhoc = !options.project;
      const checkpointDir = isAdhoc
        ? path.join(os.homedir(), '.harness', 'ad-hoc')
        : path.join(projectRoot, '.harness');

      // Ensure checkpoint directory exists
      if (isAdhoc) {
        fs.mkdirSync(checkpointDir, { recursive: true });
      }

      // Graceful shutdown handling
      let shutdownRequested = false;
      const handleShutdown = async (client: any) => {
        if (shutdownRequested) return;
        shutdownRequested = true;
        if (!isJson && !options.verbose) {
          console.log('\n🛑 Shutdown requested, stopping graph...');
        }
        try {
          // Send graph:stop to daemon
          await client.sendAndWait('graph:stop', { runId: currentRunId, reason: 'SIGINT' });
        } catch {
          // Ignore errors during shutdown
        }
        await client.stop();
        if (!isJson && !options.verbose) {
          console.log('👋 Daemon stopped gracefully');
        }
      };

      let currentRunId: string | undefined;
      let currentClient: any = null;

      const executeOnce = async (): Promise<{ result: RunResult; duration: number }> => {
        const startTime = Date.now();
        const isVerbose = options.verbose;
        const isHeadless = options.yes || isJson || isVerbose || !process.stdin.isTTY;

        const rl = !isHeadless
          ? createInterface({ input: process.stdin, output: process.stdout })
          : null;

        const client = createDaemonClient({
          projectRoot,
          approvalHandler: rl
            ? createInteractiveApprovalHandler(prompt => rl.question(prompt))
            : undefined,
        });
        currentClient = client;

        try {
          await client.start();

          const log: ExecutionLogEntry[] = [];
          let success = false;
          let error: string | undefined;

          // Handle streaming with NDJSON output
          for await (const event of client.executeGraph(graphId, initialVariables, resumeFrom)) {
            if (event.type === 'graph:started') {
              currentRunId = (event.payload as GraphStartedPayload)?.runId;
            }

            // Verbose NDJSON output to stdout
            if (isVerbose) {
              console.log(JSON.stringify(event));
            }

            if (event.type === 'execution:log') {
              log.push(event.payload as ExecutionLogEntry);
            } else if (event.type === 'graph:completed') {
              success = true;
              break;
            } else if (event.type === 'graph:failed') {
              error = (event.payload as any)?.error?.message || 'Graph execution failed';
              break;
            }
          }

          return {
            result: { success, log, error },
            duration: Date.now() - startTime,
          };
        } finally {
          rl?.close();
          currentClient = null;
          currentRunId = undefined;
        }
      };

      // Set up signal handlers for graceful shutdown
      const sigintHandler = async () => {
        if (currentClient) {
          await handleShutdown(currentClient);
        }
        process.exit(130); // SIGINT exit code
      };
      const sigtermHandler = async () => {
        if (currentClient) {
          await handleShutdown(currentClient);
        }
        process.exit(143); // SIGTERM exit code
      };
      process.on('SIGINT', sigintHandler);
      process.on('SIGTERM', sigtermHandler);

      const first = await executeOnce();

      // Remove signal handlers
      process.off('SIGINT', sigintHandler);
      process.off('SIGTERM', sigtermHandler);

      printResult(first.result, first.duration, isJson, options.verbose);

      if (options.watch) {
        if (!isJson && !options.verbose) {
          console.log('\n👀 Watching for changes (Ctrl+C to stop)...');
        }
        await watchProject(projectRoot, async () => {
          const next = await executeOnce();
          printResult(next.result, next.duration, isJson, options.verbose);
        });
        return;
      }

      // Exit codes: 0=success, 1=validation, 2=execution, 3=checkpoint, 4=daemon
      let exitCode = first.result.success ? 0 : 2;
      if (first.result.error?.includes('checkpoint') || first.result.error?.includes('resume')) {
        exitCode = 3;
      } else if (
        first.result.error?.includes('daemon') ||
        first.result.error?.includes('connection')
      ) {
        exitCode = 4;
      } else if (
        first.result.error?.includes('validation') ||
        first.result.error?.includes('schema')
      ) {
        exitCode = 1;
      }
      process.exit(exitCode);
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
