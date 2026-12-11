/** Daemon Bridge - stdio↔WebSocket bridge for browser dev mode.
 *
 * In browser dev mode, the frontend cannot directly spawn child processes.
 * This bridge runs in a Node.js process (via Electron preload or a separate
 * dev server) and forwards messages between the browser (WebSocket) and
 * the Python daemon (stdio).
 *
 * For Electron/Tauri production, the frontend uses daemonClient.node.ts
 * directly with stdio (Constitution VII).
 */

import { EventEmitter } from 'events';
import { WebSocketServer, WebSocket } from 'ws';
import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import { createProtocolMessage, ProtocolMessageTypeValues, type ProtocolMessageType } from '@graphiteweaver/shared';
import type { ProtocolMessage } from '@graphiteweaver/shared';

export interface DaemonBridgeOptions {
  /** Port for the WebSocket server (default: 3333). */
  port?: number;
  /** Path to the Python executable (default: 'python3'). */
  pythonExecutable?: string;
  /** Project root for the daemon (default: process.cwd()). */
  projectRoot?: string;
  /** Backend path (default: auto-detected). */
  backendPath?: string;
  /** Heartbeat interval in ms (default: 30000). */
  heartbeatIntervalMs?: number;
  /** Heartbeat timeout in ms (default: 10000). */
  heartbeatTimeoutMs?: number;
}

/** Message types for the bridge protocol. */
export const BridgeMessageType = {
  /** Client → Bridge: Register a new connection. */
  REGISTER: 'bridge:register',
  /** Bridge → Client: Registration acknowledged. */
  REGISTERED: 'bridge:registered',
  /** Client → Bridge: Forward message to daemon. */
  SEND: 'bridge:send',
  /** Bridge → Client: Message from daemon. */
  MESSAGE: 'bridge:message',
  /** Bridge → Client: Connection status change. */
  STATUS: 'bridge:status',
  /** Client → Bridge: Ping. */
  PING: 'bridge:ping',
  /** Bridge → Client: Pong. */
  PONG: 'bridge:pong',
} as const;

export type BridgeMessageType = typeof BridgeMessageType[keyof typeof BridgeMessageType];

/** Base bridge message envelope. */
export interface BridgeMessage<T = unknown> {
  type: BridgeMessageType;
  payload?: T;
  requestId?: string;
}

/** Payload for bridge:send. */
export interface BridgeSendPayload {
  message: ProtocolMessage;
}

/** Payload for bridge:message. */
export interface BridgeMessagePayload {
  message: ProtocolMessage;
}

/** Payload for bridge:status. */
export interface BridgeStatusPayload {
  connected: boolean;
  daemonRunning: boolean;
  lastHeartbeat: number;
}

/** Payload for bridge:register. */
export interface BridgeRegisterPayload {
  clientId: string;
}

/** Payload for bridge:registered. */
export interface BridgeRegisteredPayload {
  clientId: string;
  bridgeVersion: string;
}

/**
 * DaemonBridge - stdio↔WebSocket bridge for browser dev mode.
 *
 * Runs as a separate Node.js process (e.g., via Electron's utilityProcess
 * or a standalone dev server). The browser frontend connects via WebSocket.
 */
export class DaemonBridge extends EventEmitter {
  private wss: WebSocketServer | null = null;
  private daemon: ChildProcessWithoutNullStreams | null = null;
  private pythonExecutable: string;
  private backendPath: string;
  private projectRoot: string;
  private messageBuffer = '';
  private pendingRequests = new Map<string, { resolve: (v: ProtocolMessage) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }>();
  private requestCounter = 0;
  private isConnected = false;
  private heartbeatIntervalMs: number;
  private heartbeatTimeoutMs: number;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private lastHeartbeat = 0;
  private clients = new Map<string, WebSocket>();

  constructor(options: DaemonBridgeOptions = {}) {
    super();
    this.pythonExecutable = options.pythonExecutable || 'python3';
    this.backendPath = options.backendPath || this._findBackendPath();
    this.projectRoot = options.projectRoot || process.cwd();
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 30000;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? 10000;
  }

  /** Start the bridge server and spawn the daemon. */
  async start(): Promise<void> {
    await this._startWebSocketServer();
    await this._spawnDaemon();
  }

  /** Stop the bridge and kill the daemon. */
  async stop(): Promise<void> {
    this._stopHeartbeat();
    if (this.wss) {
      await new Promise<void>(resolve => {
        this.wss!.close(() => resolve());
      });
      this.wss = null;
    }
    if (this.daemon) {
      this.daemon.kill('SIGTERM');
      this.daemon = null;
    }
    this.clients.forEach(ws => ws.close());
    this.clients.clear();
  }

