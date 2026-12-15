import { motion } from 'framer-motion'
import { memo, useId, useMemo, useState, useEffect, useLayoutEffect, useRef } from 'react'
import { EASE_POWER3_OUT, gsap, prefersReducedMotion, useGSAP } from '../motion/gsapRuntime'
import type { DataPoint, ChartTimeWindow } from '../types/chart'
import { ChartCountdownDisplay } from './chart/ChartCountdown'
import { ChartAxis } from '../charts/core/ChartAxis'
import { ChartContainer } from '../charts/core/ChartContainer'
import { ChartCrosshair } from '../charts/core/ChartCrosshair'
import { ChartGrid } from '../charts/core/ChartGrid'
import { ChartStateView } from '../charts/core/ChartStateView'
import { ChartSvg } from '../charts/core/ChartSvg'
import { ChartTooltip } from '../charts/core/ChartTooltip'
import {
  buildMarketSeriesPaths,
  buildTimeAxisTicks,
  formatChartHoverTime,
  nearestPointByX,
  seriesAxisScale
} from '../charts/data/transformChartData'
import type { ChartSeriesPaths, ChartViewport } from '../charts/data/types'
import { createMarketChartProvider } from '../charts/data/providers/marketChartProvider'
import { chartTheme, trendFromValues } from '../charts/theme/chartTheme'
import { formatCompactUsd } from '../utils/formatCompact'
import {
  holderFocusDomain,
  mapHolderFillsToChartPins,
  seriesForSelectedHolder,
  tickWindowForSeries
} from '../utils/holderChartPins'
import { onAvatarError } from '../utils/avatarUrl'
import { useMarketSwipe } from './MarketSwipeFrame'
import RouletteStat from './shared/RouletteStat'
import type { MarketHolder } from '../types/holders'
import type { ResolvedVirality } from '../utils/viralityTrack'
import { ViralityProgress } from './ViralityProgress'
import './Panel.css'

const CHART_DRAW_MS = 750
const OPEN_CHART_PADDING = { left: 0, right: 38, top: 10, bottom: 20 }
/** Line/area stop this many px before the hyphen grid ends. */
const SERIES_RIGHT_INSET = 10

/** Staged bond payoff — axes rise first, then odds/time, then hairline + tape. */
export type CeremonyRevealBeat = 'pre' | 'axes' | 'odds' | 'hairline' | 'tape'

/** Odds roulette length during the odds/time swipe-up beat. */
const ODDS_ROLL_MS = 920

const CEREMONY_REVEAL_MS = {
  /** Park off-stage long enough for the out pose to paint before swipe-in. */
  axes: 120,
  /** Stage 1 duration — chart indicators swipe up from behind the strip. */
  axesIn: 520,
  /** Stage 2: odds + time window swipe up from behind the chart. */
  odds: 120 + 520,
  /** Stage 3 starts when the odds roll finishes. */
  hairline: 120 + 520 + ODDS_ROLL_MS,
  hairlineDraw: 720,
  tape: 120 + 520 + ODDS_ROLL_MS + 720
} as const

/** Delay RouletteStat hops slightly after the odds chrome lands. */
const CEREMONY_STAT_LEAD_MS = 60

/** Left-to-right clip via the SVG width attribute — CSS width/scale on a clip rect grows from the middle. */
const ChartDrawClip = ({
  id,
  x,
  height,
  plotWidth,
  drawKey
}: {
  id: string
  x: number
  height: number
  plotWidth: number
  drawKey: string
}) => {
  const rectRef = useRef<SVGRectElement>(null)
  const drawnKeyRef = useRef<string | null>(null)

  useGSAP(
    () => {
      const el = rectRef.current
      if (!el) return
      const dest = Math.max(0, plotWidth + 12)
      gsap.set(el, { attr: { width: 0 } })
      gsap.to(el, {
        attr: { width: dest },
        duration: prefersReducedMotion() ? 0 : CHART_DRAW_MS / 1000,
        ease: 'none'
      })
    },
    { dependencies: [drawKey] }
  )

  useLayoutEffect(() => {
    const el = rectRef.current
    if (!el || drawnKeyRef.current !== drawKey) return
    gsap.set(el, { attr: { width: Math.max(0, plotWidth + 12) } })
  }, [drawKey, plotWidth])

  useLayoutEffect(() => {
    drawnKeyRef.current = drawKey
  }, [drawKey])

  return (
    <clipPath id={id}>
      <rect ref={rectRef} x={x} y={0} height={height} width={0} />
    </clipPath>
  )
}

/**
 * Open-odds hairline — one L→R draw per ceremony. Framer remount / beat resets
 * were retracting and redrawing the same line.
 */
