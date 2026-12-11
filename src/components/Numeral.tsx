import React, { useEffect, useRef, useState } from 'react';
import { formatCents } from '../logic/pricing';

export interface NumeralProps {
  value: number;
  isCents?: boolean;
  suffix?: string;
  className?: string;
}

/**
 * Warm Hospitality Numeral primitive:
 * 400ms soft crossfade of digits on change (`alba-numeral-fade`), no mechanical rolling.
 */
export const Numeral: React.FC<NumeralProps> = ({
  value,
  isCents = false,
  suffix = '',
  className = '',
}) => {
  const prevValue = useRef(value);
  const [fadeKey, setFadeKey] = useState(0);

  useEffect(() => {
    if (prevValue.current !== value) {
      prevValue.current = value;
      setFadeKey((k) => k + 1);
    }
  }, [value]);

  const formatted = isCents ? formatCents(value) : value.toLocaleString();

  return (
    <span
      key={fadeKey}
      className={`inline-block tabular-nums ${
        fadeKey > 0 ? 'alba-numeral-fade' : ''
      } ${className}`}
    >
      {formatted}
      {suffix}
    </span>
  );
};
