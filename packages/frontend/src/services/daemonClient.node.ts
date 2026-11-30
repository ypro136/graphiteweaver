/** Frontend NDJSON client that drives the backend daemon over stdio.
 *
 * The desktop shell (Electron/Tauri) runs in a Node context, so the frontend
 * spawns `python -m harness.daemon` and speaks NDJSON over stdin/stdout.
 * There is no HTTP or WebSocket transport (FR-005, Constitution VII).
 */

import { EventEmitter } from 'events';
import { spawn } from 'child_process';
import type { ChildProcessWithoutNullStreams } from 'child_process';
import * as fs from 'fs';
import { createProtocolMessage, ProtocolMessageTypeValues } from '@graphiteweaver/shared';
import type {
  ProtocolMessage,
  ProtocolMessageType,
  GraphExecutePayload,
  GraphStartedPayload,
  GraphCompletedPayload,
  GraphFailedPayload,
  NodeStartedPayload,
  NodeCompletedPayload,
  NodeFailedPayload,
  ExecutionLogEntry,
  CheckpointInfo,
  HealthStatusPayload,
} from '@graphiteweaver/shared';

export interface DaemonClientOptions {
  projectRoot?: string;
  pythonExecutable?: string;
  backendPath?: string;
  /** Only stdio is supported; retained for API compatibility. */
  transport?: 'stdio';
  /** Heartbeat cadence; research R-003 specifies 30s. */
  heartbeatIntervalMs?: number;
  /** Health-check timeout; research R-003 specifies 10s. */
  heartbeatTimeoutMs?: number;
}

export interface DaemonResponse {
  message: ProtocolMessage;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

/** Minimal Node process surface used by this client (absent in a browser). */
interface NodeProcessLike {
  env?: Record<string, string | undefined>;
  argv?: string[];
  cwd?: () => string;
}

function nodeProcess(): NodeProcessLike | undefined {
  return typeof globalThis !== 'undefined'
    ? (globalThis as unknown as { process?: NodeProcessLike }).process
    : undefined;
}

function processEnv(name: string): string | undefined {
  return nodeProcess()?.env?.[name];
}

function processCwd(): string {
  return nodeProcess()?.cwd?.() ?? '';
}

function processArgv(): string[] {
  return nodeProcess()?.argv ?? [];
}

/**
 * Frontend daemon client for the shell/runtime. Spawns the backend daemon as a
 * child process and exchanges newline-delimited JSON protocol messages.
 */
export class DaemonClient extends EventEmitter {
  /** Bound the in-memory event queue (plan R-003). */
  static readonly EVENT_QUEUE_LIMIT = 1000;

