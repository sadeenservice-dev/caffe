import { api } from '../data/api';
import {
  asId,
  IngredientId,
  ModifierOptionId,
  ProductId,
  SessionRole,
  TableId,
} from '../domain/types';
import { PortfolioTourId } from '../portfolio/deepLinks';
import { AlbaStoreState } from '../seed/seed';
import {
  selectActiveShift,
  selectLiveWaitEstimate,
  selectOpenOrders,
  selectOrderTotals,
  selectProductAvailability,
} from '../store/selectors';

export interface JourneyStep {
  id: string;
  title: string;
  route: string;
  role?: SessionRole;
  targetSelector?: string;
  instruction: string;
  crossSurfaceEffect: string;
  check: (state: AlbaStoreState) => boolean;
  showMe?: () => Promise<void>;
}

export interface DemoJourney {
  id: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  title: string;
  doorLabel: string;
  subtitle: string;
  defaultRole: SessionRole;
  startRoute: string;
  steps: JourneyStep[];
}

export interface PortfolioTourDefinition {
  id: PortfolioTourId;
  title: string;
  subtitle: string;
  defaultRole: SessionRole;
  startRoute: string;
  steps: JourneyStep[];
  suggestSplitView?: boolean;
}

const showMeOpenShift = async () => {
  const s = api.getState();
  if (!selectActiveShift(s)) {
    const cashier =
      s.staff.find((st) => st.role === 'CASHIER' || st.role === 'MANAGER') ||
      s.staff[0];
    await api.openShift({ staffId: cashier.id, openingFloatCents: 25000 });
  }
};

const showMeAddPosLatte = async () => {
  await showMeOpenShift();
  const s = api.getState();
  let orderId = s.activePosOrderId;
  if (!orderId) {
    const res = await api.startOrder({
      type: 'TAKE_AWAY',
      customerName: 'Maya',
    });
    orderId = res.data?.id || null;
  }
  if (orderId) {
    await api.addLine(orderId, {
      productId: asId<ProductId>('prod-latte'),
      qty: 1,
      selectedOptionIds: [
        asId<ModifierOptionId>('opt-size-medium'),
        asId<ModifierOptionId>('opt-milk-whole'),
      ],
    });
  }
};

const showMePayPosOrder = async () => {
  await showMeAddPosLatte();
  const s = api.getState();
  const active = s.activePosOrderId
    ? s.orders.find((o) => o.id === s.activePosOrderId)
    : null;
  if (!active) return;
  if (!active.customerName) {
    await api.setOrderMeta(active.id, {
      type: 'TAKE_AWAY',
      customerName: 'Maya',
    });
  }
  const totals = selectOrderTotals(api.getState(), active.id);
  if (totals.remainingDueCents > 0) {
    await api.takePayment({
      orderId: active.id,
      method: 'CASH',
      amountCents: totals.remainingDueCents,
      tipCents: 100,
      tenderedCents: totals.remainingDueCents + 100,
      idempotencyKey: `tour-pay-${active.id}-${Date.now()}`,
    });
  }
};

const showMeStartKdsTicket = async () => {
  const s = api.getState();
  const next = s.tickets.find((t) => t.status === 'NEW');
  if (next) {
    await api.startTicket(next.id);
  }
};

const showMeCompleteKdsTicket = async () => {
  const s = api.getState();
  const active =
    s.tickets.find((t) => t.status === 'IN_PROGRESS') ||
    s.tickets.find((t) => t.status === 'NEW');
  if (active) {
    if (active.status === 'NEW') {
      await api.startTicket(active.id);
    }
    await api.completeTicket(active.id);
  }
};

const showMeMarkReadyServed = async () => {
  const s = api.getState();
  let readyOrder = s.orders.find((o) => o.status === 'READY');
  if (!readyOrder) {
    const anyOpenTicket = s.tickets.find((t) => t.status !== 'DONE');
    if (anyOpenTicket) {
      await api.completeTicket(anyOpenTicket.id);
      const siblingTickets = api
        .getState()
        .tickets.filter(
          (t) => t.orderId === anyOpenTicket.orderId && t.status !== 'DONE'
        );
      for (const st of siblingTickets) {
        await api.completeTicket(st.id);
      }
      readyOrder = api
        .getState()
        .orders.find((o) => o.id === anyOpenTicket.orderId);
    }
  }
  if (readyOrder) {
    await api.markServed(readyOrder.id);
  }
};

