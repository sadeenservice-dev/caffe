import { CAFE_CONFIG, WaitEngineConfig } from '../domain/config';
import {
  OrderLine,
  Staff,
  Ticket,
  WaitEstimateResult,
} from '../domain/types';

/**
 * Engine 1: Live Wait Estimate Engine (`waitEstimate`).
 * Computes the estimated ready time (in minutes range), bottleneck station,
 * and plain-language explanation from the live station ticket queue,
 * baristas on duty (parallelism factor), per-line prepSeconds + modifier deltas,
 * and a rush multiplier when the queue exceeds the configured threshold.
 */

export interface TicketWithLines {
  ticket: Ticket;
  lines: OrderLine[];
}

export function calculateRemainingTicketSeconds(
  ticketWithLines: TicketWithLines,
  nowMs: number
): number {
  const { ticket, lines } = ticketWithLines;
  if (ticket.status === 'DONE') return 0;

  const ticketLines = lines.filter(
    (l) => ticket.lineIds.includes(l.id) && l.status !== 'REMOVED'
  );
  const totalPrepSeconds = ticketLines.reduce(
    (sum, line) => sum + line.prepSecondsPerUnit * line.qty,
    0
  );

  if (ticket.status === 'IN_PROGRESS' && ticket.startedAt) {
    const elapsedSeconds = Math.max(
      0,
      Math.floor((nowMs - ticket.startedAt) / 1000)
    );
    // Keep at least 15 seconds remaining if not yet marked DONE
    return Math.max(15, totalPrepSeconds - elapsedSeconds);
  }

  return totalPrepSeconds;
}

export function waitEstimate(
  openTicketsWithLines: TicketWithLines[],
  staffOnDuty: Staff[],
  nowMs: number,
  newOrderLines: Pick<
    OrderLine,
    'station' | 'prepSecondsPerUnit' | 'qty' | 'status'
  >[] = [],
  config: WaitEngineConfig = CAFE_CONFIG.waitEngine
): WaitEstimateResult {
  const activeTickets = openTicketsWithLines.filter(
    (t) => t.ticket.status !== 'DONE'
  );

  let barQueueSeconds = 0;
  let kitchenQueueSeconds = 0;
  let barItemCount = 0;
  let kitchenItemCount = 0;
  let barTicketCount = 0;
  let kitchenTicketCount = 0;

  for (const item of activeTickets) {
    const remSec = calculateRemainingTicketSeconds(item, nowMs);
    const activeLines = item.lines.filter(
      (l) => item.ticket.lineIds.includes(l.id) && l.status !== 'REMOVED'
    );
    const itemCount = activeLines.reduce((s, l) => s + l.qty, 0);

    if (item.ticket.station === 'BAR') {
      barQueueSeconds += remSec;
      barItemCount += itemCount;
      barTicketCount += 1;
    } else if (item.ticket.station === 'KITCHEN') {
      kitchenQueueSeconds += remSec;
      kitchenItemCount += itemCount;
      kitchenTicketCount += 1;
    }
  }

  // Include new order lines being evaluated
  let newBarSeconds = 0;
  let newKitchenSeconds = 0;
  let newBarItems = 0;
  let newKitchenItems = 0;

  for (const line of newOrderLines) {
    if (line.status === 'REMOVED') continue;
    const lineSec = line.prepSecondsPerUnit * line.qty;
    if (line.station === 'BAR') {
      newBarSeconds += lineSec;
      newBarItems += line.qty;
    } else if (line.station === 'KITCHEN') {
      newKitchenSeconds += lineSec;
      newKitchenItems += line.qty;
    }
  }

  const baristasOnDutyCount = Math.max(
    config.minBaristasOnDuty,
    staffOnDuty.filter((s) => s.role === 'BARISTA' && s.isOnDuty).length
  );

// explain:start wait-estimate-engine
  const barParallelism =
    1 + (baristasOnDutyCount - 1) * config.parallelismEfficiency;
  const totalBarItems = barItemCount + newBarItems;
  const totalKitchenItems = kitchenItemCount + newKitchenItems;
  const isRushActive =
    barItemCount >= config.rushQueueThresholdItems ||
    kitchenItemCount >= config.rushQueueThresholdItems;
  const barRushFactor =
    totalBarItems > config.rushQueueThresholdItems ? config.rushMultiplier : 1.0;
  const kitchenRushFactor =
    totalKitchenItems > config.rushQueueThresholdItems
      ? config.rushMultiplier
      : 1.0;
  const effectiveNewBarSec = newOrderLines.length === 0 ? 90 : newBarSeconds;
  const effectiveNewKitchenSec = newOrderLines.length === 0 ? 0 : newKitchenSeconds;
  const rawBarWaitSec =
    ((barQueueSeconds + effectiveNewBarSec) / barParallelism) * barRushFactor;
  const rawKitchenWaitSec =
    (kitchenQueueSeconds + effectiveNewKitchenSec) * kitchenRushFactor;
// explain:end wait-estimate-engine

  const hasBarWork =
    newOrderLines.length === 0 || effectiveNewBarSec > 0 || barQueueSeconds > 0;
  const hasKitchenWork =
    effectiveNewKitchenSec > 0 ||
    (newOrderLines.length === 0 && kitchenQueueSeconds > rawBarWaitSec);

  const candidateBarSec = hasBarWork
    ? rawBarWaitSec + config.handoffBufferSeconds
    : 0;
  const candidateKitchenSec = hasKitchenWork
    ? rawKitchenWaitSec + config.handoffBufferSeconds
    : 0;

  let bottleneckStation: 'BAR' | 'KITCHEN' | 'NONE' = 'BAR';
  let dominantSeconds = candidateBarSec;

  if (candidateKitchenSec > candidateBarSec && candidateKitchenSec > 0) {
    bottleneckStation = 'KITCHEN';
    dominantSeconds = candidateKitchenSec;
  } else if (candidateBarSec > 0) {
    bottleneckStation = 'BAR';
    dominantSeconds = candidateBarSec;
  } else {
    bottleneckStation = 'NONE';
    dominantSeconds = config.handoffBufferSeconds;
  }

  const baseMinutes = Math.max(1, Math.round(dominantSeconds / 60));
  const minMinutes = Math.max(1, baseMinutes);
  const maxMinutes = minMinutes + config.rangeSpreadMinutes;
  const formattedRange = `${minMinutes}–${maxMinutes} min`;

  let reason = 'Bar is clear · Ready right away';
  if (bottleneckStation === 'BAR') {
    if (barItemCount === 0) {
      reason =
        baristasOnDutyCount > 1
          ? `Bar is clear (${baristasOnDutyCount} baristas on bar)`
          : 'Bar is clear';
    } else if (isRushActive) {
      reason = `Bar is running ${barItemCount} ${
        barItemCount === 1 ? 'drink' : 'drinks'
      } deep · Rush load`;
    } else {
      reason = `Bar is running ${barItemCount} ${
        barItemCount === 1 ? 'drink' : 'drinks'
      } deep`;
    }
  } else if (bottleneckStation === 'KITCHEN') {
    if (kitchenItemCount === 0) {
      reason = 'Kitchen oven warming for food item';
    } else {
      reason = `Kitchen is running ${kitchenItemCount} ${
        kitchenItemCount === 1 ? 'item' : 'items'
      } deep`;
    }
  }

  return {
    minMinutes,
    maxMinutes,
    formattedRange,
    bottleneckStation,
    reason,
    barQueueSeconds,
    kitchenQueueSeconds,
    barTicketCount,
    kitchenTicketCount,
    baristasOnDuty: baristasOnDutyCount,
    isRushActive,
  };
}
