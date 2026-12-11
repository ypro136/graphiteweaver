import type { DiscoveredSkill } from '@graphiteweaver/shared';

export const skillService = {
  async list(_projectPath?: string): Promise<DiscoveredSkill[]> {
    // In a real implementation, this would call the daemon
    return [];
  },

  async discover(_projectPath?: string): Promise<DiscoveredSkill[]> {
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
