import { memo, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import {
  getMaxQtyForRow,
  usePosStore,
  useRowCalculation,
} from '../store/usePosStore.js'
import { toNonNegativeDecimal } from '../calculateBill.js'
import { retryStockCheck } from '../hooks/useStockChecks.js'
import { formatINR, formatQty, isValidPositiveQty } from '../lib/format.js'

/**
 * Isolated, memoized cart row.
 * Subscribes ONLY to its own row object, its own item's stock entry, and its
 * own single-line calculation so editing row #42 never re-renders the other 199 rows.
 */
export const CartRow = memo(function CartRow({ rowId }) {
  const row = usePosStore((state) => state.rowsById[rowId])
  const placeOfSupply = usePosStore((state) => state.placeOfSupply)
  const readOnly = usePosStore((state) => state.readOnly)
  const stock = usePosStore((state) => (row ? state.stockByItemId[row.itemId] : undefined))

  const updateRow = usePosStore((state) => state.updateRow)
  const removeRow = usePosStore((state) => state.removeRow)
  const reduceRowToAvailableStock = usePosStore(
    (state) => state.reduceRowToAvailableStock,
  )

  const calc = useRowCalculation(rowId)

  const activeUnitLabel =
    row.unit === 'secondary' && row.secondaryUnit ? row.secondaryUnit : row.primaryUnit

  if (!row || !calc) return null

  const qtyValid = isValidPositiveQty(row.qty)
  const isInsufficient = stock?.status === 'insufficient'
  const isStockError = stock?.status === 'error'
  const isStockPending = stock?.status === 'pending'
  const gstTotal = calc.cgst + calc.sgst + calc.igst
  const hasIssue = isInsufficient || isStockError
  const knownAvailable =
    stock?.available !== null && stock?.available !== undefined
      ? stock.available
      : row.stock


  const [maxNotice, setMaxNotice] = useState(null)

  const handleQtyChange = (rawValue) => {
    const state = usePosStore.getState()
    const currentRow = state.rowsById[rowId]
    if (!currentRow) return

    const liveAvailable =
      state.stockByItemId[currentRow.itemId]?.available ?? currentRow.stock

    if (liveAvailable !== null && liveAvailable !== undefined) {
      const trimmed = rawValue.trim()
      if (trimmed !== '' && /^\d*\.?\d+$/.test(trimmed)) {
        const entered = toNonNegativeDecimal(trimmed)
        const maxAllowed = getMaxQtyForRow(
          state.rowOrder,
          state.rowsById,
          rowId,
          liveAvailable,
          currentRow.unit,
        )
        if (maxAllowed !== null && entered.gt(maxAllowed)) {
          const cappedStr = formatQty(maxAllowed, 4)
          setMaxNotice(`Max: ${cappedStr} ${activeUnitLabel}`)
          updateRow(rowId, { qty: cappedStr })
          return
        }
      }
    }

    setMaxNotice(null)
    updateRow(rowId, { qty: rawValue })
  }

  const handleUnitChange = (nextUnit) => {
    const state = usePosStore.getState()
    const currentRow = state.rowsById[rowId]
    if (!currentRow) return

    const liveAvailable =
      state.stockByItemId[currentRow.itemId]?.available ?? currentRow.stock

    if (liveAvailable !== null && liveAvailable !== undefined) {
      const maxAllowed = getMaxQtyForRow(
        state.rowOrder,
        state.rowsById,
        rowId,
        liveAvailable,
        nextUnit,
      )
      const currentQty = toNonNegativeDecimal(currentRow.qty)
      if (maxAllowed !== null && currentQty.gt(maxAllowed)) {
        const cappedStr = formatQty(maxAllowed, 4)
        const nextLabel =
          nextUnit === 'secondary' && currentRow.secondaryUnit
            ? currentRow.secondaryUnit
            : currentRow.primaryUnit
        setMaxNotice(`Max: ${cappedStr} ${nextLabel}`)
        updateRow(rowId, { unit: nextUnit, qty: cappedStr })
        return
      }
    }

    setMaxNotice(null)
    updateRow(rowId, { unit: nextUnit })
  }

  return (
    <tr
      data-testid={`cart-row-${row.itemId}`}
      className={
        hasIssue
          ? 'border-b border-slate-200 bg-red-50/40 align-top'
          : 'border-b border-slate-200 bg-white align-top hover:bg-slate-50/60'
      }
    >
      {/* Sticky Item column so name & stock stay visible during horizontal scroll */}
      <td
        className={
          hasIssue
            ? 'sticky left-0 z-[1] min-w-[168px] max-w-[220px] border-r border-slate-100 bg-red-50 px-2.5 py-2'
            : 'sticky left-0 z-[1] min-w-[168px] max-w-[220px] border-r border-slate-100 bg-white px-2.5 py-2'
        }
      >
        <div className="truncate text-xs font-semibold text-slate-900" title={row.name}>
          {row.name}
        </div>
        <div className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
          {row.itemId} · {row.barcode}
        </div>
        {row.secondaryUnit && (
          <div className="mt-0.5 text-[10px] text-slate-500">
            1 {row.primaryUnit} = {row.conversion} {row.secondaryUnit}
          </div>
        )}

        <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
          {isStockPending && (
            <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 text-sky-700">
              <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
              Checking...
            </span>
          )}

          {stock?.status === 'ok' && (
            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
              <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
              In stock ({stock.available} {row.primaryUnit})
            </span>
          )}

          {isInsufficient && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
                <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                Available: {stock.available} {row.primaryUnit}
              </span>
              <button
                type="button"
                disabled={readOnly}
                onClick={() => {
                  reduceRowToAvailableStock(rowId)
                }}
                className="rounded border border-amber-400 bg-white px-1.5 py-0.5 font-medium text-amber-900 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Reduce this row
              </button>
            </div>
          )}

          {isStockError && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 font-medium text-red-800">
                <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />
                {stock.error || 'Stock check failed'}
              </span>
              <button
                type="button"
                disabled={readOnly}
                onClick={() => retryStockCheck(row.itemId)}
                className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-1.5 py-0.5 font-medium text-red-700 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
                Retry
              </button>
            </div>
          )}
        </div>
      </td>

      {/* Quantity (capped to available stock on user input & unit switch) */}
      <td className="w-[74px] px-1.5 py-2">
        <input
          type="text"
          inputMode="decimal"
          aria-label={`Quantity for ${row.name}`}
          disabled={readOnly}
          value={row.qty}
          title={
            knownAvailable !== undefined
              ? `Available: ${knownAvailable} ${row.primaryUnit}`
              : undefined
          }
          onChange={(e) => handleQtyChange(e.target.value)}
          className={
            qtyValid && !isInsufficient
              ? 'w-16 rounded border border-slate-300 px-1.5 py-1 text-right text-xs tabular-nums focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 disabled:bg-slate-100'
              : 'w-16 rounded border border-red-400 bg-red-50 px-1.5 py-1 text-right text-xs tabular-nums text-red-800 focus:border-red-600 focus:outline-none focus:ring-1 focus:ring-red-600 disabled:bg-slate-100'
          }
        />
        {!qtyValid && (
          <p className="mt-0.5 text-[10px] font-medium leading-tight text-red-600">
            Invalid (counts as 0)
          </p>
        )}
        {qtyValid && maxNotice && (
          <p className="mt-0.5 text-[10px] font-medium leading-tight text-amber-700">
            {maxNotice}
          </p>
        )}
      </td>

      {/* Unit — clamps qty if exceeding stock on switch */}
      <td className="w-[82px] px-1.5 py-2">
        {row.secondaryUnit ? (
          <select
            aria-label={`Unit for ${row.name}`}
            disabled={readOnly}
            value={row.unit}
            onChange={(e) => handleUnitChange(e.target.value)}
            className="w-full rounded border border-slate-300 bg-white px-1 py-1 text-xs focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 disabled:bg-slate-100"
          >
            <option value="primary">{row.primaryUnit}</option>
            <option value="secondary">{row.secondaryUnit}</option>
          </select>
        ) : (
          <span className="inline-block px-1 py-1 text-xs text-slate-700">
            {row.primaryUnit}
          </span>
        )}
      </td>

      {/* Rate per selected unit */}
      <td className="w-[78px] px-1.5 py-2">
        <input
          type="text"
          inputMode="decimal"
          aria-label={`Rate for ${row.name}`}
          disabled={readOnly}
          value={row.rate}
          onChange={(e) => updateRow(rowId, { rate: e.target.value })}
          className="w-[68px] rounded border border-slate-300 px-1.5 py-1 text-right text-xs tabular-nums focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 disabled:bg-slate-100"
        />
      </td>

      {/* Discount type + value */}
      <td className="w-[116px] px-1.5 py-2">
        <div className="flex items-center gap-1">
          <select
            aria-label={`Discount type for ${row.name}`}
            disabled={readOnly}
            value={row.discountType ?? 'none'}
            onChange={(e) => {
              const nextType = e.target.value === 'none' ? null : e.target.value
              updateRow(rowId, {
                discountType: nextType,
                ...(nextType === null ? { discountValue: '0' } : row.discountValue === '0' ? { discountValue: '' } : {}),
              })
            }}
            className="rounded border border-slate-300 bg-white px-1 py-1 text-[11px] focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
          >
            <option value="none">None</option>
            <option value="percent">%</option>
            <option value="amount">₹</option>
          </select>
          <input
            type="text"
            inputMode="decimal"
            aria-label={`Discount value for ${row.name}`}
            disabled={readOnly || row.discountType === null}
            placeholder='0'
            value={row.discountValue === '0' ? '' : row.discountValue}
            onFocus={() => {
              if (row.discountValue === '0') {
                updateRow(rowId, { discountValue: '' })
              }
            }}
            onChange={(e) => updateRow(rowId, { discountValue: e.target.value })}
            className="w-12 rounded border border-slate-300 px-1 py-1 text-right text-[11px] tabular-nums focus:border-slate-900 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
          />
        </div>
        {calc.discount > 0 && (
          <div className="mt-0.5 text-[10px] text-slate-500">
            -{formatINR(calc.discount)}
          </div>
        )}
      </td>

      {/* Tax mode */}
      <td className="w-[68px] px-1.5 py-2">
        <select
          aria-label={`Tax mode for ${row.name}`}
          disabled={readOnly}
          value={row.taxInclusive ? 'inclusive' : 'exclusive'}
          onChange={(e) =>
            updateRow(rowId, { taxInclusive: e.target.value === 'inclusive' })
          }
          className="w-full rounded border border-slate-300 bg-white px-1 py-1 text-[11px] focus:border-slate-900 focus:outline-none disabled:bg-slate-100"
        >
          <option value="exclusive">Excl.</option>
          <option value="inclusive">Incl.</option>
        </select>
      </td>

      {/* GST */}
      <td className="w-[96px] px-1.5 py-2 text-right text-[11px] tabular-nums">
        <div className="font-medium text-slate-800">{formatINR(gstTotal)}</div>
        <div className="text-[10px] leading-tight text-slate-500">
          {row.gstRate}%{' '}
          {placeOfSupply === 'inter'
            ? `(I ${calc.igst.toFixed(2)})`
            : `(C ${calc.cgst.toFixed(2)}+S ${calc.sgst.toFixed(2)})`}
        </div>
      </td>

      {/* Cess */}
      <td className="w-[64px] px-1.5 py-2 text-right text-[11px] tabular-nums text-slate-700">
        {formatINR(calc.cess)}
      </td>

      {/* Line Total */}
      <td className="w-[82px] px-1.5 py-2 text-right text-xs font-semibold tabular-nums text-slate-900">
        {formatINR(calc.total)}
      </td>

      {/* Remove */}
      <td className="w-9 px-1.5 py-2 text-center">
        <button
          type="button"
          disabled={readOnly}
          onClick={() => removeRow(rowId)}
          aria-label={`Remove ${row.name}`}
          className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-red-600 hover:border-red-300 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </td>
    </tr>
  )
})
