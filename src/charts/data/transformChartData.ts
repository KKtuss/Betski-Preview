import type { ChartTimeWindow, DataPoint } from '../../types/chart'
import { clamp } from '../../utils/math'
import { chartTheme, trendFromValues } from '../theme/chartTheme'
import type { ChartSeriesPaths, ChartViewport, SparklinePaths } from './types'

export const DEFAULT_CHART_PADDING = chartTheme.padding

export const computeViewport = (
  width: number,
  height: number,
  padding: { left: number; right: number; top: number; bottom: number } = DEFAULT_CHART_PADDING
): ChartViewport => ({
  width,
  height,
  paddingLeft: padding.left,
  paddingRight: padding.right,
  paddingTop: padding.top,
  paddingBottom: padding.bottom,
  plotWidth: Math.max(0, width - padding.left - padding.right),
  plotHeight: Math.max(0, height - padding.top - padding.bottom)
})

export const downsampleDataPoints = (data: DataPoint[], maxPoints: number = chartTheme.sparkline.maxPoints) => {
  if (data.length <= maxPoints) return data
  return Array.from({ length: maxPoints }, (_, i) =>
    data[Math.round((i / (maxPoints - 1)) * (data.length - 1))]
  )
}

export const downsampleValues = (values: number[], maxPoints: number = chartTheme.sparkline.maxPoints) => {
  if (values.length <= maxPoints) return values
  return Array.from({ length: maxPoints }, (_, i) =>
    values[Math.round((i / (maxPoints - 1)) * (values.length - 1))]
  )
}

