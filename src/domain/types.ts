// explain:start domain-model
export type Brand<K, T> = K & { readonly __brand?: T };
export type Cents = number; // Integer cents, e.g. 460 = $4.60

export type CategoryId = Brand<string, 'CategoryId'>;
export type ProductId = Brand<string, 'ProductId'>;
export type IngredientId = Brand<string, 'IngredientId'>;
export type OrderId = Brand<string, 'OrderId'>;
export type OrderLineId = Brand<string, 'OrderLineId'>;
export type TicketId = Brand<string, 'TicketId'>;
export type PaymentId = Brand<string, 'PaymentId'>;
export type RefundId = Brand<string, 'RefundId'>;
export type ShiftId = Brand<string, 'ShiftId'>;
export type StaffId = Brand<string, 'StaffId'>;
export type TableId = Brand<string, 'TableId'>;
// explain:end domain-model

export type ModifierGroupId = Brand<string, 'ModifierGroupId'>;
export type ModifierOptionId = Brand<string, 'ModifierOptionId'>;
export type StockMovementId = Brand<string, 'StockMovementId'>;
export type DeliveryId = Brand<string, 'DeliveryId'>;
export type DeliveryDraftId = Brand<string, 'DeliveryDraftId'>;
export type NotificationId = Brand<string, 'NotificationId'>;
export type DomainEventId = Brand<string, 'DomainEventId'>;
export type DraftId = Brand<string, 'DraftId'>;
export type AuditLogId = Brand<string, 'AuditLogId'>;

export const asId = <T extends string>(value: string): T => value as T;

export type Station = 'BAR' | 'KITCHEN' | 'NONE';
export type StationCode = Station;

export type DrinkArtKey =
  | 'espresso'
  | 'double-espresso'
  | 'americano'
  | 'cappuccino'
  | 'latte'
  | 'flat-white'
  | 'mocha'
  | 'cortado'
  | 'iced-latte'
  | 'cold-brew'
  | 'iced-americano'
  | 'matcha-latte'
  | 'hot-chocolate'
  | 'chai-latte'
  | 'orange-juice'
  | 'sparkling-water'
  | 'tea-cup'
  | 'croissant'
  | 'almond-croissant'
  | 'banana-bread'
  | 'toastie'
  | (string & {});

export type Allergen = 'Dairy' | 'Nut' | 'Gluten' | 'Eggs' | 'Soy' | 'Sesame';

export type AllergyFlag = 'None' | 'Nut' | 'Dairy' | 'Gluten' | 'Other';

export interface Category {
  id: CategoryId;
  name: string;
  slug: string;
  sortOrder: number;
  isArchived?: boolean;
}

export interface Product {
  id: ProductId;
  name: string;
  slug: string;
  categoryId: CategoryId;
  basePriceCents: Cents;
  station: Station;
  prepSeconds: number;
  isActive: boolean;
  isArchived?: boolean;
  description?: string;
  allergens: Allergen[];
  artKey: DrinkArtKey;
  aliases: string[];
  defaultTemperature: 'Hot' | 'Iced';
  /** Temporary operational pause (e.g. "Busy"), distinct from out-of-stock or manager deactivation */
  pausedReason?: string;
  /** Epoch ms on simulated clock when the operational pause expires automatically */
  pausedUntil?: number;
  /** Whether this pause was triggered from a rush suggestion */
  pausedByRushSuggestion?: boolean;
}

export type ModifierGroupCode =
  | 'SIZE'
  | 'MILK'
  | 'SUGAR'
  | 'SHOTS'
  | 'EXTRAS'
  | 'TEMPERATURE';

export interface ModifierGroup {
  id: ModifierGroupId;
  code: ModifierGroupCode;
  name: string;
  required: boolean;
  minChoices: number;
  maxChoices: number;
}

export interface RecipeDelta {
  /** Ingredient added or adjusted when this option is picked */
  ingredientId: IngredientId;
  /** Positive to consume more of this ingredient */
  quantityDelta: number;
  /** When true (e.g. Oat Milk replacing Whole Milk), replaces the base milk line in the recipe */
  replacesBaseMilk?: boolean;
  /** Multiplier applied to base recipe milk quantity based on size */
  scaleWithSize?: boolean;
}

export interface ModifierOption {
  id: ModifierOptionId;
  groupId: ModifierGroupId;
  groupCode: ModifierGroupCode;
  name: string;
  shortLabel: string;
  priceDeltaCents: Cents;
  recipeDelta?: RecipeDelta;
  prepSecondsDelta: number;
  /** Manual manager override to pause a modifier option */
  isPausedByManager?: boolean;
}

