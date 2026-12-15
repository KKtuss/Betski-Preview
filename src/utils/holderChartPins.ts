import { nearestTimestampIndex } from '../charts/data/transformChartData'
import type { ChartSeriesPaths, ChartViewport } from '../charts/data/types'
import type { ChartTimeWindow, DataPoint } from '../types/chart'
import type { MarketHolder } from '../types/holders'

export type ChartHolderPin = {
  id: string
  kind: 'entry' | 'exit'
  x: number
  y: number
  cents: number
  sizeUsd: number
  shiftX: number
  stemH: number
  flipDown: boolean
}

const COL_W = 34
const LABEL_H = 36
const MIN_STEM = 10
const EDGE_PAD = 16
const TOP_PAD = 4
/** Pins closer than this (same side of the line) share a horizontal pack. */
const CLUSTER_X = 38

/** Fill span occupies this fraction of the zoomed plot (rest is side padding). */
const FOCUS_VIEW_FRAC = 0.66
const FOCUS_MIN_MS = 30 * 60_000
const FOCUS_PAD_MS = 8 * 60_000
const FOCUS_ABORT = 0.85

const labelHalf = COL_W / 2

/** Price in the top half of the plot → bubble below the line; bottom half → above. */
const shouldFlipDown = (pinY: number, viewport: ChartViewport) =>
  pinY < viewport.paddingTop + viewport.plotHeight * 0.5

const maxStem = (pin: ChartHolderPin, height: number) => {
  if (pin.flipDown) return Math.max(MIN_STEM, height - pin.y - TOP_PAD - LABEL_H)
  return Math.max(MIN_STEM, pin.y - TOP_PAD - LABEL_H)
}

const clusterSameSide = (sorted: ChartHolderPin[]): ChartHolderPin[][] => {
  const clusters: ChartHolderPin[][] = []
  for (const pin of sorted) {
    const last = clusters[clusters.length - 1]
    const prev = last?.[last.length - 1]
    if (prev && prev.flipDown === pin.flipDown && pin.x - prev.x < CLUSTER_X) {
      last.push(pin)
    } else {
      clusters.push([pin])
    }
  }
  return clusters
}

/** Spread a same-side cluster horizontally; labels share one row just off the cluster. */
const layoutCluster = (cluster: ChartHolderPin[], viewport: ChartViewport): ChartHolderPin[] => {
  const n = cluster.length
  const minEdge = viewport.paddingLeft + EDGE_PAD
  const maxEdge = viewport.width - EDGE_PAD
  const flipDown = cluster[0].flipDown
  const rowAnchor = flipDown
    ? Math.max(...cluster.map((pin) => pin.y)) + MIN_STEM
    : Math.min(...cluster.map((pin) => pin.y)) - MIN_STEM

  const place = (pin: ChartHolderPin, lx: number): ChartHolderPin => {
    const stemH = Math.min(
      maxStem(pin, viewport.height),
      Math.max(MIN_STEM, flipDown ? rowAnchor - pin.y : pin.y - rowAnchor)
    )
    return { ...pin, shiftX: lx - pin.x, stemH }
  }

  if (n === 1) {
    const pin = cluster[0]
    const lx = Math.min(maxEdge, Math.max(minEdge, pin.x))
    return [place(pin, lx)]
  }

  const cx = cluster.reduce((sum, pin) => sum + pin.x, 0) / n
  const span = (n - 1) * COL_W
  let start = cx - span / 2
  if (start < minEdge) start = minEdge
  if (start + span > maxEdge) start = Math.max(minEdge, maxEdge - span)

  return cluster.map((pin, i) => place(pin, start + i * COL_W))
}

type LabelBox = { l: number; r: number; t: number; b: number }

const labelBox = (pin: ChartHolderPin): LabelBox => {
  const lx = pin.x + pin.shiftX
  if (!pin.flipDown) {
    const bottom = pin.y - pin.stemH
    return { l: lx - labelHalf, r: lx + labelHalf, t: bottom - LABEL_H, b: bottom }
  }
  const top = pin.y + pin.stemH
  return { l: lx - labelHalf, r: lx + labelHalf, t: top, b: top + LABEL_H }
}

