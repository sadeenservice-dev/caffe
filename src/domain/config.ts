/**
 * Single configuration source for brand identity, default tax rate,
 * wait-time engine weights, ticket priority weights, rush & pause rules,
 * customer QR anti-spam rules, and operational thresholds.
 * Changing brandName here updates every surface in the application.
 */

export interface WaitEngineConfig {
  /** Base buffer seconds added to every order for handoff */
  handoffBufferSeconds: number;
  /** Number of active drinks/items at a station before rush multiplier applies */
  rushQueueThresholdItems: number;
  /** Multiplier applied when queue depth exceeds rushQueueThresholdItems */
  rushMultiplier: number;
  /** Minimum parallelism factor if no staff are marked on duty */
  minBaristasOnDuty: number;
  /** Efficiency factor for each additional barista on duty (e.g., 0.85 per extra barista) */
  parallelismEfficiency: number;
  /** Range spread in minutes for the customer/cashier wait estimate (e.g., 2 -> 6-8 min) */
  rangeSpreadMinutes: number;
}

export interface TicketPriorityConfig {
  /** Elapsed seconds before a ticket escalates from NORMAL to AGING */
  agingThresholdSeconds: number;
  /** Elapsed seconds before a ticket escalates to LATE */
  lateThresholdSeconds: number;
  /** Elapsed seconds before a ticket escalates to VERY_LATE */
  veryLateThresholdSeconds: number;
  /** Priority points added per 10 seconds of age */
  ageWeightPerTenSeconds: number;
  /** Boost when order is TAKE_AWAY with a named customer waiting at the counter */
  takeAwayWaitingBoost: number;
  /** Boost when any line on the ticket has a declared allergy */
  allergyBoost: number;
  /** Boost when another station ticket for the same order is already DONE */
  halfServedBoost: number;
  /** Pin boost ensuring LATE tickets never drop behind non-late tickets */
  latePinBoost: number;
  /** Pin boost ensuring VERY_LATE tickets stay ahead of all other tickets */
  veryLatePinBoost: number;
}

export interface RushEngineConfig {
  /** Open tickets per barista on duty that triggers BUSY state */
  busyTicketsPerBarista: number;
  /** Open tickets per barista on duty that triggers RUSH state */
  rushTicketsPerBarista: number;
  /** Total queued items across active tickets that triggers BUSY state */
  busyItemsThreshold: number;
  /** Total queued items across active tickets that triggers RUSH state */
  rushItemsThreshold: number;
  /** Default pause duration in minutes when accepting a pause suggestion */
  defaultPauseDurationMinutes: number;
  /** Elapsed ready waiting seconds before Ready screen escalates an uncollected order */
  readyEscalationSeconds: number;
  /** Whether automated pause suggestions are enabled during BUSY/RUSH */
  pauseSuggestionsEnabled: boolean;
  /** Minimum saved minutes per order required to surface a pause suggestion */
  minPauseImpactMinutes: number;
}

export interface CustomerQrConfig {
  /** Maximum unpaid QR orders allowed on a single table simultaneously */
  maxUnpaidQrOrdersPerTable: number;
  /** Cooldown in seconds between QR order submissions from the same session/table */
  submissionCooldownSeconds: number;
  /** Cooldown in seconds between "Call a team member" requests for a table */
  staffRequestCooldownSeconds: number;
  /** Café opening hour (0-23 UTC on simulated clock) */
  openingHourUtc: number;
  /** Café closing hour (0-23 UTC on simulated clock) */
  closingHourUtc: number;
  /** How Ready orders at a table are delivered */
  tableServiceMode: 'BRING_TO_TABLE' | 'PICKUP_AT_COUNTER';
  /** Interval in minutes between takeaway pickup slots */
  pickupSlotIntervalMinutes: number;
  /** Maximum takeaway orders per pickup time slot before slot fills up */
  pickupSlotMaxOrders: number;
}

