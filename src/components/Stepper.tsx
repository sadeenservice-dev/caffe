import React from 'react';

export interface StepperProps {
  value: number;
  min?: number;
  max?: number;
  onChange: (nextValue: number) => void;
  label?: string;
  size?: 'touch' | 'sm';
  className?: string;
}

/**
 * Warm Hospitality Stepper primitive:
 * Soft pill (`rounded-full`) with large circular taps and tabular count.
 */
export const Stepper: React.FC<StepperProps> = ({
  value,
  min = 0,
  max = 99,
  onChange,
  label = 'Quantity',
  size = 'touch',
  className = '',
}) => {
  const btnSize =
    size === 'touch'
      ? 'w-11 h-11 min-w-[44px] min-h-[44px] text-lg'
      : 'w-9 h-9 min-w-[36px] min-h-[36px] text-sm';

  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-2)] p-1 ${className}`}
      role="group"
      aria-label={label}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (value > min) onChange(value - 1);
        }}
        disabled={value <= min}
        aria-label={`Decrease ${label}`}
        className={`${btnSize} rounded-full flex items-center justify-center font-display font-semibold text-[var(--ink)] bg-[var(--raised)] alba-e1 hover:bg-[var(--surface)] active:scale-95 disabled:opacity-35 cursor-pointer transition-transform`}
      >
        −
      </button>
      <span
        className="min-w-[32px] px-2 text-center font-display font-semibold text-[15px] tabular-nums text-[var(--ink)]"
        aria-live="polite"
      >
        {value}
      </span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (value < max) onChange(value + 1);
        }}
        disabled={value >= max}
        aria-label={`Increase ${label}`}
        className={`${btnSize} rounded-full flex items-center justify-center font-display font-semibold text-[var(--ink)] bg-[var(--raised)] alba-e1 hover:bg-[var(--surface)] active:scale-95 disabled:opacity-35 cursor-pointer transition-transform`}
      >
        +
      </button>
    </div>
  );
};
