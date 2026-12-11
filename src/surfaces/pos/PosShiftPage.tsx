import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Field } from '../../components/Field';
import { Marker } from '../../components/Marker';
import { Numeral } from '../../components/Numeral';
import { Stepper } from '../../components/Stepper';
import { SurfaceShell } from '../../components/SurfaceShell';
import { api, selectors, useAlbaState } from '../../data/api';
import { CashDenominations } from '../../domain/types';
import {
  describeCashDiscrepancy,
  formatCents,
  sumDenominationsCents,
} from '../../logic/pricing';
import { ShiftGateView } from './ShiftGateView';

const DENOM_ROWS: {
  key: keyof CashDenominations;
  label: string;
  unitCents: number;
}[] = [
  { key: 'bills100', label: '$100 bill', unitCents: 10000 },
  { key: 'bills50', label: '$50 bill', unitCents: 5000 },
  { key: 'bills20', label: '$20 bill', unitCents: 2000 },
  { key: 'bills10', label: '$10 bill', unitCents: 1000 },
  { key: 'bills5', label: '$5 bill', unitCents: 500 },
  { key: 'bills1', label: '$1 bill', unitCents: 100 },
  { key: 'coins25', label: '25¢ quarter', unitCents: 25 },
  { key: 'coins10', label: '10¢ dime', unitCents: 10 },
  { key: 'coins5', label: '5¢ nickel', unitCents: 5 },
  { key: 'coins1', label: '1¢ penny', unitCents: 1 },
];

function buildDenominationsForTargetCents(targetCents: number): CashDenominations {
  let rem = Math.max(0, Math.round(targetCents));
  const bills50 = Math.min(1, Math.floor(rem / 5000));
  rem -= bills50 * 5000;
  const bills20 = Math.floor(rem / 2000);
  rem -= bills20 * 2000;
  const bills10 = Math.floor(rem / 1000);
  rem -= bills10 * 1000;
  const bills5 = Math.floor(rem / 500);
  rem -= bills5 * 500;
  const bills1 = Math.floor(rem / 100);
  rem -= bills1 * 100;
  const coins25 = Math.floor(rem / 25);
  rem -= coins25 * 25;
  const coins10 = Math.floor(rem / 10);
  rem -= coins10 * 10;
  const coins5 = Math.floor(rem / 5);
  rem -= coins5 * 5;
  const coins1 = rem;

  return {
    bills100: 0,
    bills50,
    bills20,
    bills10,
    bills5,
    bills1,
    coins25,
    coins10,
    coins5,
    coins1,
  };
}

/**
 * #/pos/shift — Shift Summary, Cash Reconciliation, Open-Order Blocker & Close Shift.
 */
