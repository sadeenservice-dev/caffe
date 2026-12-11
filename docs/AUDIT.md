# Alba Coffee — Completeness & Accessibility Audit

Audited live at `http://localhost:3000` across desktop (`1440x900`) and mobile (`390x844`), light ("oat") and dark ("espresso") themes, with automated `axe-core` checks and source inspection across all four operational surfaces (`pos`, `kds`, `customer`, `admin`), portfolio pages, and demo tools.

## Route Completeness Table

| route | surface | status | what is missing or wrong in plain words | which phase was supposed to deliver it |
| --- | --- | --- | --- | --- |
| `#/` | Portfolio | Complete | Renders live 4-door system map, Quick Look / Full Tour / Explore CTAs, and live store counters (`4 surfaces`, `40 entities`, `93 commands`, `55 events`, `42 Explain entries`, `24 tests`). Zero overflow at `390px` and `1440px`. | Phase 7 |
| `#/about` | Portfolio | Partial | Case study renders live `facts.json` tables, worked examples, and event filter; `axe-core` flags 1 `scrollable-region-focusable` violation on a scrollable container missing `tabIndex={0}`. | Phase 7 |
| `#/design-system` | Portfolio | Partial | Live token swatches, motion controls, and all Warm Hospitality primitives render cleanly; `axe-core` flags 1 `color-contrast` violation and 5 `label-content-name-mismatch` violations on demo controls. | Phase 1 / Redesign |
| `#/demo` | Demo | Partial | Role doors, preset scenarios, clock controls, and QR picker work end to end; `axe-core` flags 1 `label-content-name-mismatch` on the top bar SurfaceShell tools button (`aria-label` omits visible text). | Phase 1 / Phase 7 |
| `#/pos` | POS | Partial | Counter register works end to end (smart defaults, customize sheet, hold/resume, send to bar); missing `<h1>` landmark (`page-has-heading-one`), and 25 `label-content-name-mismatch` `axe` warnings on product/shortcut controls. | Phase 2 |
| `#/pos/orders` | POS | Partial | Live searchable open/recent orders list with `EmptyState`; `axe-core` flags 1 `color-contrast` issue and 1 `label-content-name-mismatch` on the top bar tools button. | Phase 2 |
| `#/pos/order/:id` | POS | Partial | Ticket detail, edit line, waste confirmation, split payment, and refund request all work; `axe-core` flags 1 `color-contrast` issue and 1 `label-content-name-mismatch`. | Phase 2 |
| `#/pos/shift` | POS | Partial | Open/close drawer reconciliation with live expected-cash math and discrepancy note; `axe-core` flags 1 `label-content-name-mismatch` on the top bar tools button. | Phase 2 |
| `#/kds` | KDS | Partial | All-stations queue, priority engine, Start/Done bump, remake/waste sheet, rush pause suggestions, and barista duty stepper work; missing `<h1>` (`page-has-heading-one`), 2 `color-contrast`, and 5 `label-content-name-mismatch` violations. | Phase 3 |
| `#/kds/bar` | KDS | Partial | Bar station queue works cleanly; missing `<h1>`, 2 `color-contrast`, and 4 `label-content-name-mismatch` violations. | Phase 3 |
| `#/kds/kitchen` | KDS | Partial | Kitchen station queue works cleanly (with `EmptyState` when clear); missing `<h1>`, 2 `color-contrast`, and 2 `label-content-name-mismatch` violations. | Phase 3 |
| `#/kds/ready` | KDS | Partial | Ready handoff & served flow works with `<h1>`; `axe-core` flags 2 `color-contrast` issues and 1 `label-content-name-mismatch`. | Phase 3 |
| `#/kds/ready?display=1` | KDS | Complete | Privacy-safe customer pickup call board (`selectCallBoardData` strips notes/allergies/totals); 0 `axe-core` violations and 0 overflow at `390px` & `1440px`. | Phase 3 |
| `#/t/:tableId` | Customer | Partial | QR token validation, hours gate, table welcome, and quick re-order link work; `axe-core` flags 1 `color-contrast` and 1 `label-content-name-mismatch`. | Phase 4 |
| `#/t/:tableId/menu` | Customer | Partial | Live allergen exclusion filter, category tabs, availability markers, and sticky bag bar work; missing `<h1>` (`page-has-heading-one`) and 1 `label-content-name-mismatch`. | Phase 4 |
| `#/t/:tableId/item/:slug` | Customer | Partial | Drink customizer, DrinkArt scaling, allergen warning, and add-to-bag work; `axe-core` flags 1 `label-content-name-mismatch`. | Phase 4 |
| `#/t/:tableId/cart` | Customer | Partial | Cart review, same-table check merge, anti-spam guard, and simulated checkout work; `axe-core` flags 1 `label-content-name-mismatch`. | Phase 4 |
| `#/t/:tableId/order/:id` | Customer | Partial | Live 4-step order tracker, station queue rank, remake notes, and check payment work; `axe-core` flags `aria-progressbar-name` (progress bar lacks accessible name) and 1 `label-content-name-mismatch`. | Phase 4 |
| `#/takeaway` | Customer | Partial | Takeaway menu, pickup slots, and mobile checkout work; missing `<h1>` (`page-has-heading-one`) and 1 `label-content-name-mismatch`. | Phase 4 |
| `#/admin/overview` | Admin | Partial | Live KPIs, 15m curve, Needs Attention queue, and Top Items work; `<h1>` (`Live café overview`) mismatches nav (`Overview`), two header buttons compete with page CTAs, missing explicit loading/empty/error states for table/search views, and `label-content-name-mismatch` on top bar tools button. | Phase 5 |
| `#/admin/menu` | Admin | Partial | Product catalog, categories, modifiers, bulk actions, and product sheet work; Recipes lives on a separate route instead of inside the product editor, `<h1>` mismatches nav (`Menu & availability` vs `Menu`), empty search renders blank `<tbody>` without `EmptyState`, missing explicit loading/error states, row cells lack guaranteed `>= 56px` height, inline price button crowds row, and top bar triggers `label-content-name-mismatch`. | Phase 5 |
| `#/admin/recipes` | Admin | Partial | Standalone recipe cost/margin & "What breaks if..." simulator; nav currently buries it under `"More"` instead of redirecting to a tab inside the product editor on Menu; `axe-core` flags 2 critical `select-name` violations (unlabeled `<select>` inputs) plus `label-content-name-mismatch`. | Phase 5 |
| `#/admin/inventory` | Admin | Partial | Stock ledger, stock log, delivery drafts, and adjust sheet work; `<h1>` mismatches nav (`Inventory & deliveries` vs `Inventory`), rows show 2 inline action buttons instead of a row menu, Stock Log lacks `"Filters"` sheet pattern & `EmptyState` when 0 match, missing explicit loading/error states, and top bar triggers `label-content-name-mismatch`. | Phase 5 |
| `#/admin/orders` | Admin | Partial | Order ledger, refund approval banner, filters sheet, and detail sheet work; `<h1>` mismatches nav (`Orders & refund approvals` vs `Orders`), missing empty state when filters match 0 orders, missing explicit loading/error states, missing row action menu (`⋯`), and top bar triggers `label-content-name-mismatch`. | Phase 5 |
| `#/admin/reports` | Admin | Partial | Reads live 14-day revenue/orders, today's net sales, and closed shift list from the store (`AdminShellPage` lines 240–333 shell); missing full Phase 6 breakdowns (product/category/payment-method mix, CSV/print export, staff shift metrics) and clearer coming-soon summary copy; top bar triggers `label-content-name-mismatch`. | Phase 6 |
| `#/admin/staff` | Admin | Partial | Team list, duty/active status, weekly roster coupled to live wait time, and permissions matrix work; buried under `"More"` instead of `"Setup"`, `<h1>` mismatches nav (`Staff & weekly roster` vs `Staff`), and top bar triggers `label-content-name-mismatch`. | Phase 5 |
| `#/admin/tables` | Admin | Partial | Dining areas, table board, printable QR grid, and QR token rotation work; buried under `"More"` instead of `"Setup"`, `<h1>` mismatches nav (`Tables, zones & QR codes` vs `Tables`), `axe-core` flags `heading-order` (`<h3>` rendered directly under `<h1>`), and top bar triggers `label-content-name-mismatch`. | Phase 5 |
| `#/admin/settings` | Admin | Partial | Searchable settings, draft restore, live wait preview, undo, and demo reset work; buried under `"More"` instead of `"Setup"`, `<h1>` mismatches nav (`Café & service settings` vs `Settings`), and dark mode fails `axe-core` `color-contrast` (2.3:1 on `Button variant="danger"` `#F7F5EF` on `#E58C7A`) plus `label-content-name-mismatch`. | Phase 5 |

