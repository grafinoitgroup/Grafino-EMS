import React, { createContext, useContext, useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { ToastMessage } from '../types';

interface ToastActionsContextType {
  showToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

interface ToastContextType extends ToastActionsContextType {
  toasts: ToastMessage[];
}

const ToastStateContext = createContext<ToastMessage[] | undefined>(undefined);
const ToastActionsContext = createContext<ToastActionsContextType | undefined>(undefined);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const activeTimers = timersRef.current;
    return () => {
      activeTimers.forEach(handle => clearTimeout(handle));
      activeTimers.clear();
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    const existing = timersRef.current.get(id);
    if (existing !== undefined) {
      clearTimeout(existing);
      timersRef.current.delete(id);
    }
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  const showToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts(prev => [...prev, { ...toast, id }]);
    const duration = toast.duration ?? (toast.undoAction ? 6000 : 3500);
    const handle = setTimeout(() => {
      timersRef.current.delete(id);
      setToasts(prev => prev.filter(t => t.id !== id));
    }, duration);
    timersRef.current.set(id, handle);
  }, []);

  const actions = useMemo<ToastActionsContextType>(
    () => ({ showToast, dismissToast }),
    [showToast, dismissToast]
  );

  return (
    <ToastActionsContext.Provider value={actions}>
      <ToastStateContext.Provider value={toasts}>{children}</ToastStateContext.Provider>
    </ToastActionsContext.Provider>
  );
};

export function useToastActions(): ToastActionsContextType {
  const ctx = useContext(ToastActionsContext);
  if (!ctx) {
    throw new Error('useToastActions must be used within a ToastProvider');
  }
  return ctx;
}

export function useToast(): ToastContextType {
  const toasts = useContext(ToastStateContext);
  const actions = useContext(ToastActionsContext);
  if (toasts === undefined || !actions) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return useMemo(() => ({ toasts, ...actions }), [toasts, actions]);
}
