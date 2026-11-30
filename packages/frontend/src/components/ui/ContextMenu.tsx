import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface MenuItem {
  id: string;
  label: string;
  disabled?: boolean;
  reason?: string;
  shortcut?: string;
  onActivate: () => void;
}

export interface ContextMenuProps {
  isOpen: boolean;
  items: MenuItem[];
  position: { x: number; y: number };
  onClose: () => void;
  returnFocusTo: HTMLElement | null;
}

/**
 * Generic, keyboard-accessible context menu rendered in a portal.
 *
 * - `role="menu"` / `role="menuitem"` with roving focus
 * - Arrow / Home / End navigation, Enter / Space activation
 * - Escape and outside-pointer dismissal
 * - Viewport-edge clamping so the menu never renders off-screen
 * - Focus return to the invoking element on close
 * - Disabled items stay focusable and expose a reason via `aria-label`
 */
export function ContextMenu({ isOpen, items, position, onClose, returnFocusTo }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<React.CSSProperties>({ left: 0, top: 0 });

  const menuItems = useCallback(() => {
    const menu = menuRef.current;
    if (!menu) return [];
    return Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
  }, []);

  // Clamp the menu to the viewport once it has been measured.
  useEffect(() => {
    if (!isOpen || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(position.x, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(position.y, window.innerHeight - rect.height - 8));
    setStyle({ left, top });
  }, [isOpen, position]);

  // Focus the first menu item when the menu opens.
  useEffect(() => {
    if (!isOpen) return;
    const items = menuItems();
    const first = items.find(el => el.getAttribute('aria-disabled') !== 'true') ?? items[0];
    if (first) first.focus();
  }, [isOpen, menuItems]);

  // Return focus to the invoking element when the menu closes.
  useEffect(() => {
    if (isOpen || !returnFocusTo) return;
    returnFocusTo.focus();
  }, [isOpen, returnFocusTo]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (!isOpen) return;
      const all = menuItems();
      const current = all.indexOf(document.activeElement as HTMLElement);
      if (current < 0) return;

      let next = current;
      switch (event.key) {
        case 'ArrowDown':
          event.preventDefault();
          next = (current + 1) % all.length;
          break;
        case 'ArrowUp':
          event.preventDefault();
          next = (current - 1 + all.length) % all.length;
          break;
        case 'Home':
          event.preventDefault();
          next = 0;
          break;
        case 'End':
          event.preventDefault();
          next = all.length - 1;
          break;
        case 'Enter':
        case ' ':
          event.preventDefault();
          (document.activeElement as HTMLElement)?.click();
          return;
        case 'Escape':
          event.preventDefault();
          onClose();
          return;
        default:
          return;
      }
      all[next]?.focus();
    },
    [isOpen, menuItems, onClose]
  );

  useEffect(() => {
    if (!isOpen) return;
    document.addEventListener('keydown', handleKeyDown);
    // Clicking outside the menu closes it.
    const handleMouseDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [isOpen, handleKeyDown, onClose]);

  if (!isOpen) return null;

  const menuContent = (
    <div
      ref={menuRef}
      role="menu"
      style={style}
      className="fixed z-[60] rounded-lg border border-border bg-card shadow-lg p-1 min-w-[160px] outline-none"
    >
      {items.map(item => (
        <div
          key={item.id}
          role="menuitem"
          aria-disabled={item.disabled || undefined}
          aria-label={item.reason ? `${item.label} — ${item.reason}` : item.label}
          tabIndex={-1}
          onClick={() => {
            if (!item.disabled) item.onActivate();
          }}
          className={`relative flex w-full items-center gap-2 px-3 py-2 text-sm transition-colors ${
            item.disabled
              ? 'text-muted-foreground opacity-60'
              : 'text-foreground hover:bg-accent hover:text-accent-foreground'
          }`}
        >
          <span className="flex-1">{item.label}</span>
          {item.shortcut && <span className="text-xs text-muted-foreground">{item.shortcut}</span>}
        </div>
      ))}
    </div>
  );

  // In a node/SSR environment there is no `document.body`, so render the menu
  // inline instead of portaling.
  if (typeof document === 'undefined') return menuContent;
  return createPortal(menuContent, document.body);
}
