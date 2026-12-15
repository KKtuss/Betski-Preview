import { useSyncExternalStore } from 'react'
import { getLiveTape, subscribeLiveTape } from '../data/liveTapeStore'
import type { Trade } from '../types/trading'

export const useLiveTrades = (): Trade[] =>
  useSyncExternalStore(
    subscribeLiveTape,
    () => getLiveTape().trades,
    () => getLiveTape().trades
  )
