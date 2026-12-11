import {
  Allergen,
  AuditActionType,
  AuditLogEntry,
  AvailabilityResult,
  Cents,
  DeliveryDraft,
  DiningZone,
  DomainEvent,
  DrinkSizeName,
  Ingredient,
  IngredientId,
  ModifierGroup,
  ModifierOption,
  ModifierOptionId,
  Order,
  OrderId,
  OrderLine,
  OrderSource,
  OrderStatus,
  PauseSuggestionItem,
  PickupSlotOption,
  Product,
  ProductId,
  Refund,
  RefundId,
  RosterShiftSlot,
  RushStateResult,
  Staff,
  StaffId,
  StationCode,
  Table,
  TableId,
  Ticket,
  TicketId,
  TicketPriorityResult,
  TicketStatus,
  WaitEstimateResult,
  WeekdayCode,
} from '../domain/types';
import {
  AntiSpamEvaluation,
  buildCustomerOrderStatusSummary,
  computePickupSlots,
  CustomerOrderStatusSummary,
  evaluateQrAntiSpam,
  filterProductsByExcludedAllergens,
  resolveTableTokenPure,
  TableTokenResolution,
} from '../logic/customerQr';
import { availability, optionAvailability } from '../logic/inventory';
import {
  calculateOrderTotals,
  calculateShiftCashSummary,
  calculateTipFromPercentage,
  calculateTaxCents,
  OrderTotals,
  ShiftCashSummary,
} from '../logic/pricing';
import {
  calculateIngredientUsageAndCover,
  calculateProductRecipeCostTable,
  IngredientCoverSummary,
  ProductRecipeCostTable,
  simulateWhatBreaksIfIngredientOut,
  WhatBreaksIfResult,
} from '../logic/recipes';
import { rush } from '../logic/rush';
import {
  sortTicketsByPriority,
  TicketPriorityContext,
} from '../logic/ticketPriority';
import { TicketWithLines, waitEstimate } from '../logic/waitEstimate';
import { AlbaStoreState } from '../seed/seed';

/**
 * Pure Store Selectors (Phases 1–4).
 * Pages never compute business figures directly — they read exclusively from these selectors.
 * Two screens reading from selectors can never disagree.
 */

export function selectActiveShift(state: AlbaStoreState) {
  if (!state.activeShiftId) return null;
  return (
    state.shifts.find((s) => s.id === state.activeShiftId && !s.closedAt) ||
    null
  );
}

export function selectActivePosOrder(state: AlbaStoreState): Order | null {
  if (!state.activePosOrderId) return null;
  return state.orders.find((o) => o.id === state.activePosOrderId) || null;
}

export function selectOpenTicketsWithLines(
  state: AlbaStoreState
): TicketWithLines[] {
  const openTickets = state.tickets.filter((t) => t.status !== 'DONE');
  return openTickets.map((ticket) => {
    const order = state.orders.find((o) => o.id === ticket.orderId);
    return {
      ticket,
      lines: order ? order.lines : [],
    };
  });
}

export function selectLiveWaitEstimate(
  state: AlbaStoreState,
  includeDraftOrder = true
): WaitEstimateResult {
  const openTicketsWithLines = selectOpenTicketsWithLines(state);
  const activePosOrder = includeDraftOrder ? selectActivePosOrder(state) : null;
  const draftLines =
    activePosOrder && activePosOrder.status === 'OPEN'
      ? activePosOrder.lines.filter((l) => l.status === 'DRAFT')
      : [];

  return waitEstimate(
    openTicketsWithLines,
    state.staff,
    state.now,
    draftLines,
    state.config.waitEngine
  );
}

export function selectProductAvailability(
  state: AlbaStoreState,
  productId: ProductId,
  size: DrinkSizeName = 'Medium',
  selectedOptionIds: ModifierOptionId[] = []
): AvailabilityResult {
  const product = state.products.find((p) => p.id === productId);
  if (!product) {
    return {
      status: 'UNAVAILABLE',
      servingsRemaining: 0,
      reason: 'Product not found',
    };
  }
  const selectedOptions = selectedOptionIds
    .map((id) => state.modifierOptions.find((o) => o.id === id))
    .filter((o): o is ModifierOption => Boolean(o));

  return availability(
    product,
    size,
    selectedOptions,
    state.ingredients,
    state.recipes,
    state.config.lowStockServingThreshold,
    state.now
  );
}

export function selectModifierOptionAvailability(
  state: AlbaStoreState,
  optionId: ModifierOptionId,
  size: DrinkSizeName = 'Medium'
): AvailabilityResult {
  const opt = state.modifierOptions.find((o) => o.id === optionId);
  if (!opt) {
    return {
      status: 'UNAVAILABLE',
      servingsRemaining: 0,
      reason: 'Option not found',
    };
  }
  return optionAvailability(
    opt,
    size,
    state.ingredients,
    state.config.lowStockServingThreshold
  );
}

