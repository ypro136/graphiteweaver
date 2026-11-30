import * as path from 'path';
import * as fs from 'fs';
import { Command } from 'commander';
import { createInteractiveApprovalHandler } from '../utils/approval.js';
import { createDaemonClient, executeGraphViaDaemon } from '../utils/daemon-client.js';
import { createProjectResolver } from '../utils/project-resolver.js';
import type { ExecutionLogEntry } from '@graphiteweaver/shared';
import { GraphExecutor, RunReporter, ReportingExecutor } from '@graphiteweaver/graph-executor';
import type { GraphDefinition, ExecutionContext } from '@graphiteweaver/shared';
import type { SimulationConfig, RunReportOptions } from '@graphiteweaver/graph-executor';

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

export const runReportCommand = new Command('run:report')
  .description('Execute a graph with full context logging and generate a human-readable report')
  .argument('[task_prompt]', 'Task description')
  .option('-g, --graph <ID>', "Graph ID (default: project default or 'semif-loop')")
  .option('-r, --resume <CHECKPOINT_ID>', 'Resume from checkpoint')
  .option('--continue', 'Continue last run in project')
  .option('--vars <KEY=VALUE>...', 'Initial variables (repeatable)')
  .option('--output <PATH>', 'Output file path for the report (default: .graphiteweaver/runs/<run-id>/report.txt)')
  .option('--seed <NUMBER>', 'Random seed for reproducible simulation')
  .option('--config <PATH>', 'Simulation config JSON file')
  .option('--vars-file <PATH>', 'Initial variables from JSON file')
  .option('--no-simulation', 'Disable simulation (run through daemon)')
  .option('--simulate-all', 'Simulate all nodes locally (no daemon)')
  .option('--include-full-context', 'Include full context snapshots in report')
  .action(async (taskPrompt, options) => {
    const isJson = false; // Force human-readable output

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
        graphId = projectInfo?.graphId || 'semif-loop';
      }
      // GRAPHITEWEAVER_PLANNER=1 upgrades the default single-loop mode to the planner
      if (
        graphId === 'single-loop' &&
        ['1', 'true', 'yes'].includes((process.env.GRAPHITEWEAVER_PLANNER || '').toLowerCase())
      ) {
        graphId = 'planner';
      }

      // --continue resumes the latest checkpoint in the project
      let resumeFrom: string | undefined = options.resume;
      if (options.continue && !resumeFrom) {
        const listClient = createDaemonClient({ projectRoot });
        await listClient.start();
        const response = await listClient.sendAndWait('checkpoint:list', {});
        const checkpoints = response.payload as CheckpointInfoPayload[];
        if (checkpoints.length === 0) {
          const message = 'No checkpoints found to continue';
          console.error(`❌ ${message}`);
          process.exit(1);
        }
        resumeFrom = checkpoints[0].id;
        if (!options.graph && checkpoints[0].graphId) {
          graphId = checkpoints[0].graphId;
        }
      }

      // When resuming without an explicit graph, use the graph recorded in the checkpoint
      if (resumeFrom && !options.graph) {
        const infoClient = createDaemonClient({ projectRoot });
        try {
          await infoClient.start();
          const response = await infoClient.sendAndWait(
            'checkpoint:show',
            { checkpointId: resumeFrom }
          );
          const info = response.payload as { graphId?: string };
          if (info?.graphId) {
            graphId = info.graphId;
          }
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
            try {
              value = JSON.parse(value as string);
            } catch {
              // Keep as string
            }
            initialVariables[key] = value;
          }
        }
      }

      if (options.varsFile) {
        const varsContent = fs.readFileSync(options.varsFile, 'utf-8');
        const fileVars = JSON.parse(varsContent);
        Object.assign(initialVariables, fileVars);
      }

      // Load graph definition
      let graphDef: any;
      const graphsDir = path.join('/media/ypro136/data/progs/harness/graphs');
      const graphPath = path.join(graphsDir, `${graphId}.json`);
      if (fs.existsSync(graphPath)) {
        const graphContent = fs.readFileSync(graphPath, 'utf-8');
        graphDef = JSON.parse(graphContent);
      } else if (fs.existsSync(path.join(projectRoot, 'graphs', `${graphId}.json`))) {
        const graphContent = fs.readFileSync(path.join(projectRoot, 'graphs', `${graphId}.json`), 'utf-8');
        graphDef = JSON.parse(graphContent);
      } else {
        console.error(`❌ Graph not found: ${graphId}`);
        process.exit(1);
      }

      // Parse simulation config if provided
      let simulationConfig: SimulationConfig = { nodeTypes: {}, seed: undefined };
      if (options.config) {
        const configContent = fs.readFileSync(options.config, 'utf-8');
        simulationConfig = JSON.parse(configContent);
      }

      // Create output directory
      const outputDir = options.outputDir || path.join(projectRoot, '.graphiteweaver', 'runs');
      const runTimestamp = Date.now();
      const runId = `run-${runTimestamp}-${Math.random().toString(36).slice(2, 8)}`;
      const runDir = path.join(outputDir, runId);
      fs.mkdirSync(runDir, { recursive: true });

      // Output file path
      const outputPath = options.output || path.join(runDir, 'report.txt');

      // Load graph definition
      const graph = graphDef as GraphDefinition;

      // Create RunReporter
      const { RunReporter: RunReporterClass, ReportingExecutor } = await import('@graphiteweaver/graph-executor');
      const runReporter = new RunReporterClass(graph, {
        outputPath,
        includeFullContext: options.includeFullContext,
        randomSeed: options.seed ? parseInt(options.seed) : undefined,
        simulationConfig,
        maxLogEntries: 10000,
      });

      runReporter.initialize(graph);

      // Create GraphExecutor
      const { GraphExecutor: GraphExecutorClass } = await import('@graphiteweaver/graph-executor');
      const executor = new GraphExecutorClass(projectRoot);

      // Create ReportingExecutor wrapper
      const reportingExecutor = new ReportingExecutor(executor, runReporter);

      console.log(`🚀 Executing graph: ${graphId}`);
      console.log(`📁 Project: ${projectRoot}`);
      console.log(`📝 Task: ${taskPrompt || '(none)'}`);
      console.log(`📊 Report will be saved to: ${outputPath}`);
      console.log('');

      const executionContext: ExecutionContext = {
        runId,
        graphId: graph.id,
        projectRoot,
        variables: initialVariables,
        fileOps: [],
        skills: [],
        subagents: [],
      };

      // Run the graph through the reporting executor
      try {
        for await (const message of reportingExecutor.execute(graph, executionContext)) {
          // Messages are processed by the ReportingExecutor and yielded
        }

        // Finalize report
        await runReporter.finalize('COMPLETED', executionContext.variables);
        console.log(`\n📊 Report saved to: ${outputPath}`);
        console.log(`✅ Graph execution completed`);
        
      } catch (error) {
        console.error('Execution error:', error);
        await runReporter.finalize('FAILED', executionContext.variables);
        throw error;
      }

    } catch (error) {
      console.error(`\n❌ Error: ${error}`);
      process.exit(1);
    }
  });