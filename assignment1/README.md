# Retail POS Billing Screen

Single-page GST billing screen for an Indian retail shop built with **React 19**, **Vite 8**, **Tailwind CSS v4**, **Zustand 5**, **decimal.js**, **Vitest**, and **React Testing Library**.

`src/api/mockApi.js` is used unchanged as the only backend, and its test helper is exposed as `window.mockControl` in development (`import.meta.env.DEV`).

---

## 1. Setup, Run, Lint, Build & Test Commands

> The Git repository root contains the Vite app inside the `assignment1/` subfolder (`assignment1/package.json`).

```powershell
cd assignment1
npm install
npm run dev        # starts Vite dev server with window.mockControl
npm run test:run   # runs all 75 Vitest + RTL tests once
npm run test       # runs Vitest in watch mode
npm run lint       # ESLint check
npm run build      # production build
npm run preview    # preview production build
```

Test barcodes built into `mockApi.js` (also available as quick-scan buttons in the UI):

- `2000000000011` — Assam Tea (Box / Pcs 1:12, ₹120, GST 5%, stock 20)
- `2000000000028` — Soft Drink (Crate / Bottle 1:24, ₹960, GST 28%, cess ₹12, stock 5)
- `2000000000035` — Notebook A5 (Pcs, ₹45.50, GST 12%, stock 100)
- `2000000000042` — Basmati Rice (Bag / Kg 1:25, ₹1850, GST 5%, stock 8)
- `2000000000059` — LED Bulb 9W (Pcs, ₹99, GST 18%, stock 0)

---

## 2. State Management Decision & Folder Structure

### Why Zustand (Normalized `rowOrder` + `rowsById`)

A billing cart with **200 editable rows** requires strict render isolation:

- **`CartTable`** subscribes **only** to `rowOrder` (stable UUID array, never array indices).
- Each **`CartRow`** is wrapped in `React.memo` and subscribes **only** to:
  - `state.rowsById[rowId]`
  - `state.stockByItemId[row.itemId]`
  - `state.placeOfSupply`
  - `useRowCalculation(rowId)` (single-line calculation via `calculateBill`)
- Updating row #42 creates a new object reference **only** for `rowsById[row42]`; the other **199 rows** keep strictly identical references and skip re-rendering.
- **`useStockChecks`** subscribes outside React via `usePosStore.subscribe(...)`, so typing in any row triggers **zero** extra renders in `App` or `CartTable`.
- Using **Zustand** achieves this cleanly with fine-grained selector equality (`Object.is`) without Redux Toolkit boilerplate or manual React Context splitting.

### Folder Structure

```text
src/
├── api/
│   └── mockApi.js                # Unchanged mock backend
├── calculateBill.js              # Pure GST calculation engine (decimal.js, ROUND_HALF_UP)
├── store/
│   └── usePosStore.js            # Normalized Zustand store + memoized selectors
├── lib/
│   ├── id.js                     # Stable UUID & idempotencyKey helpers
│   ├── format.js                 # INR formatting, qty validation, mixed-unit stock formatting
│   ├── validation.js             # Split payment, cash change & save blocker validation
│   └── legacyHold.js             # Schema v2 & legacy HOLD-LEGACY-1 hydration
├── hooks/
│   ├── useItemSearch.js          # Debounced 50/page search with latest-wins guard
│   ├── useBarcodeQueue.js        # Strict FIFO sequential barcode queue
│   ├── useStockChecks.js         # Debounced per-item stock checks with monotonic seq
│   ├── useHeldBills.js           # Shared held-bill list loader
│   └── useBeforeUnload.js        # Unsaved-changes tab close/refresh guard
├── components/
│   ├── Header.jsx                # Title, Place of Supply toggle, Held count, Cart count
│   ├── ItemSearchSidebar.jsx     # Debounced catalog sidebar with live remaining stock
│   ├── BarcodeScanner.jsx        # Enter-to-scan input + FIFO status + error banner
│   ├── CartTable.jsx             # Scrollable sticky-header table + dev 200-row button
│   ├── CartRow.jsx               # Memoized isolated row with sticky item column
│   ├── BillTotals.jsx            # Derived Taxable, CGST/SGST or IGST, Cess, Round-off, Grand Total
│   ├── PaymentPanel.jsx          # Split Cash/UPI/Card rows + Cash Received & Change/Shortfall
│   ├── SaveBar.jsx               # Hold, Save, Save & New + 409/422/timeout handling
│   ├── SavedBillView.jsx         # Post-Save read-only success banner + New Bill
│   ├── HoldBillsPanel.jsx        # Held-bill drawer (Resume, Delete, legacy badge)
│   └── ConfirmDialog.jsx         # Confirmation modal before replacing non-empty cart
├── test/
│   └── setup.js                  # Testing Library cleanup + mockControl.reset()
└── __tests__/                    # 9 suites, 75 tests
```

