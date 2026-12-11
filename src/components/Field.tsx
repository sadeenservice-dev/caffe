import React, { useId } from 'react';

export interface FieldProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
  hideLabel?: boolean;
  rightSlot?: React.ReactNode;
}

/**
 * Warm Hospitality Field primitive:
 * - Raised 14px radius (`rounded-[14px]`) on `--raised` with a soft inner shadow
 * - Label above in muted 13px sentence case
 * - Visible focus ring (`2px --brand` with 3px offset)
 */
export const Field = React.forwardRef<HTMLInputElement, FieldProps>(
  (
    {
      label,
      error,
      hint,
      hideLabel = false,
      rightSlot,
      className = '',
      id,
      ...rest
    },
    ref
  ) => {
    const autoId = useId();
    const inputId = id || `field-${autoId}`;
    const errorId = `${inputId}-error`;
    const hintId = `${inputId}-hint`;

    return (
      <div className="flex flex-col gap-1.5 w-full">
        <label
          htmlFor={inputId}
          className={
            hideLabel
              ? 'sr-only'
              : 'text-[13px] font-medium text-[var(--muted)] select-none'
          }
        >
          {label}
        </label>
        <div className="relative flex items-center">
          <input
            ref={ref}
            id={inputId}
            aria-invalid={Boolean(error)}
            aria-describedby={
              error ? errorId : hint ? hintId : undefined
            }
            style={{ boxShadow: 'var(--shadow-field-inner)' }}
            className={`w-full min-h-[46px] px-4 py-2.5 rounded-[14px] bg-[var(--raised)] text-[var(--ink)] placeholder:text-[var(--muted)] border ${
              error
                ? 'border-[var(--danger)]'
                : 'border-[var(--line)] focus:border-[var(--brand)]'
            } text-[15px] transition-colors ${rightSlot ? 'pr-11' : ''} ${className}`}
            {...rest}
          />
          {rightSlot && (
            <div className="absolute right-3 flex items-center">
              {rightSlot}
            </div>
          )}
        </div>
        {error && (
          <p
            id={errorId}
            role="alert"
            className="text-[13px] font-medium text-[var(--danger)]"
          >
            {error}
          </p>
        )}
        {!error && hint && (
          <p id={hintId} className="text-[13px] text-[var(--muted)]">
            {hint}
          </p>
        )}
      </div>
    );
  }
);
Field.displayName = 'Field';
