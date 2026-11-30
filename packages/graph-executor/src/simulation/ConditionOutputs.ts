import type { DynamicPortSet, ErrorPayload, NodeType } from '@graphiteweaver/shared';
import { EXPLICIT_TRIO_NODE_TYPES, NODE_CAN_FAIL, NODE_PORTS } from '@graphiteweaver/shared';

/** Build the structured failure value emitted on a node's failure output (FR-047). */
export function createErrorPayload(
  nodeId: string,
  message: string,
  details?: Record<string, unknown>
): ErrorPayload {
  return {
    nodeId,
    message,
    timestamp: Date.now(),
    ...(details ? { details } : {}),
  };
}

function baseDataOutputIds(nodeType: NodeType, dynamicPorts: DynamicPortSet | undefined): string[] {
  const base = NODE_PORTS[nodeType]?.outputs ?? [];
  const dynamic = dynamicPorts?.outputs ?? [];
  const ids = new Set<string>();
  for (const port of [...base, ...dynamic]) {
    if (port.id.endsWith('_success') || port.id.endsWith('_failure')) continue;
    if (port.id.endsWith('_always')) continue;
    // Explicit trio members are managed by the simulator, not derived.
    if (port.id === 'success' || port.id === 'failure' || port.id === 'always') continue;
    ids.add(port.id);
  }
  return [...ids];
}

/**
 * FR-046/FR-048: expand a simulator result into the per-port condition variants.
 *
 * - `X_success` carries the declared type on success.
 * - `X_failure` carries the ErrorPayload on failure.
 * - `X_always` carries whichever of the two occurred.
 *
 * Node types that declare an explicit trio (Verification, array-fanout) and
 * node types that cannot fail are returned unchanged.
 */
export function expandConditionOutputs(
  nodeType: NodeType,
  outputValues: Record<string, unknown>,
  options: {
    status?: 'completed' | 'failed';
    error?: ErrorPayload;
    dynamicPorts?: DynamicPortSet;
  } = {}
): Record<string, unknown> {
  const status = options.status ?? 'completed';
  if (!NODE_CAN_FAIL[nodeType] || EXPLICIT_TRIO_NODE_TYPES.includes(nodeType)) {
    return outputValues;
  }

  const expanded: Record<string, unknown> = { ...outputValues };
  for (const portId of baseDataOutputIds(nodeType, options.dynamicPorts)) {
    if (status === 'failed') {
      if (options.error) {
        expanded[`${portId}_failure`] = options.error;
        expanded[`${portId}_always`] = options.error;
      }
      delete expanded[`${portId}_success`];
    } else {
      const value = expanded[portId];
      if (value !== undefined) {
        expanded[`${portId}_success`] = value;
        expanded[`${portId}_always`] = value;
      }
      delete expanded[`${portId}_failure`];
    }
  }
  return expanded;
}
