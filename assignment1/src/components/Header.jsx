import { Clock, ShoppingCart, Store } from 'lucide-react'
import { usePosStore } from '../store/usePosStore.js'

export function Header({ onOpenHeldBills }) {
  const rowCount = usePosStore((state) => state.rowOrder.length)
  const placeOfSupply = usePosStore((state) => state.placeOfSupply)
  const setPlaceOfSupply = usePosStore((state) => state.setPlaceOfSupply)
  const readOnly = usePosStore((state) => state.readOnly)
  const heldCount = usePosStore((state) => state.heldBills.length)
  const activeHoldId = usePosStore((state) => state.activeHoldId)

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4">
      <div className="flex items-center gap-2.5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
          <Store className="h-4 w-4" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-sm font-semibold leading-tight text-slate-900">
            Retail POS Billing
          </h1>
          <p className="text-xs text-slate-500">
            GST Counter
            {activeHoldId && (
              <span className="ml-2 rounded bg-sky-100 px-1.5 py-0.5 font-mono text-[10px] font-medium text-sky-800">
                Resumed: {activeHoldId}
              </span>
            )}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2.5">
        <div
          role="group"
          aria-label="Place of supply"
          className="inline-flex rounded-md border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium"
        >
          <button
            type="button"
            disabled={readOnly}
            aria-pressed={placeOfSupply === 'intra'}
            onClick={() => setPlaceOfSupply('intra')}
            className={
              placeOfSupply === 'intra'
                ? 'rounded bg-white px-2.5 py-1 text-slate-900 shadow-sm'
                : 'rounded px-2.5 py-1 text-slate-600 hover:text-slate-900 disabled:opacity-60'
            }
          >
            Intra-state
          </button>
          <button
            type="button"
            disabled={readOnly}
            aria-pressed={placeOfSupply === 'inter'}
            onClick={() => setPlaceOfSupply('inter')}
            className={
              placeOfSupply === 'inter'
                ? 'rounded bg-white px-2.5 py-1 text-slate-900 shadow-sm'
                : 'rounded px-2.5 py-1 text-slate-600 hover:text-slate-900 disabled:opacity-60'
            }
          >
            Inter-state
          </button>
        </div>

        {onOpenHeldBills && (
          <button
            type="button"
            onClick={onOpenHeldBills}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Clock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
            <span>Held ({heldCount})</span>
          </button>
        )}

        <div
          className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700"
          data-testid="header-cart-count"
        >
          <ShoppingCart className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
          <span>
            {rowCount} {rowCount === 1 ? 'item' : 'items'} in cart
          </span>
        </div>
      </div>
    </header>
  )
}
