import { useSyncExternalStore } from 'react';
import {
  Allergen,
  AllergyFlag,
  CashDenominations,
  Cents,
  DeliveryId,
  DeliveryLine,
  DraftId,
  DrinkSizeName,
  GuestSessionState,
  IngredientId,
  ModifierOptionId,
  Order,
  OrderId,
  OrderLine,
  OrderLineId,
  OrderSplitState,
  OrderType,
  PaymentId,
  PaymentMethod,
  ProductId,
  RefundId,
  SessionRole,
  ShiftId,
  StaffId,
  TableId,
  Ticket,
  TicketId,
} from '../domain/types';
import { TableTokenResolution } from '../logic/customerQr';
import { AlbaStoreState } from '../seed/seed';
import * as Selectors from '../store/selectors';
import {
  AddLineInput,
  AlbaStore,
  CommandResult,
  defaultStore,
  TakePaymentInput,
} from '../store/store';

/**
 * src/data/api.ts
 * Clean interface wrapping commands and selectors across Phases 1–4
 * so pages never import or mutate store internals directly.
 */

export function useAlbaState(store: AlbaStore = defaultStore): AlbaStoreState {
  return useSyncExternalStore(
    (cb) => store.subscribe(cb),
    () => store.getState(),
    () => store.getState()
  );
}

export const selectors = {
  selectActiveShift: Selectors.selectActiveShift,
  selectActivePosOrder: Selectors.selectActivePosOrder,
  selectOpenTicketsWithLines: Selectors.selectOpenTicketsWithLines,
  selectLiveWaitEstimate: Selectors.selectLiveWaitEstimate,
  selectProductAvailability: Selectors.selectProductAvailability,
  selectModifierOptionAvailability: Selectors.selectModifierOptionAvailability,
  selectProductModifierGroups: Selectors.selectProductModifierGroups,
  selectProductRequiresCustomization:
    Selectors.selectProductRequiresCustomization,
  selectMostOrderedProducts: Selectors.selectMostOrderedProducts,
  selectOrderTotals: Selectors.selectOrderTotals,
  selectTableStatuses: Selectors.selectTableStatuses,
  selectOpenOrders: Selectors.selectOpenOrders,
  selectReadyOrders: Selectors.selectReadyOrders,
  selectTodayOrders: Selectors.selectTodayOrders,
  selectAveragePrepTimeToday: Selectors.selectAveragePrepTimeToday,
  selectActiveShiftMetrics: Selectors.selectActiveShiftMetrics,
  selectStockAlerts: Selectors.selectStockAlerts,
  selectOrderTickets: Selectors.selectOrderTickets,
  // Phase 3 KDS selectors
  selectBaristasOnDutyCount: Selectors.selectBaristasOnDutyCount,
  selectRushState: Selectors.selectRushState,
  selectPauseSuggestions: Selectors.selectPauseSuggestions,
  selectLinkedTicketStatus: Selectors.selectLinkedTicketStatus,
  selectTicketQueue: Selectors.selectTicketQueue,
  selectStationSummaries: Selectors.selectStationSummaries,
  selectReadyListWithWaitingTimes: Selectors.selectReadyListWithWaitingTimes,
  selectCallBoardData: Selectors.selectCallBoardData,
  // Phase 4 Customer QR & Takeaway selectors
  selectResolvedTableToken: Selectors.selectResolvedTableToken,
  selectTableOpenCheck: Selectors.selectTableOpenCheck,
  selectCustomerMenu: Selectors.selectCustomerMenu,
  selectPickupSlots: Selectors.selectPickupSlots,
  selectGuestCartSummary: Selectors.selectGuestCartSummary,
  selectCustomerOrderProgress: Selectors.selectCustomerOrderProgress,
  // Phase 5 Manager Admin selectors
  selectAdminOverviewMetrics: Selectors.selectAdminOverviewMetrics,
  selectAdminNeedsAttention: Selectors.selectAdminNeedsAttention,
  selectAdminProductLedger: Selectors.selectAdminProductLedger,
  selectProductRecipeCostTable: Selectors.selectProductRecipeCostTable,
  selectWhatBreaksIfIngredientOut: Selectors.selectWhatBreaksIfIngredientOut,
  selectAdminInventoryLedger: Selectors.selectAdminInventoryLedger,
  selectSuggestedReorderList: Selectors.selectSuggestedReorderList,
  selectAdminOrdersLedger: Selectors.selectAdminOrdersLedger,
  selectAuditLog: Selectors.selectAuditLog,
  selectCurrentRosterSlot: Selectors.selectCurrentRosterSlot,
  selectRolePermissionsMatrix: Selectors.selectRolePermissionsMatrix,
  selectAdminTableBoard: Selectors.selectAdminTableBoard,
};