const boxesOverlap = (a: LabelBox, b: LabelBox, pad = 2) =>
  a.l < b.r - pad && a.r - pad > b.l && a.t < b.b - pad && a.b - pad > b.t

/** Push colliding labels apart in x, then stack on the same side if still overlapping. */
const resolveOverlaps = (pins: ChartHolderPin[], viewport: ChartViewport): ChartHolderPin[] => {
  const minEdge = viewport.paddingLeft + EDGE_PAD
  const maxEdge = viewport.width - EDGE_PAD
  const out = pins.map((pin) => ({ ...pin }))

  for (let iter = 0; iter < 10; iter++) {
    let moved = false
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i]
        const b = out[j]
        if (!boxesOverlap(labelBox(a), labelBox(b))) continue

        const aLx = a.x + a.shiftX
        const bLx = b.x + b.shiftX
        const left = aLx <= bLx ? a : b
        const right = aLx <= bLx ? b : a
        const need = COL_W - (right.x + right.shiftX - (left.x + left.shiftX))

        if (need > 0.5) {
          const roomRight = maxEdge - (right.x + right.shiftX)
          const roomLeft = left.x + left.shiftX - minEdge
          if (roomRight >= need) {
            right.shiftX += need
            moved = true
            continue
          }
          if (roomLeft >= need) {
            left.shiftX -= need
            moved = true
            continue
          }
          const split = need / 2
          left.shiftX -= Math.min(split, roomLeft)
          right.shiftX += Math.min(split, roomRight)
          moved = true
          continue
        }

        if (a.flipDown !== b.flipDown) continue

        const ovY = Math.min(labelBox(a).b, labelBox(b).b) - Math.max(labelBox(a).t, labelBox(b).t)
        const bump = Math.max(6, ovY + 6)
        const target = a.flipDown ? (a.y >= b.y ? a : b) : (a.y <= b.y ? a : b)
        const next = Math.min(maxStem(target, viewport.height), target.stemH + bump)
        if (next > target.stemH + 0.5) {
          target.stemH = next
          moved = true
        }
      }
    }
    if (!moved) break
  }

  return out
}

/** Keep each label on its own fill; only pack neighbors that share a side of the line. */
const packPins = (pins: ChartHolderPin[], viewport: ChartViewport): ChartHolderPin[] => {
  if (pins.length === 0) return pins
  const flipped = pins
    .map((pin) => ({ ...pin, flipDown: shouldFlipDown(pin.y, viewport), stemH: MIN_STEM, shiftX: 0 }))
    .sort((a, b) => a.x - b.x || a.id.localeCompare(b.id))

  const laid = clusterSameSide(flipped).flatMap((cluster) => layoutCluster(cluster, viewport))
  return resolveOverlaps(laid, viewport)
}

/** Map a selected holder's fills onto the visible chart window. */
export const mapHolderFillsToChartPins = (
  holder: MarketHolder | null | undefined,
  series: DataPoint[],
  paths: ChartSeriesPaths,
  viewport: ChartViewport,
  timeDomain?: { start: number; end: number } | null
): ChartHolderPin[] => {
  const fills = holder?.fills
  if (!fills?.length || series.length === 0 || paths.points.length === 0) return []

  const t0 = timeDomain?.start ?? series[0].timestamp
  const t1 = timeDomain?.end ?? series[series.length - 1].timestamp
  const tSpan = Math.max(1, t1 - t0)
  const inWindow = fills
    .filter((fill) => fill.timestampMs >= t0 && fill.timestampMs <= t1)
    .slice()
    .sort((a, b) => a.timestampMs - b.timestampMs)

  const xAtTime = (ms: number) => {
    if (timeDomain) {
      return viewport.paddingLeft + ((ms - t0) / tSpan) * viewport.plotWidth
    }
    const idx = nearestTimestampIndex(series, ms)
    return paths.points[idx]?.x ?? viewport.paddingLeft
  }

  const yAtX = (x: number) => {
    const pts = paths.points
    if (pts.length === 0) return viewport.paddingTop
    let lo = 0
    let hi = pts.length - 1
    if (x <= pts[0].x) return pts[0].y
    if (x >= pts[hi].x) return pts[hi].y
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (pts[mid].x <= x) lo = mid
      else hi = mid
    }
    const span = Math.max(1e-6, pts[hi].x - pts[lo].x)
    const t = (x - pts[lo].x) / span
    return pts[lo].y + (pts[hi].y - pts[lo].y) * t
  }

  const raw = inWindow.map((fill) => {
    const x = xAtTime(fill.timestampMs)
    const idx = nearestTimestampIndex(series, fill.timestampMs)
    const pt = paths.points[idx]
    return {
      id: fill.id,
      kind: fill.kind,
      x,
      y: timeDomain ? yAtX(x) : pt?.y ?? yAtX(x),
      cents: fill.cents,
      sizeUsd: fill.sizeUsd,
      shiftX: 0,
      stemH: MIN_STEM,
      flipDown: false
    }
  })

  return packPins(raw, viewport)
}

