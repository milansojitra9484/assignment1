import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SaveBar } from '../components/SaveBar.jsx'
import { HoldBillsPanel } from '../components/HoldBillsPanel.jsx'
import { api, mockControl } from '../api/mockApi.js'
import { usePosStore } from '../store/usePosStore.js'
import { hydrateHeldBill } from '../lib/legacyHold.js'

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
  stock: 20,
}

beforeEach(() => {
  mockControl.setAllLatency(10)
  usePosStore.getState().resetForNewBill()
  usePosStore.getState().setHeldBills([])
  usePosStore.getState().setHeldStatus('idle', null)
})

describe('Phase 7: Hold, Resume, Re-Hold & Legacy Held Bill', () => {
  it('blocks Hold on an empty cart and prevents duplicate holds from double click', async () => {
    render(<SaveBar />)
    const holdBtn = screen.getByRole('button', { name: 'Hold' })
    expect(holdBtn.disabled).toBe(true)

    act(() => {
      usePosStore.getState().addItemManual(TEA)
    })
    mockControl.setLatency('holdBill', 120)

    fireEvent.click(holdBtn)
    fireEvent.click(holdBtn)

    await waitFor(() => {
      expect(usePosStore.getState().rowOrder).toHaveLength(0)
    })
    expect(mockControl.getCallCount('holdBill')).toBe(1)
  })

  it('keeps the cart intact if Hold fails', async () => {
    usePosStore.getState().addItemManual(TEA)
    mockControl.failNext('holdBill', 500)

    render(<SaveBar />)
    fireEvent.click(screen.getByRole('button', { name: 'Hold' }))

    await waitFor(() => {
      expect(screen.getByTestId('hold-error')).not.toBeNull()
    })
    expect(usePosStore.getState().rowOrder).toHaveLength(1)
  })

  it('asks confirmation before Resume replaces a non-empty cart, and re-hold updates the same record', async () => {
    // Seed a v2 held bill with full state
    const store = usePosStore.getState()
    store.addItemManual(TEA)
    const r0 = usePosStore.getState().rowOrder[0]
    store.updateRow(r0, {
      unit: 'secondary',
      qty: '6',
      discountType: 'percent',
      discountValue: '10',
      taxInclusive: true,
    })
    store.setPlaceOfSupply('inter')
    store.addPayment('upi', 50)
    const created = await api.holdBill({
      id: null,
      customer: 'Walk-in',
      data: store.serializeDraft(),
    })

    // Start a different non-empty cart
    store.resetForNewBill()
    store.addItemManual({
      id: 'ITM-0003',
      name: 'Notebook A5',
      barcode: '2000000000035',
      primaryUnit: 'Pcs',
      secondaryUnit: null,
      conversion: 1,
      rate: 45.5,
      gstRate: 12,
      cessPerPrimary: 0,
      stock: 100,
    })
    store.setHeldBills(await api.listHeldBills())

    const onNotice = vi.fn()
    render(
      <>
        <SaveBar onNotice={onNotice} />
        <HoldBillsPanel open onClose={() => {}} onResumedNotice={onNotice} />
      </>,
    )

    const holdItem = screen.getByTestId(`held-bill-${created.id}`)
    fireEvent.click(holdItem.querySelector('button'))

    // Confirmation dialog appears
    expect(screen.getByRole('dialog')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(usePosStore.getState().rowsById[usePosStore.getState().rowOrder[0]].itemId).toBe(
      'ITM-0003',
    )

    // Resume & confirm
    fireEvent.click(holdItem.querySelector('button'))
    fireEvent.click(screen.getByRole('button', { name: 'Replace & Resume' }))

    await waitFor(() => {
      expect(usePosStore.getState().activeHoldId).toBe(created.id)
    })

    const resumed = usePosStore.getState()
    expect(resumed.placeOfSupply).toBe('inter')
    expect(resumed.rowsById[resumed.rowOrder[0]]).toMatchObject({
      unit: 'secondary',
      qty: '6',
      discountType: 'percent',
      discountValue: '10',
      taxInclusive: true,
    })
    expect(resumed.payments[0]).toMatchObject({ mode: 'upi', amount: '50' })

    // Re-holding updates the SAME record ID
    fireEvent.click(screen.getByRole('button', { name: 'Update Hold' }))
    await waitFor(() => {
      expect(usePosStore.getState().rowOrder).toHaveLength(0)
    })
    const heldAfter = mockControl.getHeldBills()
    const matching = heldAfter.filter((b) => b.id === created.id)
    expect(matching).toHaveLength(1)
    expect(heldAfter).toHaveLength(2) // HOLD-LEGACY-1 + created
  })

  it('resumes HOLD-LEGACY-1 with string qty/price coerced to primary unit, no discount, exclusive tax', async () => {
    const bills = await api.listHeldBills()
    const legacy = bills.find((b) => b.id === 'HOLD-LEGACY-1')
    expect(legacy).toBeDefined()

    const hydrated = await hydrateHeldBill(legacy)
    expect(hydrated.isLegacy).toBe(true)
    expect(hydrated.missingItemIds).toEqual([])
    expect(hydrated.placeOfSupply).toBe('intra')
    expect(hydrated.rows).toHaveLength(2)
    expect(hydrated.rows[0]).toMatchObject({
      itemId: 'ITM-0001',
      qty: '2',
      rate: '120',
      unit: 'primary',
      discountType: null,
      taxInclusive: false,
    })
    expect(hydrated.rows[1]).toMatchObject({
      itemId: 'ITM-0003',
      qty: '3',
      rate: '45.50',
      unit: 'primary',
      discountType: null,
      taxInclusive: false,
    })
  })

  it('warns on missing items when resuming a legacy held bill and restores remaining valid rows', async () => {
    const legacyWithMissing = {
      id: 'HOLD-LEGACY-MISS',
      customer: 'Walk-in',
      createdAt: '2026-01-15T10:30:00.000Z',
      items: [
        { itemId: 'ITM-0001', qty: '2', price: '120' },
        { itemId: 'ITM-DOES-NOT-EXIST', qty: '1', price: '99' },
      ],
    }
    usePosStore.getState().setHeldBills([legacyWithMissing])
    const onNotice = vi.fn()

    render(
      <HoldBillsPanel open onClose={() => {}} onResumedNotice={onNotice} />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))

    await waitFor(() => {
      expect(onNotice).toHaveBeenCalled()
    })

    expect(onNotice.mock.calls[0][0].type).toBe('warning')
    expect(onNotice.mock.calls[0][0].message).toContain('ITM-DOES-NOT-EXIST')
    expect(usePosStore.getState().rowOrder).toHaveLength(1)
    expect(
      usePosStore.getState().rowsById[usePosStore.getState().rowOrder[0]].itemId,
    ).toBe('ITM-0001')
  })

  it('deletes a held bill from the list and clears activeHoldId if deleting active hold', async () => {
    const bills = await api.listHeldBills()
    usePosStore.getState().setHeldBills(bills)
    usePosStore.getState().restoreHeldBill({ holdId: 'HOLD-LEGACY-1', rows: [] })

    render(<HoldBillsPanel open onClose={() => {}} />)
    fireEvent.click(screen.getByLabelText('Delete HOLD-LEGACY-1'))

    await waitFor(() => {
      expect(usePosStore.getState().activeHoldId).toBeNull()
      expect(mockControl.getHeldBills()).toHaveLength(0)
    })
  })
})