export const api = {
  getState: (): AlbaStoreState => defaultStore.getState(),

  // Clock & Demo
  resetDemo: async (seedNumber?: number): Promise<CommandResult> =>
    defaultStore.resetDemo(seedNumber),
  startNewDayAtShiftGate: async (): Promise<CommandResult> =>
    defaultStore.startNewDayAtShiftGate(),
  advanceTime: async (minutes: number): Promise<CommandResult> =>
    defaultStore.advanceTime(minutes),
  setPlaybackSpeed: async (speed: 1 | 5 | 20): Promise<CommandResult> =>
    defaultStore.setPlaybackSpeed(speed),
  setSession: async (
    role: SessionRole,
    staffId?: StaffId,
    tableId?: TableId
  ): Promise<CommandResult> => defaultStore.setSession(role, staffId, tableId),
  setActiveJourney: async (
    journeyId: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | null,
    stepIndex = 0
  ): Promise<CommandResult> =>
    defaultStore.setActiveJourney(journeyId, stepIndex),

  // POS Orders & Drafts
  startOrder: async (meta?: {
    type?: OrderType;
    tableId?: TableId;
    customerName?: string;
    source?: 'POS' | 'QR' | 'TAKEAWAY';
  }): Promise<CommandResult<Order>> => defaultStore.startOrder(meta),
  setActivePosOrder: async (orderId: OrderId | null): Promise<CommandResult> =>
    defaultStore.setActivePosOrder(orderId),
  setOrderMeta: async (
    orderId: OrderId,
    meta: {
      type?: OrderType;
      tableId?: TableId | undefined;
      customerName?: string;
      notes?: string;
    }
  ): Promise<CommandResult<Order>> => defaultStore.setOrderMeta(orderId, meta),
  addLine: async (
    orderId: OrderId | null,
    input: AddLineInput
  ): Promise<CommandResult<{ order: Order; line: OrderLine }>> =>
    defaultStore.addLine(orderId, input),
  updateLine: async (
    orderId: OrderId,
    lineId: OrderLineId,
    updates: Partial<AddLineInput>,
    confirmStartedEdit?: boolean
  ): Promise<CommandResult<Order>> =>
    defaultStore.updateLine(orderId, lineId, updates, confirmStartedEdit),
  removeLine: async (
    orderId: OrderId,
    lineId: OrderLineId,
    reason?: string
  ): Promise<
    CommandResult<{ order: Order; removedLine: OrderLine; loggedWaste: boolean }>
  > => defaultStore.removeLine(orderId, lineId, reason),
  saveDraft: async (
    orderId: OrderId,
    label?: string
  ): Promise<CommandResult<DraftId>> => defaultStore.saveDraft(orderId, label),
  recallDraft: async (draftId: DraftId): Promise<CommandResult<Order>> =>
    defaultStore.recallDraft(draftId),
  sendToStations: async (orderId: OrderId): Promise<CommandResult<Order>> =>
    defaultStore.sendToStations(orderId),
  addItemsToSentOrder: async (
    orderId: OrderId,
    newInputs: AddLineInput[]
  ): Promise<CommandResult<Order>> =>
    defaultStore.addItemsToSentOrder(orderId, newInputs),
  flagTicketModified: async (
    ticketId: TicketId,
    note: string
  ): Promise<CommandResult> => defaultStore.flagTicketModified(ticketId, note),

  // Phase 3: Barista KDS Tickets, Rush & Pause Commands
  startTicket: async (ticketId: TicketId): Promise<CommandResult<Ticket>> =>
    defaultStore.startTicket(ticketId),
  completeTicket: async (ticketId: TicketId): Promise<CommandResult<Ticket>> =>
    defaultStore.completeTicket(ticketId),
  completeLine: async (
    ticketId: TicketId,
    lineId: OrderLineId
  ): Promise<CommandResult<Ticket>> =>
    defaultStore.completeLine(ticketId, lineId),
  undoTicketAction: async (
    ticketId: TicketId
  ): Promise<CommandResult<Ticket>> =>
    defaultStore.undoTicketAction(ticketId),
  acknowledgeModification: async (
    ticketId: TicketId
  ): Promise<CommandResult<Ticket>> =>
    defaultStore.acknowledgeModification(ticketId),
  remakeLine: async (input: {
    ticketId: TicketId;
    lineId: OrderLineId;
    reason: string;
    substituteOptionId?: ModifierOptionId;
  }): Promise<CommandResult<Order>> => defaultStore.remakeLine(input),
  flagTicketProblem: async (
    ticketId: TicketId,
    note: string
  ): Promise<CommandResult<Ticket>> =>
    defaultStore.flagTicketProblem(ticketId, note),
  reportWaste: async (input: {
    ingredientId: IngredientId;
    quantity: number;
    note: string;
    ticketId?: TicketId;
    orderId?: OrderId;
    lineId?: OrderLineId;
  }): Promise<CommandResult> => defaultStore.reportWaste(input),
  setBaristasOnDuty: async (count: number): Promise<CommandResult<number>> =>
    defaultStore.setBaristasOnDuty(count),
  setStationCompact: async (
    isCompact: boolean,
    manualOverride = true
  ): Promise<CommandResult> =>
    defaultStore.setStationCompact(isCompact, manualOverride),
  setKdsSoundEnabled: async (enabled: boolean): Promise<CommandResult> =>
    defaultStore.setKdsSoundEnabled(enabled),
  pauseProduct: async (
    productId: ProductId,
    reason = 'Busy',
    durationMinutes?: number,
    byRushSuggestion = false
  ): Promise<CommandResult> =>
    defaultStore.pauseProduct(
      productId,
      reason,
      durationMinutes,
      byRushSuggestion
    ),
  resumeProduct: async (productId: ProductId): Promise<CommandResult> =>
    defaultStore.resumeProduct(productId),
  acceptPauseSuggestion: async (
    productId: ProductId,
    durationMinutes?: number
  ): Promise<CommandResult> =>
    defaultStore.acceptPauseSuggestion(productId, durationMinutes),
  dismissPauseSuggestion: async (
    productId: ProductId
  ): Promise<CommandResult> => defaultStore.dismissPauseSuggestion(productId),
  callBoardAck: async (orderId: OrderId): Promise<CommandResult> =>
    defaultStore.callBoardAck(orderId),
  markServed: async (orderId: OrderId): Promise<CommandResult<Order>> =>
    defaultStore.markServed(orderId),

  // Payments, Split, Refunds, Void & Merge
  configureOrderSplit: async (
    orderId: OrderId,
    splitState: OrderSplitState | undefined
  ): Promise<CommandResult<Order>> =>
    defaultStore.configureOrderSplit(orderId, splitState),
  takePayment: async (
    input: TakePaymentInput
  ): Promise<
    CommandResult<{
      order: Order;
      paymentId: PaymentId;
      changeDueCents: Cents;
      remainingDueCents: Cents;
    }>
  > => defaultStore.takePayment(input),
  voidOrder: async (
    orderId: OrderId,
    reason: string
  ): Promise<CommandResult<Order>> => defaultStore.voidOrder(orderId, reason),
  requestRefund: async (
    orderId: OrderId,
    amountCents: Cents,
    reason: string
  ): Promise<CommandResult<RefundId>> =>
    defaultStore.requestRefund(orderId, amountCents, reason),
  approveRefund: async (
    refundId: RefundId,
    managerStaffId?: StaffId,
    note?: string
  ) => defaultStore.approveRefund(refundId, managerStaffId, note),
  rejectRefund: async (
    refundId: RefundId,
    note = 'Rejected by manager',
    managerStaffId?: StaffId
  ): Promise<CommandResult> =>
    defaultStore.rejectRefund(refundId, note, managerStaffId),
  mergeTableOrders: async (
    primaryOrderId: OrderId,
    secondaryOrderId: OrderId
  ): Promise<CommandResult<Order>> =>
    defaultStore.mergeTableOrders(primaryOrderId, secondaryOrderId),

  // Shift
  openShift: async (input: {
    staffId: StaffId;
    openingFloatCents: Cents;
    denominations?: CashDenominations;
  }): Promise<CommandResult<ShiftId>> => defaultStore.openShift(input),
  closeShift: async (input: {
    countedCashCents: Cents;
    denominations?: CashDenominations;
    closeNote?: string;
  }): Promise<
    CommandResult<{
      expectedCashCents: Cents;
      countedCashCents: Cents;
      differenceCents: Cents;
      neutralDescription: string;
    }>
  > => defaultStore.closeShift(input),

  // Inventory & Scenarios
  receiveDelivery: async (
    input: Parameters<typeof defaultStore.receiveDelivery>[0]
  ): Promise<CommandResult<DeliveryId>> =>
    defaultStore.receiveDelivery(input),
  receiveOatMilkDeliveryShortcut: async (): Promise<CommandResult<DeliveryId>> =>
    defaultStore.receiveDelivery({
      supplier: 'Olympic Dairy & Oat Co.',
      lines: [
        {
          ingredientId: 'ing-oat-milk' as IngredientId,
          quantity: 4400, // +20 medium servings
          costPerUnitCents: 1,
        },
      ],
    }),
  createDeliveryDraft: async (
    input?: Parameters<typeof defaultStore.createDeliveryDraft>[0]
  ) => defaultStore.createDeliveryDraft(input),
  dismissDeliveryRestorationNotice: async (): Promise<CommandResult> =>
    defaultStore.dismissDeliveryRestorationNotice(),
  adjustStock: async (
    ingredientId: IngredientId,
    delta: number,
    note?: string
  ): Promise<CommandResult> =>
    defaultStore.adjustStock(ingredientId, delta, note),
  logWaste: async (
    ingredientId: IngredientId,
    quantity: number,
    note: string
  ): Promise<CommandResult> =>
    defaultStore.logWaste(ingredientId, quantity, note),
  countStock: async (
    input: Parameters<typeof defaultStore.countStock>[0]
  ) => defaultStore.countStock(input),
  setReorderLevel: async (
    ingredientId: IngredientId,
    reorderLevel: number
  ): Promise<CommandResult> =>
    defaultStore.setReorderLevel(ingredientId, reorderLevel),
  toggleProductActive: async (
    productId: ProductId,
    isActive?: boolean
  ): Promise<CommandResult> =>
    defaultStore.toggleProductActive(productId, isActive),
  setModifierAvailability: async (
    optionId: ModifierOptionId,
    isPaused: boolean
  ): Promise<CommandResult> =>
    defaultStore.setModifierAvailability(optionId, isPaused),
  runRushScenario: async (): Promise<CommandResult> =>
    defaultStore.runRushScenario(),

  // Phase 4: Customer QR & Takeaway Commands
  resolveTableToken: async (
    tableIdOrToken: string
  ): Promise<CommandResult<TableTokenResolution>> =>
    defaultStore.resolveTableToken(tableIdOrToken),
  setTableActive: async (
    tableId: TableId,
    isActive: boolean
  ): Promise<CommandResult> => defaultStore.setTableActive(tableId, isActive),
  startGuestSession: async (input: {
    mode: 'TABLE' | 'TAKEAWAY';
    tableIdOrToken?: string;
    customerName?: string;
    customerPhone?: string;
  }): Promise<CommandResult<GuestSessionState>> =>
    defaultStore.startGuestSession(input),
  setAllergyDeclaration: async (
    allergyFlag: AllergyFlag,
    allergyOtherText?: string
  ): Promise<CommandResult<GuestSessionState>> =>
    defaultStore.setAllergyDeclaration(allergyFlag, allergyOtherText),
  setGuestExcludedAllergens: async (
    excludedAllergens: Allergen[]
  ): Promise<CommandResult> =>
    defaultStore.setGuestExcludedAllergens(excludedAllergens),
  setGuestCheckoutPrefs: async (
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
  ): Promise<CommandResult> => defaultStore.setGuestCheckoutPrefs(prefs),
  addGuestLine: async (input: AddLineInput): Promise<CommandResult<OrderLine>> =>
    defaultStore.addGuestLine(input),
  updateGuestLine: async (
    lineId: OrderLineId,
    updates: Partial<AddLineInput>
  ): Promise<CommandResult<OrderLine>> =>
    defaultStore.updateGuestLine(lineId, updates),
  removeGuestLine: async (
    lineId: OrderLineId
  ): Promise<CommandResult<OrderLine>> => defaultStore.removeGuestLine(lineId),
  undoRemoveGuestLine: async (): Promise<CommandResult> =>
    defaultStore.undoRemoveGuestLine(),
  setPickupSlot: async (slotId: string): Promise<CommandResult> =>
    defaultStore.setPickupSlot(slotId),
  placeCustomerOrder: async (
    input?: Parameters<typeof defaultStore.placeCustomerOrder>[0]
  ): Promise<CommandResult<Order>> => defaultStore.placeCustomerOrder(input),
  payCheckBalance: async (input: {
    tableId?: TableId;
    orderId?: OrderId;
    method: 'CARD' | 'WALLET';
    tipCents: Cents;
    idempotencyKey: string;
    simulateDecline?: boolean;
  }): Promise<
    CommandResult<{ paidOrderIds: OrderId[]; totalPaidCents: Cents }>
  > => defaultStore.payCheckBalance(input),
  markUnpaidCollected: async (input: {
    orderId: OrderId;
    method?: PaymentMethod;
    tipCents?: Cents;
  }): Promise<CommandResult<Order>> =>
    defaultStore.markUnpaidCollected(input),
  requestStaff: async (
    tableId: TableId,
    reason?: string
  ): Promise<CommandResult<{ cooldownSeconds: number }>> =>
    defaultStore.requestStaff(tableId, reason),
  reorderFromSession: async (
    pastOrderId: OrderId
  ): Promise<CommandResult<OrderLine[]>> =>
    defaultStore.reorderFromSession(pastOrderId),

  // Phase 5: Manager Admin Commands
  upsertProduct: async (
    input: Parameters<typeof defaultStore.upsertProduct>[0]
  ) => defaultStore.upsertProduct(input),
  setProductActive: async (
    productId: ProductId,
    isActive: boolean
  ): Promise<CommandResult> =>
    defaultStore.setProductActive(productId, isActive),
  archiveProduct: async (productId: ProductId): Promise<CommandResult> =>
    defaultStore.archiveProduct(productId),
  unarchiveProduct: async (productId: ProductId): Promise<CommandResult> =>
    defaultStore.unarchiveProduct(productId),
  duplicateProduct: async (productId: ProductId) =>
    defaultStore.duplicateProduct(productId),
  bulkUpdateProducts: async (
    input: Parameters<typeof defaultStore.bulkUpdateProducts>[0]
  ) => defaultStore.bulkUpdateProducts(input),
  upsertCategory: async (
    input: Parameters<typeof defaultStore.upsertCategory>[0]
  ) => defaultStore.upsertCategory(input),
  reorderCategories: async (orderedIds: Parameters<typeof defaultStore.reorderCategories>[0]) =>
    defaultStore.reorderCategories(orderedIds),
  archiveCategory: async (
    categoryId: Parameters<typeof defaultStore.archiveCategory>[0],
    reassignToCategoryId?: Parameters<typeof defaultStore.archiveCategory>[1]
  ) => defaultStore.archiveCategory(categoryId, reassignToCategoryId),
  upsertModifierGroup: async (
    input: Parameters<typeof defaultStore.upsertModifierGroup>[0]
  ) => defaultStore.upsertModifierGroup(input),
  upsertModifierOption: async (
    input: Parameters<typeof defaultStore.upsertModifierOption>[0]
  ) => defaultStore.upsertModifierOption(input),
  upsertRecipe: async (
    input: Parameters<typeof defaultStore.upsertRecipe>[0]
  ) => defaultStore.upsertRecipe(input),
  upsertIngredient: async (
    input: Parameters<typeof defaultStore.upsertIngredient>[0]
  ) => defaultStore.upsertIngredient(input),
  upsertStaff: async (
    input: Parameters<typeof defaultStore.upsertStaff>[0]
  ) => defaultStore.upsertStaff(input),
  deactivateStaff: async (staffId: StaffId) =>
    defaultStore.deactivateStaff(staffId),
  resetStaffPin: async (staffId: StaffId) =>
    defaultStore.resetStaffPin(staffId),
  setRoster: async (
    input: Parameters<typeof defaultStore.setRoster>[0]
  ) => defaultStore.setRoster(input),
  upsertZone: async (
    input: Parameters<typeof defaultStore.upsertZone>[0]
  ) => defaultStore.upsertZone(input),
  reorderZones: async (orderedZoneIds: string[]) =>
    defaultStore.reorderZones(orderedZoneIds),
  upsertTable: async (
    input: Parameters<typeof defaultStore.upsertTable>[0]
  ) => defaultStore.upsertTable(input),
  rotateTableToken: async (tableId: TableId) =>
    defaultStore.rotateTableToken(tableId),
  updateSettings: async (
    partial: Parameters<typeof defaultStore.updateSettings>[0]
  ) => defaultStore.updateSettings(partial),
  undoSettingsUpdate: async () => defaultStore.undoSettingsUpdate(),
};

export type { AddLineInput, CommandResult, DrinkSizeName, TakePaymentInput };