const OpenOddsHairline = ({
  x1,
  x2,
  y,
  color,
  drawKey,
  armed,
  drawMs
}: {
  x1: number
  x2: number
  y: number
  color: string
  /** Stable id for this draw (ceremony reveal key or live hop). */
  drawKey: string
  /** False = park at x1; true = draw once to x2. */
  armed: boolean
  drawMs: number
}) => {
  const lineRef = useRef<SVGLineElement>(null)
  const drawnKeyRef = useRef<string | null>(null)

  useGSAP(
    () => {
      const el = lineRef.current
      if (!el) return

      if (!armed) {
        if (drawnKeyRef.current === drawKey) return
        gsap.set(el, { attr: { x2: x1 } })
        return
      }

      if (drawnKeyRef.current === drawKey) {
        gsap.set(el, { attr: { x2: x2 } })
        return
      }

      drawnKeyRef.current = drawKey
      if (drawMs <= 0 || x2 <= x1) {
        gsap.set(el, { attr: { x2: x2 } })
        return
      }

      gsap.set(el, { attr: { x2: x1 } })
      gsap.to(el, {
        attr: { x2: x2 },
        duration: prefersReducedMotion() ? 0 : drawMs / 1000,
        ease: 'none'
      })
    },
    { dependencies: [armed, drawKey, drawMs, x1, x2], revertOnUpdate: false }
  )

  return (
    <line
      ref={lineRef}
      className="chart-open-hairline"
      x1={x1}
      x2={x1}
      y1={y}
      y2={y}
      stroke={color}
      strokeWidth="1.5"
      strokeDasharray="4 4"
      opacity="0.85"
    />
  )
}

interface ChartPanelProps {
  data?: DataPoint[]
  dataByWindow?: Partial<Record<ChartTimeWindow, DataPoint[]>>
  timeLeftLabel?: string
  resolutionTimestamp?: number
  volume24h?: number
  /** Skip the panel's own mount slide — parent is already crossfading. */
  suppressMountMotion?: boolean
  /** Selected holders-tab row; pins that holder's fills on the plot. */
  selectedHolder?: MarketHolder | null
  virality?: ResolvedVirality | null
  /**
   * During the ignite rotate the peak tick IS the open hairline — keep the
   * chart's own line hidden until that handoff finishes.
   */
  deferOpenHairline?: boolean
  /**
   * Bond payoff: MARKET OVERVIEW leads in, then odds/stats, axes, hairline, tape.
   */
  ceremonyReveal?: boolean
  /**
   * False while this panel is prewarmed under the heatmap — RouletteStats
   * stay inert so they don’t burn the shared strip slots before payoff.
   */
  panelActive?: boolean
}