## Detailed Defect Inventory

### 1. Dead buttons and links
- **None found** via live inspection and code search (`href="#"` and empty `onClick={() => {}}` returned 0 hits). Every navigation link and button in `Nav`, `DemoDock`, `SurfaceShell`, `AdminShellPage`, POS, KDS, and Customer flows invokes a real route or store command.
- Note on Admin navigation structure: `"Recipes"` and `"Shift reports"` were previously hidden inside a `"More"` dropdown alongside `"Staff"`, `"Tables"`, and `"Settings"`, and mobile Admin lacked a dedicated bottom navigation bar + `"More"` sheet.

### 2. Pages that show hardcoded numbers
- **Operational surfaces (`POS`, `KDS`, `Customer`, `Admin`)**: No hardcoded KPI totals or inventory counts found—metrics come from selectors over `AlbaStore`.
  - Minor presentation strings / initial form defaults exist where expected (e.g., `AdminOverviewSection.tsx` baristas stepper bounds `1..4`, `AdminMenuSection.tsx` new-product template defaults `'4.75'` / `'95'`, `AdminStaffSection.tsx` fallback `?? 4` only if a legacy staff record omits `shiftsWorkedThisWeek`).
- **Portfolio Layer (`FrontDoorPage`, `AboutCaseStudyPage`)**: Uses build-time generated `src/generated/facts.json` (`4 surfaces`, `40 entities`, `93 commands`, `55 events`, `42 Explain entries`, `24 tests`) rather than hardcoded marketing copy.

