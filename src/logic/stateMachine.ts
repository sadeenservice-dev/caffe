import {
  Order,
  OrderLine,
  OrderStatus,
  Payment,
  Ticket,
} from '../domain/types';

/**
 * Pure Order State Machine and Line Merge / Table Merge rules.
 * Enforces allowed status transitions and returns clear reasons when a transition is blocked.
 */

export interface TransitionValidation {
  allowed: boolean;
  reason?: string;
}

// explain:start order-state-machine
const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  OPEN: ['SENT', 'READY', 'VOIDED'],
  SENT: ['PREPARING', 'READY', 'VOIDED'],
  PREPARING: ['READY', 'VOIDED'],
  READY: ['SERVED', 'CLOSED', 'PREPARING'],
  SERVED: ['CLOSED', 'PREPARING'],
  CLOSED: [],
  VOIDED: [],
};
// explain:end order-state-machine

export function canTransitionOrderStatus(
  currentStatus: OrderStatus,
  nextStatus: OrderStatus,
  context?: {
    hasActiveLines?: boolean;
    hasCompletedPayments?: boolean;
    isFullyPaid?: boolean;
    hasVoidReason?: boolean;
  }
): TransitionValidation {
  if (currentStatus === nextStatus) return { allowed: true };
  const allowedNext = ALLOWED_TRANSITIONS[currentStatus] || [];
  if (!allowedNext.includes(nextStatus)) {
    return {
      allowed: false,
      reason: `Cannot move order from ${currentStatus} directly to ${nextStatus}.`,
    };
  }

  if (nextStatus === 'SENT') {
    if (context && context.hasActiveLines === false) {
      return {
        allowed: false,
        reason: 'Add at least one item before sending to stations.',
      };
    }
  }

  if (nextStatus === 'VOIDED') {
    if (context?.hasCompletedPayments) {
      return {
        allowed: false,
        reason: 'Paid orders cannot be voided. Request a refund instead.',
      };
    }
    if (context && context.hasVoidReason === false) {
      return {
        allowed: false,
        reason: 'A reason is required to void an order.',
      };
    }
  }

  if (nextStatus === 'CLOSED') {
    if (context && context.isFullyPaid === false) {
      return {
        allowed: false,
        reason: 'Order cannot close while a balance remains unpaid.',
      };
    }
  }

  return { allowed: true };
}

/**
 * Derives the order status from its active station tickets when tickets start or complete.
 */
export function deriveOrderStatusFromTickets(
  order: Pick<Order, 'status'>,
  orderTickets: Pick<Ticket, 'status'>[]
): OrderStatus {
  if (
    order.status === 'VOIDED' ||
    order.status === 'CLOSED' ||
    order.status === 'OPEN'
  ) {
    return order.status;
  }

  if (orderTickets.length === 0) {
    return order.status === 'SENT' ? 'READY' : order.status;
  }

  const allDone = orderTickets.every((t) => t.status === 'DONE');
  if (allDone) {
    return order.status === 'SERVED' ? 'SERVED' : 'READY';
  }

  const anyInProgressOrDone = orderTickets.some(
    (t) => t.status === 'IN_PROGRESS' || t.status === 'DONE'
  );
  if (anyInProgressOrDone) {
    return 'PREPARING';
  }

  return 'SENT';
}

/**
 * Determines whether two unsent order lines are identical and should merge quantities.
 * Identical means: same productId, same set of selected modifier option IDs,
 * same trimmed note, and same allergyFlag.
 */
export function canMergeOrderLines(
  a: Pick<
    OrderLine,
    'productId' | 'selectedOptions' | 'note' | 'allergyFlag' | 'allergyOtherText' | 'status'
  >,
  b: Pick<
    OrderLine,
    'productId' | 'selectedOptions' | 'note' | 'allergyFlag' | 'allergyOtherText' | 'status'
  >
): boolean {
  if (a.status !== 'DRAFT' || b.status !== 'DRAFT') return false;
  if (a.productId !== b.productId) return false;
  if (a.note.trim() !== b.note.trim()) return false;
  if (a.allergyFlag !== b.allergyFlag) return false;
  if ((a.allergyOtherText || '').trim() !== (b.allergyOtherText || '').trim()) {
    return false;
  }

  const aOpts = a.selectedOptions
    .map((o) => o.optionId)
    .slice()
    .sort()
    .join('|');
  const bOpts = b.selectedOptions
    .map((o) => o.optionId)
    .slice()
    .sort()
    .join('|');

  return aOpts === bOpts;
}

/**
 * Pure helper to merge a secondary order (e.g. a customer QR order at a table)
 * into a primary order on the same table. Preserves all lines, notes, and merged IDs.
 */
export function mergeOrdersForTable(
  primary: Order,
  secondary: Order,
  payments: Payment[],
  tickets: Ticket[]
): {
  mergedOrder: Order;
  reassignedPayments: Payment[];
  reassignedTickets: Ticket[];
} {
  if (!primary.tableId || primary.tableId !== secondary.tableId) {
    throw new Error('Can only merge orders assigned to the same table.');
  }
  if (primary.id === secondary.id) {
    throw new Error('Cannot merge an order with itself.');
  }

  const combinedLines: OrderLine[] = [...primary.lines];
  for (const secLine of secondary.lines) {
    const existingDraftIndex = combinedLines.findIndex((l) =>
      canMergeOrderLines(l, secLine)
    );
    if (existingDraftIndex >= 0) {
      const target = combinedLines[existingDraftIndex];
      combinedLines[existingDraftIndex] = {
        ...target,
        qty: target.qty + secLine.qty,
      };
    } else {
      combinedLines.push({ ...secLine });
    }
  }

  const mergedNotes = [primary.notes, secondary.notes]
    .map((n) => n.trim())
    .filter(Boolean)
    .join(' · ');

  const previousMerged = primary.mergedFromIds || [];
  const secMerged = secondary.mergedFromIds || [];
  const mergedFromIds = Array.from(
    new Set([...previousMerged, ...secMerged, secondary.id])
  );

  const reassignedPayments = payments.map((p) =>
    p.orderId === secondary.id ? { ...p, orderId: primary.id } : p
  );

  const reassignedTickets = tickets.map((t) =>
    t.orderId === secondary.id
      ? { ...t, orderId: primary.id, orderNumber: primary.orderNumber }
      : t
  );

  const orderTickets = reassignedTickets.filter((t) => t.orderId === primary.id);
  const nextStatus =
    primary.status === 'OPEN' && secondary.status !== 'OPEN'
      ? deriveOrderStatusFromTickets({ status: 'SENT' }, orderTickets)
      : deriveOrderStatusFromTickets(primary, orderTickets);

  const mergedOrder: Order = {
    ...primary,
    status: nextStatus,
    lines: combinedLines,
    notes: mergedNotes,
    mergedFromIds,
  };

  return {
    mergedOrder,
    reassignedPayments,
    reassignedTickets,
  };
}
