export type PortDirection = 'input' | 'output';

interface PortLabelSource {
  name: string;
  type: string;
  description?: string;
  required?: boolean;
}

/**
 * FR-045: every port label shows the name and the raw data type.
 * Example: `Task · string`.
 */
export function formatPortLabel(port: PortLabelSource): string {
  return `${port.name} · ${port.type}`;
}

/**
 * Full hover/focus detail. When the visible label is truncated the type and
 * description remain available here (and in the accessible name).
 */
export function formatPortDetail(port: PortLabelSource): string {
  const parts = [`${port.name} · ${port.type}`];
  if (port.required) parts.push('required');
  if (port.description) parts.push(port.description);
  return parts.join(' — ');
}

/** Accessible name for a port handle, carrying name, type, direction, and detail. */
export function formatPortAccessibleLabel(port: PortLabelSource, direction: PortDirection): string {
  const role = direction === 'input' ? 'input' : 'output';
  const required = port.required ? ', required' : '';
  const description = port.description ? `. ${port.description}` : '';
  return `${formatPortLabel(port)}, ${role} port${required}${description}`;
}