### 3. Screens that disagree with each other
- **Nav label vs Page `<h1>` across Manager Admin**: All 8 admin routes currently display expanded multi-word `<h1>` headings (`Live café overview`, `Menu & availability`, `Inventory & deliveries`, `Orders & refund approvals`, `Shift reports & analytics`, `Staff & weekly roster`, `Tables, zones & QR codes`, `Café & service settings`) that disagree with their navigation labels (`Overview`, `Menu`, `Inventory`, `Orders`, `Reports`, `Staff`, `Tables`, `Settings`).
- **Manager header action vs page primary CTAs**: `AdminShellPage` renders `Receive delivery` and `Activity log` in the shared admin header on every route, competing visually with page-level primary CTAs (`+ Add product`, `+ Receive delivery`, `+ Add staff member`, `+ Add table`, `Save settings`).
- **Recipe editing split between Menu and Recipes**: `AdminMenuSection` contains an inline recipe list inside its Product Editor sheet, while `#/admin/recipes` renders a separate full-page `AdminRecipesSection` with size-scaling & milk-substitution tables and the `"What breaks if..."` simulator. Moving Recipes into a dedicated tab inside the Product Editor on `#/admin/menu` (with `#/admin/recipes` redirecting there) unifies both views on one editor.

### 4. Missing empty, loading, and error states
- **`AdminOverviewSection`**: No explicit loading skeleton, error fallback/retry state, or empty state when zero orders exist (aside from the Needs Attention all-clear box).
- **`AdminMenuSection`**: Filtered product search/filter combinations returning 0 matches render an empty `<table>` `<tbody>` with no `EmptyState` and no reset action; no loading state or recoverable fetch/command `ErrorState` wrapper.
- **`AdminInventorySection`**: Filtered ingredient search/status AND filtered Stock Log (`reasonFilter` / `ingredientFilter`) render blank `<tbody>` rows when 0 items match; no loading state or recoverable `ErrorState`.
- **`AdminOrdersSection`**: Filtered orders matching 0 rows render an empty `<tbody>` with no `EmptyState` + filter reset; no loading state or recoverable `ErrorState`.
- **Non-admin surfaces (`POS`, `KDS`, `Customer`)**: Already implement `EmptyState` across empty queues, searches, carts, and missing orders (`PosNewOrderPage`, `PosOrdersPage`, `PosOrderDetailPage`, `KdsShellPage`, `CustomerShellPage`) plus Suspense `<Skeleton />` route fallbacks in `App.tsx`.

### 5. Viewport overflow (`390px` and `1440px`) and `axe-core` audit findings
- **Horizontal overflow**: Measured `scrollWidth > innerWidth` across all 28 routes at both `1440x900` and `390x844` — **0 routes overflowed** (`false` on every route). Narrow `320px` and wide `2560px` viewports on Admin still need explicit responsive verification after adding the mobile bottom nav & row menus.
- **`axe-core` accessibility violations found before fixes**:
  1. `label-content-name-mismatch` (serious) on `SurfaceShell` top-bar tools button (`aria-label` did not start with / contain visible text `"Manager · Tue 08:10"`).
  2. `color-contrast` (serious, 2.3:1) in Dark mode on `Button variant="danger"` (`#F7F5EF` text on `--danger: #E58C7A`).
  3. `select-name` (critical, 2 nodes) in `AdminRecipesSection` (ingredient `<select>` and outage-simulator `<select>` missing `<label>` / `aria-label`).
  4. `heading-order` (moderate) in `AdminTablesSection` (`<h3>` under `<h1>` without `<h2>`).
  5. Surface-level accessibility items outside Admin (logged for reference): `/pos`, `/kds`, `/kds/bar`, `/kds/kitchen`, `/t/:tableId/menu`, `/takeaway` missing `<h1>`; `/t/:tableId/order/:id` progressbar missing accessible name; `/about` scrollable region missing keyboard focus (`tabIndex`); `/pos*` and `/kds*` minor contrast badges.