  private projectRoot: string;
  private childProcess: ChildProcessWithoutNullStreams | null = null;
  private pythonExecutable: string;
  private backendPath: string;
  private messageBuffer = '';
  private pendingRequests = new Map<string, DaemonResponse>();
  private eventQueue: ProtocolMessage[] = [];
  private streaming = false;
  private eventWaiters: Array<{
    resolve: (message: ProtocolMessage) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  private requestCounter = 0;
  private isConnected = false;
  private heartbeatIntervalMs: number;
  private heartbeatTimeoutMs: number;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private lastHeartbeat = 0;

  constructor(options: DaemonClientOptions = {}) {
    super();
    this.projectRoot = options.projectRoot || processEnv('GRAPHITEWEAVER_PROJECT_ROOT') || processCwd();
    this.pythonExecutable = options.pythonExecutable || 'python3';
    this.backendPath = options.backendPath || this._findBackendPath();
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 30000;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? 10000;
  }

  private _findBackendPath(): string {
    const possiblePaths = [
      processEnv('GRAPHITEWEAVER_BACKEND_PATH') ||
        processArgv()
          .find(value => value.startsWith('--graphiteweaver-backend-path='))
          ?.slice('--graphiteweaver-backend-path='.length) ||
        '',
      `${processCwd()}/packages/backend`,
      `${processCwd()}/../backend`,
      `${processCwd()}/../packages/backend`,
      '/usr/local/lib/harness/backend',
    ].filter(Boolean);

    for (const candidate of possiblePaths) {
      if (fs.existsSync(`${candidate}/src/harness/daemon.py`)) {
        return candidate;
      }
    }

    return `${processCwd()}/packages/backend`;
  }

  /** Connect to the daemon by spawning it as a child process. */
  async connect(): Promise<void> {
    if (this.isConnected) {
      return;
    }
    await this._connectStdio();
  }

  /** Disconnect from the daemon. */
  async disconnect(): Promise<void> {
    this._stopHeartbeat();
    this.isConnected = false;

    if (this.childProcess) {
      this.childProcess.kill('SIGTERM');
      this.childProcess = null;
    }

    this.pendingRequests.forEach(({ reject }) => {
      reject(new Error('Daemon disconnected'));
    });
    this.pendingRequests.clear();
  }

  /** Check if connected to daemon. */
  isConnectedToDaemon(): boolean {
    return this.isConnected;
  }

  /** Timestamp of the last successful heartbeat. */
  getLastHeartbeat(): number {
    return this.lastHeartbeat;
  }

  /**
   * Poll health:check so a crashed daemon is detected even when the child
   * process exit event is missed (plan R-003: 30s cadence, 10s timeout).
   */
  private _startHeartbeat(): void {
    this._stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      void this._heartbeat();
    }, this.heartbeatIntervalMs);
    // Do not keep the Node event loop alive solely for the heartbeat.
    this.heartbeatTimer.unref?.();
  }

  private async _heartbeat(): Promise<void> {
    if (!this.isConnected) return;
    try {
      const response = await this.sendAndWait(
        ProtocolMessageTypeValues.HEALTH_CHECK,
        {},
        this.heartbeatTimeoutMs
      );
      this.lastHeartbeat = Date.now();
      this.emit('heartbeat', response.payload as HealthStatusPayload);
    } catch (error) {
      if (!this.isConnected) return;
      this.isConnected = false;
      this._stopHeartbeat();
      // Terminate the unresponsive child so a later reconnect spawns a fresh
      // daemon instead of leaking the hung process (plan R-003).
      const child = this.childProcess;
      this.childProcess = null;
      if (child) {
        try {
          child.kill('SIGTERM');
        } catch {
          // The process may already be gone.
        }
      }
      this.pendingRequests.forEach(({ reject }) => {
        reject(new Error('Daemon heartbeat failed'));
      });
      this.pendingRequests.clear();
      this.emit('heartbeat:failed', error);
      this.emit('close', null);
    }
  }

