import { memo } from "react"
import { usePosStore, useRowCalculation } from "../store/usePosStore"
import { Trash2 } from "lucide-react"
import { formatINR } from "../lib/format"

export const CartPreviewRow = memo(function CartPreviewRow({ rowId }: {rowId: string}) {
  const row = usePosStore((state) => state.rowsById[rowId])
  const removeRow = usePosStore((state) => state.removeRow)
  const readOnly = usePosStore((state) => state.readOnly)
  const calc = useRowCalculation(rowId)

  if (!row) return null

  return (
    <li className="flex items-center justify-between gap-4 px-3 py-2 text-sm">
      <div className="min-w-0 flex flex-col">
        <span className="font-medium text-slate-900">{row.name}</span>
        <span className="font-mono text-xs text-slate-500">{row.barcode}</span>
      </div>
      <div className="flex items-center gap-4 text-xs text-slate-600">
        <span>
          Qty: <strong className="text-slate-900">{row.qty}</strong>
        </span>
        <span>
          Unit: <strong className="text-slate-900">{row.unit}</strong>
        </span>
        <span>
          Rate: <strong className="text-slate-900">{formatINR(row.rate)}</strong>
        </span>
        <span>
          Total: <strong className="text-slate-900">  {formatINR(calc?.total ?? 0)}</strong>
        </span>
        <button
          type="button"
          disabled={readOnly}
          onClick={() => removeRow(rowId)}
          aria-label={`Remove ${row.name}`}
          className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs font-medium text-red-600 hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Remove</span>
        </button>
      </div>
    </li>
  )
})