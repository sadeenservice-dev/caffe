# Alba Coffee — Phase 5 Specification (Manager Admin)

Phase 5 replaces the Phase 1 Manager Admin shells (`#/admin/overview`, `#/admin/menu`, `#/admin/recipes`, `#/admin/inventory`, `#/admin/orders`, `#/admin/staff`, `#/admin/tables`, `#/admin/settings`) with the full production **Manager Admin** surface (keeping `#/admin/reports` as a live-value shell until Phase 6). It completes **Journey E** (an ingredient runs out, dependent products/options auto-pause, and the manager receives a delivery to restore availability across all surfaces), the manager side of **Journey D** (rush & pause suggestion acceptance and auto-resume), the **Refund Approval** flow, and the **Menu & Recipe Edit** cross-surface journey.

---

## 1. Commands & Events Added / Extended in Phase 5

### Commands (`src/data/api.ts` & `src/store/store.ts`)
- **Menu & Categories**:
  - `upsertProduct(input)`: Creates or updates a product (`name`, `slug`, `categoryId`, `basePriceCents`, `station`, `prepSeconds`, `allergens`, `artKey`, `description`, `isActive`, `modifierLinks`). Validates unique slug/name, price bounds (`1..50000` cents), and required fields. Price changes apply to new orders only (existing orders keep their `OrderLine` snapshots). Appends an `AuditLog` entry on price or product edits and emits `ProductUpdated` (and `PriceChanged` when `basePriceCents` changes).
  - `archiveProduct(productId, reason?)` & `unarchiveProduct(productId)`: Archives a product (`isArchived = true`, `isActive = false`) instead of deleting. Products with order history can never be hard-deleted; archiving affects new orders only while open lines remain unaffected. Appends an `AuditLog` entry and emits `ProductArchived` / `ProductUpdated`.
  - `duplicateProduct(productId)`: Clones a product with a unique `-copy` slug and its modifier links and recipes, ready for editing.
  - `setProductActive(productId, isActive)` & `bulkUpdateProducts({ productIds, action: 'ACTIVATE' | 'DEACTIVATE' | 'MOVE_CATEGORY', categoryId? })`: Toggles active state or moves products across categories.
  - `pauseProduct(productId, reason, untilTimestamp?)` & `resumeProduct(productId)`: Reused from Phase 3 so managers can pause any product with a custom duration and reason or resume it early.
  - `upsertCategory({ id?, name, slug? })`, `reorderCategories(orderedCategoryIds)` & `archiveCategory(categoryId)`: Creates, renames, reorders, or archives empty categories (blocked if active products still belong to the category).
  - `upsertModifierGroup(input)` & `upsertModifierOption(input)`: Updates modifier group constraints (`required`, `minChoices`, `maxChoices`) and option values (`name`, `priceDeltaCents`, `recipeDelta`, `prepSecondsDelta`, `isPausedByManager`).
- **Recipes & Unit Conversion**:
  - `upsertRecipe({ productId, size, lines })`: Validates that every line references an active/unarchived ingredient, has `quantity > 0`, and converts compatible units (`L -> ml`, `kg -> g`) or rejects incompatible unit families (`ml <-> g`, `pcs <-> ml`) with a clear fix message. Affects future depletion only; past `StockMovement` rows are untouched. Appends an `AuditLog` entry and emits `RecipeUpdated`.
- **Inventory, Deliveries & Counts**:
  - `upsertIngredient(input)`: Updates ingredient metadata (`name`, `unit`, `reorderLevel`, `costPerUnitCents`, `supplier`, `isArchived`).
  - `receiveDelivery({ supplier, lines, idempotencyKey?, draftId? })`: Idempotent by `idempotencyKey` or `draftId`. Increments `onHand`, writes `StockMovement(DELIVERY)` rows, removes any fulfilled delivery draft, restores paused/unavailable products and options automatically, raises a one-time restoration notification (`"Oat milk is back. Oat options are available."`), and emits `DeliveryReceived`.
  - `createDeliveryDraft({ supplier, lines, note? })`: Saves a pending delivery draft (`DeliveryDraft`) from the Suggested Reorder list; when an ingredient in a draft reaches zero, `#/admin/overview` highlights the draft with a one-tap `"Receive"` action.
  - `logWaste(ingredientId, quantity, note, wasteReason?)`: Logs waste with a structured reason (`Expired`, `Spilled / dropped`, `Dial-in / calibration`, `Damaged packaging`, `Quality check`) plus note, writes `StockMovement(WASTE)`, appends an `AuditLog` entry, and emits `WasteReported` / `StockDepleted`.
  - `countStock({ ingredientId, countedQuantity, note? })`: Compares counted quantity against `onHand`, states the difference neutrally (`"Counted is 120 ml under expected"`), requires a non-empty `note` when `Math.abs(delta * costPerUnitCents) > config.stockCountNoteThresholdCents` or `Math.abs(delta) > reorderLevel * 0.25`, writes `StockMovement(ADJUSTMENT)`, appends an `AuditLog` entry, and emits `StockCounted`.
  - `setReorderLevel(ingredientId, reorderLevel)`: Updates the reorder threshold, appends an `AuditLog` entry, and emits `ReorderLevelChanged`.
