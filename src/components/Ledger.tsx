import React from 'react';

export interface LedgerColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
}

export interface LedgerProps<T> {
  columns: LedgerColumn<T>[];
  rows: T[];
  getRowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  selectedRowKey?: string | null;
  compact?: boolean;
  renderMobileCard?: (row: T) => React.ReactNode;
  emptySlot?: React.ReactNode;
  caption?: string;
}

/**
 * Warm Hospitality Ledger primitive:
 * - Single raised 28px panel per list (`rounded-[28px] bg-[var(--raised)] alba-e1`)
 * - Rows 60px high (`h-[60px]`) with generous padding (`px-5`), or `h-[46px]` in optional compact mode
 * - Dividers at 7% ink opacity (`border-[var(--line)]`)
 * - Hover row tint (`hover:bg-[var(--surface)]`) and selected row with `--brand-soft`
 * - Column headers in muted 13px sentence case, sticky within the panel
 */
export function Ledger<T>({
  columns,
  rows,
  getRowKey,
  onRowClick,
  selectedRowKey,
  compact = false,
  renderMobileCard,
  emptySlot,
  caption,
}: LedgerProps<T>) {
  if (rows.length === 0 && emptySlot) {
    return <>{emptySlot}</>;
  }

  const rowPadClass = compact ? 'py-3 px-4 min-h-[56px]' : 'py-3.5 px-5 min-h-[60px]';

  return (
    <div className="w-full rounded-[28px] bg-[var(--raised)] alba-e1 overflow-hidden">
      {/* Desktop / Tablet Soft Raised Panel Table */}
      <div className="hidden md:block w-full overflow-x-auto">
        <table className="w-full border-collapse text-left text-[15px]">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead className="sticky top-0 z-10 bg-[var(--raised)]">
            <tr className="border-b border-[var(--line)] text-[13px] font-medium text-[var(--muted)]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={`py-3.5 px-5 font-medium whitespace-nowrap ${
                    col.align === 'right' ? 'text-right' : 'text-left'
                  }`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {rows.map((row) => {
              const key = getRowKey(row);
              const isSelected = selectedRowKey === key;
              return (
                <tr
                  key={key}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`transition-colors ${
                    isSelected
                      ? 'bg-[var(--brand-soft)]'
                      : onRowClick
                      ? 'cursor-pointer hover:bg-[var(--surface)]'
                      : 'hover:bg-[var(--surface)]'
                  }`}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`${rowPadClass} align-middle ${
                        col.align === 'right'
                          ? 'text-right tabular-nums'
                          : 'text-left'
                      }`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Stacked Soft Rows on Small Viewports (< 768px) */}
      <div className="md:hidden divide-y divide-[var(--line)]">
        {rows.map((row) => {
          const key = getRowKey(row);
          const isSelected = selectedRowKey === key;
          if (renderMobileCard) {
            return (
              <div
                key={key}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`p-4 ${
                  isSelected
                    ? 'bg-[var(--brand-soft)]'
                    : onRowClick
                    ? 'cursor-pointer active:bg-[var(--surface)]'
                    : ''
                }`}
              >
                {renderMobileCard(row)}
              </div>
            );
          }

          return (
            <div
              key={key}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={`p-4 flex flex-col gap-2 ${
                isSelected
                  ? 'bg-[var(--brand-soft)]'
                  : onRowClick
                  ? 'cursor-pointer active:bg-[var(--surface)]'
                  : ''
              }`}
            >
              {columns.map((col) => (
                <div
                  key={col.key}
                  className="flex items-baseline justify-between gap-3 text-[15px]"
                >
                  <span className="text-[13px] text-[var(--muted)] shrink-0">
                    {col.header}
                  </span>
                  <div className="text-right tabular-nums">{col.render(row)}</div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
