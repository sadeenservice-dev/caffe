import {
  CashDenominations,
  Cents,
  OrderLine,
  OrderLineId,
  Payment,
  Refund,
  SelectedOptionSnapshot,
  Shift,
  SplitPayerAssignment,
} from '../domain/types';

/**
 * Pure pricing, tax, tip, split payment, and shift cash calculations.
 * All arithmetic uses integer cents to prevent floating-point drift.
 */

export function formatCents(cents: Cents, includeSign = false): string {
  const isNegative = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const formatted = `$${dollars}.${rem.toString().padStart(2, '0')}`;
  if (isNegative) return `-${formatted}`;
  if (includeSign && cents > 0) return `+${formatted}`;
  return formatted;
}

export function calculateUnitPriceCents(
  basePriceCents: Cents,
  selectedOptions: Pick<SelectedOptionSnapshot, 'priceDeltaCents'>[]
): Cents {
  const optionsDelta = selectedOptions.reduce(
    (sum, opt) => sum + opt.priceDeltaCents,
    0
  );
  return Math.max(0, basePriceCents + optionsDelta);
}

export function calculateLineTotalCents(line: Pick<OrderLine, 'unitPriceCents' | 'qty' | 'status'>): Cents {
  if (line.status === 'REMOVED') return 0;
  return line.unitPriceCents * line.qty;
}

export interface OrderTotals {
  subtotalCents: Cents;
  taxCents: Cents;
  tipCents: Cents;
  totalCents: Cents;
  paidPrincipalCents: Cents;
  paidTipCents: Cents;
  refundedCents: Cents;
  remainingDueCents: Cents;
}

export function calculateTaxCents(
  subtotalCents: Cents,
  taxRateBasisPoints: number
): Cents {
  // Half-up integer rounding: (subtotal * basisPoints + 5000) / 10000
  return Math.floor((subtotalCents * taxRateBasisPoints + 5000) / 10000);
}

export function calculateTipFromPercentage(
  subtotalOrTotalCents: Cents,
  percent: number
): Cents {
  return Math.round((subtotalOrTotalCents * percent) / 100);
}

export function calculateOrderTotals(
  lines: Pick<OrderLine, 'unitPriceCents' | 'qty' | 'status'>[],
  taxRateBasisPoints: number,
  payments: Pick<Payment, 'amountCents' | 'tipCents' | 'status'>[] = [],
  refunds: Pick<Refund, 'amountCents' | 'status'>[] = [],
  pendingTipCents: Cents = 0
): OrderTotals {
  const activeLines = lines.filter((l) => l.status !== 'REMOVED');
  const subtotalCents = activeLines.reduce(
    (sum, line) => sum + line.unitPriceCents * line.qty,
    0
  );
  const taxCents = calculateTaxCents(subtotalCents, taxRateBasisPoints);
  const completedPayments = payments.filter((p) => p.status === 'COMPLETED');
  const paidPrincipalCents = completedPayments.reduce(
    (sum, p) => sum + p.amountCents,
    0
  );
  const paidTipCents = completedPayments.reduce((sum, p) => sum + p.tipCents, 0);
  const approvedRefunds = refunds.filter((r) => r.status === 'APPROVED');
  const refundedCents = approvedRefunds.reduce(
    (sum, r) => sum + r.amountCents,
    0
  );

  const tipCents = paidTipCents + pendingTipCents;
  const principalTotalCents = subtotalCents + taxCents;
  const totalCents = principalTotalCents + tipCents;
  const remainingDueCents = Math.max(0, principalTotalCents - paidPrincipalCents);

  return {
    subtotalCents,
    taxCents,
    tipCents,
    totalCents,
    paidPrincipalCents,
    paidTipCents,
    refundedCents,
    remainingDueCents,
  };
}

export interface CashChangeResult {
  valid: boolean;
  changeDueCents: Cents;
  shortfallCents: Cents;
  error?: string;
}