export const PosShiftPage: React.FC = () => {
  const state = useAlbaState();
  const navigate = useNavigate();

  const activeShift = selectors.selectActiveShift(state);
  const metrics = selectors.selectActiveShiftMetrics(state);

  const [denoms, setDenoms] = useState<CashDenominations>(() =>
    buildDenominationsForTargetCents(metrics?.expectedCashCents || 26100)
  );
  const [closeNote, setCloseNote] = useState('');
  const [closeError, setCloseError] = useState<string | null>(null);
  const [denomsExpanded, setDenomsExpanded] = useState(false);

  useEffect(() => {
    if (metrics) {
      setDenoms(buildDenominationsForTargetCents(metrics.expectedCashCents));
    }
  }, [metrics?.expectedCashCents]);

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

  if (!activeShift || !metrics) {
    return (
      <SurfaceShell
        surface="pos"
        allowedRoles={['CASHIER', 'MANAGER']}
        navItems={posNavItems}
      >
        <ShiftGateView />
      </SurfaceShell>
    );
  }

  const countedCashCents = sumDenominationsCents(denoms);
  const discrepancy = describeCashDiscrepancy(
    metrics.expectedCashCents,
    countedCashCents
  );
  const requiresNote =
    Math.abs(discrepancy.differenceCents) >
    state.config.shiftDiscrepancyNoteThresholdCents;

  const hasBlockingOpenOrders = metrics.openOrdersBlockingClose.length > 0;

  const handleCloseShift = async () => {
    setCloseError(null);
    const res = await api.closeShift({
      countedCashCents,
      denominations: denoms,
      closeNote,
    });
    if (!res.ok) {
      setCloseError(res.error || 'Could not close shift.');
      return;
    }
    navigate('/pos');
  };

  const handleResolveAllOpenOrdersForDemo = async () => {
    for (const ord of metrics.openOrdersBlockingClose) {
      const ordTickets = selectors.selectOrderTickets(state, ord.id);
      for (const t of ordTickets) {
        if (t.status !== 'DONE') {
          await api.completeTicket(t.id);
        }
      }
      const ordTotals = selectors.selectOrderTotals(api.getState(), ord.id);
      if (ordTotals.remainingDueCents > 0) {
        await api.takePayment({
          orderId: ord.id,
          method: 'CARD',
          amountCents: ordTotals.remainingDueCents,
          tipCents: 0,
          idempotencyKey: `close-resolve-${ord.id}`,
        });
      }
      await api.markServed(ord.id);
    }
  };

  return (
    <SurfaceShell
      surface="pos"
      allowedRoles={['CASHIER', 'MANAGER']}
      navItems={posNavItems}
    >
      <div
        className="max-w-6xl w-full mx-auto px-6 py-6 space-y-6"
        data-explain="shift-close-difference"
      >
        {/* Shift Header & Expected Cash Hero */}
        <div className="flex flex-wrap items-baseline justify-between gap-4 rounded-[28px] bg-[var(--raised)] alba-e1 p-6">
          <div>
            <p className="text-[13px] font-medium text-[var(--muted)]">
              Active shift · Opened{' '}
              {new Date(activeShift.openedAt).toISOString().slice(11, 16)} by{' '}
              {state.staff.find((s) => s.id === activeShift.staffId)?.name ||
                'Cashier'}
            </p>
            <h1 className="font-display font-semibold text-2xl sm:text-3xl text-[var(--ink)] mt-1">
              Shift summary & drawer reconciliation
            </h1>
          </div>

          <div className="text-right">
            <span className="text-[13px] text-[var(--muted)] block">
              Expected cash in drawer
            </span>
            <Numeral
              value={metrics.expectedCashCents}
              isCents
              className="font-display font-semibold text-3xl sm:text-4xl text-[var(--ink)]"
            />
          </div>
        </div>

        {/* Shift Financial Summary Panel */}
        <section
          aria-label="Shift financial ledger"
          className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-5"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
              Drawer math & shift performance
            </h2>
            <span className="text-[13px] text-[var(--muted)]">
              Tip rule: Cash tips stay in drawer until close; Card/Wallet tips
              settle electronically
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-[var(--line)]">
            <div className="p-4 rounded-[20px] bg-[var(--surface)]">
              <span className="text-[13px] text-[var(--muted)] block">
                Opening float
              </span>
              <Numeral
                value={metrics.openingFloatCents}
                isCents
                className="font-display font-semibold text-2xl text-[var(--ink)]"
              />
            </div>
            <div className="p-4 rounded-[20px] bg-[var(--surface)]">
              <span className="text-[13px] text-[var(--muted)] block">
                Cash sales + cash tips
              </span>
              <Numeral
                value={metrics.cashSalesPrincipalCents + metrics.cashTipsCents}
                isCents
                className="font-display font-semibold text-2xl text-[var(--ink)]"
              />
              <span className="text-[13px] text-[var(--muted)] block mt-0.5">
                Sales {formatCents(metrics.cashSalesPrincipalCents)} · Tips{' '}
                {formatCents(metrics.cashTipsCents)}
              </span>
            </div>
            <div className="p-4 rounded-[20px] bg-[var(--surface)]">
              <span className="text-[13px] text-[var(--muted)] block">
                Card & wallet sales
              </span>
              <Numeral
                value={
                  metrics.cardSalesPrincipalCents +
                  metrics.walletSalesPrincipalCents
                }
                isCents
                className="font-display font-semibold text-2xl text-[var(--ink)]"
              />
              <span className="text-[13px] text-[var(--muted)] block mt-0.5">
                Card/Wallet tips:{' '}
                {formatCents(metrics.cardTipsCents + metrics.walletTipsCents)}
              </span>
            </div>
            <div className="p-4 rounded-[20px] bg-[var(--surface)]">
              <span className="text-[13px] text-[var(--muted)] block">
                Approved refunds
              </span>
              <Numeral
                value={
                  metrics.approvedCashRefundsCents +
                  metrics.approvedNonCashRefundsCents
                }
                isCents
                className="font-display font-semibold text-2xl text-[var(--danger)]"
              />
              {metrics.pendingRefundsCents > 0 && (
                <span className="text-[13px] text-[var(--warn)] block mt-0.5">
                  Pending approval: {formatCents(metrics.pendingRefundsCents)}
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 pt-3 border-t border-[var(--line)] text-[13px]">
            <div>
              <span className="text-[var(--muted)] block">Orders this shift</span>
              <Numeral
                value={metrics.orderCount}
                className="font-display font-semibold text-lg text-[var(--ink)]"
              />
            </div>
            <div>
              <span className="text-[var(--muted)] block">Average ticket</span>
              <Numeral
                value={metrics.averageTicketCents}
                isCents
                className="font-display font-semibold text-lg text-[var(--ink)]"
              />
            </div>
            <div>
              <span className="text-[var(--muted)] block">
                Average prep time
              </span>
              <Numeral
                value={metrics.averagePrepSeconds}
                suffix=" sec"
                className="font-display font-semibold text-lg text-[var(--ink)]"
              />
            </div>
          </div>
        </section>

        {/* Close Shift Section */}
        {hasBlockingOpenOrders ? (
          <section
            aria-label="Open orders blocking shift close"
            className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <Marker
                  kind="in-progress"
                  label={`Close shift blocked · ${metrics.openOrdersBlockingClose.length} open order(s) remain`}
                />
                <h2 className="font-display font-semibold text-xl text-[var(--ink)] mt-1">
                  Resolve open orders before counting the drawer
                </h2>
                <p className="text-[14px] text-[var(--ink-2)]">
                  Every sent or preparing order must be marked served and paid
                  (or voided) before closing the shift.
                </p>
              </div>
              <Button
                variant="tonal"
                size="sm"
                onClick={handleResolveAllOpenOrdersForDemo}
              >
                Complete & settle all open orders (Demo shortcut)
              </Button>
            </div>

            <div className="divide-y divide-[var(--line)] border-t border-[var(--line)]">
              {metrics.openOrdersBlockingClose.map((ord) => {
                const ordTotals = selectors.selectOrderTotals(state, ord.id);
                return (
                  <div
                    key={ord.id}
                    className="py-3 flex items-center justify-between gap-3 text-[15px]"
                  >
                    <div>
                      <span className="font-mono font-semibold">
                        #{ord.orderNumber}
                      </span>{' '}
                      <span>
                        · {ord.customerName || 'Guest'} ({ord.status})
                      </span>
                      {ordTotals.remainingDueCents > 0 && (
                        <span className="text-[13px] text-[var(--warn)] ml-2">
                          Unpaid {formatCents(ordTotals.remainingDueCents)}
                        </span>
                      )}
                    </div>
                    <Link
                      to={`/pos/order/${ord.id}`}
                      className="text-[13px] font-medium text-[var(--brand)] underline underline-offset-4"
                    >
                      Open Order <span className="font-mono">#{ord.orderNumber}</span> →
                    </Link>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <section
            aria-label="Closing cash count by denomination"
            className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[var(--line)] pb-4">
              <div>
                <Marker
                  kind="ready"
                  label="0 open orders · Ready to count & close"
                />
                <h2 className="font-display font-semibold text-xl text-[var(--ink)] mt-1">
                  Count closing cash by denomination
                </h2>
              </div>

              <div className="flex items-center gap-6">
                <div className="text-right">
                  <span className="text-[13px] text-[var(--muted)] block">
                    Counted cash
                  </span>
                  <Numeral
                    value={countedCashCents}
                    isCents
                    className="font-display font-semibold text-2xl text-[var(--ink)]"
                  />
                </div>
                <div className="text-right">
                  <span className="text-[13px] text-[var(--muted)] block">
                    Reconciliation difference
                  </span>
                  <span className="font-display font-semibold text-[15px] text-[var(--ink)]">
                    {discrepancy.neutralDescription}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDenomsExpanded((prev) => !prev)}
                aria-expanded={denomsExpanded}
              >
                {denomsExpanded ? 'Hide bills & coins' : 'Adjust bills & coins'}
              </Button>
              {countedCashCents !== metrics.expectedCashCents && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setDenoms(
                      buildDenominationsForTargetCents(metrics.expectedCashCents)
                    )
                  }
                >
                  Match expected ({formatCents(metrics.expectedCashCents)})
                </Button>
              )}
            </div>

            {denomsExpanded && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {DENOM_ROWS.map((item) => {
                  const count = denoms[item.key];
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 px-4 py-3 rounded-[20px] bg-[var(--surface)]"
                    >
                      <div>
                        <div className="text-[15px] font-medium text-[var(--ink)]">
                          {item.label}
                        </div>
                        <div className="text-[13px] text-[var(--muted)] tabular-nums">
                          {formatCents(count * item.unitCents)}
                        </div>
                      </div>
                      <Stepper
                        value={count}
                        min={0}
                        max={300}
                        label={item.label}
                        onChange={(next) =>
                          setDenoms((prev) => ({ ...prev, [item.key]: next }))
                        }
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {/* Neutral Discrepancy Callout & Required Note when > $5.00 */}
            <div className="p-5 rounded-[20px] bg-[var(--surface)] space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Marker
                  kind={
                    discrepancy.status === 'EXACT' ? 'available' : 'in-progress'
                  }
                  label={discrepancy.neutralDescription}
                />
                <span className="text-[13px] text-[var(--muted)] tabular-nums">
                  Expected {formatCents(metrics.expectedCashCents)} vs Counted{' '}
                  {formatCents(countedCashCents)}
                </span>
              </div>

              <Field
                label={
                  requiresNote
                    ? 'Reconciliation note (Required when difference exceeds $5.00)'
                    : 'Reconciliation note (Optional)'
                }
                placeholder="Record any drawer context for the shift report…"
                value={closeNote}
                onChange={(e) => setCloseNote(e.target.value)}
                error={
                  requiresNote && !closeNote.trim()
                    ? 'Please enter a note explaining the difference over $5.00 before closing.'
                    : undefined
                }
              />
            </div>

            {closeError && (
              <p
                role="alert"
                className="text-[13px] font-medium text-[var(--danger)]"
              >
                {closeError}
              </p>
            )}

            <div className="flex items-center justify-end">
              <Button
                variant="primary"
                size="touch"
                disabled={requiresNote && !closeNote.trim()}
                disabledReason={
                  requiresNote && !closeNote.trim()
                    ? 'A note is required when the difference exceeds $5.00.'
                    : undefined
                }
                onClick={handleCloseShift}
                data-tour="pos-shift-close"
              >
                Close shift & archive report
              </Button>
            </div>
          </section>
        )}
      </div>
    </SurfaceShell>
  );
};
