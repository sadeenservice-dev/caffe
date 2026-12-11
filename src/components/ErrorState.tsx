import React from 'react';
import { Button } from './Button';
import { Marker } from './Marker';

export interface ErrorStateProps {
  title: string;
  message: string;
  retryLabel?: string;
  onRetry?: () => void;
  className?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title,
  message,
  retryLabel = 'Try again',
  onRetry,
  className = '',
}) => {
  return (
    <div
      role="alert"
      className={`rounded-[24px] bg-[var(--raised)] alba-e1 p-6 space-y-3 border border-[var(--danger)] ${className}`}
    >
      <div className="flex items-center gap-2.5">
        <Marker kind="unavailable" label="Needs attention" />
        <h3 className="font-display font-semibold text-[18px] text-[var(--ink)]">
          {title}
        </h3>
      </div>
      <p className="text-[15px] text-[var(--ink-2)]">{message}</p>
      {onRetry && (
        <div className="pt-1">
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {retryLabel}
          </Button>
        </div>
      )}
    </div>
  );
};
