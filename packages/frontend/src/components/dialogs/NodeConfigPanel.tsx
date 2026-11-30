import { useState, useEffect } from 'react';
import { X, Save, Loader2, AlertCircle } from 'lucide-react';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import { Modal } from '../ui/Modal';
import { Textarea } from '../ui/Textarea';
import { Checkbox } from '../ui/Checkbox';
import { z } from 'zod';
import type { NodeType } from '@graphiteweaver/shared';
import { NODE_PORTS, getNodeDefinition } from '@graphiteweaver/shared';

interface ConfigField {
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'textarea' | 'select' | 'multiselect' | 'json';
  required?: boolean;
  defaultValue?: unknown;
  description?: string;
  options?: { value: string; label: string }[];
  validation?: z.ZodTypeAny;
}

interface NodeConfigPanelProps {
  isOpen: boolean;
  onClose: () => void;
  nodeType?: string;
  initialConfig?: Record<string, unknown>;
  onSave?: (config: Record<string, unknown>) => void;
}

export function NodeConfigPanel({
  isOpen,
  onClose,
  nodeType,
  initialConfig = {},
  onSave,
}: NodeConfigPanelProps) {
  const [config, setConfig] = useState<Record<string, unknown>>(initialConfig);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [fields, setFields] = useState<ConfigField[]>([]);

  // Load fields from node type's Zod schema
  useEffect(() => {
    if (!nodeType) {
      setFields([]);
      return;
    }

    const nodeTypeKey = nodeType as NodeType;
    const nodeClass = getNodeDefinition(nodeTypeKey);
    if (!nodeClass || !nodeClass.configSchema) {
      // Fallback to generic fields based on node ports
      const ports = NODE_PORTS[nodeType as keyof typeof NODE_PORTS];
      const fallbackFields: ConfigField[] = [
        { key: 'label', label: 'Node Label', type: 'string', defaultValue: nodeType },
      ];

      if (ports?.inputs) {
        for (const port of ports.inputs) {
          fallbackFields.push({
            key: port.id,
            label: port.name,
            type: port.type === 'boolean' ? 'boolean' : 'string',
            required: port.required,
            description: port.description,
          });
        }
      }

      setFields(fallbackFields);
      return;
    }

    // Extract fields from the node's JSON Schema config definition. The
    // registry stores JSON Schema (not Zod), so we read `properties` directly
    // and build a Zod validator per field instead of touching Zod internals.
    const schema = nodeClass.configSchema as JsonSchema;
    const schemaFields = extractFieldsFromJsonSchema(schema);
    setFields(schemaFields);
  }, [nodeType]);

  // Initialize config with defaults
  useEffect(() => {
    const mergedConfig = { ...initialConfig };
    for (const field of fields) {
      if (field.defaultValue !== undefined && !(field.key in mergedConfig)) {
        mergedConfig[field.key] = field.defaultValue;
      }
    }
    setConfig(mergedConfig);
  }, [fields, initialConfig]);

  const validateField = (key: string, value: unknown): string | null => {
    const field = fields.find(f => f.key === key);
    if (!field?.validation) return null;

    let parsedValue = value;
    if (field.type === 'json' && typeof value === 'string') {
      try {
        parsedValue = JSON.parse(value);
      } catch {
        return 'Invalid JSON';
      }
    }

    try {
      (field.validation as z.ZodTypeAny).parse(parsedValue);
      return null;
    } catch (error) {
      if (error instanceof z.ZodError) {
        return error.errors.map(e => e.message).join(', ');
      }
      return 'Invalid value';
    }
  };

  const validateAll = (): boolean => {
    const newErrors: Record<string, string> = {};
    let isValid = true;

    for (const field of fields) {
      const error = validateField(field.key, config[field.key]);
      if (error) {
        newErrors[field.key] = error;
        isValid = false;
      }
      if (field.required && (config[field.key] === undefined || config[field.key] === '')) {
        newErrors[field.key] = `${field.label} is required`;
        isValid = false;
      }
    }

    setErrors(newErrors);
    return isValid;
  };

  const handleChange = (key: string, value: unknown) => {
    setConfig(prev => ({ ...prev, [key]: value }));
    // Clear error on change
    if (errors[key]) {
      setErrors(prev => ({ ...prev, [key]: '' }));
    }
  };

  const handleSave = async () => {
    if (!validateAll()) return;

    const output = { ...config };
    for (const field of fields) {
      if (field.type === 'json' && typeof output[field.key] === 'string') {
        try {
          output[field.key] = JSON.parse(output[field.key] as string);
        } catch {
          setErrors(prev => ({ ...prev, [field.key]: 'Invalid JSON' }));
          return;
        }
      }
    }

    setIsSaving(true);
    try {
      if (onSave) {
        await onSave(output);
      }
      onClose();
    } catch (error) {
      console.error('Failed to save config:', error);
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="lg" title={`Configure ${nodeType || 'Node'}`}>
      <div className="space-y-4 max-h-[60vh] overflow-auto">
        {fields.length === 0 && (
          <div className="text-center py-8 text-muted-foreground">
            <p>No configuration fields available for this node type.</p>
            <p className="text-sm mt-2">Node type: {nodeType || 'Unknown'}</p>
          </div>
        )}

        {fields.map(field => (
          <div key={field.key} className="space-y-1">
            <label className="block text-sm font-medium">
              {field.label}
              {field.required && <span className="text-red-500 dark:text-red-400 ml-1">*</span>}
            </label>

            {field.description && (
              <p className="text-xs text-muted-foreground mb-1">{field.description}</p>
            )}

            {renderFieldInput(field, config[field.key], handleChange, errors[field.key])}

            {errors[field.key] && (
              <div className="flex items-center gap-1 text-red-500 dark:text-red-400 text-xs mt-1">
                <AlertCircle className="h-3 w-3" />
                <span>{errors[field.key]}</span>
              </div>
            )}
          </div>
        ))}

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
                Save Configuration
              </>
            )}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function renderFieldInput(
  field: ConfigField,
  value: unknown,
  onChange: (key: string, value: unknown) => void,
  error?: string
) {
  const inputClass = `w-full ${error ? 'border-red-500 dark:border-red-400 focus:ring-red-500 dark:focus:ring-red-400' : ''}`;

  switch (field.type) {
    case 'boolean':
      return (
        <Checkbox
          checked={Boolean(value)}
          onChange={checked => onChange(field.key, checked)}
          className={inputClass}
        />
      );

    case 'number':
      return (
        <Input
          type="number"
          value={value as string | number}
          onChange={e => onChange(field.key, parseFloat(e.target.value) || 0)}
          className={inputClass}
          placeholder={field.defaultValue?.toString()}
        />
      );

    case 'textarea':
      return (
        <Textarea
          value={value as string}
          onChange={e => onChange(field.key, e.target.value)}
          className={inputClass}
          rows={4}
          placeholder={field.defaultValue?.toString()}
        />
      );

    case 'json':
      return (
        <Textarea
          value={typeof value === 'string' ? value : JSON.stringify(value ?? {}, null, 2)}
          onChange={e => onChange(field.key, e.target.value)}
          className={`${inputClass} font-mono`}
          rows={5}
          placeholder="{ }"
        />
      );

    case 'select':
      return (
        <Select
          value={value as string}
          onChange={v => onChange(field.key, v)}
          className={inputClass}
          options={field.options || []}
          placeholder="Select..."
        />
      );

    case 'multiselect':
      return (
        <Select
          value={value as string}
          onChange={v => onChange(field.key, v)}
          className={inputClass}
          options={field.options || []}
          placeholder="Select..."
          multiple
        />
      );

    case 'string':
    default:
      return (
        <Input
          type="text"
          value={value as string}
          onChange={e => onChange(field.key, e.target.value)}
          className={inputClass}
          placeholder={field.defaultValue?.toString()}
        />
      );
  }
}

interface JsonSchemaProperty {
  type?: string;
  enum?: unknown[];
  default?: unknown;
  description?: string;
  minimum?: number;
  maximum?: number;
  items?: JsonSchemaProperty;
}

interface JsonSchema {
  type?: string;
  properties?: Record<string, JsonSchemaProperty>;
  required?: string[];
}

function titleCase(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1).replace(/([A-Z])/g, ' $1');
}

