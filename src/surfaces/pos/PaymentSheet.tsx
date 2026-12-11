import React, { useEffect, useState } from 'react';
import { Button } from '../../components/Button';
import { Marker } from '../../components/Marker';
import { Numeral } from '../../components/Numeral';
import { Sheet } from '../../components/Sheet';
import { Tabs } from '../../components/Tabs';
import { api, selectors, useAlbaState } from '../../data/api';
import {
  Cents,
  Order,
  OrderLineId,
  PaymentMethod,
} from '../../domain/types';
import {
  buildEvenSplit,
  buildItemSplit,
  calculateCashChange,
  calculateTipFromPercentage,
  formatCents,
} from '../../logic/pricing';

export interface PaymentSheetProps {
  open: boolean;
  order: Order | null;
  onClose: () => void;
  onPaymentComplete: (orderId: Order['id']) => void;
}

/**
 * Full Payment Flow & Receipt Preview Sheet.
 * Progressive disclosure: Amount due + 3 methods + 1 tip preset row first;
 * Split bill and full Cash keypad stay collapsed until requested.
 */
export const PaymentSheet: React.FC<PaymentSheetProps> = ({
  open,
  order,
  onClose,
  onPaymentComplete,
}) => {
  const state = useAlbaState();

  const [method, setMethod] = useState<PaymentMethod>('CASH');
  const [tipMode, setTipMode] = useState<'0' | '10' | '15' | '20' | 'CUSTOM'>(
    '0'
  );
  const [customTipDollars, setCustomTipDollars] = useState('0.00');
  const [cashTenderedCents, setCashTenderedCents] = useState<Cents>(0);
  const [keypadDigits, setKeypadDigits] = useState<string>('');
  const [keypadOpen, setKeypadOpen] = useState(false);
  const [simulateDecline, setSimulateDecline] = useState(false);

  // Split state controls (collapsed by default unless order already has a split)
  const [splitExpanded, setSplitExpanded] = useState(false);
  const [splitTab, setSplitTab] = useState<'FULL' | 'EVEN' | 'BY_ITEM'>('FULL');
  const [evenWays, setEvenWays] = useState(2);
  const [itemPayerMap, setItemPayerMap] = useState<Record<string, number>>({});

  // Error & Receipt state
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [completedReceipt, setCompletedReceipt] = useState<{
    orderNumber: number;
    type: Order['type'];
    tableLabel?: string;
    customerName?: string;
    lines: Order['lines'];
    subtotalCents: Cents;
    taxCents: Cents;
    paidCents: Cents;
    tipCents: Cents;
    changeDueCents: Cents;
    method: PaymentMethod;
  } | null>(null);
  const [inertFeedback, setInertFeedback] = useState<string | null>(null);

  const liveOrder = order
    ? state.orders.find((o) => o.id === order.id) || order
    : null;

  const totals = liveOrder
    ? selectors.selectOrderTotals(state, liveOrder.id)
    : null;

  useEffect(() => {
    if (!open) {
      setCompletedReceipt(null);
      setPaymentError(null);
      setInertFeedback(null);
      setSimulateDecline(false);
      setKeypadOpen(false);
      setKeypadDigits('');
      return;
    }
    if (!liveOrder || completedReceipt) return;
    setPaymentError(null);
    setInertFeedback(null);
    setSimulateDecline(false);
    setKeypadOpen(false);
    setKeypadDigits('');

    if (liveOrder.splitState) {
      setSplitTab(liveOrder.splitState.mode);
      setEvenWays(liveOrder.splitState.wayCount);
      setSplitExpanded(true);
    } else {
      setSplitTab('FULL');
      setSplitExpanded(false);
    }
  }, [open, liveOrder?.id]);

  const splitState = liveOrder?.splitState;
  const nextUnpaidPayer = splitState?.payers.find((p) => !p.paid);

  const principalDueForCurrentLeg: Cents = nextUnpaidPayer
    ? nextUnpaidPayer.amountCents
    : totals?.remainingDueCents || 0;

  const tipCents: Cents =
    tipMode === '0'
      ? 0
      : tipMode === '10'
      ? calculateTipFromPercentage(principalDueForCurrentLeg, 10)
      : tipMode === '15'
      ? calculateTipFromPercentage(principalDueForCurrentLeg, 15)
      : tipMode === '20'
      ? calculateTipFromPercentage(principalDueForCurrentLeg, 20)
      : Math.max(0, Math.round((parseFloat(customTipDollars) || 0) * 100));

  const totalDueWithTipCents = principalDueForCurrentLeg + tipCents;

  useEffect(() => {
    if (!keypadDigits) {
      setCashTenderedCents(totalDueWithTipCents);
    } else {
      const parsed = parseInt(keypadDigits, 10);
      setCashTenderedCents(isNaN(parsed) ? 0 : parsed);
    }
  }, [totalDueWithTipCents, keypadDigits]);

  if (!liveOrder || !totals) return null;

  const activeLines = liveOrder.lines.filter((l) => l.status !== 'REMOVED');

  const cashCalc = calculateCashChange(
    totalDueWithTipCents,
    cashTenderedCents
  );

  const next5 = Math.ceil(totalDueWithTipCents / 500) * 500;
  const next10 = Math.ceil(totalDueWithTipCents / 1000) * 1000;
  const next20 = Math.max(2000, Math.ceil(totalDueWithTipCents / 2000) * 2000);
  const quickCashAmounts = Array.from(
    new Set([totalDueWithTipCents, next5, next10, next20])
  ).sort((a, b) => a - b);

  const handleApplyEvenSplit = async (ways: number) => {
    setEvenWays(ways);
    const totalToSplit =
      totals.paidPrincipalCents > 0
        ? totals.remainingDueCents
        : totals.subtotalCents + totals.taxCents;
    const payers = buildEvenSplit(totalToSplit, ways);
    await api.configureOrderSplit(liveOrder.id, {
      mode: 'EVEN',
      wayCount: ways,
      payers,
    });
  };

  const handleApplyItemSplit = async (
    nextMap: Record<string, number>
  ) => {
    setItemPayerMap(nextMap);
    const payer1Lines: OrderLineId[] = [];
    const payer2Lines: OrderLineId[] = [];
    for (const line of activeLines) {
      const pIdx = nextMap[line.id] || 1;
      if (pIdx === 2) {
        payer2Lines.push(line.id);
      } else {
        payer1Lines.push(line.id);
      }
    }
    const payers = buildItemSplit(
      activeLines,
      [
        { label: 'Payer 1', lineIds: payer1Lines },
        { label: 'Payer 2', lineIds: payer2Lines },
      ],
      state.config.defaultTaxRateBasisPoints
    );
    await api.configureOrderSplit(liveOrder.id, {
      mode: 'BY_ITEM',
      wayCount: 2,
      payers,
    });
  };

  const handleClearSplit = async () => {
    setSplitTab('FULL');
    await api.configureOrderSplit(liveOrder.id, undefined);
  };

  const handleTakePayment = async () => {
    if (isSubmitting) return;
    setPaymentError(null);

    if (method === 'CASH' && !cashCalc.valid) {
      setPaymentError(cashCalc.error || 'Cash tendered is below amount due.');
      return;
    }

    setIsSubmitting(true);
    const idempotencyKey = `pay-${liveOrder.id}-${
      nextUnpaidPayer ? `payer-${nextUnpaidPayer.payerIndex}` : 'full'
    }-${totals.paidPrincipalCents}`;

    const res = await api.takePayment({
      orderId: liveOrder.id,
      method,
      amountCents: principalDueForCurrentLeg,
      tipCents,
      tenderedCents:
        method === 'CASH' ? cashTenderedCents : totalDueWithTipCents,
      idempotencyKey,
      simulateDecline,
      payerIndex: nextUnpaidPayer?.payerIndex,
      payerLabel: nextUnpaidPayer?.label,
    });

    setIsSubmitting(false);

    if (!res.ok || !res.data) {
      setPaymentError(res.error || 'Payment failed.');
      return;
    }

    setKeypadDigits('');
    setKeypadOpen(false);
    setTipMode('0');

    if (res.data.remainingDueCents === 0) {
      const tableLabel = liveOrder.tableId
        ? state.tables.find((t) => t.id === liveOrder.tableId)?.label
        : undefined;
      setCompletedReceipt({
        orderNumber: liveOrder.orderNumber,
        type: liveOrder.type,
        tableLabel,
        customerName: liveOrder.customerName,
        lines: activeLines,
        subtotalCents: totals.subtotalCents,
        taxCents: totals.taxCents,
        paidCents: totals.subtotalCents + totals.taxCents,
        tipCents: totals.paidTipCents + tipCents,
        changeDueCents: res.data.changeDueCents,
        method,
      });
    }
  };

  const methodLabel =
    method === 'CASH' ? 'Cash' : method === 'CARD' ? 'Card' : 'Wallet';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      fullHeightOnMobile
      title={
        completedReceipt
          ? `Receipt · Order #${completedReceipt.orderNumber}`
          : `Payment · Order #${liveOrder.orderNumber}`
      }
      subtitle="Demo payment, nothing is charged"
      dataExplain="split-payment-tracker"
      footer={
        completedReceipt ? (
          <div className="flex items-center justify-between gap-3">
            <Button
              variant="secondary"
              size="touch"
              onClick={() => {
                onPaymentComplete(liveOrder.id);
              }}
            >
              Close
            </Button>
            <Button
              variant="primary"
              size="touch"
              onClick={() => {
                onPaymentComplete(liveOrder.id);
              }}
              className="flex-1 min-h-[60px]"
            >
              New order
            </Button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {paymentError && (
              <p
                role="alert"
                className="text-[13px] font-medium text-[var(--danger)] bg-[var(--surface-2)] p-3 rounded-[14px]"
              >
                {paymentError}
              </p>
            )}
            <Button
              variant="primary"
              size="touch"
              onClick={handleTakePayment}
              disabled={
                isSubmitting ||
                principalDueForCurrentLeg <= 0 ||
                (method === 'CASH' && !cashCalc.valid)
              }
              disabledReason={
                method === 'CASH' && !cashCalc.valid
                  ? cashCalc.error
                  : undefined
              }
              className="w-full min-h-[60px] text-[16px]"
            >
              {nextUnpaidPayer
                ? `Charge ${nextUnpaidPayer.label} (${methodLabel}) · ${formatCents(
                    totalDueWithTipCents
                  )}`
                : `Complete ${methodLabel} payment · ${formatCents(
                    totalDueWithTipCents
                  )}`}
            </Button>
          </div>
        )
      }
    >
      {completedReceipt ? (
        <div className="space-y-5">
          <div className="rounded-[20px] bg-[var(--raised)] alba-e1 p-6 text-center space-y-2">
            <Marker kind="ready" label="Payment recorded to active shift" />
            <h3 className="font-display font-semibold text-2xl text-[var(--ink)]">
              Order <span className="font-mono">#{completedReceipt.orderNumber}</span> paid
            </h3>
            {completedReceipt.changeDueCents > 0 && (
              <div className="pt-2">
                <span className="text-[13px] text-[var(--muted)] block">
                  Change due to customer
                </span>
                <Numeral
                  value={completedReceipt.changeDueCents}
                  isCents
                  className="font-display font-semibold text-4xl text-[var(--brand)]"
                />
              </div>
            )}
          </div>

          <div className="rounded-[20px] bg-[var(--raised)] alba-e1 p-6 text-[14px] space-y-3.5">
            <div className="text-center border-b border-[var(--line)] pb-3.5 space-y-1">
              <div className="font-display font-semibold text-lg text-[var(--ink)]">
                {state.config.brandName}
              </div>
              <div className="text-[13px] text-[var(--muted)]">
                {state.config.locationName}
              </div>
              <div className="text-[13px] text-[var(--warn)] pt-1">
                Simulated, nothing is printed
              </div>
            </div>

            <div className="flex justify-between text-[13px] text-[var(--ink-2)]">
              <span>
                Order <span className="font-mono font-semibold">#{completedReceipt.orderNumber}</span>
              </span>
              <span>
                {completedReceipt.type === 'DINE_IN'
                  ? completedReceipt.tableLabel || 'Dine In'
                  : `Take Away · ${completedReceipt.customerName || 'Guest'}`}
              </span>
            </div>

            <div className="border-t border-b border-[var(--line)] py-3 space-y-2">
              {completedReceipt.lines.map((line) => (
                <div key={line.id} className="space-y-0.5">
                  <div className="flex justify-between font-medium text-[var(--ink)]">
                    <span>
                      {line.qty}× {line.snapshotName}
                    </span>
                    <span className="tabular-nums">
                      {formatCents(line.unitPriceCents * line.qty)}
                    </span>
                  </div>
                  {line.selectedOptions.length > 0 && (
                    <div className="text-[13px] text-[var(--muted)] pl-4">
                      {line.selectedOptions.map((o) => o.name).join(', ')}
                    </div>
                  )}
                  {line.allergyFlag !== 'None' && (
                    <div className="text-[13px] font-medium text-[var(--danger)] pl-4">
                      Allergy: {line.allergyFlag}
                      {line.allergyOtherText
                        ? ` (${line.allergyOtherText})`
                        : ''}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-1.5 text-[14px]">
              <div className="flex justify-between text-[var(--ink-2)]">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatCents(completedReceipt.subtotalCents)}</span>
              </div>
              <div className="flex justify-between text-[var(--ink-2)]">
                <span>Tax (8%)</span>
                <span className="tabular-nums">{formatCents(completedReceipt.taxCents)}</span>
              </div>
              <div className="flex justify-between text-[var(--ink-2)]">
                <span>Tip</span>
                <span className="tabular-nums">{formatCents(completedReceipt.tipCents)}</span>
              </div>
              <div className="flex justify-between font-display font-semibold text-base text-[var(--ink)] pt-2 border-t border-[var(--line)]">
                <span>Total paid ({completedReceipt.method === 'CASH' ? 'Cash' : completedReceipt.method === 'CARD' ? 'Card' : 'Wallet'})</span>
                <span className="tabular-nums">
                  {formatCents(
                    completedReceipt.paidCents + completedReceipt.tipCents
                  )}
                </span>
              </div>
              {completedReceipt.changeDueCents > 0 && (
                <div className="flex justify-between text-[var(--brand)] font-semibold">
                  <span>Change given</span>
                  <span className="tabular-nums">{formatCents(completedReceipt.changeDueCents)}</span>
                </div>
              )}
            </div>

            <div className="pt-3 flex items-center justify-between gap-2.5 border-t border-[var(--line)]">
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setInertFeedback(
                    'Simulated thermal printer: nothing is physically printed in the demo.'
                  )
                }
              >
                Print receipt
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setInertFeedback(
                    'Simulated email receipt: no external email is sent in the demo.'
                  )
                }
              >
                Email receipt
              </Button>
            </div>
            {inertFeedback && (
              <p className="text-[13px] text-[var(--muted)] text-center">
                {inertFeedback}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Amount Due Hero */}
          <div className="rounded-[20px] bg-[var(--raised)] alba-e1 p-5 flex items-baseline justify-between gap-4">
            <div>
              <span className="text-[13px] text-[var(--muted)] block">
                {nextUnpaidPayer
                  ? `${nextUnpaidPayer.label} balance due`
                  : 'Amount due'}
              </span>
              <Numeral
                value={totalDueWithTipCents}
                isCents
                className="font-display font-semibold text-3xl text-[var(--ink)]"
              />
              {tipCents > 0 && (
                <span className="text-[13px] text-[var(--ink-2)] block mt-0.5">
                  Includes {formatCents(tipCents)} tip
                </span>
              )}
            </div>
            <div className="text-right text-[13px] text-[var(--muted)] space-y-0.5 tabular-nums">
              <div>Order total: {formatCents(totals.subtotalCents + totals.taxCents)}</div>
              {totals.paidPrincipalCents > 0 && (
                <div className="text-[var(--ok)] font-medium">
                  Paid so far: {formatCents(totals.paidPrincipalCents)}
                </div>
              )}
            </div>
          </div>

          {/* 1. Payment Method Selection (Cash, Card, Wallet) */}
          <div className="space-y-2.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)] block">
              Payment method
            </span>
            <div className="grid grid-cols-3 gap-2.5">
              {(['CASH', 'CARD', 'WALLET'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setMethod(m);
                    setKeypadOpen(false);
                  }}
                  className={`min-h-[54px] rounded-[14px] font-display font-semibold text-[15px] cursor-pointer transition-colors ${
                    method === m
                      ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                      : 'bg-[var(--raised)] text-[var(--ink)] alba-e1 hover:bg-[var(--surface-2)]'
                  }`}
                >
                  {m === 'CASH' ? 'Cash' : m === 'CARD' ? 'Card' : 'Wallet'}
                </button>
              ))}
            </div>
          </div>

          {/* 2. Tip Preset Row (No tip preselected) */}
          <div className="space-y-2.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)] block">
              Tip
            </span>
            <div className="grid grid-cols-5 gap-2">
              {(
                [
                  { id: '0', label: 'No tip' },
                  { id: '10', label: '10%' },
                  { id: '15', label: '15%' },
                  { id: '20', label: '20%' },
                  { id: 'CUSTOM', label: 'Custom' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTipMode(t.id)}
                  className={`min-h-[46px] rounded-[14px] text-[13px] font-medium cursor-pointer transition-colors ${
                    tipMode === t.id
                      ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                      : 'bg-[var(--raised)] text-[var(--ink)] alba-e1 hover:bg-[var(--surface-2)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {tipMode === 'CUSTOM' && (
              <div className="pt-1">
                <label className="text-[13px] text-[var(--ink-2)] block mb-1">
                  Custom tip ($ USD)
                </label>
                <input
                  type="number"
                  step="0.50"
                  min="0"
                  value={customTipDollars}
                  onChange={(e) => setCustomTipDollars(e.target.value)}
                  className="w-full min-h-[46px] px-4 rounded-[14px] bg-[var(--raised)] alba-e1 text-[15px] tabular-nums"
                />
              </div>
            )}
          </div>

          {/* 3A. Cash Tendered (Exact + Quick Presets first; 12-key keypad collapsed under Other amount) */}
          {method === 'CASH' && (
            <div className="rounded-[20px] bg-[var(--raised)] alba-e1 p-5 space-y-4">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <span className="text-[13px] text-[var(--muted)] block">
                    Cash given
                  </span>
                  <span className="font-display font-semibold text-2xl text-[var(--ink)] tabular-nums">
                    {formatCents(cashTenderedCents)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[13px] text-[var(--muted)] block">
                    Change due
                  </span>
                  <span
                    className={`font-display font-semibold text-2xl tabular-nums ${
                      cashCalc.valid
                        ? 'text-[var(--brand)]'
                        : 'text-[var(--danger)]'
                    }`}
                  >
                    {cashCalc.valid
                      ? formatCents(cashCalc.changeDueCents)
                      : '$0.00'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {quickCashAmounts.map((amt, idx) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setKeypadDigits('');
                      setCashTenderedCents(amt);
                    }}
                    className={`min-h-[44px] px-4 py-2 rounded-full text-[13px] font-medium tabular-nums cursor-pointer transition-colors ${
                      cashTenderedCents === amt && !keypadDigits
                        ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                        : 'bg-[var(--surface-2)] text-[var(--ink)] hover:bg-[var(--brand-soft)]'
                    }`}
                  >
                    {idx === 0
                      ? `Exact (${formatCents(amt)})`
                      : formatCents(amt)}
                  </button>
                ))}
                <button
                  type="button"
                  aria-expanded={keypadOpen}
                  onClick={() => setKeypadOpen((prev) => !prev)}
                  className={`min-h-[44px] px-4 py-2 rounded-full text-[13px] font-medium cursor-pointer transition-colors ${
                    keypadOpen || Boolean(keypadDigits)
                      ? 'bg-[var(--brand-soft)] text-[var(--brand)] shadow-[inset_0_0_0_1.5px_var(--brand)]'
                      : 'bg-[var(--surface-2)] text-[var(--ink)] hover:bg-[var(--brand-soft)]'
                  }`}
                >
                  {keypadOpen ? 'Hide keypad' : 'Other amount'}
                </button>
              </div>

              {keypadOpen && (
                <div className="grid grid-cols-3 gap-2 pt-1">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'].map(
                    (key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          if (key === '⌫') {
                            setKeypadDigits((prev) => prev.slice(0, -1));
                          } else {
                            setKeypadDigits((prev) =>
                              (prev + key).replace(/^0+/, '').slice(0, 7)
                            );
                          }
                        }}
                        className="min-h-[52px] rounded-[14px] bg-[var(--surface)] hover:bg-[var(--surface-2)] font-display font-semibold text-base text-[var(--ink)] cursor-pointer transition-colors"
                      >
                        {key}
                      </button>
                    )
                  )}
                </div>
              )}

              {!cashCalc.valid && (
                <p
                  role="alert"
                  className="text-[13px] font-medium text-[var(--danger)]"
                >
                  {cashCalc.error}
                </p>
              )}
            </div>
          )}

          {/* 3B. Card / Wallet Terminal Simulation */}
          {(method === 'CARD' || method === 'WALLET') && (
            <div className="rounded-[20px] bg-[var(--raised)] alba-e1 p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-display font-semibold text-[15px] text-[var(--ink)]">
                    Reader ready ({methodLabel})
                  </div>
                  <div className="text-[13px] text-[var(--muted)]">
                    Demo payment, nothing is charged
                  </div>
                </div>
                <Marker kind="available" label="Connected" />
              </div>

              <label className="flex items-center justify-between gap-3 pt-2.5 border-t border-[var(--line)] cursor-pointer">
                <span className="text-[13px] text-[var(--ink-2)]">
                  Simulate card decline (test retry)
                </span>
                <input
                  type="checkbox"
                  checked={simulateDecline}
                  onChange={(e) => setSimulateDecline(e.target.checked)}
                  className="w-5 h-5 accent-[var(--danger)] cursor-pointer"
                />
              </label>
            </div>
          )}

          {/* 4. Split Bill (collapsed by default unless split already started) */}
          <div className="rounded-[20px] bg-[var(--surface-2)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-expanded={splitExpanded}
                onClick={() => setSplitExpanded((prev) => !prev)}
                className="flex items-center gap-2 text-[14px] font-medium text-[var(--ink)] cursor-pointer min-h-[38px]"
              >
                <span>Split bill</span>
                {splitTab !== 'FULL' && (
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] text-[13px] font-semibold">
                    {splitTab === 'EVEN' ? `${evenWays} ways` : 'By item'}
                  </span>
                )}
              </button>
              <div className="flex items-center gap-3">
                {splitTab !== 'FULL' && (
                  <button
                    type="button"
                    onClick={handleClearSplit}
                    className="text-[13px] text-[var(--ink-2)] underline underline-offset-4 cursor-pointer"
                  >
                    Single payer
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSplitExpanded((prev) => !prev)}
                  className="text-[13px] font-medium text-[var(--brand)] cursor-pointer"
                >
                  {splitExpanded ? 'Hide' : 'Split'}
                </button>
              </div>
            </div>

            {splitExpanded && (
              <div className="space-y-3 pt-1">
                <Tabs
                  ariaLabel="Split bill mode"
                  activeId={splitTab}
                  onChange={(tab) => {
                    if (tab === 'FULL') {
                      handleClearSplit();
                    } else if (tab === 'EVEN') {
                      setSplitTab('EVEN');
                      handleApplyEvenSplit(evenWays);
                    } else {
                      setSplitTab('BY_ITEM');
                      const initialMap: Record<string, number> = {};
                      activeLines.forEach((l, idx) => {
                        initialMap[l.id] = idx % 2 === 0 ? 1 : 2;
                      });
                      handleApplyItemSplit(initialMap);
                    }
                  }}
                  options={[
                    { id: 'FULL', label: 'Single payer' },
                    { id: 'EVEN', label: 'Split evenly' },
                    { id: 'BY_ITEM', label: 'Split by items' },
                  ]}
                />

                {splitTab === 'EVEN' && (
                  <div className="p-4 rounded-[20px] bg-[var(--raised)] alba-e1 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] text-[var(--ink-2)]">
                        Number of ways (2–6)
                      </span>
                      <div className="flex gap-1.5">
                        {[2, 3, 4, 5, 6].map((w) => (
                          <button
                            key={w}
                            type="button"
                            onClick={() => handleApplyEvenSplit(w)}
                            className={`w-10 h-10 rounded-full text-[14px] font-medium cursor-pointer transition-colors ${
                              evenWays === w
                                ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                                : 'bg-[var(--surface-2)] text-[var(--ink)] hover:bg-[var(--brand-soft)]'
                            }`}
                          >
                            {w}
                          </button>
                        ))}
                      </div>
                    </div>
                    {splitState && (
                      <div className="divide-y divide-[var(--line)] text-[14px]">
                        {splitState.payers.map((p) => (
                          <div
                            key={p.payerIndex}
                            className="py-2 flex items-center justify-between"
                          >
                            <span className="font-medium">{p.label}</span>
                            <div className="flex items-center gap-2.5">
                              <span className="font-display font-semibold tabular-nums">
                                {formatCents(p.amountCents)}
                              </span>
                              <Marker
                                kind={p.paid ? 'ready' : 'in-progress'}
                                label={p.paid ? 'Paid' : 'Waiting'}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {splitTab === 'BY_ITEM' && (
                  <div className="p-4 rounded-[20px] bg-[var(--raised)] alba-e1 space-y-3">
                    <p className="text-[13px] text-[var(--muted)]">
                      Assign each item to Payer 1 or Payer 2:
                    </p>
                    <div className="space-y-2">
                      {activeLines.map((line) => {
                        const assignedPayer = itemPayerMap[line.id] || 1;
                        return (
                          <div
                            key={line.id}
                            className="flex items-center justify-between gap-2 text-[14px] py-1"
                          >
                            <span className="truncate">
                              {line.qty}× {line.snapshotName} (
                              {formatCents(line.unitPriceCents * line.qty)})
                            </span>
                            <div className="flex gap-1.5 shrink-0">
                              {[1, 2].map((pNum) => (
                                <button
                                  key={pNum}
                                  type="button"
                                  onClick={() => {
                                    const next = {
                                      ...itemPayerMap,
                                      [line.id]: pNum,
                                    };
                                    handleApplyItemSplit(next);
                                  }}
                                  className={`px-3 py-1.5 rounded-full text-[13px] font-medium cursor-pointer transition-colors ${
                                    assignedPayer === pNum
                                      ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                                      : 'bg-[var(--surface-2)] text-[var(--ink)]'
                                  }`}
                                >
                                  Payer {pNum}
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {splitState && (
                      <div className="divide-y divide-[var(--line)] text-[14px] pt-2 border-t border-[var(--line)]">
                        {splitState.payers.map((p) => (
                          <div
                            key={p.payerIndex}
                            className="py-2 flex items-center justify-between"
                          >
                            <span className="font-medium">
                              {p.label} (incl. tax)
                            </span>
                            <div className="flex items-center gap-2.5">
                              <span className="font-display font-semibold tabular-nums">
                                {formatCents(p.amountCents)}
                              </span>
                              <Marker
                                kind={p.paid ? 'ready' : 'in-progress'}
                                label={p.paid ? 'Paid' : 'Waiting'}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
};
