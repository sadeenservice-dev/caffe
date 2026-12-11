import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { EmptyState } from '../../components/EmptyState';
import { Field } from '../../components/Field';
import { Marker } from '../../components/Marker';
import { Sheet } from '../../components/Sheet';
import { SurfaceShell } from '../../components/SurfaceShell';
import { Toast, ToastItem } from '../../components/Toast';
import {
  AddLineInput,
  api,
  selectors,
  useAlbaState,
} from '../../data/api';
import { OrderLine, Product, RefundReason } from '../../domain/types';
import { formatCents } from '../../logic/pricing';
import { canTransitionOrderStatus } from '../../logic/stateMachine';
import { CustomizationSheet } from './CustomizationSheet';
import { PaymentSheet } from './PaymentSheet';

const REFUND_REASONS: RefundReason[] = [
  'Not served',
  'Quality issue',
  'Remade / wrong item',
  'Customer changed mind',
  'Overcharged',
];

/**
 * #/pos/order/:id — POS Order Details, Timeline, Line Edits, Merge, Void, Refund & Receipt Reprint.
 */
export const PosOrderDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const state = useAlbaState();
  const navigate = useNavigate();

  const order = state.orders.find((o) => o.id === id) || null;

  const [editingLine, setEditingLine] = useState<OrderLine | null>(null);
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(
    null
  );
  const [addItemsSheetOpen, setAddItemsSheetOpen] = useState(false);
  const [removingLine, setRemovingLine] = useState<OrderLine | null>(null);
  const [removeReason, setRemoveReason] = useState('Customer changed mind');

  const [voidDialogOpen, setVoidDialogOpen] = useState(false);
  const [voidReason, setVoidReason] = useState('Guest cancelled before payment');

  const [refundDialogOpen, setRefundDialogOpen] = useState(false);
  const [refundAmountDollars, setRefundAmountDollars] = useState('');
  const [refundReason, setRefundReason] =
    useState<RefundReason>('Not served');

  const [paymentSheetOpen, setPaymentSheetOpen] = useState(false);
  const [receiptPreviewOpen, setReceiptPreviewOpen] = useState(false);
  const [toast, setToast] = useState<ToastItem | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const openOrdersCount = selectors.selectOpenOrders(state).length;
  const readyOrdersCount = selectors.selectReadyOrders(state).length;

  const posNavItems = [
    { label: 'New order', to: '/pos' },
    {
      label: 'Orders',
      to: '/pos/orders',
      badgeCount: readyOrdersCount > 0 ? readyOrdersCount : openOrdersCount,
    },
    { label: 'Shift', to: '/pos/shift' },
    { label: 'Barista display', to: '/kds' },
    { label: 'Demo director', to: '/demo' },
  ];

  if (!order) {
    return (
      <SurfaceShell
        surface="pos"
        allowedRoles={['CASHIER', 'MANAGER']}
        navItems={posNavItems}
      >
        <div className="max-w-3xl mx-auto p-6">
          <EmptyState
            title="Order not found"
            description="This order may have been merged into another table check or cleared."
            actionLabel="Back to POS orders"
            onAction={() => navigate('/pos/orders')}
          />
        </div>
      </SurfaceShell>
    );
  }

  const totals = selectors.selectOrderTotals(state, order.id);
  const orderTickets = selectors.selectOrderTickets(state, order.id);
  const orderPayments = state.payments.filter((p) => p.orderId === order.id);
  const orderRefunds = state.refunds.filter((r) => r.orderId === order.id);

  const otherOpenTableOrders = order.tableId
    ? state.orders.filter(
        (o) =>
          o.tableId === order.tableId &&
          o.id !== order.id &&
          o.status !== 'CLOSED' &&
          o.status !== 'VOIDED' &&
          o.lines.some((l) => l.status !== 'REMOVED')
      )
    : [];

  const completedPayments = orderPayments.filter(
    (p) => p.status === 'COMPLETED'
  );
  const voidCheck = canTransitionOrderStatus(order.status, 'VOIDED', {
    hasCompletedPayments: completedPayments.length > 0,
    hasVoidReason: true,
  });

  const canAddItems =
    order.status !== 'VOIDED' && order.status !== 'CLOSED';
  const maxRefundableCents = totals.paidPrincipalCents - totals.refundedCents;

  const formatTime = (ms?: number) =>
    ms ? new Date(ms).toISOString().slice(11, 19) : '—';

  const handleEditLineSubmit = async (
    input: AddLineInput,
    editingLineId?: OrderLine['id'],
    confirmStartedEdit?: boolean
  ) => {
    setErrorMsg(null);
    if (editingLineId) {
      const res = await api.updateLine(
        order.id,
        editingLineId,
        input,
        confirmStartedEdit
      );
      if (!res.ok) {
        setErrorMsg(res.error || 'Could not update line.');
        return;
      }
      setToast({
        id: `upd-${Date.now()}`,
        message: 'Line updated & station ticket flagged Modified.',
      });
    } else {
      const res = await api.addItemsToSentOrder(order.id, [input]);
      if (!res.ok) {
        setErrorMsg(res.error || 'Could not add follow-up item.');
        return;
      }
      setToast({
        id: `add-sent-${Date.now()}`,
        message: `Added ${input.qty}× item · Follow-up ticket sent to the barista display.`,
      });
    }
    setCustomizingProduct(null);
    setEditingLine(null);
    setAddItemsSheetOpen(false);
  };

  const handleConfirmRemoveLine = async () => {
    if (!removingLine) return;
    setErrorMsg(null);
    const res = await api.removeLine(
      order.id,
      removingLine.id,
      removeReason
    );
    if (!res.ok || !res.data) {
      setErrorMsg(res.error || 'Could not remove line.');
      return;
    }
    setRemovingLine(null);
    setToast({
      id: `rem-sent-${Date.now()}`,
      message: res.data.loggedWaste
        ? `Removed ${res.data.removedLine.snapshotName} · Recorded as waste in the stock log.`
        : `Removed ${res.data.removedLine.snapshotName} · Ingredients returned to stock.`,
    });
  };

  return (
    <SurfaceShell
      surface="pos"
      allowedRoles={['CASHIER', 'MANAGER']}
      navItems={posNavItems}
    >
      <div
        className="max-w-5xl w-full mx-auto px-6 py-6 space-y-6"
        data-explain="order-state-machine"
      >
        {/* Top Bar & Back link */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/pos/orders')}
            >
              ← All orders
            </Button>
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="font-mono font-semibold text-2xl sm:text-3xl text-[var(--ink)]">
                  Order #{order.orderNumber}
                </h1>
                <Marker
                  kind={
                    order.status === 'READY' ||
                    order.status === 'SERVED' ||
                    order.status === 'CLOSED'
                      ? 'ready'
                      : order.status === 'VOIDED'
                      ? 'unavailable'
                      : 'in-progress'
                  }
                  label={order.status}
                />
                {(order.isUnpaidQrOrder ||
                  order.paymentTiming === 'PAY_AT_COUNTER') &&
                  totals.remainingDueCents > 0 && (
                    <Marker kind="low" label="Pay at counter" />
                  )}
              </div>
              <p className="text-[13px] text-[var(--muted)] mt-0.5">
                {order.type === 'DINE_IN'
                  ? state.tables.find((t) => t.id === order.tableId)?.label ||
                    'Dine In'
                  : 'Take Away'}{' '}
                · {order.customerName || 'Guest'} · Source: {order.source}
                {order.mergedFromIds && order.mergedFromIds.length > 0
                  ? ` · Merged from ${order.mergedFromIds.length} check(s)`
                  : ''}
              </p>
            </div>
          </div>

          {/* Primary State Machine Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {canAddItems && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setAddItemsSheetOpen(true)}
              >
                + Add items
              </Button>
            )}

            {totals.remainingDueCents > 0 && order.status !== 'VOIDED' && (
              <>
                <Button
                  variant="tonal"
                  size="sm"
                  onClick={async () => {
                    const res = await api.markUnpaidCollected({
                      orderId: order.id,
                      method: 'CARD',
                    });
                    if (res.ok) {
                      setToast({
                        id: `col-${Date.now()}`,
                        message: `Collected ${formatCents(
                          totals.remainingDueCents
                        )} at counter.`,
                      });
                    }
                  }}
                >
                  Collect payment
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => setPaymentSheetOpen(true)}
                >
                  Charge {formatCents(totals.remainingDueCents)}
                </Button>
              </>
            )}

            {(order.status === 'READY' ||
              order.status === 'PREPARING' ||
              order.status === 'SENT') && (
              <Button
                variant={order.status === 'READY' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => api.markServed(order.id)}
              >
                Mark served
              </Button>
            )}

            <Button
              variant="secondary"
              size="sm"
              disabled={!voidCheck.allowed}
              disabledReason={voidCheck.reason}
              onClick={() => setVoidDialogOpen(true)}
            >
              Void order
            </Button>

            <Button
              variant="secondary"
              size="sm"
              disabled={maxRefundableCents <= 0}
              disabledReason={
                maxRefundableCents <= 0
                  ? 'Refunds are only available after payment is completed.'
                  : undefined
              }
              onClick={() => {
                setRefundAmountDollars((maxRefundableCents / 100).toFixed(2));
                setRefundDialogOpen(true);
              }}
            >
              Request refund
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => setReceiptPreviewOpen(true)}
            >
              Reprint receipt
            </Button>
          </div>
        </div>

        {errorMsg && (
          <p
            role="alert"
            className="p-4 rounded-[20px] bg-[var(--raised)] alba-e1 text-[13px] font-medium text-[var(--danger)]"
          >
            {errorMsg}
          </p>
        )}

        {/* Table Merge Prompt if another open order shares this table */}
        {otherOpenTableOrders.length > 0 && (
          <div className="p-5 rounded-[28px] bg-[var(--brand-soft)] flex flex-wrap items-center justify-between gap-3">
            <div>
              <Marker
                kind="in-progress"
                label={`Another open check exists on ${
                  state.tables.find((t) => t.id === order.tableId)?.label ||
                  'this table'
                }`}
              />
              <p className="text-[14px] text-[var(--ink)] mt-1">
                Combine Order <span className="font-mono font-semibold">#{order.orderNumber}</span> with{' '}
                {otherOpenTableOrders
                  .map((o) => `Order #${o.orderNumber} (${o.source})`)
                  .join(', ')}{' '}
                onto one check, preserving all lines, notes, and payments.
              </p>
            </div>
            <Button
              variant="primary"
              onClick={async () => {
                const target = otherOpenTableOrders[0];
                const res = await api.mergeTableOrders(order.id, target.id);
                if (res.ok) {
                  setToast({
                    id: `merge-${Date.now()}`,
                    message: `Merged Order #${target.orderNumber} into Order #${order.orderNumber}.`,
                  });
                }
              }}
            >
              Merge into this check
            </Button>
          </div>
        )}

        {/* Order Lifecycle Timeline */}
        <section
          aria-label="Order timeline"
          className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6"
        >
          <h2 className="font-display font-semibold text-[15px] text-[var(--ink)] mb-3.5">
            Lifecycle timeline
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-[13px]">
            {[
              { label: 'Sent', ts: order.sentAt || order.createdAt },
              { label: 'Preparing', ts: order.preparingAt },
              { label: 'Ready', ts: order.readyAt },
              { label: 'Served', ts: order.servedAt },
              {
                label: order.status === 'VOIDED' ? 'Voided' : 'Closed',
                ts: order.voidedAt || order.closedAt,
              },
            ].map((step) => (
              <div
                key={step.label}
                className={`p-3.5 rounded-[14px] ${
                  step.ts
                    ? 'bg-[var(--brand-soft)] text-[var(--ink)]'
                    : 'bg-[var(--surface)] text-[var(--muted)] opacity-75'
                }`}
              >
                <div className="font-medium text-[var(--ink)]">
                  {step.label}
                </div>
                <div className="font-mono text-[13px] text-[var(--muted)] mt-0.5">
                  {formatTime(step.ts)}
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Order Lines (7 cols) */}
          <section className="lg:col-span-7 rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-4">
            <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
              Order lines ({order.lines.length})
            </h2>

            <div className="divide-y divide-[var(--line)]">
              {order.lines.map((line) => {
                const productObj =
                  state.products.find((p) => p.id === line.productId) || null;
                const lineTicket = orderTickets.find((t) =>
                  t.lineIds.includes(line.id)
                );
                const isStarted =
                  lineTicket?.status === 'IN_PROGRESS' ||
                  lineTicket?.status === 'DONE';

                return (
                  <div
                    key={line.id}
                    className={`py-3.5 flex flex-col gap-1.5 ${
                      line.status === 'REMOVED' ? 'opacity-50 line-through' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display font-semibold text-[15px] text-[var(--ink)]">
                            {line.qty}× {line.snapshotName}
                          </span>
                          <span className="text-[13px] text-[var(--muted)]">
                            ({line.status.toLowerCase()})
                          </span>
                          {line.addedByGuest && (
                            <Marker kind="new" label="Added from guest phone" />
                          )}
                          {line.isFollowUpAddition && (
                            <Marker kind="modified" label="Added follow-up" />
                          )}
                        </div>
                        {line.selectedOptions.length > 0 && (
                          <div className="text-[13px] text-[var(--ink-2)] mt-0.5">
                            {line.selectedOptions.map((o) => o.name).join(' · ')}
                          </div>
                        )}
                        {line.note && (
                          <div className="text-[13px] italic text-[var(--muted)]">
                            Note: “{line.note}”
                          </div>
                        )}
                        {line.remakeReason && (
                          <div className="text-[13px] font-medium text-[var(--warn)]">
                            Barista remake: {line.remakeReason}
                          </div>
                        )}
                        {line.allergyFlag !== 'None' && (
                          <div className="mt-1">
                            <Marker
                              kind="allergy"
                              label={`Allergy: ${line.allergyFlag}`}
                            />
                          </div>
                        )}
                        {line.removedReason && (
                          <div className="text-[13px] text-[var(--danger)]">
                            Removed reason: {line.removedReason}
                          </div>
                        )}
                      </div>

                      <div className="text-right">
                        <div className="font-display font-semibold text-[15px] text-[var(--ink)] tabular-nums">
                          {formatCents(line.unitPriceCents * line.qty)}
                        </div>
                        {line.status !== 'REMOVED' &&
                          order.status !== 'VOIDED' &&
                          order.status !== 'CLOSED' && (
                            <div className="flex items-center justify-end gap-2.5 mt-1.5">
                              {productObj && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingLine(line);
                                    setCustomizingProduct(productObj);
                                  }}
                                  className="text-[13px] text-[var(--ink-2)] underline underline-offset-4 hover:text-[var(--ink)] cursor-pointer"
                                >
                                  Edit{isStarted ? ' (Started)' : ''}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setRemovingLine(line)}
                                className="text-[13px] text-[var(--danger)] underline underline-offset-4 cursor-pointer"
                              >
                                Remove
                              </button>
                            </div>
                          )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-4 border-t border-[var(--line)] space-y-1.5 text-[14px]">
              <div className="flex justify-between text-[var(--ink-2)]">
                <span>Subtotal</span>
                <span className="tabular-nums">
                  {formatCents(totals.subtotalCents)}
                </span>
              </div>
              <div className="flex justify-between text-[var(--ink-2)]">
                <span>Tax (8%)</span>
                <span className="tabular-nums">{formatCents(totals.taxCents)}</span>
              </div>
              <div className="flex justify-between text-[var(--ink-2)]">
                <span>Tip</span>
                <span className="tabular-nums">{formatCents(totals.tipCents)}</span>
              </div>
              {totals.refundedCents > 0 && (
                <div className="flex justify-between text-[var(--danger)]">
                  <span>Approved refunds</span>
                  <span className="tabular-nums">
                    -{formatCents(totals.refundedCents)}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-display font-semibold text-lg text-[var(--ink)] pt-2 border-t border-[var(--line)]">
                <span>Total</span>
                <span className="tabular-nums">{formatCents(totals.totalCents)}</span>
              </div>
            </div>
          </section>

          {/* Station Tickets & Payments / Refunds (5 cols) */}
          <div className="lg:col-span-5 space-y-5">
            {/* Station Tickets */}
            <section className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-3.5">
              <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                Station tickets ({orderTickets.length})
              </h2>
              {orderTickets.length === 0 ? (
                <p className="text-[13px] text-[var(--muted)]">
                  No station tickets created yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {orderTickets.map((tkt) => (
                    <div
                      key={tkt.id}
                      className="p-4 rounded-[20px] bg-[var(--surface)] space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display font-semibold text-[14px] text-[var(--ink)]">
                          {tkt.station === 'BAR' ? 'Bar' : 'Kitchen'} station
                        </span>
                        <div className="flex items-center gap-2">
                          {tkt.modifiedFlag && (
                            <Marker kind="modified" label="Modified" />
                          )}
                          <Marker
                            kind={
                              tkt.status === 'DONE'
                                ? 'ready'
                                : tkt.status === 'IN_PROGRESS'
                                ? 'in-progress'
                                : 'new'
                            }
                            label={tkt.status}
                          />
                        </div>
                      </div>
                      {tkt.modificationNote && (
                        <p className="text-[13px] text-[var(--danger)] font-medium">
                          Note: {tkt.modificationNote}
                        </p>
                      )}
                      {order.modificationHistory &&
                        order.modificationHistory.filter(
                          (mh) => !mh.ticketId || mh.ticketId === tkt.id
                        ).length > 0 && (
                          <div className="space-y-1 pt-1.5 text-[13px] text-[var(--ink-2)] border-t border-[var(--line)]">
                            {order.modificationHistory
                              .filter(
                                (mh) => !mh.ticketId || mh.ticketId === tkt.id
                              )
                              .map((mh) => (
                                <div
                                  key={mh.id}
                                  className="flex items-center justify-between gap-2"
                                >
                                  <span className="truncate">
                                    {mh.description}
                                  </span>
                                  <span className="shrink-0 text-[var(--muted)]">
                                    {mh.seenAt
                                      ? `Seen (${formatTime(mh.seenAt)})`
                                      : 'Waiting to be seen'}
                                  </span>
                                </div>
                              ))}
                          </div>
                        )}
                      <div className="pt-1 flex items-center gap-2">
                        {tkt.status === 'NEW' && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => api.startTicket(tkt.id)}
                          >
                            Start ticket
                          </Button>
                        )}
                        {tkt.status !== 'DONE' && (
                          <Button
                            variant="tonal"
                            size="sm"
                            onClick={() => api.completeTicket(tkt.id)}
                          >
                            Mark ticket Done
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Payments & Refunds */}
            <section className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-3.5">
              <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                Payments & refunds
              </h2>
              {orderPayments.length === 0 ? (
                <p className="text-[13px] text-[var(--muted)]">
                  No payments recorded yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {orderPayments.map((pay) => (
                    <div
                      key={pay.id}
                      className="p-3.5 rounded-[14px] bg-[var(--surface)] flex items-center justify-between text-[13px]"
                    >
                      <div>
                        <span className="font-medium text-[var(--ink)]">
                          {pay.method}
                          {pay.payerLabel ? ` (${pay.payerLabel})` : ''}
                        </span>
                        <div className="text-[var(--muted)] tabular-nums">
                          Principal {formatCents(pay.amountCents)} + Tip{' '}
                          {formatCents(pay.tipCents)}
                        </div>
                      </div>
                      <Marker
                        kind={
                          pay.status === 'COMPLETED' ? 'ready' : 'unavailable'
                        }
                        label={pay.status}
                      />
                    </div>
                  ))}
                </div>
              )}

              {orderRefunds.length > 0 && (
                <div className="pt-3 border-t border-[var(--line)] space-y-2.5">
                  <span className="text-[13px] font-medium text-[var(--ink-2)] block">
                    Refund requests
                  </span>
                  {orderRefunds.map((ref) => (
                    <div
                      key={ref.id}
                      className="p-3.5 rounded-[14px] bg-[var(--surface)] space-y-2 text-[13px]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-display font-semibold text-[var(--ink)] tabular-nums">
                          {formatCents(ref.amountCents)} · {ref.reason}
                        </span>
                        <Marker
                          kind={
                            ref.status === 'APPROVED'
                              ? 'ready'
                              : ref.status === 'REJECTED'
                              ? 'unavailable'
                              : 'in-progress'
                          }
                          label={ref.status}
                        />
                      </div>
                      {ref.status === 'PENDING' && (
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className="text-[13px] text-[var(--muted)]">
                            Shift totals untouched until Manager approves
                          </span>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => api.approveRefund(ref.id)}
                          >
                            Approve (Manager demo)
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      {/* Add Follow-up Items Sheet */}
      <Sheet
        open={addItemsSheetOpen}
        onClose={() => setAddItemsSheetOpen(false)}
        title={`Add items to Order #${order.orderNumber}`}
        subtitle="New items create a follow-up ticket marked Added on the barista display"
      >
        <div className="grid grid-cols-2 gap-3">
          {state.products.map((prod) => {
            const avail = selectors.selectProductAvailability(state, prod.id);
            return (
              <button
                key={prod.id}
                type="button"
                disabled={avail.status === 'UNAVAILABLE'}
                onClick={() => {
                  setEditingLine(null);
                  setCustomizingProduct(prod);
                }}
                className="p-4 rounded-[20px] bg-[var(--raised)] hover:bg-[var(--surface)] alba-e1 text-left flex flex-col justify-between gap-1.5 cursor-pointer disabled:opacity-45"
              >
                <div className="font-display font-semibold text-[15px] text-[var(--ink)]">
                  {prod.name}
                </div>
                <div className="flex items-center justify-between w-full">
                  <span className="font-display font-semibold text-[14px] text-[var(--ink-2)] tabular-nums">
                    {formatCents(prod.basePriceCents)}
                  </span>
                  <Marker
                    kind={
                      avail.status === 'AVAILABLE'
                        ? 'available'
                        : avail.status === 'LOW'
                        ? 'low'
                        : 'unavailable'
                    }
                    label={
                      avail.status === 'AVAILABLE'
                        ? 'Add'
                        : avail.reason || 'Out'
                    }
                  />
                </div>
              </button>
            );
          })}
        </div>
      </Sheet>

      {/* Edit or Add Item Customization Sheet */}
      <CustomizationSheet
        open={Boolean(customizingProduct)}
        product={customizingProduct}
        editingLine={editingLine}
        isSentLineInProgress={Boolean(
          editingLine &&
            orderTickets.some(
              (t) =>
                t.lineIds.includes(editingLine.id) &&
                (t.status === 'IN_PROGRESS' || t.status === 'DONE')
            )
        )}
        onClose={() => {
          setCustomizingProduct(null);
          setEditingLine(null);
        }}
        onSubmit={handleEditLineSubmit}
      />

      {/* Remove Sent Line Confirmation Dialog */}
      <Dialog
        open={Boolean(removingLine)}
        onClose={() => setRemovingLine(null)}
        title={`Remove ${removingLine?.snapshotName || 'item'}?`}
        description={
          removingLine &&
          orderTickets.some(
            (t) =>
              t.lineIds.includes(removingLine.id) &&
              (t.status === 'IN_PROGRESS' || t.status === 'DONE')
          )
            ? 'Preparation has already started at the station. Removing this item will record its ingredients as waste in the stock log and adjust revenue.'
            : 'Preparation has not started yet. Ingredients will be returned to stock.'
        }
        confirmLabel="Remove line"
        variant="danger"
        onConfirm={handleConfirmRemoveLine}
      >
        <Field
          label="Reason for removing sent item (required)"
          value={removeReason}
          onChange={(e) => setRemoveReason(e.target.value)}
        />
      </Dialog>

      {/* Void Order Dialog */}
      <Dialog
        open={voidDialogOpen}
        onClose={() => setVoidDialogOpen(false)}
        title={`Void Order #${order.orderNumber}?`}
        description="Voiding cancels open station tickets and frees any assigned table."
        confirmLabel="Void order"
        variant="danger"
        confirmDisabled={!voidReason.trim()}
        onConfirm={async () => {
          const res = await api.voidOrder(order.id, voidReason);
          if (res.ok) {
            setVoidDialogOpen(false);
            setToast({
              id: `void-${Date.now()}`,
              message: `Order #${order.orderNumber} voided.`,
            });
          } else {
            setErrorMsg(res.error || 'Could not void order.');
          }
        }}
      >
        <Field
          label="Void reason (required)"
          value={voidReason}
          onChange={(e) => setVoidReason(e.target.value)}
        />
      </Dialog>

      {/* Request Refund Dialog */}
      <Dialog
        open={refundDialogOpen}
        onClose={() => setRefundDialogOpen(false)}
        title={`Request refund · Order #${order.orderNumber}`}
        description="Cashier refund requests stay Pending until a Manager approves. If the reason is 'Not served', approval also returns ingredients to stock."
        confirmLabel="Submit refund request"
        onConfirm={async () => {
          const cents = Math.round((parseFloat(refundAmountDollars) || 0) * 100);
          const res = await api.requestRefund(order.id, cents, refundReason);
          if (res.ok) {
            setRefundDialogOpen(false);
            setToast({
              id: `ref-${Date.now()}`,
              message: `Refund request (${formatCents(
                cents
              )}) submitted as Pending.`,
            });
          } else {
            setErrorMsg(res.error || 'Could not request refund.');
          }
        }}
      >
        <div className="space-y-3">
          <Field
            label={`Refund amount ($ USD, max ${formatCents(
              maxRefundableCents
            )})`}
            type="number"
            step="0.10"
            value={refundAmountDollars}
            onChange={(e) => setRefundAmountDollars(e.target.value)}
          />
          <div className="space-y-1.5">
            <label className="text-[13px] font-medium text-[var(--ink-2)] block">
              Reason
            </label>
            <div className="flex flex-wrap gap-2">
              {REFUND_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRefundReason(r)}
                  className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium cursor-pointer transition-colors ${
                    refundReason === r
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                      : 'bg-[var(--surface-2)] text-[var(--ink)]'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Dialog>

      {/* Receipt Reprint Sheet */}
      <Sheet
        open={receiptPreviewOpen}
        onClose={() => setReceiptPreviewOpen(false)}
        title={`Receipt preview · Order #${order.orderNumber}`}
        subtitle="Simulated, nothing is printed"
      >
        <div className="rounded-[20px] bg-[var(--raised)] alba-e1 p-6 text-[14px] space-y-3.5">
          <div className="text-center border-b border-[var(--line)] pb-3.5">
            <div className="font-display font-semibold text-lg text-[var(--ink)]">
              {state.config.brandName}
            </div>
            <div className="text-[13px] text-[var(--muted)]">{state.config.address}</div>
            <div className="text-[13px] text-[var(--warn)] pt-1">
              Simulated reprint · Nothing is printed
            </div>
          </div>
          <div className="space-y-1.5">
            {order.lines
              .filter((l) => l.status !== 'REMOVED')
              .map((line) => (
                <div key={line.id} className="flex justify-between">
                  <span>
                    {line.qty}× {line.snapshotName}
                  </span>
                  <span className="tabular-nums">{formatCents(line.unitPriceCents * line.qty)}</span>
                </div>
              ))}
          </div>
          <div className="border-t border-[var(--line)] pt-2.5 space-y-1.5">
            <div className="flex justify-between text-[var(--ink-2)]">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatCents(totals.subtotalCents)}</span>
            </div>
            <div className="flex justify-between text-[var(--ink-2)]">
              <span>Tax</span>
              <span className="tabular-nums">{formatCents(totals.taxCents)}</span>
            </div>
            <div className="flex justify-between text-[var(--ink-2)]">
              <span>Tip</span>
              <span className="tabular-nums">{formatCents(totals.tipCents)}</span>
            </div>
            <div className="flex justify-between font-display font-semibold text-base text-[var(--ink)] pt-1.5">
              <span>Total</span>
              <span className="tabular-nums">{formatCents(totals.totalCents)}</span>
            </div>
          </div>
        </div>
      </Sheet>

      <PaymentSheet
        open={paymentSheetOpen}
        order={order}
        onClose={() => setPaymentSheetOpen(false)}
        onPaymentComplete={() => setPaymentSheetOpen(false)}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </SurfaceShell>
  );
};
