import { CAFE_CONFIG, CustomerQrConfig } from '../domain/config';
import {
  Allergen,
  Cents,
  Order,
  PickupSlotOption,
  Product,
  RushStateResult,
  Table,
  TableId,
  Ticket,
  WaitEstimateResult,
} from '../domain/types';

/**
 * Phase 4 Pure Customer QR & Takeaway Engine (`src/logic/customerQr.ts`).
 * - `resolveTableTokenPure`: validates table token or ID, table active status, and café opening hours.
 * - `evaluateQrAntiSpam`: enforces max 3 unpaid QR orders per table and 20-second submission cooldown.
 * - `filterProductsByExcludedAllergens`: filters products against guest allergen exclusions.
 * - `computePickupSlots`: computes takeaway pickup slots from live waitEstimate and rush state.
 * - `buildCustomerOrderStatusSummary`: derives plain-language customer status lines for every order & ticket state.
 */

export interface TableTokenResolution {
  valid: boolean;
  reason?: 'UNKNOWN_TOKEN' | 'INACTIVE_TABLE' | 'CAFE_CLOSED';
  message?: string;
  table?: Table;
  isCafeOpen: boolean;
}

export function isCafeWithinOpeningHours(
  nowMs: number,
  config: CustomerQrConfig = CAFE_CONFIG.customerQr
): boolean {
  const hourUtc = new Date(nowMs).getUTCHours();
  return hourUtc >= config.openingHourUtc && hourUtc < config.closingHourUtc;
}

export function resolveTableTokenPure(
  tableIdOrToken: string,
  tables: Table[],
  nowMs: number,
  config: CustomerQrConfig = CAFE_CONFIG.customerQr
): TableTokenResolution {
  const clean = (tableIdOrToken || '').trim();
  const isOpen = isCafeWithinOpeningHours(nowMs, config);

  if (!clean) {
    return {
      valid: false,
      reason: 'UNKNOWN_TOKEN',
      message: "This table link isn't active. Ask a team member for help.",
      isCafeOpen: isOpen,
    };
  }

  const matched = tables.find(
    (t) =>
      t.id.toLowerCase() === clean.toLowerCase() ||
      t.qrToken.toLowerCase() === clean.toLowerCase()
  );

  if (!matched) {
    return {
      valid: false,
      reason: 'UNKNOWN_TOKEN',
      message: "This table link isn't active. Ask a team member for help.",
      isCafeOpen: isOpen,
    };
  }

  if (matched.isActive === false) {
    return {
      valid: false,
      reason: 'INACTIVE_TABLE',
      message: "This table link isn't active. Ask a team member for help.",
      table: matched,
      isCafeOpen: isOpen,
    };
  }

  if (!isOpen) {
    return {
      valid: false,
      reason: 'CAFE_CLOSED',
      message: `We're currently closed. Ordering is open daily from ${String(
        config.openingHourUtc
      ).padStart(2, '0')}:00 to ${String(config.closingHourUtc).padStart(
        2,
        '0'
      )}:00.`,
      table: matched,
      isCafeOpen: false,
    };
  }

  return {
    valid: true,
    table: matched,
    isCafeOpen: true,
  };
}

export interface AntiSpamEvaluation {
  allowed: boolean;
  reason?: 'MAX_UNPAID_REACHED' | 'COOLDOWN_ACTIVE';
  message?: string;
  unpaidQrCountOnTable: number;
  cooldownRemainingSeconds: number;
}

