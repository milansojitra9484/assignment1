import { useRef, useState } from 'react'
import { AlertCircle, Download, Loader2, Pause, Printer, RefreshCw, Save, FilePlus2 } from 'lucide-react'
import { api } from '../api/mockApi.js'
import { useBillTotals, usePosStore } from '../store/usePosStore.js'
import { getSaveValidation } from '../lib/validation.js'
import { buildBillHtml, printBillDocument, downloadBill } from '../lib/billExport.js'
import { recheckAllStock } from '../hooks/useStockChecks.js'
import { useRefreshHeldBills } from '../hooks/useHeldBills.js'

export function SaveBar({ onNotice, onHoldDeleteWarning }) {
  const rowOrder = usePosStore((state) => state.rowOrder)
  const rowsById = usePosStore((state) => state.rowsById)
  const stockByItemId = usePosStore((state) => state.stockByItemId)
  const payments = usePosStore((state) => state.payments)
  const cashReceived = usePosStore((state) => state.cashReceived)
  const activeHoldId = usePosStore((state) => state.activeHoldId)
  const saveState = usePosStore((state) => state.saveState)
  const readOnly = usePosStore((state) => state.readOnly)

  const billTotals = useBillTotals()
  const refreshHeldBills = useRefreshHeldBills()

  // Synchronous locks guard rapid double-clicks before React state updates.
  const isHoldingRef = useRef(false)
  const isSavingRef = useRef(false)
  const [holding, setHolding] = useState(false)
  const [holdError, setHoldError] = useState(null)

  const validation = getSaveValidation(
    { rowOrder, rowsById, stockByItemId, payments, cashReceived },
    billTotals,
  )

  const isSaving = saveState.status === 'saving'
  const canHold = rowOrder.length > 0 && !holding && !isSaving && !readOnly

  const handleHold = async () => {
    if (isHoldingRef.current || isSavingRef.current) return
    const state = usePosStore.getState()
    if (state.rowOrder.length === 0 || state.readOnly) return

    isHoldingRef.current = true
    setHolding(true)
    setHoldError(null)

    try {
      const data = state.serializeDraft()
      const savedHold = await api.holdBill({
        id: state.activeHoldId || null,
        customer: 'Walk-in',
        data,
      })
      const wasUpdate = Boolean(state.activeHoldId)
      usePosStore.getState().resetForNewBill()
      await refreshHeldBills()
      onNotice?.({
        type: 'info',
        message: wasUpdate
          ? `Updated held bill ${savedHold.id}.`
          : `Held bill ${savedHold.id}.`,
      })
    } catch (err) {
      // Keep the entire cart intact on failure.
      setHoldError(err?.message || 'Failed to hold bill')
    } finally {
      isHoldingRef.current = false
      setHolding(false)
    }
  }

  const billRows = rowOrder.map((id) => rowsById[id]).filter(Boolean)

  const handlePrint = () => {
    const html = buildBillHtml({
      billId: activeHoldId ? undefined : undefined,
      placeOfSupply: usePosStore.getState().placeOfSupply,
      rows: billRows,
      totals: billTotals,
      payments,
      cashReceived,
    })
    printBillDocument(html)
  }

  const handleDownload = () => {
    const html = buildBillHtml({
      placeOfSupply: usePosStore.getState().placeOfSupply,
      rows: billRows,
      totals: billTotals,
      payments,
      cashReceived,
    })
    downloadBill('bill.html', html, 'text/html')
  }

  const handleSave = async (mode) => {
    if (isSavingRef.current || isHoldingRef.current) return
    const state = usePosStore.getState()
    if (state.readOnly) return

    const liveTotals = billTotals
    const liveCheck = getSaveValidation(state, liveTotals)
    if (!liveCheck.canSave) return

    isSavingRef.current = true
    setHoldError(null)
    onHoldDeleteWarning?.(null)

    const holdIdToDelete = state.activeHoldId
    const idempotencyKey = state.saveState.idempotencyKey

    const payload = {
      idempotencyKey,
      lines: state.rowOrder.map((id) => {
        const row = state.rowsById[id]
        return {
          itemId: row.itemId,
          qty: Number(row.qty),
          unit: row.unit,
        }
      }),
      payments: state.payments.map((p) => ({
        mode: p.mode,
        amount: Number(p.amount),
      })),
      grandTotal: liveTotals.grandTotal,
    }

    state.beginSave(mode)

    try {
      const savedBill = await api.saveBill(payload)

      // Delete the resumed held bill after saveBill commits (best-effort).
      let deleteWarning = null
      if (holdIdToDelete) {
        try {
          await api.deleteHeldBill(holdIdToDelete)
          usePosStore.getState().clearActiveHoldId()
          await refreshHeldBills()
        } catch (delErr) {
          deleteWarning = `Bill saved, but could not remove held record ${holdIdToDelete}: ${
            delErr?.message || 'unknown error'
          }`
        }
      }

      if (mode === 'saveAndNew') {
        usePosStore.getState().resetForNewBill()
        onNotice?.({
          type: deleteWarning ? 'warning' : 'success',
          message: deleteWarning
            ? `Saved bill ${savedBill.billId}. ${deleteWarning}`
            : `Saved bill ${savedBill.billId}${
                savedBill.replayed ? ' (idempotent replay)' : ''
              }. Ready for next bill.`,
        })
      } else {
        onHoldDeleteWarning?.(deleteWarning)
        usePosStore.getState().markSaveSuccess(savedBill, 'save')
      }
    } catch (err) {
      const status = typeof err?.status === 'number' ? err.status : null
      let message = err?.message || 'Failed to save bill'

      if (status === 409) {
        message = `Stock conflict (409): ${err.message}. Re-check stock and adjust quantities.`
      } else if (status === 422) {
        message = `Validation error (422): ${err.message}`
      } else if (status === 0 || (status !== null && status >= 500)) {
        message = `${err.message || 'Network or timeout error'}. Your bill is still unsaved — retry safely (same idempotency key will prevent duplicate billing).`
      }

      usePosStore.getState().markSaveError(message, status)
    } finally {
      isSavingRef.current = false
    }
  }

  return (
    <section
      aria-label="Bill actions"
      className="border-t border-slate-200 bg-white px-4 py-2.5"
    >
      {holdError && (
        <div
          role="alert"
          data-testid="hold-error"
          className="mb-2 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>Hold failed: {holdError}. Your cart has been kept intact.</span>
        </div>
      )}

      {saveState.status === 'error' && (
        <div
          role="alert"
          data-testid="save-error"
          className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{saveState.error}</span>
          </div>
          {saveState.errorStatus === 409 && (
            <button
              type="button"
              onClick={recheckAllStock}
              className="inline-flex items-center gap-1 rounded border border-red-300 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-100"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              Re-check stock
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 text-xs">
          {!readOnly && validation.blockers.length > 0 && (
            <p data-testid="save-blockers" className="text-amber-800">
              {validation.blockers.join(' · ')}
            </p>
          )}
          {!readOnly && validation.canSave && (
            <p className="font-medium text-emerald-700">Ready to save</p>
          )}
          {activeHoldId && !readOnly && (
            <p className="mt-0.5 text-[11px] text-sky-700">
              Editing resumed hold <strong className="font-mono">{activeHoldId}</strong> -
              Hold updates it; Save deletes it.
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!readOnly && rowOrder.length > 0 && (
            <>
              <button
                type="button"
                onClick={handlePrint}
                title="Print this bill"
                aria-label="Print bill"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>Print</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                title="Download bill as HTML"
                aria-label="Download bill"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download</span>
              </button>
            </>
          )}

          <button
            type="button"
            disabled={!canHold}
            onClick={handleHold}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {holding ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Pause className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{activeHoldId ? 'Update Hold' : 'Hold'}</span>
          </button>

          <button
            type="button"
            disabled={readOnly || isSaving || !validation.canSave}
            onClick={() => handleSave('save')}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving && saveState.mode === 'save' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Save</span>
          </button>

          <button
            type="button"
            disabled={readOnly || isSaving || !validation.canSave}
            onClick={() => handleSave('saveAndNew')}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSaving && saveState.mode === 'saveAndNew' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FilePlus2 className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Save & New</span>
          </button>
        </div>
      </div>
    </section>
  )
}
