import type { GraphDefinition } from '@graphiteweaver/shared';
import { GraphValidator } from '@graphiteweaver/graph-executor/validation';

const validator = new GraphValidator();

export async function validateGraph(
  graph: GraphDefinition
): Promise<{ valid: boolean; errors: string[]; warnings: string[] }> {
  // Use synchronous validation for now
  return validateGraphSync(graph);
}

export function validateGraphSync(graph: GraphDefinition): {
  valid: boolean;
  errors: string[];
  warnings: string[];
} {
  // Delegate to the shared validator so save/load uses the same rules as the
  // executor: entry points, edge references, cycles, orphans, and handle
  // type compatibility (FR-017, SC-007).
  const result = validator.validateGraph(graph);
  return {
    valid: result.valid,
    errors: result.errors.map(error => error.message),
    warnings: result.warnings.map(warning => warning.message),
  };
}
