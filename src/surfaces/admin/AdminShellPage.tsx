import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  ClipboardList,
  Coffee,
  LayoutDashboard,
  MoreHorizontal,
  Package,
} from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Marker } from '../../components/Marker';
import { NavItem } from '../../components/Nav';
import { Numeral } from '../../components/Numeral';
import { Sheet } from '../../components/Sheet';
import { SurfaceShell } from '../../components/SurfaceShell';
import { Trace } from '../../components/Trace';
import { api, selectors, useAlbaState } from '../../data/api';
import { IngredientId, Order } from '../../domain/types';
import { formatCents } from '../../logic/pricing';
import { ActivityAuditSheet } from './ActivityAuditSheet';
import { AdminInventorySection } from './AdminInventorySection';
import { AdminMenuSection } from './AdminMenuSection';
import { AdminOrdersSection } from './AdminOrdersSection';
import { AdminOverviewSection } from './AdminOverviewSection';
import { AdminSettingsSection } from './AdminSettingsSection';
import { AdminStaffSection } from './AdminStaffSection';
import { AdminTablesSection } from './AdminTablesSection';
import { OrderDetailSheet } from './OrderDetailSheet';
import { ReceiveDeliverySheet } from './ReceiveDeliverySheet';

export interface AdminShellPageProps {
  section:
    | 'overview'
    | 'menu'
    | 'recipes'
    | 'inventory'
    | 'orders'
    | 'reports'
    | 'staff'
    | 'tables'
    | 'settings';
}

const SETUP_ITEMS = [
  {
    label: 'Staff',
    to: '/admin/staff',
    description: 'Team members, weekly roster & role permissions',
  },
  {
    label: 'Tables',
    to: '/admin/tables',
    description: 'Dining areas, seats & printed table QR codes',
  },
  {
    label: 'Settings',
    to: '/admin/settings',
    description: 'Café hours, taxes, wait times & demo reset',
  },
] as const;

const PAGE_TITLES: Record<AdminShellPageProps['section'], string> = {
  overview: 'Overview',
  orders: 'Orders',
  menu: 'Menu',
  recipes: 'Menu',
  inventory: 'Inventory',
  reports: 'Reports',
  staff: 'Staff',
  tables: 'Tables',
  settings: 'Settings',
};