export function evaluateQrAntiSpam(
  tableId: TableId | undefined,
  openOrders: Order[],
  getOrderRemainingDueCents: (orderId: Order['id']) => Cents,
  lastSubmittedAt: number | undefined,
  nowMs: number,
  config: CustomerQrConfig = CAFE_CONFIG.customerQr
): AntiSpamEvaluation {
  // 1. Check 20-second cooldown between submissions
  if (lastSubmittedAt !== undefined) {
    const elapsedSec = Math.floor((nowMs - lastSubmittedAt) / 1000);
    if (elapsedSec >= 0 && elapsedSec < config.submissionCooldownSeconds) {
      const remaining = config.submissionCooldownSeconds - elapsedSec;
      return {
        allowed: false,
        reason: 'COOLDOWN_ACTIVE',
        message: `Please wait ${remaining}s before sending another order so we don't duplicate your items.`,
        unpaidQrCountOnTable: 0,
        cooldownRemainingSeconds: remaining,
      };
    }
  }

// explain:start customer-qr-engine
  if (tableId) {
    const unpaidQrOrders = openOrders.filter(
      (o) =>
        o.tableId === tableId &&
        o.status !== 'CLOSED' &&
        o.status !== 'VOIDED' &&
        (o.source === 'QR' || o.isUnpaidQrOrder) &&
        getOrderRemainingDueCents(o.id) > 0
    );
    const unpaidQrSubmissionCount = unpaidQrOrders.reduce((count, ord) => {
      const selfIsQr = ord.source === 'QR' ? 1 : 0;
      const mergedQrCount = ord.mergedFromIds ? ord.mergedFromIds.length : 0;
      return count + Math.max(1, selfIsQr + mergedQrCount);
    }, 0);
    if (unpaidQrSubmissionCount >= config.maxUnpaidQrOrdersPerTable) {
      return { allowed: false, reason: 'MAX_UNPAID_REACHED', message: `This table already has ${unpaidQrSubmissionCount} unpaid QR orders open (limit ${config.maxUnpaidQrOrdersPerTable}). Settle the open check or pay now to place another order.`, unpaidQrCountOnTable: unpaidQrSubmissionCount, cooldownRemainingSeconds: 0 };
    }
// explain:end customer-qr-engine

    return {
      allowed: true,
      unpaidQrCountOnTable: unpaidQrSubmissionCount,
      cooldownRemainingSeconds: 0,
    };
  }

  return {
    allowed: true,
    unpaidQrCountOnTable: 0,
    cooldownRemainingSeconds: 0,
  };
}

export function filterProductsByExcludedAllergens(
  products: Product[],
  excludedAllergens: Allergen[]
): Product[] {
  if (excludedAllergens.length === 0) return products;
  const excludedSet = new Set(excludedAllergens);
  return products.filter(
    (p) => !p.allergens.some((allergen) => excludedSet.has(allergen))
  );
}

export function computePickupSlots(
  nowMs: number,
  waitEst: WaitEstimateResult,
  rushState: RushStateResult,
  openOrders: Order[],
  config: CustomerQrConfig = CAFE_CONFIG.customerQr
): PickupSlotOption[] {
  const intervalMs = config.pickupSlotIntervalMinutes * 60 * 1000;
  const leadMinutes =
    rushState.level === 'RUSH'
      ? Math.max(10, waitEst.maxMinutes + 4)
      : rushState.level === 'BUSY'
      ? Math.max(8, waitEst.maxMinutes + 2)
      : Math.max(5, waitEst.maxMinutes);

  const asapTarget = nowMs + leadMinutes * 60 * 1000;
  const asapOption: PickupSlotOption = {
    id: 'ASAP',
    label: `As soon as ready (~${waitEst.formattedRange})`,
    targetTimestamp: asapTarget,
    isAsap: true,
    reservedCount: 0,
    maxCapacity: 99,
    isFull: false,
  };

  // Round next slot up to the next 10-minute boundary after asapTarget
  const firstSlotStart =
    Math.ceil((asapTarget + 2 * 60 * 1000) / intervalMs) * intervalMs;

  const slots: PickupSlotOption[] = [asapOption];

  for (let i = 0; i < 4; i++) {
    const slotTime = firstSlotStart + i * intervalMs;
    const d = new Date(slotTime);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    const slotId = `slot-${hh}:${mm}`;

    const reservedCount = openOrders.filter(
      (o) =>
        o.pickupSlotId === slotId &&
        o.status !== 'VOIDED' &&
        o.status !== 'CLOSED'
    ).length;

    const isFull = reservedCount >= config.pickupSlotMaxOrders;

    slots.push({
      id: slotId,
      label: `${hh}:${mm}${isFull ? ' (Full)' : ''}`,
      targetTimestamp: slotTime,
      isAsap: false,
      reservedCount,
      maxCapacity: config.pickupSlotMaxOrders,
      isFull,
    });
  }

  return slots;
}

