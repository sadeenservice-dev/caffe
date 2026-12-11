import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../components/Button';
import { DrinkArt } from '../components/DrinkArt';
import { Marker } from '../components/Marker';
import { Numeral } from '../components/Numeral';
import { SurfaceShell } from '../components/SurfaceShell';
import { api, selectors, useAlbaState } from '../data/api';
import { DEMO_JOURNEYS, DemoJourney } from './journeys';

/**
 * #/demo — The Demo Director
 * A warm, welcoming hospitality hub asking "How do you want to see Alba?"
 * with five entry doors and live guided journey verification.
 */
export const DemoDirectorPage: React.FC = () => {
  const state = useAlbaState();
  const navigate = useNavigate();

  const waitEst = selectors.selectLiveWaitEstimate(state, false);
  const openOrders = selectors.selectOpenOrders(state);
  const shiftMetrics = selectors.selectActiveShiftMetrics(state);

  const demoNavItems = [
    { label: 'Demo Director', to: '/demo' },
    { label: 'Cashier POS', to: '/pos' },
    { label: 'Barista display', to: '/kds' },
    { label: 'Guest QR', to: '/t/table-3' },
    { label: 'Manager Admin', to: '/admin/overview' },
    { label: 'Design System', to: '/design-system' },
  ];

  const launchJourney = async (journey: DemoJourney, triggerRush = false) => {
    await api.setSession(journey.defaultRole);
    await api.setActiveJourney(journey.id, 0);
    if (triggerRush) {
      await api.runRushScenario();
    }
    navigate(journey.startRoute);
  };

  // The Five Doors specified in the brief
  const fiveDoors: {
    number: string;
    title: string;
    description: string;
    journeyId: DemoJourney['id'];
    artKey: 'latte' | 'espresso' | 'iced-latte' | 'croissant' | 'cold-brew';
    triggerRush?: boolean;
  }[] = [
    {
      number: '01',
      title: 'Take orders as the cashier',
      description:
        'Enter the tablet POS (#/pos), customize drinks with studio DrinkArt, see the wait estimate, and take cash or split payments.',
      journeyId: 'A',
      artKey: 'latte',
    },
    {
      number: '02',
      title: 'Run the bar as the barista',
      description:
        'Open the warm espresso barista display (#/kds), start and finish station tickets, and watch orders light up Ready across screens.',
      journeyId: 'B',
      artKey: 'espresso',
    },
    {
      number: '03',
      title: 'Order from the table as a guest',
      description:
        'Scan into Table 3 on a phone (#/t/table-3) with no login, submit a QR order, and follow the live progress bar.',
      journeyId: 'C',
      artKey: 'iced-latte',
    },
    {
      number: '04',
      title: 'Manage the café',
      description:
        'Inspect live shift revenue, reconcile and close the cash drawer (#/pos/shift), or review 14-day traces and stock (#/admin/overview).',
      journeyId: 'F',
      artKey: 'croissant',
    },
    {
      number: '05',
      title: 'Watch the morning rush',
      description:
        'Speed up the simulated clock, inject a wave of multi-drink orders, watch the wait estimate climb, and see suggested actions.',
      journeyId: 'D',
      artKey: 'cold-brew',
      triggerRush: true,
    },
  ];

  return (
    <SurfaceShell surface="demo" navItems={demoNavItems}>
      <div
        className="max-w-[1240px] w-full mx-auto px-4 sm:px-6 py-8 space-y-8"
        data-explain="domain-model"
      >
        {/* Hero Header Panel */}
        <section className="rounded-[28px] bg-[var(--raised)] p-6 sm:p-9 alba-e1 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] text-[13px] font-medium">
              {state.config.brandName} · One shared domain model, one store, one
              simulated clock
            </span>
            <h1 className="font-display font-semibold text-3xl sm:text-4xl text-[var(--ink)] tracking-[-0.015em]">
              How do you want to see {state.config.brandName}?
            </h1>
            <p className="text-[15.5px] text-[var(--ink-2)] leading-relaxed">
              Every surface below reads and writes to the same deterministic
              store. An order taken at the counter appears on the barista rail,
              updates the live wait estimate, depletes recipe ingredients, and
              books to the active shift.
            </p>
          </div>

          <div className="flex items-center gap-4 px-5 py-4 rounded-[20px] bg-[var(--surface)] shrink-0">
            <DrinkArt artKey="cappuccino" size={64} showBackdrop />
            <div className="space-y-1">
              <span className="text-[13px] text-[var(--muted)] block">
                Art direction
              </span>
              <span className="font-display font-semibold text-lg text-[var(--ink)] block">
                Warm hospitality
              </span>
              <button
                type="button"
                onClick={() => navigate('/design-system')}
                className="text-[13px] font-medium text-[var(--brand)] hover:underline cursor-pointer"
              >
                Inspect style tile & contrast table →
              </button>
            </div>
          </div>
        </section>

        {/* The Five Doors + Journey E */}
        <section aria-label="Entry doors" className="space-y-4">
          <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
            Choose an entry door
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {fiveDoors.map((door) => {
              const journey = DEMO_JOURNEYS.find(
                (j) => j.id === door.journeyId
              )!;
              return (
                <button
                  key={door.number}
                  type="button"
                  onClick={() => launchJourney(journey, door.triggerRush)}
                  className="p-6 rounded-[24px] bg-[var(--raised)] hover:bg-[var(--surface)] text-left flex flex-col justify-between gap-5 transition-all cursor-pointer group alba-e1 hover:alba-e2"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="px-3 py-1 rounded-full bg-[var(--brand-soft)] text-[13px] font-medium text-[var(--brand)]">
                        Door {door.number} · {journey.defaultRole}
                      </span>
                      <DrinkArt artKey={door.artKey} size={44} showBackdrop />
                    </div>
                    <h3 className="font-display font-semibold text-xl text-[var(--ink)]">
                      {door.title}
                    </h3>
                    <p className="text-[14px] text-[var(--ink-2)] leading-relaxed">
                      {door.description}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-[var(--line)] flex items-center justify-between text-[14px] font-medium text-[var(--brand)]">
                    <span>Enter as {journey.defaultRole}</span>
                    <span>→</span>
                  </div>
                </button>
              );
            })}

            {/* Door 6 / Journey E Highlight: Oat milk depletion */}
            {(() => {
              const journeyE = DEMO_JOURNEYS.find((j) => j.id === 'E')!;
              return (
                <button
                  type="button"
                  onClick={() => launchJourney(journeyE)}
                  className="p-6 rounded-[24px] bg-[var(--raised)] hover:bg-[var(--surface)] text-left flex flex-col justify-between gap-5 transition-all cursor-pointer group alba-e1 hover:alba-e2"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="px-3 py-1 rounded-full bg-[var(--surface-2)] text-[13px] font-medium text-[var(--caramel)]">
                        Door 06 · Auto-availability
                      </span>
                      <DrinkArt
                        artKey="flat-white"
                        milk="Oat"
                        size={44}
                        showBackdrop
                      />
                    </div>
                    <h3 className="font-display font-semibold text-xl text-[var(--ink)]">
                      {journeyE.doorLabel}
                    </h3>
                    <p className="text-[14px] text-[var(--ink-2)] leading-relaxed">
                      {journeyE.subtitle}
                    </p>
                  </div>
                  <div className="pt-3 border-t border-[var(--line)] flex items-center justify-between text-[14px] font-medium text-[var(--brand)]">
                    <span>Start Journey E</span>
                    <span>→</span>
                  </div>
                </button>
              );
            })()}
          </div>
        </section>

        {/* Live Store Snapshot & Guided Journey Checklist */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-[28px] bg-[var(--raised)] p-6 sm:p-7 space-y-4 alba-e1">
            <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
              Guided journeys (A–F) live verification status
            </h2>
            <div className="divide-y divide-[var(--line)]">
              {DEMO_JOURNEYS.map((j) => {
                const doneCount = j.steps.filter((s) => s.check(state)).length;
                const allDone = doneCount === j.steps.length;
                return (
                  <div
                    key={j.id}
                    className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-display font-semibold text-[15px] text-[var(--ink)]">
                        {j.title}
                      </div>
                      <div className="text-[13px] text-[var(--muted)]">
                        {doneCount} of {j.steps.length} conditions satisfied in
                        store
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <Marker
                        kind={allDone ? 'ready' : 'in-progress'}
                        label={
                          allDone
                            ? 'Complete'
                            : `${doneCount}/${j.steps.length} steps`
                        }
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => launchJourney(j, j.id === 'D')}
                      >
                        Load Journey {j.id}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 rounded-[28px] bg-[var(--raised)] p-6 sm:p-7 space-y-5 alba-e1">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                Single truth store snapshot
              </h2>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => api.resetDemo()}
              >
                Reset demo seed
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-4 text-[13px]">
              <div className="p-4 rounded-[20px] bg-[var(--surface)] space-y-1">
                <span className="text-[var(--muted)] block">
                  Open orders mid-flight
                </span>
                <Numeral
                  value={openOrders.length}
                  className="font-display font-semibold text-2xl text-[var(--ink)]"
                />
              </div>
              <div className="p-4 rounded-[20px] bg-[var(--surface)] space-y-1">
                <span className="text-[var(--muted)] block">
                  Live wait estimate
                </span>
                <span className="font-display font-semibold text-2xl text-[var(--ink)] block">
                  {waitEst.formattedRange}
                </span>
              </div>
              <div className="p-4 rounded-[20px] bg-[var(--surface)] space-y-1">
                <span className="text-[var(--muted)] block">
                  Oat milk on hand
                </span>
                <Numeral
                  value={state.ingredients['ing-oat-milk']?.onHand || 0}
                  suffix=" ml"
                  className="font-display font-semibold text-2xl text-[var(--ink)]"
                />
              </div>
              <div className="p-4 rounded-[20px] bg-[var(--surface)] space-y-1">
                <span className="text-[var(--muted)] block">
                  Expected shift cash
                </span>
                <Numeral
                  value={shiftMetrics?.expectedCashCents || 0}
                  isCents
                  className="font-display font-semibold text-2xl text-[var(--ink)]"
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </SurfaceShell>
  );
};