const showMePlaceGuestOrder = async () => {
  await api.startGuestSession({
    mode: 'TABLE',
    tableIdOrToken: 'table-3',
    customerName: 'Guest at Table 3',
  });
  await api.placeCustomerOrder({
    type: 'DINE_IN',
    tableId: asId<TableId>('table-3'),
    customerName: 'Guest at Table 3',
    lines: [
      {
        productId: asId<ProductId>('prod-latte'),
        qty: 1,
        selectedOptionIds: [
          asId<ModifierOptionId>('opt-size-medium'),
          asId<ModifierOptionId>('opt-milk-whole'),
        ],
      },
    ],
    payImmediately: true,
    submissionKey: `tour-guest-${Date.now()}`,
  });
};

const showMeAdvanceOrTrackGuest = async () => {
  const s = api.getState();
  const tkt = s.tickets.find((t) => t.status !== 'DONE');
  if (tkt) {
    await api.startTicket(tkt.id);
  }
};

const showMeDepleteOatMilk = async () => {
  await showMeOpenShift();
  const s = api.getState();
  if ((s.ingredients['ing-oat-milk']?.onHand ?? 0) > 0) {
    const ord = await api.startOrder({
      type: 'TAKE_AWAY',
      customerName: 'Oat Demo',
    });
    if (ord.data) {
      await api.addLine(ord.data.id, {
        productId: asId<ProductId>('prod-latte'),
        qty: 3,
        selectedOptionIds: [
          asId<ModifierOptionId>('opt-size-medium'),
          asId<ModifierOptionId>('opt-milk-oat'),
        ],
      });
      await api.sendToStations(ord.data.id);
    }
  }
};

const showMeResolveOpenOrders = async () => {
  const openOrders = selectOpenOrders(api.getState());
  for (const ord of openOrders) {
    const tks = api
      .getState()
      .tickets.filter((t) => t.orderId === ord.id && t.status !== 'DONE');
    for (const tk of tks) {
      await api.completeTicket(tk.id);
    }
    const totals = selectOrderTotals(api.getState(), ord.id);
    if (totals.remainingDueCents > 0) {
      await api.takePayment({
        orderId: ord.id,
        method: 'CARD',
        amountCents: totals.remainingDueCents,
        tipCents: 0,
        idempotencyKey: `tour-close-${ord.id}`,
      });
    }
    await api.markServed(ord.id);
  }
};

const showMeCloseShift = async () => {
  await showMeResolveOpenOrders();
  const s = api.getState();
  const shift = selectActiveShift(s);
  if (shift) {
    const exp =
      s.payments
        .filter(
          (p) =>
            p.shiftId === shift.id &&
            p.status === 'COMPLETED' &&
            p.method === 'CASH'
        )
        .reduce((sum, p) => sum + p.amountCents + p.tipCents, 0) +
      shift.openingFloatCents -
      s.refunds
        .filter(
          (r) =>
            r.shiftId === shift.id &&
            r.status === 'APPROVED' &&
            r.paymentMethod === 'CASH'
        )
        .reduce((sum, r) => sum + r.amountCents, 0);
    await api.closeShift({ countedCashCents: exp });
  }
};

