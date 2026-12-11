# Alba Coffee — Phase 3 Specification (Barista Display KDS & Call Board)

Phase 3 replaces the Phase 1 Barista Display shells (`#/kds`, `#/kds/bar`, `#/kds/kitchen`, `#/kds/ready`, and `#/kds/ready?display`) with the production **Barista KDS** and **Customer Call Board**, completing **Journey B** (barista prepares the order end-to-end), the barista side of **Journey D** (morning rush detection, pause suggestion, auto-compact mode, and auto-resume), and the preparation side of **Journey E** (ingredient depletes mid-service, stock alert notice, and barista remake with waste logging).

---

## 1. Commands & Events Added / Extended in Phase 3

### Commands (`src/data/api.ts` & `src/store/store.ts`)
- `startTicket(ticketId)`: Transitions a station ticket `NEW -> IN_PROGRESS`, records `startedAt`, transitions the parent order `SENT -> PREPARING`, and stores an undo snapshot (`undoTicketAction` within the undo window). Idempotent on double tap.
- `completeTicket(ticketId)`: Marks all lines on the ticket completed and transitions the ticket `IN_PROGRESS | NEW -> DONE` with `doneAt`. When all tickets for the order reach `DONE`, transitions the order to `READY`, raises a POS pickup highlight, adds the order to `#/kds/ready` and the Call Board, and emits `OrderReady`. Idempotent on double tap.
- `completeLine(ticketId, lineId)`: Completes an individual line on a ticket (used on large orders > 5 lines with `"5/8"` section progress or from the line-actions sheet). Automatically calls `completeTicket` when the last remaining line on the ticket is completed.
- `undoTicketAction(ticketId)`: Reverts the most recent `startTicket`, `completeTicket`, or `completeLine` transition cleanly (returning an order from `READY -> PREPARING` or `PREPARING -> SENT` if needed) and emits `TicketUndone`.
- `acknowledgeModification(ticketId)`: Clears the unacknowledged modification pulse on a `Modified` ticket (`modificationSeenAt = state.now`), records the acknowledgement on the order timeline for the cashier, and emits `ModificationAcknowledged`.
- `remakeLine({ ticketId, lineId, reason, substituteOptionId? })`: Flags a line as remade with a plain-language reason (e.g., `"Out of oat milk — remaking with whole milk"`), logs a `StockMovement(WASTE)` for the discarded drink, optionally substitutes an option, notifies the cashier POS and customer status screen, and emits `LineRemade` and `WasteReported`.
- `flagTicketProblem(ticketId, note)`: Flags an operational issue on a ticket and notifies the cashier and manager.
- `reportWaste({ ingredientId, quantity, note, ticketId?, orderId?, lineId? })`: Logs a `StockMovement(WASTE)` directly from the barista station and recomputes ingredient availability.
- `setBaristasOnDuty(count)`: Adjusts the active on-duty barista count (`1..5`), immediately feeding `waitEstimate` and `rush.detect` across all surfaces and emitting `BaristasChanged`.
- `setStationCompact(isCompact, manualOverride?)`: Toggles Compact mode on the KDS rail (`true` automatically when entering `RUSH`, or manually toggled by the barista).
- `pauseProduct(productId, reason, untilTimestamp?)` & `resumeProduct(productId)`: Pauses a product distinctly from out-of-stock (`availability.status = 'PAUSED'`, `reason = 'Paused (busy)'`), blocking new POS and Customer orders while leaving in-flight tickets valid. Automatically resumes when the queue calms below the rush threshold or when `state.now >= untilTimestamp`.
- `acceptPauseSuggestion(productId, durationMinutes = 15)` & `dismissPauseSuggestion(productId)`: Accepts or dismisses the live `rush.suggestPause` banner from either the KDS or Manager Admin shell.
- `markServed(orderId)`: Extended for the KDS Ready screen (`"Handed over"`): transitions `READY -> SERVED` (or `CLOSED` if already paid), removes the order from the Ready list and Call Board, frees the Dine In table when paid, and emits `OrderHandedOver` / `OrderServed`.
- `callBoardAck(orderId)`: Marks a newly ready order on `#/kds/ready?display` as announced.

### Events Emitted
`TicketStarted`, `TicketCompleted`, `LineCompleted`, `TicketUndone`, `ModificationAcknowledged`, `LineRemade`, `WasteReported`, `BaristasChanged`, `RushDetected`, `RushCleared`, `PauseSuggested`, `ProductPaused`, `ProductResumed`, `OrderReady`, `OrderHandedOver`.

---

## 2. Ticket State Machine & Undo Rules

```mermaid
stateDiagram-v2
    [*] --> NEW : sendToStations / placeCustomerOrder / Redo on completed order
    NEW --> IN_PROGRESS : startTicket (whole-card tap)
    IN_PROGRESS --> NEW : undoTicketAction
    IN_PROGRESS --> DONE : completeTicket (whole-card tap) or completeLine (last line)
    DONE --> IN_PROGRESS : undoTicketAction
    DONE --> NEW : Redo ticket created if order modified after completion
```