export interface WeekdayHours {
  day: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
  openHourUtc: number;
  closeHourUtc: number;
  isClosed?: boolean;
}

export interface CafeConfig {
  brandName: string;
  locationName: string;
  address: string;
  currencyCode: 'USD';
  currencySymbol: '$';
  defaultTaxRateBasisPoints: number; // 800 = 8.00%
  lowStockServingThreshold: number; // 5 servings or fewer -> LOW
  shiftDiscrepancyNoteThresholdCents: number; // 500 = $5.00
  stockCountNoteThresholdCents: number; // 1000 = $10.00 value difference requires note
  targetCoverDays: number; // 7 days target cover for suggested reorder
  tipPresetsPercent: [number, number, number];
  weekdayHours: WeekdayHours[];
  waitEngine: WaitEngineConfig;
  ticketPriority: TicketPriorityConfig;
  rushEngine: RushEngineConfig;
  customerQr: CustomerQrConfig;
}

export const CAFE_CONFIG: CafeConfig = {
  brandName: 'Alba Coffee',
  locationName: 'Roastery & Counter · North Mercer',
  address: '412 Mercer St, Seattle, WA',
  currencyCode: 'USD',
  currencySymbol: '$',
  defaultTaxRateBasisPoints: 800, // 8%
  lowStockServingThreshold: 5,
  shiftDiscrepancyNoteThresholdCents: 500, // $5.00
  stockCountNoteThresholdCents: 1000, // $10.00
  targetCoverDays: 7,
  tipPresetsPercent: [10, 15, 20],
  weekdayHours: [
    { day: 'Mon', openHourUtc: 6, closeHourUtc: 20 },
    { day: 'Tue', openHourUtc: 6, closeHourUtc: 20 },
    { day: 'Wed', openHourUtc: 6, closeHourUtc: 20 },
    { day: 'Thu', openHourUtc: 6, closeHourUtc: 20 },
    { day: 'Fri', openHourUtc: 6, closeHourUtc: 21 },
    { day: 'Sat', openHourUtc: 7, closeHourUtc: 21 },
    { day: 'Sun', openHourUtc: 7, closeHourUtc: 19 },
  ],
  waitEngine: {
    handoffBufferSeconds: 35,
    rushQueueThresholdItems: 5,
    rushMultiplier: 1.35,
    minBaristasOnDuty: 1,
    parallelismEfficiency: 0.85,
    rangeSpreadMinutes: 2,
  },
  ticketPriority: {
    agingThresholdSeconds: 150, // 2m 30s
    lateThresholdSeconds: 240, // 4m 00s
    veryLateThresholdSeconds: 360, // 6m 00s
    ageWeightPerTenSeconds: 2,
    takeAwayWaitingBoost: 35,
    allergyBoost: 45,
    halfServedBoost: 60,
    latePinBoost: 1000,
    veryLatePinBoost: 2000,
  },
  rushEngine: {
    busyTicketsPerBarista: 3,
    rushTicketsPerBarista: 4,
    busyItemsThreshold: 6,
    rushItemsThreshold: 8,
    defaultPauseDurationMinutes: 15,
    readyEscalationSeconds: 180, // 3 min waiting on Ready counter
    pauseSuggestionsEnabled: true,
    minPauseImpactMinutes: 1,
  },
  customerQr: {
    maxUnpaidQrOrdersPerTable: 3,
    submissionCooldownSeconds: 20,
    staffRequestCooldownSeconds: 60,
    openingHourUtc: 6,
    closingHourUtc: 20,
    tableServiceMode: 'BRING_TO_TABLE',
    pickupSlotIntervalMinutes: 10,
    pickupSlotMaxOrders: 3,
  },
};

export interface PortfolioConfig {
  builderName: string;
  builderRole: string;
  repoUrl?: string;
}

export const PORTFOLIO_CONFIG: PortfolioConfig = {
  builderName: 'Alba Studio Builder',
  builderRole: 'Product Design & Frontend Systems Engineering',
  repoUrl: undefined,
};

