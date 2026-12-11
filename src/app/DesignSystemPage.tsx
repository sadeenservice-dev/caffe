import React, { useEffect, useState } from 'react';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { MilkTone } from '../components/DrinkArt';
import { EmptyState } from '../components/EmptyState';
import { ErrorState } from '../components/ErrorState';
import { Field } from '../components/Field';
import { Ledger } from '../components/Ledger';
import { Marker } from '../components/Marker';
import { Numeral } from '../components/Numeral';
import { Chip, Panel } from '../components/Panel';
import { PhotoSlot } from '../components/PhotoSlot';
import { QRCode } from '../components/QRCode';
import { Sheet } from '../components/Sheet';
import { Skeleton } from '../components/Skeleton';
import { Stepper } from '../components/Stepper';
import { SurfaceShell } from '../components/SurfaceShell';
import { Tabs } from '../components/Tabs';
import { Tile } from '../components/Tile';
import { Timer } from '../components/Timer';
import { Toast, ToastItem } from '../components/Toast';
import { Trace } from '../components/Trace';
import { useAlbaState } from '../data/api';
import { DrinkArtKey, DrinkSizeName } from '../domain/types';

function hexToLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function calculateContrastRatio(hexA: string, hexB: string): number {
  const lumA = hexToLuminance(hexA);
  const lumB = hexToLuminance(hexB);
  const brightest = Math.max(lumA, lumB);
  const darkest = Math.min(lumA, lumB);
  return Number(((brightest + 0.05) / (darkest + 0.05)).toFixed(2));
}

export const OAT_CONTRAST_PAIRS = [
  { name: '--ink (#3D3730) on --bg (#F4EFE7)', fg: '#3D3730', bg: '#F4EFE7', target: '7:1 – 12:1 body' },
  { name: '--ink (#3D3730) on --surface (#FBF8F3)', fg: '#3D3730', bg: '#FBF8F3', target: '7:1 – 12:1 body' },
  { name: '--ink (#3D3730) on --surface-2 (#EFE9DE)', fg: '#3D3730', bg: '#EFE9DE', target: '7:1 – 12:1 body' },
  { name: '--ink-2 (#4D463F) on --bg (#F4EFE7)', fg: '#4D463F', bg: '#F4EFE7', target: '7:1 – 12:1 body' },
  { name: '--ink-2 (#4D463F) on --raised (#FFFFFF)', fg: '#4D463F', bg: '#FFFFFF', target: '7:1 – 12:1 body' },
  { name: '--muted (#6A6259) on --raised (#FFFFFF)', fg: '#6A6259', bg: '#FFFFFF', target: '≥ 4.5:1 muted' },
  { name: '--muted (#6A6259) on --surface (#FBF8F3)', fg: '#6A6259', bg: '#FBF8F3', target: '≥ 4.5:1 muted' },
  { name: '--muted (#6A6259) on --bg (#F4EFE7)', fg: '#6A6259', bg: '#F4EFE7', target: '≥ 4.5:1 muted' },
  { name: '--brand-ink (#F7F5EF) on --brand (#2F5D4A)', fg: '#F7F5EF', bg: '#2F5D4A', target: '≥ 4.5:1 primary' },
  { name: '--brand (#2F5D4A) on --brand-soft (#DDE8E0)', fg: '#2F5D4A', bg: '#DDE8E0', target: '≥ 4.5:1 selected' },
  { name: '--caramel (#965B33) on --raised (#FFFFFF)', fg: '#965B33', bg: '#FFFFFF', target: '≥ 4.5:1 accent' },
  { name: '--ok (#356B4C) on --raised (#FFFFFF)', fg: '#356B4C', bg: '#FFFFFF', target: '≥ 4.5:1 status' },
  { name: '--warn (#8F6113) on --raised (#FFFFFF)', fg: '#8F6113', bg: '#FFFFFF', target: '≥ 4.5:1 status' },
  { name: '--danger (#A64A3B) on --raised (#FFFFFF)', fg: '#A64A3B', bg: '#FFFFFF', target: '≥ 4.5:1 status' },
];

