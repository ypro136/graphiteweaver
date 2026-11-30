import type { DiscoveredSkill } from '@graphiteweaver/shared';

export interface SkillInfo {
  name: string;
  path: string;
  source: 'global' | 'project' | 'claude' | 'opencode' | 'harness';
  frontmatter: Record<string, unknown>;
  hasContent: boolean;
}

export const skillService = {
  async list(_projectPath?: string): Promise<SkillInfo[]> {
    // In a real implementation, this would call the daemon
    return [];
  },

  async discover(_projectPath?: string): Promise<SkillInfo[]> {
    // In a real implementation, this would call the daemon
    return [];
  },

  async show(_name: string, _projectPath?: string): Promise<DiscoveredSkill | null> {
    // In a real implementation, this would call the daemon
    return null;
  },

  async load(_name: string, _projectPath?: string): Promise<DiscoveredSkill | null> {
    // In a real implementation, this would call the daemon
    return null;
  },

  async create(_name: string, _path?: string): Promise<void> {
    // In a real implementation, this would call the daemon
  },

  async edit(_name: string): Promise<void> {
    // In a real implementation, this would call the daemon
  },
};
