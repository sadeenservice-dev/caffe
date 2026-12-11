import React, { useEffect } from 'react';

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'info' | 'warn' | 'danger' | 'ok';
  undoLabel?: string;
  onUndo?: () => void;
}

export interface ToastProps {
  toast: ToastItem | null;
  onDismiss: () => void;
}

/**
 * Warm Hospitality Toast primitive:
 * Raised pill at the bottom (`rounded-full bg-[var(--raised)] alba-e3`) with undo as a text button.
 */
export const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  useEffect(() => {
    if (!toast) return;
    const timeoutMs = toast.onUndo ? 4500 : 2800;
    const timer = setTimeout(() => {
      onDismiss();
    }, timeoutMs);
    return () => clearTimeout(timer);
  }, [toast?.id, onDismiss]);

  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-40 max-w-md w-[calc(100%-2rem)] rounded-full bg-[var(--raised)] text-[var(--ink)] alba-e3 px-5 py-3 flex items-center justify-between gap-4 border border-[var(--line)]"
    >
      <span className="text-[15px] font-medium text-[var(--ink)] truncate">
        {toast.message}
      </span>
      <div className="flex items-center gap-3 shrink-0">
        {toast.onUndo && (
          <button
            type="button"
            onClick={() => {
              toast.onUndo?.();
              onDismiss();
            }}
            className="text-[14px] font-semibold text-[var(--brand)] hover:underline underline-offset-4 cursor-pointer"
          >
            {toast.undoLabel || 'Undo'}
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="text-[13px] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
};
