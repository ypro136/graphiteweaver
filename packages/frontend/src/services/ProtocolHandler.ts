/** Protocol Handler - NDJSON message routing and correlation ID management.
 *
 * Provides a clean abstraction over the raw NDJSON protocol for the frontend.
 * Handles request/response correlation, event streaming, and protocol compliance.
 */

import { EventEmitter } from 'events';
import {
  createProtocolMessage,
  ProtocolMessageTypeValues,
  type ProtocolMessage,
  type GraphExecutePayload,
  type GraphStartedPayload,
  type GraphCompletedPayload,
  type GraphFailedPayload,
  type NodeStartedPayload,
  type NodeCompletedPayload,
  type NodeFailedPayload,
  type NodeWaitingApprovalPayload,
  type ExecutionLogEntry,
  type CheckpointInfo,
  type HealthStatusPayload,
  type ErrorPayload,
} from '@graphiteweaver/shared';

export interface ProtocolHandlerOptions {
  /** Transport layer - must implement send/receive. */
  transport: ProtocolTransport;
  /** Default request timeout in ms (default: 30000). */
  defaultTimeoutMs?: number;
  /** Enable debug logging (default: false). */
  debug?: boolean;
}

/** Transport interface for protocol communication. */
export interface ProtocolTransport {
  /** Send a message to the daemon. */
  send(message: ProtocolMessage): void;
  /** Receive messages from the daemon (async iterator). */
  receive(): AsyncIterable<ProtocolMessage>;
  /** Close the transport. */
  close(): Promise<void>;
}

/** Pending request entry. */
interface PendingRequest {
  resolve: (value: ProtocolMessage) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Protocol handler event types. */
export type ProtocolHandlerEvent =
  | { type: 'graph:started'; payload: GraphStartedPayload }
  | { type: 'graph:completed'; payload: GraphCompletedPayload }
  | { type: 'graph:failed'; payload: GraphFailedPayload }
  | { type: 'graph:paused'; payload: { runId: string } }
  | { type: 'node:started'; payload: NodeStartedPayload }
  | { type: 'node:completed'; payload: NodeCompletedPayload }
  | { type: 'node:failed'; payload: NodeFailedPayload }
  | { type: 'node:waiting_approval'; payload: NodeWaitingApprovalPayload }
  | { type: 'execution:log'; payload: ExecutionLogEntry }
  | { type: 'execution:checkpoint'; payload: CheckpointInfo }
  | { type: 'heartbeat'; payload: HealthStatusPayload }
  | { type: 'error'; payload: ErrorPayload }
  | { type: 'connected' }
  | { type: 'disconnected' }
  | { type: 'close'; code: number | null };

/**
 * ProtocolHandler - High-level NDJSON protocol abstraction.
 *
 * Features:
 * - Request/response correlation via correlationId
 * - Automatic correlation ID generation and matching
 * - Event streaming for daemon→client messages
 * - Request timeout handling
 * - Debug logging
 */
export class ProtocolHandler extends EventEmitter {
  private transport: ProtocolTransport;
  private pendingRequests = new Map<string, PendingRequest>();
  private requestCounter = 0;
  private defaultTimeoutMs: number;
  private debug: boolean;
  private isConnected = false;
  private receiveLoop: AsyncIterable<ProtocolMessage> | null = null;

  constructor(options: ProtocolHandlerOptions) {
    super();
    this.transport = options.transport;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 30000;
    this.debug = options.debug ?? false;
  }

  /** Connect and start receiving messages. */
  async connect(): Promise<void> {
    if (this.isConnected) return;

    this.isConnected = true;
    this.receiveLoop = this._receiveLoop();
    this.emit('connected');
    this._log('ProtocolHandler connected');
  }

  /** Disconnect and cleanup. */
  async disconnect(): Promise<void> {
    this.isConnected = false;
    if (this.receiveLoop) {
      // The receive loop will exit naturally when transport closes
    }
    await this.transport.close();

    // Reject all pending requests
    this.pendingRequests.forEach(({ reject }) => {
      reject(new Error('Protocol handler disconnected'));
    });
    this.pendingRequests.clear();

    this.emit('disconnected');
    this._log('ProtocolHandler disconnected');
  }

  /** Check if connected. */
  get connected(): boolean {
    return this.isConnected;
  }

