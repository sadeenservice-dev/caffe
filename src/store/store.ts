import { CafeConfig } from '../domain/config';
import {
  Allergen,
  AllergyFlag,
  asId,
  AuditActionType,
  AuditLogEntry,
  AuditLogId,
  CashDenominations,
  Category,
  CategoryId,
  Cents,
  DeliveryDraft,
  DeliveryDraftId,
  DeliveryId,
  DeliveryLine,
  DiningZone,
  DomainEvent,
  DomainEventId,
  DraftId,
  DrinkSizeName,
  GuestSessionState,
  Ingredient,
  IngredientId,
  IngredientUnit,
  ModifierGroup,
  ModifierGroupCode,
  ModifierGroupId,
  ModifierOption,
  ModifierOptionId,
  NotificationId,
  Order,
  OrderId,
  OrderLine,
  OrderLineId,
  OrderSplitState,
  OrderType,
  PaymentId,
  PaymentMethod,
  Product,
  ProductId,
  ProductModifierLink,
  Recipe,
  RecipeLine,
  RefundId,
  RosterShiftSlot,
  SelectedOptionSnapshot,
  SessionRole,
  ShiftId,
  Staff,
  StaffId,
  StationCode,
  StockMovement,
  StockMovementId,
  Table,
  TableId,
  Ticket,
  TicketId,
  WeekdayCode,
  WeeklyRoster,
} from '../domain/types';
import {
  evaluateQrAntiSpam,
  resolveTableTokenPure,
  TableTokenResolution,
} from '../logic/customerQr';
import {
  availability,
  deplete,
  resolveUnitRecipeRequirements,
} from '../logic/inventory';
import {
  calculateCashChange,
  calculateShiftCashSummary,
  calculateTipFromPercentage,
  calculateUnitPriceCents,
  describeCashDiscrepancy,
} from '../logic/pricing';
import {
  describeStockCountDiscrepancy,
  validateRecipeLines,
} from '../logic/recipes';
import {
  canMergeOrderLines,
  canTransitionOrderStatus,
  deriveOrderStatusFromTickets,
  mergeOrdersForTable,
} from '../logic/stateMachine';
import { AlbaStoreState, buildSeedState } from '../seed/seed';
import {
  formatKdsLinePattern,
  selectActiveShift,
  selectActiveShiftMetrics,
  selectCurrentRosterSlot,
  selectLiveWaitEstimate,
  selectOrderTotals,
  selectPauseSuggestions,
  selectPickupSlots,
  selectProductAvailability,
  selectRushState,
  selectTableOpenCheck,
} from './selectors';

/**
 * One Store, One Simulated Clock, One Event Bus.
 * Every state mutation goes through a named command, validates invariants,
 * updates state atomically, and triggers the event propagation layer.
 */

const STORAGE_KEY = 'alba_coffee_store_v1';

export interface CommandResult<T = void> {
  ok: boolean;
  error?: string;
  warningRequiresConfirm?: boolean;
  data?: T;
}

export interface AddLineInput {
  productId: ProductId;
  qty: number;
  selectedOptionIds: ModifierOptionId[];
  note?: string;
  allergyFlag?: AllergyFlag;
  allergyOtherText?: string;
}

export interface TakePaymentInput {
  orderId: OrderId;
  method: PaymentMethod;
  amountCents: Cents;
  tipCents: Cents;
  tenderedCents?: Cents;
  idempotencyKey: string;
  simulateDecline?: boolean;
  payerIndex?: number;
  payerLabel?: string;
}

type Listener = () => void;

export class AlbaStore {
  private state: AlbaStoreState;
  private listeners = new Set<Listener>();
  private eventCounter = 1000;

  constructor(initialSeed?: number) {
    this.state = this.loadFromStorage(initialSeed);
  }

  private loadFromStorage(seed?: number): AlbaStoreState {
    if (seed !== undefined) {
      return buildSeedState(seed);
    }
    const fallback = buildSeedState();
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as AlbaStoreState;
          if (parsed && parsed.products && parsed.ingredients && parsed.orders) {
            return {
              ...fallback,
              ...parsed,
              config: {
                ...fallback.config,
                ...(parsed.config || {}),
                waitEngine: {
                  ...fallback.config.waitEngine,
                  ...(parsed.config?.waitEngine || {}),
                },
                rushEngine: {
                  ...fallback.config.rushEngine,
                  ...(parsed.config?.rushEngine || {}),
                },
                ticketPriority: {
                  ...fallback.config.ticketPriority,
                  ...(parsed.config?.ticketPriority || {}),
                },
                customerQr: {
                  ...fallback.config.customerQr,
                  ...(parsed.config?.customerQr || {}),
                },
              },
              zones: parsed.zones || fallback.zones,
              weeklyRoster: parsed.weeklyRoster || fallback.weeklyRoster,
              deliveryDrafts: parsed.deliveryDrafts || fallback.deliveryDrafts,
              auditLog: parsed.auditLog || fallback.auditLog,
            };
          }
        }
      }
    } catch {
      // Storage blocked or empty — fallback cleanly to seed
    }
    return fallback;
  }

  private persist(): void {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      }
    } catch {
      // Ignore quota or privacy mode errors
    }
  }

  public getState(): AlbaStoreState {
    return this.state;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.persist();
    for (const listener of Array.from(this.listeners)) {
      listener();
    }
  }

  // explain:start event-bus-and-commands
  private emitEvent(
    event: Omit<DomainEvent, 'id' | 'timestamp'>
  ): DomainEvent {
    const fullEvent: DomainEvent = {
      ...event,
      id: asId<DomainEventId>(`evt-${this.state.now}-${this.eventCounter++}`),
      timestamp: this.state.now,
    };
    this.state = {
      ...this.state,
      events: [fullEvent, ...this.state.events].slice(0, 80),
    };
    return fullEvent;
  }
