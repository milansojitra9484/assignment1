import { Header } from './components/Header.jsx'
import { ItemSearchSidebar } from './components/ItemSearchSidebar.jsx'
import { usePosStore } from './store/usePosStore.js'

function App() {
  const rowCount = usePosStore((state) => state.rowOrder.length)

  return (
    <div className="flex h-screen flex-col bg-slate-100 text-slate-900">
      <Header />
      <div className="flex min-h-0 flex-1">
        <ItemSearchSidebar />
        <main className="flex flex-1 items-center justify-center p-6">
          <div className="max-w-md rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center">
            <p className="text-sm font-medium text-slate-700">
              Item search click any item in the sidebar to add it manually.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Cart rows: {rowCount}
            </p>
          </div>
        </main>
      </div>
    </div>
  )
}

export default App
