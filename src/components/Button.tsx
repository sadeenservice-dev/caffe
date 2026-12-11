import React from 'react';

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'tonal' | 'tertiary' | 'danger' | 'ghost';
  size?: 'touch' | 'md' | 'sm';
  disabledReason?: string;
}

/**
 * Warm Hospitality Button primitive.
 * - Radii: 999px pill (`rounded-full`) for all buttons and toggles.
 * - Primary: `--brand` fill with `--brand-ink` text and `--brand-hover` on hover.
 * - Secondary / tonal: `--surface-2` fill with `--ink` text.
 * - Tertiary / ghost: quiet text button with soft `--surface-2` hover.
 */
export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  disabledReason,
  className = '',
  children,
  disabled,
  title,
  ...rest
}) => {
  const sizeClass =
    size === 'touch'
      ? 'min-h-[56px] px-6 py-3 text-[16px]'
      : size === 'sm'
      ? 'min-h-[38px] px-4 py-1.5 text-[13px]'
      : 'min-h-[44px] px-5 py-2.5 text-[15px]';

  let variantClass = '';
  switch (variant) {
    case 'primary':
      variantClass =
        'bg-[var(--brand)] text-[var(--brand-ink)] font-medium hover:bg-[var(--brand-hover)] active:scale-[0.99] alba-e1';
      break;
    case 'secondary':
    case 'tonal':
      variantClass =
        'bg-[var(--surface-2)] text-[var(--ink)] font-medium hover:bg-[var(--raised)] active:scale-[0.99]';
      break;
    case 'danger':
      variantClass =
        'bg-[var(--danger)] text-[var(--danger-ink)] font-semibold hover:opacity-92 active:scale-[0.99]';
      break;
    case 'tertiary':
    case 'ghost':
      variantClass =
        'bg-transparent text-[var(--ink-2)] font-medium hover:bg-[var(--surface-2)] hover:text-[var(--ink)]';
      break;
  }

  return (
    <button
      type="button"
      disabled={disabled}
      title={disabled && disabledReason ? disabledReason : title}
      aria-label={rest['aria-label']}
      style={{
        transitionDuration: 'var(--dur-hover)',
        transitionTimingFunction: 'var(--ease-alba)',
      }}
      className={`inline-flex items-center justify-center gap-2 rounded-full whitespace-nowrap shrink-0 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${sizeClass} ${variantClass} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};
