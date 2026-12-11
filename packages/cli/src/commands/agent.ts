import { Command } from 'commander';
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createDaemonClient } from '../utils/daemon-client.js';
import { resolveProjectRoot } from '../utils/project-resolver.js';

export interface AgentConfig {
  id: string;
  name: string;
  description?: string;
  model: string;
  temperature: number;
  max_tokens: number;
  tool_allowlist: string[];
  tool_blocklist: string[];
  permission_rules: Record<string, unknown>[];
}

/** Agents are a list in the backend schema; tolerate a legacy dict shape. */
export function normalizeAgents(raw: unknown): AgentConfig[] {
  if (Array.isArray(raw)) {
    return raw as AgentConfig[];
  }
  if (raw && typeof raw === 'object') {
    return Object.values(raw as Record<string, AgentConfig>);
  }
  return [];
}

export function upsertAgent(agents: AgentConfig[], next: AgentConfig): AgentConfig[] {
  const index = agents.findIndex(agent => agent.id === next.id);
  if (index === -1) {
    return [...agents, next];
  }
  const copy = [...agents];
  copy[index] = next;
  return copy;
}

export function removeAgent(agents: AgentConfig[], id: string): AgentConfig[] {
  return agents.filter(agent => agent.id !== id);
}

function agentValue(agent: AgentConfig, snake: keyof AgentConfig, camel: string): unknown {
  return (
    (agent as unknown as Record<string, unknown>)[snake] ??
    (agent as unknown as Record<string, unknown>)[camel]
  );
}

function printAgent(agent: AgentConfig): void {
  console.log(`Agent: ${agent.id} (${agent.name})`);
  console.log(`Description: ${agent.description || 'N/A'}`);
  console.log(`Model: ${agent.model}`);
  console.log(`Temperature: ${agentValue(agent, 'temperature', 'temperature')}`);
  console.log(`Max tokens: ${agentValue(agent, 'max_tokens', 'maxTokens')}`);
  const allowlist = agentValue(agent, 'tool_allowlist', 'toolAllowlist') as string[] | undefined;
  const blocklist = agentValue(agent, 'tool_blocklist', 'toolBlocklist') as string[] | undefined;
  console.log(`Tool allowlist: ${allowlist?.join(', ') || 'all'}`);
  console.log(`Tool blocklist: ${blocklist?.join(', ') || 'none'}`);
}

async function loadAgents(client: ReturnType<typeof createDaemonClient>): Promise<AgentConfig[]> {
  const response = await client.sendAndWait('config:get', {});
  const config = response.payload.config as { agents?: unknown } | undefined;
  return normalizeAgents(config?.agents);
}

async function saveAgents(
  client: ReturnType<typeof createDaemonClient>,
  agents: AgentConfig[]
): Promise<void> {
  // Set the whole list as one value; setting `agents.<id>` would create a dict
  // and corrupt the schema (FR-013).
  await client.sendAndWait('config:set', { path: 'agents', value: agents });
}

export const agentCommand = new Command('agent')
  .description('Agent management')
  .addCommand(
    new Command('list')
      .description('List configured agents')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async options => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();
        try {
          const agents = await loadAgents(client);
          if (options.json) {
            console.log(JSON.stringify(agents, null, 2));
          } else if (agents.length === 0) {
            console.log('No agents configured');
          } else {
            console.log('Configured agents:');
            for (const agent of agents) {
              printAgent(agent);
              console.log('');
            }
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('show')
      .description('Show agent configuration')
      .argument('<agent_id>', 'Agent ID')
      .option('-p, --project <path>', 'Project root path')
      .option('--json', 'Output as JSON')
      .action(async (agentId, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();
        try {
          const agent = (await loadAgents(client)).find(candidate => candidate.id === agentId);
          if (!agent) {
            console.error(`Agent not found: ${agentId}`);
            process.exitCode = 1;
            return;
          }
          if (options.json) {
            console.log(JSON.stringify(agent, null, 2));
          } else {
            printAgent(agent);
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('create')
      .description('Create new agent config')
      .argument('<id>', 'Agent ID')
      .option('-p, --project <path>', 'Project root path')
      .option('-n, --name <name>', 'Agent display name')
      .option('-m, --model <model>', 'Model ID')
      .option('-d, --description <text>', 'Agent description')
      .option('--temperature <num>', 'Temperature', '0.1')
      .option('--max-tokens <num>', 'Max tokens', '8192')
      .option('--json', 'Output as JSON')
      .action(async (id, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();
        try {
          const agent: AgentConfig = {
            id,
            name: options.name || id,
            description: options.description || '',
            model: options.model || 'anthropic/claude-3.5-sonnet',
            temperature: parseFloat(options.temperature),
            max_tokens: parseInt(options.maxTokens, 10),
            tool_allowlist: [],
            tool_blocklist: [],
            permission_rules: [],
          };
          const agents = upsertAgent(await loadAgents(client), agent);
          await saveAgents(client, agents);
          if (options.json) {
            console.log(JSON.stringify({ success: true, agent }, null, 2));
          } else {
            console.log(`Created agent: ${id}`);
            console.log(`Run "harness agent show ${id}" to verify`);
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('edit')
      .description('Edit agent config (opens $EDITOR)')
      .argument('<agent_id>', 'Agent ID')
      .option('-p, --project <path>', 'Project root path')
      .action(async (agentId, options) => {
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();
        try {
          const agents = await loadAgents(client);
          const agent = agents.find(candidate => candidate.id === agentId);
          if (!agent) {
            console.error(`Agent not found: ${agentId}`);
            process.exitCode = 1;
            return;
          }

          const editor = process.env.EDITOR || process.env.VISUAL || 'vi';
          const tempFile = path.join(
            os.tmpdir(),
            `graphiteweaver-agent-${agentId}-${Date.now()}.json`
          );
          fs.writeFileSync(tempFile, JSON.stringify(agent, null, 2));
          try {
            const result = spawnSync(editor, [tempFile], { stdio: 'inherit' });
            if (result.error || result.status !== 0) {
              console.error(
                `Editor exited with an error: ${result.error?.message || result.status}`
              );
              process.exitCode = 1;
              return;
            }
            const edited = JSON.parse(fs.readFileSync(tempFile, 'utf-8')) as AgentConfig;
            edited.id = agentId;
            await saveAgents(client, upsertAgent(agents, edited));
            console.log(`Updated agent: ${agentId}`);
          } finally {
            fs.rmSync(tempFile, { force: true });
          }
        } finally {
          await client.stop();
        }
      })
  )
  .addCommand(
    new Command('delete')
      .description('Delete agent config')
      .argument('<agent_id>', 'Agent ID')
      .option('-p, --project <path>', 'Project root path')
      .option('-f, --force', 'Force delete without confirmation')
      .action(async (agentId, options) => {
        if (!options.force) {
          console.log(`About to delete agent: ${agentId}`);
          console.log('Use --force to confirm');
          process.exitCode = 1;
          return;
        }
        const projectRoot = await resolveProjectRoot(options.project);
        const client = createDaemonClient({ projectRoot });
        await client.start();
        try {
          const agents = removeAgent(await loadAgents(client), agentId);
          await saveAgents(client, agents);
          console.log(`Deleted agent: ${agentId}`);
        } finally {
          await client.stop();
        }
      })
  );
