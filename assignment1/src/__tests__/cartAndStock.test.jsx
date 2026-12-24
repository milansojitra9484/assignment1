import { Profiler } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Header } from '../components/Header.jsx'
import { CartTable } from '../components/CartTable.jsx'
import { BillTotals } from '../components/BillTotals.jsx'
import { useStockChecks } from '../hooks/useStockChecks.js'
import { mockControl } from '../api/mockApi.js'
import { usePosStore } from '../store/usePosStore.js'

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

function Harness({ debounceMs = 20 }) {
  useStockChecks({ debounceMs })
  return (
    <>
      <Header />
      <CartTable />
      <BillTotals />
    </>
  )
}

beforeEach(() => {
  mockControl.setAllLatency(10)
  usePosStore.getState().resetForNewBill()
})

describe('Phase 5: Cart UI, Place of Supply & Stock Checks', () => {
  it('switches Place of Supply between Intra-state (CGST/SGST) and Inter-state (IGST) live', async () => {
    usePosStore.getState().addItemManual(TEA)
    render(<Harness />)

    expect(screen.getByText(/CGST:/)).not.toBeNull()
    expect(screen.getByText(/SGST:/)).not.toBeNull()
    expect(screen.queryByText(/IGST:/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Inter-state' }))
    expect(screen.getByText(/IGST:/)).not.toBeNull()
    expect(screen.queryByText(/CGST:/)).toBeNull()
  })

  it('keeps rate unchanged on unit switch and recalculates GST, cess, and totals immediately', async () => {
    // Assam Tea: 1 Box = 12 Pcs, ₹120/Box -> ₹10/Pcs, GST 5%
    usePosStore.getState().addItemManual(TEA)
    render(<Harness />)

    const teaUnit = screen.getByLabelText('Unit for Assam Tea')
    // 1 Box = 120 + 6 GST = 126
    expect(screen.getByTestId('bill-grand-total').textContent).toBe('₹126')

    // Box -> Pcs: rate becomes 10, taxable 10, GST 0.50, exact 10.50 -> grand 11 (+0.50)
    fireEvent.change(teaUnit, { target: { value: 'secondary' } })
    const teaRowId = usePosStore.getState().rowOrder[0]
    expect(usePosStore.getState().rowsById[teaRowId]).toMatchObject({
      unit: 'secondary',
      rate: '120',
    })
    expect(screen.getByTestId('cart-row-ITM-0001').textContent).toContain('₹126.00')
    expect(screen.getByTestId('bill-grand-total').textContent).toBe('₹126')

    // Pcs -> Box: rate restores to 120, grand total returns to 126
    fireEvent.change(teaUnit, { target: { value: 'primary' } })
    expect(usePosStore.getState().rowsById[teaRowId]).toMatchObject({
      unit: 'primary',
      rate: '120',
    })
    expect(screen.getByTestId('bill-grand-total').textContent).toBe('₹126')

    // Soft Drink: 1 Crate = 24 Bottle, ₹960/Crate -> ₹40/Bottle, ₹12 cess/Crate -> ₹0.50 cess/Bottle
    act(() => {
      usePosStore.getState().addItemManual(DRINK)
    })
    fireEvent.change(screen.getByLabelText('Unit for Soft Drink'), {
      target: { value: 'secondary' },
    })
    const drinkRowId = usePosStore.getState().rowOrder[1]
    expect(usePosStore.getState().rowsById[drinkRowId]).toMatchObject({
      unit: 'secondary',
      rate: '960',
    })
    expect(screen.getByTestId('cart-row-ITM-0002').textContent).toContain('₹0.50')
  })

  it('treats blank or invalid quantity as 0 and flags the row inline', async () => {
    usePosStore.getState().addItemManual(TEA)
    render(<Harness />)

    const qtyInput = screen.getByLabelText('Quantity for Assam Tea')
    fireEvent.change(qtyInput, { target: { value: '' } })
    expect(screen.getByText('Invalid (counts as 0)')).not.toBeNull()
    expect(screen.getByTestId('bill-grand-total').textContent).toBe('₹0')

    fireEvent.change(qtyInput, { target: { value: 'abc' } })
    expect(screen.getByText('Invalid (counts as 0)')).not.toBeNull()
    expect(screen.getByTestId('bill-grand-total').textContent).toBe('₹0')

    fireEvent.change(qtyInput, { target: { value: '2.5' } })
    expect(screen.queryByText('Invalid (counts as 0)')).toBeNull()
    expect(screen.getByTestId('bill-grand-total').textContent).toBe('₹315')
  })

  it('checks total primary qty across all rows and marks each affected row insufficient', async () => {
    usePosStore.getState().replaceRowsBulk([TEA, TEA])
    const [r0, r1] = usePosStore.getState().rowOrder
    usePosStore.getState().updateRow(r0, { qty: '15' })
    usePosStore.getState().updateRow(r1, { qty: '10' })

    render(<Harness />)

    await waitFor(() => {
      const badges = screen.getAllByText('Available: 20 Box')
      expect(badges).toHaveLength(2)
    })

    // Reduce ONLY the second row -> 15 + 5 = 20
    const reduceButtons = screen.getAllByRole('button', { name: 'Reduce this row' })
    fireEvent.click(reduceButtons[1])

    expect(usePosStore.getState().rowsById[r0].qty).toBe('15')
    expect(usePosStore.getState().rowsById[r1].qty).toBe('5')

    await waitFor(() => {
      expect(screen.getAllByText('In stock (20 Box)')).toHaveLength(2)
    })
  })

  it('reduces secondary-unit row accurately and clamps to 0 when other row exceeds stock', async () => {
    usePosStore.getState().replaceRowsBulk([DRINK, DRINK])
    const [r0, r1] = usePosStore.getState().rowOrder
    // Soft Drink: stock = 5 Crate, conversion = 24 Bottle/Crate
    usePosStore.getState().updateRow(r0, { qty: '4.5', unit: 'primary' })
    usePosStore.getState().updateRow(r1, { qty: '20', unit: 'secondary' })

    render(<Harness />)

    await waitFor(() => {
      expect(screen.getAllByText('Available: 5 Crate')).toHaveLength(2)
    })

    // 0.5 Crate left = 12 Bottles
    fireEvent.click(screen.getAllByRole('button', { name: 'Reduce this row' })[1])
    expect(usePosStore.getState().rowsById[r1].qty).toBe('12')

    // Now row 0 exceeds stock (6 > 5) -> reducing row 1 sets it to 0
    act(() => {
      usePosStore.getState().updateRow(r0, { qty: '6' })
    })
    await waitFor(() => {
      expect(screen.getAllByText('Available: 5 Crate')).toHaveLength(2)
    })
    fireEvent.click(screen.getAllByRole('button', { name: 'Reduce this row' })[1])
    expect(usePosStore.getState().rowsById[r1].qty).toBe('0')
  })

  it('ignores out-of-order checkStock responses for the same item', async () => {
    mockControl.setLatency('checkStock', ({ qtyInPrimary }) =>
      qtyInPrimary === 2 ? 350 : 15,
    )
    usePosStore.getState().addItemManual(DRINK) // stock = 5
    render(<Harness debounceMs={0} />)

    // Trigger store-level updates (e.g. from async scan/backend change) to test
    // out-of-order checkStock race protection directly.
    act(() => {
      const rowId = usePosStore.getState().rowOrder[0]
      usePosStore.getState().updateRow(rowId, { qty: '2' }) // slow -> ok
      usePosStore.getState().updateRow(rowId, { qty: '8' }) // fast -> insufficient
    })

    await waitFor(() => {
      expect(screen.getByText('Available: 5 Crate')).not.toBeNull()
    })

    // Wait for the stale slow response (qty 2 -> ok) to return and verify ignored
    await act(async () => {
      await new Promise((r) => setTimeout(r, 420))
    })

    expect(screen.getByText('Available: 5 Crate')).not.toBeNull()
    expect(usePosStore.getState().stockByItemId[DRINK.id].status).toBe('insufficient')
  })

  it('does not auto-cap typed quantity or unit switches at available stock (primary & secondary)', async () => {
    // Assam Tea has 20 Box stock in mockApi (1 Box = 12 Pcs -> 240 Pcs max)
    usePosStore.getState().addItemManual({ ...TEA, stock: 20 })
    render(<Harness debounceMs={0} />)

    await waitFor(() => {
      expect(screen.getByText('In stock (20 Box)')).not.toBeNull()
    })

    const qtyInput = screen.getByLabelText('Quantity for Assam Tea')
    const unitSelect = screen.getByLabelText('Unit for Assam Tea')

    // Typing 25 Box is NOT capped — stays 25 (insufficient shown via badge)
    fireEvent.change(qtyInput, { target: { value: '25' } })
    expect(qtyInput.value).toBe('25')
    expect(screen.queryByText(/Max:/)).toBeNull()

    // Switch to Pcs: typing 300 is NOT capped — stays 300
    fireEvent.change(unitSelect, { target: { value: 'secondary' } })
    fireEvent.change(qtyInput, { target: { value: '300' } })
    expect(qtyInput.value).toBe('300')
    expect(screen.queryByText(/Max:/)).toBeNull()

    // Switching back from Pcs -> Box is NOT capped — stays 300
    fireEvent.change(unitSelect, { target: { value: 'primary' } })
    expect(qtyInput.value).toBe('300')
  })

  it('does not auto-cap multi-row typed quantity so combined primary stock never exceeds available', async () => {
    usePosStore.getState().replaceRowsBulk([
      { ...TEA, stock: 20 },
      { ...TEA, stock: 20 },
    ])
    const [r0, r1] = usePosStore.getState().rowOrder
    usePosStore.getState().updateRow(r0, { qty: '15' })

    render(<Harness debounceMs={0} />)

    await waitFor(() => {
      expect(screen.getAllByText('In stock (20 Box)')).toHaveLength(2)
    })

    const qtyInputs = screen.getAllByLabelText('Quantity for Assam Tea')
    // Row 0 already uses 15 -> typing 10 in row 1 stays 10 (no auto-cap)
    fireEvent.change(qtyInputs[1], { target: { value: '10' } })
    expect(usePosStore.getState().rowsById[r1].qty).toBe('10')
    expect(usePosStore.getState().rowsById[r0].qty).toBe('15')
  })

  it('shows Retry when stock check fails and recovers cleanly on click', async () => {
    mockControl.failNext('checkStock', 500)
    usePosStore.getState().addItemManual(TEA)
    render(<Harness debounceMs={0} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retry' })).not.toBeNull()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(screen.getByText('In stock (20 Box)')).not.toBeNull()
    })
  })

  it('keeps 199 sibling rows isolated when editing row #42 in a 200-row cart', () => {
    const items = Array.from({ length: 200 }, (_, i) => ({
      ...TEA,
      id: `ITM-${String(i + 1).padStart(4, '0')}`,
      name: `Item ${i + 1}`,
      barcode: `3${String(i + 1).padStart(12, '0')}`,
    }))
    usePosStore.getState().replaceRowsBulk(items)

    let renderCommits = 0
    render(
      <Profiler
        id="cart-200"
        onRender={() => {
          renderCommits += 1
        }}
      >
        <CartTable />
      </Profiler>,
    )

    const commitsAfterMount = renderCommits
    const row42Input = document.querySelector('[aria-label="Quantity for Item 42"]')
    const beforeRefs = usePosStore
      .getState()
      .rowOrder.map((id) => usePosStore.getState().rowsById[id])

    fireEvent.change(row42Input, { target: { value: '7' } })

    const state = usePosStore.getState()
    expect(state.rowsById[state.rowOrder[41]].qty).toBe('7')
    // Only the targeted CartRow updates; the 199 sibling rows stay reference-identical.
    expect(renderCommits).toBe(commitsAfterMount + 1)

    let untouched = 0
    for (let i = 0; i < 200; i++) {
      if (i !== 41 && state.rowsById[state.rowOrder[i]] === beforeRefs[i]) {
        untouched += 1
      }
    }
    expect(untouched).toBe(199)
  }, 15000)

  it('ignores a late checkStock response after the last row for that item is removed', async () => {
    mockControl.setLatency('checkStock', 250)
    usePosStore.getState().addItemManual(TEA)
    render(<Harness debounceMs={0} />)

    fireEvent.click(screen.getByRole('button', { name: 'Remove Assam Tea' }))
    expect(usePosStore.getState().rowOrder).toHaveLength(0)

    await act(async () => {
      await new Promise((r) => setTimeout(r, 320))
    })

    expect(usePosStore.getState().stockByItemId[TEA.id]).toBeUndefined()
  })
})
