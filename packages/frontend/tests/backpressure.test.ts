// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { DaemonClient } from '../src/services/daemonClient.node';
import type { ProtocolMessage } from '@graphiteweaver/shared';

function message(index: number): ProtocolMessage {
  return {
    protocolVersion: 1,
    type: 'execution:log',
    id: `m-${index}`,
    timestamp: index,
    payload: { message: `log ${index}` },
  } as ProtocolMessage;
}

describe('NDJSON event backpressure (T724, plan R-003)', () => {
  it('bounds the in-memory event queue at 1000 messages', () => {
    const client = new DaemonClient({ projectRoot: '/tmp' });
    (client as unknown as { streaming: boolean }).streaming = true;
    const dropped: number[] = [];
    client.on('backpressure', event => dropped.push(event.dropped));

    const limit = DaemonClient.EVENT_QUEUE_LIMIT;
    for (let index = 0; index < limit + 5; index += 1) {
      (client as unknown as { _enqueueEvent: (m: ProtocolMessage) => void })._enqueueEvent(
        message(index)
      );
    }

    const queue = (client as unknown as { eventQueue: ProtocolMessage[] }).eventQueue;
    expect(queue).toHaveLength(limit);
    expect(queue[0].id).toBe('m-5');
    expect(queue[queue.length - 1].id).toBe(`m-${limit + 4}`);
    expect(dropped).toHaveLength(5);
  });
});
