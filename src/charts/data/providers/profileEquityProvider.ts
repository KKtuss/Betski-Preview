import type { ProfileTimeWindow } from '../../../data/profileConstants'
import type { ProfileTrade } from '../../../data/profileMock'
import { seriesToPath } from '../transformChartData'
import type {
  ChartProviderResult,
  ProfileEquityChartData,
  ProfileEquityFocus,
  ProfileEquitySelection
} from '../types'

const isWagerTrade = (trade: ProfileTrade) => (trade.marketId ?? '').startsWith('wager-')

const lpContrib = (t: ProfileTrade) => Math.round(t.sizeUsd * 0.18 - 14 + Math.sin(t.price * 10) * 4)
const mcContrib = (t: ProfileTrade) => Math.round(t.sizeUsd * 0.06 - 6 + Math.cos(t.price * 12) * 3)

const pickActiveSeries = (
  focus: ProfileEquityFocus,
  tradingSeries: number[],
  lpSeries: number[],
  marketSeries: number[],
  combinedSeries: number[]
): number[] => {
  switch (focus) {
    case 'trading':
      return tradingSeries
    case 'lp':
      return lpSeries
    case 'mc':
      return marketSeries
    case 'combined':
    default:
      return combinedSeries
  }
}

/** Close the line path against the zero axis (y0), matching highlight sparkline fills. */
const seriesToZeroAreaPath = (
  series: number[],
  width: number,
  height: number,
  padX: number,
  padY: number,
  minY: number,
  maxY: number,
  y0: number
): string => {
  const line = seriesToPath(series, width, height, padY, minY, maxY, padX, padY)
  if (!line || series.length < 2) return ''
  const innerW = width - padX * 2
  const toX = (i: number) => padX + (i / (series.length - 1)) * innerW
  return `${line} L ${toX(series.length - 1)} ${y0} L ${toX(0)} ${y0} Z`
}

