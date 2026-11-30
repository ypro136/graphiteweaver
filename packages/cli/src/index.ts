#!/usr/bin/env node
import { Command } from 'commander';
import { version } from '../package.json';
import { runCommand } from './commands/run.js';
import { runReportCommand } from './commands/run-report.js';
import { graphCommand } from './commands/graph.js';
import { projectCommand } from './commands/project.js';
import { configCommand } from './commands/config.js';
import { skillCommand } from './commands/skill.js';
import { agentCommand } from './commands/agent.js';
import { checkpointCommand } from './commands/checkpoint.js';
import { daemonCommand } from './commands/daemon.js';
import { doctorCommand } from './commands/doctor.js';
import { replCommand } from './commands/repl.js';
import { versionCommand } from './commands/version.js';

const program = new Command();

program
  .name('harness')
  .description('Graph-first LLM harness for software development')
  .version(version)
  .option('-c, --config <PATH>', 'Config file path (default: ~/.config/graphiteweaver/config.yaml)')
  .option('-v, --verbose', 'Verbose output')
  .option('-q, --quiet', 'Quiet mode (errors only)')
  .option('--no-color', 'Disable color output');

program.addCommand(runCommand);
program.addCommand(runReportCommand);
program.addCommand(graphCommand);
program.addCommand(projectCommand);
program.addCommand(configCommand);
program.addCommand(skillCommand);
program.addCommand(agentCommand);
program.addCommand(checkpointCommand);
program.addCommand(daemonCommand);
program.addCommand(doctorCommand);
program.addCommand(replCommand);
program.addCommand(versionCommand);

program.parse();
