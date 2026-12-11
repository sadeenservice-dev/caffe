import React, { useId } from 'react';

export interface TracePoint {
  label: string;
  value: number;
  secondaryValue?: number;
}

export interface TraceProps {
  points: TracePoint[];
  height?: number;
  formatValue?: (v: number) => string;
  accent?: 'brand' | 'caramel';
  className?: string;
}

/**
 * Warm Hospitality Trace chart primitive:
 * - Soft rounded area and curve with `--brand` or `--caramel` at gentle opacities
 * - 6% ink guide lines (`var(--line)`), no hard gridlines
 * - Labeled directly with an accessible text summary
 */
export const Trace: React.FC<TraceProps> = ({
  points,
  height = 152,
  formatValue = (v) => v.toString(),
  accent = 'brand',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  if (points.length === 0) return null;

  const width = 560;
  const padX = 24;
  const padY = 24;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const maxVal = Math.max(1, ...points.map((p) => p.value));
  const minVal = 0;

  const strokeColor =
    accent === 'caramel' ? 'var(--caramel)' : 'var(--brand)';

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? padX + plotW / 2
        : padX + (idx / (points.length - 1)) * plotW;
    const ratio = (p.value - minVal) / (maxVal - minVal || 1);
    const y = padY + plotH - ratio * plotH;
    return { x, y, ...p };
  });

  // Smooth Catmull-Rom / cubic curve approximation
  const buildSmoothPath = (pts: typeof coords) => {
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const midX = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  };

  const smoothLinePath = buildSmoothPath(coords);
  const smoothAreaPath = `${smoothLinePath} L ${coords[
    coords.length - 1
  ].x.toFixed(1)} ${padY + plotH} L ${coords[0].x.toFixed(1)} ${
    padY + plotH
  } Z`;

  return (
    <div className={`w-full ${className}`}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label={`Order pace across ${points.length} intervals, peaking at ${formatValue(maxVal)}`}
      >
        <defs>
          <linearGradient id={`area-${uid}`} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Quiet 6-7% ink guide lines */}
        <line
          x1={padX}
          y1={padY}
          x2={width - padX}
          y2={padY}
          stroke="var(--line)"
          strokeWidth="1"
        />
        <line
          x1={padX}
          y1={padY + plotH / 2}
          x2={width - padX}
          y2={padY + plotH / 2}
          stroke="var(--line)"
          strokeWidth="1"
        />
        <line
          x1={padX}
          y1={padY + plotH}
          x2={width - padX}
          y2={padY + plotH}
          stroke="var(--line)"
          strokeWidth="1"
        />

        {/* Soft rounded area fill */}
        <path d={smoothAreaPath} fill={`url(#area-${uid})`} />

        {/* Smooth curve stroke */}
        <path
          d={smoothLinePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Data nodes & direct labels */}
        {coords.map((c, idx) => (
          <g key={idx}>
            <circle
              cx={c.x}
              cy={c.y}
              r="3.5"
              fill="var(--raised)"
              stroke={strokeColor}
              strokeWidth="2"
            >
              <title>{`${c.label}: ${formatValue(c.value)}`}</title>
            </circle>
            {(idx === 0 ||
              idx === coords.length - 1 ||
              idx === Math.floor(coords.length / 2)) && (
              <text
                x={c.x}
                y={height - 4}
                textAnchor={
                  idx === 0
                    ? 'start'
                    : idx === coords.length - 1
                    ? 'end'
                    : 'middle'
                }
                fill="var(--muted)"
                fontSize="11"
                fontFamily="var(--font-sans)"
              >
                {c.label}
              </text>
            )}
          </g>
        ))}
      </svg>
      <span className="sr-only">
        {points.map((p) => `${p.label}: ${formatValue(p.value)}`).join(', ')}
      </span>
    </div>
  );
};