function buildZodValidator(property: JsonSchemaProperty, required: boolean): z.ZodTypeAny {
  let validator: z.ZodTypeAny;

  if (Array.isArray(property.enum) && property.enum.length > 0) {
    validator = z.enum(property.enum.map(String) as [string, ...string[]]);
  } else if (property.type === 'number' || property.type === 'integer') {
    let numberValidator = z.number();
    if (typeof property.minimum === 'number')
      numberValidator = numberValidator.min(property.minimum);
    if (typeof property.maximum === 'number')
      numberValidator = numberValidator.max(property.maximum);
    validator = numberValidator;
  } else if (property.type === 'boolean') {
    validator = z.boolean();
  } else if (property.type === 'array') {
    validator = z.array(z.any());
  } else if (property.type === 'object') {
    validator = z.record(z.any());
  } else {
    validator = z.string();
  }

  return required ? validator : validator.optional();
}

function extractFieldsFromJsonSchema(schema: JsonSchema): ConfigField[] {
  const fields: ConfigField[] = [];
  const properties = schema?.properties ?? {};
  const requiredKeys = new Set(schema?.required ?? []);

  for (const [key, property] of Object.entries(properties)) {
    const required = requiredKeys.has(key);
    const validator = buildZodValidator(property, required);
    const base = {
      key,
      label: titleCase(key),
      required,
      defaultValue: property.default,
      description: property.description,
      validation: validator,
    };

    if (Array.isArray(property.enum) && property.enum.length > 0) {
      fields.push({
        ...base,
        type: 'select',
        options: property.enum.map(value => ({ value: String(value), label: String(value) })),
      });
    } else if (property.type === 'number' || property.type === 'integer') {
      fields.push({ ...base, type: 'number' });
    } else if (property.type === 'boolean') {
      fields.push({ ...base, type: 'boolean', defaultValue: property.default ?? false });
    } else if (property.type === 'array') {
      fields.push({ ...base, type: 'multiselect' });
    } else if (property.type === 'object') {
      fields.push({ ...base, type: 'json', defaultValue: property.default ?? {} });
    } else if (
      key.toLowerCase().includes('description') ||
      key.toLowerCase().includes('content') ||
      key.toLowerCase().includes('prompt')
    ) {
      fields.push({ ...base, type: 'textarea' });
    } else {
      fields.push({ ...base, type: 'string' });
    }
  }

  return fields;
}
