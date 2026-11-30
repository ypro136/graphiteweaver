import { useEffect, useRef } from 'react';

interface LoopOfferDialogProps {
  isOpen: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * FR-083/T162/T191: explicit offer when a connection would close a forward
 * cycle. Focus moves into the dialog, Tab is trapped, Escape cancels, and focus
 * returns to the previously focused element on close.
 */
export function LoopOfferDialog({ isOpen, onConfirm, onCancel }: LoopOfferDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const dialog = dialogRef.current;
    const focusables = () =>
      Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        ) ?? []
      ).filter(element => !element.hasAttribute('disabled'));

    (dialog?.querySelector<HTMLElement>('[data-autofocus]') ?? focusables()[0])?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!dialogRef.current) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
        return;
      }
      if (event.key === 'Tab') {
        const items = focusables();
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      previouslyFocused?.focus?.();
    };
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="loop-offer-title"
      aria-describedby="loop-offer-description"
      className="absolute inset-0 z-50 flex items-center justify-center bg-background/70"
    >
      <div className="w-[26rem] rounded-lg border border-border bg-card p-4 shadow-lg">
        <h3 id="loop-offer-title" className="text-sm font-semibold text-foreground">
          This connection would create a cycle
        </h3>
        <p id="loop-offer-description" className="mt-2 text-xs text-muted-foreground">
          Forward edges may not close a success/always cycle. Add it as a loop edge instead? Loop
          edges stay routable at run time but are excluded from scheduling and cycle checks, and are
          bounded by the loop breaker.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="rounded border border-border px-3 py-1 text-sm text-foreground hover:bg-accent"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            data-autofocus
            className="rounded bg-primary px-3 py-1 text-sm text-primary-foreground hover:bg-primary/90"
            onClick={onConfirm}
          >
            Make loop edge
          </button>
        </div>
      </div>
    </div>
  );
}
