import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { type Node as XYFlowNode } from '@xyflow/react';
import { useGraphStore } from '../../stores/graphStore';
import { getNodeDefinition } from '@graphiteweaver/shared';
import type { NodeType } from '@graphiteweaver/shared';

interface InlineNodeConfigProps {
  nodeId: string;
  nodeType: NodeType;
  config: Record<string, unknown>;
  onConfigChange: (config: Record<string, unknown>) => void;
}

export function InlineNodeConfig({
  nodeId,
  nodeType,
  config,
  onConfigChange,
}: InlineNodeConfigProps) {
  const { updateNode } = useGraphStore();
  const removeFromFanoutGroup = useGraphStore(state => state.removeFromFanoutGroup);
  // FR-071/T122: inline configuration is expanded by default and collapsible.
  const [isExpanded, setIsExpanded] = useState(true);

  const definition = getNodeDefinition(nodeType);
  const inlineFields = definition?.inlineFields ?? [];
  const properties = (definition?.configSchema as Record<string, unknown>)?.properties as
    Record<string, { type?: string; default?: unknown; enum?: string[] }> | undefined;
  // FR-072/T113: every non-fan-out node can be tagged into a group.
  const showFanoutTag = nodeType !== 'array-fanout';
  const isController = nodeType === 'array-fanout';
  const fanoutGroup = typeof config.fanoutGroup === 'string' ? config.fanoutGroup : '';
  const groupName = typeof config.groupName === 'string' ? config.groupName : '';
  const elementCount = config.fanoutElementCount;
  const scopeMeta = config.fanoutScope as
    { variables?: string[]; scope?: string[]; constants?: string[] } | undefined;

  // Context mode options for edge context flow control
  const contextModeOptions = [
    { value: 'full', label: 'Full Context (default)' },
    { value: 'lastMessage', label: 'Last Message Only' },
    { value: 'custom', label: 'Custom Keys' },
    { value: 'none', label: 'No Context' },
  ] as const;

  if (inlineFields.length === 0 && !showFanoutTag && !isController) return null;

  const handleFieldChange = (key: string, value: unknown) => {
    const nextConfig = { ...config, [key]: value };
    onConfigChange(nextConfig);
    updateNode(nodeId, { data: { [key]: value } } as Partial<import('@graphiteweaver/shared').Node>);
  };

  const renderField = (key: string) => {
    const schema = properties?.[key];
    const fieldType = schema?.type;
    const enumValues = schema?.enum as string[] | undefined;
    const currentValue = config[key];
    const defaultValue = schema?.default;

    switch (fieldType) {
      case 'string':
        if (enumValues) {
          return (
            <select
              key={key}
              value={String(currentValue ?? '')}
              onChange={e => handleFieldChange(key, e.target.value)}
              className="w-full text-xs text-foreground bg-background border border-input rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-ring"
            >
              {enumValues.map(v => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          );
        }
        return (
          <input
            key={key}
            type="text"
            value={String(currentValue ?? '')}
            onChange={e => handleFieldChange(key, e.target.value)}
            placeholder={String(defaultValue ?? '')}
            className="w-full text-xs text-foreground bg-background border border-input rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-ring"
          />
        );
      case 'number':
        return (
          <input
            key={key}
            type="number"
            value={String(currentValue ?? '')}
            onChange={e => handleFieldChange(key, Number(e.target.value))}
            placeholder={String(defaultValue ?? '')}
            className="w-full text-xs text-foreground bg-background border border-input rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-ring"
          />
        );
      case 'boolean':
        return (
          <label key={key} className="flex items-center gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              checked={currentValue === true}
              onChange={e => handleFieldChange(key, e.target.checked)}
              className="rounded border-input border bg-background text-primary focus:ring-1 focus:ring-ring"
            />
            {key.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase())}
          </label>
        );
      default:
        return (
          <div key={key} className="text-xs text-muted-foreground">
            {key}: {String(currentValue ?? defaultValue ?? '')}
          </div>
        );
    }
  };

  return (
    <div className="mt-3 border border-border rounded bg-background/50 p-2 transition-all">
      <div
        className="flex items-center justify-between mb-2 cursor-pointer"
        onClick={() => setIsExpanded(!isExpanded)}
      >
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
          Config
        </span>
        <span className={`text-xs transition-transform ${isExpanded ? 'rotate-180' : ''}`}>
          {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </span>
      </div>

      {isExpanded && (
        <div className="space-y-2">
          {showFanoutTag && (
            <div className="flex items-center gap-2">
              <label className="text-xs text-muted-foreground">Fan-out group</label>
              <input
                type="text"
                value={fanoutGroup}
                onChange={e => handleFieldChange('fanoutGroup', e.target.value || undefined)}
                placeholder="untagged"
                className="w-full text-xs text-foreground bg-background border border-input rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-ring"
                aria-label="Fan-out group tag"
              />
              {fanoutGroup && (
                <button
                  type="button"
                  className="nodrag nopan rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent"
                  onClick={event => {
                    event.stopPropagation();
                    removeFromFanoutGroup(nodeId);
                  }}
                  aria-label={`Remove ${nodeId} from fan-out group ${fanoutGroup}`}
                >
                  Remove
                </button>
              )}
            </div>
          )}
          {(isController || fanoutGroup) && (
            <div
              className="rounded border border-border bg-card/60 p-2 text-[10px] text-muted-foreground"
              data-testid="fanout-scope-panel"
            >
              <div className="font-semibold uppercase tracking-wide">Fan-out scope</div>
              <div>
                Group:{' '}
                <span className="text-foreground">
                  {isController ? groupName || '(derived)' : fanoutGroup}
                </span>
              </div>
              {elementCount !== undefined && elementCount !== null && (
                <div>
                  Elements: <span className="text-foreground">×{String(elementCount)}</span>
                </div>
              )}
              <div>
                Each copy sees a frozen snapshot of the outer variables plus a read-only{' '}
                <code>scope.&lt;nodeId&gt;.&lt;portId&gt;</code> map.
              </div>
              {scopeMeta?.variables && scopeMeta.variables.length > 0 && (
                <div>
                  Snapshot keys:{' '}
                  <span className="text-foreground">{scopeMeta.variables.join(', ')}</span>
                </div>
              )}
              {scopeMeta?.scope && scopeMeta.scope.length > 0 && (
                <div>
                  Scoped nodes:{' '}
                  <span className="text-foreground">{scopeMeta.scope.join(', ')}</span>
                </div>
              )}
              {scopeMeta?.constants && scopeMeta.constants.length > 0 && (
                <div>
                  Tagged constants:{' '}
                  <span className="text-foreground">{scopeMeta.constants.join(', ')}</span>
                </div>
              )}
              {scopeMeta?.constants && scopeMeta.constants.length > 0 && (
                <div>
                  Tagged constants:{' '}
                  <span className="text-foreground">{scopeMeta.constants.join(', ')}</span>
                </div>
              )}
              {fanoutGroup && <div>Tagged constant/source nodes are copied per element.</div>}
            </div>
          )}
          {/* Context Mode Configuration - controls what context the node USES during execution */}
          <div className="border-t pt-2">
            <label className="text-xs text-muted-foreground uppercase tracking-wide">
              Context Mode
            </label>
            <p className="text-[10px] text-muted-foreground mb-2">
              Controls what execution context this node USES during its operation. Node outputs
              ALWAYS include full context so downstream nodes can access it. This controls what
              context the node reads/uses during its execution.
            </p>
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <label className="text-xs text-muted-foreground w-24">Default Mode</label>
                <select
                  value={String(config.contextMode ?? 'full')}
                  onChange={e => handleFieldChange('contextMode', e.target.value)}
                  className="flex-1 text-xs text-foreground bg-background border border-input rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-ring"
                >
                  {contextModeOptions.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-muted-foreground w-24">Include Last Msg</label>
                <input
                  type="checkbox"
                  checked={config.includeLastMessage === true}
                  onChange={e => handleFieldChange('includeLastMessage', e.target.checked)}
                  className="rounded border-input border bg-background text-primary focus:ring-1 focus:ring-ring"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-muted-foreground w-24">Custom Keys</label>
                <input
                  type="text"
                  value={String(config.contextKeys ?? '')}
                  onChange={e => handleFieldChange('contextKeys', e.target.value)}
                  placeholder="key1,key2,key3"
                  className="flex-1 text-xs text-foreground bg-background border border-input rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-ring"
                />
                <span className="text-[10px] text-muted-foreground">Comma-separated</span>
              </div>
            </div>
          </div>
          {inlineFields.map((key: string) => {
            const schema = properties?.[key];
            const currentValue = config[key];
            const defaultValue = schema?.default;
            const isDefault = currentValue === defaultValue;

            return (
              <div key={key} className="flex items-center gap-2">
                <label
                  className={`text-xs ${isDefault ? 'text-muted-foreground' : 'text-foreground font-medium'}`}
                >
                  {key.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase())}
                </label>
                {renderField(key)}
                {!isDefault && (
                  <span className="ml-1 text-[10px] text-warning-500" title="Modified from default">
                    ●
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
