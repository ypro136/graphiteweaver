import { twMerge } from 'tailwind-merge';

interface Tab {
  value: string;
  label: string;
  disabled?: boolean;
}

interface TabsProps {
  tabs: Tab[];
  activeTab: string;
  onChange: (value: string) => void;
  className?: string;
}

export function Tabs({ tabs, activeTab, onChange, className }: TabsProps) {
  return (
    <div className={twMerge('w-full', className)}>
      <div className="border-b border-border">
        <nav className="flex -mb-px" role="tablist">
          {tabs.map(tab => (
            <button
              key={tab.value}
              role="tab"
              aria-selected={activeTab === tab.value}
              aria-controls={`panel-${tab.value}`}
              id={`tab-${tab.value}`}
              onClick={() => !tab.disabled && onChange(tab.value)}
              disabled={tab.disabled}
              className={twMerge(
                'inline-flex items-center justify-center px-4 py-2 text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2',
                activeTab === tab.value
                  ? 'border-b-2 border-primary text-primary'
                  : 'border-b-2 border-transparent text-muted-foreground hover:text-foreground hover:border-border',
                tab.disabled && 'opacity-50 pointer-events-none'
              )}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>
      <div className="mt-4">
        {tabs.map(tab => (
          <div
            key={tab.value}
            role="tabpanel"
            id={`panel-${tab.value}`}
            aria-labelledby={`tab-${tab.value}`}
            hidden={activeTab !== tab.value}
            className="focus:outline-none"
          >
            {activeTab === tab.value && tab.label}
          </div>
        ))}
      </div>
    </div>
  );
}
