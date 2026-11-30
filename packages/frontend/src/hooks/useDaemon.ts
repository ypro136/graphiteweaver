import { useCallback, useEffect, useState } from 'react';
import { useExecutionStore } from '../stores/executionStore';
import { useProjectStore } from '../stores/projectStore';
import { createDaemonClient } from '@graphiteweaver/frontend/services/daemonClient';
import type { ProjectInfo, DiscoveredSkill, LoadedSkill } from '@graphiteweaver/shared';

export function useDaemon() {
  const [isConnected, setIsConnected] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const { addLogEntry, startExecution, completeExecution, setCurrentNode } = useExecutionStore();
  const projectRoot = useProjectStore(state => state.currentProject?.path);
  // The desktop shell runs the daemon over stdio NDJSON (Constitution VII).
  const transport = 'stdio' as const;
  // stdio NDJSON client (Constitution VII).
  const [client] = useState(() => createDaemonClient({ transport, projectRoot }));

  // Avoid unused variable warnings
  void addLogEntry;
  void startExecution;
  void completeExecution;
  void setCurrentNode;

  useEffect(() => {
    let cancelled = false;
    setIsStarting(true);
    client
      .connect()
      .then(() => {
        if (!cancelled) setIsConnected(true);
      })
      .catch(() => {
        if (!cancelled) setIsConnected(false);
      })
      .finally(() => {
        if (!cancelled) setIsStarting(false);
      });

    const onClose = () => setIsConnected(false);
    const onError = () => setIsConnected(false);
    const onHeartbeatFailed = () => setIsConnected(false);
    client.on('close', onClose);
    client.on('error', onError);
    client.on('heartbeat:failed', onHeartbeatFailed);

    return () => {
      cancelled = true;
      client.off('close', onClose);
      client.off('error', onError);
      client.off('heartbeat:failed', onHeartbeatFailed);
      void client.disconnect();
    };
  }, [client]);

  const start = useCallback(async () => {
    if (!client.isConnectedToDaemon()) {
      await client.connect();
    }
    setIsConnected(true);
  }, [client]);

  const stop = useCallback(async () => {
    await client.disconnect();
    setIsConnected(false);
  }, [client]);

  const executeGraph = useCallback(
    async (_graphId: string, _projectRoot: string, _options: any = {}) => {
      // Implementation would send graph:execute to daemon
    },
    []
  );

  const sendMessage = useCallback(async <T extends string>(_type: T, _payload: any) => {
    // Implementation would send message to daemon
  }, []);

  const listProjects = useCallback(async (): Promise<ProjectInfo[]> => {
    try {
      const response = await client.sendAndWait('project:list', {});
      return response.payload as ProjectInfo[];
    } catch {
      return [];
    }
  }, [client]);

  const createProject = useCallback(
    async (name: string, path: string): Promise<ProjectInfo> => {
      const response = await client.sendAndWait('project:create', { name, path });
      return response.payload as ProjectInfo;
    },
    [client]
  );

  const deleteProject = useCallback(
    async (nameOrPath: string): Promise<void> => {
      await client.deleteProject(nameOrPath);
    },
    [client]
  );

  const discoverSkills = useCallback(
    async (projectRoot?: string): Promise<DiscoveredSkill[]> => {
      try {
        const response = await client.sendAndWait('skill:discover', { projectRoot });
        return response.payload as DiscoveredSkill[];
      } catch {
        return [];
      }
    },
    [client]
  );

  const loadSkill = useCallback(
    async (
      skillName: string,
      projectRoot?: string,
      loadFull = false
    ): Promise<LoadedSkill | null> => {
      try {
        const response = await client.sendAndWait('skill:load', {
          skillName,
          projectRoot,
          loadFull,
        });
        return response.payload as LoadedSkill;
      } catch {
        return null;
      }
    },
    [client]
  );

  const listCheckpoints = useCallback(
    async (graphId: string, runId?: string) => {
      return client.listCheckpoints(graphId, runId);
    },
    [client]
  );

  const showCheckpoint = useCallback(
    async (checkpointId: string) => {
      return client.showCheckpoint(checkpointId);
    },
    [client]
  );

  const deleteCheckpoint = useCallback(
    async (checkpointId: string) => {
      return client.deleteCheckpoint(checkpointId);
    },
    [client]
  );

  const pruneCheckpoints = useCallback(
    async (days = 30) => {
      return client.pruneCheckpoints(days);
    },
    [client]
  );

  const restoreCheckpoint = useCallback(
    async (checkpointId: string) => {
      return client.restoreCheckpoint(checkpointId);
    },
    [client]
  );

  return {
    isConnected,
    isStarting,
    start,
    stop,
    executeGraph,
    sendMessage,
    listProjects,
    createProject,
    deleteProject,
    discoverSkills,
    loadSkill,
    listCheckpoints,
    showCheckpoint,
    deleteCheckpoint,
    pruneCheckpoints,
    restoreCheckpoint,
  };
}
