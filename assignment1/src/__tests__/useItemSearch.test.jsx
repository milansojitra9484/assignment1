import { beforeEach, describe, expect, it } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Header } from '../components/Header.jsx'
import { ItemSearchSidebar } from '../components/ItemSearchSidebar.jsx'
import { mockControl } from '../api/mockApi.js'
import { usePosStore } from '../store/usePosStore.js'

const renderSearch = () =>
  render(
    <>
      <Header />
      <ItemSearchSidebar />
    </>,
  )

const scrollToBottom = (list) => {
  Object.defineProperty(list, 'scrollHeight', { value: 2000, configurable: true })
  Object.defineProperty(list, 'clientHeight', { value: 500, configurable: true })
  Object.defineProperty(list, 'scrollTop', { value: 1480, configurable: true })
  fireEvent.scroll(list)
}

beforeEach(() => {
  mockControl.setAllLatency(10)
  usePosStore.getState().resetForNewBill()
})

describe('Phase 3: Item search sidebar', () => {
  it('loads the first 50 catalog items and merges repeated manual adds into one row', async () => {
    renderSearch()

    await waitFor(() => {
      expect(screen.getByText('Assam Tea')).not.toBeNull()
    })

    expect(screen.getByTestId('search-result-count').textContent).toBe(
      'Showing 50 of 10,000 items',
    )

    const addTeaBtn = screen.getByLabelText('Add Assam Tea')
    fireEvent.click(addTeaBtn)
    expect(usePosStore.getState().rowOrder).toHaveLength(1)
    expect(screen.getByTestId('header-cart-count').textContent).toBe('1 item in cart')

    fireEvent.click(addTeaBtn)
    const { rowOrder, rowsById } = usePosStore.getState()
    expect(rowOrder).toHaveLength(1)
    expect(rowsById[rowOrder[0]].qty).toBe('2')
    expect(screen.getByTestId('header-cart-count').textContent).toBe('1 item in cart')
  })

  it('debounces rapid typing into a single searchItems call', async () => {
    renderSearch()

    await waitFor(() => {
      expect(screen.getByText('Assam Tea')).not.toBeNull()
    })

    const callsAfterInitial = mockControl.getCallCount('searchItems')
    const input = screen.getByLabelText('Item Search')

    fireEvent.change(input, { target: { value: 'A' } })
    fireEvent.change(input, { target: { value: 'As' } })
    fireEvent.change(input, { target: { value: 'Ass' } })
    fireEvent.change(input, { target: { value: 'Assam' } })

    expect(mockControl.getCallCount('searchItems')).toBe(callsAfterInitial)

    await waitFor(() => {
      expect(mockControl.getCallCount('searchItems')).toBe(callsAfterInitial + 1)
      expect(screen.getByTestId('search-result-count').textContent).toBe(
        'Showing 1 of 1 items',
      )
      expect(screen.getByText('Assam Tea')).not.toBeNull()
    })
  })

  it('supports searching by barcode', async () => {
    renderSearch()

    await waitFor(() => {
      expect(screen.getByText('Assam Tea')).not.toBeNull()
    })

    fireEvent.change(screen.getByLabelText('Item Search'), {
      target: { value: '2000000000028' },
    })

    await waitFor(() => {
      expect(screen.getByTestId('search-result-count').textContent).toBe(
        'Showing 1 of 1 items',
      )
      expect(screen.getByText('Soft Drink')).not.toBeNull()
    })
  })

  it('paginates 50 items at a time on scroll (100+ items) and ignores duplicate scroll triggers', async () => {
    mockControl.setLatency('searchItems', ({ offset }) => (offset === 0 ? 10 : 80))
    renderSearch()

    await waitFor(() => {
      expect(screen.getByTestId('search-result-count').textContent).toBe(
        'Showing 50 of 10,000 items',
      )
    })

    const list = screen.getByTestId('search-results-list')
    const callsBefore = mockControl.getCallCount('searchItems')

    // Rapid double scroll while page 2 is in flight must trigger only 1 request
    scrollToBottom(list)
    scrollToBottom(list)
    expect(mockControl.getCallCount('searchItems')).toBe(callsBefore + 1)

    await waitFor(() => {
      expect(screen.getByTestId('search-result-count').textContent).toBe(
        'Showing 100 of 10,000 items',
      )
    })

    scrollToBottom(list)
    await waitFor(() => {
      expect(screen.getByTestId('search-result-count').textContent).toBe(
        'Showing 150 of 10,000 items',
      )
    })
  })

  it('ensures the latest search always wins even when an older slow request finishes later', async () => {
    mockControl.setLatency('searchItems', ({ query }) => {
      if (query === 'Assam') return 500 // older, slow (resolves AFTER Basmati)
      if (query === 'Basmati') return 20 // newer, fast
      return 10
    })

    renderSearch()

    await waitFor(() => {
      expect(screen.getByText('Assam Tea')).not.toBeNull()
    })

    const input = screen.getByLabelText('Item Search')
    fireEvent.change(input, { target: { value: 'Assam' } })

    // Allow the slow "Assam" request to fire after the 250ms debounce
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300))
    })

    // Fire newer, faster "Basmati" search while "Assam" is still in flight
    fireEvent.change(input, { target: { value: 'Basmati' } })

    await waitFor(() => {
      expect(screen.getByText('Basmati Rice')).not.toBeNull()
    })

    // Wait for the stale slow "Assam" response to arrive and confirm it is ignored
    await act(async () => {
      await new Promise((r) => setTimeout(r, 400))
    })

    expect(screen.getByText('Basmati Rice')).not.toBeNull()
    expect(screen.queryByText('Assam Tea')).toBeNull()
  })

  it('shows empty state when no items match the query', async () => {
    renderSearch()

    await waitFor(() => {
      expect(screen.getByText('Assam Tea')).not.toBeNull()
    })

    fireEvent.change(screen.getByLabelText('Item Search'), {
      target: { value: 'ZZZZ-NO-SUCH-ITEM' },
    })

    await waitFor(() => {
      expect(screen.getByText('No matching items')).not.toBeNull()
    })
  })

  it('shows initial error and load-more error states and recovers on Retry', async () => {
    mockControl.failNext('searchItems', 500)
    renderSearch()

    await waitFor(() => {
      expect(screen.getByText('Could not load items')).not.toBeNull()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(screen.getByText('Assam Tea')).not.toBeNull()
    })

    // Now fail the second page load and retry
    mockControl.failNext('searchItems', 500)
    scrollToBottom(screen.getByTestId('search-results-list'))

    await waitFor(() => {
      expect(screen.getByRole('alert')).not.toBeNull()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(screen.getByTestId('search-result-count').textContent).toBe(
        'Showing 100 of 10,000 items',
      )
    })
  })

  it('shows Out of stock and disables the add button when stock is 0', async () => {
    renderSearch()

    await waitFor(() => {
      expect(screen.getByText('LED Bulb 9W')).not.toBeNull()
    })

    const outOfStockBtn = screen.getByLabelText('LED Bulb 9W out of stock')
    expect(outOfStockBtn.disabled).toBe(true)
    expect(screen.getAllByText('Out of stock').length).toBeGreaterThan(0)

    fireEvent.click(outOfStockBtn)
    expect(usePosStore.getState().rowOrder).toHaveLength(0)
  })

  it('decreases remaining stock live in search items, disables + at 0, and restores on remove', async () => {
    renderSearch()

    await waitFor(() => {
      expect(screen.getByText('Soft Drink')).not.toBeNull()
    })

    // Soft Drink starts with stock 5 Crate
    expect(screen.getByTestId('search-stock-ITM-0002').textContent).toBe(
      'Stock: 5 Crate',
    )

    const addDrinkBtn = screen.getByLabelText('Add Soft Drink')
    fireEvent.click(addDrinkBtn)
    expect(screen.getByTestId('search-stock-ITM-0002').textContent).toBe(
      'Stock: 4 Crate',
    )

    // Switching cart row to 1 Bottle displays clean whole mixed units (no decimals)
    const firstRowId = usePosStore.getState().rowOrder[0]
    act(() => {
      usePosStore.getState().updateRow(firstRowId, { unit: 'secondary', qty: '1' })
    })
    expect(screen.getByTestId('search-stock-ITM-0002').textContent).toBe(
      'Stock: 4 Crate, 23 Bottle',
    )

    // Reset to primary and add 4 more until remaining stock reaches 0
    act(() => {
      usePosStore.getState().updateRow(firstRowId, { unit: 'primary', qty: '1' })
    })
    fireEvent.click(addDrinkBtn)
    fireEvent.click(addDrinkBtn)
    fireEvent.click(addDrinkBtn)
    fireEvent.click(addDrinkBtn)

    expect(screen.getByTestId('search-stock-ITM-0002').textContent).toBe('Out of stock')
    const disabledBtn = screen.getByLabelText('Soft Drink out of stock')
    expect(disabledBtn.disabled).toBe(true)

    // Store guard also blocks adding beyond available stock
    usePosStore.getState().addItemManual({
      id: 'ITM-0002',
      name: 'Soft Drink',
      barcode: '2000000000028',
      primaryUnit: 'Crate',
      secondaryUnit: 'Bottle',
      conversion: 24,
      rate: 960,
      gstRate: 28,
      cessPerPrimary: 12,
      stock: 5,
    })
    const rowId = usePosStore.getState().rowOrder[0]
    expect(usePosStore.getState().rowsById[rowId].qty).toBe('5')

    // Removing the cart row restores stock immediately in sidebar
    act(() => {
      usePosStore.getState().removeRow(rowId)
    })
    expect(screen.getByTestId('search-stock-ITM-0002').textContent).toBe(
      'Stock: 5 Crate',
    )
  })
})
