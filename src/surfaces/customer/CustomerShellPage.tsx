import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button } from '../../components/Button';
import { DrinkArt } from '../../components/DrinkArt';
import { EmptyState } from '../../components/EmptyState';
import { Field } from '../../components/Field';
import { Marker } from '../../components/Marker';
import { Sheet } from '../../components/Sheet';
import { Stepper } from '../../components/Stepper';
import { SurfaceShell } from '../../components/SurfaceShell';
import { Toast, ToastItem } from '../../components/Toast';
import { api, selectors, useAlbaState } from '../../data/api';
import {
  Allergen,
  AllergyFlag,
  DrinkSizeName,
  ModifierOptionId,
  OrderLineId,
  Product,
} from '../../domain/types';
import { calculateUnitPriceCents, formatCents } from '../../logic/pricing';

export interface CustomerShellPageProps {
  mode:
    | 'table-landing'
    | 'table-menu'
    | 'table-item'
    | 'table-cart'
    | 'table-order'
    | 'takeaway';
}

const EXCLUDABLE_ALLERGENS: Allergen[] = ['Dairy', 'Nut', 'Gluten'];
const ALLERGY_FLAGS: AllergyFlag[] = [
  'None',
  'Dairy',
  'Nut',
  'Gluten',
  'Other',
];

/**
 * Customer QR Table Ordering & Takeaway Surface
 * (#/t/:tableId, #/t/:tableId/menu, #/t/:tableId/item/:slug, #/t/:tableId/cart, #/t/:tableId/order/:id, #/takeaway)
 * Warm hospitality redesign:
 * - Phone-first, centered in a 480px column on desktop, uses the warmest end of the palette
 * - Big 20px/28px rounded cards, generous vertical rhythm (24px between sections), large product art
 * - Sticky cart bar at the bottom as a raised 999px-radius pill with blur backdrop (the only place blur is used), showing item count, wait estimate, and total
 * - Live status screen: a single soft progress bar (6px thick, rounded, --brand fill on --surface-2), a calm one-sentence status, and a big "Ready" card when complete
 */
