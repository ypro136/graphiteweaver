import { deriveDynamicPorts, getNodeDefinition } from '@graphiteweaver/shared';
import type { NodeType } from '@graphiteweaver/shared';

/**
 * Build a fresh node data object from the shared registry. Deep-clones the
 * default config so nested values (for example a Verification question) are not
 * shared between nodes, and derives any instance-level dynamic ports.
 */
export function createNodeData(type: string): Record<string, unknown> {
  const definition = getNodeDefinition(type as NodeType);
  const defaultConfig = definition?.defaultConfig ?? {};
  const config = JSON.parse(JSON.stringify(defaultConfig)) as Record<string, unknown>;
  const dynamicPorts = deriveDynamicPorts(type as NodeType, config);
  return {
    ...config,
    label: definition?.label ?? type,
    status: 'idle',
    ...(dynamicPorts ? { dynamicPorts } : {}),
  };
}