export interface ProductModifierLink {
  productId: ProductId;
  groupId: ModifierGroupId;
  requiredOverride?: boolean;
  defaultOptionId?: ModifierOptionId;
}

export type IngredientUnit = 'ml' | 'g' | 'pcs';

export interface Ingredient {
  id: IngredientId;
  name: string;
  unit: IngredientUnit;
  onHand: number;
  reorderLevel: number;
  costPerUnitCents: number;
  isBaseMilk?: boolean;
  supplier?: string;
  isActive?: boolean;
  isArchived?: boolean;
}

export type DrinkSizeName = 'Small' | 'Medium' | 'Large' | 'Standard';

export interface RecipeLine {
  ingredientId: IngredientId;
  quantity: number;
  unit?: string;
}

export interface Recipe {
  id: string;
  productId: ProductId;
  size: DrinkSizeName;
  lines: RecipeLine[];
}

export type OrderSource = 'POS' | 'QR' | 'TAKEAWAY';
export type OrderType = 'DINE_IN' | 'TAKE_AWAY';
export type OrderStatus =
  | 'OPEN'
  | 'SENT'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'CLOSED'
  | 'VOIDED';

export type OrderLineStatus =
  | 'DRAFT'
  | 'SENT'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'REMOVED';

export interface SelectedOptionSnapshot {
  optionId: ModifierOptionId;
  groupCode: ModifierGroupCode;
  name: string;
  priceDeltaCents: Cents;
  prepSecondsDelta: number;
}

export interface OrderLine {
  id: OrderLineId;
  productId: ProductId;
  snapshotName: string;
  artKey: DrinkArtKey;
  station: Station;
  qty: number;
  baseUnitPriceCents: Cents;
  unitPriceCents: Cents; // base + option deltas
  prepSecondsPerUnit: number;
  selectedOptions: SelectedOptionSnapshot[];
  note: string;
  allergyFlag: AllergyFlag;
  allergyOtherText?: string;
  status: OrderLineStatus;
  removedReason?: string;
  isFollowUpAddition?: boolean;
  /** When a line is modified after being sent, stores previous summary for KDS strikethrough */
  previousSummary?: string;
  /** Whether this individual line was marked complete on KDS (for >5 line section progress or line actions) */
  completedOnKds?: boolean;
  completedAt?: number;
  /** Barista remake tracking */
  remakeCount?: number;
  remakeReason?: string;
  remadeAt?: number;
  /** True when added via Guest QR into a table check */
  addedByGuest?: boolean;
  guestName?: string;
}

export interface SplitPayerAssignment {
  payerIndex: number;
  label: string;
  lineIds?: OrderLineId[];
  amountCents: Cents;
  paid: boolean;
  paymentId?: PaymentId;
}

export interface OrderSplitState {
  mode: 'EVEN' | 'BY_ITEM';
  wayCount: number;
  payers: SplitPayerAssignment[];
}

export interface OrderModificationLogEntry {
  id: string;
  timestamp: number;
  description: string;
  previousValue?: string;
  newValue?: string;
  seenAt?: number;
  ticketId?: TicketId;
}

export interface Order {
  id: OrderId;
  orderNumber: number;
  source: OrderSource;
  type: OrderType;
  tableId?: TableId;
  customerName?: string;
  customerPhone?: string;
  status: OrderStatus;
  lines: OrderLine[];
  notes: string;
  createdAt: number; // Epoch ms from simulated clock
  sentAt?: number;
  preparingAt?: number;
  readyAt?: number;
  servedAt?: number;
  closedAt?: number;
  voidedAt?: number;
  voidReason?: string;
  estimatedReadyAt?: number;
  estimatedMinMinutes?: number;
  estimatedMaxMinutes?: number;
  waitReasonSnapshot?: string;
  mergedFromIds?: OrderId[];
  splitState?: OrderSplitState;
  isHistoricalSeed?: boolean;
  /** Phase 4 Guest payment choice */
  paymentTiming?: 'PAY_NOW' | 'PAY_AT_COUNTER';
  /** True when placed by QR/Takeaway with "Pay at the counter" and not yet settled */
  isUnpaidQrOrder?: boolean;
  guestSessionId?: string;
  pickupSlotId?: string;
  pickupSlotLabel?: string;
  /** Timeline of modifications and barista "Seen" acknowledgements */
  modificationHistory?: OrderModificationLogEntry[];
  /** Whether the customer call board has acknowledged this Ready order */
  callBoardAcknowledged?: boolean;
}

