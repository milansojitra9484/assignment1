import { useEffect } from 'react'
import { api } from '../api/mockApi.js'
import { getItemPrimaryQty, hasItemInCart, usePosStore } from '../store/usePosStore.js'

export const STOCK_DEBOUNCE_MS = 250

// Module-level timers so Retry actions can trigger checks without prop-drilling
// or forcing CartTable/CartRow re-renders.
const timersByItemId = new Map()
let prevTotalsByItemId = new Map()
let activeDebounceMs = STOCK_DEBOUNCE_MS
let isHookActive = false

function clearTimer(itemId) {
  const timer = timersByItemId.get(itemId)
  if (timer !== undefined) {
    clearTimeout(timer)
    timersByItemId.delete(itemId)
  }
}

function clearAllTimers() {
  for (const timer of timersByItemId.values()) {
    clearTimeout(timer)
  }
  timersByItemId.clear()
}

function computePrimaryTotalsMap(rowOrder, rowsById) {
  const totals = new Map()
  const seen = new Set()
  for (const rowId of rowOrder) {
    const row = rowsById[rowId]
    if (!row || seen.has(row.itemId)) continue
    seen.add(row.itemId)
    totals.set(row.itemId, getItemPrimaryQty(rowOrder, rowsById, row.itemId).toString())
  }
  return totals
}

async function runStockCheck(itemId, qtyInPrimary, seq) {
  try {
    const res = await api.checkStock(itemId, qtyInPrimary)
    usePosStore.getState().resolveStockCheck(itemId, seq, res)
  } catch (err) {
    usePosStore
      .getState()
      .failStockCheck(itemId, seq, err?.message || 'Stock check failed')
  }
}

function scheduleStockCheck(itemId, qtyInPrimary, delayMs) {
  clearTimer(itemId)
  // Mark pending + allocate a globally monotonic seq IMMEDIATELY so Save is
  // blocked during the debounce window and older in-flight responses are dropped.
  const seq = usePosStore.getState().startStockCheck(itemId, qtyInPrimary)

  if (delayMs <= 0) {
    runStockCheck(itemId, qtyInPrimary, seq)
    return
  }

  const timer = setTimeout(() => {
    timersByItemId.delete(itemId)
    if (!isHookActive) return
    const state = usePosStore.getState()
    if (!hasItemInCart(state.rowOrder, state.rowsById, itemId)) return
    const current = state.stockByItemId[itemId]
    if (!current || current.seq !== seq) return
    runStockCheck(itemId, qtyInPrimary, seq)
  }, delayMs)

  timersByItemId.set(itemId, timer)
}

/**
 * Retries a single item's stock check immediately (used by row Retry button).
 */
export function retryStockCheck(itemId) {
  const state = usePosStore.getState()
  if (!hasItemInCart(state.rowOrder, state.rowsById, itemId)) return
  const primaryQty = getItemPrimaryQty(state.rowOrder, state.rowsById, itemId).toNumber()
  scheduleStockCheck(itemId, primaryQty, 0)
}

/**
 * Re-checks stock immediately for every unique item in the cart (e.g. after a 409 error).
 */
export function recheckAllStock() {
  const state = usePosStore.getState()
  const totals = computePrimaryTotalsMap(state.rowOrder, state.rowsById)
  for (const [itemId, qtyStr] of totals.entries()) {
    scheduleStockCheck(itemId, Number(qtyStr), 0)
  }
}

/**
 * Subscribes directly to Zustand store updates (outside React render cycle)
 * so editing 1 of 200 rows never triggers extra renders in App or CartTable.
 */
export function useStockChecks({ debounceMs = STOCK_DEBOUNCE_MS } = {}) {
  useEffect(() => {
    isHookActive = true
    activeDebounceMs = debounceMs
    prevTotalsByItemId = new Map()

    const syncStock = (state) => {
      const nextTotals = computePrimaryTotalsMap(state.rowOrder, state.rowsById)

      // Cancel timers for items removed from the cart.
      for (const prevItemId of prevTotalsByItemId.keys()) {
        if (!nextTotals.has(prevItemId)) {
          clearTimer(prevItemId)
        }
      }

      // Schedule debounced stock checks ONLY for items whose total primary qty changed.
      for (const [itemId, qtyStr] of nextTotals.entries()) {
        if (prevTotalsByItemId.get(itemId) !== qtyStr) {
          scheduleStockCheck(itemId, Number(qtyStr), activeDebounceMs)
        }
      }

      prevTotalsByItemId = nextTotals
    }

    // Check any items already present when mounted.
    syncStock(usePosStore.getState())

    const unsubscribe = usePosStore.subscribe((state, prevState) => {
      if (state.rowOrder === prevState.rowOrder && state.rowsById === prevState.rowsById) {
        return
      }
      syncStock(state)
    })

    return () => {
      isHookActive = false
      unsubscribe()
      clearAllTimers()
      prevTotalsByItemId = new Map()
    }
  }, [debounceMs])
}
