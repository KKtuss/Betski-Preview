import type { OpenBet } from '../types/discovery'
import type { DataPoint } from '../types/chart'
import type { Wager } from '../types/discovery'
import type { Market } from '../data/marketCatalog'
import { clamp } from './math'
import { getPromotionBand } from './wagerPromotion'

/** Heaviest tier inside the band that bonds — market open price. */
export const winningOddsFromBets = (bets: OpenBet[]): number => {
  if (bets.length === 0) return 50
  return getPromotionBand(bets).peakOdds
}

/**
 * Newborn market tape: lives at the open. No long prehistory — the market
 * simply starts here (flat / tiny noise around open odds).
 */
export const buildNewbornMarketSeries = (opts: {
  openOdds: number
  points?: number
  now?: number
}): DataPoint[] => {
  const n = Math.max(4, opts.points ?? 8)
  const now = opts.now ?? Date.now()
  const open = clamp(opts.openOdds, 2, 98)
  const span = 20 * 60 * 1000
  return Array.from({ length: n }, (_, i) => {
    const t = i / Math.max(1, n - 1)
    // Hairline noise so the step chart isn't a dead flat SVG artifact.
    const wobble = i === 0 ? 0 : ((i % 3) - 1) * 0.25
    return {
      timestamp: now - span + t * span,
      value: Math.round((open + wobble) * 2) / 2
    }
  }).map((p, i, arr) => (i === 0 || i === arr.length - 1 ? { ...p, value: open } : p))
}

/**
 * Demo liquidity: a tight 42-46¢ band that is about to bond, plus scattered
 * money elsewhere that never counts toward the threshold.
 */
export const DEMO_WAGER_OPEN_BETS: OpenBet[] = [
  { yesOdds: 22, volume: 420 },
  { yesOdds: 31, volume: 610 },
  { yesOdds: 38, volume: 540 },
  { yesOdds: 42, volume: 1500 },
  { yesOdds: 43, volume: 700 },
  { yesOdds: 44, volume: 500 },
  { yesOdds: 45, volume: 380 },
  { yesOdds: 46, volume: 1700 },
  { yesOdds: 58, volume: 980 },
  { yesOdds: 71, volume: 860 },
  { yesOdds: 79, volume: 510 }
]

export const DEMO_PROMOTION_THRESHOLD = 5000
/** Band volume just short of bonding — the bar measures the band, not the book. */
export const DEMO_POOL_NEAR = 4780

const DEMO_QUESTION = 'Will this clip clear 2M views before Friday?'
const DEMO_RESOLUTION = Date.now() + 4 * 24 * 60 * 60 * 1000

export const buildDemoWager = (pool: number): Wager => ({
  id: 'preview-wager-demo',
  name: DEMO_QUESTION,
  question: DEMO_QUESTION,
  openBets: DEMO_WAGER_OPEN_BETS,
  pool,
  promotionThreshold: DEMO_PROMOTION_THRESHOLD,
  createdAtTimestamp: Date.now() - 2 * 24 * 60 * 60 * 1000,
  resolutionTimestamp: DEMO_RESOLUTION,
  resolutionDateLabel: 'Fri',
  timeLeftLabel: '3d 14h',
  previews: [
    {
      id: 'preview-wager-vid-1',
      thumbnailUrl: '/Stems/BetskiPEFFPEE.png',
      volume: 240
    }
  ],
  friendBuys: [],
  creatorHandle: 'BenBetski',
  virality: { metrics: ['views'], start: 1_000_000, goal: 2_000_000 }
})

export const buildDemoMarket = (openOdds: number): Market => {
  const chart = buildNewbornMarketSeries({ openOdds })
  return {
    id: 'preview-wager-demo',
    type: 'batch',
    name: DEMO_QUESTION,
    question: DEMO_QUESTION,
    yesOdds: openOdds,
    noOdds: 100 - openOdds,
    chart,
    previews: [
      {
        id: 'preview-wager-vid-1',
        thumbnailUrl: '/Stems/BetskiPEFFPEE.png',
        volume: 240
      }
    ],
    volume: DEMO_PROMOTION_THRESHOLD,
    volume24h: Math.round(DEMO_PROMOTION_THRESHOLD * 0.2),
    holders: 12,
    resolutionTimestamp: DEMO_RESOLUTION,
    createdAtTimestamp: Date.now(),
    resolutionDateLabel: 'Fri',
    timeLeftLabel: '3d 14h',
    creatorHandle: 'BenBetski',
    virality: { metrics: ['views'], start: 1_000_000, goal: 2_000_000 }
  }
}