- **Orders & Refunds**:
  - `approveRefund(refundId, managerStaffId?, note?)`: Extended to protect closed shifts — if the original order's shift is already closed, books the approved refund to the current open shift with an explicit audit note (never altering a closed shift's historical numbers). Restores stock via `StockMovement(ADJUSTMENT)` only when `reason === 'Not served'`. Appends an `AuditLog` entry and emits `RefundApproved` and `RefundDecided`.
  - `rejectRefund(refundId, note, managerStaffId?)`: Requires a non-empty `note` (blocked without a note), marks the refund `REJECTED`, appends an `AuditLog` entry, and emits `RefundDecided`.
- **Staff, Roster & Baristas on Duty**:
  - `upsertStaff({ id?, name, role, isOnDuty?, isActive? })`: Adds or edits staff; role changes record an `AuditLog` entry and emit `StaffUpdated`.
  - `deactivateStaff(staffId, reason?)`: Never deletes staff with shift/order history; blocks deactivating the last active `MANAGER` (`"There must be at least one active manager"`).
  - `resetStaffPin(staffId)`: Simulated PIN reset recorded in the audit log (no real credentials stored).
  - `setRoster(weeklyRoster)`: Updates the 7-day weekly roster grid (`dayOfWeek -> { MORNING, MIDDAY, AFTERNOON } -> staffIds[]`), recomputes the rostered baristas on duty for the current simulated clock window, updates `waitEstimate` immediately, and emits `RosterUpdated` / `BaristasChanged`.
  - `setBaristasOnDuty(count)`: Reused from Phase 3 (`1..5`), synced between `#/admin/overview`, `#/admin/staff`, and `#/kds`.
- **Tables & Zones**:
  - `upsertZone({ id?, name, sortOrder? })` & `reorderZones(orderedZoneNames)`: Creates, renames, or reorders dining zones.
  - `upsertTable({ id?, label, zone, seats, isActive? })`: Creates or edits a table. Deactivating or removing a table that currently has an open check is blocked with the reason and a link to the open check. Emits `TableUpdated`.
  - `rotateTableToken(tableId)`: Generates a fresh `qrToken` for the table, invalidating the old QR link (which immediately renders the friendly inactive-link page from Phase 4), appends an `AuditLog` entry, and emits `TableTokenRotated`.
- **Settings & Audit Log**:
  - `updateSettings(patch, reason?)`: Validates ranges (`defaultTaxRateBasisPoints: 0..2500`, `rushMultiplier: 1.0..3.0`, `rushQueueThresholdItems: 2..20`, `pickupSlotIntervalMinutes: 5..60`, `pickupSlotMaxOrders: 1..20`, `maxUnpaidQrOrdersPerTable: 1..10`, `submissionCooldownSeconds: 5..120`, `shiftDiscrepancyNoteThresholdCents: 0..10000`), applies immediately to new orders and live engines, stores an undo snapshot, appends an `AuditLog` entry, and emits `SettingsUpdated`.

### Events Emitted
`ProductUpdated`, `ProductArchived`, `RecipeUpdated`, `PriceChanged`, `DeliveryReceived`, `StockCounted`, `ReorderLevelChanged`, `StaffUpdated`, `RosterUpdated`, `TableUpdated`, `TableTokenRotated`, `SettingsUpdated`, `RefundDecided`, `AuditEntryAdded`.

---

## 2. Selectors & Pure Business Rules (`src/logic/recipes.ts` & `src/store/selectors.ts`)
1. **Recipe Cost, Margin & Servings Possible (`src/logic/recipes.ts`)**:
   - Computes exact ingredient cost in integer cents for every size (`Small | Medium | Large | Standard`) and modifier option, net margin in cents (`priceCents - costCents`), margin percentage (`Math.round((marginCents / priceCents) * 100)`), and `servingsPossible` with the limiting ingredient named.
2. **"What Breaks If..." Impact Analyzer**:
   - Pure function using the Phase 1/3 `availability` and `optionAvailability` engine: simulates setting a chosen ingredient's `onHand = 0` and returns every product and modifier option that becomes `UNAVAILABLE`, plus the number of servings affected.
3. **Ingredient Days of Cover & Suggested Reorder List**:
   - Computes 14-day daily usage series and average daily consumption from seeded history + live `StockMovement(SALE | WASTE)` rows.
   - `daysOfCover = onHand / Math.max(1, avgDailyUsage)`.
   - For ingredients with `onHand <= reorderLevel`, computes suggested reorder quantity to reach target cover (`7 days` cover minus `onHand`, rounded to practical pack sizes).