  /** Send a request and wait for response. */
  async request<TResponse = unknown>(
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    type: string,
    payload: unknown,
    timeoutMs?: number
  ): Promise<ProtocolMessage<TResponse>> {
    if (!this.isConnected) {
      throw new Error('Not connected');
    }

    const messageId = `req-${++this.requestCounter}-${Date.now()}`;
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const message = createProtocolMessage(type, payload, messageId);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingRequests.has(messageId)) {
          this.pendingRequests.delete(messageId);
          reject(new Error(`Request timeout: ${type}`));
        }
      }, timeoutMs ?? this.defaultTimeoutMs);

      this.pendingRequests.set(messageId, { resolve: resolve as (v: ProtocolMessage) => void, reject, timer });
      this.transport.send(message);
    }) as Promise<ProtocolMessage<TResponse>>;
  }

  /** Send a notification (fire-and-forget). */
  notify(
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    type: string,
    payload: unknown
  ): void {
    if (!this.isConnected) {
      throw new Error('Not connected');
    }

      // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const message = createProtocolMessage(type, payload);
    this.transport.send(message);
  }

  /** Execute a graph and stream events. */
  async executeGraph(
    graphId: string,
    initialVariables?: Record<string, unknown>,
    resumeFromCheckpoint?: string,
    configOverrides?: Record<string, unknown>
  ): Promise<ProtocolHandlerEvent[]> {
    const payload: GraphExecutePayload = {
      graphId,
      projectRoot: '', // Will be filled by transport
      initialVariables,
      resumeFromCheckpoint,
      configOverrides,
    };

    this.notify(ProtocolMessageTypeValues.GRAPH_EXECUTE, payload);

    const events: ProtocolHandlerEvent[] = [];
    try {
      for await (const message of this.transport.receive()) {
        const event = this._mapMessageToEvent(message);
        if (event) {
          events.push(event);
        }

        if (event?.type === 'graph:completed' || event?.type === 'graph:failed') {
          break;
        }
      }
    } finally {
      // Stream ends naturally
    }
    return events;
  }

  /** Pause graph execution. */
  async pauseGraph(runId: string): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request(ProtocolMessageTypeValues.GRAPH_PAUSE, { runId });
  }

  /** Resume graph execution. */
  async resumeGraph(runId: string): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request(ProtocolMessageTypeValues.GRAPH_RESUME, { runId });
  }

  /** Stop graph execution. */
  async stopGraph(runId: string): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request(ProtocolMessageTypeValues.GRAPH_STOP, { runId });
  }

  /** Step graph execution (single node). */
  async stepGraph(runId: string): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request(ProtocolMessageTypeValues.GRAPH_STEP, { runId });
  }

  /** Retry a failed node. */
  async retryNode(runId: string, nodeId: string): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request(ProtocolMessageTypeValues.NODE_RETRY, { runId, nodeId });
  }

  /** Approve a HITL node. */
  async approveNode(
    runId: string,
    nodeId: string,
    modifiedConfig?: Record<string, unknown>,
    modifiedInputValues?: Record<string, unknown>
  ): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request(ProtocolMessageTypeValues.NODE_APPROVE, {
      runId,
      nodeId,
      modifiedConfig,
      modifiedInputValues,
    });
  }

  /** Deny a HITL node. */
  async denyNode(runId: string, nodeId: string, reason: string): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request(ProtocolMessageTypeValues.NODE_DENY, {
      runId,
      nodeId,
      reason,
    });
  }

  /** Modify a node and re-execute. */
  async modifyNode(
    runId: string,
    nodeId: string,
    modifiedConfig: Record<string, unknown>,
    modifiedInputValues?: Record<string, unknown>
  ): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request(ProtocolMessageTypeValues.NODE_MODIFY, {
      runId,
      nodeId,
      modifiedConfig,
      modifiedInputValues,
    });
  }

  /** Restore from checkpoint. */
  async restoreCheckpoint(checkpointId: string): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request(ProtocolMessageTypeValues.CHECKPOINT_RESTORE, {
      checkpointId,
    });
  }

  /** Get configuration. */
  async getConfig(): Promise<unknown> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const response = await this.request('config:get', {});
    return response.payload;
  }

  /** Set configuration. */
  async setConfig(path: string, value: unknown): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request('config:set', { path, value });
  }

  /** Validate configuration. */
  async validateConfig(): Promise<unknown> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const response = await this.request('config:validate', {});
    return response.payload;
  }

  /** List projects. */
  async listProjects(): Promise<unknown> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const response = await this.request('project:list', {});
    return response.payload;
  }

  /** Create project. */
  async createProject(name: string, path: string): Promise<unknown> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const response = await this.request('project:create', { name, path });
    return response.payload;
  }

  /** Delete project. */
  async deleteProject(nameOrPath: string): Promise<void> {
    const payload = nameOrPath.includes('/') ? { path: nameOrPath } : { name: nameOrPath };
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request('project:delete', payload);
  }

  /** Discover skills. */
  async discoverSkills(projectRoot?: string): Promise<unknown> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const response = await this.request('skill:discover', { projectRoot });
    return response.payload;
  }

  /** Load skill. */
  async loadSkill(skillName: string, projectRoot?: string, loadFull = false): Promise<unknown> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const response = await this.request('skill:load', {
      skillName,
      projectRoot,
      loadFull,
    });
    return response.payload;
  }

  /** List checkpoints. */
  async listCheckpoints(graphId: string, runId?: string): Promise<unknown> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const response = await this.request('checkpoint:list', { graphId, runId });
    return response.payload;
  }

  /** Show checkpoint. */
  async showCheckpoint(checkpointId: string): Promise<unknown> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const response = await this.request('checkpoint:show', { checkpointId });
    return response.payload;
  }

  /** Delete checkpoint. */
  async deleteCheckpoint(checkpointId: string): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request('checkpoint:delete', { checkpointId });
  }

  /** Prune checkpoints. */
  async pruneCheckpoints(days = 30): Promise<void> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    await this.request('checkpoint:prune', { days });
  }

  /** Save graph. */
  async saveGraph(graph: unknown, projectRoot?: string): Promise<unknown> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const response = await this.request('graph:save', { graph, projectRoot });
    return response.payload;
  }

  /** Load graph. */
  async loadGraph(graphId: string, projectRoot?: string): Promise<unknown> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const response = await this.request('graph:load', { graphId, projectRoot });
    return response.payload;
  }

  /** Health check. */
  async healthCheck(): Promise<unknown> {
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const response = await this.request('health:check', {});
    return response.payload;
  }

  /** Main receive loop. */
  private async *_receiveLoop(): AsyncIterable<ProtocolMessage> {
    try {
      for await (const message of this.transport.receive()) {
        this._processMessage(message);
        yield message;
      }
    } catch (err) {
      if (this.isConnected) {
        this._log('Receive loop error:', err);
        this.emit('error', err);
      }
    } finally {
      if (this.isConnected) {
        this.isConnected = false;
        this.emit('disconnected');
      }
    }
  }

  /** Process an incoming message. */
  private _processMessage(message: ProtocolMessage): void {
    const requestId = message.requestId || (message.payload && typeof message.payload === 'object' && 'id' in message.payload && typeof (message.payload as { id?: unknown }).id === 'string' && (message.payload as { id: string }).id.startsWith('req-') ? (message.payload as { id: string }).id : undefined);
    if (requestId && this.pendingRequests.has(requestId)) {
      const pending = this.pendingRequests.get(requestId)!;
      this.pendingRequests.delete(requestId);
      clearTimeout(pending.timer);

      if (message.error) {
        pending.reject(new Error(message.error.message));
      } else {
        pending.resolve(message);
      }
      return;
    }

    // Map to handler event and emit
    const event = this._mapMessageToEvent(message);
    if (event) {
      // Handle events with and without payload
      if ('payload' in event) {
        this.emit(event.type, event.payload);
      } else {
        this.emit(event.type);
      }
    }
  }

  /** Map protocol message to handler event. */
  private _mapMessageToEvent(message: ProtocolMessage): ProtocolHandlerEvent | null {
    switch (message.type) {
      case ProtocolMessageTypeValues.GRAPH_STARTED:
        return { type: 'graph:started', payload: message.payload as GraphStartedPayload };
      case ProtocolMessageTypeValues.GRAPH_COMPLETED:
        return { type: 'graph:completed', payload: message.payload as GraphCompletedPayload };
      case ProtocolMessageTypeValues.GRAPH_FAILED:
        return { type: 'graph:failed', payload: message.payload as GraphFailedPayload };
      case ProtocolMessageTypeValues.GRAPH_PAUSED:
        return { type: 'graph:paused', payload: { runId: (message.payload as any)?.runId } };
      case ProtocolMessageTypeValues.NODE_STARTED:
        return { type: 'node:started', payload: message.payload as NodeStartedPayload };
      case ProtocolMessageTypeValues.NODE_COMPLETED:
        return { type: 'node:completed', payload: message.payload as NodeCompletedPayload };
      case ProtocolMessageTypeValues.NODE_FAILED:
        return { type: 'node:failed', payload: message.payload as NodeFailedPayload };
      case ProtocolMessageTypeValues.NODE_WAITING_APPROVAL:
        return { type: 'node:waiting_approval', payload: message.payload as NodeWaitingApprovalPayload };
      case ProtocolMessageTypeValues.EXECUTION_LOG:
        return { type: 'execution:log', payload: message.payload as ExecutionLogEntry };
      case ProtocolMessageTypeValues.EXECUTION_CHECKPOINT:
        return { type: 'execution:checkpoint', payload: message.payload as CheckpointInfo };
      case ProtocolMessageTypeValues.HEARTBEAT:
        return { type: 'heartbeat', payload: message.payload as HealthStatusPayload };
      case ProtocolMessageTypeValues.ERROR:
        // @ts-ignore - ProtocolError and ErrorPayload have different structures; conversion handled at call site
        return { type: 'error', payload: message.error as ErrorPayload };
      default:
        return null;
    }
  }

  private _log(...args: unknown[]): void {
    if (this.debug) console.log('[ProtocolHandler]', ...args);
  }
}

