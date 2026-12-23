import { Header } from './components/Header.jsx'
import { ItemSearchSidebar } from './components/ItemSearchSidebar.jsx'
import { BarcodeScanner } from './components/BarcodeScanner.jsx'
import { usePosStore } from './store/usePosStore.js'
import { CartPreviewRow } from './components/CartPreview.js'

function App() {
  const rowOrder = usePosStore((state) => state.rowOrder)

  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-900">
      <Header />
      <div className="flex min-h-0 flex-1">
        <ItemSearchSidebar />
        <main className="flex min-w-0 flex-1 flex-col">
          <BarcodeScanner />
          <div className="flex-1 overflow-y-auto p-4">
            {rowOrder.length === 0 ? (
              <div className="flex h-full items-center justify-center">
                <div className="max-w-md rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center">
                  <p className="text-sm font-medium text-slate-700">
                    Scan a barcode or click any item from the sidebar to add it.
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white">
                <div className="border-b border-slate-200 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Cart Preview ({rowOrder.length}{' '}
                  {rowOrder.length === 1 ? 'row' : 'rows'})
                </div>
                <ul className="divide-y divide-slate-100">
                  {rowOrder.map((rowId) => (
                    <CartPreviewRow key={rowId} rowId={rowId} />
                  ))}
                </ul>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}

export default App
