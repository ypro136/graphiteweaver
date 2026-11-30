import type { ExecutionLogEntry } from '@graphiteweaver/shared';

/**
 * LogBuilder creates execution log entries with timestamps, nodeId, nodeType, message, and level.
 */
export class LogBuilder {
  /**
   * Creates an info-level log entry.
   */
  static info(
    nodeId: string,
    nodeType: string,
    message: string,
    metadata?: Record<string, unknown>
  ): ExecutionLogEntry {
    return {
      timestamp: Date.now(),
      nodeId,
      nodeType,
      message,
      level: 'info',
      metadata,
    };
  }

  /**
   * Creates a debug-level log entry.
   */
  static debug(
    nodeId: string,
    nodeType: string,
    message: string,
    metadata?: Record<string, unknown>
  ): ExecutionLogEntry {
    return {
      timestamp: Date.now(),
      nodeId,
      nodeType,
      message,
      level: 'debug',
      metadata,
    };
  }

  /**
   * Creates a warning-level log entry.
   */
  static warn(
    nodeId: string,
    nodeType: string,
    message: string,
    metadata?: Record<string, unknown>
  ): ExecutionLogEntry {
    return {
      timestamp: Date.now(),
      nodeId,
      nodeType,
      message,
      level: 'warn',
      metadata,
    };
  }

  /**
   * Creates an error-level log entry.
   */
  static error(
    nodeId: string,
    nodeType: string,
    message: string,
    metadata?: Record<string, unknown>
  ): ExecutionLogEntry {
    return {
      timestamp: Date.now(),
      nodeId,
      nodeType,
      message,
      level: 'error',
      metadata,
    };
  }

  /**
   * Creates a log entry with custom level.
   */
  static create(
    nodeId: string,
    nodeType: string,
    message: string,
    level: 'debug' | 'info' | 'warn' | 'error',
    metadata?: Record<string, unknown>
  ): ExecutionLogEntry {
    return {
      timestamp: Date.now(),
      nodeId,
      nodeType,
      message,
      level,
      metadata,
    };
  }
}
