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
 * Formats a primary-unit stock quantity into clean whole mixed units
 * (e.g. 4.958333 Crate with 1:24 Bottle -> "4 Crate, 23 Bottle").
 */
export function formatMixedStock(
  primaryValue,
  primaryUnit = '',
  secondaryUnit = null,
  conversion = 1,
) {
  try {
    const qty =
      primaryValue instanceof Decimal ? primaryValue : new Decimal(primaryValue || 0)
    if (!qty.isFinite() || qty.lte(0)) return `0 ${primaryUnit}`.trim()

    const conv = Number(conversion) || 1
    if (!secondaryUnit || conv <= 1) {
      return `${formatQty(qty, 2)} ${primaryUnit}`.trim()
    }

    const totalSecondary = qty.mul(conv).toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    const wholePrimary = totalSecondary.divToInt(conv)
    const remSecondary = totalSecondary.mod(conv)

    if (wholePrimary.gt(0) && remSecondary.gt(0)) {
      return `${wholePrimary.toString()} ${primaryUnit}, ${remSecondary.toString()} ${secondaryUnit}`
    }
    if (wholePrimary.gt(0)) {
      return `${wholePrimary.toString()} ${primaryUnit}`
    }
    return `${remSecondary.toString()} ${secondaryUnit}`
  } catch {
    return `0 ${primaryUnit}`.trim()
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
