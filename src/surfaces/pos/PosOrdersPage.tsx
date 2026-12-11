import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Field } from '../../components/Field';
import { Ledger } from '../../components/Ledger';
import { Marker } from '../../components/Marker';
import { Sheet } from '../../components/Sheet';
import { SurfaceShell } from '../../components/SurfaceShell';
import { TableQrSheet } from '../../components/TableQrSheet';
import { Tabs } from '../../components/Tabs';
import { Timer } from '../../components/Timer';
import { api, selectors, useAlbaState } from '../../data/api';
import { Order, OrderStatus } from '../../domain/types';
import { formatCents } from '../../logic/pricing';

/**
 * #/pos/orders — Open, Ready, and Today's Orders Ledger.
 */
export const PosOrdersPage: React.FC = () => {
  const state = useAlbaState();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<'OPEN' | 'READY' | 'TODAY'>(
    'OPEN'
  );
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'DINE_IN' | 'TAKE_AWAY'>(
    'ALL'
  );
  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [tableQrSheetOpen, setTableQrSheetOpen] = useState(false);

  const openOrders = selectors.selectOpenOrders(state);
  const readyOrders = selectors.selectReadyOrders(state);
  const todayOrders = selectors.selectTodayOrders(state);

  const activeFilterCount =
    (typeFilter !== 'ALL' ? 1 : 0) + (statusFilter !== 'ALL' ? 1 : 0);

  const posNavItems = [
    { label: 'New order', to: '/pos' },
    {
      label: 'Orders',
      to: '/pos/orders',
      badgeCount:
        readyOrders.length > 0 ? readyOrders.length : openOrders.length,
    },
    { label: 'Shift', to: '/pos/shift' },
    { label: 'Barista display', to: '/kds' },
    { label: 'Demo director', to: '/demo' },
  ];

  const baseList =
    activeTab === 'OPEN'
      ? openOrders
      : activeTab === 'READY'
      ? readyOrders
      : todayOrders;

  const filteredOrders = baseList.filter((ord) => {
    if (typeFilter !== 'ALL' && ord.type !== typeFilter) return false;
    if (statusFilter !== 'ALL' && ord.status !== statusFilter) return false;

    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const tableLabel =
      state.tables.find((t) => t.id === ord.tableId)?.label.toLowerCase() || '';
    const matchesNum = `#${ord.orderNumber}`.includes(q);
    const matchesName = (ord.customerName || '').toLowerCase().includes(q);
    const matchesTable = tableLabel.includes(q);
    return matchesNum || matchesName || matchesTable;
  });

  const renderStatusMarker = (status: OrderStatus) => {
    switch (status) {
      case 'READY':
      case 'SERVED':
      case 'CLOSED':
        return <Marker kind="ready" label={status} />;
      case 'PREPARING':
      case 'SENT':
        return <Marker kind="in-progress" label={status} />;
      case 'VOIDED':
        return <Marker kind="unavailable" label="Voided" />;
      default:
        return <Marker kind="new" label={status} />;
    }
  };

  return (
    <SurfaceShell
      surface="pos"
      allowedRoles={['CASHIER', 'MANAGER']}
      navItems={posNavItems}
      hint="Tap Mark served when handing over a ready order. Tap any row to edit items, take payment, or merge table checks."
    >
      <div className="max-w-7xl w-full mx-auto px-6 py-6 space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <h1 className="font-display font-semibold text-2xl sm:text-3xl text-[var(--ink)]">
              Open & recent orders
            </h1>
            <p className="text-[15px] text-[var(--ink-2)] mt-1">
              Live status updates from the Barista display and customer table orders.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Button
              variant="secondary"
              onClick={() => setTableQrSheetOpen(true)}
            >
              Table QR codes
            </Button>
            <Button variant="primary" onClick={() => navigate('/pos')}>
              + New counter order
            </Button>
          </div>
        </div>

        {/* Ready Pickup Highlight Banner */}
        {readyOrders.length > 0 && (
          <section
            aria-label="Orders ready for pickup"
            className="rounded-[28px] bg-[var(--raised)] alba-e2 p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <Marker
                kind="ready"
                label={`${readyOrders.length} order(s) waiting at handoff counter`}
              />
              <span className="text-[13px] text-[var(--muted)]">
                One-tap Mark served
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {readyOrders.map((ro) => {
                const tableLabel = ro.tableId
                  ? state.tables.find((t) => t.id === ro.tableId)?.label
                  : undefined;
                const activeLines = ro.lines.filter(
                  (l) => l.status !== 'REMOVED'
                );
                return (
                  <div
                    key={ro.id}
                    className="p-4 rounded-[20px] bg-[var(--surface)] flex items-center justify-between gap-3"
                  >
                    <div
                      onClick={() => navigate(`/pos/order/${ro.id}`)}
                      className="min-w-0 cursor-pointer"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-base text-[var(--ink)]">
                          #{ro.orderNumber}
                        </span>
                        <span className="text-[15px] font-medium text-[var(--ink)] truncate">
                          {tableLabel || ro.customerName || 'Guest'}
                        </span>
                      </div>
                      <div className="text-[13px] text-[var(--ink-2)] truncate mt-0.5">
                        {activeLines
                          .map((l) => `${l.qty}× ${l.snapshotName}`)
                          .join(', ')}
                      </div>
                      <div className="text-[13px] text-[var(--muted)] mt-1 flex items-center gap-1.5">
                        <span>Waiting</span>
                        <Timer
                          startedAtMs={ro.readyAt || ro.createdAt}
                          nowMs={state.now}
                        />
                      </div>
                    </div>

                    <Button
                      variant="primary"
                      size="touch"
                      onClick={() => api.markServed(ro.id)}
                    >
                      Mark served
                    </Button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Filter Controls Bar: View Tabs + Search + Filters Sheet */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Tabs
            ariaLabel="Order view tabs"
            activeId={activeTab}
            onChange={setActiveTab}
            options={[
              { id: 'OPEN', label: 'Open', count: openOrders.length },
              { id: 'READY', label: 'Ready', count: readyOrders.length },
              { id: 'TODAY', label: 'Today', count: todayOrders.length },
            ]}
          />

          <div className="flex items-center gap-2.5 w-full sm:w-auto">
            <div className="flex-1 sm:w-64">
              <Field
                label="Search by order number, guest name, or table"
                hideLabel
                placeholder="Search #number, name, table…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <Button
              variant={activeFilterCount > 0 ? 'tonal' : 'secondary'}
              size="md"
              onClick={() => setFiltersOpen(true)}
            >
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </Button>
          </div>
        </div>

        {/* Orders Ledger */}
        <Ledger<Order>
          caption="Orders ledger"
          rows={filteredOrders}
          getRowKey={(o) => o.id}
          onRowClick={(o) => navigate(`/pos/order/${o.id}`)}
          emptySlot={
            <EmptyState
              title="No orders match this view"
              description="Switch tabs, clear filters, or take a new order at the counter."
              actionLabel="Reset filters"
              onAction={() => {
                setActiveTab('TODAY');
                setTypeFilter('ALL');
                setStatusFilter('ALL');
                setSearchQuery('');
              }}
            />
          }
          columns={[
            {
              key: 'number',
              header: 'Order',
              render: (o) => (
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-[15px] text-[var(--ink)]">
                    #{o.orderNumber}
                  </span>
                  {o.source === 'QR' && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--brand-soft)] text-[13px] font-medium text-[var(--ink)]">
                      QR
                    </span>
                  )}
                </div>
              ),
            },
            {
              key: 'target',
              header: 'Type · Table / Guest',
              render: (o) => {
                const tableLabel = o.tableId
                  ? state.tables.find((t) => t.id === o.tableId)?.label
                  : undefined;
                return (
                  <div>
                    <div className="font-medium text-[var(--ink)]">
                      {o.type === 'DINE_IN'
                        ? tableLabel || 'Dine In'
                        : 'Take Away'}
                    </div>
                    {o.customerName && (
                      <div className="text-[13px] text-[var(--muted)]">
                        {o.customerName}
                      </div>
                    )}
                  </div>
                );
              },
            },
            {
              key: 'lines',
              header: 'Items summary',
              render: (o) => {
                const active = o.lines.filter((l) => l.status !== 'REMOVED');
                return (
                  <span className="text-[14px] text-[var(--ink-2)]">
                    {active
                      .map((l) => `${l.qty}× ${l.snapshotName}`)
                      .join(', ')}
                  </span>
                );
              },
            },
            {
              key: 'status',
              header: 'Status',
              render: (o) => renderStatusMarker(o.status),
            },
            {
              key: 'age',
              header: 'Age',
              render: (o) =>
                o.status === 'CLOSED' || o.status === 'VOIDED' ? (
                  <span className="text-[13px] text-[var(--muted)]">
                    Done
                  </span>
                ) : (
                  <Timer startedAtMs={o.createdAt} nowMs={state.now} />
                ),
            },
            {
              key: 'paid',
              header: 'Payment',
              render: (o) => {
                const totals = selectors.selectOrderTotals(state, o.id);
                const isPaid =
                  totals.remainingDueCents === 0 && totals.totalCents > 0;
                return isPaid ? (
                  <Marker kind="available" label="Paid" />
                ) : o.isUnpaidQrOrder ||
                  o.paymentTiming === 'PAY_AT_COUNTER' ? (
                  <Marker
                    kind="low"
                    label={`Pay at counter (${formatCents(
                      totals.remainingDueCents
                    )})`}
                  />
                ) : (
                  <Marker
                    kind="low"
                    label={`Due ${formatCents(totals.remainingDueCents)}`}
                  />
                );
              },
            },
            {
              key: 'amount',
              header: 'Total',
              align: 'right',
              render: (o) => {
                const totals = selectors.selectOrderTotals(state, o.id);
                return (
                  <span className="font-display font-semibold text-[15px] text-[var(--ink)] tabular-nums">
                    {formatCents(totals.subtotalCents + totals.taxCents)}
                  </span>
                );
              },
            },
            {
              key: 'actions',
              header: 'Action',
              align: 'right',
              render: (o) => {
                const totals = selectors.selectOrderTotals(state, o.id);
                return (
                  <div
                    className="flex items-center justify-end gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {totals.remainingDueCents > 0 && o.status !== 'VOIDED' && (
                      <Button
                        variant="tonal"
                        size="sm"
                        onClick={() =>
                          api.markUnpaidCollected({
                            orderId: o.id,
                            method: 'CARD',
                          })
                        }
                      >
                        Collect payment
                      </Button>
                    )}
                    {o.status === 'READY' && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => api.markServed(o.id)}
                      >
                        Mark served
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => navigate(`/pos/order/${o.id}`)}
                    >
                      Details
                    </Button>
                  </div>
                );
              },
            },
          ]}
        />
      </div>

      <Sheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filter orders"
        subtitle="Narrow down by dining type or order progress"
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <span className="text-[13px] font-medium text-[var(--ink-2)] block">
              Order type
            </span>
            <Tabs
              ariaLabel="Order type filter"
              activeId={typeFilter}
              onChange={setTypeFilter}
              options={[
                { id: 'ALL', label: 'All types' },
                { id: 'DINE_IN', label: 'Dine In' },
                { id: 'TAKE_AWAY', label: 'Take Away' },
              ]}
            />
          </div>

          <div className="space-y-2">
            <label
              htmlFor="pos-orders-status-select"
              className="text-[13px] font-medium text-[var(--ink-2)] block"
            >
              Order status
            </label>
            <select
              id="pos-orders-status-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as any)}
              className="w-full min-h-[48px] px-4 rounded-[14px] bg-[var(--raised)] alba-e1 text-[15px] font-medium text-[var(--ink)]"
            >
              <option value="ALL">All statuses</option>
              <option value="SENT">Sent</option>
              <option value="PREPARING">Preparing</option>
              <option value="READY">Ready</option>
              <option value="SERVED">Served</option>
              <option value="CLOSED">Closed</option>
              <option value="VOIDED">Voided</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => {
                setTypeFilter('ALL');
                setStatusFilter('ALL');
              }}
            >
              Reset filters
            </Button>
            <Button variant="primary" onClick={() => setFiltersOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      </Sheet>

      <TableQrSheet
        open={tableQrSheetOpen}
        onClose={() => setTableQrSheetOpen(false)}
      />
    </SurfaceShell>
  );
};
