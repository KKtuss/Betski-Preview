import { useEffect, useLayoutEffect, useRef } from 'react'
import { useMarketTick } from '../hooks/useMarketTick'
import { advanceBatchMarketTick } from '../data/discoveryStore'
import { prependLiveTrade, resetLiveTape, getLiveTape } from '../data/liveTapeStore'
import { PROFILE_BY_HANDLE } from '../data/profileRegistry'
import type { Trade } from '../types/trading'

type MarketLiveSimulatorProps = {
  /** Only simulate while the market shell is the active tab. */
  enabled: boolean
  selectedMarketId: string
  /** Only batches have a chart to advance — promoted markets keep a wager id. */
  isBatchMarket: boolean
  livePrice: number
  /** `${marketId}:${outcomeSide}` — when this changes the tape reseeds. */
  marketKey: string
  seedTrades: Trade[]
}

/**
 * Owns the live market heartbeat. Mounted from Layout but isolated so tick
 * state does not re-render the app shell — only discovery store notifies
 * (when odds move) and the live-tape store notifies (Orderbook subscribers).
 */
const MarketLiveSimulator = ({
  enabled,
  selectedMarketId,
  isBatchMarket,
  livePrice,
  marketKey,
  seedTrades
}: MarketLiveSimulatorProps) => {
  const tick = useMarketTick(3600, 900)
  const livePriceRef = useRef(livePrice)
  livePriceRef.current = livePrice
  const marketKeyRef = useRef(marketKey)
  marketKeyRef.current = marketKey
  const selectedIdRef = useRef(selectedMarketId)
  selectedIdRef.current = selectedMarketId
  const isBatchRef = useRef(isBatchMarket)
  isBatchRef.current = isBatchMarket

  useLayoutEffect(() => {
    if (getLiveTape().marketKey === marketKey) return
    resetLiveTape(marketKey, seedTrades)
  }, [marketKey, seedTrades])

  useEffect(() => {
    if (!enabled || tick.idx === 0) return

    if (isBatchRef.current) {
      advanceBatchMarketTick(selectedIdRef.current, tick.t, tick.rng)
    }

    if (tick.rng() < 0.65) {
      const isBuy = tick.rng() < 0.52
      const side: 'YES' | 'NO' = tick.rng() < 0.55 ? 'YES' : 'NO'
      const handles = [
        'moggorrr',
        'Anonski',
        'MarkDiTob',
        'DeskWhale',
        'ClipQueen',
        'CryptoKiwi',
        'NovaTape',
        'ViralVince',
        'ChartChad',
        'LootLord'
      ]
      const handle = handles[Math.floor(tick.rng() * handles.length)]
      const trade: Trade = {
        id: `live-${tick.idx}-${Math.floor(tick.rng() * 1e6).toString(36)}`,
        time: new Date(tick.t).toLocaleTimeString('en-US', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        }),
        timestampMs: tick.t,
        price: livePriceRef.current + (tick.rng() - 0.5) * 0.2,
        quantity: Math.floor(4 + tick.rng() * 70),
        type: isBuy ? 'buy' : 'sell',
        side,
        handle,
        avatar: PROFILE_BY_HANDLE[handle]?.avatar
      }
      prependLiveTrade(marketKeyRef.current, trade)
    }
  }, [enabled, tick.idx, tick.t, tick.rng])

  return null
}

export default MarketLiveSimulator
