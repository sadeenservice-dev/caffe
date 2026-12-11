import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { EmptyState } from '../../components/EmptyState';
import { ErrorState } from '../../components/ErrorState';
import { Marker } from '../../components/Marker';
import { Numeral } from '../../components/Numeral';
import { RowMenu, RowMenuItem } from '../../components/RowMenu';
import { Skeleton } from '../../components/Skeleton';
import { Trace } from '../../components/Trace';
import { api, selectors, useAlbaState } from '../../data/api';
import { IngredientId, Order, ProductId, RefundId } from '../../domain/types';
import { formatCents } from '../../logic/pricing';

export interface AdminOverviewSectionProps {
  onOpenReceiveDelivery: (
    ingredientId?: IngredientId,
    draftId?: string
  ) => void;
  onSelectOrder: (order: Order) => void;
  onOpenAuditSheet: () => void;
  isLoading?: boolean;
}

export const AdminOverviewSection: React.FC<AdminOverviewSectionProps> = ({
  onOpenReceiveDelivery,
  onSelectOrder,
  onOpenAuditSheet,
  isLoading = false,
}) => {
  const state = useAlbaState();
  const navigate = useNavigate();

  const [showAllAttention, setShowAllAttention] = useState(false);
  const [showJustHappened, setShowJustHappened] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [confirmRefund, setConfirmRefund] = useState<{
    refundId: RefundId;
    title: string;
    detail: string;
  } | null>(null);

  const overview = useMemo(
    () => selectors.selectAdminOverviewMetrics(state),
    [state]
  );
  const stationSummaries = useMemo(
    () => selectors.selectStationSummaries(state),
    [state]
  );
  const attentionItems = useMemo(
    () => selectors.selectAdminNeedsAttention(state),
    [state]
  );
  const topProducts = useMemo(
    () => selectors.selectMostOrderedProducts(state, 5),
    [state]
  );
  const pausedProducts = useMemo(
    () =>
      state.products.filter(
        (p) => Boolean(p.pausedUntil && p.pausedUntil > state.now)
      ),
    [state.products, state.now]
  );

  const handleAdjustBaristasOnDuty = async (delta: -1 | 1) => {
    setErrorMessage(null);
    const next = Math.max(1, Math.min(4, overview.baristasOnDuty + delta));
    const res = await api.setBaristasOnDuty(next);
    if (!res.ok) {
      setErrorMessage(res.error || 'Could not update baristas on duty.');
    }
  };

  const visibleAttention = showAllAttention
    ? attentionItems
    : attentionItems.slice(0, 5);

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading overview">
        <div className="rounded-[28px] bg-[var(--raised)] p-6 sm:p-8 alba-e1">
          <Skeleton rows={3} heightClass="h-14" />
        </div>
        <div className="rounded-[28px] bg-[var(--raised)] p-6 alba-e1">
          <Skeleton rows={4} heightClass="h-14" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {errorMessage && (
        <ErrorState
          title="Could not update café overview"
          message={errorMessage}
          retryLabel="Dismiss"
          onRetry={() => setErrorMessage(null)}
        />
      )}

      {/* 1. Calm Top Summary Panel + Single Primary Action */}
      <section
        aria-label="Live service summary"
        className="rounded-[28px] bg-[var(--raised)] p-5 sm:p-8 alba-e1 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
          <div>
            <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
              Today at a glance
            </h2>
            <p className="text-[13px] text-[var(--muted)]">
              Live figures synced across counter, barista display, and tables.
            </p>
          </div>
          <Button
            variant="primary"
            size="md"
            onClick={() => onOpenReceiveDelivery('ing-oat-milk')}
          >
            + Receive delivery
          </Button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Hero figures + quiet wait estimate line */}
          <div className="lg:col-span-7 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div>
                <span className="text-[13px] font-medium text-[var(--muted)] block">
                  Orders today
                </span>
                <div className="flex items-baseline gap-2.5 mt-1">
                  <Numeral
                    value={overview.ordersTodayCount}
                    className="font-display font-semibold text-[40px] sm:text-[48px] text-[var(--ink)] tracking-[-0.02em] leading-none"
                  />
                  <span
                    className={`text-[13px] font-medium ${
                      overview.vsYesterdayDelta >= 0
                        ? 'text-[var(--brand)]'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    {overview.vsYesterdayLabel}
                  </span>
                </div>
                <span className="text-[13px] text-[var(--muted)] block mt-1.5">
                  {overview.openTicketsCount} open tickets ·{' '}
                  {stationSummaries.readyOrderCount} ready
                </span>
              </div>

              <div>
                <span className="text-[13px] font-medium text-[var(--muted)] block">
                  Revenue today
                </span>
                <div className="flex items-baseline gap-2.5 mt-1">
                  <Numeral
                    value={overview.revenueTodayCents}
                    isCents
                    className="font-display font-semibold text-[40px] sm:text-[48px] text-[var(--ink)] tracking-[-0.02em] leading-none"
                  />
                </div>
                <span className="text-[13px] text-[var(--muted)] block mt-1.5">
                  Avg ticket {formatCents(overview.averageTicketCents)}
                </span>
              </div>

              <div>
                <span className="text-[13px] font-medium text-[var(--muted)] block">
                  Baristas on duty
                </span>
                <div className="flex items-center gap-3 mt-1">
                  <Numeral
                    value={overview.baristasOnDuty}
                    className="font-display font-semibold text-[40px] sm:text-[48px] text-[var(--ink)] tracking-[-0.02em] leading-none"
                  />
                  <div className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-2)] p-1">
                    <button
                      type="button"
                      onClick={() => handleAdjustBaristasOnDuty(-1)}
                      disabled={overview.baristasOnDuty <= 1}
                      aria-label="Decrease baristas on duty"
                      className="w-8 h-8 rounded-full bg-[var(--raised)] text-[var(--ink)] hover:bg-[var(--brand-soft)] disabled:opacity-40 cursor-pointer flex items-center justify-center font-semibold"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustBaristasOnDuty(1)}
                      disabled={overview.baristasOnDuty >= 4}
                      aria-label="Increase baristas on duty"
                      className="w-8 h-8 rounded-full bg-[var(--raised)] text-[var(--ink)] hover:bg-[var(--brand-soft)] disabled:opacity-40 cursor-pointer flex items-center justify-center font-semibold"
                    >
                      +
                    </button>
                  </div>
                </div>
                <span className="text-[13px] text-[var(--muted)] block mt-1.5">
                  Bar {stationSummaries.barOpenCount} · Kitchen{' '}
                  {stationSummaries.kitchenOpenCount} tickets
                </span>
              </div>
            </div>

            {/* Quiet Wait Estimate Line */}
            <div
              data-explain="wait-estimate"
              className="px-4 py-3 rounded-[18px] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex flex-wrap items-center gap-2 text-[14px]">
                <span className="text-[var(--muted)]">
                  Live wait estimate:
                </span>
                <span className="font-display font-semibold text-[var(--ink)]">
                  {overview.waitEst.formattedRange}
                </span>
                <span className="text-[var(--muted)]">·</span>
                <span className="text-[var(--ink-2)]">
                  {overview.waitEst.reason}
                </span>
              </div>
              <Marker
                kind={
                  overview.rushState.level === 'RUSH'
                    ? 'low'
                    : overview.rushState.level === 'BUSY'
                    ? 'in-progress'
                    : 'available'
                }
                label={
                  overview.rushState.level === 'RUSH'
                    ? 'Rush'
                    : overview.rushState.level === 'BUSY'
                    ? 'Busy'
                    : 'Calm'
                }
              />
            </div>
          </div>

          {/* Right: Soft 15-minute order trace */}
          <div className="lg:col-span-5 rounded-[20px] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display font-semibold text-[16px] text-[var(--ink)]">
                  15-minute order pace
                </h3>
                <p className="text-[13px] text-[var(--muted)]">
                  Orders per 15-minute window today since opening
                </p>
              </div>
              <span className="text-[13px] text-[var(--brand)] font-medium">
                Live curve
              </span>
            </div>

            <Trace
              points={overview.trace15Min.map((b) => ({
                label: b.timeLabel,
                value: b.orderCount,
              }))}
              height={120}
              formatValue={(v) => `${v} orders`}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[13px] text-[var(--muted)]">
              <span>
                Peak window:{' '}
                <strong className="text-[var(--ink)]">
                  {Math.max(
                    ...overview.trace15Min.map((b) => b.orderCount),
                    0
                  )}{' '}
                  orders
                </strong>
              </span>
              <span>
                Active windows:{' '}
                <strong className="text-[var(--ink)]">
                  {overview.trace15Min.length} × 15m
                </strong>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Needs attention & Secondary panels */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Needs Attention Panel (7 columns) */}
        <section
          aria-label="Needs attention"
          data-explain="admin-needs-attention"
          className="lg:col-span-7 rounded-[28px] bg-[var(--raised)] p-5 sm:p-7 alba-e1 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-semibold text-xl text-[var(--ink)]">
                Needs attention
              </h2>
              <p className="text-[14px] text-[var(--muted)]">
                Stock shortages, rush pause ideas, overdue orders, and pending
                refunds.
              </p>
            </div>
            <Marker
              kind={attentionItems.length > 0 ? 'low' : 'available'}
              label={
                attentionItems.length === 0
                  ? 'All clear'
                  : `${attentionItems.length} item${
                      attentionItems.length === 1 ? '' : 's'
                    }`
              }
            />
          </div>

          {attentionItems.length === 0 ? (
            <EmptyState
              title="Everything is running smoothly"
              description="All ingredients are stocked, stations are moving on schedule, and no refunds are waiting."
              actionLabel="Check inventory"
              onAction={() => navigate('/admin/inventory')}
            />
          ) : (
            <div className="space-y-3">
              <div className="divide-y divide-[var(--line)]">
                {visibleAttention.map((item) => {
                  const menuItems: RowMenuItem[] = [];
                  if (
                    item.type === 'INGREDIENT_OUT' ||
                    item.type === 'INGREDIENT_LOW'
                  ) {
                    menuItems.push({
                      label: item.primaryActionLabel || 'Receive delivery',
                      onSelect: () =>
                        onOpenReceiveDelivery(
                          item.ingredientId,
                          item.deliveryDraftId
                        ),
                    });
                    menuItems.push({
                      label: 'Open inventory',
                      onSelect: () => navigate('/admin/inventory'),
                    });
                  } else if (
                    item.type === 'PAUSE_SUGGESTION' &&
                    item.productId
                  ) {
                    menuItems.push({
                      label: item.primaryActionLabel || 'Pause 15 min',
                      onSelect: async () => {
                        const res = await api.acceptPauseSuggestion(
                          item.productId as ProductId,
                          15
                        );
                        if (!res.ok) {
                          setErrorMessage(
                            res.error || 'Could not pause product.'
                          );
                        }
                      },
                    });
                    if (item.secondaryActionLabel) {
                      menuItems.push({
                        label: item.secondaryActionLabel,
                        onSelect: async () => {
                          const res = await api.dismissPauseSuggestion(
                            item.productId as ProductId
                          );
                          if (!res.ok) {
                            setErrorMessage(
                              res.error || 'Could not dismiss suggestion.'
                            );
                          }
                        },
                      });
                    }
                  } else if (item.type === 'PENDING_REFUND' && item.refundId) {
                    menuItems.push({
                      label: 'Approve refund',
                      onSelect: () =>
                        setConfirmRefund({
                          refundId: item.refundId!,
                          title: item.title,
                          detail: item.detail,
                        }),
                    });
                    if (item.orderId) {
                      menuItems.push({
                        label: 'Inspect order',
                        onSelect: () => {
                          const ord = state.orders.find(
                            (o) => o.id === item.orderId
                          );
                          if (ord) onSelectOrder(ord);
                        },
                      });
                    }
                  } else if (item.type === 'LATE_TICKET') {
                    menuItems.push({
                      label: item.primaryActionLabel || 'Open barista display',
                      onSelect: () => navigate('/kds'),
                    });
                  } else if (
                    item.type === 'UNPAID_QR_ORDER' &&
                    item.orderId
                  ) {
                    menuItems.push({
                      label: item.primaryActionLabel || 'Inspect order',
                      onSelect: () => {
                        const ord = state.orders.find(
                          (o) => o.id === item.orderId
                        );
                        if (ord) onSelectOrder(ord);
                      },
                    });
                  } else if (item.type === 'SHIFT_NOT_OPEN') {
                    menuItems.push({
                      label: item.primaryActionLabel || 'Open morning shift',
                      onSelect: () => navigate('/pos/shift'),
                    });
                  }

                  return (
                    <div
                      key={item.id}
                      className="min-h-[60px] py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3.5"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <Marker
                            kind={
                              item.type === 'INGREDIENT_OUT' ||
                              item.type === 'LATE_TICKET'
                                ? 'unavailable'
                                : 'low'
                            }
                            label={
                              item.type === 'INGREDIENT_OUT'
                                ? 'Out of stock'
                                : item.type === 'INGREDIENT_LOW'
                                ? 'Low stock'
                                : item.type === 'PAUSE_SUGGESTION'
                                ? 'Rush load'
                                : item.type === 'PENDING_REFUND'
                                ? 'Refund pending'
                                : item.type === 'UNPAID_QR_ORDER'
                                ? 'Pay at counter'
                                : item.type === 'SHIFT_NOT_OPEN'
                                ? 'Shift gate'
                                : 'Late ticket'
                            }
                          />
                          <span className="font-display font-semibold text-[15px] text-[var(--ink)]">
                            {item.title}
                          </span>
                        </div>
                        <p className="text-[13.5px] text-[var(--ink-2)]">
                          {item.detail}
                        </p>
                      </div>

                      {menuItems.length > 0 && (
                        <div className="shrink-0">
                          <RowMenu
                            label={`Actions for ${item.title}`}
                            items={menuItems}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {attentionItems.length > 5 && (
                <div className="pt-2 border-t border-[var(--line)]">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setShowAllAttention((v) => !v)}
                  >
                    {showAllAttention
                      ? 'Show top 5'
                      : `See all (${attentionItems.length})`}
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* Active Paused Products Row */}
          {pausedProducts.length > 0 && (
            <div className="pt-4 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-3 text-[14px]">
              <div className="flex flex-wrap items-center gap-2">
                <Marker kind="low" label="Temporarily paused for rush" />
                <span className="text-[var(--ink-2)]">
                  {pausedProducts.map((p) => p.name).join(', ')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {pausedProducts.map((prod) => (
                  <Button
                    key={prod.id}
                    variant="secondary"
                    size="sm"
                    onClick={() => api.resumeProduct(prod.id)}
                  >
                    Resume {prod.name}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right Column: Most ordered items + Collapsed Just happened */}
        <div className="lg:col-span-5 space-y-6">
          <section
            aria-label="Most ordered items"
            className="rounded-[28px] bg-[var(--raised)] p-5 sm:p-6 alba-e1 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                Most ordered items
              </h2>
              <button
                type="button"
                onClick={() => navigate('/admin/menu')}
                className="text-[13px] font-medium text-[var(--brand)] hover:underline cursor-pointer min-h-[36px] px-2"
              >
                Open menu
              </button>
            </div>

            {topProducts.length === 0 ? (
              <EmptyState
                title="No ordered items yet"
                description="Top sellers appear here once guests or staff place orders."
              />
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {topProducts.map((prod) => {
                  const count14d = state.historicalProductCounts[prod.id] || 0;
                  return (
                    <div
                      key={prod.id}
                      className="min-h-[56px] py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3 text-[14px]"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--ink)] block truncate">
                          {prod.name}
                        </span>
                        <span className="text-[13px] text-[var(--muted)]">
                          {count14d} served (14d)
                        </span>
                      </div>
                      <span className="font-display font-semibold text-[var(--ink)] shrink-0 tabular-nums">
                        {formatCents(prod.basePriceCents)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Collapsed-by-default Just happened feed */}
          <section
            aria-label="Recent café activity"
            className="rounded-[28px] bg-[var(--raised)] p-5 sm:p-6 alba-e1 space-y-3"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                  Just happened
                </h2>
                <p className="text-[13px] text-[var(--muted)]">
                  Recent updates across counter, barista display, and tables
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                aria-expanded={showJustHappened}
                onClick={() => setShowJustHappened((v) => !v)}
              >
                {showJustHappened
                  ? 'Hide'
                  : `Show (${overview.justHappenedEvents.slice(0, 7).length})`}
              </Button>
            </div>

            {showJustHappened && (
              <div className="space-y-3 pt-2 border-t border-[var(--line)]">
                {overview.justHappenedEvents.length === 0 ? (
                  <p className="text-[14px] text-[var(--muted)] py-2">
                    No café activity recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--line)] text-[14px]">
                    {overview.justHappenedEvents.slice(0, 7).map((act) => {
                      const d = new Date(act.timestamp);
                      const timeStr = `${String(d.getUTCHours()).padStart(
                        2,
                        '0'
                      )}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
                      return (
                        <div
                          key={act.id}
                          className="min-h-[56px] py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono text-[13px] text-[var(--muted)] shrink-0">
                              {timeStr}
                            </span>
                            <span className="font-medium text-[var(--ink)] truncate">
                              {act.summary}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="pt-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={onOpenAuditSheet}
                  >
                    Open full activity log →
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* In-page confirmation Dialog for refund approval */}
      <Dialog
        open={Boolean(confirmRefund)}
        onClose={() => setConfirmRefund(null)}
        title={confirmRefund?.title || 'Approve refund'}
        description={
          confirmRefund
            ? `${confirmRefund.detail}. Approving will book this refund to the current shift drawer and update net totals.`
            : undefined
        }
        confirmLabel="Approve refund"
        cancelLabel="Cancel"
        onConfirm={async () => {
          if (!confirmRefund) return;
          const res = await api.approveRefund(confirmRefund.refundId);
          if (!res.ok) {
            setErrorMessage(res.error || 'Could not approve refund.');
          }
          setConfirmRefund(null);
        }}
      />
    </div>
  );
};