export const buildProfileEquityChartData = (
  trades: ProfileTrade[],
  profileTimeWindow: ProfileTimeWindow,
  width = 320,
  height = 170,
  paddingY = 8,
  focus: ProfileEquityFocus = 'combined',
  paddingX = 0,
  lpMarks: { timestampMs: number; pnlUsd: number }[] = [],
  selection?: ProfileEquitySelection
): ProfileEquityChartData => {
  const now = Date.now()
  const DAY_MS = 24 * 60 * 60 * 1000
  const allSorted = [...trades].sort((a, b) => a.timestampMs - b.timestampMs)
  const lpSorted = [...lpMarks].sort((a, b) => a.timestampMs - b.timestampMs)
  const useLpMarks = lpSorted.length > 0

  const cumAt = (upToMs: number) => {
    let pool = 0
    let wager = 0
    let l = 0
    let m = 0
    for (const trade of allSorted) {
      if (trade.timestampMs > upToMs) break
      if (isWagerTrade(trade)) wager += trade.pnlUsd
      else pool += trade.pnlUsd
      if (!useLpMarks) l += lpContrib(trade)
      m += mcContrib(trade)
    }
    if (useLpMarks) {
      for (const mark of lpSorted) {
        if (mark.timestampMs > upToMs) break
        l += mark.pnlUsd
      }
    }
    return [pool, wager, l, m] as const
  }

  let poolSeries: number[]
  let wagerSeries: number[]
  let tradingSeries: number[]
  let lpSeries: number[]
  let marketSeries: number[]
  let timestamps: number[]
  let labels: string[]

  const formatSampleLabel = (ms: number) => {
    const d = new Date(ms)
    if (profileTimeWindow === '1d') {
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    }
    if (profileTimeWindow === 'max') {
      return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    }
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }

  /** Sample evenly across a window, then rebase so the first point is 0 (period PnL). */
  const buildWindowSeries = (startMs: number, endMs: number, sampleCount: number) => {
    const span = Math.max(1, endMs - startMs)
    const count = Math.max(2, sampleCount)
    const even = Array.from({ length: count }, (_, i) => startMs + (span * i) / (count - 1))
    // Anchor samples on trades inside the window so steps land on real fills.
    const tradeMs = allSorted
      .map((t) => t.timestampMs)
      .filter((ms) => ms >= startMs && ms <= endMs)
    const ts = [...new Set([...even, ...tradeMs])].sort((a, b) => a - b)
    const [pBase, wBase, lBase, mBase] = cumAt(startMs)
    const pool: number[] = []
    const wager: number[] = []
    const lp: number[] = []
    const market: number[] = []
    for (const ms of ts) {
      const [p, w, l, mVal] = cumAt(ms)
      pool.push(p - pBase)
      wager.push(w - wBase)
      lp.push(l - lBase)
      market.push(mVal - mBase)
    }
    return {
      timestamps: ts,
      labels: ts.map(formatSampleLabel),
      poolSeries: pool,
      wagerSeries: wager,
      tradingSeries: pool.map((value, i) => value + wager[i]),
      lpSeries: lp,
      marketSeries: market
    }
  }

  if (profileTimeWindow === '1d') {
    ;({ timestamps, labels, poolSeries, wagerSeries, tradingSeries, lpSeries, marketSeries } =
      buildWindowSeries(now - DAY_MS, now, 49))
  } else if (profileTimeWindow === '7d') {
    ;({ timestamps, labels, poolSeries, wagerSeries, tradingSeries, lpSeries, marketSeries } =
      buildWindowSeries(now - 7 * DAY_MS, now, 57))
  } else if (profileTimeWindow === '30d') {
    ;({ timestamps, labels, poolSeries, wagerSeries, tradingSeries, lpSeries, marketSeries } =
      buildWindowSeries(now - 30 * DAY_MS, now, 61))
  } else {
    poolSeries = [0]
    wagerSeries = [0]
    tradingSeries = [0]
    lpSeries = [0]
    marketSeries = [0]
    timestamps = [allSorted[0]?.timestampMs ?? now]
    labels = [formatSampleLabel(timestamps[0])]
    let rp = 0
    let rw = 0
    let rl = 0
    let rm = 0
    for (const trade of allSorted) {
      if (isWagerTrade(trade)) rw += trade.pnlUsd
      else rp += trade.pnlUsd
      rl += lpContrib(trade)
      rm += mcContrib(trade)
      poolSeries.push(rp)
      wagerSeries.push(rw)
      tradingSeries.push(rp + rw)
      lpSeries.push(rl)
      marketSeries.push(rm)
      timestamps.push(trade.timestampMs)
      labels.push(formatSampleLabel(trade.timestampMs))
    }
  }

  const combinedSeries = tradingSeries.map((t, i) => t + lpSeries[i] + marketSeries[i])
  const activeSeries = selection
    ? poolSeries.map((pool, i) => {
        let value = 0
        if (selection.pool) value += pool
        if (selection.wager) value += wagerSeries[i]
        if (selection.lp) value += lpSeries[i]
        return value
      })
    : pickActiveSeries(focus, tradingSeries, lpSeries, marketSeries, combinedSeries)

  const min = activeSeries.length ? Math.min(...activeSeries) : 0
  const max = activeSeries.length ? Math.max(...activeSeries) : 0
  // Windowed charts are rebased to 0 — always include the zero axis in the domain.
  const domainMin = profileTimeWindow === 'max' ? min : Math.min(0, min)
  const domainMax = profileTimeWindow === 'max' ? max : Math.max(0, max)
  const flat = Math.abs(domainMax - domainMin) < 1e-6
  const pad = flat ? Math.max(20, Math.abs(domainMax) * 0.08 + 20) : Math.max(20, (domainMax - domainMin) * 0.12)
  const minY = domainMin - pad
  const maxY = domainMax + pad
  const y0raw = paddingY + (1 - (0 - minY) / Math.max(1, maxY - minY)) * (height - paddingY * 2)

  const pathArgs = [width, height, paddingY, minY, maxY, paddingX, paddingY] as const
  const tradingPath = seriesToPath(tradingSeries, ...pathArgs)
  const lpPath = seriesToPath(lpSeries, ...pathArgs)
  const marketPath = seriesToPath(marketSeries, ...pathArgs)
  const combinedPath = seriesToPath(combinedSeries, ...pathArgs)
  const y0 = Math.max(paddingY, Math.min(height - paddingY, y0raw))
  const activePath = selection
    ? seriesToPath(activeSeries, ...pathArgs)
    : focus === 'trading'
      ? tradingPath
      : focus === 'lp'
        ? lpPath
        : focus === 'mc'
          ? marketPath
          : combinedPath
  // Flat / empty windows: keep the stroke, skip the fill so it doesn't become a solid block.
  const activeArea = flat
    ? ''
    : seriesToZeroAreaPath(activeSeries, width, height, paddingX, paddingY, minY, maxY, y0)

  return {
    width,
    height,
    padding: paddingY,
    paddingX,
    minY,
    maxY,
    y0,
    focus,
    tradingSeries,
    poolSeries,
    wagerSeries,
    lpSeries,
    marketSeries,
    combinedSeries,
    activeSeries,
    timestamps,
    labels,
    paths: {
      trading: tradingPath,
      lp: lpPath,
      marketCreating: marketPath,
      combined: combinedPath,
      active: activePath,
      activeArea
    }
  }
}

export const createProfileEquityProvider = (
  trades: ProfileTrade[] | undefined,
  profileTimeWindow: ProfileTimeWindow,
  loading = false,
  error: string | null = null
): (() => ChartProviderResult<ProfileEquityChartData>) => {
  return () => {
    if (loading) return { status: 'loading' }
    if (error) return { status: 'error', message: error }
    if (!trades) return { status: 'empty', reason: 'No trade history' }
    const data = buildProfileEquityChartData(trades, profileTimeWindow)
    if (data.tradingSeries.length < 2 && trades.length === 0) {
      return { status: 'empty', reason: 'No PnL data yet' }
    }
    return { status: 'success', data }
  }
}
