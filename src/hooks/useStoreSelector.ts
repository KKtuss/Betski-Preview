import { useCallback, useRef, useSyncExternalStore } from 'react'

/**
 * useSyncExternalStore + selector. Re-renders only when the selected slice
 * changes according to `isEqual` (default Object.is).
 */
export function useStoreSelector<T, S>(
  subscribe: (onStoreChange: () => void) => () => void,
  getSnapshot: () => T,
  selector: (state: T) => S,
  isEqual: (a: S, b: S) => boolean = Object.is
): S {
  const selectorRef = useRef(selector)
  selectorRef.current = selector
  const equalRef = useRef(isEqual)
  equalRef.current = isEqual

  const cacheRef = useRef<{ snap: T; selected: S } | null>(null)

  const getSelectedSnapshot = useCallback(() => {
    const snap = getSnapshot()
    const selected = selectorRef.current(snap)
    const prev = cacheRef.current
    if (prev && equalRef.current(prev.selected, selected)) {
      // Keep previous selected reference so useSyncExternalStore can bail out.
      if (prev.snap !== snap) cacheRef.current = { snap, selected: prev.selected }
      return prev.selected
    }
    cacheRef.current = { snap, selected }
    return selected
  }, [getSnapshot])

  return useSyncExternalStore(subscribe, getSelectedSnapshot, getSelectedSnapshot)
}
