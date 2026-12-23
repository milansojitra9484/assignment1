import { useMemo } from 'react'
import { create } from 'zustand'
import Decimal from 'decimal.js'
import {
  calculateBill,
  toNonNegativeDecimal,
  toPaise,
  toPrimaryQty,
} from '../calculateBill.js'
import { createId, createIdempotencyKey } from '../lib/id.js'
import { formatQty } from '../lib/format.js'

const ZERO = new Decimal(0)
// Globally monotonic sequence counter so removing & re-adding an item
// can never collide with an older in-flight stock check response.
let nextGlobalStockSeq = 0

const createInitialSaveState = () => ({
  status: 'idle', // 'idle' | 'saving' | 'saved' | 'error'
  idempotencyKey: createIdempotencyKey(),
  error: null,
  errorStatus: null,
  savedBill: null,
  mode: null, // 'save' | 'saveAndNew' | null
})

const createInitialDraftState = () => ({
  rowOrder: [],
  rowsById: {},
  placeOfSupply: 'intra',
  stockByItemId: {},
  payments: [],
  cashReceived: '',
  activeHoldId: null,
  saveState: createInitialSaveState(),
  isDirty: false,
  readOnly: false,
})

const makeCartRow = (item, overrides = {}) => ({
  rowId: overrides.rowId ?? createId('row'),
  itemId: item.id ?? item.itemId,
  name: item.name,
  barcode: item.barcode ?? '',
  primaryUnit: item.primaryUnit ?? 'Pcs',
  secondaryUnit: item.secondaryUnit ?? null,
  conversion: item.conversion ?? 1,
  unit: overrides.unit ?? 'primary',
  qty: overrides.qty !== undefined ? String(overrides.qty) : '1',
  rate: overrides.rate !== undefined ? String(overrides.rate) : String(item.rate ?? 0),
  primaryRate:
    overrides.primaryRate !== undefined
      ? String(overrides.primaryRate)
      : String(item.rate ?? 0),
  stock: typeof item.stock === 'number' ? item.stock : undefined,
  discountType: overrides.discountType ?? null, // 'percent' | 'amount' | null
  discountValue:
    overrides.discountValue !== undefined ? String(overrides.discountValue) : '0',
  gstRate: item.gstRate ?? 0,
  cessPerPrimary: item.cessPerPrimary ?? 0,
  taxInclusive: Boolean(overrides.taxInclusive ?? false),
})

/**
 * Pure helper: sums primary-unit quantity across all rows for a given itemId.
 */
export function getItemPrimaryQty(rowOrder, rowsById, itemId) {
  let total = ZERO
  for (const rowId of rowOrder) {
    const row = rowsById[rowId]
    if (!row || row.itemId !== itemId) continue
    total = total.plus(toPrimaryQty(row.qty, row.unit, row.conversion))
  }
  return total
}

/**
 * Pure helper: checks whether an itemId still has at least one row in the cart.
 */
export function hasItemInCart(rowOrder, rowsById, itemId) {
  for (const rowId of rowOrder) {
    if (rowsById[rowId]?.itemId === itemId) return true
  }
  return false
}

/**
 * Pure helper: computes the maximum allowed quantity for `rowId` in its
 * target `unit` so total primary qty across all rows never exceeds `available`.
 * Uses Decimal.ROUND_DOWN to guarantee the capped qty never exceeds stock.
 */
export function getMaxQtyForRow(rowOrder, rowsById, rowId, availableStock, targetUnit) {
  const row = rowsById[rowId]
  if (!row || availableStock === null || availableStock === undefined) return null
  const available = toNonNegativeDecimal(availableStock)
  const totalPrimary = getItemPrimaryQty(rowOrder, rowsById, row.itemId)
  const thisRowPrimary = toPrimaryQty(row.qty, row.unit, row.conversion)
  const otherRowsPrimary = totalPrimary.minus(thisRowPrimary)
  const allowedPrimary = Decimal.max(ZERO, available.minus(otherRowsPrimary))
  const unit = targetUnit ?? row.unit
  const conversion = toNonNegativeDecimal(row.conversion)
  const allowedInUnit =
    unit === 'secondary' && conversion.gt(0)
      ? allowedPrimary.mul(conversion)
      : allowedPrimary
  // Guard tiny repeating decimal residue (e.g. 239.99999999 -> 240).
  const snapped = allowedInUnit.toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
  return snapped.toDecimalPlaces(4, Decimal.ROUND_DOWN)
}

