import { describe, expect, it } from 'vitest'
import { calculateBill, toPaise, toPrimaryQty } from '../calculateBill.js'

const baseLine = (overrides = {}) => ({
  qty: 1,
  rate: 0,
  unit: 'primary',
  conversion: 1,
  discountType: null,
  discountValue: 0,
  gstRate: 0,
  cessPerPrimary: 0,
  taxInclusive: false,
  ...overrides,
})

describe('calculateBill — spec examples', () => {
  it('Example 1: Intra, qty 2, rate 100, GST 18, exclusive', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [baseLine({ qty: 2, rate: 100, gstRate: 18, taxInclusive: false })],
    })

    expect(result.lines[0]).toEqual({
      gross: 200,
      discount: 0,
      taxable: 200,
      cgst: 18,
      sgst: 18,
      igst: 0,
      cess: 0,
      total: 236,
    })
    expect(result).toMatchObject({
      taxable: 200,
      cgst: 18,
      sgst: 18,
      igst: 0,
      cess: 0,
      exactTotal: 236,
      roundOff: 0,
      grandTotal: 236,
    })
  })

  it('Example 2: Intra, qty 1, rate 100, GST 18, inclusive', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [baseLine({ qty: 1, rate: 100, gstRate: 18, taxInclusive: true })],
    })

    expect(result.lines[0]).toEqual({
      gross: 100,
      discount: 0,
      taxable: 84.75,
      cgst: 7.63,
      sgst: 7.62,
      igst: 0,
      cess: 0,
      total: 100,
    })
    expect(result).toMatchObject({
      taxable: 84.75,
      cgst: 7.63,
      sgst: 7.62,
      igst: 0,
      cess: 0,
      exactTotal: 100,
      roundOff: 0,
      grandTotal: 100,
    })
  })

  it('Example 3: Inter, 6 secondary, 1:12, rate 10, GST 5, cess 12 per primary', () => {
    const result = calculateBill({
      placeOfSupply: 'inter',
      lines: [
        baseLine({
          qty: 6,
          rate: 10,
          unit: 'secondary',
          conversion: 12,
          gstRate: 5,
          cessPerPrimary: 12,
          taxInclusive: false,
        }),
      ],
    })

    expect(result.lines[0]).toEqual({
      gross: 60,
      discount: 0,
      taxable: 60,
      cgst: 0,
      sgst: 0,
      igst: 3,
      cess: 6,
      total: 69,
    })
    expect(result).toMatchObject({
      taxable: 60,
      cgst: 0,
      sgst: 0,
      igst: 3,
      cess: 6,
      exactTotal: 69,
      roundOff: 0,
      grandTotal: 69,
    })
  })

  it('Example 4: Intra, qty 1.1, rate 3, GST 0', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [baseLine({ qty: 1.1, rate: 3, gstRate: 0 })],
    })

    expect(result.lines[0].gross).toBe(3.3)
    expect(result).toMatchObject({
      taxable: 3.3,
      cgst: 0,
      sgst: 0,
      igst: 0,
      cess: 0,
      exactTotal: 3.3,
      roundOff: -0.3,
      grandTotal: 3,
    })
  })

  it('Example 5: Intra, qty 0.5, rate 100, flat ₹10 discount, inclusive, GST 0', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [
        baseLine({
          qty: 0.5,
          rate: 100,
          discountType: 'amount',
          discountValue: 10,
          gstRate: 0,
          taxInclusive: true,
        }),
      ],
    })

    expect(result.lines[0]).toEqual({
      gross: 50,
      discount: 10,
      taxable: 40,
      cgst: 0,
      sgst: 0,
      igst: 0,
      cess: 0,
      total: 40,
    })
    expect(result).toMatchObject({
      taxable: 40,
      exactTotal: 40,
      roundOff: 0,
      grandTotal: 40,
    })
  })

  it('Example 6: Intra, qty 1, rate 100.50, GST 0 rounds half-up to nearest rupee', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [baseLine({ qty: 1, rate: 100.5, gstRate: 0 })],
    })

    expect(result).toMatchObject({
      taxable: 100.5,
      exactTotal: 100.5,
      roundOff: 0.5,
      grandTotal: 101,
    })
  })
})

describe('calculateBill — rounding & floating-point edge cases', () => {
  it('rounds 1.005 half-up to 1.01', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [baseLine({ qty: 1, rate: 1.005 })],
    })

    expect(result.lines[0].gross).toBe(1.01)
    expect(result.taxable).toBe(1.01)
    expect(result.exactTotal).toBe(1.01)
    expect(result.grandTotal).toBe(1)
    expect(result.roundOff).toBe(-0.01)
  })

  it('rounds 8.325 half-up to 8.33', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [baseLine({ qty: '1', rate: '8.325' })],
    })

    expect(result.lines[0].gross).toBe(8.33)
    expect(result.exactTotal).toBe(8.33)
    expect(result.roundOff).toBe(-0.33)
    expect(result.grandTotal).toBe(8)
  })

  it('avoids IEEE-754 0.1 + 0.2 drift across bill totals', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [
        baseLine({ qty: 1, rate: 0.1 }),
        baseLine({ qty: 1, rate: 0.2 }),
      ],
    })

    expect(result.taxable).toBe(0.3)
    expect(result.exactTotal).toBe(0.3)
    expect(result.roundOff).toBe(-0.3)
    expect(result.grandTotal).toBe(0)
  })

  it('sums already-rounded line values rather than re-rounding totals', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [
        baseLine({ qty: 1, rate: 100, gstRate: 18, taxInclusive: true }), // taxable 84.75, cgst 7.63, sgst 7.62
        baseLine({ qty: 1, rate: 100, gstRate: 18, taxInclusive: true }),
      ],
    })

    expect(result.taxable).toBe(169.5)
    expect(result.cgst).toBe(15.26)
    expect(result.sgst).toBe(15.24)
    expect(result.exactTotal).toBe(200)
    expect(result.grandTotal).toBe(200)
  })

  it('rounds rupee half-up boundary cleanly (100.49 vs 100.50)', () => {
    const lower = calculateBill({ lines: [baseLine({ qty: 1, rate: 100.49 })] })
    const upper = calculateBill({ lines: [baseLine({ qty: 1, rate: 100.5 })] })

    expect(lower.grandTotal).toBe(100)
    expect(lower.roundOff).toBe(-0.49)
    expect(upper.grandTotal).toBe(101)
    expect(upper.roundOff).toBe(0.5)
  })
})

