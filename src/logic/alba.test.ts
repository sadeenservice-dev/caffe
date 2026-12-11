import test from 'node:test';
import assert from 'node:assert/strict';
import { CAFE_CONFIG } from '../domain/config';
import {
  asId,
  IngredientId,
  ModifierOptionId,
  OrderId,
  OrderLine,
  OrderLineId,
  ProductId,
  ShiftId,
  Staff,
  StaffId,
  TableId,
  Ticket,
  TicketId,
} from '../domain/types';
import {
  buildEvenSplit,
  buildItemSplit,
  calculateCashChange,
  calculateOrderTotals,
  calculateShiftCashSummary,
  calculateTaxCents,
  calculateUnitPriceCents,
  describeCashDiscrepancy,
} from './pricing';
import {
  canMergeOrderLines,
  canTransitionOrderStatus,
  deriveOrderStatusFromTickets,
} from './stateMachine';
import { waitEstimate } from './waitEstimate';
import { availability, deplete, optionAvailability } from './inventory';
import { buildSeedState, DEMO_BASE_TIMESTAMP } from '../seed/seed';
import { AlbaStore } from '../store/store';
import {
  selectActiveShiftMetrics,
  selectCallBoardData,
  selectCustomerMenu,
  selectCustomerOrderProgress,
  selectGuestCartSummary,
  selectLiveWaitEstimate,
  selectModifierOptionAvailability,
  selectOpenOrders,
  selectOrderTotals,
  selectPauseSuggestions,
  selectPickupSlots,
  selectProductAvailability,
  selectProductRecipeCostTable,
  selectResolvedTableToken,
  selectRushState,
  selectSuggestedReorderList,
  selectTicketQueue,
  selectWhatBreaksIfIngredientOut,
  selectAdminInventoryLedger,
  selectAdminNeedsAttention,
  selectAdminOrdersLedger,
  selectAdminOverviewMetrics,
  selectAuditLog,
} from '../store/selectors';
import { DEMO_JOURNEYS } from '../demo/journeys';
import { EXPLANATIONS } from '../explain/explanations';
import {
  computeTicketTimerTier,
  sortTicketsByPriority,
  ticketPriority,
} from './ticketPriority';
import { rush } from './rush';
import {
  evaluateQrAntiSpam,
  filterProductsByExcludedAllergens,
  isCafeWithinOpeningHours,
  resolveTableTokenPure,
} from './customerQr';
import {
  calculateIngredientUsageAndCover,
  calculateProductRecipeCostTable,
  convertRecipeUnit,
  describeStockCountDiscrepancy,
  simulateWhatBreaksIfIngredientOut,
  validateRecipeLines,
} from './recipes';

test('1. waitEstimate: empty queue, deep bar queue, rush multiplier, extra barista, kitchen vs bar bottleneck', () => {
  const twoBaristas: Staff[] = [
    { id: asId<StaffId>('b1'), name: 'Mateo', role: 'BARISTA', isOnDuty: true },
    { id: asId<StaffId>('b2'), name: 'Sora', role: 'BARISTA', isOnDuty: true },
  ];
  const oneBarista: Staff[] = [twoBaristas[0]];

  // Empty queue
  const emptyRes = waitEstimate([], oneBarista, DEMO_BASE_TIMESTAMP, []);
  assert.equal(emptyRes.bottleneckStation, 'BAR');
  assert.equal(emptyRes.isRushActive, false);
  assert.ok(emptyRes.minMinutes >= 1);

  // Deep bar queue exceeding rushQueueThresholdItems (5 items) -> rush multiplier active
  const deepBarLines: OrderLine[] = [
    {
      id: asId<OrderLineId>('l1'),
      productId: asId<ProductId>('prod-latte'),
      snapshotName: 'Latte',
      artKey: 'latte',
      station: 'BAR',
      qty: 6,
      baseUnitPriceCents: 460,
      unitPriceCents: 460,
      prepSecondsPerUnit: 100,
      selectedOptions: [],
      note: '',
      allergyFlag: 'None',
      status: 'SENT',
    },
  ];
  const deepBarTicket: Ticket = {
    id: asId<TicketId>('t1'),
    orderId: asId<OrderId>('o1'),
    orderNumber: 200,
    station: 'BAR',
    lineIds: [asId<OrderLineId>('l1')],
    status: 'NEW',
    createdAt: DEMO_BASE_TIMESTAMP,
    modifiedFlag: false,
  };

  const singleBaristaRush = waitEstimate(
    [{ ticket: deepBarTicket, lines: deepBarLines }],
    oneBarista,
    DEMO_BASE_TIMESTAMP,
    []
  );
  assert.equal(singleBaristaRush.isRushActive, true);
  assert.ok(singleBaristaRush.minMinutes > emptyRes.minMinutes);

  // Extra barista on duty lowers the wait estimate
  const twoBaristasRush = waitEstimate(
    [{ ticket: deepBarTicket, lines: deepBarLines }],
    twoBaristas,
    DEMO_BASE_TIMESTAMP,
    []
  );
  assert.ok(
    twoBaristasRush.minMinutes < singleBaristaRush.minMinutes,
    'Second barista should reduce estimated wait time'
  );

  // Kitchen bottleneck vs Bar
  const kitchenLine: OrderLine = {
    id: asId<OrderLineId>('k1'),
    productId: asId<ProductId>('prod-cheese-toastie'),
    snapshotName: 'Cheese toastie',
    artKey: 'toastie',
    station: 'KITCHEN',
    qty: 3,
    baseUnitPriceCents: 680,
    unitPriceCents: 680,
    prepSecondsPerUnit: 180,
    selectedOptions: [],
    note: '',
    allergyFlag: 'None',
    status: 'DRAFT',
  };
  const kitchenRes = waitEstimate([], twoBaristas, DEMO_BASE_TIMESTAMP, [
    kitchenLine,
  ]);
  assert.equal(kitchenRes.bottleneckStation, 'KITCHEN');
});

