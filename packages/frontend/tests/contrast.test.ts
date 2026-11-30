import { describe, it, expect } from 'vitest';
import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '..');

describe('token contrast gate', () => {
  it('check-contrast.mjs passes for both themes', () => {
    let output = '';
    try {
      output = execSync('node scripts/check-contrast.mjs', { cwd: ROOT, encoding: 'utf8' });
    } catch (error) {
      const stdout = (error as any).stdout ? String((error as any).stdout) : '';
      const stderr = (error as any).stderr ? String((error as any).stderr) : '';
      throw new Error(`check-contrast failed\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
    }
    expect(output).toContain('all 18 pairs pass in both themes.');
  });

  it('declares every required theme token in both :root and .dark', () => {
    const css = readFileSync(path.resolve(ROOT, 'src/styles/globals.css'), 'utf8');
    const required = [
      'background', 'foreground', 'card', 'card-foreground', 'popover', 'popover-foreground',
      'primary', 'primary-foreground', 'secondary', 'secondary-foreground', 'muted',
      'muted-foreground', 'accent', 'accent-foreground', 'destructive', 'destructive-foreground',
      'border', 'input', 'ring', 'connection-text', 'connection-numeric', 'connection-structured',
      'connection-collection', 'connection-unknown', 'condition-badge-background',
      'condition-badge-foreground', 'status-idle', 'status-queued', 'status-running',
      'status-completed', 'status-failed', 'status-waiting', 'status-retrying', 'status-skipped',
      'canvas-grid', 'canvas-selection', 'canvas-minimap',
    ];
    for (const theme of [':root', '.dark']) {
      const block = css.match(new RegExp(`${theme}\\s*\\{([^}]*)\\}`, 's'))?.[1] ?? '';
      for (const token of required) {
        expect(block).toContain(`--${token}:`, `missing --${token} in ${theme}`);
      }
    }
  });
});