export const ESPRESSO_CONTRAST_PAIRS = [
  { name: '--ink (#D6CEC0) on --bg (#171411)', fg: '#D6CEC0', bg: '#171411', target: '7:1 – 12:1 body' },
  { name: '--ink (#D6CEC0) on --surface (#1F1B17)', fg: '#D6CEC0', bg: '#1F1B17', target: '7:1 – 12:1 body' },
  { name: '--ink (#D6CEC0) on --raised (#2F2923)', fg: '#D6CEC0', bg: '#2F2923', target: '7:1 – 12:1 body' },
  { name: '--ink-2 (#C2B9AC) on --bg (#171411)', fg: '#C2B9AC', bg: '#171411', target: '7:1 – 12:1 body' },
  { name: '--ink-2 (#C2B9AC) on --raised (#2F2923)', fg: '#C2B9AC', bg: '#2F2923', target: '7:1 – 12:1 body' },
  { name: '--muted (#A0978A) on --bg (#171411)', fg: '#A0978A', bg: '#171411', target: '≥ 4.5:1 muted' },
  { name: '--muted (#A0978A) on --surface (#1F1B17)', fg: '#A0978A', bg: '#1F1B17', target: '≥ 4.5:1 muted' },
  { name: '--muted (#A0978A) on --raised (#2F2923)', fg: '#A0978A', bg: '#2F2923', target: '≥ 4.5:1 muted' },
  { name: '--brand-ink (#14201A) on --brand (#8CC3A6)', fg: '#14201A', bg: '#8CC3A6', target: '≥ 4.5:1 primary' },
  { name: '--brand (#8CC3A6) on --brand-soft (#23362D)', fg: '#8CC3A6', bg: '#23362D', target: '≥ 4.5:1 selected' },
  { name: '--caramel (#D49A6A) on --surface (#1F1B17)', fg: '#D49A6A', bg: '#1F1B17', target: '≥ 4.5:1 accent' },
  { name: '--ok (#8CC3A6) on --surface (#1F1B17)', fg: '#8CC3A6', bg: '#1F1B17', target: '≥ 4.5:1 status' },
  { name: '--warn (#E0B35A) on --surface (#1F1B17)', fg: '#E0B35A', bg: '#1F1B17', target: '≥ 4.5:1 status' },
  { name: '--danger (#E58C7A) on --surface (#1F1B17)', fg: '#E58C7A', bg: '#1F1B17', target: '≥ 4.5:1 status' },
];

const ALL_ART_KEYS: DrinkArtKey[] = [
  'espresso',
  'double-espresso',
  'americano',
  'cappuccino',
  'latte',
  'flat-white',
  'mocha',
  'cortado',
  'iced-latte',
  'cold-brew',
  'iced-americano',
  'matcha-latte',
  'hot-chocolate',
  'chai-latte',
  'orange-juice',
  'sparkling-water',
  'tea-cup',
  'croissant',
  'almond-croissant',
  'banana-bread',
  'toastie',
];