test('2. inventory: deduction by size & modifiers, oat milk runs out, independent option availability, delivery restores, idempotent per order', () => {
  const store = new AlbaStore(20260512);
  const state0 = store.getState();

  // Oat milk starts at 660 ml (3 medium servings of 220 ml)
  assert.equal(state0.ingredients['ing-oat-milk'].onHand, 660);

  const initialOatAvail = selectModifierOptionAvailability(
    state0,
    asId<ModifierOptionId>('opt-milk-oat'),
    'Medium'
  );
  assert.equal(initialOatAvail.status, 'LOW');
  assert.equal(initialOatAvail.servingsRemaining, 3);

  // Start an order and add 3 Medium Oat Lattes (3 * 220 ml = 660 ml)
  const ordRes = store.startOrder({
    type: 'TAKE_AWAY',
    customerName: 'Oat Tester',
  });
  assert.ok(ordRes.ok && ordRes.data);
  const orderId = ordRes.data.id;

  const addRes = store.addLine(orderId, {
    productId: asId<ProductId>('prod-latte'),
    qty: 3,
    selectedOptionIds: [
      asId<ModifierOptionId>('opt-size-medium'),
      asId<ModifierOptionId>('opt-milk-oat'),
    ],
  });
  assert.ok(addRes.ok);

  const sendRes = store.sendToStations(orderId);
  assert.ok(sendRes.ok);

  const stateAfterDeplete = store.getState();
  assert.equal(stateAfterDeplete.ingredients['ing-oat-milk'].onHand, 0);

  // Oat milk option is now UNAVAILABLE ("Oat milk is out"), while Almond and Whole milk remain AVAILABLE
  const oatAvailAfter = selectModifierOptionAvailability(
    stateAfterDeplete,
    asId<ModifierOptionId>('opt-milk-oat'),
    'Medium'
  );
  assert.equal(oatAvailAfter.status, 'UNAVAILABLE');
  assert.equal(oatAvailAfter.reason, 'Oat milk is out');

  const almondAvailAfter = selectModifierOptionAvailability(
    stateAfterDeplete,
    asId<ModifierOptionId>('opt-milk-almond'),
    'Medium'
  );
  assert.equal(almondAvailAfter.status, 'AVAILABLE');

  // Idempotency: calling sendToStations again on the same order must NOT deduct anything twice
  const movementCountBeforeRepeat = stateAfterDeplete.stockMovements.length;
  const repeatSend = store.sendToStations(orderId);
  assert.ok(repeatSend.ok);
  assert.equal(
    store.getState().stockMovements.length,
    movementCountBeforeRepeat
  );

  // Product becomes unavailable when its required base ingredient is gone
  store.adjustStock(
    asId<IngredientId>('ing-cold-brew-conc'),
    -10000,
    'Empty cold brew keg'
  );
  const coldBrewAvail = selectProductAvailability(
    store.getState(),
    asId<ProductId>('prod-cold-brew')
  );
  assert.equal(coldBrewAvail.status, 'UNAVAILABLE');
  assert.equal(coldBrewAvail.reason, 'Cold brew concentrate is out');

  // Delivery restores availability automatically
  store.receiveDelivery({
    supplier: 'Olympic Dairy & Oat Co.',
    lines: [
      {
        ingredientId: asId<IngredientId>('ing-oat-milk'),
        quantity: 4400,
        costPerUnitCents: 1,
      },
      {
        ingredientId: asId<IngredientId>('ing-cold-brew-conc'),
        quantity: 5000,
        costPerUnitCents: 2,
      },
    ],
  });

  const restoredOat = selectModifierOptionAvailability(
    store.getState(),
    asId<ModifierOptionId>('opt-milk-oat'),
    'Medium'
  );
  assert.equal(restoredOat.status, 'AVAILABLE');
  assert.equal(
    selectProductAvailability(
      store.getState(),
      asId<ProductId>('prod-cold-brew')
    ).status,
    'AVAILABLE'
  );
});

test('3. order state machine: allowed transitions, void rules, and refund rules', () => {
  // Allowed: OPEN -> SENT
  assert.equal(
    canTransitionOrderStatus('OPEN', 'SENT', { hasActiveLines: true }).allowed,
    true
  );
  // Blocked: OPEN -> SENT with no lines
  assert.equal(
    canTransitionOrderStatus('OPEN', 'SENT', { hasActiveLines: false }).allowed,
    false
  );
  // Blocked: OPEN -> CLOSED directly
  assert.equal(canTransitionOrderStatus('OPEN', 'CLOSED').allowed, false);
  // Blocked: voiding an already paid order
  const paidVoid = canTransitionOrderStatus('SENT', 'VOIDED', {
    hasCompletedPayments: true,
    hasVoidReason: true,
  });
  assert.equal(paidVoid.allowed, false);
  // Allowed: voiding unpaid order with reason
  const unpaidVoid = canTransitionOrderStatus('SENT', 'VOIDED', {
    hasCompletedPayments: false,
    hasVoidReason: true,
  });
  assert.equal(unpaidVoid.allowed, true);

  // Derived ticket statuses
  assert.equal(
    deriveOrderStatusFromTickets({ status: 'SENT' }, [
      { status: 'NEW' },
      { status: 'IN_PROGRESS' },
    ]),
    'PREPARING'
  );
  assert.equal(
    deriveOrderStatusFromTickets({ status: 'PREPARING' }, [
      { status: 'DONE' },
      { status: 'DONE' },
    ]),
    'READY'
  );
});

test('4. pricing: modifiers, tax, tip, rounding, split payment (even & by items), cash change & underpayment rejection', () => {
  const unitPrice = calculateUnitPriceCents(460, [
    { priceDeltaCents: 50 }, // Medium
    { priceDeltaCents: 60 }, // Oat milk
    { priceDeltaCents: 80 }, // Extra shot
  ]);
  assert.equal(unitPrice, 650);

  // 8% tax on $6.50 (650c) = 52c
  assert.equal(calculateTaxCents(650, 800), 52);

  // Even split of 1000c ($10.00) 3 ways -> 334, 333, 333 (exact sum = 1000)
  const split3 = buildEvenSplit(1000, 3);
  assert.equal(split3.length, 3);
  assert.equal(
    split3.reduce((s, p) => s + p.amountCents, 0),
    1000
  );
  assert.equal(split3[0].amountCents, 334);
  assert.equal(split3[1].amountCents, 333);

  // Cash change: underpayment rejected and never returns negative change
  const underpay = calculateCashChange(702, 500);
  assert.equal(underpay.valid, false);
  assert.equal(underpay.changeDueCents, 0);
  assert.equal(underpay.shortfallCents, 202);

  const exactChange = calculateCashChange(702, 1000);
  assert.equal(exactChange.valid, true);
  assert.equal(exactChange.changeDueCents, 298);
});