  /** Start the WebSocket server for browser clients. */
  private async _startWebSocketServer(): Promise<void> {
    const port = parseInt(process.env.DAEMON_BRIDGE_PORT || '3333', 10);
    this.wss = new WebSocketServer({ port });

    this.wss.on('connection', (ws: WebSocket) => {
      const clientId = `client-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      this.clients.set(clientId, ws);
      console.log(`[DaemonBridge] Client connected: ${clientId}`);

      ws.on('message', (data: Buffer) => {
        try {
          const message = JSON.parse(data.toString()) as BridgeMessage;
          this._handleClientMessage(clientId, message);
        } catch (err) {
          console.error('[DaemonBridge] Failed to parse client message:', err);
        }
      });

      ws.on('close', () => {
        this.clients.delete(clientId);
        console.log(`[DaemonBridge] Client disconnected: ${clientId}`);
      });

      ws.on('error', (err) => {
        console.error(`[DaemonBridge] Client error (${clientId}):`, err);
      });

      // Send registration acknowledgment
      ws.send(JSON.stringify({
        type: BridgeMessageType.REGISTERED,
        payload: { clientId, bridgeVersion: '1.0.0' },
      }));
    });

    console.log(`[DaemonBridge] WebSocket server listening on port ${port}`);
  }

  /** Handle incoming message from a browser client. */
  private _handleClientMessage(clientId: string, message: BridgeMessage): void {
    switch (message.type) {
      case BridgeMessageType.SEND: {
        const payload = message.payload as BridgeSendPayload;
        if (payload?.message) {
          this._sendToDaemon(payload.message);
        }
        break;
      }
      case BridgeMessageType.PING: {
        this._sendToClient(clientId, {
          type: BridgeMessageType.PONG,
          payload: {},
          requestId: message.requestId,
        });
        break;
      }
      case BridgeMessageType.REGISTER: {
        // Already registered on connection, but acknowledge
        this._sendToClient(clientId, {
          type: BridgeMessageType.REGISTERED,
          payload: { clientId, bridgeVersion: '1.0.0' },
          requestId: message.requestId,
        });
        break;
      }
    }
  }

  /** Spawn the Python daemon process. */
  private async _spawnDaemon(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.daemon) {
        try {
          this.daemon.kill('SIGTERM');
        } catch {
          // Ignore
        }
        this.daemon = null;
      }

      this.daemon = spawn(this.pythonExecutable, ['-m', 'harness.daemon', this.projectRoot], {
        env: {
          ...process.env,
          PYTHONPATH: `${this.backendPath}/src`,
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      this.daemon.stdout?.on('data', (data: Buffer) => {
        this._handleDaemonStdout(data.toString());
      });

      this.daemon.stderr?.on('data', (data: Buffer) => {
        const text = data.toString();
        console.error('[DaemonBridge] Daemon stderr:', text);
        this._broadcastToClients({
          type: BridgeMessageType.MESSAGE,
          payload: { message: createProtocolMessage(ProtocolMessageTypeValues.ERROR, { message: text }) as ProtocolMessage },
        });
      });

      this.daemon.on('error', (err: Error) => {
        this.emit('error', err);
        reject(err);
      });

      this.daemon.on('close', (code: number | null) => {
        this.isConnected = false;
        this._stopHeartbeat();
        this.daemon = null;
        this._broadcastStatus({ connected: false, daemonRunning: false, lastHeartbeat: this.lastHeartbeat });
        this.emit('close', code);
      });

      // Handshake on health:check
      this.isConnected = true;
      const deadline = Date.now() + 5000;
      const pollReady = async (): Promise<void> => {
        try {
          await this._sendAndWait(ProtocolMessageTypeValues.HEALTH_CHECK, {}, 1000);
          this._startHeartbeat();
          this._broadcastStatus({ connected: true, daemonRunning: true, lastHeartbeat: this.lastHeartbeat });
          resolve();
        } catch (err) {
          if (Date.now() > deadline) {
            this.isConnected = false;
            this.daemon?.kill('SIGTERM');
            this.daemon = null;
            reject(new Error('Daemon did not become ready (health:check timed out)'));
            return;
          }
          setTimeout(() => void pollReady(), 100);
        }
      };
      setTimeout(() => void pollReady(), 50);
    });
  }

  /** Send a message to the daemon via stdin. */
  private _sendToDaemon(message: ProtocolMessage): void {
    if (!this.daemon?.stdin) {
      throw new Error('Daemon stdin not available');
    }
    this.daemon.stdin.write(JSON.stringify(message) + '\n');
  }

  /** Handle stdout data from the daemon. */
  private _handleDaemonStdout(data: string): void {
    this.messageBuffer += data;

    let newlineIndex;
    while ((newlineIndex = this.messageBuffer.indexOf('\n')) !== -1) {
      const line = this.messageBuffer.slice(0, newlineIndex).trim();
      this.messageBuffer = this.messageBuffer.slice(newlineIndex + 1);

      if (!line) continue;

      try {
        const message = JSON.parse(line) as ProtocolMessage;
        this._processDaemonMessage(message);
      } catch (err) {
        console.error('[DaemonBridge] Failed to parse daemon message:', line, err);
      }
    }
  }

  /** Process a message from the daemon. */
  private _processDaemonMessage(message: ProtocolMessage): void {
    const requestId = this._resolveCorrelationId(message);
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

    // Broadcast to all connected WebSocket clients
    this._broadcastToClients({
      type: BridgeMessageType.MESSAGE,
      payload: { message },
    });

    // Emit for local listeners (heartbeat, etc.)
    switch (message.type) {
      case ProtocolMessageTypeValues.HEALTH_STATUS: {
        this.lastHeartbeat = Date.now();
        this._broadcastStatus({ connected: true, daemonRunning: true, lastHeartbeat: this.lastHeartbeat });
        break;
      }
    }
  }

  /** Send a message and wait for response. */
  private async _sendAndWait(type: ProtocolMessageType, payload: unknown, timeoutMs: number = 30000): Promise<ProtocolMessage> {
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

      this.pendingRequests.set(messageId, { resolve, reject, timer });
      this._sendToDaemon(message);
    });
  }

  /** Resolve correlation ID from a protocol message. */
  private _resolveCorrelationId(message: ProtocolMessage): string | undefined {
    if (message.requestId) return message.requestId;
    const payload = message.payload;
    if (payload && typeof payload === 'object' && 'id' in payload && typeof (payload as { id?: unknown }).id === 'string' && (payload as { id: string }).id.startsWith('req-')) {
      return (payload as { id: string }).id;
    }
    return undefined;
  }

  /** Broadcast a message to all connected WebSocket clients. */
  private _broadcastToClients(message: BridgeMessage): void {
    const data = JSON.stringify(message);
    this.clients.forEach((ws, clientId) => {
      if (ws.readyState === 1) { // WebSocket.OPEN
        ws.send(data);
      }
    });
  }

  /** Broadcast status to all clients. */
  private _broadcastStatus(payload: BridgeStatusPayload): void {
    this._broadcastToClients({
      type: BridgeMessageType.STATUS,
      payload,
    });
  }

  /** Send a message to a specific client. */
  private _sendToClient(_clientId: string, message: BridgeMessage): void {
    // In a real implementation, this would send to a specific client
    // For now, we broadcast to all clients
    this._broadcastToClients(message);
  }

  /** Start heartbeat to detect daemon liveness. */
  private _startHeartbeat(): void {
    this._stopHeartbeat();
    this.heartbeatTimer = setInterval(async () => {
      try {
        await this._sendAndWait(ProtocolMessageTypeValues.HEALTH_CHECK, {}, this.heartbeatTimeoutMs);
        this.lastHeartbeat = Date.now();
        this._broadcastStatus({ connected: true, daemonRunning: true, lastHeartbeat: this.lastHeartbeat });
      } catch (err) {
        if (!this.isConnected) return;
        this.isConnected = false;
        this._stopHeartbeat();
        this._broadcastStatus({ connected: false, daemonRunning: false, lastHeartbeat: this.lastHeartbeat });
        if (this.daemon) {
          try { this.daemon.kill('SIGTERM'); } catch {}
          this.daemon = null;
        }
        this.pendingRequests.forEach(({ reject }) => reject(new Error('Daemon heartbeat failed')));
        this.pendingRequests.clear();
        this.emit('heartbeat:failed', err);
        this.emit('close', null);
      }
    }, this.heartbeatIntervalMs);
    this.heartbeatTimer?.unref?.();
  }

  private _stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  /** Find the backend path. */
  private _findBackendPath(): string {
    const possiblePaths = [
      `${process.cwd()}/packages/backend`,
      `${process.cwd()}/../packages/backend`,
      '/usr/local/lib/harness/backend',
    ];
    for (const p of possiblePaths) {
      if (require('fs').existsSync(`${p}/src/harness/daemon.py`)) {
        return p;
      }
    }
    return `${process.cwd()}/packages/backend`;
  }
}

/** Create a daemon bridge with default options. */
export function createDaemonBridge(options?: DaemonBridgeOptions): DaemonBridge {
  return new DaemonBridge(options);
}