import { useState } from 'react';
import { X, Settings } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { useGraphStore } from '../../stores/graphStore';
import { NodeConfigPanel } from '../dialogs/NodeConfigPanel';
import { EdgePropertiesPanel } from './EdgePropertiesPanel';
import { NODE_REGISTRY } from '@graphiteweaver/shared';

export const NODE_TYPE_OPTIONS = Object.values(NODE_REGISTRY).map(definition => ({
  value: definition.type,
  label: definition.label,
}));

interface NodeData {
  label?: string;
  description?: string;
  config?: Record<string, unknown>;
  dependsOn?: string[];
}

/** Node data is stored flat: everything except presentation/runtime keys is config. */
function configFromNodeData(data: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!data) return {};
  const config = { ...data };
  delete config.label;
  delete config.status;
  delete config.dependsOn;
  return config;
}

export function PropertiesPanel() {
  const { selectedNodeId, selectedEdgeId, nodes, edges, updateNode } = useGraphStore();
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const selectedNode = nodes.find(n => n.id === selectedNodeId);
  const selectedEdge = edges.find(e => e.id === selectedEdgeId);
  const nodeData = (selectedNode?.data as NodeData) || {};

  if (!selectedNode && selectedEdge) {
    return (
      <div className="flex flex-col h-full p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-medium">Edge</h3>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => useGraphStore.getState().setSelectedEdgeId(null)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
        <EdgePropertiesPanel edgeId={selectedEdge.id} />
      </div>
    );
  }

  if (!selectedNode) {
    return (
      <div className="flex flex-col h-full p-4">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-medium">Properties</h3>
        </div>
        <div className="flex-1 flex items-center justify-center text-muted-foreground">
          <p>Select a node or edge to edit its properties</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">{nodeData.label || selectedNode.type}</h3>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            title="Configure node"
            onClick={() => setIsConfigOpen(true)}
          >
            <Settings className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => useGraphStore.getState().setSelectedNodeId(null)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <NodeConfigPanel
        isOpen={isConfigOpen}
        onClose={() => setIsConfigOpen(false)}
        nodeType={selectedNode.type}
        initialConfig={nodeData.config || configFromNodeData(selectedNode.data)}
        onSave={config => {
          updateNode(selectedNode.id, {
            data: { ...configFromNodeData(selectedNode.data), ...config, label: nodeData.label },
          } as Partial<import('@graphiteweaver/shared').Node>);
        }}
      />

      <div className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">Node ID</label>
          <Input value={selectedNode.id} readOnly className="bg-muted" />
        </div>

        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">Type</label>
          <Select
            value={selectedNode.type}
            options={NODE_TYPE_OPTIONS}
            onChange={e => updateNode(selectedNode.id, { type: e.target.value as any } as Partial<import('@graphiteweaver/shared').Node>)}
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">Label</label>
          <Input
            value={nodeData.label || ''}
            onChange={e =>
              updateNode(selectedNode.id, { data: { ...nodeData, label: e.target.value } } as Partial<import('@graphiteweaver/shared').Node>)
            }
            placeholder="Optional custom label"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">
            Description
          </label>
          <Input
            value={nodeData.description || ''}
            onChange={e =>
              updateNode(selectedNode.id, { data: { ...nodeData, description: e.target.value } } as Partial<import('@graphiteweaver/shared').Node>)
            }
            placeholder="Optional description"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">
            Depends On (fan-out barrier)
          </label>
          <div className="max-h-40 space-y-1 overflow-auto rounded border border-border p-2">
            {nodes.filter(node => node.id !== selectedNode.id).length === 0 && (
              <p className="text-xs text-muted-foreground">No other nodes in this graph.</p>
            )}
            {nodes
              .filter(node => node.id !== selectedNode.id)
              .map(node => {
                const dependencies = Array.isArray(nodeData.dependsOn) ? nodeData.dependsOn : [];
                const label = typeof node.data?.label === 'string' ? node.data.label : node.id;
                return (
                  <label key={node.id} className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      aria-label={`Depends on ${label}`}
                      checked={dependencies.includes(node.id)}
                      onChange={event => {
                        const next = event.target.checked
                          ? [...new Set([...dependencies, node.id])]
                          : dependencies.filter(id => id !== node.id);
                        updateNode(selectedNode.id, {
                          data: { ...nodeData, dependsOn: next },
                        } as Partial<import('@graphiteweaver/shared').Node>);
                      }}
                    />
                    <span>
                      {label} <span className="text-muted-foreground">({node.id})</span>
                    </span>
                  </label>
                );
              })}
          </div>
        </div>

        {/* Configuration fields based on node type */}
        {nodeData.config && (
          <div className="space-y-3">
            <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Configuration
            </h4>
            {Object.entries(nodeData.config).map(([key, value]) => (
              <div key={key}>
                <label className="block text-xs font-medium text-muted-foreground mb-1 capitalize">
                  {key.replace(/([A-Z])/g, ' $1').trim()}
                </label>
                <Input
                  value={String(value)}
                  onChange={e => {
                    const newConfig = { ...nodeData.config, [key]: e.target.value };
                    updateNode(selectedNode.id, { data: { ...nodeData, config: newConfig } } as Partial<import('@graphiteweaver/shared').Node>);
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