- **Linked Tickets**: An order with both `BAR` and `KITCHEN` items creates two linked station tickets. Each card displays a linked-station marker (`"Kitchen: in progress"` or `"Bar done, waiting for Kitchen"`). The parent order transitions to `READY` **only** when every station ticket for that order is `DONE`.
- **Modified While In Progress vs After Completion**:
  - If an order line is edited while its ticket is `NEW` or `IN_PROGRESS`, the ticket stays in place, shows `Modified` with the previous value struck through (`~~Whole milk~~ → Oat milk`), and pulses its outline thickness until the barista taps `Seen` (`acknowledgeModification`).
  - If an order is modified *after* its station ticket is already `DONE`, a new linked **Redo** ticket (`isRedoTicket = true`) is created on that station.

---

## 3. Queue-Priority Engine (`src/logic/ticketPriority.ts`)

`ticketPriority(ticket, nowMs, context)` is a pure, deterministic function returning `{ score: number; primaryReason: string; reasons: string[]; timerTier: 'NORMAL' | 'AGING' | 'LATE' | 'VERY_LATE'; elapsedSeconds: number }`:
1. **Late Position Lock**: Once a ticket crosses `lateThresholdSeconds` (default `240s` / 4 min, or `360s` / 6 min for `VERY_LATE`), it receives a pinned late boost so a `LATE` or `VERY_LATE` ticket never drops behind non-late tickets.
2. **Age Progression**: Every elapsed second adds steady priority weight (`ageWeightPerTenSeconds`).
3. **Take Away Customer Waiting**: `TAKE_AWAY` orders with a named customer waiting at the counter add `takeAwayWaitingBoost` (`"Customer waiting at counter"`).
4. **Allergy Flag**: Any line on the ticket with `allergyFlag !== 'None'` adds `allergyBoost` (`"Allergy flag"`).
5. **Table Half-Served**: If a sibling station ticket on the same order is already `DONE` while this ticket is still open, adds `halfServedBoost` (`"Table half-served"`).
6. **Modified Stability**: `Modified` tickets never lose their accumulated age priority (`createdAt` is preserved) and never drop in position.
7. **Deterministic Tie-Breaking**: Ties break by earliest `ticket.createdAt`, then `ticket.orderNumber`, then `ticket.id`.

---

## 4. Rush Detection & Pause Suggestion Engine (`src/logic/rush.ts`)

1. **`rush.detect(queue, staffOnDuty, nowMs, config)`**:
   - Computes active tickets, total pending items, and on-duty baristas.
   - Returns `level`: `'NORMAL' | 'BUSY' | 'RUSH'` and the exact rule that fired (e.g., `"9 open tickets with 2 baristas"` or `"11 drinks queued on Bar (2 baristas)"`).
   - Crossing into `RUSH` automatically switches the KDS rail to `Compact` mode and notifies the Manager shell.
2. **`rush.suggestPause(queue, products, recipes, nowMs)`**:
   - Ranks active, unpaused products that have remaining demand in the queue by `(prepSeconds * queuedUnits) / queueClearanceFactor`.
   - Computes plain-language impact (`"Pausing Cold brew saves about 3 min per order"`), affected products, and suggested duration (`15 min`).
   - **Safety Rule**: Never suggests pausing a product that is part of an allergen-critical order (`allergyFlag !== 'None'`) currently in the open queue.
   - **Auto-Resume**: When the queue calms back to `'NORMAL'` or the pause timer expires on the simulated clock, paused products automatically resume and notify both KDS and POS.

---

## 5. KDS Screen Map (Register 2: Dark Roast)
- **`#/kds`** (All stations), **`#/kds/bar`** (Bar only), **`#/kds/kitchen`** (Kitchen only):
  - **Status Bar**: Station tabs with live counts, live wait estimate + bottleneck reason, open tickets count, today's average prep time, baristas-on-duty stepper (`1–5`), rush state marker + fired rule, sound toggle (off by default, visual cue always paired), simulated clock speed (`1x | 5x | 20x` in demo mode), and Compact toggle.
  - **Rush Suggestion Banner & Stock Alert Tray**: Calm top banners when `BUSY`/`RUSH` or when an ingredient is `OUT`/`LOW`.
  - **Ticket Rail**: Horizontal scrolling rail (wrapping into a 2-row grid in Compact mode on large screens, vertical stack on phones) with keyboard navigation (`ArrowLeft`/`ArrowRight`, `Space`/`Enter` for Start/Done, `S` for Seen, `U` for Undo, `R` for Remake sheet).
- **`#/kds/ready`** (Barista Ready Handoff) & **`#/kds/ready?display`** (Customer Call Board):
  - Ready page lists orders waiting for pickup/service with live waiting timer, escalating shape markers, type, table/name, and one-tap `Handed over` (`markServed`).
  - `?display` mode renders the full-screen privacy-safe **Customer Call Board** (giant mono order numbers and first names only — zero allergy details, zero prices/totals) optimized for 1920/2560 TVs and phones.
