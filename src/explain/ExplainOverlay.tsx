import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../components/Button';
import { Marker } from '../components/Marker';
import { api } from '../data/api';
import { asId, IngredientId, ProductId } from '../domain/types';
import factsJson from '../generated/facts.json';
import snippetsJson from '../generated/explainSnippets.json';
import { usePortfolio } from '../portfolio/PortfolioContext';
import { CodeBlock } from './CodeBlock';
import { EXPLANATIONS, ExplanationEntry, ExplainStatus } from './explanations';

interface MarkerPosition {
  id: string;
  title: string;
  top: number;
  left: number;
}

interface ExtractedSnippet {
  id: string;
  file: string;
  startLine: number;
  endLine: number;
  lineCount: number;
  code: string;
}

interface WorkedExampleFact {
  title: string;
  inputSummary: string;
  outputSummary: string;
}

const SNIPPETS = snippetsJson as Record<string, ExtractedSnippet>;
const WORKED_EXAMPLES = (factsJson.workedExamples || {}) as Record<
  string,
  WorkedExampleFact
>;

const HONESTY_BADGE: Record<
  ExplainStatus,
  { kind: 'available' | 'low' | 'neutral'; label: string }
> = {
  live: { kind: 'available', label: 'Live client logic' },
  simulated: { kind: 'low', label: 'Simulated gateway / hardware' },
  'not-in-demo': { kind: 'neutral', label: 'Not in browser demo' },
};