export interface OrderDraft {
  id: DraftId;
  label: string;
  savedAt: number;
  type: OrderType;
  tableId?: TableId;
  customerName?: string;
  notes: string;
  lines: OrderLine[];
}

export type TicketStatus = 'NEW' | 'IN_PROGRESS' | 'DONE';

export interface TicketUndoSnapshot {
  previousStatus: TicketStatus;
  previousStartedAt?: number;
  previousDoneAt?: number;
  previousCompletedLineIds: OrderLineId[];
  previousOrderStatus: OrderStatus;
  actionLabel: string;
  timestamp: number;
}

export interface Ticket {
  id: TicketId;
  orderId: OrderId;
  orderNumber: number;
  station: 'BAR' | 'KITCHEN';
  lineIds: OrderLineId[];
  status: TicketStatus;
  createdAt: number;
  startedAt?: number;
  doneAt?: number;
  modifiedFlag: boolean;
  modificationNote?: string;
  /** Previous line summary struck through on the KDS card when modified */
  previousModificationSummary?: string;
  modifiedLineId?: OrderLineId;
  /** Set when the barista taps "Seen" on a modified ticket */
  modificationSeenAt?: number;
  isAddedTicket?: boolean;
  /** Set when an order is modified after its original ticket was already DONE */
  isRedoTicket?: boolean;
  redoOfTicketId?: TicketId;
  /** Individual completed line IDs for section/line progress (e.g. 5/8) */
  completedLineIds?: OrderLineId[];
  /** Problem flagged by barista from long-press sheet */
  problemFlaggedNote?: string;
  /** Snapshot enabling 8-second undo after Start, Done, or line completion */
  lastActionUndoSnapshot?: TicketUndoSnapshot;
}

export type PaymentMethod = 'CASH' | 'CARD' | 'WALLET';
export type PaymentStatus = 'COMPLETED' | 'DECLINED';

export interface Payment {
  id: PaymentId;
  idempotencyKey: string;
  orderId: OrderId;
  shiftId: ShiftId;
  amountCents: Cents; // Principal order amount settled by this payment
  tipCents: Cents;
  tenderedCents: Cents; // For cash: amount handed over; for card/wallet: amountCents + tipCents
  changeDueCents: Cents;
  method: PaymentMethod;
  status: PaymentStatus;
  createdAt: number;
  payerLabel?: string;
  declineReason?: string;
}

export type RefundStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type RefundReason =
  | 'Not served'
  | 'Remade / wrong item'
  | 'Quality issue'
  | 'Customer changed mind'
  | 'Overcharged';

export interface Refund {
  id: RefundId;
  orderId: OrderId;
  orderNumber: number;
  shiftId: ShiftId;
  /** If original shift was already closed at approval time, tracks the open shift it was booked to */
  bookedShiftId?: ShiftId;
  amountCents: Cents;
  reason: RefundReason | string;
  status: RefundStatus;
  paymentMethod: PaymentMethod;
  requestedBy: StaffId;
  approvedBy?: StaffId;
  rejectedBy?: StaffId;
  decisionNote?: string;
  createdAt: number;
  resolvedAt?: number;
}

export interface CashDenominations {
  bills100: number;
  bills50: number;
  bills20: number;
  bills10: number;
  bills5: number;
  bills1: number;
  coins25: number;
  coins10: number;
  coins5: number;
  coins1: number;
}

export interface Shift {
  id: ShiftId;
  staffId: StaffId;
  openedAt: number;
  openingFloatCents: Cents;
  openingDenominations?: CashDenominations;
  closedAt?: number;
  countedCashCents?: Cents;
  closingDenominations?: CashDenominations;
  expectedCashCents: Cents;
  differenceCents?: Cents;
  closeNote?: string;
}

export type StaffRole = 'CASHIER' | 'BARISTA' | 'MANAGER';
export type SessionRole = StaffRole | 'GUEST';

export interface Staff {
  id: StaffId;
  name: string;
  role: StaffRole;
  primaryStation?: 'COUNTER' | 'BAR' | 'KITCHEN' | 'ALL';
  isOnDuty: boolean;
  isActive?: boolean;
  lastActiveAt?: number;
  pinResetAt?: number;
  shiftsWorkedThisWeek?: number;
}

export type WeekdayCode =
  | 'MON'
  | 'TUE'
  | 'WED'
  | 'THU'
  | 'FRI'
  | 'SAT'
  | 'SUN';
export type RosterDay = WeekdayCode;
export type RosterShiftSlot = 'MORNING' | 'MIDDAY' | 'AFTERNOON';
export type WeeklyRoster = Record<
  WeekdayCode,
  Record<RosterShiftSlot, StaffId[]>
