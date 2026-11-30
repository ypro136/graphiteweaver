import { twMerge } from 'tailwind-merge';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Button } from './Button';

interface PanelProps {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  icon?: ReactNode;
}

export function Panel({ title, children, defaultOpen = true, className, icon }: PanelProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div className={twMerge('border border-border rounded-lg bg-card', className)}>
      <div className="flex items-center justify-between border-b p-3">
        <div className="flex items-center gap-2">
          {icon && <span className="text-muted-foreground">{icon}</span>}
          <h3 className="font-medium text-foreground">{title}</h3>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setIsOpen(!isOpen)}
          aria-expanded={isOpen}
          aria-controls="panel-content"
        >
          {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </Button>
      </div>
      <div
        id="panel-content"
        role="region"
        aria-labelledby="panel-title"
        className={twMerge(
          'transition-all duration-200 overflow-hidden',
          isOpen ? 'max-h-96 opacity-100' : 'max-h-0 opacity-0'
        )}
      >
        <div className="p-3">{children}</div>
      </div>
    </div>
  );
}
