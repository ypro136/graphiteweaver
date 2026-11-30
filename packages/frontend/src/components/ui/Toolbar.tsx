import { twMerge } from 'tailwind-merge';
import type { ReactNode } from 'react';
import { isValidElement, cloneElement, Children } from 'react';

interface ToolbarProps {
  children: ReactNode;
  className?: string;
  variant?: 'horizontal' | 'vertical';
}

export function Toolbar({ children, className, variant = 'horizontal' }: ToolbarProps) {
  return (
    <div
      className={twMerge(
        'flex items-center gap-2 p-2 border-b border-border bg-background',
        variant === 'vertical' && 'flex-col w-12 border-r border-b-0',
        className
      )}
      role="toolbar"
    >
      {Children.map(children, child => {
        if (isValidElement(child)) {
          return cloneElement(child, { className: twMerge(child.props.className) });
        }
        return child;
      })}
    </div>
  );
}

interface ToolbarGroupProps {
  children: ReactNode;
  className?: string;
}

export function ToolbarGroup({ children, className }: ToolbarGroupProps) {
  return (
    <div className={twMerge('flex items-center gap-1', className)} role="group">
      {children}
    </div>
  );
}

interface ToolbarSeparatorProps {
  className?: string;
  orientation?: 'horizontal' | 'vertical';
}

export function ToolbarSeparator({ className, orientation = 'vertical' }: ToolbarSeparatorProps) {
  return (
    <div
      className={twMerge(
        'bg-border',
        orientation === 'vertical' ? 'w-px h-8 mx-1' : 'h-px w-8 my-1',
        className
      )}
      role="separator"
    />
  );
}
