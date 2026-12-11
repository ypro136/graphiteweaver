import { useCallback } from 'react';
import { useDaemonContext } from '../contexts/DaemonContext';

/**
 * Hook for daemon lifecycle management.
 * Provides access to the shared daemon client and connection state.
 * 
 * This hook must be used within a DaemonProvider.
 */
export function useDaemon() {
  const {
    client,
    isConnected,
    isStarting,
    connect,
    disconnect,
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
  } = useDaemonContext();

  const start = useCallback(async () => {
    await connect();
  }, [connect]);

  const stop = useCallback(async () => {
    await disconnect();
  }, [disconnect]);

  return {
    // Connection state
    isConnected,
    isStarting,
    client,
    
    // Connection control
    start,
    stop,
    
    // Graph execution (streaming)
    executeGraph,
    // Graph execution (wait for completion)
    executeGraphAndWait,
    
    // Request/response messaging
    sendMessage: sendAndWait,
    send,
    
    // Project operations
    listProjects,
    createProject,
    deleteProject,
    
    // Skill operations
    discoverSkills,
    loadSkill,
    
    // Checkpoint operations
    listCheckpoints,
    showCheckpoint,
    deleteCheckpoint,
    pruneCheckpoints,
    restoreCheckpoint,
    
    // Graph operations
    saveGraph,
    loadGraph,
    
    // Health
    healthCheck,
  };
}
