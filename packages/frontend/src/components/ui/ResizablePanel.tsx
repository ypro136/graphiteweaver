import { useState, useRef, useEffect, useCallback } from 'react';
import { twMerge } from 'tailwind-merge';
import type { ReactNode } from 'react';
import { GripVertical, GripHorizontal } from 'lucide-react';
import { Button } from './Button';

interface ResizablePanelProps {
  /** Initial size in pixels */
  defaultSize: number;
  /** Minimum size in pixels */
  minSize: number;
  /** Maximum size in pixels */
  maxSize: number;
  /** Direction of resize */
  direction: 'horizontal' | 'vertical';
  /** Which side the panel is on (for horizontal) */
  side?: 'left' | 'right';
  /** Children to render */
  children: ReactNode;
  /** Optional className */
  className?: string;
  /** Callback when size changes (committed on drag end) */
  onSizeChange?: (size: number) => void;
  /** Persist size to localStorage */
  storageKey?: string;
  /** Panel title for accessibility */
  title?: string;
}

/**
 * A drag-to-resize panel that also supports keyboard resizing. The size is
 * clamped to [minSize, maxSize] and optionally persisted to localStorage.
 */
export function ResizablePanel({
  defaultSize,
  minSize,
  maxSize,
  direction,
  side = 'left',
  children,
  className,
  onSizeChange,
  storageKey,
  title,
}: ResizablePanelProps) {
  const [size, setSize] = useState(() => {
    if (storageKey && typeof window !== 'undefined') {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        const parsed = parseInt(stored, 10);
        if (!Number.isNaN(parsed) && parsed >= minSize && parsed <= maxSize) {
          return parsed;
        }
      }
    }
    return defaultSize;
  });
  const [isDragging, setIsDragging] = useState(false);
  const startSizeRef = useRef(size);
  const startPosRef = useRef({ x: 0, y: 0 });

  // Persist size to localStorage.
  useEffect(() => {
    if (storageKey) {
      localStorage.setItem(storageKey, size.toString());
    }
  }, [size, storageKey]);

  useEffect(() => {
    onSizeChange?.(size);
  }, [size, onSizeChange]);

  const clamp = useCallback(
    (value: number) => Math.max(minSize, Math.min(maxSize, value)),
    [minSize, maxSize]
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setIsDragging(true);
      startSizeRef.current = size;
      startPosRef.current = { x: e.clientX, y: e.clientY };
      document.body.style.cursor = direction === 'horizontal' ? 'col-resize' : 'row-resize';
      document.body.style.userSelect = 'none';
    },
    [size, direction]
  );

  const handleMouseMove = useCallback(
    (e: MouseEvent) => {
      if (!isDragging) return;
      const delta =
        direction === 'horizontal'
          ? e.clientX - startPosRef.current.x
          : e.clientY - startPosRef.current.y;
      const newSize =
        side === 'right' ? startSizeRef.current - delta : startSizeRef.current + delta;
      setSize(clamp(newSize));
    },
    [isDragging, side, direction, clamp]
  );

  const handleMouseUp = useCallback(() => {
    if (!isDragging) return;
    setIsDragging(false);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }, [isDragging]);

  useEffect(() => {
    if (!isDragging) return;
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging, handleMouseMove, handleMouseUp]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 50 : 10;
    let next: number | undefined;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = size + step;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = size - step;
    // For a right-anchored horizontal panel, grow/shrink is mirrored.
    if (next !== undefined) {
      e.preventDefault();
      setSize(clamp(side === 'right' && direction === 'horizontal' ? size - (next - size) : next));
    }
  };

  const isHorizontal = direction === 'horizontal';

  return (
    <div
      className={twMerge(
        'flex overflow-hidden',
        isHorizontal ? 'h-full' : 'w-full flex-col',
        className
      )}
      style={
        isHorizontal
          ? { width: size, minWidth: minSize, maxWidth: maxSize, flexShrink: 0 }
          : { height: size, minHeight: minSize, maxHeight: maxSize, flexShrink: 0 }
      }
      role="region"
      aria-label={title}
    >
      {side === 'right' && isHorizontal && (
        <ResizeHandle
          isHorizontal={isHorizontal}
          isDragging={isDragging}
          onMouseDown={handleMouseDown}
          onKeyDown={handleKeyDown}
          title={title}
          size={size}
          minSize={minSize}
          maxSize={maxSize}
        />
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">{children}</div>
      {!(side === 'right' && isHorizontal) && (
        <ResizeHandle
          isHorizontal={isHorizontal}
          isDragging={isDragging}
          onMouseDown={handleMouseDown}
          onKeyDown={handleKeyDown}
          title={title}
          size={size}
          minSize={minSize}
          maxSize={maxSize}
        />
      )}
    </div>
  );
}

function ResizeHandle({
  isHorizontal,
  isDragging,
  onMouseDown,
  onKeyDown,
  title,
  size,
  minSize,
  maxSize,
}: {
  isHorizontal: boolean;
  isDragging: boolean;
  onMouseDown: (e: React.MouseEvent) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
  title?: string;
  size: number;
  minSize: number;
  maxSize: number;
}) {
  return (
    <div
      className={twMerge(
        'flex shrink-0 items-center justify-center transition-colors select-none',
        isHorizontal ? 'h-full w-2 cursor-col-resize' : 'h-2 w-full cursor-row-resize',
        isDragging ? 'bg-primary/30' : 'hover:bg-muted'
      )}
      onMouseDown={onMouseDown}
      role="separator"
      aria-orientation={isHorizontal ? 'vertical' : 'horizontal'}
      aria-valuemin={minSize}
      aria-valuemax={maxSize}
      aria-valuenow={size}
      aria-label={title ? `Resize ${title} panel` : 'Resize panel'}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      {isHorizontal ? (
        <GripVertical className="h-4 w-4 text-muted-foreground/50" />
      ) : (
        <GripHorizontal className="h-4 w-4 text-muted-foreground/50" />
      )}
    </div>
  );
}

interface ResizableSidebarButtonProps {
  onClick: () => void;
  label: string;
  children: ReactNode;
}

/** Floating affordance used by callers that want a collapse toggle. */
export function ResizableToggleButton({ onClick, label, children }: ResizableSidebarButtonProps) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="fixed left-4 top-20 z-50 h-10 w-10 rounded-r-lg border-r-0 shadow-lg"
      onClick={onClick}
      aria-label={label}
    >
      {children}
    </Button>
  );
}
