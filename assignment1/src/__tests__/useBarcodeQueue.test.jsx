import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BarcodeScanner } from '../components/BarcodeScanner.jsx'
import { mockControl } from '../api/mockApi.js'
import { usePosStore } from '../store/usePosStore.js'

const scanBarcode = (input, code) => {
  fireEvent.change(input, { target: { value: code } })
  fireEvent.submit(input.closest('form'))
}

beforeEach(() => {
  mockControl.setAllLatency(10)
  usePosStore.getState().resetForNewBill()
})

describe('Phase 4: Barcode scanning FIFO queue', () => {
  it('processes rapid scans in exact submitted order even when earlier scans are slower', async () => {
    const delays = {
      '2000000000011': 150, // Assam Tea (slowest)
      '2000000000028': 10, // Soft Drink (fastest)
      '2000000000035': 40, // Notebook A5
      '2000000000042': 5, // Basmati Rice
      '2000000000059': 5, // LED Bulb 9W
    }
    mockControl.setLatency('findByBarcode', ({ barcode }) => delays[barcode] ?? 10)

    render(<BarcodeScanner />)
    const input = screen.getByLabelText('Scan barcode')

    scanBarcode(input, '2000000000011')
    scanBarcode(input, '2000000000028')
    scanBarcode(input, '2000000000035')
    scanBarcode(input, '2000000000042')
    scanBarcode(input, '2000000000059')

    await waitFor(
      () => {
        expect(usePosStore.getState().rowOrder).toHaveLength(5)
      },
      { timeout: 2000 },
    )

    const { rowOrder, rowsById } = usePosStore.getState()
    expect(rowOrder.map((id) => rowsById[id].itemId)).toEqual([
      'ITM-0001',
      'ITM-0002',
      'ITM-0003',
      'ITM-0004',
      'ITM-0005',
    ])
  })

  it('increments qty by 1 on repeated scans of the same primary-unit item', async () => {
    render(<BarcodeScanner />)
    const input = screen.getByLabelText('Scan barcode')

    scanBarcode(input, '2000000000011')
    scanBarcode(input, '2000000000011')
    scanBarcode(input, '2000000000011')

    await waitFor(() => {
      const { rowOrder, rowsById } = usePosStore.getState()
      expect(rowOrder).toHaveLength(1)
      expect(rowsById[rowOrder[0]].qty).toBe('3')
    })
  })

  it('adds a new primary-unit row if the item exists only in secondary unit', async () => {
    usePosStore.getState().addItemManual({
      id: 'ITM-0001',
      name: 'Assam Tea',
      barcode: '2000000000011',
      primaryUnit: 'Box',
      secondaryUnit: 'Pcs',
      conversion: 12,
      rate: 120,
      gstRate: 5,
      cessPerPrimary: 0,
    })
    const existingRowId = usePosStore.getState().rowOrder[0]
    usePosStore.getState().updateRow(existingRowId, { unit: 'secondary', qty: '6' })

    render(<BarcodeScanner />)
    scanBarcode(screen.getByLabelText('Scan barcode'), '2000000000011')

    await waitFor(() => {
      expect(usePosStore.getState().rowOrder).toHaveLength(2)
    })

    const { rowOrder, rowsById } = usePosStore.getState()
    expect(rowsById[rowOrder[0]]).toMatchObject({ unit: 'secondary', qty: '6' })
    expect(rowsById[rowOrder[1]]).toMatchObject({ unit: 'primary', qty: '1' })
  })

  it('shows a clear error for unknown barcode without changing cart and keeps processing queue', async () => {
    render(<BarcodeScanner />)
    const input = screen.getByLabelText('Scan barcode')

    scanBarcode(input, '2000000000011')
    scanBarcode(input, '9999999999999')
    scanBarcode(input, '2000000000028')

    await waitFor(() => {
      expect(usePosStore.getState().rowOrder).toHaveLength(2)
    })

    expect(screen.getByTestId('barcode-error').textContent).toContain('9999999999999')
    const { rowOrder, rowsById } = usePosStore.getState()
    expect(rowOrder.map((id) => rowsById[id].itemId)).toEqual(['ITM-0001', 'ITM-0002'])

    fireEvent.click(screen.getByLabelText('Dismiss barcode error'))
    expect(screen.queryByTestId('barcode-error')).toBeNull()
  })

  it('never overwrites a manually added item or its edits when a slow scan finishes', async () => {
    mockControl.setLatency('findByBarcode', 250)

    render(<BarcodeScanner />)
    scanBarcode(screen.getByLabelText('Scan barcode'), '2000000000011')

    // While scan is in flight, cashier manually adds Assam Tea and edits rate/discount/tax mode
    await act(async () => {
      usePosStore.getState().addItemManual({
        id: 'ITM-0001',
        name: 'Assam Tea',
        barcode: '2000000000011',
        primaryUnit: 'Box',
        secondaryUnit: 'Pcs',
        conversion: 12,
        rate: 120,
        gstRate: 5,
        cessPerPrimary: 0,
      })
      const manualRowId = usePosStore.getState().rowOrder[0]
      usePosStore.getState().updateRow(manualRowId, {
        rate: '105',
        discountType: 'amount',
        discountValue: '10',
        taxInclusive: true,
      })
    })

    await waitFor(
      () => {
        const { rowOrder, rowsById } = usePosStore.getState()
        expect(rowsById[rowOrder[0]].qty).toBe('2')
      },
      { timeout: 1000 },
    )

    const { rowOrder, rowsById } = usePosStore.getState()
    expect(rowOrder).toHaveLength(1)
    expect(rowsById[rowOrder[0]]).toMatchObject({
      qty: '2',
      rate: '105',
      discountType: 'amount',
      discountValue: '10',
      taxInclusive: true,
    })
  })

  it('ignores blank submissions and shows an error on server failure without altering cart', async () => {
    mockControl.failNext('findByBarcode', 500)
    render(<BarcodeScanner />)
    const input = screen.getByLabelText('Scan barcode')

    scanBarcode(input, '   ')
    expect(mockControl.getCallCount('findByBarcode')).toBe(0)

    scanBarcode(input, '2000000000011')
    await waitFor(() => {
      expect(screen.getByTestId('barcode-error')).not.toBeNull()
    })
    expect(usePosStore.getState().rowOrder).toHaveLength(0)
  })
})
