import { beforeEach, describe, expect, it } from 'vitest'
import {
  computeRemainingAmount,
  getItemPrimaryQty,
  usePosStore,
} from '../store/usePosStore.js'
import { formatINR, formatMixedStock, isValidPositiveQty } from '../lib/format.js'

const TEA = {
  id: 'ITM-0001',
  name: 'Assam Tea',
  barcode: '2000000000011',
  primaryUnit: 'Box',
  secondaryUnit: 'Pcs',
  conversion: 12,
  rate: 120,
  gstRate: 5,
  cessPerPrimary: 0,
}

const DRINK = {
  id: 'ITM-0002',
  name: 'Soft Drink',
  barcode: '2000000000028',
  primaryUnit: 'Crate',
  secondaryUnit: 'Bottle',
  conversion: 24,
  rate: 960,
  gstRate: 28,
  cessPerPrimary: 12,
}

beforeEach(() => {
  usePosStore.getState().resetForNewBill()
  usePosStore.getState().setHeldBills([])
  usePosStore.getState().setHeldStatus('idle', null)
})

describe('usePosStore — normalized cart & 200-row sibling stability', () => {
  it('stores stable UUID rowIds and keeps all 199 sibling refs untouched when editing row #42', () => {
    const store = usePosStore.getState()
    const items = Array.from({ length: 200 }, (_, i) => ({
      ...TEA,
      id: `ITM-${String(i + 1).padStart(4, '0')}`,
      name: `Item ${i + 1}`,
      barcode: `3${String(i + 1).padStart(12, '0')}`,
    }))
    store.replaceRowsBulk(items)

    const before = usePosStore.getState()
    const targetRowId = before.rowOrder[41]
    const beforeRefs = before.rowOrder.map((id) => before.rowsById[id])

    store.updateRow(targetRowId, { qty: '1.' })

    const after = usePosStore.getState()
    expect(after.rowOrder).toHaveLength(200)
    expect(after.rowsById[targetRowId].qty).toBe('1.')
    expect(after.rowsById[targetRowId]).not.toBe(beforeRefs[41])

    let unchangedSiblings = 0
    for (let i = 0; i < 200; i++) {
      if (i === 41) continue
      if (after.rowsById[after.rowOrder[i]] === beforeRefs[i]) {
        unchangedSiblings += 1
      }
    }
    expect(unchangedSiblings).toBe(199)
    expect(after.isDirty).toBe(true)
  })

  it('converts rate dynamically when switching between primary and secondary units', () => {
    const store = usePosStore.getState()
    store.addItemManual(TEA) // 1 Box = 12 Pcs, rate = 120
    const teaRowId = usePosStore.getState().rowOrder[0]

    // Box -> Pcs: 120 / 12 = 10
    store.updateRow(teaRowId, { unit: 'secondary' })
    expect(usePosStore.getState().rowsById[teaRowId]).toMatchObject({
      unit: 'secondary',
      rate: '10',
      primaryRate: '120',
    })

    // Pcs -> Box: restores 120
    store.updateRow(teaRowId, { unit: 'primary' })
    expect(usePosStore.getState().rowsById[teaRowId]).toMatchObject({
      unit: 'primary',
      rate: '120',
    })

    // Custom primary rate 150 -> Pcs 12.5 -> Box 150 (no rounding drift)
    store.updateRow(teaRowId, { rate: '150' })
    store.updateRow(teaRowId, { unit: 'secondary' })
    expect(usePosStore.getState().rowsById[teaRowId].rate).toBe('12.5')
    store.updateRow(teaRowId, { unit: 'primary' })
    expect(usePosStore.getState().rowsById[teaRowId].rate).toBe('150')

    // Soft Drink: 1 Crate = 24 Bottle, rate = 960 -> 40 -> 960
    store.addItemManual(DRINK)
    const drinkRowId = usePosStore.getState().rowOrder[1]
    store.updateRow(drinkRowId, { unit: 'secondary' })
    expect(usePosStore.getState().rowsById[drinkRowId].rate).toBe('40')
    store.updateRow(drinkRowId, { unit: 'primary' })
    expect(usePosStore.getState().rowsById[drinkRowId].rate).toBe('960')
  })

  it('increments existing primary row on scan without overwriting manual edits', () => {
    const store = usePosStore.getState()
    store.addItemManual(TEA)
    const rowId = usePosStore.getState().rowOrder[0]
    store.updateRow(rowId, {
      rate: '110',
      discountType: 'amount',
      discountValue: '5',
      taxInclusive: true,
    })

    store.addScannedItem(TEA)

    const state = usePosStore.getState()
    expect(state.rowOrder).toHaveLength(1)
    expect(state.rowsById[rowId]).toMatchObject({
      qty: '2',
      rate: '110',
      discountType: 'amount',
      discountValue: '5',
      taxInclusive: true,
    })
  })

  it('adds a new primary-unit row when item exists only in secondary unit', () => {
    const store = usePosStore.getState()
    store.addItemManual(TEA)
    const firstRowId = usePosStore.getState().rowOrder[0]
    store.updateRow(firstRowId, { unit: 'secondary', qty: '6' })

    store.addScannedItem(TEA)

    const state = usePosStore.getState()
    expect(state.rowOrder).toHaveLength(2)
    expect(state.rowsById[state.rowOrder[0]].unit).toBe('secondary')
    expect(state.rowsById[state.rowOrder[1]].unit).toBe('primary')
    expect(state.rowsById[state.rowOrder[1]].qty).toBe('1')
    expect(getItemPrimaryQty(state.rowOrder, state.rowsById, TEA.id).toNumber()).toBe(1.5)
  })
})

