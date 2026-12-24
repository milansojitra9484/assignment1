import { Banknote, CreditCard, Smartphone, Trash2 } from 'lucide-react'
import { useBillTotals, usePosStore } from '../store/usePosStore.js'
import { getPaymentSummary } from '../lib/validation.js'
import { formatINR } from '../lib/format.js'

const MODE_LABELS = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
}

export function PaymentPanel() {
  const payments = usePosStore((state) => state.payments)
  const cashReceived = usePosStore((state) => state.cashReceived)
  const readOnly = usePosStore((state) => state.readOnly)
  const addPayment = usePosStore((state) => state.addPayment)
  const updatePaymentMode = usePosStore((state) => state.updatePaymentMode)
  const updatePaymentAmount = usePosStore((state) => state.updatePaymentAmount)
  const removePayment = usePosStore((state) => state.removePayment)
  const setCashReceived = usePosStore((state) => state.setCashReceived)

  const totals = useBillTotals()
  const summary = getPaymentSummary(totals.grandTotal, payments, cashReceived)

  return (
    <section
      aria-label="Split payments"
      className="border-t border-slate-200 bg-slate-50/80 px-4 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Payments
          </span>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => addPayment('cash')}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Banknote className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            <span>+ Cash</span>
          </button>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => addPayment('upi')}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Smartphone className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
            <span>+ UPI</span>
          </button>
          <button
            type="button"
            disabled={readOnly}
            onClick={() => addPayment('card')}
            className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <CreditCard className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
            <span>+ Card</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
          <span className="text-slate-600">
            Paid:{' '}
            <strong className="font-semibold text-slate-900">
              {formatINR(summary.paidTotal)}
            </strong>
          </span>
          {summary.isExactMatch ? (
            <span
              data-testid="payment-match-status"
              className="rounded bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800"
            >
              Exact match
            </span>
          ) : summary.remaining > 0 ? (
            <span
              data-testid="payment-match-status"
              className="rounded bg-amber-100 px-2 py-0.5 font-medium text-amber-900"
            >
              Remaining: {formatINR(summary.remaining)}
            </span>
          ) : (
            <span
              data-testid="payment-match-status"
              className="rounded bg-red-100 px-2 py-0.5 font-medium text-red-800"
            >
              Overpaid: {formatINR(summary.overpaid)}
            </span>
          )}
        </div>
      </div>

      {payments.length > 0 && (
        <div className="mt-2 flex flex-wrap items-start gap-2">
          {payments.map((row, idx) => (
            <div
              key={row.id}
              data-testid={`payment-row-${idx}`}
              className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1.5 shadow-xs"
            >
              <select
                aria-label={`Payment mode ${idx + 1}`}
                disabled={readOnly}
                value={row.mode}
                onChange={(e) => updatePaymentMode(row.id, e.target.value)}
                className="rounded border border-slate-300 bg-white px-1.5 py-1 text-xs font-medium text-slate-800 focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
              >
                {Object.entries(MODE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>

              <div className="relative">
                <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                  ₹
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  aria-label={`Payment amount ${idx + 1}`}
                  disabled={readOnly}
                  value={row.amount}
                   onChange={(e) => {
                    const value = e.target.value
                    if (/^\d*\.?\d*$/.test(value)) {
                      updatePaymentAmount(row.id, value)
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === '-') e.preventDefault()
                  }}
                  className="w-24 rounded border border-slate-300 py-1 pl-5 pr-2 text-right text-xs font-medium tabular-nums text-slate-900 focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
                />
              </div>

              <button
                type="button"
                disabled={readOnly}
                aria-label={`Remove payment ${idx + 1}`}
                onClick={() => removePayment(row.id)}
                className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      {summary.hasCashRow && (
        <div
          data-testid="cash-change-section"
          className="mt-2 flex flex-wrap items-center gap-4 rounded-md border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs"
        >
          <span className="text-slate-700">
            Cash total:{' '}
            <strong className="font-semibold text-slate-900 tabular-nums">
              {formatINR(summary.cashTotal)}
            </strong>
          </span>

          <label className="flex items-center gap-1.5 font-medium text-slate-700">
            <span>Cash Received</span>
            <div className="relative">
              <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                ₹
              </span>
              <input
                type="text"
                inputMode="decimal"
                aria-label="Cash Received"
                disabled={readOnly}
                value={cashReceived}
                onChange={(e) => setCashReceived(e.target.value)}
                placeholder="0.00"
                className={
                  summary.hasCashShortfall
                    ? 'w-28 rounded border border-red-400 bg-red-50 py-1 pl-5 pr-2 text-right text-xs font-medium tabular-nums text-red-900 focus:border-red-600 focus:outline-none disabled:bg-slate-100'
                    : 'w-28 rounded border border-emerald-300 bg-white py-1 pl-5 pr-2 text-right text-xs font-medium tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none disabled:bg-slate-100'
                }
              />
            </div>
          </label>

          {summary.hasCashShortfall ? (
            <span
              data-testid="cash-shortfall"
              role="alert"
              className="rounded bg-red-100 px-2 py-0.5 font-semibold text-red-800 tabular-nums"
            >
              Shortfall: {formatINR(summary.cashShortfall)}
            </span>
          ) : (
            <span className="text-emerald-900 tabular-nums">
              Change to Return:{' '}
              <strong data-testid="cash-change-value" className="font-bold">
                {formatINR(summary.changeToReturn)}
              </strong>
            </span>
          )}
        </div>
      )}
    </section>
  )
}
