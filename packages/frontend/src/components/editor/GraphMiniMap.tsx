import { useCallback } from 'react';
import type { MouseEvent } from 'react';
import { getNodesBounds, getViewportForBounds, type Node, type Edge } from '@xyflow/react';
import { useGraphStore } from '../../stores/graphStore';
import { styleForType } from '../../utils/connection-style';

const MM_WIDTH = 220;
const MM_HEIGHT = 140;
const MM_PADDING = 8;

/**
 * A small minimap that renders node rectangles and connection polylines in
 * their family colors, plus a viewport indicator with click-to-center.
 * Replaces the node-only built-in `@xyflow/react` MiniMap so the connection
 * visual language stays consistent across the minimap (research.md R-014).
 */
export function GraphMiniMap() {
  const { setViewport: setStoreViewport } = useGraphStore();
  const { nodes, edges, viewport } = useGraphStore();

  const bounds = getNodesBounds(nodes);
  const minimapViewport = getViewportForBounds(bounds, MM_WIDTH, MM_HEIGHT, 0.1, 2, 0);
  const scale = minimapViewport.zoom;

  const toMinimapX = (x: number) => (x - minimapViewport.x) * scale;
  const toMinimapY = (y: number) => (y - minimapViewport.y) * scale;

  // Viewport rectangle in minimap space (what the user currently sees).
  const vpX = toMinimapX(viewport.x);
  const vpY = toMinimapY(viewport.y);
  const vpW = MM_WIDTH / scale;
  const vpH = MM_HEIGHT / scale;

  const handleClick = useCallback(
    (event: MouseEvent<SVGSVGElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      const mx = event.clientX - rect.left - MM_PADDING;
      const my = event.clientY - rect.top - MM_PADDING;
      const gx = mx / scale + minimapViewport.x;
      const gy = my / scale + minimapViewport.y;
      setStoreViewport({ x: gx, y: gy, zoom: viewport.zoom });
    },
    [setStoreViewport, minimapViewport, scale, viewport.zoom]
  );

  return (
    <div
      className="absolute bottom-4 left-4 z-10 rounded-lg bg-background/90 border border-border shadow-lg overflow-hidden"
      style={{ width: MM_WIDTH, height: MM_HEIGHT }}
    >
      <svg width={MM_WIDTH} height={MM_HEIGHT} className="block" onClick={handleClick}>
        {/* Connection polylines in family colors */}
        {edges.map((edge: Edge) => {
          const sourceNode = nodes.find((n: Node) => n.id === edge.source);
          const targetNode = nodes.find((n: Node) => n.id === edge.target);
          if (!sourceNode || !targetNode) return null;
          const family = styleForType(sourceNode.data?.dataType as string | undefined);
          const sx = toMinimapX(sourceNode.position.x);
          const sy = toMinimapY(sourceNode.position.y);
          const tx = toMinimapX(targetNode.position.x);
          const ty = toMinimapY(targetNode.position.y);
          return (
            <path
              key={edge.id}
              d={`M ${sx} ${sy} L ${tx} ${ty}`}
              fill="none"
              stroke={`hsl(var(${family.colorToken}))`}
              strokeWidth={1}
              strokeOpacity={0.6}
            />
          );
        })}
        {/* Node rectangles */}
        {nodes.map((node: Node) => {
          const family = styleForType(node.data?.dataType as string | undefined);
          const x = toMinimapX(node.position.x);
          const y = toMinimapY(node.position.y);
          const w = Math.max(6, (node.width ?? 60) / 2 / scale);
          const h = Math.max(6, (node.height ?? 40) / 2 / scale);
          return (
            <rect
              key={node.id}
              x={x - w / 2}
              y={y - h / 2}
              width={w}
              height={h}
              fill={`hsl(var(${family.colorToken}))`}
              fillOpacity={0.8}
              stroke="#fff"
              strokeWidth={0.5}
            />
          );
        })}
        {/* Viewport indicator */}
        <rect
          x={vpX}
          y={vpY}
          width={vpW}
          height={vpH}
          fill="none"
          stroke="#fff"
          strokeWidth={1.5}
          pointerEvents="none"
        />
      </svg>
    </div>
  );
}
