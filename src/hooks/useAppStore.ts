import { useSyncExternalStore } from 'react'
import { loadAppState, subscribeAppState, type AppState } from '../data/appStore'
import { useStoreSelector } from './useStoreSelector'

export const useAppStore = (): AppState =>
  useSyncExternalStore(subscribeAppState, loadAppState, loadAppState)

export const useAppStoreSelector = <S,>(
  selector: (state: AppState) => S,
  isEqual?: (a: S, b: S) => boolean
): S => useStoreSelector(subscribeAppState, loadAppState, selector, isEqual)
