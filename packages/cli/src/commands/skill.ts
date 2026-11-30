import { Command } from 'commander';
import { createDaemonClient } from '../utils/daemon-client.js';
import { resolveProjectRoot } from '../utils/project-resolver.js';
import * as fs from 'fs/promises';
import * as path from 'path';

export const skillCommand = new Command('skill')
  .description('Skill management')
  .addCommand(
    new Command('list')
      .description('List discovered skills')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('skill:discover', { projectRoot });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            const skills = response.payload;
            if (!skills || skills.length === 0) {
              console.log('No skills found');
            } else {
              console.log('Discovered skills:');
              for (const s of skills) {
                console.log(`  ${s.name} (${s.source})`);
                console.log(`    Path: ${s.path}`);
                console.log(`    Description: ${s.frontmatter?.description || 'N/A'}`);
                console.log(`    Auto-invoke: ${s.frontmatter?.autoInvoke ? 'yes' : 'no'}`);
              }
            }
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('show')
      .description('Show skill frontmatter')
      .argument('<skill_name>', 'Skill name')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async (skillName, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('skill:load', {
            skillName,
            projectRoot,
            loadFull: false,
          });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            const skill = response.payload;
            console.log(`Skill: ${skill.name}`);
            console.log(`Source: ${skill.source}`);
            console.log(`Path: ${skill.path}`);
            console.log('Frontmatter:');
            console.log(JSON.stringify(skill.frontmatter, null, 2));
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('load')
      .description('Load and show full skill content')
      .argument('<skill_name>', 'Skill name')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async (skillName, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('skill:load', {
            skillName,
            projectRoot,
            loadFull: true,
          });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            const skill = response.payload;
            console.log(`Skill: ${skill.name}`);
            console.log(`Source: ${skill.source}`);
            console.log(`Path: ${skill.path}`);
            console.log('---');
            console.log(skill.content);
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('discover')
      .description('Re-scan for skills')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          const response = await client.sendAndWait('skill:discover', { projectRoot });

          if (options.json) {
            console.log(JSON.stringify(response.payload, null, 2));
          } else {
            console.log('Skill discovery complete');
            const skills = response.payload;
            console.log(`Found ${skills.length} skills`);
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('create')
      .description('Create new skill file')
      .argument('<name>', 'Skill name')
      .argument('[path]', 'Skill path (default: project/.graphiteweaver/skills/)')
      .option('-p, --project <path>', 'Project root path')
      .option('-d, --description <text>', 'Skill description')
      .option('--auto-invoke', 'Auto-invoke on matching triggers')
      .option('--trigger <keyword>', 'Trigger keyword (repeatable)')
      .action(async (name, skillPath, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const targetDir = skillPath
          ? path.resolve(skillPath)
          : path.join(projectRoot, '.graphiteweaver', 'skills');
        const targetPath = path.join(targetDir, `${name}.md`);

        await fs.mkdir(targetDir, { recursive: true });

        const triggers = options.trigger
          ? Array.isArray(options.trigger)
            ? options.trigger
            : [options.trigger]
          : [];

        const frontmatter = {
          name,
          description: options.description || `Skill: ${name}`,
          version: '1.0.0',
          author: 'user',
          tags: [],
          autoInvoke: options.autoInvoke || false,
          triggers,
        };

        const content = `---\n${Object.entries(frontmatter)
          .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
          .join(
            '\n'
          )}\n---\n\n# ${name}\n\n${frontmatter.description}\n\n## Usage\n\nDescribe how to use this skill.\n`;

        await fs.writeFile(targetPath, content);

        console.log(`Created skill: ${name}`);
        console.log(`Path: ${targetPath}`);
        console.log('Run "harness skill discover" to register it');
      })
  )
  .addCommand(
    new Command('edit')
      .description('Edit skill in $EDITOR')
      .argument('<skill_name>', 'Skill name')
      .option('-p, --project <path>', 'Project root path')
      .action(async (skillName, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();

        try {
          // First discover to find the skill path
          const discoverResponse = await client.sendAndWait('skill:discover', { projectRoot });
          const skills = discoverResponse.payload;
          const skill = skills.find((s: any) => s.name === skillName);

          if (!skill) {
            console.error(`Skill not found: ${skillName}`);
            process.exit(1);
          }

          const editor = process.env.EDITOR || process.env.VISUAL || 'vi';
          console.log(`Opening ${skill.path} in ${editor}...`);
          console.log('Editor integration not implemented in CLI. Please open the file manually.');
        } finally {
          await client.stop();
        }
      })
  );
