import { useEffect } from 'react'

/**
 * Warns before closing/refreshing the tab ONLY when there are unsaved changes.
 */
export function useBeforeUnload(shouldWarn) {
  useEffect(() => {
    if (!shouldWarn) return undefined

    const handleBeforeUnload = (event) => {
      event.preventDefault()
      event.returnValue = ''
      return ''
    }

    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [shouldWarn])
}
