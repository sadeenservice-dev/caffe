# Alba Coffee — Usability & Calm-Design Review

A surface-by-surface heuristic evaluation and tap-budget audit following the Warm Hospitality usability pass across **Cashier POS**, **Barista Display**, **Customer QR App**, **Manager Admin**, and shared workspace chrome.

---

## Core Design & Usability Standards Applied

1. **One job per screen, one primary action per view**: Competing actions demoted into secondary sheets (`Order options`, `Filters`, `Actions`, `More`).
2. **Progressive disclosure**: Secondary workflows (notes, allergies, split billing, rush controls, archive/destructive actions, audit logs) collapsed behind clear labels.
3. **Smart defaults & session memory**: Medium, Whole milk, Hot pre-selected; Cashier POS remembers `Dine In` / `Take Away` and last per-product customization choices within the session.
4. **Fewer taps & calm density**: Initial `#/pos` keeps `<= 12` visible non-tile interactive controls inside `<main>`; Manager top navigation trimmed from 9 links to 5 (`Overview`, `Menu`, `Inventory`, `Orders`, `More`).
5. **Prevent errors & offer Undo**: Disabled buttons carry visible inline reasons; destructive actions require in-page `Dialog` confirmation; reversible removals show Undo toasts.
6. **Recognition over recall & plain hospitality copy**: Visible text labels on every icon action; zero internal jargon (`KDS`, `SKU`, `Z-reports`, `StockMovement`, `Unpaid QR`, `PAY_AT_COUNTER`, `Added by guest` removed from UI).
7. **Eye comfort & accessibility**: Warm charcoal on warm oat (`7:1–12:1` body contrast), minimum `13px` secondary text / `15px` admin base / `16px` touch surfaces, `Default / Large / Extra large` text sizing + `Reduce motion`, and one-time dismissible `SurfaceHint` banner per surface.

### Removed Decorative Elements (Clutter Cleanup)
- Removed the decorative brand dot in `KdsShellPage.tsx` Customer Pickup Call Board header.
- Removed the decorative `"Demo"` pill in `CustomerShellPage.tsx` mobile header.
- Removed repetitive `<DrinkArt>` thumbnails from Manager Admin ledger rows (`AdminOverviewSection`, `AdminMenuSection`, `AdminRecipesSection`), leaving studio drink art strictly on POS tiles, Customer ordering cards, and product detail views.
- Removed the non-sticky `backdrop-blur` custom modal overlay in `AdminMenuSection.tsx` in favor of the standard `<Sheet>` primitive, preserving `backdrop-blur` exclusively on the Customer QR sticky bottom cart bar.

---

## Per-Page Heuristic Review Table