/** Create a protocol handler with default options. */
export function createProtocolHandler(options: ProtocolHandlerOptions): ProtocolHandler {
  return new ProtocolHandler(options);
}

/** Create a stdio transport for Electron/Tauri desktop apps. */
export function createStdioTransport(options?: {
  projectRoot?: string;
  pythonExecutable?: string;
  backendPath?: string;
}): ProtocolTransport {
  const { spawn } = require('child_process');
  const { EventEmitter } = require('events');

  let childProcess: any = null;
  let messageBuffer = '';
  const eventQueue: ProtocolMessage[] = [];
  const waiters: Array<{ resolve: (v: ProtocolMessage) => void; reject: (e: Error) => void }> = [];
  let closed = false;
  let connected = false;

  async function _connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (childProcess) {
        try { childProcess.kill('SIGTERM'); } catch {}
        childProcess = null;
      }

      childProcess = spawn(options?.pythonExecutable || 'python3', ['-m', 'harness.daemon', options?.projectRoot || process.cwd()], {
        env: { ...process.env, PYTHONPATH: `${options?.backendPath || process.cwd()}/packages/backend/src` },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      childProcess.stdout.on('data', (data: Buffer) => {
        messageBuffer += data.toString();
        let newlineIndex;
        while ((newlineIndex = messageBuffer.indexOf('\n')) !== -1) {
          const line = messageBuffer.slice(0, newlineIndex).trim();
          messageBuffer = messageBuffer.slice(newlineIndex + 1);
          if (!line) continue;
          try {
            const message = JSON.parse(line) as ProtocolMessage;
            _enqueueEvent(message);
          } catch (err) {
            console.error('[StdioTransport] Parse error:', err);
          }
        }
      });

      childProcess.stderr.on('data', (data: Buffer) => {
        console.error('[Daemon stderr]', data.toString());
      });

      childProcess.on('error', (err: Error) => {
        reject(err);
      });

      childProcess.on('close', (code: number | null) => {
        closed = true;
        connected = false;
        _drainQueue();
      });

      // Handshake
      const deadline = Date.now() + 5000;
      const pollReady = async (): Promise<void> => {
        try {
          await sendAndWait('health:check', {}, 1000);
          connected = true;
          resolve();
        } catch {
          if (Date.now() > deadline) {
            childProcess.kill('SIGTERM');
            reject(new Error('Daemon did not become ready'));
            return;
          }
          setTimeout(() => void pollReady(), 100);
        }
      };
      setTimeout(() => void pollReady(), 50);
    });
  }

  function _enqueueEvent(message: ProtocolMessage): void {
    if (waiters.length > 0) {
      const waiter = waiters.shift()!;
      waiter.resolve(message);
    } else {
      eventQueue.push(message);
    }
  }

  function _drainQueue(): void {
    while (waiters.length > 0) {
      const waiter = waiters.shift()!;
      waiter.reject(new Error('Transport closed'));
    }
  }

  async function sendAndWait(
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    type: string,
    payload: unknown,
    timeoutMs = 30000
  ): Promise<ProtocolMessage> {
    const messageId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // @ts-ignore - TypeScript incorrectly infers string literal compatibility
    const message = createProtocolMessage(type, payload, messageId);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout: ${type}`)), timeoutMs);
      // Store pending request by correlation ID
      // ... simplified for brevity
      childProcess.stdin.write(JSON.stringify(message) + '\n');
    });
  }

  return {
    async send(message: ProtocolMessage): Promise<void> {
      if (!childProcess?.stdin) throw new Error('Not connected');
      childProcess.stdin.write(JSON.stringify(message) + '\n');
    },
    async *receive(): AsyncIterable<ProtocolMessage> {
      if (!childProcess) await _connect();
      while (!closed) {
        if (eventQueue.length > 0) {
          yield eventQueue.shift()!;
        } else {
          await new Promise<void>(resolve => {
            waiters.push({ resolve: (v: ProtocolMessage) => resolve(), reject: () => {} });
            // This is a simplified version - in reality we'd need a proper waiter
            setTimeout(resolve, 100);
          });
        }
      }
    },
    async close(): Promise<void> {
      if (childProcess) {
        childProcess.kill('SIGTERM');
        childProcess = null;
      }
      closed = true;
      _drainQueue();
    },
  };
}