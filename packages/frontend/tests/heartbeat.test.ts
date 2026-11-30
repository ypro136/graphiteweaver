// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { DaemonClient } from '../src/services/daemonClient.node';

describe('daemon heartbeat cleanup (T729, plan R-003)', () => {
  it('terminates a hung child and closes the connection on heartbeat timeout', async () => {
    const client = new DaemonClient({ projectRoot: '/tmp', heartbeatTimeoutMs: 10 });
    const internals = client as unknown as {
      isConnected: boolean;
      childProcess: { kill: (signal: string) => void } | null;
      _heartbeat: () => Promise<void>;
    };
    const kill = vi.fn();
    internals.isConnected = true;
    internals.childProcess = { kill };
    vi.spyOn(client, 'sendAndWait').mockRejectedValueOnce(new Error('heartbeat timeout'));

    await internals._heartbeat();

    expect(kill).toHaveBeenCalledWith('SIGTERM');
    expect(internals.childProcess).toBeNull();
    expect(internals.isConnected).toBe(false);
  });
});
