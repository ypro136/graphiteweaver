import type { GraphDefinition } from '@graphiteweaver/shared';

export function exportGraphToJson(graph: GraphDefinition): string {
  return JSON.stringify(graph, null, 2);
}

export function importGraphFromJson(json: string): GraphDefinition {
  return JSON.parse(json);
}

export function downloadGraph(graph: GraphDefinition, filename?: string): void {
  const json = exportGraphToJson(graph);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || `graph-${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function migrateGraphVersion(graph: GraphDefinition): GraphDefinition {
  // In a real implementation, this would handle version migrations
  // For now, just return the graph as-is
  return graph;
}