const ChartPanel = ({
  data: externalData,
  dataByWindow,
  timeLeftLabel,
  resolutionTimestamp,
  volume24h,
  suppressMountMotion = false,
  selectedHolder = null,
  virality = null,
  deferOpenHairline = false,
  ceremonyReveal = false,
  panelActive = true
}: ChartPanelProps) => {
  const swipe = useMarketSwipe()
  const hopKey = swipe?.hopKey ?? swipe?.marketId
  const hopDir = swipe?.dir ?? 1
  const wasRevealingRef = useRef(false)
  const bondGenRef = useRef(0)
  const lastHopRef = useRef(hopKey)
  const frozenBondKeyRef = useRef<string | null>(null)

  const revealStarting = ceremonyReveal && !wasRevealingRef.current
  if (revealStarting) {
    bondGenRef.current += 1
    frozenBondKeyRef.current = `${hopKey ?? 'market'}:ceremony-reveal:${bondGenRef.current}`
  }
  if (!ceremonyReveal) {
    wasRevealingRef.current = false
  } else {
    wasRevealingRef.current = true
  }
  if (hopKey !== lastHopRef.current) {
    lastHopRef.current = hopKey
    frozenBondKeyRef.current = null
  }

  // Dormant prewarm: inert (no shuffle). Active: reel from heatmap slot memory
  // once at payoff, then keep that key until the next market hop.
  const dormantStats = suppressMountMotion && !panelActive
  const revealKey = dormantStats
    ? undefined
    : (frozenBondKeyRef.current ?? hopKey ?? 'market')
  const statSpinMs = ceremonyReveal ? 920 : dormantStats ? 0 : 800
  const stripSpinMs = ceremonyReveal ? 860 : dormantStats ? 0 : 760
  const gradientUid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const hasMountedRef = useRef(false)
  const [timeWindow, setTimeWindow] = useState<ChartTimeWindow>('MAX')
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)
  const [expandedPinId, setExpandedPinId] = useState<string | null>(null)
  const [revealBeat, setRevealBeat] = useState<CeremonyRevealBeat>('tape')
  const pinToggleFromPointer = useRef(false)

  // Before paint: park on 'pre' so axes/odds start off-stage (no tape flash).
  useLayoutEffect(() => {
    if (!ceremonyReveal) {
      setRevealBeat('tape')
      return
    }
    setRevealBeat('pre')
  }, [ceremonyReveal])

  useEffect(() => {
    if (!ceremonyReveal) return
    const timers = [
      window.setTimeout(() => setRevealBeat('axes'), CEREMONY_REVEAL_MS.axes),
      window.setTimeout(() => setRevealBeat('odds'), CEREMONY_REVEAL_MS.odds),
      window.setTimeout(() => setRevealBeat('hairline'), CEREMONY_REVEAL_MS.hairline),
      window.setTimeout(() => setRevealBeat('tape'), CEREMONY_REVEAL_MS.tape)
    ]
    return () => {
      for (const id of timers) window.clearTimeout(id)
    }
  }, [ceremonyReveal])

  // First ceremony paint still has stale 'tape' in state — force 'pre' so we
  // never flash full chrome / restart swipes before the layout park.
  const beat: CeremonyRevealBeat =
    ceremonyReveal && revealStarting ? 'pre' : revealBeat
  /** Stage 1 — Y/X indicators + grid rising from behind the strip. */
  const showAxes =
    !ceremonyReveal ||
    beat === 'axes' ||
    beat === 'odds' ||
    beat === 'hairline' ||
    beat === 'tape'
  /** Stage 2 — big odds + time window rising from behind the chart. */
  const showOddsChrome =
    !ceremonyReveal ||
    beat === 'odds' ||
    beat === 'hairline' ||
    beat === 'tape'
  const showHairlineDraw =
    !ceremonyReveal || beat === 'hairline' || beat === 'tape'
  const showTape = !ceremonyReveal || beat === 'tape'
  const ceremonyOddsShuffle =
    ceremonyReveal && showOddsChrome ? `bond-odds:${revealKey ?? 'reveal'}` : undefined
  const ceremonyStatDelay = ceremonyReveal ? CEREMONY_STAT_LEAD_MS : 0
  const ceremonyStripSpinMs = ceremonyReveal ? 0 : stripSpinMs

  const timeWindowRef = useRef<HTMLDivElement>(null)
  const oddsPriceRef = useRef<HTMLDivElement>(null)
  const axesRevealRef = useRef<HTMLDivElement>(null)
  const gridRevealRef = useRef<SVGGElement>(null)
  const axesShownRef = useRef(false)
  const oddsChromeShownRef = useRef(false)

  /**
   * Stage swipes on a timer. Stage 2: odds row + time window rise together.
   */
  useGSAP(
    () => {
      const durationAxes = prefersReducedMotion() ? 0 : CEREMONY_REVEAL_MS.axesIn / 1000
      const durationOdds = prefersReducedMotion() ? 0 : 0.48
      const swipeUp = (el: HTMLElement | SVGElement | null, fromY: number, duration: number) => {
        if (!el) return
        gsap.killTweensOf(el)
        gsap.fromTo(
          el,
          { opacity: 0, y: fromY },
          { opacity: 1, y: 0, duration, ease: EASE_POWER3_OUT, overwrite: true }
        )
      }
      const park = (el: HTMLElement | SVGElement | null, fromY: number) => {
        if (!el) return
        gsap.killTweensOf(el)
        gsap.set(el, { opacity: 0, y: fromY })
      }
      const clearPose = (el: HTMLElement | SVGElement | null) => {
        if (!el) return
        gsap.killTweensOf(el)
        gsap.set(el, { clearProps: 'opacity,transform,y' })
      }

      if (!ceremonyReveal) {
        axesShownRef.current = false
        oddsChromeShownRef.current = false
        clearPose(timeWindowRef.current)
        clearPose(oddsPriceRef.current)
        clearPose(axesRevealRef.current)
        clearPose(gridRevealRef.current)
        return
      }

      if (!showAxes) {
        axesShownRef.current = false
        park(axesRevealRef.current, 44)
        park(gridRevealRef.current, 44)
      } else if (!axesShownRef.current) {
        if (axesRevealRef.current || gridRevealRef.current) {
          axesShownRef.current = true
          swipeUp(axesRevealRef.current, 44, durationAxes)
          swipeUp(gridRevealRef.current, 44, durationAxes)
        }
      }

      if (!showOddsChrome) {
        oddsChromeShownRef.current = false
        park(oddsPriceRef.current, 40)
        park(timeWindowRef.current, 40)
      } else if (!oddsChromeShownRef.current) {
        oddsChromeShownRef.current = true
        swipeUp(oddsPriceRef.current, 40, durationOdds)
        swipeUp(timeWindowRef.current, 40, durationOdds)
      }
    },
    { dependencies: [ceremonyReveal, showAxes, showOddsChrome], revertOnUpdate: false }
  )

  useEffect(() => {
    setExpandedPinId(null)
  }, [selectedHolder?.id, hopKey, timeWindow])

  const series = dataByWindow?.[timeWindow] ?? externalData ?? []
  /** One print = open only. Tape exists once a second point has been appended. */
  const isNewborn = series.length > 0 && series.length < 2
  const focusSource = dataByWindow?.MAX ?? series
  const focusDomain = useMemo(
    () => (isNewborn ? null : holderFocusDomain(selectedHolder, focusSource)),
    [isNewborn, selectedHolder, focusSource]
  )
  const plotSeries = useMemo(
    () => (focusDomain ? seriesForSelectedHolder(selectedHolder, focusSource, series) : series),
    [focusDomain, selectedHolder, focusSource, series]
  )
  const plotTickWindow = focusDomain ? tickWindowForSeries(plotSeries) : timeWindow

  const provider = useMemo(
    () =>
      createMarketChartProvider(
        series.length > 0
          ? {
              chartDataByWindow: (dataByWindow ?? { [timeWindow]: series }) as Record<
                ChartTimeWindow,
                DataPoint[]
              >,
              rules: [],
              topHolders: [],
              holdersYes: [],
              holdersNo: [],
              lpPositions: [],
              recentTrades: [],
              basePrice: series[series.length - 1]?.value ?? 50
            }
          : null,
        timeWindow
      ),
    [dataByWindow, series, timeWindow]
  )
  const chartState = provider()

  useEffect(() => {
    hasMountedRef.current = true
  }, [])

  useEffect(() => {
    setHoveredIndex(null)
  }, [timeWindow, hopKey])

  const heldVolumeRef = useRef(volume24h)
  if (!dormantStats) heldVolumeRef.current = volume24h
  const shownVolume24h = dormantStats ? heldVolumeRef.current : volume24h

  const volumeAmount = useMemo(() => {
    if (shownVolume24h == null || shownVolume24h <= 0) return null
    const windowScale: Record<ChartTimeWindow, number> = {
      '1H': 0.06,
      '1D': 0.25,
      '1W': 0.55,
      '1M': 0.85,
      MAX: 1
    }
    return Math.round(shownVolume24h * windowScale[timeWindow])
  }, [shownVolume24h, timeWindow])

  const headerStats = useMemo(() => {
    if (series.length === 0) return null
    const lastPoint = series[series.length - 1]
    const firstPoint = series[0]
    // Newborn: one print at the open — no invented change or tape yet.
    if (series.length < 2) {
      return {
        lastPoint,
        change: 0,
        isPositive: true,
        buyTxs: 0,
        sellTxs: 0,
        color: chartTheme.neutral
      }
    }
    const change = lastPoint.value - firstPoint.value
    const isPositive = change >= 0
    const buyTxs = series.reduce(
      (acc, point, index) => (index > 0 && point.value > series[index - 1].value ? acc + 1 : acc),
      0
    )
    const sellTxs = series.reduce(
      (acc, point, index) => (index > 0 && point.value < series[index - 1].value ? acc + 1 : acc),
      0
    )
    return {
      lastPoint,
      change,
      isPositive,
      buyTxs,
      sellTxs,
      color: trendFromValues(firstPoint.value, lastPoint.value)
    }
  }, [series])

  // Dual-mount under a wager must not feed the generated wager tape into the
  // header — that became the hop dest (74%) until settle snapped to the market.
  const heldStatsRef = useRef(headerStats)
  if (!dormantStats && headerStats) heldStatsRef.current = headerStats
  const shownStats = (dormantStats ? heldStatsRef.current : headerStats) ?? heldStatsRef.current

  /**
   * Path building walks every point in the window (~720 on 1D) and concatenates a
   * path string. It runs inside ChartContainer's viewport callback, so it can't use
   * useMemo — cache on series identity plus the viewport box instead. Without this
   * it re-runs for every hover move and every countdown tick.
   */
  const pathsCacheRef = useRef<{
    series: DataPoint[]
    viewport: ChartViewport
    domainStart: number
    domainEnd: number
    yMin: number
    yMax: number
    paths: ChartSeriesPaths
  } | null>(null)

  const getSeriesPaths = (
    seriesForPaths: DataPoint[],
    viewport: ChartViewport,
    timeDomain?: { start: number; end: number },
    yMin = 0,
    yMax = 100
  ): ChartSeriesPaths => {
    const domainStart = timeDomain?.start ?? seriesForPaths[0]?.timestamp ?? 0
    const domainEnd = timeDomain?.end ?? seriesForPaths[seriesForPaths.length - 1]?.timestamp ?? 0
    const cached = pathsCacheRef.current
    if (
      cached &&
      cached.series === seriesForPaths &&
      cached.domainStart === domainStart &&
      cached.domainEnd === domainEnd &&
      cached.yMin === yMin &&
      cached.yMax === yMax &&
      cached.viewport.plotWidth === viewport.plotWidth &&
      cached.viewport.plotHeight === viewport.plotHeight &&
      cached.viewport.paddingLeft === viewport.paddingLeft &&
      cached.viewport.paddingTop === viewport.paddingTop
    ) {
      return cached.paths
    }
    const paths = buildMarketSeriesPaths(seriesForPaths, viewport, yMin, yMax, timeDomain)
    pathsCacheRef.current = {
      series: seriesForPaths,
      viewport,
      domainStart,
      domainEnd,
      yMin,
      yMax,
      paths
    }
    return paths
  }

  // Bond handoff: never fade the panel shell — that reads as a remount click.
  // Staged reveal only animates chrome / axes / hairline / tape inside.
  const skipShellMotion = suppressMountMotion || ceremonyReveal

  return (
    <motion.div
      className={`panel chart-panel chart-panel--open${ceremonyReveal ? ' is-ceremony-reveal is-ceremony-full-motion' : ''}`}
      data-reveal-beat={ceremonyReveal ? beat : undefined}
      initial={
        skipShellMotion || hasMountedRef.current ? false : { opacity: 0, y: -20 }
      }
      animate={{ opacity: 1, y: 0 }}
      transition={skipShellMotion ? { duration: 0 } : { duration: 0.5, delay: 0.2 }}
    >
      <motion.div
        className="chart-header"
        initial={skipShellMotion || hasMountedRef.current ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={skipShellMotion ? { duration: 0 } : { duration: 0.4, delay: 0.35 }}
      >
        <div className="chart-header-top">
          {/* During bond, CeremonySharedEyebrow owns the visible title. These
              labels only reserve layout / show after the ceremony settles. */}
          {suppressMountMotion && !panelActive ? (
            <span className="chart-eyebrow is-ceremony-eyebrow" aria-live="polite">
              WAGER MATCHING
            </span>
          ) : (
            <span className="chart-eyebrow" aria-live="polite">
              MARKET OVERVIEW
            </span>
          )}
          <ChartCountdownDisplay
            resolutionTimestamp={resolutionTimestamp}
            timeLeftLabel={timeLeftLabel}
          />
        </div>
        <div className="chart-header-main">
            <div
              className={`chart-odds-swipe-clip${ceremonyReveal ? ' is-ceremony-clip' : ''}`}
            >
              <div ref={oddsPriceRef} className="chart-price-row">
              <span
                className="chart-main-value"
                style={shownStats ? { color: shownStats.color } : undefined}
              >
                <RouletteStat
                  key={
                    ceremonyReveal
                      ? `bond-hero-${revealKey ?? bondGenRef.current}`
                      : 'live-hero'
                  }
                  value={shownStats ? Math.round(shownStats.lastPoint.value) : 0}
                  format={(v) => `${Math.round(Number(v))}%`}
                  shuffleKey={ceremonyReveal ? ceremonyOddsShuffle : revealKey}
                  spinDir={hopDir}
                  delayMs={ceremonyStatDelay}
                  spinMs={
                    ceremonyReveal
                      ? showOddsChrome
                        ? ODDS_ROLL_MS
                        : 0
                      : isNewborn
                        ? 0
                        : statSpinMs
                  }
                  slot="overview-hero"
                />
              </span>
              <span
                className="chart-change-chip"
                style={shownStats ? { color: shownStats.color } : undefined}
              >
                {shownStats && !shownStats.isPositive ? '▼' : '▲'}{' '}
                <RouletteStat
                  key={
                    ceremonyReveal
                      ? `bond-aux-${revealKey ?? bondGenRef.current}`
                      : 'live-aux'
                  }
                  value={shownStats ? Math.abs(shownStats.change) : 0}
                  format={(v) => `${Number(v).toFixed(1)}%`}
                  shuffleKey={ceremonyReveal ? ceremonyOddsShuffle : revealKey}
                  spinDir={hopDir}
                  delayMs={ceremonyStatDelay + 50}
                  spinMs={
                    ceremonyReveal
                      ? showOddsChrome
                        ? ODDS_ROLL_MS
                        : 0
                      : isNewborn
                        ? 0
                        : statSpinMs
                  }
                  slot="overview-aux"
                />
              </span>
              </div>
            </div>
            <div
              className={`chart-time-selector-clip${ceremonyReveal ? ' is-ceremony-clip' : ''}`}
            >
              <div
                ref={timeWindowRef}
                className={`time-selector chart-time-selector${selectedHolder || isNewborn ? ' is-holder-locked' : ''}`}
                role="tablist"
                aria-label={
                  selectedHolder
                    ? 'Chart time window locked to selected holder fills'
                    : isNewborn
                      ? 'Chart time window locked until the market has tape'
                      : 'Chart time window'
                }
                aria-disabled={selectedHolder || isNewborn ? true : undefined}
              >
              {(['1H', '1D', '1W', '1M', 'MAX'] as const).map((tw) => (
                <button
                  key={tw}
                  type="button"
                  role="tab"
                  aria-selected={timeWindow === tw}
                  disabled={Boolean(selectedHolder) || isNewborn}
                  onClick={() => setTimeWindow(tw)}
                  className={`time-btn ${timeWindow === tw ? 'active' : ''}`}
                >
                  {tw}
                </button>
              ))}
            </div>
          </div>
        </div>
      </motion.div>

      <div className="chart-frame">
        <div className="panel-content chart-content" style={{ width: '100%', flex: 1, minHeight: 0 }}>
          <ChartStateView state={chartState} emptyLabel="No chart data">
            {({ series: chartSeries }) => (
              <ChartContainer padding={OPEN_CHART_PADDING}>
                {(viewport) => {
                  const plotted = plotSeries.length >= 2 ? plotSeries : chartSeries
                  if (plotted.length === 0) return null

                  const openPoint = plotted[0]
                  const lastPoint = plotted[plotted.length - 1]
                  const genesisLayout = plotted.length < 24
                  const yScale = genesisLayout
                    ? {
                        minY: 0,
                        maxY: 100,
                        ticks: [0, 25, 50, 75, 100]
                      }
                    : seriesAxisScale(plotted, viewport.plotHeight)
                  const seriesViewport = {
                    ...viewport,
                    plotWidth: Math.max(0, viewport.plotWidth - SERIES_RIGHT_INSET)
                  }
                  const axisWindow = plotTickWindow
                  const openTs = openPoint.timestamp
                  // Genesis: dashed hairline fills empty history left of the open;
                  // axis end is always the latest print so the head sits on the
                  // right edge like every other market chart.
                  let axisStart: number
                  let axisEnd: number
                  if (focusDomain) {
                    axisStart = focusDomain.start
                    axisEnd = focusDomain.end
                  } else if (genesisLayout) {
                    axisEnd = Math.max(lastPoint.timestamp, openTs)
                    const tapeSpan = Math.max(axisEnd - openTs, 1)
                    const lead = Math.max(Math.round(tapeSpan * 0.45), 15 * 60 * 1000)
                    axisStart = openTs - lead
                  } else {
                    axisStart = openTs
                    axisEnd = lastPoint.timestamp
                  }
                  const timeSpan = Math.max(1, axisEnd - axisStart)
                  const paths = getSeriesPaths(
                    plotted,
                    seriesViewport,
                    { start: axisStart, end: axisEnd },
                    yScale.minY,
                    yScale.maxY
                  )
                  const openY =
                    viewport.paddingTop +
                    (1 - (openPoint.value - yScale.minY) / Math.max(1, yScale.maxY - yScale.minY)) *
                      viewport.plotHeight
                  const openX =
                    viewport.paddingLeft +
                    ((openTs - axisStart) / timeSpan) * seriesViewport.plotWidth
                  const color = trendFromValues(openPoint.value, lastPoint.value)
                  const gradientId = `chartGradient-${gradientUid}-${timeWindow}`
                  const glowId = `chartGlow-${gradientUid}-${timeWindow}`
                  const drawClipId = `chartDraw-${gradientUid}`
                  const isCompact = viewport.plotWidth < 420
                  const axisTicks = buildTimeAxisTicks(
                    axisStart,
                    axisEnd,
                    axisWindow,
                    seriesViewport.plotWidth
                  )
                  const xTicks = axisTicks.map((tick, i) => ({
                    key: `${axisWindow}-${Math.round(tick.timestamp)}-${i}`,
                    label: tick.label,
                    x:
                      viewport.paddingLeft +
                      ((tick.timestamp - axisStart) / timeSpan) * seriesViewport.plotWidth,
                    textAnchor:
                      i === 0
                        ? ('start' as const)
                        : i === axisTicks.length - 1
                          ? ('end' as const)
                          : ('middle' as const)
                  }))
                  const hoverPoint =
                    hoveredIndex != null && paths.points[hoveredIndex]
                      ? {
                          ...paths.points[hoveredIndex],
                          value: plotted[hoveredIndex].value,
                          time: formatChartHoverTime(plotted[hoveredIndex].timestamp, axisWindow)
                        }
                      : null
                  const holderPins = isNewborn
                    ? []
                    : mapHolderFillsToChartPins(
                        selectedHolder,
                        plotted,
                        paths,
                        seriesViewport,
                        focusDomain
                      )
                  const holderAvatar = selectedHolder?.avatar ?? ''
                  const endPt = paths.points[paths.points.length - 1]
                  const showHairline = genesisLayout && !deferOpenHairline
                  const hairlineTargetX = showHairline ? openX : viewport.paddingLeft

                  return (
                    <div
                      className={`chart-plot${isNewborn ? ' chart-plot--newborn' : ''}${genesisLayout ? ' chart-plot--genesis' : ''}${ceremonyReveal ? ' is-ceremony-reveal-plot' : ''}`}
                      onPointerDown={(e) => {
                        if (!(e.target as HTMLElement).closest('.chart-holder-pin')) {
                          setExpandedPinId(null)
                        }
                      }}
                    >
                      <ChartSvg
                        viewportWidth={viewport.width}
                        viewportHeight={viewport.height}
                        className="chart-svg"
                        style={{ overflow: 'visible' }}
                      >
                        <defs>
                          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={color} stopOpacity="0.12" />
                            <stop offset="100%" stopColor={color} stopOpacity="0" />
                          </linearGradient>
                          <filter id={glowId} x="-20%" y="-20%" width="140%" height="140%">
                            <feGaussianBlur stdDeviation="2" result="coloredBlur" />
                            <feMerge>
                              <feMergeNode in="coloredBlur" />
                              <feMergeNode in="SourceGraphic" />
                            </feMerge>
                          </filter>
                          {showTape && plotted.length >= 2 ? (
                            <ChartDrawClip
                              id={drawClipId}
                              x={viewport.paddingLeft}
                              height={viewport.height}
                              plotWidth={seriesViewport.plotWidth}
                              drawKey={`${hopKey ?? 'boot'}-${timeWindow}-${ceremonyReveal ? 'ceremony-tape' : 'live'}`}
                            />
                          ) : null}
                        </defs>

                        <g ref={gridRevealRef}>
                          <ChartGrid
                            viewport={viewport}
                            minY={yScale.minY}
                            maxY={yScale.maxY}
                            values={yScale.ticks}
                          />
                        </g>

                        {/* Open hairline draws L→R once; tape waits until it seats. */}
                        {showHairline ? (
                          <OpenOddsHairline
                            x1={viewport.paddingLeft}
                            x2={hairlineTargetX}
                            y={openY}
                            color={color}
                            drawKey={
                              ceremonyReveal
                                ? `hair-reveal-${revealKey ?? bondGenRef.current}`
                                : `hair-live-${hopKey ?? 'boot'}`
                            }
                            armed={panelActive && (!ceremonyReveal || showHairlineDraw)}
                            drawMs={
                              ceremonyReveal && showHairlineDraw
                                ? CEREMONY_REVEAL_MS.hairlineDraw
                                : 0
                            }
                          />
                        ) : null}

                        {/* Live tape — only after the hairline reaches the open. */}
                        {showTape && plotted.length >= 2 ? (
                          <g clipPath={`url(#${drawClipId})`}>
                            {paths.linePath && endPt ? (
                              <path
                                d={
                                  genesisLayout
                                    ? `M ${viewport.paddingLeft},${openY} ${paths.linePath.replace(/^M\s*/, 'L ')} L ${endPt.x},${viewport.paddingTop + viewport.plotHeight} L ${viewport.paddingLeft},${viewport.paddingTop + viewport.plotHeight} Z`
                                    : paths.areaPath
                                }
                                fill={`url(#${gradientId})`}
                                stroke="none"
                              />
                            ) : null}
                            {paths.linePath && (
                              <path
                                d={paths.linePath}
                                fill="none"
                                stroke={color}
                                strokeWidth="2.3"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                filter={`url(#${glowId})`}
                              />
                            )}
                            {endPt && (
                              <g>
                                <circle
                                  className="chart-endpoint-pulse"
                                  cx={endPt.x}
                                  cy={endPt.y}
                                  r="6"
                                  fill={color}
                                  fillOpacity="0.2"
                                />
                                <circle cx={endPt.x} cy={endPt.y} r="3" fill={color} />
                              </g>
                            )}
                          </g>
                        ) : null}

                        {showHairline && showHairlineDraw ? (
                          <motion.circle
                            className="chart-open-anchor"
                            cx={openX}
                            cy={openY}
                            r="3.5"
                            fill={color}
                            initial={ceremonyReveal ? { opacity: 0, scale: 0.6 } : false}
                            animate={{
                              opacity: showTape || !ceremonyReveal ? 0.95 : 0.95,
                              scale: 1
                            }}
                            transition={{
                              duration: 0.25,
                              delay: ceremonyReveal ? CEREMONY_REVEAL_MS.hairlineDraw / 1000 - 0.05 : 0
                            }}
                          />
                        ) : null}

                        {/* touch-action pan-y keeps vertical sheet scrolling while horizontal drags scrub */}
                        <rect
                          x={viewport.paddingLeft}
                          y={viewport.paddingTop}
                          width={seriesViewport.plotWidth}
                          height={viewport.plotHeight}
                          fill="transparent"
                          style={{ touchAction: 'pan-y' }}
                          onPointerMove={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect()
                            const pointerX = e.clientX - rect.left + viewport.paddingLeft
                            setHoveredIndex(nearestPointByX(pointerX, paths.points))
                          }}
                          onPointerDown={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect()
                            const pointerX = e.clientX - rect.left + viewport.paddingLeft
                            setHoveredIndex(nearestPointByX(pointerX, paths.points))
                          }}
                          onPointerLeave={() => setHoveredIndex(null)}
                          onPointerCancel={() => setHoveredIndex(null)}
                        />

                        {hoverPoint && (
                          <ChartCrosshair viewport={viewport} x={hoverPoint.x} y={hoverPoint.y} color={color} />
                        )}

                        {holderPins.map((pin) => (
                          <circle
                            key={`dot-${pin.id}`}
                            cx={pin.x}
                            cy={pin.y}
                            r="2.75"
                            fill={pin.kind === 'entry' ? 'rgba(45, 213, 110, 0.95)' : 'rgba(255, 148, 128, 0.95)'}
                          />
                        ))}
                      </ChartSvg>
                      <div ref={axesRevealRef} className="chart-axis-reveal">
                        <ChartAxis
                          xTicks={xTicks}
                          viewport={viewport}
                          yTicks={yScale.ticks}
                          minY={yScale.minY}
                          maxY={yScale.maxY}
                          fontSize={isCompact ? 11 : 12}
                          visible
                          enterKey={null}
                        />
                      </div>

                      {/* Tooltip flips to the far side of the crosshair so it never covers the hovered point */}
                      {hoverPoint && (
                        <ChartTooltip
                          left={`${(hoverPoint.x / viewport.width) * 100}%`}
                          top="8px"
                          transform={
                            hoverPoint.x / viewport.width > 0.55
                              ? 'translateX(calc(-100% - 10px))'
                              : 'translateX(10px)'
                          }
                        >
                          <div className="chart-tooltip-label">{hoverPoint.time}</div>
                          <div className="chart-tooltip-value">{hoverPoint.value.toFixed(1)}%</div>
                        </ChartTooltip>
                      )}

                      {selectedHolder && holderPins.length === 0 ? (
                        <div className="chart-holder-empty">No fills in this window</div>
                      ) : null}

                      {holderPins.map((pin) => {
                        const open = expandedPinId === pin.id
                        return (
                          <div
                            key={pin.id}
                            className={`chart-holder-pin chart-holder-pin--${pin.kind}${pin.flipDown ? ' is-below' : ''}${open ? ' is-open' : ''}`}
                            style={{
                              left: `${(pin.x / viewport.width) * 100}%`,
                              top: `${(pin.y / viewport.height) * 100}%`,
                              ['--pin-shift-x' as string]: `${pin.shiftX}px`,
                              ['--stem-h' as string]: `${pin.stemH}px`
                            }}
                          >
                            <div className="chart-holder-bubble">
                              <button
                                type="button"
                                className="chart-holder-bubble-hit"
                                aria-expanded={open}
                                aria-label={
                                  open
                                    ? `${selectedHolder?.side ?? ''} ${pin.kind === 'entry' ? 'IN' : 'OUT'} ${pin.cents} cents, ${formatCompactUsd(pin.sizeUsd)}. Hide details`
                                    : `${selectedHolder?.side ?? ''} ${pin.kind === 'entry' ? 'IN' : 'OUT'} fill. Show price and size`
                                }
                                onPointerDown={(e) => {
                                  if (e.button > 0) return
                                  e.stopPropagation()
                                  pinToggleFromPointer.current = true
                                  setExpandedPinId((id) => (id === pin.id ? null : pin.id))
                                }}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  if (pinToggleFromPointer.current) {
                                    pinToggleFromPointer.current = false
                                    return
                                  }
                                  setExpandedPinId((id) => (id === pin.id ? null : pin.id))
                                }}
                              >
                                <img
                                  src={holderAvatar}
                                  alt=""
                                  className="chart-holder-bubble-pfp"
                                  onError={onAvatarError}
                                />
                                <span className="chart-holder-bubble-kind">
                                  <span className="chart-holder-bubble-fill">
                                    {pin.kind === 'entry' ? 'IN' : 'OUT'}
                                  </span>
                                </span>
                              </button>
                              <span className="chart-holder-bubble-detail" aria-hidden={!open}>
                                {selectedHolder?.side ? (
                                  <span
                                    className={`chart-holder-bubble-side${selectedHolder.side === 'YES' ? ' is-yes' : ' is-no'}`}
                                  >
                                    {selectedHolder.side}
                                  </span>
                                ) : null}
                                <span className="chart-holder-bubble-price">{pin.cents}¢</span>
                                <span className="chart-holder-bubble-size">
                                  {formatCompactUsd(pin.sizeUsd)}
                                </span>
                              </span>
                            </div>
                            <span className="chart-holder-stem" aria-hidden />
                          </div>
                        )
                      })}
                    </div>
                  )
                }}
              </ChartContainer>
            )}
          </ChartStateView>
        </div>
      </div>

      <div className="chart-stat-strip">
          <div className="chart-stat">
            <span className="chart-stat-value">
              <RouletteStat
                key={ceremonyReveal ? 'bond-strip-0' : 'live-strip-0'}
                value={ceremonyReveal || isNewborn ? 0 : (volumeAmount ?? 0)}
                format={(v) => formatCompactUsd(Number(v))}
                shuffleKey={ceremonyReveal ? undefined : revealKey}
                spinDir={hopDir}
                delayMs={ceremonyReveal ? 0 : 80}
                spinMs={ceremonyReveal ? 0 : ceremonyStripSpinMs}
                slot="overview-strip-0"
              />
            </span>
            <span className="chart-stat-label">Volume</span>
          </div>
          <div className="chart-stat">
            <span
              className="chart-stat-value"
              style={
                ceremonyReveal || isNewborn
                  ? { color: chartTheme.neutral }
                  : shownStats
                    ? { color: shownStats.color }
                    : undefined
              }
            >
              <RouletteStat
                key={ceremonyReveal ? 'bond-strip-1' : 'live-strip-1'}
                value={ceremonyReveal || isNewborn ? 0 : shownStats ? Math.abs(shownStats.change) : 0}
                format={(v) =>
                  `${!ceremonyReveal && !isNewborn && shownStats && !shownStats.isPositive ? '-' : '+'}${Number(v).toFixed(1)}%`
                }
                shuffleKey={ceremonyReveal ? undefined : revealKey}
                spinDir={hopDir}
                delayMs={ceremonyReveal ? 0 : 110}
                spinMs={ceremonyReveal ? 0 : ceremonyStripSpinMs}
                slot="overview-strip-1"
              />
            </span>
            <span className="chart-stat-label">Change</span>
          </div>
          <div className="chart-stat">
            <span className="chart-stat-value">
              <RouletteStat
                key={ceremonyReveal ? 'bond-strip-2' : 'live-strip-2'}
                value={ceremonyReveal || isNewborn ? 0 : (shownStats?.buyTxs ?? 0)}
                format={(v) => Math.round(Number(v)).toLocaleString()}
                shuffleKey={ceremonyReveal ? undefined : revealKey}
                spinDir={hopDir}
                delayMs={ceremonyReveal ? 0 : 140}
                spinMs={ceremonyReveal ? 0 : ceremonyStripSpinMs}
                slot="overview-strip-2"
              />
            </span>
            <span className="chart-stat-label">Buy txs</span>
          </div>
          <div className="chart-stat">
            <span className="chart-stat-value">
              <RouletteStat
                key={ceremonyReveal ? 'bond-strip-3' : 'live-strip-3'}
                value={ceremonyReveal || isNewborn ? 0 : (shownStats?.sellTxs ?? 0)}
                format={(v) => Math.round(Number(v)).toLocaleString()}
                shuffleKey={ceremonyReveal ? undefined : revealKey}
                spinDir={hopDir}
                delayMs={ceremonyReveal ? 0 : 170}
                spinMs={ceremonyReveal ? 0 : ceremonyStripSpinMs}
                slot="overview-strip-3"
              />
            </span>
            <span className="chart-stat-label">Sell txs</span>
          </div>
        </div>
        {virality ? (
          <ViralityProgress
            track={virality}
            shuffleKey={dormantStats || ceremonyReveal ? null : revealKey}
            spinMs={stripSpinMs}
          />
        ) : null}
    </motion.div>
  )
}

export default memo(ChartPanel)
