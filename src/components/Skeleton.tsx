import React from 'react';

export interface SkeletonProps {
  rows?: number;
  heightClass?: string;
  className?: string;
}

/**
 * Warm Hospitality Skeleton primitive:
 * Slow shimmer at 3% contrast (`alba-skeleton`) with 20px rounded corners.
 */
export const Skeleton: React.FC<SkeletonProps> = ({
  rows = 3,
  heightClass = 'h-14',
  className = '',
}) => {
  return (
    <div
      className={`w-full space-y-3 ${className}`}
      role="status"
      aria-label="Loading content"
    >
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className={`w-full ${heightClass} rounded-[20px] bg-[var(--surface-2)] alba-skeleton`}
        />
      ))}
    </div>
  );
};
