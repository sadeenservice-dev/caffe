# Alba Coffee — Phase 4 Specification (Customer QR & Takeaway Surface)

Phase 4 replaces the Phase 1 Customer shells (`#/t/:tableId`, `#/t/:tableId/menu`, `#/t/:tableId/item/:slug`, `#/t/:tableId/cart`, `#/t/:tableId/order/:id`, and `#/takeaway`) with the complete mobile-first **Customer QR & Takeaway Ordering** surface (Register 3), plus the **Table QR Codes Sheet** on the POS and Manager Admin (`#/admin/tables`), driving **Journey C** end-to-end (including the same-table POS + QR check merge variant).

---

## 1. Core Product Decisions Implemented
1. **Payment Choice (`Pay now` vs `Pay at the counter`)**:
   - Both choices dispatch the order to `BAR` / `KITCHEN` stations immediately (`OPEN -> SENT`) so no guest order is ever held back waiting for staff approval.
   - `Pay now` processes a simulated card or wallet payment and books revenue + tip to the active shift.
   - `Pay at the counter` marks the order `"Unpaid, pay at counter"` (`paymentTiming = 'PAY_AT_COUNTER'`); the Cashier POS shows it in Open Orders with a one-tap `"Collect payment"` action (`markUnpaidCollected` / `takePayment`).
2. **No Account / No Login**:
   - Guest identity is derived from the table token in the URL (`resolveTableToken`) plus a persisted device session ID (`guestSessionId` in `AlbaStoreState`). First name is optional for tables and required for takeaway.
3. **Same-Table Rule (One Check per Table)**:
   - All open orders on a single table join one check. If the table already has an open POS or QR check when a guest places an order, `placeCustomerOrder` merges the new lines into the table's primary check (`Added by guest` badge on POS lines), emits `CheckMerged` / `OrdersMerged`, and displays `"Added to your table's check"` to the guest.
4. **Anti-Spam Protection**:
   - Enforces at most **3 unpaid QR orders per table** at a time and a **20-second cooldown** between submissions on the simulated clock (`state.now`), returning plain-language messages when triggered.
5. **Register 3 Visual Discipline**:
   - English copy, mobile-first (centered in a 480px column on desktop viewports), tonal layers instead of heavy outlines, studio `DrinkArt` as the hero, one primary action per screen, and a single discreet `"Demo"` marker.

---

## 2. Commands & Events Added / Extended in Phase 4

### Commands (`src/data/api.ts` & `src/store/store.ts`)
- `resolveTableToken(tableIdOrToken)`: Validates the URL parameter against the 12 café tables (`id` or `qrToken`), checks table active status, and checks café opening hours (`06:00–20:00` on the simulated clock).
- `startGuestSession({ mode, tableIdOrToken?, customerName?, phone? })`: Initializes or updates the guest device session and cart context.
- `setAllergyDeclaration(allergyFlag, allergyOtherText?)`: Records the guest's session-level allergy declaration (required once per session and prefilled on subsequent items).
- `addGuestLine(lineInput)`, `updateGuestLine(lineId, updates)`, `removeGuestLine(lineId)` & `undoRemoveGuestLine()`: Manages items in the guest session cart with live option validation and 8-second undo.
- `setPickupSlot(slotId)`: Selects `"ASAP"` or a computed 10-minute takeaway pickup window (with capacity limits that fill up during rush).
- `placeCustomerOrder(input)`: Idempotent by `submissionKey`. Enforces anti-spam rules (max 3 unpaid QR orders on table, 20s cooldown), checks live ingredient/pause availability for every cart line, handles simulated card decline (`simulateDecline: true`) without losing the cart, either merges into the table's existing open check or creates a new order, dispatches station tickets (`BAR`/`KITCHEN`), and depletes inventory.
- `payCheckBalance({ tableId, orderId?, method, tipCents, idempotencyKey, simulateDecline? })`: Settles the remaining unpaid balance on a table's combined check (or individual QR order) from the guest's phone, booking revenue and tip to the active shift.
- `requestStaff(tableId, reason?)`: Creates a cashier/barista `Notification` (`"Table 7 requested a team member"`), throttled with a 60-second cooldown per table on the simulated clock.
- `reorderFromSession(pastOrderId)`: Copies lines from a previous order in the guest session back into the guest cart, flagging any option that has since gone out of stock.
- `markUnpaidCollected({ orderId, method, tipCents? })`: Cashier POS shortcut to collect payment on a `"Pay at the counter"` QR order, immediately updating the guest's live status page to Paid.

### Events Emitted
`GuestSessionStarted`, `GuestOrderPlaced`, `CheckMerged`, `PaymentTakenByGuest`, `UnpaidOrderMarked`, `StaffRequested`, `PickupSlotReserved`.

---

## 3. Customer Screen Map
1. **`#/t/:tableId` (QR Table Landing)**:
   - Displays table label (`"Table 7"`), zone, café brand name from config, live wait estimate (`"Drinks are taking about 4–6 min right now"`), primary `"Start ordering"` button, and secondary `"View open check"` button when the table already has an open check.
   - Friendly error view when token is invalid/inactive or when the café clock is outside opening hours.
2. **`#/t/:tableId/menu` & `#/takeaway` (Customer Menu)**:
   - Search input, horizontally scrollable category tabs, real allergen exclusion filter (`"Hide items with: Dairy / Nut / Gluten"`), computed `"Popular"` row, product tiles with studio `DrinkArt` and live availability (`Available`, `Low`, `Unavailable` with reason, `Paused (busy)` with reason), and sticky bottom cart bar.
3. **`#/t/:tableId/item/:slug` (Item Customization Sheet / Route)**:
   - Guest-friendly customization with live reactive `DrinkArt`, size/milk/temperature/shots/extras deltas, `"adds about X sec"` prep hint, unavailable option reasons, and session-prefilled allergy declaration (`None | Nut | Dairy | Gluten | Other`).
4. **`#/t/:tableId/cart` (Guest Cart & Checkout)**:
   - Cart lines with 2-line option summary, allergy badge, stepper, and remove-with-undo; flagged inline `Remove` / `Swap` if an ingredient ran out or product was paused after adding; guest name (and optional validated phone + pickup slot picker for takeaway); tip chips; `Pay now` vs `Pay at the counter`; simulated decline toggle; and idempotent `Place order`.
5. **`#/t/:tableId/order/:id` (Live Order Status & Open Check)**:
   - Calm 4-step progress line (`Received -> Preparing -> Ready -> Served`) with timestamps, live wait estimate and plain-language station status (`"Your latte is next at the bar"` or `"Drinks ready, food in progress"`), staff remake notes (`"We're remaking your latte, a few extra minutes"`), struck-through cancelled items, full table Open Check view with `"Pay the remaining balance"`, simulated receipt after payment, `"Add more to this table"`, throttled `"Call a team member"`, and `"Reorder"`.
6. **Table QR Codes Sheet (`#/admin/tables` & POS Header/Table Picker)**:
   - Inline SVG QR code for each of the 12 tables with its `#/t/:qrToken` URL and a one-tap `"Simulate scan"` action that switches into the guest flow.
