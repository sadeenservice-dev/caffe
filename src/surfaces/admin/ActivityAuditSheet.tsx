import React, { useMemo, useState } from 'react';
import { Button } from '../../components/Button';
import { Marker } from '../../components/Marker';
import { Sheet } from '../../components/Sheet';
import { selectors, useAlbaState } from '../../data/api';
import { AuditActionType } from '../../domain/types';

export interface ActivityAuditSheetProps {
  open: boolean;
  onClose: () => void;
}

const ACTION_FILTERS: Array<{ label: string; value: 'ALL' | AuditActionType }> =
  [
    { label: 'All actions', value: 'ALL' },
    { label: 'Menu', value: 'MENU' },
    { label: 'Recipes', value: 'RECIPE' },
    { label: 'Inventory', value: 'INVENTORY' },
    { label: 'Refunds', value: 'REFUND' },
    { label: 'Staff & roster', value: 'STAFF' },
    { label: 'Tables & QR', value: 'TABLE' },
    { label: 'Settings', value: 'SETTINGS' },
    { label: 'Rush pause', value: 'PAUSE' },
  ];

export const ActivityAuditSheet: React.FC<ActivityAuditSheetProps> = ({
  open,
  onClose,
}) => {
  const state = useAlbaState();
  const [actionType, setActionType] = useState<'ALL' | AuditActionType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const entries = useMemo(
    () =>
      selectors.selectAuditLog(state, {
        actionType,
        searchQuery,
      }),
    [state, actionType, searchQuery]
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Manager activity log"
      subtitle="Record of menu, recipe, stock, refund, staff, table, and setting changes in this session."
      width="lg"
      footer={
        <div className="flex items-center justify-between w-full">
          <span className="text-[13px] text-[var(--muted)]">
            Showing {entries.length} of {state.auditLog.length} recorded changes
          </span>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-4" data-explain="audit-log">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by staff name, item, or summary..."
            className="flex-1 min-w-[200px] min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]"
          />

          <select
            aria-label="Filter activity by category"
            value={actionType}
            onChange={(e) =>
              setActionType(e.target.value as 'ALL' | AuditActionType)
            }
            className="min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
          >
            {ACTION_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>
        </div>

        {entries.length === 0 ? (
          <div className="p-6 text-center text-[14px] text-[var(--muted)] rounded-[20px] bg-[var(--surface)]">
            No activity matches this filter.
          </div>
        ) : (
          <div className="divide-y divide-[var(--line)] border-t border-b border-[var(--line)]">
            {entries.map((entry) => {
              const d = new Date(entry.timestamp);
              const timeStr = `${String(d.getUTCHours()).padStart(
                2,
                '0'
              )}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(
                d.getUTCSeconds()
              ).padStart(2, '0')}`;
              return (
                <div
                  key={entry.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 text-[14px]"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[13px] text-[var(--muted)]">
                        {timeStr}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface-2)] text-[13px] font-medium text-[var(--ink)]">
                        {entry.actionType}
                      </span>
                      <span className="font-display font-semibold text-[var(--ink)]">
                        {entry.targetLabel}
                      </span>
                    </div>
                    <p className="text-[var(--ink-2)]">{entry.summary}</p>
                    {(entry.beforeSummary || entry.afterSummary) && (
                      <div className="text-[13px] text-[var(--muted)]">
                        {entry.beforeSummary ? `${entry.beforeSummary} → ` : ''}
                        <strong className="text-[var(--ink)]">
                          {entry.afterSummary}
                        </strong>
                      </div>
                    )}
                  </div>
                  <div className="shrink-0 text-right">
                    <Marker
                      kind="done"
                      label={`${entry.actorName} (${entry.actorRole})`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Sheet>
  );
};
