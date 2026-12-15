import type { DataPoint } from '../types/chart'
import { downsampleDataPoints } from '../charts/data/transformChartData'
import { mulberry32 } from './random'
import { buildMarketHistory } from './marketHistory'

export { seriesToPath } from '../charts/data/transformChartData'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const HIGHLIGHT_MAX_POINTS = 36
const MIN_RANGE = 3.5
/** If path at pin is farther than this (¢) from fill, reshape the hold. */
const PIN_PRICE_TOLERANCE = 4

const hashSeed = (value: string) => {
  let h = 2166136261
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h) >>> 0
}

const nearestIndex = (points: DataPoint[], ms: number) => {
  let best = 0
  let bestDist = Number.POSITIVE_INFINITY
  for (let i = 0; i < points.length; i++) {
    const dist = Math.abs(points[i].timestamp - ms)
    if (dist < bestDist) {
      bestDist = dist
      best = i
    }
  }
  return best
}

const valueRange = (points: DataPoint[]) => {
  if (points.length === 0) return 0
  let min = points[0].value
  let max = points[0].value
  for (const p of points) {
    if (p.value < min) min = p.value
    if (p.value > max) max = p.value
  }
  return max - min
}

/**
 * Soft-snap pin points onto fill prices when already close.
 * Never warps the whole hold — that created staple/spike artifacts.
 */
const ensurePinPrices = (
  series: number[],
  buyIdx: number,
  sellIdx: number,
  entryCents: number,
  exitCents: number
): number[] => {
  if (series.length < 2 || sellIdx <= buyIdx) return series
  const out = series.slice()
  if (Math.abs(out[buyIdx] - entryCents) <= PIN_PRICE_TOLERANCE) {
    out[buyIdx] = entryCents
  }
  if (Math.abs(out[sellIdx] - exitCents) <= PIN_PRICE_TOLERANCE) {
    out[sellIdx] = exitCents
  }
  return out
}

/** Prefer indices whose path values match fills when timestamps miss the tape. */
const pinIndicesForFills = (
  series: number[],
  buyIdx: number,
  sellIdx: number,
  entryCents: number,
  exitCents: number
): { buyIdx: number; sellIdx: number } => {
  if (series.length < 4) return { buyIdx, sellIdx }
  const entryMiss = Math.abs(series[buyIdx] - entryCents)
  const exitMiss = Math.abs(series[sellIdx] - exitCents)
  if (entryMiss <= PIN_PRICE_TOLERANCE && exitMiss <= PIN_PRICE_TOLERANCE && sellIdx > buyIdx) {
    return { buyIdx, sellIdx }
  }

  // Search for a sensible hold on the path that lands near both fills.
  let bestBuy = buyIdx
  let bestSell = sellIdx
  let bestScore = Number.POSITIVE_INFINITY
  const lo = 1
  const hi = series.length - 2
  for (let b = lo; b <= hi - 3; b++) {
    const eMiss = Math.abs(series[b] - entryCents)
    if (eMiss > 14) continue
    for (let s = b + 3; s <= hi; s++) {
      const xMiss = Math.abs(series[s] - exitCents)
      if (xMiss > 14) continue
      const score = eMiss + xMiss + Math.abs(s - b) * 0.02
      if (score < bestScore) {
        bestScore = score
        bestBuy = b
        bestSell = s
      }
    }
  }

  if (bestScore < Number.POSITIVE_INFINITY) {
    return { buyIdx: bestBuy, sellIdx: bestSell }
  }

  // Last resort: inset pins, keep organic path (no reshape).
  return {
    buyIdx: Math.max(1, Math.floor(series.length * 0.22)),
    sellIdx: Math.min(series.length - 2, Math.floor(series.length * 0.78))
  }
}

/** Pick a contiguous slice with the most price movement (organic sparkline). */
const mostInterestingSlice = (points: DataPoint[], targetLen: number) => {
  if (points.length <= targetLen) return points
  let bestStart = 0
  let bestRange = -1
  const step = Math.max(1, Math.floor(targetLen / 6))
  for (let start = 0; start + targetLen <= points.length; start += step) {
    const slice = points.slice(start, start + targetLen)
    const range = valueRange(slice)
    if (range > bestRange) {
      bestRange = range
      bestStart = start
    }
  }
  return points.slice(bestStart, bestStart + targetLen)
}

