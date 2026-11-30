/** NDJSON client for spawning backend daemon and communicating via protocol. */

import type { ChildProcessWithoutNullStreams } from 'child_process';
import { spawn } from 'child_process';
import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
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
  NodeWaitingApprovalPayload,
} from '@graphiteweaver/shared';
import { createProtocolMessage, ProtocolMessageTypeValues } from '@graphiteweaver/shared';
import type { ApprovalHandler } from './approval.js';

export interface DaemonClientOptions {
  projectRoot?: string;
  pythonExecutable?: string;
  backendPath?: string;
  env?: Record<string, string>;
  /** Append daemon stderr here (default: ~/.config/graphiteweaver/daemon.log). */
  logFile?: string;
  /** Interactive approval handler; omitted means auto-approve (headless). */
  approvalHandler?: ApprovalHandler;
}

export interface DaemonResponse {
  message: ProtocolMessage;
  resolve: (value: any) => void;
  reject: (error: Error) => void;
  timer?: NodeJS.Timeout;
}

export class DaemonClient extends EventEmitter {
  private daemon: ChildProcessWithoutNullStreams | null = null;
  private projectRoot: string;
  private pythonExecutable: string;
  private backendPath: string;
  private env: Record<string, string>;
  private messageBuffer = '';
  private pendingRequests = new Map<string, DaemonResponse>();
  private eventQueue: ProtocolMessage[] = [];
  private streaming = false;
  private eventWaiters: Array<{
    resolve: (message: ProtocolMessage) => void;
    reject: (error: Error) => void;
    timer: NodeJS.Timeout;
  }> = [];
  private requestCounter = 0;
  private isStarted = false;
  private logFile: string;
  private heartbeatInterval: NodeJS.Timeout | null = null;
  private lastHeartbeat = 0;
  private approvalHandler?: ApprovalHandler;

  constructor(options: DaemonClientOptions = {}) {
    super();
    this.projectRoot = options.projectRoot || process.cwd();
    this.pythonExecutable = options.pythonExecutable || 'python3';
    this.backendPath = options.backendPath || this._findBackendPath();
    this.logFile =
      options.logFile ||
      process.env.GRAPHITEWEAVER_DAEMON_LOG ||
      path.join(os.homedir(), '.config', 'graphiteweaver', 'daemon.log');
    this.approvalHandler = options.approvalHandler;
    this.env = {
      ...process.env,
      PYTHONPATH: `${this.backendPath}/src`,
      ...options.env,
    };
  }

  /** Append daemon stderr to its log file, rotating once at 5 MB. */
  private _appendLog(text: string): void {
    try {
      const dir = path.dirname(this.logFile);
      fs.mkdirSync(dir, { recursive: true });
      try {
        const stat = fs.statSync(this.logFile);
        if (stat.size > 5 * 1024 * 1024) {
          fs.renameSync(this.logFile, `${this.logFile}.1`);
        }
      } catch {
        // File does not exist yet.
      }
      fs.appendFileSync(this.logFile, text.endsWith('\n') ? text : `${text}\n`);
    } catch {
      // Logging must never break the client.
    }
  }

  private _findBackendPath(): string {
    // Try to find the backend package
    const possiblePaths = [
      `${process.cwd()}/packages/backend`,
      `${process.cwd()}/../packages/backend`,
      '/usr/local/lib/harness/backend',
    ];

    for (const p of possiblePaths) {
      if (fs.existsSync(`${p}/src/harness/daemon.py`)) {
        return p;
      }
    }

    return `${process.cwd()}/packages/backend`;
  }

