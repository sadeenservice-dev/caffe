import React, { useEffect, useRef } from 'react';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  width?: 'sm' | 'md' | 'lg' | 'xl';
  fullHeightOnMobile?: boolean;
  footer?: React.ReactNode;
  children: React.ReactNode;
  dataExplain?: string;
  isPortfolioOverlay?: boolean;
}

/**
 * Warm Hospitality Sheet primitive:
 * - Right-side 28px-radius panel (`lg:rounded-l-[28px]`) on large screens (lg+)
 * - 28px-top-radius bottom sheet (`rounded-t-[28px]`) with a drag handle below lg
 * - Elevated with warm e3 shadow (`alba-e3`), 280ms transition, closes on Escape.
 */
export const Sheet: React.FC<SheetProps> = ({
  open,
  onClose,
  title,
  subtitle,
  fullHeightOnMobile = false,
  footer,
  children,
  dataExplain,
  isPortfolioOverlay = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    if (!isPortfolioOverlay && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('alba:product-overlay-open'));
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, isPortfolioOverlay]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end bg-[rgba(23,20,17,0.38)] transition-opacity"
      style={{
        transitionDuration: 'var(--dur-sheet)',
        transitionTimingFunction: 'var(--ease-alba)',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-explain={dataExplain}
      data-product-overlay={isPortfolioOverlay ? undefined : 'true'}
      onClick={onClose}
    >
      <div
        ref={containerRef}
        onClick={(e) => e.stopPropagation()}
        style={{
          transitionDuration: 'var(--dur-sheet)',
          transitionTimingFunction: 'var(--ease-alba)',
        }}
        className={`w-full lg:w-[520px] xl:w-[560px] bg-[var(--surface)] text-[var(--ink)] flex flex-col rounded-t-[28px] lg:rounded-t-none lg:rounded-l-[28px] alba-e3 overflow-hidden transition-transform ${
          fullHeightOnMobile
            ? 'h-[94dvh] lg:h-[100dvh]'
            : 'max-h-[90dvh] lg:max-h-[100dvh] lg:h-[100dvh]'
        }`}
      >
        {/* Drag handle on mobile/portrait tablet */}
        <div className="lg:hidden pt-3 pb-1 flex justify-center shrink-0">
          <div className="w-11 h-1.5 rounded-full bg-[var(--muted)] opacity-35" />
        </div>

        {/* Sheet Header */}
        <div className="px-6 py-5 border-b border-[var(--line)] flex items-center justify-between gap-4 shrink-0 bg-[var(--raised)]">
          <div>
            <h2 className="font-display font-semibold text-[20px] text-[var(--ink)] leading-snug">
              {title}
            </h2>
            {subtitle && (
              <p className="text-[13px] text-[var(--muted)] mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="min-w-[44px] min-h-[44px] px-4 rounded-full text-[13px] font-medium text-[var(--ink-2)] bg-[var(--surface-2)] hover:bg-[var(--surface)] hover:text-[var(--ink)] cursor-pointer transition-colors"
          >
            Close
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {children}
        </div>

        {/* Sticky Footer */}
        {footer && (
          <div className="px-6 py-4 border-t border-[var(--line)] bg-[var(--raised)] shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
