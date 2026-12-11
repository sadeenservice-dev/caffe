import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Marker } from '../../components/Marker';
import { Numeral } from '../../components/Numeral';
import { QRCode } from '../../components/QRCode';
import { Sheet } from '../../components/Sheet';
import { TableQrGrid } from '../../components/TableQrSheet';
import { api, selectors, useAlbaState } from '../../data/api';
import { Order, Table } from '../../domain/types';
import { formatCents } from '../../logic/pricing';

export interface AdminTablesSectionProps {
  onSelectOrder?: (order: Order) => void;
}

export const AdminTablesSection: React.FC<AdminTablesSectionProps> = ({
  onSelectOrder,
}) => {
  const state = useAlbaState();
  const navigate = useNavigate();

  const tableBoard = useMemo(
    () => selectors.selectAdminTableBoard(state),
    [state]
  );

  const [selectedZone, setSelectedZone] = useState<string>('ALL');
  const [showPrintableSheet, setShowPrintableSheet] = useState(false);

  // Table editor state
  const [editingTable, setEditingTable] = useState<Table | null>(null);
  const [isCreatingTable, setIsCreatingTable] = useState(false);
  const [tableLabel, setTableLabel] = useState('');
  const [tableZone, setTableZone] = useState('Main Room');
  const [tableCapacityStr, setTableCapacityStr] = useState('2');
  const [tableIsActive, setTableIsActive] = useState(true);
  const [tableError, setTableError] = useState<string | null>(null);

  // QR preview modal state + Advanced rotate confirmation
  const [qrInspectTable, setQrInspectTable] = useState<Table | null>(null);
  const [showQrAdvanced, setShowQrAdvanced] = useState(false);
  const [confirmRotateTable, setConfirmRotateTable] = useState<Table | null>(
    null
  );

  // Zone editor state
  const [newZoneName, setNewZoneName] = useState('');
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const filteredBoard = useMemo(
    () =>
      selectedZone === 'ALL'
        ? tableBoard.allTables
        : tableBoard.allTables.filter((r) => r.table.zone === selectedZone),
    [tableBoard, selectedZone]
  );

  const occupiedCount = tableBoard.allTables.filter(
    (r) => r.statusLabel !== 'Free'
  ).length;
  const unpaidQrCount = tableBoard.allTables.filter(
    (r) => r.statusLabel === 'Has unpaid QR order'
  ).length;

  const openCreateTable = () => {
    setEditingTable(null);
    setIsCreatingTable(true);
    setTableLabel(`Table ${state.tables.length + 1}`);
    setTableZone(state.zones[0]?.name || 'Main Room');
    setTableCapacityStr('4');
    setTableIsActive(true);
    setTableError(null);
  };

  const openEditTable = (t: Table) => {
    setEditingTable(t);
    setIsCreatingTable(false);
    setTableLabel(t.label);
    setTableZone(t.zone);
    setTableCapacityStr(String(t.seats));
    setTableIsActive(t.isActive !== false);
    setTableError(null);
  };

  const handleSaveTable = async () => {
    setTableError(null);
    setFeedbackMsg(null);
    const res = await api.upsertTable({
      id: editingTable?.id,
      label: tableLabel,
      zone: tableZone,
      seats: Math.max(1, Math.round(Number(tableCapacityStr) || 2)),
      isActive: tableIsActive,
    });
    if (!res.ok) {
      setTableError(res.error || 'Could not save table.');
      return;
    }
    setFeedbackMsg(
      editingTable
        ? `Updated ${res.data?.label}.`
        : `Created ${res.data?.label} with QR code ${res.data?.qrToken}.`
    );
    setEditingTable(null);
    setIsCreatingTable(false);
  };

  const handleRotateToken = async (t: Table) => {
    const res = await api.rotateTableToken(t.id);
    if (res.ok && res.data?.newToken) {
      const nextToken = res.data.newToken;
      setFeedbackMsg(
        `Updated QR code for ${t.label} → ${nextToken}. Old printed table stickers will ask guests to confirm their table.`
      );
      const updated = state.tables.find((tb) => tb.id === t.id);
      if (updated) {
        setQrInspectTable({ ...updated, qrToken: nextToken });
      }
    }
    setConfirmRotateTable(null);
  };

  const handleAddZone = async () => {
    if (!newZoneName.trim()) return;
    const res = await api.upsertZone({ name: newZoneName.trim() });
    if (res.ok) {
      setFeedbackMsg(`Added dining area "${res.data?.name}".`);
      setNewZoneName('');
    }
  };

  const handleMoveZone = (index: number, direction: -1 | 1) => {
    const sorted = [...state.zones].sort((a, b) => a.sortOrder - b.sortOrder);
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sorted.length) return;
    const temp = sorted[index];
    sorted[index] = sorted[targetIdx];
    sorted[targetIdx] = temp;
    api.reorderZones(sorted.map((z) => z.id));
  };

  return (
    <div className="space-y-6">
      {feedbackMsg && (
        <div className="p-4 rounded-[18px] bg-[var(--brand-soft)] text-[14px] text-[var(--brand)] font-medium">
          {feedbackMsg}
        </div>
      )}

      {/* Hero Numeral Row */}
      <div className="rounded-[28px] bg-[var(--raised)] p-6 alba-e1 flex flex-wrap items-end justify-between gap-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Active tables
            </span>
            <Numeral
              value={state.tables.filter((t) => t.isActive).length}
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Currently occupied
            </span>
            <Numeral
              value={occupiedCount}
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Pay at counter checks
            </span>
            <Numeral
              value={unpaidQrCount}
              className={`font-display font-semibold text-3xl mt-1 block ${
                unpaidQrCount > 0 ? 'text-[var(--warn)]' : 'text-[var(--ink)]'
              }`}
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Dining areas
            </span>
            <Numeral
              value={state.zones.length}
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowPrintableSheet((v) => !v)}
          >
            {showPrintableSheet
              ? 'Hide printable QR cards'
              : 'Print table QR cards'}
          </Button>
          <Button variant="primary" size="md" onClick={openCreateTable}>
            + Add table
          </Button>
        </div>
      </div>

      {/* Zone Filter & Zone Manager */}
      <div className="p-5 rounded-[28px] bg-[var(--raised)] alba-e1 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedZone('ALL')}
              className={`min-h-[40px] px-4 py-2 rounded-full text-[13px] font-medium cursor-pointer transition-colors ${
                selectedZone === 'ALL'
                  ? 'bg-[var(--brand)] text-[var(--brand-ink)] alba-e1'
                  : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              All areas ({state.tables.length})
            </button>
            {[...state.zones]
              .sort((a, b) => a.sortOrder - b.sortOrder)
              .map((z, idx, arr) => {
                const count = state.tables.filter(
                  (t) => t.zone === z.name
                ).length;
                return (
                  <div
                    key={z.id}
                    className="inline-flex items-center rounded-full bg-[var(--surface-2)] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedZone(z.name)}
                      className={`min-h-[40px] px-3.5 py-2 text-[13px] font-medium cursor-pointer transition-colors ${
                        selectedZone === z.name
                          ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                          : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {z.name} ({count})
                    </button>
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => handleMoveZone(idx, -1)}
                        className="px-2 py-2 text-[13px] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer border-l border-[var(--line)]"
                        aria-label={`Move ${z.name} left`}
                      >
                        ←
                      </button>
                    )}
                    {idx < arr.length - 1 && (
                      <button
                        type="button"
                        onClick={() => handleMoveZone(idx, 1)}
                        className="px-2 py-2 text-[13px] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer border-l border-[var(--line)]"
                        aria-label={`Move ${z.name} right`}
                      >
                        →
                      </button>
                    )}
                  </div>
                );
              })}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newZoneName}
              onChange={(e) => setNewZoneName(e.target.value)}
              placeholder="New area name..."
              className="min-h-[40px] px-3.5 py-1.5 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
            />
            <Button variant="secondary" size="sm" onClick={handleAddZone}>
              + Add area
            </Button>
          </div>
        </div>
      </div>

      {/* Printable All-Tables QR Card Grid */}
      {showPrintableSheet && (
        <div className="p-6 rounded-[28px] bg-[var(--raised)] alba-e1">
          <TableQrGrid />
        </div>
      )}

      {/* Table Occupancy & QR Board */}
      <section aria-label="Tables directory" className="space-y-3">
        <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
          Tables ({filteredBoard.length})
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredBoard.map((row) => {
          const { table, openCheck, statusLabel, elapsedMinutes } = row;
          const openOrder = openCheck?.openOrders[0] || null;
          const openTotals = openOrder
            ? selectors.selectOrderTotals(state, openOrder.id)
            : null;
          return (
            <div
              key={table.id}
              className={`p-5 rounded-[28px] bg-[var(--raised)] space-y-4 flex flex-col justify-between transition-all ${
                statusLabel === 'Has unpaid QR order'
                  ? 'ring-2 ring-[var(--warn)] alba-e2'
                  : statusLabel === 'Occupied'
                  ? 'ring-1.5 ring-[var(--brand)] alba-e2'
                  : 'alba-e1'
              } ${table.isActive === false ? 'opacity-60' : ''}`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display font-semibold text-lg text-[var(--ink)]">
                      {table.label}
                    </h3>
                    <span className="text-[13px] text-[var(--muted)]">
                      {table.zone} · {table.seats} seats
                    </span>
                  </div>
                  {table.isActive === false ? (
                    <Marker kind="unavailable" label="Inactive" />
                  ) : statusLabel === 'Has unpaid QR order' ? (
                    <Marker kind="in-progress" label="Pay at counter" />
                  ) : statusLabel === 'Occupied' ? (
                    <Marker kind="available" label="Occupied" />
                  ) : (
                    <Marker kind="new" label="Free" />
                  )}
                </div>

                {openOrder && openTotals ? (
                  <div className="p-4 rounded-[20px] bg-[var(--surface)] text-[13px] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[var(--ink)]">
                        Open order{' '}
                        <span className="font-mono">
                          #{openOrder.orderNumber}
                        </span>
                      </span>
                      <span className="font-mono text-[var(--muted)]">
                        {elapsedMinutes}m ago
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[var(--ink-2)]">
                      <span>
                        {
                          openOrder.lines.filter((l) => l.status !== 'REMOVED')
                            .length
                        }{' '}
                        item(s) · {openOrder.status}
                      </span>
                      <span className="font-display font-semibold text-[var(--ink)]">
                        {formatCents(openTotals.totalCents)}
                        {openTotals.remainingDueCents > 0
                          ? ` (${formatCents(
                              openTotals.remainingDueCents
                            )} due)`
                          : ' (Paid)'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-[20px] bg-[var(--surface)] text-[13px] text-[var(--muted)]">
                    No active order on this table.
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setShowQrAdvanced(false);
                      setQrInspectTable(table);
                    }}
                  >
                    QR code
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openEditTable(table)}
                  >
                    Edit
                  </Button>
                </div>
                <div className="flex items-center gap-1.5">
                  {openOrder && onSelectOrder && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => onSelectOrder(openOrder)}
                    >
                      Inspect
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => navigate(`/t/${table.id}`)}
                  >
                    Guest menu →
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
        </div>
      </section>

      {/* Add / Edit Table Sheet */}
      <Sheet
        open={isCreatingTable || Boolean(editingTable)}
        onClose={() => {
          setIsCreatingTable(false);
          setEditingTable(null);
        }}
        title={
          editingTable ? `Edit ${editingTable.label}` : 'Add new café table'
        }
        subtitle="Configure table name, area, and seating capacity."
        width="md"
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setIsCreatingTable(false);
                setEditingTable(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveTable}>
              Save table
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          {tableError && (
            <div className="p-3.5 rounded-[14px] bg-[var(--danger)]/15 text-[14px] text-[var(--danger)] font-medium">
              {tableError}
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Table name
            </span>
            <input
              type="text"
              value={tableLabel}
              onChange={(e) => setTableLabel(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Dining area
            </span>
            <select
              value={tableZone}
              onChange={(e) => setTableZone(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-[14px] bg-[var(--surface)] border border-[var(--line)] rounded-[14px] text-[var(--ink)]"
            >
              {state.zones.map((z) => (
                <option key={z.id} value={z.name}>
                  {z.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Seats
            </span>
            <input
              type="number"
              min={1}
              max={20}
              value={tableCapacityStr}
              onChange={(e) => setTableCapacityStr(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
            />
          </label>

          <label className="flex items-center gap-2.5 text-[14px] text-[var(--ink)] cursor-pointer pt-2">
            <input
              type="checkbox"
              checked={tableIsActive}
              onChange={(e) => setTableIsActive(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            Active for counter & guest ordering
          </label>
        </div>
      </Sheet>

      {/* QR Code Preview & Advanced Rotation Sheet */}
      <Sheet
        open={Boolean(qrInspectTable)}
        onClose={() => setQrInspectTable(null)}
        title={
          qrInspectTable
            ? `Table QR card · ${qrInspectTable.label}`
            : 'Table QR card'
        }
        subtitle="Preview the printable QR code for guests at this table."
        width="md"
        footer={
          qrInspectTable ? (
            <div className="flex items-center justify-end gap-2 w-full">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setQrInspectTable(null)}
              >
                Close
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  const id = qrInspectTable.id;
                  setQrInspectTable(null);
                  navigate(`/t/${id}`);
                }}
              >
                Open guest menu
              </Button>
            </div>
          ) : undefined
        }
      >
        {qrInspectTable && (
          <div className="space-y-4">
            <div className="p-6 rounded-[24px] bg-[var(--surface)] flex flex-col items-center space-y-3 text-center">
              <div className="font-display font-semibold text-lg text-[var(--ink)]">
                {state.config.brandName} · {qrInspectTable.label}
              </div>
              <QRCode
                value={`https://alba.coffee/#/t/${qrInspectTable.id}?token=${qrInspectTable.qrToken}`}
                size={168}
              />
              <div className="text-[13px] text-[var(--muted)]">
                Link:{' '}
                <strong className="text-[var(--ink)]">
                  #/t/{qrInspectTable.id}
                </strong>{' '}
                · Code:{' '}
                <strong className="text-[var(--ink)]">
                  {qrInspectTable.qrToken}
                </strong>
              </div>
            </div>

            <div className="pt-2 border-t border-[var(--line)] space-y-3">
              <button
                type="button"
                aria-expanded={showQrAdvanced}
                onClick={() => setShowQrAdvanced((v) => !v)}
                className="text-[14px] font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                {showQrAdvanced ? 'Hide advanced ▴' : 'Advanced ▾'}
              </button>

              {showQrAdvanced && (
                <div className="p-4 rounded-[18px] bg-[var(--surface)] space-y-3">
                  <p className="text-[13px] text-[var(--ink-2)]">
                    Replacing this QR code stops older printed table stickers
                    from selecting {qrInspectTable.label} automatically—guests
                    scanning an old sticker will be asked to choose their table.
                  </p>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setConfirmRotateTable(qrInspectTable)}
                  >
                    Replace QR code
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </Sheet>

      {/* Replace QR Code Confirmation Dialog */}
      <Dialog
        open={Boolean(confirmRotateTable)}
        onClose={() => setConfirmRotateTable(null)}
        title={
          confirmRotateTable
            ? `Replace QR code for ${confirmRotateTable.label}?`
            : 'Replace QR code?'
        }
        description="Old printed QR stickers for this table will stop working automatically and will ask guests to select their table instead."
        confirmLabel="Replace QR code"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={() => {
          if (confirmRotateTable) {
            handleRotateToken(confirmRotateTable);
          }
        }}
      />
    </div>
  );
};
