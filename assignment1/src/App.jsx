import { Header } from './components/Header.jsx'
import { ItemSearchSidebar } from './components/ItemSearchSidebar.jsx'
import { BarcodeScanner } from './components/BarcodeScanner.jsx'
import { CartTable } from './components/CartTable.jsx'
import { BillTotals } from './components/BillTotals.jsx'
import { useStockChecks } from './hooks/useStockChecks.js'

function App() {
  useStockChecks()

  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-900">
      <Header />
      <div className="flex min-h-0 flex-1">
        <ItemSearchSidebar />
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <BarcodeScanner />
          <div className="min-h-0 flex-1 overflow-hidden p-3">
            <CartTable />
          </div>
          <BillTotals />
        </main>
      </div>
    </div>
  )
}

export default App