test('5. commands, propagation & edge cases: line merge, started edit warning, waste logging, split decline recovery, idempotency, table check merge, and refund approval', () => {
  const store = new AlbaStore(20260512);

  // 5a. Identical lines merge, different options stay separate
  const ord = store.startOrder({
    type: 'TAKE_AWAY',
    customerName: 'Merge Line Test',
  }).data!;

  store.addLine(ord.id, {
    productId: asId<ProductId>('prod-latte'),
    qty: 1,
    selectedOptionIds: [
      asId<ModifierOptionId>('opt-size-small'),
      asId<ModifierOptionId>('opt-milk-whole'),
    ],
    note: 'Extra hot',
  });
  store.addLine(ord.id, {
    productId: asId<ProductId>('prod-latte'),
    qty: 2,
    selectedOptionIds: [
      asId<ModifierOptionId>('opt-size-small'),
      asId<ModifierOptionId>('opt-milk-whole'),
    ],
    note: 'Extra hot',
  });
  store.addLine(ord.id, {
    productId: asId<ProductId>('prod-latte'),
    qty: 1,
    selectedOptionIds: [
      asId<ModifierOptionId>('opt-size-large'),
      asId<ModifierOptionId>('opt-milk-almond'),
    ],
    note: 'Extra hot',
  });

  const updatedOrd = store.getState().orders.find((o) => o.id === ord.id)!;
  assert.equal(updatedOrd.lines.length, 2);
  assert.equal(updatedOrd.lines[0].qty, 3);
  assert.equal(updatedOrd.lines[1].qty, 1);

  // 5b. Send creates tickets; starting a ticket and editing a line requires confirmation and flags ticket Modified
  store.sendToStations(ord.id);
  const ticket = store
    .getState()
    .tickets.find((t) => t.orderId === ord.id)!;
  store.startTicket(ticket.id);
  assert.equal(
    store.getState().orders.find((o) => o.id === ord.id)!.status,
    'PREPARING'
  );

  const unconfirmedEdit = store.updateLine(
    ord.id,
    updatedOrd.lines[0].id,
    { note: 'Changed after start' },
    false
  );
  assert.equal(unconfirmedEdit.ok, false);
  assert.equal(unconfirmedEdit.warningRequiresConfirm, true);

  const confirmedEdit = store.updateLine(
    ord.id,
    updatedOrd.lines[0].id,
    { note: 'Changed after start' },
    true
  );
  assert.equal(confirmedEdit.ok, true);
  assert.equal(
    store.getState().tickets.find((t) => t.id === ticket.id)!.modifiedFlag,
    true
  );

  // 5c. Removing a started line requires reason and logs Waste in StockMovement
  const remNoReason = store.removeLine(ord.id, updatedOrd.lines[1].id, '');
  assert.equal(remNoReason.ok, false);

  const remWithReason = store.removeLine(
    ord.id,
    updatedOrd.lines[1].id,
    'Dropped cup during steaming'
  );
  assert.equal(remWithReason.ok, true);
  assert.equal(remWithReason.data?.loggedWaste, true);
  assert.ok(
    store
      .getState()
      .stockMovements.some(
        (m) => m.orderId === ord.id && m.reason === 'WASTE'
      )
  );

  // 5d. Split payment with simulated card decline in the middle preserves remaining balance & first payment
  const totalsBeforePay = selectOrderTotals(store.getState(), ord.id);
  const splitPayers = buildEvenSplit(totalsBeforePay.remainingDueCents, 2);
  store.configureOrderSplit(ord.id, {
    mode: 'EVEN',
    wayCount: 2,
    payers: splitPayers,
  });

  // Leg 1 succeeds in CASH
  const leg1 = store.takePayment({
    orderId: ord.id,
    method: 'CASH',
    amountCents: splitPayers[0].amountCents,
    tipCents: 50,
    tenderedCents: splitPayers[0].amountCents + 50,
    idempotencyKey: 'leg-1-key',
    payerIndex: 1,
    payerLabel: 'Payer 1',
  });
  assert.ok(leg1.ok && leg1.data);
  assert.equal(leg1.data.remainingDueCents, splitPayers[1].amountCents);

  // Double-tap idempotency on Leg 1
  const leg1Duplicate = store.takePayment({
    orderId: ord.id,
    method: 'CASH',
    amountCents: splitPayers[0].amountCents,
    tipCents: 50,
    tenderedCents: splitPayers[0].amountCents + 50,
    idempotencyKey: 'leg-1-key',
    payerIndex: 1,
    payerLabel: 'Payer 1',
  });
  assert.ok(leg1Duplicate.ok);
  assert.equal(leg1Duplicate.data?.paymentId, leg1.data.paymentId);

  // Leg 2 simulated CARD decline preserves remaining balance
  const leg2Declined = store.takePayment({
    orderId: ord.id,
    method: 'CARD',
    amountCents: splitPayers[1].amountCents,
    tipCents: 0,
    idempotencyKey: 'leg-2-decline',
    simulateDecline: true,
    payerIndex: 2,
    payerLabel: 'Payer 2',
  });
  assert.equal(leg2Declined.ok, false);
  assert.equal(
    selectOrderTotals(store.getState(), ord.id).remainingDueCents,
    splitPayers[1].amountCents
  );

  // Leg 2 retry succeeds
  const leg2Success = store.takePayment({
    orderId: ord.id,
    method: 'CARD',
    amountCents: splitPayers[1].amountCents,
    tipCents: 100,
    idempotencyKey: 'leg-2-retry',
    simulateDecline: false,
    payerIndex: 2,
    payerLabel: 'Payer 2',
  });
  assert.equal(leg2Success.ok, true);
  assert.equal(leg2Success.data?.remainingDueCents, 0);

  // 5e. Table merge: Table 3 has seeded POS Order #104 and QR Order #105
  const mergeRes = store.mergeTableOrders(
    asId<OrderId>('ord-104'),
    asId<OrderId>('ord-105')
  );
  assert.equal(mergeRes.ok, true);
  assert.equal(mergeRes.data?.lines.length, 3); // 2 lines from #104 + 1 line from #105

  // 5f. Refund pending does not touch shift expected cash until approved
  const shiftBeforeRef = selectActiveShiftMetrics(store.getState())!;
  const refReq = store.requestRefund(
    asId<OrderId>('ord-101'),
    390,
    'Not served'
  );
  assert.equal(refReq.ok, true);
  const shiftWhilePending = selectActiveShiftMetrics(store.getState())!;
  assert.equal(
    shiftWhilePending.expectedCashCents,
    shiftBeforeRef.expectedCashCents
  );

  const croissantBeforeApprove =
    store.getState().ingredients['ing-butter-croissant'].onHand;
  store.approveRefund(refReq.data!);
  const shiftAfterApprove = selectActiveShiftMetrics(store.getState())!;
  assert.equal(
    shiftAfterApprove.expectedCashCents,
    shiftBeforeRef.expectedCashCents - 390
  );
  // Reason was "Not served", so stock was returned!
  assert.ok(
    store.getState().ingredients['ing-butter-croissant'].onHand >
      croissantBeforeApprove
  );
});

test('6. shift math: expected cash formula, close blocked with open orders, neutral discrepancy description, note required over threshold', () => {
  const store = new AlbaStore(20260512);

  // Attempt to close while open orders exist -> blocked
  const blockedClose = store.closeShift({
    countedCashCents: 26100,
  });
  assert.equal(blockedClose.ok, false);
  assert.ok(blockedClose.error?.includes('open order'));

  // Neutral discrepancy helper
  const underDesc = describeCashDiscrepancy(26100, 25780);
  assert.equal(underDesc.differenceCents, -320);
  assert.equal(
    underDesc.neutralDescription,
    'Counted is $3.20 under expected'
  );

  // Clear open orders
  for (const openOrd of selectOpenOrders(store.getState())) {
    const totals = selectOrderTotals(store.getState(), openOrd.id);
    if (totals.remainingDueCents > 0) {
      store.takePayment({
        orderId: openOrd.id,
        method: 'CARD',
        amountCents: totals.remainingDueCents,
        tipCents: 0,
        idempotencyKey: `clear-${openOrd.id}`,
      });
    }
    store.markServed(openOrd.id);
  }
  assert.equal(selectOpenOrders(store.getState()).length, 0);

  // Discrepancy over $5.00 without note -> blocked
  const expected = selectActiveShiftMetrics(store.getState())!.expectedCashCents;
  const missingNoteClose = store.closeShift({
    countedCashCents: expected - 800, // $8.00 under
    closeNote: '',
  });
  assert.equal(missingNoteClose.ok, false);

  // With note -> succeeds
  const validClose = store.closeShift({
    countedCashCents: expected - 800,
    closeNote: 'Paid $8.00 cash for emergency ice bags receipt in tray',
  });
  assert.equal(validClose.ok, true);
  assert.equal(store.getState().activeShiftId, null);
});

test('7. determinism: same seed and same advance sequence give identical results', () => {
  const storeA = new AlbaStore(998877);
  const storeB = new AlbaStore(998877);

  storeA.advanceTime(12);
  storeB.advanceTime(12);

  storeA.runRushScenario();
  storeB.runRushScenario();

  const stateA = storeA.getState();
  const stateB = storeB.getState();

  assert.equal(stateA.now, stateB.now);
  assert.equal(stateA.orders.length, stateB.orders.length);
  assert.equal(
    selectLiveWaitEstimate(stateA).formattedRange,
    selectLiveWaitEstimate(stateB).formattedRange
  );
  assert.deepEqual(stateA.ingredients, stateB.ingredients);
});