export const DEMO_JOURNEYS: DemoJourney[] = [
  {
    id: 'A',
    title: 'Journey A · Take & pay an order at the counter',
    doorLabel: 'Take orders as the cashier',
    subtitle:
      'Open the POS with an active shift, customize a drink, see the live wait estimate, charge with cash, and verify the ticket on KDS and revenue in the shift ledger.',
    defaultRole: 'CASHIER',
    startRoute: '/pos',
    steps: [
      {
        id: 'A-1',
        title: 'Ensure shift is open on the POS',
        route: '/pos',
        role: 'CASHIER',
        targetSelector: '[data-tour="pos-latte-tile"]',
        instruction:
          'Verify the morning shift is open (or open a new shift from the Shift Gate with opening float).',
        crossSurfaceEffect:
          'POS counter unlocks and Manager overview begins tracking the open shift.',
        check: (state) => Boolean(selectActiveShift(state)),
        showMe: showMeOpenShift,
      },
      {
        id: 'A-2',
        title: 'Add a customized item to the ticket',
        route: '/pos',
        role: 'CASHIER',
        targetSelector: '[data-tour="pos-latte-tile"]',
        instruction:
          'Tap a drink tile (such as Latte or Cappuccino), pick size and milk if desired, and add it to the order.',
        crossSurfaceEffect:
          'Live wait estimate chip recalculates queue depth and prep seconds immediately.',
        check: (state) => {
          const activeDraft = state.activePosOrderId
            ? state.orders.find((o) => o.id === state.activePosOrderId)
            : null;
          const hasDraftWithLines =
            activeDraft &&
            activeDraft.lines.filter((l) => l.status !== 'REMOVED').length > 0;
          const hasNewOrderBeyondSeed = state.orders.some(
            (o) => o.orderNumber >= 107 && o.lines.length > 0
          );
          return Boolean(hasDraftWithLines || hasNewOrderBeyondSeed);
        },
        showMe: showMeAddPosLatte,
      },
      {
        id: 'A-3',
        title: 'Charge order with cash & issue receipt',
        route: '/pos',
        role: 'CASHIER',
        targetSelector: '[data-tour="pos-charge-cta"]',
        instruction:
          'Enter a customer name (for Take Away) or pick a table, tap Charge, tender cash, and complete payment.',
        crossSurfaceEffect:
          'Creates BAR/KITCHEN tickets on the Barista KDS, deducts recipe ingredients, and books cash + tip to the active shift.',
        check: (state) =>
          state.orders.some(
            (o) =>
              o.orderNumber >= 107 &&
              o.status !== 'OPEN' &&
              state.payments.some(
                (p) => p.orderId === o.id && p.status === 'COMPLETED'
              )
          ),
        showMe: showMePayPosOrder,
      },
      {
        id: 'A-4',
        title: 'Verify ticket on KDS & shift totals',
        route: '/pos/shift',
        role: 'CASHIER',
        targetSelector: '[data-explain="shift-close-difference"]',
        instruction:
          'Check the Shift page or Barista KDS (#/kds) to see the newly created station ticket and updated expected cash.',
        crossSurfaceEffect:
          'Barista KDS rail lists the new ticket with live timer; Shift expected cash reflects the exact sale.',
        check: (state) =>
          state.orders.some(
            (o) =>
              o.orderNumber >= 107 &&
              state.tickets.some((t) => t.orderId === o.id) &&
              state.payments.some(
                (p) => p.orderId === o.id && p.status === 'COMPLETED'
              )
          ),
        showMe: showMePayPosOrder,
      },
    ],
  },
  {
    id: 'B',
    title: 'Journey B · Run the bar as the barista',
    doorLabel: 'Run the bar as the barista',
    subtitle:
      'Step onto the dark-roast KDS rail, start an incoming priority-ranked ticket, complete all stations, and hand off the order from the Ready pass or Customer Call Board.',
    defaultRole: 'BARISTA',
    startRoute: '/kds',
    steps: [
      {
        id: 'B-1',
        title: 'Start a queued station ticket on KDS',
        route: '/kds',
        role: 'BARISTA',
        targetSelector: '[data-tour="kds-ticket-action"]',
        instruction:
          'On the Barista KDS rail, tap Start (or the ticket body) on a NEW ticket so its status moves to IN_PROGRESS.',
        crossSurfaceEffect:
          'Order status automatically transitions to PREPARING on the Cashier POS and Customer QR progress line.',
        check: (state) =>
          state.events.some(
            (e) => e.type === 'TicketStarted' && !e.id.startsWith('evt-seed')
          ),
        showMe: showMeStartKdsTicket,
      },
      {
        id: 'B-2',
        title: 'Complete all station tickets for an order',
        route: '/kds',
        role: 'BARISTA',
        targetSelector: '[data-tour="kds-ticket-action"]',
        instruction:
          'Tap Done on the active ticket(s) for an open order to mark preparation complete.',
        crossSurfaceEffect:
          'Order transitions to READY, appears in "Ready for pickup" on the Call Board (#/kds/ready?display), and lowers live wait estimate.',
        check: (state) =>
          state.events.some(
            (e) => e.type === 'TicketCompleted' && !e.id.startsWith('evt-seed')
          ),
        showMe: showMeCompleteKdsTicket,
      },
      {
        id: 'B-3',
        title: 'Hand over the order on the Ready tab',
        route: '/kds/ready',
        role: 'BARISTA',
        targetSelector: '[data-tour="kds-ready-handoff"]',
        instruction:
          'Open the Ready tab (#/kds/ready) and tap "Hand off · Mark served" on a ready order.',
        crossSurfaceEffect:
          'Order moves to SERVED (and CLOSED if already paid), clearing it from the pickup pass and Call Board.',
        check: (state) =>
          state.events.some(
            (e) => e.type === 'OrderServed' && !e.id.startsWith('evt-seed')
          ),
        showMe: showMeMarkReadyServed,
      },
    ],
  },
  {
    id: 'C',
    title: 'Journey C · Order from the table as a guest',
    doorLabel: 'Order from the table as a guest',
    subtitle:
      'Scan into Table 3 from a phone without logging in, customize a drink, attach your order to Table 3’s open check, follow the live 4-step status line, and settle the balance.',
    defaultRole: 'GUEST',
    startRoute: '/t/table-3',
    steps: [
      {
        id: 'C-1',
        title: 'Add an item & place a QR order from Table 3',
        route: '/t/table-3/menu',
        role: 'GUEST',
        targetSelector: '[data-tour="guest-place-order"]',
        instruction:
          'Pick a drink or pastry on Table 3, open Your order, and tap Place order.',
        crossSurfaceEffect:
          'Automatically attaches new lines ("Added by guest") to Table 3’s open check (#104) and dispatches a fresh station ticket to the Barista KDS.',
        check: (state) =>
          state.events.some(
            (e) =>
              (e.type === 'GuestOrderPlaced' || e.type === 'CheckMerged') &&
              !e.id.startsWith('evt-seed')
          ) ||
          state.orders.some(
            (o) =>
              o.orderNumber >= 107 &&
              (o.source === 'QR' || o.source === 'TAKEAWAY')
          ),
        showMe: showMePlaceGuestOrder,
      },
      {
        id: 'C-2',
        title: 'Track live 4-step status & settle table check',
        route: '/t/table-3/order/ord-104',
        role: 'GUEST',
        targetSelector: '[data-tour="guest-status-tracker"]',
        instruction:
          'Review the 4-step progress line, queue rank reason, and combined table check, or advance preparation on the bar.',
        crossSurfaceEffect:
          'Single shared store drives the Customer progress line, KDS station rail, and Cashier POS check ledger.',
        check: (state) =>
          state.events.some(
            (e) =>
              (e.type === 'PaymentTakenByGuest' ||
                e.type === 'PaymentTaken' ||
                e.type === 'TicketStarted' ||
                e.type === 'TicketCompleted') &&
              !e.id.startsWith('evt-seed')
          ),
        showMe: showMeAdvanceOrTrackGuest,
      },
    ],
  },
  {
    id: 'D',
    title: 'Journey D · Watch the morning rush & pause a busy item',
    doorLabel: 'Watch the morning rush',
    subtitle:
      'Trigger a wave of morning rush orders, see the KDS enter Rush state and auto-enable Compact mode, accept the suggestion to pause Cold brew pitcher for 15 min, and advance the clock.',
    defaultRole: 'BARISTA',
    startRoute: '/kds',
    steps: [
      {
        id: 'D-1',
        title: 'Trigger the morning rush scenario',
        route: '/kds',
        role: 'BARISTA',
        targetSelector: '[data-explain="kds-status-bar"]',
        instruction:
          'Trigger "Morning rush" from Demo Tools (or click Show me) to queue multi-drink orders and accelerate the clock.',
        crossSurfaceEffect:
          'Wait estimate climbs with rush multiplier; KDS switches to RUSH state and displays a pause suggestion banner with computed saved minutes.',
        check: (state) => {
          const est = selectLiveWaitEstimate(state, false);
          return (
            est.isRushActive ||
            state.events.some((e) => e.type === 'RushDetected')
          );
        },
        showMe: async () => {
          await api.runRushScenario();
        },
      },
      {
        id: 'D-2',
        title: 'Pause suggested item for 15 min on KDS or Manager Overview',
        route: '/kds',
        role: 'BARISTA',
        targetSelector: '[data-tour="kds-pause-cold-brew"]',
        instruction:
          'On the KDS rush banner (or Manager Overview Needs Attention), tap "Pause Cold brew pitcher for 15 min".',
        crossSurfaceEffect:
          'Product immediately shows "Paused (busy)" on Cashier POS, Customer QR menu, and Manager Menu ledger, and auto-resumes when the queue calms.',
        check: (state) =>
          state.events.some((e) => e.type === 'ProductPaused') ||
          state.now > new Date('2026-05-12T08:10:00.000Z').getTime(),
        showMe: async () => {
          await api.runRushScenario();
          await api.acceptPauseSuggestion(asId<ProductId>('prod-cold-brew'), 15);
        },
      },
    ],
  },
  {
    id: 'E',
    title: 'Journey E · Oat milk runs out & Manager receives delivery',
    doorLabel: 'Deplete oat milk & receive delivery',
    subtitle:
      'Oat milk starts with 660 ml on hand (3 medium servings). Sell 3 oat drinks to watch oat options auto-pause, then switch to Manager Inventory (#/admin/inventory) and receive a delivery to restore availability live.',
    defaultRole: 'CASHIER',
    startRoute: '/pos',
    steps: [
      {
        id: 'E-1',
        title: 'Sell oat milk drinks until Oat milk reaches 0 ml',
        route: '/pos',
        role: 'CASHIER',
        targetSelector: '[data-tour="pos-latte-tile"]',
        instruction:
          'Customize Latte with Medium + Oat milk, quantity 3, and send/charge to deplete the remaining 660 ml of Oat milk.',
        crossSurfaceEffect:
          'Oat milk drops from 660 ml to 0 ml; Oat milk option switches to Unavailable across POS & Customer QR, and appears at the top of Manager Needs Attention.',
        check: (state) => {
          const oat = state.ingredients['ing-oat-milk'];
          return Boolean(oat && oat.onHand === 0);
        },
        showMe: showMeDepleteOatMilk,
      },
      {
        id: 'E-2',
        title: 'Receive oat milk delivery in Manager Admin to restore availability',
        route: '/admin/inventory',
        role: 'MANAGER',
        targetSelector: '[data-tour="inventory-receive-delivery"]',
        instruction:
          'In Manager Inventory (#/admin/inventory), click "+ Receive delivery", confirm +4,400 ml of Oat milk, and watch the restoration notice.',
        crossSurfaceEffect:
          'StockMovement(DELIVERY) increments Oat milk onHand; Oat milk option and affected products automatically re-enable across POS, KDS, and Customer QR without a page refresh.',
        check: (state) => {
          const hasDepletedEvent = state.events.some(
            (e) => e.type === 'StockAlertRaised'
          );
          const hasDeliveryEvent = state.events.some(
            (e) => e.type === 'DeliveryReceived'
          );
          const oatAvail = selectProductAvailability(
            state,
            'prod-latte' as ProductId,
            'Medium',
            ['opt-milk-oat' as ModifierOptionId]
          );
          return (
            (hasDepletedEvent || hasDeliveryEvent) &&
            hasDeliveryEvent &&
            oatAvail.status === 'AVAILABLE'
          );
        },
        showMe: async () => {
          await showMeDepleteOatMilk();
          await api.receiveOatMilkDeliveryShortcut();
        },
      },
    ],
  },
  {
    id: 'F',
    title: 'Journey F · Close the shift & read the report',
    doorLabel: 'Manage the café & close shift',
    subtitle:
      'Verify open orders block shift closing, resolve open orders, count drawer cash by denomination, record any difference neutrally, and close the shift.',
    defaultRole: 'CASHIER',
    startRoute: '/pos/shift',
    steps: [
      {
        id: 'F-1',
        title: 'Inspect shift totals & open-order blocker',
        route: '/pos/shift',
        role: 'CASHIER',
        targetSelector: '[data-explain="shift-close-difference"]',
        instruction:
          'Review expected cash on #/pos/shift and see how open orders block closing until served or voided.',
        crossSurfaceEffect:
          'Shift summary aggregates opening float, cash sales, tips, and approved refunds from shared selectors.',
        check: (state) =>
          Boolean(selectActiveShift(state)) ||
          state.events.some((e) => e.type === 'ShiftClosed'),
        showMe: showMeOpenShift,
      },
      {
        id: 'F-2',
        title: 'Resolve open orders so shift can close',
        route: '/pos/orders',
        role: 'CASHIER',
        instruction:
          'Complete or settle remaining open orders so 0 open orders remain blocking the shift.',
        crossSurfaceEffect:
          'All tables free up and the Close shift denomination counter unlocks.',
        check: (state) =>
          selectOpenOrders(state).length === 0 ||
          state.events.some((e) => e.type === 'ShiftClosed'),
        showMe: showMeResolveOpenOrders,
      },
      {
        id: 'F-3',
        title: 'Count cash by denomination & close shift',
        route: '/pos/shift',
        role: 'CASHIER',
        targetSelector: '[data-tour="pos-shift-close"]',
        instruction:
          'Enter counted bills and coins, review the neutral difference message, and click Close shift & archive report.',
        crossSurfaceEffect:
          'Shift closes, archives report to Manager Admin, and returns POS to the Shift Gate.',
        check: (state) => state.events.some((e) => e.type === 'ShiftClosed'),
        showMe: showMeCloseShift,
      },
    ],
  },
];

