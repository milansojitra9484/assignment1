import { beforeEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { BillTotals } from '../components/BillTotals.jsx'
import { PaymentPanel } from '../components/PaymentPanel.jsx'
import { SaveBar } from '../components/SaveBar.jsx'
import { usePosStore } from '../store/usePosStore.js'
import { getPaymentSummary } from '../lib/validation.js'

const ITEM_1000 = {
  id: 'ITM-0001',
  name: 'Bulk Pack',
  barcode: '2000000000011',
  primaryUnit: 'Box',
  secondaryUnit: null,
  conversion: 1,
  rate: 1000,
  gstRate: 0,
  cessPerPrimary: 0,
  stock: 20,
}

function renderPayments() {
  return render(
    <>
      <BillTotals />
      <PaymentPanel />
      <SaveBar />
    </>,
  )
}

beforeEach(() => {
  usePosStore.getState().resetForNewBill()
  usePosStore.getState().addItemManual(ITEM_1000)
})

describe('Phase 6: Split payments, cash change & Save validation', () => {
  it('pre-fills new payment row with remaining amount and clamps at 0 when overpaid', () => {
    renderPayments()

    fireEvent.click(screen.getByRole('button', { name: '+ UPI' }))
    const amt1 = screen.getByLabelText('Payment amount 1')
    expect(amt1.value).toBe('1000')

    // Overpay row 1 -> adding another row pre-fills 0 (never negative)
    fireEvent.change(amt1, { target: { value: '1200' } })
    fireEvent.click(screen.getByRole('button', { name: '+ Cash' }))
    expect(screen.getByLabelText('Payment amount 2').value).toBe('0')
    expect(screen.getByTestId('payment-match-status').textContent).toContain('Overpaid')
  })

  it('does not overwrite a typed amount when changing payment mode', () => {
    renderPayments()

    fireEvent.click(screen.getByRole('button', { name: '+ UPI' }))
    const amt1 = screen.getByLabelText('Payment amount 1')
    fireEvent.change(amt1, { target: { value: '600' } })

    const mode1 = screen.getByLabelText('Payment mode 1')
    fireEvent.change(mode1, { target: { value: 'card' } })
    expect(amt1.value).toBe('600')
    expect(mode1.value).toBe('card')
  })

  it('calculates exact cash change: bill ₹1,000, UPI ₹600, Cash ₹400, Cash Received ₹500 -> ₹100', () => {
    renderPayments()

    fireEvent.click(screen.getByRole('button', { name: '+ UPI' }))
    fireEvent.change(screen.getByLabelText('Payment amount 1'), { target: { value: '600' } })

    // Second row auto pre-fills remaining ₹400
    fireEvent.click(screen.getByRole('button', { name: '+ Cash' }))

    fireEvent.change(screen.getByLabelText('Cash Received'), { target: { value: '500' } })
    expect(screen.getByTestId('cash-change-value').textContent).toBe('₹100.00')
    expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(false)
  })

  it('shows shortfall and blocks Save when Cash Received is less than Cash total', () => {
    renderPayments()

    fireEvent.click(screen.getByRole('button', { name: '+ Cash' }))
    fireEvent.change(screen.getByLabelText('Cash Received'), { target: { value: '750' } })

    expect(screen.getByTestId('cash-shortfall').textContent).toContain('₹250.00')
    expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(true)
    expect(screen.getByTestId('save-blockers').textContent).toContain('Cash received short')
  })

  it('blocks Save when payment rows do not equal grand total and hides cash section when no Cash row', () => {
    renderPayments()

    expect(screen.queryByTestId('cash-change-section')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '+ Card' }))
    fireEvent.change(screen.getByLabelText('Payment amount 1'), { target: { value: '800' } })

    expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(true)
    expect(screen.getByTestId('save-blockers').textContent).toContain('Payment short')

    fireEvent.change(screen.getByLabelText('Payment amount 1'), { target: { value: '1000' } })
    expect(screen.getByRole('button', { name: 'Save' }).disabled).toBe(false)

    // Verify helper handles multiple Cash rows cleanly
    const multiCash = getPaymentSummary(
      1000,
      [
        { mode: 'cash', amount: '300' },
        { mode: 'cash', amount: '200' },
        { mode: 'upi', amount: '500' },
      ],
      '600',
    )
    expect(multiCash.cashTotal).toBe(500)
    expect(multiCash.changeToReturn).toBe(100)
    expect(multiCash.isExactMatch).toBe(true)
  })
})
