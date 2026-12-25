import React, { useEffect, useState } from 'react';
import { Bell, CheckCircle2, AlertTriangle, X } from 'lucide-react';
import { registerToastListener, type InAppToast } from '../lib/notifications';

export const ToastHub: React.FC = () => {
  const [toasts, setToasts] = useState<InAppToast[]>([]);

  useEffect(() => {
    return registerToastListener((toast) => {
      setToasts((prev) => [...prev.slice(-3), toast]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== toast.id));
      }, 5500);
    });
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 shadow-xl"
        >
          <div className="mt-0.5 shrink-0">
            {t.kind === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            ) : t.kind === 'warning' ? (
              <AlertTriangle className="h-4 w-4 text-amber-400" />
            ) : (
              <Bell className="h-4 w-4 text-indigo-400" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-[var(--text-primary)]">{t.title}</div>
            {t.body && <div className="mt-0.5 text-xs text-[var(--text-secondary)]">{t.body}</div>}
            {t.actionLabel && t.onAction && (
              <button
                type="button"
                onClick={t.onAction}
                className="mt-2 text-xs font-semibold text-[var(--accent)] hover:underline cursor-pointer"
              >
                {t.actionLabel}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
            className="rounded-md p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
