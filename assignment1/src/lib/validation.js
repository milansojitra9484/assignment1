import Decimal from 'decimal.js'
import { toNonNegativeDecimal, toPaise } from '../calculateBill.js'
import { isValidPositiveQty } from './format.js'

/**
 * Computes exact split-payment & cash-change figures using integer paise / Decimal.
 */
export function getPaymentSummary(grandTotal, payments = [], cashReceived = '') {
  const targetPaise = toPaise(grandTotal)
  let paidPaise = 0
  let cashTotalPaise = 0
  let hasCashRow = false

  for (const row of payments) {
    const rowPaise = toPaise(row.amount)
    paidPaise += rowPaise
    if (row.mode === 'cash') {
      hasCashRow = true
      cashTotalPaise += rowPaise
    }
  }

  const remainingPaise = Math.max(0, targetPaise - paidPaise)
  const overpaidPaise = Math.max(0, paidPaise - targetPaise)
  const isExactMatch = paidPaise === targetPaise

  const cashReceivedPaise = toPaise(cashReceived)
  const cashDiffPaise = cashReceivedPaise - cashTotalPaise
  const changeToReturnPaise = hasCashRow ? Math.max(0, cashDiffPaise) : 0
  const cashShortfallPaise = hasCashRow && cashDiffPaise < 0 ? Math.abs(cashDiffPaise) : 0

  const fromPaise = (p) =>
    new Decimal(p).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber()

  return {
    targetPaise,
    paidPaise,
    hasCashRow,
    isExactMatch,
    paidTotal: fromPaise(paidPaise),
    remaining: fromPaise(remainingPaise),
    overpaid: fromPaise(overpaidPaise),
    cashTotal: fromPaise(cashTotalPaise),
    cashReceived: toNonNegativeDecimal(cashReceived).toNumber(),
    changeToReturn: fromPaise(changeToReturnPaise),
    cashShortfall: fromPaise(cashShortfallPaise),
    hasCashShortfall: cashShortfallPaise > 0,
  }
}

/**
 * Returns save-blocking reasons and a boolean `canSave` flag.
 */
export function getSaveValidation(state, billTotals) {
  const { rowOrder, rowsById, stockByItemId, payments, cashReceived } = state
  const blockers = []

  if (rowOrder.length === 0) {
    blockers.push('Cart is empty')
  }

  let invalidQtyCount = 0
  const uniqueItemIds = new Set()
  for (const rowId of rowOrder) {
    const row = rowsById[rowId]
    if (!row) continue
    uniqueItemIds.add(row.itemId)
    if (!isValidPositiveQty(row.qty)) {
      invalidQtyCount += 1
    }
  }
  if (invalidQtyCount > 0) {
    blockers.push(
      `${invalidQtyCount} ${invalidQtyCount === 1 ? 'row has' : 'rows have'} blank or invalid quantity`,
    )
  }

  let pendingCount = 0
  let insufficientCount = 0
  let errorCount = 0
  for (const itemId of uniqueItemIds) {
    const status = stockByItemId[itemId]?.status
    if (status === 'pending') pendingCount += 1
    else if (status === 'insufficient') insufficientCount += 1
    else if (status === 'error') errorCount += 1
  }

  if (pendingCount > 0) {
    blockers.push('Stock check in progress')
  }
  if (insufficientCount > 0) {
    blockers.push(
      `Insufficient stock for ${insufficientCount} ${insufficientCount === 1 ? 'item' : 'items'}`,
    )
  }
  if (errorCount > 0) {
    blockers.push(
      `Stock check failed for ${errorCount} ${errorCount === 1 ? 'item' : 'items'} — retry required`,
    )
  }

  const paymentSummary = getPaymentSummary(billTotals.grandTotal, payments, cashReceived)

  if (rowOrder.length > 0 && !paymentSummary.isExactMatch) {
    if (paymentSummary.remaining > 0) {
      blockers.push(`Payment short by ₹${paymentSummary.remaining.toFixed(2)}`)
    } else {
      blockers.push(`Payment exceeds grand total by ₹${paymentSummary.overpaid.toFixed(2)}`)
    }
  }

  if (rowOrder.length > 0 && paymentSummary.hasCashShortfall) {
    blockers.push(
      `Cash received short by ₹${paymentSummary.cashShortfall.toFixed(2)}`,
    )
  }

  return {
    canSave: blockers.length === 0,
    blockers,
    paymentSummary,
  }
}
