import React, { useState, useRef, useLayoutEffect, useCallback } from 'react';
import { Handle, Position, type Node } from '@xyflow/react';
import { CheckCircle, AlertCircle, Clock, RotateCcw, PauseCircle, Copy } from 'lucide-react';
import {
  NODE_PORTS,
  deriveDynamicPorts,
  getNodeDefinition,
  mergeNodePorts,
  type DynamicPortSet,
} from '@graphiteweaver/shared';
import type { NodeType, PortDefinition } from '@graphiteweaver/shared';
import { useConnectionTooltipStore } from '../../stores/connectionTooltipStore';
import { useGraphStore } from '../../stores/graphStore';
import { InlineNodeConfig } from './InlineNodeConfig';
import {
  formatPortAccessibleLabel,
  formatPortDetail,
  formatPortLabel,
} from '../../utils/port-labels';

export interface BaseNodeData {
  label?: string;
  description?: string;
  config?: Record<string, unknown>;
  icon?: React.ReactNode;
  color?: string;
  /** Persisted node dimensions. */
  nodeWidth?: number;
  nodeHeight?: number;
  status?:
    | 'idle'
    | 'queued'
    | 'running'
    | 'completed'
    | 'failed'
    | 'waiting_approval'
    | 'retrying'
    | 'skipped';
  [key: string]: unknown;
}

type NodeStatus =
  | 'idle'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'waiting_approval'
  | 'retrying'
  | 'skipped';

/** Fallback floor so a node never collapses to nothing. */
const FALLBACK_MIN_WIDTH = 200;
const FALLBACK_MIN_HEIGHT = 80;

const statusIcons: Record<NodeStatus, React.ReactNode> = {
  idle: <Clock className="h-3 w-3 text-muted-foreground" />,
  queued: <Clock className="h-3 w-3 text-status-queued" />,
  running: <RotateCcw className="h-3 w-3 text-status-running animate-spin" />,
  completed: <CheckCircle className="h-3 w-3 text-status-completed" />,
  failed: <AlertCircle className="h-3 w-3 text-status-failed" />,
  waiting_approval: <PauseCircle className="h-3 w-3 text-status-waiting" />,
  retrying: <RotateCcw className="h-3 w-3 text-status-retrying animate-spin" />,
  skipped: <Clock className="h-3 w-3 text-status-skipped" />,
};

const statusColors: Record<NodeStatus, string> = {
  idle: 'border-status-idle',
  queued: 'border-status-queued',
  running: 'border-status-running animate-pulse',
  completed: 'border-status-completed',
  failed: 'border-status-failed',
  waiting_approval: 'border-status-waiting animate-pulse',
  retrying: 'border-status-retrying animate-pulse',
  skipped: 'border-status-skipped',
};

/**
 * Returns the handle className based on the port ID. Condition-specific
 * output ports (e.g. `task_success`, `plan_failure`) get visually distinct
 * colors so users can tell which branch they connect to at a glance.
 */
function portHandleClass(portId: string): string {
  if (portId === 'success' || portId.endsWith('_success')) {
    return 'w-3 h-3 bg-status-completed border-2 border-background';
  }
  if (portId === 'failure' || portId.endsWith('_failure')) {
    return 'w-3 h-3 bg-status-failed border-2 border-background';
  }
  if (portId === 'always' || portId.endsWith('_always')) {
    return 'w-3 h-3 bg-status-running border-2 border-background';
  }
  if (portId === 'confidence' || portId === 'error') {
    return 'w-3 h-3 bg-warning-500 border-2 border-background';
  }
  return 'w-3 h-3 bg-primary border-2 border-background';
}

/**
 * FR-045/FR-058: display the fan-out item port as its declared itemType even
 * though the static registry port is `any`.
 */
function resolveDisplayPort(
  nodeType: string,
  port: PortDefinition,
  config: Record<string, unknown>
): PortDefinition {
  if (nodeType === 'array-fanout' && port.id === 'item') {
    const itemType = typeof config.itemType === 'string' ? config.itemType : 'any';
    return { ...port, type: itemType };
  }
  return port;
}