  /** Start the backend daemon process. */
  async start(): Promise<void> {
    if (this.isStarted && this.daemon) {
      return;
    }

    return new Promise((resolve, reject) => {
      // Run as a module so the backend's relative imports resolve correctly.
      this.daemon = spawn(this.pythonExecutable, ['-m', 'harness.daemon', this.projectRoot], {
        env: this.env,
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      this.daemon.stdout?.on('data', (data: Buffer) => {
        this._handleStdout(data.toString());
      });

      this.daemon.stderr?.on('data', (data: Buffer) => {
        const text = data.toString();
        console.error('[Daemon stderr]', text);
        this._appendLog(text);
      });

      this.daemon.on('error', (err: Error) => {
        this.emit('error', err);
        reject(err);
      });

      this.daemon.on('close', (code: number | null) => {
        this.isStarted = false;
        this.daemon = null;
        this._stopHeartbeat();
        this.emit('close', code);
      });

      // Handshake on health:check instead of a fixed sleep (Constitution VII).
      this.isStarted = true;
      this._startHeartbeat();
      const deadline = Date.now() + 5000;
      const pollReady = async (): Promise<void> => {
        try {
          await this.sendAndWait(ProtocolMessageTypeValues.HEALTH_CHECK, {}, 1000);
          resolve();
        } catch {
          if (Date.now() > deadline) {
            this.isStarted = false;
            this.daemon?.kill('SIGTERM');
            reject(new Error('Daemon did not become ready (health:check timed out)'));
            return;
          }
          setTimeout(() => void pollReady(), 100);
        }
      };
      setTimeout(() => void pollReady(), 50);
    });
  }

  /** Stop the backend daemon. */
  async stop(): Promise<void> {
    this._stopHeartbeat();

    if (this.daemon) {
      const daemon = this.daemon;

      // Wait for process to exit. Attach the listener before signalling so a
      // fast exit cannot race past us and leave the timer to expire.
      await new Promise<void>(resolve => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          daemon.kill('SIGKILL');
          finish();
        }, 5000);

        daemon.once('close', finish);
        daemon.kill('SIGTERM');
        if (daemon.exitCode !== null) {
          finish();
        }
      });

      this.daemon = null;
      this.isStarted = false;
    }
  }

  /** Send a message and wait for response (for request-response patterns). */
  async sendAndWait<TResponse = any>(
    type: ProtocolMessageType,
    payload: any,
    timeoutMs: number = 30000
  ): Promise<ProtocolMessage<TResponse>> {
    if (!this.isStarted || !this.daemon) {
      throw new Error('Daemon not started');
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

      // Store pending request
      this.pendingRequests.set(messageId, {
        message: {} as ProtocolMessage,
        resolve: ((value: any) => {
          clearTimeout(timer);
          resolve(value);
        }) as any,
        reject: (error: Error) => {
          clearTimeout(timer);
          reject(error);
        },
        timer,
      });

      // Send message
      this._send(message);
    });
  }

  /** Approve a node waiting for human approval. */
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

  /** Deny a node waiting for human approval. */
  async denyNode(runId: string, nodeId: string, reason: string): Promise<void> {
    await this.sendAndWait(ProtocolMessageTypeValues.NODE_DENY, {
      runId,
      nodeId,
      reason,
    });
  }

  /** Approve a node with modified configuration/inputs. */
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

  /** Send a message without waiting for response (for streaming). */
  send(type: ProtocolMessageType, payload: any): void {
    if (!this.isStarted || !this.daemon) {
      throw new Error('Daemon not started');
    }

    const messageId = `evt-${++this.requestCounter}-${Date.now()}`;
    const message = createProtocolMessage(type, payload, messageId);
    this._send(message);
  }

  /** Execute a graph and stream events. */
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

    // Send graph:execute
    this.streaming = true;
    this.send(ProtocolMessageTypeValues.GRAPH_EXECUTE, payload);

    try {
      // Yield events until graph completes or fails
      while (true) {
        const event = await this._waitForEvent();
        yield event;

        // Interactive CLI/REPL sessions prompt for a decision; explicit
        // non-interactive runs (--yes) fall back to auto-approval (FR-011).
        if (event.type === ProtocolMessageTypeValues.NODE_WAITING_APPROVAL) {
          const payload = event.payload as NodeWaitingApprovalPayload;
          if (payload?.runId && payload?.nodeId) {
            try {
              if (this.approvalHandler) {
                const decision = await this.approvalHandler(payload);
                if (decision.action === 'deny') {
                  await this.denyNode(
                    payload.runId,
                    payload.nodeId,
                    decision.reason || 'Denied by user'
                  );
                } else if (decision.action === 'modify') {
                  await this.modifyNode(
                    payload.runId,
                    payload.nodeId,
                    decision.modifiedConfig || {},
                    decision.modifiedInputValues
                  );
                } else {
                  await this.approveNode(payload.runId, payload.nodeId);
                }
              } else {
                await this.approveNode(payload.runId, payload.nodeId);
              }
            } catch {
              // If approval cannot be delivered, the node's timeout applies.
            }
          }
        }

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

  /** Queue an event for streaming consumers. */
  private _enqueueEvent(message: ProtocolMessage): void {
    if (!this.streaming) return;

    const waiter = this.eventWaiters.shift();
    if (waiter) {
      clearTimeout(waiter.timer);
      waiter.resolve(message);
    } else {
      this.eventQueue.push(message);
    }
  }

  /** Wait for next event from daemon. */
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

  /** Send message to daemon via stdin. */
  private _send(message: ProtocolMessage): void {
    if (!this.daemon?.stdin) {
      throw new Error('Daemon stdin not available');
    }

    const line = JSON.stringify(message) + '\n';
    this.daemon.stdin.write(line);
  }

  /** Handle stdout data from daemon. */
  private _handleStdout(data: string): void {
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

  /** Process incoming message. */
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

    // Queue for streaming consumers and notify event listeners.
    this._enqueueEvent(message);
    this.emit('message', message);

    // Handle specific event types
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

  /** Start heartbeat to detect daemon liveness. */
  private _startHeartbeat(): void {
    this._stopHeartbeat();
    this.heartbeatInterval = setInterval(async () => {
      try {
        const response = await this.sendAndWait(ProtocolMessageTypeValues.HEALTH_CHECK, {}, 5000);
        this.lastHeartbeat = Date.now();
        this.emit('heartbeat', response.payload as HealthStatusPayload);
      } catch (err) {
        this.emit('heartbeat:failed', err);
        // Could trigger reconnection here
      }
    }, 10000);
  }

  /** Stop heartbeat. */
  private _stopHeartbeat(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
  }

  /** Check if daemon is running. */
  isRunning(): boolean {
    return this.isStarted && this.daemon !== null;
  }

  /** Get daemon process info. */
  getDaemonInfo(): { pid: number | undefined; running: boolean } {
    return {
      pid: this.daemon?.pid,
      running: this.isRunning(),
    };
  }
}

/**
 * Returns the correlation id of a message: the explicit echoed ``requestId``,
 * or a payload ``id`` that matches our ``req-*`` request pattern. Domain object
 * ids are never treated as correlation ids (FR-005, FR-012, T661).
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

/** High-level function to execute a graph via daemon. */
export async function executeGraphViaDaemon(
  graphId: string,
  projectRoot: string,
  initialVariables?: Record<string, unknown>,
  resumeFromCheckpoint?: string,
  approvalHandler?: ApprovalHandler
): Promise<{ success: boolean; log: ExecutionLogEntry[]; error?: string; runId?: string }> {
  const client = createDaemonClient({ projectRoot, approvalHandler });

  try {
    await client.start();

    const log: ExecutionLogEntry[] = [];
    let runId: string | undefined;

    for await (const event of client.executeGraph(
      graphId,
      initialVariables,
      resumeFromCheckpoint
    )) {
      if (event.type === ProtocolMessageTypeValues.GRAPH_STARTED) {
        runId = (event.payload as GraphStartedPayload)?.runId;
      } else if (event.type === ProtocolMessageTypeValues.EXECUTION_LOG) {
        log.push(event.payload as ExecutionLogEntry);
      } else if (event.type === ProtocolMessageTypeValues.GRAPH_COMPLETED) {
        return { success: true, log, runId };
      } else if (event.type === ProtocolMessageTypeValues.GRAPH_FAILED) {
        return {
          success: false,
          log,
          runId,
          error: (event.payload as any)?.error?.message || 'Graph execution failed',
        };
      }
    }

    return { success: false, log, error: 'Graph execution ended without completion' };
  } finally {
    await client.stop();
  }
}