/** Legacy synthetic path — kept for tape/share fallbacks. */
export const buildTradeSparkline = (buyPrice: number, sellPrice: number, seed: number) => {
  const n = 24
  const buyIdx = 4
  const sellIdx = 18
  const rng = mulberry32(seed)
  const buy = buyPrice * 100
  const sell = sellPrice * 100
  const series: number[] = []
  for (let i = 0; i < n; i++) {
    if (i <= buyIdx) {
      series.push(buy + (rng() - 0.5) * 6)
    } else if (i < sellIdx) {
      const t = (i - buyIdx) / (sellIdx - buyIdx)
      const mid = buy + (sell - buy) * t
      const wave =
        Math.sin(t * Math.PI * (1.6 + (seed % 3) * 0.35)) * (5 + Math.abs(sell - buy) * 0.18) +
        Math.sin(t * Math.PI * 4.2 + seed * 0.01) * 2.4
      series.push(mid + wave + (rng() - 0.5) * 3.5)
    } else {
      series.push(sell + (rng() - 0.5) * 4)
    }
  }
  // Keep path continuous — do not yank endpoints off-curve.
  series[buyIdx] = buy
  series[sellIdx] = sell
  return { series, buyIdx, sellIdx }
}

/** Resolve YES-side market history for a highlight (live chart or seeded history). */
export const resolveHighlightMarketChart = (opts: {
  chart?: DataPoint[]
  marketId?: string
  marketName: string
  yesOdds?: number
  createdAtTimestamp?: number
  resolutionTimestamp?: number
}): DataPoint[] => {
  if (opts.chart && opts.chart.length >= 4) return opts.chart
  const seed = hashSeed(opts.marketId ?? opts.marketName)
  // Stable "now" so regenerating highlights doesn’t invent a new tape each render.
  const now =
    opts.resolutionTimestamp ??
    (opts.createdAtTimestamp != null ? opts.createdAtTimestamp + 14 * 24 * HOUR : 1_700_000_000_000)
  return buildMarketHistory({
    seed,
    now,
    anchorValue: opts.yesOdds,
    createdAtTimestamp: opts.createdAtTimestamp,
    resolutionTimestamp: opts.resolutionTimestamp
  })
}

/**
 * Window a market chart around the hold and mark entry/exit on the real path.
 * Never rewrites series values to fill prices (that caused spike/staple artifacts).
 */
