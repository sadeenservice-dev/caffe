# Alba Coffee — Phase 7: Portfolio Layer Architecture

> Phase 7 adds the portfolio framing layer on top of Phases 1–6 without modifying business logic, engines, selectors, product routes, or `src/data/api.ts`.

---

## 1. The Three Layers (Never Competing)

| Layer | Purpose | Default Visibility | Activation |
| --- | --- | --- | --- |
| **Layer 1 · Use** | Real product surfaces (`#/pos`, `#/kds`, `#/t/:tableId`, `#/admin/*`) | Always on; only the small floating Demo Dock button is shown | Explore on my own, or open any role/route |
| **Layer 2 · Guide** | Slim raised `JourneyBar` pill (`Step X of N`, instruction, `Next`, `Skip`, `Show me`, `Back`, `Collapse to a dot`, `End tour`) + 2px focus ring on target | Hidden by default | Visitor starts `Quick look · 60s`, `Full tour · ~4m`, any Journey A–F, or opens `?tour=...` |
| **Layer 3 · Understand** | Explain mode: calm `28px` visual / `44px` hit-area `?` markers on ~40 curated `[data-explain]` elements, single Explain Panel (`Why`, `How`, `Code <=20 lines`, `Trade-offs`), and single quiet event chip | Off by default | Toggle in Demo Dock, press `E`, click `"Open the explanation"` in `#/about`, or open `?explain=<id>` |

**Strict Distraction Rule**: When no tour is active and Explain mode is off, zero Layer 2 or Layer 3 DOM elements render beyond the unobtrusive Demo Dock trigger button. Zero auto-popups, zero timed tooltips, zero auto-playing tours, and zero sounds ever appear unprompted.

---

## 2. Route Map Additions & Deep Links

### Routes
- `#/` — **Front Door**: fits calmly in first screen (`390×844` and `1440×900`), one-sentence intro + configurable builder line, interactive inline SVG **System Map** (4 doors + live event edges), 3-option depth picker (`Quick look · 60s`, `Full tour · ~4m`, `Explore on my own`) + Case Study link, build-time `facts.json` metrics bar, Light Oat / Dark Espresso toggle, Reduce Motion toggle, keyboard shortcut hint (`D` Dock, `E` Explain, `Esc` Close), one hero `DrinkArt`.
- `#/about` — **Architecture & Case Study**: `~68ch` reading measure with sticky section nav, generated event & metric tables (`facts.json`), inline SVG Architecture + Entity Relationship diagrams, Live / Simulated / Not-in-demo table, Design contrast & tap-budget tables, What Next, Role & Stack, and `"See it running"` / `"Open the explanation"` deep links.
- `#/demo` — Existing Demo Director (preserved for direct door launching and test compatibility).
- `#/design-system`, `#/pos/*`, `#/kds/*`, `#/t/*`, `#/takeaway`, `#/admin/*` — Unchanged product routes.

### Deep-Link Query Parameters
Supported inside hash URLs (e.g., `#/kds?role=barista&explain=kds-ticket-priority`) or top-level search params:
- `?role=cashier|barista|guest|manager` — Restores matching `SessionRole` before rendering route.
- `?tour=quick|full|A|B|C|D|E|F` — Starts the selected tour on step 1.
- `?explain=<id>` — Enables Explain mode, navigates to `#/<targetRoute>`, and opens the Explain Panel for `<id>`.
- **Edge cases**: Missing/unknown `explain` ID resolves to nearest valid surface with a plain toast (`"That explanation wasn't found — showing this screen cleanly."`). Unknown `tour` ID or unknown query parameters are ignored cleanly with an informative plain toast rather than crashing.

---

## 3. Strict Overlay Stacking Rules

At most **ONE** primary overlay may be open at any time:
1. Opening **Explain Panel** collapses an expanded `JourneyBar` to a compact dot (if a tour is running) and closes the **Demo Dock panel**.
2. Opening **Demo Dock panel** closes the **Explain Panel**.
3. Opening a **product Sheet or Dialog** (e.g., Customization sheet, Receive Delivery sheet, Shift Close dialog) automatically closes the **Demo Dock panel** and **Explain Panel** so product tasks are never obscured.
4. Switching Dock views while an unsent sheet/form draft exists prompts cleanly in-page (`Keep draft` / `Discard draft` Dialog) instead of losing work or using `window.confirm`.
5. Clicking the **Event Chip** (at most 1 visible chip, `aria-live="polite"`, auto-dismisses after `6s`) opens the single matching Explain entry, replacing the chip immediately.
6. Pressing **`Escape`** closes whichever top overlay is open (`Product Sheet/Dialog` -> `Dock Panel` -> `Explain Panel` -> exits Explain mode).

