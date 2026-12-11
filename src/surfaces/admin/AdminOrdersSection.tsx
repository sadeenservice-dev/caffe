import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorState } from '../../components/ErrorState';
import { Marker } from '../../components/Marker';
import { Numeral } from '../../components/Numeral';
import { RowMenu } from '../../components/RowMenu';
import { Sheet } from '../../components/Sheet';
import { Skeleton } from '../../components/Skeleton';
import { api, selectors, useAlbaState } from '../../data/api';
import { Order, OrderSource, OrderStatus, RefundId } from '../../domain/types';
import { formatCents } from '../../logic/pricing';
import { AdminOrdersFilter } from '../../store/selectors';

export interface AdminOrdersSectionProps {
  onSelectOrder: (order: Order) => void;
  isLoading?: boolean;
}

export const AdminOrdersSection: React.FC<AdminOrdersSectionProps> = ({
  onSelectOrder,
  isLoading = false,
}) => {
  const state = useAlbaState();
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [dateRange, setDateRange] =
    useState<AdminOrdersFilter['dateRange']>('LAST_14D');
  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | OrderSource>('ALL');
  const [paymentFilter, setPaymentFilter] =
    useState<AdminOrdersFilter['paymentFilter']>('ALL');
  const [limit, setLimit] = useState(35);
  const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const ledgerResult = useMemo(
    () =>
      selectors.selectAdminOrdersLedger(
        state,
        {
          searchQuery,
          dateRange,
          statusFilter,
          sourceFilter,
          paymentFilter,
        },
        limit
      ),
    [
      state,
      searchQuery,
      dateRange,
      statusFilter,
      sourceFilter,
      paymentFilter,
      limit,
    ]
  );

  const pendingRefunds = useMemo(
    () => state.refunds.filter((r) => r.status === 'PENDING'),
    [state.refunds]
  );

  const approvedRefundsCount = useMemo(
    () => state.refunds.filter((r) => r.status === 'APPROVED').length,
    [state.refunds]
  );

  const activeFilterCount =
    (statusFilter !== 'ALL' ? 1 : 0) +
    (sourceFilter !== 'ALL' ? 1 : 0) +
    (paymentFilter !== 'ALL' ? 1 : 0);

  const resetAllFilters = () => {
    setSearchQuery('');
    setDateRange('LAST_14D');
    setStatusFilter('ALL');
    setSourceFilter('ALL');
    setPaymentFilter('ALL');
    setLimit(35);
  };

  const handleApproveRefund = async (refundId: RefundId) => {
    setErrorMessage(null);
    setFeedbackMessage(null);
    const res = await api.approveRefund(refundId);
    if (!res.ok) {
      setErrorMessage(res.error || 'Could not approve refund.');
      return;
    }
    setFeedbackMessage('Refund approved and booked to the active shift.');
  };

  if (isLoading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading orders">
        <div className="rounded-[28px] bg-[var(--raised)] p-6 alba-e1">
          <Skeleton rows={2} heightClass="h-12" />
        </div>
        <div className="rounded-[28px] bg-[var(--raised)] p-6 alba-e1">
          <Skeleton rows={5} heightClass="h-14" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {errorMessage && (
        <ErrorState
          title="Order action failed"
          message={errorMessage}
          retryLabel="Dismiss"
          onRetry={() => setErrorMessage(null)}
        />
      )}

      {feedbackMessage && (
        <div
          role="status"
          className="flex items-center justify-between rounded-[18px] bg-[var(--brand-soft)] px-4 py-3 text-[14px] text-[var(--brand)] font-medium"
        >
          <span>{feedbackMessage}</span>
          <button
            type="button"
            onClick={() => setFeedbackMessage(null)}
            className="ml-4 text-[13px] font-medium hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Calm Top Summary Panel (with single primary CTA if pending refunds exist) */}
      <section
        aria-label="Orders summary"
        className="rounded-[28px] bg-[var(--raised)] p-5 sm:p-6 alba-e1 flex flex-wrap items-end justify-between gap-5"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 flex-1 min-w-[220px]">
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Matching orders
            </span>
            <Numeral
              value={ledgerResult.totalMatchingCount}
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Today’s orders
            </span>
            <Numeral
              value={state.orders.length}
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Pending refunds
            </span>
            <Numeral
              value={pendingRefunds.length}
              className={`font-display font-semibold text-3xl mt-1 block ${
                pendingRefunds.length > 0
                  ? 'text-[var(--warn)]'
                  : 'text-[var(--ink)]'
              }`}
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Approved refunds
            </span>
            <Numeral
              value={approvedRefundsCount}
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
        </div>

        {pendingRefunds.length > 0 ? (
          <Button
            variant="primary"
            size="md"
            onClick={() => handleApproveRefund(pendingRefunds[0].id)}
          >
            Approve next refund ({formatCents(pendingRefunds[0].amountCents)})
          </Button>
        ) : (
          <Button
            variant="primary"
            size="md"
            onClick={() => setFiltersSheetOpen(true)}
          >
            Filter orders
          </Button>
        )}
      </section>

      {/* Pending Refund Approvals List */}
      {pendingRefunds.length > 0 && (
        <section
          aria-label="Pending refund approvals"
          className="p-5 sm:p-6 rounded-[28px] bg-[var(--raised)] space-y-4 alba-e1"
          data-explain="refund-approval"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <Marker
              kind="in-progress"
              label={`${pendingRefunds.length} pending refund approval${
                pendingRefunds.length === 1 ? '' : 's'
              }`}
            />
            <span className="text-[14px] text-[var(--ink-2)]">
              Review cashier refund requests or use the row menu to approve.
            </span>
          </div>

          <div className="divide-y divide-[var(--line)]">
            {pendingRefunds.map((ref) => {
              const ord = state.orders.find((o) => o.id === ref.orderId);
              const requester = state.staff.find(
                (s) => s.id === ref.requestedBy
              );
              return (
                <div
                  key={ref.id}
                  className="min-h-[56px] py-3 flex items-center justify-between gap-3 text-[14px]"
                >
                  <div className="min-w-0">
                    <span className="font-mono font-semibold text-[15px] text-[var(--ink)]">
                      #{ref.orderNumber}
                    </span>{' '}
                    ·{' '}
                    <span className="font-display font-semibold text-[var(--ink)]">
                      {formatCents(ref.amountCents)}
                    </span>{' '}
                    <span className="text-[var(--ink-2)]">
                      — “{ref.reason}” (Requested by{' '}
                      {requester?.name || 'Cashier'})
                    </span>
                  </div>
                  <RowMenu
                    label={`Actions for refund #${ref.orderNumber}`}
                    items={[
                      {
                        label: `Approve refund (${formatCents(
                          ref.amountCents
                        )})`,
                        onSelect: () => handleApproveRefund(ref.id),
                      },
                      ...(ord
                        ? [
                            {
                              label: 'Inspect order',
                              onSelect: () => onSelectOrder(ord),
                            },
                          ]
                        : []),
                    ]}
                  />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Calm Filter Bar: Max 2 inline controls (Search + Date range) + Filters sheet */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-full sm:flex-1 sm:min-w-[200px]">
          <label htmlFor="admin-orders-search" className="sr-only">
            Search orders
          </label>
          <input
            id="admin-orders-search"
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setLimit(35);
            }}
            placeholder="Search order #, guest, item, or table..."
            className="w-full min-h-[44px] px-4 py-2 text-[14px] rounded-[14px] bg-[var(--raised)] border border-[var(--line)] text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]"
          />
        </div>

        <select
          aria-label="Date range"
          value={dateRange}
          onChange={(e) => {
            setDateRange(e.target.value as AdminOrdersFilter['dateRange']);
            setLimit(35);
          }}
          className="min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--raised)] border border-[var(--line)] text-[var(--ink)]"
        >
          <option value="TODAY">Today</option>
          <option value="YESTERDAY">Yesterday</option>
          <option value="LAST_7D">Last 7 days</option>
          <option value="LAST_14D">All 14 days</option>
        </select>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => setFiltersSheetOpen(true)}
        >
          Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
        </Button>
      </div>

      {/* Orders List / Empty State */}
      {ledgerResult.rows.length === 0 ? (
        <EmptyState
          title="No orders match these filters"
          description="Try clearing your search query or switching back to all 14 days."
          actionLabel="Reset filters"
          onAction={resetAllFilters}
        />
      ) : (
        <div className="rounded-[28px] bg-[var(--raised)] alba-e1 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[14px]">
              <thead>
                <tr className="border-b border-[var(--line)] text-[13px] font-medium text-[var(--muted)] bg-[var(--surface)]/60 sticky top-0">
                  <th className="py-3.5 px-5 sm:px-6 font-medium">Order</th>
                  <th className="py-3.5 px-3 font-medium">Time</th>
                  <th className="py-3.5 px-3 font-medium">Source & guest</th>
                  <th className="py-3.5 px-3 font-medium">Items</th>
                  <th className="py-3.5 px-3 font-medium">Status</th>
                  <th className="py-3.5 px-3 font-medium">Payment</th>
                  <th className="py-3.5 px-3 text-right font-medium">Total</th>
                  <th className="py-3.5 px-5 sm:px-6 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {ledgerResult.rows.map((row) => {
                  const ord = row.order;
                  const totals = row.totals;
                  const d = new Date(ord.createdAt);
                  const dateStr = `${d.toLocaleString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    timeZone: 'UTC',
                  })} ${String(d.getUTCHours()).padStart(2, '0')}:${String(
                    d.getUTCMinutes()
                  ).padStart(2, '0')}`;
                  const tableObj = ord.tableId
                    ? state.tables.find((t) => t.id === ord.tableId)
                    : undefined;
                  const ordRefunds = row.refunds;
                  const pendingRef = ordRefunds.find(
                    (r) => r.status === 'PENDING'
                  );
                  const hasApprovedRef = ordRefunds.some(
                    (r) => r.status === 'APPROVED'
                  );
                  const sourceLabel =
                    ord.source === 'POS'
                      ? 'Counter'
                      : ord.source === 'QR'
                      ? 'Table QR'
                      : 'Takeaway';
                  const isLiveOrder = state.orders.some((o) => o.id === ord.id);

                  return (
                    <tr
                      key={ord.id}
                      onClick={() => onSelectOrder(ord)}
                      className="hover:bg-[var(--surface)]/65 transition-colors cursor-pointer"
                    >
                      <td className="px-5 sm:px-6 py-2">
                        <div className="min-h-[44px] flex items-center font-mono font-semibold text-[15px] text-[var(--ink)]">
                          #{ord.orderNumber}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-[13px] text-[var(--muted)] tabular-nums whitespace-nowrap">
                        {dateStr}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[12.5px] px-2.5 py-0.5 rounded-full bg-[var(--surface-2)] text-[var(--ink-2)] font-medium">
                            {sourceLabel}
                          </span>
                          <span className="font-medium text-[var(--ink)]">
                            {tableObj
                              ? tableObj.label
                              : ord.customerName || 'Walk-in'}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-[var(--ink-2)] max-w-[220px] truncate">
                        {row.itemsSummary}
                      </td>
                      <td className="px-3 py-2">
                        <Marker
                          kind={
                            ord.status === 'CLOSED' || ord.status === 'SERVED'
                              ? 'done'
                              : ord.status === 'READY'
                              ? 'ready'
                              : ord.status === 'VOIDED'
                              ? 'unavailable'
                              : 'in-progress'
                          }
                          label={ord.status}
                        />
                      </td>
                      <td className="px-3 py-2">
                        {pendingRef ? (
                          <Marker kind="in-progress" label="Refund pending" />
                        ) : hasApprovedRef ? (
                          <Marker kind="low" label="Refunded" />
                        ) : totals.remainingDueCents === 0 ? (
                          <Marker kind="available" label="Paid" />
                        ) : (
                          <Marker
                            kind="new"
                            label={`Due ${formatCents(totals.remainingDueCents)}`}
                          />
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-display font-semibold text-[15px] text-[var(--ink)] tabular-nums whitespace-nowrap">
                        {formatCents(totals.totalCents)}
                      </td>
                      <td className="px-5 sm:px-6 py-2 text-right">
                        <RowMenu
                          label={`Actions for order #${ord.orderNumber}`}
                          items={[
                            {
                              label: 'Inspect order',
                              onSelect: () => onSelectOrder(ord),
                            },
                            ...(pendingRef
                              ? [
                                  {
                                    label: `Approve refund (${formatCents(
                                      pendingRef.amountCents
                                    )})`,
                                    onSelect: () =>
                                      handleApproveRefund(pendingRef.id),
                                  },
                                ]
                              : []),
                            ...(isLiveOrder
                              ? [
                                  {
                                    label: 'Open in Cashier POS',
                                    onSelect: () => {
                                      api.setSession('CASHIER');
                                      navigate(`/pos/order/${ord.id}`);
                                    },
                                  },
                                ]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pagination Footer */}
      {ledgerResult.hasMore && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <span className="text-[13px] text-[var(--muted)]">
            Showing {ledgerResult.rows.length} of{' '}
            {ledgerResult.totalMatchingCount.toLocaleString()} orders
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setLimit((prev) => prev + 50)}
          >
            Load 50 more orders
          </Button>
        </div>
      )}

      {/* Orders Filters Sheet */}
      <Sheet
        open={filtersSheetOpen}
        onClose={() => setFiltersSheetOpen(false)}
        title="Filter orders"
        subtitle="Narrow orders by status, channel, or payment state."
        width="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setStatusFilter('ALL');
                setSourceFilter('ALL');
                setPaymentFilter('ALL');
                setLimit(35);
              }}
            >
              Reset filters
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setFiltersSheetOpen(false)}
            >
              Apply
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Order status
            </span>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'ALL' | OrderStatus);
                setLimit(35);
              }}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
            >
              <option value="ALL">All statuses</option>
              <option value="OPEN">Open</option>
              <option value="SENT">Sent</option>
              <option value="PREPARING">Preparing</option>
              <option value="READY">Ready</option>
              <option value="SERVED">Served</option>
              <option value="CLOSED">Closed</option>
              <option value="VOIDED">Voided</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Order source
            </span>
            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as 'ALL' | OrderSource);
                setLimit(35);
              }}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
            >
              <option value="ALL">All sources</option>
              <option value="POS">Counter POS</option>
              <option value="QR">Table QR</option>
              <option value="TAKEAWAY">Takeaway</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Payment & refunds
            </span>
            <select
              value={paymentFilter}
              onChange={(e) => {
                setPaymentFilter(
                  e.target.value as AdminOrdersFilter['paymentFilter']
                );
                setLimit(35);
              }}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
            >
              <option value="ALL">All payment states</option>
              <option value="PAID">Paid orders</option>
              <option value="UNPAID">Pay at counter / open check</option>
              <option value="PENDING_REFUND">Pending refund</option>
              <option value="REFUNDED">Refunded</option>
            </select>
          </label>
        </div>
      </Sheet>
    </div>
  );
};
