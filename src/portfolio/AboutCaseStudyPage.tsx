import React, { useEffect, useState } from 'react';
import { Button } from '../components/Button';
import { JourneyBar } from '../components/JourneyBar';
import { Marker } from '../components/Marker';
import { useAlbaState } from '../data/api';
import { PORTFOLIO_CONFIG } from '../domain/config';
import { SessionRole } from '../domain/types';
import factsJson from '../generated/facts.json';
import { usePortfolio } from './PortfolioContext';

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(fg: string, bg: string): number {
  const a = hexLuminance(fg);
  const b = hexLuminance(bg);
  return Number(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(2));
}

const SECTIONS = [
  { id: 'overview', label: 'Architecture' },
  { id: 'events', label: 'Event catalog' },
  { id: 'honesty', label: 'Live vs simulated' },
  { id: 'design', label: 'Warm hospitality' },
  { id: 'quality', label: 'Quality & metrics' },
  { id: 'next', label: 'What next & role' },
] as const;

export const AboutCaseStudyPage: React.FC = () => {
  const state = useAlbaState();
  const portfolio = usePortfolio();
  const [eventFilter, setEventFilter] = useState('');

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

  const jumpToExplain = (explainId: string, route: string, role: SessionRole) => {
    portfolio.disableSplitView();
    portfolio.navigateTo(route, role);
    portfolio.openExplainEntry(explainId);
  };

  const jumpToRun = (route: string, role: SessionRole) => {
    portfolio.disableSplitView();
    portfolio.navigateTo(route, role);
  };

  const filteredEvents = factsJson.eventCatalog.filter((row) => {
    if (!eventFilter.trim()) return true;
    const q = eventFilter.trim().toLowerCase();
    return (
      row.type.toLowerCase().includes(q) ||
      row.producer.toLowerCase().includes(q) ||
      row.effects.toLowerCase().includes(q)
    );
  });

  const contrastRows = [
    { label: 'Oat body text (--ink on --bg)', ratio: contrastRatio('#3D3730', '#F4EFE7'), target: '7:1 – 12:1' },
    { label: 'Oat primary CTA (--brand-ink on --brand)', ratio: contrastRatio('#F7F5EF', '#2F5D4A'), target: '>= 4.5:1' },
    { label: 'Oat muted text (--muted on --surface)', ratio: contrastRatio('#6A6259', '#FBF8F3'), target: '>= 4.5:1' },
    { label: 'Espresso body text (--ink on --bg)', ratio: contrastRatio('#D6CEC0', '#171411'), target: '7:1 – 12:1' },
    { label: 'Espresso primary CTA (--brand-ink on --brand)', ratio: contrastRatio('#14201A', '#8CC3A6'), target: '>= 4.5:1' },
  ];

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[var(--bg)] text-[var(--ink)]">
      <JourneyBar />

      {/* Top Navigation Header */}
      <header className="px-4 sm:px-7 py-3 bg-[var(--surface)] border-b border-[var(--line)] sticky top-0 z-20">
        <div className="max-w-[1140px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => portfolio.navigateTo('/')}
              className="font-display font-semibold text-[18px] text-[var(--ink)] hover:text-[var(--brand)] cursor-pointer"
            >
              ← {state.config.brandName}
            </button>
            <span className="text-[13px] text-[var(--muted)]">
              Architecture & Case Study
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                portfolio.setThemePreference(isDark ? 'light' : 'dark')
              }
              className="min-h-[38px] px-3.5 rounded-full bg-[var(--surface-2)] text-[13px] font-medium text-[var(--ink)] cursor-pointer"
            >
              {isDark ? 'Dark espresso' : 'Light oat'}
            </button>
            <Button
              variant="primary"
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
                portfolio.startTour('quick', { route: '/pos', role: 'CASHIER' });
              }}
            >
              Try 60s quick look →
            </Button>
          </div>
        </div>
      </header>

      <div className="max-w-[1140px] w-full mx-auto px-4 sm:px-7 pt-8 pb-20 sm:pb-12 grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Sticky Section Navigation */}
        <aside className="lg:col-span-3">
          <nav
            aria-label="Case study sections"
            className="lg:sticky lg:top-20 flex lg:flex-col gap-1.5 overflow-x-auto pb-2 lg:pb-0"
          >
            {SECTIONS.map((sec) => (
              <a
                key={sec.id}
                href={`#/about#${sec.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  document
                    .getElementById(sec.id)
                    ?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="px-3.5 py-2 rounded-full lg:rounded-[14px] bg-[var(--surface)] hover:bg-[var(--raised)] text-[13.5px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] whitespace-nowrap transition-colors"
              >
                {sec.label}
              </a>
            ))}
          </nav>
        </aside>

        {/* Main 68ch Reading Column */}
        <main className="lg:col-span-9 max-w-[68ch] space-y-12">
          {/* 1. Architecture & System Overview */}
          <section id="overview" className="space-y-4">
            <h1 className="font-display font-semibold text-[28px] sm:text-[36px] leading-[1.2] text-[var(--ink)]">
              Building a connected café ecosystem on one store
            </h1>
            <p className="text-[15.5px] text-[var(--ink-2)] leading-relaxed">
              Most café demos are isolated menu grids bolted to a fake cart.{' '}
              {state.config.brandName} models the operational coupling between four
              real roles—Cashier POS, Barista Display (KDS), Customer Table QR,
              and Manager Admin—reading and writing through{' '}
              <code>src/data/api.ts</code> over one deterministic state store and
              integer-cent money model.
            </p>

            <div className="flex flex-wrap gap-2.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => jumpToRun('/pos', 'CASHIER')}
              >
                See Cashier POS running →
              </Button>
              <Button
                variant="tonal"
                size="sm"
                onClick={() =>
                  jumpToExplain('wait-estimate', '/kds', 'BARISTA')
                }
              >
                Open Wait Engine explanation
              </Button>
            </div>

            {/* Inline SVG Architecture Diagram */}
            <figure className="p-5 rounded-[24px] bg-[var(--raised)] alba-e1 space-y-2">
              <svg
                viewBox="0 0 640 220"
                role="img"
                aria-label="Architecture diagram: 4 surfaces issue commands through src/data/api.ts to pure engines and AlbaStore, broadcasting events back to selectors."
                className="w-full h-auto"
              >
                <g
                  fill="var(--surface)"
                  stroke="var(--line)"
                  strokeWidth="1.5"
                  fontFamily="var(--font-display)"
                  fontSize="12"
                >
                  <rect x="16" y="16" width="136" height="42" rx="14" />
                  <text x="84" y="41" textAnchor="middle" fill="var(--ink)" fontWeight="600">
                    Cashier POS
                  </text>
                  <rect x="172" y="16" width="136" height="42" rx="14" />
                  <text x="240" y="41" textAnchor="middle" fill="var(--ink)" fontWeight="600">
                    Barista KDS
                  </text>
                  <rect x="332" y="16" width="136" height="42" rx="14" />
                  <text x="400" y="41" textAnchor="middle" fill="var(--ink)" fontWeight="600">
                    Customer QR
                  </text>
                  <rect x="488" y="16" width="136" height="42" rx="14" />
                  <text x="556" y="41" textAnchor="middle" fill="var(--ink)" fontWeight="600">
                    Manager Admin
                  </text>
                </g>

                <g stroke="var(--brand)" strokeWidth="2" opacity="0.7">
                  <line x1="84" y1="58" x2="250" y2="92" />
                  <line x1="240" y1="58" x2="290" y2="92" />
                  <line x1="400" y1="58" x2="350" y2="92" />
                  <line x1="556" y1="58" x2="390" y2="92" />
                </g>

                <rect
                  x="110"
                  y="92"
                  width="420"
                  height="40"
                  rx="20"
                  fill="var(--brand-soft)"
                  stroke="var(--brand)"
                  strokeWidth="1.5"
                />
                <text
                  x="320"
                  y="116"
                  textAnchor="middle"
                  fill="var(--brand)"
                  fontSize="12.5"
                  fontWeight="600"
                  fontFamily="var(--font-display)"
                >
                  src/data/api.ts · Commands & Pure Selectors
                </text>

                <line x1="320" y1="132" x2="320" y2="156" stroke="var(--brand)" strokeWidth="2" />

                <rect
                  x="48"
                  y="156"
                  width="544"
                  height="48"
                  rx="18"
                  fill="var(--surface)"
                  stroke="var(--line)"
                  strokeWidth="1.5"
                />
                <text
                  x="320"
                  y="177"
                  textAnchor="middle"
                  fill="var(--ink)"
                  fontSize="12.5"
                  fontWeight="600"
                  fontFamily="var(--font-display)"
                >
                  AlbaStore · Pure Engines (Wait · Rush · Stock · Priority · Pricing)
                </text>
                <text
                  x="320"
                  y="194"
                  textAnchor="middle"
                  fill="var(--muted)"
                  fontSize="11.5"
                  fontFamily="var(--font-sans)"
                >
                  Deterministic PRNG + Simulated Clock + Integer Cents + Local Broadcast
                </text>
              </svg>
              <figcaption className="text-[13px] text-[var(--muted)]">
                Figure 1 — Every UI surface is a pure projection over AlbaStore.
              </figcaption>
            </figure>

            {/* Inline SVG Entity Relationship Diagram */}
            <figure className="p-5 rounded-[24px] bg-[var(--raised)] alba-e1 space-y-2">
              <svg
                viewBox="0 0 640 160"
                role="img"
                aria-label="Entity relationship diagram linking Order, StationTicket, Product, Ingredient, StockMovement, and Shift."
                className="w-full h-auto"
              >
                <g fill="var(--surface)" stroke="var(--line)" strokeWidth="1.5" fontSize="11.5" fontFamily="var(--font-display)">
                  <rect x="16" y="20" width="110" height="44" rx="12" />
                  <text x="71" y="46" textAnchor="middle" fill="var(--ink)" fontWeight="600">Order</text>

                  <rect x="160" y="20" width="124" height="44" rx="12" />
                  <text x="222" y="46" textAnchor="middle" fill="var(--ink)" fontWeight="600">StationTicket</text>

                  <rect x="320" y="20" width="124" height="44" rx="12" />
                  <text x="382" y="46" textAnchor="middle" fill="var(--ink)" fontWeight="600">Product / Recipe</text>

                  <rect x="480" y="20" width="144" height="44" rx="12" />
                  <text x="552" y="46" textAnchor="middle" fill="var(--ink)" fontWeight="600">Ingredient</text>

                  <rect x="160" y="96" width="124" height="44" rx="12" />
                  <text x="222" y="122" textAnchor="middle" fill="var(--ink)" fontWeight="600">Shift Drawer</text>

                  <rect x="480" y="96" width="144" height="44" rx="12" />
                  <text x="552" y="122" textAnchor="middle" fill="var(--ink)" fontWeight="600">StockMovement</text>
                </g>
                <g stroke="var(--brand)" strokeWidth="1.8" opacity="0.7">
                  <line x1="126" y1="42" x2="160" y2="42" />
                  <line x1="284" y1="42" x2="320" y2="42" />
                  <line x1="444" y1="42" x2="480" y2="42" />
                  <line x1="71" y1="64" x2="160" y2="118" />
                  <line x1="552" y1="64" x2="552" y2="96" />
                </g>
              </svg>
              <figcaption className="text-[13px] text-[var(--muted)]">
                Figure 2 — Core domain entities ({factsJson.entityTypeCount} interfaces in{' '}
                <code>src/domain/types.ts</code>).
              </figcaption>
            </figure>
          </section>

          {/* 2. Generated Event-to-Effect Catalog */}
          <section id="events" className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display font-semibold text-[22px] text-[var(--ink)]">
                  Domain event catalog ({factsJson.eventTypeCount} event types)
                </h2>
                <p className="text-[14px] text-[var(--ink-2)]">
                  Generated directly from <code>DomainEventType</code> at build
                  time.
                </p>
              </div>
              <input
                type="search"
                value={eventFilter}
                onChange={(e) => setEventFilter(e.target.value)}
                placeholder="Filter events (e.g. Stock, Rush)..."
                aria-label="Filter domain events"
                className="px-3.5 py-2 rounded-[14px] bg-[var(--raised)] text-[13.5px] text-[var(--ink)] border border-[var(--line)] min-w-[220px]"
              />
            </div>

            <div className="rounded-[24px] bg-[var(--raised)] alba-e1 overflow-hidden">
              <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                <table className="w-full text-left text-[13.5px]">
                  <thead className="bg-[var(--surface)] border-b border-[var(--line)] text-[var(--muted)]">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Event type</th>
                      <th className="py-3 px-4 font-semibold">Producer</th>
                      <th className="py-3 px-4 font-semibold">Cross-surface effect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]">
                    {filteredEvents.map((row) => (
                      <tr key={row.type}>
                        <td className="py-2.5 px-4 font-mono text-[12.5px] text-[var(--ink)] whitespace-nowrap">
                          {row.type}
                        </td>
                        <td className="py-2.5 px-4 text-[var(--ink-2)] whitespace-nowrap">
                          {row.producer}
                        </td>
                        <td className="py-2.5 px-4 text-[var(--ink-2)]">
                          {row.effects}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* 3. Live vs Simulated Honesty Table */}
          <section id="honesty" className="space-y-4">
            <h2 className="font-display font-semibold text-[22px] text-[var(--ink)]">
              Honesty ledger: live vs. simulated vs. out of scope
            </h2>
            <div className="rounded-[24px] bg-[var(--raised)] alba-e1 divide-y divide-[var(--line)]">
              {[
                {
                  kind: 'available' as const,
                  badge: 'Live client logic',
                  title: 'State machines, stock depletion, days of cover & drawer math',
                  detail:
                    'Order/ticket transitions, recipe ingredient depletion, 14-day days of cover, integer-cent tax/tip/split rounding, shift cash reconciliation, and rush pause rules all execute deterministically in browser TypeScript.',
                },
                {
                  kind: 'low' as const,
                  badge: 'Simulated',
                  title: 'Payment terminals, simulated Tue 08:10 clock & local storage sync',
                  detail:
                    'Card/Apple Pay reader decline toggles and accelerated 5x/20x time playback simulate physical hardware and time without external APIs.',
                },
                {
                  kind: 'neutral' as const,
                  badge: 'Not in demo',
                  title: 'Cloud database, multi-terminal WebSockets & receipt printers',
                  detail:
                    'Designed behind src/data/api.ts so a real backend can swap in cleanly, while staying 100% client-side runnable offline here.',
                },
              ].map((item) => (
                <div key={item.title} className="p-5 space-y-1.5">
                  <Marker kind={item.kind} label={item.badge} />
                  <h3 className="font-display font-semibold text-[16px] text-[var(--ink)]">
                    {item.title}
                  </h3>
                  <p className="text-[14px] text-[var(--ink-2)]">{item.detail}</p>
                </div>
              ))}
            </div>
          </section>

          {/* 4. Warm Hospitality Design System & Tap Budgets */}
          <section id="design" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display font-semibold text-[22px] text-[var(--ink)]">
                Warm hospitality: contrast & calm tap budgets
              </h2>
              <Button
                variant="tonal"
                size="sm"
                onClick={() =>
                  jumpToExplain(
                    'design-system-tokens',
                    '/design-system',
                    'CASHIER'
                  )
                }
              >
                Open design tokens explanation
              </Button>
            </div>

            <div className="rounded-[24px] bg-[var(--raised)] alba-e1 overflow-hidden">
              <table className="w-full text-left text-[13.5px]">
                <thead className="bg-[var(--surface)] border-b border-[var(--line)] text-[var(--muted)]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Color pair</th>
                    <th className="py-3 px-4 font-semibold">Ratio</th>
                    <th className="py-3 px-4 font-semibold">Target</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {contrastRows.map((c) => (
                    <tr key={c.label}>
                      <td className="py-2.5 px-4 text-[var(--ink)]">{c.label}</td>
                      <td className="py-2.5 px-4 font-mono font-semibold text-[var(--ok)] tabular-nums">
                        {c.ratio}:1
                      </td>
                      <td className="py-2.5 px-4 text-[var(--muted)]">{c.target}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-[24px] bg-[var(--raised)] alba-e1 overflow-hidden">
              <table className="w-full text-left text-[13.5px]">
                <thead className="bg-[var(--surface)] border-b border-[var(--line)] text-[var(--muted)]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Frequent task</th>
                    <th className="py-3 px-4 font-semibold">Budget</th>
                    <th className="py-3 px-4 font-semibold">How achieved</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  <tr>
                    <td className="py-2.5 px-4 text-[var(--ink)]">Default drink on POS</td>
                    <td className="py-2.5 px-4 font-semibold tabular-nums">1 tap</td>
                    <td className="py-2.5 px-4 text-[var(--ink-2)]">Whole-tile tap with Medium / Whole / Hot smart default</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 text-[var(--ink)]">Start or finish ticket on KDS</td>
                    <td className="py-2.5 px-4 font-semibold tabular-nums">1 tap</td>
                    <td className="py-2.5 px-4 text-[var(--ink-2)]">72px touch target across ticket card</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 text-[var(--ink)]">Jump to any surface from Dock</td>
                    <td className="py-2.5 px-4 font-semibold tabular-nums">2 taps</td>
                    <td className="py-2.5 px-4 text-[var(--ink-2)]">Dock trigger -&gt; Role or destination pill</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* 5. Quality & Build-Time Facts */}
          <section id="quality" className="space-y-4">
            <h2 className="font-display font-semibold text-[22px] text-[var(--ink)]">
              Measured build-time quality metrics
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
              {[
                { label: 'Automated tests', value: String(factsJson.tests.totalTests) },
                { label: 'Explain entries', value: String(factsJson.explainEntryCount) },
                { label: 'Verified <=20L snippets', value: String(factsJson.snippetCount) },
                { label: 'Store commands', value: String(factsJson.commandCount) },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="p-4 rounded-[20px] bg-[var(--raised)] alba-e1 space-y-1"
                >
                  <div className="font-display font-semibold text-[24px] text-[var(--ink)] tabular-nums">
                    {stat.value}
                  </div>
                  <div className="text-[13px] text-[var(--muted)]">{stat.label}</div>
                </div>
              ))}
            </div>
          </section>

          {/* 6. What Next & Role */}
          <section id="next" className="p-6 rounded-[24px] bg-[var(--raised)] alba-e1 space-y-3">
            <h2 className="font-display font-semibold text-[20px] text-[var(--ink)]">
              Role, stack & what we would build next
            </h2>
            <p className="text-[14.5px] text-[var(--ink-2)]">
              Designed and engineered by{' '}
              <strong className="text-[var(--ink)]">
                {PORTFOLIO_CONFIG.builderName}
              </strong>{' '}
              ({PORTFOLIO_CONFIG.builderRole}). Built with React 19, TypeScript,
              Vite, Tailwind CSS v4, hand-written inline SVG Product Art &
              diagrams, and zero external UI kits.
            </p>
            <p className="text-[14px] text-[var(--ink-2)]">
              Next milestones for production rollout: swap{' '}
              <code>src/data/api.ts</code> to a real-time PostgreSQL +
              WebSocket server, add WebUSB/Star thermal cup sticker printing, and
              enable Stripe Terminal S700 hardware readers.
            </p>
            <div className="pt-2 flex flex-wrap gap-2.5">
              <Button variant="primary" size="sm" onClick={() => jumpToRun('/pos', 'CASHIER')}>
                Launch Cashier POS
              </Button>
              <Button variant="secondary" size="sm" onClick={() => portfolio.navigateTo('/')}>
                Back to Front door
              </Button>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
};