describe('usePosStore — stock checks & Reduce this row', () => {
  it('ignores out-of-order stock check responses using globally monotonic seq', () => {
    const store = usePosStore.getState()
    store.addItemManual(DRINK)

    const seq1 = store.startStockCheck(DRINK.id, 2)
    const seq2 = store.startStockCheck(DRINK.id, 6)

    // Latest finishes first (insufficient)
    store.resolveStockCheck(DRINK.id, seq2, {
      itemId: DRINK.id,
      requested: 6,
      available: 5,
      ok: false,
    })
    // Stale first response arrives later (ok)
    store.resolveStockCheck(DRINK.id, seq1, {
      itemId: DRINK.id,
      requested: 2,
      available: 5,
      ok: true,
    })

    const stock = usePosStore.getState().stockByItemId[DRINK.id]
    expect(stock).toMatchObject({
      status: 'insufficient',
      requested: 6,
      available: 5,
      seq: seq2,
    })
  })

  it('merges repeated manual adds of the same primary item without overwriting edits', () => {
    const store = usePosStore.getState()
    store.addItemManual(TEA)
    const rowId = usePosStore.getState().rowOrder[0]
    store.updateRow(rowId, {
      rate: '110',
      discountType: 'amount',
      discountValue: '5',
      taxInclusive: true,
    })

    store.addItemManual(TEA)

    const state = usePosStore.getState()
    expect(state.rowOrder).toHaveLength(1)
    expect(state.rowsById[rowId]).toMatchObject({
      qty: '2',
      rate: '110',
      discountType: 'amount',
      discountValue: '5',
      taxInclusive: true,
    })
  })

  it('reduces only the targeted row to match available stock, or 0 if other rows exceed it', () => {
    const store = usePosStore.getState()
    store.replaceRowsBulk([TEA, TEA])
    const [r0, r1] = usePosStore.getState().rowOrder

    store.updateRow(r0, { qty: '15' })
    store.updateRow(r1, { qty: '10' })
    const seq = store.startStockCheck(TEA.id, 25)
    store.resolveStockCheck(TEA.id, seq, {
      itemId: TEA.id,
      requested: 25,
      available: 20,
      ok: false,
    })

    store.reduceRowToAvailableStock(r1)
    expect(usePosStore.getState().rowsById[r0].qty).toBe('15')
    expect(usePosStore.getState().rowsById[r1].qty).toBe('5')

    store.updateRow(r0, { qty: '25' })
    store.reduceRowToAvailableStock(r1)
    expect(usePosStore.getState().rowsById[r1].qty).toBe('0')
  })

  it('clears stock entry on remove and prevents seq collision after re-add', () => {
    const store = usePosStore.getState()
    store.addItemManual(TEA)
    const rowId = usePosStore.getState().rowOrder[0]
    const seq = store.startStockCheck(TEA.id, 1)

    store.removeRow(rowId)
    expect(usePosStore.getState().stockByItemId[TEA.id]).toBeUndefined()

    store.resolveStockCheck(TEA.id, seq, {
      itemId: TEA.id,
      requested: 1,
      available: 20,
      ok: true,
    })
    expect(usePosStore.getState().stockByItemId[TEA.id]).toBeUndefined()

    store.addItemManual(TEA)
    const seqAfterReadd = store.startStockCheck(TEA.id, 1)
    expect(seqAfterReadd).toBeGreaterThan(seq)
    store.resolveStockCheck(TEA.id, seq, {
      itemId: TEA.id,
      requested: 1,
      available: 0,
      ok: false,
    })
    expect(usePosStore.getState().stockByItemId[TEA.id].status).toBe('pending')
  })
})

