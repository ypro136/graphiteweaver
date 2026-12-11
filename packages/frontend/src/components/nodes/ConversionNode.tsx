import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { NODE_PORTS, NODE_DISPLAY_NAMES } from '@graphiteweaver/shared';
import { useGraphStore } from '../../stores/graphStore';
import {
  formatPortAccessibleLabel,
  formatPortDetail,
  formatPortLabel,
} from '../../utils/port-labels';

interface ConversionNodeData {
  label?: string;
  inputValue?: string | number | boolean | Record<string, unknown> | unknown[];
  outputValue?: string | number | boolean | Record<string, unknown> | unknown[];
  conversionType?: string;
  [key: string]: unknown;
}

export function ConversionNode({
  data,
  id,
  selected: _selected,
  type,
  position: _position,
}: {
  id: string;
  type: string;
  position?: { x: number; y: number };
  data: ConversionNodeData;
  selected?: boolean;
}) {
  const { updateNode } = useGraphStore();
  const nodeDef = NODE_PORTS[type as keyof typeof NODE_PORTS];
  const inputPort = nodeDef?.inputs?.[0];
  const outputPort = nodeDef?.outputs?.[0];
  const inputValue = data?.inputValue ?? '';
  const outputValue = data?.outputValue ?? '';

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    updateNode(id, {
      data: { ...data, inputValue: value },
    } as Partial<import('@graphiteweaver/shared').Node>);
  };

  const outputText = typeof outputValue === 'string' ? outputValue : JSON.stringify(outputValue);

  return (
    <div
      className="relative min-w-[200px] rounded-lg bg-card px-3 py-2 transition-all duration-200 border-2 border-blue-500/50 bg-blue-50/10"
      style={{ borderWidth: '2px' }}
    >
      {/* Node type badge */}
      <div className="absolute -top-1.5 -left-1.5 flex items-center gap-1 rounded-full bg-blue-500 px-2 py-0.5 text-xs font-medium text-blue-500 shadow-lg">
        <span className="text-[10px]">T</span>
        <span className="text-[10px] font-semibold">↔</span>
      </div>

      {/* Header */}
      <div className="flex items-center gap-2">
        <div className="font-medium truncate text-foreground">
          {data?.label || NODE_DISPLAY_NAMES[type as keyof typeof NODE_DISPLAY_NAMES] || type}
        </div>
        <div className="text-[10px] text-muted-foreground capitalize">
          {type?.replace('-', ' ')}
        </div>
      </div>

      {/* Input label row (above inline config) with the input handle centered on it */}
      {inputPort && (
        <div className="-mx-3 mt-2">
          <div className="relative flex h-5 items-center pl-3 pr-2">
            <Handle
              id={inputPort.id}
              type="target"
              position={Position.Left}
              aria-label={formatPortAccessibleLabel(inputPort, 'input')}
              title={formatPortDetail(inputPort)}
              className="w-3 h-3 bg-blue-500 border-2 border-background"
              style={{ zIndex: 10 }}
            />
            <span className="text-[10px] text-muted-foreground" title={formatPortDetail(inputPort)}>
              {formatPortLabel(inputPort)}
            </span>
          </div>
        </div>
      )}

      {/* Inline config area: input field + output value */}
      <div className="mt-2 space-y-2">
        <input
          type="text"
          value={String(inputValue ?? '')}
          onChange={handleInputChange}
          placeholder="Enter value..."
          className="w-full text-xs text-foreground bg-background border border-input rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
        <div className="flex items-center gap-2">
          <span className="text-blue-500">▸</span>
          <span className="text-xs text-foreground truncate max-w-[140px]">
            {outputText || '—'}
          </span>
        </div>
      </div>

      {/* Output label row (after inline config) with the output handle centered on it */}
      {outputPort && (
        <div className="-mx-3 mt-1">
          <div className="relative flex h-5 items-center justify-end pl-2 pr-3">
            <span
              className="text-[10px] text-muted-foreground"
              title={formatPortDetail(outputPort)}
            >
              {formatPortLabel(outputPort)}
            </span>
            <Handle
              id={outputPort.id}
              type="source"
              position={Position.Right}
              aria-label={formatPortAccessibleLabel(outputPort, 'output')}
              title={formatPortDetail(outputPort)}
              className="w-3 h-3 bg-blue-500 border-2 border-background"
              style={{ zIndex: 10 }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default ConversionNode;
