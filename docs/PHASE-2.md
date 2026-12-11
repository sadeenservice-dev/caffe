# Alba Coffee — Phase 2 Specification (Cashier POS)

Phase 2 replaces the Phase 1 POS shells (`#/pos`, `#/pos/orders`, `#/pos/order/:id`, `#/pos/shift`) with the full production Cashier POS surface, driving Journeys **A** (take and pay an order), **E** (cashier side of ingredient depletion and delivery recovery), and the first half of **F** (shift close gating, denomination counting, and neutral discrepancy reporting).

---

## 1. Commands & Events Added / Extended in Phase 2

### Commands (`src/data/api.ts` & `src/store/store.ts`)
- `startOrder(meta?)`: Starts or ensures an active working draft order on the POS.
- `setOrderMeta({ type, tableId, customerName, notes })`: Updates Dine In / Take Away mode, table assignment, or guest name.
- `addLine(orderId, lineInput)`: Adds a customized or quick-tap product line. Merges automatically when `productId`, selected modifier option IDs, `note`, and `allergyFlag` are identical on an unsent line.
- `updateLine(orderId, lineId, updates, confirmStartedEdit?)`: Updates options, quantity, note, or allergy flag. If the line belongs to a sent order whose station ticket is already `IN_PROGRESS`, requires confirmation and flags the station ticket `modifiedFlag = true` with a note.
- `removeLine(orderId, lineId, reason?)`: Removes an unsent line (with undo snapshot support) or removes a sent line (requiring a reason; logs a `StockMovement` with `reason = 'WASTE'` if ticket preparation has started).
- `saveDraft(orderId, label?)` & `recallDraft(draftId)`: Parks the current open draft into `store.drafts` or recalls a parked draft into the active ticket.
- `sendToStations(orderId)`: Validates required fields and ingredient availability, transitions `OPEN -> SENT`, creates per-station tickets (`BAR`, `KITCHEN`), and deducts ingredients idempotently.
- `addItemsToSentOrder(orderId, newLines)`: Appends new lines to an already-sent order and creates a follow-up station ticket flagged with `isAddedTicket = true` and `modifiedFlag = true`.
- `flagTicketModified(ticketId, note)`: Marks a station ticket as modified for the barista.
- `takePayment(input)`: Idempotent by `idempotencyKey`. Supports `CASH`, `CARD`, and `WALLET`, full or split payments (`EVEN` 2–6 ways or `BY_ITEM`), simulated card decline (`simulateDecline: true`), tip recording, and cash change calculation.
- `voidOrder(orderId, reason)`: Voids an unpaid order with a mandatory reason.
- `requestRefund(orderId, amountCents, reason)`: Creates a `PENDING` refund record waiting for manager approval.
- `approveRefund(refundId, managerStaffId)` & `rejectRefund(refundId, managerStaffId)`: Resolves a pending refund; approval books the refund against the open shift and restores stock only if `reason === 'Not served'`.
- `mergeTableOrders(primaryOrderId, secondaryOrderId)`: Merges a customer QR order and a POS order on the same table into one combined check, preserving all lines, notes, tickets, and partial payments.
- `markServed(orderId)`: Marks a `READY` order as `SERVED` (and `CLOSED` if paid in full), freeing the table when a Dine In check finishes.
- `openShift({ staffId, openingFloatCents, denominations })`: Opens a shift from the Shift Gate.
- `closeShift({ countedCashCents, denominations, closeNote })`: Blocked while any order is open (`OPEN`, `SENT`, `PREPARING`, `READY`, or unpaid `SERVED`). Records expected vs counted cash neutrally and requires a note when `Math.abs(differenceCents) > thresholdCents` ($5.00 default).
- `receiveDelivery(deliveryInput)`: Restocks ingredients (including the one-tap `"Receive oat milk delivery"` demo shortcut) and automatically restores product and modifier option availability.

### Events Emitted
`DraftSaved`, `OrderStarted`, `LineAdded`, `LineEdited`, `LineRemoved`, `OrderSent`, `TicketFlaggedModified`, `PaymentTaken`, `SplitProgress`, `RefundRequested`, `RefundApproved`, `OrderVoided`, `OrdersMerged`, `OrderServed`, `ShiftOpened`, `ShiftClosed`, `StockDepleted`, `StockAlertRaised`, `DeliveryReceived`, `RushDetected`.

