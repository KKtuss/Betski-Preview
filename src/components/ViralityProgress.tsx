import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Eye, Heart, MessageCircle, Share2, type LucideIcon } from 'lucide-react'
import { formatCompactNumber } from '../utils/formatCompact'
import type { ViralityMetricKind } from '../types/discovery'
import {
  VIRALITY_METRIC_KINDS,
  VIRALITY_METRIC_LABELS,
  availableViralityMetrics,
  formatViralityMetrics,
  viralityMixWeights,
  type ResolvedVirality
} from '../utils/viralityTrack'
import { useMarketSwipe } from './MarketSwipeFrame'
import RouletteStat from './shared/RouletteStat'
import './ViralityProgress.css'

type ViralityProgressProps = {
  track: ResolvedVirality
  compact?: boolean
  /** Mix % under each metric icon. Defaults to on unless `compact`. */
  mixWeights?: boolean
  /**
   * Market hop id. Omit to follow the swipe. `null` keeps the figures inert
   * (prewarmed chart, bond payoff) so they don't burn the shared reels.
   */
  shuffleKey?: string | number | null
  spinMs?: number
}

const METRIC_ICONS: Record<ViralityMetricKind, LucideIcon> = {
  views: Eye,
  likes: Heart,
  shares: Share2,
  comments: MessageCircle
}

/** Same hop ease / duration family as wager-heatmap-pool-fill. */
const FILL_TRANSITION = { duration: 0.55, ease: [0.22, 1, 0.36, 1] as const }
/** How long each stat (and the combined mix) stays before the next one. */
const STAT_ROTATE_MS = 4200
/** After a tap, keep that choice before auto-rotate resumes. */
const STAT_ROTATE_HOLD_MS = 12000

