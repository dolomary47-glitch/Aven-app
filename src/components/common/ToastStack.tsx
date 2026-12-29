import { CheckCircle2, AlertTriangle, Info, XCircle, X } from 'lucide-react';
import { ToastItem } from '../../types/aven';

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.tone === 'success'
            ? CheckCircle2
            : toast.tone === 'warning'
              ? AlertTriangle
              : toast.tone === 'error'
                ? XCircle
                : Info;

        const iconColor =
          toast.tone === 'success'
            ? 'text-emerald-500'
            : toast.tone === 'warning'
              ? 'text-amber-500'
              : toast.tone === 'error'
                ? 'text-red-500'
                : 'text-[var(--accent)]';

        return (
          <div
            key={toast.id}
            className="aven-overlay pointer-events-auto flex items-start gap-3 rounded-2xl px-4 py-3 animate-modal-in"
          >
            <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${iconColor}`} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-[var(--text-primary)]">{toast.title}</p>
              {toast.description && (
                <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-secondary)] truncate">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="aven-press rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
