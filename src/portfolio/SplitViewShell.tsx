import React, { useRef } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { Button } from '../components/Button';
import { JourneyBar } from '../components/JourneyBar';
import { SessionRole } from '../domain/types';
import { usePortfolio } from './PortfolioContext';
import { SplitPaneProvider } from './SplitPaneContext';

const PANE_PRESETS: { label: string; route: string; role: SessionRole }[] = [
  { label: 'Cashier POS', route: '/pos', role: 'CASHIER' },
  { label: 'Barista Display', route: '/kds', role: 'BARISTA' },
  { label: 'Guest Table 3', route: '/t/table-3/menu', role: 'GUEST' },
  { label: 'Manager Inventory', route: '/admin/inventory', role: 'MANAGER' },
  { label: 'Manager Overview', route: '/admin/overview', role: 'MANAGER' },
];

export interface SplitViewShellProps {
  renderRoutes: () => React.ReactNode;
}

export const SplitViewShell: React.FC<SplitViewShellProps> = ({
  renderRoutes,
}) => {
  const portfolio = usePortfolio();
  const containerRef = useRef<HTMLDivElement>(null);

  const handleDragPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = containerRef.current;
    if (!container) return;

    const onMove = (ev: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const nextRatio = (ev.clientX - rect.left) / rect.width;
      portfolio.setSplitViewRatio(nextRatio);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleDividerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      portfolio.setSplitViewRatio(portfolio.splitView.ratio - 0.05);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      portfolio.setSplitViewRatio(portfolio.splitView.ratio + 0.05);
    }
  };

  const leftPct = Math.round(portfolio.splitView.ratio * 100);
  const rightPct = 100 - leftPct;

  const leftLabel =
    PANE_PRESETS.find((p) => p.route === portfolio.splitView.leftRoute)
      ?.label || portfolio.splitView.leftRoute;
  const rightLabel =
    PANE_PRESETS.find((p) => p.route === portfolio.splitView.rightRoute)
      ?.label || portfolio.splitView.rightRoute;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* Shared JourneyBar when a tour is running */}
      <JourneyBar />

      {/* Top Split Control Strip */}
      <header className="px-4 py-2.5 bg-[var(--raised)] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-3 z-30">
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="font-display font-semibold text-[var(--ink)]">
            Side-by-side live view
          </span>
          <span className="text-[var(--muted)]">·</span>
          <span className="text-[var(--ink-2)]">
            Changes sync immediately through one store
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[12px] text-[var(--muted)] flex items-center gap-1.5">
            <span>Left:</span>
            <select
              aria-label="Left split pane screen"
              value={portfolio.splitView.leftRoute}
              onChange={(e) => {
                const chosen = PANE_PRESETS.find(
                  (p) => p.route === e.target.value
                );
                portfolio.enableSplitView({
                  leftRoute: e.target.value,
                  leftRole: chosen?.role ?? 'CASHIER',
                });
              }}
              className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] text-[var(--ink)] text-[12px] font-medium"
            >
              {PANE_PRESETS.map((p) => (
                <option key={p.route} value={p.route}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          <Button variant="ghost" size="sm" onClick={portfolio.swapSplitPanes}>
            ⇄ Swap
          </Button>

          <label className="text-[12px] text-[var(--muted)] flex items-center gap-1.5">
            <span>Right:</span>
            <select
              aria-label="Right split pane screen"
              value={portfolio.splitView.rightRoute}
              onChange={(e) => {
                const chosen = PANE_PRESETS.find(
                  (p) => p.route === e.target.value
                );
                portfolio.enableSplitView({
                  rightRoute: e.target.value,
                  rightRole: chosen?.role ?? 'BARISTA',
                });
              }}
              className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] text-[var(--ink)] text-[12px] font-medium"
            >
              {PANE_PRESETS.map((p) => (
                <option key={p.route} value={p.route}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          <Button
            variant="secondary"
            size="sm"
            onClick={portfolio.disableSplitView}
          >
            Close split view
          </Button>
        </div>
      </header>

      {/* Desktop >=1280px Side-by-Side Resizable Split */}
      {portfolio.isDesktopWide ? (
        <div
          ref={containerRef}
          className="flex-1 flex min-h-0 overflow-hidden"
        >
          <div
            style={{ width: `${leftPct}%` }}
            className="min-w-0 h-full overflow-y-auto border-r border-[var(--line)]"
          >
            <SplitPaneProvider value={{ isInSplitPane: true, paneId: 'left' }}>
              <MemoryRouter
                key={`left-${portfolio.splitView.leftRoute}`}
                initialEntries={[portfolio.splitView.leftRoute]}
              >
                {renderRoutes()}
              </MemoryRouter>
            </SplitPaneProvider>
          </div>

          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize side-by-side split panes"
            aria-valuemin={30}
            aria-valuemax={70}
            aria-valuenow={leftPct}
            tabIndex={0}
            onPointerDown={handleDragPointerDown}
            onKeyDown={handleDividerKeyDown}
            className="w-2.5 bg-[var(--surface-2)] hover:bg-[var(--brand-soft)] cursor-col-resize flex items-center justify-center shrink-0 transition-colors"
          >
            <div className="w-1 h-8 rounded-full bg-[var(--muted)] opacity-50" />
          </div>

          <div
            style={{ width: `${rightPct}%` }}
            className="min-w-0 h-full overflow-y-auto"
          >
            <SplitPaneProvider value={{ isInSplitPane: true, paneId: 'right' }}>
              <MemoryRouter
                key={`right-${portfolio.splitView.rightRoute}`}
                initialEntries={[portfolio.splitView.rightRoute]}
              >
                {renderRoutes()}
              </MemoryRouter>
            </SplitPaneProvider>
          </div>
        </div>
      ) : (
        /* <1280px Graceful 2-Tab Switcher */
        <div className="flex-1 flex flex-col min-h-0">
          <div
            role="tablist"
            aria-label="Switch active split screen"
            className="px-4 py-2 bg-[var(--surface)] border-b border-[var(--line)] flex items-center gap-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={portfolio.splitView.activeTab === 'left'}
              onClick={() => portfolio.setSplitViewTab('left')}
              className={`min-h-[40px] px-4 py-1.5 rounded-full text-[13px] font-semibold cursor-pointer ${
                portfolio.splitView.activeTab === 'left'
                  ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                  : 'bg-[var(--surface-2)] text-[var(--ink-2)]'
              }`}
            >
              {leftLabel}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={portfolio.splitView.activeTab === 'right'}
              onClick={() => portfolio.setSplitViewTab('right')}
              className={`min-h-[40px] px-4 py-1.5 rounded-full text-[13px] font-semibold cursor-pointer ${
                portfolio.splitView.activeTab === 'right'
                  ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                  : 'bg-[var(--surface-2)] text-[var(--ink-2)]'
              }`}
            >
              {rightLabel}
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto">
            {portfolio.splitView.activeTab === 'left' ? (
              <SplitPaneProvider
                value={{ isInSplitPane: true, paneId: 'left' }}
              >
                <MemoryRouter
                  key={`tab-left-${portfolio.splitView.leftRoute}`}
                  initialEntries={[portfolio.splitView.leftRoute]}
                >
                  {renderRoutes()}
                </MemoryRouter>
              </SplitPaneProvider>
            ) : (
              <SplitPaneProvider
                value={{ isInSplitPane: true, paneId: 'right' }}
              >
                <MemoryRouter
                  key={`tab-right-${portfolio.splitView.rightRoute}`}
                  initialEntries={[portfolio.splitView.rightRoute]}
                >
                  {renderRoutes()}
                </MemoryRouter>
              </SplitPaneProvider>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