export function BaseNode({
  data,
  id,
  selected,
  type,
  position,
  footer,
}: {
  id: string;
  type: string;
  position?: { x: number; y: number };
  data: BaseNodeData;
  selected?: boolean;
  footer?: React.ReactNode;
}) {
  const status =
    (data?.status as
      | 'idle'
      | 'queued'
      | 'running'
      | 'completed'
      | 'failed'
      | 'waiting_approval'
      | 'retrying'
      | 'skipped') || 'idle';
  const label = data?.label || type || id;
  const icon = data?.icon;
  const color = data?.color || '#6B7280';
  const definition = getNodeDefinition(type as NodeType);
  const dataDynamicPorts = data?.dynamicPorts as DynamicPortSet | undefined;
  const inlineFields = definition?.inlineFields ?? [];
  const rawNodeData = (data ?? {}) as Record<string, unknown>;
  const nodeConfig = (rawNodeData.config as Record<string, unknown>) ?? rawNodeData;
  const dynamicPorts = dataDynamicPorts ?? deriveDynamicPorts(type as NodeType, nodeConfig);
  const ports = mergeNodePorts(
    NODE_PORTS[type as keyof typeof NODE_PORTS] ?? { inputs: [], outputs: [] },
    dynamicPorts
  );
  const fanoutGroup = typeof data?.fanoutGroup === 'string' ? data.fanoutGroup : undefined;
  const fanoutElementCount =
    typeof data?.fanoutElementCount === 'number' ? data.fanoutElementCount : undefined;
  const [isInlineEdited, setIsInlineEdited] = useState(
    inlineFields.some(
      (key: string) =>
        (nodeConfig as Record<string, unknown>)[key] !==
        (definition?.defaultConfig as Record<string, unknown>)?.[key]
    )
  );

  const { showPortTooltip, hideTooltip } = useConnectionTooltipStore();
  const { updateNode } = useGraphStore();

  const handleInlineConfigChange = (config: Record<string, unknown>) => {
    updateNode(id, { data: config as Partial<Node> });
    setIsInlineEdited(
      inlineFields.some(
        (k: string) =>
          (config as Record<string, unknown>)[k] !==
          (definition?.defaultConfig as Record<string, unknown>)?.[k]
      )
    );
  };

  // React Flow positions the node wrapper; the node content must remain in
  // normal flow or the wrapper measures 0x0 and nothing is painted.
  void position;

  const inputs = (ports?.inputs ?? []).map(port => resolveDisplayPort(type, port, nodeConfig));
  const outputs = (ports?.outputs ?? []).map(port => resolveDisplayPort(type, port, nodeConfig));

  // ---- Dynamic exact size ----------------------------------------------------
  // Node size is exactly the content's intrinsic size (text wraps at min-content
  // so long labels wrap; port labels + negative-margin handles included).
  // Re-measured whenever content-affecting fields change.
  const nodeRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 200, height: 80 });
  const measuringRef = useRef(false);

  const measure = useCallback(() => {
    const el = nodeRef.current;
    if (!el || measuringRef.current) return;
    measuringRef.current = true;
    const prev = {
      position: el.style.position,
      left: el.style.left,
      top: el.style.top,
      width: el.style.width,
      height: el.style.height,
      visibility: el.style.visibility,
    };
    el.style.position = 'absolute';
    el.style.left = '0';
    el.style.top = '0';
    el.style.visibility = 'hidden';
    el.style.height = 'max-content';

    // 1) Narrowest width without horizontal overflow (text wraps).
    el.style.width = 'min-content';
    const intrinsicWidth = Math.max(el.offsetWidth, el.scrollWidth);
    const nextWidth = Math.max(FALLBACK_MIN_WIDTH, Math.ceil(intrinsicWidth));

    // 2) Height the content needs at that minimum width.
    el.style.width = `${nextWidth}px`;
    el.style.height = 'max-content';
    const intrinsicHeight = Math.max(el.offsetHeight, el.scrollHeight);
    const nextHeight = Math.max(FALLBACK_MIN_HEIGHT, Math.ceil(intrinsicHeight));

    // Restore
    el.style.position = prev.position;
    el.style.left = prev.left;
    el.style.top = prev.top;
    el.style.width = prev.width;
    el.style.height = prev.height;
    el.style.visibility = prev.visibility;

    if (Math.abs(nextWidth - el.offsetWidth) > 1 || Math.abs(nextHeight - el.offsetHeight) > 1) {
      setSize({ width: nextWidth, height: nextHeight });
    }
  }, []);

  // Signature of everything that can change the content's natural size.
  const contentSignature = [
    type,
    label,
    inputs.length,
    outputs.length,
    fanoutGroup ?? '',
    fanoutElementCount ?? '',
    inlineFields.join(','),
    isInlineEdited ? '1' : '0',
  ].join('|');

  useLayoutEffect(() => {
    measure();
    const frame = window.requestAnimationFrame(measure);
    const el = nodeRef.current;
    let observer: ResizeObserver | undefined;
    if (el && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        window.requestAnimationFrame(measure);
      });
      observer.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure, contentSignature]);

  // React Flow positions the node wrapper; the node content must remain in
  // normal flow or the wrapper measures 0x0 and nothing is painted.
  void position;

  return (
    <div
      ref={nodeRef}
      className={`relative flex flex-col w-full overflow-visible rounded-lg bg-card transition-all duration-200 ${statusColors[status]} ${selected ? 'ring-2 ring-canvas-selection' : ''}`}
      style={{
        borderWidth: '2px',
        borderLeftColor: color,
        width: size.width,
        height: size.height,
      }}
    >
      {/* Status badge */}
      <div className="absolute -top-1.5 -right-1.5 z-20 flex items-center gap-1 rounded-full bg-background px-2 py-0.5 text-xs font-medium shadow-lg">
        {statusIcons[status]}
        <span className="capitalize">{status.replace('_', ' ')}</span>
      </div>

      {/* Header */}
      <div className="flex items-center gap-2 px-3 pt-2">
        <div
          className="flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center"
          style={{ backgroundColor: `${color}20` }}
        >
          {icon || (
            <svg
              className="w-5 h-5"
              style={{ color }}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <rect x="3" y="3" width="18" height="18" rx="2" />
            </svg>
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <div className="font-medium truncate">{label}</div>
            {isInlineEdited && (
              <span className="text-[10px] text-warning-500" title="Inline config modified">
                ●
              </span>
            )}
          </div>
          <div className="text-[10px] text-muted-foreground capitalize">
            {type?.replace('-', ' ')}
          </div>
        </div>
      </div>

      {/* FR-060/FR-072: duplication badge naming the group and element count */}
      {fanoutGroup && (
        <div
          className="mx-3 mt-1 inline-flex items-center gap-1 self-start rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary"
          data-testid="fanout-badge"
        >
          <Copy className="h-3 w-3" aria-hidden="true" />
          <span>{fanoutGroup}</span>
          {fanoutElementCount !== undefined && <span>×{fanoutElementCount}</span>}
        </div>
      )}

      {/* Input port labels. Rows span the full node width so each handle sits
          exactly on the node border. */}
      {inputs.length > 0 && (
        <div className="mt-2">
          {inputs.map(port => (
            <div key={`in-${port.id}`} className="relative flex h-5 items-center pl-4 pr-2">
              <Handle
                id={port.id}
                type="target"
                position={Position.Left}
                aria-label={formatPortAccessibleLabel(port, 'input')}
                title={formatPortDetail(port)}
                onFocus={() =>
                  showPortTooltip(
                    { nodeId: id, portId: port.id, direction: 'input' },
                    { x: 0, y: 0 }
                  )
                }
                onBlur={hideTooltip}
                className={portHandleClass(port.id)}
                style={{ zIndex: 10 }}
              />
              <span
                className="truncate text-[10px] text-muted-foreground"
                title={formatPortDetail(port)}
              >
                {formatPortLabel(port)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Inline config between input labels and output labels */}
      {inlineFields.length > 0 && (
        <div className="px-3">
          <InlineNodeConfig
            nodeId={id}
            nodeType={type as NodeType}
            config={nodeConfig}
            onConfigChange={handleInlineConfigChange}
          />
        </div>
      )}

      {footer && <div className="px-3 pt-2">{footer}</div>}

      {/* Output port labels — same pattern, right-aligned, full-width rows. */}
      {outputs.length > 0 && (
        <div className="mt-1 pb-2">
          {outputs.map(port => (
            <div
              key={`out-${port.id}`}
              className="relative flex h-5 items-center justify-end pl-2 pr-4"
            >
              <span
                className="truncate text-[10px] text-muted-foreground"
                title={formatPortDetail(port)}
              >
                {formatPortLabel(port)}
              </span>
              <Handle
                id={port.id}
                type="source"
                position={Position.Right}
                aria-label={formatPortAccessibleLabel(port, 'output')}
                title={formatPortDetail(port)}
                onFocus={() =>
                  showPortTooltip(
                    { nodeId: id, portId: port.id, direction: 'output' },
                    { x: 0, y: 0 }
                  )
                }
                onBlur={hideTooltip}
                className={portHandleClass(port.id)}
                style={{ zIndex: 10 }}
              />
            </div>
          ))}
        </div>
      )}
      {outputs.length === 0 && <div className="pb-2" />}
    </div>
  );
}

// Factory function to create typed node components
export function createNodeComponent(_type: string, defaultConfig: Record<string, unknown>) {
  return function TypedNode(props: {
    id: string;
    type: string;
    position?: { x: number; y: number };
    data: Record<string, unknown>;
    selected?: boolean;
  }) {
    const data = (props.data as Record<string, unknown>) || {};
    return <BaseNode {...props} data={{ ...defaultConfig, ...data }} />;
  };
}
