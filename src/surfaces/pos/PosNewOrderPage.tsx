import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { EmptyState } from '../../components/EmptyState';
import { Field } from '../../components/Field';
import { Marker } from '../../components/Marker';
import { Numeral } from '../../components/Numeral';
import { Sheet } from '../../components/Sheet';
import { Stepper } from '../../components/Stepper';
import { SurfaceShell } from '../../components/SurfaceShell';
import { Tabs } from '../../components/Tabs';
import { Tile } from '../../components/Tile';
import { Toast, ToastItem } from '../../components/Toast';
import {
  AddLineInput,
  api,
  selectors,
  useAlbaState,
} from '../../data/api';
import {
  OrderLine,
  Product,
} from '../../domain/types';
import { formatCents } from '../../logic/pricing';
import {
  getProductOptionDefaults,
  getRecentPosProductIds,
  getSessionPosOrderType,
  recordRecentPosProduct,
  setSessionPosOrderType,
} from '../../utils/preferences';
import { CustomizationSheet } from './CustomizationSheet';
import { PaymentSheet } from './PaymentSheet';
import { ShiftGateView } from './ShiftGateView';

/**
 * #/pos — Cashier POS New Order Screen (and Shift Gate when no shift is open).
 * Calm usability pass:
 * - <= 12 non-tile interactive controls on the initial screen
 * - Single primary CTA ("Charge") pinned in footer; secondary actions in "Order options" sheet
 * - Remembers Dine In / Take Away across orders; auto-opens table picker with Free tables first
 * - Recent items row & 1-tap "Add again" for the last added drink
 */
