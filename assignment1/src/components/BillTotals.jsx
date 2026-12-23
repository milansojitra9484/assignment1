import { useBillTotals, usePosStore } from '../store/usePosStore.js'
import { formatINR, formatINRWhole } from '../lib/format.js'

export function BillTotals() {
  const placeOfSupply = usePosStore((state) => state.placeOfSupply)
  const totals = useBillTotals()

  return (
    <section
      aria-label="Bill totals"
      className="border-t border-slate-200 bg-white px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums">
          <span>
            Taxable:{' '}
            <strong className="font-medium text-slate-900">
              {formatINR(totals.taxable)}
            </strong>
          </span>

          {placeOfSupply === 'inter' ? (
            <span>
              IGST:{' '}
              <strong className="font-medium text-slate-900">
                {formatINR(totals.igst)}
              </strong>
            </span>
          ) : (
            <>
              <span>
                CGST:{' '}
                <strong className="font-medium text-slate-900">
                  {formatINR(totals.cgst)}
                </strong>
              </span>
              <span>
                SGST:{' '}
                <strong className="font-medium text-slate-900">
                  {formatINR(totals.sgst)}
                </strong>
              </span>
            </>
          )}

          <span>
            Cess:{' '}
            <strong className="font-medium text-slate-900">
              {formatINR(totals.cess)}
            </strong>
          </span>
          <span>
            Exact:{' '}
            <strong className="font-medium text-slate-900">
              {formatINR(totals.exactTotal)}
            </strong>
          </span>
          <span>
            Round-off:{' '}
            <strong className="font-medium text-slate-900">
              {totals.roundOff >= 0 ? '+' : ''}
              {totals.roundOff.toFixed(2)}
            </strong>
          </span>
        </div>

        <div className="flex items-baseline gap-2 tabular-nums">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Grand Total
          </span>
          <span
            data-testid="bill-grand-total"
            className="text-xl font-bold text-slate-900"
          >
            {formatINRWhole(totals.grandTotal)}
          </span>
        </div>
      </div>
    </section>
  )
}
