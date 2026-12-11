import React from 'react';

export interface TimerProps {
  startedAtMs: number;
  nowMs: number;
  warnAfterSeconds?: number;
  dangerAfterSeconds?: number;
  className?: string;
}

/**
 * Warm Hospitality Timer primitive:
 * Uses Geist Mono (`font-mono tabular-nums`), escalates through soft states
 * (thin ring -> thicker ring -> soft tinted pill with the word "Late"), never harsh flashing.
 */
export const Timer: React.FC<TimerProps> = ({
  startedAtMs,
  nowMs,
  warnAfterSeconds = 180,
  dangerAfterSeconds = 360,
  className = '',
}) => {
  const elapsedSeconds = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const mins = Math.floor(elapsedSeconds / 60);
  const secs = elapsedSeconds % 60;
  const formatted = `${mins.toString().padStart(2, '0')}:${secs
    .toString()
    .padStart(2, '0')}`;

  const state: 'ok' | 'warn' | 'danger' =
    elapsedSeconds >= dangerAfterSeconds
      ? 'danger'
      : elapsedSeconds >= warnAfterSeconds
      ? 'warn'
      : 'ok';

  if (state === 'danger') {
    return (
      <span
        className={`inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[var(--surface-2)] text-[var(--danger)] shadow-[inset_0_0_0_2px_var(--danger)] font-mono tabular-nums whitespace-nowrap shrink-0 ${className}`}
        title={`Elapsed: ${formatted} (Late)`}
      >
        <svg viewBox="0 0 12 12" className="w-3 h-3 shrink-0" aria-hidden="true">
          <polygon points="6,1.2 11,10.4 1,10.4" fill="currentColor" />
        </svg>
        <span className="font-sans text-[13px] font-semibold">Late</span>
        <span className="font-semibold">{formatted}</span>
      </span>
    );
  }

  if (state === 'warn') {
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--surface-2)] text-[var(--warn)] shadow-[inset_0_0_0_2px_var(--warn)] font-mono tabular-nums whitespace-nowrap shrink-0 ${className}`}
        title={`Elapsed: ${formatted}`}
      >
        <svg viewBox="0 0 12 12" className="w-2.5 h-2.5 shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="8" height="8" rx="1.5" fill="currentColor" />
        </svg>
        <span className="font-medium">{formatted}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--surface-2)] text-[var(--ink-2)] shadow-[inset_0_0_0_1px_var(--line)] font-mono tabular-nums whitespace-nowrap shrink-0 ${className}`}
      title={`Elapsed: ${formatted}`}
    >
      <svg viewBox="0 0 12 12" className="w-2.5 h-2.5 shrink-0 text-[var(--ok)]" aria-hidden="true">
        <circle cx="6" cy="6" r="4.5" fill="currentColor" />
      </svg>
      <span>{formatted}</span>
    </span>
  );
};