describe('calculateBill — discounts, tax modes, cess, and invalid inputs', () => {
  it('clamps flat amount discount greater than gross to gross', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [
        baseLine({
          qty: 2,
          rate: 50,
          discountType: 'amount',
          discountValue: 150,
          gstRate: 18,
        }),
      ],
    })

    expect(result.lines[0]).toEqual({
      gross: 100,
      discount: 100,
      taxable: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      cess: 0,
      total: 0,
    })
  })

  it('clamps percent discount greater than 100% to gross', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [
        baseLine({
          qty: 3,
          rate: 40,
          discountType: 'percent',
          discountValue: 120,
          gstRate: 5,
        }),
      ],
    })

    expect(result.lines[0].gross).toBe(120)
    expect(result.lines[0].discount).toBe(120)
    expect(result.lines[0].total).toBe(0)
  })

  it('applies flat amount discount once per line (not per unit) and percent discount accurately', () => {
    const result = calculateBill({
      placeOfSupply: 'intra',
      lines: [
        baseLine({ qty: 5, rate: 100, discountType: 'amount', discountValue: 25 }),
        baseLine({ qty: 2, rate: 100, discountType: 'percent', discountValue: 12.5 }),
      ],
    })

    expect(result.lines[0].discount).toBe(25)
    expect(result.lines[0].taxable).toBe(475)
    expect(result.lines[1].discount).toBe(25)
    expect(result.lines[1].taxable).toBe(175)
  })

  it('keeps cess outside inclusive rate and supports inter-state split', () => {
    const result = calculateBill({
      placeOfSupply: 'inter',
      lines: [
        baseLine({
          qty: 1,
          rate: 128,
          unit: 'primary',
          gstRate: 28,
          cessPerPrimary: 12,
          taxInclusive: true,
        }),
      ],
    })

    expect(result.lines[0]).toEqual({
      gross: 128,
      discount: 0,
      taxable: 100,
      cgst: 0,
      sgst: 0,
      igst: 28,
      cess: 12,
      total: 140,
    })
  })

  it('calculates secondary-unit cess for fractional quantities and guards conversion === 0', () => {
    const valid = calculateBill({
      placeOfSupply: 'intra',
      lines: [
        baseLine({
          qty: '1.5',
          rate: '10',
          unit: 'secondary',
          conversion: '12',
          gstRate: '0',
          cessPerPrimary: '12',
        }),
      ],
    })
    const zeroConv = calculateBill({
      placeOfSupply: 'intra',
      lines: [
        baseLine({
          qty: 5,
          rate: 10,
          unit: 'secondary',
          conversion: 0,
          cessPerPrimary: 12,
        }),
      ],
    })

    expect(valid.lines[0].cess).toBe(1.5)
    expect(valid.lines[0].total).toBe(16.5)
    expect(zeroConv.lines[0].cess).toBe(0)
  })

  it('coerces blank, string, NaN, Infinity, and negative inputs to 0 without mutating inputs', () => {
    const lines = [
      baseLine({ qty: '', rate: '100', gstRate: '18' }),
      baseLine({ qty: '   ', rate: 'abc', gstRate: NaN }),
      baseLine({ qty: Infinity, rate: 50, cessPerPrimary: -10 }),
      baseLine({ qty: -2, rate: -100, discountType: 'amount', discountValue: -5 }),
      baseLine({ qty: null, rate: undefined, gstRate: 'not-a-number' }),
      baseLine({ qty: '2', rate: '50.25', discountType: null, discountValue: 99 }),
    ]
    const snapshot = JSON.stringify(lines)

    const result = calculateBill({ placeOfSupply: 'intra', lines })

    expect(JSON.stringify(lines)).toBe(snapshot)
    expect(result.lines[0].total).toBe(0)
    expect(result.lines[1].total).toBe(0)
    expect(result.lines[2].total).toBe(0)
    expect(result.lines[3].total).toBe(0)
    expect(result.lines[4].total).toBe(0)
    expect(result.lines[5]).toMatchObject({ gross: 100.5, discount: 0, taxable: 100.5, total: 100.5 })
    expect(result.grandTotal).toBe(101)
  })

  it('handles empty lines array cleanly without -0 values', () => {
    const result = calculateBill({ placeOfSupply: 'intra', lines: [] })

    expect(result).toEqual({
      lines: [],
      taxable: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      cess: 0,
      exactTotal: 0,
      roundOff: 0,
      grandTotal: 0,
    })
    expect(Object.is(result.roundOff, 0)).toBe(true)
  })

  it('exposes accurate toPrimaryQty and toPaise helpers', () => {
    expect(toPrimaryQty('6', 'secondary', 12).toNumber()).toBe(0.5)
    expect(toPrimaryQty('3', 'primary', 12).toNumber()).toBe(3)
    expect(toPrimaryQty('5', 'secondary', 0).toNumber()).toBe(0)
    expect(toPaise('100.50')).toBe(10050)
    expect(toPaise('1.005')).toBe(101)
    expect(toPaise('')).toBe(0)
  })
})
