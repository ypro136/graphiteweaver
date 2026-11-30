import type { GraphNode, GraphEdge, NodePosition } from '@graphiteweaver/shared';

// Placeholder implementation - in a real implementation, this would use Dagre
// For now, we return a simple vertical layout
export function autoLayoutNodes(
  nodes: GraphNode[],
  _edges: GraphEdge[],
  _options: { rankDir?: 'TB' | 'BT' | 'LR' | 'RL'; nodeSep?: number; rankSep?: number } = {}
): Map<string, NodePosition> {
  const layout = new Map<string, NodePosition>();
  const yStep = 200;

  nodes.forEach((node, index) => {
    layout.set(node.id, { x: 100, y: 100 + index * yStep });
  });

  return layout;
}

export function getLayoutBounds(
  nodes: GraphNode[],
  _edges: GraphEdge[]
): { x: number; y: number; width: number; height: number } {
  if (nodes.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;

  nodes.forEach(node => {
    minX = Math.min(minX, node.position.x);
    minY = Math.min(minY, node.position.y);
    maxX = Math.max(maxX, node.position.x);
    maxY = Math.max(maxY, node.position.y);
  });

  return {
    x: minX,
    y: minY,
    width: maxX - minX + 200,
    height: maxY - minY + 100,
  };
}
