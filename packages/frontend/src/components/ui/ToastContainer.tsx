import { X } from 'lucide-react';
import type { ToastType } from '../../stores/toastStore';
import { useToastStore } from '../../stores/toastStore';

const typeStyles: Record<ToastType, string> = {
  info: 'border-blue-500/40 dark:border-blue-400/50 bg-blue-500/10 dark:bg-blue-500/25 text-blue-800 dark:text-blue-200',
  success:
    'border-emerald-500/40 dark:border-emerald-400/50 bg-emerald-500/10 dark:bg-emerald-500/25 text-emerald-800 dark:text-emerald-200',
  warning:
    'border-amber-500/40 dark:border-amber-400/50 bg-amber-500/10 dark:bg-amber-500/25 text-amber-800 dark:text-amber-200',
  error:
    'border-red-500/40 dark:border-red-400/50 bg-red-500/10 dark:bg-red-500/25 text-red-800 dark:text-red-200',
};

export function ToastContainer() {
  const toasts = useToastStore(state => state.toasts);
  const removeToast = useToastStore(state => state.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-96 flex-col gap-2"
      role="status"
      aria-live="polite"
    >
      {toasts.map(toast => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex flex-col gap-2 rounded-md border px-3 py-2 text-sm shadow-lg backdrop-blur ${typeStyles[toast.type]}`}
        >
          {(toast.title || toast.description) && (
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                {toast.title && (
                  <p className="font-medium">{toast.title}</p>
                )}
                {toast.description && (
                  <p className="text-sm opacity-90">{toast.description}</p>
                )}
                {toast.message && (
                  <p className="whitespace-pre-wrap break-words">{toast.message}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                className="mt-0.5 shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {toast.action && (
            <div className="flex items-center justify-end gap-2 pt-1">
              {toast.action}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}