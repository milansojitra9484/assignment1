import { CheckCircle2, FilePlus2, AlertTriangle } from 'lucide-react'
import { usePosStore } from '../store/usePosStore.js'
import { formatINRWhole } from '../lib/format.js'

export function SavedBillView({ holdDeleteWarning, onNewBill }) {
  const saveState = usePosStore((state) => state.saveState)
  const readOnly = usePosStore((state) => state.readOnly)

  if (!readOnly || saveState.status !== 'saved' || !saveState.savedBill) {
    return null
  }

  const { billId, grandTotal, savedAt, replayed } = saveState.savedBill

  return (
    <section
      role="status"
      data-testid="saved-bill-view"
      className="border-b border-emerald-300 bg-emerald-50 px-4 py-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <CheckCircle2
            className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600"
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-semibold text-emerald-950">
              Bill saved: <span className="font-mono">{billId}</span>{' '}
              <span className="font-normal text-emerald-800">
                ({formatINRWhole(grandTotal)})
              </span>
              {replayed && (
                <span className="ml-2 rounded bg-emerald-200 px-1.5 py-0.5 text-[10px] font-medium text-emerald-900">
                  Idempotent replay
                </span>
              )}
            </p>
            <p className="text-xs text-emerald-800">
              Read-only view · Saved{' '}
              {savedAt ? new Date(savedAt).toLocaleString('en-IN') : ''}
            </p>
            {holdDeleteWarning && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-amber-800">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                {holdDeleteWarning}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onNewBill}
          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800"
        >
          <FilePlus2 className="h-4 w-4" aria-hidden="true" />
          <span>New Bill</span>
        </button>
      </div>
    </section>
  )
}