>;

export type TableZone = 'Main Room' | 'Courtyard' | string;

export interface DiningZone {
  id: string;
  name: string;
  sortOrder: number;
}

export interface Table {
  id: TableId;
  label: string;
  zone: TableZone;
  seats: number;
  capacity?: number;
  qrToken: string;
  isActive?: boolean;
}

export type StockMovementReason = 'SALE' | 'DELIVERY' | 'WASTE' | 'ADJUSTMENT';
export type StockMovementType = StockMovementReason;
export type WasteReason =
  | 'Spilled'
  | 'Expired'
  | 'Bad shot'
  | 'Remade drink'
  | 'Other'
  | (string & {});

export interface StockMovement {
  id: StockMovementId;
  ingredientId: IngredientId;
  delta: number;
  reason: StockMovementReason;
  orderId?: OrderId;
  lineId?: OrderLineId;
  createdAt: number;
  note?: string;
}

export interface DeliveryLine {
  ingredientId: IngredientId;
  quantity: number;
  costPerUnitCents: Cents;
}

export interface Delivery {
  id: DeliveryId;
  supplier: string;
  receivedAt: number;
  lines: DeliveryLine[];
  idempotencyKey?: string;
  fromDraftId?: DeliveryDraftId;
}

export interface DeliveryDraft {
  id: DeliveryDraftId;
  supplier: string;
  createdAt: number;
  note?: string;
  lines: DeliveryLine[];
}

export type AuditActionType =
  | 'PRICE_CHANGED'
  | 'PRICE_CHANGE'
  | 'PRODUCT_UPDATED'
  | 'PRODUCT_ARCHIVED'
  | 'RECIPE_UPDATED'
  | 'RECIPE_CHANGE'
  | 'REFUND_APPROVED'
  | 'REFUND_REJECTED'
  | 'REFUND_DECIDED'
  | 'DELIVERY_RECEIVED'
  | 'STOCK_COUNTED'
  | 'STOCK_COUNT'
  | 'WASTE_LOGGED'
  | 'REORDER_LEVEL_CHANGED'
  | 'STAFF_UPDATED'
  | 'STAFF_ROLE_CHANGE'
  | 'STAFF_DEACTIVATED'
  | 'ROSTER_UPDATED'
  | 'TABLE_TOKEN_ROTATED'
  | 'SETTINGS_UPDATED'
  | 'SETTINGS_CHANGE'
  | 'MENU'
  | 'RECIPE'
  | 'INVENTORY'
  | 'REFUND'
  | 'STAFF'
  | 'TABLE'
  | 'SETTINGS'
  | 'PAUSE';

export interface AuditLogEntry {
  id: AuditLogId;
  timestamp: number;
  actorStaffId: StaffId;
  actorName: string;
  actorRole?: SessionRole;
  actionType: AuditActionType;
  targetId?: string;
  targetLabel: string;
  beforeValue: string;
  afterValue: string;
  reason?: string;
  note?: string;
  summary?: string;
  beforeSummary?: string;
  afterSummary?: string;
}

export type NotificationTargetRole =
  | 'CASHIER'
  | 'BARISTA'
  | 'MANAGER'
  | 'GUEST'
  | 'ALL';

export interface Notification {
  id: NotificationId;
  targetRole: NotificationTargetRole;
  title: string;
  body: string;
  severity: 'info' | 'warn' | 'danger' | 'ok';
  createdAt: number;
  read: boolean;
  orderId?: OrderId;
  ingredientId?: IngredientId;
  tableId?: TableId;
  suggestedActionLabel?: string;
  suggestedActionProductId?: ProductId;
}

