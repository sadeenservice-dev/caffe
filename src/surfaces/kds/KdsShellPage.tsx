import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Field } from '../../components/Field';
import { Marker } from '../../components/Marker';
import { Sheet } from '../../components/Sheet';
import { Stepper } from '../../components/Stepper';
import { SurfaceShell } from '../../components/SurfaceShell';
import { Timer } from '../../components/Timer';
import { Toast, ToastItem } from '../../components/Toast';
import { api, selectors, useAlbaState } from '../../data/api';
import {
  IngredientId,
  ModifierOptionId,
  StationCode,
  Ticket,
} from '../../domain/types';

export interface KdsShellPageProps {
  stationFilter: 'ALL' | StationCode | 'READY';
}

const REMAKE_REASONS = [
  'Wrong milk / recipe',
  'Spilled / dropped',
  'Shot / temp off',
  'Guest changed mind',
  'Out of ingredient',
];

const PROBLEM_KINDS = [
  'Need clarification from guest',
  'Waiting on fresh batch',
  'Equipment / grinder check',
  'Allergy cross-check',
];

const MILK_SUBSTITUTIONS: { optionId: ModifierOptionId; label: string }[] = [
  { optionId: 'opt-milk-whole', label: 'Whole milk' },
  { optionId: 'opt-milk-almond', label: 'Almond milk' },
  { optionId: 'opt-milk-oat', label: 'Oat milk' },
];

