import { create } from 'zustand';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

export interface Toast {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastState {
  toasts: Toast[];
  addToast: (message: string, type?: ToastType, durationMs?: number) => string;
  removeToast: (id: string) => void;
}

export const useToastStore = create<ToastState>(set => ({
  toasts: [],
  addToast: (message, type = 'info', durationMs = 6000) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    set(state => ({ toasts: [...state.toasts, { id, message, type }] }));
    if (durationMs > 0) {
      setTimeout(() => {
        set(state => ({ toasts: state.toasts.filter(toast => toast.id !== id) }));
      }, durationMs);
    }
    return id;
  },
  removeToast: id => {
    set(state => ({ toasts: state.toasts.filter(toast => toast.id !== id) }));
  },
}));