// explain:end event-bus-and-commands

  private addAuditEntry(input: {
    actionType: AuditActionType;
    targetLabel: string;
    beforeValue: string;
    afterValue: string;
    note?: string;
    actorStaffId?: StaffId;
  }): AuditLogEntry {
    const managerFallback =
      this.state.staff.find(
        (s) => s.id === (input.actorStaffId || this.state.session.staffId)
      ) ||
      this.state.staff.find((s) => s.role === 'MANAGER') ||
      this.state.staff[0];

    const entry: AuditLogEntry = {
      id: asId<AuditLogId>(`aud-${this.state.now}-${this.eventCounter++}`),
      timestamp: this.state.now,
      actorStaffId: managerFallback.id,
      actorName: managerFallback.name,
      actorRole: managerFallback.role,
      actionType: input.actionType,
      targetLabel: input.targetLabel,
      beforeValue: input.beforeValue,
      afterValue: input.afterValue,
      note: input.note?.trim() || undefined,
    };

    this.state = {
      ...this.state,
      auditLog: [entry, ...(this.state.auditLog || [])].slice(0, 200),
    };

    return entry;
  }

  private addNotification(
    notif: Omit<
      AlbaStoreState['notifications'][number],
      'id' | 'createdAt' | 'read'
    >
  ): void {
    const newNotif = {
      ...notif,
      id: asId<NotificationId>(`notif-${this.state.now}-${this.eventCounter++}`),
      createdAt: this.state.now,
      read: false,
    };
    this.state = {
      ...this.state,
      notifications: [newNotif, ...this.state.notifications].slice(0, 50),
    };
  }

  // --- Clock & Demo Session Commands ---

  public resetDemo(seedNumber?: number): CommandResult {
    this.state = buildSeedState(seedNumber);
    this.notify();
    return { ok: true };
  }

  public startNewDayAtShiftGate(): CommandResult {
    // Resets to a clean morning before the shift is opened so the Shift Gate can be demonstrated immediately
    const fresh = buildSeedState();
    const closedYesterdayShift = {
      ...fresh.shifts[0],
      id: asId<ShiftId>('shift-yesterday'),
      openedAt: fresh.now - 24 * 3600 * 1000,
      closedAt: fresh.now - 14 * 3600 * 1000,
      countedCashCents: 26100,
      differenceCents: 0,
    };
    this.state = {
      ...fresh,
      shifts: [closedYesterdayShift],
      activeShiftId: null,
      activePosOrderId: null,
    };
    this.notify();
    return { ok: true };
  }

  public advanceTime(minutes: number): CommandResult {
    const deltaMs = Math.max(0, Math.round(minutes * 60 * 1000));
    if (deltaMs === 0) return { ok: true };
    const nextNow = this.state.now + deltaMs;
    this.state = {
      ...this.state,
      now: nextNow,
    };
    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true };
  }

  /**
   * Synchronizes Rush state (`NORMAL | BUSY | RUSH`), auto-compact KDS mode,
   * pause suggestion events, and automatic product resumption when pause timers expire
   * or when the queue calms back to NORMAL.
   */
  private syncRushAndAutoResume(): void {
    const now = this.state.now;
    const rushState = selectRushState(this.state);
    const prevLevel = this.state.lastRushLevel || 'NORMAL';

    // 1. Check for products whose pause duration expired OR whose rush-suggested pause cleared because queue returned to NORMAL
    const resumedProducts: { id: ProductId; name: string; reason: string }[] = [];
    const updatedProducts = this.state.products.map((prod) => {
      if (!prod.pausedReason) return prod;
      const timerExpired =
        prod.pausedUntil !== undefined && now >= prod.pausedUntil;
      const rushCalmed =
        rushState.level === 'NORMAL' && Boolean(prod.pausedByRushSuggestion);

      if (timerExpired || rushCalmed) {
        resumedProducts.push({
          id: prod.id,
          name: prod.name,
          reason: rushCalmed
            ? 'Queue calmed below rush threshold'
            : 'Pause timer ended',
        });
        return {
          ...prod,
          pausedReason: undefined,
          pausedUntil: undefined,
          pausedByRushSuggestion: false,
        };
      }
      return prod;
    });

    let nextCompact = this.state.kdsCompactMode;
    if (
      rushState.level === 'RUSH' &&
      prevLevel !== 'RUSH' &&
      this.state.kdsManualCompactOverride === undefined
    ) {
      nextCompact = true;
    }

    this.state = {
      ...this.state,
      products: updatedProducts,
      lastRushLevel: rushState.level,
      kdsCompactMode: nextCompact,
    };

    for (const rp of resumedProducts) {
      this.addNotification({
        targetRole: 'ALL',
        title: `${rp.name} resumed`,
        body: `${rp.name} is available again (${rp.reason}).`,
        severity: 'ok',
        suggestedActionProductId: rp.id,
      });
      this.emitEvent({
        type: 'ProductResumed',
        summary: `${rp.name} automatically resumed (${rp.reason})`,
        surfaceOrigin: 'SYSTEM',
        crossSurfaceEffect: `${rp.name} re-enabled on Cashier POS and Customer QR menu`,
        productId: rp.id,
      });
    }

    if (rushState.level === 'RUSH' && prevLevel !== 'RUSH') {
      this.addNotification({
        targetRole: 'MANAGER',
        title: `Rush state triggered (${rushState.ruleFired})`,
        body: 'KDS switched to Compact mode. Review pause suggestions on KDS or Manager Overview.',
        severity: 'warn',
      });
      this.emitEvent({
        type: 'RushDetected',
        summary: `Rush detected: ${rushState.ruleFired}`,
        surfaceOrigin: 'SYSTEM',
        crossSurfaceEffect:
          'KDS switched to Compact mode · Wait estimate elevated · Manager notified',
      });
      const suggestions = selectPauseSuggestions(this.state);
      if (suggestions.length > 0) {
        const top = suggestions[0];
        this.emitEvent({
          type: 'PauseSuggested',
          summary: `Pause suggested: ${top.productName} (${top.impactStatement})`,
          surfaceOrigin: 'SYSTEM',
          crossSurfaceEffect:
            'KDS & Manager banner offers 15-min pause to reduce queue wait',
          productId: top.productId,
        });
      }
    } else if (rushState.level === 'NORMAL' && prevLevel !== 'NORMAL') {
      this.emitEvent({
        type: 'RushCleared',
        summary: `Queue calmed to Normal (${rushState.ruleFired})`,
        surfaceOrigin: 'SYSTEM',
        crossSurfaceEffect:
          'Rush multiplier cleared · Paused busy items automatically resumed',
      });
    }
  }

  public setPlaybackSpeed(speed: 1 | 5 | 20): CommandResult {
    this.state = {
      ...this.state,
      playbackSpeed: speed,
    };
    this.notify();
    return { ok: true };
  }

  public setSession(
    role: SessionRole,
    staffId?: StaffId,
    tableId?: TableId
  ): CommandResult {
    const defaultStaff = this.state.staff.find((s) => s.role === role);
    this.state = {
      ...this.state,
      session: {
        role,
        staffId: staffId || defaultStaff?.id,
        tableId,
      },
    };
    this.notify();
    return { ok: true };
  }

  public setActiveJourney(
    journeyId: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | null,
    stepIndex = 0
  ): CommandResult {
    this.state = {
      ...this.state,
      activeJourneyId: journeyId,
      activeJourneyStepIndex: stepIndex,
    };
    this.notify();
    return { ok: true };
  }

  // --- Order Lifecycle Commands ---

  public startOrder(meta?: {
    type?: OrderType;
    tableId?: TableId;
    customerName?: string;
    source?: 'POS' | 'QR' | 'TAKEAWAY';
  }): CommandResult<Order> {
    const existingActive = this.state.activePosOrderId
      ? this.state.orders.find((o) => o.id === this.state.activePosOrderId)
      : null;

    if (
      existingActive &&
      existingActive.status === 'OPEN' &&
      existingActive.lines.length === 0 &&
      (!meta || meta.source !== 'QR')
    ) {
      const updatedOrder: Order = {
        ...existingActive,
        type: meta?.type ?? existingActive.type,
        tableId: meta?.tableId ?? existingActive.tableId,
        customerName: meta?.customerName ?? existingActive.customerName,
      };
      this.state = {
        ...this.state,
        orders: this.state.orders.map((o) =>
          o.id === updatedOrder.id ? updatedOrder : o
        ),
      };
      this.notify();
      return { ok: true, data: updatedOrder };
    }

    const orderId = asId<OrderId>(`ord-${this.state.nextOrderNumber}`);
    const newOrder: Order = {
      id: orderId,
      orderNumber: this.state.nextOrderNumber,
      source: meta?.source || 'POS',
      type: meta?.type || 'TAKE_AWAY',
      tableId: meta?.tableId,
      customerName: meta?.customerName || '',
      status: 'OPEN',
      lines: [],
      notes: '',
      createdAt: this.state.now,
    };

    this.state = {
      ...this.state,
      orders: [newOrder, ...this.state.orders],
      activePosOrderId:
        newOrder.source === 'POS' ? newOrder.id : this.state.activePosOrderId,
      nextOrderNumber: this.state.nextOrderNumber + 1,
    };

    this.emitEvent({
      type: 'OrderStarted',
      summary: `Started Order #${newOrder.orderNumber}`,
      surfaceOrigin: newOrder.source === 'QR' ? 'CUSTOMER' : 'POS',
      crossSurfaceEffect: 'Draft initialized in shared store',
      orderId: newOrder.id,
    });

    this.notify();
    return { ok: true, data: newOrder };
  }

  public setActivePosOrder(orderId: OrderId | null): CommandResult {
    this.state = {
      ...this.state,
      activePosOrderId: orderId,
    };
    this.notify();
    return { ok: true };
  }

  public setOrderMeta(
    orderId: OrderId,
    meta: {
      type?: OrderType;
      tableId?: TableId | undefined;
      customerName?: string;
      notes?: string;
    }
  ): CommandResult<Order> {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    const nextType = meta.type ?? order.type;
    const nextTableId =
      nextType === 'TAKE_AWAY'
        ? undefined
        : 'tableId' in meta
        ? meta.tableId
        : order.tableId;

    const updated: Order = {
      ...order,
      type: nextType,
      tableId: nextTableId,
      customerName:
        meta.customerName !== undefined ? meta.customerName : order.customerName,
      notes: meta.notes !== undefined ? meta.notes : order.notes,
    };

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) => (o.id === orderId ? updated : o)),
    };
    this.notify();
    return { ok: true, data: updated };
  }

  private buildOrderLineFromInput(
    input: AddLineInput,
    existingLineId?: OrderLineId,
    status: OrderLine['status'] = 'DRAFT',
    isFollowUpAddition = false
  ): CommandResult<OrderLine> {
    const product = this.state.products.find((p) => p.id === input.productId);
    if (!product) {
      return { ok: false, error: 'Product not found.' };
    }

    const selectedOptions: SelectedOptionSnapshot[] = [];
    for (const optId of input.selectedOptionIds) {
      const opt = this.state.modifierOptions.find((o) => o.id === optId);
      if (opt) {
        selectedOptions.push({
          optionId: opt.id,
          groupCode: opt.groupCode,
          name: opt.name,
          priceDeltaCents: opt.priceDeltaCents,
          prepSecondsDelta: opt.prepSecondsDelta,
        });
      }
    }

    // Validate required modifier groups
    const links = this.state.productModifierLinks.filter(
      (l) => l.productId === product.id
    );
    for (const link of links) {
      const grp = this.state.modifierGroups.find((g) => g.id === link.groupId);
      if (!grp) continue;
      const isReq = link.requiredOverride ?? grp.required;
      if (isReq) {
        const chosenInGroup = selectedOptions.filter(
          (o) => o.groupCode === grp.code
        );
        if (chosenInGroup.length < Math.max(1, grp.minChoices)) {
          return {
            ok: false,
            error: `Please choose a ${grp.name.toLowerCase()} option for ${product.name}.`,
          };
        }
      }
    }

    // Check ingredient availability for this configuration
    const sizeOpt = selectedOptions.find((o) => o.groupCode === 'SIZE');
    const sizeName =
      sizeOpt?.name === 'Small' ||
      sizeOpt?.name === 'Medium' ||
      sizeOpt?.name === 'Large'
        ? sizeOpt.name
        : 'Medium';

    const avail = selectProductAvailability(
      this.state,
      product.id,
      sizeName,
      input.selectedOptionIds
    );

    if (avail.status === 'UNAVAILABLE' || avail.status === 'PAUSED') {
      return {
        ok: false,
        error: `${product.name} cannot be added: ${avail.reason || 'Unavailable'}.`,
      };
    }

    if (avail.servingsRemaining < input.qty) {
      return {
        ok: false,
        error: `Only ${avail.servingsRemaining} serving(s) of ${product.name} available (${avail.limitingIngredientName || 'stock'} low).`,
      };
    }

    const unitPriceCents = calculateUnitPriceCents(
      product.basePriceCents,
      selectedOptions
    );
    const prepDelta = selectedOptions.reduce(
      (s, o) => s + o.prepSecondsDelta,
      0
    );
    const prepSecondsPerUnit = Math.max(15, product.prepSeconds + prepDelta);

    const line: OrderLine = {
      id:
        existingLineId ||
        asId<OrderLineId>(`line-${this.state.now}-${this.eventCounter++}`),
      productId: product.id,
      snapshotName: product.name,
      artKey: product.artKey,
      station: product.station,
      qty: Math.max(1, input.qty),
      baseUnitPriceCents: product.basePriceCents,
      unitPriceCents,
      prepSecondsPerUnit,
      selectedOptions,
      note: (input.note || '').trim(),
      allergyFlag: input.allergyFlag || 'None',
      allergyOtherText: input.allergyOtherText?.trim(),
      status,
      isFollowUpAddition,
    };

    return { ok: true, data: line };
  }

  public addLine(
    orderId: OrderId | null,
    input: AddLineInput
  ): CommandResult<{ order: Order; line: OrderLine }> {
    let targetOrder: Order | undefined;
    if (orderId) {
      targetOrder = this.state.orders.find((o) => o.id === orderId);
    }
    if (!targetOrder) {
      const started = this.startOrder({ source: 'POS' });
      if (!started.ok || !started.data) {
        return { ok: false, error: started.error };
      }
      targetOrder = started.data;
    }

    // If adding to an already sent order, route through addItemsToSentOrder
    if (targetOrder.status !== 'OPEN') {
      const res = this.addItemsToSentOrder(targetOrder.id, [input]);
      if (!res.ok || !res.data) return { ok: false, error: res.error };
      return {
        ok: true,
        data: {
          order: res.data,
          line: res.data.lines[res.data.lines.length - 1],
        },
      };
    }

    const built = this.buildOrderLineFromInput(input);
    if (!built.ok || !built.data) {
      return { ok: false, error: built.error };
    }
    const candidateLine = built.data;

    // Check if an identical unsent line exists on the order to merge quantities
    const existingMergeIdx = targetOrder.lines.findIndex((l) =>
      canMergeOrderLines(l, candidateLine)
    );

    let nextLines: OrderLine[];
    let finalLine: OrderLine;

    if (existingMergeIdx >= 0) {
      const existing = targetOrder.lines[existingMergeIdx];
      // Verify combined quantity does not exceed remaining servings
      const sizeOpt = candidateLine.selectedOptions.find(
        (o) => o.groupCode === 'SIZE'
      );
      const sizeName =
        sizeOpt?.name === 'Small' ||
        sizeOpt?.name === 'Medium' ||
        sizeOpt?.name === 'Large'
          ? sizeOpt.name
          : 'Medium';
      const avail = selectProductAvailability(
        this.state,
        candidateLine.productId,
        sizeName,
        candidateLine.selectedOptions.map((o) => o.optionId)
      );
      if (existing.qty + candidateLine.qty > avail.servingsRemaining) {
        return {
          ok: false,
          error: `Cannot add ${candidateLine.qty} more: only ${avail.servingsRemaining} serving(s) left (${avail.limitingIngredientName || 'stock'}).`,
        };
      }

      finalLine = {
        ...existing,
        qty: existing.qty + candidateLine.qty,
      };
      nextLines = targetOrder.lines.map((l, idx) =>
        idx === existingMergeIdx ? finalLine : l
      );
    } else {
      finalLine = candidateLine;
      nextLines = [...targetOrder.lines, finalLine];
    }

    const updatedOrder: Order = {
      ...targetOrder,
      lines: nextLines,
    };

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) =>
        o.id === updatedOrder.id ? updatedOrder : o
      ),
    };

    const waitEst = selectLiveWaitEstimate(this.state);
    this.emitEvent({
      type: 'LineAdded',
      summary: `Added ${candidateLine.qty}x ${candidateLine.snapshotName} to Order #${updatedOrder.orderNumber}`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect: `Live wait estimate updated to ${waitEst.formattedRange} (${waitEst.reason})`,
      orderId: updatedOrder.id,
    });

    this.notify();
    return { ok: true, data: { order: updatedOrder, line: finalLine } };
  }

  public updateLine(
    orderId: OrderId,
    lineId: OrderLineId,
    updates: Partial<AddLineInput>,
    confirmStartedEdit = false
  ): CommandResult<Order> {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    const existingLine = order.lines.find((l) => l.id === lineId);
    if (!existingLine) return { ok: false, error: 'Order line not found.' };

    // Check if ticket preparation has already started on KDS
    const lineTicket = this.state.tickets.find(
      (t) => t.orderId === orderId && t.lineIds.includes(lineId)
    );
    if (
      lineTicket &&
      (lineTicket.status === 'IN_PROGRESS' || lineTicket.status === 'DONE') &&
      !confirmStartedEdit
    ) {
      return {
        ok: false,
        warningRequiresConfirm: true,
        error: `Preparation already started on ${lineTicket.station}. Confirm to flag ticket as Modified.`,
      };
    }

    const mergedInput: AddLineInput = {
      productId: updates.productId ?? existingLine.productId,
      qty: updates.qty ?? existingLine.qty,
      selectedOptionIds:
        updates.selectedOptionIds ??
        existingLine.selectedOptions.map((o) => o.optionId),
      note: updates.note !== undefined ? updates.note : existingLine.note,
      allergyFlag: updates.allergyFlag ?? existingLine.allergyFlag,
      allergyOtherText:
        updates.allergyOtherText !== undefined
          ? updates.allergyOtherText
          : existingLine.allergyOtherText,
    };

    const built = this.buildOrderLineFromInput(
      mergedInput,
      existingLine.id,
      existingLine.status,
      existingLine.isFollowUpAddition
    );
    if (!built.ok || !built.data) {
      return { ok: false, error: built.error };
    }

    const previousPattern = formatKdsLinePattern(existingLine);
    const updatedLine: OrderLine = {
      ...built.data,
      previousSummary:
        lineTicket && previousPattern !== formatKdsLinePattern(built.data)
          ? `${existingLine.qty}× ${previousPattern}`
          : existingLine.previousSummary,
      completedOnKds: existingLine.completedOnKds,
      remakeCount: existingLine.remakeCount,
      remakeReason: existingLine.remakeReason,
      addedByGuest: existingLine.addedByGuest,
    };

    const modSummary = `Updated ${updatedLine.qty}x ${updatedLine.snapshotName}${
      updatedLine.selectedOptions.length
        ? ' (' + updatedLine.selectedOptions.map((o) => o.name).join(', ') + ')'
        : ''
    }${updatedLine.note ? ' · ' + updatedLine.note : ''}`;

    let updatedTickets = this.state.tickets;
    let targetTicketId = lineTicket?.id;
    let createdRedoTicket = false;

    if (lineTicket) {
      if (lineTicket.status === 'DONE') {
        // Edge Case: Order modified after the ticket was already completed -> create a linked Redo ticket!
        const redoTicketId = asId<TicketId>(
          `tkt-${order.orderNumber}-${lineTicket.station.toLowerCase()}-redo-${this.eventCounter++}`
        );
        const redoTicket: Ticket = {
          id: redoTicketId,
          orderId: order.id,
          orderNumber: order.orderNumber,
          station: lineTicket.station,
          lineIds: [lineId],
          status: 'NEW',
          createdAt: this.state.now,
          modifiedFlag: true,
          modificationNote: `Redo after completion: ${modSummary}`,
          previousModificationSummary: `${existingLine.qty}× ${previousPattern}`,
          modifiedLineId: lineId,
          isRedoTicket: true,
          redoOfTicketId: lineTicket.id,
        };
        updatedTickets = [...this.state.tickets, redoTicket];
        targetTicketId = redoTicketId;
        createdRedoTicket = true;
      } else {
        // Modified while NEW or IN_PROGRESS -> stays in place, requires "Seen" tap
        updatedTickets = this.state.tickets.map((t) =>
          t.id === lineTicket.id
            ? {
                ...t,
                modifiedFlag: true,
                modificationSeenAt: undefined,
                modificationNote: modSummary,
                previousModificationSummary: `${existingLine.qty}× ${previousPattern}`,
                modifiedLineId: lineId,
              }
            : t
        );
      }
    }

    const orderTicketsAfter = updatedTickets.filter(
      (t) => t.orderId === order.id
    );
    const nextOrderStatus =
      createdRedoTicket && order.status === 'READY'
        ? deriveOrderStatusFromTickets({ status: 'PREPARING' }, orderTicketsAfter)
        : order.status;

    const modEntry = {
      id: `mod-${this.state.now}-${this.eventCounter++}`,
      timestamp: this.state.now,
      description: modSummary,
      previousValue: `${existingLine.qty}× ${previousPattern}`,
      newValue: `${updatedLine.qty}× ${formatKdsLinePattern(updatedLine)}`,
      ticketId: targetTicketId,
    };

    const updatedOrder: Order = {
      ...order,
      status: nextOrderStatus,
      lines: order.lines.map((l) => (l.id === lineId ? updatedLine : l)),
      modificationHistory: [...(order.modificationHistory || []), modEntry],
    };

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) =>
        o.id === orderId ? updatedOrder : o
      ),
      tickets: updatedTickets,
    };

    this.emitEvent({
      type: lineTicket ? 'TicketFlaggedModified' : 'LineEdited',
      summary: createdRedoTicket
        ? `Modified completed Order #${order.orderNumber} — created Redo ticket on ${lineTicket?.station}`
        : `Edited ${updatedLine.snapshotName} on Order #${order.orderNumber}`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect: createdRedoTicket
        ? `New Redo ticket linked to original on ${lineTicket?.station} KDS`
        : lineTicket
        ? `Ticket on ${lineTicket.station} KDS flagged Modified (awaiting Seen)`
        : 'Ticket totals & wait estimate recomputed',
      orderId: order.id,
      ticketId: targetTicketId,
    });

    this.notify();
    return { ok: true, data: updatedOrder };
  }

  public removeLine(
    orderId: OrderId,
    lineId: OrderLineId,
    reason?: string
  ): CommandResult<{ order: Order; removedLine: OrderLine; loggedWaste: boolean }> {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    const line = order.lines.find((l) => l.id === lineId);
    if (!line) return { ok: false, error: 'Line not found.' };

    // If order is still OPEN (unsent draft), remove cleanly
    if (order.status === 'OPEN' && line.status === 'DRAFT') {
      const updatedOrder: Order = {
        ...order,
        lines: order.lines.filter((l) => l.id !== lineId),
      };
      this.state = {
        ...this.state,
        orders: this.state.orders.map((o) =>
          o.id === orderId ? updatedOrder : o
        ),
      };
      this.emitEvent({
        type: 'LineRemoved',
        summary: `Removed ${line.snapshotName} from draft Order #${order.orderNumber}`,
        surfaceOrigin: 'POS',
        crossSurfaceEffect: 'Wait estimate and totals updated',
        orderId: order.id,
      });
      this.notify();
      return {
        ok: true,
        data: { order: updatedOrder, removedLine: line, loggedWaste: false },
      };
    }

    // Sent line requires a reason
    if (!reason || !reason.trim()) {
      return {
        ok: false,
        error: 'A reason is required to remove an item after it has been sent.',
      };
    }

    const lineTicket = this.state.tickets.find(
      (t) => t.orderId === orderId && t.lineIds.includes(lineId)
    );
    const preparationStarted =
      lineTicket &&
      (lineTicket.status === 'IN_PROGRESS' || lineTicket.status === 'DONE');

    const updatedLines = order.lines.map((l) =>
      l.id === lineId
        ? { ...l, status: 'REMOVED' as const, removedReason: reason.trim() }
        : l
    );

    const updatedOrder: Order = {
      ...order,
      lines: updatedLines,
    };

    const newMovements = [...this.state.stockMovements];
    const updatedIngredients = { ...this.state.ingredients };
    let loggedWaste = false;

    if (preparationStarted) {
      // Log a WASTE StockMovement marker (stock was already deducted on SALE; we record a WASTE audit movement of 0 net or convert SALE to WASTE so totals stay exact, or log a dedicated WASTE movement while returning the SALE movement so consistency holds!)
      // Wait: if we convert the existing SALE movements for this lineId to reason: 'WASTE' (or add a +qty ADJUSTMENT and -qty WASTE), then:
      // 1) A StockMovement with reason === 'WASTE' is explicitly logged
      // 2) The net sum of StockMovements for every ingredient still equals ingredient.onHand!
      const saleMovementsForLine = this.state.stockMovements.filter(
        (m) => m.orderId === orderId && m.lineId === lineId && m.reason === 'SALE'
      );
      for (const sm of saleMovementsForLine) {
        // Reclassify or balance: add +abs(delta) ADJUSTMENT and -abs(delta) WASTE so net change is 0 and WASTE is logged!
        const absQty = Math.abs(sm.delta);
        newMovements.push(
          {
            id: asId<StockMovementId>(`mov-reclass-${this.state.now}-${this.eventCounter++}`),
            ingredientId: sm.ingredientId,
            delta: absQty,
            reason: 'ADJUSTMENT',
            orderId: order.id,
            lineId: line.id,
            createdAt: this.state.now,
            note: `Reclassified from sale to waste (#${order.orderNumber})`,
          },
          {
            id: asId<StockMovementId>(`mov-waste-${this.state.now}-${this.eventCounter++}`),
            ingredientId: sm.ingredientId,
            delta: -absQty,
            reason: 'WASTE',
            orderId: order.id,
            lineId: line.id,
            createdAt: this.state.now,
            note: `Waste: removed started line ${line.qty}x ${line.snapshotName} (${reason.trim()})`,
          }
        );
      }
      loggedWaste = true;
    } else {
      // Preparation hadn't started yet: return the deducted ingredients to stock!
      const saleMovementsForLine = this.state.stockMovements.filter(
        (m) => m.orderId === orderId && m.lineId === lineId && m.reason === 'SALE'
      );
      for (const sm of saleMovementsForLine) {
        const restoreDelta = Math.abs(sm.delta);
        const ing = updatedIngredients[sm.ingredientId];
        if (ing) {
          updatedIngredients[sm.ingredientId] = {
            ...ing,
            onHand: ing.onHand + restoreDelta,
          };
          newMovements.push({
            id: asId<StockMovementId>(`mov-restore-${this.state.now}-${this.eventCounter++}`),
            ingredientId: sm.ingredientId,
            delta: restoreDelta,
            reason: 'ADJUSTMENT',
            orderId: order.id,
            lineId: line.id,
            createdAt: this.state.now,
            note: `Restored unstarted removed line (${reason.trim()})`,
          });
        }
      }
    }

    const updatedTickets = this.state.tickets.map((t) => {
      if (t.orderId !== orderId || !t.lineIds.includes(lineId)) return t;
      const remainingLineIds = t.lineIds.filter((id) => {
        const l = updatedLines.find((ul) => ul.id === id);
        return l && l.status !== 'REMOVED';
      });
      return {
        ...t,
        modifiedFlag: true,
        modificationNote: `Removed ${line.qty}x ${line.snapshotName} (${reason.trim()})`,
        status: remainingLineIds.length === 0 ? ('DONE' as const) : t.status,
        doneAt:
          remainingLineIds.length === 0 ? this.state.now : t.doneAt,
      };
    });

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) =>
        o.id === orderId ? updatedOrder : o
      ),
      tickets: updatedTickets,
      ingredients: updatedIngredients,
      stockMovements: newMovements,
    };

    this.emitEvent({
      type: 'LineRemoved',
      summary: `Removed sent item ${line.snapshotName} from Order #${order.orderNumber} (${reason.trim()})`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect: loggedWaste
        ? 'Logged as Waste in StockMovement · KDS ticket flagged Modified'
        : 'Ingredients returned to stock · KDS ticket updated',
      orderId: order.id,
    });

    this.notify();
    return {
      ok: true,
      data: { order: updatedOrder, removedLine: line, loggedWaste },
    };
  }

  public saveDraft(orderId: OrderId, label?: string): CommandResult<DraftId> {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    const activeLines = order.lines.filter((l) => l.status !== 'REMOVED');
    if (activeLines.length === 0) {
      return { ok: false, error: 'Cannot park an empty order.' };
    }

    const draftId = asId<DraftId>(`draft-${this.state.now}-${this.eventCounter++}`);
    const draftLabel =
      label?.trim() ||
      order.customerName?.trim() ||
      (order.tableId
        ? this.state.tables.find((t) => t.id === order.tableId)?.label
        : undefined) ||
      `Draft #${order.orderNumber}`;

    const newDraft = {
      id: draftId,
      label: draftLabel,
      savedAt: this.state.now,
      type: order.type,
      tableId: order.tableId,
      customerName: order.customerName,
      notes: order.notes,
      lines: activeLines,
    };

    this.state = {
      ...this.state,
      drafts: [newDraft, ...this.state.drafts],
      orders: this.state.orders.filter((o) => o.id !== orderId),
      activePosOrderId: null,
    };

    this.emitEvent({
      type: 'DraftSaved',
      summary: `Parked order "${draftLabel}" (${activeLines.length} line(s))`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect: 'Saved to POS drafts tray for instant recall',
    });

    this.notify();
    return { ok: true, data: draftId };
  }

  public recallDraft(draftId: DraftId): CommandResult<Order> {
    const draft = this.state.drafts.find((d) => d.id === draftId);
    if (!draft) return { ok: false, error: 'Draft not found.' };

    const recalledOrder: Order = {
      id: asId<OrderId>(`ord-${this.state.nextOrderNumber}`),
      orderNumber: this.state.nextOrderNumber,
      source: 'POS',
      type: draft.type,
      tableId: draft.tableId,
      customerName: draft.customerName,
      status: 'OPEN',
      lines: draft.lines,
      notes: draft.notes,
      createdAt: this.state.now,
    };

    this.state = {
      ...this.state,
      drafts: this.state.drafts.filter((d) => d.id !== draftId),
      orders: [recalledOrder, ...this.state.orders],
      activePosOrderId: recalledOrder.id,
      nextOrderNumber: this.state.nextOrderNumber + 1,
    };

    this.notify();
    return { ok: true, data: recalledOrder };
  }

  public sendToStations(orderId: OrderId): CommandResult<Order> {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    // Idempotent: if already SENT, PREPARING, or READY with no unsent DRAFT lines, return success immediately
    const draftLines = order.lines.filter((l) => l.status === 'DRAFT');
    if (order.status !== 'OPEN' && draftLines.length === 0) {
      return { ok: true, data: order };
    }

    const activeLines = order.lines.filter((l) => l.status !== 'REMOVED');
    if (activeLines.length === 0) {
      return {
        ok: false,
        error: 'Add at least one item before sending to stations.',
      };
    }

    if (order.type === 'DINE_IN' && !order.tableId) {
      return {
        ok: false,
        error: 'Select a table for Dine In orders before sending.',
      };
    }

    if (
      order.type === 'TAKE_AWAY' &&
      (!order.customerName || !order.customerName.trim())
    ) {
      return {
        ok: false,
        error: 'Enter a customer name or pickup identifier for Take Away orders.',
      };
    }

    // Verify every draft line is still available in stock right now
    for (const line of draftLines) {
      const sizeOpt = line.selectedOptions.find((o) => o.groupCode === 'SIZE');
      const sizeName =
        sizeOpt?.name === 'Small' ||
        sizeOpt?.name === 'Medium' ||
        sizeOpt?.name === 'Large'
          ? sizeOpt.name
          : 'Medium';
      const avail = selectProductAvailability(
        this.state,
        line.productId,
        sizeName,
        line.selectedOptions.map((o) => o.optionId)
      );
      if (
        avail.status === 'UNAVAILABLE' ||
        avail.status === 'PAUSED' ||
        avail.servingsRemaining < line.qty
      ) {
        return {
          ok: false,
          error: `${line.snapshotName} is unavailable (${
            avail.reason || 'Insufficient stock'
          }). Remove or swap the item to continue.`,
        };
      }
    }

    const transition = canTransitionOrderStatus(order.status, 'SENT', {
      hasActiveLines: true,
    });
    if (order.status === 'OPEN' && !transition.allowed) {
      return { ok: false, error: transition.reason };
    }

    // Calculate wait estimate before creating tickets
    const est = selectLiveWaitEstimate(this.state, true);
    const estimatedReadyAt =
      this.state.now + Math.round(((est.minMinutes + est.maxMinutes) / 2) * 60000);

    const updatedLines: OrderLine[] = order.lines.map((l) =>
      l.status === 'DRAFT' ? { ...l, status: 'SENT' } : l
    );

    // Create station tickets for newly sent lines
    const barLineIds = draftLines
      .filter((l) => l.station === 'BAR')
      .map((l) => l.id);
    const kitchenLineIds = draftLines
      .filter((l) => l.station === 'KITCHEN')
      .map((l) => l.id);

    const isFollowUp = order.status !== 'OPEN';
    const newTickets: Ticket[] = [];

    if (barLineIds.length > 0) {
      newTickets.push({
        id: asId<TicketId>(`tkt-${order.orderNumber}-bar-${this.eventCounter++}`),
        orderId: order.id,
        orderNumber: order.orderNumber,
        station: 'BAR',
        lineIds: barLineIds,
        status: 'NEW',
        createdAt: this.state.now,
        modifiedFlag: isFollowUp,
        modificationNote: isFollowUp ? 'Added items to sent order' : undefined,
        isAddedTicket: isFollowUp,
      });
    }

    if (kitchenLineIds.length > 0) {
      newTickets.push({
        id: asId<TicketId>(`tkt-${order.orderNumber}-kitchen-${this.eventCounter++}`),
        orderId: order.id,
        orderNumber: order.orderNumber,
        station: 'KITCHEN',
        lineIds: kitchenLineIds,
        status: 'NEW',
        createdAt: this.state.now,
        modifiedFlag: isFollowUp,
        modificationNote: isFollowUp ? 'Added items to sent order' : undefined,
        isAddedTicket: isFollowUp,
      });
    }

    const allOrderTickets = [
      ...this.state.tickets.filter((t) => t.orderId === order.id),
      ...newTickets,
    ];

    const nextStatus =
      allOrderTickets.length === 0
        ? 'READY'
        : deriveOrderStatusFromTickets({ status: 'SENT' }, allOrderTickets);

    const updatedOrder: Order = {
      ...order,
      status: nextStatus,
      lines: updatedLines,
      sentAt: order.sentAt || this.state.now,
      readyAt: nextStatus === 'READY' ? this.state.now : order.readyAt,
      estimatedReadyAt,
      estimatedMinMinutes: est.minMinutes,
      estimatedMaxMinutes: est.maxMinutes,
      waitReasonSnapshot: est.reason,
    };

    // Deplete inventory idempotently
    const productsById: Record<string, (typeof this.state.products)[number]> = {};
    for (const p of this.state.products) productsById[p.id] = p;
    const optionsById: Record<ModifierOptionId, (typeof this.state.modifierOptions)[number]> = {};
    for (const o of this.state.modifierOptions) optionsById[o.id] = o;

    const depletion = deplete(
      updatedOrder,
      productsById,
      optionsById,
      this.state.recipes,
      this.state.ingredients,
      this.state.stockMovements,
      this.state.now
    );

    // Update historical product counts for Most Ordered
    const updatedProductCounts = { ...this.state.historicalProductCounts };
    for (const dl of draftLines) {
      updatedProductCounts[dl.productId] =
        (updatedProductCounts[dl.productId] || 0) + dl.qty;
    }

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) =>
        o.id === order.id ? updatedOrder : o
      ),
      tickets: [...this.state.tickets, ...newTickets],
      ingredients: depletion.updatedIngredients,
      stockMovements: [...this.state.stockMovements, ...depletion.newMovements],
      historicalProductCounts: updatedProductCounts,
    };

    this.emitEvent({
      type: 'OrderSent',
      summary: `Order #${updatedOrder.orderNumber} sent to ${
        newTickets.map((t) => t.station).join(' & ') || 'counter'
      }`,
      surfaceOrigin: updatedOrder.source === 'QR' ? 'CUSTOMER' : 'POS',
      crossSurfaceEffect: `Tickets live on KDS · Stock deducted · Wait estimate ${est.formattedRange}`,
      orderId: updatedOrder.id,
    });

    if (depletion.newMovements.length > 0) {
      this.emitEvent({
        type: 'StockDepleted',
        summary: `Deducted ${depletion.newMovements.length} ingredient line(s) for Order #${updatedOrder.orderNumber}`,
        surfaceOrigin: 'SYSTEM',
        crossSurfaceEffect: 'Inventory levels and product availability updated',
        orderId: updatedOrder.id,
      });
    }

    // Check for newly out or low ingredients to raise alerts
    for (const outIng of depletion.newlyOutIngredients) {
      this.addNotification({
        targetRole: 'ALL',
        title: `${outIng.name} is out`,
        body: `${outIng.name} options and dependent drinks are automatically paused.`,
        severity: 'danger',
        ingredientId: outIng.id,
      });
      this.emitEvent({
        type: 'StockAlertRaised',
        summary: `${outIng.name} reached 0 ${outIng.unit} — dependent items & options auto-paused`,
        surfaceOrigin: 'SYSTEM',
        crossSurfaceEffect: `POS and Customer menu tiles/options using ${outIng.name} switched to Unavailable`,
        ingredientId: outIng.id,
      });
    }

    for (const lowIng of depletion.newlyLowIngredients) {
      this.addNotification({
        targetRole: 'MANAGER',
        title: `${lowIng.name} is low (${lowIng.onHand} ${lowIng.unit} left)`,
        body: `Below reorder threshold (${lowIng.reorderLevel} ${lowIng.unit}).`,
        severity: 'warn',
        ingredientId: lowIng.id,
      });
    }

    // Check if rush threshold was crossed
    const postSendWait = selectLiveWaitEstimate(this.state, false);
    if (postSendWait.isRushActive) {
      this.emitEvent({
        type: 'RushDetected',
        summary: `Queue rush detected (${postSendWait.reason})`,
        surfaceOrigin: 'SYSTEM',
        crossSurfaceEffect: `Wait estimate rose to ${postSendWait.formattedRange} · Manager suggested to pause high-prep items`,
      });
    }

    this.notify();
    return { ok: true, data: updatedOrder };
  }

  public addItemsToSentOrder(
    orderId: OrderId,
    newInputs: AddLineInput[]
  ): CommandResult<Order> {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    const newLines: OrderLine[] = [];
    for (const inp of newInputs) {
      const built = this.buildOrderLineFromInput(inp, undefined, 'DRAFT', true);
      if (!built.ok || !built.data) return { ok: false, error: built.error };
      newLines.push(built.data);
    }

    const withDrafts: Order = {
      ...order,
      lines: [...order.lines, ...newLines],
    };

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) => (o.id === orderId ? withDrafts : o)),
    };

    const sentRes = this.sendToStations(orderId);
    if (!sentRes.ok || !sentRes.data) return sentRes;

    this.emitEvent({
      type: 'TicketFlaggedModified',
      summary: `Added ${newLines.length} follow-up item(s) to Order #${order.orderNumber}`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect: 'Follow-up ticket marked Added & Modified on Barista KDS',
      orderId: order.id,
    });

    this.notify();
    return { ok: true, data: sentRes.data };
  }

  public flagTicketModified(ticketId: TicketId, note: string): CommandResult {
    const ticket = this.state.tickets.find((t) => t.id === ticketId);
    if (!ticket) return { ok: false, error: 'Ticket not found.' };

    this.state = {
      ...this.state,
      tickets: this.state.tickets.map((t) =>
        t.id === ticketId
          ? { ...t, modifiedFlag: true, modificationNote: note.trim() }
          : t
      ),
    };

    this.emitEvent({
      type: 'TicketFlaggedModified',
      summary: `Flagged Ticket #${ticket.orderNumber} (${ticket.station}) as Modified`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect: `Barista KDS shows high-contrast Modified note: "${note.trim()}"`,
      orderId: ticket.orderId,
      ticketId: ticket.id,
    });

    this.notify();
    return { ok: true };
  }

  // --- KDS Ticket Progression Commands (Phase 3) ---

  public startTicket(ticketId: TicketId): CommandResult<Ticket> {
    const ticket = this.state.tickets.find((t) => t.id === ticketId);
    if (!ticket) return { ok: false, error: 'Ticket not found.' };
    if (ticket.status !== 'NEW') return { ok: true, data: ticket }; // Idempotent on double tap

    const order = this.state.orders.find((o) => o.id === ticket.orderId);

    const updatedTicket: Ticket = {
      ...ticket,
      status: 'IN_PROGRESS',
      startedAt: this.state.now,
      lastActionUndoSnapshot: {
        previousStatus: ticket.status,
        previousStartedAt: ticket.startedAt,
        previousDoneAt: ticket.doneAt,
        previousCompletedLineIds: [...(ticket.completedLineIds || [])],
        previousOrderStatus: order ? order.status : 'SENT',
        actionLabel: `Started #${ticket.orderNumber} (${ticket.station})`,
        timestamp: this.state.now,
      },
    };

    const updatedTickets = this.state.tickets.map((t) =>
      t.id === ticketId ? updatedTicket : t
    );

    let updatedOrders = this.state.orders;

    if (order) {
      const orderTickets = updatedTickets.filter((t) => t.orderId === order.id);
      const nextStatus = deriveOrderStatusFromTickets(order, orderTickets);
      const updatedOrder: Order = {
        ...order,
        status: nextStatus,
        preparingAt: order.preparingAt || this.state.now,
        lines: order.lines.map((l) =>
          ticket.lineIds.includes(l.id) && l.status === 'SENT'
            ? { ...l, status: 'PREPARING' }
            : l
        ),
      };
      updatedOrders = this.state.orders.map((o) =>
        o.id === order.id ? updatedOrder : o
      );
    }

    this.state = {
      ...this.state,
      tickets: updatedTickets,
      orders: updatedOrders,
    };

    this.emitEvent({
      type: 'TicketStarted',
      summary: `Started ${ticket.station} ticket for Order #${ticket.orderNumber}`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect: `Order #${ticket.orderNumber} moved to PREPARING on POS & Customer screen`,
      orderId: ticket.orderId,
      ticketId: ticket.id,
    });

    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true, data: updatedTicket };
  }

  public completeTicket(ticketId: TicketId): CommandResult<Ticket> {
    const ticket = this.state.tickets.find((t) => t.id === ticketId);
    if (!ticket) return { ok: false, error: 'Ticket not found.' };
    if (ticket.status === 'DONE') return { ok: true, data: ticket }; // Idempotent on double tap

    const order = this.state.orders.find((o) => o.id === ticket.orderId);
    const activeTicketLineIds = order
      ? order.lines
          .filter(
            (l) => ticket.lineIds.includes(l.id) && l.status !== 'REMOVED'
          )
          .map((l) => l.id)
      : ticket.lineIds;

    const updatedTicket: Ticket = {
      ...ticket,
      status: 'DONE',
      startedAt: ticket.startedAt || this.state.now - 45000,
      doneAt: this.state.now,
      completedLineIds: activeTicketLineIds,
      lastActionUndoSnapshot: {
        previousStatus: ticket.status,
        previousStartedAt: ticket.startedAt,
        previousDoneAt: ticket.doneAt,
        previousCompletedLineIds: [...(ticket.completedLineIds || [])],
        previousOrderStatus: order ? order.status : 'PREPARING',
        actionLabel: `Completed #${ticket.orderNumber} (${ticket.station})`,
        timestamp: this.state.now,
      },
    };

    const updatedTickets = this.state.tickets.map((t) =>
      t.id === ticketId ? updatedTicket : t
    );

    let updatedOrders = this.state.orders;
    let orderBecameReady = false;

    if (order) {
      const orderTickets = updatedTickets.filter((t) => t.orderId === order.id);
      const nextStatus = deriveOrderStatusFromTickets(order, orderTickets);
      orderBecameReady = order.status !== 'READY' && nextStatus === 'READY';

      const updatedOrder: Order = {
        ...order,
        status: nextStatus,
        readyAt: orderBecameReady ? this.state.now : order.readyAt,
        lines: order.lines.map((l) =>
          ticket.lineIds.includes(l.id) && l.status !== 'REMOVED'
            ? {
                ...l,
                status: 'READY',
                completedOnKds: true,
                completedAt: this.state.now,
              }
            : l
        ),
      };
      updatedOrders = this.state.orders.map((o) =>
        o.id === order.id ? updatedOrder : o
      );
    }

    this.state = {
      ...this.state,
      tickets: updatedTickets,
      orders: updatedOrders,
    };

    this.emitEvent({
      type: 'TicketCompleted',
      summary: `Completed ${ticket.station} ticket for Order #${ticket.orderNumber}`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect: orderBecameReady
        ? `Order #${ticket.orderNumber} is READY · Highlighted on POS Ready tab & Customer tracker`
        : `${ticket.station} items done · Waiting on remaining station`,
      orderId: ticket.orderId,
      ticketId: ticket.id,
    });

    if (orderBecameReady && order) {
      this.emitEvent({
        type: 'OrderReady',
        summary: `Order #${order.orderNumber} (${
          order.customerName || 'Guest'
        }) is READY for pickup/service`,
        surfaceOrigin: 'KDS',
        crossSurfaceEffect:
          'Added to Ready screen, Call Board, POS Ready tab, and Customer tracker',
        orderId: order.id,
        ticketId: ticket.id,
      });

      this.addNotification({
        targetRole: 'CASHIER',
        title: `Order #${order.orderNumber} is Ready`,
        body: `${order.customerName || 'Guest'} · Ready for handoff.`,
        severity: 'ok',
        orderId: order.id,
      });
    }

    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true, data: updatedTicket };
  }

  public completeLine(
    ticketId: TicketId,
    lineId: OrderLineId
  ): CommandResult<Ticket> {
    const ticket = this.state.tickets.find((t) => t.id === ticketId);
    if (!ticket) return { ok: false, error: 'Ticket not found.' };
    if (!ticket.lineIds.includes(lineId)) {
      return { ok: false, error: 'Line does not belong to this ticket.' };
    }

    const order = this.state.orders.find((o) => o.id === ticket.orderId);
    const activeTicketLines = order
      ? order.lines.filter(
          (l) => ticket.lineIds.includes(l.id) && l.status !== 'REMOVED'
        )
      : [];

    const existingCompleted = new Set(ticket.completedLineIds || []);
    const isTogglingOff = existingCompleted.has(lineId);
    if (isTogglingOff) {
      existingCompleted.delete(lineId);
    } else {
      existingCompleted.add(lineId);
    }

    const nextCompletedLineIds = Array.from(existingCompleted);

    // If all active lines on this ticket are now completed, auto-complete the whole ticket!
    if (
      !isTogglingOff &&
      activeTicketLines.length > 0 &&
      activeTicketLines.every((l) => existingCompleted.has(l.id))
    ) {
      const targetLine = order?.lines.find((l) => l.id === lineId);
      this.emitEvent({
        type: 'LineCompleted',
        summary: `Completed final line ${
          targetLine?.snapshotName || lineId
        } (${activeTicketLines.length}/${activeTicketLines.length}) on Ticket #${
          ticket.orderNumber
        }`,
        surfaceOrigin: 'KDS',
        crossSurfaceEffect:
          'All lines done — ticket completing automatically',
        orderId: ticket.orderId,
        ticketId: ticket.id,
      });
      return this.completeTicket(ticketId);
    }

    const nextStatus =
      ticket.status === 'NEW' && nextCompletedLineIds.length > 0
        ? 'IN_PROGRESS'
        : ticket.status;

    const updatedTicket: Ticket = {
      ...ticket,
      status: nextStatus,
      startedAt:
        nextStatus === 'IN_PROGRESS'
          ? ticket.startedAt || this.state.now
          : ticket.startedAt,
      completedLineIds: nextCompletedLineIds,
      lastActionUndoSnapshot: {
        previousStatus: ticket.status,
        previousStartedAt: ticket.startedAt,
        previousDoneAt: ticket.doneAt,
        previousCompletedLineIds: [...(ticket.completedLineIds || [])],
        previousOrderStatus: order ? order.status : 'PREPARING',
        actionLabel: `Line progress (${nextCompletedLineIds.length}/${activeTicketLines.length}) on #${ticket.orderNumber}`,
        timestamp: this.state.now,
      },
    };

    const updatedTickets = this.state.tickets.map((t) =>
      t.id === ticketId ? updatedTicket : t
    );

    const updatedOrders = this.state.orders.map((o) => {
      if (o.id !== ticket.orderId) return o;
      const orderTickets = updatedTickets.filter((t) => t.orderId === o.id);
      const derivedOrderStatus = deriveOrderStatusFromTickets(o, orderTickets);
      return {
        ...o,
        status: derivedOrderStatus,
        preparingAt: o.preparingAt || this.state.now,
        lines: o.lines.map((l) =>
          l.id === lineId
            ? {
                ...l,
                completedOnKds: !isTogglingOff,
                completedAt: !isTogglingOff ? this.state.now : undefined,
                status: !isTogglingOff ? ('READY' as const) : ('PREPARING' as const),
              }
            : l
        ),
      };
    });

    this.state = {
      ...this.state,
      tickets: updatedTickets,
      orders: updatedOrders,
    };

    const targetLine = order?.lines.find((l) => l.id === lineId);
    this.emitEvent({
      type: 'LineCompleted',
      summary: `${isTogglingOff ? 'Reopened' : 'Completed'} ${
        targetLine?.snapshotName || 'line'
      } (${nextCompletedLineIds.length}/${activeTicketLines.length}) on Order #${
        ticket.orderNumber
      }`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect: `Ticket section progress ${nextCompletedLineIds.length}/${activeTicketLines.length}`,
      orderId: ticket.orderId,
      ticketId: ticket.id,
    });

    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true, data: updatedTicket };
  }

  public undoTicketAction(ticketId: TicketId): CommandResult<Ticket> {
    const ticket = this.state.tickets.find((t) => t.id === ticketId);
    if (!ticket) return { ok: false, error: 'Ticket not found.' };
    const snap = ticket.lastActionUndoSnapshot;
    if (!snap) {
      return { ok: false, error: 'No recent action to undo for this ticket.' };
    }

    const restoredTicket: Ticket = {
      ...ticket,
      status: snap.previousStatus,
      startedAt: snap.previousStartedAt,
      doneAt: snap.previousDoneAt,
      completedLineIds: snap.previousCompletedLineIds,
      lastActionUndoSnapshot: undefined,
    };

    const updatedTickets = this.state.tickets.map((t) =>
      t.id === ticketId ? restoredTicket : t
    );

    const updatedOrders = this.state.orders.map((o) => {
      if (o.id !== ticket.orderId) return o;
      const orderTickets = updatedTickets.filter((t) => t.orderId === o.id);
      const nextStatus = deriveOrderStatusFromTickets(
        { status: snap.previousOrderStatus },
        orderTickets
      );
      return {
        ...o,
        status: nextStatus,
        lines: o.lines.map((l) => {
          if (!ticket.lineIds.includes(l.id) || l.status === 'REMOVED') return l;
          const isStillDone = snap.previousCompletedLineIds.includes(l.id);
          return {
            ...l,
            completedOnKds: isStillDone,
            status:
              restoredTicket.status === 'NEW'
                ? ('SENT' as const)
                : isStillDone
                ? ('READY' as const)
                : ('PREPARING' as const),
          };
        }),
      };
    });

    this.state = {
      ...this.state,
      tickets: updatedTickets,
      orders: updatedOrders,
    };

    this.emitEvent({
      type: 'TicketUndone',
      summary: `Undid "${snap.actionLabel}" on Ticket #${ticket.orderNumber}`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect: `Ticket returned to ${restoredTicket.status} · Wait estimate & POS status synced`,
      orderId: ticket.orderId,
      ticketId: ticket.id,
    });

    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true, data: restoredTicket };
  }

  public acknowledgeModification(ticketId: TicketId): CommandResult<Ticket> {
    const ticket = this.state.tickets.find((t) => t.id === ticketId);
    if (!ticket) return { ok: false, error: 'Ticket not found.' };

    const updatedTicket: Ticket = {
      ...ticket,
      modificationSeenAt: this.state.now,
    };

    const updatedOrders = this.state.orders.map((o) => {
      if (o.id !== ticket.orderId) return o;
      const modHist = (o.modificationHistory || []).map((entry) =>
        !entry.seenAt ? { ...entry, seenAt: this.state.now } : entry
      );
      return {
        ...o,
        modificationHistory: modHist,
      };
    });

    this.state = {
      ...this.state,
      tickets: this.state.tickets.map((t) =>
        t.id === ticketId ? updatedTicket : t
      ),
      orders: updatedOrders,
    };

    this.emitEvent({
      type: 'ModificationAcknowledged',
      summary: `Barista acknowledged modification on Order #${ticket.orderNumber} (${ticket.station})`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect:
        'Pulse cleared on KDS · "Seen by barista" logged on POS order timeline',
      orderId: ticket.orderId,
      ticketId: ticket.id,
    });

    this.notify();
    return { ok: true, data: updatedTicket };
  }

  public remakeLine(input: {
    ticketId: TicketId;
    lineId: OrderLineId;
    reason: string;
    substituteOptionId?: ModifierOptionId;
  }): CommandResult<Order> {
    const ticket = this.state.tickets.find((t) => t.id === input.ticketId);
    if (!ticket) return { ok: false, error: 'Ticket not found.' };
    const order = this.state.orders.find((o) => o.id === ticket.orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    const line = order.lines.find((l) => l.id === input.lineId);
    if (!line) return { ok: false, error: 'Line not found.' };
    if (!input.reason || !input.reason.trim()) {
      return { ok: false, error: 'A remake reason is required.' };
    }

    const product = this.state.products.find((p) => p.id === line.productId);
    const updatedIngredients = { ...this.state.ingredients };
    const newMovements: StockMovement[] = [...this.state.stockMovements];

    // Log Waste movement for the discarded drink's recipe ingredients
    if (product) {
      const sizeOpt = line.selectedOptions.find((o) => o.groupCode === 'SIZE');
      const sizeName: DrinkSizeName =
        sizeOpt?.name === 'Small' ||
        sizeOpt?.name === 'Medium' ||
        sizeOpt?.name === 'Large'
          ? sizeOpt.name
          : 'Medium';
      const resolvedOptions = line.selectedOptions
        .map((so) => this.state.modifierOptions.find((mo) => mo.id === so.optionId))
        .filter((mo): mo is ModifierOption => Boolean(mo));

      const unitReqs = resolveUnitRecipeRequirements(
        product,
        sizeName,
        resolvedOptions,
        this.state.recipes,
        updatedIngredients
      );

      for (const req of unitReqs) {
        const ing = updatedIngredients[req.ingredientId];
        if (!ing) continue;
        const wasteQty = Math.min(ing.onHand, req.quantity * line.qty);
        if (wasteQty > 0) {
          updatedIngredients[req.ingredientId] = {
            ...ing,
            onHand: ing.onHand - wasteQty,
          };
          newMovements.push({
            id: asId<StockMovementId>(
              `mov-remake-waste-${this.state.now}-${this.eventCounter++}`
            ),
            ingredientId: req.ingredientId,
            delta: -wasteQty,
            reason: 'WASTE',
            orderId: order.id,
            lineId: line.id,
            createdAt: this.state.now,
            note: `Remake waste (#${order.orderNumber} ${line.snapshotName}: ${input.reason.trim()})`,
          });
        }
      }
    }

    // Apply optional option substitution (e.g. swapping out-of-stock Oat milk for Whole milk)
    let nextSelectedOptions = line.selectedOptions;
    let previousSummary = line.previousSummary;
    if (input.substituteOptionId) {
      const subOpt = this.state.modifierOptions.find(
        (o) => o.id === input.substituteOptionId
      );
      if (subOpt) {
        previousSummary = `${line.qty}× ${formatKdsLinePattern(line)}`;
        nextSelectedOptions = [
          ...line.selectedOptions.filter(
            (o) => o.groupCode !== subOpt.groupCode
          ),
          {
            optionId: subOpt.id,
            groupCode: subOpt.groupCode,
            name: subOpt.name,
            priceDeltaCents: subOpt.priceDeltaCents,
            prepSecondsDelta: subOpt.prepSecondsDelta,
          },
        ];
      }
    }

    const updatedLine: OrderLine = {
      ...line,
      selectedOptions: nextSelectedOptions,
      previousSummary,
      remakeCount: (line.remakeCount || 0) + 1,
      remakeReason: input.reason.trim(),
      remadeAt: this.state.now,
      completedOnKds: false,
      status: 'PREPARING',
    };

    const updatedTicket: Ticket = {
      ...ticket,
      status: 'IN_PROGRESS',
      startedAt: ticket.startedAt || this.state.now,
      doneAt: undefined,
      completedLineIds: (ticket.completedLineIds || []).filter(
        (id) => id !== line.id
      ),
    };

    const updatedOrder: Order = {
      ...order,
      status: 'PREPARING',
      lines: order.lines.map((l) => (l.id === line.id ? updatedLine : l)),
      modificationHistory: [
        ...(order.modificationHistory || []),
        {
          id: `remake-${this.state.now}-${this.eventCounter++}`,
          timestamp: this.state.now,
          description: `Barista remaking ${line.snapshotName}: ${input.reason.trim()}`,
          ticketId: ticket.id,
        },
      ],
    };

    this.state = {
      ...this.state,
      ingredients: updatedIngredients,
      stockMovements: newMovements,
      tickets: this.state.tickets.map((t) =>
        t.id === ticket.id ? updatedTicket : t
      ),
      orders: this.state.orders.map((o) =>
        o.id === order.id ? updatedOrder : o
      ),
    };

    this.addNotification({
      targetRole: 'CASHIER',
      title: `Remaking ${line.snapshotName} on Order #${order.orderNumber}`,
      body: input.reason.trim(),
      severity: 'warn',
      orderId: order.id,
    });

    this.emitEvent({
      type: 'LineRemade',
      summary: `Remaking ${line.qty}x ${line.snapshotName} on Order #${order.orderNumber} (${input.reason.trim()})`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect:
        'Waste movement logged · Cashier notified · Customer status shows plain remake note',
      orderId: order.id,
      ticketId: ticket.id,
    });

    this.emitEvent({
      type: 'WasteReported',
      summary: `Waste logged for remade ${line.snapshotName} on Order #${order.orderNumber}`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect: 'StockMovement(WASTE) recorded in inventory ledger',
      orderId: order.id,
      ticketId: ticket.id,
    });

    this.notify();
    return { ok: true, data: updatedOrder };
  }

  public flagTicketProblem(
    ticketId: TicketId,
    note: string
  ): CommandResult<Ticket> {
    const ticket = this.state.tickets.find((t) => t.id === ticketId);
    if (!ticket) return { ok: false, error: 'Ticket not found.' };
    if (!note || !note.trim()) {
      return { ok: false, error: 'Enter a problem description.' };
    }

    const updatedTicket: Ticket = {
      ...ticket,
      problemFlaggedNote: note.trim(),
    };

    this.state = {
      ...this.state,
      tickets: this.state.tickets.map((t) =>
        t.id === ticketId ? updatedTicket : t
      ),
    };

    this.addNotification({
      targetRole: 'CASHIER',
      title: `Barista flagged Order #${ticket.orderNumber} (${ticket.station})`,
      body: note.trim(),
      severity: 'warn',
      orderId: ticket.orderId,
    });

    this.emitEvent({
      type: 'TicketFlaggedModified',
      summary: `Barista flagged problem on Order #${ticket.orderNumber}: "${note.trim()}"`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect: 'Cashier POS and Manager alerted',
      orderId: ticket.orderId,
      ticketId: ticket.id,
    });

    this.notify();
    return { ok: true, data: updatedTicket };
  }

  public reportWaste(input: {
    ingredientId: IngredientId;
    quantity: number;
    note: string;
    ticketId?: TicketId;
    orderId?: OrderId;
    lineId?: OrderLineId;
  }): CommandResult {
    const ing = this.state.ingredients[input.ingredientId];
    if (!ing) return { ok: false, error: 'Ingredient not found.' };
    if (input.quantity <= 0) {
      return { ok: false, error: 'Waste quantity must be positive.' };
    }

    const effectiveDelta = -Math.min(ing.onHand, input.quantity);
    const nextOnHand = ing.onHand + effectiveDelta;

    this.state = {
      ...this.state,
      ingredients: {
        ...this.state.ingredients,
        [input.ingredientId]: { ...ing, onHand: nextOnHand },
      },
      stockMovements: [
        ...this.state.stockMovements,
        {
          id: asId<StockMovementId>(
            `mov-kds-waste-${this.state.now}-${this.eventCounter++}`
          ),
          ingredientId: input.ingredientId,
          delta: effectiveDelta,
          reason: 'WASTE',
          orderId: input.orderId,
          lineId: input.lineId,
          createdAt: this.state.now,
          note: input.note.trim() || 'Reported waste on KDS',
        },
      ],
    };

    this.emitEvent({
      type: 'WasteReported',
      summary: `Reported waste: ${Math.abs(effectiveDelta)} ${ing.unit} ${
        ing.name
      } (${input.note.trim() || 'Bar waste'})`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect:
        'StockMovement(WASTE) recorded · Live ingredient availability updated',
      ingredientId: input.ingredientId,
      orderId: input.orderId,
      ticketId: input.ticketId,
    });

    if (nextOnHand === 0 && ing.onHand > 0) {
      this.emitEvent({
        type: 'StockAlertRaised',
        summary: `${ing.name} reached 0 ${ing.unit} after waste report`,
        surfaceOrigin: 'SYSTEM',
        crossSurfaceEffect: `New orders using ${ing.name} blocked on POS & QR`,
        ingredientId: ing.id,
      });
    }

    this.notify();
    return { ok: true };
  }

  public setBaristasOnDuty(count: number): CommandResult<number> {
    const targetCount = Math.max(1, Math.min(5, Math.round(count)));
    const existingBaristas = this.state.staff.filter(
      (s) => s.role === 'BARISTA'
    );
    const otherStaff = this.state.staff.filter((s) => s.role !== 'BARISTA');

    const updatedBaristas: Staff[] = [...existingBaristas];
    while (updatedBaristas.length < targetCount) {
      const idx = updatedBaristas.length + 1;
      updatedBaristas.push({
        id: asId<StaffId>(`staff-barista-${idx}`),
        name: `Barista ${idx}`,
        role: 'BARISTA',
        isOnDuty: true,
      });
    }

    const finalBaristas = updatedBaristas.map((b, idx) => ({
      ...b,
      isOnDuty: idx < targetCount,
    }));

    this.state = {
      ...this.state,
      staff: [...otherStaff, ...finalBaristas],
    };

    const waitEst = selectLiveWaitEstimate(this.state, false);
    this.emitEvent({
      type: 'BaristasChanged',
      summary: `Baristas on duty set to ${targetCount}`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect: `Live wait estimate immediately updated to ${waitEst.formattedRange} across POS, KDS & Customer`,
    });

    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true, data: targetCount };
  }

  public setStationCompact(
    isCompact: boolean,
    manualOverride = true
  ): CommandResult {
    this.state = {
      ...this.state,
      kdsCompactMode: isCompact,
      kdsManualCompactOverride: manualOverride ? isCompact : undefined,
    };
    this.notify();
    return { ok: true };
  }

  public setKdsSoundEnabled(enabled: boolean): CommandResult {
    this.state = {
      ...this.state,
      kdsSoundEnabled: enabled,
    };
    this.notify();
    return { ok: true };
  }

  public pauseProduct(
    productId: ProductId,
    reason = 'Busy',
    durationMinutes: number = this.state.config.rushEngine
      .defaultPauseDurationMinutes,
    byRushSuggestion = false
  ): CommandResult {
    const product = this.state.products.find((p) => p.id === productId);
    if (!product) return { ok: false, error: 'Product not found.' };

    const until =
      this.state.now + Math.max(1, durationMinutes) * 60 * 1000;

    this.state = {
      ...this.state,
      products: this.state.products.map((p) =>
        p.id === productId
          ? {
              ...p,
              pausedReason: reason.trim() || 'Busy',
              pausedUntil: until,
              pausedByRushSuggestion: byRushSuggestion,
            }
          : p
      ),
    };

    this.addNotification({
      targetRole: 'ALL',
      title: `${product.name} paused (${reason.trim().toLowerCase()})`,
      body: `Paused for ${durationMinutes} min or until the rush clears.`,
      severity: 'warn',
      suggestedActionProductId: product.id,
    });

    this.emitEvent({
      type: 'ProductPaused',
      summary: `Paused ${product.name} (${reason.trim()}) for ${durationMinutes} min`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect: `POS tile & Customer QR menu show "Paused (${reason
        .trim()
        .toLowerCase()})"`,
      productId: product.id,
    });

    this.notify();
    return { ok: true };
  }

  public resumeProduct(productId: ProductId): CommandResult {
    const product = this.state.products.find((p) => p.id === productId);
    if (!product) return { ok: false, error: 'Product not found.' };

    this.state = {
      ...this.state,
      products: this.state.products.map((p) =>
        p.id === productId
          ? {
              ...p,
              pausedReason: undefined,
              pausedUntil: undefined,
              pausedByRushSuggestion: false,
            }
          : p
      ),
      dismissedPauseProductIds: (
        this.state.dismissedPauseProductIds || []
      ).filter((id) => id !== productId),
    };

    this.addNotification({
      targetRole: 'ALL',
      title: `${product.name} resumed`,
      body: `${product.name} is available for ordering again.`,
      severity: 'ok',
    });

    this.emitEvent({
      type: 'ProductResumed',
      summary: `Resumed ${product.name}`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect: `${product.name} available again on Cashier POS & Customer QR menu`,
      productId: product.id,
    });

    this.notify();
    return { ok: true };
  }

  public acceptPauseSuggestion(
    productId: ProductId,
    durationMinutes: number = this.state.config.rushEngine
      .defaultPauseDurationMinutes
  ): CommandResult {
    return this.pauseProduct(productId, 'Busy', durationMinutes, true);
  }

  public dismissPauseSuggestion(productId: ProductId): CommandResult {
    const current = this.state.dismissedPauseProductIds || [];
    if (!current.includes(productId)) {
      this.state = {
        ...this.state,
        dismissedPauseProductIds: [...current, productId],
      };
      this.notify();
    }
    return { ok: true };
  }

  public callBoardAck(orderId: OrderId): CommandResult {
    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) =>
        o.id === orderId ? { ...o, callBoardAcknowledged: true } : o
      ),
    };
    this.notify();
    return { ok: true };
  }

  public markServed(orderId: OrderId): CommandResult<Order> {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };
    if (order.status === 'SERVED' || order.status === 'CLOSED') {
      return { ok: true, data: order };
    }

    const totals = selectOrderTotals(this.state, orderId);
    const isFullyPaid = totals.remainingDueCents === 0 && totals.totalCents > 0;
    const nextStatus = isFullyPaid ? 'CLOSED' : 'SERVED';

    const updatedOrder: Order = {
      ...order,
      status: nextStatus,
      servedAt: this.state.now,
      closedAt: isFullyPaid ? this.state.now : order.closedAt,
      lines: order.lines.map((l) =>
        l.status !== 'REMOVED' ? { ...l, status: 'SERVED' } : l
      ),
    };

    // Ensure any open tickets for this order are also marked DONE
    const updatedTickets = this.state.tickets.map((t) =>
      t.orderId === orderId && t.status !== 'DONE'
        ? { ...t, status: 'DONE' as const, doneAt: this.state.now }
        : t
    );

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) =>
        o.id === orderId ? updatedOrder : o
      ),
      tickets: updatedTickets,
    };

    this.emitEvent({
      type: 'OrderHandedOver',
      summary: `Order #${order.orderNumber} handed over (${
        order.customerName || 'Guest'
      })`,
      surfaceOrigin: 'KDS',
      crossSurfaceEffect:
        order.type === 'DINE_IN' && isFullyPaid
          ? 'Cleared Ready rail · Table freed on floor map'
          : 'Cleared Ready rail & Call Board · Customer tracker marked Served',
      orderId: order.id,
    });

    this.emitEvent({
      type: 'OrderServed',
      summary: `Order #${order.orderNumber} marked Served${
        isFullyPaid ? ' & Closed' : ''
      }`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect:
        order.type === 'DINE_IN' && isFullyPaid
          ? 'Table freed on floor map · Customer tracker completed'
          : 'Removed from Ready pickup rail',
      orderId: order.id,
    });

    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true, data: updatedOrder };
  }

  // --- Payment, Split, Void & Refund Commands ---

  public configureOrderSplit(
    orderId: OrderId,
    splitState: OrderSplitState | undefined
  ): CommandResult<Order> {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    const updatedOrder: Order = {
      ...order,
      splitState,
    };

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) =>
        o.id === orderId ? updatedOrder : o
      ),
    };
    this.notify();
    return { ok: true, data: updatedOrder };
  }

  public takePayment(
    input: TakePaymentInput
  ): CommandResult<{
    order: Order;
    paymentId: PaymentId;
    changeDueCents: Cents;
    remainingDueCents: Cents;
  }> {
    const shift = selectActiveShift(this.state);
    if (!shift) {
      return {
        ok: false,
        error: 'Cannot take payment without an open shift.',
      };
    }

    // 1. Idempotency check by idempotencyKey
    const existingByKey = this.state.payments.find(
      (p) => p.idempotencyKey === input.idempotencyKey && p.status === 'COMPLETED'
    );
    if (existingByKey) {
      const existingOrder = this.state.orders.find(
        (o) => o.id === input.orderId
      )!;
      const totals = selectOrderTotals(this.state, input.orderId);
      return {
        ok: true,
        data: {
          order: existingOrder,
          paymentId: existingByKey.id,
          changeDueCents: existingByKey.changeDueCents,
          remainingDueCents: totals.remainingDueCents,
        },
      };
    }

    let order = this.state.orders.find((o) => o.id === input.orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    // If order is still OPEN or has unsent DRAFT lines, send to stations first
    if (
      order.status === 'OPEN' ||
      order.lines.some((l) => l.status === 'DRAFT')
    ) {
      const sentRes = this.sendToStations(order.id);
      if (!sentRes.ok || !sentRes.data) {
        return { ok: false, error: sentRes.error };
      }
      order = sentRes.data;
    }

    const currentTotals = selectOrderTotals(this.state, order.id);
    if (currentTotals.remainingDueCents === 0) {
      const lastPay = this.state.payments
        .filter((p) => p.orderId === order!.id && p.status === 'COMPLETED')
        .slice(-1)[0];
      return {
        ok: true,
        data: {
          order,
          paymentId: lastPay ? lastPay.id : asId<PaymentId>('pay-noop'),
          changeDueCents: lastPay ? lastPay.changeDueCents : 0,
          remainingDueCents: 0,
        },
      };
    }

    const principalToPay = Math.min(
      input.amountCents,
      currentTotals.remainingDueCents
    );
    if (principalToPay <= 0) {
      return { ok: false, error: 'Payment amount must be greater than $0.00.' };
    }

    const tipCents = Math.max(0, input.tipCents);
    const totalChargeWithTip = principalToPay + tipCents;

    // 2. Simulated Card/Wallet Decline path
    if (
      (input.method === 'CARD' || input.method === 'WALLET') &&
      input.simulateDecline
    ) {
      const declinedId = asId<PaymentId>(`pay-declined-${this.state.now}-${this.eventCounter++}`);
      this.state = {
        ...this.state,
        payments: [
          ...this.state.payments,
          {
            id: declinedId,
            idempotencyKey: input.idempotencyKey,
            orderId: order.id,
            shiftId: shift.id,
            amountCents: principalToPay,
            tipCents,
            tenderedCents: totalChargeWithTip,
            changeDueCents: 0,
            method: input.method,
            status: 'DECLINED',
            createdAt: this.state.now,
            payerLabel: input.payerLabel,
            declineReason: 'Card issuer declined transaction (simulated decline)',
          },
        ],
      };
      this.notify();
      return {
        ok: false,
        error: 'Payment declined by terminal. Order and split progress are preserved — retry or select another payment method.',
      };
    }

    // 3. Validate Cash Tendered
    let tenderedCents = totalChargeWithTip;
    let changeDueCents = 0;

    if (input.method === 'CASH') {
      tenderedCents =
        input.tenderedCents !== undefined
          ? input.tenderedCents
          : totalChargeWithTip;
      const changeCalc = calculateCashChange(totalChargeWithTip, tenderedCents);
      if (!changeCalc.valid) {
        return { ok: false, error: changeCalc.error };
      }
      changeDueCents = changeCalc.changeDueCents;
    }

    const paymentId = asId<PaymentId>(`pay-${this.state.now}-${this.eventCounter++}`);
    const newPayment = {
      id: paymentId,
      idempotencyKey: input.idempotencyKey,
      orderId: order.id,
      shiftId: shift.id,
      amountCents: principalToPay,
      tipCents,
      tenderedCents,
      changeDueCents,
      method: input.method,
      status: 'COMPLETED' as const,
      createdAt: this.state.now,
      payerLabel: input.payerLabel,
    };

    const nextPayments = [...this.state.payments, newPayment];
    const newRemainingDue = Math.max(
      0,
      currentTotals.remainingDueCents - principalToPay
    );

    // Update splitState if present
    let nextSplitState = order.splitState;
    if (nextSplitState && input.payerIndex !== undefined) {
      nextSplitState = {
        ...nextSplitState,
        payers: nextSplitState.payers.map((p) =>
          p.payerIndex === input.payerIndex
            ? { ...p, paid: true, paymentId }
            : p
        ),
      };
    }

    // Status update:
    // After payment for Take Away, order stays on Open orders list (SENT/PREPARING/READY) until marked served.
    // If order was already SERVED (e.g. Dine In paid at the end), paying the remaining balance transitions it to CLOSED!
    const nextOrderStatus =
      newRemainingDue === 0 && order.status === 'SERVED'
        ? 'CLOSED'
        : order.status;

    const updatedOrder: Order = {
      ...order,
      status: nextOrderStatus,
      closedAt:
        nextOrderStatus === 'CLOSED' ? this.state.now : order.closedAt,
      splitState: nextSplitState,
    };

    // Recompute shift expected cash
    const updatedShiftCash = calculateShiftCashSummary(
      shift,
      nextPayments,
      this.state.refunds
    );

    const updatedShifts = this.state.shifts.map((s) =>
      s.id === shift.id
        ? { ...s, expectedCashCents: updatedShiftCash.expectedCashCents }
        : s
    );

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) =>
        o.id === order!.id ? updatedOrder : o
      ),
      payments: nextPayments,
      shifts: updatedShifts,
      activePosOrderId:
        newRemainingDue === 0 && this.state.activePosOrderId === order.id
          ? null
          : this.state.activePosOrderId,
    };

    if (newRemainingDue > 0) {
      this.emitEvent({
        type: 'SplitProgress',
        summary: `Partial split payment of $${(principalToPay / 100).toFixed(
          2
        )} (${input.method}) on Order #${order.orderNumber}`,
        surfaceOrigin: 'POS',
        crossSurfaceEffect: `Remaining balance $${(
          newRemainingDue / 100
        ).toFixed(2)} persisted in store`,
        orderId: order.id,
        shiftId: shift.id,
      });
    } else {
      this.emitEvent({
        type: 'PaymentTaken',
        summary: `Order #${order.orderNumber} paid in full via ${input.method}`,
        surfaceOrigin: 'POS',
        crossSurfaceEffect: `Shift revenue & expected cash updated · ${
          updatedOrder.status === 'CLOSED'
            ? 'Table freed'
            : 'Order queued on KDS & POS Open orders'
        }`,
        orderId: order.id,
        shiftId: shift.id,
      });
    }

    this.notify();
    return {
      ok: true,
      data: {
        order: updatedOrder,
        paymentId,
        changeDueCents,
        remainingDueCents: newRemainingDue,
      },
    };
  }

  public voidOrder(orderId: OrderId, reason: string): CommandResult<Order> {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    const completedPayments = this.state.payments.filter(
      (p) => p.orderId === orderId && p.status === 'COMPLETED'
    );
    const validation = canTransitionOrderStatus(order.status, 'VOIDED', {
      hasCompletedPayments: completedPayments.length > 0,
      hasVoidReason: Boolean(reason && reason.trim()),
    });

    if (!validation.allowed) {
      return { ok: false, error: validation.reason };
    }

    const updatedOrder: Order = {
      ...order,
      status: 'VOIDED',
      voidedAt: this.state.now,
      voidReason: reason.trim(),
    };

    // Cancel any open tickets
    const updatedTickets = this.state.tickets.map((t) =>
      t.orderId === orderId && t.status !== 'DONE'
        ? {
            ...t,
            status: 'DONE' as const,
            doneAt: this.state.now,
            modifiedFlag: true,
            modificationNote: `VOIDED: ${reason.trim()}`,
          }
        : t
    );

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) =>
        o.id === orderId ? updatedOrder : o
      ),
      tickets: updatedTickets,
      activePosOrderId:
        this.state.activePosOrderId === orderId
          ? null
          : this.state.activePosOrderId,
    };

    this.emitEvent({
      type: 'OrderVoided',
      summary: `Order #${order.orderNumber} voided (${reason.trim()})`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect: 'Open KDS tickets cancelled · Table released',
      orderId: order.id,
    });

    this.notify();
    return { ok: true, data: updatedOrder };
  }

  public requestRefund(
    orderId: OrderId,
    amountCents: Cents,
    reason: string
  ): CommandResult<RefundId> {
    const order = this.state.orders.find((o) => o.id === orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    if (!reason || !reason.trim()) {
      return { ok: false, error: 'A reason is required to request a refund.' };
    }

    const totals = selectOrderTotals(this.state, orderId);
    const maxRefundable = totals.paidPrincipalCents - totals.refundedCents;
    if (amountCents <= 0 || amountCents > maxRefundable) {
      return {
        ok: false,
        error: `Refund amount must be between $0.01 and $${(
          maxRefundable / 100
        ).toFixed(2)}.`,
      };
    }

    const primaryPayment = this.state.payments.find(
      (p) => p.orderId === orderId && p.status === 'COMPLETED'
    );
    const shiftId =
      this.state.activeShiftId ||
      primaryPayment?.shiftId ||
      this.state.shifts[0].id;

    const refundId = asId<RefundId>(`ref-${this.state.now}-${this.eventCounter++}`);
    const newRefund = {
      id: refundId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      shiftId,
      amountCents,
      reason: reason.trim(),
      status: 'PENDING' as const,
      paymentMethod: primaryPayment?.method || ('CARD' as const),
      requestedBy:
        this.state.session.staffId || asId<StaffId>('staff-cashier-1'),
      createdAt: this.state.now,
    };

    this.state = {
      ...this.state,
      refunds: [newRefund, ...this.state.refunds],
    };

    this.addNotification({
      targetRole: 'MANAGER',
      title: `Refund requested ($${(amountCents / 100).toFixed(2)})`,
      body: `Order #${order.orderNumber} · ${reason.trim()}. Switch to Manager to approve.`,
      severity: 'warn',
      orderId: order.id,
    });

    this.emitEvent({
      type: 'RefundRequested',
      summary: `Requested $${(amountCents / 100).toFixed(2)} refund on Order #${
        order.orderNumber
      } (${reason.trim()})`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect:
        'Pending manager approval · Shift totals unchanged until approved',
      orderId: order.id,
      shiftId,
    });

    this.notify();
    return { ok: true, data: refundId };
  }

  public approveRefund(
    refundId: RefundId,
    managerStaffId?: StaffId,
    note?: string
  ): CommandResult<{ bookedShiftId?: ShiftId; bookedToCurrentOpenShift: boolean }> {
    const refund = this.state.refunds.find((r) => r.id === refundId);
    if (!refund) return { ok: false, error: 'Refund not found.' };
    if (refund.status === 'APPROVED') {
      return {
        ok: true,
        data: {
          bookedShiftId: refund.bookedShiftId || refund.shiftId,
          bookedToCurrentOpenShift: Boolean(
            refund.bookedShiftId && refund.bookedShiftId !== refund.shiftId
          ),
        },
      };
    }

    const approverId =
      managerStaffId ||
      this.state.staff.find((s) => s.role === 'MANAGER')?.id ||
      asId<StaffId>('staff-manager-1');

    // Closed-Shift Protection: if the shift the order belonged to is already closed,
    // never mutate the closed shift! Book the refund to the currently open shift with an explicit audit note.
    const originalShift = this.state.shifts.find((s) => s.id === refund.shiftId);
    const activeShift = selectActiveShift(this.state);
    const isOriginalShiftClosed = Boolean(originalShift && originalShift.closedAt);
    const targetShift = isOriginalShiftClosed ? activeShift : originalShift;
    const bookedShiftId = targetShift ? targetShift.id : refund.shiftId;
    const bookedToCurrentOpenShift = Boolean(
      isOriginalShiftClosed && activeShift && activeShift.id !== refund.shiftId
    );

    const effectiveNote = [
      note?.trim(),
      isOriginalShiftClosed
        ? `Original shift (${refund.shiftId}) was already closed; booked to open shift ${
            activeShift?.id || 'pending'
          }`
        : undefined,
    ]
      .filter(Boolean)
      .join(' · ');

    const updatedRefunds = this.state.refunds.map((r) =>
      r.id === refundId
        ? {
            ...r,
            status: 'APPROVED' as const,
            approvedBy: approverId,
            resolvedAt: this.state.now,
            bookedShiftId,
            decisionNote: effectiveNote || undefined,
          }
        : r
    );

    // If reason is "Not served", return stock via StockMovement(ADJUSTMENT)
    const updatedIngredients = { ...this.state.ingredients };
    const newMovements = [...this.state.stockMovements];
    let stockRestored = false;

    if (refund.reason === 'Not served') {
      const orderMovements = this.state.stockMovements.filter(
        (m) => m.orderId === refund.orderId && m.reason === 'SALE'
      );
      for (const m of orderMovements) {
        const restoreDelta = Math.abs(m.delta);
        const ing = updatedIngredients[m.ingredientId];
        if (ing) {
          updatedIngredients[m.ingredientId] = {
            ...ing,
            onHand: ing.onHand + restoreDelta,
          };
          newMovements.push({
            id: asId<StockMovementId>(`mov-ref-restore-${this.state.now}-${this.eventCounter++}`),
            ingredientId: m.ingredientId,
            delta: restoreDelta,
            reason: 'ADJUSTMENT',
            orderId: refund.orderId,
            createdAt: this.state.now,
            note: `Refund approved (Not served) for Order #${refund.orderNumber}`,
          });
          stockRestored = true;
        }
      }
    }

    // Recompute target open shift expected cash (never touching closed shifts)
    let updatedShifts = this.state.shifts;
    if (targetShift && !targetShift.closedAt) {
      // Include refunds whose shiftId OR bookedShiftId matches targetShift.id
      const shiftNormalizedRefunds = updatedRefunds.map((r) =>
        r.bookedShiftId === targetShift.id
          ? { ...r, shiftId: targetShift.id }
          : r
      );
      const cashSummary = calculateShiftCashSummary(
        targetShift,
        this.state.payments,
        shiftNormalizedRefunds
      );
      updatedShifts = this.state.shifts.map((s) =>
        s.id === targetShift.id
          ? { ...s, expectedCashCents: cashSummary.expectedCashCents }
          : s
      );
    }

    this.state = {
      ...this.state,
      refunds: updatedRefunds,
      ingredients: updatedIngredients,
      stockMovements: newMovements,
      shifts: updatedShifts,
    };

    this.addAuditEntry({
      actionType: 'REFUND_DECIDED',
      targetLabel: `Order #${refund.orderNumber} ($${(
        refund.amountCents / 100
      ).toFixed(2)})`,
      beforeValue: 'PENDING',
      afterValue: `APPROVED (${refund.paymentMethod})`,
      note: effectiveNote || refund.reason,
      actorStaffId: approverId,
    });

    this.emitEvent({
      type: 'RefundApproved',
      summary: `Manager approved $${(refund.amountCents / 100).toFixed(
        2
      )} refund for Order #${refund.orderNumber}`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect: `Shift revenue adjusted${
        bookedToCurrentOpenShift ? ' on current open shift (closed shift protected)' : ''
      }${stockRestored ? ' · Stock restored (Not served)' : ''}`,
      orderId: refund.orderId,
      shiftId: bookedShiftId,
    });

    this.emitEvent({
      type: 'RefundDecided',
      summary: `Refund approved on Order #${refund.orderNumber} ($${(
        refund.amountCents / 100
      ).toFixed(2)})`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect: 'Order receipt & shift totals updated',
      orderId: refund.orderId,
      shiftId: bookedShiftId,
    });

    this.notify();
    return {
      ok: true,
      data: {
        bookedShiftId,
        bookedToCurrentOpenShift,
      },
    };
  }

  public rejectRefund(
    refundId: RefundId,
    note = 'Rejected by manager',
    managerStaffId?: StaffId
  ): CommandResult {
    const refund = this.state.refunds.find((r) => r.id === refundId);
    if (!refund) return { ok: false, error: 'Refund not found.' };
    if (!note || !note.trim()) {
      return {
        ok: false,
        error: 'A note is required when rejecting a refund request.',
      };
    }

    const rejectorId =
      managerStaffId ||
      this.state.staff.find((s) => s.role === 'MANAGER')?.id ||
      asId<StaffId>('staff-manager-1');

    this.state = {
      ...this.state,
      refunds: this.state.refunds.map((r) =>
        r.id === refundId
          ? {
              ...r,
              status: 'REJECTED' as const,
              rejectedBy: rejectorId,
              decisionNote: note.trim(),
              resolvedAt: this.state.now,
            }
          : r
      ),
    };

    this.addAuditEntry({
      actionType: 'REFUND_DECIDED',
      targetLabel: `Order #${refund.orderNumber} ($${(
        refund.amountCents / 100
      ).toFixed(2)})`,
      beforeValue: 'PENDING',
      afterValue: 'REJECTED',
      note: note.trim(),
      actorStaffId: rejectorId,
    });

    this.emitEvent({
      type: 'RefundDecided',
      summary: `Manager rejected refund on Order #${refund.orderNumber} (${note.trim()})`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect: 'Order totals & shift cash unchanged',
      orderId: refund.orderId,
      shiftId: refund.shiftId,
    });

    this.notify();
    return { ok: true };
  }

  public mergeTableOrders(
    primaryOrderId: OrderId,
    secondaryOrderId: OrderId
  ): CommandResult<Order> {
    const primary = this.state.orders.find((o) => o.id === primaryOrderId);
    const secondary = this.state.orders.find((o) => o.id === secondaryOrderId);

    if (!primary || !secondary) {
      return { ok: false, error: 'Both orders must exist to merge.' };
    }
    if (!primary.tableId || primary.tableId !== secondary.tableId) {
      return {
        ok: false,
        error: 'Can only merge orders assigned to the same table.',
      };
    }

    const { mergedOrder, reassignedPayments, reassignedTickets } =
      mergeOrdersForTable(
        primary,
        secondary,
        this.state.payments,
        this.state.tickets
      );

    // Reassign stock movements from secondary order to primary order so audit trail stays linked
    const reassignedMovements = this.state.stockMovements.map((m) =>
      m.orderId === secondary.id ? { ...m, orderId: primary.id } : m
    );

    this.state = {
      ...this.state,
      orders: this.state.orders
        .filter((o) => o.id !== secondary.id)
        .map((o) => (o.id === primary.id ? mergedOrder : o)),
      payments: reassignedPayments,
      tickets: reassignedTickets,
      stockMovements: reassignedMovements,
      activePosOrderId:
        this.state.activePosOrderId === secondary.id
          ? primary.id
          : this.state.activePosOrderId,
    };

    const tableLabel =
      this.state.tables.find((t) => t.id === primary.tableId)?.label ||
      'Table';

    this.emitEvent({
      type: 'OrdersMerged',
      summary: `Merged Order #${secondary.orderNumber} into Order #${primary.orderNumber} (${tableLabel})`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect:
        'Combined QR and POS lines, notes, tickets, and payments on one check',
      orderId: primary.id,
    });

    this.notify();
    return { ok: true, data: mergedOrder };
  }

  // --- Shift Commands ---

  public openShift(input: {
    staffId: StaffId;
    openingFloatCents: Cents;
    denominations?: CashDenominations;
  }): CommandResult<ShiftId> {
    const existing = selectActiveShift(this.state);
    if (existing) {
      return { ok: true, data: existing.id };
    }

    const shiftId = asId<ShiftId>(`shift-${this.state.now}-${this.eventCounter++}`);
    const newShift = {
      id: shiftId,
      staffId: input.staffId,
      openedAt: this.state.now,
      openingFloatCents: Math.max(0, input.openingFloatCents),
      openingDenominations: input.denominations,
      expectedCashCents: Math.max(0, input.openingFloatCents),
    };

    this.state = {
      ...this.state,
      shifts: [newShift, ...this.state.shifts],
      activeShiftId: shiftId,
    };

    const staffName =
      this.state.staff.find((s) => s.id === input.staffId)?.name || 'Cashier';

    this.emitEvent({
      type: 'ShiftOpened',
      summary: `${staffName} opened shift with $${(
        newShift.openingFloatCents / 100
      ).toFixed(2)} opening float`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect: 'POS unlocked · Manager shift ledger active',
      shiftId,
    });

    this.notify();
    return { ok: true, data: shiftId };
  }

  public closeShift(input: {
    countedCashCents: Cents;
    denominations?: CashDenominations;
    closeNote?: string;
  }): CommandResult<{
    expectedCashCents: Cents;
    countedCashCents: Cents;
    differenceCents: Cents;
    neutralDescription: string;
  }> {
    const shift = selectActiveShift(this.state);
    if (!shift) {
      return { ok: false, error: 'No open shift to close.' };
    }

    const metrics = selectActiveShiftMetrics(this.state);
    if (metrics && metrics.openOrdersBlockingClose.length > 0) {
      const nums = metrics.openOrdersBlockingClose
        .map((o) => `#${o.orderNumber}`)
        .join(', ');
      return {
        ok: false,
        error: `Cannot close shift while ${metrics.openOrdersBlockingClose.length} open order(s) exist (${nums}). Mark them served/paid or void them first.`,
      };
    }

    const expectedCashCents =
      metrics?.expectedCashCents ?? shift.expectedCashCents;
    const discrepancy = describeCashDiscrepancy(
      expectedCashCents,
      input.countedCashCents
    );

    const requiresNote =
      Math.abs(discrepancy.differenceCents) >
      this.state.config.shiftDiscrepancyNoteThresholdCents;

    if (requiresNote && (!input.closeNote || !input.closeNote.trim())) {
      return {
        ok: false,
        error: `A note is required when counted cash differs from expected by more than $${(
          this.state.config.shiftDiscrepancyNoteThresholdCents / 100
        ).toFixed(2)}.`,
      };
    }

    const closedShift = {
      ...shift,
      closedAt: this.state.now,
      countedCashCents: input.countedCashCents,
      closingDenominations: input.denominations,
      expectedCashCents,
      differenceCents: discrepancy.differenceCents,
      closeNote: input.closeNote?.trim(),
    };

    this.state = {
      ...this.state,
      shifts: this.state.shifts.map((s) =>
        s.id === shift.id ? closedShift : s
      ),
      activeShiftId: null,
      activePosOrderId: null,
    };

    this.emitEvent({
      type: 'ShiftClosed',
      summary: `Shift closed (${discrepancy.neutralDescription})`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect:
        'Shift report archived to Manager Reports · POS returned to Shift Gate',
      shiftId: shift.id,
    });

    this.notify();
    return {
      ok: true,
      data: {
        expectedCashCents,
        countedCashCents: input.countedCashCents,
        differenceCents: discrepancy.differenceCents,
        neutralDescription: discrepancy.neutralDescription,
      },
    };
  }

  // --- Inventory, Delivery & Rush Scenario Commands ---

  public receiveDelivery(input: {
    supplier: string;
    lines: DeliveryLine[];
    note?: string;
    idempotencyKey?: string;
    draftId?: DeliveryDraftId;
  }): CommandResult<DeliveryId> {
    if (!input.lines || input.lines.length === 0) {
      return { ok: false, error: 'Delivery must include at least one line.' };
    }

// explain:start delivery-recovery
    if (input.idempotencyKey) {
      const existing = this.state.deliveries.find(
        (d) => d.idempotencyKey === input.idempotencyKey
      );
      if (existing) return { ok: true, data: existing.id };
    }
    const deliveryId = asId<DeliveryId>(`del-${this.state.now}-${this.eventCounter++}`);
    const updatedIngredients = { ...this.state.ingredients };
    const newMovements = [...this.state.stockMovements];
    const unavailableProductIdsBefore = new Set(
      this.state.products
        .filter((p) => !p.isArchived && selectProductAvailability(this.state, p.id, 'Medium').status === 'UNAVAILABLE')
        .map((p) => p.id)
    );
// explain:end delivery-recovery
    const restoredNames: string[] = [];
    const restoredProductNames: string[] = [];
    const beforeSummaryParts: string[] = [];
    const afterSummaryParts: string[] = [];

    for (const line of input.lines) {
      if (line.quantity <= 0) continue;
      const ing = updatedIngredients[line.ingredientId];
      if (!ing) continue;

      const wasLowOrOut = ing.onHand <= ing.reorderLevel;
      const nextOnHand = ing.onHand + line.quantity;
      const nextCost =
        line.costPerUnitCents > 0 ? line.costPerUnitCents : ing.costPerUnitCents;

      beforeSummaryParts.push(`${ing.name}: ${ing.onHand} ${ing.unit}`);
      afterSummaryParts.push(`${ing.name}: ${nextOnHand} ${ing.unit}`);

      updatedIngredients[line.ingredientId] = {
        ...ing,
        onHand: nextOnHand,
        costPerUnitCents: nextCost,
        supplier: input.supplier.trim() || ing.supplier,
      };

      if (wasLowOrOut && nextOnHand > ing.reorderLevel) {
        restoredNames.push(ing.name);
      }

      newMovements.push({
        id: asId<StockMovementId>(`mov-del-${this.state.now}-${this.eventCounter++}`),
        ingredientId: line.ingredientId,
        delta: line.quantity,
        reason: 'DELIVERY',
        createdAt: this.state.now,
        note: `Delivery from ${input.supplier}${
          input.note ? ` · ${input.note.trim()}` : ''
        }`,
      });
    }

    const newDelivery = {
      id: deliveryId,
      idempotencyKey: input.idempotencyKey,
      supplier: input.supplier.trim() || 'Supplier',
      receivedAt: this.state.now,
      lines: input.lines,
    };

    const nextDrafts = input.draftId
      ? (this.state.deliveryDrafts || []).filter((d) => d.id !== input.draftId)
      : this.state.deliveryDrafts || [];

    this.state = {
      ...this.state,
      ingredients: updatedIngredients,
      stockMovements: newMovements,
      deliveries: [newDelivery, ...this.state.deliveries],
      deliveryDrafts: nextDrafts,
    };

    // Check which previously unavailable products or oat/milk options became available again
    for (const pid of unavailableProductIdsBefore) {
      const availAfter = selectProductAvailability(this.state, pid, 'Medium');
      if (availAfter.status === 'AVAILABLE' || availAfter.status === 'LOW') {
        const prod = this.state.products.find((p) => p.id === pid);
        if (prod) restoredProductNames.push(prod.name);
      }
    }

    // Also include milk-based drinks if Oat milk or Almond milk was restored from 0
    if (
      restoredNames.some((n) => n.toLowerCase().includes('oat')) &&
      restoredProductNames.length === 0
    ) {
      restoredProductNames.push('Oat milk drinks (Latte, Cappuccino, Flat white, Matcha latte)');
    }

    this.state = {
      ...this.state,
      lastDeliveryRestorationNotice: {
        deliveryId,
        supplier: newDelivery.supplier,
        restoredIngredientNames: restoredNames,
        restoredProductNames,
        timestamp: this.state.now,
      },
    };

    this.addAuditEntry({
      actionType: 'DELIVERY_RECEIVED',
      targetLabel: newDelivery.supplier,
      beforeValue: beforeSummaryParts.join(' · ') || 'Prior stock',
      afterValue: afterSummaryParts.join(' · ') || 'Updated stock',
      note: input.note,
    });

    this.emitEvent({
      type: 'DeliveryReceived',
      summary: `Delivery received from ${newDelivery.supplier} (${input.lines
        .map(
          (l) =>
            `+${l.quantity} ${
              updatedIngredients[l.ingredientId]?.unit || ''
            } ${updatedIngredients[l.ingredientId]?.name || ''}`
        )
        .join(', ')})`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect:
        restoredNames.length > 0
          ? `${restoredNames.join(', ')} restored · Paused products and options automatically re-enabled on POS & QR menu`
          : 'On-hand inventory levels incremented',
    });

    if (restoredProductNames.length > 0) {
      this.emitEvent({
        type: 'ProductResumed',
        summary: `Restored availability: ${restoredProductNames.join(', ')}`,
        surfaceOrigin: 'SYSTEM',
        crossSurfaceEffect:
          'Available immediately on Cashier POS and Customer QR menu',
      });
    }

    this.notify();
    return { ok: true, data: deliveryId };
  }

  public adjustStock(
    ingredientId: IngredientId,
    delta: number,
    note?: string
  ): CommandResult {
    const ing = this.state.ingredients[ingredientId];
    if (!ing) return { ok: false, error: 'Ingredient not found.' };

    const effectiveDelta = Math.max(-ing.onHand, delta);
    const nextOnHand = ing.onHand + effectiveDelta;

    const updatedIngredients = {
      ...this.state.ingredients,
      [ingredientId]: {
        ...ing,
        onHand: nextOnHand,
      },
    };

    const newMovement = {
      id: asId<StockMovementId>(`mov-adj-${this.state.now}-${this.eventCounter++}`),
      ingredientId,
      delta: effectiveDelta,
      reason: 'ADJUSTMENT' as const,
      createdAt: this.state.now,
      note: note || 'Manual inventory adjustment',
    };

    this.state = {
      ...this.state,
      ingredients: updatedIngredients,
      stockMovements: [...this.state.stockMovements, newMovement],
    };

    this.emitEvent({
      type: 'StockDepleted',
      summary: `Adjusted ${ing.name} by ${effectiveDelta > 0 ? '+' : ''}${effectiveDelta} ${ing.unit}`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect: 'Product & modifier availability recomputed across surfaces',
      ingredientId,
    });

    this.notify();
    return { ok: true };
  }

  public logWaste(
    ingredientId: IngredientId,
    quantity: number,
    note: string
  ): CommandResult {
    const ing = this.state.ingredients[ingredientId];
    if (!ing) return { ok: false, error: 'Ingredient not found.' };
    if (quantity <= 0) return { ok: false, error: 'Quantity must be positive.' };

    const beforeOnHand = ing.onHand;
    const effectiveDelta = -Math.min(ing.onHand, quantity);
    const nextOnHand = ing.onHand + effectiveDelta;

    this.state = {
      ...this.state,
      ingredients: {
        ...this.state.ingredients,
        [ingredientId]: { ...ing, onHand: nextOnHand },
      },
      stockMovements: [
        ...this.state.stockMovements,
        {
          id: asId<StockMovementId>(`mov-waste-${this.state.now}-${this.eventCounter++}`),
          ingredientId,
          delta: effectiveDelta,
          reason: 'WASTE',
          createdAt: this.state.now,
          note: note.trim() || 'Logged waste',
        },
      ],
    };

    this.addAuditEntry({
      actionType: 'WASTE_LOGGED',
      targetLabel: ing.name,
      beforeValue: `${beforeOnHand} ${ing.unit}`,
      afterValue: `${nextOnHand} ${ing.unit} (−${Math.abs(effectiveDelta)} ${
        ing.unit
      })`,
      note: note.trim() || 'Logged waste',
    });

    this.emitEvent({
      type: 'WasteLogged',
      summary: `Logged waste: ${Math.abs(effectiveDelta)} ${ing.unit} of ${ing.name} (${
        note.trim() || 'Waste'
      })`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect: 'Inventory levels and availability recomputed',
      ingredientId,
    });

    this.notify();
    return { ok: true };
  }

  public toggleProductActive(productId: ProductId, isActive?: boolean): CommandResult {
    const prod = this.state.products.find((p) => p.id === productId);
    if (!prod) return { ok: false, error: 'Product not found.' };

    const nextActive = isActive !== undefined ? isActive : !prod.isActive;
    this.state = {
      ...this.state,
      products: this.state.products.map((p) =>
        p.id === productId ? { ...p, isActive: nextActive } : p
      ),
    };
    this.notify();
    return { ok: true };
  }

  public setModifierAvailability(
    optionId: ModifierOptionId,
    isPaused: boolean
  ): CommandResult {
    this.state = {
      ...this.state,
      modifierOptions: this.state.modifierOptions.map((o) =>
        o.id === optionId ? { ...o, isPausedByManager: isPaused } : o
      ),
    };
    this.notify();
    return { ok: true };
  }

  // --- Phase 4: Customer QR & Takeaway Ordering Commands ---

  public resolveTableToken(
    tableIdOrToken: string
  ): CommandResult<TableTokenResolution> {
    const res = resolveTableTokenPure(
      tableIdOrToken,
      this.state.tables,
      this.state.now,
      this.state.config.customerQr
    );
    if (!res.valid) {
      return {
        ok: false,
        error: res.message,
        data: res,
      };
    }
    return { ok: true, data: res };
  }

  public setTableActive(
    tableId: TableId,
    isActive: boolean
  ): CommandResult {
    const table = this.state.tables.find((t) => t.id === tableId);
    if (!table) return { ok: false, error: 'Table not found.' };
    this.state = {
      ...this.state,
      tables: this.state.tables.map((t) =>
        t.id === tableId ? { ...t, isActive } : t
      ),
    };
    this.notify();
    return { ok: true };
  }

  public startGuestSession(input: {
    mode: 'TABLE' | 'TAKEAWAY';
    tableIdOrToken?: string;
    customerName?: string;
    customerPhone?: string;
  }): CommandResult<GuestSessionState> {
    let resolvedTableId = this.state.guestSession.tableId;
    let resolvedToken = this.state.guestSession.qrToken;

    if (input.mode === 'TABLE' && input.tableIdOrToken) {
      const res = resolveTableTokenPure(
        input.tableIdOrToken,
        this.state.tables,
        this.state.now,
        this.state.config.customerQr
      );
      if (!res.valid || !res.table) {
        return {
          ok: false,
          error:
            res.message ||
            "This table link isn't active. Ask a team member for help.",
        };
      }
      resolvedTableId = res.table.id;
      resolvedToken = res.table.qrToken;
    } else if (input.mode === 'TAKEAWAY') {
      resolvedTableId = undefined;
      resolvedToken = undefined;
    }

    const isSameContext =
      this.state.guestSession.mode === input.mode &&
      this.state.guestSession.tableId === resolvedTableId;

    const updatedSession: GuestSessionState = {
      ...this.state.guestSession,
      mode: input.mode,
      tableId: resolvedTableId,
      qrToken: resolvedToken,
      customerName:
        input.customerName !== undefined
          ? input.customerName
          : this.state.guestSession.customerName,
      customerPhone:
        input.customerPhone !== undefined
          ? input.customerPhone
          : this.state.guestSession.customerPhone,
    };

    this.state = {
      ...this.state,
      guestSession: updatedSession,
    };

    if (!isSameContext) {
      this.emitEvent({
        type: 'GuestSessionStarted',
        summary:
          input.mode === 'TABLE'
            ? `Guest started QR session at ${
                this.state.tables.find((t) => t.id === resolvedTableId)?.label ||
                resolvedTableId
              }`
            : 'Guest started Takeaway session',
        surfaceOrigin: 'CUSTOMER',
        crossSurfaceEffect:
          'Guest cart & allergy preferences initialized in shared store',
        tableId: resolvedTableId,
      });
    }

    this.notify();
    return { ok: true, data: updatedSession };
  }

  public setAllergyDeclaration(
    allergyFlag: AllergyFlag,
    allergyOtherText = ''
  ): CommandResult<GuestSessionState> {
    if (allergyFlag === 'Other' && !allergyOtherText.trim()) {
      return {
        ok: false,
        error: 'Please describe the allergy when selecting Other.',
      };
    }

    const updatedCartLines = this.state.guestSession.cartLines.map((l) =>
      l.allergyFlag === 'None' && allergyFlag !== 'None'
        ? {
            ...l,
            allergyFlag,
            allergyOtherText:
              allergyFlag === 'Other' ? allergyOtherText.trim() : undefined,
          }
        : l
    );

    const updatedSession: GuestSessionState = {
      ...this.state.guestSession,
      hasAnsweredAllergy: true,
      allergyFlag,
      allergyOtherText: allergyOtherText.trim(),
      cartLines: updatedCartLines,
    };

    this.state = {
      ...this.state,
      guestSession: updatedSession,
    };
    this.notify();
    return { ok: true, data: updatedSession };
  }

  public setGuestExcludedAllergens(
    excludedAllergens: Allergen[]
  ): CommandResult {
    this.state = {
      ...this.state,
      guestSession: {
        ...this.state.guestSession,
        excludedAllergens,
      },
    };
    this.notify();
    return { ok: true };
  }

  public setGuestCheckoutPrefs(
    prefs: Partial<
      Pick<
        GuestSessionState,
        | 'customerName'
        | 'customerPhone'
        | 'paymentChoice'
        | 'paymentMethod'
        | 'tipMode'
        | 'customTipCents'
        | 'simulateDecline'
      >
    >
  ): CommandResult {
    this.state = {
      ...this.state,
      guestSession: {
        ...this.state.guestSession,
        ...prefs,
      },
    };
    this.notify();
    return { ok: true };
  }

  public addGuestLine(input: AddLineInput): CommandResult<OrderLine> {
    const effectiveInput: AddLineInput = {
      ...input,
      allergyFlag:
        input.allergyFlag ?? this.state.guestSession.allergyFlag ?? 'None',
      allergyOtherText:
        input.allergyOtherText ?? this.state.guestSession.allergyOtherText,
    };

    const built = this.buildOrderLineFromInput(effectiveInput);
    if (!built.ok || !built.data) {
      return { ok: false, error: built.error };
    }

    const candidateLine: OrderLine = {
      ...built.data,
      addedByGuest: true,
    };

    const currentLines = this.state.guestSession.cartLines;
    const mergeIdx = currentLines.findIndex((l) =>
      canMergeOrderLines(l, candidateLine)
    );

    let nextLines: OrderLine[];
    let finalLine: OrderLine;

    if (mergeIdx >= 0) {
      const existing = currentLines[mergeIdx];
      finalLine = {
        ...existing,
        qty: existing.qty + candidateLine.qty,
      };
      nextLines = currentLines.map((l, idx) =>
        idx === mergeIdx ? finalLine : l
      );
    } else {
      finalLine = candidateLine;
      nextLines = [...currentLines, finalLine];
    }

    this.state = {
      ...this.state,
      guestSession: {
        ...this.state.guestSession,
        hasAnsweredAllergy:
          this.state.guestSession.hasAnsweredAllergy ||
          Boolean(input.allergyFlag),
        allergyFlag: effectiveInput.allergyFlag || 'None',
        allergyOtherText: effectiveInput.allergyOtherText || '',
        cartLines: nextLines,
      },
    };

    this.notify();
    return { ok: true, data: finalLine };
  }

  public updateGuestLine(
    lineId: OrderLineId,
    updates: Partial<AddLineInput>
  ): CommandResult<OrderLine> {
    const existing = this.state.guestSession.cartLines.find(
      (l) => l.id === lineId
    );
    if (!existing) return { ok: false, error: 'Cart item not found.' };

    const mergedInput: AddLineInput = {
      productId: updates.productId ?? existing.productId,
      qty: updates.qty ?? existing.qty,
      selectedOptionIds:
        updates.selectedOptionIds ??
        existing.selectedOptions.map((o) => o.optionId),
      note: updates.note !== undefined ? updates.note : existing.note,
      allergyFlag: updates.allergyFlag ?? existing.allergyFlag,
      allergyOtherText:
        updates.allergyOtherText !== undefined
          ? updates.allergyOtherText
          : existing.allergyOtherText,
    };

    const built = this.buildOrderLineFromInput(mergedInput, existing.id);
    if (!built.ok || !built.data) {
      return { ok: false, error: built.error };
    }

    const updatedLine: OrderLine = {
      ...built.data,
      addedByGuest: true,
    };

    this.state = {
      ...this.state,
      guestSession: {
        ...this.state.guestSession,
        cartLines: this.state.guestSession.cartLines.map((l) =>
          l.id === lineId ? updatedLine : l
        ),
      },
    };
    this.notify();
    return { ok: true, data: updatedLine };
  }

  public removeGuestLine(lineId: OrderLineId): CommandResult<OrderLine> {
    const idx = this.state.guestSession.cartLines.findIndex(
      (l) => l.id === lineId
    );
    if (idx < 0) return { ok: false, error: 'Cart item not found.' };
    const removed = this.state.guestSession.cartLines[idx];

    this.state = {
      ...this.state,
      guestSession: {
        ...this.state.guestSession,
        cartLines: this.state.guestSession.cartLines.filter(
          (l) => l.id !== lineId
        ),
        lastRemovedLine: { line: removed, index: idx },
      },
    };
    this.notify();
    return { ok: true, data: removed };
  }

  public undoRemoveGuestLine(): CommandResult {
    const last = this.state.guestSession.lastRemovedLine;
    if (!last) return { ok: false, error: 'Nothing to restore.' };

    const nextLines = [...this.state.guestSession.cartLines];
    nextLines.splice(
      Math.min(last.index, nextLines.length),
      0,
      last.line
    );

    this.state = {
      ...this.state,
      guestSession: {
        ...this.state.guestSession,
        cartLines: nextLines,
        lastRemovedLine: undefined,
      },
    };
    this.notify();
    return { ok: true };
  }

  public setPickupSlot(slotId: string): CommandResult {
    const slots = selectPickupSlots(this.state);
    const chosen = slots.find((s) => s.id === slotId);
    if (!chosen) {
      return { ok: false, error: 'Invalid pickup time slot.' };
    }
    if (chosen.isFull) {
      const nextAvailable = slots.find((s) => !s.isFull && s.id !== slotId);
      return {
        ok: false,
        error: `Slot ${chosen.label.replace(
          ' (Full)',
          ''
        )} just filled up. Next open slot: ${
          nextAvailable?.label || 'As soon as ready'
        }.`,
      };
    }

    this.state = {
      ...this.state,
      guestSession: {
        ...this.state.guestSession,
        selectedPickupSlotId: slotId,
      },
    };

    this.emitEvent({
      type: 'PickupSlotReserved',
      summary: `Selected pickup time: ${chosen.label}`,
      surfaceOrigin: 'CUSTOMER',
      crossSurfaceEffect: 'Takeaway pickup slot reserved',
    });

    this.notify();
    return { ok: true };
  }

  public placeCustomerOrder(input?: {
    type?: OrderType;
    tableId?: TableId;
    customerName?: string;
    customerPhone?: string;
    lines?: AddLineInput[];
    notes?: string;
    payImmediately?: boolean;
    paymentChoice?: 'PAY_NOW' | 'PAY_AT_COUNTER';
    paymentMethod?: 'CARD' | 'WALLET';
    tipCents?: Cents;
    pickupSlotId?: string;
    submissionKey?: string;
    simulateDecline?: boolean;
    enforceAntiSpam?: boolean;
  }): CommandResult<Order> {
    const guest = this.state.guestSession;

    // 1. Idempotency check by submissionKey
    if (
      input?.submissionKey &&
      guest.lastSubmissionKey === input.submissionKey &&
      guest.sessionOrderIds.length > 0
    ) {
      const lastId = guest.sessionOrderIds[0];
      const existingOrd = this.state.orders.find((o) => o.id === lastId);
      if (existingOrd) {
        return { ok: true, data: existingOrd };
      }
    }

    const usingSessionCart = !input?.lines;
    const type: OrderType =
      input?.type ?? (guest.mode === 'TAKEAWAY' ? 'TAKE_AWAY' : 'DINE_IN');
    const tableId: TableId | undefined =
      type === 'DINE_IN' ? input?.tableId ?? guest.tableId : undefined;
    const rawName = (
      input?.customerName !== undefined
        ? input.customerName
        : guest.customerName
    ).trim();
    const rawPhone = (
      input?.customerPhone !== undefined
        ? input.customerPhone
        : guest.customerPhone
    ).trim();

    if (type === 'TAKE_AWAY' && !rawName) {
      return {
        ok: false,
        error: 'Please enter your first name for takeaway pickup.',
      };
    }

    if (rawPhone && !/^[+\d\s()-]{7,20}$/.test(rawPhone)) {
      return {
        ok: false,
        error: 'Enter a valid phone number (7–20 digits) or leave it blank.',
      };
    }

    if (type === 'DINE_IN' && !tableId) {
      return {
        ok: false,
        error: 'Missing table assignment for QR table order.',
      };
    }

    // Validate table token & opening hours when placing a QR table order from guest flow
    if (type === 'DINE_IN' && tableId && usingSessionCart) {
      const tokenCheck = resolveTableTokenPure(
        tableId,
        this.state.tables,
        this.state.now,
        this.state.config.customerQr
      );
      if (!tokenCheck.valid) {
        return {
          ok: false,
          error:
            tokenCheck.message ||
            "This table link isn't active. Ask a team member for help.",
        };
      }
    }

    // 2. Anti-spam evaluation (max 3 unpaid QR orders per table + 20s cooldown)
    const shouldCheckAntiSpam =
      input?.enforceAntiSpam !== undefined
        ? input.enforceAntiSpam
        : usingSessionCart || Boolean(tableId);

    if (shouldCheckAntiSpam) {
      const antiSpam = evaluateQrAntiSpam(
        tableId,
        this.state.orders,
        (ordId) => selectOrderTotals(this.state, ordId).remainingDueCents,
        usingSessionCart ? guest.lastSubmittedAt : undefined,
        this.state.now,
        this.state.config.customerQr
      );
      if (!antiSpam.allowed) {
        return {
          ok: false,
          error: antiSpam.message || 'Please wait before placing another order.',
        };
      }
    }

    // 3. Validate takeaway pickup slot capacity
    const pickupSlotId =
      type === 'TAKE_AWAY'
        ? input?.pickupSlotId ?? guest.selectedPickupSlotId ?? 'ASAP'
        : undefined;
    let pickupSlotLabel: string | undefined;

    if (type === 'TAKE_AWAY' && pickupSlotId) {
      const slots = selectPickupSlots(this.state);
      const chosenSlot = slots.find((s) => s.id === pickupSlotId);
      if (chosenSlot?.isFull) {
        const nextOpen = slots.find((s) => !s.isFull);
        return {
          ok: false,
          error: `Pickup slot ${chosenSlot.label.replace(
            ' (Full)',
            ''
          )} just filled up. Please choose ${
            nextOpen?.label || 'As soon as ready'
          }.`,
        };
      }
      pickupSlotLabel = chosenSlot?.label;
    }

    // 4. Build or validate lines
    let builtLines: OrderLine[] = [];
    if (input?.lines) {
      if (input.lines.length === 0) {
        return { ok: false, error: 'Add at least one item to your order.' };
      }
      for (const lineInput of input.lines) {
        const built = this.buildOrderLineFromInput(lineInput);
        if (!built.ok || !built.data) {
          return { ok: false, error: built.error };
        }
        builtLines.push({
          ...built.data,
          addedByGuest: true,
          guestName: rawName || undefined,
        });
      }
    } else {
      if (guest.cartLines.length === 0) {
        return { ok: false, error: 'Your cart is empty. Add an item first.' };
      }
      // Re-verify live availability of every cart line at submit time
      for (const line of guest.cartLines) {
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
          this.state,
          line.productId,
          sizeName,
          line.selectedOptions.map((o) => o.optionId)
        );
        if (
          avail.status === 'UNAVAILABLE' ||
          avail.status === 'PAUSED' ||
          avail.servingsRemaining < line.qty
        ) {
          return {
            ok: false,
            error: `${line.snapshotName} is no longer available (${
              avail.reason || 'Out of stock'
            }). Remove or swap it in your cart to continue.`,
          };
        }
        builtLines.push({
          ...line,
          addedByGuest: true,
          guestName: rawName || undefined,
        });
      }
    }

    // 5. Payment choice & simulated decline check BEFORE mutating orders so cart is preserved on decline
    const paymentChoice: 'PAY_NOW' | 'PAY_AT_COUNTER' =
      input?.paymentChoice ??
      (input?.payImmediately !== undefined
        ? input.payImmediately
          ? 'PAY_NOW'
          : 'PAY_AT_COUNTER'
        : guest.paymentChoice);

    const simulateDecline =
      input?.simulateDecline ?? (usingSessionCart ? guest.simulateDecline : false);

    if (paymentChoice === 'PAY_NOW' && simulateDecline) {
      return {
        ok: false,
        error:
          'Payment was declined by the card reader (simulated decline). Your cart is saved — retry or switch to Pay at the counter.',
      };
    }

    const tableLabel = tableId
      ? this.state.tables.find((t) => t.id === tableId)?.label || 'Table'
      : undefined;
    const displayCustomerName =
      rawName || (tableLabel ? `Guest at ${tableLabel}` : 'Guest');

    // 6. Check if the table already has an open check (Same-Table Rule: all orders on one table join one check!)
    const existingTableCheck =
      type === 'DINE_IN' && tableId
        ? selectTableOpenCheck(this.state, tableId)
        : null;
    const primaryOpenCheck = existingTableCheck?.primaryOrder || null;

    if (primaryOpenCheck) {
      // Create a virtual QR order ID for merge tracking, add the new lines directly to the table's open check,
      // dispatch station tickets for the new lines, and deplete inventory!
      const mergedSubOrderId = asId<OrderId>(
        `ord-qr-${this.state.nextOrderNumber}`
      );
      this.state = {
        ...this.state,
        nextOrderNumber: this.state.nextOrderNumber + 1,
      };

      const linesAsDraft: OrderLine[] = builtLines.map((l) => ({
        ...l,
        status: 'DRAFT',
        isFollowUpAddition: true,
        addedByGuest: true,
        guestName: displayCustomerName,
      }));

      const updatedPrimaryWithDrafts: Order = {
        ...primaryOpenCheck,
        lines: [...primaryOpenCheck.lines, ...linesAsDraft],
        notes: [primaryOpenCheck.notes, input?.notes]
          .filter(Boolean)
          .join(' · '),
        mergedFromIds: [
          ...(primaryOpenCheck.mergedFromIds || []),
          mergedSubOrderId,
        ],
        isUnpaidQrOrder:
          paymentChoice === 'PAY_AT_COUNTER' ||
          Boolean(primaryOpenCheck.isUnpaidQrOrder),
        paymentTiming: paymentChoice,
      };

      this.state = {
        ...this.state,
        orders: this.state.orders.map((o) =>
          o.id === primaryOpenCheck.id ? updatedPrimaryWithDrafts : o
        ),
      };

      const sentRes = this.sendToStations(primaryOpenCheck.id);
      if (!sentRes.ok || !sentRes.data) {
        return sentRes;
      }

      if (paymentChoice === 'PAY_NOW') {
        // Pay only the newly added lines' subtotal + tax + tip
        const newLinesSubtotal = linesAsDraft.reduce(
          (s, l) => s + l.unitPriceCents * l.qty,
          0
        );
        const newLinesTax = Math.round(
          (newLinesSubtotal * this.state.config.defaultTaxRateBasisPoints) /
            10000
        );
        const newPrincipal = newLinesSubtotal + newLinesTax;
        const tipCents =
          input?.tipCents !== undefined
            ? input.tipCents
            : guest.tipMode === '10'
            ? calculateTipFromPercentage(newPrincipal, 10)
            : guest.tipMode === '15'
            ? calculateTipFromPercentage(newPrincipal, 15)
            : guest.tipMode === '20'
            ? calculateTipFromPercentage(newPrincipal, 20)
            : guest.tipMode === 'CUSTOM'
            ? guest.customTipCents
            : 0;

        this.takePayment({
          orderId: primaryOpenCheck.id,
          method: input?.paymentMethod || guest.paymentMethod || 'CARD',
          amountCents: newPrincipal,
          tipCents,
          idempotencyKey:
            input?.submissionKey ||
            `qr-merge-pay-${primaryOpenCheck.id}-${this.state.now}`,
          payerLabel: `${displayCustomerName} (QR)`,
        });

        this.emitEvent({
          type: 'PaymentTakenByGuest',
          summary: `${displayCustomerName} paid $${(
            (newPrincipal + tipCents) /
            100
          ).toFixed(2)} via QR on ${tableLabel}`,
          surfaceOrigin: 'CUSTOMER',
          crossSurfaceEffect:
            'Revenue & tip booked to active shift · Table check balance reduced',
          orderId: primaryOpenCheck.id,
          tableId,
        });
      } else {
        this.emitEvent({
          type: 'UnpaidOrderMarked',
          summary: `QR items added to ${tableLabel} check #${primaryOpenCheck.orderNumber} (Pay at counter)`,
          surfaceOrigin: 'CUSTOMER',
          crossSurfaceEffect:
            'Cashier POS shows "Collect payment" on open table check',
          orderId: primaryOpenCheck.id,
          tableId,
        });
      }

      this.emitEvent({
        type: 'CheckMerged',
        summary: `Guest QR order merged into ${tableLabel} check #${primaryOpenCheck.orderNumber}`,
        surfaceOrigin: 'CUSTOMER',
        crossSurfaceEffect:
          'POS check displays "Added by guest" lines · KDS receives linked station ticket',
        orderId: primaryOpenCheck.id,
        tableId,
      });

      this.emitEvent({
        type: 'OrdersMerged',
        summary: `Merged guest QR order into ${tableLabel} check #${primaryOpenCheck.orderNumber}`,
        surfaceOrigin: 'CUSTOMER',
        crossSurfaceEffect:
          'Combined on one table check · Guest sees "Added to your table\'s check"',
        orderId: primaryOpenCheck.id,
        tableId,
      });

      this.emitEvent({
        type: 'GuestOrderPlaced',
        summary: `Guest placed QR order at ${tableLabel} (joined check #${primaryOpenCheck.orderNumber})`,
        surfaceOrigin: 'CUSTOMER',
        crossSurfaceEffect:
          'Dispatched immediately to KDS · Live wait estimate updated',
        orderId: primaryOpenCheck.id,
        tableId,
      });

      const finalOrder = this.state.orders.find(
        (o) => o.id === primaryOpenCheck.id
      )!;

      this.state = {
        ...this.state,
        guestSession: {
          ...this.state.guestSession,
          cartLines: usingSessionCart ? [] : this.state.guestSession.cartLines,
          lastSubmittedAt: usingSessionCart
            ? this.state.now
            : this.state.guestSession.lastSubmittedAt,
          lastMergedIntoOrderId: finalOrder.id,
          lastSubmissionKey: input?.submissionKey,
          sessionOrderIds: [
            finalOrder.id,
            ...this.state.guestSession.sessionOrderIds.filter(
              (id) => id !== finalOrder.id
            ),
          ],
        },
      };

      this.syncRushAndAutoResume();
      this.notify();
      return { ok: true, data: finalOrder };
    }

    // 7. New standalone QR or Takeaway order
    const newOrderId = asId<OrderId>(`ord-${this.state.nextOrderNumber}`);
    const newOrder: Order = {
      id: newOrderId,
      orderNumber: this.state.nextOrderNumber,
      source: tableId ? 'QR' : 'TAKEAWAY',
      type,
      tableId,
      customerName: displayCustomerName,
      customerPhone: rawPhone || undefined,
      status: 'OPEN',
      lines: builtLines.map((l) => ({
        ...l,
        status: 'DRAFT',
        addedByGuest: true,
        guestName: displayCustomerName,
      })),
      notes: (input?.notes || '').trim(),
      createdAt: this.state.now,
      paymentTiming: paymentChoice,
      isUnpaidQrOrder: paymentChoice === 'PAY_AT_COUNTER',
      guestSessionId: guest.sessionId,
      pickupSlotId,
      pickupSlotLabel,
    };

    this.state = {
      ...this.state,
      orders: [newOrder, ...this.state.orders],
      nextOrderNumber: this.state.nextOrderNumber + 1,
    };

    const sendRes = this.sendToStations(newOrderId);
    if (!sendRes.ok || !sendRes.data) {
      return sendRes;
    }

    if (paymentChoice === 'PAY_NOW') {
      const totals = selectOrderTotals(this.state, newOrderId);
      const tipCents =
        input?.tipCents !== undefined
          ? input.tipCents
          : input?.payImmediately
          ? Math.round(totals.subtotalCents * 0.15)
          : guest.tipMode === '10'
          ? calculateTipFromPercentage(totals.remainingDueCents, 10)
          : guest.tipMode === '15'
          ? calculateTipFromPercentage(totals.remainingDueCents, 15)
          : guest.tipMode === '20'
          ? calculateTipFromPercentage(totals.remainingDueCents, 20)
          : guest.tipMode === 'CUSTOM'
          ? guest.customTipCents
          : 0;

      this.takePayment({
        orderId: newOrderId,
        method: input?.paymentMethod || guest.paymentMethod || 'WALLET',
        amountCents: totals.remainingDueCents,
        tipCents,
        idempotencyKey: input?.submissionKey || `qr-pay-${newOrderId}`,
        payerLabel: displayCustomerName,
      });

      this.state = {
        ...this.state,
        orders: this.state.orders.map((o) =>
          o.id === newOrderId ? { ...o, isUnpaidQrOrder: false } : o
        ),
      };

      this.emitEvent({
        type: 'PaymentTakenByGuest',
        summary: `${displayCustomerName} paid Order #${newOrder.orderNumber} via ${
          input?.paymentMethod || guest.paymentMethod || 'WALLET'
        }`,
        surfaceOrigin: 'CUSTOMER',
        crossSurfaceEffect:
          'Revenue & tip booked to active shift · Order marked Paid on POS',
        orderId: newOrderId,
        tableId,
      });
    } else {
      this.emitEvent({
        type: 'UnpaidOrderMarked',
        summary: `Order #${newOrder.orderNumber} marked "Unpaid, pay at counter"`,
        surfaceOrigin: 'CUSTOMER',
        crossSurfaceEffect:
          'Cashier POS Open Orders displays "Collect payment" action',
        orderId: newOrderId,
        tableId,
      });
    }

    this.emitEvent({
      type: 'GuestOrderPlaced',
      summary: `Guest placed ${
        tableId ? `QR Order #${newOrder.orderNumber} (${tableLabel})` : `Takeaway Order #${newOrder.orderNumber}`
      }`,
      surfaceOrigin: 'CUSTOMER',
      crossSurfaceEffect:
        'Live on POS Open Orders & Barista KDS with QR marker · Wait estimate updated',
      orderId: newOrderId,
      tableId,
    });

    const finalOrder = this.state.orders.find((o) => o.id === newOrderId)!;

    this.state = {
      ...this.state,
      guestSession: {
        ...this.state.guestSession,
        cartLines: usingSessionCart ? [] : this.state.guestSession.cartLines,
        lastSubmittedAt: this.state.now,
        lastMergedIntoOrderId: undefined,
        lastSubmissionKey: input?.submissionKey,
        sessionOrderIds: [
          finalOrder.id,
          ...this.state.guestSession.sessionOrderIds.filter(
            (id) => id !== finalOrder.id
          ),
        ],
      },
    };

    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true, data: finalOrder };
  }

  public payCheckBalance(input: {
    tableId?: TableId;
    orderId?: OrderId;
    method: 'CARD' | 'WALLET';
    tipCents: Cents;
    idempotencyKey: string;
    simulateDecline?: boolean;
  }): CommandResult<{ paidOrderIds: OrderId[]; totalPaidCents: Cents }> {
    if (input.simulateDecline) {
      return {
        ok: false,
        error:
          'Card payment was declined (simulated decline). Your check remains open — retry or pay at the counter.',
      };
    }

    let targetOrders: Order[] = [];
    if (input.tableId) {
      const check = selectTableOpenCheck(this.state, input.tableId);
      targetOrders = check ? check.openOrders : [];
    } else if (input.orderId) {
      const ord = this.state.orders.find((o) => o.id === input.orderId);
      if (ord) targetOrders = [ord];
    }

    const unpaidOrders = targetOrders.filter(
      (o) => selectOrderTotals(this.state, o.id).remainingDueCents > 0
    );

    if (unpaidOrders.length === 0) {
      return {
        ok: true,
        data: { paidOrderIds: [], totalPaidCents: 0 },
      };
    }

    let totalPaidCents = 0;
    const paidOrderIds: OrderId[] = [];

    unpaidOrders.forEach((ord, idx) => {
      const due = selectOrderTotals(this.state, ord.id).remainingDueCents;
      const tipForLeg = idx === 0 ? Math.max(0, input.tipCents) : 0;
      const res = this.takePayment({
        orderId: ord.id,
        method: input.method,
        amountCents: due,
        tipCents: tipForLeg,
        idempotencyKey: `${input.idempotencyKey}-${ord.id}`,
        payerLabel: 'Guest mobile check settlement',
      });
      if (res.ok) {
        totalPaidCents += due + tipForLeg;
        paidOrderIds.push(ord.id);
      }
    });

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) =>
        paidOrderIds.includes(o.id) ? { ...o, isUnpaidQrOrder: false } : o
      ),
    };

    this.emitEvent({
      type: 'PaymentTakenByGuest',
      summary: `Guest settled check balance ($${(totalPaidCents / 100).toFixed(
        2
      )}) via ${input.method}`,
      surfaceOrigin: 'CUSTOMER',
      crossSurfaceEffect:
        'Shift revenue & tip updated · Table check marked Paid on POS',
      orderId: paidOrderIds[0],
      tableId: input.tableId,
    });

    this.notify();
    return {
      ok: true,
      data: { paidOrderIds, totalPaidCents },
    };
  }

  public markUnpaidCollected(input: {
    orderId: OrderId;
    method?: PaymentMethod;
    tipCents?: Cents;
  }): CommandResult<Order> {
    const order = this.state.orders.find((o) => o.id === input.orderId);
    if (!order) return { ok: false, error: 'Order not found.' };

    const totals = selectOrderTotals(this.state, order.id);
    if (totals.remainingDueCents > 0) {
      const payRes = this.takePayment({
        orderId: order.id,
        method: input.method || 'CARD',
        amountCents: totals.remainingDueCents,
        tipCents: input.tipCents || 0,
        idempotencyKey: `collect-counter-${order.id}-${this.state.now}`,
        payerLabel: 'Counter payment collected',
      });
      if (!payRes.ok) return { ok: false, error: payRes.error };
    }

    const updatedOrder: Order = {
      ...this.state.orders.find((o) => o.id === input.orderId)!,
      isUnpaidQrOrder: false,
    };

    this.state = {
      ...this.state,
      orders: this.state.orders.map((o) =>
        o.id === order.id ? updatedOrder : o
      ),
    };

    this.emitEvent({
      type: 'PaymentTaken',
      summary: `Cashier collected counter payment for QR Order #${order.orderNumber}`,
      surfaceOrigin: 'POS',
      crossSurfaceEffect:
        'Guest live status screen flipped to Paid · Receipt unlocked on guest phone',
      orderId: order.id,
      tableId: order.tableId,
    });

    this.notify();
    return { ok: true, data: updatedOrder };
  }

  public requestStaff(
    tableId: TableId,
    reason = 'Guest requested assistance'
  ): CommandResult<{ cooldownSeconds: number }> {
    const table = this.state.tables.find((t) => t.id === tableId);
    if (!table) return { ok: false, error: 'Table not found.' };

    const lastSent =
      this.state.guestSession.staffRequestLastSentAtByTable[tableId];
    const cooldown =
      this.state.config.customerQr.staffRequestCooldownSeconds;

    if (lastSent !== undefined) {
      const elapsedSec = Math.floor((this.state.now - lastSent) / 1000);
      if (elapsedSec >= 0 && elapsedSec < cooldown) {
        const remaining = cooldown - elapsedSec;
        return {
          ok: false,
          error: `A team member has already been notified (${remaining}s cooldown remaining).`,
        };
      }
    }

    this.state = {
      ...this.state,
      guestSession: {
        ...this.state.guestSession,
        staffRequestLastSentAtByTable: {
          ...this.state.guestSession.staffRequestLastSentAtByTable,
          [tableId]: this.state.now,
        },
      },
    };

    this.addNotification({
      targetRole: 'CASHIER',
      title: `${table.label} requested a team member`,
      body: `${table.label} (${table.zone}) · ${reason}`,
      severity: 'info',
      tableId: table.id,
    });

    this.emitEvent({
      type: 'StaffRequested',
      summary: `${table.label} tapped "Call a team member"`,
      surfaceOrigin: 'CUSTOMER',
      crossSurfaceEffect: `Notification raised on Cashier POS for ${table.label}`,
      tableId: table.id,
    });

    this.notify();
    return { ok: true, data: { cooldownSeconds: cooldown } };
  }

  public reorderFromSession(pastOrderId: OrderId): CommandResult<OrderLine[]> {
    const pastOrder = this.state.orders.find((o) => o.id === pastOrderId);
    if (!pastOrder) return { ok: false, error: 'Previous order not found.' };

    const copiedLines: OrderLine[] = pastOrder.lines
      .filter((l) => l.status !== 'REMOVED')
      .map((l, idx) => ({
        ...l,
        id: asId<OrderLineId>(
          `line-reorder-${this.state.now}-${idx}-${this.eventCounter++}`
        ),
        status: 'DRAFT',
        completedOnKds: false,
        completedAt: undefined,
        remakeCount: undefined,
        remakeReason: undefined,
        addedByGuest: true,
      }));

    if (copiedLines.length === 0) {
      return { ok: false, error: 'No active items found to reorder.' };
    }

    this.state = {
      ...this.state,
      guestSession: {
        ...this.state.guestSession,
        cartLines: copiedLines,
      },
    };

    this.notify();
    return { ok: true, data: copiedLines };
  }

  public runRushScenario(): CommandResult {
    // Sets playback speed to 5x and injects multi-drink morning rush orders so the Bar queue enters RUSH (8+ drinks / 4+ tickets per barista)
    this.setPlaybackSpeed(5);

    const rushOrders: {
      name: string;
      lines: AddLineInput[];
    }[] = [
      {
        name: 'Rush · Priya',
        lines: [
          {
            productId: asId<ProductId>('prod-latte'),
            qty: 2,
            selectedOptionIds: [
              asId<ModifierOptionId>('opt-size-large'),
              asId<ModifierOptionId>('opt-milk-whole'),
            ],
          },
          {
            productId: asId<ProductId>('prod-cold-brew'),
            qty: 2,
            selectedOptionIds: [asId<ModifierOptionId>('opt-size-large')],
          },
        ],
      },
      {
        name: 'Rush · Daniel',
        lines: [
          {
            productId: asId<ProductId>('prod-flat-white'),
            qty: 2,
            selectedOptionIds: [
              asId<ModifierOptionId>('opt-size-medium'),
              asId<ModifierOptionId>('opt-milk-whole'),
            ],
          },
          {
            productId: asId<ProductId>('prod-cold-brew'),
            qty: 1,
            selectedOptionIds: [asId<ModifierOptionId>('opt-size-medium')],
          },
        ],
      },
      {
        name: 'Rush · Elena',
        lines: [
          {
            productId: asId<ProductId>('prod-cappuccino'),
            qty: 2,
            selectedOptionIds: [
              asId<ModifierOptionId>('opt-size-medium'),
              asId<ModifierOptionId>('opt-milk-whole'),
            ],
          },
        ],
      },
    ];

    for (const ro of rushOrders) {
      this.placeCustomerOrder({
        type: 'TAKE_AWAY',
        customerName: ro.name,
        lines: ro.lines,
        payImmediately: true,
        enforceAntiSpam: false,
      });
    }

    this.syncRushAndAutoResume();
    const est = selectLiveWaitEstimate(this.state, false);

    this.addNotification({
      targetRole: 'MANAGER',
      title: 'Morning rush surge detected',
      body: `${est.reason} (${est.formattedRange}). Pause Cold brew for 15 min?`,
      severity: 'warn',
      suggestedActionLabel: 'Pause Cold brew',
      suggestedActionProductId: asId<ProductId>('prod-cold-brew'),
    });

    this.emitEvent({
      type: 'RushDetected',
      summary: `Morning rush surge: ${est.reason} · Wait estimate climbed to ${est.formattedRange}`,
      surfaceOrigin: 'SYSTEM',
      crossSurfaceEffect:
        'KDS switched to Compact mode · Pause suggestion active on KDS & Manager',
    });

    this.notify();
    return { ok: true };
  }

  // --- Phase 5: Manager Admin Commands ---

  public upsertProduct(input: {
    id?: ProductId;
    name: string;
    slug?: string;
    categoryId: CategoryId;
    description?: string;
    basePriceCents: Cents;
    station: StationCode;
    prepSeconds: number;
    allergens: Allergen[];
    artKey: string;
    isActive: boolean;
    aliases?: string[];
    defaultTemperature?: 'Hot' | 'Iced';
    modifierLinks?: {
      groupId: ModifierGroupId;
      requiredOverride?: boolean;
      defaultOptionId?: ModifierOptionId;
    }[];
    recipeLines?: RecipeLine[];
  }): CommandResult<Product> {
    const cleanName = (input.name || '').trim();
    if (!cleanName) {
      return { ok: false, error: 'Product name is required.' };
    }
    if (input.basePriceCents <= 0) {
      return {
        ok: false,
        error: 'Product price must be greater than $0.00.',
      };
    }
    if (input.prepSeconds < 5 || input.prepSeconds > 1800) {
      return {
        ok: false,
        error: 'Prep time must be between 5 and 1800 seconds.',
      };
    }

    const rawSlug = (input.slug || cleanName)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    if (!rawSlug) {
      return { ok: false, error: 'Product slug is required.' };
    }

    const duplicateSlug = this.state.products.find(
      (p) => p.slug === rawSlug && p.id !== input.id
    );
    if (duplicateSlug) {
      return {
        ok: false,
        error: `Slug "${rawSlug}" is already used by ${duplicateSlug.name}.`,
      };
    }

    if (input.recipeLines) {
      const recipeVal = validateRecipeLines(
        input.recipeLines,
        this.state.ingredients
      );
      if (!recipeVal.valid) {
        return { ok: false, error: recipeVal.error };
      }
    }

    const existing = input.id
      ? this.state.products.find((p) => p.id === input.id)
      : undefined;

    const productId =
      existing?.id || asId<ProductId>(`prod-${rawSlug}-${this.eventCounter++}`);

    const nextProduct: Product = {
      id: productId,
      name: cleanName,
      slug: rawSlug,
      description: input.description?.trim() || existing?.description,
      categoryId: input.categoryId,
      basePriceCents: Math.round(input.basePriceCents),
      station: input.station,
      prepSeconds: Math.round(input.prepSeconds),
      isActive: input.isActive,
      isArchived: existing?.isArchived || false,
      pausedReason: existing?.pausedReason,
      pausedUntil: existing?.pausedUntil,
      pausedByRushSuggestion: existing?.pausedByRushSuggestion,
      allergens: input.allergens,
      artKey: input.artKey || existing?.artKey || 'latte',
      aliases:
        input.aliases ??
        existing?.aliases ??
        [cleanName.toLowerCase()],
      defaultTemperature:
        input.defaultTemperature ?? existing?.defaultTemperature ?? 'Hot',
    };

    const nextProducts = existing
      ? this.state.products.map((p) => (p.id === productId ? nextProduct : p))
      : [...this.state.products, nextProduct];

    let nextLinks = this.state.productModifierLinks;
    if (input.modifierLinks) {
      nextLinks = [
        ...this.state.productModifierLinks.filter(
          (l) => l.productId !== productId
        ),
        ...input.modifierLinks.map((ml) => ({
          productId,
          groupId: ml.groupId,
          requiredOverride: ml.requiredOverride,
          defaultOptionId: ml.defaultOptionId,
        })),
      ];
    }

    let nextRecipes = this.state.recipes;
    if (input.recipeLines) {
      const existingRec = this.state.recipes.find(
        (r) => r.productId === productId
      );
      if (existingRec) {
        nextRecipes = this.state.recipes.map((r) =>
          r.productId === productId ? { ...r, lines: input.recipeLines! } : r
        );
      } else {
        nextRecipes = [
          ...this.state.recipes,
          {
            id: `rec-${productId}`,
            productId,
            size: 'Medium',
            lines: input.recipeLines,
          },
        ];
      }
    } else if (!existing) {
      // Ensure new product has a default recipe if none supplied
      nextRecipes = [
        ...this.state.recipes,
        {
          id: `rec-${productId}`,
          productId,
          size: 'Standard',
          lines: [
            {
              ingredientId: asId<IngredientId>('ing-espresso-beans'),
              quantity: 18,
            },
          ],
        },
      ];
    }

    this.state = {
      ...this.state,
      products: nextProducts,
      productModifierLinks: nextLinks,
      recipes: nextRecipes,
    };

    if (existing && existing.basePriceCents !== nextProduct.basePriceCents) {
      this.addAuditEntry({
        actionType: 'PRICE_CHANGE',
        targetLabel: nextProduct.name,
        beforeValue: `$${(existing.basePriceCents / 100).toFixed(2)}`,
        afterValue: `$${(nextProduct.basePriceCents / 100).toFixed(2)}`,
        note: 'Product editor price update (new orders only)',
      });
      this.emitEvent({
        type: 'PriceChanged',
        summary: `Price updated for ${nextProduct.name}: $${(
          existing.basePriceCents / 100
        ).toFixed(2)} → $${(nextProduct.basePriceCents / 100).toFixed(2)}`,
        surfaceOrigin: 'ADMIN',
        crossSurfaceEffect:
          'New orders on POS & QR menu use updated price · Existing open orders keep snapshotted line prices',
        productId,
      });
    } else {
      this.addAuditEntry({
        actionType: 'PRODUCT_UPDATED',
        targetLabel: nextProduct.name,
        beforeValue: existing
          ? `${existing.name} ($${(existing.basePriceCents / 100).toFixed(
              2
            )}, ${existing.station})`
          : 'New product',
        afterValue: `${nextProduct.name} ($${(
          nextProduct.basePriceCents / 100
        ).toFixed(2)}, ${nextProduct.station})`,
      });
    }

    this.emitEvent({
      type: 'ProductUpdated',
      summary: `${existing ? 'Updated' : 'Created'} product: ${nextProduct.name}`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect:
        'Live across Cashier POS, Barista KDS routing, and Customer QR menu',
      productId,
    });

    this.notify();
    return { ok: true, data: nextProduct };
  }

  public setProductActive(
    productId: ProductId,
    isActive: boolean
  ): CommandResult {
    return this.toggleProductActive(productId, isActive);
  }

  public archiveProduct(productId: ProductId): CommandResult {
    const prod = this.state.products.find((p) => p.id === productId);
    if (!prod) return { ok: false, error: 'Product not found.' };

    // Soft-archive: never hard-delete products referenced by historical orders
    this.state = {
      ...this.state,
      products: this.state.products.map((p) =>
        p.id === productId ? { ...p, isArchived: true, isActive: false } : p
      ),
    };

    this.addAuditEntry({
      actionType: 'PRODUCT_ARCHIVED',
      targetLabel: prod.name,
      beforeValue: 'Active in menu',
      afterValue: 'Archived (historical order snapshots preserved)',
    });

    this.emitEvent({
      type: 'ProductArchived',
      summary: `Archived product: ${prod.name}`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect:
        'Hidden from POS & Customer QR menu · Historical order records intact',
      productId,
    });

    this.notify();
    return { ok: true };
  }

  public unarchiveProduct(productId: ProductId): CommandResult {
    const prod = this.state.products.find((p) => p.id === productId);
    if (!prod) return { ok: false, error: 'Product not found.' };

    this.state = {
      ...this.state,
      products: this.state.products.map((p) =>
        p.id === productId ? { ...p, isArchived: false, isActive: true } : p
      ),
    };

    this.emitEvent({
      type: 'ProductUpdated',
      summary: `Restored archived product: ${prod.name}`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect: 'Product re-enabled on Cashier POS & Customer QR menu',
      productId,
    });

    this.notify();
    return { ok: true };
  }

  public duplicateProduct(productId: ProductId): CommandResult<Product> {
    const source = this.state.products.find((p) => p.id === productId);
    if (!source) return { ok: false, error: 'Product not found.' };

    const copyName = `${source.name} (Copy)`;
    const copySlug = `${source.slug}-copy-${this.eventCounter++}`;
    const links = this.state.productModifierLinks
      .filter((l) => l.productId === source.id)
      .map((l) => ({
        groupId: l.groupId,
        requiredOverride: l.requiredOverride,
        defaultOptionId: l.defaultOptionId,
      }));
    const rec = this.state.recipes.find((r) => r.productId === source.id);

    return this.upsertProduct({
      name: copyName,
      slug: copySlug,
      categoryId: source.categoryId,
      description: source.description,
      basePriceCents: source.basePriceCents,
      station: source.station,
      prepSeconds: source.prepSeconds,
      allergens: [...source.allergens],
      artKey: source.artKey,
      isActive: source.isActive,
      aliases: [...source.aliases],
      defaultTemperature: source.defaultTemperature,
      modifierLinks: links,
      recipeLines: rec ? rec.lines.map((l) => ({ ...l })) : undefined,
    });
  }

  public bulkUpdateProducts(input: {
    productIds: ProductId[];
    action:
      | { type: 'SET_ACTIVE'; isActive: boolean }
      | { type: 'CHANGE_CATEGORY'; categoryId: CategoryId }
      | { type: 'ADJUST_PRICE_PERCENT'; percentDelta: number }
      | { type: 'ADJUST_PRICE_CENTS'; centsDelta: Cents };
  }): CommandResult<{ updatedCount: number }> {
    if (!input.productIds || input.productIds.length === 0) {
      return { ok: false, error: 'Select at least one product.' };
    }
    const idSet = new Set(input.productIds);
    let updatedCount = 0;

    const nextProducts = this.state.products.map((p) => {
      if (!idSet.has(p.id)) return p;
      updatedCount++;
      if (input.action.type === 'SET_ACTIVE') {
        return { ...p, isActive: input.action.isActive };
      }
      if (input.action.type === 'CHANGE_CATEGORY') {
        return { ...p, categoryId: input.action.categoryId };
      }
      if (input.action.type === 'ADJUST_PRICE_PERCENT') {
        const factor = 1 + input.action.percentDelta / 100;
        const nextPrice = Math.max(50, Math.round(p.basePriceCents * factor));
        return { ...p, basePriceCents: nextPrice };
      }
      if (input.action.type === 'ADJUST_PRICE_CENTS') {
        const nextPrice = Math.max(
          50,
          Math.round(p.basePriceCents + input.action.centsDelta)
        );
        return { ...p, basePriceCents: nextPrice };
      }
      return p;
    });

    this.state = {
      ...this.state,
      products: nextProducts,
    };

    if (
      input.action.type === 'ADJUST_PRICE_PERCENT' ||
      input.action.type === 'ADJUST_PRICE_CENTS'
    ) {
      this.addAuditEntry({
        actionType: 'PRICE_CHANGE',
        targetLabel: `Bulk update (${updatedCount} products)`,
        beforeValue: 'Prior base prices',
        afterValue:
          input.action.type === 'ADJUST_PRICE_PERCENT'
            ? `${input.action.percentDelta >= 0 ? '+' : ''}${
                input.action.percentDelta
              }%`
            : `${input.action.centsDelta >= 0 ? '+' : '−'}$${(
                Math.abs(input.action.centsDelta) / 100
              ).toFixed(2)}`,
      });
      this.emitEvent({
        type: 'PriceChanged',
        summary: `Bulk price update applied to ${updatedCount} product(s)`,
        surfaceOrigin: 'ADMIN',
        crossSurfaceEffect:
          'New orders on POS & QR menu reflect updated prices · Open orders keep snapshotted prices',
      });
    } else {
      this.emitEvent({
        type: 'ProductUpdated',
        summary: `Bulk update applied to ${updatedCount} product(s)`,
        surfaceOrigin: 'ADMIN',
        crossSurfaceEffect: 'Menu updated across POS and Customer QR surfaces',
      });
    }

    this.notify();
    return { ok: true, data: { updatedCount } };
  }

  public upsertCategory(input: {
    id?: CategoryId;
    name: string;
    slug?: string;
    sortOrder?: number;
  }): CommandResult<Category> {
    const cleanName = (input.name || '').trim();
    if (!cleanName) return { ok: false, error: 'Category name is required.' };
    const slug = (input.slug || cleanName)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    const existing = input.id
      ? this.state.categories.find((c) => c.id === input.id)
      : undefined;

    const category: Category = {
      id: existing?.id || asId<CategoryId>(`cat-${slug}-${this.eventCounter++}`),
      name: cleanName,
      slug,
      sortOrder:
        input.sortOrder ??
        existing?.sortOrder ??
        this.state.categories.length + 1,
      isArchived: false,
    };

    this.state = {
      ...this.state,
      categories: existing
        ? this.state.categories.map((c) =>
            c.id === category.id ? category : c
          )
        : [...this.state.categories, category],
    };

    this.notify();
    return { ok: true, data: category };
  }

  public reorderCategories(orderedIds: CategoryId[]): CommandResult {
    const orderMap = new Map<CategoryId, number>();
    orderedIds.forEach((id, idx) => orderMap.set(id, idx + 1));

    this.state = {
      ...this.state,
      categories: this.state.categories
        .map((c) => ({
          ...c,
          sortOrder: orderMap.get(c.id) ?? c.sortOrder,
        }))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    };
    this.notify();
    return { ok: true };
  }

  public archiveCategory(
    categoryId: CategoryId,
    reassignToCategoryId?: CategoryId
  ): CommandResult {
    const cat = this.state.categories.find((c) => c.id === categoryId);
    if (!cat) return { ok: false, error: 'Category not found.' };

    const activeProductsInCat = this.state.products.filter(
      (p) => p.categoryId === categoryId && !p.isArchived
    );

    if (activeProductsInCat.length > 0 && !reassignToCategoryId) {
      return {
        ok: false,
        error: `Cannot archive "${cat.name}" while ${activeProductsInCat.length} active product(s) are assigned to it. Choose a destination category to reassign them first.`,
      };
    }

    const nextProducts = reassignToCategoryId
      ? this.state.products.map((p) =>
          p.categoryId === categoryId
            ? { ...p, categoryId: reassignToCategoryId }
            : p
        )
      : this.state.products;

    this.state = {
      ...this.state,
      products: nextProducts,
      categories: this.state.categories.map((c) =>
        c.id === categoryId ? { ...c, isArchived: true } : c
      ),
    };

    this.notify();
    return { ok: true };
  }

  public upsertModifierGroup(input: {
    id?: ModifierGroupId;
    code: ModifierGroupCode;
    name: string;
    required: boolean;
    minChoices: number;
    maxChoices: number;
  }): CommandResult<ModifierGroup> {
    const cleanName = (input.name || '').trim();
    if (!cleanName) return { ok: false, error: 'Group name is required.' };

    const existing = input.id
      ? this.state.modifierGroups.find((g) => g.id === input.id)
      : undefined;

    const group: ModifierGroup = {
      id:
        existing?.id ||
        asId<ModifierGroupId>(
          `grp-${input.code.toLowerCase()}-${this.eventCounter++}`
        ),
      code: input.code,
      name: cleanName,
      required: input.required,
      minChoices: Math.max(0, input.minChoices),
      maxChoices: Math.max(1, input.maxChoices),
    };

    this.state = {
      ...this.state,
      modifierGroups: existing
        ? this.state.modifierGroups.map((g) => (g.id === group.id ? group : g))
        : [...this.state.modifierGroups, group],
    };
    this.notify();
    return { ok: true, data: group };
  }

  public upsertModifierOption(input: {
    id?: ModifierOptionId;
    groupId: ModifierGroupId;
    groupCode: ModifierGroupCode;
    name: string;
    shortLabel: string;
    priceDeltaCents: Cents;
    prepSecondsDelta: number;
    recipeDelta?: ModifierOption['recipeDelta'];
    isPausedByManager?: boolean;
  }): CommandResult<ModifierOption> {
    const cleanName = (input.name || '').trim();
    if (!cleanName) return { ok: false, error: 'Option name is required.' };

    const existing = input.id
      ? this.state.modifierOptions.find((o) => o.id === input.id)
      : undefined;

    const option: ModifierOption = {
      id:
        existing?.id ||
        asId<ModifierOptionId>(
          `opt-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${this.eventCounter++}`
        ),
      groupId: input.groupId,
      groupCode: input.groupCode,
      name: cleanName,
      shortLabel: (input.shortLabel || cleanName).trim(),
      priceDeltaCents: Math.round(input.priceDeltaCents),
      prepSecondsDelta: Math.round(input.prepSecondsDelta),
      recipeDelta: input.recipeDelta ?? existing?.recipeDelta,
      isPausedByManager:
        input.isPausedByManager ?? existing?.isPausedByManager ?? false,
    };

    this.state = {
      ...this.state,
      modifierOptions: existing
        ? this.state.modifierOptions.map((o) =>
            o.id === option.id ? option : o
          )
        : [...this.state.modifierOptions, option],
    };

    this.emitEvent({
      type: 'ProductUpdated',
      summary: `Updated modifier option: ${option.name} (${
        option.priceDeltaCents >= 0 ? '+' : '−'
      }$${(Math.abs(option.priceDeltaCents) / 100).toFixed(2)})`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect:
        'Modifier pricing & recipe deltas updated on POS and Customer QR menu',
    });

    this.notify();
    return { ok: true, data: option };
  }

  public upsertRecipe(input: {
    productId: ProductId;
    lines: RecipeLine[];
  }): CommandResult<Recipe> {
    const product = this.state.products.find((p) => p.id === input.productId);
    if (!product) return { ok: false, error: 'Product not found.' };

    const validation = validateRecipeLines(
      input.lines,
      this.state.ingredients
    );
    if (!validation.valid) {
      return { ok: false, error: validation.error };
    }

    const existing = this.state.recipes.find(
      (r) => r.productId === input.productId
    );

    const beforeStr = existing
      ? existing.lines
          .map(
            (l) =>
              `${l.quantity} ${
                this.state.ingredients[l.ingredientId]?.unit || ''
              } ${this.state.ingredients[l.ingredientId]?.name || l.ingredientId}`
          )
          .join(', ')
      : 'None';

    const afterStr = input.lines
      .map(
        (l) =>
          `${l.quantity} ${
            this.state.ingredients[l.ingredientId]?.unit || ''
          } ${this.state.ingredients[l.ingredientId]?.name || l.ingredientId}`
      )
      .join(', ');

    const nextRecipe: Recipe = {
      id: existing?.id || `rec-${input.productId}`,
      productId: input.productId,
      size: existing?.size || 'Medium',
      lines: input.lines.map((l) => ({
        ingredientId: l.ingredientId,
        quantity: Number(l.quantity),
      })),
    };

    this.state = {
      ...this.state,
      recipes: existing
        ? this.state.recipes.map((r) =>
            r.productId === input.productId ? nextRecipe : r
          )
        : [...this.state.recipes, nextRecipe],
    };

    this.addAuditEntry({
      actionType: 'RECIPE_CHANGE',
      targetLabel: product.name,
      beforeValue: beforeStr,
      afterValue: afterStr,
      note: 'Updated product recipe lines',
    });

    this.emitEvent({
      type: 'RecipeUpdated',
      summary: `Updated recipe for ${product.name} (${afterStr})`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect:
        'Live cost, gross margin, servings possible, and stock depletion per sale recomputed',
      productId: product.id,
    });

    this.notify();
    return { ok: true, data: nextRecipe };
  }

  public upsertIngredient(input: {
    id?: IngredientId;
    name: string;
    unit: IngredientUnit;
    onHand: number;
    reorderLevel: number;
    costPerUnitCents: Cents;
    supplier?: string;
    isBaseMilk?: boolean;
  }): CommandResult<Ingredient> {
    const cleanName = (input.name || '').trim();
    if (!cleanName) return { ok: false, error: 'Ingredient name is required.' };
    if (input.onHand < 0)
      return { ok: false, error: 'On-hand quantity cannot be negative.' };
    if (input.reorderLevel < 0)
      return { ok: false, error: 'Reorder level cannot be negative.' };

    const existing = input.id ? this.state.ingredients[input.id] : undefined;
    const ingId =
      existing?.id ||
      asId<IngredientId>(
        `ing-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${this.eventCounter++}`
      );

    // Prevent changing unit to an incompatible dimension if already used in recipes
    if (existing && existing.unit !== input.unit) {
      const usedInRecipe = this.state.recipes.some((r) =>
        r.lines.some((l) => l.ingredientId === ingId)
      );
      if (usedInRecipe) {
        return {
          ok: false,
          error: `Cannot change base unit of ${existing.name} from "${existing.unit}" to "${input.unit}" while it is referenced by active recipes.`,
        };
      }
    }

    const nextIngredient: Ingredient = {
      id: ingId,
      name: cleanName,
      unit: input.unit,
      onHand: Math.round(input.onHand),
      reorderLevel: Math.round(input.reorderLevel),
      costPerUnitCents: Math.max(0, Math.round(input.costPerUnitCents)),
      supplier: (input.supplier || existing?.supplier || 'General Supplier').trim(),
      isBaseMilk: input.isBaseMilk ?? existing?.isBaseMilk,
      isActive: true,
    };

    const nextIngredients = {
      ...this.state.ingredients,
      [ingId]: nextIngredient,
    };

    const nextBaseline = {
      ...this.state.initialIngredientsBaseline,
      [ingId]: existing
        ? this.state.initialIngredientsBaseline[ingId]
        : { ...nextIngredient },
    };

    this.state = {
      ...this.state,
      ingredients: nextIngredients,
      initialIngredientsBaseline: nextBaseline,
    };

    this.notify();
    return { ok: true, data: nextIngredient };
  }

  public createDeliveryDraft(input?: {
    supplier?: string;
    ingredientIds?: IngredientId[];
  }): CommandResult<DeliveryDraft> {
    const targetIngredients = Object.values(this.state.ingredients).filter(
      (ing) => {
        if (input?.ingredientIds && input.ingredientIds.length > 0) {
          return input.ingredientIds.includes(ing.id);
        }
        return ing.onHand <= ing.reorderLevel;
      }
    );

    if (targetIngredients.length === 0) {
      // Fallback to Oat milk so the demo always has a meaningful draft
      const oat = this.state.ingredients['ing-oat-milk'];
      if (oat) targetIngredients.push(oat);
    }

    const supplier =
      input?.supplier ||
      targetIngredients[0]?.supplier ||
      'Olympic Dairy & Oat Co.';

    const lines: DeliveryLine[] = targetIngredients.map((ing) => {
      const suggestedQty = Math.max(
        ing.reorderLevel * 2,
        ing.unit === 'ml' ? 4400 : ing.unit === 'g' ? 2000 : 24
      );
      return {
        ingredientId: ing.id,
        quantity: suggestedQty,
        costPerUnitCents: ing.costPerUnitCents,
      };
    });

    const draft: DeliveryDraft = {
      id: asId<DeliveryDraftId>(
        `draft-del-${this.state.now}-${this.eventCounter++}`
      ),
      supplier,
      createdAt: this.state.now,
      lines,
      note: 'Suggested reorder draft',
    };

    this.state = {
      ...this.state,
      deliveryDrafts: [draft, ...(this.state.deliveryDrafts || [])],
    };

    this.notify();
    return { ok: true, data: draft };
  }

  public dismissDeliveryRestorationNotice(): CommandResult {
    this.state = {
      ...this.state,
      lastDeliveryRestorationNotice: undefined,
    };
    this.notify();
    return { ok: true };
  }

  public countStock(input: {
    ingredientId: IngredientId;
    countedQuantity: number;
    note?: string;
  }): CommandResult<{
    expectedQuantity: number;
    countedQuantity: number;
    difference: number;
    neutralText: string;
  }> {
    const ing = this.state.ingredients[input.ingredientId];
    if (!ing) return { ok: false, error: 'Ingredient not found.' };
    if (input.countedQuantity < 0) {
      return { ok: false, error: 'Counted quantity cannot be negative.' };
    }

    const disc = describeStockCountDiscrepancy(
      ing,
      input.countedQuantity,
      this.state.config.stockCountNoteThresholdCents
    );

    if (disc.requiresNote && (!input.note || !input.note.trim())) {
      return {
        ok: false,
        error: `A note is required when the stock count difference exceeds $${(
          this.state.config.stockCountNoteThresholdCents / 100
        ).toFixed(2)} in value (${disc.neutralText}).`,
      };
    }

    const nextOnHand = Math.round(input.countedQuantity);
    const updatedIngredients = {
      ...this.state.ingredients,
      [ing.id]: {
        ...ing,
        onHand: nextOnHand,
      },
    };

    const newMovements = [...this.state.stockMovements];
    if (disc.difference !== 0) {
      newMovements.push({
        id: asId<StockMovementId>(
          `mov-count-${this.state.now}-${this.eventCounter++}`
        ),
        ingredientId: ing.id,
        delta: disc.difference,
        reason: 'ADJUSTMENT',
        createdAt: this.state.now,
        note: `Stock count (${disc.neutralText})${
          input.note ? ` · ${input.note.trim()}` : ''
        }`,
      });
    }

    this.state = {
      ...this.state,
      ingredients: updatedIngredients,
      stockMovements: newMovements,
    };

    this.addAuditEntry({
      actionType: 'STOCK_COUNT',
      targetLabel: ing.name,
      beforeValue: `Expected: ${disc.expected} ${ing.unit}`,
      afterValue: `Counted: ${disc.counted} ${ing.unit} (${
        disc.difference >= 0 ? '+' : '−'
      }${Math.abs(disc.difference)} ${ing.unit})`,
      note: input.note?.trim() || disc.neutralText,
    });

    this.emitEvent({
      type: 'StockCounted',
      summary: `Stock count for ${ing.name}: ${disc.neutralText}`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect:
        'Inventory balance & menu availability updated immediately',
      ingredientId: ing.id,
    });

    this.notify();
    return {
      ok: true,
      data: {
        expectedQuantity: disc.expected,
        countedQuantity: disc.counted,
        difference: disc.difference,
        neutralText: disc.neutralText,
      },
    };
  }

  public setReorderLevel(
    ingredientId: IngredientId,
    reorderLevel: number
  ): CommandResult {
    const ing = this.state.ingredients[ingredientId];
    if (!ing) return { ok: false, error: 'Ingredient not found.' };
    if (reorderLevel < 0) {
      return { ok: false, error: 'Reorder level cannot be negative.' };
    }

    const nextLevel = Math.round(reorderLevel);
    const beforeLevel = ing.reorderLevel;

    this.state = {
      ...this.state,
      ingredients: {
        ...this.state.ingredients,
        [ingredientId]: {
          ...ing,
          reorderLevel: nextLevel,
        },
      },
    };

    this.addAuditEntry({
      actionType: 'REORDER_LEVEL_CHANGED',
      targetLabel: ing.name,
      beforeValue: `${beforeLevel} ${ing.unit}`,
      afterValue: `${nextLevel} ${ing.unit}`,
    });

    this.emitEvent({
      type: 'ReorderLevelChanged',
      summary: `Reorder level for ${ing.name} set to ${nextLevel} ${ing.unit}`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect:
        'Low-stock alerts and suggested reorder list recomputed',
      ingredientId,
    });

    this.notify();
    return { ok: true };
  }

  public upsertStaff(input: {
    id?: StaffId;
    name: string;
    role: 'CASHIER' | 'BARISTA' | 'MANAGER';
    isOnDuty?: boolean;
    isActive?: boolean;
  }): CommandResult<Staff> {
    const cleanName = (input.name || '').trim();
    if (!cleanName) return { ok: false, error: 'Staff name is required.' };

    const existing = input.id
      ? this.state.staff.find((s) => s.id === input.id)
      : undefined;

    // Guard against demoting or deactivating the last active manager
    if (
      existing &&
      existing.role === 'MANAGER' &&
      (input.role !== 'MANAGER' || input.isActive === false)
    ) {
      const otherActiveManagers = this.state.staff.filter(
        (s) =>
          s.id !== existing.id && s.role === 'MANAGER' && s.isActive !== false
      );
      if (otherActiveManagers.length === 0) {
        return {
          ok: false,
          error:
            'At least one active Manager is required. Promote another team member to Manager first.',
        };
      }
    }

    const member: Staff = {
      id:
        existing?.id ||
        asId<StaffId>(
          `staff-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${this.eventCounter++}`
        ),
      name: cleanName,
      role: input.role,
      isOnDuty: input.isOnDuty ?? existing?.isOnDuty ?? false,
      isActive: input.isActive ?? existing?.isActive ?? true,
      lastActiveAt: existing?.lastActiveAt ?? this.state.now,
      pinResetAt: existing?.pinResetAt,
      shiftsWorkedThisWeek: existing?.shiftsWorkedThisWeek ?? 3,
    };

    this.state = {
      ...this.state,
      staff: existing
        ? this.state.staff.map((s) => (s.id === member.id ? member : s))
        : [...this.state.staff, member],
    };

    if (existing && existing.role !== member.role) {
      this.addAuditEntry({
        actionType: 'STAFF_ROLE_CHANGE',
        targetLabel: member.name,
        beforeValue: existing.role,
        afterValue: member.role,
      });
    } else if (!existing) {
      this.addAuditEntry({
        actionType: 'STAFF_ROLE_CHANGE',
        targetLabel: member.name,
        beforeValue: 'New staff member',
        afterValue: `${member.role} (${
          member.isOnDuty ? 'On duty' : 'Off duty'
        })`,
      });
    }

    this.emitEvent({
      type: 'StaffUpdated',
      summary: `${existing ? 'Updated' : 'Added'} staff member: ${
        member.name
      } (${member.role})`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect:
        'Live wait estimate and station capacity updated immediately',
    });

    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true, data: member };
  }

  public deactivateStaff(staffId: StaffId): CommandResult {
    const member = this.state.staff.find((s) => s.id === staffId);
    if (!member) return { ok: false, error: 'Staff member not found.' };

    if (member.role === 'MANAGER') {
      const otherActiveManagers = this.state.staff.filter(
        (s) =>
          s.id !== member.id && s.role === 'MANAGER' && s.isActive !== false
      );
      if (otherActiveManagers.length === 0) {
        return {
          ok: false,
          error:
            'Cannot deactivate the last active Manager. Assign another Manager first.',
        };
      }
    }

    this.state = {
      ...this.state,
      staff: this.state.staff.map((s) =>
        s.id === staffId ? { ...s, isActive: false, isOnDuty: false } : s
      ),
    };

    this.addAuditEntry({
      actionType: 'STAFF_DEACTIVATED',
      targetLabel: member.name,
      beforeValue: `${member.role} (Active)`,
      afterValue: `${member.role} (Deactivated)`,
    });

    this.emitEvent({
      type: 'StaffUpdated',
      summary: `Deactivated staff member: ${member.name}`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect: 'Removed from active duty · Historical shift records preserved',
    });

    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true };
  }

  public resetStaffPin(staffId: StaffId): CommandResult<{ tempPin: string }> {
    const member = this.state.staff.find((s) => s.id === staffId);
    if (!member) return { ok: false, error: 'Staff member not found.' };

    const tempPin = String(1000 + ((this.state.now + this.eventCounter++) % 9000));
    this.state = {
      ...this.state,
      staff: this.state.staff.map((s) =>
        s.id === staffId ? { ...s, pinResetAt: this.state.now } : s
      ),
    };

    this.addAuditEntry({
      actionType: 'STAFF_ROLE_CHANGE',
      targetLabel: `${member.name} (PIN reset)`,
      beforeValue: 'Previous PIN',
      afterValue: 'Demo PIN reset issued',
    });

    this.notify();
    return { ok: true, data: { tempPin } };
  }

  public setRoster(input: {
    weekday: WeekdayCode;
    slot: RosterShiftSlot;
    staffIds: StaffId[];
  }): CommandResult<WeeklyRoster> {
    const nextRoster: WeeklyRoster = {
      ...this.state.weeklyRoster,
      [input.weekday]: {
        ...(this.state.weeklyRoster[input.weekday] || {
          MORNING: [],
          MIDDAY: [],
          AFTERNOON: [],
        }),
        [input.slot]: [...input.staffIds],
      },
    };

    this.state = {
      ...this.state,
      weeklyRoster: nextRoster,
    };

    // If the edited weekday + slot matches the current simulated clock slot,
    // synchronize on-duty baristas immediately so `waitEstimate` updates live!
    const currentSlot = selectCurrentRosterSlot(this.state);
    if (
      currentSlot.weekday === input.weekday &&
      currentSlot.slot === input.slot
    ) {
      const rosteredSet = new Set(input.staffIds);
      const rosteredBaristas = this.state.staff.filter(
        (s) =>
          s.role === 'BARISTA' &&
          s.isActive !== false &&
          rosteredSet.has(s.id)
      );
      // Ensure at least 1 barista remains on duty
      const finalBaristaIds =
        rosteredBaristas.length > 0
          ? new Set(rosteredBaristas.map((b) => b.id))
          : new Set([
              this.state.staff.find((s) => s.role === 'BARISTA')?.id ||
                asId<StaffId>('staff-barista-1'),
            ]);

      this.state = {
        ...this.state,
        staff: this.state.staff.map((s) => {
          if (s.role === 'BARISTA') {
            return { ...s, isOnDuty: finalBaristaIds.has(s.id) };
          }
          if (rosteredSet.has(s.id)) {
            return { ...s, isOnDuty: true };
          }
          return s;
        }),
      };
    }

    const waitEst = selectLiveWaitEstimate(this.state, false);
    this.emitEvent({
      type: 'RosterUpdated',
      summary: `Updated ${input.weekday} ${input.slot.toLowerCase()} roster (${
        input.staffIds.length
      } assigned)`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect: `Rostered baristas synced · Live wait estimate is now ${waitEst.formattedRange}`,
    });

    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true, data: nextRoster };
  }

  public upsertZone(input: {
    id?: string;
    name: string;
    sortOrder?: number;
  }): CommandResult<DiningZone> {
    const cleanName = (input.name || '').trim();
    if (!cleanName) return { ok: false, error: 'Zone name is required.' };

    const existing = input.id
      ? (this.state.zones || []).find((z) => z.id === input.id)
      : undefined;

    const zone: DiningZone = {
      id:
        existing?.id ||
        `zone-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${this.eventCounter++}`,
      name: cleanName,
      sortOrder:
        input.sortOrder ??
        existing?.sortOrder ??
        (this.state.zones || []).length + 1,
    };

    // If renaming an existing zone, update tables in that zone
    const nextTables =
      existing && existing.name !== cleanName
        ? this.state.tables.map((t) =>
            t.zone === existing.name ? { ...t, zone: cleanName } : t
          )
        : this.state.tables;

    this.state = {
      ...this.state,
      zones: existing
        ? (this.state.zones || []).map((z) => (z.id === zone.id ? zone : z))
        : [...(this.state.zones || []), zone],
      tables: nextTables,
    };

    this.notify();
    return { ok: true, data: zone };
  }

  public reorderZones(orderedZoneIds: string[]): CommandResult {
    const orderMap = new Map<string, number>();
    orderedZoneIds.forEach((id, idx) => orderMap.set(id, idx + 1));

    this.state = {
      ...this.state,
      zones: (this.state.zones || [])
        .map((z) => ({
          ...z,
          sortOrder: orderMap.get(z.id) ?? z.sortOrder,
        }))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    };
    this.notify();
    return { ok: true };
  }

  public upsertTable(input: {
    id?: TableId;
    label: string;
    zone: string;
    seats: number;
    isActive: boolean;
  }): CommandResult<Table> {
    const cleanLabel = (input.label || '').trim();
    if (!cleanLabel) return { ok: false, error: 'Table label is required.' };
    if (input.seats < 1 || input.seats > 24) {
      return { ok: false, error: 'Seats must be between 1 and 24.' };
    }

    const existing = input.id
      ? this.state.tables.find((t) => t.id === input.id)
      : undefined;

    // Edge case: Table with an open check cannot be deactivated or removed
    if (existing && !input.isActive) {
      const openCheck = selectTableOpenCheck(this.state, existing.id);
      if (openCheck && openCheck.openOrders.length > 0) {
        const orderNums = openCheck.openOrders
          .map((o) => `#${o.orderNumber}`)
          .join(', ');
        return {
          ok: false,
          error: `Cannot deactivate ${existing.label} while it has an open check (${orderNums}). Close or transfer the check first.`,
        };
      }
    }

    const tableNum = this.state.tables.length + 1;
    const tableId = existing?.id || asId<TableId>(`table-${tableNum}`);
    const qrToken = existing?.qrToken || `alba-t${tableNum}-qr`;

    const nextTable: Table = {
      id: tableId,
      label: cleanLabel,
      zone: input.zone,
      seats: Math.round(input.seats),
      qrToken,
      isActive: input.isActive,
    };

    this.state = {
      ...this.state,
      tables: existing
        ? this.state.tables.map((t) => (t.id === tableId ? nextTable : t))
        : [...this.state.tables, nextTable],
    };

    this.emitEvent({
      type: 'TableUpdated',
      summary: `${existing ? 'Updated' : 'Added'} ${nextTable.label} (${
        nextTable.zone
      }, ${nextTable.seats} seats)`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect:
        'Floor map on Cashier POS & Customer QR table resolver updated',
      tableId,
    });

    this.notify();
    return { ok: true, data: nextTable };
  }

  public rotateTableToken(tableId: TableId): CommandResult<{
    oldToken: string;
    newToken: string;
  }> {
    const table = this.state.tables.find((t) => t.id === tableId);
    if (!table) return { ok: false, error: 'Table not found.' };

    const oldToken = table.qrToken;
    const suffix = Math.floor(100 + ((this.state.now + this.eventCounter++) % 900));
    const numPart = table.id.replace('table-', 't');
    const newToken = `alba-${numPart}-qr-${suffix}`;

    this.state = {
      ...this.state,
      tables: this.state.tables.map((t) =>
        t.id === tableId ? { ...t, qrToken: newToken } : t
      ),
    };

    this.addAuditEntry({
      actionType: 'TABLE_TOKEN_ROTATED',
      targetLabel: table.label,
      beforeValue: oldToken,
      afterValue: newToken,
      note: 'QR token rotated; previous printed QR link invalidated',
    });

    this.emitEvent({
      type: 'TableTokenRotated',
      summary: `Rotated QR token for ${table.label} (${oldToken} → ${newToken})`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect:
        'Old token immediately shows inactive table link message · New QR ready to print',
      tableId,
    });

    this.notify();
    return { ok: true, data: { oldToken, newToken } };
  }

  public updateSettings(
    partial: Partial<CafeConfig> & {
      waitEnginePatch?: Partial<CafeConfig['waitEngine']>;
      rushEnginePatch?: Partial<CafeConfig['rushEngine']>;
      customerQrPatch?: Partial<CafeConfig['customerQr']>;
    }
  ): CommandResult<CafeConfig> {
    const prevConfig = this.state.config;

    // Validate numeric ranges
    if (
      partial.defaultTaxRateBasisPoints !== undefined &&
      (partial.defaultTaxRateBasisPoints < 0 ||
        partial.defaultTaxRateBasisPoints > 3000)
    ) {
      return {
        ok: false,
        error: 'Tax rate must be between 0% and 30% (0 to 3000 basis points).',
      };
    }

    if (
      partial.waitEnginePatch?.minBaristasOnDuty !== undefined &&
      (partial.waitEnginePatch.minBaristasOnDuty < 1 ||
        partial.waitEnginePatch.minBaristasOnDuty > 12)
    ) {
      return {
        ok: false,
        error: 'Default baristas on duty must be between 1 and 12.',
      };
    }

    const nextConfig: CafeConfig = {
      ...prevConfig,
      ...partial,
      brandName: (partial.brandName ?? prevConfig.brandName).trim() || prevConfig.brandName,
      waitEngine: {
        ...prevConfig.waitEngine,
        ...(partial.waitEngine || {}),
        ...(partial.waitEnginePatch || {}),
      },
      rushEngine: {
        ...prevConfig.rushEngine,
        ...(partial.rushEngine || {}),
        ...(partial.rushEnginePatch || {}),
      },
      ticketPriority: {
        ...prevConfig.ticketPriority,
        ...(partial.ticketPriority || {}),
      },
      customerQr: {
        ...prevConfig.customerQr,
        ...(partial.customerQr || {}),
        ...(partial.customerQrPatch || {}),
      },
    };

    const changesSummary: string[] = [];
    if (prevConfig.brandName !== nextConfig.brandName) {
      changesSummary.push(`Brand: ${prevConfig.brandName} → ${nextConfig.brandName}`);
    }
    if (
      prevConfig.defaultTaxRateBasisPoints !==
      nextConfig.defaultTaxRateBasisPoints
    ) {
      changesSummary.push(
        `Tax: ${(prevConfig.defaultTaxRateBasisPoints / 100).toFixed(2)}% → ${(
          nextConfig.defaultTaxRateBasisPoints / 100
        ).toFixed(2)}%`
      );
    }
    if (
      prevConfig.waitEngine.rushMultiplier !==
      nextConfig.waitEngine.rushMultiplier
    ) {
      changesSummary.push(
        `Rush multiplier: ${prevConfig.waitEngine.rushMultiplier}x → ${nextConfig.waitEngine.rushMultiplier}x`
      );
    }

    this.state = {
      ...this.state,
      config: nextConfig,
      settingsUndoSnapshot: prevConfig,
    };

    this.addAuditEntry({
      actionType: 'SETTINGS_CHANGE',
      targetLabel: 'Café & operational settings',
      beforeValue: `${prevConfig.brandName} · Tax ${(
        prevConfig.defaultTaxRateBasisPoints / 100
      ).toFixed(2)}%`,
      afterValue:
        changesSummary.join(' · ') ||
        `${nextConfig.brandName} · Tax ${(
          nextConfig.defaultTaxRateBasisPoints / 100
        ).toFixed(2)}%`,
    });

    this.emitEvent({
      type: 'SettingsUpdated',
      summary: `Settings updated (${
        changesSummary.join(', ') || 'Operational parameters saved'
      })`,
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect:
        'Wait engine, rush thresholds, tax rate, and receipts updated live across all surfaces',
    });

    this.syncRushAndAutoResume();
    this.notify();
    return { ok: true, data: nextConfig };
  }

  public undoSettingsUpdate(): CommandResult<CafeConfig> {
    const snap = this.state.settingsUndoSnapshot;
    if (!snap) {
      return { ok: false, error: 'No recent settings update to undo.' };
    }

    this.state = {
      ...this.state,
      config: snap,
      settingsUndoSnapshot: undefined,
    };

    this.emitEvent({
      type: 'SettingsUpdated',
      summary: 'Reverted settings update to previous snapshot',
      surfaceOrigin: 'ADMIN',
      crossSurfaceEffect: 'Operational parameters restored across all surfaces',
    });

    this.notify();
    return { ok: true, data: snap };
  }
}

export const defaultStore = new AlbaStore();