export const PosNewOrderPage: React.FC = () => {
  const state = useAlbaState();
  const navigate = useNavigate();
  const searchInputRef = useRef<HTMLInputElement>(null);

  const activeShift = selectors.selectActiveShift(state);
  const activeOrder = selectors.selectActivePosOrder(state);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [recentProductIds, setRecentProductIds] = useState<string[]>(() =>
    getRecentPosProductIds()
  );
  const [lastAddedInput, setLastAddedInput] = useState<{
    name: string;
    input: AddLineInput;
  } | null>(null);

  // Sheets & Dialogs
  const [customizingProduct, setCustomizingProduct] = useState<Product | null>(
    null
  );
  const [editingLine, setEditingLine] = useState<OrderLine | null>(null);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [orderOptionsOpen, setOrderOptionsOpen] = useState(false);
  const [waitQueueSheetOpen, setWaitQueueSheetOpen] = useState(false);
  const [mobileTicketSheetOpen, setMobileTicketSheetOpen] = useState(false);
  const [paymentSheetOpen, setPaymentSheetOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  // Toast with undo
  const [toast, setToast] = useState<ToastItem | null>(null);
  const oatOutNotifiedRef = useRef(false);

  // Expanded line options on ticket
  const [expandedLineIds, setExpandedLineIds] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Ensure a working draft order exists when shift is open, preserving session order type
  useEffect(() => {
    if (activeShift && !activeOrder) {
      api.startOrder({ source: 'POS', type: getSessionPosOrderType() });
    }
  }, [activeShift?.id, activeOrder?.id]);

  // Watch Oat milk reaching zero to announce once via Toast
  const oatIngredient = state.ingredients['ing-oat-milk' as any];
  useEffect(() => {
    if (oatIngredient && oatIngredient.onHand === 0 && !oatOutNotifiedRef.current) {
      oatOutNotifiedRef.current = true;
      setToast({
        id: 'oat-out-toast',
        message: 'Oat milk is out. Oat options are paused.',
        tone: 'danger',
        undoLabel: 'Restock oat milk',
        onUndo: () => {
          api.receiveOatMilkDeliveryShortcut();
        },
      });
    } else if (oatIngredient && oatIngredient.onHand > 0) {
      oatOutNotifiedRef.current = false;
    }
  }, [oatIngredient?.onHand]);

  const openOrdersCount = selectors.selectOpenOrders(state).length;
  const readyOrdersCount = selectors.selectReadyOrders(state).length;
  const stockAlerts = selectors.selectStockAlerts(state);

  const posNavItems = [
    { label: 'New order', to: '/pos' },
    {
      label: 'Orders',
      to: '/pos/orders',
      badgeCount: readyOrdersCount > 0 ? readyOrdersCount : openOrdersCount,
    },
    { label: 'Shift', to: '/pos/shift' },
    { label: 'Barista display', to: '/kds' },
    { label: 'Demo director', to: '/demo' },
  ];

  // Filter products by category and search
  const filteredProducts = state.products.filter((p) => {
    if (selectedCategoryId !== 'ALL' && p.categoryId !== selectedCategoryId) {
      return false;
    }
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const categoryName =
      state.categories.find((c) => c.id === p.categoryId)?.name.toLowerCase() ||
      '';
    const matchesName = p.name.toLowerCase().includes(q);
    const matchesCategory = categoryName.includes(q);
    const matchesAlias = p.aliases.some((a) => a.toLowerCase().includes(q));
    return matchesName || matchesCategory || matchesAlias;
  });

  const mostOrdered = selectors.selectMostOrderedProducts(state, 4);
  const recentProducts = recentProductIds
    .map((pid) => state.products.find((p) => p.id === pid))
    .filter((p): p is Product => Boolean(p))
    .slice(0, 4);

  const waitEst = selectors.selectLiveWaitEstimate(state, true);
  const tableStatuses = selectors.selectTableStatuses(state);

  const activeLines = activeOrder
    ? activeOrder.lines.filter((l) => l.status !== 'REMOVED')
    : [];
  const totals = activeOrder
    ? selectors.selectOrderTotals(state, activeOrder.id)
    : {
        subtotalCents: 0,
        taxCents: 0,
        tipCents: 0,
        totalCents: 0,
        paidPrincipalCents: 0,
        paidTipCents: 0,
        refundedCents: 0,
        remainingDueCents: 0,
      };

  // Check if any unsent draft line on the ticket became unavailable after it was added
  const lineAvailabilityMap: Record<
    string,
    ReturnType<typeof selectors.selectProductAvailability>
  > = {};
  let hasDepletedLineOnTicket = false;

  for (const line of activeLines) {
    if (line.status === 'DRAFT') {
      const sizeOpt = line.selectedOptions.find((o) => o.groupCode === 'SIZE');
      const sizeName =
        sizeOpt?.name === 'Small' ||
        sizeOpt?.name === 'Medium' ||
        sizeOpt?.name === 'Large'
          ? sizeOpt.name
          : 'Medium';
      const avail = selectors.selectProductAvailability(
        state,
        line.productId,
        sizeName,
        line.selectedOptions.map((o) => o.optionId)
      );
      lineAvailabilityMap[line.id] = avail;
      if (avail.status === 'UNAVAILABLE' || avail.servingsRemaining < line.qty) {
        hasDepletedLineOnTicket = true;
      }
    }
  }

  let sendDisabledReason: string | undefined;
  if (activeLines.length === 0) {
    sendDisabledReason = 'Add at least one item to the ticket.';
  } else if (hasDepletedLineOnTicket) {
    sendDisabledReason =
      'An item on the ticket is out of stock. Remove or swap it to continue.';
  } else if (activeOrder?.type === 'DINE_IN' && !activeOrder.tableId) {
    sendDisabledReason = 'Pick a table for Dine In.';
  } else if (
    activeOrder?.type === 'TAKE_AWAY' &&
    (!activeOrder.customerName || !activeOrder.customerName.trim())
  ) {
    sendDisabledReason = 'Enter a customer name or pickup number.';
  }

  const getDefaultOptionsForProduct = (product: Product) => {
    const saved = getProductOptionDefaults(product.id);
    if (saved && saved.length > 0) {
      const validSaved = saved.filter((id) => {
        const avail = selectors.selectModifierOptionAvailability(
          state,
          id,
          'Medium'
        );
        return avail.status !== 'UNAVAILABLE';
      });
      if (validSaved.length > 0) return validSaved;
    }

    const groups = selectors.selectProductModifierGroups(state, product.id);
    const defaults: NonNullable<AddLineInput['selectedOptionIds']> = [];
    for (const g of groups) {
      if (g.defaultOptionId) {
        const defaultOpt = g.options.find((o) => o.id === g.defaultOptionId);
        if (defaultOpt && defaultOpt.availability.status !== 'UNAVAILABLE') {
          defaults.push(g.defaultOptionId);
          continue;
        }
      }
      if (g.required) {
        const preferredName =
          g.group.code === 'SIZE'
            ? 'Medium'
            : g.group.code === 'MILK'
            ? 'Whole milk'
            : g.group.code === 'TEMPERATURE'
            ? 'Hot'
            : null;
        const preferred = preferredName
          ? g.options.find(
              (o) =>
                o.name === preferredName &&
                o.availability.status !== 'UNAVAILABLE'
            )
          : undefined;
        const fallback =
          preferred ||
          g.options.find((o) => o.availability.status !== 'UNAVAILABLE');
        if (fallback) {
          defaults.push(fallback.id);
        }
      }
    }
    return defaults;
  };

  const handleTileTap = async (product: Product) => {
    setActionError(null);
    const requiresSheet = selectors.selectProductRequiresCustomization(
      state,
      product.id
    );

    const input: AddLineInput = requiresSheet
      ? {
          productId: product.id,
          qty: 1,
          selectedOptionIds: getDefaultOptionsForProduct(product),
        }
      : {
          productId: product.id,
          qty: 1,
          selectedOptionIds: [],
        };

    // Quick add with smart defaults (Medium / Whole / Hot or remembered session default)
    // Open sheet only if a required default option is out of stock so cashier isn't blocked
    const res = await api.addLine(activeOrder?.id || null, input);

    if (!res.ok) {
      if (requiresSheet) {
        setEditingLine(null);
        setCustomizingProduct(product);
        return;
      }
      setActionError(res.error || 'Could not add item.');
      return;
    }

    recordRecentPosProduct(product.id);
    setRecentProductIds(getRecentPosProductIds());
    setLastAddedInput({ name: product.name, input });
    setToast({
      id: `added-${Date.now()}`,
      message: `Added ${product.name}`,
    });
  };

  const handleAddLastAgain = async () => {
    if (!lastAddedInput) return;
    setActionError(null);
    const res = await api.addLine(activeOrder?.id || null, {
      ...lastAddedInput.input,
      qty: 1,
    });
    if (!res.ok) {
      setActionError(res.error || 'Could not add item again.');
      return;
    }
    setToast({
      id: `again-${Date.now()}`,
      message: `Added ${lastAddedInput.name} again`,
    });
  };

  const handleCustomizationSubmit = async (
    input: AddLineInput,
    editingLineId?: OrderLine['id'],
    confirmStartedEdit?: boolean
  ) => {
    setActionError(null);
    if (editingLineId && activeOrder) {
      const res = await api.updateLine(
        activeOrder.id,
        editingLineId,
        input,
        confirmStartedEdit
      );
      if (!res.ok) {
        setActionError(res.error || 'Could not update item.');
        return;
      }
      setToast({
        id: `updated-${Date.now()}`,
        message: `Updated ${customizingProduct?.name || 'item'}`,
      });
    } else {
      const res = await api.addLine(activeOrder?.id || null, input);
      if (!res.ok) {
        setActionError(res.error || 'Could not add item.');
        return;
      }
      if (customizingProduct) {
        recordRecentPosProduct(customizingProduct.id);
        setRecentProductIds(getRecentPosProductIds());
        setLastAddedInput({ name: customizingProduct.name, input });
      }
      setToast({
        id: `added-${Date.now()}`,
        message: `Added ${input.qty}× ${customizingProduct?.name || 'item'}`,
      });
    }
    setCustomizingProduct(null);
    setEditingLine(null);
  };

  const handleRemoveLineWithUndo = async (line: OrderLine) => {
    if (!activeOrder) return;
    const res = await api.removeLine(
      activeOrder.id,
      line.id,
      'Removed by cashier'
    );
    if (!res.ok) {
      setActionError(res.error || 'Could not remove item.');
      return;
    }
    setToast({
      id: `removed-${line.id}`,
      message: `Removed ${line.snapshotName}`,
      undoLabel: 'Undo',
      onUndo: () => {
        api.addLine(activeOrder.id, {
          productId: line.productId,
          qty: line.qty,
          selectedOptionIds: line.selectedOptions.map((o) => o.optionId),
          note: line.note,
          allergyFlag: line.allergyFlag,
          allergyOtherText: line.allergyOtherText,
        });
      },
    });
  };

  const handleSendToStations = async () => {
    if (!activeOrder) return;
    if (sendDisabledReason) {
      setActionError(sendDisabledReason);
      return;
    }
    setActionError(null);
    const res = await api.sendToStations(activeOrder.id);
    if (!res.ok || !res.data) {
      setActionError(res.error || 'Could not send order.');
      return;
    }
    setOrderOptionsOpen(false);
    setMobileTicketSheetOpen(false);
    setLastAddedInput(null);
    setToast({
      id: `sent-${res.data.id}`,
      message: `Order #${res.data.orderNumber} sent to stations (${waitEst.formattedRange})`,
    });
    await api.startOrder({ source: 'POS', type: getSessionPosOrderType() });
  };

  const handleOpenCharge = () => {
    if (!activeOrder) return;
    if (sendDisabledReason) {
      setActionError(sendDisabledReason);
      return;
    }
    setActionError(null);
    setMobileTicketSheetOpen(false);
    setPaymentSheetOpen(true);
  };

  // Keyboard shortcuts
  useEffect(() => {
    if (!activeShift) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if (
        customizingProduct ||
        paymentSheetOpen ||
        tablePickerOpen ||
        orderOptionsOpen ||
        waitQueueSheetOpen ||
        clearConfirmOpen
      ) {
        return;
      }

      if (e.key === '/' && !isInputFocused) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (
        !isInputFocused &&
        e.key >= '1' &&
        e.key <= '9' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey
      ) {
        const index = parseInt(e.key, 10) - 1;
        const prod = filteredProducts[index];
        if (prod) {
          e.preventDefault();
          handleTileTap(prod);
        }
        return;
      }

      if (e.key === 'Enter' && !isInputFocused && !sendDisabledReason) {
        e.preventDefault();
        handleOpenCharge();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeShift?.id,
    filteredProducts,
    customizingProduct,
    paymentSheetOpen,
    tablePickerOpen,
    orderOptionsOpen,
    waitQueueSheetOpen,
    clearConfirmOpen,
    sendDisabledReason,
  ]);

  if (!activeShift) {
    return (
      <SurfaceShell
        surface="pos"
        allowedRoles={['CASHIER', 'MANAGER']}
        navItems={posNavItems}
      >
        <ShiftGateView />
      </SurfaceShell>
    );
  }

  const qtyByProductId: Record<string, number> = {};
  for (const l of activeLines) {
    qtyByProductId[l.productId] = (qtyByProductId[l.productId] || 0) + l.qty;
  }

  const totalItemCount = activeLines.reduce((s, l) => s + l.qty, 0);

  const renderOrderTicketContent = () => {
    if (!activeOrder) return null;

    const assignedTable = activeOrder.tableId
      ? state.tables.find((t) => t.id === activeOrder.tableId)
      : undefined;

    return (
      <div className="flex flex-col h-full min-h-0">
        {/* Ticket Header */}
        <div className="p-5 border-b border-[var(--line)] space-y-3.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-mono font-semibold text-lg text-[var(--ink)]">
                #{activeOrder.orderNumber}
              </span>
              {activeOrder.mergedFromIds &&
                activeOrder.mergedFromIds.length > 0 && (
                  <Marker kind="ready" label="Merged" />
                )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-explain="pos-wait-estimate-chip"
                onClick={() => setWaitQueueSheetOpen(true)}
                className={`min-h-[36px] px-3 py-1.5 rounded-full text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  waitEst.isRushActive
                    ? 'bg-[rgba(169,116,27,0.14)] text-[var(--ink)]'
                    : 'bg-[var(--surface-2)] text-[var(--ink)] hover:bg-[var(--brand-soft)]'
                }`}
                aria-label={`Wait estimate: ${waitEst.formattedRange}. Tap for station wait details`}
              >
                <Marker
                  kind={waitEst.isRushActive ? 'in-progress' : 'available'}
                  label={waitEst.formattedRange}
                />
              </button>

              <Button
                variant="secondary"
                size="sm"
                onClick={() => setOrderOptionsOpen(true)}
              >
                Order options
                {state.drafts.length > 0 ? ` (${state.drafts.length})` : ''}
              </Button>
            </div>
          </div>

          {/* Dine In / Take Away Segmented Control */}
          <Tabs
            ariaLabel="Order type"
            activeId={activeOrder.type}
            onChange={(nextType) => {
              setSessionPosOrderType(nextType);
              api.setOrderMeta(activeOrder.id, {
                type: nextType,
                customerName:
                  nextType === 'TAKE_AWAY' && !activeOrder.customerName
                    ? `Pickup #${activeOrder.orderNumber}`
                    : activeOrder.customerName,
              });
              if (nextType === 'DINE_IN' && !activeOrder.tableId) {
                setTablePickerOpen(true);
              }
            }}
            options={[
              { id: 'TAKE_AWAY', label: 'Take Away' },
              { id: 'DINE_IN', label: 'Dine In' },
            ]}
          />

          {/* Single Primary Context Field: Table Picker (Dine In) OR Customer Name (Take Away) */}
          {activeOrder.type === 'DINE_IN' ? (
            <Button
              variant="secondary"
              size="md"
              onClick={() => setTablePickerOpen(true)}
              className="w-full justify-between"
            >
              <span>
                {assignedTable
                  ? `${assignedTable.label} (${assignedTable.zone})`
                  : 'Choose a table…'}
              </span>
              <span className="text-[13px] text-[var(--brand)] font-medium">
                Change
              </span>
            </Button>
          ) : (
            <Field
              label="Customer name or pickup number"
              hideLabel
              placeholder="Guest name or pickup number…"
              value={activeOrder.customerName || ''}
              onChange={(e) =>
                api.setOrderMeta(activeOrder.id, {
                  customerName: e.target.value,
                })
              }
            />
          )}
        </div>

        {/* Ticket Lines List */}
        <div className="flex-1 overflow-y-auto px-5 py-3 divide-y divide-[var(--line)] min-h-[140px]">
          {activeLines.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-10 text-[14px] text-[var(--muted)]">
              <p className="font-display font-semibold text-base text-[var(--ink-2)]">
                Ticket <span className="font-mono">#{activeOrder.orderNumber}</span> is empty
              </p>
              <p className="mt-1">
                Tap any drink or pastry on the left to add it.
              </p>
            </div>
          ) : (
            <>
              {activeLines.map((line) => {
                const lineAvail = lineAvailabilityMap[line.id];
                const isLineDepleted =
                  lineAvail &&
                  (lineAvail.status === 'UNAVAILABLE' ||
                    lineAvail.servingsRemaining < line.qty);
                const isExpanded = Boolean(expandedLineIds[line.id]);
                const optionSummary = line.selectedOptions
                  .map((o) => o.name)
                  .join(' · ');
                const productObj =
                  state.products.find((p) => p.id === line.productId) || null;

                return (
                  <div key={line.id} className="py-3.5 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (productObj) {
                            setEditingLine(line);
                            setCustomizingProduct(productObj);
                          }
                        }}
                        className="text-left flex-1 min-w-0 group cursor-pointer"
                      >
                        <div className="flex items-baseline gap-2">
                          <span className="font-display font-semibold text-[15.5px] text-[var(--ink)] group-hover:underline">
                            {line.snapshotName}
                          </span>
                          {line.status !== 'DRAFT' && (
                            <span className="text-[13px] text-[var(--muted)]">
                              ({line.status.toLowerCase()})
                            </span>
                          )}
                        </div>

                        {optionSummary && (
                          <div
                            onClick={(e) => {
                              if (line.selectedOptions.length > 3) {
                                e.stopPropagation();
                                setExpandedLineIds((prev) => ({
                                  ...prev,
                                  [line.id]: !prev[line.id],
                                }));
                              }
                            }}
                            className={`text-[13px] text-[var(--ink-2)] mt-0.5 ${
                              isExpanded ? '' : 'line-clamp-2'
                            }`}
                          >
                            {optionSummary}
                          </div>
                        )}

                        {line.note && (
                          <div className="text-[13px] text-[var(--muted)] italic mt-0.5">
                            Note: “{line.note}”
                          </div>
                        )}
                      </button>

                      <div className="text-right shrink-0">
                        <div className="font-display font-semibold text-[15.5px] text-[var(--ink)] tabular-nums">
                          {formatCents(line.unitPriceCents * line.qty)}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveLineWithUndo(line)}
                          aria-label={`Remove ${line.snapshotName}`}
                          className="text-[13px] text-[var(--muted)] hover:text-[var(--danger)] mt-1 cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        {line.allergyFlag !== 'None' && (
                          <Marker
                            kind="allergy"
                            label={`Allergy: ${line.allergyFlag}${
                              line.allergyOtherText
                                ? ` (${line.allergyOtherText})`
                                : ''
                            }`}
                          />
                        )}
                        {productObj && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingLine(line);
                              setCustomizingProduct(productObj);
                            }}
                            className="text-[13px] text-[var(--ink-2)] underline underline-offset-4 hover:text-[var(--ink)] cursor-pointer"
                          >
                            Edit options
                          </button>
                        )}
                      </div>

                      <Stepper
                        size="sm"
                        value={line.qty}
                        min={1}
                        max={99}
                        label={`Quantity for ${line.snapshotName}`}
                        onChange={(nextQty) => {
                          api.updateLine(activeOrder.id, line.id, {
                            qty: nextQty,
                          });
                        }}
                      />
                    </div>

                    {isLineDepleted && (
                      <div
                        role="alert"
                        className="p-3 rounded-[14px] bg-[rgba(166,74,59,0.1)] flex flex-wrap items-center justify-between gap-2 text-[13px]"
                      >
                        <Marker
                          kind="unavailable"
                          label={`${
                            lineAvail?.reason || 'Ingredient ran out'
                          } while on ticket`}
                        />
                        <div className="flex items-center gap-2">
                          {productObj && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLine(line);
                                setCustomizingProduct(productObj);
                              }}
                              className="px-3 py-1.5 rounded-full bg-[var(--raised)] font-medium text-[var(--ink)] alba-e1 cursor-pointer"
                            >
                              Swap option
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveLineWithUndo(line)}
                            className="px-3 py-1.5 rounded-full bg-[var(--danger)] text-[var(--brand-ink)] font-medium cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {lastAddedInput && (
                <div className="py-3 flex justify-end">
                  <Button
                    variant="tonal"
                    size="sm"
                    onClick={handleAddLastAgain}
                  >
                    + Add {lastAddedInput.name} again
                  </Button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Pinned Totals & Single Primary Action Footer */}
        <div className="p-5 bg-[var(--surface)] border-t border-[var(--line)] space-y-3.5 shrink-0 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {actionError && (
            <p
              role="alert"
              className="text-[13px] font-medium text-[var(--danger)] bg-[var(--surface-2)] px-3.5 py-2.5 rounded-[14px]"
            >
              {actionError}
            </p>
          )}

          <div className="space-y-1.5 text-[14px]">
            <div className="flex justify-between text-[var(--ink-2)]">
              <span>Subtotal ({totalItemCount} items)</span>
              <Numeral
                value={totals.subtotalCents}
                isCents
                className="font-display font-semibold"
              />
            </div>
            <div className="flex justify-between text-[var(--ink-2)]">
              <span>Tax (8%)</span>
              <Numeral
                value={totals.taxCents}
                isCents
                className="font-display font-semibold"
              />
            </div>
            <div className="flex items-baseline justify-between pt-2 border-t border-[var(--line)]">
              <span className="font-display font-semibold text-base text-[var(--ink)]">
                Total due
              </span>
              <Numeral
                value={totals.remainingDueCents}
                isCents
                className="font-display font-semibold text-[28px] sm:text-[32px] leading-none text-[var(--ink)]"
              />
            </div>
          </div>

          {sendDisabledReason && activeLines.length > 0 && (
            <p className="text-[13px] text-[var(--warn)] font-medium">
              {sendDisabledReason}
            </p>
          )}

          <Button
            variant="primary"
            size="touch"
            disabled={Boolean(sendDisabledReason)}
            disabledReason={sendDisabledReason}
            onClick={handleOpenCharge}
            data-tour="pos-charge-cta"
            className="w-full min-h-[60px] text-[17px]"
          >
            Charge {formatCents(totals.remainingDueCents)}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <SurfaceShell
      surface="pos"
      allowedRoles={['CASHIER', 'MANAGER']}
      navItems={posNavItems}
      hint="Tap any item to add it with default size and milk, or tap Customize for custom drinks. One tap on Charge completes the order."
    >
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0 px-6 py-5 gap-6">
        {/* Left Zone: Menu Grid (7 of 12 columns on lg+) */}
        <section
          aria-label="Product menu"
          className="lg:col-span-7 xl:col-span-8 flex flex-col min-h-0 space-y-5 overflow-y-auto pb-24 lg:pb-4"
        >
          {/* Quiet non-interactive low-stock notice */}
          {stockAlerts.length > 0 && (
            <div className="px-4 py-2.5 rounded-[14px] bg-[var(--surface-2)] text-[13px] text-[var(--warn)] font-medium flex items-center justify-between gap-2">
              <span>
                {stockAlerts
                  .slice(0, 2)
                  .map((a) =>
                    a.status === 'OUT'
                      ? `${a.ingredientName} is out`
                      : `${a.ingredientName} low · ${a.onHand} ${a.unit} left`
                  )
                  .join(' · ')}
              </span>
            </div>
          )}

          {/* Search pill & Category Pills Bar */}
          <div className="flex flex-col 2xl:flex-row items-stretch 2xl:items-center justify-between gap-3">
            <div className="w-full 2xl:max-w-sm shrink-0">
              <div className="relative flex items-center">
                <input
                  ref={searchInputRef}
                  type="search"
                  aria-label="Search drinks, pastries, or aliases (press /)"
                  placeholder="Search menu or alias… [/]"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full min-h-[48px] px-5 py-2.5 rounded-full bg-[var(--raised)] text-[var(--ink)] text-[15px] placeholder:text-[var(--muted)] alba-e1 border border-transparent focus:border-[var(--brand)] focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-3 text-[13px] text-[var(--muted)] hover:text-[var(--ink)] px-2.5 py-1 rounded-full bg-[var(--surface-2)] cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <Tabs
              ariaLabel="Product categories"
              activeId={selectedCategoryId}
              onChange={setSelectedCategoryId}
              options={[
                {
                  id: 'ALL',
                  label: 'All items',
                  count: state.products.length,
                },
                ...state.categories.map((c) => ({
                  id: c.id,
                  label: c.name,
                  count: state.products.filter((p) => p.categoryId === c.id)
                    .length,
                })),
              ]}
            />
          </div>

          {/* Quick Row: Session Recent or Most Ordered */}
          {!searchQuery.trim() && selectedCategoryId === 'ALL' && (
            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between">
                <h2 className="font-display font-semibold text-[14px] text-[var(--ink-2)]">
                  {recentProducts.length > 0
                    ? 'Recent in this session'
                    : 'Most ordered'}
                </h2>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-2 xl:grid-cols-4 gap-3">
                {(recentProducts.length > 0 ? recentProducts : mostOrdered).map(
                  (item) => {
                    const avail = selectors.selectProductAvailability(
                      state,
                      item.id
                    );
                    const orderCount =
                      'orderCount' in item ? (item as any).orderCount : null;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-pos-tile="true"
                        disabled={
                          avail.status === 'UNAVAILABLE' ||
                          avail.status === 'PAUSED'
                        }
                        onClick={() => handleTileTap(item)}
                        className="min-h-[60px] px-4 py-3 rounded-[20px] bg-[var(--raised)] hover:bg-[var(--surface)] alba-e1 text-left flex flex-col justify-between cursor-pointer disabled:opacity-50 transition-colors"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-display font-semibold text-[14px] text-[var(--ink)] truncate">
                            {item.name}
                          </span>
                          <span className="font-display font-semibold text-[13px] text-[var(--ink-2)] tabular-nums shrink-0">
                            {formatCents(item.basePriceCents)}
                          </span>
                        </div>
                        <span className="text-[13px] text-[var(--muted)]">
                          {avail.status === 'UNAVAILABLE'
                            ? avail.reason || 'Out'
                            : orderCount !== null
                            ? `${orderCount} sold`
                            : 'Tap to add'}
                        </span>
                      </button>
                    );
                  }
                )}
              </div>
            </div>
          )}

          {/* Main Product Grid */}
          {filteredProducts.length === 0 ? (
            <EmptyState
              title={`No items matching “${searchQuery}”`}
              description="Try searching by product name, category (Coffee, Tea, Food), or common alias."
              actionLabel="Reset search & category"
              onAction={() => {
                setSearchQuery('');
                setSelectedCategoryId('ALL');
              }}
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
              {filteredProducts.map((product, idx) => {
                const avail = selectors.selectProductAvailability(
                  state,
                  product.id
                );
                return (
                  <Tile
                    key={product.id}
                    title={product.name}
                    priceCents={product.basePriceCents}
                    artKey={product.artKey}
                    availability={avail}
                    qtyInOrder={qtyByProductId[product.id] || 0}
                    hotkeyNumber={idx < 9 ? idx + 1 : undefined}
                    dataExplain={
                      idx === 0 ? 'pos-menu-tile-availability' : undefined
                    }
                    dataTour={
                      product.id === 'prod-latte' ? 'pos-latte-tile' : undefined
                    }
                    onTapTile={() => handleTileTap(product)}
                    onCustomizeClick={() => {
                      setEditingLine(null);
                      setCustomizingProduct(product);
                    }}
                  />
                );
              })}
            </div>
          )}
        </section>

        {/* Right Zone: Order Ticket (desktop >= 1024px) */}
        {isDesktop && (
          <aside
            aria-label="Current order ticket"
            className="lg:col-span-5 xl:col-span-4 flex flex-col rounded-[28px] bg-[var(--raised)] alba-e2 overflow-hidden lg:h-[calc(100dvh-13rem)] lg:sticky lg:top-4"
          >
            {renderOrderTicketContent()}
          </aside>
        )}
      </div>

      {/* Portrait Tablet / Phone Sticky Bottom Ticket Bar (< 1024px) */}
      {!isDesktop && (
        <div className="fixed bottom-4 inset-x-4 z-40 rounded-full bg-[var(--raised)] alba-e3 px-5 py-3 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setMobileTicketSheetOpen(true)}
            className="flex-1 min-w-0 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 truncate">
              <span className="font-mono font-semibold text-sm text-[var(--ink)] shrink-0">
                #{activeOrder?.orderNumber}
              </span>
              <span className="text-[14px] font-medium text-[var(--ink)] shrink-0">
                ({totalItemCount} items)
              </span>
              <span className="text-[13px] text-[var(--ink-2)] shrink-0">
                · {waitEst.formattedRange}
              </span>
            </div>
            <div className="text-[13px] text-[var(--muted)] truncate">
              {waitEst.reason} · Tap for ticket
            </div>
          </button>

          <Button
            variant="primary"
            size="md"
            className="shrink-0"
            onClick={() => setMobileTicketSheetOpen(true)}
          >
            Ticket · {formatCents(totals.remainingDueCents)}
          </Button>
        </div>
      )}

      {/* Mobile / Portrait Order Ticket Bottom Sheet */}
      <Sheet
        open={mobileTicketSheetOpen}
        onClose={() => setMobileTicketSheetOpen(false)}
        title={`Order #${activeOrder?.orderNumber || ''}`}
        subtitle={`${waitEst.formattedRange} · ${waitEst.reason}`}
      >
        {renderOrderTicketContent()}
      </Sheet>

      {/* Order Options Sheet (Send without paying, Hold, Clear, Drafts, Guest name, Table & merge) */}
      <Sheet
        open={orderOptionsOpen}
        onClose={() => setOrderOptionsOpen(false)}
        title={`Order #${activeOrder?.orderNumber || ''} options`}
        subtitle="Secondary ticket actions and parked drafts"
      >
        <div className="space-y-5">
          {activeOrder && activeOrder.type === 'DINE_IN' && (
            <Field
              label="Guest name (optional)"
              placeholder="Add guest name for the table…"
              value={activeOrder.customerName || ''}
              onChange={(e) =>
                api.setOrderMeta(activeOrder.id, {
                  customerName: e.target.value,
                })
              }
            />
          )}

          <div className="space-y-2.5">
            <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
              Ticket actions
            </h3>
            <div className="grid grid-cols-1 gap-2.5">
              <Button
                variant="secondary"
                size="touch"
                disabled={Boolean(sendDisabledReason)}
                disabledReason={sendDisabledReason}
                onClick={handleSendToStations}
              >
                Send to stations without paying
              </Button>
              <Button
                variant="secondary"
                size="md"
                disabled={activeLines.length === 0 || !activeOrder}
                onClick={() => {
                  if (activeOrder) {
                    api.saveDraft(activeOrder.id);
                    setOrderOptionsOpen(false);
                    setToast({
                      id: `hold-${Date.now()}`,
                      message: `Ticket #${activeOrder.orderNumber} held as draft.`,
                    });
                  }
                }}
              >
                Hold draft for later
              </Button>
              <Button
                variant="secondary"
                size="md"
                onClick={() => {
                  setOrderOptionsOpen(false);
                  setTablePickerOpen(true);
                }}
              >
                Assign table or merge open check
              </Button>
              <Button
                variant="ghost"
                size="md"
                disabled={activeLines.length === 0}
                onClick={() => {
                  setOrderOptionsOpen(false);
                  setClearConfirmOpen(true);
                }}
              >
                Clear ticket
              </Button>
            </div>
          </div>

          {state.drafts.length > 0 && (
            <div className="space-y-2.5 pt-3 border-t border-[var(--line)]">
              <h3 className="font-display font-semibold text-[15px] text-[var(--ink)]">
                Parked drafts ({state.drafts.length})
              </h3>
              <div className="space-y-2">
                {state.drafts.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      api.recallDraft(d.id);
                      setOrderOptionsOpen(false);
                    }}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-[14px] bg-[var(--raised)] alba-e1 flex items-center justify-between text-[14px] font-medium text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer"
                  >
                    <span>Recall {d.label}</span>
                    <span className="text-[13px] text-[var(--muted)]">
                      {d.lines.length} item(s)
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </Sheet>

      {/* Customization Sheet */}
      <CustomizationSheet
        open={Boolean(customizingProduct)}
        product={customizingProduct}
        editingLine={editingLine}
        onClose={() => {
          setCustomizingProduct(null);
          setEditingLine(null);
        }}
        onSubmit={handleCustomizationSubmit}
      />

      {/* Table Picker Sheet (Free tables listed first, Occupied second) */}
      <Sheet
        open={tablePickerOpen}
        onClose={() => setTablePickerOpen(false)}
        title="Assign table or merge open check"
        subtitle="Free tables appear first in each room"
      >
        {(['Main Room', 'Courtyard'] as const).map((zone) => {
          const zoneTables = tableStatuses
            .filter((ts) => ts.table.zone === zone)
            .sort((a, b) => {
              if (a.status === b.status) return 0;
              return a.status === 'FREE' ? -1 : 1;
            });
          return (
            <div key={zone} className="space-y-3">
              <h3 className="font-display font-semibold text-base text-[var(--ink)]">
                {zone}
              </h3>
              <div className="grid grid-cols-2 gap-3">
                {zoneTables.map((ts) => {
                  const isSelected = activeOrder?.tableId === ts.table.id;
                  return (
                    <div
                      key={ts.table.id}
                      className={`p-4 rounded-[20px] flex flex-col justify-between gap-2.5 ${
                        isSelected
                          ? 'bg-[var(--brand-soft)] ring-2 ring-[var(--brand)]'
                          : 'bg-[var(--raised)] alba-e1'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-1">
                        <span className="font-display font-semibold text-[15px] text-[var(--ink)]">
                          {ts.table.label}
                        </span>
                        <span className="text-[13px] text-[var(--muted)]">
                          {ts.table.seats} seats
                        </span>
                      </div>

                      {ts.status === 'FREE' ? (
                        <Marker kind="available" label="Free" />
                      ) : (
                        <div className="space-y-1">
                          <Marker
                            kind="in-progress"
                            label={`Occupied · ${ts.elapsedMinutes}m`}
                          />
                          <div className="text-[13px] text-[var(--ink-2)]">
                            Open check(s):{' '}
                            {ts.openOrders
                              .map(
                                (o) =>
                                  `#${o.orderNumber}${
                                    o.source === 'QR' ? ' (QR)' : ''
                                  }`
                              )
                              .join(', ')}
                          </div>
                        </div>
                      )}

                      <div className="pt-1 flex flex-col gap-2">
                        <Button
                          variant={isSelected ? 'primary' : 'secondary'}
                          size="sm"
                          onClick={() => {
                            if (activeOrder) {
                              setSessionPosOrderType('DINE_IN');
                              api.setOrderMeta(activeOrder.id, {
                                type: 'DINE_IN',
                                tableId: ts.table.id,
                              });
                            }
                            setTablePickerOpen(false);
                          }}
                        >
                          {ts.status === 'FREE'
                            ? `Assign ${ts.table.label}`
                            : `Select ${ts.table.label}`}
                        </Button>

                        {ts.openOrders.length > 0 && (
                          <Button
                            variant="tonal"
                            size="sm"
                            onClick={async () => {
                              if (ts.openOrders.length >= 2) {
                                const primary = ts.openOrders[0];
                                const secondary = ts.openOrders[1];
                                await api.mergeTableOrders(
                                  primary.id,
                                  secondary.id
                                );
                                setTablePickerOpen(false);
                                navigate(`/pos/order/${primary.id}`);
                              } else {
                                const targetCheck = ts.openOrders[0];
                                if (
                                  activeOrder &&
                                  activeLines.length > 0 &&
                                  activeOrder.id !== targetCheck.id
                                ) {
                                  await api.setOrderMeta(activeOrder.id, {
                                    type: 'DINE_IN',
                                    tableId: ts.table.id,
                                  });
                                  await api.mergeTableOrders(
                                    targetCheck.id,
                                    activeOrder.id
                                  );
                                }
                                setTablePickerOpen(false);
                                navigate(`/pos/order/${targetCheck.id}`);
                              }
                            }}
                          >
                            {ts.openOrders.length >= 2
                              ? `Merge checks (${ts.openOrders
                                  .map((o) => `#${o.orderNumber}`)
                                  .join(' + ')})`
                              : `Add to open check #${ts.openOrders[0].orderNumber}`}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </Sheet>

      {/* Wait Estimate Breakdown Sheet */}
      <Sheet
        open={waitQueueSheetOpen}
        onClose={() => setWaitQueueSheetOpen(false)}
        title="Live station queue & wait estimate"
        subtitle={`Estimated ready time: ${waitEst.formattedRange}`}
        dataExplain="wait-estimate-engine"
      >
        <div className="space-y-4">
          <div className="p-5 rounded-[20px] bg-[var(--raised)] alba-e1 space-y-2">
            <div className="flex items-baseline justify-between">
              <span className="text-[13px] text-[var(--muted)]">
                Current estimate
              </span>
              <span className="font-display font-semibold text-2xl text-[var(--ink)]">
                {waitEst.formattedRange}
              </span>
            </div>
            <p className="text-[15px] font-medium text-[var(--ink)]">
              {waitEst.reason}
            </p>
            <p className="text-[13px] text-[var(--muted)]">
              Busiest station: <strong>{waitEst.bottleneckStation === 'BAR' ? 'Bar' : 'Kitchen'}</strong> ·
              Baristas on duty: <strong>{waitEst.baristasOnDuty}</strong>
              {waitEst.isRushActive ? ' · Rush pace active' : ''}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3.5">
            <div className="p-4 rounded-[20px] bg-[var(--raised)] alba-e1 space-y-1.5">
              <span className="text-[13px] text-[var(--muted)]">Bar station</span>
              <div className="font-display font-semibold text-xl text-[var(--ink)]">
                {waitEst.barTicketCount} open ticket(s)
              </div>
              <div className="text-[13px] text-[var(--ink-2)]">
                {waitEst.barQueueSeconds}s queued prep work
              </div>
            </div>
            <div className="p-4 rounded-[20px] bg-[var(--raised)] alba-e1 space-y-1.5">
              <span className="text-[13px] text-[var(--muted)]">
                Kitchen station
              </span>
              <div className="font-display font-semibold text-xl text-[var(--ink)]">
                {waitEst.kitchenTicketCount} open ticket(s)
              </div>
              <div className="text-[13px] text-[var(--ink-2)]">
                {waitEst.kitchenQueueSeconds}s queued prep work
              </div>
            </div>
          </div>
        </div>
      </Sheet>

      {/* Clear Ticket In-Page Confirmation Dialog */}
      <Dialog
        open={clearConfirmOpen}
        onClose={() => setClearConfirmOpen(false)}
        title="Clear current ticket?"
        description={`This will remove all ${totalItemCount} item(s) from draft Order #${activeOrder?.orderNumber}.`}
        confirmLabel="Clear ticket"
        variant="danger"
        onConfirm={() => {
          if (activeOrder) {
            for (const l of activeLines) {
              api.removeLine(activeOrder.id, l.id, 'Cleared draft');
            }
          }
          setLastAddedInput(null);
          setClearConfirmOpen(false);
        }}
      />

      {/* Payment Sheet */}
      <PaymentSheet
        open={paymentSheetOpen}
        order={activeOrder}
        onClose={() => setPaymentSheetOpen(false)}
        onPaymentComplete={async () => {
          setPaymentSheetOpen(false);
          setLastAddedInput(null);
          await api.startOrder({ source: 'POS', type: getSessionPosOrderType() });
        }}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </SurfaceShell>
  );
};
