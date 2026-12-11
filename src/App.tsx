import React, { lazy, Suspense, useEffect } from 'react';
import {
  HashRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Skeleton } from './components/Skeleton';
import { DemoDock } from './portfolio/DemoDock';
import { FrontDoorPage } from './portfolio/FrontDoorPage';
import { PortfolioProvider, usePortfolio } from './portfolio/PortfolioContext';
import { useSplitPaneContext } from './portfolio/SplitPaneContext';

const AboutCaseStudyPage = lazy(() =>
  import('./portfolio/AboutCaseStudyPage').then((m) => ({
    default: m.AboutCaseStudyPage,
  }))
);
const DesignSystemPage = lazy(() =>
  import('./app/DesignSystemPage').then((m) => ({
    default: m.DesignSystemPage,
  }))
);
const DemoDirectorPage = lazy(() =>
  import('./demo/DemoDirectorPage').then((m) => ({
    default: m.DemoDirectorPage,
  }))
);
const PosNewOrderPage = lazy(() =>
  import('./surfaces/pos/PosNewOrderPage').then((m) => ({
    default: m.PosNewOrderPage,
  }))
);
const PosOrdersPage = lazy(() =>
  import('./surfaces/pos/PosOrdersPage').then((m) => ({
    default: m.PosOrdersPage,
  }))
);
const PosOrderDetailPage = lazy(() =>
  import('./surfaces/pos/PosOrderDetailPage').then((m) => ({
    default: m.PosOrderDetailPage,
  }))
);
const PosShiftPage = lazy(() =>
  import('./surfaces/pos/PosShiftPage').then((m) => ({
    default: m.PosShiftPage,
  }))
);
const KdsShellPage = lazy(() =>
  import('./surfaces/kds/KdsShellPage').then((m) => ({
    default: m.KdsShellPage,
  }))
);
const CustomerShellPage = lazy(() =>
  import('./surfaces/customer/CustomerShellPage').then((m) => ({
    default: m.CustomerShellPage,
  }))
);
const AdminShellPage = lazy(() =>
  import('./surfaces/admin/AdminShellPage').then((m) => ({
    default: m.AdminShellPage,
  }))
);
const SplitViewShell = lazy(() =>
  import('./portfolio/SplitViewShell').then((m) => ({
    default: m.SplitViewShell,
  }))
);
const ExplainOverlay = lazy(() =>
  import('./explain/ExplainOverlay').then((m) => ({
    default: m.ExplainOverlay,
  }))
);

const RouteLoadingFallback: React.FC = () => (
  <div className="min-h-[60dvh] flex items-center justify-center p-8 bg-[var(--bg)]">
    <div className="w-full max-w-md space-y-3">
      <Skeleton rows={3} heightClass="h-12" />
    </div>
  </div>
);

/**
 * Syncs HashRouter navigation and route location into PortfolioContext
 * so floating layers (DemoDock, JourneyBar, ExplainOverlay) stay router-independent.
 */
const RouterBridge: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isInSplitPane } = useSplitPaneContext();
  const { registerNavigate, setCurrentRoute } = usePortfolio();

  useEffect(() => {
    if (isInSplitPane) return;
    registerNavigate(navigate);
    return () => registerNavigate(null);
  }, [isInSplitPane, navigate, registerNavigate]);

  useEffect(() => {
    if (isInSplitPane) return;
    setCurrentRoute(`${location.pathname}${location.search}`);
  }, [isInSplitPane, location.pathname, location.search, setCurrentRoute]);

  return null;
};

const AdminRecipesRedirect: React.FC = () => {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  params.set('tab', 'recipes');
  return <Navigate to={`/admin/menu?${params.toString()}`} replace />;
};

