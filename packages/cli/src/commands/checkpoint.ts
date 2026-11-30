import { Command } from 'commander';
import { createDaemonClient, executeGraphViaDaemon } from '../utils/daemon-client.js';
import { resolveProjectRoot } from '../utils/project-resolver.js';

export const checkpointCommand = new Command('checkpoint')
  .description('Checkpoint management')
  .addCommand(
    new Command('list')
      .description('List checkpoints')
      .argument('[graph_id]', 'Graph ID')
      .option('-p, --project <path>', 'Project root path')
      .option('-r, --run <id>', 'Run ID')
      .option('--json', 'Output as JSON')
      .action(async (graphId, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('checkpoint:list', {
            graphId,
            runId: options.run,
          });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            const checkpoints = response.payload;
            if (!checkpoints || checkpoints.length === 0) {
              console.log('No checkpoints found');
            } else {
              console.log('Checkpoints:');
              for (const c of checkpoints) {
                const date = new Date(c.createdAt).toLocaleString();
                console.log(`  ${c.id} (${c.graphId})`);
                console.log(`    Run: ${c.runId}`);
                console.log(`    Node: ${c.nodeId}`);
                console.log(`    Created: ${date}`);
                console.log(`    Size: ${c.sizeBytes} bytes`);
              }
            }
          }
        } catch (error) {
          const err = error as Error;
          if (options.json) {
            console.log(JSON.stringify({ success: false, error: err.message }));
          } else {
            console.error(`Error: ${err.message}`);
          }
          process.exitCode = 1;
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('show')
      .description('Show checkpoint details')
      .argument('<checkpoint_id>', 'Checkpoint ID')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async (checkpointId, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('checkpoint:show', { checkpointId });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            const c = response.payload;
            console.log(`Checkpoint: ${c.id}`);
            console.log(`Graph: ${c.graphId}`);
            console.log(`Run: ${c.runId}`);
            console.log(`Node: ${c.nodeId}`);
            console.log(`Created: ${new Date(c.createdAt).toLocaleString()}`);
            console.log(`Size: ${c.sizeBytes} bytes`);
            if (c.metadata) {
              console.log('Metadata:');
              console.log(JSON.stringify(c.metadata, null, 2));
            }
          }
        } catch (error) {
          const err = error as Error;
          if (options.json) {
            console.log(JSON.stringify({ success: false, error: err.message }));
          } else {
            console.error(`Error: ${err.message}`);
          }
          process.exitCode = 1;
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('restore')
      .description('Restore from checkpoint')
      .argument('<checkpoint_id>', 'Checkpoint ID')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async (checkpointId, options) => {
        const projectRoot = await resolveProjectRoot(options.project);

        // Resolve the graph recorded in the checkpoint, then continue the run
        // through `run --resume` (FR-009, SC-008).
        let graphId = 'single-loop';
        const infoClient = createDaemonClient({ projectRoot });
        try {
          await infoClient.start();
          const response = await infoClient.sendAndWait<{ graphId?: string }>('checkpoint:show', {
            checkpointId,
          });
          const info = response.payload as { graphId?: string };
          if (info?.graphId) graphId = info.graphId;
        } catch {
          // Fall back to the default graph; execute will report the error.
        } finally {
          await infoClient.stop();
        }

        const result = await executeGraphViaDaemon(graphId, projectRoot, {}, checkpointId);

        if (options.json) {
          console.log(
            JSON.stringify(
              {
                success: result.success,
                checkpointId,
                graphId,
                log: result.log,
                error: result.error,
              },
              null,
              2
            )
          );
        } else if (result.success) {
          if (result.log.length === 0) {
            console.log(`Checkpoint ${checkpointId} has no remaining nodes (run already complete)`);
          } else {
            console.log(`Resumed and completed from checkpoint: ${checkpointId}`);
            for (const entry of result.log) {
              console.log(`  [${entry.nodeType}] ${entry.message}`);
            }
          }
        } else {
          console.error(`Failed to resume from checkpoint: ${result.error}`);
          process.exitCode = 1;
        }
      })
  )
  .addCommand(
    new Command('delete')
      .description('Delete checkpoint')
      .argument('<checkpoint_id>', 'Checkpoint ID')
      .option('-p, --project <path>', 'Project root path')
      .option('-f, --force', 'Force delete without confirmation')
      .action(async (checkpointId, options) => {
        if (!options.force) {
          console.log(`About to delete checkpoint: ${checkpointId}`);
          console.log('Use --force to confirm');
          process.exit(1);
        }

        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          await client.sendAndWait('checkpoint:delete', { checkpointId });
          console.log(`Deleted checkpoint: ${checkpointId}`);
        } catch (error) {
          console.error(`Error: ${(error as Error).message}`);
          process.exitCode = 1;
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('prune')
      .description('Delete checkpoints older than N days (default: 30)')
      .argument('[days]', 'Days')
      .option('-p, --project <path>', 'Project root path')
      .option('-f, --force', 'Force prune without confirmation')
      .action(async (days, options) => {
        const daysNum = parseInt(days || '30', 10);

        if (!options.force) {
          console.log(`About to delete checkpoints older than ${daysNum} days`);
          console.log('Use --force to confirm');
          process.exit(1);
        }

        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('checkpoint:prune', { days: daysNum });
          const deleted = response.payload?.deleted || 0;
          console.log(`Pruned ${deleted} checkpoints older than ${daysNum} days`);
        } catch (error) {
          console.error(`Error: ${(error as Error).message}`);
          process.exitCode = 1;
        } finally {
          await client.stop();
        }
      })
  );