/**
 * Pure helper: computes remaining payable amount clamped at >= 0.
 */
export function computeRemainingAmount(grandTotal, payments = []) {
  const targetPaise = toPaise(grandTotal)
  const paidPaise = payments.reduce((sum, row) => sum + toPaise(row.amount), 0)
  const diffPaise = Math.max(0, targetPaise - paidPaise)
  return new Decimal(diffPaise).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()
}

/**
 * Shared helper: adds a new primary-unit row or increments an existing primary-unit
 * row for the same itemId without overwriting rate, discount, or tax mode.
 * Items that exist only in secondary unit still get a new primary-unit row.
 */
function upsertPrimaryRow(state, item) {
  if (state.readOnly) return state
  const itemId = item.id ?? item.itemId
  const existingPrimaryId = state.rowOrder.find((id) => {
    const row = state.rowsById[id]
    return row && row.itemId === itemId && row.unit === 'primary'
  })

  if (existingPrimaryId) {
    const existing = state.rowsById[existingPrimaryId]
    const nextQty = toNonNegativeDecimal(existing.qty).plus(1)
    return {
      rowsById: {
        ...state.rowsById,
        [existingPrimaryId]: {
          ...existing,
          qty: nextQty.toString(),
        },
      },
      isDirty: true,
    }
  }

  const row = makeCartRow(item, { unit: 'primary', qty: '1' })
  return {
    rowOrder: [...state.rowOrder, row.rowId],
    rowsById: { ...state.rowsById, [row.rowId]: row },
    isDirty: true,
  }
}