export type DomainEventType =
  | 'OrderStarted'
  | 'DraftSaved'
  | 'LineAdded'
  | 'LineEdited'
  | 'LineRemoved'
  | 'OrderSent'
  | 'TicketFlaggedModified'
  | 'TicketStarted'
  | 'TicketCompleted'
  | 'LineCompleted'
  | 'TicketUndone'
  | 'ModificationAcknowledged'
  | 'LineRemade'
  | 'WasteReported'
  | 'WasteLogged'
  | 'BaristasChanged'
  | 'RushDetected'
  | 'RushCleared'
  | 'PauseSuggested'
  | 'ProductPaused'
  | 'ProductResumed'
  | 'OrderReady'
  | 'OrderHandedOver'
  | 'PaymentTaken'
  | 'SplitProgress'
  | 'OrderServed'
  | 'OrderVoided'
  | 'RefundRequested'
  | 'RefundApproved'
  | 'RefundDecided'
  | 'OrdersMerged'
  | 'StockDepleted'
  | 'StockAlertRaised'
  | 'StockCounted'
  | 'ReorderLevelChanged'
  | 'DeliveryReceived'
  | 'ShiftOpened'
  | 'ShiftClosed'
  | 'GuestSessionStarted'
  | 'GuestOrderPlaced'
  | 'CheckMerged'
  | 'PaymentTakenByGuest'
  | 'UnpaidOrderMarked'
  | 'StaffRequested'
  | 'PickupSlotReserved'
  | 'ProductUpdated'
  | 'ProductArchived'
  | 'RecipeUpdated'
  | 'PriceChanged'
  | 'StaffUpdated'
  | 'RosterUpdated'
  | 'TableUpdated'
  | 'TableTokenRotated'
  | 'SettingsUpdated'
  | 'AuditEntryAdded';

export interface DomainEvent {
  id: DomainEventId;
  type: DomainEventType;
  timestamp: number;
  summary: string;
  surfaceOrigin: 'POS' | 'KDS' | 'CUSTOMER' | 'ADMIN' | 'SYSTEM';
  crossSurfaceEffect: string;
  orderId?: OrderId;
  ticketId?: TicketId;
  ingredientId?: IngredientId;
  shiftId?: ShiftId;
  productId?: ProductId;
  tableId?: TableId;
}

export type AvailabilityStatus = 'AVAILABLE' | 'LOW' | 'UNAVAILABLE' | 'PAUSED';

export interface AvailabilityResult {
  status: AvailabilityStatus;
  servingsRemaining: number;
  limitingIngredientId?: IngredientId;
  limitingIngredientName?: string;
  reason?: string;
  isPaused?: boolean;
  pauseReason?: string;
  pausedUntil?: number;
}

export interface WaitEstimateResult {
  minMinutes: number;
  maxMinutes: number;
  formattedRange: string;
  bottleneckStation: 'BAR' | 'KITCHEN' | 'NONE';
  reason: string;
  barQueueSeconds: number;
  kitchenQueueSeconds: number;
  barTicketCount: number;
  kitchenTicketCount: number;
  baristasOnDuty: number;
  isRushActive: boolean;
}

export type RushLevel = 'NORMAL' | 'BUSY' | 'RUSH';

export interface RushStateResult {
  level: RushLevel;
  ruleFired: string;
  openTicketCount: number;
  queuedItemCount: number;
  baristasOnDuty: number;
  ticketsPerBarista: number;
}

export interface PauseSuggestionItem {
  productId: ProductId;
  productName: string;
  station: Station;
  prepSeconds: number;
  queuedUnitCount: number;
  estimatedSavedMinutesPerOrder: number;
  impactStatement: string;
  affectedProductIds: ProductId[];
  affectedProductNames: string[];
  suggestedDurationMinutes: number;
}

export type TicketTimerTier = 'NORMAL' | 'AGING' | 'LATE' | 'VERY_LATE';

export interface TicketPriorityResult {
  score: number;
  primaryReason: string;
  reasons: string[];
  timerTier: TicketTimerTier;
  elapsedSeconds: number;
  isLatePinned: boolean;
}

export interface GuestSessionState {
  sessionId: string;
  mode: 'TABLE' | 'TAKEAWAY';
  tableId?: TableId;
  qrToken?: string;
  customerName: string;
  customerPhone: string;
  hasAnsweredAllergy: boolean;
  allergyFlag: AllergyFlag;
  allergyOtherText: string;
  excludedAllergens: Allergen[];
  cartLines: OrderLine[];
  selectedPickupSlotId: string;
  paymentChoice: 'PAY_NOW' | 'PAY_AT_COUNTER';
  paymentMethod: 'CARD' | 'WALLET';
  tipMode: '0' | '10' | '15' | '20' | 'CUSTOM';
  customTipCents: Cents;
  simulateDecline: boolean;
  lastSubmittedAt?: number;
  lastRemovedLine?: { line: OrderLine; index: number };
  sessionOrderIds: OrderId[];
  lastMergedIntoOrderId?: OrderId;
  lastSubmissionKey?: string;
  staffRequestLastSentAtByTable: Record<string, number>;
}

export interface PickupSlotOption {
  id: string;
  label: string;
  targetTimestamp: number;
  isAsap: boolean;
  reservedCount: number;
  maxCapacity: number;
  isFull: boolean;
}

export interface SessionState {
  role: SessionRole;
  staffId?: StaffId;
  tableId?: TableId;
}

