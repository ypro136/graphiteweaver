import type { CheckpointInfo } from '@graphiteweaver/shared';

export const checkpointService = {
  async list(_graphId?: string): Promise<CheckpointInfo[]> {
    // In a real implementation, this would call the daemon
    return [];
  },

  async show(_checkpointId: string): Promise<CheckpointInfo | null> {
    // In a real implementation, this would call the daemon
    return null;
  },

  async restore(_checkpointId: string): Promise<void> {
    // In a real implementation, this would call the daemon
  },

  async delete(_checkpointId: string): Promise<void> {
    // In a real implementation, this would call the daemon
  },

  async prune(_days: number): Promise<number> {
    // In a real implementation, this would call the daemon
    return 0;
  },
};