export function selectProductModifierGroups(
  state: AlbaStoreState,
  productId: ProductId
): {
  group: ModifierGroup;
  required: boolean;
  defaultOptionId?: ModifierOptionId;
  options: (ModifierOption & { availability: AvailabilityResult })[];
}[] {
  const links = state.productModifierLinks.filter(
    (l) => l.productId === productId
  );
  return links
    .map((link) => {
      const group = state.modifierGroups.find((g) => g.id === link.groupId);
      if (!group) return null;
      const options = state.modifierOptions
        .filter((o) => o.groupId === group.id)
        .map((opt) => ({
          ...opt,
          availability: selectModifierOptionAvailability(
            state,
            opt.id,
            'Medium'
          ),
        }));
      return {
        group,
        required: link.requiredOverride ?? group.required,
        defaultOptionId: link.defaultOptionId,
        options,
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
}

export function selectProductRequiresCustomization(
  state: AlbaStoreState,
  productId: ProductId
): boolean {
  const links = state.productModifierLinks.filter(
    (l) => l.productId === productId
  );
  return links.some((l) => {
    const grp = state.modifierGroups.find((g) => g.id === l.groupId);
    return l.requiredOverride ?? grp?.required ?? false;
  });
}

export function selectMostOrderedProducts(
  state: AlbaStoreState,
  limit = 6
): (Product & { orderCount: number; availability: AvailabilityResult })[] {
  return [...state.products]
    .sort(
      (a, b) =>
        (state.historicalProductCounts[b.id] || 0) -
        (state.historicalProductCounts[a.id] || 0)
    )
    .slice(0, limit)
    .map((p) => ({
      ...p,
      orderCount: state.historicalProductCounts[p.id] || 0,
      availability: selectProductAvailability(state, p.id),
    }));
}

export function selectOrderTotals(
  state: AlbaStoreState,
  orderId: OrderId,
  pendingTipCents: Cents = 0
): OrderTotals {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) {
    return {
      subtotalCents: 0,
      taxCents: 0,
      tipCents: 0,
      totalCents: 0,
      paidPrincipalCents: 0,
      paidTipCents: 0,
      refundedCents: 0,
      remainingDueCents: 0,
    };
  }
  const orderPayments = state.payments.filter((p) => p.orderId === orderId);
  const orderRefunds = state.refunds.filter((r) => r.orderId === orderId);
  return calculateOrderTotals(
    order.lines,
    state.config.defaultTaxRateBasisPoints,
    orderPayments,
    orderRefunds,
    pendingTipCents
  );
}

export interface TableStatusItem {
  table: Table;
  status: 'FREE' | 'OCCUPIED';
  openOrders: Order[];
  elapsedMinutes: number;
  hasQrOrder: boolean;
  hasPosOrder: boolean;
  canMergeChecks: boolean;
  combinedUnpaidCents: Cents;
}

export function selectTableStatuses(state: AlbaStoreState): TableStatusItem[] {
  return state.tables.map((table) => {
    const openOrders = state.orders.filter(
      (o) =>
        o.tableId === table.id &&
        o.status !== 'CLOSED' &&
        o.status !== 'VOIDED' &&
        !(
          o.status === 'OPEN' &&
          o.lines.filter((l) => l.status !== 'REMOVED').length === 0
        )
    );

    if (openOrders.length === 0) {
      return {
        table,
        status: 'FREE',
        openOrders: [],
        elapsedMinutes: 0,
        hasQrOrder: false,
        hasPosOrder: false,
        canMergeChecks: false,
        combinedUnpaidCents: 0,
      };
    }

    const earliestCreated = Math.min(...openOrders.map((o) => o.createdAt));
    const elapsedMinutes = Math.max(
      1,
      Math.floor((state.now - earliestCreated) / 60000)
    );
    const hasQrOrder = openOrders.some(
      (o) => o.source === 'QR' || o.lines.some((l) => l.addedByGuest)
    );
    const hasPosOrder = openOrders.some((o) => o.source === 'POS');

    const combinedUnpaidCents = openOrders.reduce((sum, ord) => {
      const totals = selectOrderTotals(state, ord.id);
      return sum + totals.remainingDueCents;
    }, 0);

    return {
      table,
      status: 'OCCUPIED',
      openOrders,
      elapsedMinutes,
      hasQrOrder,
      hasPosOrder,
      canMergeChecks: openOrders.length > 1,
      combinedUnpaidCents,
    };
  });
}

export function selectOpenOrders(state: AlbaStoreState): Order[] {
  return state.orders
    .filter(
      (o) =>
        (o.status === 'SENT' ||
          o.status === 'PREPARING' ||
          o.status === 'READY' ||
          (o.status === 'SERVED' &&
            selectOrderTotals(state, o.id).remainingDueCents > 0)) &&
        o.lines.some((l) => l.status !== 'REMOVED')
    )
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function selectReadyOrders(state: AlbaStoreState): Order[] {
  return state.orders
    .filter((o) => o.status === 'READY')
    .sort((a, b) => (a.readyAt || a.createdAt) - (b.readyAt || b.createdAt));
}

export function selectTodayOrders(state: AlbaStoreState): Order[] {
  return state.orders
    .filter(
      (o) =>
        !(
          o.status === 'OPEN' &&
          o.lines.filter((l) => l.status !== 'REMOVED').length === 0
        )
    )
    .sort((a, b) => b.orderNumber - a.orderNumber);
}

export function selectAveragePrepTimeToday(state: AlbaStoreState): number {
  const shift = selectActiveShift(state);
  const cutoff = shift ? shift.openedAt : 0;
  const completedTickets = state.tickets.filter(
    (t) => t.status === 'DONE' && t.doneAt && t.createdAt >= cutoff
  );
  if (completedTickets.length === 0) return 145;
  const totalSec = completedTickets.reduce(
    (sum, t) =>
      sum + Math.max(10, Math.floor((t.doneAt! - t.createdAt) / 1000)),
    0
  );
  return Math.round(totalSec / completedTickets.length);
}

export interface ShiftPerformanceMetrics extends ShiftCashSummary {
  orderCount: number;
  averageTicketCents: Cents;
  averagePrepSeconds: number;
  openOrdersBlockingClose: Order[];
}

export function selectActiveShiftMetrics(
  state: AlbaStoreState
): ShiftPerformanceMetrics | null {
  const shift = selectActiveShift(state);
  if (!shift) return null;

  const cashSummary = calculateShiftCashSummary(
    shift,
    state.payments,
    state.refunds
  );

  const shiftOrders = state.orders.filter(
    (o) =>
      o.createdAt >= shift.openedAt &&
      o.status !== 'VOIDED' &&
      !(o.status === 'OPEN' && o.lines.length === 0)
  );

  const paidOrSentOrders = shiftOrders.filter((o) => o.status !== 'OPEN');
  const orderCount = paidOrSentOrders.length;
  const averageTicketCents =
    orderCount > 0
      ? Math.round(cashSummary.totalRevenuePrincipalCents / orderCount)
      : 0;

  const averagePrepSeconds = selectAveragePrepTimeToday(state);
  const openOrdersBlockingClose = selectOpenOrders(state);

  return {
    ...cashSummary,
    orderCount,
    averageTicketCents,
    averagePrepSeconds,
    openOrdersBlockingClose,
  };
}

export interface StockAlertItem {
  ingredientId: IngredientId;
  ingredientName: string;
  onHand: number;
  reorderLevel: number;
  unit: string;
  status: 'LOW' | 'OUT';
  affectedProductNames: string[];
}

export function selectStockAlerts(state: AlbaStoreState): StockAlertItem[] {
  const alerts: StockAlertItem[] = [];
  for (const ing of Object.values(state.ingredients)) {
    if (ing.onHand <= ing.reorderLevel) {
      const status = ing.onHand <= 0 ? 'OUT' : 'LOW';
      const affectedProducts = state.products.filter((p) => {
        const rec = state.recipes.find((r) => r.productId === p.id);
        const usesDirectly = rec?.lines.some((l) => l.ingredientId === ing.id);
        const usesAsMilkOption =
          ing.id === 'ing-oat-milk' ||
          ing.id === 'ing-almond-milk' ||
          ing.id === 'ing-skim-milk'
            ? state.productModifierLinks.some(
                (link) => link.productId === p.id && link.groupId === 'grp-milk'
              )
            : false;
        return usesDirectly || usesAsMilkOption;
      });

      alerts.push({
        ingredientId: ing.id,
        ingredientName: ing.name,
        onHand: ing.onHand,
        reorderLevel: ing.reorderLevel,
        unit: ing.unit,
        status,
        affectedProductNames: affectedProducts.map((p) => p.name),
      });
    }
  }
  return alerts.sort((a, b) => (a.status === 'OUT' ? -1 : 1));
}

export function selectOrderTickets(
  state: AlbaStoreState,
  orderId: OrderId
): Ticket[] {
  return state.tickets.filter((t) => t.orderId === orderId);
}

// --- Phase 3: Barista Display (KDS) Selectors ---

export function selectBaristasOnDutyCount(state: AlbaStoreState): number {
  return Math.max(
    1,
    state.staff.filter((s) => s.role === 'BARISTA' && s.isOnDuty).length
  );
}

export function selectRushState(state: AlbaStoreState): RushStateResult {
  const openTicketsWithLines = selectOpenTicketsWithLines(state);
  return rush.detect(
    openTicketsWithLines,
    state.staff,
    state.now,
    state.config.rushEngine
  );
}

export function selectPauseSuggestions(
  state: AlbaStoreState
): PauseSuggestionItem[] {
  const openTicketsWithLines = selectOpenTicketsWithLines(state);
  const allSuggestions = rush.suggestPause(
    openTicketsWithLines,
    state.products,
    state.recipes,
    state.now,
    state.config.rushEngine.defaultPauseDurationMinutes
  );
  const dismissedSet = new Set(state.dismissedPauseProductIds || []);
  return allSuggestions.filter((s) => !dismissedSet.has(s.productId));
}

export interface LinkedTicketStatusInfo {
  hasSibling: boolean;
  siblingStation?: 'BAR' | 'KITCHEN';
  siblingStatus?: TicketStatus;
  statusText: string;
  waitingForSiblingText?: string;
  isHalfServed: boolean;
}

export function selectLinkedTicketStatus(
  state: AlbaStoreState,
  ticket: Ticket
): LinkedTicketStatusInfo {
  const siblingTickets = state.tickets.filter(
    (t) => t.orderId === ticket.orderId && t.id !== ticket.id
  );
  if (siblingTickets.length === 0) {
    return {
      hasSibling: false,
      statusText: '',
      isHalfServed: false,
    };
  }

  const otherStation: 'BAR' | 'KITCHEN' =
    ticket.station === 'BAR' ? 'KITCHEN' : 'BAR';
  const otherLabel = otherStation === 'KITCHEN' ? 'Kitchen' : 'Bar';
  const currentLabel = ticket.station === 'BAR' ? 'Bar' : 'Kitchen';

  const otherTickets = siblingTickets.filter(
    (t) => t.station === otherStation
  );
  const targetTickets =
    otherTickets.length > 0 ? otherTickets : siblingTickets;

  const allOtherDone = targetTickets.every((t) => t.status === 'DONE');
  const anyOtherInProgress = targetTickets.some(
    (t) => t.status === 'IN_PROGRESS'
  );

  const siblingStatus: TicketStatus = allOtherDone
    ? 'DONE'
    : anyOtherInProgress
    ? 'IN_PROGRESS'
    : 'NEW';

  const statusWord =
    siblingStatus === 'DONE'
      ? 'done'
      : siblingStatus === 'IN_PROGRESS'
      ? 'in progress'
      : 'queued';

  const statusText = `${otherLabel}: ${statusWord}`;
  const isHalfServed = allOtherDone && ticket.status !== 'DONE';
  const waitingForSiblingText =
    ticket.status === 'DONE' && !allOtherDone
      ? `${currentLabel} done, waiting for ${otherLabel}`
      : isHalfServed
      ? `${otherLabel} done, waiting for ${currentLabel}`
      : undefined;

  return {
    hasSibling: true,
    siblingStation: otherStation,
    siblingStatus,
    statusText,
    waitingForSiblingText,
    isHalfServed,
  };
}

export interface KdsTicketLineView {
  line: OrderLine;
  compactSummary: string; // Pattern: "Latte · L · Oat · +1 shot · Iced"
  isCompleted: boolean;
  isCancelled: boolean;
  depletedIngredientNotice?: string;
}

export interface KdsTicketQueueItem {
  ticket: Ticket;
  order: Order;
  tableLabel?: string;
  priority: TicketPriorityResult;
  linkedStatus: LinkedTicketStatusInfo;
  lineViews: KdsTicketLineView[];
  activeLineCount: number;
  completedLineCount: number;
  isLargeOrder: boolean;
  requiresModificationSeen: boolean;
  prepTimerSeconds: number;
  hasDepletedIngredientNotice: boolean;
  depletedIngredientNotices: string[];
}

export function formatKdsLinePattern(line: OrderLine): string {
  const parts: string[] = [line.snapshotName];

  const sizeOpt = line.selectedOptions.find((o) => o.groupCode === 'SIZE');
  if (sizeOpt) {
    const shortSize =
      sizeOpt.name === 'Small'
        ? 'S'
        : sizeOpt.name === 'Medium'
        ? 'M'
        : sizeOpt.name === 'Large'
        ? 'L'
        : sizeOpt.name;
    parts.push(shortSize);
  }

  const milkOpt = line.selectedOptions.find((o) => o.groupCode === 'MILK');
  if (milkOpt) {
    parts.push(milkOpt.name.replace(/\s*milk$/i, '').trim() || milkOpt.name);
  }

  const shotOpts = line.selectedOptions.filter((o) => o.groupCode === 'SHOTS');
  for (const s of shotOpts) {
    parts.push(s.name);
  }

  const extraOpts = line.selectedOptions.filter(
    (o) => o.groupCode === 'EXTRAS' || o.groupCode === 'SUGAR'
  );
  for (const ex of extraOpts) {
    parts.push(ex.name);
  }

  const tempOpt = line.selectedOptions.find(
    (o) => o.groupCode === 'TEMPERATURE'
  );
  if (tempOpt) {
    parts.push(tempOpt.name);
  }

  return parts.join(' · ');
}

export function selectTicketQueue(
  state: AlbaStoreState,
  stationFilter: 'ALL' | 'BAR' | 'KITCHEN' = 'ALL'
): KdsTicketQueueItem[] {
  const openTickets = state.tickets.filter((t) => {
    if (t.status === 'DONE') return false;
    if (stationFilter !== 'ALL' && t.station !== stationFilter) return false;
    return true;
  });

  const allOpenTickets = state.tickets.filter((t) => t.status !== 'DONE');

  const sorted = sortTicketsByPriority(
    openTickets,
    state.now,
    (ticket): TicketPriorityContext => {
      const order = state.orders.find((o) => o.id === ticket.orderId);
      const ticketLines = order
        ? order.lines.filter((l) => ticket.lineIds.includes(l.id))
        : [];
      const siblingTicketsForOrder = state.tickets.filter(
        (t) => t.orderId === ticket.orderId
      );
      return {
        order,
        ticketLines,
        siblingTicketsForOrder,
        allOpenTickets,
        config: state.config.ticketPriority,
      };
    }
  );

  return sorted
    .map(({ ticket, priority }): KdsTicketQueueItem | null => {
      const order = state.orders.find((o) => o.id === ticket.orderId);
      if (!order) return null;

      const tableLabel = order.tableId
        ? state.tables.find((t) => t.id === order.tableId)?.label
        : undefined;

      const rawTicketLines = order.lines.filter((l) =>
        ticket.lineIds.includes(l.id)
      );
      const completedSet = new Set(ticket.completedLineIds || []);
      const depletedIngredientNotices: string[] = [];

      const lineViews: KdsTicketLineView[] = rawTicketLines.map((line) => {
        const isCancelled = line.status === 'REMOVED';
        const isCompleted = completedSet.has(line.id);

        // Check if any ingredient used by this line is now at 0 onHand for new orders
        let depletedIngredientNotice: string | undefined;
        if (!isCancelled) {
          const sizeOpt = line.selectedOptions.find(
            (o) => o.groupCode === 'SIZE'
          );
          const sizeName: DrinkSizeName =
            sizeOpt?.name === 'Small' ||
            sizeOpt?.name === 'Medium' ||
            sizeOpt?.name === 'Large'
              ? sizeOpt.name
              : 'Medium';
          const avail = selectProductAvailability(
            state,
            line.productId,
            sizeName,
            line.selectedOptions.map((o) => o.optionId)
          );
          if (
            avail.status === 'UNAVAILABLE' &&
            avail.limitingIngredientName
          ) {
            depletedIngredientNotice = `${avail.limitingIngredientName} is now out for new orders`;
            if (!depletedIngredientNotices.includes(depletedIngredientNotice)) {
              depletedIngredientNotices.push(depletedIngredientNotice);
            }
          }
        }

        return {
          line,
          compactSummary: formatKdsLinePattern(line),
          isCompleted,
          isCancelled,
          depletedIngredientNotice,
        };
      });

      const activeLineViews = lineViews.filter((lv) => !lv.isCancelled);
      const activeLineCount = activeLineViews.length;
      const completedLineCount = activeLineViews.filter(
        (lv) => lv.isCompleted
      ).length;
      const isLargeOrder = activeLineCount > 5;

      const linkedStatus = selectLinkedTicketStatus(state, ticket);
      const requiresModificationSeen =
        ticket.modifiedFlag && !ticket.modificationSeenAt;

      const prepTimerSeconds =
        ticket.status === 'IN_PROGRESS' && ticket.startedAt
          ? Math.max(0, Math.floor((state.now - ticket.startedAt) / 1000))
          : priority.elapsedSeconds;

      return {
        ticket,
        order,
        tableLabel,
        priority,
        linkedStatus,
        lineViews,
        activeLineCount,
        completedLineCount,
        isLargeOrder,
        requiresModificationSeen,
        prepTimerSeconds,
        hasDepletedIngredientNotice: depletedIngredientNotices.length > 0,
        depletedIngredientNotices,
      };
    })
    .filter((item): item is KdsTicketQueueItem => Boolean(item));
}

export interface KdsStationSummary {
  allOpenCount: number;
  barOpenCount: number;
  kitchenOpenCount: number;
  readyOrderCount: number;
  averagePrepSecondsToday: number;
  baristasOnDuty: number;
  stationBalanceHint?: string;
  lastCompletedOrderNumber?: number;
  lastCompletedAgoSeconds?: number;
}

export function selectStationSummaries(
  state: AlbaStoreState
): KdsStationSummary {
  const openTickets = state.tickets.filter((t) => t.status !== 'DONE');
  const barOpenCount = openTickets.filter((t) => t.station === 'BAR').length;
  const kitchenOpenCount = openTickets.filter(
    (t) => t.station === 'KITCHEN'
  ).length;
  const readyOrderCount = selectReadyOrders(state).length;
  const averagePrepSecondsToday = selectAveragePrepTimeToday(state);
  const baristasOnDuty = selectBaristasOnDutyCount(state);

  let stationBalanceHint: string | undefined;
  if (barOpenCount > 0 && kitchenOpenCount === 0) {
    stationBalanceHint = 'Kitchen is clear';
  } else if (kitchenOpenCount > 0 && barOpenCount === 0) {
    stationBalanceHint = 'Bar is clear';
  }

  const doneTickets = state.tickets
    .filter((t) => t.status === 'DONE' && t.doneAt)
    .sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));

  const lastDone = doneTickets[0];
  const lastCompletedOrderNumber = lastDone?.orderNumber;
  const lastCompletedAgoSeconds = lastDone?.doneAt
    ? Math.max(0, Math.floor((state.now - lastDone.doneAt) / 1000))
    : undefined;

  return {
    allOpenCount: openTickets.length,
    barOpenCount,
    kitchenOpenCount,
    readyOrderCount,
    averagePrepSecondsToday,
    baristasOnDuty,
    stationBalanceHint,
    lastCompletedOrderNumber,
    lastCompletedAgoSeconds,
  };
}

export interface ReadyOrderViewItem {
  order: Order;
  tableLabel?: string;
  firstNameOnly: string;
  waitingSeconds: number;
  waitingMinutes: number;
  isEscalated: boolean;
  isNewestReady: boolean;
  remainingDueCents: Cents;
}

export function extractFirstNameOnly(rawName?: string): string {
  if (!rawName || !rawName.trim()) return 'Guest';
  const cleaned = rawName
    .replace(/\(QR\)/gi, '')
    .replace(/Guest at Table \d+/gi, 'Guest')
    .trim();
  const firstToken = cleaned.split(/\s+/)[0] || 'Guest';
  return firstToken;
}

export function selectReadyListWithWaitingTimes(
  state: AlbaStoreState
): ReadyOrderViewItem[] {
  const readyOrders = selectReadyOrders(state);
  if (readyOrders.length === 0) return [];

  const latestReadyAt = Math.max(
    ...readyOrders.map((o) => o.readyAt || o.createdAt)
  );

  return readyOrders.map((order) => {
    const readyTimestamp = order.readyAt || order.createdAt;
    const waitingSeconds = Math.max(
      0,
      Math.floor((state.now - readyTimestamp) / 1000)
    );
    const waitingMinutes = Math.floor(waitingSeconds / 60);
    const isEscalated =
      waitingSeconds >= state.config.rushEngine.readyEscalationSeconds;
    const isNewestReady = readyTimestamp === latestReadyAt;
    const tableLabel = order.tableId
      ? state.tables.find((t) => t.id === order.tableId)?.label
      : undefined;
    const totals = selectOrderTotals(state, order.id);

    return {
      order,
      tableLabel,
      firstNameOnly: extractFirstNameOnly(order.customerName),
      waitingSeconds,
      waitingMinutes,
      isEscalated,
      isNewestReady,
      remainingDueCents: totals.remainingDueCents,
    };
  });
}

export interface CallBoardItem {
  orderId: OrderId;
  orderNumber: number;
  firstName: string;
  tableOrPickupLabel: string;
  waitingSeconds: number;
  isNewestReady: boolean;
}

export interface CallBoardData {
  readyItems: CallBoardItem[];
  preparingItems: {
    orderId: OrderId;
    orderNumber: number;
    firstName: string;
  }[];
}

/**
 * Customer-Facing Call Board Selector (`#/kds/ready?display`).
 * Enforces strict privacy: returns ONLY order numbers and first names —
 * NEVER exposes allergy details, notes, or payment totals.
 */
export function selectCallBoardData(state: AlbaStoreState): CallBoardData {
  const readyList = selectReadyListWithWaitingTimes(state);
  const readyItems: CallBoardItem[] = readyList.map((r) => ({
    orderId: r.order.id,
    orderNumber: r.order.orderNumber,
    firstName: r.firstNameOnly,
    tableOrPickupLabel:
      r.order.type === 'DINE_IN' && r.tableLabel
        ? r.tableLabel
        : 'Counter pickup',
    waitingSeconds: r.waitingSeconds,
    isNewestReady: r.isNewestReady,
  }));

  const preparingOrders = state.orders
    .filter((o) => o.status === 'SENT' || o.status === 'PREPARING')
    .sort((a, b) => a.orderNumber - b.orderNumber);

  const preparingItems = preparingOrders.map((o) => ({
    orderId: o.id,
    orderNumber: o.orderNumber,
    firstName: extractFirstNameOnly(o.customerName),
  }));

  return {
    readyItems,
    preparingItems,
  };
}

// --- Phase 4: Customer QR & Takeaway Selectors ---

export function selectResolvedTableToken(
  state: AlbaStoreState,
  tableIdOrToken: string
): TableTokenResolution {
  return resolveTableTokenPure(
    tableIdOrToken,
    state.tables,
    state.now,
    state.config.customerQr
  );
}

export interface TableOpenCheckSummary {
  table: Table;
  openOrders: Order[];
  primaryOrder: Order | null;
  ordersWithTotals: {
    order: Order;
    totals: OrderTotals;
  }[];
  subtotalCents: Cents;
  taxCents: Cents;
  paidPrincipalCents: Cents;
  paidTipCents: Cents;
  totalCents: Cents;
  remainingDueCents: Cents;
  unpaidQrOrderCount: number;
}

export function selectTableOpenCheck(
  state: AlbaStoreState,
  tableId: TableId
): TableOpenCheckSummary | null {
  const table = state.tables.find((t) => t.id === tableId);
  if (!table) return null;

  const openOrders = state.orders
    .filter(
      (o) =>
        o.tableId === tableId &&
        o.status !== 'CLOSED' &&
        o.status !== 'VOIDED' &&
        o.lines.some((l) => l.status !== 'REMOVED') &&
        !(o.status === 'OPEN' && o.source === 'POS')
    )
    .sort((a, b) => a.createdAt - b.createdAt);

  const ordersWithTotals = openOrders.map((order) => ({
    order,
    totals: selectOrderTotals(state, order.id),
  }));

  const subtotalCents = ordersWithTotals.reduce(
    (s, x) => s + x.totals.subtotalCents,
    0
  );
  const taxCents = ordersWithTotals.reduce((s, x) => s + x.totals.taxCents, 0);
  const paidPrincipalCents = ordersWithTotals.reduce(
    (s, x) => s + x.totals.paidPrincipalCents,
    0
  );
  const paidTipCents = ordersWithTotals.reduce(
    (s, x) => s + x.totals.paidTipCents,
    0
  );
  const totalCents = subtotalCents + taxCents;
  const remainingDueCents = ordersWithTotals.reduce(
    (s, x) => s + x.totals.remainingDueCents,
    0
  );
  const unpaidQrOrderCount = ordersWithTotals.filter(
    (x) =>
      (x.order.source === 'QR' || x.order.isUnpaidQrOrder) &&
      x.totals.remainingDueCents > 0
  ).length;

  return {
    table,
    openOrders,
    primaryOrder: openOrders[0] || null,
    ordersWithTotals,
    subtotalCents,
    taxCents,
    paidPrincipalCents,
    paidTipCents,
    totalCents,
    remainingDueCents,
    unpaidQrOrderCount,
  };
}

export interface CustomerMenuProductItem {
  product: Product;
  availability: AvailabilityResult;
  orderCount: number;
}

export function selectCustomerMenu(
  state: AlbaStoreState,
  filters?: {
    categoryId?: string;
    searchQuery?: string;
    excludedAllergens?: Allergen[];
  }
): {
  items: CustomerMenuProductItem[];
  popularItems: CustomerMenuProductItem[];
} {
  const excludedAllergens =
    filters?.excludedAllergens ?? state.guestSession.excludedAllergens;

  const allergenFiltered = filterProductsByExcludedAllergens(
    state.products.filter((p) => !p.isArchived),
    excludedAllergens
  );

  const popularItems = [...allergenFiltered]
    .sort(
      (a, b) =>
        (state.historicalProductCounts[b.id] || 0) -
        (state.historicalProductCounts[a.id] || 0)
    )
    .slice(0, 5)
    .map((product) => ({
      product,
      availability: selectProductAvailability(state, product.id),
      orderCount: state.historicalProductCounts[product.id] || 0,
    }));

  const q = (filters?.searchQuery || '').trim().toLowerCase();
  const catId = filters?.categoryId || 'ALL';

  const items = allergenFiltered
    .filter((p) => {
      if (catId !== 'ALL' && p.categoryId !== catId) return false;
      if (!q) return true;
      const catName =
        state.categories
          .find((c) => c.id === p.categoryId)
          ?.name.toLowerCase() || '';
      return (
        p.name.toLowerCase().includes(q) ||
        catName.includes(q) ||
        p.aliases.some((a) => a.toLowerCase().includes(q))
      );
    })
    .map((product) => ({
      product,
      availability: selectProductAvailability(state, product.id),
      orderCount: state.historicalProductCounts[product.id] || 0,
    }));

  return {
    items,
    popularItems,
  };
}

export function selectPickupSlots(state: AlbaStoreState): PickupSlotOption[] {
  const waitEst = selectLiveWaitEstimate(state, false);
  const rushState = selectRushState(state);
  return computePickupSlots(
    state.now,
    waitEst,
    rushState,
    state.orders,
    state.config.customerQr
  );
}

export interface GuestCartLineValidation {
  line: OrderLine;
  availability: AvailabilityResult;
  isFlaggedUnavailable: boolean;
}

export interface GuestCartSummary {
  lineValidations: GuestCartLineValidation[];
  hasFlaggedLines: boolean;
  totalItemCount: number;
  subtotalCents: Cents;
  taxCents: Cents;
  tipCents: Cents;
  totalCents: Cents;
  antiSpam: AntiSpamEvaluation;
  existingTableCheck: TableOpenCheckSummary | null;
}

export function selectGuestCartSummary(
  state: AlbaStoreState,
  tableIdOverride?: TableId
): GuestCartSummary {
  const guest = state.guestSession;
  const tableId =
    tableIdOverride !== undefined ? tableIdOverride : guest.tableId;

  const lineValidations: GuestCartLineValidation[] = guest.cartLines.map(
    (line) => {
      const sizeOpt = line.selectedOptions.find((o) => o.groupCode === 'SIZE');
      const sizeName: DrinkSizeName =
        sizeOpt?.name === 'Small' ||
        sizeOpt?.name === 'Medium' ||
        sizeOpt?.name === 'Large'
          ? sizeOpt.name
          : 'Medium';
      const avail = selectProductAvailability(
        state,
        line.productId,
        sizeName,
        line.selectedOptions.map((o) => o.optionId)
      );
      const isFlaggedUnavailable =
        avail.status === 'UNAVAILABLE' ||
        avail.status === 'PAUSED' ||
        avail.servingsRemaining < line.qty;

      return {
        line,
        availability: avail,
        isFlaggedUnavailable,
      };
    }
  );

  const hasFlaggedLines = lineValidations.some(
    (lv) => lv.isFlaggedUnavailable
  );
  const totalItemCount = guest.cartLines.reduce((s, l) => s + l.qty, 0);

  const rawTotals = calculateOrderTotals(
    guest.cartLines,
    state.config.defaultTaxRateBasisPoints,
    [],
    []
  );

  const principalCents = rawTotals.subtotalCents + rawTotals.taxCents;
  const tipCents: Cents =
    guest.tipMode === '0'
      ? 0
      : guest.tipMode === '10'
      ? calculateTipFromPercentage(principalCents, 10)
      : guest.tipMode === '15'
      ? calculateTipFromPercentage(principalCents, 15)
      : guest.tipMode === '20'
      ? calculateTipFromPercentage(principalCents, 20)
      : Math.max(0, guest.customTipCents);

  const antiSpam = evaluateQrAntiSpam(
    tableId,
    state.orders,
    (ordId) => selectOrderTotals(state, ordId).remainingDueCents,
    guest.lastSubmittedAt,
    state.now,
    state.config.customerQr
  );

  const existingTableCheck = tableId
    ? selectTableOpenCheck(state, tableId)
    : null;

  return {
    lineValidations,
    hasFlaggedLines,
    totalItemCount,
    subtotalCents: rawTotals.subtotalCents,
    taxCents: rawTotals.taxCents,
    tipCents,
    totalCents: principalCents + tipCents,
    antiSpam,
    existingTableCheck,
  };
}

export interface CustomerOrderProgressView {
  order: Order;
  table?: Table;
  statusSummary: CustomerOrderStatusSummary;
  waitEst: WaitEstimateResult;
  totals: OrderTotals;
  tickets: Ticket[];
  tableCheck: TableOpenCheckSummary | null;
  canCallStaff: boolean;
  staffCooldownRemainingSeconds: number;
}

export function selectCustomerOrderProgress(
  state: AlbaStoreState,
  orderId: OrderId
): CustomerOrderProgressView | null {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return null;

  const table = order.tableId
    ? state.tables.find((t) => t.id === order.tableId)
    : undefined;

  const tickets = selectOrderTickets(state, order.id);
  const barQueue = selectTicketQueue(state, 'BAR');
  const orderBarRankIndex = barQueue.findIndex(
    (q) => q.order.id === order.id
  );
  const openBarTicketRank =
    orderBarRankIndex >= 0 ? orderBarRankIndex + 1 : 1;

  const statusSummary = buildCustomerOrderStatusSummary(
    order,
    tickets,
    openBarTicketRank,
    state.config.customerQr
  );

  const waitEst = selectLiveWaitEstimate(state, false);
  const totals = selectOrderTotals(state, order.id);
  const tableCheck = order.tableId
    ? selectTableOpenCheck(state, order.tableId)
    : null;

  let staffCooldownRemainingSeconds = 0;
  if (order.tableId) {
    const lastSent =
      state.guestSession.staffRequestLastSentAtByTable[order.tableId];
    if (lastSent !== undefined) {
      const elapsedSec = Math.floor((state.now - lastSent) / 1000);
      const cooldown = state.config.customerQr.staffRequestCooldownSeconds;
      if (elapsedSec >= 0 && elapsedSec < cooldown) {
        staffCooldownRemainingSeconds = cooldown - elapsedSec;
      }
    }
  }

  return {
    order,
    table,
    statusSummary,
    waitEst,
    totals,
    tickets,
    tableCheck,
    canCallStaff: staffCooldownRemainingSeconds === 0,
    staffCooldownRemainingSeconds,
  };
}

// --- Phase 5: Manager Admin Selectors ---

export interface Today15MinBucket {
  timeLabel: string; // e.g. "06:30", "06:45", "08:00"
  startMs: number;
  endMs: number;
  orderCount: number;
  revenueCents: Cents;
}

export interface AdminOverviewMetrics {
  ordersTodayCount: number;
  yesterdaySameHourCount: number;
  vsYesterdayDelta: number;
  vsYesterdayLabel: string; // e.g. "+4 vs yesterday"
  revenueTodayCents: Cents;
  averageTicketCents: Cents;
  waitEst: WaitEstimateResult;
  openTicketsCount: number;
  baristasOnDuty: number;
  rushState: RushStateResult;
  trace15Min: Today15MinBucket[];
  justHappenedEvents: DomainEvent[];
}

export function selectAdminOverviewMetrics(
  state: AlbaStoreState
): AdminOverviewMetrics {
  const todayOrders = selectTodayOrders(state).filter(
    (o) => o.status !== 'VOIDED'
  );
  const ordersTodayCount = todayOrders.length;

  let revenueTodayCents = 0;
  for (const ord of todayOrders) {
    const totals = selectOrderTotals(state, ord.id);
    revenueTodayCents += totals.totalCents;
  }

  const averageTicketCents =
    ordersTodayCount > 0 ? Math.round(revenueTodayCents / ordersTodayCount) : 0;

  // Compare against yesterday up to the current hour of the day
  const yesterdayBucket =
    state.historicalDailyBuckets[state.historicalDailyBuckets.length - 1];
  const nowDate = new Date(state.now);
  const hourFloat = nowDate.getUTCHours() + nowDate.getUTCMinutes() / 60;
  // Café opens at 06:30, so fraction of morning rush elapsed at 08:10 is roughly 4 orders vs yesterday's 4-5
  const elapsedFractionOfDay = Math.max(
    0.02,
    Math.min(1, (hourFloat - 6.5) / 12.5)
  );
  const yesterdaySameHourCount = yesterdayBucket
    ? Math.max(1, Math.round(yesterdayBucket.orderCount * elapsedFractionOfDay * 0.25))
    : 4;

  const vsYesterdayDelta = ordersTodayCount - yesterdaySameHourCount;
  const vsYesterdayLabel = `${vsYesterdayDelta >= 0 ? '+' : '−'}${Math.abs(
    vsYesterdayDelta
  )} vs yesterday`;

  // 15-minute buckets from 06:30 up to state.now
  const shiftStart = state.shifts[0]?.openedAt ?? state.now - 105 * 60 * 1000;
  const bucketSpanMs = 15 * 60 * 1000;
  const bucketCount = Math.max(
    6,
    Math.min(16, Math.ceil((state.now - shiftStart) / bucketSpanMs) + 1)
  );
  const trace15Min: Today15MinBucket[] = [];

  for (let i = 0; i < bucketCount; i++) {
    const startMs = shiftStart + i * bucketSpanMs;
    const endMs = startMs + bucketSpanMs;
    const d = new Date(startMs);
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');

    const bucketOrders = todayOrders.filter(
      (o) => o.createdAt >= startMs && o.createdAt < endMs
    );
    const bucketRev = bucketOrders.reduce(
      (s, o) => s + selectOrderTotals(state, o.id).totalCents,
      0
    );

    trace15Min.push({
      timeLabel: `${hh}:${mm}`,
      startMs,
      endMs,
      orderCount: bucketOrders.length,
      revenueCents: bucketRev,
    });
  }

  const waitEst = selectLiveWaitEstimate(state, false);
  const openTicketsCount = state.tickets.filter(
    (t) => t.status !== 'DONE'
  ).length;
  const baristasOnDuty = selectBaristasOnDutyCount(state);
  const rushState = selectRushState(state);
  const justHappenedEvents = state.events.slice(0, 15);

  return {
    ordersTodayCount,
    yesterdaySameHourCount,
    vsYesterdayDelta,
    vsYesterdayLabel,
    revenueTodayCents,
    averageTicketCents,
    waitEst,
    openTicketsCount,
    baristasOnDuty,
    rushState,
    trace15Min,
    justHappenedEvents,
  };
}

export type NeedsAttentionType =
  | 'SHIFT_NOT_OPEN'
  | 'LATE_TICKET'
  | 'INGREDIENT_OUT'
  | 'PAUSE_SUGGESTION'
  | 'PENDING_REFUND'
  | 'UNPAID_QR_ORDER'
  | 'INGREDIENT_LOW';

export interface NeedsAttentionItem {
  id: string;
  type: NeedsAttentionType;
  urgencyRank: number;
  title: string;
  detail: string;
  primaryActionLabel: string;
  secondaryActionLabel?: string;
  ingredientId?: IngredientId;
  productId?: ProductId;
  refundId?: RefundId;
  orderId?: OrderId;
  ticketId?: TicketId;
  hasDeliveryDraft?: boolean;
  deliveryDraftId?: string;
}

// explain:start admin-overview-and-attention
export function selectAdminNeedsAttention(
  state: AlbaStoreState
): NeedsAttentionItem[] {
  const items: NeedsAttentionItem[] = [];

  const activeShift = selectActiveShift(state);
  if (!activeShift) {
    items.push({
      id: 'attn-shift-closed',
      type: 'SHIFT_NOT_OPEN',
      urgencyRank: 1,
      title: 'Shift not opened yet',
      detail: 'Register is locked at Shift Gate during opening hours.',
      primaryActionLabel: 'Open shift on POS',
    });
  }
// explain:end admin-overview-and-attention

  // 2. Late KDS tickets (> 5 minutes)
  const queue = selectTicketQueue(state, 'ALL');
  for (const q of queue) {
    if (
      q.priority.isLatePinned ||
      q.priority.timerTier === 'LATE' ||
      q.priority.timerTier === 'VERY_LATE'
    ) {
      const mins = Math.floor(q.priority.elapsedSeconds / 60);
      items.push({
        id: `attn-ticket-late-${q.ticket.id}`,
        type: 'LATE_TICKET',
        urgencyRank: 2,
        title: `Late ticket · Order #${q.order.orderNumber} (${q.ticket.station})`,
        detail: `${mins} min elapsed · ${q.priority.primaryReason}`,
        primaryActionLabel: 'Open on KDS',
        ticketId: q.ticket.id,
        orderId: q.order.id,
      });
    }
  }

  // 3. Out-of-stock ingredients & auto-paused items
  const stockAlerts = selectStockAlerts(state);
  for (const alert of stockAlerts) {
    const draft = (state.deliveryDrafts || []).find((d) =>
      d.lines.some((l) => l.ingredientId === alert.ingredientId)
    );
    if (alert.status === 'OUT') {
      items.push({
        id: `attn-ing-out-${alert.ingredientId}`,
        type: 'INGREDIENT_OUT',
        urgencyRank: 3,
        title: `${alert.ingredientName} is out of stock (0 ${alert.unit})`,
        detail: `Auto-paused: ${
          alert.affectedProductNames.slice(0, 4).join(', ') || 'Menu options'
        }${
          alert.affectedProductNames.length > 4
            ? ` +${alert.affectedProductNames.length - 4} more`
            : ''
        }`,
        primaryActionLabel: draft ? 'Receive' : 'Receive delivery',
        ingredientId: alert.ingredientId,
        hasDeliveryDraft: Boolean(draft),
        deliveryDraftId: draft?.id,
      });
    }
  }

  // 4. Active rush pause suggestions (only when enabled in settings and queue is BUSY/RUSH)
  const rushState = selectRushState(state);
  if (
    state.config.rushEngine.pauseSuggestionsEnabled &&
    rushState.level !== 'NORMAL'
  ) {
    const suggestions = selectPauseSuggestions(state);
    for (const s of suggestions) {
      if (
        s.estimatedSavedMinutesPerOrder >=
        state.config.rushEngine.minPauseImpactMinutes
      ) {
        items.push({
          id: `attn-pause-sug-${s.productId}`,
          type: 'PAUSE_SUGGESTION',
          urgencyRank: 4,
          title: `Pause ${s.productName} for ${s.suggestedDurationMinutes} min?`,
          detail: s.impactStatement,
          primaryActionLabel: `Pause ${s.suggestedDurationMinutes}m`,
          secondaryActionLabel: 'Dismiss',
          productId: s.productId,
        });
      }
    }
  }

  // 5. Pending refund approvals
  const pendingRefunds = state.refunds.filter((r) => r.status === 'PENDING');
  for (const ref of pendingRefunds) {
    const ord = state.orders.find((o) => o.id === ref.orderId);
    items.push({
      id: `attn-refund-${ref.id}`,
      type: 'PENDING_REFUND',
      urgencyRank: 5,
      title: `Pending refund approval · $${(ref.amountCents / 100).toFixed(2)}`,
      detail: `Order #${ref.orderNumber}${
        ord?.customerName ? ` (${ord.customerName})` : ''
      } · Reason: ${ref.reason}`,
      primaryActionLabel: 'Approve',
      secondaryActionLabel: 'Reject',
      refundId: ref.id,
      orderId: ref.orderId,
    });
  }

  // 6. Unpaid QR orders waiting for counter settlement
  const unpaidQrOrders = state.orders.filter(
    (o) =>
      o.status !== 'CLOSED' &&
      o.status !== 'VOIDED' &&
      (o.source === 'QR' || o.isUnpaidQrOrder) &&
      selectOrderTotals(state, o.id).remainingDueCents > 0
  );
  for (const ord of unpaidQrOrders) {
    const due = selectOrderTotals(state, ord.id).remainingDueCents;
    const tableLabel = ord.tableId
      ? state.tables.find((t) => t.id === ord.tableId)?.label
      : 'Takeaway';
    items.push({
      id: `attn-unpaid-qr-${ord.id}`,
      type: 'UNPAID_QR_ORDER',
      urgencyRank: 6,
      title: `Unpaid QR order · Order #${ord.orderNumber} ($${(
        due / 100
      ).toFixed(2)})`,
      detail: `${tableLabel || 'Table'} · Pay at counter selected`,
      primaryActionLabel: 'View order',
      orderId: ord.id,
    });
  }

  // 7. Low-stock ingredients at or below reorder level
  for (const alert of stockAlerts) {
    if (alert.status === 'LOW') {
      const draft = (state.deliveryDrafts || []).find((d) =>
        d.lines.some((l) => l.ingredientId === alert.ingredientId)
      );
      items.push({
        id: `attn-ing-low-${alert.ingredientId}`,
        type: 'INGREDIENT_LOW',
        urgencyRank: 7,
        title: `${alert.ingredientName} at low stock (${alert.onHand} / ${alert.reorderLevel} ${alert.unit})`,
        detail: `Affects ${
          alert.affectedProductNames.slice(0, 3).join(', ') || 'menu items'
        }`,
        primaryActionLabel: draft ? 'Receive' : 'Create delivery draft',
        ingredientId: alert.ingredientId,
        hasDeliveryDraft: Boolean(draft),
        deliveryDraftId: draft?.id,
      });
    }
  }

  return items.sort((a, b) => a.urgencyRank - b.urgencyRank);
}

export interface AdminProductLedgerRow {
  product: Product;
  categoryName: string;
  availability: AvailabilityResult;
  recipeCostTable: ProductRecipeCostTable;
  mediumCostCents: Cents;
  mediumMarginPercent: number;
  mediumServingsPossible: number;
  orderCount14d: number;
  salesTrace7d: number[];
}

export function selectAdminProductLedger(
  state: AlbaStoreState,
  filters?: {
    categoryId?: string;
    station?: 'ALL' | StationCode;
    statusFilter?: 'ALL' | 'AVAILABLE' | 'LOW' | 'PAUSED' | 'OUT' | 'INACTIVE' | 'ARCHIVED';
    searchQuery?: string;
  }
): AdminProductLedgerRow[] {
  const q = (filters?.searchQuery || '').trim().toLowerCase();
  const catFilter = filters?.categoryId || 'ALL';
  const stationFilter = filters?.station || 'ALL';
  const statusFilter = filters?.statusFilter || 'ALL';

  return state.products
    .filter((p) => {
      if (statusFilter !== 'ARCHIVED' && p.isArchived) return false;
      if (statusFilter === 'ARCHIVED' && !p.isArchived) return false;
      if (catFilter !== 'ALL' && p.categoryId !== catFilter) return false;
      if (stationFilter !== 'ALL' && p.station !== stationFilter) return false;
      if (q) {
        const catName =
          state.categories
            .find((c) => c.id === p.categoryId)
            ?.name.toLowerCase() || '';
        const matches =
          p.name.toLowerCase().includes(q) ||
          p.slug.toLowerCase().includes(q) ||
          catName.includes(q) ||
          p.aliases.some((a) => a.toLowerCase().includes(q));
        if (!matches) return false;
      }
      return true;
    })
    .map((product) => {
      const categoryName =
        state.categories.find((c) => c.id === product.categoryId)?.name ||
        'Uncategorized';
      const avail = selectProductAvailability(state, product.id, 'Medium');
      const recipeCostTable = calculateProductRecipeCostTable(
        product,
        state.recipes,
        state.ingredients,
        state.modifierOptions,
        state.productModifierLinks
      );

      const medRow =
        recipeCostTable.sizeBreakdowns.find((s) => s.size === 'Medium') ||
        recipeCostTable.sizeBreakdowns[0];

      const orderCount14d = state.historicalProductCounts[product.id] || 0;
      const dailyAvg = orderCount14d / 14;
      const salesTrace7d = [0.85, 0.92, 1.05, 0.96, 1.12, 1.18, 1.0].map(
        (f, idx) =>
          Math.max(
            1,
            Math.round(dailyAvg * f + ((product.basePriceCents + idx) % 3) - 1)
          )
      );

      return {
        product,
        categoryName,
        availability: avail,
        recipeCostTable,
        mediumCostCents: medRow.costCents,
        mediumMarginPercent: medRow.marginPercent,
        mediumServingsPossible: medRow.servingsPossible,
        orderCount14d,
        salesTrace7d,
      };
    })
    .filter((row) => {
      if (statusFilter === 'ALL' || statusFilter === 'ARCHIVED') return true;
      if (statusFilter === 'INACTIVE') return !row.product.isActive;
      if (statusFilter === 'PAUSED') return row.availability.status === 'PAUSED';
      if (statusFilter === 'OUT')
        return row.availability.status === 'UNAVAILABLE' && row.product.isActive;
      if (statusFilter === 'LOW') return row.availability.status === 'LOW';
      if (statusFilter === 'AVAILABLE')
        return row.availability.status === 'AVAILABLE';
      return true;
    });
}

export function selectProductRecipeCostTable(
  state: AlbaStoreState,
  productId: ProductId
): ProductRecipeCostTable | null {
  const product = state.products.find((p) => p.id === productId);
  if (!product) return null;
  return calculateProductRecipeCostTable(
    product,
    state.recipes,
    state.ingredients,
    state.modifierOptions,
    state.productModifierLinks
  );
}

export function selectWhatBreaksIfIngredientOut(
  state: AlbaStoreState,
  ingredientId: IngredientId
): WhatBreaksIfResult | null {
  const ing = state.ingredients[ingredientId];
  if (!ing) return null;
  return simulateWhatBreaksIfIngredientOut(
    ing,
    state.products.filter((p) => !p.isArchived),
    state.recipes,
    state.modifierOptions,
    state.ingredients
  );
}

export function selectAdminInventoryLedger(
  state: AlbaStoreState,
  filters?: {
    statusFilter?: 'ALL' | 'OUT' | 'LOW' | 'OK';
    supplierFilter?: string;
    searchQuery?: string;
  }
): {
  rows: IngredientCoverSummary[];
  suppliers: string[];
  outCount: number;
  lowCount: number;
  okCount: number;
} {
  const allRows: IngredientCoverSummary[] = Object.values(state.ingredients)
    .filter((ing) => !ing.isArchived)
    .map((ing) =>
      calculateIngredientUsageAndCover(
        ing,
        state.products.filter((p) => !p.isArchived),
        state.recipes,
        state.modifierOptions,
        state.productModifierLinks,
        state.historicalProductCounts,
        state.stockMovements,
        state.config.targetCoverDays
      )
    );

  // Urgency sort: OUT first, then LOW, then OK; within same status sort by daysOfCover ascending
  allRows.sort((a, b) => {
    const rank = (s: 'OUT' | 'LOW' | 'OK') =>
      s === 'OUT' ? 0 : s === 'LOW' ? 1 : 2;
    if (rank(a.status) !== rank(b.status)) {
      return rank(a.status) - rank(b.status);
    }
    return a.daysOfCover - b.daysOfCover;
  });

  const outCount = allRows.filter((r) => r.status === 'OUT').length;
  const lowCount = allRows.filter((r) => r.status === 'LOW').length;
  const okCount = allRows.filter((r) => r.status === 'OK').length;

  const suppliers = Array.from(
    new Set(
      Object.values(state.ingredients)
        .map((i) => i.supplier || 'General Supplier')
        .filter(Boolean)
    )
  ).sort();

  const q = (filters?.searchQuery || '').trim().toLowerCase();
  const statusFilter = filters?.statusFilter || 'ALL';
  const supplierFilter = filters?.supplierFilter || 'ALL';

  const filtered = allRows.filter((r) => {
    if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
    if (
      supplierFilter !== 'ALL' &&
      (r.ingredient.supplier || 'General Supplier') !== supplierFilter
    ) {
      return false;
    }
    if (q) {
      const matchName = r.ingredient.name.toLowerCase().includes(q);
      const matchSupplier = (r.ingredient.supplier || '')
        .toLowerCase()
        .includes(q);
      const matchProd = r.usedInProducts.some((u) =>
        u.productName.toLowerCase().includes(q)
      );
      if (!matchName && !matchSupplier && !matchProd) return false;
    }
    return true;
  });

  return {
    rows: filtered,
    suppliers,
    outCount,
    lowCount,
    okCount,
  };
}

export function selectSuggestedReorderList(
  state: AlbaStoreState
): IngredientCoverSummary[] {
  const ledger = selectAdminInventoryLedger(state);
  return ledger.rows.filter(
    (r) => r.status === 'OUT' || r.status === 'LOW' || r.suggestedReorderQty > 0
  );
}

export interface AdminOrderRowView {
  order: Order;
  totals: OrderTotals;
  tableLabel?: string;
  itemsSummary: string;
  paymentStateLabel: 'Paid' | 'Unpaid' | 'Partial' | 'Refunded';
  paymentMethodLabel: string;
  prepSeconds?: number;
  refunds: Refund[];
  isHistoricalArchive?: boolean;
}

/**
 * Deterministically synthesizes historical archive orders on demand from `historicalDailyBuckets`
 * so the 2,100+ 14-day order history can be browsed, searched, and cursor-paginated ("Load more")
 * without bloating localStorage.
 */
function buildSyntheticHistoricalOrders(
  state: AlbaStoreState,
  maxCount: number
): AdminOrderRowView[] {
  const rows: AdminOrderRowView[] = [];
  const prods = state.products;
  if (prods.length === 0) return rows;

  let synthOrderNum = 100;
  for (let bIdx = state.historicalDailyBuckets.length - 1; bIdx >= 0; bIdx--) {
    const bucket = state.historicalDailyBuckets[bIdx];
    const dayStartMs = new Date(`${bucket.dateIso}T07:15:00.000Z`).getTime();
    for (let i = 0; i < bucket.orderCount && rows.length < maxCount; i++) {
      const p1 = prods[(bIdx * 7 + i * 3) % prods.length];
      const p2 = i % 2 === 0 ? prods[(bIdx * 5 + i * 5 + 1) % prods.length] : null;
      const createdAt = dayStartMs + i * 4 * 60 * 1000;
      const prepSec = 95 + ((bIdx + i) % 85);
      const source: OrderSource =
        i % 5 === 0 ? 'QR' : i % 7 === 0 ? 'TAKEAWAY' : 'POS';
      const table =
        source === 'QR' || i % 3 === 0
          ? state.tables[(i + bIdx) % state.tables.length]
          : undefined;

      const lines: OrderLine[] = [
        {
          id: `hist-line-${bucket.dateIso}-${i}-1` as any,
          productId: p1.id,
          snapshotName: p1.name,
          artKey: p1.artKey,
          station: p1.station,
          qty: 1,
          baseUnitPriceCents: p1.basePriceCents,
          unitPriceCents: p1.basePriceCents,
          prepSecondsPerUnit: p1.prepSeconds,
          selectedOptions: [],
          note: '',
          allergyFlag: 'None',
          status: 'SERVED',
        },
      ];
      if (p2) {
        lines.push({
          id: `hist-line-${bucket.dateIso}-${i}-2` as any,
          productId: p2.id,
          snapshotName: p2.name,
          artKey: p2.artKey,
          station: p2.station,
          qty: 1,
          baseUnitPriceCents: p2.basePriceCents,
          unitPriceCents: p2.basePriceCents,
          prepSecondsPerUnit: p2.prepSeconds,
          selectedOptions: [],
          note: '',
          allergyFlag: 'None',
          status: 'SERVED',
        });
      }

      const subtotalCents = lines.reduce(
        (s, l) => s + l.unitPriceCents * l.qty,
        0
      );
      const taxCents = calculateTaxCents(
        subtotalCents,
        state.config.defaultTaxRateBasisPoints
      );
      const totalCents = subtotalCents + taxCents;
      const orderNum = 1000 + synthOrderNum++;
      const guestNames = [
        'Claire M.',
        'Julian R.',
        'Hannah T.',
        'Lucas V.',
        'Evelyn S.',
        'Omar K.',
        'Tessa B.',
        'Noah D.',
      ];
      const customerName = guestNames[(bIdx + i) % guestNames.length];

      const synthOrder: Order = {
        id: `ord-hist-${bucket.dateIso}-${i}` as OrderId,
        orderNumber: orderNum,
        source,
        type: table ? 'DINE_IN' : 'TAKE_AWAY',
        tableId: table?.id,
        customerName,
        status: 'CLOSED',
        lines,
        notes: '',
        createdAt,
        sentAt: createdAt + 15000,
        preparingAt: createdAt + 35000,
        readyAt: createdAt + prepSec * 1000,
        servedAt: createdAt + (prepSec + 45) * 1000,
        closedAt: createdAt + (prepSec + 45) * 1000,
      };

      rows.push({
        order: synthOrder,
        totals: {
          subtotalCents,
          taxCents,
          tipCents: 100,
          totalCents,
          paidPrincipalCents: totalCents,
          paidTipCents: 100,
          refundedCents: 0,
          remainingDueCents: 0,
        },
        tableLabel: table?.label,
        itemsSummary: lines.map((l) => `${l.qty}× ${l.snapshotName}`).join(', '),
        paymentStateLabel: 'Paid',
        paymentMethodLabel: i % 4 === 0 ? 'CASH' : i % 3 === 0 ? 'WALLET' : 'CARD',
        prepSeconds: prepSec,
        refunds: [],
        isHistoricalArchive: true,
      });
    }
  }
  return rows;
}

export interface AdminOrdersFilter {
  searchQuery?: string;
  statusFilter?: 'ALL' | OrderStatus;
  sourceFilter?: 'ALL' | OrderSource;
  dateRange?: 'TODAY' | 'YESTERDAY' | 'LAST_7D' | 'LAST_14D';
  paymentFilter?: 'ALL' | 'PAID' | 'UNPAID' | 'REFUNDED' | 'PENDING_REFUND';
}

export function selectAdminOrdersLedger(
  state: AlbaStoreState,
  filters?: AdminOrdersFilter,
  limit = 25
): {
  rows: AdminOrderRowView[];
  totalMatchingCount: number;
  hasMore: boolean;
  pendingRefunds: Refund[];
} {
  const liveOrders = state.orders
    .filter(
      (o) =>
        !(
          o.status === 'OPEN' &&
          o.lines.filter((l) => l.status !== 'REMOVED').length === 0
        )
    )
    .sort((a, b) => b.createdAt - a.createdAt);

  const liveRows: AdminOrderRowView[] = liveOrders.map((order) => {
    const totals = selectOrderTotals(state, order.id);
    const tableLabel = order.tableId
      ? state.tables.find((t) => t.id === order.tableId)?.label
      : undefined;
    const activeLines = order.lines.filter((l) => l.status !== 'REMOVED');
    const itemsSummary = activeLines
      .map((l) => `${l.qty}× ${l.snapshotName}`)
      .join(', ');

    const orderPayments = state.payments.filter(
      (p) => p.orderId === order.id && p.status === 'COMPLETED'
    );
    const orderRefunds = state.refunds.filter((r) => r.orderId === order.id);

    let paymentStateLabel: AdminOrderRowView['paymentStateLabel'] = 'Unpaid';
    if (totals.refundedCents > 0) {
      paymentStateLabel = 'Refunded';
    } else if (totals.remainingDueCents === 0 && totals.totalCents > 0) {
      paymentStateLabel = 'Paid';
    } else if (totals.paidPrincipalCents > 0) {
      paymentStateLabel = 'Partial';
    }

    const paymentMethodLabel =
      orderPayments.length > 0
        ? Array.from(new Set(orderPayments.map((p) => p.method))).join(' + ')
        : order.isUnpaidQrOrder
        ? 'Counter due'
        : 'Unpaid';

    const prepSeconds =
      order.readyAt && order.sentAt
        ? Math.max(15, Math.floor((order.readyAt - order.sentAt) / 1000))
        : undefined;

    return {
      order,
      totals,
      tableLabel,
      itemsSummary,
      paymentStateLabel,
      paymentMethodLabel,
      prepSeconds,
      refunds: orderRefunds,
      isHistoricalArchive: false,
    };
  });

  const dateRange = filters?.dateRange || 'LAST_14D';
  const includeHistory = dateRange !== 'TODAY';
  const historicalNeed = includeHistory ? Math.max(120, limit + 40) : 0;
  const synthRows = includeHistory
    ? buildSyntheticHistoricalOrders(state, historicalNeed)
    : [];

  const combined = [...liveRows, ...synthRows];

  const oneDayMs = 24 * 3600 * 1000;
  const startOfToday = state.now - 12 * 3600 * 1000;
  const q = (filters?.searchQuery || '').trim().toLowerCase();
  const statusFilter = filters?.statusFilter || 'ALL';
  const sourceFilter = filters?.sourceFilter || 'ALL';
  const paymentFilter = filters?.paymentFilter || 'ALL';

  const matching = combined.filter((row) => {
    if (dateRange === 'TODAY' && row.order.createdAt < startOfToday)
      return false;
    if (
      dateRange === 'YESTERDAY' &&
      (row.order.createdAt >= startOfToday ||
        row.order.createdAt < startOfToday - oneDayMs * 1.5)
    ) {
      return false;
    }
    if (
      dateRange === 'LAST_7D' &&
      row.order.createdAt < state.now - 7 * oneDayMs
    ) {
      return false;
    }
    if (statusFilter !== 'ALL' && row.order.status !== statusFilter)
      return false;
    if (sourceFilter !== 'ALL' && row.order.source !== sourceFilter)
      return false;

    if (paymentFilter === 'PAID' && row.paymentStateLabel !== 'Paid')
      return false;
    if (paymentFilter === 'UNPAID' && row.paymentStateLabel !== 'Unpaid')
      return false;
    if (
      paymentFilter === 'REFUNDED' &&
      row.paymentStateLabel !== 'Refunded' &&
      row.refunds.length === 0
    ) {
      return false;
    }
    if (
      paymentFilter === 'PENDING_REFUND' &&
      !row.refunds.some((r) => r.status === 'PENDING')
    ) {
      return false;
    }

    if (q) {
      const numMatch = `#${row.order.orderNumber}`.includes(q) || String(row.order.orderNumber).includes(q);
      const nameMatch = (row.order.customerName || '')
        .toLowerCase()
        .includes(q);
      const itemMatch = row.itemsSummary.toLowerCase().includes(q);
      const tableMatch = (row.tableLabel || '').toLowerCase().includes(q);
      if (!numMatch && !nameMatch && !itemMatch && !tableMatch) return false;
    }
    return true;
  });

  // If viewing full 14-day history with no restrictive filters, reflect the full 2,100+ historical order count
  const isUnfiltered14d =
    dateRange === 'LAST_14D' &&
    !q &&
    statusFilter === 'ALL' &&
    sourceFilter === 'ALL' &&
    paymentFilter === 'ALL';

  const totalMatchingCount = isUnfiltered14d
    ? state.totalHistoricalOrderCount
    : matching.length;

  const sliced = matching.slice(0, limit);
  const pendingRefunds = state.refunds.filter((r) => r.status === 'PENDING');

  return {
    rows: sliced,
    totalMatchingCount,
    hasMore: sliced.length < totalMatchingCount,
    pendingRefunds,
  };
}

export function selectAuditLog(
  state: AlbaStoreState,
  filters?: {
    actionType?: 'ALL' | AuditActionType;
    searchQuery?: string;
  }
): AuditLogEntry[] {
  const entries = state.auditLog || [];
  const actionType = filters?.actionType || 'ALL';
  const q = (filters?.searchQuery || '').trim().toLowerCase();

  return entries.filter((e) => {
    if (actionType !== 'ALL' && e.actionType !== actionType) return false;
    if (q) {
      const m =
        e.targetLabel.toLowerCase().includes(q) ||
        e.actorName.toLowerCase().includes(q) ||
        e.beforeValue.toLowerCase().includes(q) ||
        e.afterValue.toLowerCase().includes(q) ||
        (e.note || '').toLowerCase().includes(q);
      if (!m) return false;
    }
    return true;
  });
}

export function selectCurrentRosterSlot(state: AlbaStoreState): {
  weekday: WeekdayCode;
  slot: RosterShiftSlot;
  rosteredStaffIds: StaffId[];
  rosteredBaristasCount: number;
} {
  const d = new Date(state.now);
  const dayMap: WeekdayCode[] = [
    'SUN',
    'MON',
    'TUE',
    'WED',
    'THU',
    'FRI',
    'SAT',
  ];
  const weekday = dayMap[d.getUTCDay()] || 'TUE';
  const hour = d.getUTCHours();
  const slot: RosterShiftSlot =
    hour < 11 ? 'MORNING' : hour < 15 ? 'MIDDAY' : 'AFTERNOON';

  const roster = state.weeklyRoster;
  const rosteredStaffIds = roster?.[weekday]?.[slot] || [];
  const rosteredBaristasCount = rosteredStaffIds.filter((id) => {
    const member = state.staff.find((s) => s.id === id);
    return member && member.role === 'BARISTA' && member.isActive !== false;
  }).length;

  return {
    weekday,
    slot,
    rosteredStaffIds,
    rosteredBaristasCount: Math.max(1, rosteredBaristasCount),
  };
}

export interface RolePermissionRow {
  capability: string;
  category: 'Orders & POS' | 'Preparation (KDS)' | 'Inventory & Menu' | 'Financial & Admin';
  CASHIER: boolean;
  BARISTA: boolean;
  MANAGER: boolean;
  GUEST: boolean;
}

export function selectRolePermissionsMatrix(): RolePermissionRow[] {
  return [
    {
      capability: 'Open & close cash register shift',
      category: 'Orders & POS',
      CASHIER: true,
      BARISTA: false,
      MANAGER: true,
      GUEST: false,
    },
    {
      capability: 'Create orders, split checks & take payment',
      category: 'Orders & POS',
      CASHIER: true,
      BARISTA: false,
      MANAGER: true,
      GUEST: false,
    },
    {
      capability: 'Place QR table & takeaway orders',
      category: 'Orders & POS',
      CASHIER: true,
      BARISTA: false,
      MANAGER: true,
      GUEST: true,
    },
    {
      capability: 'Request refund on paid order',
      category: 'Financial & Admin',
      CASHIER: true,
      BARISTA: false,
      MANAGER: true,
      GUEST: false,
    },
    {
      capability: 'Approve or reject pending refunds',
      category: 'Financial & Admin',
      CASHIER: false,
      BARISTA: false,
      MANAGER: true,
      GUEST: false,
    },
    {
      capability: 'Start, complete & remake KDS station tickets',
      category: 'Preparation (KDS)',
      CASHIER: false,
      BARISTA: true,
      MANAGER: true,
      GUEST: false,
    },
    {
      capability: 'Pause product for 15 minutes during rush',
      category: 'Preparation (KDS)',
      CASHIER: false,
      BARISTA: true,
      MANAGER: true,
      GUEST: false,
    },
    {
      capability: 'Edit menu prices, recipes & modifier groups',
      category: 'Inventory & Menu',
      CASHIER: false,
      BARISTA: false,
      MANAGER: true,
      GUEST: false,
    },
    {
      capability: 'Receive deliveries, count stock & set reorder levels',
      category: 'Inventory & Menu',
      CASHIER: false,
      BARISTA: false,
      MANAGER: true,
      GUEST: false,
    },
    {
      capability: 'Manage staff roster, rotate QR tokens & update settings',
      category: 'Financial & Admin',
      CASHIER: false,
      BARISTA: false,
      MANAGER: true,
      GUEST: false,
    },
  ];
}

export interface AdminTableBoardItem {
  table: Table;
  statusLabel: 'Free' | 'Occupied' | 'Has unpaid QR order';
  openCheck: TableOpenCheckSummary | null;
  elapsedMinutes: number;
  qrPath: string;
}

export function selectAdminTableBoard(state: AlbaStoreState): {
  zones: DiningZone[];
  tablesByZone: Record<string, AdminTableBoardItem[]>;
  allTables: AdminTableBoardItem[];
} {
  const zones = [...(state.zones || [])].sort(
    (a, b) => a.sortOrder - b.sortOrder
  );
  const statuses = selectTableStatuses(state);

  const allTables: AdminTableBoardItem[] = state.tables.map((table) => {
    const st = statuses.find((s) => s.table.id === table.id);
    const openCheck = selectTableOpenCheck(state, table.id);
    const hasUnpaidQr =
      (openCheck && openCheck.unpaidQrOrderCount > 0) ||
      Boolean(st?.hasQrOrder && (st?.combinedUnpaidCents || 0) > 0);

    const statusLabel: AdminTableBoardItem['statusLabel'] = hasUnpaidQr
      ? 'Has unpaid QR order'
      : st?.status === 'OCCUPIED'
      ? 'Occupied'
      : 'Free';

    return {
      table,
      statusLabel,
      openCheck: openCheck && openCheck.openOrders.length > 0 ? openCheck : null,
      elapsedMinutes: st?.elapsedMinutes || 0,
      qrPath: `#/t/${table.id}`,
    };
  });

  const tablesByZone: Record<string, AdminTableBoardItem[]> = {};
  for (const z of zones) {
    tablesByZone[z.name] = allTables.filter((t) => t.table.zone === z.name);
  }

  return {
    zones,
    tablesByZone,
    allTables,
  };
}