| Surface & Route | Primary Action | Before / After Control Count | Progressive Disclosure Items | Fixes Applied | Remaining Risks |
| --- | --- | --- | --- | --- | --- |
| **Cashier POS — New Order** (`#/pos`) | `Charge $X.XX` | 19+ / **12** visible non-tile controls in `<main>` | Wait queue breakdown (`Wait` pill sheet); `Hold / Recall / Clear / Send without paying` (`Order options` sheet); per-line `Edit options` | Smart-default 1-tap tile add; `Add [item] again` shortcut; remembers `Dine In`/`Take Away` & last drink options; auto-opens table picker with Free tables first; single primary CTA | High-volume custom drinks still require opening `CustomizationSheet` (1 extra tap) |
| **Cashier POS — Shift Gate** (`#/pos` closed) | `Open shift` | 8 / **4** controls | Custom float keypad collapsed unless edited | Pre-filled `$150.00` standard till float; 1-tap open with clear keyboard focus | None |
| **Cashier POS — Customization Sheet** | `Add to order` / `Save changes` | 18 / **9** initial controls | `Extras, note & allergy` collapsed section | Pre-selects Medium / Whole / Hot; remembers per-product choices; out-of-stock milk shows clear substitute prompt | Multi-modifier drinks require scrolling on 390px viewports |
| **Cashier POS — Payment Sheet** | `Complete payment` | 22 / **10** initial controls | `Split bill` (`Even` / `By item`), `Custom cash keypad`, and `Simulate card decline` collapsed | 3 methods (`Cash`, `Card`, `Digital wallet`) + 1 tip preset row + quick exact/next-bill chips; instant receipt preview | Card decline simulation toggle requires opening Advanced/test toggle for QA demos |
| **Cashier POS — Orders** (`#/pos/orders`) | Tap open/ready check to view or settle | 14 / **7** filter & action controls | Secondary filters (`Ready`, `Needs payment`, `All today`) in clean tabs | Replaced `Unpaid QR` / `PAY_AT_COUNTER` jargon with `Pay at counter`; highlighted `Ready` checks at top | Long daily history relies on search input |
| **Cashier POS — Order Detail** (`#/pos/order/:id`) | `Charge remaining` or `Send to stations` | 16 / **9** controls | `Void order`, `Request refund`, and payment ledger collapsed into secondary `More actions` / lower section | Plain `"Added from guest phone"` badge; inline disabled reasons when closed/settled | Multi-line edits after station start trigger confirmation dialog by design |
| **Cashier POS — Shift & Close** (`#/pos/shift`) | `Close shift` | 11 / **6** controls | Cash count keypad & expected-cash breakdown note | Plain English discrepancy explanation; required manager note only when variance exceeds threshold | None |
| **Barista Display — Station Rails** (`#/kds`, `/bar`, `/kitchen`) | `Start` -> `Done` | 12+ chrome + multi-btn cards / **6** header controls + **1** primary action per card | `Remake`, `Flag problem`, `Log waste` inside card `More actions` sheet; Rush pause suggestion banner on demand | 68–72px touch primary button (`Start` / `Done`); 10s non-blocking `Undo` toast; compact priority ordering | Dual-station orders appear in both Bar and Kitchen rails until both complete |
| **Barista Display — Ready & Call Board** (`#/kds/ready`, `?display`) | `Hand off / Served` | 7 / **4** controls | Auto-hide toggle & Call Board display link | Privacy-safe Call Board shows only order numbers and first names; decorative header dot removed | External TV screen zoom depends on browser window sizing |
| **Customer QR — Table Landing** (`#/t/:tableId`) | `Start ordering` | 5 / **3** controls | Allergy filter prompt & table hours details | Shows table label, live wait estimate, and single hero CTA; decorative `"Demo"` pill removed | Closed-hours gate blocks ordering outside configured hours (intentional) |
| **Customer QR — Menu** (`#/t/:tableId/menu`) | `+ Add` / Sticky `View order` bar | 14 / **7** controls above fold | Dietary & allergen filter sheet; search bar | 1-tap `+ Add` for quick drinks; sticky `backdrop-blur` cart bar persists item count & total | Long menu lists scroll vertically on 390px screens |
| **Customer QR — Item Detail** (`#/t/:tableId/item/:slug`) | `Add to order` | 14 / **8** controls | `Notes & allergy` collapsed behind toggle | Smart defaults pre-selected; dietary/allergen markers inline | None |
| **Customer QR — Cart & Tracker** (`#/t/:tableId/cart`, `/order/:id`) | `Place order` / `Call staff` | 12 / **6** controls | Tip presets collapsed cleanly; staff call throttled notice | Plain `Pay now` / `Pay at counter` radio cards; card decline auto-offers switching to `Pay at counter` | Simulated 1-phone checkout per browser session |
| **Customer Takeaway** (`#/takeaway`) | `Start takeaway order` | 9 / **5** controls | Pickup slot picker sheet | Pre-selects earliest available pickup window based on live wait estimate | None |
| **Manager Admin — Overview** (`#/admin/overview`) | Act on `Needs attention` (`Approve refund` / `Receive` / `Pause`) | 18 / **8** initial controls | `See all (N)` attention expander; `Just happened` collapsed by default; `Activity log` sheet | Calm KPI cards + 15-min trace; 2-tap refund approval via in-page `Dialog`; `Z-reports` renamed to `Shift reports` | Large rush queues still surface up to 5 priority items immediately |
| **Manager Admin — Menu** (`#/admin/menu`) | `+ Add item` / `Actions` | 21 / **6** filter/top controls | `Filters` sheet (`Category`, `Station`); row `Actions` sheet; `Advanced -> Archive product` | Replaced custom blur overlay with `<Sheet>`; removed `<DrinkArt>` from rows; single-column editor with draft restore | None |
| **Manager Admin — Recipes** (`#/admin/recipes`) | `Save recipe` | 15 / **8** controls | `What breaks if out` simulator collapsed cleanly | Removed `<DrinkArt>` boxes from selector; added recipe draft auto-save/restore (`Discard draft`) | Unit conversion (`ml`/`g`) validates inline on blur/save |
| **Manager Admin — Inventory** (`#/admin/inventory`) | `+ Receive delivery` | 17 / **7** controls | Delivery suggestion draft & `Stock log` filter | Removed `compactRows` toggle; renamed `StockMovement ledger` -> `Stock log`; row actions simplified to `Receive` + `Adjust` | None |
| **Manager Admin — Orders** (`#/admin/orders`) | Open check detail sheet | 16 / **6** filter controls | `Filters` sheet (`Status`, `Source`, `Payment`); `OrderDetailSheet` | Plain source names (`Counter`, `Table QR`, `Takeaway`); paginated 14-day ledger | Older than 14 days excluded by engine window |
| **Manager Admin — Staff** (`#/admin/staff`) | `+ Add staff` / `Actions` | 14 / **5** controls | Row `Actions` sheet; `Advanced -> Deactivate staff member` | Renamed `Barista (KDS)` -> `Barista`; in-page `Dialog` guard prevents deactivating last Manager | None |
| **Manager Admin — Tables** (`#/admin/tables`) | Open QR / check sheet | 12 / **5** controls | QR `Sheet` -> `Advanced -> Replace QR code` | Plain `Pay at counter checks` label; explicit consequence warning before rotating table QR token | None |
| **Manager Admin — Settings** (`#/admin/settings`) | `Save changes` | 26 / **4** collapsible sections + search | `Advanced & demo reset` collapsed by default | Single-column 4-section layout with live settings search, auto-saved `"Restored draft"` bar, and `Dialog` confirmation for demo reset | None |
| **Manager Admin — Shift Reports** (`#/admin/reports`) | `Open Shift & Cash` | 6 / **4** controls | Shift cash history summary | Plain hospitality naming (`Shift reports`) reading live figures | Full multi-day Z-export planned for Phase 6 |
| **Shared Shell / Demo / Design System** (`/demo`, `/design-system`) | Launch surface or guided journey step | 16 / **9** controls | Comfort settings (`Default` / `Large` / `Extra large`, `Reduce motion`), clock controls, & page tips inside `Tools` sheet | One-time `SurfaceHint` per surface (`localStorage`); Comfort settings applied globally via CSS tokens | None |

