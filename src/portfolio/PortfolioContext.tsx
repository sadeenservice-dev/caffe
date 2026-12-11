import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { api, useAlbaState } from '../data/api';
import { SessionRole } from '../domain/types';
import { EXPLANATIONS } from '../explain/explanations';
import {
  buildShareableViewUrl,
  parsePortfolioDeepLinks,
  PortfolioTourId,
} from './deepLinks';

export type ActiveOverlayKind = 'none' | 'dock' | 'explain';
export type ThemePreference = 'auto' | 'light' | 'dark';

export interface ActiveTourState {
  tourId: PortfolioTourId | null;
  stepIndex: number;
  collapsed: boolean;
  doneForYouStepIds: string[];
  completedSummary: {
    tourTitle: string;
    totalSteps: number;
    doneForYouCount: number;
  } | null;
}

export interface SplitViewState {
  enabled: boolean;
  leftRoute: string;
  leftRole: SessionRole;
  rightRoute: string;
  rightRole: SessionRole;
  ratio: number; // 0.30..0.70
  activeTab: 'left' | 'right';
}

export interface EventChipState {
  id: string;
  eventId: string;
  summary: string;
  explainId: string;
  surfaceOrigin: string;
}

const EXPLAIN_STORAGE_KEY = 'alba_explain_mode_v1';
const THEME_STORAGE_KEY = 'alba_theme_pref_v1';

const EVENT_TYPE_TO_EXPLAIN: Record<string, string> = {
  OrderStarted: 'order-state-machine',
  LineAdded: 'customization-live-price',
  LineEdited: 'ticket-modified-warning',
  LineRemoved: 'ticket-modified-warning',
  OrderSent: 'event-bus-and-commands',
  TicketFlaggedModified: 'ticket-modified-warning',
  TicketStarted: 'kds-ticket-priority',
  TicketCompleted: 'kds-ready-board',
  LineCompleted: 'kds-ticket-card',
  TicketUndone: 'kds-ticket-priority',
  LineRemade: 'kds-remake-and-waste',
  WasteLogged: 'stock-movements-ledger',
  WasteReported: 'stock-movements-ledger',
  BaristasChanged: 'wait-estimate',
  RushDetected: 'rush-and-pause-engine',
  RushCleared: 'rush-and-pause-engine',
  PauseSuggested: 'rush-and-pause-engine',
  ProductPaused: 'rush-and-pause-engine',
  ProductResumed: 'rush-and-pause-engine',
  OrderReady: 'kds-ready-board',
  OrderHandedOver: 'kds-call-board-privacy',
  OrderServed: 'kds-call-board-privacy',
  PaymentTaken: 'pricing-and-shift-math',
  SplitProgress: 'split-payment-tracker',
  PaymentTakenByGuest: 'customer-qr-checkout-and-merge',
  GuestOrderPlaced: 'customer-qr-checkout-and-merge',
  CheckMerged: 'customer-qr-checkout-and-merge',
  StockDepleted: 'stock-alert-tray',
  StockAlertRaised: 'stock-alert-tray',
  DeliveryReceived: 'receive-delivery-restores-availability',
  RefundRequested: 'refund-approval',
  RefundApproved: 'refund-approval',
  RefundDecided: 'refund-approval',
  ShiftOpened: 'pricing-and-shift-math',
  ShiftClosed: 'shift-close-difference',
  RosterUpdated: 'roster-feeds-wait-estimate',
  RecipeUpdated: 'recipe-cost-and-margin',
  ProductUpdated: 'admin-menu-section',
  TableTokenRotated: 'table-qr-token-resolution',
  AuditEntryAdded: 'audit-log',
};

function readExplainPersisted(): { value: boolean; blocked: boolean } {
  if (typeof window === 'undefined') return { value: false, blocked: false };
  try {
    return {
      value: window.localStorage.getItem(EXPLAIN_STORAGE_KEY) === 'true',
      blocked: false,
    };
  } catch {
    return { value: false, blocked: true };
  }
}

function readThemePersisted(): ThemePreference {
  if (typeof window === 'undefined') return 'auto';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'auto') return raw;
    return 'auto';
  } catch {
    return 'auto';
  }
}