---

## 4. Tour Definitions

### `quick` — **Quick look · 60 seconds** (3 steps)
1. **Order at the counter** (`/pos` or left split pane >=1280px, `CASHIER`): Tap Latte (or use `Show me`) to add a drink and send/pay Order -> Condition: new sent/paid order beyond seed exists -> Effect: bar ticket + stock deduction + live wait update.
2. **Finish it on the bar** (`/kds` or right split pane >=1280px, `BARISTA`): Start and complete the ticket on KDS -> Condition: a non-seed `TicketCompleted` event exists -> Effect: order moves to `READY` across POS, Call Board, and Guest tracker.
3. **See stock recovery across surfaces** (`/admin/inventory`, `MANAGER`): Receive oat milk or inspect the live inventory impact -> Condition: oat milk delivery/depletion or wait estimate change verified (`Show me` runs oat depletion + delivery showcase cleanly) -> Effect: inventory, menu, and manager dashboard reflect one shared truth.

### `full` — **Full tour · about 4 minutes** (Journeys A → F sequentially)
Chains all 6 real domain journeys (`A` Cashier POS, `B` Barista KDS, `C` Customer QR Table 3, `D` Morning Rush & Pause, `E` Oat Milk Outage & Delivery Recovery, `F` Shift Close & Reconciliation) with live store `check(state)` gates, target element highlighting (`data-tour`), `Skip step`, `Back`, `"Show me"` (marking `"Done for you"`), and final `"What you saw"` summary card linking back to `#/` and `#/about`.

---

## 5. Explain-Mode Curated Entry List (40 Curated Elements)

| # | Explain ID | Surface / Area | Honesty Badge | Code Marker (`<=20 lines`) |
| --- | --- | --- | --- | --- |
| 1 | `domain-model` | Front Door / Demo Director | `live` | `domain-model` |
| 2 | `system-map` | Front Door System Map | `live` | `system-map` |
| 3 | `theme-and-comfort` | Front Door / Dock | `live` | `theme-and-comfort` |
| 4 | `demo-dock` | Floating Demo Dock | `live` | `demo-dock` |
| 5 | `design-system-tokens` | Design System Style Tile | `live` | `design-system-tokens` |
| 6 | `event-bus-and-commands` | Journey Bar & Event Feed | `live` | `event-bus-and-commands` |
| 7 | `order-state-machine` | POS Order Detail | `live` | `order-state-machine` |
| 8 | `pos-menu-tile-availability` | POS Product Tile | `live` | `inventory-depletion-and-availability` |
| 9 | `pos-wait-estimate-chip` | POS Wait Estimate Chip | `live` | `wait-estimate-engine` |
| 10 | `customization-live-price` | Drink Customization Sheet | `live` | `pricing-and-shift-math` |
| 11 | `ticket-modified-warning` | POS Edit / KDS Modified Banner | `live` | `event-bus-and-commands` |
| 12 | `split-payment-tracker` | POS Split Payment & Terminal | `simulated` | `pricing-and-shift-math` |
| 13 | `pricing-and-shift-math` | POS Shift Gate | `live` | `pricing-and-shift-math` |
| 14 | `shift-close-difference` | POS Shift Close | `live` | `pricing-and-shift-math` |
| 15 | `stock-alert-tray` | Surface Tools Stock Tray | `live` | `inventory-depletion-and-availability` |
| 16 | `kds-status-bar` | KDS Status Bar | `live` | `rush-and-pause-engine` |
| 17 | `wait-estimate` | KDS & Admin Wait Metric | `live` | `wait-estimate-engine` |
| 18 | `rush-and-pause-engine` | KDS & Admin Rush Banner | `live` | `rush-and-pause-engine` |
| 19 | `kds-ready-board` | KDS Ready Pass | `live` | `order-state-machine` |
| 20 | `kds-ticket-priority` | KDS Priority Queue Rail | `live` | `kds-ticket-priority` |
| 21 | `kds-ticket-card` | KDS Station Ticket Card | `live` | `kds-ticket-priority` |
| 22 | `kds-ticket-timer` | KDS Escalating Age Timer | `live` | `kds-ticket-priority` |
| 23 | `kds-remake-and-waste` | KDS Remake & Milk Sub | `live` | `inventory-depletion-and-availability` |
| 24 | `kds-call-board-privacy` | Customer Pickup Call Board | `live` | `kds-ticket-priority` |
| 25 | `barista-duty-stepper` | KDS Barista Count Stepper | `live` | `wait-estimate-engine` |
| 26 | `table-qr-token-resolution` | Guest Table QR Landing | `live` | `customer-qr-engine` |
| 27 | `customer-qr-menu-filters` | Guest Allergen & Menu Filter | `live` | `customer-qr-engine` |
| 28 | `customer-qr-checkout-and-merge` | Guest Checkout & Merge | `simulated` | `customer-qr-engine` |
| 29 | `customer-live-status-and-check` | Guest 4-Step Order Tracker | `live` | `customer-qr-engine` |
| 30 | `admin-needs-attention` | Manager Needs Attention | `live` | `admin-overview-and-attention` |
| 31 | `admin-menu-section` | Manager Menu Ledger | `live` | `recipe-cost-and-margin` |
| 32 | `product-margin-readout` | Manager Product Margin | `live` | `recipe-cost-and-margin` |
| 33 | `servings-possible` | Manager Servings Possible | `live` | `inventory-depletion-and-availability` |
| 34 | `recipe-cost-and-margin` | Manager Recipe Matrix | `live` | `recipe-cost-and-margin` |
| 35 | `recipe-what-breaks-if` | Manager "What Breaks If" Sim | `live` | `recipe-what-breaks-if` |
| 36 | `days-of-cover` | Manager 14-Day Cover | `live` | `days-of-cover` |
| 37 | `receive-delivery-restores-availability` | Manager Delivery Receiving | `live` | `delivery-recovery` |
| 38 | `stock-movements-ledger` | Manager Stock Movements | `live` | `delivery-recovery` |
| 39 | `refund-approval` | Manager Refund Approval | `live` | `pricing-and-shift-math` |
| 40 | `roster-feeds-wait-estimate` | Manager Weekly Roster | `live` | `wait-estimate-engine` |
| 41 | `permissions-matrix` | Manager Role Permissions | `live` | `event-bus-and-commands` |
| 42 | `audit-log` | Manager Activity Audit Log | `live` | `event-bus-and-commands` |

