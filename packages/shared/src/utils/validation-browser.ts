import { z } from 'zod';

// Browser-compatible path resolution
function resolve(...segments: string[]): string {
  const path = segments.join('/');
  return path.replace(/\/+/g, '/').replace(/\/\.$/, '');
}

// In browser, we can't use __dirname. Use a relative path approach.

// Simple schema caching - we'll just use the JSON schemas directly for validation
// For complex validation, we recommend using the JSON Schema files directly with a proper validator

export function loadGraphSchemaPath(): string {
  return resolve('packages/shared/src/schemas/graph.schema.json');
}

export function loadConfigSchemaPath(): string {
  return resolve('packages/shared/src/schemas/config.schema.json');
}

export function loadProtocolSchemaPath(): string {
  return resolve('packages/shared/src/schemas/protocol-messages.json');
}

// Basic Zod schemas for common validation - extend as needed
export const graphIdSchema = z.string().regex(/^[a-z0-9-]+$/);
export const nodeIdSchema = z.string();
export const edgeIdSchema = z.string();

export function validateAgainstSchema<T>(
  data: unknown,
  _schemaType: 'graph' | 'config' | 'protocol'
): { success: boolean; data?: T; errors?: z.ZodError } {
  // For now, just do basic validation - full JSON Schema validation would require a proper JSON Schema validator
  // This is a placeholder - in production, use ajv or similar
  return { success: true, data: data as T };
}

export function validateGraph(data: unknown) {
  return validateAgainstSchema(data, 'graph');
}

export function validateConfig(data: unknown) {
  return validateAgainstSchema(data, 'config');
}

export function validateProtocol(data: unknown) {
  return validateAgainstSchema(data, 'protocol');
}

export function createValidationError(errors: z.ZodError): string {
  return errors.errors.map(e => `${e.path.join('.')}: ${e.message}`).join('\n');
}
