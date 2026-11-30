import type { EdgeProps } from '@xyflow/react';
import { getBezierPath, Position, useReactFlow } from '@xyflow/react';
import { styleForType, CONDITION_GLYPHS, CONDITION_LABELS } from '../../utils/connection-style';
import { useConnectionTooltipStore } from '../../stores/connectionTooltipStore';
import { useState } from 'react';

// Below this zoom, connection markers/badges become cramped and ambiguous, so
// the interface falls back to an accessible text label on selection/focus
// (FR-041: type/form remain distinguishable 50–200%, degrading to a label).
const LOW_ZOOM_THRESHOLD = 0.7;

/** Returns the canvas zoom, safely falling back to 1 when rendered outside a
 *  ReactFlow provider (e.g. in standalone SSR/static tests). */
function useSafeZoom(): number {
  try {
    return useReactFlow().getViewport().zoom;
  } catch {
    return 1;
  }
}

interface ConditionalEdgeProps extends EdgeProps {
  data?: {
    condition?: 'success' | 'failure' | 'retry' | 'always';
    animated?: boolean;
    active?: boolean;
    label?: string;
    dataType?: string;
    parallelOffset?: number;
    loop?: boolean;
  };
  selected?: boolean;
}

const MARKERS_REGISTERED = new Set<string>();

function registerMarker(id: string, kind: string, color: string, size = 10) {
  if (MARKERS_REGISTERED.has(id) || typeof document === 'undefined') return;
  MARKERS_REGISTERED.add(id);
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
  marker.setAttribute('id', id);
  marker.setAttribute('markerWidth', String(size));
  marker.setAttribute('markerHeight', String(size));
  marker.setAttribute('refX', String(size / 1.25));
  marker.setAttribute('refY', String(size / 2));
  marker.setAttribute('orient', 'auto');
  marker.setAttribute('markerUnits', 'strokeWidth');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  let d = 'M0,0 L0,6 L9,3 Z';
  if (kind === 'diamond') d = 'M-4,-3 L0,3 L4,-3 L0,-9 Z';
  else if (kind === 'stacked-bars') d = 'M-3,-3 L-3,3 L-1,3 L-1,-3 Z';
  else if (kind === 'hollow-ring')
    d = 'M-3,-3 A3,3 0 1,0 3,-3 A3,3 0 1,0 -3,-3 Z M-1,-1 A1,1 0 1,1 1,-1 A1,1 0 1,1 -1,-1 Z';
  path.setAttribute('d', d);
  path.setAttribute('fill', color);
  marker.appendChild(path);
  defs.appendChild(marker);
  document.documentElement.appendChild(defs);
}

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

