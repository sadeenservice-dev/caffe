import React, { useEffect, useState } from 'react';
import { useAlbaState } from '../data/api';
import { getTourDefinition } from '../demo/journeys';
import { usePortfolio } from '../portfolio/PortfolioContext';
import { Button } from './Button';
import { Marker } from './Marker';

/**
 * Layer 2 · Guide (JourneyBar)
 *
 * Strict Calm & Non-Competition Rules:
 * - Renders NULL when no tour is active and no completion summary is showing.
 *   (Product surfaces stay 100% clean during Layer 1 "Use".)
 * - When Explain panel opens, collapses to a tiny non-blocking dot.
 * - Highlights active target element briefly (600ms) with a 2px --brand focus ring.
 */
export const JourneyBar: React.FC = () => {
  const state = useAlbaState();
  const portfolio = usePortfolio();
  const currentPathname = portfolio.currentRoute.split('?')[0] || '/';

  const [highlightRect, setHighlightRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const [busyShowMe, setBusyShowMe] = useState(false);

  const effectiveTourId =
    portfolio.tour.tourId || state.activeJourneyId || null;
  const tourDef = getTourDefinition(effectiveTourId);

  const steps = tourDef?.steps ?? [];
  const stepIndex = Math.min(
    Math.max(0, portfolio.tour.stepIndex),
    Math.max(0, steps.length - 1)
  );
  const currentStep = steps[stepIndex];
  const isStepSatisfied = currentStep ? currentStep.check(state) : false;
  const isDoneForYou = currentStep
    ? portfolio.tour.doneForYouStepIds.includes(currentStep.id)
    : false;

  // Brief 2px --brand focus ring (600ms) around current step target
  useEffect(() => {
    if (
      !tourDef ||
      !currentStep?.targetSelector ||
      portfolio.tour.collapsed
    ) {
      setHighlightRect(null);
      return;
    }

    const selector = currentStep.targetSelector;
    const findAndHighlight = () => {
      const el = document.querySelector(selector) as HTMLElement | null;
      if (!el) {
        setHighlightRect(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        setHighlightRect(null);
        return;
      }
      setHighlightRect({
        top: rect.top - 4,
        left: rect.left - 4,
        width: rect.width + 8,
        height: rect.height + 8,
      });
    };

    const tStart = window.setTimeout(findAndHighlight, 120);
    const tEnd = window.setTimeout(() => setHighlightRect(null), 900);

    return () => {
      window.clearTimeout(tStart);
      window.clearTimeout(tEnd);
      setHighlightRect(null);
    };
  }, [tourDef?.id, currentStep?.id, currentStep?.targetSelector, currentPathname, portfolio.tour.collapsed]);

  // 1. Completion card ("What you saw")
  if (!tourDef && portfolio.tour.completedSummary) {
    const summary = portfolio.tour.completedSummary;
    return (
      <aside
        aria-label="Tour complete summary"
        className="w-full px-4 sm:px-6 pt-3 pb-1 z-30"
      >
        <div className="max-w-[960px] mx-auto px-5 py-4 rounded-[24px] bg-[var(--raised)] alba-e2 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <Marker kind="ready" label="What you saw" />
            <h2 className="font-display font-semibold text-[16px] text-[var(--ink)]">
              {summary.tourTitle} complete ({summary.totalSteps} steps)
            </h2>
            <p className="text-[13px] text-[var(--ink-2)]">
              Every action ran against one shared store, updating the counter POS,
              dark-roast bar display, guest status tracker, and manager ledger together.
              {summary.doneForYouCount > 0
                ? ` (${summary.doneForYouCount} step${summary.doneForYouCount === 1 ? '' : 's'} shown automatically.)`
                : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                portfolio.dismissTourSummary();
              }}
            >
              Keep exploring
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                portfolio.dismissTourSummary();
                portfolio.disableSplitView();
                portfolio.navigateTo('/about');
              }}
            >
              Read the case study
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                portfolio.dismissTourSummary();
                portfolio.disableSplitView();
                portfolio.navigateTo('/');
              }}
            >
              Front door
            </Button>
          </div>
        </div>
      </aside>
    );
  }

  // 2. Hidden completely during Layer 1 ("Explore on my own")
  if (!tourDef || !currentStep) {
    return null;
  }

  // 3. Collapsed to a small pill dot (e.g. while Explain Mode is open or user collapsed it)
  if (portfolio.tour.collapsed) {
    return (
      <div className="w-full px-4 sm:px-6 pt-2.5 pb-1 flex justify-center z-20">
        <button
          type="button"
          onClick={() => portfolio.setTourCollapsed(false)}
          aria-label={`Resume tour (${tourDef.title}, step ${stepIndex + 1} of ${steps.length})`}
          className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[var(--raised)] alba-e1 text-[13px] font-medium text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
        >
          <span className="font-semibold text-[var(--brand)]">
            Step {stepIndex + 1} of {steps.length}
          </span>
          <span className="text-[var(--ink-2)] truncate max-w-[200px]">
            {currentStep.title}
          </span>
          <span className="text-[var(--brand)] underline underline-offset-2">
            Resume
          </span>
        </button>
      </div>
    );
  }

  const isOnExpectedRoute =
    currentPathname === currentStep.route ||
    (tourDef.id === 'quick' &&
      portfolio.splitView.enabled &&
      (currentStep.route === portfolio.splitView.leftRoute ||
        currentStep.route === portfolio.splitView.rightRoute));

  const isLastStep = stepIndex >= steps.length - 1;

  const handleAdvance = (advanceMethod: 'next' | 'skip') => {
    if (isLastStep) {
      portfolio.finishTour({
        tourTitle: tourDef.title,
        totalSteps: steps.length,
        doneForYouCount: portfolio.tour.doneForYouStepIds.length,
      });
      return;
    }
    const nextIdx = stepIndex + 1;
    const nextStep = steps[nextIdx];
    portfolio.setTourStepIndex(nextIdx);
    if (nextStep) {
      if (
        !(
          tourDef.id === 'quick' &&
          portfolio.splitView.enabled &&
          portfolio.isDesktopWide &&
          (nextStep.route === '/pos' || nextStep.route === '/kds')
        )
      ) {
        if (nextStep.route === '/admin/inventory' && portfolio.splitView.enabled) {
          portfolio.disableSplitView();
        }
        portfolio.navigateTo(nextStep.route, nextStep.role);
      } else if (nextStep.role) {
        // Ensure session matches if needed
      }
    }
    void advanceMethod;
  };

  const handleBack = () => {
    if (stepIndex <= 0) return;
    const prevIdx = stepIndex - 1;
    const prevStep = steps[prevIdx];
    portfolio.setTourStepIndex(prevIdx);
    if (prevStep) {
      portfolio.navigateTo(prevStep.route, prevStep.role);
    }
  };

  const handleShowMe = async () => {
    if (!currentStep.showMe || busyShowMe) return;
    setBusyShowMe(true);
    try {
      await currentStep.showMe();
      portfolio.markStepDoneForYou(currentStep.id);
    } finally {
      setBusyShowMe(false);
    }
  };

  return (
    <>
      <aside
        aria-label={`Guided tour: ${tourDef.title}`}
        data-explain="event-bus-and-commands"
        className="w-full px-4 sm:px-6 pt-2.5 pb-1 z-30"
      >
        <div className="max-w-[1240px] mx-auto px-4 sm:px-5 py-3 rounded-[24px] bg-[var(--raised)] alba-e2 text-[13px] space-y-2.5">
          {/* Top compact status row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] font-semibold tabular-nums">
                Step {stepIndex + 1} of {steps.length}
              </span>
              <span className="font-display font-semibold text-[14px] text-[var(--ink)] truncate">
                {currentStep.title}
              </span>
              {isStepSatisfied ? (
                <Marker
                  kind="ready"
                  label={isDoneForYou ? 'Done for you' : 'Verified'}
                />
              ) : (
                <Marker kind="in-progress" label={tourDef.title} />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {!isOnExpectedRoute && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    portfolio.navigateTo(currentStep.route, currentStep.role)
                  }
                >
                  Take me there
                </Button>
              )}

              {currentStep.showMe && !isStepSatisfied && (
                <Button
                  variant="tonal"
                  size="sm"
                  disabled={busyShowMe}
                  onClick={handleShowMe}
                >
                  {busyShowMe ? 'Running…' : 'Show me'}
                </Button>
              )}

              {stepIndex > 0 && (
                <Button variant="ghost" size="sm" onClick={handleBack}>
                  Back
                </Button>
              )}

              <Button
                variant="primary"
                size="sm"
                disabled={!isStepSatisfied}
                disabledReason="Complete this step (or use Show me / Skip step) to continue."
                onClick={() => handleAdvance('next')}
              >
                {isLastStep ? 'Finish tour' : 'Next →'}
              </Button>

              {!isStepSatisfied && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleAdvance('skip')}
                >
                  Skip step
                </Button>
              )}

              <button
                type="button"
                onClick={() => portfolio.setTourCollapsed(true)}
                aria-label="Collapse tour bar to a dot"
                className="min-h-[36px] px-2.5 rounded-full text-[13px] text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
              >
                Collapse
              </button>

              <button
                type="button"
                onClick={() => portfolio.endTour()}
                className="min-h-[36px] px-2.5 rounded-full text-[13px] text-[var(--muted)] hover:text-[var(--danger)] hover:bg-[var(--surface-2)] cursor-pointer transition-colors"
              >
                End tour
              </button>
            </div>
          </div>

          {/* Instruction + Cross-surface result */}
          <div className="flex flex-col md:flex-row md:items-baseline justify-between gap-2 text-[13px]">
            <p className="text-[var(--ink)]">
              <strong className="font-semibold">Do this:</strong>{' '}
              {currentStep.instruction}
            </p>
            <p className="text-[var(--muted)] shrink-0 md:max-w-md md:text-right">
              <strong className="text-[var(--ink-2)] font-medium">
                Across screens:
              </strong>{' '}
              {currentStep.crossSurfaceEffect}
            </p>
          </div>
        </div>
      </aside>

      {/* Non-blocking 2px --brand focus ring on step target */}
      {highlightRect && (
        <div
          aria-hidden="true"
          className="fixed z-40 pointer-events-none rounded-[20px] ring-2 ring-[var(--brand)] ring-offset-2 ring-offset-[var(--bg)] transition-opacity duration-500"
          style={{
            top: highlightRect.top,
            left: highlightRect.left,
            width: highlightRect.width,
            height: highlightRect.height,
          }}
        />
      )}
    </>
  );
};