const AppRoutes: React.FC = () => (
  <Suspense fallback={<RouteLoadingFallback />}>
    <Routes>
      {/* Portfolio Layer Front Door & Case Study */}
      <Route path="/" element={<FrontDoorPage />} />
      <Route path="/about" element={<AboutCaseStudyPage />} />

      {/* Surface 1: Cashier POS */}
      <Route path="/pos" element={<PosNewOrderPage />} />
      <Route path="/pos/orders" element={<PosOrdersPage />} />
      <Route path="/pos/order/:id" element={<PosOrderDetailPage />} />
      <Route path="/pos/shift" element={<PosShiftPage />} />

      {/* Surface 2: Barista Display KDS */}
      <Route path="/kds" element={<KdsShellPage stationFilter="ALL" />} />
      <Route path="/kds/bar" element={<KdsShellPage stationFilter="BAR" />} />
      <Route
        path="/kds/kitchen"
        element={<KdsShellPage stationFilter="KITCHEN" />}
      />
      <Route path="/kds/ready" element={<KdsShellPage stationFilter="READY" />} />

      {/* Surface 3: Customer Phone-First QR & Takeaway */}
      <Route
        path="/t/:tableId"
        element={<CustomerShellPage mode="table-landing" />}
      />
      <Route
        path="/t/:tableId/menu"
        element={<CustomerShellPage mode="table-menu" />}
      />
      <Route
        path="/t/:tableId/item/:slug"
        element={<CustomerShellPage mode="table-item" />}
      />
      <Route
        path="/t/:tableId/cart"
        element={<CustomerShellPage mode="table-cart" />}
      />
      <Route
        path="/t/:tableId/order/:id"
        element={<CustomerShellPage mode="table-order" />}
      />
      <Route
        path="/takeaway"
        element={<CustomerShellPage mode="takeaway" />}
      />

      {/* Surface 4: Manager Admin */}
      <Route
        path="/admin/overview"
        element={<AdminShellPage section="overview" />}
      />
      <Route path="/admin/menu" element={<AdminShellPage section="menu" />} />
      <Route
        path="/admin/recipes"
        element={<AdminRecipesRedirect />}
      />
      <Route
        path="/admin/inventory"
        element={<AdminShellPage section="inventory" />}
      />
      <Route
        path="/admin/orders"
        element={<AdminShellPage section="orders" />}
      />
      <Route
        path="/admin/reports"
        element={<AdminShellPage section="reports" />}
      />
      <Route path="/admin/staff" element={<AdminShellPage section="staff" />} />
      <Route
        path="/admin/tables"
        element={<AdminShellPage section="tables" />}
      />
      <Route
        path="/admin/settings"
        element={<AdminShellPage section="settings" />}
      />

      {/* Demo Director & Design System */}
      <Route path="/demo" element={<DemoDirectorPage />} />
      <Route path="/design-system" element={<DesignSystemPage />} />

      {/* Fallback */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </Suspense>
);

const AppShell: React.FC = () => {
  const portfolio = usePortfolio();

  return (
    <>
      {portfolio.splitView.enabled ? (
        <Suspense fallback={<RouteLoadingFallback />}>
          <SplitViewShell renderRoutes={() => <AppRoutes />} />
        </Suspense>
      ) : (
        <HashRouter>
          <RouterBridge />
          <AppRoutes />
        </HashRouter>
      )}

      {/* Unobtrusive Floating Demo Dock */}
      <DemoDock />

      {/* Layer 3 Explain Overlay lazy-loaded only when activated */}
      {(portfolio.explainMode || portfolio.activeOverlay === 'explain') && (
        <Suspense fallback={null}>
          <ExplainOverlay />
        </Suspense>
      )}

      {/* Subtle Portfolio Layer Notice Toast */}
      {portfolio.layerNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed left-4 bottom-5 z-40 max-w-sm px-4 py-2.5 rounded-full bg-[var(--raised)] text-[13px] font-medium text-[var(--ink)] alba-e3 flex items-center gap-3 shadow-[inset_0_0_0_1px_var(--line)]"
        >
          <span>{portfolio.layerNotice}</span>
          <button
            type="button"
            onClick={portfolio.dismissLayerNotice}
            aria-label="Dismiss notice"
            className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer font-semibold"
          >
            ×
          </button>
        </div>
      )}
    </>
  );
};

/**
 * Single Route Map for Alba Coffee across Portfolio Front Door, Case Study,
 * all four operational surfaces, Demo Director, and Design System.
 */
export default function App() {
  return (
    <PortfolioProvider>
      <AppShell />
    </PortfolioProvider>
  );
}