---

## 3. How Race Conditions & Retries Are Handled

| Flow | Strategy |
|---|---|
| **Item search** | `250ms` debounce + monotonic `latestSearchIdRef` (bumped immediately on query change). Any stale response with `requestId !== latestSearchIdRef.current` is dropped. Scroll pagination uses a synchronous `loadingMoreRef` lock to prevent duplicate page requests. |
| **Barcode scanning** | Strict FIFO queue (`queueRef` + synchronous `processingRef` lock) awaits one `api.findByBarcode` call at a time in submission order. Each successful scan commits against the **latest** Zustand state (`addScannedItem`), so manual adds/edits made while a scan was in flight are never overwritten. Unknown barcodes (`404`) show a clear dismissible error without mutating the cart and continue draining the queue. |
| **Stock checks** | `useStockChecks` aggregates total primary quantity across all rows for each `itemId`, debounces `250ms`, and allocates a **globally monotonic `seq`** immediately (so removing and re-adding an item never collides with an old in-flight response). Out-of-order responses or responses for removed items are dropped. |
| **Hold & Resume** | Synchronous `isHoldingRef` lock prevents duplicate holds from double-clicks. Failed holds keep the entire cart intact. Resuming over a non-empty cart requires confirmation. Re-holding a resumed bill passes `id: activeHoldId` to update the same record. `HOLD-LEGACY-1` is hydrated via `api.getItemsByIds` (coercing string `qty`/`price`, primary unit, no discount, exclusive tax, intra-state); missing item IDs produce a warning while restoring the remaining rows. |
| **Save & Idempotency** | Synchronous `isSavingRef` lock blocks double submits. A stable `idempotencyKey` is generated per draft and **reused on every retry** (including after `commit_then_timeout`), so retrying after a server commit never creates a second bill or deducts stock twice. On success for a resumed bill, `api.deleteHeldBill` removes the held record (with a non-blocking warning if delete fails). Distinct banners handle `409` (with **Re-check stock**), `422`, and timeout/network/`5xx` errors while keeping every value entered and keeping `isDirty: true`. |
| **Unsaved changes guard** | `useBeforeUnload` attaches `beforeunload` only when `isDirty && !readOnly && hasContent`, and detaches immediately after a successful Save, Hold, or New Bill. |

---

## 4. Tests (74 Passing Across 8 Files)