export interface CustomerOrderStatusSummary {
  stepIndex: 0 | 1 | 2 | 3; // 0=Received, 1=Preparing, 2=Ready, 3=Served
  headline: string;
  detailLine: string;
  partialStationNotice?: string;
  staffRemakeNotes: string[];
  cancelledLines: { name: string; reason: string }[];
  readyDeliveryCopy: string;
  isVoided: boolean;
  voidExplanation?: string;
}

export function buildCustomerOrderStatusSummary(
  order: Order,
  orderTickets: Ticket[],
  openBarTicketRank: number, // 1 = next at bar, 2 = 2nd in line, etc.
  config: CustomerQrConfig = CAFE_CONFIG.customerQr
): CustomerOrderStatusSummary {
  const cancelledLines = order.lines
    .filter((l) => l.status === 'REMOVED')
    .map((l) => ({
      name: `${l.qty}× ${l.snapshotName}`,
      reason: l.removedReason || 'Removed by team',
    }));

  const staffRemakeNotes = order.lines
    .filter((l) => Boolean(l.remakeReason))
    .map(
      (l) =>
        `We're remaking your ${l.snapshotName.toLowerCase()} (${l.remakeReason}), a few extra minutes.`
    );

  const readyDeliveryCopy =
    order.type === 'DINE_IN'
      ? config.tableServiceMode === 'BRING_TO_TABLE'
        ? 'A team member will bring it to your table.'
        : 'Pick up at the counter when convenient.'
      : 'Ready for pickup at the counter.';

  if (order.status === 'VOIDED') {
    return {
      stepIndex: 0,
      headline: `Order #${order.orderNumber} was cancelled`,
      detailLine: order.voidReason
        ? `Reason: ${order.voidReason}. Ask a team member if you need assistance.`
        : 'Cancelled by staff.',
      staffRemakeNotes,
      cancelledLines,
      readyDeliveryCopy,
      isVoided: true,
      voidExplanation: order.voidReason || 'Order cancelled by staff',
    };
  }

  const barTickets = orderTickets.filter((t) => t.station === 'BAR');
  const kitchenTickets = orderTickets.filter((t) => t.station === 'KITCHEN');
  const barDone =
    barTickets.length > 0 && barTickets.every((t) => t.status === 'DONE');
  const kitchenDone =
    kitchenTickets.length > 0 &&
    kitchenTickets.every((t) => t.status === 'DONE');

  let partialStationNotice: string | undefined;
  if (barTickets.length > 0 && kitchenTickets.length > 0) {
    if (barDone && !kitchenDone) {
      partialStationNotice = 'Drinks ready, food in progress';
    } else if (kitchenDone && !barDone) {
      partialStationNotice = 'Food ready, drinks in progress';
    }
  }

  const firstItemName =
    order.lines.find((l) => l.status !== 'REMOVED')?.snapshotName.toLowerCase() ||
    'order';

  if (order.status === 'SERVED' || order.status === 'CLOSED') {
    return {
      stepIndex: 3,
      headline: `Order #${order.orderNumber} served`,
      detailLine: 'Enjoy your coffee and food.',
      staffRemakeNotes,
      cancelledLines,
      readyDeliveryCopy,
      isVoided: false,
    };
  }

  if (order.status === 'READY') {
    return {
      stepIndex: 2,
      headline: `Order #${order.orderNumber} is ready`,
      detailLine: readyDeliveryCopy,
      staffRemakeNotes,
      cancelledLines,
      readyDeliveryCopy,
      isVoided: false,
    };
  }

  if (order.status === 'PREPARING') {
    return {
      stepIndex: 1,
      headline: `Preparing your ${firstItemName}`,
      detailLine:
        partialStationNotice ||
        `On the bar right now · Estimated ${
          order.estimatedMinMinutes || 3
        }–${order.estimatedMaxMinutes || 5} min`,
      partialStationNotice,
      staffRemakeNotes,
      cancelledLines,
      readyDeliveryCopy,
      isVoided: false,
    };
  }

  // SENT or OPEN
  const rankCopy =
    openBarTicketRank <= 1
      ? `Your ${firstItemName} is next at the bar`
      : `Your ${firstItemName} is #${openBarTicketRank} in line at the bar`;

  return {
    stepIndex: 0,
    headline: 'Order received by stations',
    detailLine: partialStationNotice || rankCopy,
    partialStationNotice,
    staffRemakeNotes,
    cancelledLines,
    readyDeliveryCopy,
    isVoided: false,
  };
}
