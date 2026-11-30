import type { GraphNode, GraphEdge, NodePosition } from '@graphiteweaver/shared';
import dagre from 'dagre';

/**
 * AutoLayout uses Dagre for automatic graph layout.
 * Provides hierarchical layout for node graphs.
 */
export class AutoLayout {
  private graph: dagre.graphlib.Graph;

  constructor() {
    this.graph = new dagre.graphlib.Graph({ compound: true, multigraph: true });
    this.graph.setDefaultEdgeLabel(() => ({}));
  }

  /**
   * Applies automatic layout to nodes and edges.
   * Returns new positions for all nodes.
   */
  layout(
    nodes: GraphNode[],
    edges: GraphEdge[],
    options: LayoutOptions = {}
  ): Map<string, NodePosition> {
    const {
      rankDir = 'TB',
      nodeSep = 100,
      edgeSep = 50,
      rankSep = 100,
      marginX = 50,
      marginY = 50,
    } = options;

    // Reset graph
    this.graph = new dagre.graphlib.Graph({ compound: true, multigraph: true });
    this.graph.setGraph({
      rankdir: rankDir,
      nodesep: nodeSep,
      edgesep: edgeSep,
      ranksep: rankSep,
      marginx: marginX,
      marginy: marginY,
    });
    this.graph.setDefaultEdgeLabel(() => ({}));

    // Add nodes
    for (const node of nodes) {
      // Use existing position as hint if available
      const width = 200;
      const height = 100;
      this.graph.setNode(node.id, {
        width,
        height,
        // Preserve existing position if not at origin
        ...(node.position.x !== 0 || node.position.y !== 0
          ? { x: node.position.x, y: node.position.y }
          : {}),
      });
    }

    // Add edges
    for (const edge of edges) {
      this.graph.setEdge(
        edge.source,
        edge.target,
        {
          // Support multigraph with unique edge IDs
          minlen: 1,
        },
        edge.id
      );
    }

    // Run layout
    dagre.layout(this.graph);

    // Extract positions
    const positions = new Map<string, NodePosition>();
    for (const node of nodes) {
      const dagreNode = this.graph.node(node.id);
      if (dagreNode) {
        positions.set(node.id, {
          x: dagreNode.x - dagreNode.width / 2,
          y: dagreNode.y - dagreNode.height / 2,
        });
      } else {
        // Fallback to original position
        positions.set(node.id, node.position);
      }
    }

    return positions;
  }

  /**
   * Gets the bounding box of the layout.
   */
  getBoundingBox(): { x: number; y: number; width: number; height: number } {
    const graph = this.graph.graph();
    return {
      x: 0,
      y: 0,
      width: graph.width || 0,
      height: graph.height || 0,
    };
  }
}

export interface LayoutOptions {
  rankDir?: 'TB' | 'BT' | 'LR' | 'RL';
  nodeSep?: number;
  edgeSep?: number;
  rankSep?: number;
  marginX?: number;
  marginY?: number;
}