  private _stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /** Send a message and wait for the response (request/response patterns). */
  async sendAndWait<TResponse = unknown>(
    type: ProtocolMessageType,
    payload: unknown,
    timeoutMs: number = 30000
  ): Promise<ProtocolMessage<TResponse>> {
    if (!this.isConnected) {
      throw new Error('Daemon not connected');
    }

    const messageId = `req-${++this.requestCounter}-${Date.now()}`;
    const message = createProtocolMessage(type, payload, messageId);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingRequests.has(messageId)) {
          this.pendingRequests.delete(messageId);
          reject(new Error(`Request timeout: ${type}`));
        }
      }, timeoutMs);

      this.pendingRequests.set(messageId, {
        message: {} as ProtocolMessage,
        resolve: ((value: unknown) => {
          clearTimeout(timer);
          resolve(value as ProtocolMessage<TResponse>);
        }) as (value: unknown) => void,
        reject: (error: Error) => {
          clearTimeout(timer);
          reject(error);
        },
        timer,
      });

      this._send(message);
    }) as Promise<ProtocolMessage<TResponse>>;
  }

  /** Send a message without waiting for a response (streaming). */
  send(type: ProtocolMessageType, payload: unknown): void {
    if (!this.isConnected) {
      throw new Error('Daemon not connected');
    }

    const messageId = `evt-${++this.requestCounter}-${Date.now()}`;
    const message = createProtocolMessage(type, payload, messageId);
    this._send(message);
  }

  /** Execute a graph and stream events until a terminal message arrives. */
  async *executeGraph(
    graphId: string,
    initialVariables?: Record<string, unknown>,
    resumeFromCheckpoint?: string,
    configOverrides?: Record<string, unknown>
  ): AsyncIterable<ProtocolMessage> {
    const payload: GraphExecutePayload = {
      graphId,
      projectRoot: this.projectRoot,
      initialVariables,
      resumeFromCheckpoint,
      configOverrides,
    };

    this.streaming = true;
    this.send(ProtocolMessageTypeValues.GRAPH_EXECUTE, payload);

    try {
      while (this.isConnected) {
        const event = await this._waitForEvent();
        yield event;

        if (
          event.type === ProtocolMessageTypeValues.GRAPH_COMPLETED ||
          event.type === ProtocolMessageTypeValues.GRAPH_FAILED
        ) {
          break;
        }
      }
    } finally {
      this.streaming = false;
    }
  }

  /** Send graph:pause */
  async pauseGraph(runId: string): Promise<void> {
    await this.sendAndWait(ProtocolMessageTypeValues.GRAPH_PAUSE, { runId });
  }

  /** Send graph:resume */
  async resumeGraph(runId: string): Promise<void> {
    await this.sendAndWait(ProtocolMessageTypeValues.GRAPH_RESUME, { runId });
  }

  /** Send graph:stop */
  async stopGraph(runId: string): Promise<void> {
    await this.sendAndWait(ProtocolMessageTypeValues.GRAPH_STOP, { runId });
  }

  /** Send graph:step */
  async stepGraph(runId: string): Promise<void> {
    await this.sendAndWait(ProtocolMessageTypeValues.GRAPH_STEP, { runId });
  }

  /** Send node:retry */
  async retryNode(runId: string, nodeId: string): Promise<void> {
    await this.sendAndWait(ProtocolMessageTypeValues.NODE_RETRY, { runId, nodeId });
  }

  /** Send node:approve */
  async approveNode(
    runId: string,
    nodeId: string,
    modifiedConfig?: Record<string, unknown>,
    modifiedInputValues?: Record<string, unknown>
  ): Promise<void> {
    await this.sendAndWait(ProtocolMessageTypeValues.NODE_APPROVE, {
      runId,
      nodeId,
      modifiedConfig,
      modifiedInputValues,
    });
  }

  /** Send node:deny */
  async denyNode(runId: string, nodeId: string, reason: string): Promise<void> {
    await this.sendAndWait(ProtocolMessageTypeValues.NODE_DENY, { runId, nodeId, reason });
  }

  /** Send node:modify */
  async modifyNode(
    runId: string,
    nodeId: string,
    modifiedConfig: Record<string, unknown>,
    modifiedInputValues?: Record<string, unknown>
  ): Promise<void> {
    await this.sendAndWait(ProtocolMessageTypeValues.NODE_MODIFY, {
      runId,
      nodeId,
      modifiedConfig,
      modifiedInputValues,
    });
  }

  /** Send config:get */
  async getConfig(): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.CONFIG_GET, {});
    return response.payload;
  }

  /** Send config:set */
  async setConfig(path: string, value: unknown): Promise<void> {
    await this.sendAndWait(ProtocolMessageTypeValues.CONFIG_SET, { path, value });
  }

  /** Send config:validate */
  async validateConfig(): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.CONFIG_VALIDATE, {});
    return response.payload;
  }

  /** Send project:create */
  async createProject(name: string, path: string): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.PROJECT_CREATE, {
      name,
      path,
    });
    return response.payload;
  }

  /** Send project:list */
  async listProjects(): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.PROJECT_LIST, {});
    return response.payload;
  }

  /** Send skill:discover */
  async discoverSkills(projectRoot?: string): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.SKILL_DISCOVER, {
      projectRoot,
    });
    return response.payload;
  }

  /** Send skill:load */
  async loadSkill(skillName: string, projectRoot?: string, loadFull = false): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.SKILL_LOAD, {
      skillName,
      projectRoot,
      loadFull,
    });
    return response.payload;
  }

  /** Send checkpoint:list */
  async listCheckpoints(graphId: string, runId?: string): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.CHECKPOINT_LIST, {
      graphId,
      runId,
    });
    return response.payload;
  }

  /** Send checkpoint:show */
  async showCheckpoint(checkpointId: string): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.CHECKPOINT_SHOW, {
      checkpointId,
    });
    return response.payload;
  }

  /** Send checkpoint:delete */
  async deleteCheckpoint(checkpointId: string): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.CHECKPOINT_DELETE, {
      checkpointId,
    });
    return response.payload;
  }

  /** Send checkpoint:prune */
  async pruneCheckpoints(days = 30): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.CHECKPOINT_PRUNE, { days });
    return response.payload;
  }

  /** Send checkpoint:restore */
  async restoreCheckpoint(checkpointId: string): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.CHECKPOINT_RESTORE, {
      checkpointId,
    });
    return response.payload;
  }

  /** Send graph:save */
  async saveGraph(graph: unknown, projectRoot?: string): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.GRAPH_SAVE, {
      graph,
      projectRoot: projectRoot || this.projectRoot,
    });
    return response.payload;
  }

  /** Send graph:load */
  async loadGraph(graphId: string, projectRoot?: string): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.GRAPH_LOAD, {
      graphId,
      projectRoot: projectRoot || this.projectRoot,
    });
    return response.payload;
  }

  /** Send project:delete */
  async deleteProject(nameOrPath: string): Promise<unknown> {
    const payload = nameOrPath.includes('/') ? { path: nameOrPath } : { name: nameOrPath };
    const response = await this.sendAndWait(ProtocolMessageTypeValues.PROJECT_DELETE, payload);
    return response.payload;
  }

  /** Send health:check */
  async healthCheck(): Promise<unknown> {
    const response = await this.sendAndWait(ProtocolMessageTypeValues.HEALTH_CHECK, {});
    return response.payload;
  }

  /** Spawn the backend daemon and attach NDJSON stream handlers. */
  private async _connectStdio(): Promise<void> {
    return new Promise((resolve, reject) => {
      // Never spawn a second daemon alongside a stale/hung child.
      if (this.childProcess) {
        try {
          this.childProcess.kill('SIGTERM');
        } catch {
          // The process may already be gone.
        }
        this.childProcess = null;
      }
      // Run as a module so the backend's relative imports resolve correctly.
      this.childProcess = spawn(this.pythonExecutable, ['-m', 'harness.daemon', this.projectRoot], {
        env: {
          ...(nodeProcess()?.env ?? {}),
          PYTHONPATH: `${this.backendPath}/src`,
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      this.childProcess.stdout?.on('data', (data: Buffer) => {
        this._handleMessage(data.toString());
      });

      this.childProcess.stderr?.on('data', (data: Buffer) => {
        const text = data.toString();
        console.error('[DaemonClient stdio] stderr:', text);
        this._appendLog(text);
      });

      this.childProcess.on('error', (err: Error) => {
        this.emit('error', err);
        reject(err);
      });

      this.childProcess.on('close', (code: number | null) => {
        this._stopHeartbeat();
        this.isConnected = false;
        this.childProcess = null;
        this.emit('close', code);
      });

      // Handshake on health:check instead of a fixed sleep (Constitution VII).
      this.isConnected = true;
      const deadline = Date.now() + 5000;
      const pollReady = async (): Promise<void> => {
        try {
          await this.sendAndWait(ProtocolMessageTypeValues.HEALTH_CHECK, {}, 1000);
          this._startHeartbeat();
          resolve();
        } catch {
          if (Date.now() > deadline) {
            this.isConnected = false;
            this.childProcess?.kill('SIGTERM');
            reject(new Error('Daemon did not become ready (health:check timed out)'));
            return;
          }
          setTimeout(() => void pollReady(), 100);
        }
      };
      setTimeout(() => void pollReady(), 50);
    });
  }

  /** Append daemon stderr to the shared log file (rotating at 5 MB). */
  private _appendLog(text: string): void {
    try {
      const home = processEnv('HOME') || processEnv('USERPROFILE') || '.';
      const logFile = processEnv('GRAPHITEWEAVER_DAEMON_LOG') || `${home}/.config/graphiteweaver/daemon.log`;
      const dir = logFile.slice(0, logFile.lastIndexOf('/'));
      if (dir) fs.mkdirSync(dir, { recursive: true });
      try {
        if (fs.statSync(logFile).size > 5 * 1024 * 1024) {
          fs.renameSync(logFile, `${logFile}.1`);
        }
      } catch {
        // File does not exist yet.
      }
      fs.appendFileSync(logFile, text.endsWith('\n') ? text : `${text}\n`);
    } catch {
      // Logging must never break the editor.
    }
  }

  /** Write a protocol message to the daemon's stdin. */
  private _send(message: ProtocolMessage): void {
    if (!this.childProcess?.stdin) {
      throw new Error('Daemon stdin not available');
    }
    this.childProcess.stdin.write(JSON.stringify(message) + '\n');
  }

  /** Split the stdout stream into NDJSON messages. */
  private _handleMessage(data: string): void {
    this.messageBuffer += data;

    let newlineIndex;
    while ((newlineIndex = this.messageBuffer.indexOf('\n')) !== -1) {
      const line = this.messageBuffer.slice(0, newlineIndex).trim();
      this.messageBuffer = this.messageBuffer.slice(newlineIndex + 1);

      if (!line) continue;

      try {
        const message = JSON.parse(line) as ProtocolMessage;
        this._processMessage(message);
      } catch (err) {
        console.error('[DaemonClient] Failed to parse message:', line, err);
      }
    }
  }

  /** Route a response to its pending request, otherwise emit it as an event. */
  private _processMessage(message: ProtocolMessage): void {
    const requestId = resolveCorrelationId(message);
    if (requestId && this.pendingRequests.has(requestId)) {
      const pending = this.pendingRequests.get(requestId)!;
      this.pendingRequests.delete(requestId);

      if (message.error) {
        pending.reject(new Error(message.error.message));
      } else {
        pending.resolve(message);
      }
      return;
    }

    this._enqueueEvent(message);
    this.emit('message', message);

    switch (message.type) {
      case ProtocolMessageTypeValues.EXECUTION_LOG:
        this.emit('log', message.payload as ExecutionLogEntry);
        break;
      case ProtocolMessageTypeValues.NODE_STARTED:
        this.emit('node:started', message.payload as NodeStartedPayload);
        break;
      case ProtocolMessageTypeValues.NODE_COMPLETED:
        this.emit('node:completed', message.payload as NodeCompletedPayload);
        break;
      case ProtocolMessageTypeValues.NODE_FAILED:
        this.emit('node:failed', message.payload as NodeFailedPayload);
        break;
      case ProtocolMessageTypeValues.GRAPH_STARTED:
        this.emit('graph:started', message.payload as GraphStartedPayload);
        break;
      case ProtocolMessageTypeValues.GRAPH_COMPLETED:
        this.emit('graph:completed', message.payload as GraphCompletedPayload);
        break;
      case ProtocolMessageTypeValues.GRAPH_FAILED:
        this.emit('graph:failed', message.payload as GraphFailedPayload);
        break;
      case ProtocolMessageTypeValues.NODE_WAITING_APPROVAL:
        this.emit('node:waiting_approval', message.payload);
        break;
      case ProtocolMessageTypeValues.EXECUTION_CHECKPOINT:
        this.emit('checkpoint', message.payload as CheckpointInfo);
        break;
      case ProtocolMessageTypeValues.ERROR:
        this.emit('error', message.error);
        break;
    }
  }

  /** Queue an event for an active streaming consumer. */
  private _enqueueEvent(message: ProtocolMessage): void {
    if (!this.streaming) return;

    const waiter = this.eventWaiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else {
      if (this.eventQueue.length >= DaemonClient.EVENT_QUEUE_LIMIT) {
        // Drop the oldest event and surface the loss rather than growing
        // without bound when the daemon outpaces the renderer (plan R-003).
        this.eventQueue.shift();
        this.emit('backpressure', { dropped: 1, limit: DaemonClient.EVENT_QUEUE_LIMIT });
      }
      this.eventQueue.push(message);
    }
  }

  /** Wait for the next streamed event. */
  private _waitForEvent(): Promise<ProtocolMessage> {
    const queued = this.eventQueue.shift();
    if (queued) {
      return Promise.resolve(queued);
    }

    return new Promise((resolve, reject) => {
      const waiter = {
        resolve,
        reject,
        timer: setTimeout(() => {
          const index = this.eventWaiters.indexOf(waiter);
          if (index !== -1) {
            this.eventWaiters.splice(index, 1);
          }
          reject(new Error('Event wait timeout'));
        }, 60000),
      };
      this.eventWaiters.push(waiter);
    });
  }
}

/**
 * Returns the correlation id of a message: the explicit echoed ``requestId``,
 * or a payload ``id`` that matches our ``req-*`` request pattern. Payload ids
 * that belong to domain objects (e.g. checkpoints, graphs) are never treated
 * as correlation ids (FR-005, FR-012, T661).
 */
export function resolveCorrelationId(message: ProtocolMessage): string | undefined {
  if (message.requestId) {
    return message.requestId;
  }
  const payload = message.payload;
  if (
    payload &&
    typeof payload === 'object' &&
    'id' in payload &&
    typeof (payload as { id?: unknown }).id === 'string' &&
    (payload as { id: string }).id.startsWith('req-')
  ) {
    return (payload as { id: string }).id;
  }
  return undefined;
}

/** Create a daemon client with default options. */
export function createDaemonClient(options?: DaemonClientOptions): DaemonClient {
  return new DaemonClient(options);
}

/** Execute a graph on an already-connected client, leaving the connection open. */
export async function executeGraphOnClient(
  client: DaemonClient,
  graphId: string,
  initialVariables?: Record<string, unknown>,
  resumeFromCheckpoint?: string,
  configOverrides?: Record<string, unknown>
): Promise<{ success: boolean; log: ExecutionLogEntry[]; runId?: string; error?: string }> {
  const log: ExecutionLogEntry[] = [];
  let runId: string | undefined;

  for await (const event of client.executeGraph(
    graphId,
    initialVariables,
    resumeFromCheckpoint,
    configOverrides
  )) {
    if (event.type === ProtocolMessageTypeValues.GRAPH_STARTED) {
      runId = (event.payload as GraphStartedPayload).runId;
    } else if (event.type === ProtocolMessageTypeValues.EXECUTION_LOG) {
      log.push(event.payload as ExecutionLogEntry);
    } else if (event.type === ProtocolMessageTypeValues.GRAPH_COMPLETED) {
      return { success: true, log, runId };
    } else if (event.type === ProtocolMessageTypeValues.GRAPH_FAILED) {
      const payload = event.payload as GraphFailedPayload;
      return {
        success: false,
        log,
        runId,
        error: payload?.error?.message || 'Graph execution failed',
      };
    }
  }

  return { success: false, log, error: 'Graph execution ended without completion' };
}

/** High-level function to execute a graph via daemon. */
export async function executeGraphViaDaemon(
  graphId: string,
  projectRoot: string,
  initialVariables?: Record<string, unknown>,
  resumeFromCheckpoint?: string,
  configOverrides?: Record<string, unknown>
): Promise<{ success: boolean; log: ExecutionLogEntry[]; error?: string }> {
  const client = createDaemonClient({ projectRoot });

  try {
    await client.connect();
    return await executeGraphOnClient(
      client,
      graphId,
      initialVariables,
      resumeFromCheckpoint,
      configOverrides
    );
  } finally {
    await client.disconnect();
  }
}
