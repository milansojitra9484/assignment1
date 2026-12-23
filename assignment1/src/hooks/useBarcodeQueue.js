import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api/mockApi.js'
import { usePosStore } from '../store/usePosStore.js'

/**
 * Processes barcode scans strictly sequentially in FIFO order.
 *
 * Guarantees:
 * - Rapid Enter scans are queued and awaited one at a time in exact scan order.
 * - Each successful scan commits against the LATEST store state via
 *   `addScannedItem`, so a manual add/edit made while a scan was in flight
 *   is never overwritten.
 * - Unknown barcodes (404) or request errors report a clear error, leave the
 *   cart untouched, and never stall subsequent queued scans.
 */
export function useBarcodeQueue() {
  const [pendingCount, setPendingCount] = useState(0)
  const [activeBarcode, setActiveBarcode] = useState(null)
  const [lastError, setLastError] = useState(null)
  const [lastScanned, setLastScanned] = useState(null)

  const queueRef = useRef([])
  const processingRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      queueRef.current = []
    }
  }, [])

  const processQueue = useCallback(async () => {
    if (processingRef.current) return
    processingRef.current = true

    try {
      while (queueRef.current.length > 0 && mountedRef.current) {
        const barcode = queueRef.current.shift()
        setActiveBarcode(barcode)
        setPendingCount(queueRef.current.length + 1)

        try {
          const item = await api.findByBarcode(barcode)
          if (!mountedRef.current) return

          // Always read/update the latest store state at commit time.
          usePosStore.getState().addScannedItem(item)
          setLastScanned({ barcode, name: item.name })
        } catch (err) {
          if (!mountedRef.current) return

          const message =
            err?.status === 404
              ? `No item found for barcode ${barcode}`
              : err?.message || `Failed to look up barcode ${barcode}`
          setLastError({ barcode, message })
        }
      }
    } finally {
      processingRef.current = false
      if (mountedRef.current) {
        setActiveBarcode(null)
        setPendingCount(0)
      }
    }
  }, [])

  const enqueueScan = useCallback(
    (rawBarcode) => {
      if (usePosStore.getState().readOnly) return false
      const barcode = String(rawBarcode ?? '').trim()
      if (!barcode) return false

      queueRef.current.push(barcode)
      setPendingCount(queueRef.current.length + (processingRef.current ? 1 : 0))
      processQueue()
      return true
    },
    [processQueue],
  )

  const clearError = useCallback(() => setLastError(null), [])

  return {
    enqueueScan,
    pendingCount,
    activeBarcode,
    isScanning: pendingCount > 0,
    lastError,
    lastScanned,
    clearError,
  }
}
