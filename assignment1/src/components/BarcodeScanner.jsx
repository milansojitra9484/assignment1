import { useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2, ScanBarcode, X } from 'lucide-react'
import { useBarcodeQueue } from '../hooks/useBarcodeQueue.js'
import { usePosStore } from '../store/usePosStore.js'

const TEST_BARCODES = [
  '2000000000011',
  '2000000000028',
  '2000000000035',
  '2000000000042',
  '2000000000059',
]

export function BarcodeScanner() {
  const [value, setValue] = useState('')
  const readOnly = usePosStore((state) => state.readOnly)

  const {
    enqueueScan,
    pendingCount,
    activeBarcode,
    isScanning,
    lastError,
    lastScanned,
    clearError,
  } = useBarcodeQueue()

  const handleSubmit = (event) => {
    event.preventDefault()
    if (readOnly) return
    const accepted = enqueueScan(value)
    if (accepted) {
      setValue('')
    }
  }

  return (
    <section
      aria-label="Barcode scanner"
      className="border-b border-slate-200 bg-white px-4 py-3"
    >
      <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-64 flex-1">
          <ScanBarcode
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="barcode-scan-input"
            aria-label="Scan barcode"
            type="text"
            value={value}
            disabled={readOnly}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Scan or enter barcode and press Enter..."
            autoComplete="off"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-8 pr-3 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900 disabled:bg-slate-100 disabled:text-slate-500"
          />
        </div>

        <button
          type="submit"
          disabled={readOnly || !value.trim()}
          className="rounded-md bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Scan
        </button>

        {isScanning && (
          <div
            data-testid="barcode-queue-status"
            className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800"
          >
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <span>
              Scanning {activeBarcode}
              {pendingCount > 1 ? ` (${pendingCount} queued)` : ''}
            </span>
          </div>
        )}
      </form>

      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
        <span>Test barcodes:</span>
        {TEST_BARCODES.map((code) => (
          <button
            key={code}
            type="button"
            disabled={readOnly}
            onClick={() => enqueueScan(code)}
            className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 hover:border-slate-400 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {code}
          </button>
        ))}
      </div>

      {lastError && (
        <div
          role="alert"
          data-testid="barcode-error"
          className="mt-2 flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <span>{lastError.message}</span>
          </div>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss barcode error"
            className="rounded p-0.5 text-red-600 hover:bg-red-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {!isScanning && lastScanned && !lastError && (
        <div
          data-testid="barcode-last-scanned"
          className="mt-2 inline-flex items-center gap-1.5 text-xs text-emerald-700"
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
           Latest scanned <strong className="font-medium">{lastScanned.name}</strong> (
            <span className="font-mono">{lastScanned.barcode}</span>)
          </span>
        </div>
      )}
    </section>
  )
}
