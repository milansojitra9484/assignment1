import { api } from '../api/mockApi.js'
import { createId } from './id.js'

/**
 * Legacy held bills (such as HOLD-LEGACY-1) have no schemaVersion/data wrapper
 * and store items directly as [{ itemId, qty, price }] (values may be strings).
 */
export function isLegacyHeldBill(bill) {
  return Boolean(bill && !bill.data && Array.isArray(bill.items))
}

/**
 * Converts either a schemaVersion 2 held bill or a legacy held bill into the
 * normalized draft shape expected by `usePosStore.getState().restoreHeldBill`.
 *
 * For legacy bills:
 * - Loads item metadata via `api.getItemsByIds`.
 * - Uses `price` as rate, primary unit, no discount, exclusive tax, intra-state.
 * - Reports any missing `itemId`s so the UI can warn the user while restoring the rest.
 */
export async function hydrateHeldBill(bill) {
  if (!bill) throw new Error('Invalid held bill')

  if (!isLegacyHeldBill(bill)) {
    const data = bill.data ?? {}
    return {
      holdId: bill.id,
      isLegacy: false,
      placeOfSupply: data.placeOfSupply === 'inter' ? 'inter' : 'intra',
      rows: Array.isArray(data.rows) ? data.rows : [],
      payments: Array.isArray(data.payments) ? data.payments : [],
      cashReceived: data.cashReceived ?? '',
      missingItemIds: [],
    }
  }

  const rawItems = Array.isArray(bill.items) ? bill.items : []
  const uniqueIds = [...new Set(rawItems.map((entry) => entry.itemId).filter(Boolean))]
  const fetchedItems = uniqueIds.length > 0 ? await api.getItemsByIds(uniqueIds) : []
  const itemMap = new Map(fetchedItems.map((item) => [item.id, item]))

  const rows = []
  const missingItemIds = []

  for (const entry of rawItems) {
    const item = itemMap.get(entry.itemId)
    if (!item) {
      missingItemIds.push(entry.itemId)
      continue
    }

    const rate =
      entry.price !== undefined && entry.price !== null && String(entry.price).trim() !== ''
        ? String(entry.price).trim()
        : String(item.rate ?? 0)
    const qty =
      entry.qty !== undefined && entry.qty !== null && String(entry.qty).trim() !== ''
        ? String(entry.qty).trim()
        : '0'

    rows.push({
      rowId: createId('row'),
      itemId: item.id,
      name: item.name,
      barcode: item.barcode ?? '',
      primaryUnit: item.primaryUnit ?? 'Pcs',
      secondaryUnit: item.secondaryUnit ?? null,
      conversion: item.conversion ?? 1,
      unit: 'primary',
      qty,
      rate,
      primaryRate: rate,
      stock: typeof item.stock === 'number' ? item.stock : undefined,
      discountType: null,
      discountValue: '0',
      gstRate: item.gstRate ?? 0,
      cessPerPrimary: item.cessPerPrimary ?? 0,
      taxInclusive: false,
    })
  }

  return {
    holdId: bill.id,
    isLegacy: true,
    placeOfSupply: 'intra',
    rows,
    payments: [],
    cashReceived: '',
    missingItemIds: [...new Set(missingItemIds)],
  }
}