const sliceSeriesToRange = (source: DataPoint[], start: number, end: number): DataPoint[] => {
  let i0 = 0
  while (i0 < source.length && source[i0].timestamp < start) i0++
  i0 = Math.max(0, i0 - 1)
  let i1 = source.length - 1
  while (i1 > 0 && source[i1].timestamp > end) i1--
  i1 = Math.min(source.length - 1, i1 + 1)
  return source.slice(i0, i1 + 1)
}

export type HolderFocusDomain = {
  start: number
  end: number
}

/** Time window that fits a holder's fills with padding. Null = stay on the current chart. */
export const holderFocusDomain = (
  holder: MarketHolder | null | undefined,
  source: DataPoint[]
): HolderFocusDomain | null => {
  const fills = holder?.fills
  if (!fills?.length || source.length < 2) return null

  const times = fills.map((fill) => fill.timestampMs).sort((a, b) => a - b)
  const tMin = times[0]
  const tMax = times[times.length - 1]
  const span = Math.max(tMax - tMin, FOCUS_PAD_MS)
  const srcStart = source[0].timestamp
  const srcEnd = source[source.length - 1].timestamp
  const srcSpan = Math.max(1, srcEnd - srcStart)

  let windowMs = span / FOCUS_VIEW_FRAC
  windowMs = Math.max(windowMs, FOCUS_MIN_MS)
  if (windowMs >= srcSpan * FOCUS_ABORT) return null

  let start = (tMin + tMax) / 2 - windowMs / 2
  let end = start + windowMs
  if (start < srcStart) {
    end += srcStart - start
    start = srcStart
  }
  if (end > srcEnd) {
    start -= end - srcEnd
    end = srcEnd
  }
  start = Math.max(srcStart, start)
  end = Math.min(srcEnd, end)
  if (end - start >= srcSpan * FOCUS_ABORT) return null
  return { start, end }
}

/**
 * Zoom the plotted series around a selected holder's fills so IN/OUT
 * bubbles have room. Returns `fallback` when there is nothing to focus.
 */
export const seriesForSelectedHolder = (
  holder: MarketHolder | null | undefined,
  source: DataPoint[],
  fallback: DataPoint[]
): DataPoint[] => {
  const domain = holderFocusDomain(holder, source)
  if (!domain) return fallback
  const sliced = sliceSeriesToRange(source, domain.start, domain.end)
  return sliced.length >= 2 ? sliced : fallback
}

/** Pick axis tick formatting from the visible span (zoomed holder view). */
export const tickWindowForSeries = (series: DataPoint[]): ChartTimeWindow => {
  if (series.length < 2) return 'MAX'
  const ms = series[series.length - 1].timestamp - series[0].timestamp
  if (ms <= 36 * 3_600_000) return '1D'
  if (ms <= 8 * 86_400_000) return '1W'
  if (ms <= 40 * 86_400_000) return '1M'
  return 'MAX'
}