export const CustomerShellPage: React.FC<CustomerShellPageProps> = ({
  mode,
}) => {
  const {
    tableId: routeTableToken,
    slug: routeSlug,
    id: routeOrderId,
  } = useParams<{
    tableId?: string;
    slug?: string;
    id?: string;
  }>();
  const location = useLocation();
  const navigate = useNavigate();
  const state = useAlbaState();

  const searchParams = new URLSearchParams(location.search);
  const takeawayView = searchParams.get('view') || 'menu';
  const takeawaySlug = searchParams.get('slug') || undefined;
  const takeawayOrderId = searchParams.get('orderId') || undefined;

  const isTakeawayMode = mode === 'takeaway';
  const activeView:
    | 'landing'
    | 'menu'
    | 'item'
    | 'cart'
    | 'order' = isTakeawayMode
    ? takeawayView === 'cart'
      ? 'cart'
      : takeawayView === 'item'
      ? 'item'
      : takeawayView === 'order'
      ? 'order'
      : 'menu'
    : mode === 'table-landing'
    ? 'landing'
    : mode === 'table-menu'
    ? 'menu'
    : mode === 'table-item'
    ? 'item'
    : mode === 'table-cart'
    ? 'cart'
    : 'order';

  const effectiveSlug = isTakeawayMode ? takeawaySlug : routeSlug;
  const effectiveOrderId = isTakeawayMode ? takeawayOrderId : routeOrderId;

  const tokenResolution = selectors.selectResolvedTableToken(
    state,
    isTakeawayMode ? 'table-3' : routeTableToken || ''
  );
  const resolvedTable = isTakeawayMode ? undefined : tokenResolution.table;

  useEffect(() => {
    if (isTakeawayMode) {
      if (state.guestSession.mode !== 'TAKEAWAY') {
        api.startGuestSession({ mode: 'TAKEAWAY' });
      }
    } else if (resolvedTable) {
      if (
        state.guestSession.mode !== 'TABLE' ||
        state.guestSession.tableId !== resolvedTable.id
      ) {
        api.startGuestSession({
          mode: 'TABLE',
          tableIdOrToken: routeTableToken || resolvedTable.id,
        });
      }
    }
  }, [
    isTakeawayMode,
    resolvedTable?.id,
    routeTableToken,
    state.guestSession.mode,
    state.guestSession.tableId,
  ]);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [dietarySheetOpen, setDietarySheetOpen] = useState(false);
  const [moreItemOptionsOpen, setMoreItemOptionsOpen] = useState(false);
  const [tipExpanded, setTipExpanded] = useState(
    () => state.guestSession.tipMode !== '0'
  );
  const [pickupExtrasExpanded, setPickupExtrasExpanded] = useState(false);
  const [checkDetailsOpen, setCheckDetailsOpen] = useState(false);

  const editingCartLineId = searchParams.get('editLine') || null;
  const selectedProduct: Product | null = effectiveSlug
    ? state.products.find((p) => p.slug === effectiveSlug) || null
    : null;

  const [selectedByGroup, setSelectedByGroup] = useState<
    Record<string, ModifierOptionId[]>
  >({});
  const [itemQty, setItemQty] = useState<number>(1);
  const [itemNote, setItemNote] = useState<string>('');
  const [itemAllergyFlag, setItemAllergyFlag] = useState<AllergyFlag>(
    state.guestSession.allergyFlag || 'None'
  );
  const [itemAllergyOther, setItemAllergyOther] = useState<string>(
    state.guestSession.allergyOtherText || ''
  );

  // Checkout state
  const [customTipDollars, setCustomTipDollars] = useState<string>('');
  const [simulateDecline, setSimulateDecline] = useState<boolean>(false);
  const [isProcessingOrder, setIsProcessingOrder] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [idempotencySeed, setIdempotencySeed] = useState<string>(
    () => `qr-sub-${Date.now()}`
  );

  // Order status & check balance payment state
  const [isPayingBalance, setIsPayingBalance] = useState<boolean>(false);
  const [balancePayMethod, setBalancePayMethod] = useState<'CARD' | 'WALLET'>(
    'CARD'
  );
  const [balanceSimulateDecline, setBalanceSimulateDecline] =
    useState<boolean>(false);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [receiptPaidSnapshot, setReceiptPaidSnapshot] = useState<{
    orderNumber: number;
    amountPaidCents: number;
    method: string;
    paidAt: number;
  } | null>(null);

  const [toast, setToast] = useState<ToastItem | null>(null);

  useEffect(() => {
    if (!selectedProduct) return;

    const existingCartLine = editingCartLineId
      ? state.guestSession.cartLines.find((l) => l.id === editingCartLineId)
      : null;

    const groupsWithOptions = selectors.selectProductModifierGroups(
      state,
      selectedProduct.id
    );

    const nextMap: Record<string, ModifierOptionId[]> = {};
    for (const { group, options, defaultOptionId } of groupsWithOptions) {
      if (existingCartLine) {
        const existingOptIds = existingCartLine.selectedOptions.map(
          (o) => o.optionId
        );
        nextMap[group.id] = options
          .filter((o) => existingOptIds.includes(o.id))
          .map((o) => o.id);
      } else if (defaultOptionId) {
        const defAvail = selectors.selectModifierOptionAvailability(
          state,
          defaultOptionId,
          'Medium'
        );
        if (defAvail.status !== 'UNAVAILABLE') {
          nextMap[group.id] = [defaultOptionId];
        } else {
          const fallback = options.find(
            (o) =>
              selectors.selectModifierOptionAvailability(state, o.id, 'Medium')
                .status !== 'UNAVAILABLE'
          );
          nextMap[group.id] = fallback ? [fallback.id] : [];
        }
      } else {
        nextMap[group.id] = [];
      }
    }

    setSelectedByGroup(nextMap);
    setItemQty(existingCartLine ? existingCartLine.qty : 1);
    setItemNote(existingCartLine ? existingCartLine.note : '');
    const resolvedAllergy = existingCartLine
      ? existingCartLine.allergyFlag
      : state.guestSession.allergyFlag || 'None';
    setItemAllergyFlag(resolvedAllergy);
    setItemAllergyOther(
      existingCartLine
        ? existingCartLine.allergyOtherText || ''
        : state.guestSession.allergyOtherText || ''
    );
    const hasSecondary =
      Boolean(existingCartLine?.note) ||
      resolvedAllergy !== 'None' ||
      groupsWithOptions.some(
        ({ group }) =>
          group.code !== 'SIZE' &&
          group.code !== 'MILK' &&
          (nextMap[group.id]?.length || 0) > 0 &&
          group.code !== 'TEMPERATURE'
      );
    setMoreItemOptionsOpen(hasSecondary);
  }, [selectedProduct?.id, editingCartLineId]);

  const waitEst = selectors.selectLiveWaitEstimate(state, false);
  const tableOpenCheck = resolvedTable
    ? selectors.selectTableOpenCheck(state, resolvedTable.id)
    : null;
  const customerMenu = selectors.selectCustomerMenu(state, {
    categoryId: selectedCategoryId,
    searchQuery,
  });
  const totalMenuCountWithoutAllergenFilter = state.products.length;
  const hiddenByAllergenCount =
    state.guestSession.excludedAllergens.length > 0
      ? totalMenuCountWithoutAllergenFilter -
        selectors.selectCustomerMenu(state, {
          categoryId: 'ALL',
          searchQuery: '',
        }).items.length
      : 0;

  const cartSummary = selectors.selectGuestCartSummary(
    state,
    resolvedTable?.id
  );
  const pickupSlots = selectors.selectPickupSlots(state);

  const goToMenu = () => {
    if (isTakeawayMode) {
      navigate('/takeaway?view=menu');
    } else {
      navigate(`/t/${routeTableToken || resolvedTable?.id || 'table-3'}/menu`);
    }
  };

  const goToItem = (slug: string, editLineId?: string) => {
    const editParam = editLineId ? `&editLine=${editLineId}` : '';
    if (isTakeawayMode) {
      navigate(`/takeaway?view=item&slug=${slug}${editParam}`);
    } else {
      const q = editLineId ? `?editLine=${editLineId}` : '';
      navigate(
        `/t/${routeTableToken || resolvedTable?.id || 'table-3'}/item/${slug}${q}`
      );
    }
  };

  const goToCart = () => {
    if (isTakeawayMode) {
      navigate('/takeaway?view=cart');
    } else {
      navigate(`/t/${routeTableToken || resolvedTable?.id || 'table-3'}/cart`);
    }
  };

  const goToOrder = (orderId: string) => {
    if (isTakeawayMode) {
      navigate(`/takeaway?view=order&orderId=${orderId}`);
    } else {
      navigate(
        `/t/${routeTableToken || resolvedTable?.id || 'table-3'}/order/${orderId}`
      );
    }
  };

  const lastSessionOrderId =
    state.guestSession.sessionOrderIds[
      state.guestSession.sessionOrderIds.length - 1
    ];

  const trackedOrderId =
    effectiveOrderId ||
    lastSessionOrderId ||
    tableOpenCheck?.primaryOrder?.id ||
    'ord-105';

  const orderProgress = selectors.selectCustomerOrderProgress(
    state,
    trackedOrderId as any
  );

  const customerNavItems = isTakeawayMode
    ? [
        { label: 'Takeaway menu', to: '/takeaway' },
        {
          label: 'Your order',
          to: '/takeaway?view=cart',
          badgeCount: cartSummary.totalItemCount,
        },
        ...(lastSessionOrderId
          ? [
              {
                label: 'Live status',
                to: `/takeaway?view=order&orderId=${lastSessionOrderId}`,
              },
            ]
          : []),
        { label: 'Table 3 QR', to: '/t/table-3' },
      ]
    : [
        {
          label: resolvedTable ? resolvedTable.label : 'Table',
          to: `/t/${routeTableToken || 'table-3'}`,
        },
        {
          label: 'Menu',
          to: `/t/${routeTableToken || 'table-3'}/menu`,
        },
        {
          label: 'Order',
          to: `/t/${routeTableToken || 'table-3'}/cart`,
          badgeCount: cartSummary.totalItemCount,
        },
        ...(tableOpenCheck?.primaryOrder || lastSessionOrderId
          ? [
              {
                label: 'Check & status',
                to: `/t/${routeTableToken || 'table-3'}/order/${
                  tableOpenCheck?.primaryOrder?.id || lastSessionOrderId
                }`,
              },
            ]
          : []),
        { label: 'Takeaway', to: '/takeaway' },
      ];

  const openingHoursLabel = `${String(
    state.config.customerQr.openingHourUtc
  ).padStart(2, '0')}:00–${String(
    state.config.customerQr.closingHourUtc
  ).padStart(2, '0')}:00`;

  return (
    <SurfaceShell
      surface="customer"
      navItems={customerNavItems}
      hint="Tap any item to choose size or milk, or open your order at the bottom anytime."
    >
      {/* Phone-first 480px centered column on large screens with 24px vertical rhythm (space-y-6) */}
      <div className="max-w-[480px] w-full mx-auto px-4 pt-5 pb-32 space-y-6">
        {/* ====================================================================
            GUEST TOP HEADER BAR
        ==================================================================== */}
        <header className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--line)]">
          <div className="min-w-0">
            <span className="font-display font-semibold text-lg text-[var(--ink)] truncate block">
              {state.config.brandName}
            </span>
            <div className="text-[13px] text-[var(--ink-2)] truncate mt-0.5">
              {isTakeawayMode
                ? 'Take Away · Order ahead for pickup'
                : resolvedTable
                ? `${resolvedTable.label} · ${resolvedTable.zone}`
                : 'Table QR'}
            </div>
          </div>

          <div
            data-explain="wait-estimate"
            className="text-right shrink-0"
          >
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[var(--brand-soft)] text-[13px] font-medium text-[var(--ink)]">
              <Marker
                kind="available"
                label={`About ${waitEst.formattedRange}`}
              />
            </span>
          </div>
        </header>

        {/* ====================================================================
            1. INVALID OR INACTIVE TABLE TOKEN LANDING
        ==================================================================== */}
        {!isTakeawayMode &&
          !tokenResolution.valid &&
          tokenResolution.reason !== 'CAFE_CLOSED' && (
            <section
              aria-label="Table not found"
              data-explain="table-qr-token-resolution"
              className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-4"
            >
              <Marker
                kind="unavailable"
                label={
                  tokenResolution.reason === 'INACTIVE_TABLE'
                    ? 'Table currently closed'
                    : 'Unknown table QR code'
                }
              />
              <div className="space-y-1.5">
                <h1 className="font-display font-semibold text-xl text-[var(--ink)]">
                  We could not find this table
                </h1>
                <p className="text-[15px] text-[var(--ink-2)]">
                  {tokenResolution.message}
                </p>
              </div>

              <div className="space-y-2.5 pt-2">
                <span className="text-[13px] font-medium text-[var(--ink-2)] block">
                  Pick your table to start ordering:
                </span>
                <div className="grid grid-cols-3 gap-2.5">
                  {state.tables
                    .filter((t) => t.isActive !== false)
                    .map((tbl) => (
                      <button
                        key={tbl.id}
                        type="button"
                        onClick={() => navigate(`/t/${tbl.id}`)}
                        className="min-h-[52px] p-3 rounded-[14px] bg-[var(--surface)] hover:bg-[var(--surface-2)] text-left cursor-pointer transition-colors"
                      >
                        <div className="font-display font-semibold text-[14px] text-[var(--ink)]">
                          {tbl.label}
                        </div>
                        <div className="text-[13px] text-[var(--muted)]">
                          {tbl.zone}
                        </div>
                      </button>
                    ))}
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--line)]">
                <Button
                  variant="secondary"
                  size="touch"
                  onClick={() => navigate('/takeaway')}
                  className="w-full"
                >
                  Order Take Away without a table →
                </Button>
              </div>
            </section>
          )}

        {/* ====================================================================
            2. OUTSIDE OPENING HOURS GATE
        ==================================================================== */}
        {!tokenResolution.isCafeOpen && (
          <section
            aria-label="Outside opening hours"
            className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-3.5"
          >
            <Marker
              kind="in-progress"
              label={`Closed · Open ${openingHoursLabel}`}
            />
            <h1 className="font-display font-semibold text-xl text-[var(--ink)]">
              We are currently outside ordering hours
            </h1>
            <p className="text-[15px] text-[var(--ink-2)]">
              {state.config.brandName} takes mobile orders daily between{' '}
              <strong>{openingHoursLabel}</strong>. The simulated clock is
              currently outside that window.
            </p>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => api.resetDemo()}
            >
              Reset demo clock to 08:10 AM
            </Button>
          </section>
        )}

        {/* ====================================================================
            3. VALID TABLE QR LANDING (#/t/:tableId)
        ==================================================================== */}
        {!isTakeawayMode &&
          tokenResolution.valid &&
          tokenResolution.isCafeOpen &&
          activeView === 'landing' &&
          resolvedTable && (
            <section
              aria-label="Table QR Welcome"
              data-explain="table-qr-token-resolution"
              className="rounded-[28px] bg-[var(--raised)] alba-e2 p-6 space-y-6"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <span className="inline-block px-3 py-1 rounded-full bg-[var(--brand-soft)] text-[13px] font-medium text-[var(--ink)]">
                    {resolvedTable.label} · {resolvedTable.zone}
                  </span>
                  <h1 className="font-display font-semibold text-2xl sm:text-3xl text-[var(--ink)]">
                    Welcome to {state.config.brandName}
                  </h1>
                  <p className="text-[15px] text-[var(--ink-2)]">
                    Order directly from your table. Drinks and food are brought
                    out to you as soon as they are ready.
                  </p>
                </div>
                <div className="w-28 h-28 rounded-[20px] bg-[var(--surface)] flex items-center justify-center shrink-0">
                  <DrinkArt artKey="latte" className="w-24 h-24" />
                </div>
              </div>

              {/* Current wait estimate card */}
              <div className="p-4 rounded-[20px] bg-[var(--surface)] flex items-center justify-between gap-3">
                <div>
                  <span className="text-[13px] text-[var(--muted)] block">
                    Current preparation time
                  </span>
                  <span className="font-display font-semibold text-lg text-[var(--ink)]">
                    About {waitEst.formattedRange}
                  </span>
                </div>
                <span className="text-[13px] text-[var(--ink-2)]">
                  {waitEst.reason}
                </span>
              </div>

              {/* Open table check notice if table already has an open order */}
              {tableOpenCheck && tableOpenCheck.primaryOrder && (
                <div className="p-5 rounded-[20px] bg-[var(--brand-soft)] space-y-3">
                  <div className="flex items-center justify-between">
                    <Marker
                      kind="in-progress"
                      label={`Open check at ${resolvedTable.label} · Order #${tableOpenCheck.primaryOrder.orderNumber}`}
                    />
                    <span className="font-display font-semibold text-[15px] text-[var(--ink)] tabular-nums">
                      {formatCents(tableOpenCheck.totalCents)}
                    </span>
                  </div>
                  <p className="text-[14px] text-[var(--ink-2)]">
                    Anything you order from your phone will automatically attach
                    to your table’s open check.
                  </p>
                  <Button
                    variant="secondary"
                    size="touch"
                    onClick={() => goToOrder(tableOpenCheck.primaryOrder!.id)}
                    className="w-full"
                  >
                    View open check (<span className="font-mono">#{tableOpenCheck.primaryOrder.orderNumber}</span>)
                  </Button>
                </div>
              )}

              {/* Primary Action: Start Ordering */}
              <div className="space-y-2.5">
                <Button
                  variant="primary"
                  size="touch"
                  onClick={goToMenu}
                  data-tour="guest-start-ordering"
                  className="w-full min-h-[60px] text-base"
                >
                  Start ordering
                </Button>

                {lastSessionOrderId && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={async () => {
                      const res = await api.reorderFromSession(
                        lastSessionOrderId
                      );
                      if (res.ok) {
                        goToCart();
                      }
                    }}
                    className="w-full"
                  >
                    Reorder your previous items
                  </Button>
                )}
              </div>
            </section>
          )}

        {/* ====================================================================
            4. MENU VIEW (#/t/:tableId/menu AND #/takeaway)
        ==================================================================== */}
        {(isTakeawayMode || tokenResolution.valid) &&
          tokenResolution.isCafeOpen &&
          activeView === 'menu' && (
            <div className="space-y-6" data-explain="customer-qr-menu-filters">
              {/* Search input + Dietary Sheet Trigger */}
              <div className="flex items-center gap-2.5">
                <div className="flex-1">
                  <Field
                    label="Search menu"
                    hideLabel
                    placeholder="Search drinks or pastries…"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>
                <Button
                  variant={
                    state.guestSession.excludedAllergens.length > 0
                      ? 'tonal'
                      : 'secondary'
                  }
                  size="md"
                  onClick={() => setDietarySheetOpen(true)}
                  className="shrink-0 min-h-[48px]"
                >
                  Dietary
                  {state.guestSession.excludedAllergens.length > 0
                    ? ` (${state.guestSession.excludedAllergens.length})`
                    : ''}
                </Button>
              </div>

              {hiddenByAllergenCount > 0 && (
                <p className="text-[13px] text-[var(--brand)] font-medium">
                  Hiding {hiddenByAllergenCount} item(s) with{' '}
                  {state.guestSession.excludedAllergens.join(', ')}
                </p>
              )}

              {/* Horizontal Category Pills */}
              <div
                role="tablist"
                aria-label="Menu categories"
                className="flex items-center gap-2 overflow-x-auto pb-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={selectedCategoryId === 'ALL'}
                  onClick={() => setSelectedCategoryId('ALL')}
                  className={`min-h-[42px] px-4 py-2 rounded-full text-[14px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    selectedCategoryId === 'ALL'
                      ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                      : 'bg-[var(--raised)] text-[var(--ink-2)] alba-e1 hover:bg-[var(--surface)]'
                  }`}
                >
                  All items
                </button>
                {state.categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={selectedCategoryId === cat.id}
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`min-h-[42px] px-4 py-2 rounded-full text-[14px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                      selectedCategoryId === cat.id
                        ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                        : 'bg-[var(--raised)] text-[var(--ink-2)] alba-e1 hover:bg-[var(--surface)]'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>

              {/* Computed "Popular" Row from Order History */}
              {selectedCategoryId === 'ALL' &&
                !searchQuery.trim() &&
                customerMenu.popularItems.length > 0 && (
                  <section aria-label="Popular items" className="space-y-3">
                    <div className="flex items-baseline justify-between">
                      <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                        Popular today
                      </h2>
                      <span className="text-[13px] text-[var(--muted)]">
                        Most ordered by guests
                      </span>
                    </div>
                    <div className="flex gap-3.5 overflow-x-auto pb-2">
                      {customerMenu.popularItems.map(
                        ({ product: pop, availability: avail }) => {
                          const isBlocked =
                            avail.status === 'UNAVAILABLE' ||
                            avail.status === 'PAUSED';

                          return (
                            <button
                              key={pop.id}
                              type="button"
                              disabled={isBlocked}
                              onClick={() => goToItem(pop.slug)}
                              className="min-w-[164px] p-4 rounded-[20px] bg-[var(--raised)] hover:bg-[var(--surface)] alba-e1 text-left flex flex-col justify-between gap-3 shrink-0 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed transition-colors"
                            >
                              <div className="w-full py-2 rounded-[14px] bg-[var(--surface)] flex justify-center">
                                <DrinkArt
                                  artKey={pop.artKey}
                                  className="w-20 h-20"
                                />
                              </div>
                              <div>
                                <div className="font-display font-semibold text-[15px] text-[var(--ink)] truncate">
                                  {pop.name}
                                </div>
                                <div className="flex items-center justify-between mt-1">
                                  <span className="font-display font-semibold text-[14px] text-[var(--ink)] tabular-nums">
                                    {formatCents(pop.basePriceCents)}
                                  </span>
                                  {isBlocked && (
                                    <span className="text-[13px] text-[var(--danger)] font-medium">
                                      Paused
                                    </span>
                                  )}
                                </div>
                              </div>
                            </button>
                          );
                        }
                      )}
                    </div>
                  </section>
                )}

              {/* Full Menu Product Cards (20px/28px rounded with large DrinkArt) */}
              <section aria-label="Menu items" className="space-y-3.5">
                <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                  {selectedCategoryId === 'ALL'
                    ? 'Full menu'
                    : state.categories.find((c) => c.id === selectedCategoryId)
                        ?.name || 'Menu'}{' '}
                  ({customerMenu.items.length})
                </h2>

                {customerMenu.items.length === 0 ? (
                  <EmptyState
                    title="No items match your filters"
                    description="Try clearing your search or allergen filter to see the full menu."
                    actionLabel="Reset filters"
                    onAction={() => {
                      setSearchQuery('');
                      setSelectedCategoryId('ALL');
                      api.setGuestExcludedAllergens([]);
                    }}
                  />
                ) : (
                  <div className="grid grid-cols-1 gap-4">
                    {customerMenu.items.map(
                      ({ product: prod, availability: avail }) => {
                        const isBlocked =
                          avail.status === 'UNAVAILABLE' ||
                          avail.status === 'PAUSED';
                        const inCartQty = state.guestSession.cartLines
                          .filter((l) => l.productId === prod.id)
                          .reduce((acc, l) => acc + l.qty, 0);

                        return (
                          <button
                            key={prod.id}
                            type="button"
                            disabled={isBlocked}
                            onClick={() => goToItem(prod.slug)}
                            className={`w-full p-5 rounded-[20px] bg-[var(--raised)] alba-e1 text-left flex items-center justify-between gap-4 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                              inCartQty > 0
                                ? 'ring-2 ring-[var(--brand)]'
                                : 'hover:bg-[var(--surface)]'
                            }`}
                          >
                            <div className="flex-1 min-w-0 space-y-1.5">
                              <div className="flex items-center gap-2.5 flex-wrap">
                                <span className="font-display font-semibold text-lg text-[var(--ink)]">
                                  {prod.name}
                                </span>
                                {inCartQty > 0 && (
                                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--brand-soft)] text-[var(--ink)] text-[13px] font-medium">
                                    {inCartQty} in order
                                  </span>
                                )}
                              </div>

                              <p className="text-[13px] text-[var(--ink-2)]">
                                {prod.station === 'BAR'
                                  ? 'Espresso & craft bar'
                                  : 'Warm kitchen pass'}{' '}
                                · ~{prod.prepSeconds}s prep
                              </p>

                              <div className="flex flex-wrap items-center gap-3 pt-1">
                                <span className="font-display font-semibold text-base text-[var(--ink)] tabular-nums">
                                  {formatCents(prod.basePriceCents)}
                                </span>

                                {avail.status === 'AVAILABLE' && (
                                  <Marker kind="available" label="Available" />
                                )}
                                {avail.status === 'LOW' && (
                                  <Marker
                                    kind="low"
                                    label={
                                      avail.reason ||
                                      `Only ${avail.servingsRemaining} left`
                                    }
                                  />
                                )}
                                {avail.status === 'PAUSED' && (
                                  <Marker
                                    kind="paused"
                                    label="Paused (busy)"
                                  />
                                )}
                                {avail.status === 'UNAVAILABLE' && (
                                  <Marker
                                    kind="unavailable"
                                    label={
                                      avail.reason || 'Temporarily unavailable'
                                    }
                                  />
                                )}

                                {prod.allergens.length > 0 && (
                                  <span className="text-[13px] text-[var(--muted)]">
                                    Contains: {prod.allergens.join(', ')}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="w-24 h-24 rounded-[20px] bg-[var(--surface)] flex items-center justify-center shrink-0">
                              <DrinkArt
                                artKey={prod.artKey}
                                className="w-20 h-20"
                              />
                            </div>
                          </button>
                        );
                      }
                    )}
                  </div>
                )}
              </section>
            </div>
          )}

        {/* ====================================================================
            5. ITEM CUSTOMIZATION VIEW (#/t/:tableId/item/:slug)
        ==================================================================== */}
        {(isTakeawayMode || tokenResolution.valid) &&
          tokenResolution.isCafeOpen &&
          activeView === 'item' && (
            <section
              aria-label="Customize item"
              data-explain="customization-live-price"
              className="rounded-[28px] bg-[var(--raised)] alba-e2 p-6 space-y-6"
            >
              <div className="flex items-center justify-between">
                <Button variant="secondary" size="sm" onClick={goToMenu}>
                  ← Back to menu
                </Button>
                {selectedProduct && (
                  <Marker
                    kind="available"
                    label={`Prep ~${selectedProduct.prepSeconds}s`}
                  />
                )}
              </div>

              {!selectedProduct ? (
                <EmptyState
                  title="Item not found"
                  description="Return to the menu to pick another drink or pastry."
                  actionLabel="Back to menu"
                  onAction={goToMenu}
                />
              ) : (
                (() => {
                  const groupsWithOptions =
                    selectors.selectProductModifierGroups(
                      state,
                      selectedProduct.id
                    );

                  const allSelectedIds: ModifierOptionId[] = Object.values(
                    selectedByGroup
                  ).flat();

                  const selectedOptions = groupsWithOptions.flatMap((g) =>
                    g.options.filter((o) => allSelectedIds.includes(o.id))
                  );

                  const unitPriceCents = calculateUnitPriceCents(
                    selectedProduct.basePriceCents,
                    selectedOptions
                  );
                  const prepDeltaSec = selectedOptions.reduce(
                    (sum, o) => sum + (o.prepSecondsDelta || 0),
                    0
                  );
                  const totalLinePriceCents = unitPriceCents * itemQty;

                  const sizeOpt = selectedOptions.find((o) =>
                    ['Small', 'Medium', 'Large'].includes(o.name)
                  );
                  const currentSizeName: DrinkSizeName =
                    sizeOpt?.name === 'Small' ||
                    sizeOpt?.name === 'Medium' ||
                    sizeOpt?.name === 'Large'
                      ? sizeOpt.name
                      : 'Medium';

                  const milkOpt = selectedOptions.find((o) =>
                    o.name.toLowerCase().includes('milk')
                  );
                  const tempOpt = selectedOptions.find((o) =>
                    ['Hot', 'Iced'].includes(o.name)
                  );
                  const hasExtraShot = selectedOptions.some((o) =>
                    o.name.toLowerCase().includes('shot')
                  );

                  const previewMilk: 'Whole' | 'Skim' | 'Oat' | 'Almond' | 'None' =
                    milkOpt?.name === 'Oat milk'
                      ? 'Oat'
                      : milkOpt?.name === 'Almond milk'
                      ? 'Almond'
                      : milkOpt?.name === 'Skim milk'
                      ? 'Skim'
                      : milkOpt
                      ? 'Whole'
                      : 'None';

                  return (
                    <>
                      {/* Reactive inline SVG DrinkArt Hero on 20px backdrop */}
                      <div className="w-full py-7 rounded-[20px] bg-[var(--surface-2)] flex flex-col items-center justify-center gap-2.5">
                        <DrinkArt
                          artKey={selectedProduct.artKey}
                          size={currentSizeName}
                          milk={previewMilk}
                          temperature={
                            tempOpt?.name === 'Iced'
                              ? 'Iced'
                              : tempOpt?.name === 'Hot'
                              ? 'Hot'
                              : undefined
                          }
                          className="w-36 h-36"
                        />
                        {(prepDeltaSec > 0 || hasExtraShot) && (
                          <span className="text-[13px] text-[var(--brand)] font-medium">
                            Customization adds about {prepDeltaSec} sec
                          </span>
                        )}
                      </div>

                      <div>
                        <div className="flex items-baseline justify-between gap-2">
                          <h1 className="font-display font-semibold text-2xl text-[var(--ink)]">
                            {selectedProduct.name}
                          </h1>
                          <span className="font-display font-semibold text-2xl text-[var(--ink)] tabular-nums">
                            {formatCents(unitPriceCents)}
                          </span>
                        </div>
                        <p className="text-[15px] text-[var(--ink-2)] mt-1">
                          {selectedProduct.station === 'BAR'
                            ? 'Prepared fresh at the espresso bar'
                            : 'Warmed fresh at the kitchen pass'}{' '}
                          · Base price {formatCents(selectedProduct.basePriceCents)}
                        </p>
                      </div>

                      {/* Primary Modifier Groups (Size & Milk) + Progressive Disclosure for More options */}
                      {(() => {
                        const primaryGroups = groupsWithOptions.filter(
                          ({ group }) =>
                            group.code === 'SIZE' || group.code === 'MILK'
                        );
                        const secondaryGroups = groupsWithOptions.filter(
                          ({ group }) =>
                            group.code !== 'SIZE' && group.code !== 'MILK'
                        );

                        const renderGroupBlock = ({
                          group: grp,
                          options,
                          required,
                        }: (typeof groupsWithOptions)[number]) => {
                          const currentIds = selectedByGroup[grp.id] || [];
                          const isSizeGroup = grp.code === 'SIZE';

                          return (
                            <div
                              key={grp.id}
                              className="space-y-2.5 pt-4 border-t border-[var(--line)]"
                            >
                              <div className="flex items-baseline justify-between">
                                <span className="font-display font-semibold text-[15px] text-[var(--ink)]">
                                  {grp.name}
                                </span>
                                <span className="text-[13px] text-[var(--muted)]">
                                  {required ? 'Required' : 'Optional'}
                                </span>
                              </div>

                              <div className="grid grid-cols-2 gap-2.5">
                                {options.map((opt) => {
                                  const isSelected = currentIds.includes(
                                    opt.id
                                  );
                                  const optAvail =
                                    selectors.selectModifierOptionAvailability(
                                      state,
                                      opt.id,
                                      currentSizeName
                                    );
                                  const isOptOut =
                                    optAvail.status === 'UNAVAILABLE';

                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      disabled={isOptOut}
                                      onClick={() => {
                                        if (grp.maxChoices === 1) {
                                          if (required) {
                                            setSelectedByGroup((prev) => ({
                                              ...prev,
                                              [grp.id]: [opt.id],
                                            }));
                                          } else {
                                            setSelectedByGroup((prev) => ({
                                              ...prev,
                                              [grp.id]: isSelected
                                                ? []
                                                : [opt.id],
                                            }));
                                          }
                                        } else {
                                          setSelectedByGroup((prev) => {
                                            const existing =
                                              prev[grp.id] || [];
                                            if (isSelected) {
                                              return {
                                                ...prev,
                                                [grp.id]: existing.filter(
                                                  (id) => id !== opt.id
                                                ),
                                              };
                                            }
                                            if (
                                              existing.length >= grp.maxChoices
                                            ) {
                                              return prev;
                                            }
                                            return {
                                              ...prev,
                                              [grp.id]: [...existing, opt.id],
                                            };
                                          });
                                        }
                                      }}
                                      className={`min-h-[54px] p-3.5 rounded-[14px] text-left flex flex-col justify-between cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-all ${
                                        isSelected
                                          ? isSizeGroup
                                            ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--caramel)] font-medium'
                                            : 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)] font-medium'
                                          : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-1 w-full">
                                        <span className="text-[14px]">
                                          {opt.name}
                                        </span>
                                        {opt.priceDeltaCents > 0 && (
                                          <span className="text-[13px] text-[var(--muted)] tabular-nums">
                                            +{formatCents(opt.priceDeltaCents)}
                                          </span>
                                        )}
                                      </div>

                                      {opt.prepSecondsDelta > 0 && !isOptOut && (
                                        <span className="text-[13px] text-[var(--muted)] mt-0.5">
                                          adds about {opt.prepSecondsDelta} sec
                                        </span>
                                      )}

                                      {isOptOut && (
                                        <span className="text-[13px] text-[var(--danger)] font-medium mt-0.5">
                                          {optAvail.reason ||
                                            `${opt.name} is out`}
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        };

                        const secondaryActiveCount =
                          secondaryGroups.reduce(
                            (sum, g) =>
                              sum + (selectedByGroup[g.group.id]?.length || 0),
                            0
                          ) +
                          (itemAllergyFlag !== 'None' ? 1 : 0) +
                          (itemNote.trim() ? 1 : 0);

                        return (
                          <>
                            <div className="space-y-5">
                              {primaryGroups.map(renderGroupBlock)}
                            </div>

                            <div className="pt-4 border-t border-[var(--line)] space-y-4">
                              <button
                                type="button"
                                aria-expanded={moreItemOptionsOpen}
                                onClick={() =>
                                  setMoreItemOptionsOpen((prev) => !prev)
                                }
                                className="w-full min-h-[48px] px-4 py-2.5 rounded-[14px] bg-[var(--surface)] hover:bg-[var(--surface-2)] flex items-center justify-between text-[14px] font-medium text-[var(--ink)] cursor-pointer transition-colors"
                              >
                                <span>
                                  More options (temperature, shots, allergies, note)
                                  {secondaryActiveCount > 0
                                    ? ` · ${secondaryActiveCount}`
                                    : ''}
                                </span>
                                <span className="text-[13px] text-[var(--brand)]">
                                  {moreItemOptionsOpen ? 'Hide' : 'Show'}
                                </span>
                              </button>

                              {moreItemOptionsOpen && (
                                <div className="space-y-5">
                                  {secondaryGroups.map(renderGroupBlock)}

                                  <div className="space-y-2.5 pt-4 border-t border-[var(--line)]">
                                    <div className="flex items-baseline justify-between">
                                      <span className="font-display font-semibold text-[15px] text-[var(--ink)]">
                                        Allergy declaration
                                      </span>
                                      <span className="text-[13px] text-[var(--muted)]">
                                        Saved for your visit
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                      {ALLERGY_FLAGS.map((flag) => (
                                        <button
                                          key={flag}
                                          type="button"
                                          onClick={() => setItemAllergyFlag(flag)}
                                          className={`min-h-[40px] px-3.5 py-1.5 rounded-full text-[13px] font-medium cursor-pointer transition-colors ${
                                            itemAllergyFlag === flag
                                              ? flag === 'None'
                                                ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                                                : 'bg-[var(--danger)] text-[var(--brand-ink)]'
                                              : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                                          }`}
                                        >
                                          {flag === 'None'
                                            ? 'No allergies'
                                            : `${flag} allergy`}
                                        </button>
                                      ))}
                                    </div>
                                    {itemAllergyFlag === 'Other' && (
                                      <Field
                                        label="Please specify allergy (required)"
                                        placeholder="e.g. Sesame, cinnamon…"
                                        value={itemAllergyOther}
                                        onChange={(e) =>
                                          setItemAllergyOther(e.target.value)
                                        }
                                      />
                                    )}
                                  </div>

                                  <div className="pt-4 border-t border-[var(--line)]">
                                    <Field
                                      label="Special note for the barista (optional, max 80 chars)"
                                      maxLength={80}
                                      placeholder="e.g. Extra hot, light ice…"
                                      value={itemNote}
                                      onChange={(e) =>
                                        setItemNote(e.target.value.slice(0, 80))
                                      }
                                    />
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="flex items-center justify-between pt-4 border-t border-[var(--line)]">
                              <span className="font-display font-semibold text-[15px] text-[var(--ink)]">
                                Quantity
                              </span>
                              <Stepper
                                value={itemQty}
                                min={1}
                                max={12}
                                label="item quantity"
                                onChange={setItemQty}
                              />
                            </div>
                          </>
                        );
                      })()}

                      {/* Primary Add to Order Button */}
                      <Button
                        variant="primary"
                        size="touch"
                        disabled={
                          itemAllergyFlag === 'Other' &&
                          !itemAllergyOther.trim()
                        }
                        onClick={async () => {
                          await api.setAllergyDeclaration(
                            itemAllergyFlag,
                            itemAllergyOther
                          );

                          if (editingCartLineId) {
                            await api.updateGuestLine(
                              editingCartLineId as OrderLineId,
                              {
                                qty: itemQty,
                                selectedOptionIds: allSelectedIds,
                                note: itemNote,
                                allergyFlag: itemAllergyFlag,
                                allergyOtherText: itemAllergyOther,
                              }
                            );
                            goToCart();
                          } else {
                            const res = await api.addGuestLine({
                              productId: selectedProduct.id,
                              qty: itemQty,
                              selectedOptionIds: allSelectedIds,
                              note: itemNote,
                              allergyFlag: itemAllergyFlag,
                              allergyOtherText: itemAllergyOther,
                            });
                            if (res.ok) {
                              setToast({
                                id: `guest-add-${Date.now()}`,
                                message: `Added ${itemQty}× ${selectedProduct.name} to your order.`,
                              });
                              goToMenu();
                            }
                          }
                        }}
                        className="w-full min-h-[60px] text-base"
                      >
                        {editingCartLineId
                          ? `Update item · ${formatCents(totalLinePriceCents)}`
                          : `Add to order · ${formatCents(totalLinePriceCents)}`}
                      </Button>
                    </>
                  );
                })()
              )}
            </section>
          )}

        {/* ====================================================================
            6. CART & CHECKOUT VIEW (#/t/:tableId/cart AND #/takeaway?view=cart)
        ==================================================================== */}
        {(isTakeawayMode || tokenResolution.valid) &&
          tokenResolution.isCafeOpen &&
          activeView === 'cart' && (
            <div
              className="space-y-6"
              data-explain="customer-qr-checkout-and-merge"
            >
              <div className="flex items-center justify-between">
                <h1 className="font-display font-semibold text-2xl text-[var(--ink)]">
                  Your order
                </h1>
                <Button variant="secondary" size="sm" onClick={goToMenu}>
                  + Add more items
                </Button>
              </div>

              {cartSummary.lineValidations.length === 0 ? (
                <EmptyState
                  title="Your order is empty"
                  description="Browse the menu to add espresso drinks, matcha, or fresh bakery items."
                  actionLabel="Browse menu"
                  onAction={goToMenu}
                />
              ) : (
                <>
                  {/* Notice if item became unavailable or paused while in cart */}
                  {cartSummary.hasFlaggedLines && (
                    <div
                      role="alert"
                      className="p-5 rounded-[20px] bg-[var(--raised)] alba-e1 ring-2 ring-[var(--danger)] space-y-2"
                    >
                      <Marker
                        kind="unavailable"
                        label="Action required before placing order"
                      />
                      <p className="text-[14px] text-[var(--ink)]">
                        One or more items in your cart became unavailable or
                        paused while you were browsing. Please use{' '}
                        <strong>Remove</strong> or <strong>Swap</strong> on the
                        flagged line below.
                      </p>
                    </div>
                  )}

                  {/* Same-table open check merge explanation */}
                  {!isTakeawayMode && tableOpenCheck?.primaryOrder && (
                    <div className="p-4 rounded-[20px] bg-[var(--brand-soft)] text-[14px] text-[var(--ink-2)]">
                      <strong className="text-[var(--ink)]">
                        Adding to {resolvedTable?.label}’s check (
                        <span className="font-mono">
                          #{tableOpenCheck.primaryOrder.orderNumber}
                        </span>
                        ):
                      </strong>{' '}
                      Your items will be sent straight to the bar and added to
                      your table’s open check.
                    </div>
                  )}

                  {/* Cart Lines */}
                  <section
                    aria-label="Cart items"
                    className="rounded-[28px] bg-[var(--raised)] alba-e1 divide-y divide-[var(--line)] overflow-hidden"
                  >
                    {cartSummary.lineValidations.map(
                      ({ line, availability: avail, isFlaggedUnavailable }) => {
                        const product = state.products.find(
                          (p) => p.id === line.productId
                        );
                        const optionSummary =
                          line.selectedOptions.length > 0
                            ? line.selectedOptions
                                .map((o) => o.name)
                                .join(' · ')
                            : 'Standard preparation';

                        return (
                          <div key={line.id} className="p-5 space-y-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 space-y-1">
                                <div className="font-display font-semibold text-base text-[var(--ink)]">
                                  {line.snapshotName}
                                </div>
                                <div className="text-[13px] text-[var(--ink-2)] line-clamp-2">
                                  {optionSummary}
                                </div>
                                {line.note && (
                                  <div className="text-[13px] italic text-[var(--muted)]">
                                    Note: “{line.note}”
                                  </div>
                                )}
                                {line.allergyFlag !== 'None' && (
                                  <Marker
                                    kind="allergy"
                                    label={`Allergy: ${line.allergyFlag}`}
                                  />
                                )}
                              </div>

                              <span className="font-display font-semibold text-base text-[var(--ink)] tabular-nums shrink-0">
                                {formatCents(line.unitPriceCents * line.qty)}
                              </span>
                            </div>

                            {isFlaggedUnavailable ? (
                              <div className="p-3.5 rounded-[14px] bg-[rgba(166,74,59,0.1)] flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[13px] font-medium text-[var(--danger)]">
                                  {avail.reason || 'No longer available'}
                                </span>
                                <div className="flex items-center gap-2">
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={async () => {
                                      await api.removeGuestLine(line.id);
                                      goToMenu();
                                    }}
                                  >
                                    Swap item
                                  </Button>
                                  <Button
                                    variant="danger"
                                    size="sm"
                                    onClick={() => api.removeGuestLine(line.id)}
                                  >
                                    Remove
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between pt-1">
                                <div className="flex items-center gap-3.5">
                                  {product && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        goToItem(product.slug, line.id)
                                      }
                                      className="text-[13px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] underline cursor-pointer"
                                    >
                                      Edit options
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      const res = await api.removeGuestLine(
                                        line.id
                                      );
                                      if (res.ok && res.data) {
                                        setToast({
                                          id: `rem-cart-${Date.now()}`,
                                          message: `Removed ${line.snapshotName}.`,
                                          undoLabel: 'Undo',
                                          onUndo: () =>
                                            api.undoRemoveGuestLine(),
                                        });
                                      }
                                    }}
                                    className="text-[13px] text-[var(--danger)] underline cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                </div>

                                <Stepper
                                  value={line.qty}
                                  min={1}
                                  max={12}
                                  label={`quantity for ${line.snapshotName}`}
                                  onChange={(val) =>
                                    api.updateGuestLine(line.id, { qty: val })
                                  }
                                />
                              </div>
                            )}
                          </div>
                        );
                      }
                    )}
                  </section>

                  {/* Guest First Name & Takeaway Pickup Slot Picker */}
                  <section className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-4">
                    <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                      {isTakeawayMode
                        ? 'Pickup details'
                        : `Guest details · ${resolvedTable?.label || 'Table'}`}
                    </h2>

                    <Field
                      label={
                        isTakeawayMode
                          ? 'Your first name (required for pickup call board)'
                          : 'Your first name (optional)'
                      }
                      placeholder="e.g. Elena"
                      value={state.guestSession.customerName}
                      onChange={(e) =>
                        api.setGuestCheckoutPrefs({
                          customerName: e.target.value,
                        })
                      }
                    />

                    {isTakeawayMode && (
                      <div className="space-y-3 pt-1">
                        <button
                          type="button"
                          aria-expanded={pickupExtrasExpanded}
                          onClick={() =>
                            setPickupExtrasExpanded((prev) => !prev)
                          }
                          className="w-full min-h-[44px] px-4 py-2 rounded-[14px] bg-[var(--surface)] hover:bg-[var(--surface-2)] flex items-center justify-between text-[14px] font-medium text-[var(--ink)] cursor-pointer transition-colors"
                        >
                          <span>
                            Pickup time & updates (
                            {pickupSlots.find(
                              (s) =>
                                s.id ===
                                (state.guestSession.selectedPickupSlotId ||
                                  'ASAP')
                            )?.label || 'As soon as ready'}
                            )
                          </span>
                          <span className="text-[13px] text-[var(--brand)]">
                            {pickupExtrasExpanded ? 'Hide' : 'Change'}
                          </span>
                        </button>

                        {pickupExtrasExpanded && (
                          <div className="space-y-4 pt-1">
                            <Field
                              label="Mobile phone (optional, for pickup updates)"
                              placeholder="e.g. (555) 019-2834"
                              value={state.guestSession.customerPhone}
                              onChange={(e) =>
                                api.setGuestCheckoutPrefs({
                                  customerPhone: e.target.value,
                                })
                              }
                            />

                            <div className="space-y-2">
                              <label className="text-[13px] font-medium text-[var(--ink-2)] block">
                                Pickup time slot
                              </label>
                              <div className="grid grid-cols-1 gap-2">
                                {pickupSlots.map((slot) => {
                                  const isSelected =
                                    (state.guestSession.selectedPickupSlotId ||
                                      'ASAP') === slot.id;
                                  return (
                                    <button
                                      key={slot.id}
                                      type="button"
                                      disabled={slot.isFull}
                                      onClick={() => api.setPickupSlot(slot.id)}
                                      className={`min-h-[48px] px-4 py-2.5 rounded-[14px] text-left text-[14px] font-medium flex items-center justify-between cursor-pointer disabled:opacity-45 transition-colors ${
                                        isSelected
                                          ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                                          : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                                      }`}
                                    >
                                      <span>{slot.label}</span>
                                      {isSelected && (
                                        <span className="text-[13px] font-medium text-[var(--brand)]">
                                          Selected
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </section>

                  {/* Tip (collapsed by default) & Payment Choice */}
                  <section className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-5">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-semibold text-[15px] text-[var(--ink)]">
                          Tip for the team
                          {cartSummary.tipCents > 0
                            ? ` (${formatCents(cartSummary.tipCents)})`
                            : ''}
                        </span>
                        <button
                          type="button"
                          aria-expanded={tipExpanded}
                          onClick={() => setTipExpanded((prev) => !prev)}
                          className="text-[13px] font-medium text-[var(--brand)] cursor-pointer min-h-[34px] px-2"
                        >
                          {tipExpanded ? 'Hide' : 'Add a tip'}
                        </button>
                      </div>

                      {tipExpanded && (
                        <>
                          <div className="grid grid-cols-5 gap-2">
                            {(['0', '10', '15', '20'] as const).map((pct) => {
                              const isSelected =
                                state.guestSession.tipMode === pct;
                              return (
                                <button
                                  key={pct}
                                  type="button"
                                  onClick={() => {
                                    setCustomTipDollars('');
                                    api.setGuestCheckoutPrefs({
                                      tipMode: pct,
                                      customTipCents: 0,
                                    });
                                  }}
                                  className={`min-h-[44px] rounded-[14px] text-[13px] font-medium cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                                      : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                                  }`}
                                >
                                  {pct === '0' ? 'None' : `${pct}%`}
                                </button>
                              );
                            })}
                            <button
                              type="button"
                              onClick={() =>
                                api.setGuestCheckoutPrefs({ tipMode: 'CUSTOM' })
                              }
                              className={`min-h-[44px] rounded-[14px] text-[13px] font-medium cursor-pointer transition-colors ${
                                state.guestSession.tipMode === 'CUSTOM'
                                  ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                                  : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                              }`}
                            >
                              Custom
                            </button>
                          </div>
                          {state.guestSession.tipMode === 'CUSTOM' && (
                            <Field
                              label="Custom tip ($ USD)"
                              type="number"
                              step="0.50"
                              placeholder="2.00"
                              value={customTipDollars}
                              onChange={(e) => {
                                setCustomTipDollars(e.target.value);
                                const cents = Math.max(
                                  0,
                                  Math.round(
                                    (parseFloat(e.target.value) || 0) * 100
                                  )
                                );
                                api.setGuestCheckoutPrefs({
                                  tipMode: 'CUSTOM',
                                  customTipCents: cents,
                                });
                              }}
                            />
                          )}
                        </>
                      )}
                    </div>

                    {/* Payment Choice: Pay now vs Pay at the counter */}
                    <div className="space-y-2.5 pt-4 border-t border-[var(--line)]">
                      <span className="font-display font-semibold text-[15px] text-[var(--ink)] block">
                        How would you like to pay?
                      </span>
                      <div className="grid grid-cols-1 gap-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            api.setGuestCheckoutPrefs({
                              paymentChoice: 'PAY_NOW',
                            })
                          }
                          className={`min-h-[56px] p-4 rounded-[14px] text-left flex items-center justify-between cursor-pointer transition-colors ${
                            state.guestSession.paymentChoice === 'PAY_NOW'
                              ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                              : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                          }`}
                        >
                          <div>
                            <div className="font-medium text-[14px]">
                              Pay now (simulated card or wallet)
                            </div>
                            <div className="text-[13px] text-[var(--muted)]">
                              Instant simulated receipt · Nothing is charged
                            </div>
                          </div>
                          {state.guestSession.paymentChoice === 'PAY_NOW' && (
                            <span className="text-[13px] font-medium text-[var(--brand)]">
                              Selected
                            </span>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            api.setGuestCheckoutPrefs({
                              paymentChoice: 'PAY_AT_COUNTER',
                            })
                          }
                          className={`min-h-[56px] p-4 rounded-[14px] text-left flex items-center justify-between cursor-pointer transition-colors ${
                            state.guestSession.paymentChoice ===
                            'PAY_AT_COUNTER'
                              ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                              : 'bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                          }`}
                        >
                          <div>
                            <div className="font-medium text-[14px]">
                              Pay at the counter
                            </div>
                            <div className="text-[13px] text-[var(--muted)]">
                              Send order to bar now, settle with cashier later
                            </div>
                          </div>
                          {state.guestSession.paymentChoice ===
                            'PAY_AT_COUNTER' && (
                            <span className="text-[13px] font-medium text-[var(--brand)]">
                              Selected
                            </span>
                          )}
                        </button>
                      </div>

                      {state.guestSession.paymentChoice === 'PAY_NOW' && (
                        <label className="flex items-center gap-2 pt-2 text-[13px] text-[var(--ink-2)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={simulateDecline}
                            onChange={(e) =>
                              setSimulateDecline(e.target.checked)
                            }
                            className="rounded border-[var(--line)]"
                          />
                          <span>
                            Simulate payment decline (for testing retry flow)
                          </span>
                        </label>
                      )}
                    </div>

                    {/* Totals Summary */}
                    <div className="pt-4 border-t border-[var(--line)] space-y-1.5 text-[14px]">
                      <div className="flex justify-between text-[var(--ink-2)]">
                        <span>Subtotal</span>
                        <span className="tabular-nums">
                          {formatCents(cartSummary.subtotalCents)}
                        </span>
                      </div>
                      <div className="flex justify-between text-[var(--ink-2)]">
                        <span>Tax (8%)</span>
                        <span className="tabular-nums">
                          {formatCents(cartSummary.taxCents)}
                        </span>
                      </div>
                      <div className="flex justify-between text-[var(--ink-2)]">
                        <span>Tip</span>
                        <span className="tabular-nums">
                          {formatCents(cartSummary.tipCents)}
                        </span>
                      </div>
                      <div className="flex justify-between font-display font-semibold text-lg text-[var(--ink)] pt-2 border-t border-[var(--line)]">
                        <span>Total</span>
                        <span className="tabular-nums">
                          {formatCents(cartSummary.totalCents)}
                        </span>
                      </div>
                    </div>
                  </section>

                  {/* Checkout Error / Anti-Spam Alert */}
                  {(checkoutError || !cartSummary.antiSpam.allowed) && (
                    <div
                      role="alert"
                      className="p-4 rounded-[20px] bg-[var(--raised)] alba-e1 text-[13px] font-medium text-[var(--danger)] space-y-1"
                    >
                      <div>
                        {checkoutError || cartSummary.antiSpam.message}
                      </div>
                      {!cartSummary.antiSpam.allowed &&
                        state.guestSession.paymentChoice ===
                          'PAY_AT_COUNTER' && (
                          <div className="text-[var(--ink-2)]">
                            Tip: Switch to “Pay now” above or ask the cashier to
                            collect payment on your open check.
                          </div>
                        )}
                    </div>
                  )}

                  {/* Idempotent Place Order Button */}
                  <Button
                    variant="primary"
                    size="touch"
                    disabled={
                      isProcessingOrder ||
                      cartSummary.hasFlaggedLines ||
                      !cartSummary.antiSpam.allowed
                    }
                    onClick={async () => {
                      setCheckoutError(null);
                      const isPayNow =
                        state.guestSession.paymentChoice === 'PAY_NOW';

                      if (isPayNow) {
                        setIsProcessingOrder(true);
                        await new Promise((r) => setTimeout(r, 450));
                      }

                      const res = await api.placeCustomerOrder({
                        type: isTakeawayMode ? 'TAKE_AWAY' : 'DINE_IN',
                        tableId: isTakeawayMode ? undefined : resolvedTable?.id,
                        customerName: state.guestSession.customerName,
                        customerPhone: state.guestSession.customerPhone,
                        pickupSlotId: isTakeawayMode
                          ? state.guestSession.selectedPickupSlotId
                          : undefined,
                        tipCents: cartSummary.tipCents,
                        payImmediately: isPayNow,
                        paymentChoice: state.guestSession.paymentChoice,
                        paymentMethod: 'CARD',
                        simulateDecline: isPayNow && simulateDecline,
                        submissionKey: idempotencySeed,
                      });

                      setIsProcessingOrder(false);

                      if (!res.ok || !res.data) {
                        setCheckoutError(
                          res.error || 'Could not place order. Please retry.'
                        );
                        setIdempotencySeed(`qr-sub-${Date.now()}`);
                        return;
                      }

                      if (isPayNow) {
                        setReceiptPaidSnapshot({
                          orderNumber: res.data.orderNumber,
                          amountPaidCents: cartSummary.totalCents,
                          method: 'Simulated Card',
                          paidAt: state.now,
                        });
                      }

                      goToOrder(res.data.id);
                    }}
                    data-tour="guest-place-order"
                    className="w-full min-h-[60px] text-base"
                  >
                    {isProcessingOrder
                      ? 'Authorizing simulated payment…'
                      : state.guestSession.paymentChoice === 'PAY_NOW'
                      ? `Place order & pay ${formatCents(cartSummary.totalCents)}`
                      : `Place order (${formatCents(
                          cartSummary.totalCents
                        )} · Pay at counter)`}
                  </Button>
                </>
              )}
            </div>
          )}

        {/* ====================================================================
            7. LIVE ORDER STATUS AND OPEN TABLE CHECK (#/t/:tableId/order/:id)
        ==================================================================== */}
        {(isTakeawayMode || tokenResolution.valid) &&
          activeView === 'order' && (
            <div
              className="space-y-6"
              data-explain="customer-live-status-and-check"
              data-tour="guest-status-tracker"
            >
              {!orderProgress ? (
                <EmptyState
                  title="Order not found"
                  description="Start a new order from the menu."
                  actionLabel="Go to menu"
                  onAction={goToMenu}
                />
              ) : (
                (() => {
                  const {
                    order,
                    totals,
                    waitEst: orderWait,
                    statusSummary,
                    canCallStaff,
                    staffCooldownRemainingSeconds,
                  } = orderProgress;

                  const formatTimeShort = (ms?: number) =>
                    ms ? new Date(ms).toISOString().slice(11, 16) : null;

                  const steps = [
                    {
                      idx: 0,
                      label: 'Received',
                      ts: formatTimeShort(order.sentAt || order.createdAt),
                    },
                    {
                      idx: 1,
                      label: 'Preparing',
                      ts: formatTimeShort(order.preparingAt),
                    },
                    {
                      idx: 2,
                      label: 'Ready',
                      ts: formatTimeShort(order.readyAt),
                    },
                    {
                      idx: 3,
                      label: 'Served',
                      ts: formatTimeShort(order.servedAt || order.closedAt),
                    },
                  ];

                  const isMergedCheck = Boolean(
                    (order.mergedFromIds && order.mergedFromIds.length > 0) ||
                      order.lines.some((l) => l.addedByGuest)
                  );

                  // Progress percentage for the 6px rounded progress bar
                  const progressPct =
                    statusSummary.stepIndex === 0
                      ? 25
                      : statusSummary.stepIndex === 1
                      ? 60
                      : statusSummary.stepIndex === 2
                      ? 90
                      : 100;

                  return (
                    <>
                      {/* Merged check banner when new items attached to existing table check */}
                      {isMergedCheck && (
                        <div className="p-4 rounded-[20px] bg-[var(--brand-soft)] flex items-center justify-between gap-2">
                          <Marker
                            kind="available"
                            label="Added to your table's check"
                          />
                          <span className="text-[13px] font-medium text-[var(--ink-2)]">
                            Combined on Check <span className="font-mono">#{order.orderNumber}</span>
                          </span>
                        </div>
                      )}

                      {/* Big Ready Card when order reaches Ready */}
                      {statusSummary.stepIndex >= 2 && (
                        <div className="p-6 rounded-[28px] bg-[var(--brand-soft)] alba-e2 space-y-2">
                          <Marker kind="ready" label="Ready" />
                          <h2 className="font-display font-semibold text-2xl text-[var(--ink)]">
                            {statusSummary.headline}
                          </h2>
                          <p className="text-[15px] text-[var(--ink-2)]">
                            {statusSummary.detailLine}
                          </p>
                        </div>
                      )}

                      {/* Status Hero Card with 6px thick rounded progress bar */}
                      <section
                        aria-label="Live order progress"
                        className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[13px] text-[var(--muted)]">
                              {order.type === 'DINE_IN'
                                ? resolvedTable?.label || 'Table check'
                                : `Take Away${
                                    order.pickupSlotLabel
                                      ? ` · Pickup ${order.pickupSlotLabel}`
                                      : ''
                                  }`}
                            </span>
                            <h1 className="font-mono font-semibold text-3xl text-[var(--ink)]">
                              Order #{order.orderNumber}
                            </h1>
                          </div>
                          <Marker
                            kind={
                              statusSummary.stepIndex >= 2
                                ? 'ready'
                                : statusSummary.stepIndex === 1
                                ? 'in-progress'
                                : 'available'
                            }
                            label={
                              steps[statusSummary.stepIndex]?.label ||
                              order.status
                            }
                          />
                        </div>

                        {/* Single soft progress bar (6px thick, rounded, --brand fill on --surface-2) */}
                        <div className="space-y-2.5">
                          <div
                            role="progressbar"
                            aria-valuenow={progressPct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            className="w-full h-[6px] rounded-full bg-[var(--surface-2)] overflow-hidden"
                          >
                            <div
                              className="h-full rounded-full bg-[var(--brand)] transition-all duration-500"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>

                          <div className="grid grid-cols-4 gap-1 text-[13px]">
                            {steps.map((st) => {
                              const reached = statusSummary.stepIndex >= st.idx;
                              const isCurrent =
                                statusSummary.stepIndex === st.idx;
                              return (
                                <div
                                  key={st.label}
                                  className={`${
                                    isCurrent
                                      ? 'font-semibold text-[var(--ink)]'
                                      : reached
                                      ? 'font-medium text-[var(--ink-2)]'
                                      : 'text-[var(--muted)]'
                                  }`}
                                >
                                  <div>{st.label}</div>
                                  {st.ts && (
                                    <div className="font-mono text-[13px] text-[var(--muted)]">
                                      {st.ts}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Calm one-sentence status + Live Wait Estimate */}
                        <div className="p-4 rounded-[20px] bg-[var(--surface)] space-y-1.5">
                          {statusSummary.stepIndex < 2 && (
                            <div className="flex items-baseline justify-between">
                              <span className="text-[13px] text-[var(--ink-2)]">
                                Estimated ready time
                              </span>
                              <span className="font-display font-semibold text-base text-[var(--ink)]">
                                About {orderWait.formattedRange}
                              </span>
                            </div>
                          )}

                          <p className="text-[15px] font-medium text-[var(--ink)]">
                            {statusSummary.detailLine}
                          </p>

                          {statusSummary.partialStationNotice && (
                            <div className="pt-1">
                              <Marker
                                kind="in-progress"
                                label={statusSummary.partialStationNotice}
                              />
                            </div>
                          )}
                        </div>

                        {/* Barista Remake / Milk Substitution Note */}
                        {statusSummary.staffRemakeNotes.length > 0 && (
                          <div className="p-4 rounded-[20px] bg-[var(--brand-soft)] space-y-1">
                            <span className="text-[13px] font-semibold text-[var(--brand)] block">
                              Update from your barista:
                            </span>
                            {statusSummary.staffRemakeNotes.map((note, idx) => (
                              <p
                                key={idx}
                                className="text-[14px] text-[var(--ink)]"
                              >
                                {note}
                              </p>
                            ))}
                          </div>
                        )}
                      </section>

                      {/* Simulated Receipt Banner */}
                      {(receiptPaidSnapshot ||
                        (totals.remainingDueCents === 0 &&
                          totals.totalCents > 0)) && (
                        <section
                          aria-label="Simulated receipt"
                          className="rounded-[20px] bg-[var(--raised)] alba-e1 p-5 space-y-1.5 text-[14px]"
                        >
                          <div className="flex items-center justify-between">
                            <Marker
                              kind="ready"
                              label="Paid · Simulated receipt"
                            />
                            <span className="text-[13px] text-[var(--muted)]">
                              Nothing is charged
                            </span>
                          </div>
                          <p className="text-[var(--ink-2)]">
                            {state.config.brandName} · Check{' '}
                            <span className="font-mono font-semibold">
                              #{order.orderNumber}
                            </span>{' '}
                            paid in full ({formatCents(totals.totalCents)}).
                          </p>
                        </section>
                      )}

                      {/* Order & Table Check Details (collapsed by default) */}
                      <section
                        aria-label="Table check details"
                        className="rounded-[28px] bg-[var(--raised)] alba-e1 p-6 space-y-4"
                      >
                        <button
                          type="button"
                          aria-expanded={checkDetailsOpen}
                          onClick={() => setCheckDetailsOpen((prev) => !prev)}
                          className="w-full flex items-center justify-between gap-2 text-left cursor-pointer min-h-[44px]"
                        >
                          <div>
                            <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                              Order & check details
                            </h2>
                            <span className="text-[13px] text-[var(--muted)]">
                              {order.lines.filter((l) => l.status !== 'REMOVED').length}{' '}
                              item(s) · {formatCents(totals.totalCents)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5">
                            {totals.remainingDueCents === 0 &&
                            totals.totalCents > 0 ? (
                              <Marker kind="available" label="Paid in full" />
                            ) : (
                              <Marker
                                kind="low"
                                label={`Due ${formatCents(
                                  totals.remainingDueCents
                                )}`}
                              />
                            )}
                            <span className="text-[13px] font-medium text-[var(--brand)]">
                              {checkDetailsOpen ? 'Hide' : 'View'}
                            </span>
                          </div>
                        </button>

                        {checkDetailsOpen && (
                          <>
                            <div className="divide-y divide-[var(--line)] pt-2 border-t border-[var(--line)]">
                              {order.lines.map((line) => {
                                const isCancelled = line.status === 'REMOVED';
                                return (
                                  <div
                                    key={line.id}
                                    className="py-3 flex items-start justify-between gap-3"
                                  >
                                    <div className="space-y-0.5">
                                      <div
                                        className={`font-display font-semibold text-[15px] ${
                                          isCancelled
                                            ? 'line-through text-[var(--muted)]'
                                            : 'text-[var(--ink)]'
                                        }`}
                                      >
                                        {line.qty}× {line.snapshotName}
                                      </div>
                                      {line.selectedOptions.length > 0 && (
                                        <div className="text-[13px] text-[var(--ink-2)]">
                                          {line.selectedOptions
                                            .map((o) => o.name)
                                            .join(' · ')}
                                        </div>
                                      )}
                                      {line.addedByGuest && !isCancelled && (
                                        <span className="text-[13px] text-[var(--brand)] font-medium">
                                          Added from your phone
                                        </span>
                                      )}
                                  {isCancelled && (
                                    <div className="text-[13px] font-medium text-[var(--danger)]">
                                      Cancelled by staff
                                      {line.removedReason
                                        ? ` (${line.removedReason})`
                                        : ''}
                                    </div>
                                  )}
                                  {line.remakeReason && (
                                    <div className="text-[13px] font-medium text-[var(--brand)]">
                                      Remade: {line.remakeReason}
                                    </div>
                                  )}
                                </div>

                                <span
                                  className={`text-[15px] tabular-nums ${
                                    isCancelled
                                      ? 'line-through text-[var(--muted)]'
                                      : 'font-display font-semibold text-[var(--ink)]'
                                  }`}
                                >
                                  {formatCents(line.unitPriceCents * line.qty)}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        <div className="pt-3 border-t border-[var(--line)] space-y-1.5 text-[14px]">
                          <div className="flex justify-between text-[var(--ink-2)]">
                            <span>Subtotal</span>
                            <span className="tabular-nums">
                              {formatCents(totals.subtotalCents)}
                            </span>
                          </div>
                          <div className="flex justify-between text-[var(--ink-2)]">
                            <span>Tax (8%)</span>
                            <span className="tabular-nums">
                              {formatCents(totals.taxCents)}
                            </span>
                          </div>
                          {totals.tipCents > 0 && (
                            <div className="flex justify-between text-[var(--ink-2)]">
                              <span>Tip</span>
                              <span className="tabular-nums">
                                {formatCents(totals.tipCents)}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between font-display font-semibold text-lg text-[var(--ink)] pt-1.5 border-t border-[var(--line)]">
                            <span>Total</span>
                            <span className="tabular-nums">{formatCents(totals.totalCents)}</span>
                          </div>
                          {totals.paidPrincipalCents > 0 &&
                            totals.remainingDueCents > 0 && (
                              <div className="flex justify-between text-[var(--ok)] font-medium">
                                <span>Already paid</span>
                                <span className="tabular-nums">
                                  -{formatCents(totals.paidPrincipalCents)}
                                </span>
                              </div>
                            )}
                        </div>

                        {/* Pay Remaining Balance Control */}
                        {totals.remainingDueCents > 0 &&
                          order.status !== 'VOIDED' && (
                            <div className="pt-4 border-t border-[var(--line)] space-y-3.5">
                              <div className="flex items-center justify-between">
                                <span className="text-[14px] font-medium text-[var(--ink)]">
                                  Settle remaining balance on your phone
                                </span>
                                <div className="flex gap-1.5">
                                  {(['CARD', 'WALLET'] as const).map((m) => (
                                    <button
                                      key={m}
                                      type="button"
                                      onClick={() => setBalancePayMethod(m)}
                                      className={`px-3 py-1.5 rounded-full text-[13px] font-medium cursor-pointer transition-colors ${
                                        balancePayMethod === m
                                          ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                                          : 'bg-[var(--surface-2)] text-[var(--ink)]'
                                      }`}
                                    >
                                      {m === 'CARD' ? 'Card' : 'Wallet'}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              <label className="flex items-center gap-2 text-[13px] text-[var(--ink-2)] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={balanceSimulateDecline}
                                  onChange={(e) =>
                                    setBalanceSimulateDecline(e.target.checked)
                                  }
                                />
                                <span>Simulate decline</span>
                              </label>

                              {balanceError && (
                                <p
                                  role="alert"
                                  className="text-[13px] font-medium text-[var(--danger)]"
                                >
                                  {balanceError}
                                </p>
                              )}

                                <Button
                                  variant="primary"
                                  size="touch"
                                  disabled={isPayingBalance}
                                  onClick={async () => {
                                    setBalanceError(null);
                                    setIsPayingBalance(true);
                                    await new Promise((r) =>
                                      setTimeout(r, 400)
                                    );
                                    const res = await api.payCheckBalance({
                                      orderId: order.id,
                                      tableId: order.tableId,
                                      method: balancePayMethod,
                                      tipCents: 0,
                                      idempotencyKey: `bal-${order.id}-${Date.now()}`,
                                      simulateDecline: balanceSimulateDecline,
                                    });
                                    setIsPayingBalance(false);
                                    if (!res.ok) {
                                      setBalanceError(
                                        res.error || 'Payment declined.'
                                      );
                                      return;
                                    }
                                    setReceiptPaidSnapshot({
                                      orderNumber: order.orderNumber,
                                      amountPaidCents: totals.remainingDueCents,
                                      method: `Simulated ${balancePayMethod}`,
                                      paidAt: state.now,
                                    });
                                    setToast({
                                      id: `paid-bal-${Date.now()}`,
                                      message:
                                        'Check paid in full · Simulated receipt generated.',
                                    });
                                  }}
                                  className="w-full min-h-[56px] text-base"
                                >
                                  {isPayingBalance
                                    ? 'Processing…'
                                    : `Pay the remaining balance · ${formatCents(
                                        totals.remainingDueCents
                                      )}`}
                                </Button>
                              </div>
                            )}
                          </>
                        )}
                      </section>

                      {/* Guest Actions: Add more to this table, Call a team member, Reorder */}
                      <section className="space-y-3">
                        <Button
                          variant="secondary"
                          size="touch"
                          onClick={goToMenu}
                          className="w-full"
                        >
                          {isTakeawayMode
                            ? '+ Order something else'
                            : '+ Add more to this table'}
                        </Button>

                        <div className="grid grid-cols-2 gap-3">
                          {!isTakeawayMode && resolvedTable && (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={!canCallStaff}
                              onClick={async () => {
                                const res = await api.requestStaff(
                                  resolvedTable.id,
                                  'Assistance requested from table QR'
                                );
                                if (res.ok) {
                                  setToast({
                                    id: `staff-${Date.now()}`,
                                    message: `Team member notified for ${resolvedTable.label}.`,
                                  });
                                } else {
                                  setToast({
                                    id: `staff-wait-${Date.now()}`,
                                    message:
                                      res.error ||
                                      'A team member is already on the way.',
                                  });
                                }
                              }}
                              className="bg-[var(--raised)] alba-e1"
                            >
                              {canCallStaff
                                ? 'Call a team member'
                                : `Team notified (${staffCooldownRemainingSeconds}s)`}
                            </Button>
                          )}

                          {(order.status === 'SERVED' ||
                            order.status === 'CLOSED' ||
                            order.status === 'READY') && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={async () => {
                                const res = await api.reorderFromSession(
                                  order.id
                                );
                                if (res.ok) {
                                  setToast({
                                    id: `reord-${Date.now()}`,
                                    message:
                                      'Items loaded into your cart for reorder.',
                                  });
                                  goToCart();
                                }
                              }}
                              className="bg-[var(--raised)] alba-e1"
                            >
                              Reorder these items
                            </Button>
                          )}
                        </div>
                      </section>
                    </>
                  );
                })()
              )}
            </div>
          )}
      </div>

      {/* ======================================================================
          STICKY BOTTOM CART BAR (Raised 999px-radius pill with backdrop-blur-md)
      ====================================================================== */}
      {cartSummary.totalItemCount > 0 &&
        (activeView === 'menu' || activeView === 'landing') && (
          <div className="fixed bottom-4 inset-x-0 z-30 px-4 pointer-events-none">
            <div className="max-w-[480px] mx-auto pointer-events-auto">
              <button
                type="button"
                onClick={goToCart}
                className="w-full min-h-[60px] px-6 py-3 rounded-full bg-[var(--brand)]/95 backdrop-blur-md text-[var(--brand-ink)] font-display font-semibold text-base flex items-center justify-between alba-e3 cursor-pointer transition-transform active:scale-[0.99]"
              >
                <span className="flex items-center gap-2.5">
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--brand-ink)]/20 text-[13px] font-medium">
                    {cartSummary.totalItemCount}
                  </span>
                  <span>View order</span>
                  <span className="text-[13px] font-normal opacity-85">
                    · ~{waitEst.formattedRange}
                  </span>
                </span>
                <span className="tabular-nums">
                  {formatCents(
                    cartSummary.subtotalCents + cartSummary.taxCents
                  )}
                </span>
              </button>
            </div>
          </div>
        )}

      <Sheet
        open={dietarySheetOpen}
        onClose={() => setDietarySheetOpen(false)}
        title="Dietary & allergen filters"
        subtitle="Hide menu items that contain selected allergens"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2.5">
            {EXCLUDABLE_ALLERGENS.map((alg) => {
              const isExcluded =
                state.guestSession.excludedAllergens.includes(alg);
              return (
                <button
                  key={alg}
                  type="button"
                  aria-pressed={isExcluded}
                  onClick={() => {
                    const next = isExcluded
                      ? state.guestSession.excludedAllergens.filter(
                          (a) => a !== alg
                        )
                      : [...state.guestSession.excludedAllergens, alg];
                    api.setGuestExcludedAllergens(next);
                  }}
                  className={`min-h-[44px] px-4 py-2 rounded-full text-[14px] font-medium cursor-pointer transition-colors ${
                    isExcluded
                      ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)]'
                      : 'bg-[var(--surface-2)] text-[var(--ink)] hover:bg-[var(--raised)]'
                  }`}
                >
                  {isExcluded ? `✓ No ${alg}` : `Hide ${alg}`}
                </button>
              );
            })}
          </div>

          {hiddenByAllergenCount > 0 && (
            <p className="text-[14px] text-[var(--brand)] font-medium">
              Hiding {hiddenByAllergenCount} item(s) from your menu.
            </p>
          )}

          <div className="flex items-center justify-between gap-3 pt-2">
            <Button
              variant="secondary"
              onClick={() => api.setGuestExcludedAllergens([])}
            >
              Show all items
            </Button>
            <Button variant="primary" onClick={() => setDietarySheetOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      </Sheet>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </SurfaceShell>
  );
};
