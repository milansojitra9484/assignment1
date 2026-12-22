import Decimal from 'decimal.js'

// Isolated Decimal constructor so global Decimal settings are never mutated.
const MoneyDecimal = Decimal.clone({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
})

const ZERO = new MoneyDecimal(0)
const ONE = new MoneyDecimal(1)
const TWO = new MoneyDecimal(2)
const HUNDRED = new MoneyDecimal(100)

const toCleanNumber = (decimal) => {
  const num = decimal.toNumber()
  return num === 0 ? 0 : num
}

export const toNonNegativeDecimal = (value) => {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return ZERO
    return new MoneyDecimal(value)
  }

  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return ZERO
    try {
      const parsed = new MoneyDecimal(trimmed)
      if (!parsed.isFinite() || parsed.isNegative()) return ZERO
      return parsed
    } catch {
      return ZERO
    }
  }

  return ZERO
}

/**
 * Rounds a value half-up to the specified number of decimal places (default 2).
 */
export const roundHalfUp = (value, places = 2) => {
  const decimal = value instanceof MoneyDecimal ? value : new MoneyDecimal(value)
  return decimal.toDecimalPlaces(places, Decimal.ROUND_HALF_UP)
}

/**
 * Converts a line quantity into the item's primary unit.
 * Returns a Decimal for exact aggregation and stock checks.
 */
export const toPrimaryQty = (qty, unit = 'primary', conversion = 1) => {
  const safeQty = toNonNegativeDecimal(qty)
  if (unit !== 'secondary') return safeQty
  const safeConversion = toNonNegativeDecimal(conversion)
  if (safeConversion.lte(0)) return ZERO
  return safeQty.div(safeConversion)
}

/**
 * Converts a rupee amount (number or string) to integer paise using half-up rounding.
 */
export const toPaise = (value) => {
  const safe = toNonNegativeDecimal(value)
  return safe.mul(HUNDRED).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber()
}

/**
 * Pure GST bill calculator following exact assignment rules.
 *
 * @param {object} params
 * @param {"intra"|"inter"} [params.placeOfSupply="intra"]
 * @param {Array<object>} [params.lines=[]]
 */
export function calculateBill({ placeOfSupply = 'intra', lines = [] } = {}) {
  const isInterState = placeOfSupply === 'inter'
  const safeLines = Array.isArray(lines) ? lines : []

  let billTaxable = ZERO
  let billCgst = ZERO
  let billSgst = ZERO
  let billIgst = ZERO
  let billCess = ZERO
  let billExactTotal = ZERO

  const calculatedLines = safeLines.map((line) => {
    const qty = toNonNegativeDecimal(line?.qty)
    const rate = toNonNegativeDecimal(line?.rate)
    const unit = line?.unit === 'secondary' ? 'secondary' : 'primary'
    const conversion = toNonNegativeDecimal(line?.conversion)
    const discountType = line?.discountType ?? null
    const discountValue = toNonNegativeDecimal(line?.discountValue)
    const gstRate = toNonNegativeDecimal(line?.gstRate)
    const cessPerPrimary = toNonNegativeDecimal(line?.cessPerPrimary)
    const taxInclusive = Boolean(line?.taxInclusive)

    // 1. Gross
    const gross = roundHalfUp(qty.mul(rate), 2)

    // 2. Discount (percent or flat amount applied once per line), clamped [0, gross]
    let rawDiscount = ZERO
    if (discountType === 'percent') {
      rawDiscount = roundHalfUp(gross.mul(discountValue).div(HUNDRED), 2)
    } else if (discountType === 'amount') {
      rawDiscount = roundHalfUp(discountValue, 2)
    }
    const discount = MoneyDecimal.min(gross, MoneyDecimal.max(ZERO, rawDiscount))

    // 3. Net
    const net = gross.minus(discount)

    // 4. Tax (inclusive vs exclusive)
    let taxable
    let gst
    if (taxInclusive) {
      const divisor = ONE.plus(gstRate.div(HUNDRED))
      taxable = roundHalfUp(net.div(divisor), 2)
      gst = net.minus(taxable)
    } else {
      taxable = net
      gst = roundHalfUp(taxable.mul(gstRate).div(HUNDRED), 2)
    }

    // 5. GST split
    let cgst = ZERO
    let sgst = ZERO
    let igst = ZERO
    if (isInterState) {
      igst = gst
    } else {
      cgst = roundHalfUp(gst.div(TWO), 2)
      sgst = gst.minus(cgst)
    }

    // 6. Cess (always outside inclusive rate)
    const cess =
      unit === 'secondary'
        ? conversion.gt(0)
          ? roundHalfUp(qty.div(conversion).mul(cessPerPrimary), 2)
          : ZERO
        : roundHalfUp(qty.mul(cessPerPrimary), 2)

    // 7. Line total
    const total = taxable.plus(gst).plus(cess)

    // Accumulate rounded line values for bill totals
    billTaxable = billTaxable.plus(taxable)
    billCgst = billCgst.plus(cgst)
    billSgst = billSgst.plus(sgst)
    billIgst = billIgst.plus(igst)
    billCess = billCess.plus(cess)
    billExactTotal = billExactTotal.plus(total)

    return {
      gross: toCleanNumber(gross),
      discount: toCleanNumber(discount),
      taxable: toCleanNumber(taxable),
      cgst: toCleanNumber(cgst),
      sgst: toCleanNumber(sgst),
      igst: toCleanNumber(igst),
      cess: toCleanNumber(cess),
      total: toCleanNumber(total),
    }
  })

  const grandTotal = roundHalfUp(billExactTotal, 0)
  const roundOff = roundHalfUp(grandTotal.minus(billExactTotal), 2)

  return {
    lines: calculatedLines,
    taxable: toCleanNumber(billTaxable),
    cgst: toCleanNumber(billCgst),
    sgst: toCleanNumber(billSgst),
    igst: toCleanNumber(billIgst),
    cess: toCleanNumber(billCess),
    exactTotal: toCleanNumber(billExactTotal),
    roundOff: toCleanNumber(roundOff),
    grandTotal: toCleanNumber(grandTotal),
  }
}
