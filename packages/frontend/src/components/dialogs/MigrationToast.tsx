import { useState, useEffect, useCallback } from 'react';
import { X, RotateCcw } from 'lucide-react';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useToastStore } from '../../stores/toastStore';

interface MigrationToastProps {
  /** Migration details to display. */
  migration?: {
    fromVersion: string;
    toVersion: string;
    changes: string[];
  };
  /** Callback when user dismisses the toast. */
  onDismiss?: () => void;
  /** Callback when user triggers re-migration. */
  onRemigrate?: () => void;
  /** Show re-migrate button (default: false). */
  showRemigrate?: boolean;
}

export function MigrationToast({
  migration,
  onDismiss,
  onRemigrate,
  showRemigrate = false,
}: MigrationToastProps) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    if (migration) {
      setIsVisible(true);
    } else {
      setIsVisible(false);
    }
  }, [migration]);

  const handleDismiss = useCallback(() => {
    setIsVisible(false);
    if (onDismiss) onDismiss();
  }, [onDismiss]);

  const handleRemigrate = useCallback(() => {
    setIsVisible(false);
    if (onRemigrate) onRemigrate();
  }, [onRemigrate]);

  if (!isVisible || !migration) return null;

  return (
    <Modal
      isOpen={isVisible}
      onClose={handleDismiss}
      size="lg"
      title="Graph Migrated"
    >
      <div className="space-y-2">
        <p className="text-sm">
          The graph has been automatically migrated from <code className="font-mono">{migration.fromVersion}</code> to <code className="font-mono">{migration.toVersion}</code>.
        </p>
        {migration.changes.length > 0 && (
          <div className="space-y-1 text-xs text-muted-foreground">
            <p className="font-medium">Changes applied:</p>
            <ul className="list-disc list-inside space-y-0.5">
              {migration.changes.map((change, index) => (
                <li key={index}>{change}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex items-center justify-end gap-2 pt-4 border-t">
          {showRemigrate && onRemigrate && (
            <Button
              variant="secondary"
              size="sm"
              onClick={handleRemigrate}
              className="flex items-center gap-1"
            >
              <RotateCcw className="h-3 w-3" />
              Re-migrate
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={handleDismiss}>
            <X className="h-3 w-3" />
            Dismiss
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** Toast container for migration notifications. */
export function MigrationToastContainer() {
  const { toasts, removeToast } = useToastStore();

  // Filter for migration toasts
  const migrationToasts = toasts.filter(t => t.type === 'warning' && t.title === 'Graph Migrated');

  if (migrationToasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 space-y-2 pointer-events-none">
      {migrationToasts.map(toast => (
        <MigrationToast
          key={toast.id}
          migration={toast.customData?.migration as MigrationToastProps['migration']}
          onDismiss={() => removeToast(toast.id)}
          onRemigrate={toast.customData?.onRemigrate as () => void}
          showRemigrate={toast.customData?.showRemigrate as boolean}
        />
      ))}
    </div>
  );
}