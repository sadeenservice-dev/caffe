import React, { useEffect } from 'react';
import { Button } from '../components/Button';
import { DrinkArt } from '../components/DrinkArt';
import { JourneyBar } from '../components/JourneyBar';
import { api, useAlbaState } from '../data/api';
import { PORTFOLIO_CONFIG } from '../domain/config';
import factsJson from '../generated/facts.json';
import { useComfortSettings } from '../utils/preferences';
import { usePortfolio } from './PortfolioContext';
import { SystemMapSvg } from './SystemMapSvg';

/**
 * #/ — Alba Coffee Portfolio Front Door
 * Lets a first-time visitor understand the four-surface café ecosystem in 20 seconds,
 * choose a depth (Quick look 60s, Full tour ~4m, Explore on my own, or Case study),
 * and jump into any surface cleanly with zero distractions on Layer 1.
 */
export const FrontDoorPage: React.FC = () => {
  const state = useAlbaState();
  const portfolio = usePortfolio();
  const [comfort, updateComfort] = useComfortSettings();

  // Sync theme attribute cleanly while on the Front Door
  const isDark = portfolio.themePreference === 'dark';
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    if (isDark) {
      html.classList.add('dark');
      html.setAttribute('data-theme', 'dark');
    } else {
      html.classList.remove('dark');
      html.setAttribute('data-theme', 'light');
    }
  }, [isDark]);

  const handleQuickLook = () => {
    if (portfolio.isDesktopWide) {
      portfolio.enableSplitView({
        leftRoute: '/pos',
        leftRole: 'CASHIER',
        rightRoute: '/kds',
        rightRole: 'BARISTA',
      });
    }
    portfolio.startTour('quick', { route: '/pos', role: 'CASHIER' });
  };

  const handleFullTour = () => {
    portfolio.disableSplitView();
    portfolio.startTour('full', { route: '/pos', role: 'CASHIER' });
  };

  const handleExploreOnMyOwn = () => {
    portfolio.endTour();
    portfolio.toggleExplainMode(false);
    portfolio.closeDock();
    portfolio.disableSplitView();
    void api.setSession('CASHIER');
    portfolio.navigateTo('/pos', 'CASHIER');
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[var(--bg)] text-[var(--ink)]">
      {/* Only visible if a tour is active or completion summary is showing */}
      <JourneyBar />

      {/* Compact Top Utility Strip */}
      <header className="px-4 sm:px-7 py-2.5 bg-[var(--surface)] border-b border-[var(--line)]">
        <div className="max-w-[1180px] mx-auto flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-baseline gap-2.5 min-w-0">
            <span className="font-display font-semibold text-[18px] sm:text-[20px] text-[var(--ink)] whitespace-nowrap shrink-0">
              {state.config.brandName}
            </span>
            <span className="hidden sm:inline text-[13px] text-[var(--muted)] truncate">
              {PORTFOLIO_CONFIG.builderName} · {PORTFOLIO_CONFIG.builderRole}
            </span>
          </div>

          <div
            data-explain="theme-and-comfort"
            className="flex flex-wrap items-center gap-2"
          >
            <button
              type="button"
              onClick={() =>
                portfolio.setThemePreference(isDark ? 'auto' : 'dark')
              }
              aria-label="Toggle Light oat or Dark espresso theme"
              className="min-h-[38px] px-3.5 rounded-full bg-[var(--surface-2)] hover:bg-[var(--raised)] text-[13px] font-medium text-[var(--ink)] cursor-pointer transition-colors"
            >
              {isDark ? 'Dark espresso' : 'Light oat'}
            </button>

            <label className="min-h-[38px] px-3 rounded-full bg-[var(--surface-2)] inline-flex items-center gap-1.5 text-[13px] text-[var(--ink-2)] cursor-pointer">
              <input
                type="checkbox"
                checked={comfort.reduceMotion}
                onChange={(e) =>
                  updateComfort({ reduceMotion: e.target.checked })
                }
                className="accent-[var(--brand)]"
              />
              <span>Reduce motion</span>
            </label>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => portfolio.navigateTo('/about')}
            >
              Read the case study
            </Button>
          </div>
        </div>
      </header>

      {/* Main First-Screen Portfolio Framing */}
      <main className="flex-1 flex items-center pb-16 sm:pb-2">
        <div className="max-w-[1180px] w-full mx-auto px-4 sm:px-7 py-4 sm:py-5 space-y-4">
          {/* Hero Row: Clear intro + Single Hero DrinkArt */}
          <section
            data-explain="domain-model"
            className="rounded-[24px] bg-[var(--raised)] p-4 sm:p-6 alba-e1 flex flex-col md:flex-row md:items-center justify-between gap-4"
          >
            <div className="space-y-2 max-w-2xl">
              <h1 className="font-display font-semibold text-[24px] sm:text-[32px] leading-[1.18] text-[var(--ink)]">
                Four connected café apps sharing one deterministic store
              </h1>
              <p className="text-[14.5px] sm:text-[15.5px] text-[var(--ink-2)] leading-relaxed">
                Take an order at the counter, watch it queue on the dark-roast
                barista display, track it from Table 3 on mobile, and reconcile
                inventory and shift cash—all in sync.
              </p>
            </div>

            <div className="hidden sm:flex items-center gap-3.5 px-4 py-3 rounded-[20px] bg-[var(--surface)] shrink-0">
              <DrinkArt artKey="latte" milk="Oat" size={64} showBackdrop />
              <div className="text-[13px] space-y-0.5">
                <div className="font-display font-semibold text-[var(--ink)]">
                  Tuesday 08:10 seed
                </div>
                <div className="text-[var(--muted)]">
                  One store · Integer cents
                </div>
              </div>
            </div>
          </section>

          {/* Interactive 4-Door System Map */}
          <SystemMapSvg compact />

          {/* 3-Option Depth Picker */}
          <section
            aria-label="Choose how to explore"
            className="grid grid-cols-1 md:grid-cols-3 gap-3.5"
          >
            <div className="p-4 sm:p-5 rounded-[22px] bg-[var(--raised)] alba-e1 flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="font-display font-semibold text-[16px] text-[var(--ink)]">
                  Quick look · 60 seconds
                </div>
                <p className="text-[13.5px] text-[var(--ink-2)] leading-snug">
                  Run Counter POS and Barista Display side by side, place a
                  drink, bump it Ready, and verify oat milk stock.
                </p>
              </div>
              <Button variant="primary" size="md" onClick={handleQuickLook}>
                Start 60s quick look →
              </Button>
            </div>

            <div className="p-4 sm:p-5 rounded-[22px] bg-[var(--raised)] alba-e1 flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="font-display font-semibold text-[16px] text-[var(--ink)]">
                  Full tour · ~4 minutes
                </div>
                <p className="text-[13.5px] text-[var(--ink-2)] leading-snug">
                  Step through Journeys A–F from POS order and QR table merge to
                  morning rush, stock recovery, and shift close.
                </p>
              </div>
              <Button variant="secondary" size="md" onClick={handleFullTour}>
                Start full guided tour
              </Button>
            </div>

            <div className="p-4 sm:p-5 rounded-[22px] bg-[var(--raised)] alba-e1 flex flex-col justify-between gap-3">
              <div className="space-y-1">
                <div className="font-display font-semibold text-[16px] text-[var(--ink)]">
                  Explore on my own
                </div>
                <p className="text-[13.5px] text-[var(--ink-2)] leading-snug">
                  Jump directly into Cashier POS with zero tour bars or
                  explanations blocking the screen.
                </p>
              </div>
              <Button
                variant="secondary"
                size="md"
                onClick={handleExploreOnMyOwn}
              >
                Open clean product (#/pos)
              </Button>
            </div>
          </section>

          {/* Single Quiet Build-Time Facts & Shortcuts Strip */}
          <footer className="px-4 py-3 rounded-[18px] bg-[var(--surface)] flex flex-wrap items-center justify-between gap-3 text-[13px] text-[var(--muted)]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span>{factsJson.surfaces} surfaces</span>
              <span aria-hidden="true">·</span>
              <span>{factsJson.entityTypeCount} typed entities</span>
              <span aria-hidden="true">·</span>
              <span>{factsJson.commandCount} store commands</span>
              <span aria-hidden="true">·</span>
              <span>{factsJson.eventTypeCount} domain events</span>
              <span aria-hidden="true">·</span>
              <span>{factsJson.explainEntryCount} Explain entries</span>
              <span aria-hidden="true">·</span>
              <span>{factsJson.tests.totalTests} automated tests</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[12.5px]">
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] font-mono text-[var(--ink)]">
                  D
                </kbd>{' '}
                Dock
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] font-mono text-[var(--ink)]">
                  E
                </kbd>{' '}
                Explain
              </span>
              <span>
                <kbd className="px-1.5 py-0.5 rounded bg-[var(--surface-2)] font-mono text-[var(--ink)]">
                  Esc
                </kbd>{' '}
                Close
              </span>
            </div>
          </footer>
        </div>
      </main>
    </div>
  );
};
