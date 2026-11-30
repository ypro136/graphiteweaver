/** CLI command surface and correlation handling tests (FR-012, T660). */

import { describe, it, expect } from '@jest/globals';
import { runCommand } from './run';
import { graphCommand } from './graph';
import { projectCommand } from './project';
import { configCommand } from './config';
import { skillCommand } from './skill';
import { checkpointCommand } from './checkpoint';
import { daemonCommand } from './daemon';
import { agentCommand } from './agent';
import { doctorCommand } from './doctor';
import { versionCommand } from './version';
import { replCommand } from './repl';
import { resolveCorrelationId } from '../utils/daemon-client';
import type { ProtocolMessage } from '@graphiteweaver/shared';

function names(root: { commands: Array<{ name(): string }> }): string[] {
  return root.commands.map(command => command.name());
}

function longOptions(command: { options: Array<{ long?: string }> }): string[] {
  return command.options.map(option => option.long).filter((value): value is string => !!value);
}

describe('CLI command surface (FR-012)', () => {
  it('run exposes graph/resume/continue/vars/watch/dry-run/json', () => {
    expect(longOptions(runCommand)).toEqual(
      expect.arrayContaining([
        '--graph',
        '--resume',
        '--continue',
        '--vars',
        '--watch',
        '--dry-run',
        '--json',
        '--project',
      ])
    );
  });

  it('graph has all documented subcommands', () => {
    expect(names(graphCommand)).toEqual([
      'list',
      'show',
      'create',
      'edit',
      'delete',
      'export',
      'import',
      'validate',
      'template',
    ]);
  });

  it('project has all documented subcommands', () => {
    expect(names(projectCommand)).toEqual(
      expect.arrayContaining(['list', 'create', 'open', 'close', 'info', 'delete', 'init', 'graph'])
    );
  });

  it('config has all documented subcommands', () => {
    expect(names(configCommand)).toEqual(
      expect.arrayContaining([
        'init',
        'edit',
        'show',
        'get',
        'set',
        'unset',
        'validate',
        'paths',
        'schema',
      ])
    );
  });

  it('skill has all documented subcommands', () => {
    expect(names(skillCommand)).toEqual(
      expect.arrayContaining(['list', 'show', 'load', 'discover', 'create', 'edit'])
    );
  });

  it('checkpoint has all documented subcommands', () => {
    expect(names(checkpointCommand)).toEqual(
      expect.arrayContaining(['list', 'show', 'restore', 'delete', 'prune'])
    );
  });

  it('daemon has all documented subcommands', () => {
    expect(names(daemonCommand)).toEqual(
      expect.arrayContaining(['start', 'stop', 'restart', 'status', 'logs'])
    );
  });

  it('agent has all documented subcommands', () => {
    expect(names(agentCommand)).toEqual(
      expect.arrayContaining(['list', 'show', 'create', 'edit', 'delete'])
    );
  });

  it('doctor, version and repl are registered', () => {
    expect(doctorCommand.name()).toBe('doctor');
    expect(longOptions(doctorCommand)).toEqual(expect.arrayContaining(['--fix', '--json']));
    expect(longOptions(versionCommand)).toContain('--json');
    expect(replCommand.name()).toBe('repl');
  });
});

describe('daemon-client correlation ids (FR-005, FR-012, T661)', () => {
  it('uses an echoed requestId or a req-* payload id only', () => {
    const base = { type: 'health:status', payload: {} } as unknown as ProtocolMessage;
    expect(resolveCorrelationId({ ...base, requestId: 'req-1-1' })).toBe('req-1-1');
    expect(resolveCorrelationId({ ...base, payload: { id: 'req-2-2' } } as ProtocolMessage)).toBe(
      'req-2-2'
    );
    expect(
      resolveCorrelationId({ ...base, payload: { id: 'chk-1' } } as ProtocolMessage)
    ).toBeUndefined();
  });
});