export const DesignSystemPage: React.FC = () => {
  const state = useAlbaState();

  const [gallerySize, setGallerySize] = useState<DrinkSizeName>('Medium');
  const [galleryMilk, setGalleryMilk] = useState<MilkTone>('Oat');
  const [galleryTemp, setGalleryTemp] = useState<'Hot' | 'Iced'>('Hot');
  const [counterDemoValue, setCounterDemoValue] = useState(460);
  const [stepperDemo, setStepperDemo] = useState(2);
  const [activeTabDemo, setActiveTabDemo] = useState<'coffee' | 'tea' | 'bakery'>('coffee');
  const [selectedChip, setSelectedChip] = useState<'oat' | 'whole'>('oat');
  const [tilePulseKey, setTilePulseKey] = useState(0);
  const [staggerKey, setStaggerKey] = useState(0);
  const [sampleSheetOpen, setSampleSheetOpen] = useState(false);
  const [sampleDialogOpen, setSampleDialogOpen] = useState(false);
  const [sampleToast, setSampleToast] = useState<ToastItem | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(
    typeof window !== 'undefined' ? window.innerWidth : 1440
  );
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>('light');

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const toggleThemeMode = (mode: 'light' | 'dark') => {
    setThemeMode(mode);
    const html = document.documentElement;
    if (mode === 'dark') {
      html.classList.add('dark');
      html.setAttribute('data-theme', 'dark');
    } else {
      html.classList.remove('dark');
      html.setAttribute('data-theme', 'light');
    }
  };

  const navItems = [
    { label: 'Design system', to: '/design-system' },
    { label: 'Demo director', to: '/demo' },
    { label: 'Cashier POS', to: '/pos' },
    { label: 'Barista display', to: '/kds' },
    { label: 'Manager admin', to: '/admin/overview' },
  ];

  return (
    <SurfaceShell surface="demo" navItems={navItems}>
      <div
        className="max-w-[1240px] w-full mx-auto px-5 sm:px-8 py-8 space-y-12"
        data-explain="design-system-tokens"
      >
        {/* Hero Style Tile Header */}
        <Panel tone="raised" radius="panel" padding="lg">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-[13px] font-medium text-[var(--muted)]">
                {state.config.brandName} · Warm hospitality style tile
              </p>
              <h1 className="font-display font-semibold text-[30px] sm:text-[38px] leading-[1.2] text-[var(--ink)]">
                Matte ceramics, warm oat linen, soft daylight
              </h1>
              <p className="text-[15.5px] text-[var(--ink-2)] leading-relaxed">
                Every surface shares one calm material language: soft 20px and
                28px radii, ink-tinted multi-layer shadows, humanist display
                typography, and studio-lit product art on organic backdrops.
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <Button
                variant={themeMode === 'light' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => toggleThemeMode('light')}
              >
                Light oat
              </Button>
              <Button
                variant={themeMode === 'dark' ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => toggleThemeMode('dark')}
              >
                Dark espresso
              </Button>
            </div>
          </div>
        </Panel>

        {/* 1. Studio Product Imagery Gallery (DrinkArt & PhotoSlot) */}
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display font-semibold text-[22px] text-[var(--ink)]">
                Studio product imagery and backdrops ({ALL_ART_KEYS.length} items)
              </h2>
              <p className="text-[15px] text-[var(--ink-2)]">
                Single top-left key light, elliptical contact shadow, feTurbulence
                microfoam, and category-tinted arch backdrops.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(['Small', 'Medium', 'Large'] as const).map((sz) => (
                <Chip
                  key={sz}
                  selected={gallerySize === sz}
                  accent="caramel"
                  onClick={() => setGallerySize(sz)}
                >
                  {sz}
                </Chip>
              ))}
              {(['Whole', 'Skim', 'Oat', 'Almond'] as const).map((mlk) => (
                <Chip
                  key={mlk}
                  selected={galleryMilk === mlk}
                  onClick={() => setGalleryMilk(mlk)}
                >
                  {mlk} milk
                </Chip>
              ))}
              {(['Hot', 'Iced'] as const).map((tmp) => (
                <Chip
                  key={tmp}
                  selected={galleryTemp === tmp}
                  onClick={() => setGalleryTemp(tmp)}
                >
                  {tmp}
                </Chip>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4">
            {ALL_ART_KEYS.map((key) => (
              <div
                key={key}
                className="p-4 rounded-[20px] bg-[var(--raised)] alba-e1 flex flex-col items-center gap-2.5"
              >
                <PhotoSlot
                  artKey={key}
                  size={gallerySize}
                  milk={galleryMilk}
                  temperature={galleryTemp}
                  className="w-24 h-24"
                />
                <span className="text-[13px] font-medium text-[var(--ink-2)] text-center capitalize">
                  {key.replace(/-/g, ' ')}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* 2. Verified Contrast Ratios in Light "oat" and Dark "espresso" */}
        <section className="space-y-5">
          <div className="space-y-1">
            <h2 className="font-display font-semibold text-[22px] text-[var(--ink)]">
              Eye-comfort tokens and verified WCAG 2.2 AA contrast ratios
            </h2>
            <p className="text-[15px] text-[var(--ink-2)]">
              No pure black or pure white text anywhere. Body text sits between
              7:1 and 12:1; primary controls and muted labels exceed 4.5:1 in
              both themes.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Light oat contrast ledger */}
            <Panel tone="raised" radius="panel" padding="md" className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-semibold text-[18px] text-[var(--ink)]">
                  Light “oat” token pairs
                </h3>
                <span className="text-[13px] text-[var(--muted)]">
                  POS · Customer · Admin default
                </span>
              </div>
              <div className="divide-y divide-[var(--line)]">
                {OAT_CONTRAST_PAIRS.map((pair) => {
                  const ratio = calculateContrastRatio(pair.fg, pair.bg);
                  return (
                    <div
                      key={pair.name}
                      className="py-2.5 flex items-center justify-between gap-3 text-[14px]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-8 h-8 rounded-[10px] flex items-center justify-center font-display text-[13px] font-semibold shrink-0 shadow-[inset_0_0_0_1px_rgba(43,39,35,0.12)]"
                          style={{ backgroundColor: pair.bg, color: pair.fg }}
                        >
                          Aa
                        </span>
                        <div className="truncate">
                          <div className="text-[var(--ink)] font-medium truncate">
                            {pair.name}
                          </div>
                          <div className="text-[13px] text-[var(--muted)]">
                            Target: {pair.target}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                        <span className="font-display font-semibold text-[15px] text-[var(--ink)]">
                          {ratio}:1
                        </span>
                        <Marker
                          kind={ratio >= 4.5 ? 'available' : 'low'}
                          label={ratio >= 7 ? 'AAA' : 'AA'}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Panel>

            {/* Dark espresso contrast ledger */}
            <Panel tone="raised" radius="panel" padding="md" className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-semibold text-[18px] text-[var(--ink)]">
                  Dark “espresso” token pairs
                </h3>
                <span className="text-[13px] text-[var(--muted)]">
                  Barista display default · Dark theme
                </span>
              </div>
              <div className="divide-y divide-[var(--line)]">
                {ESPRESSO_CONTRAST_PAIRS.map((pair) => {
                  const ratio = calculateContrastRatio(pair.fg, pair.bg);
                  return (
                    <div
                      key={pair.name}
                      className="py-2.5 flex items-center justify-between gap-3 text-[14px]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-8 h-8 rounded-[10px] flex items-center justify-center font-display text-[13px] font-semibold shrink-0 shadow-[inset_0_0_0_1px_rgba(238,231,219,0.15)]"
                          style={{ backgroundColor: pair.bg, color: pair.fg }}
                        >
                          Aa
                        </span>
                        <div className="truncate">
                          <div className="text-[var(--ink)] font-medium truncate">
                            {pair.name}
                          </div>
                          <div className="text-[13px] text-[var(--muted)]">
                            Target: {pair.target}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0 tabular-nums">
                        <span className="font-display font-semibold text-[15px] text-[var(--ink)]">
                          {ratio}:1
                        </span>
                        <Marker
                          kind={ratio >= 4.5 ? 'available' : 'low'}
                          label={ratio >= 7 ? 'AAA' : 'AA'}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Panel>
          </div>
        </section>

        {/* 3. Typography Scale & Sentence-Case Hierarchy */}
        <section className="space-y-5">
          <h2 className="font-display font-semibold text-[22px] text-[var(--ink)]">
            Typography scale and tabular numerals
          </h2>
          <Panel tone="raised" radius="panel" padding="lg" className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-b border-[var(--line)] pb-6">
              <div className="space-y-1">
                <span className="text-[13px] text-[var(--muted)]">
                  Display · Plus Jakarta Sans 600 (40/48)
                </span>
                <div className="font-display font-semibold text-[40px] leading-[48px] text-[var(--ink)]">
                  Morning service · $57.72
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-[13px] text-[var(--muted)]">
                  Heading 1 · Plus Jakarta Sans 600 (30/38)
                </span>
                <div className="font-display font-semibold text-[30px] leading-[38px] text-[var(--ink)]">
                  Your latte is next at the bar
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <div className="space-y-1">
                <span className="text-[13px] text-[var(--muted)]">
                  Heading 2 (22/30)
                </span>
                <div className="font-display font-semibold text-[22px] leading-[30px] text-[var(--ink)]">
                  Oat milk is back
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-[13px] text-[var(--muted)]">
                  Heading 3 (18/26)
                </span>
                <div className="font-display font-semibold text-[18px] leading-[26px] text-[var(--ink)]">
                  Flat white · $4.50
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-[13px] text-[var(--muted)]">
                  Body · Instrument Sans (15.5/24)
                </span>
                <div className="font-sans text-[15.5px] leading-[24px] text-[var(--ink-2)]">
                  Nothing needs you right now. All stations are running smoothly.
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-[13px] text-[var(--muted)]">
                  Order numbers & timers · Geist Mono
                </span>
                <div className="font-mono font-semibold text-[20px] leading-[28px] text-[var(--ink)] tabular-nums">
                  #104 · 03:42
                </div>
              </div>
            </div>
          </Panel>
        </section>

        {/* 4. Elevation Scale & Radii */}
        <section className="space-y-5">
          <h2 className="font-display font-semibold text-[22px] text-[var(--ink)]">
            Shape, depth and elevation scale
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <div className="p-6 rounded-[28px] bg-[var(--surface)] space-y-1.5">
              <div className="font-display font-semibold text-[17px] text-[var(--ink)]">
                Elevation e0 · 28px panel
              </div>
              <p className="text-[14px] text-[var(--muted)]">
                Tonal surface step (`--surface`) without shadow, used for calm
                groupings.
              </p>
            </div>
            <div className="p-6 rounded-[20px] bg-[var(--raised)] alba-e1 space-y-1.5">
              <div className="font-display font-semibold text-[17px] text-[var(--ink)]">
                Elevation e1 · 20px card
              </div>
              <p className="text-[14px] text-[var(--muted)]">
                Warm multi-layer card shadow for product tiles and Barista tickets.
              </p>
            </div>
            <div className="p-6 rounded-[20px] bg-[var(--raised)] alba-e2 space-y-1.5">
              <div className="font-display font-semibold text-[17px] text-[var(--ink)]">
                Elevation e2 · Hover & active
              </div>
              <p className="text-[14px] text-[var(--muted)]">
                Gentle lift on interactive cards and floating bars.
              </p>
            </div>
            <div className="p-6 rounded-[28px] bg-[var(--raised)] alba-e3 space-y-1.5">
              <div className="font-display font-semibold text-[17px] text-[var(--ink)]">
                Elevation e3 · Sheets & menus
              </div>
              <p className="text-[14px] text-[var(--muted)]">
                Deep diffused warm shadow for slide-over sheets and dialogs.
              </p>
            </div>
          </div>
        </section>

        {/* 5. Shared Component Primitives in Every State */}
        <section className="space-y-5">
          <h2 className="font-display font-semibold text-[22px] text-[var(--ink)]">
            Shared primitives in every state
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Buttons, Tabs, Chips, Stepper */}
            <Panel tone="raised" radius="panel" padding="md" className="space-y-5">
              <h3 className="font-display font-semibold text-[18px] text-[var(--ink)]">
                Buttons, tabs, chips & stepper (999px & 14px)
              </h3>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button variant="primary">Primary action</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="ghost">Tertiary</Button>
                <Button variant="primary" disabled disabledReason="Shift closed">
                  Disabled
                </Button>
              </div>

              <Tabs
                options={[
                  { id: 'coffee', label: 'Espresso bar', count: 10 },
                  { id: 'tea', label: 'Tea & craft', count: 6 },
                  { id: 'bakery', label: 'Bakery', count: 4 },
                ]}
                activeId={activeTabDemo}
                onChange={setActiveTabDemo}
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Chip
                    selected={selectedChip === 'oat'}
                    onClick={() => setSelectedChip('oat')}
                  >
                    Oat milk
                  </Chip>
                  <Chip
                    selected={selectedChip === 'whole'}
                    accent="caramel"
                    onClick={() => setSelectedChip('whole')}
                  >
                    Medium (Caramel ring)
                  </Chip>
                </div>
                <Stepper
                  value={stepperDemo}
                  onChange={setStepperDemo}
                  label="Sample quantity"
                />
              </div>
            </Panel>

            {/* Field, Markers, Timers, Numeral, QRCode */}
            <Panel tone="raised" radius="panel" padding="md" className="space-y-5">
              <h3 className="font-display font-semibold text-[18px] text-[var(--ink)]">
                Fields, status markers, timers & soft crossfade
              </h3>
              <Field
                label="Guest name for cup"
                placeholder="Type a friendly name..."
                defaultValue="Clara"
                hint="Shown on the ready board when your drink is up"
              />
              <div className="flex flex-wrap gap-3">
                <Marker kind="available" label="Available" />
                <Marker kind="low" label="3 servings left" />
                <Marker kind="paused" label="Paused during rush" />
                <Marker kind="unavailable" label="Oat milk is out" />
                <Marker kind="allergy" label="Oat allergy note" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <Timer startedAtMs={state.now - 75000} nowMs={state.now} />
                  <Timer startedAtMs={state.now - 220000} nowMs={state.now} />
                  <Timer startedAtMs={state.now - 420000} nowMs={state.now} />
                </div>
                <QRCode value="https://alba.coffee/#/t/table-3" size={56} />
              </div>
            </Panel>

            {/* Overlays, Empty, Error & Skeleton states */}
            <Panel tone="raised" radius="panel" padding="md" className="space-y-5">
              <h3 className="font-display font-semibold text-[18px] text-[var(--ink)]">
                Sheets, dialogs, toast & state feedback
              </h3>
              <div className="flex flex-wrap gap-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setSampleSheetOpen(true)}
                >
                  Open 28px sheet
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setSampleDialogOpen(true)}
                >
                  Open dialog
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setSampleToast({
                      id: String(Date.now()),
                      message: 'Latte added to Table 3',
                      undoLabel: 'Undo',
                      onUndo: () => {},
                    })
                  }
                >
                  Show pill toast
                </Button>
              </div>
              <Skeleton rows={2} heightClass="h-11" />
              <ErrorState
                title="Drawer count required"
                message="Please enter the counted cash amount before closing the shift."
              />
            </Panel>
          </div>

          {/* Product Tiles in Available, Selected, Low, and Unavailable states */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Tile
              key={`tile-demo-${tilePulseKey}`}
              title="Oat flat white"
              priceCents={450}
              artKey="flat-white"
              popular
              availability={{ status: 'AVAILABLE', servingsRemaining: 24 }}
              onTapTile={() => setCounterDemoValue((v) => v + 450)}
              onCustomizeClick={() => setSampleSheetOpen(true)}
            />
            <Tile
              title="Iced matcha latte"
              priceCents={540}
              artKey="matcha-latte"
              qtyInOrder={2}
              availability={{ status: 'AVAILABLE', servingsRemaining: 18 }}
              onTapTile={() => setCounterDemoValue((v) => v + 540)}
            />
            <Tile
              title="Almond croissant"
              priceCents={430}
              artKey="almond-croissant"
              availability={{
                status: 'LOW',
                servingsRemaining: 3,
                reason: '3 servings left',
              }}
              onTapTile={() => setCounterDemoValue((v) => v + 430)}
            />
            <Tile
              title="Oat cappuccino"
              priceCents={440}
              artKey="cappuccino"
              availability={{
                status: 'UNAVAILABLE',
                servingsRemaining: 0,
                reason: 'Oat milk is out',
              }}
              onTapTile={() => {}}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <EmptyState
              title="Nothing needs you right now"
              description="All bar and kitchen stations are caught up and ingredients are well stocked."
              artKey="tea-cup"
              actionLabel="Browse menu"
              onAction={() => {}}
            />
            <Ledger
              caption="Sample warm hospitality ledger"
              getRowKey={(r) => r.id}
              selectedRowKey="row-1"
              columns={[
                { key: 'item', header: 'Menu item', render: (r) => <span className="font-medium text-[var(--ink)]">{r.name}</span> },
                { key: 'station', header: 'Station', render: (r) => <span className="text-[var(--ink-2)]">{r.station}</span> },
                { key: 'status', header: 'Status', render: (r) => <Marker kind={r.status} label={r.statusLabel} /> },
                { key: 'price', header: 'Price', align: 'right', render: (r) => <span className="font-display font-semibold">${r.price}</span> },
              ]}
              rows={[
                { id: 'row-1', name: 'Flat white (Selected row)', station: 'Espresso bar', status: 'available' as const, statusLabel: 'Available', price: '4.50' },
                { id: 'row-2', name: 'Matcha latte', station: 'Espresso bar', status: 'low' as const, statusLabel: '3 left', price: '5.20' },
                { id: 'row-3', name: 'Butter croissant', station: 'Warm kitchen', status: 'available' as const, statusLabel: 'Available', price: '3.90' },
              ]}
            />
          </div>
        </section>

        {/* 6. Slow & Soft Motion Table with Interactive Replays & Breakpoint Ruler */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Panel tone="raised" radius="panel" padding="md" className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-[20px] text-[var(--ink)]">
                Motion tokens · cubic-bezier(.22,.8,.3,1)
              </h2>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setCounterDemoValue((v) => v + 460)}
                >
                  Replay 400ms crossfade (
                  <Numeral value={counterDemoValue} isCents />)
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setTilePulseKey((k) => k + 1);
                    setStaggerKey((k) => k + 1);
                  }}
                >
                  Replay stagger
                </Button>
              </div>
            </div>

            <div key={staggerKey} className="divide-y divide-[var(--line)] text-[14px]">
              {[
                { token: '--dur-hover', value: '200ms', note: 'Gentle surface lift and button tint' },
                { token: '--dur-press', value: '120ms', note: 'Tactile press settle' },
                { token: '--dur-tile-add', value: '260ms', note: 'Scale to 1.02 and back on tile tap' },
                { token: '--dur-sheet', value: '280ms', note: '28px bottom and side sheets' },
                { token: '--dur-page', value: '240ms', note: 'Calm cross-surface transitions' },
                { token: '--dur-counter', value: '400ms', note: 'Soft crossfade of digits' },
                { token: '--dur-flip', value: '320ms', note: 'Traceable ticket rail reordering' },
                { token: 'alba-breathe', value: '3000ms', note: 'Slow opacity cycle for live indicators' },
              ].map((m, idx) => (
                <div
                  key={m.token}
                  style={{
                    animation: `alba-crossfade 260ms var(--ease-alba) ${Math.min(idx, 5) * 30}ms both`,
                  }}
                  className="py-2.5 flex items-center justify-between gap-3"
                >
                  <div>
                    <span className="font-medium text-[var(--ink)]">{m.token}</span>
                    <span className="ml-2 text-[13px] text-[var(--muted)]">{m.note}</span>
                  </div>
                  <span className="font-mono text-[13px] text-[var(--ink-2)] tabular-nums">
                    {m.value}
                  </span>
                </div>
              ))}
            </div>
          </Panel>

          <Panel tone="raised" radius="panel" padding="md" className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display font-semibold text-[20px] text-[var(--ink)]">
                Responsive breakpoint ruler (320px – 2560px)
              </h2>
              <span className="px-3 py-1 rounded-full bg-[var(--brand-soft)] text-[var(--brand)] text-[13px] font-semibold tabular-nums">
                Current viewport: {viewportWidth}px
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 text-[13px]">
              {[
                { label: '320×568', w: 320 },
                { label: '360×740', w: 360 },
                { label: '390×844', w: 390 },
                { label: '430×932', w: 430 },
                { label: '600×960', w: 600 },
                { label: '768×1024', w: 768 },
                { label: '1024×768', w: 1024 },
                { label: '1366×1024', w: 1366 },
                { label: '1440×900', w: 1440 },
                { label: '1920×1080', w: 1920 },
                { label: '2560×1440', w: 2560 },
                { label: '844×390', w: 844 },
              ].map((bp) => {
                const isMatch = Math.abs(viewportWidth - bp.w) < 40;
                return (
                  <div
                    key={bp.label}
                    className={`p-2.5 rounded-[14px] text-center tabular-nums ${
                      isMatch
                        ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold shadow-[inset_0_0_0_1.5px_var(--brand)]'
                        : 'bg-[var(--surface-2)] text-[var(--ink-2)]'
                    }`}
                  >
                    {bp.label}
                  </div>
                );
              })}
            </div>

            <div className="pt-2">
              <p className="text-[13px] text-[var(--muted)] mb-2">
                Soft area trace with 6% ink guides and direct labels
              </p>
              <Trace
                height={110}
                points={[
                  { label: '07:00', value: 18 },
                  { label: '08:00', value: 54 },
                  { label: '09:00', value: 48 },
                  { label: '12:00', value: 36 },
                  { label: '15:00', value: 21 },
                ]}
                formatValue={(v) => `${v} orders`}
              />
            </div>
          </Panel>
        </section>
      </div>

      <Sheet
        open={sampleSheetOpen}
        onClose={() => setSampleSheetOpen(false)}
        title="28px warm hospitality sheet"
        subtitle="Right-side 28px panel on desktop, bottom sheet with drag handle on mobile."
      >
        <p className="text-[15px] text-[var(--ink-2)]">
          Secondary details and customizations open here to keep primary screens
          calm and uncluttered.
        </p>
      </Sheet>

      <Dialog
        open={sampleDialogOpen}
        onClose={() => setSampleDialogOpen(false)}
        title="Confirm shift action"
        description="Dialogs use 28px rounded corners, warm multi-layer e3 elevation, and clear sentence-case actions."
        onConfirm={() => setSampleDialogOpen(false)}
      />

      <Toast toast={sampleToast} onDismiss={() => setSampleToast(null)} />
    </SurfaceShell>
  );
};