export const usePosStore = create((set, get) => ({
  ...createInitialDraftState(),

  // Held-bill list lives across bill resets.
  heldBills: [],
  heldStatus: 'idle', // 'idle' | 'loading' | 'error'
  heldError: null,

  // --- Cart actions ---

  /**
   * Manually adds an item from the catalog sidebar.
   * Enforces live remaining stock when `item.stock` is known so users cannot
   * add more primary units than available from item search.
   */
  addItemManual: (item) =>
    set((state) => {
      if (state.readOnly) return state
      if (typeof item.stock === 'number') {
        const itemId = item.id ?? item.itemId
        const inCart = getItemPrimaryQty(state.rowOrder, state.rowsById, itemId)
        const remaining = toNonNegativeDecimal(item.stock).minus(inCart)
        if (remaining.lt(1)) return state
      }
      return upsertPrimaryRow(state, item)
    }),

  /**
   * Commits a barcode scan against the LATEST store state.
   * Uses the same merge invariant so slow scans never overwrite manual edits.
   */
  addScannedItem: (item) => set((state) => upsertPrimaryRow(state, item)),

  /**
   * Updates ONLY the targeted row so the other 199 CartRow instances skip re-rendering.
   * When `unit` changes without an explicit `rate` override, dynamically converts
   * `rate` using the row's `primaryRate` and `conversion` (Decimal half-up to 2dp).
   */
updateRow: (rowId, patch) =>
  set((state) => {
    if (state.readOnly) return state
    const existing = state.rowsById[rowId]
    if (!existing) return state

    const nextUnit = patch.unit ?? existing.unit
    const unitChanged = patch.unit !== undefined && patch.unit !== existing.unit
    const conversion = toNonNegativeDecimal(
      patch.conversion ?? existing.conversion
    )

    let nextPrimaryRate =
      existing.primaryRate !== undefined
        ? String(existing.primaryRate)
        : String(existing.rate)

      // Keep primaryRate in sync when the user edits rate while in primary unit.
    if (patch.rate !== undefined && nextUnit === 'primary') {
      nextPrimaryRate = String(patch.rate)
    }

    let resolvedRate = patch.rate !== undefined ? String(patch.rate) : existing.rate
    if (unitChanged && patch.rate === undefined && conversion.gt(1)) {
      const basePrimary = toNonNegativeDecimal(nextPrimaryRate)
      if (nextUnit === 'secondary') {
        resolvedRate = basePrimary
          .div(conversion)
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          .toString()
      } else {
        resolvedRate = basePrimary
          .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
          .toString()
      }
    }

    const updated = {
      ...existing,
      ...patch,
      rowId: existing.rowId,
      unit: nextUnit,
      rate: resolvedRate,
      primaryRate: nextPrimaryRate,
    }

    // Discount validation
    const discountType = updated.discountType
    const discountValue = toNonNegativeDecimal(updated.discountValue)
    const originalRate = toNonNegativeDecimal(updated.rate)

    if (discountType === 'percent') {
      // Maximum discount is 100%.
      updated.discountValue = discountValue.gt(100)
        ? '100'
        : discountValue.toString()
    }

    if (discountType === 'amount') {
      // Discount cannot exceed the original unit price.
      updated.discountValue = discountValue.gt(originalRate)
        ? originalRate.toString()
        : discountValue.toString()
    }

    return {
      rowsById: {
        ...state.rowsById,
        [rowId]: updated,
      },
      isDirty: true,
    }
  }),

  removeRow: (rowId) =>
    set((state) => {
      if (state.readOnly) return state
      const existing = state.rowsById[rowId]
      if (!existing) return state

      const nextRowOrder = state.rowOrder.filter((id) => id !== rowId)
      const nextRowsById = { ...state.rowsById }
      delete nextRowsById[rowId]

      let nextStockByItemId = state.stockByItemId
      if (!hasItemInCart(nextRowOrder, nextRowsById, existing.itemId)) {
        nextStockByItemId = { ...state.stockByItemId }
        delete nextStockByItemId[existing.itemId]
      }

      return {
        rowOrder: nextRowOrder,
        rowsById: nextRowsById,
        stockByItemId: nextStockByItemId,
        isDirty: nextRowOrder.length > 0 || state.payments.length > 0,
      }
    }),

  /**
   * Bulk-replaces rows (used for 200-row profiling/tests or restoring drafts).
   */
  replaceRowsBulk: (rows) =>
    set((state) => {
      if (state.readOnly) return state
      const rowOrder = []
      const rowsById = {}
      for (const item of rows) {
        const row = item.rowId ? { ...item } : makeCartRow(item)
        rowOrder.push(row.rowId)
        rowsById[row.rowId] = row
      }
      return {
        rowOrder,
        rowsById,
        stockByItemId: {},
        isDirty: rowOrder.length > 0,
      }
    }),

  /**
   * Reduces ONLY the specified row so that the item's total primary qty across
   * all rows equals available stock, or sets this row to "0" if not possible.
   */
  reduceRowToAvailableStock: (rowId) =>
    set((state) => {
      if (state.readOnly) return state
      const row = state.rowsById[rowId]
      if (!row) return state

      const stock = state.stockByItemId[row.itemId]
      if (!stock || stock.available === null || stock.available === undefined) return state

      const available = toNonNegativeDecimal(stock.available)
      const totalPrimary = getItemPrimaryQty(state.rowOrder, state.rowsById, row.itemId)
      const thisRowPrimary = toPrimaryQty(row.qty, row.unit, row.conversion)
      const otherRowsPrimary = totalPrimary.minus(thisRowPrimary)
      const allowedPrimary = available.minus(otherRowsPrimary)

      let nextQtyStr = '0'
      if (allowedPrimary.gt(0)) {
        const conversion = toNonNegativeDecimal(row.conversion)
        const allowedInRowUnit =
          row.unit === 'secondary' ? allowedPrimary.mul(conversion) : allowedPrimary
        nextQtyStr = formatQty(allowedInRowUnit, 4)
      }

      return {
        rowsById: {
          ...state.rowsById,
          [rowId]: {
            ...row,
            qty: nextQtyStr,
          },
        },
        isDirty: true,
      }
    }),

  setPlaceOfSupply: (placeOfSupply) =>
    set((state) => {
      if (state.readOnly) return state
      const next = placeOfSupply === 'inter' ? 'inter' : 'intra'
      if (state.placeOfSupply === next) return state
      return {
        placeOfSupply: next,
        isDirty: state.rowOrder.length > 0 || state.isDirty,
      }
    }),

  // --- Stock check actions (globally monotonic seq prevents stale overwrites) ---

  startStockCheck: (itemId, requestedQty) => {
    const prev = get().stockByItemId[itemId]
    const nextSeq = ++nextGlobalStockSeq
    set((state) => ({
      stockByItemId: {
        ...state.stockByItemId,
        [itemId]: {
          status: 'pending',
          available: prev?.available ?? null,
          requested: Number(requestedQty),
          error: null,
          seq: nextSeq,
        },
      },
    }))
    return nextSeq
  },

  resolveStockCheck: (itemId, seq, result) =>
    set((state) => {
      if (!hasItemInCart(state.rowOrder, state.rowsById, itemId)) return state
      const current = state.stockByItemId[itemId]
      if (!current || current.seq !== seq) return state
      return {
        stockByItemId: {
          ...state.stockByItemId,
          [itemId]: {
            status: result.ok ? 'ok' : 'insufficient',
            available: result.available,
            requested: result.requested,
            error: null,
            seq,
          },
        },
      }
    }),

  failStockCheck: (itemId, seq, errorMessage) =>
    set((state) => {
      if (!hasItemInCart(state.rowOrder, state.rowsById, itemId)) return state
      const current = state.stockByItemId[itemId]
      if (!current || current.seq !== seq) return state
      return {
        stockByItemId: {
          ...state.stockByItemId,
          [itemId]: {
            status: 'error',
            available: current.available,
            requested: current.requested,
            error: errorMessage || 'Stock check failed',
            seq,
          },
        },
      }
    }),

  // --- Split payment actions ---

  addPayment: (mode = 'cash', prefillAmount) =>
    set((state) => {
      if (state.readOnly) return state
      let amount = prefillAmount
      if (amount === undefined) {
        const lines = state.rowOrder.map((id) => state.rowsById[id])
        const { grandTotal } = calculateBill({
          placeOfSupply: state.placeOfSupply,
          lines,
        })
        amount = computeRemainingAmount(grandTotal, state.payments)
      }
      const nextPayment = {
        id: createId('pay'),
        mode,
        amount: String(amount),
        amountTouched: false,
      }
      return {
        payments: [...state.payments, nextPayment],
        isDirty: true,
      }
    }),

  /**
   * Changing payment mode intentionally NEVER overwrites the row's amount.
   */
  updatePaymentMode: (id, mode) =>
    set((state) => {
      if (state.readOnly) return state
      return {
        payments: state.payments.map((row) =>
          row.id === id ? { ...row, mode } : row,
        ),
        isDirty: true,
      }
    }),

  updatePaymentAmount: (id, amount) =>
    set((state) => {
      if (state.readOnly) return state
      return {
        payments: state.payments.map((row) =>
          row.id === id ? { ...row, amount: String(amount), amountTouched: true } : row,
        ),
        isDirty: true,
      }
    }),

  removePayment: (id) =>
    set((state) => {
      if (state.readOnly) return state
      return {
        payments: state.payments.filter((row) => row.id !== id),
        isDirty: state.rowOrder.length > 0 || state.payments.length > 1,
      }
    }),

  setCashReceived: (value) =>
    set((state) => {
      if (state.readOnly) return state
      return {
        cashReceived: String(value),
        isDirty: true,
      }
    }),

  // --- Hold / Resume actions ---

  setHeldBills: (heldBills) => set({ heldBills }),
  setHeldStatus: (heldStatus, heldError = null) => set({ heldStatus, heldError }),

  serializeDraft: () => {
    const state = get()
    return {
      placeOfSupply: state.placeOfSupply,
      rows: state.rowOrder.map((id) => ({ ...state.rowsById[id] })),
      payments: state.payments.map((row) => ({ ...row })),
      cashReceived: state.cashReceived,
    }
  },

  restoreHeldBill: ({
    holdId,
    placeOfSupply = 'intra',
    rows = [],
    payments = [],
    cashReceived = '',
  }) =>
    set(() => {
      const rowOrder = []
      const rowsById = {}
      for (const rawRow of rows) {
        const rowId = rawRow.rowId ?? createId('row')
        const normalized = makeCartRow(
          {
            id: rawRow.itemId,
            name: rawRow.name,
            barcode: rawRow.barcode,
            primaryUnit: rawRow.primaryUnit,
            secondaryUnit: rawRow.secondaryUnit,
            conversion: rawRow.conversion,
            gstRate: rawRow.gstRate,
            cessPerPrimary: rawRow.cessPerPrimary,
          },
          {
            rowId,
            unit: rawRow.unit ?? 'primary',
            qty: rawRow.qty ?? '1',
            rate: rawRow.rate ?? '0',
            discountType: rawRow.discountType ?? null,
            discountValue: rawRow.discountValue ?? '0',
            taxInclusive: Boolean(rawRow.taxInclusive ?? false),
          },
        )
        rowOrder.push(rowId)
        rowsById[rowId] = normalized
      }

      return {
        rowOrder,
        rowsById,
        placeOfSupply: placeOfSupply === 'inter' ? 'inter' : 'intra',
        stockByItemId: {},
        payments: payments.map((p) => ({
          id: p.id ?? createId('pay'),
          mode: p.mode ?? 'cash',
          amount: String(p.amount ?? '0'),
          amountTouched: Boolean(p.amountTouched ?? true),
        })),
        cashReceived: String(cashReceived ?? ''),
        activeHoldId: holdId ?? null,
        saveState: createInitialSaveState(),
        isDirty: false,
        readOnly: false,
      }
    }),

  clearActiveHoldId: () => set({ activeHoldId: null }),

  // --- Save actions ---

  beginSave: (mode = 'save') =>
    set((state) => ({
      saveState: {
        ...state.saveState,
        status: 'saving',
        idempotencyKey: state.saveState.idempotencyKey || createIdempotencyKey(),
        error: null,
        errorStatus: null,
        mode,
      },
    })),

  markSaveSuccess: (savedBill, mode = 'save') =>
    set({
      saveState: {
        status: 'saved',
        idempotencyKey: get().saveState.idempotencyKey,
        error: null,
        errorStatus: null,
        savedBill,
        mode,
      },
      isDirty: false,
      readOnly: mode === 'save',
    }),

  markSaveError: (errorMessage, errorStatus = null) =>
    set((state) => ({
      saveState: {
        ...state.saveState,
        status: 'error',
        error: errorMessage || 'Failed to save bill',
        errorStatus,
      },
      isDirty: true,
      readOnly: false,
    })),

  resetForNewBill: () => set(createInitialDraftState()),
}))

