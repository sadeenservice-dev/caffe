import React, { useState } from 'react';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { Marker } from '../components/Marker';
import { api, useAlbaState } from '../data/api';
import { SessionRole } from '../domain/types';
import { useComfortSettings } from '../utils/preferences';
import { usePortfolio } from './PortfolioContext';

const ROLE_DOORS: {
  role: SessionRole;
  label: string;
  defaultRoute: string;
  pages: { label: string; route: string }[];
}[] = [
  {
    role: 'CASHIER',
    label: 'Cashier',
    defaultRoute: '/pos',
    pages: [
      { label: 'Register POS', route: '/pos' },
      { label: 'Orders', route: '/pos/orders' },
      { label: 'Shift drawer', route: '/pos/shift' },
    ],
  },
  {
    role: 'BARISTA',
    label: 'Barista',
    defaultRoute: '/kds',
    pages: [
      { label: 'All stations', route: '/kds' },
      { label: 'Ready handoff', route: '/kds/ready' },
      { label: 'Call board', route: '/kds/ready?display=1' },
    ],
  },
  {
    role: 'GUEST',
    label: 'Guest',
    defaultRoute: '/t/table-3',
    pages: [
      { label: 'Table 3 landing', route: '/t/table-3' },
      { label: 'Table 3 menu', route: '/t/table-3/menu' },
      { label: 'Takeaway', route: '/takeaway' },
    ],
  },
  {
    role: 'MANAGER',
    label: 'Manager',
    defaultRoute: '/admin/overview',
    pages: [
      { label: 'Overview', route: '/admin/overview' },
      { label: 'Orders', route: '/admin/orders' },
      { label: 'Menu', route: '/admin/menu' },
      { label: 'Recipes', route: '/admin/menu?tab=recipes' },
      { label: 'Inventory', route: '/admin/inventory' },
    ],
  },
];