export interface PortfolioContextValue {
  activeOverlay: ActiveOverlayKind;
  explainMode: boolean;
  activeExplainId: string | null;
  storageFallbackNotice: boolean;
  tour: ActiveTourState;
  splitView: SplitViewState;
  eventChip: EventChipState | null;
  layerNotice: string | null;
  themePreference: ThemePreference;
  helpOpen: boolean;
  isDesktopWide: boolean;
  hasActiveProductDraft: boolean;
  dismissLayerNotice: () => void;
  dismissEventChip: () => void;
  setThemePreference: (pref: ThemePreference) => void;
  toggleExplainMode: (forced?: boolean) => void;
  openExplainEntry: (id: string) => void;
  closeExplainPanel: () => void;
  openDock: () => void;
  closeDock: () => void;
  toggleDock: () => void;
  openHelp: (open: boolean) => void;
  startTour: (
    tourId: PortfolioTourId,
    opts?: { stepIndex?: number; route?: string; role?: SessionRole }
  ) => void;
  setTourStepIndex: (nextIndex: number) => void;
  setTourCollapsed: (collapsed: boolean) => void;
  markStepDoneForYou: (stepId: string) => void;
  finishTour: (summary: ActiveTourState['completedSummary']) => void;
  endTour: () => void;
  dismissTourSummary: () => void;
  enableSplitView: (opts?: {
    leftRoute?: string;
    leftRole?: SessionRole;
    rightRoute?: string;
    rightRole?: SessionRole;
  }) => void;
  disableSplitView: () => void;
  setSplitViewRatio: (ratio: number) => void;
  setSplitViewTab: (tab: 'left' | 'right') => void;
  swapSplitPanes: () => void;
  navigateTo: (route: string, role?: SessionRole) => void;
  registerNavigate: (fn: ((route: string) => void) | null) => void;
  currentRoute: string;
  setCurrentRoute: (route: string) => void;
  copyShareableLink: (currentRoute: string) => Promise<void>;
  setHasActiveProductDraft: (hasDraft: boolean) => void;
  dismissLayerEventChipAndOpenExplain: () => void;
}

const PortfolioContext = createContext<PortfolioContextValue | null>(null);