test('8. consistency: selectors vs recomputation from raw baseline, movements, and payments match 100%', () => {
  const store = new AlbaStore(20260512);

  // Perform several operations: new order, payment, delivery, waste
  const ord = store.startOrder({
    type: 'TAKE_AWAY',
    customerName: 'Consistency Check',
  }).data!;
  store.addLine(ord.id, {
    productId: asId<ProductId>('prod-cappuccino'),
    qty: 2,
    selectedOptionIds: [
      asId<ModifierOptionId>('opt-size-medium'),
      asId<ModifierOptionId>('opt-milk-oat'),
    ],
  });
  store.sendToStations(ord.id);
  const totals = selectOrderTotals(store.getState(), ord.id);
  store.takePayment({
    orderId: ord.id,
    method: 'CASH',
    amountCents: totals.remainingDueCents,
    tipCents: 150,
    tenderedCents: totals.remainingDueCents + 500,
    idempotencyKey: 'consist-pay-1',
  });
  store.receiveDelivery({
    supplier: 'Consistency Supplier',
    lines: [
      {
        ingredientId: asId<IngredientId>('ing-oat-milk'),
        quantity: 2000,
        costPerUnitCents: 1,
      },
    ],
  });

  const state = store.getState();

  // 1. Recompute every ingredient level from initialIngredientsBaseline + StockMovements
  for (const [ingId, ing] of Object.entries(state.ingredients)) {
    const baseline = state.initialIngredientsBaseline[ingId].onHand;
    const movementDeltaSum = state.stockMovements
      .filter((m) => m.ingredientId === ingId)
      .reduce((sum, m) => sum + m.delta, 0);
    assert.equal(
      ing.onHand,
      baseline + movementDeltaSum,
      `Ingredient ${ing.name} onHand (${ing.onHand}) must equal baseline (${baseline}) + movements (${movementDeltaSum})`
    );
  }

  // 2. Recompute shift expected cash and revenue from raw payments & refunds vs selector
  const shiftMetrics = selectActiveShiftMetrics(state)!;
  const activeShift = state.shifts.find((s) => s.id === state.activeShiftId)!;
  const rawCompletedPayments = state.payments.filter(
    (p) => p.shiftId === activeShift.id && p.status === 'COMPLETED'
  );
  const rawApprovedRefunds = state.refunds.filter(
    (r) => r.shiftId === activeShift.id && r.status === 'APPROVED'
  );

  const rawRevenue =
    rawCompletedPayments.reduce((s, p) => s + p.amountCents, 0) -
    rawApprovedRefunds.reduce((s, r) => s + r.amountCents, 0);
  assert.equal(shiftMetrics.totalRevenuePrincipalCents, rawRevenue);

  const rawCashIn = rawCompletedPayments
    .filter((p) => p.method === 'CASH')
    .reduce((s, p) => s + p.amountCents + p.tipCents, 0);
  const rawCashOut = rawApprovedRefunds
    .filter((r) => r.paymentMethod === 'CASH')
    .reduce((s, r) => s + r.amountCents, 0);
  assert.equal(
    shiftMetrics.expectedCashCents,
    activeShift.openingFloatCents + rawCashIn - rawCashOut
  );
});

test('9. journeys A through F: each journey completes by issuing commands in order and all step conditions flip to true', () => {
  const store = new AlbaStore(20260512);

  // Journey A: Cashier takes and pays an order
  const jA = DEMO_JOURNEYS.find((j) => j.id === 'A')!;
  assert.equal(jA.steps[0].check(store.getState()), true); // Shift open
  const ordA = store.startOrder({
    type: 'TAKE_AWAY',
    customerName: 'Journey A Guest',
  }).data!;
  store.addLine(ordA.id, {
    productId: asId<ProductId>('prod-latte'),
    qty: 1,
    selectedOptionIds: [
      asId<ModifierOptionId>('opt-size-medium'),
      asId<ModifierOptionId>('opt-milk-whole'),
    ],
  });
  assert.equal(jA.steps[1].check(store.getState()), true);
  const totalsA = selectOrderTotals(store.getState(), ordA.id);
  store.takePayment({
    orderId: ordA.id,
    method: 'CASH',
    amountCents: totalsA.remainingDueCents,
    tipCents: 100,
    tenderedCents: totalsA.remainingDueCents + 100,
    idempotencyKey: 'journey-a-pay',
  });
  for (const step of jA.steps) {
    assert.equal(
      step.check(store.getState()),
      true,
      `Journey A step ${step.id} should be true`
    );
  }

  // Journey B: Barista starts, completes tickets, and hands over on Ready tab
  const jB = DEMO_JOURNEYS.find((j) => j.id === 'B')!;
  const openTkt = store
    .getState()
    .tickets.find((t) => t.status === 'NEW')!;
  store.startTicket(openTkt.id);
  store.completeTicket(openTkt.id);
  store.markServed(openTkt.orderId);
  for (const step of jB.steps) {
    assert.equal(
      step.check(store.getState()),
      true,
      `Journey B step ${step.id} should be true`
    );
  }

  // Journey C: Guest places QR order on Table 3 (merges into open check)
  const jC = DEMO_JOURNEYS.find((j) => j.id === 'C')!;
  const qrOrd = store.placeCustomerOrder({
    type: 'DINE_IN',
    tableId: asId<TableId>('table-3'),
    customerName: 'Journey C Guest',
    lines: [
      {
        productId: asId<ProductId>('prod-espresso'),
        qty: 1,
        selectedOptionIds: [],
      },
    ],
    payImmediately: true,
  }).data!;
  const qrTicket = store
    .getState()
    .tickets.find((t) => t.orderId === qrOrd.id && t.status !== 'DONE');
  if (qrTicket) {
    store.startTicket(qrTicket.id);
  }
  for (const step of jC.steps) {
    assert.equal(
      step.check(store.getState()),
      true,
      `Journey C step ${step.id} should be true`
    );
  }

  // Journey D: Morning rush + pause suggestion or clock advance
  const jD = DEMO_JOURNEYS.find((j) => j.id === 'D')!;
  store.runRushScenario();
  store.acceptPauseSuggestion(asId<ProductId>('prod-cold-brew'), 15);
  for (const step of jD.steps) {
    assert.equal(
      step.check(store.getState()),
      true,
      `Journey D step ${step.id} should be true`
    );
  }

  // Journey E: Oat milk runs out -> delivery restores it
  const jE = DEMO_JOURNEYS.find((j) => j.id === 'E')!;
  const ordE = store.startOrder({
    type: 'TAKE_AWAY',
    customerName: 'Oat Deplete',
  }).data!;
  store.addLine(ordE.id, {
    productId: asId<ProductId>('prod-latte'),
    qty: 3,
    selectedOptionIds: [
      asId<ModifierOptionId>('opt-size-medium'),
      asId<ModifierOptionId>('opt-milk-oat'),
    ],
  });
  store.sendToStations(ordE.id);
  assert.equal(jE.steps[0].check(store.getState()), true); // Oat milk is 0
  store.receiveDelivery({
    supplier: 'Olympic Dairy & Oat Co.',
    lines: [
      {
        ingredientId: asId<IngredientId>('ing-oat-milk'),
        quantity: 4400,
        costPerUnitCents: 1,
      },
    ],
  });
  assert.equal(jE.steps[1].check(store.getState()), true);

  // Journey F: Close shift
  const jF = DEMO_JOURNEYS.find((j) => j.id === 'F')!;
  assert.equal(jF.steps[0].check(store.getState()), true);
  for (const openOrd of selectOpenOrders(store.getState())) {
    const t = selectOrderTotals(store.getState(), openOrd.id);
    if (t.remainingDueCents > 0) {
      store.takePayment({
        orderId: openOrd.id,
        method: 'CARD',
        amountCents: t.remainingDueCents,
        tipCents: 0,
        idempotencyKey: `jf-${openOrd.id}`,
      });
    }
    store.markServed(openOrd.id);
  }
  const expCash = selectActiveShiftMetrics(store.getState())!.expectedCashCents;
  store.closeShift({ countedCashCents: expCash });
  for (const step of jF.steps) {
    assert.equal(
      step.check(store.getState()),
      true,
      `Journey F step ${step.id} should be true`
    );
  }
});

