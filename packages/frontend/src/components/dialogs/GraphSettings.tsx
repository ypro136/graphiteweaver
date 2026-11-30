import { useState, useEffect } from 'react';
import { X, Save, Loader2, AlertCircle, CheckCircle } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Textarea } from '../ui/Textarea';
import { Select } from '../ui/Select';
import { Modal } from '../ui/Modal';
import type { GraphDefinition } from '@graphiteweaver/shared';

interface GraphSettingsProps {
  isOpen: boolean;
  onClose: () => void;
  graph?: GraphDefinition;
  onSave?: (settings: Partial<GraphDefinition>) => Promise<void>;
}

interface GraphMetadataForm {
  name: string;
  description: string;
  entryPoints: string[];
  globalConfig: Record<string, unknown>;
}

export function GraphSettings({ isOpen, onClose, graph, onSave }: GraphSettingsProps) {
  const [form, setForm] = useState<GraphMetadataForm>({
    name: '',
    description: '',
    entryPoints: [],
    globalConfig: {},
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [availableNodeIds, setAvailableNodeIds] = useState<string[]>([]);
  const [newGlobalKey, setNewGlobalKey] = useState('');
  const [newGlobalValue, setNewGlobalValue] = useState('');

  useEffect(() => {
    if (graph) {
      setForm({
        name: graph.name || '',
        description: graph.description || '',
        entryPoints: graph.metadata?.entryPoints || [],
        globalConfig: graph.metadata?.globalConfig || {},
      });
      setAvailableNodeIds(graph.nodes.map(n => n.id));
    }
  }, [graph]);

  const validateForm = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!form.name.trim()) {
      newErrors.name = 'Graph name is required';
    }

    if (form.entryPoints.length === 0) {
      newErrors.entryPoints = 'At least one entry point is required';
    } else {
      for (const ep of form.entryPoints) {
        if (!availableNodeIds.includes(ep)) {
          newErrors.entryPoints = `Entry point "${ep}" not found in graph nodes`;
          break;
        }
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleChange = (field: keyof GraphMetadataForm, value: unknown) => {
    setForm(prev => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: '' }));
    }
  };

  const handleEntryPointsChange = (value: string[]) => {
    handleChange('entryPoints', value);
  };

  const handleGlobalConfigChange = (key: string, value: unknown) => {
    handleChange('globalConfig', { ...form.globalConfig, [key]: value });
  };

  const handleSave = async () => {
    if (!validateForm()) return;

    setIsSaving(true);
    try {
      if (onSave) {
        await onSave({
          name: form.name,
          description: form.description,
          metadata: {
            ...(graph?.metadata || { entryPoints: [], globalConfig: {} }),
            entryPoints: form.entryPoints,
            globalConfig: form.globalConfig,
          },
        });
      }
      onClose();
    } catch (error) {
      console.error('Failed to save graph settings:', error);
      setErrors({ form: 'Failed to save settings' });
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg" title="Graph Settings">
      <div className="space-y-6 max-h-[70vh] overflow-auto">
        {/* Basic Info Section */}
        <div className="space-y-4">
          <h3 className="text-lg font-semibold border-b pb-2">Basic Information</h3>

          <div>
            <label className="block text-sm font-medium mb-1">
              Graph Name <span className="text-red-500 dark:text-red-400">*</span>
            </label>
            <Input
              value={form.name}
              onChange={e => handleChange('name', e.target.value)}
              placeholder="Enter graph name"
              error={errors.name}
            />
          </div>

          <div>
            <label className="block text-sm font-medium mb-1">Description</label>
            <Textarea
              value={form.description}
              onChange={e => handleChange('description', e.target.value)}
              placeholder="Optional description of this graph"
              rows={3}
            />
          </div>
        </div>

        {/* Entry Points Section */}
        <div className="space-y-4 border-t pt-6">
          <h3 className="text-lg font-semibold border-b pb-2">
            Entry Points <span className="text-red-500 dark:text-red-400">*</span>
          </h3>
          <p className="text-sm text-muted-foreground">
            Select the starting nodes for graph execution. At least one entry point is required.
          </p>

          {errors.entryPoints && (
            <div className="flex items-center gap-1 text-red-500 dark:text-red-400 text-sm">
              <AlertCircle className="h-4 w-4" />
              <span>{errors.entryPoints}</span>
            </div>
          )}

          <div className="space-y-2">
            {form.entryPoints.length === 0 ? (
              <div className="text-center py-4 border-2 border-dashed border-border rounded-lg text-muted-foreground">
                No entry points selected. Add at least one entry point below.
              </div>
            ) : (
              form.entryPoints.map((ep, index) => (
                <div key={index} className="flex items-center gap-2">
                  <Select
                    value={ep}
                    onChange={e => {
                      const newEps = [...form.entryPoints];
                      newEps[index] = e.target.value;
                      handleEntryPointsChange(newEps);
                    }}
                    options={availableNodeIds.map(id => ({ value: id, label: id }))}
                    placeholder="Select entry point"
                    className="flex-1"
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      handleEntryPointsChange(form.entryPoints.filter((_, i) => i !== index))
                    }
                  >
                    <X className="h-4 w-4 text-red-500 dark:text-red-400" />
                  </Button>
                </div>
              ))
            )}

            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleEntryPointsChange([...form.entryPoints, ''])}
              disabled={form.entryPoints.length >= availableNodeIds.length}
            >
              <CheckCircle className="h-4 w-4 mr-1" />
              Add Entry Point
            </Button>
          </div>
        </div>

        {/* Global Config Section */}
        <div className="space-y-4 border-t pt-6">
          <h3 className="text-lg font-semibold border-b pb-2">Global Configuration</h3>
          <p className="text-sm text-muted-foreground">
            Key-value pairs available to all nodes in this graph.
          </p>

          <div className="space-y-2">
            {Object.entries(form.globalConfig).length === 0 ? (
              <div className="text-center py-4 border-2 border-dashed border-border rounded-lg text-muted-foreground">
                No global configuration set. Add a key-value pair below.
              </div>
            ) : (
              Object.entries(form.globalConfig).map(([key, value]) => (
                <div key={key} className="flex gap-2">
                  <Input value={key} readOnly className="flex-1 bg-muted" placeholder="Key" />
                  <Input
                    value={String(value)}
                    onChange={e => handleGlobalConfigChange(key, e.target.value)}
                    className="flex-1"
                    placeholder="Value"
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      const newConfig = { ...form.globalConfig };
                      delete newConfig[key];
                      handleChange('globalConfig', newConfig);
                    }}
                  >
                    <X className="h-4 w-4 text-red-500 dark:text-red-400" />
                  </Button>
                </div>
              ))
            )}

            <div className="flex gap-2">
              <Input
                placeholder="New key"
                className="flex-1"
                value={newGlobalKey}
                onChange={e => setNewGlobalKey(e.target.value)}
              />
              <Input
                placeholder="New value"
                className="flex-1"
                value={newGlobalValue}
                onChange={e => setNewGlobalValue(e.target.value)}
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  const key = newGlobalKey.trim();
                  if (!key) return;
                  handleGlobalConfigChange(key, newGlobalValue);
                  setNewGlobalKey('');
                  setNewGlobalValue('');
                }}
              >
                Add
              </Button>
            </div>
          </div>
        </div>

        {/* Version History (read-only) */}
        {graph?.metadata?.versionHistory && graph.metadata.versionHistory.length > 0 && (
          <div className="space-y-4 border-t pt-6">
            <h3 className="text-lg font-semibold border-b pb-2">Version History</h3>
            <div className="space-y-2 max-h-60 overflow-auto">
              {[...graph.metadata.versionHistory].reverse().map((entry, index) => (
                <div key={index} className="p-3 bg-muted rounded-lg border">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm">v{entry.version}</span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(entry.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-sm text-muted-foreground mt-1">{entry.changes}</p>
                  {entry.author && (
                    <p className="text-xs text-muted-foreground mt-1">By: {entry.author}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-2 pt-4 border-t">
          <Button variant="ghost" onClick={onClose} disabled={isSaving}>
            <X className="h-4 w-4 mr-1" />
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={isSaving} className="flex items-center gap-2">
            {isSaving ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="h-4 w-4" />
                Save Settings
              </>
            )}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