export const ExplainOverlay: React.FC = () => {
  const portfolio = usePortfolio();
  const [markers, setMarkers] = useState<MarkerPosition[]>([]);
  const [breatheActive, setBreatheActive] = useState(false);
  const [tryItFeedback, setTryItFeedback] = useState<string | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  const isPanelOpen =
    portfolio.activeOverlay === 'explain' && Boolean(portfolio.activeExplainId);
  const activeEntry: ExplanationEntry | null = portfolio.activeExplainId
    ? EXPLANATIONS[portfolio.activeExplainId] || null
    : null;

  // Limit gentle marker breathe to 10s when Explain Mode activates
  useEffect(() => {
    if (!portfolio.explainMode) {
      setBreatheActive(false);
      return;
    }
    setBreatheActive(true);
    const id = window.setTimeout(() => setBreatheActive(false), 10000);
    return () => window.clearTimeout(id);
  }, [portfolio.explainMode]);

  useEffect(() => {
    setTryItFeedback(null);
  }, [portfolio.activeExplainId]);

  // Measure visible [data-explain] elements cleanly without blocking product modals
  const measureMarkers = useCallback(() => {
    if (!portfolio.explainMode || typeof document === 'undefined') {
      setMarkers([]);
      return;
    }

    // Suppress markers while a product modal/sheet or Dock panel covers the view
    if (
      portfolio.activeOverlay === 'dock' ||
      document.querySelector('[data-product-overlay="true"]')
    ) {
      setMarkers([]);
      return;
    }

    const nodes = Array.from(
      document.querySelectorAll<HTMLElement>('[data-explain]')
    );
    const placed: MarkerPosition[] = [];

    for (const el of nodes) {
      const id = el.getAttribute('data-explain');
      if (!id || !EXPLANATIONS[id]) continue;

      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;

      const rect = el.getBoundingClientRect();
      if (rect.width < 12 || rect.height < 12) continue;
      if (
        rect.bottom < 0 ||
        rect.top > window.innerHeight ||
        rect.right < 0 ||
        rect.left > window.innerWidth
      ) {
        continue;
      }

      // One clean ? marker per unique explanation concept visible on screen
      if (placed.some((m) => m.id === id)) continue;

      // Position top-right corner of the target with 44x44 safe clamping inside viewport
      const top = Math.max(8, Math.min(window.innerHeight - 52, rect.top - 6));
      const left = Math.max(8, Math.min(window.innerWidth - 52, rect.right - 38));

      // Skip near-identical overlapping markers (within 18px)
      const overlaps = placed.some(
        (m) => Math.abs(m.top - top) < 18 && Math.abs(m.left - left) < 18
      );
      if (overlaps) continue;

      placed.push({
        id,
        title: EXPLANATIONS[id].title,
        top,
        left,
      });
    }

    setMarkers(placed);
  }, [portfolio.explainMode, portfolio.activeOverlay]);

  useEffect(() => {
    if (!portfolio.explainMode) {
      setMarkers([]);
      return;
    }

    let rafId = 0;
    const schedule = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(measureMarkers);
    };

    schedule();
    const timer = window.setTimeout(schedule, 180);

    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-explain', 'class', 'style'],
    });

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      observer.disconnect();
    };
  }, [
    portfolio.explainMode,
    portfolio.currentRoute,
    portfolio.splitView.enabled,
    portfolio.splitView.activeTab,
    measureMarkers,
  ]);

  if (!portfolio.explainMode && !isPanelOpen) {
    return null;
  }

  const handleTryIt = async (entry: ExplanationEntry) => {
    switch (entry.tryItAction) {
      case 'OPEN_RUSH':
        await api.runRushScenario();
        setTryItFeedback('Injected morning rush orders — check KDS & wait estimates.');
        break;
      case 'DEPLETE_OAT_MILK':
        await api.countStock({
          ingredientId: asId<IngredientId>('ing-oat-milk'),
          countedQuantity: 0,
          note: 'Portfolio Explain Mode outage check',
        });
        setTryItFeedback(
          'Oat milk set to 0 ml — oat drinks & options disabled everywhere cleanly.'
        );
        break;
      case 'RESTOCK_OAT_MILK':
        await api.receiveOatMilkDeliveryShortcut();
        setTryItFeedback(
          'Received +4,400 ml oat milk delivery — menu availability restored.'
        );
        break;
      case 'ADVANCE_CLOCK_5M':
        await api.advanceTime(5);
        setTryItFeedback('Advanced simulated café clock by +5 minutes.');
        break;
      case 'TOGGLE_THEME': {
        const next = portfolio.themePreference === 'dark' ? 'light' : 'dark';
        portfolio.setThemePreference(next);
        setTryItFeedback(
          `Switched display preference to ${next === 'dark' ? 'Dark espresso' : 'Light oat'}.`
        );
        break;
      }
      case 'OPEN_SPLIT_VIEW':
        portfolio.closeExplainPanel();
        portfolio.enableSplitView({
          leftRoute: '/pos',
          leftRole: 'CASHIER',
          rightRoute: '/kds',
          rightRole: 'BARISTA',
        });
        break;
      case 'OPEN_CALL_BOARD':
        portfolio.closeExplainPanel();
        portfolio.disableSplitView();
        portfolio.navigateTo('/kds/ready?display=1', 'BARISTA');
        break;
      default: {
        // Trigger a clean safe sample action for any generic entry
        await api.toggleProductActive(
          asId<ProductId>('prod-cold-brew'),
          false
        );
        await api.toggleProductActive(
          asId<ProductId>('prod-cold-brew'),
          true
        );
        break;
      }
    }
  };

  const cycleNextInArea = (entry: ExplanationEntry) => {
    const inArea = Object.values(EXPLANATIONS).filter(
      (e) => e.area === entry.area
    );
    if (inArea.length <= 1) return;
    const idx = inArea.findIndex((e) => e.id === entry.id);
    const nextEntry = inArea[(idx + 1) % inArea.length];
    if (
      nextEntry.targetRoute &&
      portfolio.currentRoute.split('?')[0] !== nextEntry.targetRoute
    ) {
      if (portfolio.splitView.enabled) {
        portfolio.disableSplitView();
      }
      portfolio.navigateTo(nextEntry.targetRoute, nextEntry.targetRole);
    }
    portfolio.openExplainEntry(nextEntry.id);
  };

  const snippet = activeEntry ? SNIPPETS[activeEntry.codeMarkerId] : undefined;
  const workedExample = activeEntry
    ? WORKED_EXAMPLES[activeEntry.id] ||
      WORKED_EXAMPLES[activeEntry.codeMarkerId]
    : undefined;

  return (
    <>
      {/* Floating non-blocking ? markers over visible [data-explain] elements */}
      {portfolio.explainMode && markers.length > 0 && (
        <div
          aria-label="Explain mode markers"
          className="fixed inset-0 z-30 pointer-events-none"
        >
          {markers.map((m) => {
            const isSelected = portfolio.activeExplainId === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-label={`Explain: ${m.title}`}
                aria-pressed={isSelected}
                onClick={() => portfolio.openExplainEntry(m.id)}
                style={{ top: m.top, left: m.left }}
                className="fixed w-11 h-11 flex items-center justify-center pointer-events-auto cursor-pointer group focus-visible:outline-none"
              >
                <span
                  className={`w-7 h-7 rounded-full flex items-center justify-center font-display font-semibold text-[13px] alba-e2 transition-transform group-hover:scale-110 ${
                    isSelected
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)] ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--bg)]'
                      : 'bg-[var(--raised)] text-[var(--brand)] shadow-[inset_0_0_0_1.5px_var(--brand)]'
                  } ${breatheActive && !isSelected ? 'alba-breathe' : ''}`}
                >
                  ?
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Single Explain Panel (Right drawer lg+, swipe-to-dismiss bottom sheet <lg) */}
      {isPanelOpen && activeEntry && (
        <div
          className="fixed inset-0 z-50 flex items-end lg:items-stretch lg:justify-end bg-[rgba(23,20,17,0.34)]"
          onClick={portfolio.closeExplainPanel}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={`Explanation: ${activeEntry.title}`}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
              touchStartYRef.current = e.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              if (touchStartYRef.current === null) return;
              const endY = e.changedTouches[0]?.clientY ?? touchStartYRef.current;
              if (endY - touchStartYRef.current > 72) {
                portfolio.closeExplainPanel();
              }
              touchStartYRef.current = null;
            }}
            className="w-full lg:w-[490px] xl:w-[530px] max-h-[88dvh] lg:max-h-[100dvh] lg:h-[100dvh] bg-[var(--surface)] text-[var(--ink)] rounded-t-[28px] lg:rounded-t-none lg:rounded-l-[28px] alba-e3 flex flex-col overflow-hidden"
          >
            {/* Mobile swipe handle */}
            <div className="lg:hidden pt-3 pb-1 flex justify-center shrink-0">
              <div className="w-11 h-1.5 rounded-full bg-[var(--muted)] opacity-35" />
            </div>

            {/* Panel Header */}
            <div className="px-6 py-4 bg-[var(--raised)] border-b border-[var(--line)] flex items-start justify-between gap-3 shrink-0">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Marker
                    kind={HONESTY_BADGE[activeEntry.status].kind}
                    label={HONESTY_BADGE[activeEntry.status].label}
                  />
                  <span className="text-[12px] font-medium text-[var(--muted)]">
                    · {activeEntry.area}
                  </span>
                </div>
                <h2 className="font-display font-semibold text-[19px] text-[var(--ink)] leading-snug">
                  {activeEntry.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={portfolio.closeExplainPanel}
                aria-label="Close explanation panel"
                className="min-w-[44px] min-h-[44px] px-3.5 rounded-full bg-[var(--surface-2)] text-[13px] font-medium text-[var(--ink)] hover:bg-[var(--surface)] cursor-pointer shrink-0"
              >
                Close
              </button>
            </div>

            {/* Scrollable Explanation Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5 text-[14.5px] leading-relaxed">
              {/* Interactive Quick Actions */}
              {(activeEntry.tryItLabel ||
                portfolio.currentRoute.split('?')[0] !== activeEntry.targetRoute) && (
                <div className="p-3.5 rounded-[18px] bg-[var(--raised)] alba-e1 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {activeEntry.tryItLabel && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => void handleTryIt(activeEntry)}
                      >
                        {activeEntry.tryItLabel}
                      </Button>
                    )}
                    {portfolio.currentRoute.split('?')[0] !==
                      activeEntry.targetRoute && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          if (portfolio.splitView.enabled) {
                            portfolio.disableSplitView();
                          }
                          portfolio.navigateTo(
                            activeEntry.targetRoute,
                            activeEntry.targetRole
                          );
                        }}
                      >
                        Take me there ({activeEntry.targetRoute})
                      </Button>
                    )}
                  </div>
                  {tryItFeedback && (
                    <p
                      role="status"
                      className="text-[13px] font-medium text-[var(--brand)]"
                    >
                      {tryItFeedback}
                    </p>
                  )}
                </div>
              )}

              <section className="space-y-1">
                <h3 className="font-display font-semibold text-[14px] text-[var(--ink)]">
                  Why it is designed this way
                </h3>
                <p className="text-[var(--ink-2)]">{activeEntry.why}</p>
              </section>

              <section className="space-y-1">
                <h3 className="font-display font-semibold text-[14px] text-[var(--ink)]">
                  How it works
                </h3>
                <p className="text-[var(--ink-2)]">{activeEntry.how}</p>
              </section>

              {workedExample && (
                <section className="p-4 rounded-[18px] bg-[var(--raised)] alba-e1 space-y-1">
                  <div className="text-[12px] font-semibold text-[var(--brand)]">
                    Worked example · {workedExample.title}
                  </div>
                  <div className="text-[13px] text-[var(--muted)]">
                    Input: {workedExample.inputSummary}
                  </div>
                  <div className="text-[13.5px] font-medium text-[var(--ink)]">
                    Output: {workedExample.outputSummary}
                  </div>
                </section>
              )}

              {snippet && (
                <section className="space-y-1.5">
                  <div className="flex items-center justify-between text-[13px]">
                    <h3 className="font-display font-semibold text-[14px] text-[var(--ink)]">
                      Real implementation snippet
                    </h3>
                    <span className="text-[12px] text-[var(--muted)] tabular-nums">
                      {snippet.lineCount} lines
                    </span>
                  </div>
                  <CodeBlock
                    code={snippet.code}
                    file={snippet.file}
                    startLine={snippet.startLine}
                    endLine={snippet.endLine}
                  />
                </section>
              )}

              <section className="space-y-1">
                <h3 className="font-display font-semibold text-[14px] text-[var(--ink)]">
                  Trade-offs
                </h3>
                <p className="text-[var(--ink-2)]">{activeEntry.tradeoffs}</p>
              </section>

              <section className="space-y-1">
                <h3 className="font-display font-semibold text-[14px] text-[var(--ink)]">
                  What we would build next
                </h3>
                <p className="text-[var(--ink-2)]">{activeEntry.next}</p>
              </section>

              {activeEntry.relatedIds.length > 0 && (
                <section className="space-y-2 pt-2 border-t border-[var(--line)]">
                  <h3 className="font-display font-semibold text-[13px] text-[var(--muted)]">
                    Related parts of the system
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {activeEntry.relatedIds.map((relId) => {
                      const rel = EXPLANATIONS[relId];
                      if (!rel) return null;
                      return (
                        <button
                          key={relId}
                          type="button"
                          onClick={() => portfolio.openExplainEntry(relId)}
                          className="min-h-[36px] px-3 py-1 rounded-full bg-[var(--raised)] text-[13px] font-medium text-[var(--ink)] hover:bg-[var(--brand-soft)] hover:text-[var(--brand)] alba-e1 cursor-pointer transition-colors"
                        >
                          {rel.title}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 bg-[var(--raised)] border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => cycleNextInArea(activeEntry)}
              >
                Next in {activeEntry.area} →
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => portfolio.toggleExplainMode(false)}
              >
                Exit Explain mode (Esc)
              </Button>
            </div>
          </aside>
        </div>
      )}
    </>
  );
};