describe('usePosStore — payments, save state, hold restore, and helpers', () => {
  it('pre-fills remaining payment clamped at 0 and keeps typed amount when changing mode', () => {
    const store = usePosStore.getState()
    store.addItemManual({ ...TEA, rate: 100, gstRate: 0 })
    store.addPayment('upi', 60)
    store.addPayment('cash')

    const [, cashRow] = usePosStore.getState().payments
    expect(cashRow.amount).toBe('40')

    store.updatePaymentAmount(cashRow.id, '55')
    store.updatePaymentMode(cashRow.id, 'card')

    const updated = usePosStore.getState().payments[1]
    expect(updated.mode).toBe('card')
    expect(updated.amount).toBe('55')
    expect(updated.amountTouched).toBe(true)

    expect(computeRemainingAmount(100, usePosStore.getState().payments)).toBe(0)
  })

  it('reuses idempotencyKey across failed save retries and resets on New Bill', () => {
    const store = usePosStore.getState()
    store.addItemManual(TEA)
    const key1 = usePosStore.getState().saveState.idempotencyKey

    store.beginSave('save')
    store.markSaveError('Request timed out', 0)

    const afterFail = usePosStore.getState()
    expect(afterFail.saveState.idempotencyKey).toBe(key1)
    expect(afterFail.isDirty).toBe(true)
    expect(afterFail.readOnly).toBe(false)
    expect(afterFail.rowOrder).toHaveLength(1)

    store.markSaveSuccess({ billId: 'BILL-00001' }, 'save')
    expect(usePosStore.getState().readOnly).toBe(true)
    expect(usePosStore.getState().isDirty).toBe(false)

    store.resetForNewBill()
    const fresh = usePosStore.getState()
    expect(fresh.rowOrder).toHaveLength(0)
    expect(fresh.readOnly).toBe(false)
    expect(fresh.saveState.idempotencyKey).not.toBe(key1)
  })

  it('serializes and restores a draft cleanly for hold/resume', () => {
    const store = usePosStore.getState()
    store.addItemManual(TEA)
    const rowId = usePosStore.getState().rowOrder[0]
    store.updateRow(rowId, {
      unit: 'secondary',
      qty: '6',
      discountType: 'percent',
      discountValue: '10',
      taxInclusive: true,
    })
    store.setPlaceOfSupply('inter')
    store.addPayment('cash', 50)
    store.setCashReceived('100')

    const draft = store.serializeDraft()
    store.resetForNewBill()
    store.restoreHeldBill({ holdId: 'HOLD-1', ...draft })

    const restored = usePosStore.getState()
    expect(restored.activeHoldId).toBe('HOLD-1')
    expect(restored.placeOfSupply).toBe('inter')
    expect(restored.rowsById[rowId]).toMatchObject({
      unit: 'secondary',
      qty: '6',
      discountType: 'percent',
      discountValue: '10',
      taxInclusive: true,
    })
    expect(restored.payments[0]).toMatchObject({ mode: 'cash', amount: '50' })
    expect(restored.cashReceived).toBe('100')
    expect(restored.isDirty).toBe(false)
    expect(restored.readOnly).toBe(false)
  })

  it('validates quantities, formats INR, and formats mixed Box/Pcs stock cleanly', () => {
    expect(isValidPositiveQty('2')).toBe(true)
    expect(isValidPositiveQty('0.5')).toBe(true)
    expect(isValidPositiveQty('')).toBe(false)
    expect(isValidPositiveQty('0')).toBe(false)
    expect(isValidPositiveQty('-3')).toBe(false)
    expect(isValidPositiveQty('1.')).toBe(false)
    expect(isValidPositiveQty('abc')).toBe(false)
    expect(formatINR(1234.5)).toBe('₹1,234.50')

    // Assam Tea: 20 Boxes, 1 Box = 12 Pcs
    const store = usePosStore.getState()
    store.addItemManual(TEA)
    const rowId = usePosStore.getState().rowOrder[0]
    const afterOneBox = getItemPrimaryQty(
      usePosStore.getState().rowOrder,
      usePosStore.getState().rowsById,
      TEA.id,
    )
    expect(formatMixedStock(20 - afterOneBox.toNumber(), 'Box', 'Pcs', 12)).toBe('19 Box')

    store.updateRow(rowId, { unit: 'secondary', qty: '1' })
    const afterOnePc = getItemPrimaryQty(
      usePosStore.getState().rowOrder,
      usePosStore.getState().rowsById,
      TEA.id,
    )
    expect(formatMixedStock(20 - afterOnePc.toNumber(), 'Box', 'Pcs', 12)).toBe(
      '19 Box, 11 Pcs',
    )
  })
})
