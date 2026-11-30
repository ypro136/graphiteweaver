import type { ProjectInfo } from '@graphiteweaver/shared';

export interface CreateProjectParams {
  name: string;
  path?: string;
}

export const projectService = {
  async list(): Promise<ProjectInfo[]> {
    // In a real implementation, this would call the daemon
    return [];
  },

  async create(params: CreateProjectParams): Promise<ProjectInfo> {
    // In a real implementation, this would call the daemon
    return {
      name: params.name,
      path: params.path || '',
      lastOpened: Date.now(),
      hasGraph: false,
      hasConfig: false,
    };
  },

  async open(_name: string): Promise<ProjectInfo> {
    // In a real implementation, this would call the daemon
    return {
      name: '',
      path: '',
      lastOpened: Date.now(),
      hasGraph: false,
      hasConfig: false,
    };
  },

  async close(): Promise<void> {
    // In a real implementation, this would call the daemon
  },

  async getInfo(_name?: string): Promise<ProjectInfo | ProjectInfo[]> {
    // In a real implementation, this would call the daemon
    return [];
  },

  async delete(_name: string): Promise<void> {
    // In a real implementation, this would call the daemon
  },

  async init(_path?: string): Promise<ProjectInfo> {
    // In a real implementation, this would call the daemon
    return {
      name: 'new-project',
      path: '',
      lastOpened: Date.now(),
      hasGraph: false,
      hasConfig: false,
    };
  },

  async setDefaultGraph(_projectName: string, _graphName: string): Promise<void> {
    // In a real implementation, this would call the daemon
  },
};
