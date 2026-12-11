import React from 'react';
import { useNavigate } from 'react-router-dom';
import { api, selectors, useAlbaState } from '../data/api';
import { Button } from './Button';
import { Marker } from './Marker';
import { QRCode } from './QRCode';
import { Sheet } from './Sheet';

export interface TableQrSheetProps {
  open: boolean;
  onClose: () => void;
}

export const TableQrGrid: React.FC<{ onSimulateScan?: () => void }> = ({
  onSimulateScan,
}) => {
  const state = useAlbaState();
  const navigate = useNavigate();
  const tableStatuses = selectors.selectTableStatuses(state);

  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
      data-explain="table-qr-token-resolution"
    >
      {tableStatuses.map(({ table, openOrders }) => {
        const isActive = table.isActive !== false;
        const qrPath = `/t/${table.qrToken}`;
        const qrHashHref = `#${qrPath}`;

        return (
          <div
            key={table.id}
            className={`p-5 rounded-[20px] bg-[var(--raised)] alba-e1 flex flex-col justify-between gap-4 ${
              !isActive
                ? 'opacity-60'
                : openOrders.length > 0
                ? 'shadow-[inset_0_0_0_2px_var(--brand)]'
                : ''
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-display font-semibold text-[18px] text-[var(--ink)]">
                    {table.label}
                  </span>
                  <Marker
                    kind={
                      !isActive
                        ? 'unavailable'
                        : openOrders.length > 0
                        ? 'in-progress'
                        : 'available'
                    }
                    label={
                      !isActive
                        ? 'Closed'
                        : openOrders.length > 0
                        ? `${openOrders.length} active check`
                        : 'Free'
                    }
                  />
                </div>
                <div className="text-[14px] text-[var(--ink-2)]">
                  {table.zone} · {table.seats} seats
                </div>
                <div className="text-[13px] text-[var(--muted)] truncate">
                  {qrHashHref}
                </div>
              </div>

              <div className="shrink-0">
                <QRCode
                  value={`https://alba.coffee/${qrHashHref}`}
                  size={74}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--line)]">
              <button
                type="button"
                onClick={() => api.setTableActive(table.id, !isActive)}
                className="text-[13px] text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
              >
                {isActive ? 'Pause table' : 'Open table'}
              </button>

              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  api.setSession('GUEST');
                  onSimulateScan?.();
                  navigate(qrPath);
                }}
              >
                Open guest menu
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export const TableQrSheet: React.FC<TableQrSheetProps> = ({
  open,
  onClose,
}) => {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Table QR cards"
      subtitle="Twelve table tokens connected to the live café menu. Tap Open guest menu to preview the phone experience."
    >
      <TableQrGrid onSimulateScan={onClose} />
    </Sheet>
  );
};
