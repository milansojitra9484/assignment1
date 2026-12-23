import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api/mockApi.js'

export const SEARCH_PAGE_SIZE = 50
export const SEARCH_DEBOUNCE_MS = 250

/**
 * Debounced, paginated item search with latest-request-wins ordering.
 */
export function useItemSearch({
  debounceMs = SEARCH_DEBOUNCE_MS,
  pageSize = SEARCH_PAGE_SIZE,
} = {}) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [status, setStatus] = useState('loading') // 'loading' | 'success' | 'error'
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  const [loadMoreError, setLoadMoreError] = useState(null)

  const latestSearchIdRef = useRef(0)
  const activeQueryRef = useRef('')
  const loadingMoreRef = useRef(false)
  const timerRef = useRef(null)
  const isFirstRunRef = useRef(true)
  const mountedRef = useRef(true)

  const runSearch = useCallback(
    async (searchQuery) => {
      const requestId = ++latestSearchIdRef.current
      activeQueryRef.current = searchQuery
      loadingMoreRef.current = false

      setStatus('loading')
      setLoadingMore(false)
      setError(null)
      setLoadMoreError(null)

      try {
        const res = await api.searchItems({
          query: searchQuery,
          offset: 0,
          limit: pageSize,
        })
        if (!mountedRef.current || requestId !== latestSearchIdRef.current) return

        const nextItems = res?.items ?? []
        setItems(nextItems)
        setTotal(res?.total ?? nextItems.length)
        setStatus('success')
      } catch (err) {
        if (!mountedRef.current || requestId !== latestSearchIdRef.current) return

        setItems([])
        setTotal(0)
        setError(err?.message || 'Failed to search items')
        setStatus('error')
      }
    },
    [pageSize],
  )

  const loadMore = useCallback(async () => {
    if (loadingMoreRef.current || status !== 'success' || items.length >= total) {
      return
    }

    const requestId = latestSearchIdRef.current
    const offset = items.length

    loadingMoreRef.current = true
    setLoadingMore(true)
    setLoadMoreError(null)

    try {
      const res = await api.searchItems({
        query: activeQueryRef.current,
        offset,
        limit: pageSize,
      })
      if (!mountedRef.current || requestId !== latestSearchIdRef.current) return

      const nextPage = res?.items ?? []
      setItems((prev) => {
        const seen = new Set(prev.map((item) => item.id))
        return [...prev, ...nextPage.filter((item) => !seen.has(item.id))]
      })
      setTotal(res?.total ?? total)
    } catch (err) {
      if (!mountedRef.current || requestId !== latestSearchIdRef.current) return
      setLoadMoreError(err?.message || 'Failed to load more items')
    } finally {
      if (mountedRef.current && requestId === latestSearchIdRef.current) {
        loadingMoreRef.current = false
        setLoadingMore(false)
      }
    }
  }, [items.length, pageSize, status, total])

  const retry = useCallback(() => {
    if (status === 'error') {
      runSearch(activeQueryRef.current)
    } else if (loadMoreError) {
      loadMore()
    }
  }, [loadMore, loadMoreError, runSearch, status])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(timerRef.current)
      latestSearchIdRef.current += 1
    }
  }, [])

  useEffect(() => {
    clearTimeout(timerRef.current)
    latestSearchIdRef.current += 1

    const delay = isFirstRunRef.current ? 0 : debounceMs
    isFirstRunRef.current = false

    timerRef.current = setTimeout(() => {
      runSearch(query)
    }, delay)

    return () => clearTimeout(timerRef.current)
  }, [debounceMs, query, runSearch])

  return {
    query,
    setQuery,
    items,
    total,
    status,
    loadingMore,
    error,
    loadMoreError,
    hasMore: items.length < total,
    loadMore,
    retry,
  }
}
