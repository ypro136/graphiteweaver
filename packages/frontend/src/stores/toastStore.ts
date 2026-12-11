import { create } from 'zustand';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

export interface Toast {
  id: string;
  message: string;
  type: ToastType;
  title?: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  customData?: Record<string, unknown>;
}

interface ToastState {
  toasts: Toast[];
  // Support both legacy (message, type) and new (object) signatures
  addToast: (toastOrMessage: string | Omit<Toast, 'id'>, type?: ToastType) => string;
  removeToast: (id: string) => void;
}

function normalizeToast(toastOrMessage: string | Omit<Toast, 'id'>, type?: ToastType): Omit<Toast, 'id'> {
  if (typeof toastOrMessage === 'string') {
    return { message: toastOrMessage, type: type || 'info' };
  }
  return toastOrMessage;
}

export const useToastStore = create<ToastState>(set => ({
  toasts: [],
  addToast: (toastOrMessage: string | Omit<Toast, 'id'>, type?: ToastType) => {
    const toast = typeof toastOrMessage === 'string' 
      ? { message: toastOrMessage, type: type || 'info' }
      : toastOrMessage;
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    set(state => ({ toasts: [...state.toasts, { ...toast, id }] }));
    if (toast.type !== 'warning') { // Warnings don't auto-dismiss by default
      const durationMs = 6000;
      setTimeout(() => {
        set(state => ({ toasts: state.toasts.filter(t => t.id !== id) }));
      }, durationMs);
    }
    return id;
  },
  removeToast: id => {
    set(state => ({ toasts: state.toasts.filter(toast => toast.id !== id) }));
  },
}));

export function useToast() {
  return useToastStore(state => ({
    toasts: state.toasts,
    addToast: state.addToast,
    removeToast: state.removeToast,
  }));
}