export const DemoDock: React.FC = () => {
  const state = useAlbaState();
  const portfolio = usePortfolio();
  const [comfort, updateComfort] = useComfortSettings();

  const [justHappenedOpen, setJustHappenedOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<{
    route: string;
    role?: SessionRole;
  } | null>(null);

  const isOpen = portfolio.activeOverlay === 'dock';
  const currentPath = portfolio.currentRoute.split('?')[0] || '/';

  // Position dock trigger cleanly above mobile sticky bottom bars (POS / Customer QR / Admin)
  const hasBottomBarRisk =
    currentPath.startsWith('/t/') ||
    currentPath.startsWith('/takeaway') ||
    currentPath === '/pos' ||
    currentPath.startsWith('/admin');

  // explain:start demo-dock
  const requestNavigate = (route: string, role?: SessionRole) => {
    if (portfolio.hasActiveProductDraft) {
      setPendingNav({ route, role });
      return;
    }
    portfolio.closeDock();
    if (portfolio.splitView.enabled) {
      portfolio.disableSplitView();
    }
    portfolio.navigateTo(route, role);
  };
  // explain:end demo-dock

  const recentEvents = state.events.slice(0, 5);

  return (
    <>
      {/* Single quiet Event Chip near Dock when Explain mode is active */}
      {portfolio.eventChip && (
        <div
          aria-live="polite"
          className={`fixed right-4 z-40 max-w-xs sm:max-w-sm ${
            hasBottomBarRisk ? 'bottom-[9rem] lg:bottom-[4.5rem]' : 'bottom-[4.5rem]'
          }`}
        >
          <div className="flex items-center gap-2 rounded-full bg-[var(--raised)] alba-e3 pl-3.5 pr-2 py-1.5 shadow-[inset_0_0_0_1px_var(--brand)]">
            <button
              type="button"
              onClick={portfolio.dismissLayerEventChipAndOpenExplain}
              className="text-left text-[13px] font-medium text-[var(--ink)] hover:text-[var(--brand)] truncate max-w-[230px] cursor-pointer"
            >
              <span className="text-[var(--brand)] font-semibold mr-1">
                {portfolio.eventChip.surfaceOrigin}:
              </span>
              {portfolio.eventChip.summary}
            </button>
            <button
              type="button"
              onClick={portfolio.dismissEventChip}
              aria-label="Dismiss event notice"
              className="w-7 h-7 rounded-full text-[13px] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer flex items-center justify-center shrink-0"
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Unobtrusive Floating Demo Dock Trigger */}
      <div
        className={`fixed right-4 z-40 ${
          hasBottomBarRisk ? 'bottom-[5.5rem] lg:bottom-5' : 'bottom-5'
        }`}
      >
        <button
          type="button"
          data-explain="demo-dock"
          data-testid="demo-dock-trigger"
          aria-expanded={isOpen}
          aria-label="Open Demo Dock (D)"
          onClick={portfolio.toggleDock}
          className={`min-h-[44px] px-4 py-2 rounded-full font-display font-semibold text-[13px] flex items-center gap-2 alba-e2 cursor-pointer transition-all ${
            isOpen || portfolio.explainMode || portfolio.splitView.enabled
              ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
              : 'bg-[var(--raised)] text-[var(--ink)] hover:bg-[var(--surface-2)]'
          }`}
        >
          <span>Demo Dock</span>
          {portfolio.explainMode && (
            <span className="px-2 py-0.5 rounded-full bg-black/15 text-[11px] font-medium">
              Explain on
            </span>
          )}
          {portfolio.splitView.enabled && !portfolio.explainMode && (
            <span className="px-2 py-0.5 rounded-full bg-black/15 text-[11px] font-medium">
              Split
            </span>
          )}
        </button>
      </div>

      {/* Single Dock Panel */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end lg:items-center lg:justify-end p-0 lg:p-5 bg-[rgba(23,20,17,0.34)]"
          onClick={portfolio.closeDock}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Demo Dock navigation and tools"
            onClick={(e) => e.stopPropagation()}
            className="w-full lg:w-[440px] max-h-[88dvh] bg-[var(--surface)] text-[var(--ink)] rounded-t-[28px] lg:rounded-[28px] alba-e3 flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 bg-[var(--raised)] border-b border-[var(--line)] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="font-display font-semibold text-[18px] text-[var(--ink)]">
                  Alba Demo Dock
                </h2>
                <p className="text-[12px] text-[var(--muted)]">
                  One store · Tue {new Date(state.now).toISOString().slice(11, 16)} ·{' '}
                  {state.session.role}
                </p>
              </div>
              <button
                type="button"
                onClick={portfolio.closeDock}
                aria-label="Close Demo Dock"
                className="min-h-[44px] min-w-[44px] px-3.5 rounded-full bg-[var(--surface-2)] text-[13px] font-medium text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer"
              >
                Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {/* 1. Role Switcher ("I am") */}
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-display font-semibold text-[13px] text-[var(--ink-2)]">
                    I am
                  </h3>
                  <span className="text-[12px] text-[var(--muted)]">
                    Active: {state.session.role}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {ROLE_DOORS.map((rd) => {
                    const active = state.session.role === rd.role;
                    return (
                      <button
                        key={rd.role}
                        type="button"
                        aria-pressed={active}
                        onClick={() => requestNavigate(rd.defaultRoute, rd.role)}
                        className={`min-h-[44px] px-2 py-2 rounded-[14px] text-[13px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--brand-soft)] text-[var(--brand)] shadow-[inset_0_0_0_2px_var(--brand)] font-semibold'
                            : 'bg-[var(--raised)] text-[var(--ink)] alba-e1 hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        {rd.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 2. Go To (2-tap access to any surface or sub-screen) */}
              <section className="space-y-2.5 pt-3 border-t border-[var(--line)]">
                <div className="flex items-center justify-between">
                  <h3 className="font-display font-semibold text-[13px] text-[var(--ink-2)]">
                    Go to screen
                  </h3>
                  <div className="flex items-center gap-2 text-[12px]">
                    <button
                      type="button"
                      onClick={() => requestNavigate('/')}
                      className="text-[var(--brand)] font-medium hover:underline cursor-pointer"
                    >
                      Front door
                    </button>
                    <span className="text-[var(--muted)]">·</span>
                    <button
                      type="button"
                      onClick={() => requestNavigate('/about')}
                      className="text-[var(--brand)] font-medium hover:underline cursor-pointer"
                    >
                      Case study
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {ROLE_DOORS.map((group) => (
                    <div
                      key={group.role}
                      className="p-3 rounded-[18px] bg-[var(--raised)] alba-e1 space-y-2"
                    >
                      <div className="text-[12px] font-semibold text-[var(--muted)]">
                        {group.label}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {group.pages.map((p) => {
                          const isCurrent = portfolio.currentRoute === p.route;
                          return (
                            <button
                              key={p.route}
                              type="button"
                              onClick={() => requestNavigate(p.route, group.role)}
                              className={`min-h-[36px] px-3 py-1 rounded-full text-[13px] cursor-pointer transition-colors ${
                                isCurrent
                                  ? 'bg-[var(--brand)] text-[var(--brand-ink)] font-semibold'
                                  : 'bg-[var(--surface-2)] text-[var(--ink)] hover:bg-[var(--brand-soft)]'
                              }`}
                            >
                              {p.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* 3. Side-by-Side Split View */}
              <section className="space-y-2 pt-3 border-t border-[var(--line)]">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-semibold text-[13px] text-[var(--ink-2)]">
                      Side-by-side live view
                    </h3>
                    <p className="text-[12px] text-[var(--muted)]">
                      {portfolio.isDesktopWide
                        ? 'Run POS & Barista KDS simultaneously on one store'
                        : 'Switches between POS and Barista tabs cleanly on narrow screens'}
                    </p>
                  </div>
                  <Button
                    variant={portfolio.splitView.enabled ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => {
                      if (portfolio.splitView.enabled) {
                        portfolio.disableSplitView();
                      } else {
                        portfolio.enableSplitView({
                          leftRoute: '/pos',
                          leftRole: 'CASHIER',
                          rightRoute: '/kds',
                          rightRole: 'BARISTA',
                        });
                      }
                    }}
                  >
                    {portfolio.splitView.enabled
                      ? 'Close split'
                      : 'Side by side'}
                  </Button>
                </div>
              </section>

              {/* 4. Tools: Tours, Explain Mode, Comfort, Share, Reset */}
              <section className="space-y-2.5 pt-3 border-t border-[var(--line)]">
                <h3 className="font-display font-semibold text-[13px] text-[var(--ink-2)]">
                  Guide, Explain & Tools
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (portfolio.isDesktopWide) {
                        portfolio.enableSplitView({
                          leftRoute: '/pos',
                          leftRole: 'CASHIER',
                          rightRoute: '/kds',
                          rightRole: 'BARISTA',
                        });
                      }
                      portfolio.startTour('quick', {
                        route: '/pos',
                        role: 'CASHIER',
                      });
                    }}
                  >
                    Quick look · 60s
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      portfolio.disableSplitView();
                      portfolio.startTour('full', {
                        route: '/pos',
                        role: 'CASHIER',
                      });
                    }}
                  >
                    Full tour · ~4m
                  </Button>
                  <Button
                    variant={portfolio.explainMode ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => {
                      const next = !portfolio.explainMode;
                      portfolio.toggleExplainMode(next);
                      if (next) {
                        portfolio.closeDock();
                      }
                    }}
                  >
                    {portfolio.explainMode ? 'Explain mode: On' : 'Explain mode (E)'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      portfolio.copyShareableLink(portfolio.currentRoute)
                    }
                  >
                    Copy link to view
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      portfolio.closeDock();
                      portfolio.openHelp(true);
                    }}
                  >
                    Help & shortcuts
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setResetConfirmOpen(true)}
                  >
                    Reset café (08:10)
                  </Button>
                </div>

                {/* Theme & Comfort quick row */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[12px]">
                  <div className="flex items-center gap-1.5">
                    {(['auto', 'light', 'dark'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => portfolio.setThemePreference(t)}
                        className={`px-2.5 py-1 rounded-full cursor-pointer ${
                          portfolio.themePreference === t
                            ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                            : 'bg-[var(--surface-2)] text-[var(--ink-2)]'
                        }`}
                      >
                        {t === 'auto'
                          ? 'Auto theme'
                          : t === 'light'
                          ? 'Light oat'
                          : 'Dark roast'}
                      </button>
                    ))}
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[var(--ink-2)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={comfort.reduceMotion}
                      onChange={(e) =>
                        updateComfort({ reduceMotion: e.target.checked })
                      }
                      className="accent-[var(--brand)]"
                    />
                    Reduce motion
                  </label>
                </div>
              </section>

              {/* 5. Collapsed "Just happened" 5-event feed */}
              <section
                data-explain="event-bus-and-commands"
                className="pt-3 border-t border-[var(--line)] space-y-2"
              >
                <button
                  type="button"
                  aria-expanded={justHappenedOpen}
                  onClick={() => setJustHappenedOpen((v) => !v)}
                  className="w-full flex items-center justify-between text-[13px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] py-1 cursor-pointer"
                >
                  <span>Just happened ({recentEvents.length})</span>
                  <span className="text-[var(--brand)]">
                    {justHappenedOpen ? 'Hide' : 'Show'}
                  </span>
                </button>

                {justHappenedOpen && (
                  <div className="space-y-1.5 rounded-[16px] bg-[var(--raised)] p-3 alba-e1">
                    {recentEvents.map((evt) => (
                      <div
                        key={evt.id}
                        className="text-[12px] flex items-baseline justify-between gap-2 py-1 border-b last:border-b-0 border-[var(--line)]"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-[var(--ink)] mr-1">
                            {evt.surfaceOrigin}
                          </span>
                          <span className="text-[var(--ink-2)]">
                            {evt.summary}
                          </span>
                        </div>
                        <span className="font-mono text-[var(--muted)] shrink-0 tabular-nums">
                          {new Date(evt.timestamp).toISOString().slice(11, 16)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </aside>
        </div>
      )}

      {/* Keyboard Shortcuts Help Dialog */}
      <Dialog
        open={portfolio.helpOpen}
        onClose={() => portfolio.openHelp(false)}
        title="Keyboard shortcuts & tips"
        description="Quick navigation and accessibility keys across Alba Coffee."
        confirmLabel="Got it"
        cancelLabel="Close"
        isPortfolioOverlay
        onConfirm={() => portfolio.openHelp(false)}
      >
        <div className="space-y-2.5 text-[14px]">
          {[
            ['D', 'Toggle the Demo Dock'],
            ['E', 'Toggle Explain Mode on/off'],
            ['Esc', 'Close active sheet, Dock, or exit Explain Mode'],
            ['/', 'Focus menu search on Cashier POS'],
            ['1–9', 'Quick-tap top products on Cashier POS'],
          ].map(([keyCap, desc]) => (
            <div
              key={keyCap}
              className="flex items-center justify-between gap-3 py-1.5 border-b last:border-b-0 border-[var(--line)]"
            >
              <span className="text-[var(--ink-2)]">{desc}</span>
              <kbd className="px-2.5 py-0.5 rounded-[8px] bg-[var(--surface-2)] font-mono text-[12px] font-semibold text-[var(--ink)]">
                {keyCap}
              </kbd>
            </div>
          ))}
          {portfolio.storageFallbackNotice && (
            <Marker
              kind="low"
              label="Browser storage is restricted — running smoothly in memory."
            />
          )}
        </div>
      </Dialog>

      {/* Draft-Keep Confirmation Dialog */}
      <Dialog
        open={Boolean(pendingNav)}
        onClose={() => setPendingNav(null)}
        title="Unsent draft on screen"
        description="You have an unsent item or form edit open. Do you want to stay here to keep your draft, or switch screens?"
        confirmLabel="Discard draft & switch"
        cancelLabel="Keep draft"
        isPortfolioOverlay
        onConfirm={() => {
          if (!pendingNav) return;
          const target = pendingNav;
          setPendingNav(null);
          portfolio.setHasActiveProductDraft(false);
          portfolio.closeDock();
          portfolio.navigateTo(target.route, target.role);
        }}
      />

      {/* Reset Café Confirmation Dialog */}
      <Dialog
        open={resetConfirmOpen}
        onClose={() => setResetConfirmOpen(false)}
        title="Reset café to 08:10?"
        description="This restores all orders, station tickets, ingredient counts, and shift cash totals back to the Tuesday 08:10 morning seed."
        confirmLabel="Reset café"
        cancelLabel="Cancel"
        variant="danger"
        isPortfolioOverlay
        onConfirm={async () => {
          await api.resetDemo();
          portfolio.endTour();
          setResetConfirmOpen(false);
          portfolio.closeDock();
        }}
      />
    </>
  );
};