export const getXAxisTickCount = (timeWindow: ChartTimeWindow, plotWidth: number) => {
  const roomyCount = timeWindow === '1D' ? 6 : 5
  const compactCount = timeWindow === '1D' ? 5 : 4
  return plotWidth < 420 ? compactCount : roomyCount
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad2 = (n: number) => n.toString().padStart(2, '0')
const hhmm = (date: Date) => `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
const dayMonth = (date: Date) => `${pad2(date.getDate())} ${MONTHS_SHORT[date.getMonth()]}`

/** Axis + hover share this so a tick and the tooltip at that X show the same time. */
export const formatXAxisTick = (timestamp: number, timeWindow: ChartTimeWindow) => {
  const date = new Date(timestamp)
  if (timeWindow === '1H' || timeWindow === '1D') return hhmm(date)
  return dayMonth(date)
}

/** Hover can add clock time on longer windows; the date still matches the axis. */
export const formatChartHoverTime = (timestamp: number, timeWindow: ChartTimeWindow) => {
  const date = new Date(timestamp)
  if (timeWindow === '1H' || timeWindow === '1D') return hhmm(date)
  return `${dayMonth(date)} ${hhmm(date)}`
}

const snapTime = (timestamp: number, timeWindow: ChartTimeWindow) => {
  const date = new Date(timestamp)
  if (timeWindow === '1H') {
    date.setSeconds(0, 0)
    date.setMinutes(Math.round(date.getMinutes() / 5) * 5)
    return date.getTime()
  }
  if (timeWindow === '1D') {
    date.setMinutes(0, 0, 0)
    return date.getTime()
  }
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export const buildTimeAxisTicks = (
  start: number,
  end: number,
  timeWindow: ChartTimeWindow,
  plotWidth: number
) => {
  const count = Math.max(2, getXAxisTickCount(timeWindow, plotWidth))
  const span = Math.max(1, end - start)
  const edgePad = span * 0.08
  const timestamps = [start]
  for (let i = 1; i < count - 1; i++) {
    const raw = start + (span * i) / (count - 1)
    const snapped = snapTime(raw, timeWindow)
    const inRange = snapped > start + edgePad && snapped < end - edgePad
    timestamps.push(inRange ? snapped : raw)
  }
  timestamps.push(end)

  const ticks: { timestamp: number; label: string }[] = []
  const seen = new Set<string>()
  for (const timestamp of timestamps) {
    const label = formatXAxisTick(timestamp, timeWindow)
    if (seen.has(label)) continue
    seen.add(label)
    ticks.push({ timestamp, label })
  }
  return ticks
}

const NICE_PERCENT_STEPS = [0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100]

/** Y domain from the visible series — padded, clamped to 0–100%. */
export const seriesValueDomain = (data: DataPoint[]): { minY: number; maxY: number } => {
  if (data.length === 0) return { minY: 0, maxY: 100 }
  let lo = data[0].value
  let hi = data[0].value
  for (let i = 1; i < data.length; i++) {
    const v = data[i].value
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  const span = Math.max(1, hi - lo)
  const pad = Math.max(span * 0.12, 0.2)
  let minY = lo - pad
  let maxY = hi + pad
  minY = clamp(minY, 0, 100)
  maxY = clamp(maxY, 0, 100)
  if (maxY - minY < 1) {
    minY = clamp(minY - 2, 0, 100)
    maxY = clamp(maxY + 2, 0, 100)
  }
  return { minY, maxY }
}

const nicePercentStep = (range: number, targetTicks: number) => {
  const rough = range / Math.max(1, targetTicks - 1)
  for (const step of NICE_PERCENT_STEPS) {
    if (step >= rough * 0.85) return step
  }
  return NICE_PERCENT_STEPS[NICE_PERCENT_STEPS.length - 1]
}

const roundTick = (value: number) => Math.round(value * 10) / 10

/** Even percent ticks that fit `[minY, maxY]` — always at least 4 rows. */
export const percentScaleTicks = (minY: number, maxY: number, plotHeight: number) => {
  const target = plotHeight < 70 ? 4 : 5
  const range = Math.max(0.5, maxY - minY)
  let step = nicePercentStep(range, target)
  const build = (s: number) => {
    const start = Math.floor((minY + 1e-9) / s) * s
    const end = Math.ceil((maxY - 1e-9) / s) * s
    const ticks: number[] = []
    for (let v = start; v <= end + 1e-6; v += s) ticks.push(roundTick(v))
    return ticks
  }
  let ticks = build(step)
  const stepIdx = NICE_PERCENT_STEPS.indexOf(step)
  let i = stepIdx
  while (ticks.length < 4 && i > 0) {
    i -= 1
    step = NICE_PERCENT_STEPS[i]
    ticks = build(step)
  }
  if (ticks.length < 2) return [roundTick(minY), roundTick(maxY)]
  return ticks
}

/** Padded data domain snapped to the tick rows actually drawn. */
export const seriesAxisScale = (data: DataPoint[], plotHeight: number) => {
  const padded = seriesValueDomain(data)
  const ticks = percentScaleTicks(padded.minY, padded.maxY, plotHeight)
  return {
    minY: ticks[0],
    maxY: ticks[ticks.length - 1],
    ticks
  }
}

export const formatPercentTick = (value: number) =>
  Math.abs(value - Math.round(value)) < 1e-6 ? `${Math.round(value)}%` : `${value.toFixed(1)}%`

export const seriesToPath = (
  series: number[],
  width: number,
  height: number,
  padding: number,
  minY: number,
  maxY: number,
  padX = padding,
  padY = padding
) => {
  if (series.length < 2) return ''
  const w = width - padX * 2
  const h = height - padY * 2
  const toX = (i: number) => padX + (i / (series.length - 1)) * w
  const range = Math.max(1, maxY - minY)
  const toY = (v: number) => padY + (1 - (v - minY) / range) * h
  let d = `M ${toX(0)} ${toY(series[0])}`
  for (let i = 1; i < series.length; i++) {
    d += ` L ${toX(i)} ${toY(series[i])}`
  }
  return d
}

const mapPoints = (
  count: number,
  viewport: ChartViewport,
  valueAt: (index: number) => number,
  minY: number,
  maxY: number,
  xAt?: (index: number) => number
) => {
  const { paddingLeft, paddingTop, plotWidth, plotHeight } = viewport
  const range = Math.max(1e-9, maxY - minY)
  return Array.from({ length: count }, (_, i) => {
    const x = xAt ? xAt(i) : paddingLeft + (i / Math.max(1, count - 1)) * plotWidth
    const normalized = (valueAt(i) - minY) / range
    const y = paddingTop + plotHeight - normalized * plotHeight
    return { x, y, index: i }
  })
}

export const buildLinePath = (
  points: { x: number; y: number }[],
  style: 'smooth' | 'step' = 'smooth'
) => {
  if (points.length === 0) return ''
  if (style === 'step') {
    let path = `M ${points[0].x},${points[0].y}`
    for (let i = 1; i < points.length; i++) {
      path += ` L ${points[i].x},${points[i - 1].y} L ${points[i].x},${points[i].y}`
    }
    return path
  }
  let path = `M ${points[0].x},${points[0].y}`
  for (let i = 1; i < points.length; i++) {
    path += ` L ${points[i].x},${points[i].y}`
  }
  return path
}

export const buildAreaPath = (
  linePath: string,
  viewport: ChartViewport
) => {
  if (!linePath) return ''
  const bottom = viewport.paddingTop + viewport.plotHeight
  const right = viewport.paddingLeft + viewport.plotWidth
  return `${linePath} L ${right},${bottom} L ${viewport.paddingLeft},${bottom} Z`
}

export const buildMarketSeriesPaths = (
  data: DataPoint[],
  viewport: ChartViewport,
  yMin = 0,
  yMax = 100,
  timeDomain?: { start: number; end: number }
): ChartSeriesPaths => {
  if (data.length === 0 || viewport.plotWidth <= 0 || viewport.plotHeight <= 0) {
    return { linePath: '', areaPath: '', points: [] }
  }
  const t0 = timeDomain?.start ?? data[0].timestamp
  const t1 = timeDomain?.end ?? data[data.length - 1].timestamp
  const tSpan = Math.max(1, t1 - t0)
  const points = mapPoints(
    data.length,
    viewport,
    (i) => data[i].value,
    yMin,
    yMax,
    (i) => viewport.paddingLeft + ((data[i].timestamp - t0) / tSpan) * viewport.plotWidth
  )
  const linePath = buildLinePath(points, 'step')
  return {
    linePath,
    areaPath: buildAreaPath(linePath, viewport),
    points
  }
}

/**
 * Fixed card slots for trade entry/exit pins + price labels.
 * The sparkline X-axis is warped so buy/sell land here on every card.
 */
export const TRADE_PIN_LAYOUT = {
  entryFrac: 0.2,
  exitFrac: 0.8
} as const

/** Piecewise X: lead → entry slot, hold → exit slot, trail → right edge. */
export const tradePinSlotX = (
  index: number,
  count: number,
  buyIdx: number,
  sellIdx: number,
  paddingX: number,
  chartW: number,
  entryFrac: number = TRADE_PIN_LAYOUT.entryFrac,
  exitFrac: number = TRADE_PIN_LAYOUT.exitFrac
) => {
  const last = Math.max(1, count - 1)
  const buy = Math.max(0, Math.min(last, Math.round(buyIdx)))
  const sell = Math.max(buy, Math.min(last, Math.round(sellIdx)))
  const xAt = (frac: number) => paddingX + frac * chartW

  if (index <= buy) {
    if (buy === 0) return xAt(entryFrac)
    return xAt((index / buy) * entryFrac)
  }
  if (index <= sell) {
    if (sell === buy) return xAt(exitFrac)
    const t = (index - buy) / (sell - buy)
    return xAt(entryFrac + t * (exitFrac - entryFrac))
  }
  const trail = last - sell
  if (trail <= 0) return xAt(exitFrac)
  const t = (index - sell) / trail
  return xAt(exitFrac + t * (1 - exitFrac))
}

export const buildSparklineFromValues = (
  values: number[],
  viewBoxWidth: number,
  viewBoxHeight: number,
  options?: {
    paddingX?: number
    paddingY?: number
    paddingTop?: number
    paddingBottom?: number
    valueMin?: number
    valueMax?: number
    clampValues?: boolean
    /** Where the area fill closes. Defaults to viewBox bottom. */
    areaBottomY?: number
    /**
     * Warp X so buy/sell sit on fixed card slots (entryFrac / exitFrac).
     * Skips downsampling so pin indices stay valid.
     */
    pinSlots?: {
      buyIdx: number
      sellIdx: number
      entryFrac?: number
      exitFrac?: number
    }
  }
): SparklinePaths => {
  const paddingX = options?.paddingX ?? 1
  const paddingY = options?.paddingY ?? 0
  const paddingTop = options?.paddingTop ?? paddingY
  const paddingBottom = options?.paddingBottom ?? paddingY
  if (values.length < 2) {
    return { linePath: '', areaPath: '', points: [], color: chartTheme.neutral, isPositive: true }
  }

  // Pin slots need stable indices — never downsample when warping X.
  const plotted = options?.pinSlots ? values : downsampleValues(values)
  const rawValues = plotted.map((v) => (options?.clampValues ? clamp(v, 1, 99) : v))
  const minValue = options?.valueMin ?? Math.min(...rawValues)
  const maxValue = options?.valueMax ?? Math.max(...rawValues)
  const range = Math.max(4, maxValue - minValue)
  const paddedMin = options?.clampValues ? clamp(minValue - range * 0.18, 1, 99) : minValue - range * 0.18
  const paddedMax = options?.clampValues ? clamp(maxValue + range * 0.18, 1, 99) : maxValue + range * 0.18
  const paddedRange = Math.max(1, paddedMax - paddedMin)
  const chartW = viewBoxWidth - paddingX * 2
  const chartH = viewBoxHeight - paddingTop - paddingBottom
  const entryFrac = options?.pinSlots?.entryFrac ?? TRADE_PIN_LAYOUT.entryFrac
  const exitFrac = options?.pinSlots?.exitFrac ?? TRADE_PIN_LAYOUT.exitFrac

  const points = plotted.map((value, i) => ({
    x: options?.pinSlots
      ? tradePinSlotX(
          i,
          plotted.length,
          options.pinSlots.buyIdx,
          options.pinSlots.sellIdx,
          paddingX,
          chartW,
          entryFrac,
          exitFrac
        )
      : paddingX + (i / Math.max(1, plotted.length - 1)) * chartW,
    y: paddingTop + chartH - ((value - paddedMin) / paddedRange) * chartH,
    index: i
  }))

  const linePath = buildLinePath(points, 'smooth')
  const bottomY = options?.areaBottomY ?? viewBoxHeight
  const areaPath = linePath
    ? `${linePath} L ${viewBoxWidth - paddingX},${bottomY} L ${paddingX},${bottomY} Z`
    : ''

  const isPositive = values[values.length - 1] - values[0] >= 0
  return {
    linePath,
    areaPath,
    points,
    color: trendFromValues(values[0], values[values.length - 1]),
    isPositive
  }
}

export const buildSparklineFromDataPoints = (
  data: DataPoint[],
  viewBoxWidth: number,
  viewBoxHeight: number
) => {
  const values = downsampleDataPoints(data).map((p) => clamp(p.value, 1, 99))
  return buildSparklineFromValues(values, viewBoxWidth, viewBoxHeight, { clampValues: true })
}

export const nearestPointIndex = (
  mouseX: number,
  viewport: ChartViewport,
  pointCount: number
) => {
  if (pointCount <= 1 || viewport.plotWidth <= 0) return 0
  const ratio = (mouseX - viewport.paddingLeft) / viewport.plotWidth
  return Math.max(0, Math.min(pointCount - 1, Math.round(ratio * (pointCount - 1))))
}

/** Closest plotted point by screen X — use this when X is time-mapped, not index-uniform. */
export const nearestPointByX = (
  mouseX: number,
  points: { x: number }[]
) => {
  if (points.length === 0) return 0
  let best = 0
  let bestDist = Number.POSITIVE_INFINITY
  for (let i = 0; i < points.length; i++) {
    const dist = Math.abs(points[i].x - mouseX)
    if (dist < bestDist) {
      bestDist = dist
      best = i
    }
  }
  return best
}

export const nearestTimestampIndex = (points: { timestamp: number }[], ms: number) => {
  if (points.length === 0) return 0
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

export const resolveChartDataState = <T,>(
  loading: boolean,
  error: string | null,
  data: T | null | undefined,
  isEmpty: (data: T) => boolean,
  emptyReason?: string
) => {
  if (loading) return { status: 'loading' } as const
  if (error) return { status: 'error', message: error } as const
  if (data == null || isEmpty(data)) return { status: 'empty', reason: emptyReason } as const
  return { status: 'success', data } as const
}