export function ConditionalEdge({
  data,
  id,
  style = {},
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition = Position.Right,
  targetPosition = Position.Left,
  selected = false,
  ...props
}: ConditionalEdgeProps) {
  const condition = data?.condition || 'success';
  const animated = data?.animated || data?.active || false;
  const parallelOffset = data?.parallelOffset ?? 0;
  const isLoopEdge = data?.loop === true;
  const family = styleForType(data?.dataType);
  const color = `hsl(var(${family.colorToken}))`;
  const glyph = CONDITION_GLYPHS[condition];
  const conditionLabel = CONDITION_LABELS[condition];
  const prefersReducedMotion = reducedMotion();
  const { showEdgeTooltip, hideTooltip } = useConnectionTooltipStore();
  const zoom = useSafeZoom();
  const isLowZoom = zoom < LOW_ZOOM_THRESHOLD;
  const [isFocused, setIsFocused] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  const sx = sourceX ?? 0;
  const sy = sourceY ?? 0;
  const tx = targetX ?? 0;
  const ty = targetY ?? 0;

  // Perpendicular offset for parallel edges (single edge => offset 0).
  let osx = sx;
  let osy = sy;
  let otx = tx;
  let oty = ty;
  if (parallelOffset) {
    const dx = tx - sx;
    const dy = ty - sy;
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * parallelOffset;
    const ny = (dx / len) * parallelOffset;
    osx += nx;
    osy += ny;
    otx += nx;
    oty += ny;
  }

  const [path] = getBezierPath({
    sourceX: osx,
    sourceY: osy,
    targetX: otx,
    targetY: oty,
    sourcePosition,
    targetPosition,
  });

  const isSelfLoop = sx === tx && sy === ty;
  const loopPath = isSelfLoop
    ? `M ${sx} ${sy} C ${sx - 40} ${sy - 50} ${sx + 40} ${sy - 50} ${sx} ${sy}`
    : path;

  // Marker id is stable per family so all edges of a family share one marker.
  // Selected edges use a larger marker so endpoints are visually distinct (FR-012).
  const markerId = `graphiteweaver-marker-${family.family}`;
  const selectedMarkerId = `graphiteweaver-marker-${family.family}-selected`;
  registerMarker(markerId, family.marker, color, 10);
  registerMarker(selectedMarkerId, family.marker, color, 16);

  // Line treatment.
  let strokeDasharray: string | undefined;
  let doubleOffset = 0;
  switch (family.line) {
    case 'dashed':
      strokeDasharray = '6,4';
      break;
    case 'dash-dot':
      strokeDasharray = '6,3,2,3';
      break;
    case 'double':
      doubleOffset = 1;
      break;
    case 'solid':
      break;
  }

  const mx = (osx + otx) / 2;
  const my = (osy + oty) / 2;

  const ariaLabel =
    `${family.label} connection, condition ${conditionLabel}` +
    (isLoopEdge ? ', loop edge' : '') +
    (data?.label ? `, label ${data.label}` : '');

  // Interaction states
  const isActive = selected || isHovered || isFocused;

  return (
    <g
      role="img"
      aria-label={ariaLabel}
      tabIndex={0}
      focusable={true}
      onMouseEnter={() => {
        setIsHovered(true);
        showEdgeTooltip(id, { x: 0, y: 0 });
      }}
      onMouseMove={event => showEdgeTooltip(id, { x: event.clientX, y: event.clientY })}
      onMouseLeave={() => {
        setIsHovered(false);
        hideTooltip();
      }}
      onFocus={() => {
        setIsFocused(true);
        showEdgeTooltip(id, { x: 0, y: 0 });
      }}
      onBlur={() => {
        setIsFocused(false);
        hideTooltip();
      }}
    >
      {/* Invisible wide hit area for easy selection (always present) */}
      <path
        d={loopPath}
        style={{
          stroke: 'transparent',
          strokeWidth: 18,
          strokeLinecap: 'round',
          fill: 'none',
          cursor: 'pointer',
        }}
      />

      {/* Selection halo (only when selected) */}
      {selected && (
        <path
          d={loopPath}
          style={{
            stroke: '#fff',
            strokeWidth: 6,
            strokeLinecap: 'round',
            fill: 'none',
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Hover glow (when hovered or focused, not selected) */}
      {(isHovered || isFocused) && !selected && (
        <path
          d={loopPath}
          style={{
            stroke: color,
            strokeWidth: 5,
            strokeLinecap: 'round',
            fill: 'none',
            pointerEvents: 'none',
            opacity: 0.6,
            filter: 'drop-shadow(0 0 4px currentColor)',
          }}
        />
      )}

      {/* Double line: a second thinner stroke offset slightly inward. */}
      {doubleOffset && (
        <path
          d={
            getBezierPath({
              sourceX: osx,
              sourceY: osy,
              targetX: otx,
              targetY: oty,
              sourcePosition,
              targetPosition,
            })[0]
          }
          style={{
            stroke: color,
            strokeWidth: 1,
            fill: 'none',
            pointerEvents: 'none',
          }}
        />
      )}

      {/* Main edge path */}
      <path
        id={id}
        d={loopPath}
        markerEnd={`url(#${selected ? selectedMarkerId : markerId})`}
        style={{
          ...style,
          stroke: color,
          strokeWidth: isActive ? 3 : 2,
          fill: 'none',
          strokeDasharray:
            family.line === 'solid' || doubleOffset
              ? animated && !prefersReducedMotion
                ? '5,5'
                : undefined
              : strokeDasharray,
          animation:
            animated && !prefersReducedMotion && family.line === 'solid' && !doubleOffset
              ? 'dash 1s linear infinite'
              : undefined,
          transition: 'stroke-width 0.1s ease, opacity 0.1s ease',
        }}
        {...props}
      />

      {/* Condition badge: persistent, separate from the optional user label.
          At low zoom the small glyph becomes an ambiguous mark, so per FR-041
          fall back to an accessible text label on selection/focus instead. */}
      {isLoopEdge && (
        <text
          x={mx}
          y={my + 12}
          textAnchor="middle"
          dominantBaseline="middle"
          style={{
            fill: color,
            fontSize: 9,
            fontWeight: 700,
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        >
          ↻ loop
        </text>
      )}
      {sourceX !== undefined &&
        targetX !== undefined &&
        sourceY !== undefined &&
        targetY !== undefined && (
          <>
            {!isLowZoom && (
              <text
                x={mx}
                y={my - 10}
                textAnchor="middle"
                dominantBaseline="middle"
                style={{
                  fill: color,
                  fontSize: 10,
                  fontWeight: 600,
                  filter: 'drop-shadow(0 0 2px rgba(255,255,255,0.6))',
                  pointerEvents: 'none',
                  userSelect: 'none',
                }}
              >
                {glyph}
              </text>
            )}
            {isLowZoom && (selected || isFocused) && (
              <text
                x={mx}
                y={my - 10}
                textAnchor="middle"
                dominantBaseline="middle"
                style={{
                  fill: color,
                  fontSize: 9,
                  fontWeight: 600,
                  filter: 'drop-shadow(0 0 2px rgba(255,255,255,0.8))',
                  pointerEvents: 'none',
                  userSelect: 'none',
                }}
              >
                {`${family.label} — ${conditionLabel}`}
              </text>
            )}
          </>
        )}
      <title>{ariaLabel}</title>
    </g>
  );
}

// Animation keyframes for animated edges (reduced-motion aware: disabled via
// inline style above; keyframes still registered harmlessly).
if (typeof document !== 'undefined') {
  const existing = document.getElementById('graphiteweaver-edge-keyframes');
  if (!existing) {
    const style = document.createElement('style');
    style.id = 'graphiteweaver-edge-keyframes';
    style.textContent = `
      @keyframes dash {
        to {
          stroke-dashoffset: -10;
        }
      }
    `;
    document.head.appendChild(style);
  }
}