---

## 2. POS Order State Machine Rules
- **No Selling Without an Open Shift**: If `selectActiveShift(state)` is `null`, `#/pos` renders the **Shift Gate** with denomination steppers and running float counter.
- **Send vs Charge**:
  - `Send to stations` is valid for `DINE_IN` orders with a selected table (or `TAKE_AWAY` orders with a customer name) and at least one available line.
  - `Charge $X` sends any unsent lines to stations first and opens the payment sheet.
- **Tip & Expected Cash Rule**:
  - `expectedCashCents = openingFloatCents + cashSalesCents - cashRefundsApprovedCents` (where `cashSalesCents` is the net cash retained in the drawer: `amountCents + cashTipCents`, i.e., `tenderedCents - changeDueCents`). Card and Wallet tips are tracked in shift totals (`cardTipsCents`) and do not enter the physical cash drawer.

---

## 3. POS Screen Map
1. **`#/pos` (New Order / Shift Gate)**:
   - **Shift Gate** when no shift is open.
   - **Three-zone landscape layout** ($\ge 1024\text{px}$): Left menu zone (60%) with instant search (matching names, categories, and aliases like `"flat"`), category tabs, live computed `"Most ordered"` row, and whole-tile tap product grid; Right order ticket zone (40%) with wait estimate chip, Dine In / Take Away toggle, table picker with open-check merge prompt, drafts tray, line list, and pinned payment action bar.
   - **Portrait tablet & mobile layout** ($< 1024\text{px}$): Full-width menu grid with sticky bottom ticket bar showing item count, live wait estimate, and total; tapping opens the order ticket bottom sheet or full-height payment sheet.
2. **`#/pos/orders` (Open, Ready, Today Ledger)**:
   - Filterable by tab (`Open`, `Ready`, `Today`), status, order type, and search query.
   - `Ready` tab highlights waiting pickup orders with elapsed wait time and one-tap `Mark served`.
3. **`#/pos/order/:id` (Order Details & Actions)**:
   - Timeline (`Sent`, `Preparing`, `Ready`, `Served`, `Closed`) with timestamps, station tickets, lines, payments, and state-machine-guarded actions (`Add items`, `Edit line`, `Remove line`, `Take payment`, `Void`, `Request refund`, `Approve refund` when Manager, `Merge table check`, `Reprint receipt`).
4. **`#/pos/shift` (Shift Summary & Close)**:
   - Live numerals for opening float, cash sales, card/wallet sales, tips, refunds, expected cash, order count, average ticket, and average prep time.
   - Close shift section showing open-order blockers (with direct links) or the denomination cash counter, neutral difference message, threshold note validation, and `Close shift` action.

---

## 4. Edge Cases Handled
1. **Ingredient runs out while product is already on an open draft ticket**: Existing sent orders remain valid; unsent draft lines whose ingredient just ran out are flagged inline with `Remove` or `Swap` options, blocking `Send` / `Charge` until resolved.
2. **Ingredient runs out while customization sheet is open**: The depleted option transitions live to `Unavailable` with reason (`"Oat milk is out"`), and if selected, prompts the cashier to pick an available option.
3. **Double-tap idempotency**: `sendToStations` and `takePayment` check order status and `idempotencyKey` so rapid double clicks never duplicate tickets or payments.
4. **Table open check & QR order merge**: Selecting a table that already has an open POS or QR check offers `"Add to this check"` / `"Merge checks"`, combining lines, notes, and payments cleanly.
5. **Editing or removing a line after preparation started**: Displays an in-page confirmation warning (`"Preparation already started on Bar"`), flags the KDS ticket `Modified`, and logs `StockMovement(WASTE)` when removing a started line.
6. **Split payment with a simulated decline**: Keeps completed split legs intact in the store, preserves remaining balance, and allows retry or switching payment method.
7. **Cash tendered below amount due**: Shows inline validation error and never computes negative change.
8. **Refund pending vs approved**: Cashier refund request stays `PENDING` without altering shift cash until approved by a Manager.
9. **Shift close blocked by open orders**: Lists every open order with a link to `#/pos/order/:id` until all orders are closed or voided.
