import React from 'react';

export interface PanelProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: 'raised' | 'surface' | 'soft';
  radius?: 'panel' | 'card';
  padding?: 'none' | 'md' | 'lg';
}

/**
 * Shared Warm Hospitality Panel primitive (`28px` for large panels, `20px` for cards).
 */
export const Panel: React.FC<PanelProps> = ({
  tone = 'raised',
  radius = 'panel',
  padding = 'md',
  className = '',
  children,
  ...rest
}) => {
  const toneClass =
    tone === 'raised'
      ? 'bg-[var(--raised)] alba-e1'
      : tone === 'soft'
      ? 'bg-[var(--surface-2)]'
      : 'bg-[var(--surface)] alba-e1';

  const radiusClass =
    radius === 'panel' ? 'rounded-[28px]' : 'rounded-[20px]';

  const padClass =
    padding === 'none'
      ? ''
      : padding === 'lg'
      ? 'p-6 sm:p-7'
      : 'p-5 sm:p-6';

  return (
    <div
      className={`${toneClass} ${radiusClass} ${padClass} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
};

export interface ChipProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  accent?: 'brand' | 'caramel';
}

/**
 * Interactive Filter / Option Chip primitive (`14px` radius or `999px` pill).
 */
export const Chip: React.FC<ChipProps> = ({
  selected = false,
  accent = 'brand',
  className = '',
  children,
  ...rest
}) => {
  const selectedClass =
    accent === 'caramel'
      ? 'bg-[var(--surface-2)] text-[var(--ink)] shadow-[inset_0_0_0_2px_var(--caramel)] font-medium'
      : 'bg-[var(--brand-soft)] text-[var(--brand)] shadow-[inset_0_0_0_2px_var(--brand)] font-medium';

  return (
    <button
      type="button"
      aria-pressed={selected}
      className={`min-h-[40px] px-4 py-2 rounded-[14px] text-[14px] whitespace-nowrap shrink-0 transition-all cursor-pointer ${
        selected
          ? selectedClass
          : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--raised)]'
      } ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};