export const QUICK_LOOK_TOUR: PortfolioTourDefinition = {
  id: 'quick',
  title: 'Quick look · 60 seconds',
  subtitle: 'Three steps showing Counter, Bar, and Pantry staying in sync.',
  defaultRole: 'CASHIER',
  startRoute: '/pos',
  suggestSplitView: true,
  steps: [
    {
      id: 'Q-1',
      title: 'Take an order at the counter',
      route: '/pos',
      role: 'CASHIER',
      targetSelector: '[data-tour="pos-latte-tile"]',
      instruction:
        'Tap Latte on the Cashier POS (then Charge) — or tap Show me — to send a fresh order into the shared store.',
      crossSurfaceEffect:
        'Sends a ticket straight to Barista KDS, depletes beans + milk, and updates expected shift cash.',
      check: (state) =>
        state.orders.some(
          (o) =>
            o.orderNumber >= 107 &&
            o.status !== 'OPEN' &&
            state.tickets.some((t) => t.orderId === o.id)
        ),
      showMe: showMePayPosOrder,
    },
    {
      id: 'Q-2',
      title: 'Start & finish the drink on the Barista display',
      route: '/kds',
      role: 'BARISTA',
      targetSelector: '[data-tour="kds-ticket-action"]',
      instruction:
        'Start and complete a bar ticket on the Dark Roast KDS so the guest pickup board lights up Ready.',
      crossSurfaceEffect:
        'Order moves to READY on Cashier POS, Customer Call Board, and lowers the quoted café wait estimate.',
      check: (state) =>
        state.events.some(
          (e) => e.type === 'TicketCompleted' && !e.id.startsWith('evt-seed')
        ),
      showMe: showMeCompleteKdsTicket,
    },
    {
      id: 'Q-3',
      title: 'See pantry depletion & delivery recovery',
      route: '/admin/inventory',
      role: 'MANAGER',
      targetSelector: '[data-tour="inventory-receive-delivery"]',
      instruction:
        'Open Manager Inventory and click "+ Receive delivery" on Oat milk (or click Show me) to see availability recover everywhere.',
      crossSurfaceEffect:
        'StockMovement(DELIVERY) restores Oat milk onHand and re-enables Oat options live across POS & Guest QR.',
      check: (state) =>
        state.events.some((e) => e.type === 'DeliveryReceived'),
      showMe: async () => {
        await showMeDepleteOatMilk();
        await api.receiveOatMilkDeliveryShortcut();
      },
    },
  ],
};

export const FULL_PORTFOLIO_TOUR: PortfolioTourDefinition = {
  id: 'full',
  title: 'Full guided tour · ~4 minutes',
  subtitle: 'All six connected café journeys from morning opening to shift close.',
  defaultRole: 'CASHIER',
  startRoute: '/pos',
  steps: DEMO_JOURNEYS.flatMap((j) =>
    j.steps.map((s) => ({
      ...s,
      role: s.role || j.defaultRole,
      title: `${j.id} · ${s.title}`,
    }))
  ),
};

export function getTourDefinition(
  tourId: PortfolioTourId | null
): PortfolioTourDefinition | null {
  if (!tourId) return null;
  if (tourId === 'quick') return QUICK_LOOK_TOUR;
  if (tourId === 'full') return FULL_PORTFOLIO_TOUR;
  const journey = DEMO_JOURNEYS.find((j) => j.id === tourId);
  if (!journey) return null;
  return {
    id: journey.id,
    title: journey.title,
    subtitle: journey.subtitle,
    defaultRole: journey.defaultRole,
    startRoute: journey.startRoute,
    steps: journey.steps.map((s) => ({
      ...s,
      role: s.role || journey.defaultRole,
    })),
  };
}