export const PortfolioProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const albaState = useAlbaState();
  const initialExplain = useMemo(() => readExplainPersisted(), []);

  const [activeOverlay, setActiveOverlay] = useState<ActiveOverlayKind>('none');
  const [explainMode, setExplainMode] = useState<boolean>(initialExplain.value);
  const [activeExplainId, setActiveExplainId] = useState<string | null>(null);
  const [storageFallbackNotice, setStorageFallbackNotice] = useState<boolean>(
    initialExplain.blocked
  );
  const [themePreference, setThemePreferenceState] = useState<ThemePreference>(
    () => readThemePersisted()
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [hasActiveProductDraft, setHasActiveProductDraft] = useState(false);
  const [layerNotice, setLayerNotice] = useState<string | null>(null);
  const [eventChip, setEventChip] = useState<EventChipState | null>(null);
  const [isDesktopWide, setIsDesktopWide] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );

  const [tour, setTour] = useState<ActiveTourState>({
    tourId: null,
    stepIndex: 0,
    collapsed: false,
    doneForYouStepIds: [],
    completedSummary: null,
  });

  const [splitView, setSplitView] = useState<SplitViewState>({
    enabled: false,
    leftRoute: '/pos',
    leftRole: 'CASHIER',
    rightRoute: '/kds',
    rightRole: 'BARISTA',
    ratio: 0.5,
    activeTab: 'left',
  });

  const [currentRoute, setCurrentRoute] = useState<string>(() => {
    if (typeof window === 'undefined') return '/';
    const raw = (window.location.hash || '').replace(/^#/, '');
    return raw.startsWith('/') ? raw : '/';
  });

  const navigateRef = useRef<((route: string) => void) | null>(null);
  const chipTimerRef = useRef<number | null>(null);
  const lastSeenEventIdRef = useRef<string | null>(
    albaState.events[0]?.id || null
  );
  const wasDesktopWideRef = useRef<boolean>(isDesktopWide);

  const registerNavigate = useCallback(
    (fn: ((route: string) => void) | null) => {
      navigateRef.current = fn;
    },
    []
  );

  const showNotice = useCallback((msg: string) => {
    setLayerNotice(msg);
  }, []);

  const dismissLayerNotice = useCallback(() => {
    setLayerNotice(null);
  }, []);

  const dismissEventChip = useCallback(() => {
    if (chipTimerRef.current) {
      window.clearTimeout(chipTimerRef.current);
      chipTimerRef.current = null;
    }
    setEventChip(null);
  }, []);

  // Viewport listener for <1280px split view graceful switch toast
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      const wide = window.innerWidth >= 1280;
      setIsDesktopWide(wide);
      if (wasDesktopWideRef.current && !wide && splitView.enabled) {
        showNotice(
          'Screen narrowed below 1280px — switched side-by-side view to 2-tab switcher.'
        );
      }
      wasDesktopWideRef.current = wide;
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [splitView.enabled, showNotice]);

  // Rule 3: Opening any product Sheet or Dialog automatically closes Dock & Explain panels
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onProductOverlayOpen = () => {
      setActiveOverlay('none');
      setActiveExplainId(null);
      setHelpOpen(false);
    };
    window.addEventListener('alba:product-overlay-open', onProductOverlayOpen);
    return () => {
      window.removeEventListener(
        'alba:product-overlay-open',
        onProductOverlayOpen
      );
    };
  }, []);

  // Auto-dismiss layer notices cleanly after 5s
  useEffect(() => {
    if (!layerNotice) return;
    const id = window.setTimeout(() => setLayerNotice(null), 5000);
    return () => window.clearTimeout(id);
  }, [layerNotice]);

  // Rule 5: Event chip ONLY while Explain Mode is active, max 1 chip, 6s auto-dismiss
  useEffect(() => {
    const newest = albaState.events[0];
    if (!newest) return;
    if (newest.id === lastSeenEventIdRef.current) return;
    lastSeenEventIdRef.current = newest.id;

    if (!explainMode || newest.id.startsWith('evt-seed')) return;

    const explainId =
      EVENT_TYPE_TO_EXPLAIN[newest.type] || 'event-bus-and-commands';
    setEventChip({
      id: `chip-${newest.id}`,
      eventId: newest.id,
      summary: newest.summary,
      explainId,
      surfaceOrigin: newest.surfaceOrigin,
    });
    if (chipTimerRef.current) {
      window.clearTimeout(chipTimerRef.current);
    }
    chipTimerRef.current = window.setTimeout(() => {
      setEventChip(null);
      chipTimerRef.current = null;
    }, 6000);
  }, [albaState.events, explainMode]);

  const persistExplainMode = useCallback((next: boolean) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(EXPLAIN_STORAGE_KEY, String(next));
    } catch {
      setStorageFallbackNotice(true);
    }
  }, []);

  const setThemePreference = useCallback((pref: ThemePreference) => {
    setThemePreferenceState(pref);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, pref);
      } catch {
        // Ignore blocked storage
      }
    }
  }, []);

  const navigateTo = useCallback((route: string, role?: SessionRole) => {
    const cleanRoute = route.startsWith('#')
      ? route.slice(1)
      : route.startsWith('/')
      ? route
      : `/${route}`;
    setCurrentRoute(cleanRoute);
    if (role) {
      void api.setSession(role);
    }
    if (navigateRef.current) {
      navigateRef.current(cleanRoute);
    } else if (typeof window !== 'undefined') {
      window.location.hash = `#${cleanRoute}`;
    }
  }, []);

  const toggleExplainMode = useCallback(
    (forced?: boolean) => {
      setExplainMode((prev) => {
        const next = typeof forced === 'boolean' ? forced : !prev;
        persistExplainMode(next);
        if (!next) {
          setActiveExplainId(null);
          setEventChip(null);
          setActiveOverlay((cur) => (cur === 'explain' ? 'none' : cur));
        }
        return next;
      });
    },
    [persistExplainMode]
  );

  // Rule 1: Opening Explain Panel collapses active JourneyBar to dot and closes Dock
  const openExplainEntry = useCallback(
    (id: string) => {
      const entry = EXPLANATIONS[id];
      if (!entry) {
        showNotice(
          "That explanation wasn't found — showing this screen cleanly."
        );
        return;
      }
      setExplainMode(true);
      persistExplainMode(true);
      setActiveExplainId(entry.id);
      setActiveOverlay('explain');
      setHelpOpen(false);
      setEventChip(null);
      setTour((prev) =>
        prev.tourId ? { ...prev, collapsed: true } : prev
      );
    },
    [persistExplainMode, showNotice]
  );

  const closeExplainPanel = useCallback(() => {
    setActiveExplainId(null);
    setActiveOverlay((cur) => (cur === 'explain' ? 'none' : cur));
  }, []);

  // Rule 2: Opening Dock closes Explain panel
  const openDock = useCallback(() => {
    setActiveExplainId(null);
    setActiveOverlay('dock');
  }, []);

  const closeDock = useCallback(() => {
    setHelpOpen(false);
    setActiveOverlay((cur) => (cur === 'dock' ? 'none' : cur));
  }, []);

  const toggleDock = useCallback(() => {
    setActiveOverlay((cur) => {
      if (cur === 'dock') {
        setHelpOpen(false);
        return 'none';
      }
      setActiveExplainId(null);
      return 'dock';
    });
  }, []);

  const startTour = useCallback(
    (
      tourId: PortfolioTourId,
      opts?: { stepIndex?: number; route?: string; role?: SessionRole }
    ) => {
      setActiveOverlay('none');
      setActiveExplainId(null);
      setHelpOpen(false);
      setTour({
        tourId,
        stepIndex: opts?.stepIndex ?? 0,
        collapsed: false,
        doneForYouStepIds: [],
        completedSummary: null,
      });
      if (tourId === 'A' || tourId === 'B' || tourId === 'C' || tourId === 'D' || tourId === 'E' || tourId === 'F') {
        void api.setActiveJourney(tourId, opts?.stepIndex ?? 0);
      } else {
        void api.setActiveJourney(null, 0);
      }
      if (opts?.role) {
        void api.setSession(opts.role);
      }
      if (opts?.route) {
        navigateTo(opts.route, opts.role);
      }
    },
    [navigateTo]
  );

  const setTourStepIndex = useCallback((nextIndex: number) => {
    setTour((prev) => ({
      ...prev,
      stepIndex: Math.max(0, nextIndex),
      collapsed: false,
    }));
  }, []);

  const setTourCollapsed = useCallback((collapsed: boolean) => {
    setTour((prev) => ({ ...prev, collapsed }));
  }, []);

  const markStepDoneForYou = useCallback((stepId: string) => {
    setTour((prev) => ({
      ...prev,
      doneForYouStepIds: prev.doneForYouStepIds.includes(stepId)
        ? prev.doneForYouStepIds
        : [...prev.doneForYouStepIds, stepId],
    }));
  }, []);

  const finishTour = useCallback(
    (summary: ActiveTourState['completedSummary']) => {
      void api.setActiveJourney(null, 0);
      setTour((prev) => ({
        ...prev,
        tourId: null,
        stepIndex: 0,
        collapsed: false,
        completedSummary: summary,
      }));
    },
    []
  );

  const endTour = useCallback(() => {
    void api.setActiveJourney(null, 0);
    setTour({
      tourId: null,
      stepIndex: 0,
      collapsed: false,
      doneForYouStepIds: [],
      completedSummary: null,
    });
  }, []);

  const dismissTourSummary = useCallback(() => {
    setTour((prev) => ({ ...prev, completedSummary: null }));
  }, []);

  const enableSplitView = useCallback(
    (opts?: {
      leftRoute?: string;
      leftRole?: SessionRole;
      rightRoute?: string;
      rightRole?: SessionRole;
    }) => {
      setActiveOverlay('none');
      setActiveExplainId(null);
      setSplitView((prev) => ({
        ...prev,
        enabled: true,
        leftRoute: opts?.leftRoute ?? prev.leftRoute,
        leftRole: opts?.leftRole ?? prev.leftRole,
        rightRoute: opts?.rightRoute ?? prev.rightRoute,
        rightRole: opts?.rightRole ?? prev.rightRole,
      }));
    },
    []
  );

  const disableSplitView = useCallback(() => {
    setSplitView((prev) => ({ ...prev, enabled: false }));
  }, []);

  const setSplitViewRatio = useCallback((ratio: number) => {
    setSplitView((prev) => ({
      ...prev,
      ratio: Math.max(0.3, Math.min(0.7, ratio)),
    }));
  }, []);

  const setSplitViewTab = useCallback((activeTab: 'left' | 'right') => {
    setSplitView((prev) => ({ ...prev, activeTab }));
  }, []);

  const swapSplitPanes = useCallback(() => {
    setSplitView((prev) => ({
      ...prev,
      leftRoute: prev.rightRoute,
      leftRole: prev.rightRole,
      rightRoute: prev.leftRoute,
      rightRole: prev.leftRole,
      activeTab: prev.activeTab === 'left' ? 'right' : 'left',
    }));
  }, []);

  const copyShareableLink = useCallback(
    async (currentRoute: string) => {
      if (typeof window === 'undefined') return;
      const url = buildShareableViewUrl({
        origin: window.location.origin,
        pathname: window.location.pathname,
        routePath: currentRoute,
        role: albaState.session.role,
        explainId: activeExplainId,
        tourId: tour.tourId,
      });
      try {
        await navigator.clipboard.writeText(url);
        showNotice('Link copied to clipboard.');
      } catch {
        showNotice(`Share link ready: ${url}`);
      }
    },
    [albaState.session.role, activeExplainId, tour.tourId, showNotice]
  );

  const dismissLayerEventChipAndOpenExplain = useCallback(() => {
    if (!eventChip) return;
    const id = eventChip.explainId;
    dismissEventChip();
    openExplainEntry(id);
  }, [eventChip, dismissEventChip, openExplainEntry]);

  // Process URL deep links on initial mount & hash changes
  const processedDeepLinkRef = useRef<string>('');
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const processCurrentUrl = () => {
      const rawHash = window.location.hash || '';
      const qIdx = rawHash.indexOf('?');
      const hashSearch = qIdx >= 0 ? rawHash.slice(qIdx) : '';
      const fullKey = `${window.location.search}|${rawHash}`;
      if (!hashSearch && !window.location.search) return;
      if (processedDeepLinkRef.current === fullKey) return;
      processedDeepLinkRef.current = fullKey;

      const parsed = parsePortfolioDeepLinks(hashSearch, window.location.search);
      if (parsed.warnings.length > 0) {
        showNotice(parsed.warnings[0]);
      }
      if (parsed.role) {
        void api.setSession(parsed.role);
      }
      if (parsed.tourId) {
        startTour(parsed.tourId);
      }
      if (parsed.explainId) {
        const entry = EXPLANATIONS[parsed.explainId];
        if (entry) {
          const currentPath =
            (qIdx >= 0 ? rawHash.slice(1, qIdx) : rawHash.slice(1)) || '/';
          if (currentPath !== entry.targetRoute) {
            navigateTo(entry.targetRoute, entry.targetRole);
          }
          openExplainEntry(entry.id);
        }
      }
    };

    processCurrentUrl();
    window.addEventListener('hashchange', processCurrentUrl);
    return () => window.removeEventListener('hashchange', processCurrentUrl);
  }, [navigateTo, openExplainEntry, showNotice, startTour]);

  useEffect(() => {
    const cleanPath = currentRoute.split('?')[0] || '/';
    if (
      tour.completedSummary &&
      (cleanPath === '/' || cleanPath === '/about')
    ) {
      setTour((prev) => ({ ...prev, completedSummary: null }));
    }
  }, [currentRoute, tour.completedSummary]);

  // Keyboard shortcuts: D (Dock), E (Explain), Esc (top overlay / exit Explain)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        // Product dialog/sheet handles its own Escape first if open
        if (document.querySelector('[data-product-overlay="true"]')) {
          return;
        }
        if (helpOpen) {
          e.preventDefault();
          setHelpOpen(false);
          return;
        }
        if (activeOverlay === 'explain') {
          e.preventDefault();
          closeExplainPanel();
          return;
        }
        if (activeOverlay === 'dock') {
          e.preventDefault();
          closeDock();
          return;
        }
        if (explainMode) {
          e.preventDefault();
          toggleExplainMode(false);
        }
        return;
      }

      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;
      // Don't hijack shortcuts if a product modal/sheet is open
      if (document.querySelector('[data-product-overlay="true"]')) return;

      if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        toggleDock();
      } else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        toggleExplainMode();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeOverlay,
    closeDock,
    closeExplainPanel,
    explainMode,
    helpOpen,
    toggleDock,
    toggleExplainMode,
  ]);

  const value: PortfolioContextValue = {
    activeOverlay,
    explainMode,
    activeExplainId,
    storageFallbackNotice,
    tour,
    splitView,
    eventChip,
    layerNotice,
    themePreference,
    helpOpen,
    isDesktopWide,
    hasActiveProductDraft,
    dismissLayerNotice,
    dismissEventChip,
    setThemePreference,
    toggleExplainMode,
    openExplainEntry,
    closeExplainPanel,
    openDock,
    closeDock,
    toggleDock,
    openHelp: setHelpOpen,
    startTour,
    setTourStepIndex,
    setTourCollapsed,
    markStepDoneForYou,
    finishTour,
    endTour,
    dismissTourSummary,
    enableSplitView,
    disableSplitView,
    setSplitViewRatio,
    setSplitViewTab,
    swapSplitPanes,
    navigateTo,
    registerNavigate,
    currentRoute,
    setCurrentRoute,
    copyShareableLink,
    setHasActiveProductDraft,
    dismissLayerEventChipAndOpenExplain,
  };

  return (
    <PortfolioContext.Provider value={value}>
      {children}
    </PortfolioContext.Provider>
  );
};

export function usePortfolio(): PortfolioContextValue {
  const ctx = useContext(PortfolioContext);
  if (!ctx) {
    throw new Error('usePortfolio must be used within PortfolioProvider');
  }
  return ctx;
}
