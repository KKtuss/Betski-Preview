import { useSyncExternalStore } from 'react'
import { loadSocialState, subscribeSocialState, type SocialState } from '../data/socialStore'
import { useStoreSelector } from './useStoreSelector'

export const useSocialStore = () =>
  useSyncExternalStore(subscribeSocialState, loadSocialState, loadSocialState)

export const useSocialStoreSelector = <S,>(
  selector: (state: SocialState) => S,
  isEqual?: (a: S, b: S) => boolean
): S => useStoreSelector(subscribeSocialState, loadSocialState, selector, isEqual)
