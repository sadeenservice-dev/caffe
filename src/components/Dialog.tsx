import React, { useEffect } from 'react';
import { Button } from './Button';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  onConfirm: () => void;
  confirmDisabled?: boolean;
  children?: React.ReactNode;
  isPortfolioOverlay?: boolean;
}

/**
 * Warm Hospitality Dialog primitive (`28px` radius raised panel with e3 shadow).
 */
export const Dialog: React.FC<DialogProps> = ({
  open,
  onClose,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'primary',
  onConfirm,
  confirmDisabled = false,
  children,
  isPortfolioOverlay = false,
}) => {
  useEffect(() => {
    if (!open) return;
    if (!isPortfolioOverlay && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('alba:product-overlay-open'));
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, isPortfolioOverlay]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[rgba(23,20,17,0.42)]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-product-overlay={isPortfolioOverlay ? undefined : 'true'}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-[28px] bg-[var(--raised)] text-[var(--ink)] alba-e3 p-6 sm:p-7 space-y-5"
      >
        <div className="space-y-1.5">
          <h2 className="font-display font-semibold text-[22px] text-[var(--ink)] leading-snug">
            {title}
          </h2>
          {description && (
            <p className="text-[15px] text-[var(--ink-2)] leading-relaxed">
              {description}
            </p>
          )}
        </div>

        {children && <div className="pt-1">{children}</div>}

        <div className="flex items-center justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose}>
            {cancelLabel}
          </Button>
          <Button
            variant={variant === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};