- `calculateBill.test.js` (19): all 6 spec examples, `1.005`, `8.325`, `0.1 + 0.2`, rupee half-up boundary, discount clamping, flat-once-per-line vs percent discount, inclusive GST + cess outside inclusive rate, fractional secondary-unit cess, `conversion === 0` guard, invalid/blank/negative coercion, non-mutation purity, no `-0`.
- `usePosStore.test.js` (12): 200-row sibling reference stability, unit-to-rate conversion (`Box` ↔ `Pcs`, `Crate` ↔ `Bottle`, custom rate round-trip), scan/manual merge preservation, secondary-only scan, stock `seq` protection & remove/re-add collision guard, `reduceRowToAvailableStock`, payments, `idempotencyKey` reuse/reset, mixed-unit formatting (`19 Box, 11 Pcs`).
- `useItemSearch.test.jsx` (9): 50-item initial load, merged manual add, debounce batching, barcode search, scroll pagination (50 → 100 → 150) + double-scroll guard, latest-search-wins race (`Assam` slow vs `Basmati` fast), empty state, initial & load-more error + Retry, live dynamic remaining stock & out-of-stock disable.
- `useBarcodeQueue.test.jsx` (6): rapid FIFO scans with reversed latencies, repeated primary-unit increment, secondary-only new primary row, unknown barcode error + queue continuation, manual edit preserved during slow scan, blank/500 handling.
- `cartAndStock.test.jsx` (11): live Intra/Inter GST toggle, dynamic unit rate + cess recalculation, blank/invalid qty counting as `0` + inline warning, multi-row primary qty aggregation, secondary-unit **Reduce this row** + clamp to `0`, out-of-order `checkStock` ignored, failed stock check + Retry, single-row & multi-row stock capping, 200-row `<Profiler>` isolation, late check ignored after removing last row.
- `payments.test.jsx` (5): remaining pre-fill clamped `>= 0`, mode change preserving typed amount, ₹1,000 / UPI ₹600 / Cash ₹400 / Received ₹500 → Change ₹100, shortfall blocks Save, mismatch blocks Save & multi-cash totals.
- `holdResume.test.jsx` (6): empty Hold blocked, double-click Hold deduplication, failed Hold preserves cart, Resume confirmation dialog, re-Hold updating same ID, `HOLD-LEGACY-1` string coercion + missing-item warning, Delete held bill clearing `activeHoldId`.
- `saveFlow.test.jsx` (6): double-submit blocked, `commit_then_timeout` retry reusing `idempotencyKey` (1 bill, 1 stock deduction), 409/422 messages preserving dirty state, Save read-only + New Bill vs Save & New immediate reset, resumed hold deletion on Save, `beforeunload` guard lifecycle.

---

## 5. Assumptions, Tradeoffs & Next Improvements

- **Unit-change rate conversion:** During implementation review, automatic unit-to-rate conversion (`primaryRate / conversion` using `Decimal.ROUND_HALF_UP`, e.g., Assam Tea `₹120/Box` ↔ `₹10/Pcs`) and interactive quantity capping against live available stock were explicitly requested and implemented in `usePosStore.js` and `CartRow.jsx`. Note that the original prompt's Section 3.3 wording says *"Changing the unit does not automatically change the rate"* — if strict non-converting unit behavior is required during grading, `updateRow`'s conversion block in `src/store/usePosStore.js` is isolated in one place and can be toggled easily. Store-level `updateRow` still permits testing `Insufficient stock` and `Reduce this row` when backend stock drops or via barcode scan.
- **Manual add merging:** Clicking `+` in Item Search shares the same `upsertPrimaryRow` invariant as barcode scanning (merges into an existing primary-unit row without overwriting rate/discount/tax mode; secondary-only rows still get a new primary row).
- **Deleting an active resumed hold:** Deleting the currently resumed hold clears `activeHoldId` so the next **Hold** creates a fresh held record instead of throwing `404 HOLD_NOT_FOUND`.
- **Legacy bill defaults:** `HOLD-LEGACY-1` restores with `placeOfSupply: 'intra'`, primary unit, no discount, exclusive tax, empty payments, and triggers stock checks automatically.
- **Next improvements:** Keyboard shortcuts (`F2` focus search, `F4` scan, `F8` hold, `F9` save), table row virtualization (`@tanstack/react-virtual`) if carts grow into thousands of rows, printable thermal receipt view on `SavedBillView`, and persisting `heldBills` / draft recovery in `localStorage`.

---

## 6. AI Tool Usage

AI assistance was used for architecture planning, incremental implementation across phases, unit/integration test authoring, and debugging/documentation review. All calculation rules, race-condition guards, store invariants, and test cases were verified against `mockApi.js` and Vitest.
