import React from 'react';

export type MarkerKind =
  | 'available'
  | 'low'
  | 'paused'
  | 'unavailable'
  | 'new'
  | 'in-progress'
  | 'ready'
  | 'done'
  | 'modified'
  | 'allergy'
  | 'neutral';

export interface MarkerProps {
  kind: MarkerKind;
  label: string;
  className?: string;
}

/**
 * Warm Hospitality Status Marker:
 * Communicates state with a soft geometric shape marker and a sentence-case text label first,
 * color second (WCAG 2.2 AA). Minimum 13px size.
 */
export const Marker: React.FC<MarkerProps> = ({
  kind,
  label,
  className = '',
}) => {
  let colorClass = 'text-[var(--ink-2)]';
  let shapeSvg: React.ReactNode;

  switch (kind) {
    case 'available':
    case 'ready':
    case 'done':
      colorClass = 'text-[var(--ok)]';
      shapeSvg = (
        <svg viewBox="0 0 12 12" className="w-2.5 h-2.5 shrink-0" aria-hidden="true">
          <circle cx="6" cy="6" r="4.5" fill="currentColor" />
        </svg>
      );
      break;

    case 'low':
    case 'in-progress':
      colorClass = 'text-[var(--warn)]';
      shapeSvg = (
        <svg viewBox="0 0 12 12" className="w-3 h-3 shrink-0" aria-hidden="true">
          <path
            d="M6 1.5 L10.8 10.2 L1.2 10.2 Z"
            fill="currentColor"
            strokeLinejoin="round"
          />
        </svg>
      );
      break;

    case 'paused':
      colorClass = 'text-[var(--warn)] font-medium';
      shapeSvg = (
        <svg viewBox="0 0 12 12" className="w-3 h-3 shrink-0" aria-hidden="true">
          <rect x="2.2" y="2" width="2.6" height="8" rx="1" fill="currentColor" />
          <rect x="7.2" y="2" width="2.6" height="8" rx="1" fill="currentColor" />
        </svg>
      );
      break;

    case 'unavailable':
      colorClass = 'text-[var(--danger)]';
      shapeSvg = (
        <svg viewBox="0 0 12 12" className="w-3 h-3 shrink-0" aria-hidden="true">
          <circle
            cx="6"
            cy="6"
            r="4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <line
            x1="2.8"
            y1="9.2"
            x2="9.2"
            y2="2.8"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
      break;

    case 'modified':
    case 'allergy':
      colorClass = 'text-[var(--danger)] font-medium';
      shapeSvg = (
        <svg viewBox="0 0 12 12" className="w-3 h-3 shrink-0" aria-hidden="true">
          <polygon points="6,1 11,6 6,11 1,6" fill="currentColor" />
        </svg>
      );
      break;

    case 'new':
    default:
      colorClass = 'text-[var(--ink-2)]';
      shapeSvg = (
        <svg viewBox="0 0 12 12" className="w-2.5 h-2.5 shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="8" height="8" rx="2" fill="currentColor" />
        </svg>
      );
      break;
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[13px] leading-snug whitespace-nowrap shrink-0 ${colorClass} ${className}`}
    >
      {shapeSvg}
      <span>{label}</span>
    </span>
  );
};