// --- Fine-grained selectors & memoized derived hooks ---

export const selectRowOrder = (state) => state.rowOrder
export const selectPlaceOfSupply = (state) => state.placeOfSupply
export const selectRowById = (rowId) => (state) => state.rowsById[rowId]
export const selectStockByItemId = (itemId) => (state) => state.stockByItemId[itemId]

/**
 * Memoized bill calculation hook.
 * Only components that call this hook re-render when cart rows change;
 * CartTable and sibling CartRow components stay untouched.
 */
export function useBillTotals() {
  const placeOfSupply = usePosStore((state) => state.placeOfSupply)
  const rowOrder = usePosStore((state) => state.rowOrder)
  const rowsById = usePosStore((state) => state.rowsById)

  return useMemo(() => {
    const lines = rowOrder.map((id) => rowsById[id]).filter(Boolean)
    return calculateBill({ placeOfSupply, lines })
  }, [placeOfSupply, rowOrder, rowsById])
}

/**
 * Memoized per-row calculation hook for CartRow so typing in row #42
 * only recalculates and re-renders row #42 (not the other 199 rows).
 */
export function useRowCalculation(rowId) {
  const placeOfSupply = usePosStore((state) => state.placeOfSupply)
  const row = usePosStore((state) => state.rowsById[rowId])

  return useMemo(() => {
    if (!row) return null
    return calculateBill({ placeOfSupply, lines: [row] }).lines[0]
  }, [placeOfSupply, row])
}
