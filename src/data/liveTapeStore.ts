import type { Trade } from '../types/trading'
import { RECENT_TRADES_MAX } from '../constants/layout'

type Listener = () => void

type LiveTapeState = {
  marketKey: string
  trades: Trade[]
}

const listeners = new Set<Listener>()
let state: LiveTapeState = { marketKey: '', trades: [] }

const notify = () => {
  listeners.forEach((fn) => fn())
}

export const subscribeLiveTape = (listener: Listener): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const getLiveTape = (): LiveTapeState => state

/** Replace the tape when the user switches market / outcome. */
export const resetLiveTape = (marketKey: string, trades: Trade[]): void => {
  state = { marketKey, trades }
  notify()
}

/** Prepend a simulated live print; no-ops if the market key no longer matches. */
export const prependLiveTrade = (marketKey: string, trade: Trade): void => {
  if (state.marketKey !== marketKey) return
  const updated = [trade, ...state.trades]
  state = {
    marketKey,
    trades: updated.length > RECENT_TRADES_MAX ? updated.slice(0, RECENT_TRADES_MAX) : updated
  }
  notify()
}
