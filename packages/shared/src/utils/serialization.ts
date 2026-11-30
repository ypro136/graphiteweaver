import type { ProtocolMessage, ProtocolMessageType, ID } from '../types/protocol.js';
import { createId } from './id.js';

export function parseNDJSON(line: string): ProtocolMessage | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed) as ProtocolMessage;
  } catch {
    return null;
  }
}

export function stringifyNDJSON(message: ProtocolMessage): string {
  return JSON.stringify(message) + '\n';
}

export function createMessage<T>(
  type: ProtocolMessageType,
  payload: T,
  id?: ID
): ProtocolMessage<T> {
  return {
    type,
    id: id || createId('msg'),
    timestamp: Date.now(),
    payload,
  };
}

export function createRequest<T>(
  type: ProtocolMessageType,
  payload: T,
  id?: ID
): ProtocolMessage<T> {
  return createMessage(type, payload, id);
}

export function createResponse<T>(
  type: ProtocolMessageType,
  payload: T,
  _requestId: ID
): ProtocolMessage<T> {
  return {
    type,
    id: createId('resp'),
    timestamp: Date.now(),
    payload,
  };
}

export function createErrorResponse(
  type: ProtocolMessageType,
  error: { code: string; message: string; details?: Record<string, unknown>; recoverable: boolean },
  _requestId: ID
): ProtocolMessage {
  return {
    type,
    id: createId('err'),
    timestamp: Date.now(),
    payload: {} as never,
    error,
  };
}

export class NDJSONReader {
  private buffer = '';

  feed(chunk: string): ProtocolMessage[] {
    this.buffer += chunk;
    const messages: ProtocolMessage[] = [];
    const lines = this.buffer.split('\n');

    this.buffer = lines.pop() || '';

    for (const line of lines) {
      const message = parseNDJSON(line);
      if (message) {
        messages.push(message);
      }
    }

    return messages;
  }

  flush(): ProtocolMessage[] {
    const messages: ProtocolMessage[] = [];
    if (this.buffer.trim()) {
      const message = parseNDJSON(this.buffer);
      if (message) {
        messages.push(message);
      }
    }
    this.buffer = '';
    return messages;
  }
}

export class NDJSONWriter {
  private writeFn: (data: string) => void;

  constructor(writeFn: (data: string) => void) {
    this.writeFn = writeFn;
  }

  write(message: ProtocolMessage): void {
    this.writeFn(stringifyNDJSON(message));
  }

  writeMany(messages: ProtocolMessage[]): void {
    for (const message of messages) {
      this.write(message);
    }
  }
}

export function createCorrelationId(): ID {
  return createId('corr');
}

export function isRequestType(type: ProtocolMessageType): boolean {
  const requestTypes: ProtocolMessageType[] = [
    'graph:execute',
    'graph:pause',
    'graph:resume',
    'graph:stop',
    'graph:step',
    'node:retry',
    'node:approve',
    'node:deny',
    'node:modify',
    'config:get',
    'config:set',
    'config:validate',
    'project:create',
    'project:list',
    'project:open',
    'project:close',
    'skill:discover',
    'skill:load',
    'checkpoint:list',
    'checkpoint:restore',
    'log:subscribe',
    'log:unsubscribe',
    'health:check',
  ];
  return requestTypes.includes(type);
}

export function isResponseType(type: ProtocolMessageType): boolean {
  return !isRequestType(type);
}

export function getResponseType(requestType: ProtocolMessageType): ProtocolMessageType[] {
  const responseMap: Partial<Record<ProtocolMessageType, ProtocolMessageType[]>> = {
    'graph:execute': ['graph:started', 'graph:completed', 'graph:failed', 'graph:paused', 'error'],
    'graph:pause': ['graph:paused', 'error'],
    'graph:resume': ['graph:started', 'error'],
    'graph:stop': ['graph:completed', 'graph:failed', 'error'],
    'graph:step': [
      'node:started',
      'node:completed',
      'node:failed',
      'node:waiting_approval',
      'error',
    ],
    'node:retry': ['node:started', 'error'],
    'node:approve': ['node:started', 'error'],
    'node:deny': ['node:failed', 'error'],
    'node:modify': ['node:started', 'error'],
    'config:get': ['config:current', 'error'],
    'config:set': ['config:current', 'error'],
    'config:validate': ['config:current', 'error'],
    'project:create': ['project:current', 'error'],
    'project:list': ['project:list_result', 'error'],
    'project:open': ['project:current', 'error'],
    'project:close': ['project:current', 'error'],
    'skill:discover': ['skill:discovered', 'error'],
    'skill:load': ['skill:loaded', 'error'],
    'checkpoint:list': ['checkpoint:list_result', 'error'],
    'checkpoint:restore': ['graph:started', 'error'],
    'log:subscribe': ['execution:log', 'error'],
    'log:unsubscribe': ['error'],
    'health:check': ['health:status', 'error'],
  };
  return responseMap[requestType] || ['error'];
}