4. **"Needs Attention" Urgency Ledger (`selectAdminNeedsAttention`)**:
   - Ordered strictly by operational urgency:
     1. Shift not opened (`CRITICAL`)
     2. Tickets running late on KDS (`CRITICAL`)
     3. Out-of-stock ingredients & auto-paused products (`HIGH`, with `"Receive draft"` if a `DeliveryDraft` exists)
     4. Active Rush pause suggestion (`HIGH`, `"Pause for 15 min"` / `"Not now"`)
     5. Pending refund approvals (`HIGH`, `"Review & approve"`)
     6. Unpaid QR orders waiting at counter (`MEDIUM`, `"Collect payment"`)
     7. Ingredients at or below reorder level (`MEDIUM`, `"Create delivery draft"`)
   - Empty state: `"Nothing needs you right now."`
5. **Immutable Audit Log (`AuditLogEntry`)**:
   - Every sensitive manager command records `{ id, timestamp, actorStaffId, actorName, actionType, targetLabel, beforeValue, afterValue, reason }`. Read-only across `#/admin/overview`, `#/admin/orders`, and `#/admin/settings` via the Activity sheet.

---

## 3. Manager Admin Screen Map (Register 1/Admin: Calm Linen & Dark Roast Support)
- **`#/admin/overview`**: Hero giant numeral (`Orders today` with `+N vs same hour yesterday` in mono) beside an inline SVG trace of orders per 15 minutes; quiet ruled secondary figures (`Revenue today`, `Average ticket`, `Current wait estimate + reason`, `Open tickets`, `Baristas on duty` stepper, `Rush state`); prioritized `"Needs attention"` ledger with one action per row; link to `#/admin/reports` (Phase 6 shell); and live `"Just happened"` feed (last 15 `DomainEvent` items) + `"Activity (Audit log)"` sheet trigger.
- **`#/admin/menu`**: Product ledger with search, category/station/status filters, sort, bulk actions (`Activate`, `Deactivate`, `Move category`), category manager bar (create, rename, move up/down, archive empty), and right-side **Product Editor Sheet** with live reactive Guest tile + POS tile `DrinkArt` preview, live **Margin readout** from recipe cost, modifier group/option configuration, duplicate, and archive/unarchive.
- **`#/admin/recipes`**: Product selector, per-size recipe line editor with unit conversion validation, modifier recipe deltas table, live **Cost / Price / Margin ($ & %) / Servings Possible + Limiting Ingredient** table by size, and interactive **"What breaks if..."** ingredient outage simulator.
- **`#/admin/inventory`**: Ingredient ledger sorted by urgency (`Out -> Low -> OK`) with 14-day `daysOfCover`, supplier filter, **Suggested Reorder List** with `"Create delivery draft"`, **Receive Delivery Sheet** (with supplier, line items, unit cost, and draft fulfillment), **Log Waste / Count Stock Sheet** (with neutral difference wording and threshold note validation), and **Ingredient Detail Sheet** (14-day inline SVG usage chart, `StockMovement` history with order links, and dependent products).
- **`#/admin/orders`**: Pinned **Pending Refund Approvals** queue at top; full order ledger with search, status/source/payment/refund filters, and cursor-style `"Load more"` pagination (handling 2,100+ historical + live orders without layout shift); and **Order Detail Sheet** with full timeline, station ticket durations, payments/tips, modification & removal audit trail, refund approve/reject (with required note on reject and closed-shift protection on approve), void, mark served, and collect payment.
- **`#/admin/staff`**: Staff ledger (`Active`, `On shift`, `Off`) with add/edit/deactivate (last-manager protection), **Staff Detail Sheet** (role change with in-page confirmation, simulated PIN reset, recent audit actions, shifts worked), **Baristas on duty** stepper + interactive **Weekly Roster Grid** feeding `waitEstimate`, and read-only **Permissions Matrix** table matching actual guards.
- **`#/admin/tables`**: Zone manager (create, rename, reorder) and 12-table status board (`Free`, `Occupied` with elapsed time & check total, `Has unpaid QR order`), inline SVG QR code sheet with `"Copy link"`, `"Simulate scan"`, printable layout preview (`"Preview, nothing is printed"`), and in-page confirmed `"Rotate QR token"` + open-check deactivation guard.
- **`#/admin/settings`**: Café config (brand name constant, fixed USD currency display, tax rate for new orders, weekday opening hours, takeaway slot interval/capacity, tip presets), Operations config (wait engine weights, rush thresholds, ticket timer escalation, pause-suggestion toggle & min impact, QR anti-spam limits, cash & stock discrepancy note thresholds) with inline range validation, `"Preview effect"` readout, Undo toast, and in-page confirmed `"Reset demo"`.
- **`#/admin/reports`**: Remains a clearly labeled `"Planned in phase 6"` shell reading live store metrics and 14-day traces.
