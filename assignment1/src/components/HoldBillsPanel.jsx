import { useState } from 'react'
import { AlertCircle, Clock, Loader2, Play, Trash2, X } from 'lucide-react'
import { api } from '../api/mockApi.js'
import { usePosStore } from '../store/usePosStore.js'
import { hydrateHeldBill, isLegacyHeldBill } from '../lib/legacyHold.js'
import { useRefreshHeldBills } from '../hooks/useHeldBills.js'
import { ConfirmDialog } from './ConfirmDialog.jsx'

export function HoldBillsPanel({ open, onClose, onResumedNotice }) {
  const heldBills = usePosStore((state) => state.heldBills)
  const heldStatus = usePosStore((state) => state.heldStatus)
  const heldError = usePosStore((state) => state.heldError)
  const activeHoldId = usePosStore((state) => state.activeHoldId)
  const rowCount = usePosStore((state) => state.rowOrder.length)

  const refreshHeldBills = useRefreshHeldBills()
  const [pendingResume, setPendingResume] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [panelError, setPanelError] = useState(null)

  if (!open) return null

  const executeResume = async (bill) => {
    setBusyId(bill.id)
    setPanelError(null)
    try {
      const hydrated = await hydrateHeldBill(bill)
      usePosStore.getState().restoreHeldBill({
        holdId: hydrated.holdId,
        placeOfSupply: hydrated.placeOfSupply,
        rows: hydrated.rows,
        payments: hydrated.payments,
        cashReceived: hydrated.cashReceived,
      })

      if (hydrated.missingItemIds.length > 0) {
        onResumedNotice?.({
          type: 'warning',
          message: `Resumed ${bill.id}, but missing items were skipped: ${hydrated.missingItemIds.join(', ')}`,
        })
      } else {
        onResumedNotice?.({
          type: 'info',
          message: `Resumed held bill ${bill.id}${hydrated.isLegacy ? ' (legacy format migrated)' : ''}.`,
        })
      }
      onClose?.()
    } catch (err) {
      setPanelError(err?.message || `Failed to resume ${bill.id}`)
    } finally {
      setBusyId(null)
    }
  }

  const handleResumeClick = (bill) => {
    if (rowCount > 0) {
      setPendingResume(bill)
      return
    }
    executeResume(bill)
  }

  const handleDeleteClick = async (bill) => {
    setBusyId(bill.id)
    setPanelError(null)
    try {
      await api.deleteHeldBill(bill.id)
      if (usePosStore.getState().activeHoldId === bill.id) {
        usePosStore.getState().clearActiveHoldId()
      }
      await refreshHeldBills()
    } catch (err) {
      setPanelError(err?.message || `Failed to delete ${bill.id}`)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex justify-end bg-slate-900/40"
        role="presentation"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose?.()
        }}
      >
        <aside
          aria-label="Held bills"
          className="flex h-full w-full max-w-md flex-col bg-white shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Held Bills ({heldBills.length})
              </h2>
              <p className="text-xs text-slate-500">
                Resume a saved draft or delete it.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close held bills"
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3">
            {panelError && (
              <div
                role="alert"
                className="mb-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-2.5 text-xs text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{panelError}</span>
              </div>
            )}

            {heldStatus === 'loading' && (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-xs text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-hidden="true" />
                <span>Loading held bills...</span>
              </div>
            )}

            {heldStatus === 'error' && (
              <div
                role="alert"
                className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-800"
              >
                <p className="font-medium">{heldError || 'Failed to load held bills'}</p>
                <button
                  type="button"
                  onClick={refreshHeldBills}
                  className="mt-2 rounded border border-red-300 bg-white px-2.5 py-1 font-medium text-red-700 hover:bg-red-100"
                >
                  Retry
                </button>
              </div>
            )}

            {heldStatus === 'idle' && heldBills.length === 0 && (
              <div className="py-12 text-center text-sm text-slate-500">
                <Clock className="mx-auto mb-2 h-6 w-6 text-slate-300" aria-hidden="true" />
                <p className="font-medium text-slate-700">No held bills</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Use <strong>Hold</strong> to park the current bill.
                </p>
              </div>
            )}

            {heldBills.length > 0 && (
              <ul className="space-y-2">
                {heldBills.map((bill) => {
                  const legacy = isLegacyHeldBill(bill)
                  const itemCount = legacy
                    ? bill.items?.length ?? 0
                    : bill.data?.rows?.length ?? 0
                  const isBusy = busyId === bill.id
                  const isCurrent = activeHoldId === bill.id

                  return (
                    <li
                      key={bill.id}
                      data-testid={`held-bill-${bill.id}`}
                      className={
                        isCurrent
                          ? 'rounded-lg border border-sky-300 bg-sky-50/50 p-3'
                          : 'rounded-lg border border-slate-200 bg-white p-3'
                      }
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-semibold text-slate-900">
                              {bill.id}
                            </span>
                            {legacy && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-900">
                                Legacy
                              </span>
                            )}
                            {isCurrent && (
                              <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium text-sky-800">
                                Active
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600">
                            {bill.customer || 'Walk-in'} · {itemCount}{' '}
                            {itemCount === 1 ? 'item' : 'items'}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-400">
                            {bill.createdAt
                              ? new Date(bill.createdAt).toLocaleString('en-IN')
                              : ''}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleResumeClick(bill)}
                            className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                            ) : (
                              <Play className="h-3 w-3" aria-hidden="true" />
                            )}
                            <span>Resume</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            aria-label={`Delete ${bill.id}`}
                            onClick={() => handleDeleteClick(bill)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 text-red-600 hover:border-red-300 hover:bg-red-50 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={Boolean(pendingResume)}
        title="Replace current cart?"
        message={`Your current cart has ${rowCount} ${
          rowCount === 1 ? 'item' : 'items'
        }. Resuming ${pendingResume?.id ?? ''} will replace it.`}
        confirmLabel="Replace & Resume"
        cancelLabel="Cancel"
        onCancel={() => setPendingResume(null)}
        onConfirm={() => {
          const bill = pendingResume
          setPendingResume(null)
          if (bill) executeResume(bill)
        }}
      />
    </>
  )
}