export const AdminShellPage: React.FC<AdminShellPageProps> = ({ section }) => {
  const state = useAlbaState();
  const navigate = useNavigate();
  const location = useLocation();

  // Shared cross-section slide-over sheets
  const [deliverySheetOpen, setDeliverySheetOpen] = useState(false);
  const [deliveryIngredientId, setDeliveryIngredientId] =
    useState<IngredientId | null>(null);
  const [deliveryDraftId, setDeliveryDraftId] = useState<string | null>(null);

  const [selectedOrderForSheet, setSelectedOrderForSheet] =
    useState<Order | null>(null);
  const [auditSheetOpen, setAuditSheetOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);

  const pendingRefundsCount = state.refunds.filter(
    (r) => r.status === 'PENDING'
  ).length;
  const outOrLowCount = Object.values(state.ingredients).filter(
    (i) => i.onHand <= i.reorderLevel
  ).length;

  // Desktop primary navigation: Overview, Orders, Menu, Inventory, Reports + Setup dropdown
  const adminNavItems: NavItem[] = [
    { label: 'Overview', to: '/admin/overview' },
    {
      label: 'Orders',
      to: '/admin/orders',
      badgeCount: pendingRefundsCount > 0 ? pendingRefundsCount : undefined,
    },
    { label: 'Menu', to: '/admin/menu' },
    {
      label: 'Inventory',
      to: '/admin/inventory',
      badgeCount: outOrLowCount > 0 ? outOrLowCount : undefined,
    },
    { label: 'Reports', to: '/admin/reports' },
    {
      label: 'Setup',
      to: '/admin/staff',
      subItems: SETUP_ITEMS.map((item) => ({ ...item })),
    },
  ];

  // Live metrics for Reports
  const shiftMetrics = selectors.selectActiveShiftMetrics(state);
  const dailySales = useMemo(
    () => state.historicalDailyBuckets,
    [state.historicalDailyBuckets]
  );
  const closedShifts = useMemo(
    () => state.shifts.filter((s) => Boolean(s.closedAt)),
    [state.shifts]
  );
  const total14DayRevenue = dailySales.reduce(
    (acc, d) => acc + d.revenueCents,
    0
  );
  const total14DayOrders = dailySales.reduce(
    (acc, d) => acc + d.orderCount,
    0
  );

  const openReceiveDelivery = (
    ingredientId?: IngredientId,
    draftId?: string
  ) => {
    setDeliveryIngredientId(ingredientId || null);
    setDeliveryDraftId(draftId || null);
    setDeliverySheetOpen(true);
  };

  if (section === 'recipes') {
    const params = new URLSearchParams(location.search);
    params.set('tab', 'recipes');
    return <Navigate to={`/admin/menu?${params.toString()}`} replace />;
  }

  const isSetupSection =
    section === 'staff' || section === 'tables' || section === 'settings';
  const isMobileMoreActive = section === 'reports' || isSetupSection;

  const mobileBottomNav = (
    <nav
      aria-label="Mobile manager navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--surface)]/95 backdrop-blur-md border-t border-[var(--line)] px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="grid grid-cols-5 gap-1">
        {[
          {
            label: 'Overview',
            to: '/admin/overview',
            icon: LayoutDashboard,
            active: section === 'overview',
            badge: 0,
          },
          {
            label: 'Orders',
            to: '/admin/orders',
            icon: ClipboardList,
            active: section === 'orders',
            badge: pendingRefundsCount,
          },
          {
            label: 'Menu',
            to: '/admin/menu',
            icon: Coffee,
            active: section === 'menu',
            badge: 0,
          },
          {
            label: 'Inventory',
            to: '/admin/inventory',
            icon: Package,
            active: section === 'inventory',
            badge: outOrLowCount,
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={item.active ? 'page' : undefined}
              className={`min-h-[48px] px-1 py-1.5 rounded-[16px] flex flex-col items-center justify-center gap-0.5 text-[11.5px] transition-colors relative ${
                item.active
                  ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                  : 'text-[var(--ink-2)] font-medium hover:bg-[var(--surface-2)]'
              }`}
            >
              <div className="relative">
                <Icon className="w-4 h-4" aria-hidden="true" />
                {item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[var(--brand)] text-[var(--brand-ink)] text-[10px] font-semibold leading-[16px] text-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </div>
              <span className="truncate max-w-full">{item.label}</span>
            </Link>
          );
        })}

        <button
          type="button"
          aria-expanded={mobileMoreOpen}
          aria-haspopup="dialog"
          onClick={() => setMobileMoreOpen(true)}
          className={`min-h-[48px] px-1 py-1.5 rounded-[16px] flex flex-col items-center justify-center gap-0.5 text-[11.5px] transition-colors cursor-pointer ${
            isMobileMoreActive || mobileMoreOpen
              ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
              : 'text-[var(--ink-2)] font-medium hover:bg-[var(--surface-2)]'
          }`}
        >
          <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
          <span>More</span>
        </button>
      </div>
    </nav>
  );

  // Strict route guard: MANAGER only
  if (state.session.role !== 'MANAGER') {
    return (
      <SurfaceShell
        surface="admin"
        navItems={adminNavItems}
        navMaxItems={6}
        hideNavLinksBelowLg
      >
        <div className="max-w-lg mx-auto my-20 p-8 rounded-[28px] bg-[var(--raised)] alba-e2 space-y-5 text-center">
          <div className="flex justify-center">
            <Marker kind="unavailable" label="Restricted surface" />
          </div>
          <h1 className="font-display font-semibold text-2xl text-[var(--ink)]">
            No access for this role
          </h1>
          <p className="text-[15px] text-[var(--ink-2)]">
            Manager admin requires the <strong>Manager</strong> role. You are
            currently viewing as <strong>{state.session.role}</strong>.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              variant="primary"
              onClick={() => api.setSession('MANAGER')}
            >
              Switch to Manager (Elena)
            </Button>
            <Button variant="secondary" onClick={() => navigate('/pos')}>
              Back to Cashier POS
            </Button>
          </div>
        </div>
      </SurfaceShell>
    );
  }

  return (
    <SurfaceShell
      surface="admin"
      navItems={adminNavItems}
      navMaxItems={6}
      hideNavLinksBelowLg
      mobileBottomBar={mobileBottomNav}
      hint="Review Overview for blockers, edit Menu and Recipes together, or restock Inventory in one sheet."
    >
      <div className="max-w-[1240px] w-full mx-auto px-4 sm:px-6 pt-6 sm:pt-8 pb-24 lg:pb-10 space-y-6">
        {/* Clean Page Header (1 title matching nav label, zero competing header CTAs) */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--line)]">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium text-[var(--muted)]">
                {state.config.brandName}
                {isSetupSection ? ' · Setup' : ' · Manager'}
              </span>
            </div>
            <h1 className="font-display font-semibold text-2xl sm:text-3xl text-[var(--ink)] mt-1 tracking-[-0.012em]">
              {PAGE_TITLES[section]}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setAuditSheetOpen(true)}
            >
              Activity log ({state.auditLog.length})
            </Button>
          </div>
        </div>

        {/* Route Section Content */}
        {section === 'overview' && (
          <AdminOverviewSection
            onOpenReceiveDelivery={openReceiveDelivery}
            onSelectOrder={(ord) => setSelectedOrderForSheet(ord)}
            onOpenAuditSheet={() => setAuditSheetOpen(true)}
          />
        )}

        {section === 'menu' && <AdminMenuSection />}

        {section === 'inventory' && (
          <AdminInventorySection
            onOpenReceiveDelivery={openReceiveDelivery}
          />
        )}

        {section === 'orders' && (
          <AdminOrdersSection
            onSelectOrder={(ord) => setSelectedOrderForSheet(ord)}
          />
        )}

        {section === 'staff' && <AdminStaffSection />}

        {section === 'tables' && (
          <AdminTablesSection
            onSelectOrder={(ord) => setSelectedOrderForSheet(ord)}
          />
        )}

        {section === 'settings' && <AdminSettingsSection />}

        {/* Reports */}
        {section === 'reports' && (
          <div className="space-y-6">
            <section
              aria-label="Reports summary"
              className="rounded-[28px] bg-[var(--raised)] p-6 sm:p-7 alba-e1 grid grid-cols-2 sm:grid-cols-4 gap-6"
            >
              <div>
                <span className="text-[13px] text-[var(--muted)] block">
                  14-day revenue
                </span>
                <Numeral
                  value={total14DayRevenue}
                  isCents
                  className="font-display font-semibold text-3xl sm:text-4xl text-[var(--ink)] mt-1 block"
                />
              </div>
              <div>
                <span className="text-[13px] text-[var(--muted)] block">
                  14-day orders
                </span>
                <Numeral
                  value={total14DayOrders}
                  className="font-display font-semibold text-3xl sm:text-4xl text-[var(--ink)] mt-1 block"
                />
              </div>
              <div>
                <span className="text-[13px] text-[var(--muted)] block">
                  Today shift net sales
                </span>
                <Numeral
                  value={shiftMetrics?.totalRevenuePrincipalCents || 0}
                  isCents
                  className="font-display font-semibold text-3xl sm:text-4xl text-[var(--ink)] mt-1 block"
                />
              </div>
              <div>
                <span className="text-[13px] text-[var(--muted)] block">
                  Closed shift reports
                </span>
                <Numeral
                  value={closedShifts.length}
                  className="font-display font-semibold text-3xl sm:text-4xl text-[var(--ink)] mt-1 block"
                />
              </div>
            </section>

            <section
              aria-label="14-day revenue trend"
              className="rounded-[28px] bg-[var(--raised)] p-6 sm:p-7 alba-e1 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-semibold text-lg text-[var(--ink)]">
                    14-day revenue summary
                  </h2>
                  <p className="text-[14px] text-[var(--muted)]">
                    Live values from the 14-day café history and today’s active
                    session.
                  </p>
                </div>
                <Marker kind="available" label="Live totals" />
              </div>

              <Trace
                points={dailySales.map((d) => ({
                  label: d.dateIso.slice(5),
                  value: Math.round(d.revenueCents / 100),
                }))}
                height={140}
                formatValue={(v) => `$${v}`}
              />
            </section>

            {closedShifts.length > 0 && (
              <section
                aria-label="Closed shift reports"
                className="rounded-[28px] bg-[var(--raised)] p-6 sm:p-7 alba-e1 space-y-4"
              >
                <h2 className="font-display font-semibold text-base text-[var(--ink)]">
                  Closed shift reports in this session ({closedShifts.length})
                </h2>
                <div className="divide-y divide-[var(--line)] text-[14px]">
                  {closedShifts.map((rep) => (
                    <div
                      key={rep.id}
                      className="min-h-[56px] py-3 flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="font-medium text-[var(--ink)]">
                        Shift {rep.id}
                      </span>
                      <span className="text-[var(--ink-2)]">
                        Expected cash: {formatCents(rep.expectedCashCents || 0)}{' '}
                        · Counted: {formatCents(rep.countedCashCents || 0)} ·
                        Difference: {formatCents(rep.differenceCents || 0)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section
              aria-label="Upcoming report tools"
              className="rounded-[28px] bg-[var(--surface)] p-6 alba-e1 flex items-start gap-4"
            >
              <div className="w-10 h-10 rounded-[14px] bg-[var(--brand-soft)] text-[var(--brand)] flex items-center justify-center shrink-0">
                <BarChart3 className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  <h2 className="font-display font-semibold text-[16px] text-[var(--ink)]">
                    Coming soon
                  </h2>
                </div>
                <p className="text-[14px] text-[var(--ink-2)] leading-relaxed">
                  Category sales mix, payment method breakdowns, staff shift
                  summaries, and CSV exports are coming soon.
                </p>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Mobile More Sheet (< lg) */}
      <Sheet
        open={mobileMoreOpen}
        onClose={() => setMobileMoreOpen(false)}
        title="More"
        subtitle={`${state.config.brandName} · Reports & café setup`}
        width="md"
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <h3 className="text-[13px] font-semibold text-[var(--muted)] px-1">
              Analytics
            </h3>
            <Link
              to="/admin/reports"
              onClick={() => setMobileMoreOpen(false)}
              aria-current={section === 'reports' ? 'page' : undefined}
              className={`min-h-[56px] px-4 py-3 rounded-[20px] flex items-center justify-between gap-3 transition-colors ${
                section === 'reports'
                  ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                  : 'bg-[var(--raised)] text-[var(--ink)] alba-e1 hover:bg-[var(--surface-2)]'
              }`}
            >
              <div>
                <div className="text-[15px] font-semibold">Reports</div>
                <p className="text-[13px] text-[var(--muted)] font-normal mt-0.5">
                  14-day revenue trends, shift totals & closed drawer reports
                </p>
              </div>
              {section === 'reports' && (
                <span className="text-[12px] font-semibold shrink-0">
                  Active
                </span>
              )}
            </Link>
          </div>

          <div className="space-y-2 pt-3 border-t border-[var(--line)]">
            <h3 className="text-[13px] font-semibold text-[var(--muted)] px-1">
              Setup
            </h3>
            <div className="rounded-[24px] bg-[var(--raised)] alba-e1 divide-y divide-[var(--line)] overflow-hidden">
              {SETUP_ITEMS.map((sub) => {
                const isActive = location.pathname === sub.to;
                return (
                  <Link
                    key={sub.to}
                    to={sub.to}
                    onClick={() => setMobileMoreOpen(false)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`min-h-[56px] px-4 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                      isActive
                        ? 'bg-[var(--brand-soft)] text-[var(--brand)] font-semibold'
                        : 'text-[var(--ink)] hover:bg-[var(--surface)]'
                    }`}
                  >
                    <div>
                      <div className="text-[15px] font-semibold">
                        {sub.label}
                      </div>
                      <p className="text-[13px] text-[var(--muted)] font-normal mt-0.5">
                        {sub.description}
                      </p>
                    </div>
                    {isActive && (
                      <span className="text-[12px] font-semibold shrink-0">
                        Active
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </Sheet>

      {/* Shared Cross-Section Slide-Over Sheets */}
      <ReceiveDeliverySheet
        open={deliverySheetOpen}
        onClose={() => setDeliverySheetOpen(false)}
        initialIngredientId={deliveryIngredientId}
        initialDraftId={deliveryDraftId}
      />

      <OrderDetailSheet
        order={selectedOrderForSheet}
        onClose={() => setSelectedOrderForSheet(null)}
      />

      <ActivityAuditSheet
        open={auditSheetOpen}
        onClose={() => setAuditSheetOpen(false)}
      />
    </SurfaceShell>
  );
};