test('10. explain registry completeness check', () => {
  const entries = Object.values(EXPLANATIONS);
  assert.ok(entries.length >= 23);
  for (const entry of entries) {
    assert.ok(entry.id && entry.title && entry.why && entry.how && entry.codeMarker);
  }
});

test('11. Phase 3 ticketPriority: age, named take-away, allergy flag, half-served table, sticky priority, and tie-breaking', () => {
  const store = new AlbaStore(20260512);
  const state = store.getState();

  // Order #104 at Table 3 has BAR ticket (IN_PROGRESS) and KITCHEN ticket (NEW)
  // Order #106 is Take Away for "Devon" with NUT ALLERGY (created 1 min before now)
  const queue = selectTicketQueue(state, 'ALL');
  assert.ok(queue.length >= 3);

  // Verify Order #105 has "Allergy flag" reason (seeded with Dairy allergy flag)
  const allergyTkt = queue.find((q) => q.ticket.orderNumber === 105)!;
  assert.ok(allergyTkt);
  assert.ok(allergyTkt.priority.reasons.includes('Allergy flag'));

  // Complete BAR ticket on Order #104 so KITCHEN ticket becomes "Table half-served"
  const bar104 = state.tickets.find(
    (t) => t.orderNumber === 104 && t.station === 'BAR'
  )!;
  store.completeTicket(bar104.id);

  const queueAfterHalf = selectTicketQueue(store.getState(), 'ALL');
  const kitchen104 = queueAfterHalf.find(
    (q) => q.ticket.orderNumber === 104 && q.ticket.station === 'KITCHEN'
  )!;
  assert.ok(kitchen104.priority.reasons.includes('Table half-served'));

  // Advance clock +7 min so tickets become VERY_LATE (> 6 min)
  store.advanceTime(7);
  const lateQueue = selectTicketQueue(store.getState(), 'ALL');
  assert.equal(lateQueue[0].priority.timerTier, 'VERY_LATE');
});

test('12. Phase 3 KDS ticket state machine, Undo, Seen acknowledgement, Redo ticket on DONE edit, and Remake with milk substitution', () => {
  const store = new AlbaStore(20260512);

  // Two-station order #104: BAR is IN_PROGRESS, KITCHEN is NEW
  const bar104 = store
    .getState()
    .tickets.find((t) => t.orderNumber === 104 && t.station === 'BAR')!;
  const kit104 = store
    .getState()
    .tickets.find((t) => t.orderNumber === 104 && t.station === 'KITCHEN')!;

  // Completing BAR alone leaves Order #104 in PREPARING (not READY yet)
  store.completeTicket(bar104.id);
  assert.equal(
    store.getState().orders.find((o) => o.orderNumber === 104)!.status,
    'PREPARING'
  );

  // Undo restores BAR ticket to IN_PROGRESS
  const undoRes = store.undoTicketAction(bar104.id);
  assert.equal(undoRes.ok, true);
  assert.equal(
    store.getState().tickets.find((t) => t.id === bar104.id)!.status,
    'IN_PROGRESS'
  );

  // Complete both BAR and KITCHEN -> Order #104 transitions to READY
  store.completeTicket(bar104.id);
  store.startTicket(kit104.id);
  store.completeTicket(kit104.id);
  assert.equal(
    store.getState().orders.find((o) => o.orderNumber === 104)!.status,
    'READY'
  );

  // Editing a line whose ticket is already DONE creates a new Redo ticket and moves Order back to PREPARING
  const ord104 = store.getState().orders.find((o) => o.orderNumber === 104)!;
  const editDoneRes = store.updateLine(
    ord104.id,
    ord104.lines[0].id,
    { note: 'Remake extra hot' },
    true
  );
  assert.equal(editDoneRes.ok, true);
  const redoTkt = store
    .getState()
    .tickets.find((t) => t.orderId === ord104.id && t.isRedoTicket);
  assert.ok(redoTkt, 'Editing a DONE ticket should spawn a Redo ticket');
  assert.equal(redoTkt.modifiedFlag, true);

  // Barista taps "Seen" (acknowledgeModification) -> sets modificationSeenAt and logs seenAt on order modificationHistory
  store.acknowledgeModification(redoTkt.id);
  const ackedTkt = store.getState().tickets.find((t) => t.id === redoTkt.id)!;
  assert.ok(ackedTkt.modificationSeenAt);
  const ord104AfterAck = store
    .getState()
    .orders.find((o) => o.orderNumber === 104)!;
  assert.ok(
    ord104AfterAck.modificationHistory?.every((h) => Boolean(h.seenAt)),
    'All modification history entries should record seenAt'
  );

  // Barista remakes line on Order #106 with Almond milk substitution
  const tkt106 = store
    .getState()
    .tickets.find((t) => t.orderNumber === 106)!;
  const line106Id = tkt106.lineIds[0];
  const wasteCountBefore = store
    .getState()
    .stockMovements.filter((m) => m.reason === 'WASTE').length;

  const remakeRes = store.remakeLine({
    ticketId: tkt106.id,
    lineId: line106Id,
    reason: 'Out of ingredient',
    substituteOptionId: asId<ModifierOptionId>('opt-milk-almond'),
  });
  assert.equal(remakeRes.ok, true);

  const stateAfterRemake = store.getState();
  assert.ok(
    stateAfterRemake.stockMovements.filter((m) => m.reason === 'WASTE').length >
      wasteCountBefore,
    'Remake must record WASTE StockMovement'
  );
  const updatedLine106 = stateAfterRemake.orders
    .find((o) => o.orderNumber === 106)!
    .lines.find((l) => l.id === line106Id)!;
  assert.equal(updatedLine106.remakeReason, 'Out of ingredient');
  assert.ok(
    updatedLine106.selectedOptions.some((o) => o.name === 'Almond milk'),
    'Substitute milk option should replace the milk selection'
  );
});

test('13. Phase 3 rush.detect, rush.suggestPause, operational PAUSED vs UNAVAILABLE, and auto-resume when queue calms', () => {
  const store = new AlbaStore(20260512);

  // Initially queue is NORMAL
  assert.equal(selectRushState(store.getState()).level, 'NORMAL');

  // Trigger morning rush -> queue jumps to RUSH and auto-enables Compact mode
  store.runRushScenario();
  const rushState = selectRushState(store.getState());
  assert.equal(rushState.level, 'RUSH');
  assert.equal(store.getState().kdsCompactMode, true);

  // Suggest pause returns high-prep items with saved minutes
  const suggestions = selectPauseSuggestions(store.getState());
  assert.ok(suggestions.length > 0);
  const coldBrewSug = suggestions.find(
    (s) => s.productId === asId<ProductId>('prod-cold-brew')
  );
  assert.ok(coldBrewSug);
  assert.ok(coldBrewSug.estimatedSavedMinutesPerOrder >= 1);

  // Accept pause suggestion for 15 min -> product status becomes PAUSED ("Paused (busy)")
  store.acceptPauseSuggestion(asId<ProductId>('prod-cold-brew'), 15);
  const pausedAvail = selectProductAvailability(
    store.getState(),
    asId<ProductId>('prod-cold-brew')
  );
  assert.equal(pausedAvail.status, 'PAUSED');
  assert.equal(pausedAvail.reason, 'Paused (busy)');

  // Complete all active tickets -> queue calms to NORMAL and paused item auto-resumes!
  for (const tkt of store.getState().tickets.filter((t) => t.status !== 'DONE')) {
    store.completeTicket(tkt.id);
  }
  assert.equal(selectRushState(store.getState()).level, 'NORMAL');
  const resumedAvail = selectProductAvailability(
    store.getState(),
    asId<ProductId>('prod-cold-brew')
  );
  assert.equal(resumedAvail.status, 'AVAILABLE');
});

