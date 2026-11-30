/** Electron renderer shim: Node built-ins are reached via global require(). */
const nodeRequire = (globalThis as unknown as { require?: (id: string) => unknown }).require;

class FallbackEmitter {
  private listeners = new Map<string, Set<(...args: unknown[]) => void>>();

  on(event: string, listener: (...args: unknown[]) => void): this {
    const set = this.listeners.get(event) ?? new Set();
    set.add(listener);
    this.listeners.set(event, set);
    return this;
  }

  off(event: string, listener: (...args: unknown[]) => void): this {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  once(event: string, listener: (...args: unknown[]) => void): this {
    const wrapper = (...args: unknown[]) => {
      this.off(event, wrapper);
      listener(...args);
    };
    return this.on(event, wrapper);
  }

  emit(event: string, ...args: unknown[]): boolean {
    const set = this.listeners.get(event);
    if (!set) return false;
    for (const listener of [...set]) listener(...args);
    return true;
  }
}

const NodeEmitter = nodeRequire
  ? ((nodeRequire('events') as { EventEmitter: new () => unknown })
      .EventEmitter as new () => object)
  : (FallbackEmitter as unknown as new () => object);

export class EventEmitter extends NodeEmitter {}
