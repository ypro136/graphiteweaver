import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { useState } from 'react';
import {
  MessageSquare,
  ListTodo,
  Brain,
  Code,
  CheckCircle,
  GitFork,
  FileText,
  User,
  Edit,
  Terminal,
  ClipboardList,
  Users,
  BookOpen,
  Database,
  GitBranch,
  ShieldAlert,
  Calculator,
  Layout,
  Box,
  Type,
  Plus,
  Split,
} from 'lucide-react';
import { NODE_REGISTRY } from '@graphiteweaver/shared';
import { useGraphStore } from '../../stores/graphStore';
import { createNodeData } from '../../utils/create-node-data';

interface NodeTypeInfo {
  type: string;
  label: string;
  description: string;
  icon: React.ReactNode;
  color: string;
  category: string;
}

const ICON_COMPONENTS: Record<string, typeof Box> = {
  MessageSquare,
  ListTodo,
  Brain,
  Code,
  CheckCircle,
  GitFork,
  FileText,
  User,
  Edit,
  Terminal,
  ClipboardList,
  Users,
  BookOpen,
  Database,
  GitBranch,
  ShieldAlert,
  Calculator,
  Layout,
  Type,
  Plus,
  Split,
};

const CATEGORY_LABELS: Record<string, string> = {
  agent: 'Agent',
  tool: 'Tool',
  control: 'Control',
  io: 'I/O',
};

// Single source of truth: the shared node registry (FR-016). Only the icon
// component mapping and display category labels are frontend concerns.
export const NODE_TYPES: NodeTypeInfo[] = Object.values(NODE_REGISTRY).map(definition => {
  const Icon = ICON_COMPONENTS[definition.icon] ?? Box;
  return {
    type: definition.type,
    label: definition.label,
    description: definition.description,
    icon: <Icon className="h-4 w-4" />,
    color: definition.color,
    category: CATEGORY_LABELS[definition.category] ?? definition.category,
  };
});

const CATEGORIES = ['Agent', 'Tool', 'Control', 'I/O'];

export function NodePalette({ onDragStart }: { onDragStart?: (type: string) => void }) {
  const [expandedCategories, setExpandedCategories] = useState<string[]>(CATEGORIES);
  const nodeCount = useGraphStore(state => state.nodes.length);
  const addNode = useGraphStore(state => state.addNode);

  const handleAdd = (node: NodeTypeInfo) => {
    const viewport = useGraphStore.getState().viewport;
    const offset = nodeCount * 24;
    addNode({
      id: `${node.type}-${Date.now()}`,
      type: node.type,
      position: {
        x: (300 - viewport.x) / viewport.zoom + offset,
        y: (180 - viewport.y) / viewport.zoom + offset,
      },
      data: createNodeData(node.type),
    });
  };

  const toggleCategory = (category: string) => {
    setExpandedCategories(prev =>
      prev.includes(category) ? prev.filter(c => c !== category) : [...prev, category]
    );
  };

  const handleDragStart = (event: React.DragEvent, nodeType: NodeTypeInfo) => {
    event.dataTransfer.setData('application/x-graphiteweaver-node-type', nodeType.type);
    event.dataTransfer.effectAllowed = 'copy';
    onDragStart?.(nodeType.type);
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto p-2 space-y-2">
      {CATEGORIES.map(category => {
        const nodes = NODE_TYPES.filter(n => n.category === category);
        const isExpanded = expandedCategories.includes(category);

        return (
          <div key={category} className="border border-border rounded-lg bg-card overflow-hidden">
            <button
              onClick={() => toggleCategory(category)}
              className="w-full flex items-center justify-between px-3 py-2 text-left text-sm font-medium text-foreground hover:bg-accent transition-colors"
            >
              <span className="flex items-center gap-2">
                <span className="text-muted-foreground">{category}</span>
                <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                  {nodes.length}
                </span>
              </span>
              <span className={clsx('transition-transform', isExpanded ? 'rotate-180' : '')}>
                ▼
              </span>
            </button>
            {isExpanded && (
              <div className="px-2 pb-2 space-y-1 border-t border-border">
                {nodes.map(node => (
                  <div
                    key={node.type}
                    draggable
                    onDragStart={e => handleDragStart(e, node)}
                    className={twMerge(
                      'flex items-center gap-2 px-2 py-1.5 text-xs rounded cursor-grab hover:bg-accent transition-colors',
                      'border-l-2'
                    )}
                    style={{ borderLeftColor: node.color }}
                    title={node.description}
                  >
                    <span className="text-muted-foreground" style={{ color: node.color }}>
                      {node.icon}
                    </span>
                    <span className="truncate font-medium">{node.label}</span>
                    <button
                      type="button"
                      draggable={false}
                      onMouseDown={event => event.stopPropagation()}
                      onDragStart={event => event.preventDefault()}
                      aria-label={`Add ${node.label} to canvas`}
                      title={`Add ${node.label} to canvas`}
                      onClick={event => {
                        event.stopPropagation();
                        handleAdd(node);
                      }}
                      className="ml-auto rounded px-1.5 py-0.5 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      +
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
