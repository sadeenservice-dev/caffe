import React from 'react';

export interface TabOption<K extends string = string> {
  id: K;
  label: string;
  count?: number;
}

export interface TabsProps<K extends string = string> {
  options: TabOption<K>[];
  activeId: K;
  onChange: (id: K) => void;
  ariaLabel?: string;
  size?: 'touch' | 'md';
  className?: string;
}

/**
 * Warm Hospitality Tabs primitive:
 * Soft pills (`rounded-full`); the selected tab is filled with `--brand-soft` and `--brand` text.
 */
export function Tabs<K extends string = string>({
  options,
  activeId,
  onChange,
  ariaLabel = 'Filter options',
  size = 'md',
  className = '',
}: TabsProps<K>) {
  const heightClass = size === 'touch' ? 'min-h-[48px]' : 'min-h-[42px]';

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center gap-1.5 p-1.5 rounded-full bg-[var(--surface-2)] overflow-x-auto max-w-full ${className}`}
    >
      {options.map((opt) => {
        const isActive = opt.id === activeId;
        return (
          <button
            key={opt.id}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => onChange(opt.id)}
            style={{
              transitionDuration: 'var(--dur-hover)',
              transitionTimingFunction: 'var(--ease-alba)',
            }}
            className={`${heightClass} px-4 py-1.5 rounded-full text-[14px] sm:text-[15px] whitespace-nowrap shrink-0 transition-all cursor-pointer inline-flex items-center gap-1.5 ${
              isActive
                ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold shadow-[inset_0_0_0_1.5px_var(--brand)]'
                : 'text-[var(--ink-2)] font-medium hover:text-[var(--ink)] hover:bg-[var(--surface)]'
            }`}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span
                className={`text-[13px] tabular-nums ${
                  isActive ? 'text-[var(--brand)]' : 'text-[var(--muted)]'
                }`}
              >
                ({opt.count})
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