---

## 5-Second Test Checklist (Per Screen)

Verify that a first-time user identifies the screen's purpose, state, and next action within 5 seconds:

- [ ] **Cashier POS (`#/pos`)**: Can identify active ticket `#`, Dine In / Take Away mode, product availability, and primary `Charge $X.XX` button within 5s.
- [ ] **Cashier POS Shift Gate**: Immediately sees `Open shift` CTA and pre-filled `$150.00` drawer float.
- [ ] **Cashier Orders (`#/pos/orders`)**: Immediately distinguishes `Ready` handoff orders and `Pay at counter` checks from completed ones.
- [ ] **Barista Display (`#/kds`)**: From 1–2 meters away, immediately spots urgent tickets, allergy flags, and a single huge `Start` or `Done` touch target.
- [ ] **Customer Call Board (`#/kds/ready?display`)**: Guests immediately find their order number and first name under `Ready now` vs `Preparing` without seeing totals or allergies.
- [ ] **Customer QR Landing (`#/t/table-3`)**: Guest confirms table number, live wait time, and taps `Start ordering` without hesitation.
- [ ] **Customer Cart & Tracker**: Guest sees clear `Pay now` vs `Pay at counter` options and live 3-step progress (`Received` -> `Preparing` -> `Ready`).
- [ ] **Manager Overview (`#/admin/overview`)**: Manager sees today's order count, revenue, live pace curve, and top `Needs attention` actions in under 5s.
- [ ] **Manager Menu / Inventory / Settings**: Manager finds search/filter or setting section immediately without horizontal scanning or visual noise.

---

## Automated Tap-Budget & Responsive Matrix (`src/qa/tapBudget.spec.ts`)

Tested across **390px** (phone), **768px** (portrait tablet), and **1440px** (desktop), plus the **320px–2560px** responsive matrix and **Extra large + 200% zoom**:

| Flow | Budget | Measured | Status |
| --- | --- | --- | --- |
| `#/pos` initial visible non-tile controls in `<main>` | `<= 12` | `12` (`1440px`) / `9` (`768px`, `390px`) | Pass |
| POS add default drink | `<= 2` taps | `1` tap | Pass |
| POS charge exact cash | `<= 3` taps | `3` taps | Pass |
| POS split bill 2 ways | `<= 6` taps | `5` taps | Pass |
| POS assign table (Dine In) | `<= 3` taps | `2` taps (desktop) / `3` taps (mobile) | Pass |
| Barista `Start -> Done` | `<= 2` taps | `2` taps | Pass |
| Barista `Remake` line | `<= 4` taps | `2` taps | Pass |
| Barista `Ready -> Served` | `<= 2` taps | `1` tap | Pass |
| Customer QR landing -> add -> cart | `<= 4` taps | `4` taps | Pass |
| Customer QR checkout (`Pay at counter`) | `<= 3` taps | `2` taps | Pass |
| Manager Overview -> `Approve refund` | `<= 2` taps | `2` taps | Pass |
| Manager Inventory -> `Receive delivery` | `<= 5` steps | `2` steps | Pass |
| Viewport matrix (`320px`–`2560px`) horizontal overflow | `0px` | `0px` across all 12 viewports | Pass |
| `Extra large` comfort + `200%` zoom overflow | `0px` | `0px` | Pass |
