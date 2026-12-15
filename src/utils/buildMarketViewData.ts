import type { ChartTimeWindow, DataPoint } from '../types/chart'
import type { Rule, Holder, LpPosition } from '../components/RulesPanel'
import type { MarketHolder } from '../types/holders'
import type { Trade } from '../types/trading'
import type { Market } from '../data/marketCatalog'
import { hashMarketId } from '../data/marketCatalog'
import { PROFILE_BY_HANDLE } from '../data/profileRegistry'
import { formatCompactUsd } from './formatCompact'
import { resolveProfileAvatar } from './avatarUrl'
import { formatResolutionDate } from '../data/discoveryMock'
import { buildMarketHolders } from './buildMarketHolders'
import { buildMarketHistory, chartWindowsFromHistory } from './marketHistory'

const chartFromDiscovery = (chart: DataPoint[], now: number): Record<ChartTimeWindow, DataPoint[]> => {
  if (chart.length === 0) return { '1H': [], '1D': [], '1W': [], '1M': [], MAX: [] }
  return chartWindowsFromHistory(chart, now)
}

const generateChartDataByWindow = (
  seed: number,
  anchorYes: number,
  now: number,
  createdAtTimestamp?: number,
  resolutionTimestamp?: number
): Record<ChartTimeWindow, DataPoint[]> => {
  return chartWindowsFromHistory(
    buildMarketHistory({ seed, now, anchorValue: anchorYes, createdAtTimestamp, resolutionTimestamp }),
    now
  )
}

export type MarketViewData = {
  chartDataByWindow: Record<ChartTimeWindow, DataPoint[]>
  rules: Rule[]
  /** @deprecated Prefer holdersYes / holdersNo — kept for LP-adjacent callers. */
  topHolders: Holder[]
  holdersYes: MarketHolder[]
  holdersNo: MarketHolder[]
  lpPositions: LpPosition[]
  recentTrades: Trade[]
  basePrice: number
}

export const buildMarketViewData = (
  market: Market,
  outcomeSide: 'yes' | 'no',
  chartNow: number
): MarketViewData => {
  const seed = Math.abs(hashMarketId(market.id))
  const chartDataByWindow =
    market.chart.length > 0
      ? chartFromDiscovery(market.chart, chartNow)
      : generateChartDataByWindow(seed, market.yesOdds, chartNow, market.createdAtTimestamp, market.resolutionTimestamp)

  const liquidityUsd = market.volume * 0.8 + (outcomeSide === 'yes' ? 6500 : 9500)
  const volume24hUsd = market.volume24h

  const rules: Rule[] = [
    {
      label: 'Outcome',
      value: outcomeSide === 'yes' ? 'YES' : 'NO'
    },
    { label: 'Liquidity', value: formatCompactUsd(liquidityUsd) },
    { label: 'Volume (24h)', value: formatCompactUsd(volume24hUsd) },
    {
      label: 'Resolves',
      value: formatResolutionDate(market.resolutionTimestamp)
    }
  ]

  const outcomeSeed = outcomeSide === 'yes' ? 1 : 2
  const topHolders: Holder[] = Array.from({ length: 5 }, (_, i) => ({
    address: `0x${(outcomeSeed * 100 + seed * 10 + i).toString(16).padStart(3, '0')}...${(outcomeSeed * 200 + seed * 20 + i).toString(16).padStart(4, '0')}`,
    amount: `$${500 - i * 50 + (seed % 100) * 20 + outcomeSeed * 15}k`,
    percentage: `${(5 - i * 0.5 + outcomeSeed * 0.1).toFixed(1)}%`
  }))

  const historyStartMs = chartDataByWindow.MAX[0]?.timestamp
  const holdersYes = buildMarketHolders(seed, 'YES', market.yesOdds, 10, chartNow, historyStartMs)
  const holdersNo = buildMarketHolders(seed, 'NO', market.noOdds, 10, chartNow, historyStartMs)

  const lpProfiles = [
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
  // Markets born from a wager seed their book with the backers whose stakes sat
  // inside the band that bonded it — not anonymous wallets.
  const lpPositions: LpPosition[] = market.promotedFrom
    ? market.promotedFrom.lpOffers.slice(0, 8).map((offer) => ({
        address: `@${offer.handle}`,
        liquidity: formatCompactUsd(offer.stakeUsd),
        share: `${offer.sharePct.toFixed(1)}%`,
        avatar: resolveProfileAvatar(offer.handle, offer.avatar)
      }))
    : Array.from({ length: 5 }, (_, i) => {
        const handle = lpProfiles[(seed + i) % lpProfiles.length]
        return {
          address: `0x${(outcomeSeed * 300 + seed * 30 + i).toString(16).padStart(3, '0')}...${(outcomeSeed * 400 + seed * 40 + i).toString(16).padStart(4, '0')}`,
          liquidity: formatCompactUsd(22_000 + (seed % 50) * 1800 + outcomeSeed * 2400 - i * 3250),
          share: `${(18 - i * 2.4 - (seed % 2) * 0.7 + outcomeSeed * 0.2).toFixed(1)}%`,
          avatar: resolveProfileAvatar(handle)
        }
      })

  const baseYes = market.yesOdds
  const baseNo = market.noOdds
  const profiles = lpProfiles
  const recentTrades: Trade[] = Array.from({ length: 60 }, (_, i) => {
    const t = new Date(Date.now() - i * 950 - ((seed * 19 + i * 7) % 5000))
    const side: 'YES' | 'NO' = (seed + i) % 2 === 0 ? 'YES' : 'NO'
    const handle = profiles[(seed + i) % profiles.length]
    const seedProfile = PROFILE_BY_HANDLE[handle]
    const base = side === 'YES' ? baseYes : baseNo
    return {
      id: `seed-${market.id}-${side}-${i}`,
      time: t.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      timestampMs: t.getTime(),
      price: base + Math.sin(i * 0.12 + seed) * 1.1,
      quantity: Math.floor(4 + Math.abs(Math.sin(i * 0.38 + seed)) * 55 + (i % 5) * 3),
      type: (seed * 3 + i) % 5 === 0 ? 'sell' : 'buy',
      side,
      handle,
      avatar: seedProfile?.avatar
    }
  })

  const base = outcomeSide === 'yes' ? market.yesOdds : market.noOdds

  return {
    chartDataByWindow,
    rules,
    topHolders,
    holdersYes,
    holdersNo,
    lpPositions,
    recentTrades,
    basePrice: base
  }
}
