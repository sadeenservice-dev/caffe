import { CAFE_CONFIG, TicketPriorityConfig } from '../domain/config';
import {
  Order,
  OrderLine,
  Ticket,
  TicketPriorityResult,
  TicketTimerTier,
} from '../domain/types';

/**
 * Phase 3 Pure Ticket Priority & Timer Escalation Engine (`ticketPriority`).
 *
 * Rules:
 * 1. Age raises priority steadily (`ageWeightPerTenSeconds` per 10s elapsed).
 * 2. Take Away with a named customer waiting raises priority (`"Customer waiting at counter"`).
 * 3. Allergy-flagged lines (`allergyFlag !== 'None'`) raise priority (`"Allergy flag"`).
 * 4. An order already half-served (sibling station ticket is DONE while this ticket is open)
 *    raises priority (`"Table half-served"`).
 * 5. Modified tickets stay in place (their original `createdAt` age is preserved) and never drop in priority.
 * 6. A Late (`LATE` or `VERY_LATE`) ticket never leaves its position — pinned by arrival order ahead of non-late tickets.
 * 7. Ties break deterministically by creation time (`createdAt`), then `orderNumber`, then `ticket.id`.
 */

export interface TicketPriorityContext {
  order?: Order;
  ticketLines: OrderLine[];
  siblingTicketsForOrder: Ticket[];
  allOpenTickets: Ticket[];
  config?: TicketPriorityConfig;
}

export function computeTicketTimerTier(
  elapsedSeconds: number,
  config: TicketPriorityConfig = CAFE_CONFIG.ticketPriority
): TicketTimerTier {
  if (elapsedSeconds >= config.veryLateThresholdSeconds) {
    return 'VERY_LATE';
  }
  if (elapsedSeconds >= config.lateThresholdSeconds) {
    return 'LATE';
  }
  if (elapsedSeconds >= config.agingThresholdSeconds) {
    return 'AGING';
  }
  return 'NORMAL';
}

export function ticketPriority(
  ticket: Ticket,
  nowMs: number,
  context: TicketPriorityContext
): TicketPriorityResult {
  const config = context.config || CAFE_CONFIG.ticketPriority;
  const elapsedSeconds = Math.max(
    0,
    Math.floor((nowMs - ticket.createdAt) / 1000)
  );
  const timerTier = computeTicketTimerTier(elapsedSeconds, config);

  const activeLines = context.ticketLines.filter(
    (l) => l.status !== 'REMOVED'
  );

  // 1. Steady age points
  const ageScore =
    Math.floor(elapsedSeconds / 10) * config.ageWeightPerTenSeconds;

  let score = ageScore;
  const reasons: string[] = [];

  // Check if this ticket is the oldest among all currently open tickets
  const openTickets = context.allOpenTickets.filter(
    (t) => t.status !== 'DONE'
  );
  const earliestCreatedAt =
    openTickets.length > 0
      ? Math.min(...openTickets.map((t) => t.createdAt))
      : ticket.createdAt;
  const isOldest = ticket.createdAt <= earliestCreatedAt;

  // 2. Half-served order (another station is DONE while this station is still working)
  const siblingTickets = context.siblingTicketsForOrder.filter(
    (t) => t.id !== ticket.id
  );
  const isHalfServed =
    siblingTickets.length > 0 &&
    siblingTickets.some((t) => t.status === 'DONE') &&
    ticket.status !== 'DONE';

  if (isHalfServed) {
    score += config.halfServedBoost;
    reasons.push('Table half-served');
  }

  // 3. Allergy flag on any active line
  const hasAllergy = activeLines.some((l) => l.allergyFlag !== 'None');
  if (hasAllergy) {
    score += config.allergyBoost;
    reasons.push('Allergy flag');
  }

  // 4. Take Away with a named customer waiting at the counter
  const isTakeAwayCustomerWaiting =
    context.order?.type === 'TAKE_AWAY' &&
    Boolean(context.order.customerName && context.order.customerName.trim());

  if (isTakeAwayCustomerWaiting) {
    score += config.takeAwayWaitingBoost;
    reasons.push('Customer waiting at counter');
  }

  // 5. Oldest marker
  if (isOldest) {
    reasons.push('Oldest');
  }

  // 6. Late pin boost so Late / Very Late tickets never drop behind non-late tickets
  const isLatePinned = timerTier === 'LATE' || timerTier === 'VERY_LATE';
  if (timerTier === 'VERY_LATE') {
    score += config.veryLatePinBoost;
  } else if (timerTier === 'LATE') {
    score += config.latePinBoost;
  }

  const primaryReason =
    reasons[0] || (elapsedSeconds >= 120 ? 'Oldest' : 'In queue sequence');

  return {
    score,
    primaryReason,
    reasons: reasons.length > 0 ? reasons : [primaryReason],
    timerTier,
    elapsedSeconds,
    isLatePinned,
  };
}

export interface PrioritizedTicketItem {
  ticket: Ticket;
  priority: TicketPriorityResult;
}

/**
 * Orders a list of open station tickets according to `ticketPriority` rules:
 * - Any ticket that has reached `LATE` or `VERY_LATE` never leaves its position (ordered strictly by `createdAt` ahead of non-late tickets).
 * - Remaining tickets sort by `priority.score` descending.
 * - Ties break deterministically by `ticket.createdAt` ascending, then `ticket.orderNumber` ascending, then `ticket.id`.
 */
export function sortTicketsByPriority(
  tickets: Ticket[],
  nowMs: number,
  buildContext: (ticket: Ticket) => TicketPriorityContext
): PrioritizedTicketItem[] {
  const evaluated: PrioritizedTicketItem[] = tickets.map((ticket) => ({
    ticket,
    priority: ticketPriority(ticket, nowMs, buildContext(ticket)),
  }));

// explain:start kds-ticket-priority
  return evaluated.sort((a, b) => {
    if (a.priority.isLatePinned && b.priority.isLatePinned) {
      if (a.ticket.createdAt !== b.ticket.createdAt) {
        return a.ticket.createdAt - b.ticket.createdAt;
      }
      return a.ticket.orderNumber - b.ticket.orderNumber;
    }
    if (a.priority.isLatePinned !== b.priority.isLatePinned) {
      return a.priority.isLatePinned ? -1 : 1;
    }
    if (b.priority.score !== a.priority.score) {
      return b.priority.score - a.priority.score;
    }
    if (a.ticket.createdAt !== b.ticket.createdAt) {
      return a.ticket.createdAt - b.ticket.createdAt;
    }
    if (a.ticket.orderNumber !== b.ticket.orderNumber) {
      return a.ticket.orderNumber - b.ticket.orderNumber;
    }
    return a.ticket.id.localeCompare(b.ticket.id);
// explain:end kds-ticket-priority
  });
}
