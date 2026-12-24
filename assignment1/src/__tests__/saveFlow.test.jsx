import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SaveBar } from '../components/SaveBar.jsx'
import { SavedBillView } from '../components/SavedBillView.jsx'
import { useBeforeUnload } from '../hooks/useBeforeUnload.js'
import { api, mockControl } from '../api/mockApi.js'
import { usePosStore } from '../store/usePosStore.js'

const TEA = {
  id: 'ITM-0001',
  name: 'Assam Tea',
  barcode: '2000000000011',
  primaryUnit: 'Box',
  secondaryUnit: 'Pcs',
  conversion: 12,
  rate: 100,
  gstRate: 0,
  cessPerPrimary: 0,
  stock: 20,
}

function seedReadyBill(qty = '2') {
  const store = usePosStore.getState()
  store.resetForNewBill()
  store.addItemManual(TEA)
  const rowId = usePosStore.getState().rowOrder[0]
  store.updateRow(rowId, { qty })
  const seq = store.startStockCheck(TEA.id, Number(qty))
  store.resolveStockCheck(TEA.id, seq, {
    itemId: TEA.id,
    requested: Number(qty),
    available: 20,
    ok: true,
  })
  store.addPayment('upi', Number(qty) * 100)
}

function UnloadHarness() {
  const isDirty = usePosStore((s) => s.isDirty)
  const readOnly = usePosStore((s) => s.readOnly)
  const hasContent = usePosStore((s) => s.rowOrder.length > 0 || s.payments.length > 0)
  useBeforeUnload(isDirty && !readOnly && hasContent)
  return null
}

beforeEach(() => {
  mockControl.setAllLatency(10)
  usePosStore.getState().resetForNewBill()
  usePosStore.getState().setHeldBills([])
})

describe('Phase 8: Safe save, idempotency, retries & beforeunload guard', () => {
  it('blocks double submit so saveBill is called only once', async () => {
    seedReadyBill('2')
    mockControl.setLatency('saveBill', 120)

    render(<SaveBar />)
    const saveBtn = screen.getByRole('button', { name: 'Save' })
    fireEvent.click(saveBtn)
    fireEvent.click(saveBtn)

    await waitFor(() => {
      expect(usePosStore.getState().saveState.status).toBe('saved')
    })

    expect(mockControl.getCallCount('saveBill')).toBe(1)
    expect(mockControl.getSavedBills()).toHaveLength(1)
    expect(mockControl.getStock('ITM-0001')).toBe(18)
  })

  it('reuses the exact same idempotencyKey after commit_then_timeout (1 bill, 1 stock deduction)', async () => {
    seedReadyBill('3')
    const keyBefore = usePosStore.getState().saveState.idempotencyKey
    mockControl.failNext('saveBill', 'commit_then_timeout')

    render(
      <>
        <SaveBar />
        <SavedBillView onNewBill={() => usePosStore.getState().resetForNewBill()} />
      </>,
    )

    // First attempt commits on server then times out
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(screen.getByTestId('save-error')).not.toBeNull()
    })

    expect(usePosStore.getState().isDirty).toBe(true)
    expect(usePosStore.getState().readOnly).toBe(false)
    expect(usePosStore.getState().saveState.idempotencyKey).toBe(keyBefore)
    expect(mockControl.getStock('ITM-0001')).toBe(17)
    expect(mockControl.getSavedBills()).toHaveLength(1)

    // Retry succeeds with idempotent replay — NO second bill, NO second deduction
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(screen.getByTestId('saved-bill-view')).not.toBeNull()
    })

    expect(mockControl.getSavedBills()).toHaveLength(1)
    expect(mockControl.getStock('ITM-0001')).toBe(17)
    expect(screen.getByTestId('saved-bill-view').textContent).toContain('BILL-00001')
    expect(screen.getByTestId('saved-bill-view').textContent).toContain('Idempotent replay')
  })

  it('shows clear 409 and 422 messages and keeps every entered value unsaved', async () => {
    seedReadyBill('2')
    mockControl.failNext('saveBill', 409)

    render(<SaveBar />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(screen.getByTestId('save-error').textContent).toContain('409')
    })
    expect(screen.getByRole('button', { name: 'Re-check stock' })).not.toBeNull()
    expect(usePosStore.getState().isDirty).toBe(true)
    expect(usePosStore.getState().rowOrder).toHaveLength(1)

    mockControl.failNext('saveBill', 422)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(screen.getByTestId('save-error').textContent).toContain('422')
    })
    expect(usePosStore.getState().isDirty).toBe(true)
    expect(usePosStore.getState().payments[0].amount).toBe('200')
  })

  it('Save shows read-only success state with New Bill; Save & New resets immediately and shows bill number', async () => {
    seedReadyBill('1')
    const onNotice = vi.fn()

    render(
      <>
        <SaveBar onNotice={onNotice} />
        <SavedBillView onNewBill={() => usePosStore.getState().resetForNewBill()} />
      </>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => {
      expect(screen.getByTestId('saved-bill-view')).not.toBeNull()
    })
    expect(usePosStore.getState().readOnly).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'New Bill' }))
    expect(usePosStore.getState().rowOrder).toHaveLength(0)
    expect(usePosStore.getState().readOnly).toBe(false)

    // Now test Save & New
    act(() => {
      seedReadyBill('1')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save & New' }))
    await waitFor(() => {
      expect(onNotice).toHaveBeenCalled()
    })
    expect(onNotice.mock.calls[0][0].message).toContain('BILL-00002')
    expect(usePosStore.getState().rowOrder).toHaveLength(0)
    expect(usePosStore.getState().readOnly).toBe(false)
  })

  it('deletes the resumed held record after a successful save', async () => {
    seedReadyBill('1')
    const created = await api.holdBill({
      id: null,
      customer: 'Walk-in',
      data: usePosStore.getState().serializeDraft(),
    })

    usePosStore.getState().restoreHeldBill({
      holdId: created.id,
      ...usePosStore.getState().serializeDraft(),
    })
    const seq = usePosStore.getState().startStockCheck(TEA.id, 1)
    usePosStore.getState().resolveStockCheck(TEA.id, seq, {
      itemId: TEA.id,
      requested: 1,
      available: 20,
      ok: true,
    })

    render(<SaveBar />)
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => {
      expect(usePosStore.getState().saveState.status).toBe('saved')
    })

    expect(mockControl.getHeldBills().find((b) => b.id === created.id)).toBeUndefined()
  })

  it('warns on beforeunload when dirty, and stops warning after successful Save', () => {
    render(<UnloadHarness />)

    // Empty clean bill -> should NOT prevent unload
    const cleanEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(cleanEvent)
    expect(cleanEvent.defaultPrevented).toBe(false)

    // Dirty cart -> MUST prevent unload
    act(() => {
      seedReadyBill('1')
    })
    const dirtyEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(dirtyEvent)
    expect(dirtyEvent.defaultPrevented).toBe(true)

    // After successful save -> MUST NOT prevent unload
    act(() => {
      usePosStore.getState().markSaveSuccess({ billId: 'BILL-00001' }, 'save')
    })
    const savedEvent = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(savedEvent)
    expect(savedEvent.defaultPrevented).toBe(false)
  })
})
