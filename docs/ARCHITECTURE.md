# Alba Coffee — Architecture (Phase 1 & Phase 2 Foundation)

Alba Coffee is a four-surface café ecosystem (**Cashier POS**, **Barista KDS**, **Customer QR Ordering**, and **Manager Admin**) running on **one shared domain model**, **one deterministic store**, **one event bus**, and **one simulated clock**.

All currency values are represented in US dollars and stored as **integer cents** (`Cents`). The brand name `"Alba Coffee"` is defined in a single configuration constant (`CAFE_CONFIG.brandName`) in `src/domain/config.ts`.

---

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    CATEGORY ||--o{ PRODUCT : contains
    PRODUCT ||--o{ PRODUCT_MODIFIER_LINK : configures
    MODIFIER_GROUP ||--o{ MODIFIER_OPTION : has
    MODIFIER_GROUP ||--o{ PRODUCT_MODIFIER_LINK : linked_to
    PRODUCT ||--o{ RECIPE : defines_base
    INGREDIENT ||--o{ RECIPE_LINE : used_in
    RECIPE ||--|{ RECIPE_LINE : contains
    INGREDIENT ||--o{ STOCK_MOVEMENT : tracked_by
    DELIVERY ||--|{ DELIVERY_LINE : replenishes
    TABLE ||--o{ ORDER : hosts
    ORDER ||--|{ ORDER_LINE : includes
    ORDER ||--o{ TICKET : dispatches
    ORDER ||--o{ PAYMENT : settled_by
    ORDER ||--o{ REFUND : refunded_by
    SHIFT ||--o{ PAYMENT : books
    SHIFT ||--o{ REFUND : deducts
    STAFF ||--o{ SHIFT : opens
```

### Core Entities (`src/domain/types.ts`)
- **Category**: `id`, `name`, `sortOrder`
- **Product**: `id`, `name`, `slug`, `categoryId`, `basePriceCents`, `station` (`BAR | KITCHEN | NONE`), `prepSeconds`, `isActive`, `allergens`, `artKey`
- **ModifierGroup**: `id`, `code` (`SIZE | MILK | SUGAR | SHOTS | EXTRAS | TEMPERATURE`), `name`, `required`, `minChoices`, `maxChoices`
- **ModifierOption**: `id`, `groupId`, `name`, `priceDeltaCents`, `recipeDelta` (`ingredientId`, `quantityDelta`, `replaceCategory?`), `prepSecondsDelta`, `isAvailableOverride?`
- **ProductModifierLink**: `productId`, `groupId`, `defaultOptionId?`
- **Ingredient**: `id`, `name`, `unit` (`ml | g | pcs`), `onHand`, `reorderLevel`, `costPerUnitCents`
- **Recipe**: `productId`, `size` (`Small | Medium | Large | Standard`), `lines` (`ingredientId`, `quantity`)
- **Order**: `id`, `orderNumber`, `source` (`POS | QR | TAKEAWAY`), `type` (`DINE_IN | TAKE_AWAY`), `tableId?`, `customerName?`, `status` (`OPEN | SENT | PREPARING | READY | SERVED | CLOSED | VOIDED`), `lines`, `notes`, `createdAt`, `sentAt?`, `estimatedReadyAt?`, `mergedFromIds?`, `splitState?`
- **OrderLine**: `id`, `productId`, `snapshotName`, `qty`, `selectedOptions`, `unitPriceCents`, `prepSecondsPerUnit`, `note`, `allergyFlag`, `status` (`DRAFT | SENT | PREPARING | READY | SERVED | REMOVED`)
- **Ticket**: `id`, `orderId`, `orderNumber`, `station` (`BAR | KITCHEN`), `lineIds`, `status` (`NEW | IN_PROGRESS | DONE`), `createdAt`, `startedAt?`, `doneAt?`, `modifiedFlag`, `modificationNote?`, `isAddedTicket?`
- **Payment**: `id`, `orderId`, `shiftId`, `amountCents`, `method` (`CASH | CARD | WALLET`), `tipCents`, `tenderedCents?`, `changeDueCents`, `status` (`COMPLETED | DECLINED`), `createdAt`, `payerLabel?`
- **Refund**: `id`, `orderId`, `shiftId`, `amountCents`, `reason`, `status` (`PENDING | APPROVED | REJECTED`), `requestedBy`, `approvedBy?`, `createdAt`, `resolvedAt?`, `method`
- **Shift**: `id`, `staffId`, `openedAt`, `openingFloatCents`, `closedAt?`, `countedCashCents?`, `expectedCashCents`, `differenceCents?`, `closeNote?`
- **Staff**: `id`, `name`, `role` (`CASHIER | BARISTA | MANAGER`), `isOnDuty`
- **Table**: `id`, `label`, `zone` (`Main Room | Courtyard`), `seats`, `qrToken`
- **StockMovement**: `id`, `ingredientId`, `delta`, `reason` (`SALE | DELIVERY | WASTE | ADJUSTMENT`), `orderId?`, `lineId?`, `createdAt`, `note?`
- **Delivery**: `id`, `supplier`, `receivedAt`, `lines` (`ingredientId`, `quantity`, `costPerUnitCents`)
- **Notification & DomainEvent**: Typed event log entries driving cross-screen updates and the JourneyBar feed.

---

## 2. Order Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> OPEN : startOrder / placeCustomerOrder
    OPEN --> SENT : sendToStations / takePayment
    OPEN --> VOIDED : voidOrder (before payment)
    SENT --> PREPARING : startTicket (any station ticket IN_PROGRESS)
    SENT --> READY : completeTicket (all station tickets DONE)
    SENT --> VOIDED : voidOrder (before payment, with reason)
    PREPARING --> READY : completeTicket (all station tickets DONE)
    PREPARING --> VOIDED : voidOrder (before payment, logs waste)
    READY --> SERVED : markServed
    SERVED --> CLOSED : takePayment (when fully paid & served)
    READY --> CLOSED : markServed (if already paid at counter)
```

### Allowed Transition Rules
1. `OPEN -> SENT`: Requires at least 1 active line and required order metadata (`tableId` for `DINE_IN`, `customerName` for `TAKE_AWAY`). Creates station tickets (`BAR` and/or `KITCHEN`) and depletes inventory idempotently.
2. `SENT -> PREPARING`: Automatically derived when the first station ticket moves from `NEW` to `IN_PROGRESS`.
3. `SENT / PREPARING -> READY`: Automatically derived when all station tickets for the order reach `DONE` (or immediately on send if all items have station `NONE`).
4. `READY -> SERVED`: Triggered by `markServed`. If the order is already paid in full, it also transitions or settles the table check; for `DINE_IN`, marking served + paid frees the table.
5. `SERVED -> CLOSED`: Reached once the order is both `SERVED` and fully paid.
6. `OPEN / SENT / PREPARING -> VOIDED`: Only permitted before any completed payment exists on the order, and requires a non-empty reason. If tickets were already `IN_PROGRESS` or `DONE`, ingredients remain depleted as waste.

---

## 3. Event Flow & Propagation Table

Every state mutation executes through a named command, validates invariants, mutates state atomically, and emits one or more `DomainEvent` records. The propagation layer reacts immediately:

| Domain Event | Triggering Command | Propagated Cross-Surface Effects |
| :--- | :--- | :--- |
| `OrderStarted` | `startOrder` | Initializes working POS order draft. |
| `DraftSaved` | `saveDraft` | Parks current draft in `store.drafts` and clears active ticket. |
| `LineAdded` / `LineEdited` | `addLine` / `updateLine` | Merges identical lines or updates options; recalculates live wait estimate & totals. |
| `LineRemoved` | `removeLine` | Removes line; if already `IN_PROGRESS` on KDS, records `StockMovement(WASTE)` and adjusts order total. |
| `OrderSent` | `sendToStations` / `takePayment` / `placeCustomerOrder` | Creates `BAR`/`KITCHEN` tickets; depletes stock idempotently via `inventory.deplete`; recalculates `waitEstimate`; updates customer tracker & KDS rail. |
| `TicketFlaggedModified` | `updateLine` / `addItemsToSentOrder` | Flags KDS station ticket with `modifiedFlag = true` and modification note; adds follow-up ticket for newly added lines. |
| `TicketStarted` | `startTicket` | Sets order status to `PREPARING`; notifies Cashier POS and Customer live status screen. |
| `TicketCompleted` | `completeTicket` | Marks station ticket `DONE`; when all tickets for order are `DONE`, transitions order to `READY` and raises pickup notification. |
| `PaymentTaken` | `takePayment` | Books revenue and tip to open `Shift`; updates split balance or marks order paid; generates receipt record. |
| `SplitProgress` | `takePayment` (partial) | Persists partial payment against order split state; updates remaining balance. |
| `OrderServed` | `markServed` | Transitions order to `SERVED` (or `CLOSED` if paid); frees table when `DINE_IN` check is settled. |
| `OrderVoided` | `voidOrder` | Marks order `VOIDED` with reason; cancels open KDS tickets. |
| `RefundRequested` | `requestRefund` | Creates `PENDING` refund visible to Manager Admin; does not alter shift expected cash until approved. |
| `RefundApproved` | `approveRefund` | Deducts refund from shift totals; if reason is `"Not served"`, restores ingredients via `StockMovement(ADJUSTMENT)`. |
| `OrdersMerged` | `mergeTableOrders` | Combines lines, notes, tickets, and payments of QR + POS checks on the same table into one primary order. |
| `StockDepleted` / `StockAlertRaised` | `sendToStations` / `adjustStock` / `logWaste` | Updates ingredient `onHand`; recomputes product & modifier availability (`AVAILABLE | LOW | UNAVAILABLE`); raises cashier toast & manager alert when crossing reorder or zero threshold. |
| `DeliveryReceived` | `receiveDelivery` | Increments ingredient `onHand` via `StockMovement(DELIVERY)`; automatically restores `AVAILABLE` status to paused products and modifier options. |
| `RushDetected` | `runRushScenario` / `sendToStations` | Raises wait estimate with rush multiplier; emits manager notification with suggested mitigation (`"Pause cold brew pitcher? +3 min each"`). |
| `ShiftOpened` / `ShiftClosed` | `openShift` / `closeShift` | Opens or closes active shift with denomination count, expected cash calculation, and neutral difference record. |

---

## 4. Single Route Map (Hash Routing)

| Surface | Route Pattern | Role Guard | Phase Status |
| :--- | :--- | :--- | :--- |
| **Cashier POS** | `#/pos` | `CASHIER`, `MANAGER` | **Live in Phase 2** (New Order + Shift Gate) |
| **Cashier POS** | `#/pos/orders` | `CASHIER`, `MANAGER` | **Live in Phase 2** (Open, Ready, Today Ledger) |
| **Cashier POS** | `#/pos/order/:id` | `CASHIER`, `MANAGER` | **Live in Phase 2** (Order Timeline, Edit, Split/Refund/Merge) |
| **Cashier POS** | `#/pos/shift` | `CASHIER`, `MANAGER` | **Live in Phase 2** (Shift Summary, Cash Count & Close) |
| **Barista KDS** | `#/kds` | `BARISTA`, `MANAGER` | Phase 1 Shell (Live tickets from store + Start/Done actions) |
| **Barista KDS** | `#/kds/bar` | `BARISTA`, `MANAGER` | Phase 1 Shell (Filtered to BAR station tickets) |
| **Barista KDS** | `#/kds/kitchen` | `BARISTA`, `MANAGER` | Phase 1 Shell (Filtered to KITCHEN station tickets) |
| **Barista KDS** | `#/kds/ready` | `BARISTA`, `MANAGER` | Phase 1 Shell (Completed tickets & Ready orders) |
| **Customer QR** | `#/t/:tableId` | Any (`GUEST`+) | Phase 1 Shell (Table QR Landing + Live store status) |
| **Customer QR** | `#/t/:tableId/menu` | Any (`GUEST`+) | Phase 1 Shell (Live availability & wait estimate) |
| **Customer QR** | `#/t/:tableId/item/:slug` | Any (`GUEST`+) | Phase 1 Shell (Live item detail & DrinkArt) |
| **Customer QR** | `#/t/:tableId/cart` | Any (`GUEST`+) | Phase 1 Shell (Table cart & quick QR test order) |
| **Customer QR** | `#/t/:tableId/order/:id` | Any (`GUEST`+) | Phase 1 Shell (Live progress line & wait estimate) |
| **Customer QR** | `#/takeaway` | Any (`GUEST`+) | Phase 1 Shell (Order ahead without table) |
| **Manager Admin** | `#/admin/overview` | `MANAGER` | Phase 1 Shell (Live revenue, shift, wait & alerts) |
| **Manager Admin** | `#/admin/menu` | `MANAGER` | Phase 1 Shell (Live 24 products & availability) |
| **Manager Admin** | `#/admin/recipes` | `MANAGER` | Phase 1 Shell (Live recipe definitions) |
| **Manager Admin** | `#/admin/inventory` | `MANAGER` | Phase 1 Shell (Live 20 ingredients, stock movements & delivery) |
| **Manager Admin** | `#/admin/orders` | `MANAGER` | Phase 1 Shell (Live order history & pending refund approval) |
| **Manager Admin** | `#/admin/reports` | `MANAGER` | Phase 1 Shell (Live 14-day revenue & shift reports) |
| **Manager Admin** | `#/admin/staff` | `MANAGER` | Phase 1 Shell (Live staff roster & duty toggle) |
| **Manager Admin** | `#/admin/tables` | `MANAGER` | Phase 1 Shell (Live 12 tables across 2 zones + QR codes) |
| **Manager Admin** | `#/admin/settings` | `MANAGER` | Phase 1 Shell (Tax rate, wait engine weights & brand config) |
| **Demo & System** | `#/demo` | Any | **Live in Phase 1 & 2** (Demo Director & 5 Doors + Journeys A–F) |
| **Demo & System** | `#/design-system` | Any | **Live in Phase 1 & 2** (Tokens, WCAG ratios, 3 registers, primitives, DrinkArt) |
