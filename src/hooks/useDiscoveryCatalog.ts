import { useSyncExternalStore } from 'react'
import { loadDiscoveryCatalog, subscribeDiscoveryCatalog, type DiscoveryCatalog } from '../data/discoveryStore'
import { useStoreSelector } from './useStoreSelector'

export const useDiscoveryCatalog = (): DiscoveryCatalog =>
  useSyncExternalStore(subscribeDiscoveryCatalog, loadDiscoveryCatalog, loadDiscoveryCatalog)

export const useDiscoveryCatalogSelector = <S,>(
  selector: (state: DiscoveryCatalog) => S,
  isEqual?: (a: S, b: S) => boolean
): S => useStoreSelector(subscribeDiscoveryCatalog, loadDiscoveryCatalog, selector, isEqual)
