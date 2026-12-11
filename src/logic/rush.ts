import { CAFE_CONFIG, RushEngineConfig } from '../domain/config';
import {
  PauseSuggestionItem,
  Product,
  ProductId,
  Recipe,
  RushStateResult,
  Staff,
} from '../domain/types';
import { TicketWithLines } from './waitEstimate';

/**
 * Phase 3 Signature Engine: Rush Detection & Pause Suggestion (`rush.detect` and `rush.suggestPause`).
 *
 * - `detect(queue, staffOnDuty, nowMs, config)`: returns `NORMAL`, `BUSY`, or `RUSH`
 *   along with the plain-language rule that triggered it (e.g. "9 open tickets with 2 baristas").
 * - `suggestPause(queue, products, recipes, nowMs)`: ranks products by how much time they add
 *   per order versus the queue they would help clear, returning actionable suggestions with
 *   computed impact ("Pausing Cold brew saves about 3 min per order").
 *   Safety rule: Skips items with no remaining demand, items already paused, and NEVER suggests
 *   pausing an item that has allergen-critical orders already in the queue.
 */

export function detect(
  queue: TicketWithLines[],
  staffOnDuty: Staff[],
  _nowMs: number,
  config: RushEngineConfig = CAFE_CONFIG.rushEngine
): RushStateResult {
  const openTickets = queue.filter((q) => q.ticket.status !== 'DONE');
  const openTicketCount = openTickets.length;

  let queuedItemCount = 0;
  for (const item of openTickets) {
    const activeLines = item.lines.filter(
      (l) => item.ticket.lineIds.includes(l.id) && l.status !== 'REMOVED'
    );
    for (const line of activeLines) {
      const isLineDone = item.ticket.completedLineIds?.includes(line.id);
      if (!isLineDone) {
        queuedItemCount += line.qty;
      }
    }
  }

  const baristasOnDuty = Math.max(
    1,
    staffOnDuty.filter((s) => s.role === 'BARISTA' && s.isOnDuty).length
  );

  const ticketsPerBarista = openTicketCount / baristasOnDuty;
  const baristaWord = baristasOnDuty === 1 ? 'barista' : 'baristas';

// explain:start rush-and-pause-engine
  if (
    ticketsPerBarista >= config.rushTicketsPerBarista ||
    queuedItemCount >= config.rushItemsThreshold
  ) {
    const ruleFired =
      ticketsPerBarista >= config.rushTicketsPerBarista
        ? `${openTicketCount} open tickets with ${baristasOnDuty} ${baristaWord}`
        : `${queuedItemCount} active items queued with ${baristasOnDuty} ${baristaWord}`;

    return {
      level: 'RUSH',
      ruleFired,
      openTicketCount,
      queuedItemCount,
      baristasOnDuty,
      ticketsPerBarista,
    };
  }
// explain:end rush-and-pause-engine

  if (
    ticketsPerBarista >= config.busyTicketsPerBarista ||
    queuedItemCount >= config.busyItemsThreshold
  ) {
    const ruleFired =
      ticketsPerBarista >= config.busyTicketsPerBarista
        ? `${openTicketCount} open tickets with ${baristasOnDuty} ${baristaWord}`
        : `${queuedItemCount} active items queued with ${baristasOnDuty} ${baristaWord}`;

    return {
      level: 'BUSY',
      ruleFired,
      openTicketCount,
      queuedItemCount,
      baristasOnDuty,
      ticketsPerBarista,
    };
  }

  return {
    level: 'NORMAL',
    ruleFired: `${openTicketCount} open ${
      openTicketCount === 1 ? 'ticket' : 'tickets'
    } with ${baristasOnDuty} ${baristaWord}`,
    openTicketCount,
    queuedItemCount,
    baristasOnDuty,
    ticketsPerBarista,
  };
}

export function suggestPause(
  queue: TicketWithLines[],
  products: Product[],
  _recipes: Recipe[],
  nowMs: number,
  defaultDurationMinutes: number = CAFE_CONFIG.rushEngine.defaultPauseDurationMinutes
): PauseSuggestionItem[] {
  const openTickets = queue.filter((q) => q.ticket.status !== 'DONE');
  if (openTickets.length === 0) return [];

  // Track queued demand per product AND whether any open order containing this product has an allergy flag
  const demandByProductId = new Map<ProductId, number>();
  const allergenCriticalProductIds = new Set<ProductId>();

  for (const item of openTickets) {
    const activeOrderLines = item.lines.filter((l) => l.status !== 'REMOVED');
    const orderHasAllergy = activeOrderLines.some(
      (l) => l.allergyFlag !== 'None'
    );

    const ticketLines = activeOrderLines.filter((l) =>
      item.ticket.lineIds.includes(l.id)
    );

    for (const line of ticketLines) {
      const isLineDone = item.ticket.completedLineIds?.includes(line.id);
      if (isLineDone) continue;

      demandByProductId.set(
        line.productId,
        (demandByProductId.get(line.productId) || 0) + line.qty
      );

      // Never suggest pausing an item that has allergen-critical orders already in the queue
      if (line.allergyFlag !== 'None' || orderHasAllergy) {
        allergenCriticalProductIds.add(line.productId);
      }
    }
  }

  const suggestions: PauseSuggestionItem[] = [];

  for (const product of products) {
    // Skip inactive or already paused products
    if (!product.isActive) continue;
    const isCurrentlyPaused =
      Boolean(product.pausedReason) &&
      (!product.pausedUntil || nowMs < product.pausedUntil);
    if (isCurrentlyPaused) continue;

    // Skip products with no remaining demand in the open queue
    const queuedUnitCount = demandByProductId.get(product.id) || 0;
    if (queuedUnitCount <= 0) continue;

    // Safety rule: Never suggest pausing an item with a pending allergen-critical order
    if (allergenCriticalProductIds.has(product.id)) continue;

    const totalQueuedPrepSeconds = product.prepSeconds * queuedUnitCount;
    // Estimate minutes saved per order wave if this item is paused
    const estimatedSavedMinutesPerOrder = Math.max(
      1,
      Math.round((product.prepSeconds * Math.max(1.5, queuedUnitCount * 0.75)) / 60)
    );

    const impactStatement = `Pausing ${product.name.toLowerCase()} saves about ${estimatedSavedMinutesPerOrder} min per order (${queuedUnitCount} in queue · ${product.prepSeconds}s prep each)`;

    suggestions.push({
      productId: product.id,
      productName: product.name,
      station: product.station,
      prepSeconds: product.prepSeconds,
      queuedUnitCount,
      estimatedSavedMinutesPerOrder,
      impactStatement,
      affectedProductIds: [product.id],
      affectedProductNames: [product.name],
      suggestedDurationMinutes: defaultDurationMinutes,
    });
  }

  // Rank descending by total prep burden (prepSeconds * queuedUnitCount), then prepSeconds
  return suggestions.sort((a, b) => {
    const burdenA = a.prepSeconds * a.queuedUnitCount;
    const burdenB = b.prepSeconds * b.queuedUnitCount;
    if (burdenB !== burdenA) return burdenB - burdenA;
    if (b.prepSeconds !== a.prepSeconds) return b.prepSeconds - a.prepSeconds;
    return a.productName.localeCompare(b.productName);
  });
}

export const rush = {
  detect,
  suggestPause,
};