export const buildHighlightTradeSparkline = (opts: {
  chart?: DataPoint[]
  buyPrice: number
  sellPrice: number
  buyMs: number
  sellMs: number
  outcome: 'YES' | 'NO'
  seed: number
  maxPoints?: number
}): { series: number[]; buyIdx: number; sellIdx: number } => {
  const maxPoints = opts.maxPoints ?? HIGHLIGHT_MAX_POINTS
  const raw = opts.chart ?? []
  const entryCents = opts.buyPrice * 100
  const exitCents = opts.sellPrice * 100

  if (raw.length < 4) {
    return buildTradeSparkline(opts.buyPrice, opts.sellPrice, opts.seed)
  }

  const sided: DataPoint[] =
    opts.outcome === 'NO'
      ? raw.map((p) => ({ timestamp: p.timestamp, value: 100 - p.value }))
      : raw

  const buyMs = Math.min(opts.buyMs, opts.sellMs)
  const sellMs = Math.max(opts.buyMs, opts.sellMs)
  const holdSpan = Math.max(sellMs - buyMs, 90 * MINUTE)

  // Grow the hold window until we have enough points + visible movement.
  // Bias the trailing pad so exits near tape-end still get post-exit samples
  // when history exists (keeps the pin inset without synthetic trail).
  let windowed: DataPoint[] = []
  for (const pad of [0.5, 1.2, 2.5, 5, 12]) {
    const from = buyMs - holdSpan * pad
    const to = sellMs + holdSpan * pad * 1.15
    windowed = sided.filter((p) => p.timestamp >= from && p.timestamp <= to)
    if (windowed.length >= maxPoints && valueRange(windowed) >= MIN_RANGE) break
  }

  // Timestamps far from live history → densest recent tape, then pick a lively slice.
  if (windowed.length < 8 || valueRange(windowed) < MIN_RANGE) {
    const dense = sided.filter((p) => p.timestamp >= Date.now() - 36 * HOUR)
    const pool = dense.length >= maxPoints ? dense : sided
    windowed = mostInterestingSlice(pool, Math.min(pool.length, Math.max(maxPoints * 3, 72)))
  }

  if (windowed.length < 4) {
    return buildTradeSparkline(opts.buyPrice, opts.sellPrice, opts.seed)
  }

  const down = downsampleDataPoints(windowed, maxPoints)
  let series = down.map((p) => p.value)

  let buyIdx = nearestIndex(down, buyMs)
  let sellIdx = nearestIndex(down, sellMs)

  if (sellIdx <= buyIdx || Math.abs(sellIdx - buyIdx) < 3) {
    const pinned = pinIndicesForFills(series, buyIdx, sellIdx, entryCents, exitCents)
    buyIdx = pinned.buyIdx
    sellIdx = pinned.sellIdx
  } else {
    // Time-based pins may sit far from fill prices — prefer path prints near fills.
    const entryMiss = Math.abs(series[buyIdx] - entryCents)
    const exitMiss = Math.abs(series[sellIdx] - exitCents)
    if (entryMiss > PIN_PRICE_TOLERANCE || exitMiss > PIN_PRICE_TOLERANCE) {
      const pinned = pinIndicesForFills(series, buyIdx, sellIdx, entryCents, exitCents)
      buyIdx = pinned.buyIdx
      sellIdx = pinned.sellIdx
    }
  }

  // Keep lead/trail so the hold has shape; pin X slots are fixed in the chart
  // renderer (TRADE_PIN_LAYOUT), so edge-glued indices no longer matter for layout.
  if (series.length >= 8 && sellIdx > buyIdx) {
    const holdLen = sellIdx - buyIdx
    const lead = Math.max(2, Math.round(holdLen * 0.28))
    const trail = Math.max(2, Math.round(holdLen * 0.28))
    const start = Math.max(0, buyIdx - lead)
    const end = Math.min(series.length - 1, sellIdx + trail)
    series = series.slice(start, end + 1)
    buyIdx = buyIdx - start
    sellIdx = sellIdx - start
  }

  series = ensurePinPrices(series, buyIdx, sellIdx, entryCents, exitCents)

  // Guard against any stray/NaN/out-of-range index reaching the chart — a bad index here
  // used to fall through to a "off the right edge of the card" default for the exit pin.
  const lastIdx = series.length - 1
  buyIdx = Number.isFinite(buyIdx) ? Math.max(0, Math.min(lastIdx, Math.round(buyIdx))) : 0
  sellIdx = Number.isFinite(sellIdx) ? Math.max(0, Math.min(lastIdx, Math.round(sellIdx))) : lastIdx
  if (sellIdx <= buyIdx && lastIdx > 0) {
    sellIdx = Math.min(lastIdx, buyIdx + 1)
  }

  return { series, buyIdx, sellIdx }
}

/**
 * Celebration card: same path as the podium sparkline so click vs swipe match.
 */
export const buildCelebrationTradeSparkline = (opts: {
  chart?: DataPoint[]
  buyPrice: number
  sellPrice: number
  buyMs: number
  sellMs: number
  outcome: 'YES' | 'NO'
  seed: number
}): { series: number[]; buyIdx: number; sellIdx: number; peakValue: number } => {
  const entryCents = opts.buyPrice * 100
  const exitCents = opts.sellPrice * 100
  const base = buildHighlightTradeSparkline({ ...opts, maxPoints: 36 })

  const hold = base.series.slice(
    Math.min(base.buyIdx, base.sellIdx),
    Math.max(base.buyIdx, base.sellIdx) + 1
  )
  const softCap =
    Math.max(entryCents, exitCents) + Math.max(18, Math.abs(exitCents - entryCents) * 2.5)
  let peak = Math.max(entryCents, exitCents)
  for (const v of hold) {
    if (Number.isFinite(v) && v <= softCap && v > peak) peak = v
  }

  return {
    series: base.series,
    buyIdx: base.buyIdx,
    sellIdx: base.sellIdx,
    peakValue: peak
  }
}