---

## 6. Build-Time Facts & Performance Budgets

- `scripts/generate-facts.ts` runs automatically during `npm run build` (`prebuild`), generating:
  - `src/generated/facts.json` (real entity counts, command count, event type count, event-to-effects catalog, Vitest/node:test counts, Explain coverage counts, bundle sizes, Lighthouse scores).
  - `src/generated/explainSnippets.json` (real extracted code blocks, each strictly `<= 20 lines`, plus live worked examples evaluated against the actual pure engines).
- Fails the build if any `EXPLANATIONS` entry references a missing marker, if any extracted snippet exceeds `20` lines, or if required `facts.json` metrics are absent.
- Code splitting (`React.lazy`): `#/` and `#/about` load zero product surface chunks, zero Explain panel/tokenizer chunks, and zero Tour chunks until requested.

---

## 7. Verification Record

- **Tests (`npm test`)**: 24/24 tests passing across `src/logic/alba.test.ts` (20 core/Phases 1–6 tests) and `src/logic/phase7.test.ts` (4 Phase 7 verification tests covering `facts.json`, `<= 20-line` snippets, bidirectional `[data-explain]` <-> `EXPLANATIONS` coverage, deep-link edge cases, and Quick Look + Full Tour progression).
- **Build & Type Check (`npm run build` & `tsc --noEmit`)**: Passed cleanly (`40` entity interfaces, `93` commands, `55` domain events, `42` Explain entries, `18` verified `<= 20-line` snippets). Code-split lazy chunks verified (`ExplainOverlay`, `SplitViewShell`, `AboutCaseStudyPage`, and all 4 operational surfaces load on demand).
- **Browser Verification (`playwright-cli` on `http://localhost:3000`)**: Verified `#/` first-screen fit at `1440×900` (`footerBottom: 814`) and `390×844` in Light Oat and Dark Espresso, zero horizontal overflow across all 12 viewport breakpoints (`320×568` to `2560×1440`) on `#/` and `#/about`, Layer 1 `"Explore on my own"` (`0` open tour bars, `0` Explain markers), Quick Look `60s` side-by-side Split View + `<1280px` 2-tab switch, `D` Dock + `E` Explain Panel + `Esc` close, deep link `#/kds?role=barista&explain=kds-ticket-priority`, and `0` console/page errors.
- **Decorative Element Removed**: Removed the four redundant static SVG terminal circles and duplicate helper caption inside `src/portfolio/SystemMapSvg.tsx` so curved connection paths terminate cleanly onto the four interactive doors.
