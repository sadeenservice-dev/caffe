import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, selectors, useAlbaState } from '../data/api';
import { SessionRole } from '../domain/types';
import {
  ComfortTextSize,
  reopenSurfaceHint,
  SurfaceKey,
  useComfortSettings,
} from '../utils/preferences';
import { useSplitPaneContext } from '../portfolio/SplitPaneContext';
import { usePortfolio } from '../portfolio/PortfolioContext';
import { Button } from './Button';
import { JourneyBar } from './JourneyBar';
import { Marker } from './Marker';
import { Nav, NavItem } from './Nav';
import { Sheet } from './Sheet';
import { SurfaceHint } from './SurfaceHint';

export interface SurfaceShellProps {
  surface: 'pos' | 'kds' | 'customer' | 'admin' | 'demo';
  allowedRoles?: SessionRole[];
  navItems: NavItem[];
  navMaxItems?: number;
  hideNavLinksBelowLg?: boolean;
  mobileBottomBar?: React.ReactNode;
  forceDarkTheme?: boolean;
  hint?: string;
  children: React.ReactNode;
}

/**
 * SurfaceShell wraps each surface (Cashier POS, Barista display, Customer QR, Manager Admin, Demo),
 * enforces the simulated Role Guard ("No access for this role" with a one-tap path back),
 * syncs Light "oat" and Dark "espresso" themes plus Comfort accessibility settings,
 * ticks the simulated clock when playbackSpeed > 1, and provides Workspace, Comfort & Demo Tools.
 */