export const ViralityProgress = ({
  track,
  compact = false,
  mixWeights,
  shuffleKey,
  spinMs = 760
}: ViralityProgressProps) => {
  const swipe = useMarketSwipe()
  const showWeights = mixWeights ?? !compact
  const hopKey = swipe?.hopKey ?? swipe?.marketId ?? 'boot'
  const spinDir = swipe?.dir ?? 1
  const reelKey = compact || shuffleKey === null ? null : (shuffleKey ?? hopKey)
  const available = useMemo(() => availableViralityMetrics(track.metrics), [track.metrics])
  const weightPct = useMemo(() => {
    const weights = viralityMixWeights(available, track.mix)
    return Object.fromEntries(
      available.map((kind) => [kind, Math.round((weights[kind] ?? 0) * 100)])
    ) as Partial<Record<ViralityMetricKind, number>>
  }, [available, track.mix])
  const availableKey = available.join(',')
  const [focus, setFocus] = useState<ViralityMetricKind | 'combined'>('combined')
  /** After a hop: icons light first; mix % slides up once Start/Now/Goal land. */
  const [weightsIn, setWeightsIn] = useState(reelKey == null)
  /** Keep the outgoing mix on screen until the % finishes sliding out. */
  const [shownWeightPct, setShownWeightPct] = useState(weightPct)
  const rotateHoldUntilRef = useRef(0)
  const availableRef = useRef(available)
  availableRef.current = available
  const pendingWeightPctRef = useRef(weightPct)
  pendingWeightPctRef.current = weightPct
  const weightsRevealTimerRef = useRef<number | null>(null)
  const weightSwapTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setFocus('combined')
    rotateHoldUntilRef.current = 0
  }, [availableKey, track.start, track.goal, hopKey])

  useEffect(() => {
    if (weightsRevealTimerRef.current != null) {
      window.clearTimeout(weightsRevealTimerRef.current)
      weightsRevealTimerRef.current = null
    }
    if (weightSwapTimerRef.current != null) {
      window.clearTimeout(weightSwapTimerRef.current)
      weightSwapTimerRef.current = null
    }
    if (!showWeights || reelKey == null) {
      setWeightsIn(true)
      setShownWeightPct(pendingWeightPctRef.current)
      return
    }
    // Icons only while the other figures reel; % slides out, swaps, then back in.
    setWeightsIn(false)
    const weightOutMs = 320
    weightSwapTimerRef.current = window.setTimeout(() => {
      weightSwapTimerRef.current = null
      setShownWeightPct(pendingWeightPctRef.current)
    }, weightOutMs)
    const revealAfter = Math.max(spinMs + 160, weightOutMs + 80)
    weightsRevealTimerRef.current = window.setTimeout(() => {
      weightsRevealTimerRef.current = null
      setWeightsIn(true)
    }, revealAfter)
    return () => {
      if (weightsRevealTimerRef.current != null) {
        window.clearTimeout(weightsRevealTimerRef.current)
        weightsRevealTimerRef.current = null
      }
      if (weightSwapTimerRef.current != null) {
        window.clearTimeout(weightSwapTimerRef.current)
        weightSwapTimerRef.current = null
      }
    }
  }, [reelKey, showWeights, spinMs])

  useEffect(() => {
    if (compact || available.length < 2) return
    const id = window.setInterval(() => {
      if (performance.now() < rotateHoldUntilRef.current) return
      setFocus((prev) => {
        const order = availableRef.current
        if (order.length < 2) return prev
        const cycle: Array<ViralityMetricKind | 'combined'> = ['combined', ...order]
        const index = cycle.indexOf(prev)
        return cycle[(index < 0 ? 0 : index + 1) % cycle.length]
      })
    }, STAT_ROTATE_MS)
    return () => window.clearInterval(id)
  }, [compact, available.length, availableKey])

  const shownMetric = focus !== 'combined' && available.includes(focus) ? focus : null
  const shown = shownMetric ? track.byMetric[shownMetric] : null
  const start = shown?.start ?? track.start
  const goal = shown?.goal ?? track.goal
  const current = shown?.current ?? track.current
  const nowPct = Math.min(100, goal > 0 ? (current / goal) * 100 : 0)
  const startPct = Math.min(nowPct, goal > 0 ? (start / goal) * 100 : 0)
  const reached = current >= goal
  const liveX = start > 0 ? current / start : 0
  const goalX = start > 0 ? goal / start : 0
  const metricLabel = shownMetric ? VIRALITY_METRIC_LABELS[shownMetric] : formatViralityMetrics(available)
  const accentMetric = shownMetric ?? (available.length > 0 ? 'combined' : null)

  /*
    Stay mounted like the wager pool bar. On hop / metric focus: snap to 0
    (no tween), then Framer-animate to target — remounting via key finished
    the grow-in while the swipe panel was still off-screen.
  */
  const [fillPct, setFillPct] = useState(0)
  const [markPct, setMarkPct] = useState(0)
  const [snap, setSnap] = useState(true)
  const prevHopRef = useRef<string | number | null>(null)
  const prevFocusRef = useRef<ViralityMetricKind | 'combined' | null>(null)

  useLayoutEffect(() => {
    const hopped = prevHopRef.current !== hopKey
    const focusChanged = prevFocusRef.current !== focus
    prevHopRef.current = hopKey
    prevFocusRef.current = focus

    if (hopped || focusChanged) {
      setSnap(true)
      setFillPct(0)
      setMarkPct(0)
      let inner = 0
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => {
          setSnap(false)
          setFillPct(nowPct)
          setMarkPct(startPct)
        })
      })
      return () => {
        cancelAnimationFrame(outer)
        cancelAnimationFrame(inner)
      }
    }

    setSnap(false)
    setFillPct(nowPct)
    setMarkPct(startPct)
    return undefined
  }, [hopKey, focus, nowPct, startPct])

  const reel = (
    value: number,
    format: (value: number | string) => string,
    slot: string,
    delayMs: number
  ) =>
    reelKey == null ? (
      format(value)
    ) : (
      <RouletteStat
        value={value}
        format={format}
        shuffleKey={reelKey}
        spinDir={spinDir}
        spinMs={spinMs}
        delayMs={delayMs}
        slot={slot}
      />
    )

  return (
    <section
      className={`virality-progress${reached ? ' is-hit' : ''}${compact ? ' virality-progress--compact' : ''}${showWeights ? ' virality-progress--weights' : ''}${showWeights && !weightsIn ? ' is-metric-lit' : ''}${showWeights && weightsIn ? ' is-weights-in' : ''}`}
      data-metric={accentMetric ?? undefined}
      aria-label={`Virality: ${formatCompactNumber(current)} of ${formatCompactNumber(goal)} ${metricLabel}. Started at ${formatCompactNumber(start)}.`}
    >
      <div className="virality-progress__head">
        <span className="chart-eyebrow virality-progress__kicker">Virality</span>
        <div className="virality-progress__metrics" role="tablist" aria-label="Virality metrics">
          {VIRALITY_METRIC_KINDS.map((kind) => {
            const Icon = METRIC_ICONS[kind]
            const enabled = available.includes(kind)
            const selected = shownMetric === kind
            const inCombined = focus === 'combined' && enabled
            const pct = shownWeightPct[kind]
            return (
              <button
                key={kind}
                type="button"
                role="tab"
                disabled={!enabled}
                aria-selected={selected}
                aria-label={
                  enabled
                    ? `${VIRALITY_METRIC_LABELS[kind]}${showWeights && pct != null ? `, ${pct}% of the mix` : ''}${selected ? ', showing this stat' : ''}`
                    : `${VIRALITY_METRIC_LABELS[kind]} was not selected for this wager`
                }
                title={enabled ? undefined : 'Not part of this wager’s virality goal'}
                className={`virality-progress__metric-btn virality-progress__metric-btn--${kind}${enabled ? '' : ' is-off'}${selected ? ' is-on' : ''}${inCombined ? ' is-mixed' : ''}`}
                onClick={() => {
                  if (!enabled) return
                  rotateHoldUntilRef.current = performance.now() + STAT_ROTATE_HOLD_MS
                  setFocus((prev) => (prev === kind ? 'combined' : kind))
                }}
              >
                <Icon size={compact ? 16 : 14} strokeWidth={2.35} />
                {showWeights ? (
                  <span
                    className="virality-progress__metric-pct"
                    aria-hidden={!weightsIn || !enabled || pct == null}
                  >
                    {pct != null ? (
                      <span className="virality-progress__metric-pct-inner">{`${pct}%`}</span>
                    ) : null}
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>
        <span className="virality-progress__mult">
          {reel(liveX, (v) => `${Number(v).toFixed(1)}×`, 'virality-live-x', 100)}
          <span className="virality-progress__mult-sep">/</span>
          {reel(goalX, (v) => `${Number(v).toFixed(1)}×`, 'virality-goal-x', 130)}
        </span>
      </div>

      <div
        className="virality-progress__bar"
        role="progressbar"
        aria-valuemin={start}
        aria-valuemax={goal}
        aria-valuenow={current}
      >
        <motion.div
          className="virality-progress__fill"
          initial={false}
          animate={{ width: `${fillPct}%` }}
          transition={snap ? { duration: 0 } : FILL_TRANSITION}
        />
        <motion.span
          className="virality-progress__mark virality-progress__mark--start"
          initial={false}
          animate={{ left: `${markPct}%`, opacity: fillPct > 0 ? 1 : 0.35 }}
          transition={snap ? { duration: 0 } : FILL_TRANSITION}
        />
        <span className="virality-progress__mark virality-progress__mark--goal" />
      </div>

      <div className="virality-progress__nums">
        <div className="virality-progress__stat">
          <span>Start</span>
          <strong>
            {reel(start, (v) => formatCompactNumber(Number(v)), 'virality-start', 80)}
          </strong>
        </div>
        <div className="virality-progress__stat is-now">
          <span>Now</span>
          <strong>
            {reel(current, (v) => formatCompactNumber(Number(v)), 'virality-now', 110)}
          </strong>
        </div>
        <div className="virality-progress__stat">
          <span>Goal</span>
          <strong>
            {reel(goal, (v) => formatCompactNumber(Number(v)), 'virality-goal', 140)}
          </strong>
        </div>
      </div>
    </section>
  )
}