export function calculateCashChange(
  amountDueWithTipCents: Cents,
  tenderedCents: Cents
): CashChangeResult {
  if (tenderedCents < amountDueWithTipCents) {
    const shortfall = amountDueWithTipCents - tenderedCents;
    return {
      valid: false,
      changeDueCents: 0,
      shortfallCents: shortfall,
      error: `Cash tendered is ${formatCents(shortfall)} below the amount due (${formatCents(amountDueWithTipCents)}).`,
    };
  }
  return {
    valid: true,
    changeDueCents: tenderedCents - amountDueWithTipCents,
    shortfallCents: 0,
  };
}

/**
 * Splits an order total evenly across `ways` payers (2 to 6).
 * Remainder cents are distributed 1 cent each to the first N payers so
 * the sum of all payer shares equals totalPrincipalCents exactly.
 */
export function buildEvenSplit(
  totalPrincipalCents: Cents,
  ways: number
): SplitPayerAssignment[] {
  const safeWays = Math.max(2, Math.min(6, Math.floor(ways)));
  const baseShare = Math.floor(totalPrincipalCents / safeWays);
  const remainder = totalPrincipalCents - baseShare * safeWays;

  const payers: SplitPayerAssignment[] = [];
  for (let i = 0; i < safeWays; i++) {
    payers.push({
      payerIndex: i + 1,
      label: `Payer ${i + 1}`,
      amountCents: baseShare + (i < remainder ? 1 : 0),
      paid: false,
    });
  }
  return payers;
}

/**
 * Splits an order by assigning specific lines to payers.
 * Tax is allocated proportionally across each payer's subtotal, with any
 * rounding remainder cent assigned to the last payer with items so total tax matches.
 */
export function buildItemSplit(
  lines: OrderLine[],
  assignments: { label: string; lineIds: OrderLineId[] }[],
  taxRateBasisPoints: number
): SplitPayerAssignment[] {
  const activeLines = lines.filter((l) => l.status !== 'REMOVED');
  const fullSubtotal = activeLines.reduce(
    (s, l) => s + l.unitPriceCents * l.qty,
    0
  );
  const fullTax = calculateTaxCents(fullSubtotal, taxRateBasisPoints);

  const rawPayers = assignments.map((a, idx) => {
    const payerLines = activeLines.filter((l) => a.lineIds.includes(l.id));
    const sub = payerLines.reduce((s, l) => s + l.unitPriceCents * l.qty, 0);
    const exactTax =
      fullSubtotal > 0 ? Math.floor((sub * fullTax) / fullSubtotal) : 0;
    return {
      payerIndex: idx + 1,
      label: a.label || `Payer ${idx + 1}`,
      lineIds: a.lineIds,
      subtotal: sub,
      tax: exactTax,
    };
  });

  const allocatedTax = rawPayers.reduce((s, p) => s + p.tax, 0);
  const taxDiff = fullTax - allocatedTax;
  if (taxDiff !== 0) {
    for (let i = rawPayers.length - 1; i >= 0; i--) {
      if (rawPayers[i].subtotal > 0) {
        rawPayers[i].tax += taxDiff;
        break;
      }
    }
  }

  return rawPayers.map((p) => ({
    payerIndex: p.payerIndex,
    label: p.label,
    lineIds: p.lineIds,
    amountCents: p.subtotal + p.tax,
    paid: false,
  }));
}

export function sumDenominationsCents(d: CashDenominations): Cents {
  return (
    d.bills100 * 10000 +
    d.bills50 * 5000 +
    d.bills20 * 2000 +
    d.bills10 * 1000 +
    d.bills5 * 500 +
    d.bills1 * 100 +
    d.coins25 * 25 +
    d.coins10 * 10 +
    d.coins5 * 5 +
    d.coins1 * 1
  );
}

export interface ShiftCashSummary {
  openingFloatCents: Cents;
  cashSalesPrincipalCents: Cents;
  cashTipsCents: Cents;
  cardSalesPrincipalCents: Cents;
  cardTipsCents: Cents;
  walletSalesPrincipalCents: Cents;
  walletTipsCents: Cents;
  totalRevenuePrincipalCents: Cents;
  totalTipsCents: Cents;
  approvedCashRefundsCents: Cents;
  approvedNonCashRefundsCents: Cents;
  pendingRefundsCents: Cents;
  expectedCashCents: Cents;
}