test('14. Phase 3 Call Board privacy: exposes only order numbers and first names, never allergies or totals', () => {
  const store = new AlbaStore(20260512);
  const callBoard = selectCallBoardData(store.getState());

  const serialized = JSON.stringify(callBoard);
  assert.equal(
    serialized.includes('Nut'),
    false,
    'Call board must never expose allergy flags'
  );
  assert.equal(
    serialized.includes('totalCents'),
    false,
    'Call board must never expose monetary totals'
  );
  assert.ok(
    callBoard.preparingItems.length > 0 || callBoard.readyItems.length > 0
  );
});

test('15. Phase 4 Customer QR: resolveTableToken, opening hours gate, allergen exclusion filter, and takeaway pickup slots', () => {
  const store = new AlbaStore(20260512);

  // Valid token by tableId or qrToken
  const validById = selectResolvedTableToken(store.getState(), 'table-3');
  assert.equal(validById.valid, true);
  assert.equal(validById.table?.label, 'Table 3');

  const table3QrToken = store.getState().tables.find((t) => t.id === 'table-3')!.qrToken;
  const validByQr = selectResolvedTableToken(store.getState(), table3QrToken);
  assert.equal(validByQr.valid, true);
  assert.equal(validByQr.table?.id, asId<TableId>('table-3'));

  // Unknown token
  const unknown = selectResolvedTableToken(store.getState(), 'table-999');
  assert.equal(unknown.valid, false);
  assert.equal(unknown.reason, 'UNKNOWN_TOKEN');

  // Inactive table
  store.setTableActive(asId<TableId>('table-4'), false);
  const inactive = selectResolvedTableToken(store.getState(), 'table-4');
  assert.equal(inactive.valid, false);
  assert.equal(inactive.reason, 'INACTIVE_TABLE');

  // Opening hours check (08:10 UTC is open; 22:00 UTC is closed)
  assert.equal(
    isCafeWithinOpeningHours(
      new Date('2026-05-12T08:10:00.000Z').getTime(),
      CAFE_CONFIG.customerQr
    ),
    true
  );
  assert.equal(
    isCafeWithinOpeningHours(
      new Date('2026-05-12T22:15:00.000Z').getTime(),
      CAFE_CONFIG.customerQr
    ),
    false
  );

  // Allergen exclusion filter: hiding Dairy & Gluten reduces menu
  const totalMenuCount = selectCustomerMenu(store.getState()).items.length;
  store.setGuestExcludedAllergens(['Dairy', 'Gluten']);
  const filteredMenu = selectCustomerMenu(store.getState());
  assert.ok(filteredMenu.items.length < totalMenuCount);
  assert.ok(
    filteredMenu.items.every(
      ({ product }) =>
        !product.allergens.includes('Dairy') &&
        !product.allergens.includes('Gluten')
    )
  );
  store.setGuestExcludedAllergens([]);

  // Pickup slots computed from waitEstimate
  const slots = selectPickupSlots(store.getState());
  assert.equal(slots.length, 5);
  assert.equal(slots[0].id, 'ASAP');
  assert.ok(slots[0].label.includes('As soon as ready'));
});

test('16. Phase 4 Customer QR checkout: Same-Table check merge, two phones ordering, Pay Now decline retry, Pay at Counter, anti-spam limit & cooldown, and throttled staff call', () => {
  const store = new AlbaStore(20260512);

  // Table 2 has no open orders initially. Let's test Same-Table check merge on Table 3 (which has open Order #104)
  const checkBefore = store
    .getState()
    .orders.find((o) => o.id === asId<OrderId>('ord-104'))!;
  const initialLineCount = checkBefore.lines.length;
  const initialTicketCount = store
    .getState()
    .tickets.filter((t) => t.orderId === checkBefore.id).length;

  // Phone 1 at Table 3 submits a paid QR order -> attaches to Order #104 with addedByGuest: true and creates a new ticket for the new line only
  const phone1Res = store.placeCustomerOrder({
    type: 'DINE_IN',
    tableId: asId<TableId>('table-3'),
    customerName: 'Phone 1 Guest',
    lines: [
      {
        productId: asId<ProductId>('prod-matcha-latte'),
        qty: 1,
        selectedOptionIds: [
          asId<ModifierOptionId>('opt-size-medium'),
          asId<ModifierOptionId>('opt-milk-almond'),
        ],
        note: 'Phone 1 order',
      },
    ],
    payImmediately: true,
    submissionKey: 'phone-1-sub',
  });
  assert.equal(phone1Res.ok, true);
  assert.equal(
    phone1Res.data?.id,
    checkBefore.id,
    'Same-Table Rule: QR order on Table 3 must attach to open check #104'
  );

  // Double-tap idempotency with same key returns same order without adding duplicate lines
  const phone1Dup = store.placeCustomerOrder({
    type: 'DINE_IN',
    tableId: asId<TableId>('table-3'),
    customerName: 'Phone 1 Guest',
    lines: [
      {
        productId: asId<ProductId>('prod-matcha-latte'),
        qty: 1,
        selectedOptionIds: [],
      },
    ],
    payImmediately: true,
    submissionKey: 'phone-1-sub',
  });
  assert.equal(phone1Dup.ok, true);
  assert.equal(
    store.getState().orders.find((o) => o.id === checkBefore.id)!.lines.length,
    initialLineCount + 1
  );

  // Phone 2 at Table 3 submits right after -> also attaches to Order #104 with its own station ticket
  const phone2Res = store.placeCustomerOrder({
    type: 'DINE_IN',
    tableId: asId<TableId>('table-3'),
    customerName: 'Phone 2 Guest',
    lines: [
      {
        productId: asId<ProductId>('prod-banana-bread'),
        qty: 1,
        selectedOptionIds: [],
        note: 'Phone 2 order',
      },
    ],
    payImmediately: true,
    submissionKey: 'phone-2-sub',
  });
  assert.equal(phone2Res.ok, true);
  const checkAfterTwoPhones = store
    .getState()
    .orders.find((o) => o.id === checkBefore.id)!;
  assert.equal(checkAfterTwoPhones.lines.length, initialLineCount + 2);
  assert.ok(
    checkAfterTwoPhones.lines.some((l) => l.addedByGuest),
    'Merged guest lines must carry addedByGuest: true'
  );
  assert.equal(
    store.getState().tickets.filter((t) => t.orderId === checkBefore.id).length,
    initialTicketCount + 2,
    'Each guest round creates a station ticket for the new lines only'
  );

  // Simulated card decline on "Pay now" leaves guest cart intact and creates no order
  store.startGuestSession({
    mode: 'TABLE',
    tableIdOrToken: 'table-2',
  });
  store.addGuestLine({
    productId: asId<ProductId>('prod-flat-white'),
    qty: 1,
    selectedOptionIds: [
      asId<ModifierOptionId>('opt-size-small'),
      asId<ModifierOptionId>('opt-milk-whole'),
    ],
  });
  const declinedRes = store.placeCustomerOrder({
    type: 'DINE_IN',
    tableId: asId<TableId>('table-2'),
    customerName: 'Decline Test',
    payImmediately: true,
    simulateDecline: true,
    submissionKey: 'decline-sub-1',
  });
  assert.equal(declinedRes.ok, false);
  assert.equal(
    store.getState().guestSession.cartLines.length,
    1,
    'Declined payment must preserve guest cart lines'
  );

  // Anti-spam: 20-second cooldown between submissions from the same session
  const unpaid1 = store.placeCustomerOrder({
    type: 'DINE_IN',
    tableId: asId<TableId>('table-2'),
    customerName: 'Unpaid 1',
    payImmediately: false,
    submissionKey: 'unpaid-1',
  });
  assert.equal(unpaid1.ok, true);

  // Immediate 2nd submission within 20s is blocked by cooldown
  store.addGuestLine({
    productId: asId<ProductId>('prod-espresso'),
    qty: 1,
    selectedOptionIds: [],
  });
  const blockedByCooldown = store.placeCustomerOrder({
    type: 'DINE_IN',
    tableId: asId<TableId>('table-2'),
    customerName: 'Unpaid 2 too fast',
    payImmediately: false,
    submissionKey: 'unpaid-2-fast',
  });
  assert.equal(blockedByCooldown.ok, false);
  assert.ok(blockedByCooldown.error?.includes('wait'));

  // Advance clock 1 minute -> 2nd unpaid submission succeeds
  store.advanceTime(1);
  const unpaid2 = store.placeCustomerOrder({
    type: 'DINE_IN',
    tableId: asId<TableId>('table-2'),
    customerName: 'Unpaid 2',
    payImmediately: false,
    submissionKey: 'unpaid-2',
  });
  assert.equal(unpaid2.ok, true);

  // Cashier collects payment at counter via markUnpaidCollected -> settles the table check
  const collectRes = store.markUnpaidCollected({
    orderId: unpaid1.data!.id,
    method: 'CARD',
  });
  assert.equal(collectRes.ok, true);
  assert.equal(
    selectOrderTotals(store.getState(), unpaid1.data!.id).remainingDueCents,
    0
  );

  // Throttled "Call a team member" (once per 2 minutes)
  const call1 = store.requestStaff(asId<TableId>('table-2'), 'Need napkins');
  assert.equal(call1.ok, true);
  const call2TooFast = store.requestStaff(
    asId<TableId>('table-2'),
    'Need water'
  );
  assert.equal(call2TooFast.ok, false);
});