export const KdsShellPage: React.FC<KdsShellPageProps> = ({
  stationFilter,
}) => {
  const state = useAlbaState();
  const navigate = useNavigate();
  const location = useLocation();

  const isCallBoardDisplay =
    stationFilter === 'READY' &&
    new URLSearchParams(location.search).has('display');

  const [compactMode, setCompactMode] = useState(false);
  const [displaySettingsOpen, setDisplaySettingsOpen] = useState(false);
  const [soundAlertsEnabled, setSoundAlertsEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('alba_kds_sound_v1') !== 'false';
    } catch {
      return true;
    }
  });
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [toast, setToast] = useState<ToastItem | null>(null);

  // Ticket secondary action / remake / waste sheet state
  const [activeActionTicketId, setActiveActionTicketId] = useState<
    string | null
  >(null);
  const [selectedRemakeLineId, setSelectedRemakeLineId] = useState<
    string | null
  >(null);
  const [remakeReason, setRemakeReason] = useState<string>(REMAKE_REASONS[0]);
  const [remakeSubstituteOptionId, setRemakeSubstituteOptionId] = useState<
    ModifierOptionId | ''
  >('');
  const [problemKind, setProblemKind] = useState<string>(PROBLEM_KINDS[0]);
  const [problemNote, setProblemNote] = useState<string>('');
  const [wasteIngredientId, setWasteIngredientId] =
    useState<string>('ing-oat-milk');
  const [wasteQty, setWasteQty] = useState<string>('220');
  const [wasteReason, setWasteReason] = useState<string>(
    'Spilled pitcher during steaming'
  );

  const kdsNavItems = [
    { label: 'All stations', to: '/kds' },
    { label: 'Bar station', to: '/kds/bar' },
    { label: 'Kitchen station', to: '/kds/kitchen' },
    { label: 'Ready & handoff', to: '/kds/ready' },
    { label: 'Cashier POS', to: '/pos' },
  ];

  // Derived selectors (zero page-level business math)
  const stationCounts = useMemo(
    () => selectors.selectStationSummaries(state),
    [state]
  );
  const waitEst = useMemo(
    () => selectors.selectLiveWaitEstimate(state, false),
    [state]
  );
  const rushState = useMemo(() => selectors.selectRushState(state), [state]);
  const pauseSuggestions = useMemo(
    () => selectors.selectPauseSuggestions(state),
    [state]
  );
  const pausedProducts = useMemo(
    () =>
      state.products.filter(
        (p) => Boolean(p.pausedUntil && p.pausedUntil > state.now)
      ),
    [state.products, state.now]
  );
  const baristasOnDuty = stationCounts.baristasOnDuty;
  const avgPrepSeconds = stationCounts.averagePrepSecondsToday;

  const readyBoardOrders = useMemo(
    () => selectors.selectReadyListWithWaitingTimes(state),
    [state]
  );
  const callBoardData = useMemo(
    () => selectors.selectCallBoardData(state),
    [state]
  );

  const recentlyRecalledTickets = useMemo(
    () =>
      state.tickets
        .filter((t) => t.status === 'DONE' && Boolean(t.doneAt))
        .sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)),
    [state.tickets]
  );

  const prioritizedQueue = useMemo(() => {
    if (stationFilter === 'READY') return [];
    const filterArg: 'ALL' | 'BAR' | 'KITCHEN' =
      stationFilter === 'BAR' || stationFilter === 'KITCHEN'
        ? stationFilter
        : 'ALL';
    return selectors.selectTicketQueue(state, filterArg);
  }, [state, stationFilter]);

  useEffect(() => {
    if (prioritizedQueue.length === 0) {
      setFocusedIndex(0);
    } else if (focusedIndex >= prioritizedQueue.length) {
      setFocusedIndex(prioritizedQueue.length - 1);
    }
  }, [prioritizedQueue.length, focusedIndex]);

  const activeActionItem = useMemo(
    () =>
      prioritizedQueue.find(
        (item) => item.ticket.id === activeActionTicketId
      ) || null,
    [prioritizedQueue, activeActionTicketId]
  );

  // Single-tap primary transition on a ticket
  const handlePrimaryTicketTransition = useCallback(
    async (ticket: Ticket) => {
      if (ticket.status === 'NEW') {
        const res = await api.startTicket(ticket.id);
        if (res.ok) {
          setToast({
            id: `start-${ticket.id}-${Date.now()}`,
            message: `Started #${ticket.orderNumber} (${ticket.station}) · Preparing now.`,
          });
        }
      } else if (ticket.status === 'IN_PROGRESS') {
        const res = await api.completeTicket(ticket.id);
        if (res.ok) {
          setToast({
            id: `done-${ticket.id}-${Date.now()}`,
            message: `Marked #${ticket.orderNumber} (${ticket.station}) done · Order updates live.`,
            undoLabel: 'Undo recall',
            onUndo: () => {
              api.undoTicketAction(ticket.id);
            },
          });
        }
      }
    },
    []
  );

  // Keyboard shortcuts for KDS
  useEffect(() => {
    if (isCallBoardDisplay) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (activeActionTicketId) return;

      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        if (prioritizedQueue.length > 0) {
          e.preventDefault();
          setFocusedIndex((prev) => (prev + 1) % prioritizedQueue.length);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        if (prioritizedQueue.length > 0) {
          e.preventDefault();
          setFocusedIndex(
            (prev) =>
              (prev - 1 + prioritizedQueue.length) % prioritizedQueue.length
          );
        }
      } else if (e.key === ' ' || e.key === 'Enter') {
        if (stationFilter !== 'READY' && prioritizedQueue[focusedIndex]) {
          e.preventDefault();
          handlePrimaryTicketTransition(prioritizedQueue[focusedIndex].ticket);
        }
      } else if (e.key.toLowerCase() === 'r') {
        if (stationFilter !== 'READY' && prioritizedQueue[focusedIndex]) {
          e.preventDefault();
          const item = prioritizedQueue[focusedIndex];
          setActiveActionTicketId(item.ticket.id);
          setSelectedRemakeLineId(item.lineViews[0]?.line.id || null);
        }
      } else if (e.key.toLowerCase() === 'u') {
        if (recentlyRecalledTickets.length > 0) {
          e.preventDefault();
          const latest = recentlyRecalledTickets[0];
          api.undoTicketAction(latest.id);
          setToast({
            id: `recall-${latest.id}-${Date.now()}`,
            message: `Recalled #${latest.orderNumber} (${latest.station}) back to In progress.`,
          });
        }
      } else if (e.key.toLowerCase() === 's') {
        const focused = prioritizedQueue[focusedIndex];
        if (focused && focused.ticket.modifiedFlag) {
          e.preventDefault();
          api.acknowledgeModification(focused.ticket.id);
          setToast({
            id: `seen-${focused.ticket.id}-${Date.now()}`,
            message: `Marked modification on #${focused.ticket.orderNumber} as seen.`,
          });
        }
      } else if (e.key.toLowerCase() === 'c') {
        e.preventDefault();
        setCompactMode((c) => !c);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isCallBoardDisplay,
    activeActionTicketId,
    prioritizedQueue,
    focusedIndex,
    stationFilter,
    recentlyRecalledTickets,
    handlePrimaryTicketTransition,
  ]);

  const loadStateLabel =
    rushState.level === 'RUSH'
      ? 'Rush'
      : rushState.level === 'BUSY'
      ? 'Busy'
      : 'Calm';

  // ============================================================================
  // CUSTOMER-FACING CALL BOARD DISPLAY (#/kds/ready?display)
  // ============================================================================
  if (isCallBoardDisplay) {
    return (
      <div
        data-theme="dark"
        className="min-h-screen bg-[var(--bg)] text-[var(--ink)] flex flex-col justify-between p-6 sm:p-10 select-none"
        data-explain="kds-call-board-privacy"
      >
        {/* Top Brand + Exit Display Mode */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[var(--line)]">
          <div>
            <h1 className="font-display font-semibold text-2xl sm:text-3xl text-[var(--ink)] tracking-[-0.015em]">
              {state.config.brandName} · Pickup board
            </h1>
            <p className="text-[14px] text-[var(--muted)]">
              Wait estimate: {waitEst.formattedRange} · Please collect at the
              handoff counter when your number appears
            </p>
          </div>

          <button
            type="button"
            onClick={() => navigate('/kds/ready')}
            className="min-h-[44px] px-5 py-2 rounded-full bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)] text-[14px] font-medium cursor-pointer transition-colors"
          >
            Exit display mode
          </button>
        </header>

        {/* Main Two-Zone Call Board */}
        <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-8 py-8 items-stretch">
          {/* Ready Now (8 columns) */}
          <section
            aria-label="Ready for pickup now"
            className="lg:col-span-8 rounded-[28px] bg-[var(--surface)] p-6 sm:p-8 flex flex-col justify-between alba-e2"
          >
            <div className="space-y-6">
              <div className="flex items-center justify-between border-b border-[var(--line)] pb-4">
                <div className="flex items-center gap-3">
                  <span className="h-4 w-4 rounded-full bg-[var(--brand)] inline-block" />
                  <h2 className="font-display font-semibold text-2xl sm:text-3xl text-[var(--brand)]">
                    Ready for pickup
                  </h2>
                </div>
                <span className="text-[15px] font-medium text-[var(--ink-2)]">
                  {callBoardData.readyItems.length} ready now
                </span>
              </div>

              {callBoardData.readyItems.length === 0 ? (
                <div className="py-20 text-center space-y-2">
                  <p className="font-display font-semibold text-2xl text-[var(--ink-2)]">
                    Fresh drinks are on the bar
                  </p>
                  <p className="text-[15px] text-[var(--muted)]">
                    Your order number will appear here the moment it is ready.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {callBoardData.readyItems.map((entry) => (
                    <div
                      key={entry.orderId}
                      className={`p-6 sm:p-7 rounded-[28px] flex flex-col justify-between gap-4 transition-all ${
                        entry.isNewestReady
                          ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-2 ring-[var(--brand)] alba-e2'
                          : 'bg-[var(--raised)] text-[var(--ink)] alba-e1'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span className="font-mono font-semibold text-[56px] sm:text-[72px] leading-none tracking-tight text-[var(--ink)]">
                          #{entry.orderNumber}
                        </span>
                        <span
                          className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium ${
                            entry.isNewestReady
                              ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                              : 'bg-[var(--surface-2)] text-[var(--ink-2)]'
                          }`}
                        >
                          {entry.isNewestReady
                            ? `Just ready · ${entry.tableOrPickupLabel}`
                            : entry.tableOrPickupLabel}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-t border-[var(--line)] pt-3">
                        <span className="font-display font-semibold text-2xl sm:text-3xl truncate text-[var(--ink)]">
                          {entry.firstName || 'Guest order'}
                        </span>
                        <span className="text-[14px] text-[var(--ink-2)]">
                          At handoff counter
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Preparing Now (4 columns) */}
          <section
            aria-label="In preparation"
            className="lg:col-span-4 rounded-[28px] bg-[var(--surface)] p-6 sm:p-8 flex flex-col justify-between alba-e1"
          >
            <div className="space-y-5">
              <div className="flex items-center justify-between border-b border-[var(--line)] pb-4">
                <h2 className="font-display font-semibold text-xl sm:text-2xl text-[var(--ink-2)]">
                  In preparation
                </h2>
                <span className="text-[14px] text-[var(--muted)]">
                  {callBoardData.preparingItems.length} active
                </span>
              </div>

              {callBoardData.preparingItems.length === 0 ? (
                <p className="text-[15px] text-[var(--muted)] py-8">
                  All current orders are complete.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-3.5">
                  {callBoardData.preparingItems.map((item) => (
                    <div
                      key={item.orderId}
                      className="p-4 rounded-[20px] bg-[var(--raised)] flex flex-col justify-between gap-1.5 alba-e1"
                    >
                      <span className="font-mono font-semibold text-[32px] text-[var(--ink)] leading-none">
                        #{item.orderNumber}
                      </span>
                      <span className="text-[14px] text-[var(--ink-2)] truncate">
                        {item.firstName || 'Guest'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-[var(--line)] text-[14px] text-[var(--muted)] flex items-center justify-between">
              <span>Live wait estimate</span>
              <span className="font-display font-semibold text-[var(--ink)]">
                {waitEst.formattedRange}
              </span>
            </div>
          </section>
        </main>
      </div>
    );
  }

  // ============================================================================
  // BARISTA DISPLAY — WARM ESPRESSO PALETTE
  // ============================================================================
  return (
    <SurfaceShell
      surface="kds"
      navItems={kdsNavItems}
      hint="Tap any ticket to start or finish it. Press and hold any item for remake, substitution, or item actions."
    >
      <div className="max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5 select-none">
        {/* ====================================================================
            1. TOP BARISTA STATUS BAR (Station tabs, Wait, Open count, Load, Recall, Display settings)
        ==================================================================== */}
        <section
          aria-label="Barista display status bar"
          data-explain="kds-status-bar"
          className="rounded-[28px] bg-[var(--surface)] p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 alba-e1"
        >
          {/* Station Filter Tabs with Live Counts */}
          <div
            role="tablist"
            aria-label="Station filter"
            className="flex flex-wrap items-center gap-2"
          >
            {(
              [
                {
                  id: 'ALL',
                  label: 'All stations',
                  count: stationCounts.allOpenCount,
                  to: '/kds',
                },
                {
                  id: 'BAR',
                  label: 'Bar',
                  count: stationCounts.barOpenCount,
                  to: '/kds/bar',
                },
                {
                  id: 'KITCHEN',
                  label: 'Kitchen',
                  count: stationCounts.kitchenOpenCount,
                  to: '/kds/kitchen',
                },
                {
                  id: 'READY',
                  label: 'Ready',
                  count: stationCounts.readyOrderCount,
                  to: '/kds/ready',
                },
              ] as const
            ).map((tab) => {
              const active = stationFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  type="button"
                  onClick={() => navigate(tab.to)}
                  className={`min-h-[52px] px-5 py-2.5 rounded-full font-display font-semibold text-[16px] flex items-center gap-2.5 transition-all cursor-pointer ${
                    active
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)] alba-e1'
                      : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[13px] font-semibold tabular-nums ${
                      active
                        ? 'bg-[var(--bg)]/25 text-[var(--brand-ink)]'
                        : 'bg-[var(--raised)] text-[var(--ink)]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Focused Live Metrics + Recall + Display Settings */}
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <div
              data-explain="wait-estimate"
              className="px-4 py-2.5 rounded-[20px] bg-[var(--raised)] flex items-center gap-3.5 alba-e1"
            >
              <div>
                <span className="text-[13px] text-[var(--muted)] block">
                  Wait estimate
                </span>
                <span className="font-display font-semibold text-2xl text-[var(--ink)] tabular-nums">
                  {waitEst.formattedRange}
                </span>
              </div>
              <div className="border-l border-[var(--line)] pl-3.5">
                <Marker
                  kind={
                    rushState.level === 'RUSH'
                      ? 'low'
                      : rushState.level === 'BUSY'
                      ? 'in-progress'
                      : 'ready'
                  }
                  label={loadStateLabel}
                />
              </div>
            </div>

            <div className="px-4 py-2.5 rounded-[20px] bg-[var(--raised)] alba-e1">
              <span className="text-[13px] text-[var(--muted)] block">
                Open tickets
              </span>
              <span className="font-display font-semibold text-2xl text-[var(--ink)] tabular-nums">
                {stationCounts.allOpenCount}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {recentlyRecalledTickets.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const latest = recentlyRecalledTickets[0];
                    api.undoTicketAction(latest.id);
                    setToast({
                      id: `recall-btn-${latest.id}-${Date.now()}`,
                      message: `Recalled #${latest.orderNumber} (${latest.station}) back to In progress.`,
                    });
                  }}
                  className="min-h-[48px] px-4 py-2 rounded-full bg-[var(--surface-2)] text-[var(--warn)] hover:bg-[var(--raised)] text-[14px] font-medium cursor-pointer transition-colors"
                >
                  Recall #{recentlyRecalledTickets[0].orderNumber}
                </button>
              )}

              <Button
                variant="secondary"
                size="md"
                onClick={() => setDisplaySettingsOpen(true)}
                className="min-h-[48px]"
              >
                Display settings ({baristasOnDuty} on duty)
              </Button>
            </div>
          </div>
        </section>

        {/* ====================================================================
            2. RUSH DETECTION & ONE-TAP PAUSE BANNER (Journey D)
        ==================================================================== */}
        {(rushState.level !== 'NORMAL' || pausedProducts.length > 0) && (
          <section
            aria-label="Rush hour load and suggested item pauses"
            data-explain="rush-and-pause-engine"
            className="rounded-[24px] bg-[var(--raised)] ring-1 ring-[var(--warn)]/40 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 alba-e1"
          >
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <Marker
                  kind="low"
                  label={
                    rushState.level !== 'NORMAL'
                      ? `${loadStateLabel} active · Bar queue`
                      : 'Items temporarily paused'
                  }
                />
                <span className="text-[14px] text-[var(--ink-2)]">
                  {rushState.ruleFired}
                </span>
              </div>
              <p className="text-[14px] text-[var(--ink)]">
                {pauseSuggestions.length > 0
                  ? `Suggested high-prep items to pause for 15 minutes (or add a barista on duty above):`
                  : 'Paused items automatically resume when the 15-minute timer expires, or you can resume them now.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {pauseSuggestions.map((sug) => (
                <button
                  key={sug.productId}
                  type="button"
                  data-tour={
                    sug.productId === 'prod-cold-brew'
                      ? 'kds-pause-cold-brew'
                      : undefined
                  }
                  onClick={async () => {
                    await api.acceptPauseSuggestion(sug.productId, 15);
                    setToast({
                      id: `pause-${sug.productId}-${Date.now()}`,
                      message: `Paused ${sug.productName} for 15 min across POS & Guest QR.`,
                    });
                  }}
                  className="min-h-[48px] px-4 py-2 rounded-full bg-[var(--warn)] text-[var(--brand-ink)] text-[14px] font-semibold hover:opacity-95 cursor-pointer transition-opacity"
                >
                  Pause {sug.productName} ({sug.prepSeconds}s) · 15m
                </button>
              ))}

              {pausedProducts.map((product) => {
                const untilMs = product.pausedUntil;
                const minsLeft = untilMs
                  ? Math.max(1, Math.ceil((untilMs - state.now) / 60000))
                  : 0;
                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={async () => {
                      await api.resumeProduct(product.id);
                      setToast({
                        id: `resume-${product.id}-${Date.now()}`,
                        message: `Resumed ${product.name} on POS & Guest QR.`,
                      });
                    }}
                    className="min-h-[48px] px-4 py-2 rounded-full bg-[var(--surface-2)] text-[var(--brand)] ring-1 ring-[var(--brand)]/40 text-[14px] font-medium hover:bg-[var(--brand-soft)] cursor-pointer transition-colors"
                  >
                    Resume {product.name} ({minsLeft}m left)
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* ====================================================================
            3. READY & HANDOFF BOARD VIEW (#/kds/ready)
        ==================================================================== */}
        {stationFilter === 'READY' ? (
          <section
            aria-label="Ready orders and handoff board"
            data-explain="kds-ready-board"
            className="space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] bg-[var(--surface)] p-4 sm:p-5 alba-e1">
              <div className="space-y-1">
                <h1 className="font-display font-semibold text-xl sm:text-2xl text-[var(--ink)]">
                  Ready for pickup & table handoff ({readyBoardOrders.length})
                </h1>
                <p className="text-[14px] text-[var(--ink-2)]">
                  An order appears here only when all its station tickets (Bar
                  and Kitchen) are marked done. Tap Hand off / Served when the
                  guest collects their order.
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <Button
                  variant="secondary"
                  onClick={() => navigate('/kds/ready?display=1')}
                >
                  Open customer call board
                </Button>
              </div>
            </div>

            {readyBoardOrders.length === 0 ? (
              <EmptyState
                title="No orders waiting at handoff"
                description="Complete open tickets on the Bar or Kitchen rails to move orders to Ready."
                actionLabel="View all active stations"
                onAction={() => navigate('/kds')}
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {readyBoardOrders.map((entry) => {
                  const activeLines = entry.order.lines.filter(
                    (l) => l.status !== 'REMOVED'
                  );
                  const destinationLabel =
                    entry.tableLabel ||
                    (entry.order.type === 'DINE_IN' ? 'Table' : 'Takeaway');
                  return (
                    <article
                      key={entry.order.id}
                      className={`rounded-[20px] p-5 flex flex-col justify-between gap-5 transition-all ${
                        entry.isNewestReady
                          ? 'bg-[var(--brand-soft)] ring-2 ring-[var(--brand)] alba-e2'
                          : 'bg-[var(--raised)] alba-e1'
                      }`}
                    >
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] pb-4">
                          <div>
                            <div className="flex items-center gap-2.5">
                              <span className="font-mono font-semibold text-[40px] xl:text-[52px] text-[var(--ink)] leading-none">
                                #{entry.order.orderNumber}
                              </span>
                              {entry.isNewestReady && (
                                <Marker kind="ready" label="Just ready" />
                              )}
                            </div>
                            <div className="font-display font-semibold text-xl text-[var(--ink)] mt-2">
                              {destinationLabel}
                              {entry.firstNameOnly
                                ? ` · ${entry.firstNameOnly}`
                                : ''}
                            </div>
                          </div>

                          <div className="text-right">
                            <span className="text-[13px] text-[var(--muted)] block">
                              Ready wait
                            </span>
                            <Timer
                              startedAtMs={
                                entry.order.readyAt || entry.order.createdAt
                              }
                              nowMs={state.now}
                              className="text-base"
                            />
                          </div>
                        </div>

                        <ul className="space-y-2.5">
                          {activeLines.map((line) => (
                            <li
                              key={line.id}
                              className="flex items-baseline justify-between gap-2 text-[17px]"
                            >
                              <span className="font-display font-semibold text-[var(--ink)]">
                                <span className="font-mono text-[var(--brand)] mr-2">
                                  {line.qty}×
                                </span>
                                {line.snapshotName}
                              </span>
                              <span className="text-[13px] text-[var(--muted)]">
                                {line.station === 'BAR' ? 'Bar' : 'Kitchen'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="pt-3 border-t border-[var(--line)] flex items-center gap-2.5">
                        <Button
                          variant="primary"
                          size="touch"
                          data-tour="kds-ready-handoff"
                          onClick={async () => {
                            await api.markServed(entry.order.id);
                            setToast({
                              id: `served-${entry.order.id}-${Date.now()}`,
                              message: `Order #${entry.order.orderNumber} handed off and marked Served.`,
                            });
                          }}
                          className="w-full min-h-[72px] text-[18px]"
                        >
                          Hand off · Mark served #{entry.order.orderNumber}
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : (
          /* ==================================================================
             4. ACTIVE TICKET RAIL (#/kds, #/kds/bar, #/kds/kitchen)
          ================================================================== */
          <>
            {prioritizedQueue.length === 0 ? (
              <EmptyState
                title={`All caught up on ${
                  stationFilter === 'ALL'
                    ? 'all stations'
                    : stationFilter === 'BAR'
                    ? 'the bar station'
                    : 'the kitchen station'
                }`}
                description="No open tickets in the queue. Send an order from Cashier POS or Guest QR, or trigger the morning rush in the clock bar."
                actionLabel="Open Cashier POS"
                onAction={() => navigate('/pos')}
              />
            ) : compactMode ? (
              /* ==============================================================
                 COMPACT RAIL VIEW (12+ tickets at a glance)
              ============================================================== */
              <section
                aria-label="Compact ticket rail"
                data-explain="kds-ticket-priority"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
              >
                {prioritizedQueue.map((item, idx) => {
                  const { ticket, order, tableLabel, priority, lineViews } =
                    item;
                  const isFocused = idx === focusedIndex;
                  const isOverdue =
                    priority.timerTier === 'LATE' ||
                    priority.timerTier === 'VERY_LATE';
                  const destinationLabel =
                    tableLabel ||
                    (order.type === 'DINE_IN' ? 'Table' : 'Takeaway');

                  return (
                    <article
                      key={ticket.id}
                      onClick={() => setFocusedIndex(idx)}
                      className={`rounded-[20px] p-4 flex flex-col justify-between gap-3.5 transition-all cursor-pointer ${
                        isOverdue
                          ? 'bg-[var(--raised)] ring-2 ring-[var(--danger)] alba-e2'
                          : ticket.status === 'IN_PROGRESS'
                          ? 'bg-[var(--raised)] ring-2 ring-[var(--brand)] alba-e2'
                          : 'bg-[var(--raised)] alba-e1'
                      } ${isFocused ? 'outline-2 outline-[var(--ink)]' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] pb-3">
                        <div className="flex items-baseline gap-2.5">
                          <span className="font-mono font-semibold text-[32px] text-[var(--ink)] leading-none">
                            #{ticket.orderNumber}
                          </span>
                          <span className="text-[14px] font-medium text-[var(--ink-2)] truncate">
                            {destinationLabel}
                          </span>
                        </div>
                        <Timer
                          startedAtMs={ticket.createdAt}
                          nowMs={state.now}
                          warnAfterSeconds={180}
                          dangerAfterSeconds={360}
                        />
                      </div>

                      <ul className="space-y-1.5 text-[15px]">
                        {lineViews.map((lv) => (
                          <li
                            key={lv.line.id}
                            className={`truncate font-display font-semibold ${
                              lv.isCancelled
                                ? 'line-through text-[var(--muted)]'
                                : lv.isCompleted
                                ? 'line-through text-[var(--brand)]'
                                : 'text-[var(--ink)]'
                            }`}
                          >
                            <span className="font-mono text-[var(--brand)] mr-1.5">
                              {lv.line.qty}×
                            </span>
                            {lv.compactSummary}
                          </li>
                        ))}
                      </ul>

                      <Button
                        variant={
                          ticket.status === 'IN_PROGRESS'
                            ? 'primary'
                            : 'secondary'
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePrimaryTicketTransition(ticket);
                        }}
                        className="w-full min-h-[56px] text-[16px]"
                      >
                        {ticket.status === 'NEW'
                          ? `Start #${ticket.orderNumber}`
                          : `Done #${ticket.orderNumber}`}
                      </Button>
                    </article>
                  );
                })}
              </section>
            ) : (
              /* ==============================================================
                 STANDARD WARM ESPRESSO TICKET RAIL (20px cards, 72px targets)
              ============================================================== */
              <div
                role="region"
                aria-label="Barista ticket queue"
                data-explain="kds-ticket-priority"
                className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5 items-start"
              >
                {prioritizedQueue.map((item, idx) => {
                  const {
                    ticket,
                    order,
                    tableLabel,
                    priority,
                    lineViews,
                    linkedStatus,
                    depletedIngredientNotices,
                  } = item;

                  const isFocused = idx === focusedIndex;
                  const isOverdue =
                    priority.timerTier === 'LATE' ||
                    priority.timerTier === 'VERY_LATE';
                  const isWarning = priority.timerTier === 'AGING';

                  const destinationLabel =
                    tableLabel ||
                    (order.type === 'DINE_IN' ? 'Table' : 'Takeaway');

                  const timerShapeLabel = isOverdue
                    ? `Overdue · ${Math.floor(priority.elapsedSeconds / 60)}m ${
                        priority.elapsedSeconds % 60
                      }s`
                    : isWarning
                    ? `3m+ · ${Math.floor(priority.elapsedSeconds / 60)}m ${
                        priority.elapsedSeconds % 60
                      }s`
                    : `On time · ${Math.floor(priority.elapsedSeconds / 60)}m ${
                        priority.elapsedSeconds % 60
                      }s`;

                  const timerMarkerKind = isOverdue
                    ? ('unavailable' as const)
                    : isWarning
                    ? ('low' as const)
                    : ('available' as const);

                  return (
                    <article
                      key={ticket.id}
                      onClick={() => setFocusedIndex(idx)}
                      data-explain="kds-ticket-card"
                      className={`rounded-[20px] bg-[var(--raised)] flex flex-col justify-between overflow-hidden transition-all ${
                        isOverdue
                          ? 'ring-2 ring-[var(--danger)] alba-e2'
                          : ticket.status === 'IN_PROGRESS'
                          ? 'ring-2 ring-[var(--brand)] alba-e2'
                          : 'alba-e1'
                      } ${
                        isFocused
                          ? 'outline-2 outline-offset-2 outline-[var(--ink-2)]'
                          : ''
                      }`}
                    >
                      {/* ======================================================
                          TICKET HEADER: Order # in mono (40px–60px), Destination,
                          Station pill, Elapsed Timer
                      ====================================================== */}
                      <div className="p-5 bg-[var(--surface-2)]/60 border-b border-[var(--line)] flex items-start justify-between gap-3">
                        <div className="space-y-1.5">
                          <div className="flex items-baseline gap-3">
                            <span className="font-mono font-semibold text-[40px] xl:text-[52px] 2xl:text-[60px] text-[var(--ink)] leading-none tracking-tight">
                              #{ticket.orderNumber}
                            </span>
                            <span className="px-3 py-1 rounded-full text-[13px] font-medium bg-[var(--surface)] text-[var(--ink-2)]">
                              {ticket.station === 'BAR' ? 'Bar' : 'Kitchen'}
                            </span>
                          </div>

                          <div className="font-display font-semibold text-lg text-[var(--ink)]">
                            {destinationLabel}
                            {order?.customerName &&
                            !destinationLabel.includes(order.customerName)
                              ? ` · ${order.customerName}`
                              : ''}
                          </div>
                        </div>

                        <div
                          data-explain="kds-ticket-timer"
                          className="text-right flex flex-col items-end gap-2 shrink-0"
                        >
                          <Marker
                            kind={timerMarkerKind}
                            label={timerShapeLabel}
                            className="font-mono"
                          />
                          <Marker
                            kind={
                              ticket.status === 'IN_PROGRESS'
                                ? 'in-progress'
                                : 'new'
                            }
                            label={
                              ticket.status === 'IN_PROGRESS'
                                ? 'In progress'
                                : 'Waiting to start'
                            }
                          />
                        </div>
                      </div>

                      {/* ======================================================
                          MODIFIED / ADDED / REDO BANNER WITH "SEEN" BUTTON
                      ====================================================== */}
                      {ticket.modifiedFlag && (
                        <div
                          data-explain="ticket-modified-warning"
                          className="mx-5 mt-4 p-3.5 rounded-[14px] bg-[var(--danger)]/18 ring-1 ring-[var(--danger)]/35 text-[var(--ink)] flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-[14px] font-semibold text-[var(--danger)]">
                              {ticket.isRedoTicket
                                ? 'Redo ticket · Line replaced'
                                : ticket.isAddedTicket
                                ? 'Added items · Follow-up'
                                : 'Modified by cashier'}
                            </div>
                            <div className="text-[13px] text-[var(--ink-2)] truncate">
                              {ticket.modificationNote ||
                                'Check updated line below'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              api.acknowledgeModification(ticket.id);
                              setToast({
                                id: `seen-${ticket.id}-${Date.now()}`,
                                message: `Marked #${ticket.orderNumber} modification as seen.`,
                              });
                            }}
                            className="min-h-[40px] px-4 py-1.5 rounded-full bg-[var(--raised)] text-[var(--ink)] text-[13px] font-semibold shrink-0 cursor-pointer hover:bg-[var(--surface)] transition-colors"
                          >
                            Seen
                          </button>
                        </div>
                      )}

                      {/* ======================================================
                          NON-BLOCKING DEPLETED INGREDIENT NOTICE ON OPEN TICKET
                      ====================================================== */}
                      {depletedIngredientNotices.length > 0 && (
                        <div className="mx-5 mt-3 p-3 rounded-[14px] bg-[var(--warn)]/15 ring-1 ring-[var(--warn)]/35 text-[13px] text-[var(--warn)] font-medium flex items-center justify-between gap-2">
                          <span>{depletedIngredientNotices.join(' · ')}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveActionTicketId(ticket.id);
                              setSelectedRemakeLineId(
                                lineViews[0]?.line.id || null
                              );
                              setRemakeReason('Out of ingredient');
                              setRemakeSubstituteOptionId('opt-milk-almond');
                            }}
                            className="px-3 py-1 rounded-full bg-[var(--surface)] text-[var(--ink)] text-[13px] font-medium shrink-0 cursor-pointer hover:bg-[var(--surface-2)]"
                          >
                            Substitute
                          </button>
                        </div>
                      )}

                      {/* ======================================================
                          TICKET BODY (Tappable whole body for primary transition)
                      ====================================================== */}
                      <div
                        role="button"
                        tabIndex={0}
                        aria-label={`Tap ticket body to ${
                          ticket.status === 'NEW'
                            ? 'start preparation'
                            : 'mark ticket done'
                        }`}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (longPressTriggeredRef.current) {
                            longPressTriggeredRef.current = false;
                            return;
                          }
                          setFocusedIndex(idx);
                          handlePrimaryTicketTransition(ticket);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handlePrimaryTicketTransition(ticket);
                          }
                        }}
                        className="p-5 divide-y divide-[var(--line)] space-y-4 cursor-pointer hover:bg-[var(--surface-2)]/35 transition-colors"
                      >
                        {lineViews.map((lv) => {
                          const {
                            line,
                            compactSummary,
                            isCompleted,
                            isCancelled,
                          } = lv;

                          return (
                            <div
                              key={line.id}
                              onPointerDown={() => {
                                longPressTriggeredRef.current = false;
                                if (longPressTimerRef.current) {
                                  window.clearTimeout(longPressTimerRef.current);
                                }
                                longPressTimerRef.current = window.setTimeout(
                                  () => {
                                    longPressTriggeredRef.current = true;
                                    setActiveActionTicketId(ticket.id);
                                    setSelectedRemakeLineId(line.id);
                                  },
                                  450
                                );
                              }}
                              onPointerUp={() => {
                                if (longPressTimerRef.current) {
                                  window.clearTimeout(longPressTimerRef.current);
                                  longPressTimerRef.current = null;
                                }
                              }}
                              onPointerLeave={() => {
                                if (longPressTimerRef.current) {
                                  window.clearTimeout(longPressTimerRef.current);
                                  longPressTimerRef.current = null;
                                }
                              }}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                setActiveActionTicketId(ticket.id);
                                setSelectedRemakeLineId(line.id);
                              }}
                              className={`pt-4 first:pt-0 space-y-2.5 ${
                                isCancelled
                                  ? 'opacity-45 line-through'
                                  : isCompleted
                                  ? 'opacity-60'
                                  : ''
                              }`}
                            >
                              {line.previousSummary && (
                                <div className="text-[13px] text-[var(--danger)] line-through">
                                  Was: {line.previousSummary}
                                </div>
                              )}

                              {/* ONE clean 1-line compact item row */}
                              <div className="flex items-baseline gap-3">
                                <span className="font-mono font-semibold text-[24px] text-[var(--brand)] tabular-nums shrink-0">
                                  {line.qty}×
                                </span>
                                <span
                                  className={`font-display font-semibold text-[22px] sm:text-[25px] leading-snug text-[var(--ink)] ${
                                    isCompleted ? 'line-through' : ''
                                  }`}
                                >
                                  {compactSummary}
                                </span>
                              </div>

                              {/* Line note in its own warm soft block beneath */}
                              {line.note && (
                                <div className="px-3.5 py-2 rounded-[14px] bg-[var(--surface)] text-[14px] text-[var(--warn)]">
                                  Note: “{line.note}”
                                </div>
                              )}

                              {/* Remake note if remade */}
                              {line.remakeReason && (
                                <div className="px-3.5 py-2 rounded-[14px] bg-[var(--brand-soft)] text-[14px] font-medium text-[var(--brand)]">
                                  Remade: {line.remakeReason}
                                </div>
                              )}

                              {/* Allergy block: solid --danger-tinted soft panel with shape marker */}
                              {line.allergyFlag !== 'None' && (
                                <div className="w-full px-3.5 py-2.5 rounded-[14px] bg-[var(--danger)]/18 ring-1 ring-[var(--danger)]/35 text-[var(--ink)] flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <Marker
                                      kind="allergy"
                                      label={`${line.allergyFlag} allergy${
                                        line.allergyOtherText
                                          ? ` (${line.allergyOtherText})`
                                          : ''
                                      }`}
                                    />
                                  </div>
                                  <span className="text-[13px] font-medium text-[var(--danger)]">
                                    Use clean pitcher & tongs
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* ======================================================
                          CROSS-STATION LINKED TICKET FOOTER & 72px ACTION BAR
                      ====================================================== */}
                      <div className="p-4 bg-[var(--surface)]/80 border-t border-[var(--line)] space-y-3">
                        {linkedStatus.hasSibling && (
                          <div className="px-3.5 py-2 rounded-[14px] bg-[var(--surface-2)] flex items-center justify-between text-[13px]">
                            <span className="font-medium text-[var(--ink-2)]">
                              {linkedStatus.waitingForSiblingText ||
                                linkedStatus.statusText}
                            </span>
                            <Marker
                              kind={
                                linkedStatus.siblingStatus === 'DONE'
                                  ? 'ready'
                                  : linkedStatus.siblingStatus === 'IN_PROGRESS'
                                  ? 'in-progress'
                                  : 'new'
                              }
                              label={linkedStatus.statusText}
                            />
                          </div>
                        )}

                        <div className="flex items-center gap-2.5">
                          {/* Primary 72px Action Button */}
                          {ticket.status === 'NEW' ? (
                            <Button
                              variant="secondary"
                              size="touch"
                              data-tour={idx === 0 ? 'kds-ticket-action' : undefined}
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePrimaryTicketTransition(ticket);
                              }}
                              className="flex-1 min-h-[72px] text-[18px] font-semibold"
                            >
                              Start · #{ticket.orderNumber}
                            </Button>
                          ) : (
                            <Button
                              variant="primary"
                              size="touch"
                              data-tour={idx === 0 ? 'kds-ticket-action' : undefined}
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePrimaryTicketTransition(ticket);
                              }}
                              className="flex-1 min-h-[72px] text-[18px] font-semibold"
                            >
                              Done · #{ticket.orderNumber}
                            </Button>
                          )}

                          {/* Secondary Action / Remake / Problem / Waste Sheet Trigger */}
                          <Button
                            variant="ghost"
                            size="touch"
                            aria-label={`Actions and remake for ticket #${ticket.orderNumber}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveActionTicketId(ticket.id);
                              setSelectedRemakeLineId(
                                lineViews[0]?.line.id || null
                              );
                            }}
                            className="min-h-[72px] px-4 bg-[var(--surface-2)] text-[14px] font-medium"
                          >
                            Actions
                          </Button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* ======================================================================
          TICKET SECONDARY ACTIONS SHEET (Remake Line, Flag Problem, Report Waste)
      ====================================================================== */}
      <Sheet
        open={Boolean(activeActionItem)}
        onClose={() => setActiveActionTicketId(null)}
        title={
          activeActionItem
            ? `Ticket #${activeActionItem.ticket.orderNumber} (${
                activeActionItem.ticket.station === 'BAR' ? 'Bar' : 'Kitchen'
              }) · Barista actions`
            : 'Barista actions'
        }
        subtitle="Mark an item done, remake a drink, substitute milk, or notify the counter."
      >
        {activeActionItem && (
          <div className="space-y-6" data-explain="kds-remake-and-waste">
            {activeActionItem.lineViews.length > 1 && selectedRemakeLineId && (
              <div className="flex items-center justify-between gap-3 p-4 rounded-[20px] bg-[var(--surface)] alba-e1">
                <span className="text-[14px] font-medium text-[var(--ink)]">
                  Mark selected item done on this ticket
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    api.completeLine(
                      activeActionItem.ticket.id,
                      selectedRemakeLineId
                    );
                    setActiveActionTicketId(null);
                  }}
                >
                  Mark item done
                </Button>
              </div>
            )}

            {/* 1. Remake a Line with Reason & Optional Milk Substitution */}
            <section className="rounded-[20px] bg-[var(--surface)] p-5 space-y-4 alba-e1">
              <div className="space-y-1">
                <h3 className="font-display font-semibold text-lg text-[var(--ink)]">
                  Remake a line & log waste
                </h3>
                <p className="text-[14px] text-[var(--ink-2)]">
                  Discarded drinks are recorded in the stock log. If an
                  ingredient ran out mid-prep, choose a substitute milk below to
                  deduct the replacement milk and update the guest tracker.
                </p>
              </div>

              {/* Select line */}
              <div className="space-y-2">
                <label className="text-[14px] font-medium text-[var(--ink-2)] block">
                  Item to remake
                </label>
                <div className="flex flex-col gap-2">
                  {activeActionItem.lineViews
                    .filter((lv) => !lv.isCancelled)
                    .map(({ line: ln, compactSummary }) => (
                      <button
                        key={ln.id}
                        type="button"
                        onClick={() => setSelectedRemakeLineId(ln.id)}
                        className={`p-3.5 rounded-[14px] text-left font-display font-semibold text-[15px] cursor-pointer flex items-center justify-between transition-all ${
                          selectedRemakeLineId === ln.id
                            ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-1.5 ring-[var(--brand)]'
                            : 'bg-[var(--raised)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        <span>
                          <span className="font-mono text-[var(--brand)] mr-1.5">
                            {ln.qty}×
                          </span>
                          {compactSummary}
                        </span>
                        <span className="text-[13px] font-medium text-[var(--ink-2)]">
                          {selectedRemakeLineId === ln.id
                            ? 'Selected'
                            : 'Select'}
                        </span>
                      </button>
                    ))}
                </div>
              </div>

              {/* Reason selector */}
              <div className="space-y-2">
                <label className="text-[14px] font-medium text-[var(--ink-2)] block">
                  Remake reason
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {REMAKE_REASONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRemakeReason(r)}
                      className={`min-h-[44px] px-3.5 py-2 rounded-[14px] text-[14px] font-medium cursor-pointer transition-all ${
                        remakeReason === r
                          ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-1.5 ring-[var(--brand)]'
                          : 'bg-[var(--raised)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional milk substitution */}
              <div className="space-y-2">
                <label className="text-[14px] font-medium text-[var(--ink-2)] block">
                  Milk substitution (optional, e.g. when Oat milk runs out)
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setRemakeSubstituteOptionId('')}
                    className={`min-h-[42px] px-3.5 py-1.5 rounded-[14px] text-[14px] font-medium cursor-pointer transition-all ${
                      remakeSubstituteOptionId === ''
                        ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-1.5 ring-[var(--brand)]'
                        : 'bg-[var(--raised)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                    }`}
                  >
                    Same recipe
                  </button>
                  {MILK_SUBSTITUTIONS.map((milk) => (
                    <button
                      key={milk.optionId}
                      type="button"
                      onClick={() =>
                        setRemakeSubstituteOptionId(milk.optionId)
                      }
                      className={`min-h-[42px] px-3.5 py-1.5 rounded-[14px] text-[14px] font-medium cursor-pointer transition-all ${
                        remakeSubstituteOptionId === milk.optionId
                          ? 'bg-[var(--brand-soft)] text-[var(--ink)] ring-1.5 ring-[var(--brand)]'
                          : 'bg-[var(--raised)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Substitute {milk.label}
                    </button>
                  ))}
                </div>
              </div>

              <Button
                variant="primary"
                size="touch"
                disabled={!selectedRemakeLineId}
                onClick={async () => {
                  if (!selectedRemakeLineId) return;
                  const res = await api.remakeLine({
                    ticketId: activeActionItem.ticket.id,
                    lineId: selectedRemakeLineId,
                    reason: remakeReason,
                    substituteOptionId: remakeSubstituteOptionId
                      ? (remakeSubstituteOptionId as ModifierOptionId)
                      : undefined,
                  });
                  if (res.ok) {
                    setActiveActionTicketId(null);
                    setToast({
                      id: `remake-${Date.now()}`,
                      message: remakeSubstituteOptionId
                        ? 'Remade with substitute milk · Logged waste & updated guest tracker.'
                        : `Line queued for remake (${remakeReason}) · Waste movement recorded.`,
                    });
                  }
                }}
                className="w-full"
              >
                Confirm remake & log waste
              </Button>
            </section>

            {/* 2. Flag a Problem to Cashier POS */}
            <section className="rounded-[20px] bg-[var(--surface)] p-5 space-y-4 alba-e1">
              <h3 className="font-display font-semibold text-lg text-[var(--ink)]">
                Flag problem to Cashier POS
              </h3>
              <div className="flex flex-wrap gap-2">
                {PROBLEM_KINDS.map((pk) => (
                  <button
                    key={pk}
                    type="button"
                    onClick={() => setProblemKind(pk)}
                    className={`min-h-[42px] px-3.5 py-1.5 rounded-[14px] text-[14px] font-medium cursor-pointer transition-all ${
                      problemKind === pk
                        ? 'bg-[var(--warn)]/25 text-[var(--warn)] ring-1.5 ring-[var(--warn)]'
                        : 'bg-[var(--raised)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {pk}
                  </button>
                ))}
              </div>
              <Field
                label="Note for cashier (optional)"
                placeholder="e.g. Please confirm guest table or steamed milk temp"
                value={problemNote}
                onChange={(e) => setProblemNote(e.target.value)}
              />
              <Button
                variant="secondary"
                onClick={async () => {
                  const fullNote = problemNote.trim()
                    ? `${problemKind}: ${problemNote.trim()}`
                    : problemKind;
                  const res = await api.flagTicketProblem(
                    activeActionItem.ticket.id,
                    fullNote
                  );
                  if (res.ok) {
                    setActiveActionTicketId(null);
                    setProblemNote('');
                    setToast({
                      id: `flag-${Date.now()}`,
                      message: `Flagged "${problemKind}" on #${activeActionItem.ticket.orderNumber} to Cashier POS.`,
                    });
                  }
                }}
              >
                Send notice to Cashier POS
              </Button>
            </section>

            {/* 3. Report Standalone Ingredient Waste */}
            <section className="rounded-[20px] bg-[var(--surface)] p-5 space-y-4 alba-e1">
              <h3 className="font-display font-semibold text-lg text-[var(--ink)]">
                Report ingredient waste (spilled pitcher / expired batch)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="text-[14px] font-medium text-[var(--ink-2)] block mb-1.5">
                    Ingredient
                  </label>
                  <select
                    value={wasteIngredientId}
                    onChange={(e) => setWasteIngredientId(e.target.value)}
                    className="w-full min-h-[46px] px-3.5 rounded-[14px] bg-[var(--raised)] border border-[var(--line)] text-[14px] text-[var(--ink)]"
                  >
                    {Object.values(state.ingredients).map((ing) => (
                      <option key={ing.id} value={ing.id}>
                        {ing.name} ({ing.onHand} {ing.unit} on hand)
                      </option>
                    ))}
                  </select>
                </div>
                <Field
                  label="Quantity wasted"
                  type="number"
                  value={wasteQty}
                  onChange={(e) => setWasteQty(e.target.value)}
                />
              </div>
              <Field
                label="Waste reason"
                value={wasteReason}
                onChange={(e) => setWasteReason(e.target.value)}
              />
              <Button
                variant="secondary"
                onClick={async () => {
                  const qtyNum = Math.max(1, parseFloat(wasteQty) || 0);
                  const res = await api.reportWaste({
                    ingredientId: wasteIngredientId as IngredientId,
                    quantity: qtyNum,
                    note: wasteReason,
                    ticketId: activeActionItem.ticket.id,
                    orderId: activeActionItem.ticket.orderId,
                  });
                  if (res.ok) {
                    setActiveActionTicketId(null);
                    setToast({
                      id: `waste-${Date.now()}`,
                      message: `Recorded waste (${qtyNum} units) in stock log.`,
                    });
                  }
                }}
              >
                Record waste
              </Button>
            </section>
          </div>
        )}
      </Sheet>

      {/* Display Settings Sheet (Baristas on duty, Sound alerts, Compact view, Avg prep) */}
      <Sheet
        open={displaySettingsOpen}
        onClose={() => setDisplaySettingsOpen(false)}
        title="Display settings"
        subtitle="Adjust staffing, sound alerts, and ticket layout"
      >
        <div className="space-y-5">
          <div
            data-explain="barista-duty-stepper"
            className="flex items-center justify-between gap-3 p-4 rounded-[20px] bg-[var(--surface)] alba-e1"
          >
            <div>
              <div className="font-display font-semibold text-[15px] text-[var(--ink)]">
                Baristas on duty
              </div>
              <div className="text-[13px] text-[var(--brand)]">
                Updates live wait estimate ({waitEst.formattedRange})
              </div>
            </div>
            <Stepper
              value={baristasOnDuty}
              min={1}
              max={4}
              label="Baristas on duty"
              onChange={(nextCount) => {
                api.setBaristasOnDuty(nextCount);
              }}
            />
          </div>

          <label className="flex items-center justify-between gap-3 p-4 rounded-[20px] bg-[var(--surface)] alba-e1 cursor-pointer">
            <div>
              <div className="font-display font-semibold text-[15px] text-[var(--ink)]">
                Sound alerts for new tickets
              </div>
              <div className="text-[13px] text-[var(--muted)]">
                Chime softly when a rush or follow-up ticket arrives
              </div>
            </div>
            <input
              type="checkbox"
              checked={soundAlertsEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                setSoundAlertsEnabled(next);
                try {
                  window.localStorage.setItem(
                    'alba_kds_sound_v1',
                    String(next)
                  );
                } catch {
                  // ignore storage limits
                }
              }}
              className="h-5 w-5 accent-[var(--brand)]"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-4 rounded-[20px] bg-[var(--surface)] alba-e1 cursor-pointer">
            <div>
              <div className="font-display font-semibold text-[15px] text-[var(--ink)]">
                Compact ticket view
              </div>
              <div className="text-[13px] text-[var(--muted)]">
                Show 12+ tickets at a glance during busy hours
              </div>
            </div>
            <input
              type="checkbox"
              checked={compactMode}
              onChange={(e) => setCompactMode(e.target.checked)}
              className="h-5 w-5 accent-[var(--brand)]"
            />
          </label>

          <div className="p-4 rounded-[20px] bg-[var(--surface)] flex items-center justify-between text-[14px]">
            <span className="text-[var(--ink-2)]">Average prep today</span>
            <span className="font-mono font-medium text-[var(--ink)] tabular-nums">
              {Math.floor(avgPrepSeconds / 60)}m{' '}
              {String(avgPrepSeconds % 60).padStart(2, '0')}s
            </span>
          </div>
        </div>
      </Sheet>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </SurfaceShell>
  );
};
