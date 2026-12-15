import { clamp } from '../utils/math'
import { mulberry32 } from '../utils/random'

export interface ProfileTrade {
  id: string
  timestamp: string
  timestampMs: number
  market: string
  marketId?: string
  thumbnailUrl?: string
  side: 'buy' | 'sell'
  price: number
  sizeUsd: number
  pnlUsd: number
  pairId: string
  outcome: 'YES' | 'NO'
}

/** Lightweight market reference so seeded history points at real, app-wide markets. */
export type MarketRef = { id: string; name: string; thumbnailUrl?: string }

export const generateSeededTrades = (markets: MarketRef[]): ProfileTrade[] => {
  const baseMarkets: MarketRef[] = markets.length > 0 ? markets : [{ id: 'batch-1', name: 'Market' }]
  const rng = mulberry32(90842)
  const now = Date.now()
  const DAY_MS = 24 * 60 * 60 * 1000
  const HOUR_MS = 60 * 60 * 1000
  const fmt = (d: Date) =>
    d.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })

  const N_PAIRS = 30
  let price = 0.32
  const pairs: ProfileTrade[][] = []

  for (let i = N_PAIRS - 1; i >= 0; i--) {
    const buyMs = now - i * DAY_MS - 3 * HOUR_MS
    const sellMs = now - i * DAY_MS - 1 * HOUR_MS

    const buyPrice = clamp(price, 0.1, 0.78)
    const buySizeUsd = 900 + rng() * 4800
    const shares = buySizeUsd / Math.max(buyPrice, 0.01)

    const win = rng() > 0.28
    const move = win ? 0.12 + rng() * 0.28 : -(0.08 + rng() * 0.18)
    const sellPrice = clamp(buyPrice + move, 0.08, 0.92)
    const sellSizeUsd = shares * sellPrice
    const pairPnl = sellSizeUsd - buySizeUsd

    const pairId = `pair-${i}`
    const outcome: 'YES' | 'NO' = rng() > 0.48 ? 'YES' : 'NO'
    const ref = baseMarkets[i % baseMarkets.length]
    pairs.push([
      {
        id: `t-${i}-buy`,
        timestamp: fmt(new Date(buyMs)),
        timestampMs: buyMs,
        market: ref.name,
        marketId: ref.id,
        thumbnailUrl: ref.thumbnailUrl,
        side: 'buy',
        price: Number(buyPrice.toFixed(3)),
        sizeUsd: Number(buySizeUsd.toFixed(0)),
        pnlUsd: 0,
        pairId,
        outcome
      },
      {
        id: `t-${i}-sell`,
        timestamp: fmt(new Date(sellMs)),
        timestampMs: sellMs,
        market: ref.name,
        marketId: ref.id,
        thumbnailUrl: ref.thumbnailUrl,
        side: 'sell',
        price: Number(sellPrice.toFixed(3)),
        sizeUsd: Number(sellSizeUsd.toFixed(0)),
        pnlUsd: Number(pairPnl.toFixed(0)),
        pairId,
        outcome
      }
    ])

    price = clamp(sellPrice + (rng() - 0.5) * 0.05, 0.12, 0.78)
  }

  const out: ProfileTrade[] = []
  for (let i = pairs.length - 1; i >= 0; i--) {
    const [buy, sell] = pairs[i]
    out.push(sell, buy)
  }
  return out
}