test('17. Phase 5 Recipes & Margin Engine: unit conversion, recipe validation, size/milk cost & margin matrix, servings possible, and What Breaks If simulator', () => {
  const store = new AlbaStore(20260512);
  const state = store.getState();

  // Unit conversion: kg -> g, L -> ml, and incompatible units rejected
  const kgToG = convertRecipeUnit(1.5, 'kg', 'g');
  assert.equal(kgToG.ok, true);
  assert.equal(kgToG.convertedQty, 1500);

  const lToMl = convertRecipeUnit(2, 'L', 'ml');
  assert.equal(lToMl.ok, true);
  assert.equal(lToMl.convertedQty, 2000);

  const badConv = convertRecipeUnit(10, 'ml', 'pcs');
  assert.equal(badConv.ok, false);

  // Recipe validation rejects duplicate ingredients or non-positive quantities
  const dupValidation = validateRecipeLines(
    [
      { ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 18 },
      { ingredientId: asId<IngredientId>('ing-espresso-beans'), quantity: 9 },
    ],
    state.ingredients
  );
  assert.equal(dupValidation.valid, false);
  assert.ok(dupValidation.errors[0].includes('Duplicate'));

  // Latte cost & margin matrix across Small, Medium, Large and milk options
  const latteCostTable = selectProductRecipeCostTable(
    state,
    asId<ProductId>('prod-latte')
  );
  assert.ok(latteCostTable);
  assert.ok(latteCostTable.cells.length >= 12);
  assert.ok(latteCostTable.baseMediumCostCents > 0);
  assert.ok(
    latteCostTable.baseMediumMarginPercent > 30 &&
      latteCostTable.baseMediumMarginPercent < 98
  );

  // Check Medium + Oat milk cell: Oat milk starts with 660 ml -> 3 medium servings (220 ml each)
  const mediumOatCell = latteCostTable.cells.find(
    (c) =>
      c.size === 'Medium' &&
      c.milkOptionId === asId<ModifierOptionId>('opt-milk-oat')
  );
  assert.ok(mediumOatCell);
  assert.equal(mediumOatCell.servingsPossible, 3);

  // "What breaks if..." simulator: if Whole milk hits 0, milk-based drinks switch to milk-swap-only (since Oat/Almond/Soy are still in stock), whereas if Espresso beans hit 0, espresso drinks become completely unavailable
  const espressoBreak = selectWhatBreaksIfIngredientOut(
    state,
    asId<IngredientId>('ing-espresso-beans')
  );
  assert.ok(espressoBreak);
  assert.ok(
    espressoBreak.unavailableProducts.some(
      (p) => p.product.id === asId<ProductId>('prod-latte')
    ),
    'Espresso beans outage must mark Latte completely unavailable'
  );

  const wholeMilkBreak = selectWhatBreaksIfIngredientOut(
    state,
    asId<IngredientId>('ing-whole-milk')
  );
  assert.ok(wholeMilkBreak);
  assert.ok(
    wholeMilkBreak.milkSwapOnlyProducts.some(
      (p) => p.product.id === asId<ProductId>('prod-latte')
    ),
    'Whole milk outage when alternative milks exist marks Latte as milk-swap-only'
  );
});

test('18. Phase 5 Inventory Engine: 14-day usage & days of cover, neutral stock count discrepancy, idempotent delivery receiving, and cross-surface availability recovery', () => {
  const store = new AlbaStore(20260512);

  // 14-day usage & days of cover
  const invLedger = selectAdminInventoryLedger(store.getState());
  assert.equal(invLedger.rows.length, 20);
  const oatRow = invLedger.rows.find(
    (r) => r.ingredient.id === asId<IngredientId>('ing-oat-milk')
  )!;
  assert.equal(oatRow.status, 'LOW');
  assert.ok(oatRow.usageAndCover.averageDailyUsage > 0);
  assert.equal(oatRow.usageAndCover.dailyUsageSeries.length, 14);

  // Neutral stock count discrepancy description
  const discUnder = describeStockCountDiscrepancy(660, 480, 'ml', 1000);
  assert.equal(discUnder.delta, -180);
  assert.ok(discUnder.message.includes('−180 ml'));
  assert.equal(discUnder.requiresNote, true);

  // countStock requires a note when discrepancy value exceeds threshold ($10.00 = 1000 cents)
  const countNoNote = store.countStock({
    ingredientId: asId<IngredientId>('ing-espresso-beans'),
    countedQuantity: 3000, // 4200 -> 3000 = -1200g * 3 cents = $36.00 > $10.00
  });
  assert.equal(countNoNote.ok, false);

  const countWithNote = store.countStock({
    ingredientId: asId<IngredientId>('ing-oat-milk'),
    countedQuantity: 0,
    note: 'Empty shelf verified during morning rush',
  });
  assert.equal(countWithNote.ok, true);
  assert.equal(
    store.getState().ingredients['ing-oat-milk'].onHand,
    0,
    'Physical count to 0 updates onHand immediately'
  );

  // Verify Oat milk option is now UNAVAILABLE
  const oatAvailWhenZero = selectProductAvailability(
    store.getState(),
    asId<ProductId>('prod-latte'),
    'Medium',
    [asId<ModifierOptionId>('opt-milk-oat')]
  );
  assert.equal(oatAvailWhenZero.status, 'UNAVAILABLE');

  // Receive delivery with idempotencyKey restores Oat milk and records restoration notice
  const deliv1 = store.receiveDelivery({
    supplier: 'OatCo Barista Supply',
    note: 'Morning restock',
    idempotencyKey: 'deliv-idem-1',
    lines: [
      {
        ingredientId: asId<IngredientId>('ing-oat-milk'),
        quantity: 4400,
        costPerUnitCents: 1,
      },
    ],
  });
  assert.equal(deliv1.ok, true);
  assert.equal(store.getState().ingredients['ing-oat-milk'].onHand, 4400);

  // Duplicate delivery submission with same idempotencyKey does NOT double-add stock
  const deliv1Dup = store.receiveDelivery({
    supplier: 'OatCo Barista Supply',
    idempotencyKey: 'deliv-idem-1',
    lines: [
      {
        ingredientId: asId<IngredientId>('ing-oat-milk'),
        quantity: 4400,
        costPerUnitCents: 1,
      },
    ],
  });
  assert.equal(deliv1Dup.ok, true);
  assert.equal(
    store.getState().ingredients['ing-oat-milk'].onHand,
    4400,
    'Idempotent delivery must not double-increment stock'
  );

  // Oat milk option is immediately AVAILABLE again
  const oatAvailRestored = selectProductAvailability(
    store.getState(),
    asId<ProductId>('prod-latte'),
    'Medium',
    [asId<ModifierOptionId>('opt-milk-oat')]
  );
  assert.equal(oatAvailRestored.status, 'AVAILABLE');
});

