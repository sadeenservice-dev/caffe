import React from 'react';
import { SurfaceKey, useSurfaceHint } from '../utils/preferences';

export interface SurfaceHintProps {
  surface: SurfaceKey;
  message: string;
}

/**
 * Calm, one-time dismissible first-use tip banner per surface.
 * Re-openable anytime from the Workspace & Comfort sheet ("Show page tip").
 */
export const SurfaceHint: React.FC<SurfaceHintProps> = ({
  surface,
  message,
}) => {
  const { visible, dismiss } = useSurfaceHint(surface);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-[20px] bg-[var(--brand-soft)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-[14px] text-[var(--ink)]"
    >
      <p className="leading-snug max-w-[68ch]">{message}</p>
      <button
        type="button"
        onClick={dismiss}
        className="min-h-[38px] px-4 py-1.5 rounded-full bg-[var(--raised)] text-[var(--ink)] text-[13px] font-semibold hover:bg-[var(--surface)] transition-colors cursor-pointer shrink-0"
      >
        Got it
      </button>
    </div>
  );
};
