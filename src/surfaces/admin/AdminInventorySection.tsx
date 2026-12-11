import React, { useMemo, useState } from 'react';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ErrorState } from '../../components/ErrorState';
import { Marker } from '../../components/Marker';
import { Numeral } from '../../components/Numeral';
import { RowMenu } from '../../components/RowMenu';
import { Sheet } from '../../components/Sheet';
import { Skeleton } from '../../components/Skeleton';
import { api, selectors, useAlbaState } from '../../data/api';
import {
  Ingredient,
  IngredientId,
  StockMovementReason,
} from '../../domain/types';
import { formatCents } from '../../logic/pricing';

export interface AdminInventorySectionProps {
  onOpenReceiveDelivery: (
    ingredientId?: IngredientId,
    draftId?: string
  ) => void;
  isLoading?: boolean;
}

export const AdminInventorySection: React.FC<AdminInventorySectionProps> = ({
  onOpenReceiveDelivery,
  isLoading = false,
}) => {
  const state = useAlbaState();
  const [subTab, setSubTab] = useState<'STOCK' | 'MOVEMENTS' | 'DRAFTS'>(
    'STOCK'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'OUT' | 'LOW' | 'OK'
  >('ALL');
  const [supplierFilter, setSupplierFilter] = useState<string>('ALL');
  const [stockFiltersOpen, setStockFiltersOpen] = useState(false);

  const [movementSearch, setMovementSearch] = useState('');
  const [reasonFilter, setReasonFilter] = useState<'ALL' | StockMovementReason>(
    'ALL'
  );
  const [ingredientFilter, setIngredientFilter] = useState<'ALL' | IngredientId>(
    'ALL'
  );
  const [movementFiltersOpen, setMovementFiltersOpen] = useState(false);

  // Stock adjustment / waste modal state
  const [adjustingIngredient, setAdjustingIngredient] =
    useState<Ingredient | null>(null);
  const [adjustMode, setAdjustMode] = useState<'SET_EXACT' | 'DELTA' | 'WASTE'>(
    'SET_EXACT'
  );
  const [adjustValueStr, setAdjustValueStr] = useState('');
  const [adjustNote, setAdjustNote] = useState('Physical shelf count');
  const [reorderLevelStr, setReorderLevelStr] = useState('');
  const [costPerUnitStr, setCostPerUnitStr] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fullLedger = useMemo(
    () => selectors.selectAdminInventoryLedger(state),
    [state]
  );

  const filteredLedger = useMemo(
    () =>
      selectors.selectAdminInventoryLedger(state, {
        statusFilter,
        searchQuery,
      }),
    [state, statusFilter, searchQuery]
  );

  const inventoryRows = fullLedger.rows;
  const suppliers = useMemo(() => {
    const set = new Set<string>();
    for (const r of inventoryRows) {
      set.add(r.ingredient.supplier || 'Primary Supplier');
    }
    return Array.from(set).sort();
  }, [inventoryRows]);

  const filteredRows = useMemo(() => {
    if (supplierFilter === 'ALL') return filteredLedger.rows;
    return filteredLedger.rows.filter(
      (r) => (r.ingredient.supplier || 'Primary Supplier') === supplierFilter
    );
  }, [filteredLedger.rows, supplierFilter]);

  const suggestedReorders = useMemo(
    () => selectors.selectSuggestedReorderList(state),
    [state]
  );

  const filteredMovements = useMemo(() => {
    const q = movementSearch.trim().toLowerCase();
    return state.stockMovements.filter((m) => {
      if (reasonFilter !== 'ALL' && m.reason !== reasonFilter) return false;
      if (ingredientFilter !== 'ALL' && m.ingredientId !== ingredientFilter)
        return false;
      if (q) {
        const ing = state.ingredients[m.ingredientId];
        const ingName = (ing?.name || m.ingredientId).toLowerCase();
        const note = (m.note || '').toLowerCase();
        if (!ingName.includes(q) && !note.includes(q)) return false;
      }
      return true;
    });
  }, [
    state.stockMovements,
    state.ingredients,
    reasonFilter,
    ingredientFilter,
    movementSearch,
  ]);

  const outCount = fullLedger.outCount;
  const lowCount = fullLedger.lowCount;
  const totalStockValueCents = inventoryRows.reduce(
    (acc, r) =>
      acc + Math.round(r.ingredient.onHand * r.ingredient.costPerUnitCents),
    0
  );

  const openAdjustModal = (
    ing: Ingredient,
    mode: 'SET_EXACT' | 'DELTA' | 'WASTE'
  ) => {
    setAdjustingIngredient(ing);
    setAdjustMode(mode);
    setAdjustValueStr(mode === 'SET_EXACT' ? String(ing.onHand) : '100');
    setAdjustNote(
      mode === 'WASTE'
        ? 'Spilled / expired batch'
        : mode === 'SET_EXACT'
        ? 'Physical shelf count check'
        : 'Manual stock adjustment'
    );
    setReorderLevelStr(String(ing.reorderLevel));
    setCostPerUnitStr(String(ing.costPerUnitCents));
    setErrorMessage(null);
  };

  const handleSaveAdjustment = async () => {
    if (!adjustingIngredient) return;
    setErrorMessage(null);
    const val = Number(adjustValueStr);
    if (Number.isNaN(val)) {
      setErrorMessage('Enter a valid number.');
      return;
    }

    const nextReorder = Math.round(Number(reorderLevelStr));
    const nextCost = Number(costPerUnitStr);
    if (
      (!Number.isNaN(nextReorder) &&
        nextReorder !== adjustingIngredient.reorderLevel) ||
      (!Number.isNaN(nextCost) &&
        nextCost > 0 &&
        nextCost !== adjustingIngredient.costPerUnitCents)
    ) {
      await api.upsertIngredient({
        id: adjustingIngredient.id,
        name: adjustingIngredient.name,
        unit: adjustingIngredient.unit,
        onHand: adjustingIngredient.onHand,
        reorderLevel: !Number.isNaN(nextReorder)
          ? nextReorder
          : adjustingIngredient.reorderLevel,
        costPerUnitCents:
          !Number.isNaN(nextCost) && nextCost > 0
            ? nextCost
            : adjustingIngredient.costPerUnitCents,
        supplier: adjustingIngredient.supplier,
      });
    }

    if (adjustMode === 'WASTE') {
      const res = await api.logWaste(
        adjustingIngredient.id,
        Math.abs(Math.round(val)),
        adjustNote
      );
      if (!res.ok) {
        setErrorMessage(res.error || 'Could not record waste.');
        return;
      }
      setFeedbackMessage(
        `Recorded waste of ${Math.abs(Math.round(val))} ${
          adjustingIngredient.unit
        } for ${adjustingIngredient.name}.`
      );
    } else if (adjustMode === 'SET_EXACT') {
      const res = await api.countStock({
        ingredientId: adjustingIngredient.id,
        countedQuantity: Math.max(0, Math.round(val)),
        note: adjustNote,
      });
      if (!res.ok) {
        setErrorMessage(res.error || 'Could not update count.');
        return;
      }
      setFeedbackMessage(
        `Updated ${adjustingIngredient.name} on-hand to ${Math.max(
          0,
          Math.round(val)
        )} ${adjustingIngredient.unit}.`
      );
    } else {
      const res = await api.adjustStock(
        adjustingIngredient.id,
        Math.round(val),
        adjustNote
      );
      if (!res.ok) {
        setErrorMessage(res.error || 'Could not adjust stock.');
        return;
      }
      setFeedbackMessage(
        `Adjusted ${adjustingIngredient.name} by ${
          val >= 0 ? `+${Math.round(val)}` : Math.round(val)
        } ${adjustingIngredient.unit}.`
      );
    }

    setAdjustingIngredient(null);
  };

  const handleCreateSuggestedDraft = async () => {
    setErrorMessage(null);
    const res = await api.createDeliveryDraft({});
    if (!res.ok) {
      setErrorMessage(
        res.error || 'All ingredients are comfortably stocked right now.'
      );
      return;
    }
    setFeedbackMessage('Created suggested reorder draft from recent usage.');
    setSubTab('DRAFTS');
  };

  if (isLoading) {
    return (
      <div
        className="space-y-6"
        aria-busy="true"
        aria-label="Loading inventory"
      >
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
          title="Inventory update error"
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

      {/* Calm Top Summary Panel + Single Primary Action */}
      <section
        aria-label="Inventory summary"
        className="rounded-[28px] bg-[var(--raised)] p-5 sm:p-6 alba-e1 flex flex-wrap items-end justify-between gap-5"
      >
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 flex-1 min-w-[220px]">
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Tracked ingredients
            </span>
            <Numeral
              value={inventoryRows.length}
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Out of stock
            </span>
            <Numeral
              value={outCount}
              className={`font-display font-semibold text-3xl mt-1 block ${
                outCount > 0 ? 'text-[var(--danger)]' : 'text-[var(--ink)]'
              }`}
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Low stock
            </span>
            <Numeral
              value={lowCount}
              className={`font-display font-semibold text-3xl mt-1 block ${
                lowCount > 0 ? 'text-[var(--warn)]' : 'text-[var(--ink)]'
              }`}
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Stock value
            </span>
            <Numeral
              value={totalStockValueCents}
              isCents
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
        </div>

        <Button
          variant="primary"
          size="md"
          onClick={() => onOpenReceiveDelivery('ing-oat-milk')}
          data-explain="receive-delivery-restores-availability"
          data-tour="inventory-receive-delivery"
        >
          + Receive delivery
        </Button>
      </section>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] pb-4">
        {(
          [
            {
              label: `Ingredient stock (${inventoryRows.length})`,
              id: 'STOCK',
            },
            {
              label: `Stock log (${state.stockMovements.length})`,
              id: 'MOVEMENTS',
            },
            {
              label: `Reorder drafts (${state.deliveryDrafts.length})`,
              id: 'DRAFTS',
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[40px] px-4 py-2 rounded-full text-[14px] font-medium cursor-pointer transition-colors ${
              subTab === tab.id
                ? 'bg-[var(--brand)] text-[var(--brand-ink)] alba-e1'
                : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: INGREDIENT STOCK LEDGER */}
      {subTab === 'STOCK' && (
        <div className="space-y-4">
          {/* Max 2 inline filters (Search + Status) + Filters sheet */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:flex-1 sm:min-w-[200px]">
              <label htmlFor="inventory-search" className="sr-only">
                Search ingredients
              </label>
              <input
                id="inventory-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ingredient, supplier, or drink..."
                className="w-full min-h-[44px] px-4 py-2 rounded-[14px] bg-[var(--raised)] border border-[var(--line)] text-[14px] text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]"
              />
            </div>

            <select
              aria-label="Stock status filter"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'ALL' | 'OUT' | 'LOW' | 'OK')
              }
              className="min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--raised)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
            >
              <option value="ALL">All ingredients ({inventoryRows.length})</option>
              <option value="OUT">Out of stock ({outCount})</option>
              <option value="LOW">Low stock ({lowCount})</option>
              <option value="OK">In stock ({fullLedger.okCount})</option>
            </select>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setStockFiltersOpen(true)}
            >
              Filters{supplierFilter !== 'ALL' ? ' (1)' : ''}
            </Button>
          </div>

          {filteredRows.length === 0 ? (
            <EmptyState
              title="No matching ingredients"
              description="Clear your search or status filter to view all pantry stock."
              actionLabel="Reset filters"
              onAction={() => {
                setSearchQuery('');
                setStatusFilter('ALL');
                setSupplierFilter('ALL');
              }}
            />
          ) : (
            <div
              data-explain="days-of-cover"
              className="rounded-[28px] bg-[var(--raised)] alba-e1 overflow-hidden"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[14px]">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-[13px] font-medium text-[var(--muted)] bg-[var(--surface)]/60 sticky top-0">
                      <th className="py-3.5 px-5 sm:px-6 font-medium">
                        Ingredient & supplier
                      </th>
                      <th className="py-3.5 px-3 font-medium">Status</th>
                      <th className="py-3.5 px-3 text-right font-medium">
                        On hand
                      </th>
                      <th className="py-3.5 px-3 text-right font-medium">
                        Reorder at
                      </th>
                      <th className="py-3.5 px-3 text-right font-medium">
                        Days left
                      </th>
                      <th className="py-3.5 px-3 font-medium">Menu impact</th>
                      <th className="py-3.5 px-5 sm:px-6 text-right font-medium">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {filteredRows.map((row) => {
                      const ing = row.ingredient;
                      const usedNames = row.usedInProducts.map(
                        (p) => p.productName
                      );

                      return (
                        <tr
                          key={ing.id}
                          className="hover:bg-[var(--surface)]/65 transition-colors"
                        >
                          <td className="px-5 sm:px-6 py-2">
                            <div className="min-h-[44px] flex flex-col justify-center">
                              <span className="font-display font-semibold text-[15px] text-[var(--ink)] block">
                                {ing.name}
                              </span>
                              <span className="text-[13px] text-[var(--muted)]">
                                {ing.supplier || 'Primary Supplier'} ·{' '}
                                {row.avgDailyUsage.toLocaleString()} {ing.unit}
                                /day
                              </span>
                            </div>
                          </td>

                          <td className="py-2 px-3">
                            <Marker
                              kind={
                                row.status === 'OUT'
                                  ? 'unavailable'
                                  : row.status === 'LOW'
                                  ? 'low'
                                  : 'available'
                              }
                              label={
                                row.status === 'OUT'
                                  ? 'Out of stock'
                                  : row.status === 'LOW'
                                  ? 'Low stock'
                                  : 'In stock'
                              }
                            />
                          </td>

                          <td className="py-2 px-3 text-right font-semibold text-[15px] text-[var(--ink)] tabular-nums whitespace-nowrap">
                            {ing.onHand.toLocaleString()} {ing.unit}
                          </td>

                          <td className="py-2 px-3 text-right text-[var(--ink-2)] tabular-nums whitespace-nowrap">
                            {ing.reorderLevel.toLocaleString()} {ing.unit}
                          </td>

                          <td className="py-2 px-3 text-right font-semibold tabular-nums whitespace-nowrap">
                            <span
                              className={
                                row.daysOfCover <= 1.5
                                  ? 'text-[var(--danger)]'
                                  : row.daysOfCover <= 3.5
                                  ? 'text-[var(--warn)]'
                                  : 'text-[var(--ink)]'
                              }
                            >
                              {row.daysOfCover}d
                            </span>
                          </td>

                          <td className="py-2 px-3 max-w-xs">
                            {row.status === 'OUT' && usedNames.length > 0 ? (
                              <span className="text-[13px] text-[var(--danger)] font-medium block truncate">
                                Blocks: {usedNames.join(', ')}
                              </span>
                            ) : (
                              <span className="text-[13px] text-[var(--muted)] block truncate">
                                Used in {row.usedInProducts.length} item(s)
                              </span>
                            )}
                          </td>

                          <td className="py-2 px-5 sm:px-6 text-right">
                            <RowMenu
                              label={`Actions for ${ing.name}`}
                              items={[
                                {
                                  label: 'Receive delivery',
                                  onSelect: () => onOpenReceiveDelivery(ing.id),
                                },
                                {
                                  label: 'Shelf count',
                                  onSelect: () =>
                                    openAdjustModal(ing, 'SET_EXACT'),
                                },
                                {
                                  label: 'Adjust stock (+/−)',
                                  onSelect: () => openAdjustModal(ing, 'DELTA'),
                                },
                                {
                                  label: 'Record waste',
                                  tone: 'danger',
                                  onSelect: () => openAdjustModal(ing, 'WASTE'),
                                },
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
        </div>
      )}

      {/* TAB 2: STOCK LOG */}
      {subTab === 'MOVEMENTS' && (
        <div className="space-y-4" data-explain="stock-movements-ledger">
          {/* Max 2 inline filters (Search + Reason) + Filters sheet */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-full sm:flex-1 sm:min-w-[200px]">
              <label htmlFor="movements-search" className="sr-only">
                Search stock log
              </label>
              <input
                id="movements-search"
                type="search"
                value={movementSearch}
                onChange={(e) => setMovementSearch(e.target.value)}
                placeholder="Search ingredient or log note..."
                className="w-full min-h-[44px] px-4 py-2 rounded-[14px] bg-[var(--raised)] border border-[var(--line)] text-[14px] text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]"
              />
            </div>

            <select
              aria-label="Filter stock log by reason"
              value={reasonFilter}
              onChange={(e) =>
                setReasonFilter(e.target.value as 'ALL' | StockMovementReason)
              }
              className="min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--raised)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
            >
              <option value="ALL">All stock changes</option>
              <option value="SALE">Order usage</option>
              <option value="DELIVERY">Deliveries</option>
              <option value="WASTE">Waste</option>
              <option value="ADJUSTMENT">Manual counts & adjustments</option>
            </select>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => setMovementFiltersOpen(true)}
            >
              Filters{ingredientFilter !== 'ALL' ? ' (1)' : ''}
            </Button>
          </div>

          {filteredMovements.length === 0 ? (
            <EmptyState
              title="No matching stock movements"
              description="Clear your search or filters to view recent deliveries, sales, and counts."
              actionLabel="Reset filters"
              onAction={() => {
                setMovementSearch('');
                setReasonFilter('ALL');
                setIngredientFilter('ALL');
              }}
            />
          ) : (
            <div className="rounded-[28px] bg-[var(--raised)] alba-e1 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[14px]">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-[13px] font-medium text-[var(--muted)] bg-[var(--surface)]/60 sticky top-0">
                      <th className="py-3.5 px-5 sm:px-6 font-medium">Time</th>
                      <th className="py-3.5 px-3 font-medium">Ingredient</th>
                      <th className="py-3.5 px-3 font-medium">Reason</th>
                      <th className="py-3.5 px-3 text-right font-medium">
                        Change
                      </th>
                      <th className="py-3.5 px-3 text-right font-medium">
                        Current stock
                      </th>
                      <th className="py-3.5 px-5 sm:px-6 font-medium">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {filteredMovements.slice(0, 80).map((mov) => {
                      const ing = state.ingredients[mov.ingredientId];
                      const d = new Date(mov.createdAt);
                      const timeStr = `${String(d.getUTCHours()).padStart(
                        2,
                        '0'
                      )}:${String(d.getUTCMinutes()).padStart(
                        2,
                        '0'
                      )}:${String(d.getUTCSeconds()).padStart(2, '0')}`;
                      const reasonLabel =
                        mov.reason === 'SALE'
                          ? 'Order'
                          : mov.reason === 'DELIVERY'
                          ? 'Delivery'
                          : mov.reason === 'WASTE'
                          ? 'Waste'
                          : 'Count / adjust';
                      return (
                        <tr
                          key={mov.id}
                          className="hover:bg-[var(--surface)]/65 transition-colors"
                        >
                          <td className="px-5 sm:px-6 py-2">
                            <div className="min-h-[44px] flex items-center font-mono text-[13px] text-[var(--muted)]">
                              {timeStr}
                            </div>
                          </td>
                          <td className="py-2 px-3 font-medium text-[var(--ink)]">
                            {ing?.name || mov.ingredientId}
                          </td>
                          <td className="py-2 px-3">
                            <span className="px-2.5 py-0.5 rounded-full bg-[var(--surface-2)] text-[13px] font-medium text-[var(--ink-2)]">
                              {reasonLabel}
                            </span>
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                              mov.delta > 0
                                ? 'text-[var(--brand)]'
                                : 'text-[var(--ink)]'
                            }`}
                          >
                            {mov.delta > 0
                              ? `+${mov.delta.toLocaleString()}`
                              : mov.delta.toLocaleString()}{' '}
                            {ing?.unit}
                          </td>
                          <td className="py-2 px-3 text-right text-[var(--ink-2)] tabular-nums whitespace-nowrap">
                            {(ing?.onHand ?? 0).toLocaleString()} {ing?.unit}
                          </td>
                          <td className="py-2 px-5 sm:px-6 text-[var(--ink-2)]">
                            {mov.note ||
                              (mov.orderId ? `Order ${mov.orderId}` : '—')}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: SUGGESTED REORDER LIST & DELIVERY DRAFTS */}
      {subTab === 'DRAFTS' && (
        <div className="space-y-6">
          <div className="rounded-[28px] bg-[var(--raised)] p-5 sm:p-6 alba-e1 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                  Suggested reorders ({state.config.targetCoverDays || 7} days
                  target cover)
                </h2>
                <p className="text-[14px] text-[var(--muted)]">
                  Based on recent usage and current shelf levels.
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleCreateSuggestedDraft}
              >
                Create reorder draft ({suggestedReorders.length})
              </Button>
            </div>

            {suggestedReorders.length === 0 ? (
              <EmptyState
                title="All ingredients are above reorder levels"
                description="Nothing needs reordering right now."
              />
            ) : (
              <div className="divide-y divide-[var(--line)] text-[14px]">
                {suggestedReorders.map((s) => (
                  <div
                    key={s.ingredient.id}
                    className="min-h-[56px] py-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <span className="font-display font-semibold text-[var(--ink)]">
                        {s.ingredient.name}
                      </span>{' '}
                      <span className="text-[var(--muted)]">
                        ({s.ingredient.supplier || 'Primary Supplier'}) · On
                        hand: {s.ingredient.onHand.toLocaleString()}{' '}
                        {s.ingredient.unit}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[var(--ink-2)]">
                        Suggested:{' '}
                        <strong className="text-[var(--brand)]">
                          +{s.suggestedReorderQty.toLocaleString()}{' '}
                          {s.ingredient.unit}
                        </strong>{' '}
                        ({formatCents(s.estimatedCostCents)})
                      </span>
                      <RowMenu
                        label={`Actions for ${s.ingredient.name} reorder`}
                        items={[
                          {
                            label: 'Receive delivery',
                            onSelect: () =>
                              onOpenReceiveDelivery(s.ingredient.id),
                          },
                        ]}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {state.deliveryDrafts.length > 0 && (
            <div className="rounded-[28px] bg-[var(--raised)] p-5 sm:p-6 alba-e1 space-y-4">
              <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                Saved delivery drafts ({state.deliveryDrafts.length})
              </h2>
              <div className="divide-y divide-[var(--line)] text-[14px]">
                {state.deliveryDrafts.map((draft) => (
                  <div
                    key={draft.id}
                    className="min-h-[56px] py-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <span className="font-display font-semibold text-[var(--ink)]">
                        {draft.supplier}
                      </span>{' '}
                      <span className="text-[var(--muted)]">
                        · {draft.lines.length} ingredient line(s)
                      </span>
                      {draft.note && (
                        <div className="text-[13px] text-[var(--ink-2)]">
                          {draft.note}
                        </div>
                      )}
                    </div>
                    <RowMenu
                      label={`Actions for ${draft.supplier} draft`}
                      items={[
                        {
                          label: 'Receive from draft',
                          onSelect: () =>
                            onOpenReceiveDelivery(undefined, draft.id),
                        },
                      ]}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Stock Filters Sheet */}
      <Sheet
        open={stockFiltersOpen}
        onClose={() => setStockFiltersOpen(false)}
        title="Filter ingredients"
        subtitle="Narrow ingredients by supplier."
        width="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSupplierFilter('ALL')}
            >
              Reset filters
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setStockFiltersOpen(false)}
            >
              Apply
            </Button>
          </div>
        }
      >
        <label className="block space-y-1.5">
          <span className="text-[13px] font-medium text-[var(--ink-2)]">
            Supplier
          </span>
          <select
            value={supplierFilter}
            onChange={(e) => setSupplierFilter(e.target.value)}
            className="w-full min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
          >
            <option value="ALL">All suppliers</option>
            {suppliers.map((sup) => (
              <option key={sup} value={sup}>
                {sup}
              </option>
            ))}
          </select>
        </label>
      </Sheet>

      {/* Stock Log Filters Sheet */}
      <Sheet
        open={movementFiltersOpen}
        onClose={() => setMovementFiltersOpen(false)}
        title="Filter stock log"
        subtitle="Narrow movements to a specific ingredient."
        width="md"
        footer={
          <div className="flex items-center justify-between w-full">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setIngredientFilter('ALL')}
            >
              Reset filters
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setMovementFiltersOpen(false)}
            >
              Apply
            </Button>
          </div>
        }
      >
        <label className="block space-y-1.5">
          <span className="text-[13px] font-medium text-[var(--ink-2)]">
            Ingredient
          </span>
          <select
            value={ingredientFilter}
            onChange={(e) =>
              setIngredientFilter(e.target.value as 'ALL' | IngredientId)
            }
            className="w-full min-h-[44px] px-3.5 py-2 rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
          >
            <option value="ALL">All ingredients</option>
            {inventoryRows.map((r) => (
              <option key={r.ingredient.id} value={r.ingredient.id}>
                {r.ingredient.name}
              </option>
            ))}
          </select>
        </label>
      </Sheet>

      {/* Manual Stock Adjustment / Waste Sheet */}
      <Sheet
        open={Boolean(adjustingIngredient)}
        onClose={() => setAdjustingIngredient(null)}
        title={
          adjustingIngredient
            ? `${
                adjustMode === 'WASTE'
                  ? 'Record waste'
                  : 'Adjust stock & threshold'
              } · ${adjustingIngredient.name}`
            : 'Adjust stock'
        }
        subtitle={
          adjustingIngredient
            ? `On hand: ${adjustingIngredient.onHand.toLocaleString()} ${
                adjustingIngredient.unit
              } · Reorder level: ${adjustingIngredient.reorderLevel.toLocaleString()} ${
                adjustingIngredient.unit
              }`
            : undefined
        }
        width="md"
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setAdjustingIngredient(null)}
            >
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveAdjustment}>
              Save stock update
            </Button>
          </div>
        }
      >
        {adjustingIngredient && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { label: 'Shelf count', id: 'SET_EXACT' },
                  { label: 'Add / subtract', id: 'DELTA' },
                  { label: 'Record waste', id: 'WASTE' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setAdjustMode(m.id);
                    setAdjustValueStr(
                      m.id === 'SET_EXACT'
                        ? String(adjustingIngredient.onHand)
                        : '100'
                    );
                  }}
                  className={`min-h-[40px] px-3.5 py-2 rounded-[14px] text-[13px] font-medium cursor-pointer transition-all ${
                    adjustMode === m.id
                      ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-1.5 ring-[var(--brand)]'
                      : 'bg-[var(--surface)] text-[var(--ink-2)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <label className="block space-y-1.5">
              <span className="text-[13px] font-medium text-[var(--ink-2)]">
                {adjustMode === 'SET_EXACT'
                  ? `Exact quantity on shelf (${adjustingIngredient.unit})`
                  : adjustMode === 'WASTE'
                  ? `Quantity wasted (${adjustingIngredient.unit})`
                  : `Quantity change (+ or − ${adjustingIngredient.unit})`}
              </span>
              <input
                type="number"
                value={adjustValueStr}
                onChange={(e) => setAdjustValueStr(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[13px] font-medium text-[var(--ink-2)]">
                Stock log note
              </span>
              <input
                type="text"
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
              />
            </label>

            <div className="pt-3 border-t border-[var(--line)] space-y-3">
              <label className="block space-y-1.5">
                <span className="text-[13px] text-[var(--muted)]">
                  Reorder threshold ({adjustingIngredient.unit})
                </span>
                <input
                  type="number"
                  min={0}
                  value={reorderLevelStr}
                  onChange={(e) => setReorderLevelStr(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[13px] text-[var(--muted)]">
                  Unit cost (¢ / {adjustingIngredient.unit})
                </span>
                <input
                  type="number"
                  step="0.01"
                  min={0.01}
                  value={costPerUnitStr}
                  onChange={(e) => setCostPerUnitStr(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)] tabular-nums"
                />
              </label>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
};