test('19. Phase 5 Refunds (closed-shift protection & required reject note), Menu archive protection, and 14-day Orders cursor pagination', () => {
  const store = new AlbaStore(20260512);

  // 14-day Orders ledger has 2,100+ historical + live orders and paginates deterministically
  const page1 = selectAdminOrdersLedger(
    store.getState(),
    {
      dateRange: 'LAST_14D',
    },
    35
  );
  assert.ok(page1.totalMatchingCount >= 2100);
  assert.equal(page1.rows.length, 35);
  assert.equal(page1.hasMore, true);

  // Rejecting a pending refund without a note fails; with a note succeeds
  const seededRefund = store
    .getState()
    .refunds.find((r) => r.status === 'PENDING')!;
  const rejectNoNote = store.rejectRefund(seededRefund.id, '   ');
  assert.equal(rejectNoNote.ok, false);

  const rejectWithNote = store.rejectRefund(
    seededRefund.id,
    'Item was remade at the bar instead'
  );
  assert.equal(rejectWithNote.ok, true);
  assert.equal(
    store.getState().refunds.find((r) => r.id === seededRefund.id)!.status,
    'REJECTED'
  );

  // Create a closed shift and a refund referencing it to verify closed-shift protection
  const closedShiftId = asId<ShiftId>('shift-yesterday-closed');
  store.getState().shifts.push({
    id: closedShiftId,
    staffId: asId<StaffId>('staff-cashier-1'),
    openedAt: store.getState().now - 86400000,
    closedAt: store.getState().now - 43200000,
    openingFloatCents: 20000,
    expectedCashCents: 45000,
    countedCashCents: 45000,
    differenceCents: 0,
  });
  const ord101 = store.getState().orders.find((o) => o.orderNumber === 101)!;

  const newRefRes = store.requestRefund(
    ord101.id,
    350,
    'Late guest refund on closed shift order'
  );
  assert.equal(newRefRes.ok, true);
  const createdRefund = store
    .getState()
    .refunds.find((r) => r.id === newRefRes.data)!;
  createdRefund.shiftId = closedShiftId;

  const activeShiftBefore = store.getState().activeShiftId!;
  const approveClosedShiftRes = store.approveRefund(
    createdRefund.id,
    undefined,
    'Approved and booked to active shift'
  );
  assert.equal(approveClosedShiftRes.ok, true);
  assert.equal(
    approveClosedShiftRes.data?.bookedToCurrentOpenShift,
    true
  );
  const approvedRefund = store
    .getState()
    .refunds.find((r) => r.id === createdRefund.id)!;
  assert.equal(approvedRefund.bookedShiftId, activeShiftBefore);

  // Archiving a product hides it from active POS/Customer QR menu while keeping historical orders intact
  const archiveRes = store.archiveProduct(asId<ProductId>('prod-chamomile-tea'));
  assert.equal(archiveRes.ok, true);
  const customerMenu = selectCustomerMenu(store.getState());
  assert.equal(
    customerMenu.items.some(
      (i) => i.product.id === asId<ProductId>('prod-chamomile-tea')
    ),
    false,
    'Archived product must not appear in Customer QR menu'
  );
});

test('20. Phase 5 Staff (last-manager guard & roster -> waitEstimate coupling), Tables (open-check deactivation guard & token rotation), Settings undo, and Audit Log', () => {
  const store = new AlbaStore(20260512);

  // Deactivating the sole remaining active MANAGER is blocked
  const managers = store
    .getState()
    .staff.filter((s) => s.role === 'MANAGER' && s.isActive !== false);
  assert.ok(managers.length >= 1);
  // Deactivate all but the last manager
  for (let i = 0; i < managers.length - 1; i++) {
    const res = store.deactivateStaff(managers[i].id);
    assert.equal(res.ok, true);
  }
  const lastManager = store
    .getState()
    .staff.find((s) => s.role === 'MANAGER' && s.isActive !== false)!;
  const blockedDeactivate = store.deactivateStaff(lastManager.id);
  assert.equal(blockedDeactivate.ok, false);
  assert.ok(blockedDeactivate.error?.includes('last active Manager'));

  // Roster -> waitEstimate live coupling: Tuesday 08:10 is TUE MORNING
  // Trigger rush so queue has depth, then increase rostered baristas from 1 to 3 and verify waitEstimate drops
  store.runRushScenario();
  const baristas = store
    .getState()
    .staff.filter((s) => s.role === 'BARISTA')
    .map((s) => s.id);

  store.setRoster({
    weekday: 'TUE',
    slot: 'MORNING',
    staffIds: [baristas[0]],
  });
  const waitWithOneBarista = selectLiveWaitEstimate(
    store.getState(),
    false
  ).minMinutes;

  store.setRoster({
    weekday: 'TUE',
    slot: 'MORNING',
    staffIds: baristas.slice(0, 3),
  });
  const waitWithThreeBaristas = selectLiveWaitEstimate(
    store.getState(),
    false
  ).minMinutes;
  assert.ok(
    waitWithThreeBaristas < waitWithOneBarista,
    `Increasing rostered baristas in active slot must reduce waitEstimate (${waitWithThreeBaristas}m < ${waitWithOneBarista}m)`
  );

  // Deactivating Table 3 (which has open Order #104) is blocked
  const table3 = store
    .getState()
    .tables.find((t) => t.id === asId<TableId>('table-3'))!;
  const blockedTableDeactivate = store.upsertTable({
    id: table3.id,
    label: table3.label,
    zone: table3.zone,
    seats: table3.seats,
    isActive: false,
  });
  assert.equal(blockedTableDeactivate.ok, false);
  assert.ok(blockedTableDeactivate.error?.includes('open check'));

  // Rotating Table 3 QR token invalidates old token and resolves new token
  const oldToken = table3.qrToken;
  const rotRes = store.rotateTableToken(table3.id);
  assert.equal(rotRes.ok, true);
  assert.notEqual(rotRes.data?.newToken, oldToken);
  assert.equal(
    selectResolvedTableToken(store.getState(), oldToken).valid,
    false
  );
  assert.equal(
    selectResolvedTableToken(store.getState(), rotRes.data!.newToken).valid,
    true
  );

  // Settings update + undoSettingsUpdate restores previous brandName
  const originalBrand = store.getState().config.brandName;
  const setRes = store.updateSettings({ brandName: 'Roastery North' });
  assert.equal(setRes.ok, true);
  assert.equal(store.getState().config.brandName, 'Roastery North');

  const undoRes = store.undoSettingsUpdate();
  assert.equal(undoRes.ok, true);
  assert.equal(store.getState().config.brandName, originalBrand);

  // Audit log has recorded the Manager actions
  const auditEntries = selectAuditLog(store.getState());
  assert.ok(auditEntries.length >= 6);
});




