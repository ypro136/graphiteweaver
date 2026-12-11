import { createContext, useContext, useEffect, useRef, useState, useCallback, ReactNode } from 'react';
import { createDaemonClient, type DaemonClient, executeGraphOnClient } from '@harness/frontend/services/daemonClient';
import { useProjectStore } from '../stores/projectStore';
import { useToastStore } from '../stores/toastStore';
import type { ExecutionLogEntry } from '@graphiteweaver/shared';

export interface ExecuteGraphResult {
  success: boolean;
  log: ExecutionLogEntry[];
  runId?: string;
  error?: string;
}

/** Queued command for execution when daemon reconnects. */
interface QueuedCommand {
  type: 'sendAndWait' | 'send';
  messageType: import('@graphiteweaver/shared').ProtocolMessageType;
  payload: unknown;
  timeoutMs?: number;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

interface DaemonContextValue {
  client: DaemonClient | null;
  isConnected: boolean;
  isStarting: boolean;
  isReconnecting: boolean;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  reconnect: () => Promise<void>;
  executeGraph: (
    graphId: string,
    initialVariables?: Record<string, unknown>,
    resumeFromCheckpoint?: string,
    configOverrides?: Record<string, unknown>
  ) => AsyncIterable<import('@graphiteweaver/shared').ProtocolMessage>;
  executeGraphAndWait: (
    graphId: string,
    initialVariables?: Record<string, unknown>,
    resumeFromCheckpoint?: string,
    configOverrides?: Record<string, unknown>
  ) => Promise<ExecuteGraphResult>;
  sendAndWait: <T = unknown>(
    type: import('@graphiteweaver/shared').ProtocolMessageType,
    payload: unknown,
    timeoutMs?: number
  ) => Promise<import('@graphiteweaver/shared').ProtocolMessage<T>>;
  send: (type: import('@graphiteweaver/shared').ProtocolMessageType, payload: unknown) => void;
  listProjects: () => Promise<import('@graphiteweaver/shared').ProjectInfo[]>;
  createProject: (name: string, path: string) => Promise<import('@graphiteweaver/shared').ProjectInfo>;
  deleteProject: (nameOrPath: string) => Promise<void>;
  discoverSkills: (projectRoot?: string) => Promise<import('@graphiteweaver/shared').DiscoveredSkill[]>;
  loadSkill: (
    skillName: string,
    projectRoot?: string,
    loadFull?: boolean
  ) => Promise<import('@graphiteweaver/shared').LoadedSkill | null>;
  listCheckpoints: (graphId: string, runId?: string) => Promise<import('@graphiteweaver/shared').CheckpointInfo[]>;
  showCheckpoint: (checkpointId: string) => Promise<import('@graphiteweaver/shared').CheckpointInfo>;
  deleteCheckpoint: (checkpointId: string) => Promise<void>;
  pruneCheckpoints: (days?: number) => Promise<{ deleted: number }>;
  restoreCheckpoint: (checkpointId: string) => Promise<unknown>;
  saveGraph: (graph: unknown, projectRoot?: string) => Promise<unknown>;
  loadGraph: (graphId: string, projectRoot?: string) => Promise<unknown>;
  healthCheck: () => Promise<unknown>;
}

const DaemonContext = createContext<DaemonContextValue | null>(null);

export function useDaemonContext(): DaemonContextValue {
  const context = useContext(DaemonContext);
  if (!context) {
    throw new Error('useDaemonContext must be used within a DaemonProvider');
  }
  return context;
}

interface DaemonProviderProps {
  children: ReactNode;
}

export function DaemonProvider({ children }: DaemonProviderProps) {
  const projectRoot = useProjectStore(state => state.currentProject?.path);
  const addToast = useToastStore(state => state.addToast);
  const [client, setClient] = useState<DaemonClient | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const clientRef = useRef<DaemonClient | null>(null);
  const cancelledRef = useRef(false);
  // Command queue for when daemon is disconnected
  const commandQueueRef = useRef<QueuedCommand[]>([]);
  // Reconnect state
  const reconnectAttemptRef = useRef(0);
  const maxReconnectAttempts = 5;
  const baseReconnectDelayMs = 1000;

  // Create or recreate client when projectRoot changes
  useEffect(() => {
    const newClient = createDaemonClient({ projectRoot });
    clientRef.current = newClient;
    setClient(newClient);
  }, [projectRoot]);

  // Process queued commands when reconnected
  const flushCommandQueue = useCallback(async () => {
    const queue = commandQueueRef.current;
    if (queue.length === 0) return;

    commandQueueRef.current = []; // Clear queue to avoid re-processing

    for (const cmd of queue) {
      try {
        if (cmd.type === 'sendAndWait') {
          const result = await clientRef.current?.sendAndWait(cmd.messageType, cmd.payload, cmd.timeoutMs);
          cmd.resolve(result);
        } else if (cmd.type === 'send') {
          clientRef.current?.send(cmd.messageType, cmd.payload);
          cmd.resolve(undefined);
        }
      } catch (error) {
        cmd.reject(error instanceof Error ? error : new Error('Command failed'));
      }
    }
  }, []);

  // Connection lifecycle
  const connect = useCallback(async () => {
    const currentClient = clientRef.current;
    if (!currentClient) {
      throw new Error('Daemon client not initialized');
    }
    if (currentClient.isConnectedToDaemon()) {
      setIsConnected(true);
      return;
    }
    setIsStarting(true);
    try {
      await currentClient.connect();
      setIsConnected(true);
      reconnectAttemptRef.current = 0; // Reset on successful connection
      await flushCommandQueue();
    } catch (error) {
      setIsConnected(false);
      throw error;
    } finally {
      setIsStarting(false);
    }
  }, [flushCommandQueue]);

  const disconnect = useCallback(async () => {
    const currentClient = clientRef.current;
    if (!currentClient) return;
    await currentClient.disconnect();
    setIsConnected(false);
  }, []);

  // Reconnect with exponential backoff
  const reconnect = useCallback(async () => {
    if (isReconnecting || !clientRef.current) return;

    setIsReconnecting(true);
    const maxAttempts = maxReconnectAttempts;

    while (reconnectAttemptRef.current < maxAttempts) {
      reconnectAttemptRef.current++;
      const delay = baseReconnectDelayMs * Math.pow(2, reconnectAttemptRef.current - 1);
      addToast({ message: `Reconnecting to daemon (attempt ${reconnectAttemptRef.current}/${maxAttempts})...`, type: 'info' });

      await new Promise(resolve => setTimeout(resolve, delay));

      try {
        await connect();
        addToast({ message: 'Reconnected to daemon', type: 'success' });
        return;
      } catch (error) {
        console.warn(`Reconnect attempt ${reconnectAttemptRef.current} failed:`, error);
      }
    }

    // All attempts failed
    setIsReconnecting(false);
    reconnectAttemptRef.current = 0;
    addToast({ message: 'Failed to reconnect to daemon after maximum attempts', type: 'error' });
    throw new Error('Failed to reconnect to daemon');
  }, [connect, addToast]);

  // Handle connection events
  useEffect(() => {
    const currentClient = clientRef.current;
    if (!currentClient) return;

    cancelledRef.current = false;

    const handleClose = () => {
      if (!cancelledRef.current) {
        setIsConnected(false);
        // Attempt auto-reconnect on unexpected close
        if (!cancelledRef.current && currentClient.isConnectedToDaemon()) {
          void reconnect();
        }
      }
    };
    const handleError = () => {
      if (!cancelledRef.current) setIsConnected(false);
    };
    const handleHeartbeatFailed = () => {
      if (!cancelledRef.current) {
        setIsConnected(false);
        // Heartbeat failure triggers reconnect
        void reconnect();
      }
    };

    currentClient.on('close', handleClose);
    currentClient.on('error', handleError);
    currentClient.on('heartbeat:failed', handleHeartbeatFailed);

    // Auto-connect on mount
    void currentClient
      .connect()
      .then(() => {
        if (!cancelledRef.current) setIsConnected(true);
      })
      .catch(() => {
        if (!cancelledRef.current) setIsConnected(false);
      });

    return () => {
      cancelledRef.current = true;
      currentClient.off('close', handleClose);
      currentClient.off('error', handleError);
      currentClient.off('heartbeat:failed', handleHeartbeatFailed);
      void currentClient.disconnect();
    };
  }, [client]);

  // Expose client methods
  const executeGraph = useCallback(
    async function* (
      graphId: string,
      initialVariables?: Record<string, unknown>,
      resumeFromCheckpoint?: string,
      configOverrides?: Record<string, unknown>
    ) {
      const currentClient = clientRef.current;
      if (!currentClient) {
        throw new Error('Daemon client not initialized');
      }
      if (!currentClient.isConnectedToDaemon()) {
        await currentClient.connect();
      }
      setIsConnected(true);

      yield* currentClient.executeGraph(graphId, initialVariables, resumeFromCheckpoint, configOverrides);
    },
    []
  );

  const executeGraphAndWait = useCallback(
    async (
      graphId: string,
      initialVariables?: Record<string, unknown>,
      resumeFromCheckpoint?: string,
      configOverrides?: Record<string, unknown>
    ): Promise<ExecuteGraphResult> => {
      const currentClient = clientRef.current;
      if (!currentClient) {
        throw new Error('Daemon client not initialized');
      }
      if (!currentClient.isConnectedToDaemon()) {
        await currentClient.connect();
      }
      setIsConnected(true);

      return executeGraphOnClient(currentClient, graphId, initialVariables, resumeFromCheckpoint, configOverrides);
    },
    []
  );

  const sendAndWait = useCallback(
    async <T = unknown>(
      type: import('@graphiteweaver/shared').ProtocolMessageType,
      payload: unknown,
      timeoutMs: number = 30000
    ) => {
      const currentClient = clientRef.current;
      if (!currentClient) {
        throw new Error('Daemon client not initialized');
      }
      // If connected, send immediately
      if (currentClient.isConnectedToDaemon()) {
        setIsConnected(true);
        return currentClient.sendAndWait<T>(type, payload, timeoutMs);
      }
      // If disconnected, queue the command
      return new Promise((resolve, reject) => {
        commandQueueRef.current.push({
          type: 'sendAndWait',
          messageType: type,
          payload,
          timeoutMs,
          resolve: resolve as (value: unknown) => void,
          reject,
        });
        // Trigger reconnect if not already attempting
        if (!isReconnecting && !isStarting) {
          void reconnect();
        }
      });
    },
    [isReconnecting, isStarting, reconnect]
  );

  const send = useCallback(
    (type: import('@graphiteweaver/shared').ProtocolMessageType, payload: unknown) => {
      const currentClient = clientRef.current;
      if (!currentClient) {
        throw new Error('Daemon client not initialized');
      }
      // If connected, send immediately
      if (currentClient.isConnectedToDaemon()) {
        currentClient.send(type, payload);
        return;
      }
      // If disconnected, queue the command (fire-and-forget)
      commandQueueRef.current.push({
        type: 'send',
        messageType: type,
        payload,
        resolve: () => {},
        reject: () => {},
      });
      // Trigger reconnect if not already attempting
      if (!isReconnecting && !isStarting) {
        void reconnect();
      }
    },
    [isReconnecting, isStarting, reconnect]
  );

  // Project operations
  const listProjects = useCallback(async () => {
    try {
      const response = await sendAndWait('project:list', {});
      return response.payload as import('@graphiteweaver/shared').ProjectInfo[];
    } catch {
      return [];
    }
  }, [sendAndWait]);

  const createProject = useCallback(
    async (name: string, path: string) => {
      const response = await sendAndWait('project:create', { name, path });
      return response.payload as import('@graphiteweaver/shared').ProjectInfo;
    },
    [sendAndWait]
  );

  const deleteProject = useCallback(
    async (nameOrPath: string) => {
      const currentClient = clientRef.current;
      if (!currentClient) throw new Error('Daemon client not initialized');
      await currentClient.deleteProject(nameOrPath);
    },
    []
  );

  // Skill operations
  const discoverSkills = useCallback(
    async (projectRoot?: string) => {
      try {
        const response = await sendAndWait('skill:discover', { projectRoot });
        return response.payload as import('@graphiteweaver/shared').DiscoveredSkill[];
      } catch {
        return [];
      }
    },
    [sendAndWait]
  );

  const loadSkill = useCallback(
    async (skillName: string, projectRoot?: string, loadFull = false) => {
      try {
        const response = await sendAndWait('skill:load', { skillName, projectRoot, loadFull });
        return response.payload as import('@graphiteweaver/shared').LoadedSkill;
      } catch {
        return null;
      }
    },
    [sendAndWait]
  );

  // Checkpoint operations
  const listCheckpoints = useCallback(
    async (graphId: string, runId?: string) => {
      const currentClient = clientRef.current;
      if (!currentClient) throw new Error('Daemon client not initialized');
      return currentClient.listCheckpoints(graphId, runId) as Promise<import('@graphiteweaver/shared').CheckpointInfo[]>;
    },
    []
  );

  const showCheckpoint = useCallback(
    async (checkpointId: string) => {
      const currentClient = clientRef.current;
      if (!currentClient) throw new Error('Daemon client not initialized');
      return currentClient.showCheckpoint(checkpointId) as Promise<import('@graphiteweaver/shared').CheckpointInfo>;
    },
    []
  );

  const deleteCheckpoint = useCallback(
    async (checkpointId: string) => {
      const currentClient = clientRef.current;
      if (!currentClient) throw new Error('Daemon client not initialized');
      await currentClient.deleteCheckpoint(checkpointId);
    },
    []
  );

  const pruneCheckpoints = useCallback(
    async (days = 30) => {
      const currentClient = clientRef.current;
      if (!currentClient) throw new Error('Daemon client not initialized');
      return currentClient.pruneCheckpoints(days) as Promise<{ deleted: number }>;
    },
    []
  );

  const restoreCheckpoint = useCallback(
    async (checkpointId: string) => {
      const currentClient = clientRef.current;
      if (!currentClient) throw new Error('Daemon client not initialized');
      return currentClient.restoreCheckpoint(checkpointId);
    },
    []
  );

  // Graph operations
  const saveGraph = useCallback(
    async (graph: unknown, projectRoot?: string) => {
      const currentClient = clientRef.current;
      if (!currentClient) throw new Error('Daemon client not initialized');
      return currentClient.saveGraph(graph, projectRoot);
    },
    []
  );

  const loadGraph = useCallback(
    async (graphId: string, projectRoot?: string) => {
      const currentClient = clientRef.current;
      if (!currentClient) throw new Error('Daemon client not initialized');
      return currentClient.loadGraph(graphId, projectRoot);
    },
    []
  );

  const healthCheck = useCallback(async () => {
    const currentClient = clientRef.current;
    if (!currentClient) throw new Error('Daemon client not initialized');
    return currentClient.healthCheck();
  }, []);

  const value: DaemonContextValue = {
    client,
    isConnected,
    isStarting,
    isReconnecting,
    connect,
    disconnect,
    reconnect,
    executeGraph,
    executeGraphAndWait,
    sendAndWait,
    send,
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
    saveGraph,
    loadGraph,
    healthCheck,
  };

  return <DaemonContext.Provider value={value}>{children}</DaemonContext.Provider>;
}
