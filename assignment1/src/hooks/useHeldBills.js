import { useCallback } from 'react'
import { api } from '../api/mockApi.js'
import { usePosStore } from '../store/usePosStore.js'

/**
 * Shared held-bill list loader used by Header, SaveBar, and HoldBillsPanel.
 */
export function useRefreshHeldBills() {
  return useCallback(async () => {
    const store = usePosStore.getState()
    store.setHeldStatus('loading', null)
    try {
      const bills = await api.listHeldBills()
      usePosStore.getState().setHeldBills(Array.isArray(bills) ? bills : [])
      usePosStore.getState().setHeldStatus('idle', null)
      return bills
    } catch (err) {
      usePosStore
        .getState()
        .setHeldStatus('error', err?.message || 'Failed to load held bills')
      return null
    }
  }, [])
}
