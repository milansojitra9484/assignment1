import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { Header } from './components/Header.jsx'
import { ItemSearchSidebar } from './components/ItemSearchSidebar.jsx'
import { BarcodeScanner } from './components/BarcodeScanner.jsx'
import { CartTable } from './components/CartTable.jsx'
import { BillTotals } from './components/BillTotals.jsx'
import { PaymentPanel } from './components/PaymentPanel.jsx'
import { SaveBar } from './components/SaveBar.jsx'
import { SavedBillView } from './components/SavedBillView.jsx'
import { HoldBillsPanel } from './components/HoldBillsPanel.jsx'
import { useStockChecks } from './hooks/useStockChecks.js'
import { useBeforeUnload } from './hooks/useBeforeUnload.js'
import { useRefreshHeldBills } from './hooks/useHeldBills.js'
import { usePosStore } from './store/usePosStore.js'

function NoticeBanner({ notice, onDismiss }) {
  if (!notice) return null

  const styles =
    notice.type === 'warning'
      ? 'border-amber-200 bg-amber-50 text-amber-900'
      : notice.type === 'success'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
        : 'border-sky-200 bg-sky-50 text-sky-900'

  const Icon =
    notice.type === 'warning'
      ? AlertTriangle
      : notice.type === 'success'
        ? CheckCircle2
        : Info

  return (
    <div
      role="status"
      data-testid="app-notice"
      className={`flex items-center justify-between gap-2 border-b px-4 py-2 text-xs ${styles}`}
    >
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{notice.message}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notice"
        className="rounded p-0.5 hover:bg-black/5"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  )
}

function App() {
  useStockChecks()

  const isDirty = usePosStore((state) => state.isDirty)
  const readOnly = usePosStore((state) => state.readOnly)
  const hasContent = usePosStore(
    (state) => state.rowOrder.length > 0 || state.payments.length > 0,
  )
  useBeforeUnload(isDirty && !readOnly && hasContent)

  const refreshHeldBills = useRefreshHeldBills()
  const [heldPanelOpen, setHeldPanelOpen] = useState(false)
  const [notice, setNotice] = useState(null)
  const [holdDeleteWarning, setHoldDeleteWarning] = useState(null)

  useEffect(() => {
    refreshHeldBills()
  }, [refreshHeldBills])

  const handleOpenHeldBills = () => {
    setHeldPanelOpen(true)
    refreshHeldBills()
  }

  const handleNewBill = () => {
    setHoldDeleteWarning(null)
    setNotice(null)
    usePosStore.getState().resetForNewBill()
  }

  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-900">
      <Header onOpenHeldBills={handleOpenHeldBills} />
      <div className="flex min-h-0 flex-1">
        <ItemSearchSidebar />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <NoticeBanner notice={notice} onDismiss={() => setNotice(null)} />
          <SavedBillView
            holdDeleteWarning={holdDeleteWarning}
            onNewBill={handleNewBill}
          />
          <BarcodeScanner />
          <div className="min-h-0 flex-1 overflow-hidden p-3">
            <CartTable />
          </div>
          <div className="shrink-0">
            <BillTotals />
            <PaymentPanel />
            <SaveBar
              onNotice={setNotice}
              onHoldDeleteWarning={setHoldDeleteWarning}
            />
          </div>
        </main>
      </div>

      <HoldBillsPanel
        open={heldPanelOpen}
        onClose={() => setHeldPanelOpen(false)}
        onResumedNotice={setNotice}
      />
    </div>
  )
}

export default App