/**
 * Expected Cash Rule:
 * expectedCashCents = openingFloatCents + cashSalesPrincipalCents + cashTipsCents - approvedCashRefundsCents
 * Note: Because changeDueCents = tenderedCents - (amountCents + tipCents),
 * the net cash retained in the drawer from each cash payment equals (amountCents + tipCents).
 * Card and Wallet tips are tracked separately and do not enter the physical cash drawer.
 */
export function calculateShiftCashSummary(
  shift: Pick<Shift, 'id' | 'openingFloatCents'>,
  payments: Payment[],
  refunds: Refund[]
): ShiftCashSummary {
  const shiftPayments = payments.filter(
    (p) => p.shiftId === shift.id && p.status === 'COMPLETED'
  );
  const shiftRefunds = refunds.filter((r) => r.shiftId === shift.id);

  let cashSalesPrincipalCents = 0;
  let cashTipsCents = 0;
  let cardSalesPrincipalCents = 0;
  let cardTipsCents = 0;
  let walletSalesPrincipalCents = 0;
  let walletTipsCents = 0;

  for (const p of shiftPayments) {
    if (p.method === 'CASH') {
      cashSalesPrincipalCents += p.amountCents;
      cashTipsCents += p.tipCents;
    } else if (p.method === 'CARD') {
      cardSalesPrincipalCents += p.amountCents;
      cardTipsCents += p.tipCents;
    } else if (p.method === 'WALLET') {
      walletSalesPrincipalCents += p.amountCents;
      walletTipsCents += p.tipCents;
    }
  }

  let approvedCashRefundsCents = 0;
  let approvedNonCashRefundsCents = 0;
  let pendingRefundsCents = 0;

  for (const r of shiftRefunds) {
    if (r.status === 'APPROVED') {
      if (r.paymentMethod === 'CASH') {
        approvedCashRefundsCents += r.amountCents;
      } else {
        approvedNonCashRefundsCents += r.amountCents;
      }
    } else if (r.status === 'PENDING') {
      pendingRefundsCents += r.amountCents;
    }
  }

// explain:start pricing-and-shift-math
  const totalRevenuePrincipalCents =
    cashSalesPrincipalCents +
    cardSalesPrincipalCents +
    walletSalesPrincipalCents -
    approvedCashRefundsCents -
    approvedNonCashRefundsCents;

  const totalTipsCents = cashTipsCents + cardTipsCents + walletTipsCents;

  const expectedCashCents =
    shift.openingFloatCents +
    cashSalesPrincipalCents +
    cashTipsCents -
    approvedCashRefundsCents;
// explain:end pricing-and-shift-math

  return {
    openingFloatCents: shift.openingFloatCents,
    cashSalesPrincipalCents,
    cashTipsCents,
    cardSalesPrincipalCents,
    cardTipsCents,
    walletSalesPrincipalCents,
    walletTipsCents,
    totalRevenuePrincipalCents,
    totalTipsCents,
    approvedCashRefundsCents,
    approvedNonCashRefundsCents,
    pendingRefundsCents,
    expectedCashCents,
  };
}

export function describeCashDiscrepancy(
  expectedCashCents: Cents,
  countedCashCents: Cents
): { differenceCents: Cents; neutralDescription: string; status: 'EXACT' | 'OVER' | 'UNDER' } {
  const differenceCents = countedCashCents - expectedCashCents;
  if (differenceCents === 0) {
    return {
      differenceCents: 0,
      neutralDescription: 'Counted matches expected exactly',
      status: 'EXACT',
    };
  }
  if (differenceCents < 0) {
    return {
      differenceCents,
      neutralDescription: `Counted is ${formatCents(Math.abs(differenceCents))} under expected`,
      status: 'UNDER',
    };
  }
  return {
    differenceCents,
    neutralDescription: `Counted is ${formatCents(differenceCents)} over expected`,
    status: 'OVER',
  };
}
