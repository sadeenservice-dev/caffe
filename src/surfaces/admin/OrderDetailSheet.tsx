import React, { useState } from 'react';
import { Button } from '../../components/Button';
import { Marker } from '../../components/Marker';
import { Sheet } from '../../components/Sheet';
import { api, selectors, useAlbaState } from '../../data/api';
import { Order, OrderId, Payment, Refund, Ticket } from '../../domain/types';
import { formatCents } from '../../logic/pricing';

export interface OrderDetailSheetProps {
  order: Order | null;
  onClose: () => void;
}

function formatTimeHm(ms?: number): string {
  if (!ms) return '—';
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export const OrderDetailSheet: React.FC<OrderDetailSheetProps> = ({
  order,
  onClose,
}) => {
  const state = useAlbaState();
  const [rejectNote, setRejectNote] = useState('');
  const [approveNote, setApproveNote] = useState('');
  const [newRefundAmountStr, setNewRefundAmountStr] = useState('');
  const [newRefundReason, setNewRefundReason] = useState(
    'Guest requested adjustment'
  );
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showReceiptPreview, setShowReceiptPreview] = useState(false);

  if (!order) {
    return (
      <Sheet open={false} onClose={onClose} title="Order detail">
        <div />
      </Sheet>
    );
  }

  const liveOrder = state.orders.find((o) => o.id === order.id) || order;
  const isLiveOrder = state.orders.some((o) => o.id === liveOrder.id);

  const orderTotals = selectors.selectOrderTotals(state, liveOrder.id);

  const linkedTickets: Ticket[] = state.tickets.filter(
    (t) => t.orderId === liveOrder.id
  );
  const linkedPayments: Payment[] = state.payments.filter(
    (p) => p.orderId === liveOrder.id && p.status === 'COMPLETED'
  );
  const linkedRefunds: Refund[] = state.refunds.filter(
    (r) => r.orderId === liveOrder.id
  );
  const pendingRefunds = linkedRefunds.filter((r) => r.status === 'PENDING');

  const activeShift = selectors.selectActiveShift(state);
  const origShiftId =
    linkedPayments[0]?.shiftId || linkedRefunds[0]?.shiftId || activeShift?.id;
  const originalShift = origShiftId
    ? state.shifts.find((s) => s.id === origShiftId)
    : undefined;
  const isOriginalShiftClosed = Boolean(
    originalShift && originalShift.closedAt !== undefined
  );

  const tableObj = liveOrder.tableId
    ? state.tables.find((t) => t.id === liveOrder.tableId)
    : undefined;

  const handleApproveRefund = async (refund: Refund) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    const res = await api.approveRefund(
      refund.id,
      undefined,
      approveNote.trim() || undefined
    );
    if (!res.ok) {
      setErrorMsg(res.error || 'Could not approve refund.');
      return;
    }
    setFeedbackMsg(
      res.data?.bookedToCurrentOpenShift &&
        refund.shiftId !== res.data?.bookedShiftId
        ? `Refund approved (${formatCents(
            refund.amountCents
          )}). Booked to the active shift since the original shift was closed.`
        : `Refund approved (${formatCents(refund.amountCents)}).`
    );
    setApproveNote('');
  };

  const handleRejectRefund = async (refund: Refund) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    if (!rejectNote.trim()) {
      setErrorMsg(
        'Please enter a short note explaining why the refund is rejected.'
      );
      return;
    }
    const res = await api.rejectRefund(refund.id, rejectNote.trim());
    if (!res.ok) {
      setErrorMsg(res.error || 'Could not reject refund.');
      return;
    }
    setFeedbackMsg('Refund request declined and recorded in the activity log.');
    setRejectNote('');
  };

  const handleCreateAndApproveManagerRefund = async () => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    const defaultCents = orderTotals.totalCents;
    const requestedCents = newRefundAmountStr.trim()
      ? Math.round(Number(newRefundAmountStr) * 100)
      : defaultCents;

    if (requestedCents <= 0 || requestedCents > orderTotals.totalCents) {
      setErrorMsg(
        `Enter a valid refund amount up to ${formatCents(
          orderTotals.totalCents
        )}.`
      );
      return;
    }

    const reqRes = await api.requestRefund(
      liveOrder.id as OrderId,
      requestedCents,
      newRefundReason.trim() || 'Manager direct refund'
    );
    if (!reqRes.ok || !reqRes.data) {
      setErrorMsg(reqRes.error || 'Could not create refund.');
      return;
    }
    const appRes = await api.approveRefund(
      reqRes.data,
      undefined,
      'Direct manager refund approval'
    );
    if (!appRes.ok) {
      setErrorMsg(appRes.error || 'Could not approve refund.');
      return;
    }
    setFeedbackMsg(
      `Direct refund of ${formatCents(requestedCents)} approved and booked.`
    );
    setNewRefundAmountStr('');
  };

  const getLineSizeLabel = (line: Order['lines'][number]): string => {
    const sizeOpt = line.selectedOptions.find((o) => o.groupCode === 'SIZE');
    return sizeOpt ? sizeOpt.name : 'Standard';
  };

  const sourceText =
    liveOrder.source === 'POS'
      ? 'Counter'
      : liveOrder.source === 'QR'
      ? 'Table QR'
      : 'Takeaway';

  return (
    <Sheet
      open={Boolean(order)}
      onClose={onClose}
      title={`Order #${liveOrder.orderNumber}`}
      subtitle={`${sourceText} · ${
        tableObj
          ? `${tableObj.label} (${tableObj.zone})`
          : liveOrder.customerName || 'Takeaway'
      } · Total ${formatCents(orderTotals.totalCents)}`}
      width="lg"
      footer={
        <div className="flex items-center justify-between w-full">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowReceiptPreview((v) => !v)}
          >
            {showReceiptPreview
              ? 'Hide receipt preview'
              : 'Receipt preview'}
          </Button>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {errorMsg && (
          <div className="p-4 rounded-[14px] bg-[var(--danger)]/15 text-[14px] text-[var(--danger)] font-medium">
            {errorMsg}
          </div>
        )}
        {feedbackMsg && (
          <div className="p-4 rounded-[14px] bg-[var(--brand-soft)] text-[14px] text-[var(--brand)] font-medium">
            {feedbackMsg}
          </div>
        )}

        {/* Status & Key Metadata */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 p-4 rounded-[20px] bg-[var(--surface)] text-[13px]">
          <div>
            <span className="text-[var(--muted)] block">Status</span>
            <div className="mt-1.5">
              <Marker
                kind={
                  liveOrder.status === 'CLOSED' || liveOrder.status === 'SERVED'
                    ? 'done'
                    : liveOrder.status === 'READY'
                    ? 'ready'
                    : liveOrder.status === 'VOIDED'
                    ? 'unavailable'
                    : 'in-progress'
                }
                label={liveOrder.status}
              />
            </div>
          </div>
          <div>
            <span className="text-[var(--muted)] block">Channel</span>
            <span className="font-semibold text-[14px] text-[var(--ink)] mt-1.5 block">
              {sourceText} ·{' '}
              {liveOrder.type === 'DINE_IN' ? 'Dine in' : 'Take away'}
            </span>
          </div>
          <div>
            <span className="text-[var(--muted)] block">Guest / table</span>
            <span className="font-medium text-[14px] text-[var(--ink)] mt-1.5 block">
              {tableObj ? tableObj.label : liveOrder.customerName || 'Walk-in'}
            </span>
          </div>
          <div>
            <span className="text-[var(--muted)] block">Quoted wait</span>
            <span className="text-[14px] text-[var(--ink)] mt-1.5 block">
              {liveOrder.estimatedMinMinutes !== undefined &&
              liveOrder.estimatedMaxMinutes !== undefined
                ? `${liveOrder.estimatedMinMinutes}–${liveOrder.estimatedMaxMinutes} min`
                : '—'}
            </span>
          </div>
        </div>

        {/* Full Timestamp Timeline */}
        <div className="space-y-2.5">
          <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
            Order timeline
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-[13px]">
            {[
              { label: 'Created', ts: liveOrder.createdAt },
              { label: 'Sent', ts: liveOrder.sentAt },
              { label: 'Preparing', ts: liveOrder.preparingAt },
              { label: 'Ready', ts: liveOrder.readyAt },
              { label: 'Served', ts: liveOrder.servedAt },
              { label: 'Closed', ts: liveOrder.closedAt },
            ].map((step) => (
              <div
                key={step.label}
                className={`p-3 rounded-[14px] ${
                  step.ts
                    ? 'bg-[var(--surface)] text-[var(--ink)]'
                    : 'bg-[var(--surface)]/50 text-[var(--muted)] opacity-60'
                }`}
              >
                <span className="block text-[13px] text-[var(--muted)]">
                  {step.label}
                </span>
                <span className="font-mono text-[13px] font-medium">
                  {formatTimeHm(step.ts)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Line Items Ledger */}
        <div className="space-y-2.5">
          <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
            Items ({liveOrder.lines.length})
          </h3>
          <div className="divide-y divide-[var(--line)] border-t border-b border-[var(--line)]">
            {liveOrder.lines.map((line) => {
              const sizeLabel = getLineSizeLabel(line);
              const lineTotalCents = line.unitPriceCents * line.qty;
              return (
                <div
                  key={line.id}
                  className={`py-3 flex items-start justify-between gap-3 text-[14px] ${
                    line.status === 'REMOVED' ? 'opacity-50 line-through' : ''
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[var(--brand)]">
                        {line.qty}×
                      </span>
                      <span className="font-display font-semibold text-[15px] text-[var(--ink)]">
                        {line.snapshotName}
                      </span>
                      <span className="text-[13px] text-[var(--muted)]">
                        ({sizeLabel} · {line.station === 'BAR' ? 'Bar' : 'Kitchen'})
                      </span>
                      {line.addedByGuest && (
                        <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface-2)] text-[13px] text-[var(--ink-2)]">
                          Added from guest phone
                        </span>
                      )}
                      {line.allergyFlag && line.allergyFlag !== 'None' && (
                        <Marker
                          kind="allergy"
                          label={`Allergy: ${line.allergyFlag}`}
                        />
                      )}
                    </div>
                    {line.selectedOptions.length > 0 && (
                      <div className="text-[13px] text-[var(--ink-2)]">
                        {line.selectedOptions.map((o) => o.name).join(' · ')}
                      </div>
                    )}
                    {line.note && (
                      <div className="text-[13px] text-[var(--ink-2)] italic">
                        Note: “{line.note}”
                      </div>
                    )}
                    {line.remakeReason && (
                      <div className="text-[13px] text-[var(--warn)] font-medium">
                        Barista remake: {line.remakeReason}
                      </div>
                    )}
                  </div>
                  <div className="font-display font-semibold text-[15px] text-[var(--ink)] shrink-0 tabular-nums">
                    {formatCents(lineTotalCents)}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-2 space-y-1.5 text-[14px] tabular-nums">
            <div className="flex justify-between text-[var(--ink-2)]">
              <span>Subtotal</span>
              <span>{formatCents(orderTotals.subtotalCents)}</span>
            </div>
            <div className="flex justify-between text-[var(--ink-2)]">
              <span>Tax</span>
              <span>{formatCents(orderTotals.taxCents)}</span>
            </div>
            {orderTotals.tipCents > 0 && (
              <div className="flex justify-between text-[var(--ink-2)]">
                <span>Tip</span>
                <span>{formatCents(orderTotals.tipCents)}</span>
              </div>
            )}
            <div className="flex justify-between font-display text-[17px] font-semibold text-[var(--ink)] pt-2 border-t border-[var(--line)]">
              <span>Total</span>
              <span>
                {formatCents(orderTotals.totalCents + orderTotals.tipCents)}
              </span>
            </div>
          </div>
        </div>

        {/* Linked Station Tickets */}
        {linkedTickets.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
              Barista display tickets ({linkedTickets.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {linkedTickets.map((t) => (
                <div
                  key={t.id}
                  className="p-3.5 rounded-[18px] bg-[var(--surface)] text-[13px] space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display font-semibold text-[var(--ink)]">
                      {t.station === 'BAR' ? 'Bar station' : 'Kitchen station'}
                    </span>
                    <Marker
                      kind={
                        t.status === 'DONE'
                          ? 'done'
                          : t.status === 'IN_PROGRESS'
                          ? 'in-progress'
                          : 'new'
                      }
                      label={t.status}
                    />
                  </div>
                  <div className="text-[var(--ink-2)]">
                    {t.lineIds.length} item(s) · Sent{' '}
                    <span className="font-mono">{formatTimeHm(t.createdAt)}</span>
                    {t.doneAt ? (
                      <>
                        {' '}
                        · Done{' '}
                        <span className="font-mono">{formatTimeHm(t.doneAt)}</span>
                      </>
                    ) : (
                      ''
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Payments Breakdown */}
        <div className="space-y-2.5">
          <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
            Payments
          </h3>
          {linkedPayments.length === 0 ? (
            <div className="p-4 rounded-[18px] bg-[var(--surface)] text-[13px] text-[var(--muted)]">
              {isLiveOrder
                ? 'Waiting to be paid at counter.'
                : `Paid via ${
                    liveOrder.source === 'POS' ? 'Card / Cash' : 'Guest Card'
                  } (${formatCents(orderTotals.totalCents)}).`}
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)] border-t border-b border-[var(--line)] text-[14px]">
              {linkedPayments.map((pay) => (
                <div
                  key={pay.id}
                  className="py-2.5 flex items-center justify-between"
                >
                  <div>
                    <span className="font-semibold text-[var(--ink)]">
                      {pay.method}
                    </span>{' '}
                    <span className="font-mono text-[13px] text-[var(--muted)]">
                      · {formatTimeHm(pay.createdAt)}
                    </span>
                    {pay.method === 'CASH' && (
                      <span className="text-[13px] text-[var(--muted)] ml-2">
                        (Paid {formatCents(pay.tenderedCents)}, change{' '}
                        {formatCents(pay.changeDueCents || 0)})
                      </span>
                    )}
                  </div>
                  <div className="font-display font-semibold text-[var(--ink)] tabular-nums">
                    {formatCents(pay.amountCents)}
                    {pay.tipCents > 0
                      ? ` (+${formatCents(pay.tipCents)} tip)`
                      : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Refund Approvals & Manager Refund Controls */}
        <div
          className="p-5 rounded-[20px] bg-[var(--surface)] space-y-3.5"
          data-explain="refund-approval"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
              Refunds
            </h3>
            {isOriginalShiftClosed && (
              <Marker
                kind="low"
                label="Original shift closed · Books to active shift"
              />
            )}
          </div>

          {isOriginalShiftClosed && (
            <p className="text-[13px] text-[var(--warn)]">
              The shift where Order #{liveOrder.orderNumber} was paid is closed.
              Approving a refund keeps that closed report intact and books the
              refund to the active shift ({activeShift?.id || 'next shift'}).
            </p>
          )}

          {linkedRefunds.length > 0 && (
            <div className="space-y-3">
              {linkedRefunds.map((ref) => {
                const requester = state.staff.find(
                  (s) => s.id === ref.requestedBy
                );
                return (
                  <div
                    key={ref.id}
                    className="p-4 rounded-[18px] bg-[var(--raised)] space-y-2.5 text-[14px] alba-e1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-display font-semibold text-[16px] text-[var(--ink)]">
                          {formatCents(ref.amountCents)}
                        </span>{' '}
                        <span className="text-[var(--ink-2)]">
                          · “{ref.reason}”
                        </span>
                      </div>
                      <Marker
                        kind={
                          ref.status === 'APPROVED'
                            ? 'available'
                            : ref.status === 'REJECTED'
                            ? 'unavailable'
                            : 'in-progress'
                        }
                        label={`Refund ${ref.status}`}
                      />
                    </div>
                    <div className="text-[13px] text-[var(--muted)]">
                      Requested by {requester?.name || ref.requestedBy} at{' '}
                      <span className="font-mono">
                        {formatTimeHm(ref.createdAt)}
                      </span>
                      {ref.decisionNote
                        ? ` · Note: "${ref.decisionNote}"`
                        : ''}
                    </div>

                    {ref.status === 'PENDING' && (
                      <div className="pt-3 border-t border-[var(--line)] space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            value={approveNote}
                            onChange={(e) => setApproveNote(e.target.value)}
                            placeholder="Optional approval note..."
                            className="min-h-[40px] px-3 py-1.5 text-[13px] rounded-[12px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
                          />
                          <input
                            type="text"
                            value={rejectNote}
                            onChange={(e) => setRejectNote(e.target.value)}
                            placeholder="Required note if rejecting..."
                            className="min-h-[40px] px-3 py-1.5 text-[13px] rounded-[12px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleApproveRefund(ref)}
                          >
                            Approve refund ({formatCents(ref.amountCents)})
                          </Button>
                          <Button
                            variant="danger"
                            size="sm"
                            onClick={() => handleRejectRefund(ref)}
                          >
                            Decline refund
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {isLiveOrder &&
            pendingRefunds.length === 0 &&
            orderTotals.paidPrincipalCents > 0 && (
              <div className="pt-3 border-t border-[var(--line)] space-y-2.5">
                <span className="text-[13px] font-medium text-[var(--ink-2)] block">
                  Issue direct refund:
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="number"
                    step="0.25"
                    min="0.25"
                    max={(orderTotals.totalCents / 100).toFixed(2)}
                    value={newRefundAmountStr}
                    onChange={(e) => setNewRefundAmountStr(e.target.value)}
                    placeholder={`Full (${formatCents(
                      orderTotals.totalCents
                    )})`}
                    className="min-h-[40px] px-3 py-1.5 text-[13px] rounded-[12px] bg-[var(--raised)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
                  />
                  <input
                    type="text"
                    value={newRefundReason}
                    onChange={(e) => setNewRefundReason(e.target.value)}
                    placeholder="Reason for refund"
                    className="sm:col-span-2 min-h-[40px] px-3 py-1.5 text-[13px] rounded-[12px] bg-[var(--raised)] border border-[var(--line)] text-[var(--ink)]"
                  />
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleCreateAndApproveManagerRefund}
                >
                  Issue & approve refund
                </Button>
              </div>
            )}
        </div>

        {/* Printable Receipt Preview */}
        {showReceiptPreview && (
          <div className="p-5 rounded-[20px] bg-[var(--surface)] text-[13px] space-y-2.5 max-w-sm mx-auto">
            <div className="text-center border-b border-dashed border-[var(--line)] pb-2.5">
              <div className="font-display font-semibold text-base">
                {state.config.brandName}
              </div>
              <div className="text-[13px] text-[var(--muted)]">
                Order <span className="font-mono">#{liveOrder.orderNumber}</span>{' '}
                · {sourceText}
              </div>
              <div className="text-[13px] text-[var(--muted)]">
                {new Date(liveOrder.createdAt).toUTCString()}
              </div>
            </div>
            <div className="space-y-1.5 py-1">
              {liveOrder.lines
                .filter((l) => l.status !== 'REMOVED')
                .map((l) => {
                  const sz = getLineSizeLabel(l);
                  return (
                    <div key={l.id} className="flex justify-between tabular-nums">
                      <span>
                        {l.qty}× {l.snapshotName} ({sz[0]})
                      </span>
                      <span>{formatCents(l.unitPriceCents * l.qty)}</span>
                    </div>
                  );
                })}
            </div>
            <div className="border-t border-dashed border-[var(--line)] pt-2.5 space-y-1 tabular-nums">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatCents(orderTotals.subtotalCents)}</span>
              </div>
              <div className="flex justify-between">
                <span>Tax</span>
                <span>{formatCents(orderTotals.taxCents)}</span>
              </div>
              <div className="flex justify-between font-display font-semibold text-[15px]">
                <span>Total</span>
                <span>{formatCents(orderTotals.totalCents)}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
};
