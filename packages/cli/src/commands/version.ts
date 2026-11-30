import { Command } from 'commander';
import { version } from '../../package.json';

export const versionCommand = new Command('version')
  .description('Show version info')
  .option('--json', 'Output as JSON')
  .action(options => {
    if (options.json) {
      console.log(JSON.stringify({ version }, null, 2));
    } else {
      console.log(`harness v${version}`);
    }
  });