export const SurfaceShell: React.FC<SurfaceShellProps> = ({
  surface,
  allowedRoles,
  navItems,
  navMaxItems = 6,
  hideNavLinksBelowLg = false,
  mobileBottomBar,
  forceDarkTheme = false,
  hint,
  children,
}) => {
  const state = useAlbaState();
  const navigate = useNavigate();
  const location = useLocation();
  const [toolsSheetOpen, setToolsSheetOpen] = useState(false);
  const { isInSplitPane } = useSplitPaneContext();
  const portfolio = usePortfolio();

  useEffect(() => {
    if (!isInSplitPane) {
      window.scrollTo(0, 0);
    }
  }, [location.pathname, isInSplitPane]);

  const [manualThemeOverride, setManualThemeOverride] = useState<
    'light' | 'dark' | null
  >(null);
  const [comfort, updateComfort] = useComfortSettings();

  const resolvedPreferenceDark =
    portfolio.themePreference === 'dark'
      ? true
      : portfolio.themePreference === 'light'
      ? surface === 'kds' && forceDarkTheme !== false
        ? true
        : false
      : forceDarkTheme || surface === 'kds';

  const isDark =
    manualThemeOverride === 'dark' ||
    (manualThemeOverride === null && resolvedPreferenceDark);

  useEffect(() => {
    if (isInSplitPane) return;
    const html = document.documentElement;
    if (isDark) {
      html.classList.add('dark');
      html.setAttribute('data-theme', 'dark');
    } else {
      html.classList.remove('dark');
      html.setAttribute('data-theme', 'light');
    }
  }, [isDark, isInSplitPane]);

  // Simulated clock auto-advance when playbackSpeed is 5x or 20x (outer shell only)
  useEffect(() => {
    if (isInSplitPane || state.playbackSpeed === 1) return;
    const intervalMs = state.playbackSpeed === 20 ? 1500 : 3000;
    const timer = setInterval(() => {
      api.advanceTime(1);
    }, intervalMs);
    return () => clearInterval(timer);
  }, [state.playbackSpeed, isInSplitPane]);

  const stockAlerts = selectors.selectStockAlerts(state);
  const clockString = new Date(state.now).toISOString().slice(11, 16);

  const isRoleAllowed =
    isInSplitPane || !allowedRoles || allowedRoles.includes(state.session.role);

  const roleDisplay: Record<SessionRole, string> = {
    CASHIER: 'Cashier',
    BARISTA: 'Barista',
    MANAGER: 'Manager',
    GUEST: 'Guest',
  };

  const primaryTopAction = (
    <Button
      variant="secondary"
      size="sm"
      onClick={() => setToolsSheetOpen(true)}
    >
      <span>{roleDisplay[state.session.role]}</span>
      <span aria-hidden="true" className="text-[var(--muted)]">
        ·
      </span>
      <span className="font-mono tabular-nums">
        Tue {clockString}
        {state.playbackSpeed > 1 ? ` (${state.playbackSpeed}×)` : ''}
      </span>
      {stockAlerts.length > 0 && (
        <span className="font-medium text-[var(--warn)]">
          · {stockAlerts.length} low
        </span>
      )}
      <span className="sr-only">
        — Open session, comfort, clock and café tools
      </span>
    </Button>
  );

  const isTouchSurface =
    surface === 'pos' || surface === 'kds' || surface === 'customer';

  return (
    <div
      data-theme={isInSplitPane ? (isDark ? 'dark' : 'light') : undefined}
      className={`min-h-[100dvh] flex flex-col bg-[var(--bg)] text-[var(--ink)] ${
        isInSplitPane && isDark ? 'dark' : ''
      } ${isTouchSurface ? 'surface-touch' : ''}`}
    >
      {!isInSplitPane && <JourneyBar />}

      <Nav
        brandTitle={state.config.brandName}
        items={navItems}
        maxItems={navMaxItems}
        hideNavLinksBelowLg={hideNavLinksBelowLg && !isInSplitPane}
        primaryAction={primaryTopAction}
      />

      {!isRoleAllowed ? (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-[28px] bg-[var(--raised)] alba-e2 p-7 space-y-4">
            <Marker kind="unavailable" label="Role guard active" />
            <h1 className="font-display font-semibold text-[24px] text-[var(--ink)]">
              No access for this role
            </h1>
            <p className="text-[15px] text-[var(--ink-2)] leading-relaxed">
              You are currently viewing {state.config.brandName} as{' '}
              <strong className="font-semibold text-[var(--ink)]">
                {state.session.role}
              </strong>
              . This surface requires{' '}
              <strong className="font-semibold text-[var(--ink)]">
                {allowedRoles?.join(' or ')}
              </strong>{' '}
              access.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              {allowedRoles && allowedRoles.length > 0 && (
                <Button
                  variant="primary"
                  onClick={() => api.setSession(allowedRoles[0])}
                >
                  Switch role to {allowedRoles[0]}
                </Button>
              )}
              <Button variant="secondary" onClick={() => navigate('/demo')}>
                Back to Demo Director
              </Button>
            </div>
          </div>
        </main>
      ) : (
        <>
          {hint && surface !== 'demo' && !isInSplitPane && (
            <div className="px-6 pt-3">
              <SurfaceHint surface={surface as SurfaceKey} message={hint} />
            </div>
          )}
          <main className="flex-1 flex flex-col min-h-0">{children}</main>
          {!isInSplitPane && mobileBottomBar}
        </>
      )}

      {/* Workspace, Clock, Role Switcher, Stock Alerts & Demo Tools Sheet */}
      <Sheet
        open={toolsSheetOpen}
        onClose={() => setToolsSheetOpen(false)}
        title="Café session, clock & demo tools"
        subtitle={`${state.config.brandName} · ${state.config.locationName}`}
        dataExplain="stock-alert-tray"
      >
        {/* 1. Surface & Role Switcher */}
        <section className="space-y-3">
          <h3 className="font-display font-semibold text-[16px] text-[var(--ink)]">
            Active role and surface
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                { role: 'CASHIER', label: 'Cashier POS', route: '/pos' },
                { role: 'BARISTA', label: 'Barista display', route: '/kds' },
                {
                  role: 'GUEST',
                  label: 'Customer QR (Table 3)',
                  route: '/t/table-3',
                },
                {
                  role: 'MANAGER',
                  label: 'Manager admin',
                  route: '/admin/overview',
                },
              ] as const
            ).map((item) => {
              const isCurrent = state.session.role === item.role;
              return (
                <button
                  key={item.role}
                  type="button"
                  onClick={() => {
                    api.setSession(item.role);
                    navigate(item.route);
                    setToolsSheetOpen(false);
                  }}
                  className={`min-h-[52px] px-4 py-3 rounded-[20px] text-left text-[14px] transition-all cursor-pointer ${
                    isCurrent
                      ? 'bg-[var(--brand-soft)] text-[var(--brand)] shadow-[inset_0_0_0_2px_var(--brand)] font-semibold'
                      : 'bg-[var(--raised)] text-[var(--ink)] alba-e1 hover:bg-[var(--surface-2)] font-medium'
                  }`}
                >
                  <div>{item.label}</div>
                  <div className="text-[13px] text-[var(--muted)]">
                    #{item.route}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 2. Simulated Clock Controls */}
        <section className="space-y-3 pt-4 border-t border-[var(--line)]">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-semibold text-[16px] text-[var(--ink)]">
              Simulated café clock
            </h3>
            <span className="font-mono text-[15px] font-semibold text-[var(--ink)] tabular-nums">
              Tuesday {clockString}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => api.advanceTime(1)}
            >
              +1 min
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => api.advanceTime(5)}
            >
              +5 min
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => api.advanceTime(15)}
            >
              +15 min
            </Button>
            {([1, 5, 20] as const).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => api.setPlaybackSpeed(spd)}
                className={`min-h-[38px] px-3.5 rounded-full text-[13px] cursor-pointer transition-all ${
                  state.playbackSpeed === spd
                    ? 'bg-[var(--brand-soft)] text-[var(--brand)] shadow-[inset_0_0_0_1.5px_var(--brand)] font-semibold'
                    : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {spd}× speed
              </button>
            ))}
          </div>
        </section>

        {/* 3. Stock Alerts Tray & One-Tap Delivery Recovery */}
        <section className="space-y-3 pt-4 border-t border-[var(--line)]">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-semibold text-[16px] text-[var(--ink)]">
              Pantry and stock alerts ({stockAlerts.length})
            </h3>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => api.receiveOatMilkDeliveryShortcut()}
            >
              Restock oat milk (+4.4L)
            </Button>
          </div>
          {stockAlerts.length === 0 ? (
            <p className="text-[14px] text-[var(--muted)]">
              All 20 ingredients are comfortably stocked.
            </p>
          ) : (
            <div className="space-y-2.5">
              {stockAlerts.map((alert) => (
                <div
                  key={alert.ingredientId}
                  className="p-4 rounded-[20px] bg-[var(--raised)] alba-e1 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[15px] text-[var(--ink)]">
                      {alert.ingredientName}
                    </span>
                    <Marker
                      kind={alert.status === 'OUT' ? 'unavailable' : 'low'}
                      label={
                        alert.status === 'OUT'
                          ? 'Out of stock'
                          : `${alert.onHand} ${alert.unit} left`
                      }
                    />
                  </div>
                  <p className="text-[13px] text-[var(--muted)]">
                    Used in: {alert.affectedProductNames.slice(0, 5).join(', ')}
                    {alert.affectedProductNames.length > 5 ? '…' : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 4. Demo Scenarios & Shortcuts */}
        <section className="space-y-3 pt-4 border-t border-[var(--line)]">
          <h3 className="font-display font-semibold text-[16px] text-[var(--ink)]">
            Guided scenarios
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                api.runRushScenario();
                setToolsSheetOpen(false);
              }}
            >
              Trigger morning rush
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                const nextTicket = state.tickets.find(
                  (t) => t.status !== 'DONE'
                );
                if (nextTicket) {
                  api.completeTicket(nextTicket.id);
                }
              }}
            >
              Complete next bar ticket
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                api.startNewDayAtShiftGate();
                navigate('/pos');
                setToolsSheetOpen(false);
              }}
            >
              Start a new morning shift
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                api.resetDemo();
                setToolsSheetOpen(false);
              }}
            >
              Reset café to 08:10
            </Button>
          </div>
        </section>

        {/* 5. Comfort, Help & Theme Settings */}
        <section className="space-y-4 pt-4 border-t border-[var(--line)]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display font-semibold text-[16px] text-[var(--ink)]">
              Comfort & display
            </h3>
            {surface !== 'demo' && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  reopenSurfaceHint(surface as SurfaceKey);
                  setToolsSheetOpen(false);
                }}
              >
                Show page tip
              </Button>
            )}
          </div>

          <div className="space-y-2">
            <span className="text-[13px] font-medium text-[var(--ink-2)] block">
              Text & control size
            </span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'default', label: 'Default' },
                  { id: 'large', label: 'Large' },
                  { id: 'xlarge', label: 'Extra large' },
                ] as { id: ComfortTextSize; label: string }[]
              ).map((opt) => {
                const active = comfort.textSize === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateComfort({ textSize: opt.id })}
                    className={`min-h-[44px] px-3 py-2 rounded-[14px] text-[14px] cursor-pointer transition-all ${
                      active
                        ? 'bg-[var(--brand-soft)] text-[var(--brand)] shadow-[inset_0_0_0_2px_var(--brand)] font-semibold'
                        : 'bg-[var(--surface-2)] text-[var(--ink)] hover:bg-[var(--raised)] font-medium'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 min-h-[44px] px-4 py-2.5 rounded-[14px] bg-[var(--surface-2)] cursor-pointer">
            <span className="text-[14px] font-medium text-[var(--ink)]">
              Reduce motion & animations
            </span>
            <input
              type="checkbox"
              checked={comfort.reduceMotion}
              onChange={(e) =>
                updateComfort({ reduceMotion: e.target.checked })
              }
              className="h-5 w-5 accent-[var(--brand)]"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button
              variant={!isDark ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setManualThemeOverride('light')}
            >
              Light oat
            </Button>
            <Button
              variant={isDark ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setManualThemeOverride('dark')}
            >
              Dark espresso
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                navigate('/design-system');
                setToolsSheetOpen(false);
              }}
            >
              Design system →
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                navigate('/demo');
                setToolsSheetOpen(false);
              }}
            >
              Demo director →
            </Button>
          </div>
        </section>
      </Sheet>
    </div>
  );
};
