import { ShoppingBag } from 'lucide-react'
import { selectRowOrder, usePosStore } from '../store/usePosStore.js'
import { CartRow } from './CartRow.jsx'

/**
 * Subscribes ONLY to `rowOrder` (never `rowsById` or `stockByItemId`) so
 * typing in one row never re-renders CartTable or the other 199 CartRow siblings.
 */
export function CartTable() {
  const rowOrder = usePosStore(selectRowOrder)

  if (rowOrder.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-md rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center">
          <ShoppingBag
            className="mx-auto mb-2 h-7 w-7 text-slate-300"
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-slate-700">Your cart is empty</p>
          <p className="mt-1 text-xs text-slate-500">
            Scan a barcode above or click <span className="font-semibold">+</span> on
            an item in the sidebar to begin billing.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="h-full max-h-full min-h-0 w-full overflow-x-auto overflow-y-auto scroll-smooth rounded-lg border border-slate-200 bg-white shadow-sm">
      <table className="w-full min-w-[780px] border-collapse text-left">
        <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500 shadow-[0_1px_0_0_rgb(226,232,240)]">
          <tr>
            <th className="sticky left-0 z-20 border-r border-slate-200 bg-slate-50 px-2.5 py-2">
              Item
            </th>
            <th className="px-1.5 py-2 text-right">Qty</th>
            <th className="px-1.5 py-2">Unit</th>
            <th className="px-1.5 py-2 text-right">Rate</th>
            <th className="px-1.5 py-2">Discount</th>
            <th className="px-1.5 py-2">Tax</th>
            <th className="px-1.5 py-2 text-right">GST</th>
            <th className="px-1.5 py-2 text-right">Cess</th>
            <th className="px-1.5 py-2 text-right">Total</th>
            <th className="px-1.5 py-2 text-center">
              <span className="sr-only">Remove</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rowOrder.map((rowId) => (
            <CartRow key={rowId} rowId={rowId} />
          ))}
        </tbody>
      </table>
    </div>
  )
}
