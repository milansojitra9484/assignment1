import { memo } from 'react'
import Decimal from 'decimal.js'
import { AlertCircle, Barcode, Loader2, PackageOpen, Plus, Search, X } from 'lucide-react'
import { useItemSearch } from '../hooks/useItemSearch.js'
import { getItemPrimaryQty, usePosStore } from '../store/usePosStore.js'
import { formatINR, formatMixedStock } from '../lib/format.js'

const SCROLL_THRESHOLD_PX = 80

/**
 * Memoized catalog row subscribing only to its own item's total primary qty
 * string (primitive equality prevents sibling re-renders while typing in cart).
 */
const SearchItemRow = memo(function SearchItemRow({ item, readOnly, onAdd }) {
  const inCartPrimaryStr = usePosStore((state) =>
    getItemPrimaryQty(state.rowOrder, state.rowsById, item.id).toString(),
  )

  const inCartQty = new Decimal(inCartPrimaryStr || 0)
  const totalStock = new Decimal(Math.max(0, Number(item.stock) || 0))
  const remainingDecimal = Decimal.max(0, totalStock.minus(inCartQty))
  const outOfStock = remainingDecimal.lte(0)
  const cannotAddOne = remainingDecimal.lt(1)
  const disabled = readOnly || cannotAddOne

  return (
    <li>
      <div
        data-testid={`search-item-${item.id}`}
        className={
          outOfStock
            ? 'flex w-full items-start justify-between gap-2 rounded-md border border-amber-200 bg-amber-50/40 p-2.5 text-left opacity-80'
            : 'group flex w-full items-start justify-between gap-2 rounded-md border border-slate-200 bg-white p-2.5 text-left transition hover:border-slate-400 hover:bg-slate-50'
        }
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900">{item.name}</p>
          <p className="flex items-center gap-2 font-mono text-[11px] text-slate-500">
          <span>{item.id}</span>
          <span className="text-slate-300">·</span>
          <span className="inline-flex items-center gap-1">
            <Barcode size={12} />
            <span>{item.barcode}</span>
          </span>
        </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-600">
            <span className="font-semibold text-slate-900">
              {formatINR(item.rate)}
            </span>
            <span>/{item.primaryUnit}</span>
            <span>GST {item.gstRate}%</span>
            {item.secondaryUnit && (
              <span className="text-slate-500">
                1:{item.conversion} {item.secondaryUnit}
              </span>
            )}
            <span
              data-testid={`search-stock-${item.id}`}
              className={
                outOfStock
                  ? 'rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-800'
                  : 'rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700'
              }
            >
              {outOfStock
                ? 'Out of stock'
                : `Stock: ${formatMixedStock(
                    remainingDecimal,
                    item.primaryUnit,
                    item.secondaryUnit,
                    item.conversion,
                  )}`}
            </span>
            {inCartQty.gt(0) && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                {formatMixedStock(
                  inCartQty,
                  item.primaryUnit,
                  item.secondaryUnit,
                  item.conversion,
                )}{' '}
                in cart
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          aria-label={
            outOfStock
              ? `${item.name} out of stock`
              : cannotAddOne
                ? `${item.name} insufficient stock for 1 ${item.primaryUnit}`
                : `Add ${item.name}`
          }
          title={
            outOfStock
              ? 'Out of stock'
              : cannotAddOne
                ? `Less than 1 ${item.primaryUnit} left`
                : 'Add to cart'
          }
          disabled={disabled}
          onClick={() => onAdd(item)}
          className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded border border-slate-200 text-slate-500 hover:border-slate-900 hover:bg-slate-900 hover:text-white disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-300 disabled:hover:bg-slate-100 disabled:hover:text-slate-300"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </li>
  )
})

export function ItemSearchSidebar() {
  const addItemManual = usePosStore((state) => state.addItemManual)
  const readOnly = usePosStore((state) => state.readOnly)

  const {
    query,
    setQuery,
    items,
    total,
    status,
    loadingMore,
    error,
    loadMoreError,
    hasMore,
    loadMore,
    retry,
  } = useItemSearch()

  const handleScroll = (event) => {
    if (!hasMore || loadingMore || status !== 'success') return
    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget
    if (scrollHeight - scrollTop - clientHeight <= SCROLL_THRESHOLD_PX) {
      loadMore()
    }
  }

  return (
    <aside
      aria-label="Item catalog search"
      className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-50 xl:w-80"
    >
      <div className="border-b border-slate-200 bg-white p-3">
        <label
          htmlFor="item-search-input"
          className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Item Search
        </label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="item-search-input"
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name or barcode..."
            autoComplete="off"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pl-8 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-900"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
          {status === 'loading' ? (
            <span>Searching catalog...</span>
          ) : status === 'error' ? (
            <span className="text-red-600">Search failed</span>
          ) : (
            <span data-testid="search-result-count">
              Showing {items.length.toLocaleString('en-IN')} of{' '}
              {total.toLocaleString('en-IN')} items
            </span>
          )}
        </div>
      </div>

      <div
        className="flex-1 overflow-y-auto p-2"
        onScroll={handleScroll}
        data-testid="search-results-list"
      >
        {status === 'loading' && (
          <div className="flex flex-col items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-hidden="true" />
            <span>Loading items...</span>
          </div>
        )}

        {status === 'error' && (
          <div
            role="alert"
            className="m-1 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          >
            <div className="flex items-start gap-2">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-600"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <p className="font-medium">Could not load items</p>
                <p className="mt-0.5 text-xs text-red-700">{error}</p>
                <button
                  type="button"
                  onClick={retry}
                  className="mt-2 rounded border border-red-300 bg-white px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                >
                  Retry
                </button>
              </div>
            </div>
          </div>
        )}

        {status === 'success' && items.length === 0 && (
          <div className="flex flex-col items-center justify-center gap-1.5 py-12 text-center text-sm text-slate-500">
            <PackageOpen className="h-6 w-6 text-slate-300" aria-hidden="true" />
            <p className="font-medium text-slate-700">No matching items</p>
            <p className="text-xs text-slate-500">
              Try a different item name or barcode.
            </p>
          </div>
        )}

        {status === 'success' && items.length > 0 && (
          <ul className="space-y-1.5">
            {items.map((item) => (
              <SearchItemRow
                key={item.id}
                item={item}
                readOnly={readOnly}
                onAdd={addItemManual}
              />
            ))}
          </ul>
        )}

        {loadingMore && (
          <div className="flex items-center justify-center gap-2 py-3 text-xs text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <span>Loading more items...</span>
          </div>
        )}

        {loadMoreError && (
          <div
            role="alert"
            className="mt-2 flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            <span className="truncate">{loadMoreError}</span>
            <button
              type="button"
              onClick={retry}
              className="shrink-0 rounded border border-red-300 bg-white px-2 py-0.5 font-medium hover:bg-red-100"
            >
              Retry
            </button>
          </div>
        )}

        {status === 'success' && items.length > 0 && !hasMore && !loadingMore && (
          <p className="py-3 text-center text-xs text-slate-400">
            All {total.toLocaleString('en-IN')} items loaded
          </p>
        )}
      </div>
    </aside>
  )
}
