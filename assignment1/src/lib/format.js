import Decimal from 'decimal.js'

const inrFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function formatINR(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '₹0.00'
  return `₹${inrFormatter.format(num === 0 ? 0 : num)}`
}

export function formatINRWhole(value) {
  const num = Number(value)
  if (!Number.isFinite(num)) return '₹0'
  return `₹${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(num === 0 ? 0 : num)}`
}

/**
 * Formats a Decimal/number quantity cleanly without trailing zeros or floating-point noise.
 */
export function formatQty(value, maxDecimals = 4) {
  try {
    const d = value instanceof Decimal ? value : new Decimal(value)
    if (!d.isFinite()) return '0'
    return d.toDecimalPlaces(maxDecimals, Decimal.ROUND_DOWN).toString()
  } catch {
    return '0'
  }
}

/**
 * Checks whether a raw quantity input represents a valid strictly-positive number.
 * Blank, "abc", negative, 0, incomplete "1.", or non-finite values return false.
 */
export function isValidPositiveQty(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0
  }
  if (typeof raw !== 'string') return false
  const trimmed = raw.trim()
  if (trimmed === '') return false
  if (!/^\d*\.?\d+$/.test(trimmed)) return false
  try {
    const d = new Decimal(trimmed)
    return d.isFinite() && d.gt(0)
  } catch {
    return false
  }
}
