import React from 'react';

export interface QRCodeProps {
  value: string;
  size?: number;
  className?: string;
}

/**
 * Deterministic inline SVG QR code matrix generator with rounded modules.
 */
export const QRCode: React.FC<QRCodeProps> = ({
  value,
  size = 112,
  className = '',
}) => {
  const grid = 21;

  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const isFinderModule = (r: number, c: number): boolean | null => {
    const checkCorner = (r0: number, c0: number): boolean | null => {
      const dr = r - r0;
      const dc = c - c0;
      if (dr >= -1 && dr <= 7 && dc >= -1 && dc <= 7) {
        if (dr === -1 || dr === 7 || dc === -1 || dc === 7) return false;
        if (dr === 0 || dr === 6 || dc === 0 || dc === 6) return true;
        if (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) return true;
        return false;
      }
      return null;
    };

    const topL = checkCorner(0, 0);
    if (topL !== null) return topL;
    const topR = checkCorner(0, grid - 7);
    if (topR !== null) return topR;
    const botL = checkCorner(grid - 7, 0);
    if (botL !== null) return botL;
    return null;
  };

  const cells: { r: number; c: number }[] = [];
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const finder = isFinderModule(r, c);
      if (finder !== null) {
        if (finder) cells.push({ r, c });
        continue;
      }
      if (r === 6) {
        if (c % 2 === 0) cells.push({ r, c });
        continue;
      }
      if (c === 6) {
        if (r % 2 === 0) cells.push({ r, c });
        continue;
      }
      const bitSeed = Math.imul(hash ^ (r * 31 + c * 17), 0x45d9f3b);
      if ((bitSeed & 3) === 0 || (bitSeed & 5) === 1) {
        cells.push({ r, c });
      }
    }
  }

  return (
    <svg
      viewBox={`0 0 ${grid + 2} ${grid + 2}`}
      width={size}
      height={size}
      className={`rounded-[16px] bg-[var(--raised)] p-1.5 alba-e1 ${className}`}
      role="img"
      aria-label={`QR code for ${value}`}
    >
      <rect width={grid + 2} height={grid + 2} rx="2" fill="var(--raised)" />
      <g fill="var(--ink)" transform="translate(1, 1)">
        {cells.map((cell) => (
          <rect
            key={`${cell.r}-${cell.c}`}
            x={cell.c}
            y={cell.r}
            width="0.92"
            height="0.92"
            rx="0.22"
          />
        ))}
      </g>
    </svg>
  );
};
