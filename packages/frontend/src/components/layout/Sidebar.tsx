import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Button } from '../ui/Button';
import { Tabs } from '../ui/Tabs';
import { NodePalette } from '../editor/NodePalette';
import { PropertiesPanel } from '../editor/PropertiesPanel';
import { ExecutionLog } from '../editor/ExecutionLog';
import { ResizablePanel } from '../ui/ResizablePanel';

interface SidebarProps {
  isOpen?: boolean;
  onToggle?: () => void;
}

export function Sidebar({ isOpen = true, onToggle }: SidebarProps) {
  const [activeTab, setActiveTab] = useState<'palette' | 'properties' | 'log'>('palette');

  const handleTabChange = (value: string) => {
    setActiveTab(value as 'palette' | 'properties' | 'log');
  };

  if (!isOpen) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="fixed left-4 top-20 z-50 h-10 w-10 rounded-r-lg border-r-0"
        onClick={onToggle}
        aria-label="Open sidebar"
      >
        <ChevronRight className="h-5 w-5" />
      </Button>
    );
  }

  return (
    <ResizablePanel
      defaultSize={320}
      minSize={240}
      maxSize={600}
      direction="horizontal"
      side="left"
      storageKey="graphiteweaver-sidebar-width"
      title="Sidebar"
      className="h-full border-r border-border bg-card"
    >
      <Tabs
        tabs={[
          { value: 'palette', label: 'Palette' },
          { value: 'properties', label: 'Properties' },
          { value: 'log', label: 'Log' },
        ]}
        activeTab={activeTab}
        onChange={handleTabChange}
        className="border-0 bg-transparent"
      />
      <div className="flex-1 overflow-hidden">
        {activeTab === 'palette' && <NodePalette />}
        {activeTab === 'properties' && <PropertiesPanel />}
        {activeTab === 'log' && <ExecutionLog />}
      </div>
    </ResizablePanel>
  );
}
