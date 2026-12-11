import React from 'react';
import { DrinkArtKey } from '../domain/types';
import { Button } from './Button';
import { DrinkArt } from './DrinkArt';

export interface EmptyStateProps {
  title: string;
  description?: string;
  artKey?: DrinkArtKey;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

/**
 * Warm Hospitality EmptyState primitive:
 * One friendly sentence, optional studio DrinkArt, and one calm action inside a 28px soft panel.
 */
export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  artKey = 'latte',
  actionLabel,
  onAction,
  className = '',
}) => {
  return (
    <div
      className={`rounded-[28px] bg-[var(--surface)] alba-e1 p-7 sm:p-8 text-center flex flex-col items-center justify-center gap-3 ${className}`}
    >
      <DrinkArt artKey={artKey} className="w-20 h-20" />
      <p className="font-display font-semibold text-[18px] text-[var(--ink)]">
        {title}
      </p>
      {description && (
        <p className="text-[15px] text-[var(--muted)] max-w-md leading-relaxed">
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <div className="pt-2">
          <Button variant="secondary" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
};
