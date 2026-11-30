import { Command } from 'commander';
import { createDaemonClient, executeGraphViaDaemon } from '../utils/daemon-client.js';
import { resolveProjectRoot } from '../utils/project-resolver.js';
import { createInteractiveApprovalHandler } from '../utils/approval.js';
import * as readline from 'readline';

export const replCommand = new Command('repl')
  .description('Start interactive REPL session')
  .option('--project <PATH>', 'Project to use')
  .option('--graph <ID>', 'Graph to use')
  .action(async options => {
    const projectRoot = await resolveProjectRoot(options.project);
    const defaultGraph = options.graph || 'single-loop';

    const client = createDaemonClient({ projectRoot });
    await client.start();

    console.log('Harness REPL');
    console.log('============');
    console.log(`Project: ${projectRoot}`);
    console.log(`Default graph: ${defaultGraph}`);
    console.log('Type /help for commands, /exit to quit');
    console.log('');

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: 'harness> ',
    });

    let currentGraph = defaultGraph;
    let lastRunId: string | null = null;

    const commands: Record<string, (args: string[]) => Promise<void>> = {
      help: async () => {
        console.log('Available commands:');
        console.log('  /help                 - Show this help');
        console.log('  /exit                 - Exit REPL');
        console.log('  /graph <id>           - Set default graph');
        console.log('  /run [prompt]         - Run graph with optional prompt');
        console.log('  /resume <checkpoint>  - Resume from checkpoint');
        console.log('  /pause                - Pause current run');
        console.log('  /resume-run           - Resume paused run');
        console.log('  /stop                 - Stop current run');
        console.log('  /step                 - Single step execution');
        console.log('  /status               - Show daemon status');
        console.log('  /checkpoints [graph]  - List checkpoints');
        console.log('  /config               - Show config');
        console.log('  /skills               - List skills');
        console.log('  /projects             - List projects');
        console.log('  /clear                - Clear screen');
      },
      exit: async () => {
        console.log('Goodbye!');
        await client.stop();
        process.exit(0);
      },
      graph: async args => {
        if (args.length === 0) {
          console.log(`Current graph: ${currentGraph}`);
        } else {
          currentGraph = args[0];
          console.log(`Default graph set to: ${currentGraph}`);
        }
      },
      run: async args => {
        const prompt = args.join(' ');
        try {
          const question = (text: string) =>
            new Promise<string>(resolve => rl.question(text, resolve));
          const approvalHandler = process.stdin.isTTY
            ? createInteractiveApprovalHandler(question)
            : undefined;
          const result = await executeGraphViaDaemon(
            currentGraph,
            projectRoot,
            { task: prompt },
            undefined,
            approvalHandler
          );
          lastRunId = result.runId || null;
          if (result.success) {
            console.log('Execution completed successfully');
          } else {
            console.log(`Execution failed: ${result.error}`);
          }
          for (const entry of result.log) {
            console.log(`  [${entry.nodeType}] ${entry.message}`);
          }
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      },
      resume: async args => {
        if (args.length === 0) {
          console.log('Usage: /resume <checkpoint_id>');
          return;
        }
        const checkpointId = args[0];
        try {
          const result = await executeGraphViaDaemon(
            currentGraph,
            projectRoot,
            { task: '' },
            checkpointId
          );
          if (result.success) {
            console.log('Resumed and completed successfully');
          } else {
            console.log(`Resumed but failed: ${result.error}`);
          }
          for (const entry of result.log) {
            console.log(`  [${entry.nodeType}] ${entry.message}`);
          }
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      },
      pause: async () => {
        if (!lastRunId) {
          console.log('No active run to pause');
          return;
        }
        try {
          await client.sendAndWait('graph:pause', { runId: lastRunId });
          console.log(`Run ${lastRunId} paused`);
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      },
      'resume-run': async () => {
        if (!lastRunId) {
          console.log('No paused run to resume');
          return;
        }
        try {
          await client.sendAndWait('graph:resume', { runId: lastRunId });
          console.log(`Run ${lastRunId} resumed`);
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      },
      stop: async () => {
        if (!lastRunId) {
          console.log('No active run to stop');
          return;
        }
        try {
          await client.sendAndWait('graph:stop', { runId: lastRunId });
          console.log(`Run ${lastRunId} stopped`);
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      },
      step: async () => {
        if (!lastRunId) {
          console.log('No active run to step');
          return;
        }
        try {
          await client.sendAndWait('graph:step', { runId: lastRunId });
          console.log(`Step executed for run ${lastRunId}`);
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      },
      status: async () => {
        try {
          const response = await client.sendAndWait('health:check', {});
          const status = response.payload;
          console.log('Daemon Status:');
          console.log(`  Status: ${status.status}`);
          console.log(`  Backend Version: ${status.backendVersion}`);
          console.log(`  LangGraph Version: ${status.langGraphVersion}`);
          console.log(`  Python Version: ${status.pythonVersion}`);
          console.log(`  Uptime: ${status.uptimeSeconds}s`);
          console.log(`  Active Runs: ${status.activeRuns}`);
          console.log(`  Memory: ${status.memoryUsageMb} MB`);
          console.log(`  Database: ${status.databaseStatus}`);
          console.log(`  Checkpoint Store: ${status.checkpointStore}`);
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      },
      checkpoints: async args => {
        const graphId = args[0];
        try {
          const response = await client.sendAndWait('checkpoint:list', { graphId });
          const checkpoints = response.payload;
          if (!checkpoints || checkpoints.length === 0) {
            console.log('No checkpoints found');
          } else {
            console.log('Checkpoints:');
            for (const c of checkpoints) {
              console.log(
                `  ${c.id} (${c.graphId}) - ${new Date(c.createdAt).toLocaleString()} - Node: ${c.nodeId}`
              );
            }
          }
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      },
      config: async () => {
        try {
          const response = await client.sendAndWait('config:get', {});
          const config = response.payload.config;
          console.log('Configuration:');
          printConfig(config, '', response.payload.sources);
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      },
      skills: async () => {
        try {
          const response = await client.sendAndWait('skill:discover', { projectRoot });
          const skills = response.payload;
          if (!skills || skills.length === 0) {
            console.log('No skills found');
          } else {
            console.log('Skills:');
            for (const s of skills) {
              console.log(`  ${s.name} (${s.source}) - ${s.frontmatter?.description || 'N/A'}`);
            }
          }
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      },
      projects: async () => {
        try {
          const response = await client.sendAndWait('project:list', {});
          const projects = response.payload;
          if (!projects || projects.length === 0) {
            console.log('No projects found');
          } else {
            console.log('Projects:');
            for (const p of projects) {
              console.log(`  ${p.name} (${p.path}) - Graph: ${p.graphId || 'N/A'}`);
            }
          }
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      },
      clear: async () => {
        console.clear();
      },
    };

    rl.prompt();

    rl.on('line', async line => {
      const trimmed = line.trim();

      if (!trimmed) {
        rl.prompt();
        return;
      }

      if (trimmed.startsWith('/')) {
        const parts = trimmed.slice(1).split(/\s+/);
        const cmd = parts[0];
        const args = parts.slice(1);

        if (commands[cmd]) {
          try {
            await commands[cmd](args);
          } catch (err) {
            console.error(`Error: ${err}`);
          }
        } else {
          console.log(`Unknown command: /${cmd}. Type /help for help.`);
        }
      } else {
        // Treat as graph run prompt
        try {
          const result = await executeGraphViaDaemon(currentGraph, projectRoot, { task: trimmed });
          lastRunId = result.runId || null;
          if (result.success) {
            console.log('Execution completed successfully');
          } else {
            console.log(`Execution failed: ${result.error}`);
          }
          for (const entry of result.log) {
            console.log(`  [${entry.nodeType}] ${entry.message}`);
          }
        } catch (err) {
          console.error(`Error: ${err}`);
        }
      }

      rl.prompt();
    });

    rl.on('close', async () => {
      console.log('\nGoodbye!');
      await client.stop();
      process.exit(0);
    });
  });

function printConfig(obj: any, prefix: string, sources: any): void {
  for (const [key, value] of Object.entries(obj)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    const source = sources[key] || 'default';

    if (value && typeof value === 'object' && !Array.isArray(value)) {
      printConfig(value, fullPath, sources[key] || {});
    } else {
      console.log(`  ${fullPath} = ${JSON.stringify(value)} (source: ${source})`);
    }
  }
}
