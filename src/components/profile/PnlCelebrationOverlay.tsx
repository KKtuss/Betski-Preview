import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion, useAnimationControls, type PanInfo } from 'framer-motion'
import { easeCliff, gsap, useGSAP } from '../../motion/gsapRuntime'
import { createPortal } from 'react-dom'
import { Send, ArrowLeft, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'
import { buildSparklineFromValues, TRADE_PIN_LAYOUT } from '../../charts/data/transformChartData'
import { buildCelebrationTradeSparkline } from '../../utils/profileChart'
import { formatHoldDuration, formatUsd, formatUsdSigned } from '../../utils/profileFormat'
import { estimateTradeXp, formatXpGained } from '../../utils/tradeXp'
import { onProfileMarketThumbError } from '../../utils/profileThumbnails'
import { getDisplayThumbnailUrl } from '../../utils/thumbnailProxy'
import { onAvatarError } from '../../utils/avatarUrl'
import { playBetResolved } from '../../audio/sfx'
import {
  cardsReadyAt,
  getBetResolvedTimeline,
  type BetResolvedTimeline
} from '../../audio/betResolvedTimeline'
import type { ProfileHighlightDeckClip, ProfileHighlightRow } from './ProfileHighlightsGrid'
import './PnlCelebrationOverlay.css'
import './ResolutionInboxOverlay.css'

export type PnlCelebrationSharePayload = {
  marketId?: string
  title: string
  side: 'YES' | 'NO'
  entry: number
  exit: number
  pnlUsd: number
  pnlPct: number
  chart: { value: number; timestamp: number }[]
  thumbnailUrls?: string[]
  thumbnailSrc?: string
  thumbnailFallbackSrc?: string
  videoUrl?: string
  previewSourceUrl?: string
  buyMs?: number
  sellMs?: number
  entrySizeUsd?: number
  exitSizeUsd?: number
  xpGained?: number
  traderHandle?: string
  traderAvatar?: string
}

type PnlCelebrationOverlayProps = {
  row: ProfileHighlightRow
  place: number
  trader: {
    avatarUrl: string
    /** Display as @handle, same as video containers. */
    handle: string
  }
  canGoPrev?: boolean
  canGoNext?: boolean
  onPrev?: () => void
  onNext?: () => void
  onClose: () => void
  onShare?: (payload: PnlCelebrationSharePayload) => void
  variant?: 'highlight' | 'resolution'
  hideNav?: boolean
  /** Fired when the PnL roulette lands. */
  onReady?: () => void
  /** Resolution stack: swipe up to the next card. */
  onSwipeUp?: () => void
  footerAction?: { label: string; onClick: () => void; onPress?: () => void } | null
  resolutionPhase?: 'peek' | 'play'
  onOpenPlay?: () => void
}

/** Clean 5-card podium stack: each deeper card peeks up + right. */
const DECK_COUNT = 5
const DECK_STEP_X = 8
const DECK_STEP_Y = -8
/** Peek uses the same card size as play - only Y offset differs. */
const RESOLUTION_PEEK_SCALE = 1
const RESOLUTION_PEEK_Y = 520
/** Extra drop below peek rest so the stack rises in from off-screen. */
const RESOLUTION_PEEK_ENTER_Y = 280
/** Play wait / handoff: park fully below the screen (not the peek lip). */
const RESOLUTION_BELOW_Y = RESOLUTION_PEEK_Y + RESOLUTION_PEEK_ENTER_Y
const CHART_W = 300
const CHART_H = 140
const CHART_PAD_X = 0
/** Top air for pin heads sitting above the line. */
const CHART_PAD_TOP = 20
/** Keep chart zero above the on-card mark / trader row. */
const CHART_PAD_BOTTOM = 56

/**
 * Storyboard beats (seconds) — highlight variant.
 * Resolution play uses the four audio dings instead (see `story` below).
 */
const BEAT = {
  thumbStart: 0.16,
  thumbStagger: 0.1,
  chart: 0.72,
  chartDraw: 1.55,
  title: 0.95,
  entry: 1.35,
  exit: 1.95,
  meta: 2.15,
  pnl: 2.2,
  footer: 2.55
} as const

/** Map a resolved-bet clip's four dings onto celebration stages. */
const storyFromDings = (timeline: BetResolvedTimeline) => {
  const [d1, d2, d3, d4] = timeline.dings
  const thumbWindow = Math.max(0.12, d2 - d1)
  const readyAt = cardsReadyAt(timeline, DECK_COUNT)
  return {
    // Cards rise so the front lands on ding 1
    thumbStart: Math.max(0, d1 - Math.max(0, DECK_COUNT - 1) * Math.min(0.09, thumbWindow / Math.max(1, DECK_COUNT))),
    thumbStagger: Math.min(0.09, thumbWindow / Math.max(1, DECK_COUNT)),
    // Title + PnL wait for the stack — gated separately via frontRisen
    title: readyAt,
    pnl: readyAt,
    // Chart: start at ding 1, reach entry at ding 2, exit at ding 3 (see clip keyframes)
    chart: d1,
    chartDraw: Math.max(0.2, d3 - d1),
    // Ding 2 — entry
    entry: d2,
    // Ding 3 — exit
    exit: d3,
    // Ding 4 — exit potential / held / XP + PnL lock
    meta: d4,
    footer: d4 + 0.12
  }
}

const ROULETTE_SPIN_S = 2.2
const ROULETTE_DIGIT_TICKS = 32
/** Per-digit cascade — matches main-page action-button `staggerMs={90}`. */
const ROULETTE_DIGIT_STAGGER_S = 0.09
const ROULETTE_USD_LINE = 78
const ROULETTE_PCT_LINE = 34
const LAND_BURST_MS = 1300
/** Base window for lock UI; keep long enough for the soft rim breath to finish. */
const LOCK_HIT_BASE_MS = 1450
const DECK_WAVE_STAGGER_S = 0.09
const DECK_WAVE_LIFT_PX = 3
const DECK_WAVE_LIFT_S = 0.72
/** Optical center offset while claim space is reserved empty under the stack. */
const CLAIM_CENTER_Y = 38
/** Per-card fly-off target when claiming / advancing. */
const SWIPE_OUT_Y = '-120%'
const EXIT_STAGGER_S = 0.07
const EXIT_FLY_S = 0.38

const SPRING = { type: 'spring' as const, stiffness: 380, damping: 28 }
const SOFT = { type: 'spring' as const, stiffness: 260, damping: 30 }

const formatOdds = (price: number) => `${(price * 100).toFixed(1)}¢`
const formatPnlPct = (pnlPct: number) => `${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}%`

/** Absolute $ amount for roulette digits (sign rendered separately). */
const formatUsdAbs = (value: number) => {
  const abs = Math.abs(value)
  if (abs >= 1_000_000) return `$${(abs / 1_000_000).toFixed(2)}M`
  if (abs >= 1_000) return `$${(abs / 1_000).toFixed(1)}K`
  return `$${abs.toFixed(0)}`
}

const formatPnlPctAbs = (pnlPct: number) => `${Math.abs(pnlPct).toFixed(1)}%`

const hash01 = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453
  return x - Math.floor(x)
}

const buildDigitStrip = (target: string, ticks: number, seed: number) => {
  const strip: string[] = []
  for (let i = 0; i < ticks; i++) {
    strip.push(String(Math.floor(hash01(seed + i * 13.7 + target.charCodeAt(0)) * 10)))
  }
  strip.push(target)
  return strip
}

type DigitReelProps = {
  char: string
  lineH: number
  /** 'usd' | 'pct' — sizing only; avoid sharing typography class with strip cells */
  tone: 'usd' | 'pct'
  seed: number
  /** Delay after `go` flips true (stagger within the row). */
  staggerS: number
  go: boolean
  /** Swap to a static glyph so the final digit never depends on strip transform. */
  settled: boolean
  /** Absolute seconds from audio start — roll begins at tickTimes[0] when timed. */
  tickTimes?: number[]
  landAt?: number
  clockStart?: number | null
}

const charWidthMod = (char: string) => {
  if (char === '.') return ' is-dot'
  if (!/\d/.test(char)) return ' is-affix'
  return ''
}

const DigitReel = ({
  char,
  lineH,
  tone,
  seed,
  staggerS,
  go,
  settled,
  tickTimes,
  landAt,
  clockStart
}: DigitReelProps) => {
  const isDigit = /\d/.test(char)
  const widthMod = charWidthMod(char)
  const timed = Boolean(tickTimes && tickTimes.length > 0 && landAt != null)
  const rollStart = timed ? (tickTimes![0] ?? 0) + staggerS : 0
  const rollEnd = timed ? (landAt as number) + staggerS : 0
  const stepCount = timed
    ? Math.max(16, Math.round(10 + Math.max(0.4, rollEnd - rollStart) * 14))
    : ROULETTE_DIGIT_TICKS
  const strip = useMemo(
    () => (isDigit ? buildDigitStrip(char, stepCount, seed) : [char]),
    [char, isDigit, seed, stepCount]
  )
  // Dest at the top of the column; roll -maxY → 0 so glyphs drop in from above.
  const ordered = useMemo(() => [...strip].reverse(), [strip])
  const maxY = (ordered.length - 1) * lineH
  const stripRef = useRef<HTMLDivElement>(null)

  useGSAP(
    () => {
      if (!go || !isDigit || !timed || clockStart == null) return
      const node = stripRef.current
      if (!node) return
      if (settled) {
        gsap.set(node, { y: 0 })
        return
      }
      const elapsed = (performance.now() - clockStart) / 1000
      const duration = Math.max(0.001, rollEnd - rollStart)
      const tl = gsap.timeline()
      tl.fromTo(
        node,
        { y: -maxY },
        { y: 0, duration, ease: easeCliff },
        rollStart
      )
      tl.seek(elapsed)
    },
    { dependencies: [timed, go, isDigit, settled, clockStart, rollStart, rollEnd, maxY, staggerS] }
  )

  if (!isDigit) {
    return (
      <span
        className={`pnl-celeb-pnl-char pnl-celeb-pnl-char--${tone}${widthMod}`}
        style={{
          height: lineH,
          lineHeight: `${lineH}px`,
          opacity: go ? 1 : 0,
          transform: go ? 'none' : 'translateY(10px)',
          transition: `opacity 0.18s cubic-bezier(0.22, 1, 0.36, 1) ${go ? staggerS : 0}s, transform 0.18s cubic-bezier(0.22, 1, 0.36, 1) ${go ? staggerS : 0}s`
        }}
      >
        {char}
      </span>
    )
  }

  return (
    <motion.div
      className={`pnl-celeb-pnl-digit-reel pnl-celeb-pnl-digit-reel--${tone}${settled ? ' is-settled' : ''}`}
      style={{ height: lineH }}
      initial={{ opacity: 0 }}
      animate={{ opacity: go ? 1 : 0 }}
      transition={{ duration: 0.14, delay: go ? staggerS : 0 }}
    >
      {settled ? (
        <div
          className={`pnl-celeb-pnl-digit pnl-celeb-pnl-digit--${tone}`}
          style={{ height: lineH }}
        >
          {char}
        </div>
      ) : timed ? (
        <div ref={stripRef} className="pnl-celeb-pnl-strip" style={{ transform: `translateY(${-maxY}px)` }}>
          {ordered.map((v, i) => (
            <div
              key={`${i}-${v}`}
              className={`pnl-celeb-pnl-digit pnl-celeb-pnl-digit--${tone}`}
              style={{ height: lineH }}
            >
              {v}
            </div>
          ))}
        </div>
      ) : (
        <motion.div
          className="pnl-celeb-pnl-strip"
          initial={{ y: -maxY }}
          animate={{ y: go ? 0 : -maxY }}
          transition={
            go
              ? settled
                ? { duration: 0 }
                : {
                    duration: ROULETTE_SPIN_S,
                    delay: staggerS,
                    // Strong ease-out — speeds then hangs on the last digits.
                    ease: [0.05, 0.7, 0.1, 1]
                  }
              : { duration: 0 }
          }
        >
          {ordered.map((v, i) => (
            <div
              key={`${i}-${v}`}
              className={`pnl-celeb-pnl-digit pnl-celeb-pnl-digit--${tone}`}
              style={{ height: lineH }}
            >
              {v}
            </div>
          ))}
        </motion.div>
      )}
    </motion.div>
  )
}

/** Stable per-slot identity so swipe-reordering can animate positions instead of remounting media. */
type DeckSlot = ProfileHighlightDeckClip & { slotId: number }

const resolveDeckClips = (row: ProfileHighlightRow): ProfileHighlightDeckClip[] => {
  const clips = (row.deckClips ?? []).filter((c) => Boolean(getDisplayThumbnailUrl(c.thumbnailUrl)))
  if (clips.length >= DECK_COUNT) return clips.slice(0, DECK_COUNT)
  const seedThumb =
    clips[0]?.thumbnailUrl ?? getDisplayThumbnailUrl(row.thumbnailUrl)
  if (!seedThumb && clips.length === 0) return []
  const seedClip: ProfileHighlightDeckClip = clips[0] ?? {
    thumbnailUrl: seedThumb,
    videoUrl: undefined,
    sourceUrl: undefined
  }
  const base = clips.length > 0 ? clips : [seedClip]
  return Array.from({ length: DECK_COUNT }, (_, i) => base[i % base.length])
}

/** Card is discarded to the back of the stack — the next clip peeking behind it becomes the new front. */
const rotateDeckForward = (slots: DeckSlot[]): DeckSlot[] => {
  if (slots.length <= 1) return slots
  return [slots[slots.length - 1], ...slots.slice(0, -1)]
}

/** Inverse of rotateDeckForward — brings the deepest card back up to the front. */
const rotateDeckBackward = (slots: DeckSlot[]): DeckSlot[] => {
  if (slots.length <= 1) return slots
  return [...slots.slice(1), slots[0]]
}

const SWIPE_DISTANCE_PX = 44
const SWIPE_VELOCITY = 380

const resolvePnlPct = (row: ProfileHighlightRow) => {
  if (typeof row.pnlPct === 'number' && Number.isFinite(row.pnlPct)) return row.pnlPct
  if (row.buyPrice === 0) return 0
  return ((row.sellPrice - row.buyPrice) / row.buyPrice) * 100
}

type PnlRouletteProps = {
  usd: number
  pct: number
  isWin: boolean
  seed: number
  delayS: number
  onLand?: () => void
  /** When false, keep the reel hidden (e.g. waiting for the deck to finish rising). */
  armed?: boolean
  /** Absolute seconds from audio start — roll begins at tickTimes[0], locks at landAt. */
  tickTimes?: number[]
  landAt?: number
  clockStart?: number | null
}

/** Shockwave + flash that marks roulette lock-in (replaces the weak sparkle). */
const PnlLandBurst = ({ active, isWin, isFirst }: { active: boolean; isWin: boolean; isFirst: boolean }) => {
  if (!active) return null
  const tone = isWin ? (isFirst ? 'gold' : 'win') : 'loss'
  return (
    <div className={`pnl-celeb-land-burst is-${tone}`} aria-hidden>
      <div className="pnl-celeb-land-flash" />
      <div className="pnl-celeb-land-ring" />
      <div className="pnl-celeb-land-ring pnl-celeb-land-ring--late" />
      <div className="pnl-celeb-land-bloom" />
      <div className="pnl-celeb-land-bloom pnl-celeb-land-bloom--wide" />
      {Array.from({ length: 18 }, (_, i) => (
        <span
          key={i}
          className="pnl-celeb-land-shard"
          style={
            {
              '--shard-rot': `${(i / 18) * 360}deg`,
              '--shard-delay': `${i * 0.01}s`,
              '--shard-dist': `${0.18 + (i % 3) * 0.08}`
            } as CSSProperties
          }
        />
      ))}
    </div>
  )
}

/** Confetti shower — drifts outward from the PnL centre over ~1.3 s. */
const Confetti = ({ active, isWin, isFirst }: { active: boolean; isWin: boolean; isFirst: boolean }) => {
  if (!active) return null
  const tone = isWin ? (isFirst ? 'gold' : 'win') : 'loss'
  return (
    <div className={`pnl-celeb-confetti is-${tone}`} aria-hidden>
      {Array.from({ length: 14 }, (_, i) => (
        <span
          key={i}
          className="pnl-celeb-confetti-bit"
          style={
            {
              '--bit-rot': `${(i / 14) * 360}deg`,
              '--bit-delay': `${i * 0.04}s`,
              '--bit-dist': `${130 + (i % 5) * 44}px`,
              '--bit-drift': `${-22 + (i % 3) * 22}px`,
              '--bit-spin': `${(i % 2 === 0 ? 1 : -1) * (80 + (i % 4) * 40)}deg`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  )
}

const PnlRoulette = ({
  usd,
  pct,
  isWin,
  seed,
  delayS,
  onLand,
  armed = true,
  tickTimes,
  landAt,
  clockStart
}: PnlRouletteProps) => {
  const sign = isWin ? '+' : '-'
  const usdChars = useMemo(() => Array.from(formatUsdAbs(usd)), [usd])
  const pctChars = useMemo(() => Array.from(formatPnlPctAbs(pct)), [pct])
  const timed = Boolean(tickTimes && tickTimes.length > 0 && landAt != null)
  const [spinning, setSpinning] = useState(true)
  const [reelGo, setReelGo] = useState(false)
  const landed = useRef(false)

  const usdDigitCount = usdChars.filter((ch) => /\d/.test(ch)).length
  const pctDigitCount = pctChars.filter((ch) => /\d/.test(ch)).length
  const lastStaggerS = Math.max(0, Math.max(usdDigitCount, pctDigitCount) - 1) * ROULETTE_DIGIT_STAGGER_S
  const lastLandS = timed
    ? (landAt as number) + lastStaggerS
    : delayS + lastStaggerS + ROULETTE_SPIN_S

  const digitStagger = (chars: string[], index: number) => {
    if (!/\d/.test(chars[index])) return 0
    return chars.slice(0, index).filter((ch) => /\d/.test(ch)).length * ROULETTE_DIGIT_STAGGER_S
  }

  useEffect(() => {
    let cancelled = false
    landed.current = false
    setSpinning(true)

    if (!armed) {
      setReelGo(false)
      return
    }

    const start = timed
      ? window.setTimeout(() => {
          if (cancelled) return
          setReelGo(true)
        }, 0)
      : window.setTimeout(() => {
          if (cancelled) return
          setReelGo(true)
        }, delayS * 1000)

    const landDelayMs = timed && clockStart != null
      ? Math.max(0, lastLandS * 1000 - (performance.now() - clockStart) + 40)
      : (lastLandS + 0.04) * 1000
    const landTimer = window.setTimeout(
      () => {
        if (cancelled || landed.current) return
        landed.current = true
        setSpinning(false)
        onLand?.()
      },
      landDelayMs
    )

    return () => {
      cancelled = true
      window.clearTimeout(start)
      window.clearTimeout(landTimer)
    }
  }, [usd, pct, delayS, onLand, seed, lastLandS, timed, clockStart, armed])

  return (
    <motion.div
      className={`pnl-celeb-pnl${spinning ? ' is-spinning' : ' is-landed'}${isWin ? ' is-pos' : ' is-neg'}`}
      aria-label={`${formatUsdSigned(usd)} (${formatPnlPct(pct)})`}
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{
        opacity: armed ? 1 : 0,
        scale: !armed ? 0.9 : spinning ? 1 : timed ? [1, 1.45, 0.88, 1.08, 0.97, 1] : [1.12, 0.88, 1.06, 0.97, 1]
      }}
      transition={{
        opacity: { duration: 0.22, delay: 0, ease: [0.22, 1, 0.36, 1] },
        scale: spinning
          ? { duration: 0.22, delay: 0 }
          : timed
              ? { duration: 0.62, times: [0, 0.14, 0.36, 0.58, 0.80, 1], ease: [0.22, 1, 0.36, 1] }
              : { duration: 0.55, times: [0, 0.20, 0.50, 0.78, 1], ease: [0.16, 1, 0.3, 1] }
      }}
    >
      <div className="pnl-celeb-pnl-row pnl-celeb-pnl-row--usd">
        {/*
         * MOBILE GPU FIX: plain span + inline CSS transition, NOT motion.span.
         * Framer Motion adds will-change: opacity, transform directly onto motion.span
         * elements. When that element also has background-clip: text, Android Chrome
         * puts it in a GPU compositor tile where the text-clip paint op fails —
         * the gradient renders as a solid filled rectangle.
         * A plain span with CSS transition is temporarily GPU-promoted only during
         * the 160ms fade, then de-promoted. By the time color is revealed (post-spin)
         * the element is in normal paint flow and background-clip: text works.
         */}
        <span
          className="pnl-celeb-pnl-sign"
          aria-hidden
          style={{
            opacity: reelGo ? 1 : 0,
            transform: reelGo ? 'none' : 'translateY(10px)',
            transition: 'opacity 0.16s cubic-bezier(0.22, 1, 0.36, 1), transform 0.16s cubic-bezier(0.22, 1, 0.36, 1)'
          }}
        >
          {sign}
        </span>
        {usdChars.map((ch, i) => (
          <DigitReel
            key={`usd-${i}-${ch}`}
            char={ch}
            lineH={ROULETTE_USD_LINE}
            tone="usd"
            seed={seed + 11 + i * 97}
            staggerS={digitStagger(usdChars, i)}
            go={reelGo}
            settled={!spinning}
            tickTimes={timed ? tickTimes : undefined}
            landAt={timed ? landAt : undefined}
            clockStart={clockStart}
          />
        ))}
      </div>
      <div className="pnl-celeb-pnl-row pnl-celeb-pnl-row--pct">
        <span
          className="pnl-celeb-pnl-sign pnl-celeb-pnl-sign--pct"
          aria-hidden
          style={{
            opacity: reelGo ? 1 : 0,
            transform: reelGo ? 'none' : 'translateY(8px)',
            transition: 'opacity 0.16s cubic-bezier(0.22, 1, 0.36, 1), transform 0.16s cubic-bezier(0.22, 1, 0.36, 1)'
          }}
        >
          {sign}
        </span>
        {pctChars.map((ch, i) => (
          <DigitReel
            key={`pct-${i}-${ch}`}
            char={ch}
            lineH={ROULETTE_PCT_LINE}
            tone="pct"
            seed={seed + 29 + i * 91}
            staggerS={digitStagger(pctChars, i)}
            go={reelGo}
            settled={!spinning}
            tickTimes={timed ? tickTimes : undefined}
            landAt={timed ? landAt : undefined}
            clockStart={clockStart}
          />
        ))}
      </div>
    </motion.div>
  )
}

const PnlCelebrationOverlay = ({
  row,
  place,
  trader,
  canGoPrev = false,
  canGoNext = false,
  onPrev,
  onNext,
  onClose,
  onShare,
  variant = 'highlight',
  hideNav = false,
  onReady,
  onSwipeUp,
  footerAction = null,
  resolutionPhase = 'play',
  onOpenPlay
}: PnlCelebrationOverlayProps) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const isPeek = variant === 'resolution' && resolutionPhase === 'peek'
  const side = row.outcome ?? 'YES'
  const isWin = row.pnlUsd >= 0
  const isFirst = place === 1
  const pnlPct = resolvePnlPct(row)
  const resolvedTimeline: BetResolvedTimeline | null =
    variant === 'resolution' && resolutionPhase === 'play'
      ? getBetResolvedTimeline(row.pnlUsd)
      : null
  const spinTicks = useMemo(() => {
    if (!resolvedTimeline) return undefined
    // Continuous cliffhanger roll from cards-ready → land ding.
    return [cardsReadyAt(resolvedTimeline, DECK_COUNT)]
  }, [resolvedTimeline])
  const story = resolvedTimeline ? storyFromDings(resolvedTimeline) : BEAT
  const baseClips = useMemo(
    () => resolveDeckClips(row).map((clip, slotId) => ({ ...clip, slotId })),
    [row]
  )
  const [deckClips, setDeckClips] = useState<DeckSlot[]>(baseClips)
  const thumbs = useMemo(() => deckClips.map((c) => c.thumbnailUrl), [deckClips])
  const frontClip = deckClips[deckClips.length - 1]

  useEffect(() => {
    setDeckClips(baseClips)
  }, [baseClips])

  // Resolve playable MP4s from preview source links when the catalog only has thumbs.
  useEffect(() => {
    let cancelled = false
    const pending = baseClips.filter((clip) => !clip.videoUrl && Boolean(clip.sourceUrl))

    if (pending.length === 0) return

    void Promise.all(
      pending.map(async (clip) => {
        try {
          const res = await fetch(
            `/api/link-preview?url=${encodeURIComponent(clip.sourceUrl!)}`,
            { signal: AbortSignal.timeout(10000) }
          )
          if (!res.ok) return null
          const data = (await res.json()) as { videoUrl?: string | null }
          if (!data.videoUrl) return null
          return { slotId: clip.slotId, videoUrl: data.videoUrl }
        } catch {
          return null
        }
      })
    ).then((results) => {
      if (cancelled) return
      const hits = results.filter(Boolean) as { slotId: number; videoUrl: string }[]
      if (hits.length === 0) return
      // Match by stable slotId, not array position — the deck may have been reordered by a swipe by now.
      setDeckClips((prev) =>
        prev.map((clip) => {
          const hit = hits.find((h) => h.slotId === clip.slotId)
          return hit ? { ...clip, videoUrl: hit.videoUrl } : clip
        })
      )
    })

    return () => {
      cancelled = true
    }
  }, [baseClips])

  const particlesFired = useRef(false)
  const [landBurst, setLandBurst] = useState(false)
  const [confettiActive, setConfettiActive] = useState(false)
  const [lockHit, setLockHit] = useState(false)
  /** Stays true after roulette lands — drives white → Betski gradient color reveal. */
  const [colorRevealed, setColorRevealed] = useState(false)
  /** Delayed settle so the stack eases up for the claim button instead of snapping. */
  const [claimReady, setClaimReady] = useState(false)
  const [exiting, setExiting] = useState(false)
  /** Like riseFloor but inverted: peeks >= exitFloor have flown off. Starts at DECK_COUNT. */
  const [exitFloor, setExitFloor] = useState(DECK_COUNT)
  /** After claim/swipe, next stack enters from below instead of the peek lip. */
  const [enterFromBelow, setEnterFromBelow] = useState(false)
  const handoffRiseRef = useRef(false)
  const exitActionRef = useRef<(() => void) | null>(null)
  const stageKey = `${row.pairId ?? 'pair'}-${place}-${row.marketId ?? row.displayTitle}`

  const [peekIdle, setPeekIdle] = useState(false)

  useEffect(() => {
    if (!isPeek) {
      setPeekIdle(false)
      return
    }
    setPeekIdle(false)
    const t = window.setTimeout(() => setPeekIdle(true), 720)
    return () => window.clearTimeout(t)
  }, [isPeek, stageKey])

  const beginSwipeOut = useCallback((after: () => void) => {
    if (exitActionRef.current) return
    exitActionRef.current = after
    setExiting(true)
  }, [])

  const finishSwipeOut = useCallback(() => {
    const fn = exitActionRef.current
    if (!fn) return
    exitActionRef.current = null
    // Clear before advancing so the next PnL does not inherit the off-screen pose.
    setExiting(false)
    setExitFloor(DECK_COUNT)
    handoffRiseRef.current = true
    setEnterFromBelow(true)
    fn()
  }, [])

  // Swipe left/right on the card cycles which clip sits at the front of the deck —
  // arrow buttons move between PnLs; swiping picks the thumbnail for this PnL's card.
  const handleStagePanEnd = useCallback((_event: unknown, info: PanInfo) => {
    const { offset, velocity } = info
    if (variant === 'resolution' && Math.abs(offset.y) >= Math.abs(offset.x)) {
      if (offset.y <= -SWIPE_DISTANCE_PX || velocity.y <= -SWIPE_VELOCITY) {
        if (resolutionPhase === 'peek') onOpenPlay?.()
        else beginSwipeOut(() => (onSwipeUp ? onSwipeUp() : onClose()))
      }
      return
    }
    if (exiting) return
    if (Math.abs(offset.x) < Math.abs(offset.y)) return
    if (offset.x <= -SWIPE_DISTANCE_PX || velocity.x <= -SWIPE_VELOCITY) {
      setDeckClips((prev) => rotateDeckForward(prev))
    } else if (offset.x >= SWIPE_DISTANCE_PX || velocity.x >= SWIPE_VELOCITY) {
      setDeckClips((prev) => rotateDeckBackward(prev))
    }
  }, [variant, resolutionPhase, onOpenPlay, onSwipeUp, onClose, beginSwipeOut, exiting])

  // Exit: cards fly up back → front (same order as draw-up), then advance.
  useEffect(() => {
    if (!exiting) return
    setExitFloor(DECK_COUNT)
    const ids: number[] = []
    for (let order = 0; order < DECK_COUNT; order++) {
      const peek = DECK_COUNT - 1 - order
      ids.push(
        window.setTimeout(() => {
          setExitFloor((v) => Math.min(v, peek))
        }, Math.round(order * EXIT_STAGGER_S * 1000))
      )
    }
    // Advance once the last card is mostly gone; next stack rises immediately from below.
    const doneMs = Math.round((DECK_COUNT - 1) * EXIT_STAGGER_S * 1000 + EXIT_FLY_S * 1000 + 20)
    ids.push(window.setTimeout(() => finishSwipeOut(), doneMs))
    return () => ids.forEach((id) => window.clearTimeout(id))
  }, [exiting, finishSwipeOut])

  // Only true after this stageKey's entrance finishes — comparing keys avoids a stale
  // `true` on the first paint when arrows switch PnLs (overlay stays mounted).
  const [settledStageKey, setSettledStageKey] = useState<string | null>(null)
  const deckSettled = variant === 'resolution' || settledStageKey === stageKey

  const resolvedSfxKey = useRef<string | null>(null)
  const [playClock, setPlayClock] = useState<number | null>(null)
  const dingPulseControls = useAnimationControls()
  /**
   * Resolution deck rise floor: peeks with index >= riseFloor are up.
   * Starts at DECK_COUNT (none up); steps DECK_COUNT-1 → 0 so the back rises first
   * and the front card rises last.
   */
  const [riseFloor, setRiseFloor] = useState(DECK_COUNT)
  const frontRisen = riseFloor <= 0
  const showTitlePnl = variant !== 'resolution' || frontRisen

  useEffect(() => {
    if (enterFromBelow && frontRisen) setEnterFromBelow(false)
  }, [enterFromBelow, frontRisen])

  // Reset celebration beats when switching PnLs — keep the backdrop mounted.
  useEffect(() => {
    particlesFired.current = false
    setLandBurst(false)
    setConfettiActive(false)
    setLockHit(false)
    setColorRevealed(false)
    setClaimReady(false)
    setExiting(false)
    setExitFloor(DECK_COUNT)
    exitActionRef.current = null
    if (variant === 'resolution') {
      setRiseFloor(DECK_COUNT)
      setSettledStageKey(stageKey)
      return
    }
    setRiseFloor(0)
    setSettledStageKey(null)
    const entranceMs =
      (BEAT.thumbStart + Math.max(0, DECK_COUNT - 1) * BEAT.thumbStagger + 0.6) * 1000
    const t = window.setTimeout(() => setSettledStageKey(stageKey), entranceMs)
    return () => window.clearTimeout(t)
  }, [stageKey, variant])

  // After PnL locks: wait 1s, then reveal footer + claim + push the stack up together.
  useEffect(() => {
    if (!colorRevealed || variant !== 'resolution') {
      if (!colorRevealed) setClaimReady(false)
      return
    }
    const t = window.setTimeout(() => setClaimReady(true), 1000)
    return () => window.clearTimeout(t)
  }, [colorRevealed, variant])

  useLayoutEffect(() => {
    if (variant !== 'resolution' || resolutionPhase !== 'play') {
      setPlayClock(null)
      return
    }
    if (resolvedSfxKey.current === stageKey) return
    resolvedSfxKey.current = stageKey
    const t0 = performance.now()
    setPlayClock(t0)
    playBetResolved(row.pnlUsd)
  }, [variant, resolutionPhase, stageKey, row.pnlUsd])

  // Bounce the PnL shell on every audio ding.
  useEffect(() => {
    if (variant !== 'resolution' || resolutionPhase !== 'play' || !resolvedTimeline || playClock == null) {
      return
    }
    const ids = resolvedTimeline.dings.map((dingAt, i) => {
      const ms = Math.max(0, dingAt * 1000 - (performance.now() - playClock))
      return window.setTimeout(() => {
        // Last ding already has the land-scale punch on the PnL shell — don't
        // nest a second scale on the wrapper (phone compositor hitch).
        if (i === resolvedTimeline.dings.length - 1) return
        void dingPulseControls.start({
          scale: [1, 1.28, 0.88, 1.12, 0.97, 1],
          transition: {
            duration: 0.55,
            times: [0, 0.18, 0.38, 0.60, 0.82, 1],
            ease: [0.22, 1, 0.36, 1]
          }
        })
      }, ms)
    })
    return () => {
      ids.forEach((id) => window.clearTimeout(id))
    }
  }, [variant, resolutionPhase, resolvedTimeline, playClock, stageKey, dingPulseControls])

  // Thumbnails draw up back → front. Handoff rises immediately from below;
  // first play from peek stays ding-synced.
  useEffect(() => {
    if (variant !== 'resolution') {
      setRiseFloor(0)
      return
    }
    if (resolutionPhase !== 'play') {
      setRiseFloor(DECK_COUNT)
      return
    }
    setRiseFloor(DECK_COUNT)
    const handoff = handoffRiseRef.current
    handoffRiseRef.current = false
    const ids: number[] = []
    if (handoff) {
      for (let order = 0; order < DECK_COUNT; order++) {
        const peek = DECK_COUNT - 1 - order
        ids.push(
          window.setTimeout(() => {
            setRiseFloor((v) => Math.min(v, peek))
          }, Math.round(order * EXIT_STAGGER_S * 1000))
        )
      }
      return () => ids.forEach((id) => window.clearTimeout(id))
    }
    const timeline = getBetResolvedTimeline(row.pnlUsd)
    const [d1, d2] = timeline.dings
    const stagger = Math.min(0.09, Math.max(0.04, (d2 - d1) / Math.max(1, DECK_COUNT)))
    for (let order = 0; order < DECK_COUNT; order++) {
      const peek = DECK_COUNT - 1 - order
      // Back rises first; front (last) lands exactly on ding 1.
      const ms = Math.round(Math.max(0, d1 - (DECK_COUNT - 1 - order) * stagger) * 1000)
      ids.push(
        window.setTimeout(() => {
          setRiseFloor((v) => Math.min(v, peek))
        }, ms)
      )
    }
    return () => ids.forEach((id) => window.clearTimeout(id))
  }, [variant, resolutionPhase, row.pnlUsd, stageKey])

  const spark = useMemo(
    () =>
      buildCelebrationTradeSparkline({
        chart: row.chart,
        buyPrice: row.buyPrice,
        sellPrice: row.sellPrice,
        buyMs: row.buyMs ?? Date.now() - 2 * 60 * 60 * 1000,
        sellMs: row.sellMs ?? Date.now(),
        outcome: side,
        seed: 81001 + place * 997 + (row.marketId?.length ?? 0) * 17
      }),
    [row, place, side]
  )

  const holdMs = Math.max(0, (row.sellMs ?? Date.now()) - (row.buyMs ?? Date.now() - 2 * 60 * 60 * 1000))
  const holdLabel = formatHoldDuration(holdMs)
  const xpGained =
    typeof row.xpGained === 'number' && Number.isFinite(row.xpGained)
      ? Math.round(row.xpGained)
      : estimateTradeXp({
          entrySizeUsd: row.entrySizeUsd,
          pnlUsd: row.pnlUsd,
          pnlPct,
          holdMs
        })
  const xpLabel = formatXpGained(xpGained)

  const exitPotential = useMemo(() => {
    const entry = row.buyPrice * 100
    const exit = row.sellPrice * 100
    const peak = Math.max(spark.peakValue, entry, exit)
    const available = peak - entry
    if (available <= 0.05) {
      return { pct: exit >= entry ? 100 : 0, entry, exit, peak }
    }
    const captured = Math.max(0, exit - entry)
    const pct = Math.max(0, Math.min(100, (captured / available) * 100))
    return { pct, entry, exit, peak }
  }, [row.buyPrice, row.sellPrice, spark.peakValue])

  const paths = useMemo(
    () =>
      buildSparklineFromValues(spark.series, CHART_W, CHART_H, {
        paddingX: CHART_PAD_X,
        paddingTop: CHART_PAD_TOP,
        paddingBottom: CHART_PAD_BOTTOM,
        // Fill continues under the footer so PFP / mark sit on the green wash
        areaBottomY: CHART_H,
        // Chart warps horizontally so entry/exit always hit the same card slots.
        pinSlots: { buyIdx: spark.buyIdx, sellIdx: spark.sellIdx }
      }),
    [spark.series, spark.buyIdx, spark.sellIdx]
  )

  const strokePaint = `url(#pnlCelebStroke-${uid})`
  const COLOR_REVEAL = { duration: 0.65, ease: [0.22, 1, 0.36, 1] as const }
  // Clamp into the plotted range — an out-of-range index must never fall back to the
  // chart's raw edge, which used to shove the exit pin off the right side of the card.
  const clampPointIndex = (idx: number) => {
    if (paths.points.length === 0) return -1
    if (!Number.isFinite(idx)) return paths.points.length - 1
    return Math.max(0, Math.min(paths.points.length - 1, Math.round(idx)))
  }
  const buyPoint = paths.points[clampPointIndex(spark.buyIdx)]
  const sellPoint = paths.points[clampPointIndex(spark.sellIdx)]
  // X is a fixed card layout slot; only Y follows the path.
  const by = buyPoint?.y ?? CHART_H / 2
  const sy = sellPoint?.y ?? CHART_H / 2
  const entryLeft = `${TRADE_PIN_LAYOUT.entryFrac * 100}%`
  const entryTop = `${(by / CHART_H) * 100}%`
  const exitLeft = `${TRADE_PIN_LAYOUT.exitFrac * 100}%`
  const exitTop = `${(sy / CHART_H) * 100}%`

  /** Chart clip widths keyed to entry/exit reveal beats. */
  const chartClip = useMemo(() => {
    const start = story.chart
    const end = Math.max(start + 0.2, story.meta)
    const span = Math.max(0.001, end - start)
    const tEntry = Math.max(0.01, Math.min(0.98, (story.entry - start) / span))
    const tExit = Math.max(tEntry + 0.01, Math.min(0.99, (story.exit - start) / span))
    return {
      delay: start,
      duration: span,
      widths: [
        0,
        TRADE_PIN_LAYOUT.entryFrac * CHART_W,
        TRADE_PIN_LAYOUT.exitFrac * CHART_W,
        CHART_W
      ] as number[],
      times: [0, tEntry, tExit, 1] as number[]
    }
  }, [story.chart, story.entry, story.exit, story.meta])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (variant === 'resolution' && resolutionPhase === 'peek') {
        if (e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpenPlay?.()
        }
        return
      }
      if (e.key === 'ArrowLeft' && canGoPrev) onPrev?.()
      if (e.key === 'ArrowRight' && canGoNext) onNext?.()
    }
    window.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [onClose, canGoPrev, canGoNext, onPrev, onNext, variant, resolutionPhase, onOpenPlay])

  const lockHitMs =
    LOCK_HIT_BASE_MS + Math.max(0, deckClips.length - 1) * DECK_WAVE_STAGGER_S * 1000 + DECK_WAVE_LIFT_S * 1000 * 0.35

  useGSAP(
    () => {
      if (variant === 'resolution' && resolutionPhase !== 'play') return
      if (particlesFired.current) return
      const fallbackS = resolvedTimeline
        ? resolvedTimeline.landAt + 0.25
        : BEAT.pnl + ROULETTE_DIGIT_STAGGER_S * 10 + ROULETTE_SPIN_S + 0.25
      gsap.delayedCall(fallbackS, () => {
        if (particlesFired.current) return
        particlesFired.current = true
        setLandBurst(true)
        setConfettiActive(true)
        setColorRevealed(true)
        if (!resolvedTimeline) setLockHit(true)
        gsap.delayedCall(LAND_BURST_MS / 1000, () => setLandBurst(false))
        gsap.delayedCall((LAND_BURST_MS + 800) / 1000, () => setConfettiActive(false))
        if (!resolvedTimeline) gsap.delayedCall(lockHitMs / 1000, () => setLockHit(false))
        onReady?.()
      })
    },
    { dependencies: [stageKey, lockHitMs, onReady, variant, resolutionPhase, resolvedTimeline] }
  )

  const onRouletteLand = useCallback(() => {
    if (particlesFired.current) return
    particlesFired.current = true
    setLandBurst(true)
    setConfettiActive(true)
    setColorRevealed(true)
    if (!resolvedTimeline) setLockHit(true)
    gsap.delayedCall(LAND_BURST_MS / 1000, () => setLandBurst(false))
    gsap.delayedCall((LAND_BURST_MS + 800) / 1000, () => setConfettiActive(false))
    if (!resolvedTimeline) gsap.delayedCall(lockHitMs / 1000, () => setLockHit(false))
    onReady?.()
  }, [lockHitMs, onReady, resolvedTimeline])

  useGSAP(
    () => {
      if (!resolvedTimeline || resolutionPhase !== 'play' || playClock == null) return
      const delay = Math.max(0, resolvedTimeline.stingAt - (performance.now() - playClock) / 1000)
      gsap.delayedCall(delay, () => {
        setLockHit(true)
        gsap.delayedCall(lockHitMs / 1000, () => setLockHit(false))
      })
    },
    { dependencies: [resolvedTimeline, resolutionPhase, stageKey, lockHitMs, playClock] }
  )

  const handleShare = () => {
    const chart =
      row.chart && row.chart.length > 1
        ? row.chart
        : spark.series.map((v, i) => ({
            value: Math.min(99, Math.max(1, v)),
            timestamp: Date.now() - (spark.series.length - 1 - i) * 60_000
          }))
    onShare?.({
      marketId: row.marketId,
      title: row.displayTitle,
      side,
      entry: row.buyPrice,
      exit: row.sellPrice,
      pnlUsd: row.pnlUsd,
      pnlPct,
      chart,
      thumbnailUrls: thumbs,
      // Raw cover — the chat card proxies it. The front clip is the one on screen.
      thumbnailSrc: frontClip?.thumbnailUrl ?? row.thumbnailUrl,
      videoUrl: frontClip?.videoUrl,
      previewSourceUrl: frontClip?.sourceUrl,
      buyMs: row.buyMs,
      sellMs: row.sellMs,
      entrySizeUsd: row.entrySizeUsd,
      exitSizeUsd: row.exitSizeUsd,
      xpGained,
      traderHandle: trader.handle,
      traderAvatar: trader.avatarUrl
    })
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="pnl-celebration"
        className={`pnl-celeb-backdrop${isWin ? ' is-win' : ' is-loss'}${isFirst ? ' is-first' : ''}${variant === 'resolution' ? ' is-resolution' : ''}${isPeek ? ' is-peek' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={isPeek ? 'Settled bets' : `${row.displayTitle} trade result ${formatUsdSigned(row.pnlUsd)}`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.28 }}
        onClick={variant === 'resolution' ? undefined : onClose}
      >
        <button
          type="button"
          className="pnl-celeb-back"
          aria-label="Back"
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
        >
          <ArrowLeft size={24} strokeWidth={2.2} />
        </button>

        {/* screen flash removed — the land burst ring + scale punch + color reveal
            provide sufficient impact without the full-viewport color burst */}

        {onShare && !isPeek ? (
          <button
            type="button"
            className="pnl-celeb-share"
            aria-label="Share"
            onClick={(e) => {
              e.stopPropagation()
              handleShare()
            }}
          >
            <Send size={20} strokeWidth={2.2} />
          </button>
        ) : null}

        {!hideNav ? (
        <div
          className="pnl-celeb-nav"
          role="group"
          aria-label="Switch highlight"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={`pnl-celeb-nav-btn${!canGoPrev ? ' is-disabled' : ''}`}
            aria-label="Previous highlight"
            disabled={!canGoPrev}
            onClick={() => onPrev?.()}
          >
            <ChevronLeft size={28} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            className={`pnl-celeb-nav-btn${!canGoNext ? ' is-disabled' : ''}`}
            aria-label="Next highlight"
            disabled={!canGoNext}
            onClick={() => onNext?.()}
          >
            <ChevronRight size={28} strokeWidth={2.2} />
          </button>
        </div>
        ) : null}

        <AnimatePresence>
          {isPeek ? (
            <motion.div
              key="res-peek-copy"
              className="res-inbox-copy"
              initial={{ opacity: 0, scale: 0.55, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.80, y: -28 }}
              transition={{ type: 'spring', stiffness: 320, damping: 24, mass: 0.85 }}
            >
              <motion.div
                className="res-inbox-copy-idle"
                animate={{ y: [0, -6, 0] }}
                transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut', delay: 0.5 }}
              >
                <h2 className="res-inbox-title">Settled</h2>
                <p className="res-inbox-sub">your markets just resolved</p>
                <div className="res-inbox-sparks" aria-hidden>
                  {Array.from({ length: 6 }, (_, i) => (
                    <span
                      key={i}
                      className="res-inbox-spark"
                      style={{ '--spark-i': i } as CSSProperties}
                    />
                  ))}
                </div>
              </motion.div>
            </motion.div>
          ) : null}
        </AnimatePresence>
        <motion.div
          key={stageKey}
          className={`pnl-celeb-stage${lockHit ? ' is-lock-hit' : ''}${colorRevealed ? ' is-color-revealed' : ''}${isWin ? ' is-win' : ' is-loss'}${isFirst ? ' is-first' : ''}`}
          initial={
            variant === 'resolution'
              ? {
                  opacity: 1,
                  scale: 1,
                  // Start optically centered; claimReady glides the stack up.
                  y: resolutionPhase === 'play' ? CLAIM_CENTER_Y : 0
                }
              : { opacity: 0, scale: 0.94, y: 20 }
          }
          animate={{
            opacity: 1,
            scale: 1,
            y:
              variant === 'resolution' && resolutionPhase === 'play' && !claimReady
                ? CLAIM_CENTER_Y
                : 0
          }}
          transition={
            variant === 'resolution'
              ? {
                  y: { type: 'spring', stiffness: 160, damping: 26, mass: 0.95 },
                  opacity: { duration: 0 },
                  scale: { duration: 0 }
                }
              : { type: 'spring', stiffness: 220, damping: 26, delay: 0.02 }
          }
          onClick={(e) => {
            e.stopPropagation()
            if (exiting) return
            if (isPeek) onOpenPlay?.()
          }}
          drag={variant === 'resolution' && !exiting ? 'y' : false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={0.18}
          onPanEnd={handleStagePanEnd}
        >
          <AnimatePresence>
            {isPeek ? (
              <motion.button
                key="res-peek-arrow"
                type="button"
                className="res-inbox-arrow"
                aria-label="Open resolutions"
                initial={{
                  opacity: 0,
                  x: '-50%',
                  y: RESOLUTION_PEEK_Y + RESOLUTION_PEEK_ENTER_Y - 56
                }}
                animate={{
                  opacity: 1,
                  x: '-50%',
                  y: RESOLUTION_PEEK_Y - 56
                }}
                exit={{ opacity: 0, x: '-50%' }}
                transition={{ type: 'spring', stiffness: 260, damping: 28, mass: 0.95, delay: 0.06 }}
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenPlay?.()
                }}
              >
                <span className="res-inbox-arrow-icon">
                  <ChevronUp size={28} strokeWidth={2.4} />
                </span>
              </motion.button>
            ) : null}
          </AnimatePresence>
          <motion.div
            className="pnl-celeb-stage-punch"
            animate={{ scale: 1, y: 0 }}
          >
          {/* Phase 1 — clips rise from below, back → front, into a clean stack */}
          <div className="pnl-celeb-deck" aria-hidden>
            {deckClips.map((clip, i) => {
              const peek = deckClips.length - 1 - i
              const isFront = i === deckClips.length - 1
              const enterOrder = i
              const poster = getDisplayThumbnailUrl(clip.thumbnailUrl)
              const restX = peek * DECK_STEP_X
              const restY = peek * DECK_STEP_Y
              const peekY = restY + RESOLUTION_PEEK_Y
              const holdY = enterFromBelow ? restY + RESOLUTION_BELOW_Y : peekY
              // Back rises first (high peek), front (peek 0) last.
              const cardUp =
                variant !== 'resolution' || (resolutionPhase === 'play' && peek >= riseFloor)
              // Thumbnails stay black until each card is drawn up in play.
              const revealMedia = variant !== 'resolution' || cardUp
              // Full opacity while blank so translucent stack cards don't read as a grey bar.
              const stackOpacity = revealMedia
                ? isFront
                  ? 1
                  : Math.max(0.28, 0.55 - peek * 0.1)
                : 0.72
              // Front leads the lock wave; deeper cards follow.
              const waveDelay = peek * DECK_WAVE_STAGGER_S
              // Exit fly-off: back first (high peek), same order as draw-up.
              const cardGone = exiting && peek >= exitFloor
              return (
                <motion.div
                  key={`deck-slot-${clip.slotId}`}
                  className={`pnl-celeb-deck-card${isFront ? ' is-front' : ''}${revealMedia ? '' : ' is-blank'}`}
                  style={{ zIndex: i + 1, transformOrigin: '50% 100%' }}
                  initial={
                    variant === 'resolution'
                      ? {
                          opacity: enterFromBelow ? stackOpacity : 0,
                          x: restX,
                          y:
                            resolutionPhase === 'peek'
                              ? peekY + RESOLUTION_PEEK_ENTER_Y
                              : holdY,
                          // Peek preview stays small; play pulls up at full size (no grow).
                          scale: resolutionPhase === 'peek' ? RESOLUTION_PEEK_SCALE : 1,
                          rotate: 0
                        }
                      : {
                          opacity: 0,
                          x: restX,
                          y: restY + RESOLUTION_BELOW_Y,
                          rotate: 0
                        }
                  }
                  animate={
                    cardGone
                      ? {
                          opacity: 0,
                          x: restX,
                          y: SWIPE_OUT_Y,
                          scale: 0.96,
                          rotate: 0
                        }
                      : variant === 'resolution' && resolutionPhase === 'peek'
                        ? {
                            opacity: stackOpacity,
                            x: restX,
                            y: peekIdle ? [peekY, peekY - 5, peekY] : peekY,
                            scale: RESOLUTION_PEEK_SCALE,
                            rotate: 0
                          }
                        : variant === 'resolution' && !cardUp
                          ? {
                              opacity: stackOpacity,
                              x: restX,
                              y: holdY,
                              scale: 1,
                              rotate: 0
                            }
                          : lockHit
                            ? {
                                opacity: stackOpacity,
                                x: restX,
                                y: [restY, restY - DECK_WAVE_LIFT_PX, restY],
                                scale: 1,
                                rotate: 0
                              }
                            : {
                                opacity: stackOpacity,
                                x: restX,
                                y: restY,
                                scale: 1,
                                rotate: 0
                              }
                  }
                  transition={
                    cardGone
                      ? {
                          y: { duration: EXIT_FLY_S, ease: [0.33, 1, 0.28, 1], delay: 0 },
                          opacity: { duration: EXIT_FLY_S * 0.85, ease: 'easeIn', delay: 0 },
                          scale: { duration: EXIT_FLY_S, delay: 0 }
                        }
                      : lockHit && cardUp
                      ? {
                          y: {
                            duration: DECK_WAVE_LIFT_S,
                            delay: waveDelay,
                            ease: [0.22, 1, 0.36, 1],
                            times: [0, 0.38, 1]
                          },
                          opacity: { duration: 0.2 },
                          x: { duration: 0.2 },
                          scale: { duration: 0.2 },
                          rotate: { duration: 0.2 }
                        }
                      : variant === 'resolution' && resolutionPhase === 'peek'
                        ? peekIdle
                          ? {
                              y: {
                                duration: 3.6,
                                repeat: Infinity,
                                ease: 'easeInOut',
                                // Back cards lead — same direction as the rise wave.
                                delay: peek * 0.16
                              },
                              opacity: { duration: 0.2 },
                              x: { duration: 0.2 },
                              scale: { duration: 0.2 }
                            }
                          : {
                              type: 'spring',
                              stiffness: 260,
                              damping: 28,
                              mass: 0.95,
                              delay: peek * 0.05,
                              opacity: { duration: 0.35, delay: peek * 0.05 }
                            }
                      : variant === 'resolution'
                        ? {
                            type: 'spring',
                            stiffness: 380,
                            damping: 28,
                            // Snap to full size before/as the rise so the stack doesn't "inflate".
                            scale: { type: 'tween', duration: 0.12, ease: 'easeOut' }
                          }
                        : deckSettled
                          ? { type: 'spring', stiffness: 340, damping: 30 }
                          : {
                              ...SPRING,
                              delay: story.thumbStart + enterOrder * story.thumbStagger,
                              opacity: {
                                duration: 0.32,
                                delay: story.thumbStart + enterOrder * story.thumbStagger
                              }
                            }
                  }
                >
                  {/* Only the front card plays. The stack behind it sits at <=0.55 opacity
                      with a sliver showing, so posters read identically — and five
                      concurrent decoders is past what phones will actually service. */}
                  {clip.videoUrl && isFront ? (
                    <video
                      src={clip.videoUrl}
                      poster={poster}
                      muted
                      loop
                      playsInline
                      autoPlay
                      preload="metadata"
                    />
                  ) : (
                    <img
                      src={poster}
                      alt=""
                      loading="eager"
                      referrerPolicy="no-referrer"
                      onError={onProfileMarketThumbError}
                    />
                  )}
                  <div className={`pnl-celeb-deck-shade${isFront ? ' is-front' : ' is-stack'}`} />
                </motion.div>
              )
            })}
          </div>

          {/* Face + crown ride the front card’s lock wave so content doesn’t float off the stack */}
          {!isPeek ? (
          <motion.div
            className="pnl-celeb-front-ride"
            style={{ transformOrigin: '50% 100%' }}
            initial={
              variant === 'resolution' && !frontRisen
                ? { y: enterFromBelow ? RESOLUTION_BELOW_Y : RESOLUTION_PEEK_Y, scale: 1, opacity: 1 }
                : false
            }
            animate={
              exiting && exitFloor <= 0
                ? { y: SWIPE_OUT_Y, scale: 0.96, opacity: 0 }
                : lockHit
                  ? { y: [0, -DECK_WAVE_LIFT_PX, 0], scale: 1, opacity: 1 }
                  : frontRisen
                    ? { y: 0, scale: 1, opacity: 1 }
                    : { y: enterFromBelow ? RESOLUTION_BELOW_Y : RESOLUTION_PEEK_Y, scale: 1, opacity: 1 }
            }
            transition={
              exiting && exitFloor <= 0
                ? { duration: EXIT_FLY_S, ease: [0.33, 1, 0.28, 1] }
                : lockHit
                  ? {
                      duration: DECK_WAVE_LIFT_S,
                      ease: [0.22, 1, 0.36, 1],
                      times: [0, 0.38, 1]
                    }
                  : variant === 'resolution'
                    ? {
                        type: 'spring',
                        stiffness: 380,
                        damping: 28,
                        scale: { duration: 0 }
                      }
                    : { duration: 0.2 }
            }
          >
          <AnimatePresence>
            {lockHit ? (
              <motion.div
                key="deck-rim"
                className={`pnl-celeb-deck-rim${isWin ? ' is-win' : ' is-loss'}${isFirst ? ' is-first' : ''}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 0.42, 0.28, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1.4, times: [0, 0.22, 0.55, 1], ease: [0.33, 1, 0.28, 1] }}
                aria-hidden
              />
            ) : null}
            {lockHit ? (
              <motion.div
                key="lock-wash"
                className={`pnl-celeb-lock-wash${isWin ? ' is-win' : ' is-loss'}${isFirst ? ' is-first' : ''}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 0.7, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1.1, times: [0, 0.3, 1], ease: [0.33, 1, 0.28, 1] }}
                aria-hidden
              />
            ) : null}
          </AnimatePresence>
          <div className="pnl-celeb-face">
            {/* Market name + side — slide from top */}
            <motion.div
              className="pnl-celeb-head"
              initial={{ opacity: 0, y: -36 }}
              animate={showTitlePnl ? { opacity: 1, y: 0 } : { opacity: 0, y: -36 }}
              transition={{ ...SPRING, delay: variant === 'resolution' ? 0.04 : story.title }}
            >
              <h2 className="pnl-celeb-title">{row.displayTitle}</h2>
              <span className={`pnl-celeb-side pnl-celeb-side--${side.toLowerCase()}`}>
                Side: {side}
              </span>
            </motion.div>

            {/* PnL — roulette reel that lands on the real result */}
            <div className="pnl-celeb-pnl-wrap">
              <PnlLandBurst active={landBurst} isWin={isWin} isFirst={isFirst} />
              <Confetti active={confettiActive} isWin={isWin} isFirst={isFirst} />
              <motion.div className="pnl-celeb-pnl-ding-pulse" animate={dingPulseControls} initial={{ scale: 1 }}>
                <PnlRoulette
                  key={`roulette-${stageKey}`}
                  usd={row.pnlUsd}
                  pct={pnlPct}
                  isWin={isWin}
                  seed={81001 + place * 997 + (row.marketId?.length ?? 0) * 17}
                  delayS={story.pnl}
                  armed={showTitlePnl}
                  tickTimes={spinTicks}
                  landAt={resolvedTimeline?.landAt}
                  clockStart={playClock}
                  onLand={onRouletteLand}
                />
              </motion.div>
            </div>

            <motion.div
              className="pnl-celeb-meta"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ ...SOFT, delay: story.meta }}
            >
              <span className="pnl-celeb-meta-label pnl-celeb-meta-hold-label">Held</span>
              <span className="pnl-celeb-meta-label pnl-celeb-meta-exit-label">Exit potential</span>
              <span className="pnl-celeb-meta-label pnl-celeb-meta-xp-label">XP gained</span>

              <span className="pnl-celeb-meta-value pnl-celeb-meta-hold-value">{holdLabel}</span>
              <div className="pnl-celeb-exit-stack">
                <span className="pnl-celeb-meta-value pnl-celeb-meta-exit-pct">
                  {Math.round(exitPotential.pct)}%
                </span>
                <div
                  className="pnl-celeb-exit-track"
                  aria-label={`Exit potential ${Math.round(exitPotential.pct)} percent`}
                >
                  <motion.div
                    className={`pnl-celeb-exit-fill${exitPotential.pct >= 85 ? ' is-hot' : ''}`}
                    initial={{ width: 0 }}
                    animate={{ width: `${exitPotential.pct}%` }}
                    transition={{ duration: 0.55, delay: story.meta + 0.12, ease: [0.22, 1, 0.36, 1] }}
                  />
                </div>
              </div>
              <span
                className={`pnl-celeb-meta-value pnl-celeb-xp-value${isWin ? ' is-pos' : ''}`}
                aria-label={`${xpGained} experience points gained`}
              >
                {xpLabel}
              </span>

              <div className="pnl-celeb-exit-gauge-note">
                Peak {exitPotential.peak.toFixed(1)}¢ · exited {exitPotential.exit.toFixed(1)}¢
              </div>
            </motion.div>

            <div className="pnl-celeb-prices">
              <motion.div
                className="pnl-celeb-price-col"
                style={{ left: entryLeft }}
                initial={{ opacity: 0, y: 10, x: '-50%' }}
                animate={
                  lockHit
                    ? { opacity: 1, y: [0, -1, 0], x: '-50%', scale: [1, 1.02, 1] }
                    : { opacity: 1, y: 0, x: '-50%', scale: 1 }
                }
                transition={
                  lockHit
                    ? { duration: 0.32, ease: [0.22, 1, 0.36, 1] }
                    : { ...SPRING, delay: story.entry }
                }
              >
                <span className="pnl-celeb-price-label">Entry price</span>
                <span className="pnl-celeb-price-value">{formatOdds(row.buyPrice)}</span>
                {typeof row.entrySizeUsd === 'number' ? (
                  <span className="pnl-celeb-price-size">{formatUsd(row.entrySizeUsd)}</span>
                ) : null}
              </motion.div>
              <motion.div
                className="pnl-celeb-price-col pnl-celeb-price-col--exit"
                style={{ left: exitLeft }}
                initial={{ opacity: 0, y: 10, x: '-50%' }}
                animate={
                  lockHit
                    ? { opacity: 1, y: [0, -1, 0], x: '-50%', scale: [1, 1.02, 1] }
                    : { opacity: 1, y: 0, x: '-50%', scale: 1 }
                }
                transition={
                  lockHit
                    ? { duration: 0.32, delay: 0.03, ease: [0.22, 1, 0.36, 1] }
                    : { ...SPRING, delay: story.exit }
                }
              >
                <span className="pnl-celeb-price-label">Exit price</span>
                <span className="pnl-celeb-price-value">{formatOdds(row.sellPrice)}</span>
                {typeof row.exitSizeUsd === 'number' ? (
                  <span className="pnl-celeb-price-size">{formatUsd(row.exitSizeUsd)}</span>
                ) : null}
              </motion.div>
            </div>

            <motion.div
              className="pnl-celeb-chart"
              animate={
                lockHit
                  ? { opacity: [1, 0.92, 1] }
                  : { opacity: 1 }
              }
              transition={lockHit ? { duration: 0.42, ease: [0.22, 1, 0.36, 1] } : { duration: 0.2 }}
            >
              <svg
                className="pnl-celeb-chart-svg"
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                preserveAspectRatio="none"
                aria-hidden
              >
                <defs>
                  <linearGradient id={`pnlCelebStroke-${uid}`} x1="0" y1="0" x2="1" y2="0">
                    <motion.stop
                      offset="0%"
                      initial={false}
                      animate={{
                        stopColor: colorRevealed
                          ? isWin
                            ? '#ff528c'
                            : '#ff4d4d'
                          : '#ffffff'
                      }}
                      transition={COLOR_REVEAL}
                    />
                    <motion.stop
                      offset="100%"
                      initial={false}
                      animate={{
                        stopColor: colorRevealed
                          ? isWin
                            ? '#ff8f32'
                            : '#ff4d4d'
                          : '#ffffff'
                      }}
                      transition={COLOR_REVEAL}
                    />
                  </linearGradient>
                  <linearGradient id={`pnlCelebFill-${uid}`} x1="0" y1="0" x2="0" y2="1">
                    <motion.stop
                      offset="0%"
                      initial={false}
                      animate={{
                        stopColor: colorRevealed
                          ? isWin
                            ? '#ff8f32'
                            : '#ff4d4d'
                          : '#ffffff',
                        stopOpacity: colorRevealed ? 0.28 : 0.14
                      }}
                      transition={COLOR_REVEAL}
                    />
                    <motion.stop
                      offset="100%"
                      initial={false}
                      animate={{
                        stopColor: colorRevealed
                          ? isWin
                            ? '#ff528c'
                            : '#ff4d4d'
                          : '#ffffff',
                        stopOpacity: 0
                      }}
                      transition={COLOR_REVEAL}
                    />
                  </linearGradient>
                  <clipPath id={`pnlCelebClip-${uid}`}>
                    <motion.rect
                      x={0}
                      y={0}
                      height={CHART_H}
                      initial={{ width: 0 }}
                      animate={{ width: chartClip.widths }}
                      transition={{
                        duration: chartClip.duration,
                        delay: chartClip.delay,
                        times: chartClip.times,
                        ease: 'linear'
                      }}
                    />
                  </clipPath>
                </defs>
                <g clipPath={`url(#pnlCelebClip-${uid})`}>
                  {paths.areaPath ? (
                    <path d={paths.areaPath} fill={`url(#pnlCelebFill-${uid})`} />
                  ) : null}
                  {paths.linePath ? (
                    <path
                      d={paths.linePath}
                      fill="none"
                      stroke={strokePaint}
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}
                </g>
              </svg>

              {/* Outer shell owns position (FM must not overwrite pin transform) */}
              <div className="pnl-celeb-pin pnl-celeb-pin--in" style={{ left: entryLeft, top: entryTop }} aria-hidden>
                <motion.div
                  className="pnl-celeb-pin-inner"
                  initial={{ opacity: 0, y: -6 }}
                  animate={
                    lockHit
                      ? { opacity: 1, y: 0, scale: [1, 1.03, 1] }
                      : { opacity: 1, y: 0, scale: 1 }
                  }
                  transition={
                    lockHit
                      ? { duration: 0.36, ease: [0.22, 1, 0.36, 1] }
                      : { duration: 0.28, delay: story.entry }
                  }
                >
                  <div className="pnl-celeb-pin-stack">
                    <svg className="pnl-celeb-pin-chevron" viewBox="0 0 14 10" aria-hidden>
                      <path
                        d="M2.5 2.5 L7 7.2 L11.5 2.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="pnl-celeb-pin-stem" />
                  </div>
                  <span className="pnl-celeb-pin-dot" />
                </motion.div>
              </div>
              <div className="pnl-celeb-pin pnl-celeb-pin--out" style={{ left: exitLeft, top: exitTop }} aria-hidden>
                <motion.div
                  className="pnl-celeb-pin-inner"
                  initial={{ opacity: 0, y: -6 }}
                  animate={
                    lockHit
                      ? { opacity: 1, y: 0, scale: [1, 1.03, 1] }
                      : { opacity: 1, y: 0, scale: 1 }
                  }
                  transition={
                    lockHit
                      ? { duration: 0.36, delay: 0.03, ease: [0.22, 1, 0.36, 1] }
                      : { duration: 0.28, delay: story.exit }
                  }
                >
                  <div className="pnl-celeb-pin-stack">
                    <svg className="pnl-celeb-pin-chevron" viewBox="0 0 14 10" aria-hidden>
                      <path
                        d="M2.5 7.2 L7 2.5 L11.5 7.2"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="pnl-celeb-pin-stem" />
                  </div>
                  <span className="pnl-celeb-pin-dot" />
                </motion.div>
              </div>
            </motion.div>

            <motion.div
              className="pnl-celeb-footer"
              initial={{ opacity: 0, y: 14 }}
              animate={
                variant === 'resolution'
                  ? claimReady
                    ? { opacity: 1, y: 0 }
                    : { opacity: 0, y: 14 }
                  : { opacity: 1, y: 0 }
              }
              transition={
                variant === 'resolution'
                  ? { duration: 0.65, ease: [0.33, 1, 0.28, 1] }
                  : { ...SOFT, delay: story.footer }
              }
            >
              <div className="pnl-celeb-trader">
                <div className="pnl-celeb-trader-avatar">
                  <img
                    src={trader.avatarUrl}
                    alt=""
                    draggable={false}
                    referrerPolicy="no-referrer"
                    onError={onAvatarError}
                  />
                </div>
                <span className="pnl-celeb-trader-name">
                  @{trader.handle.replace(/^@/, '')}
                </span>
              </div>
              <div className="pnl-celeb-brand" aria-hidden>
                <span className="pnl-celeb-brand-mark" />
              </div>
            </motion.div>
          </div>
          </motion.div>
          ) : null}
          </motion.div>
        </motion.div>
        <AnimatePresence>
          {footerAction && !isPeek && claimReady && !exiting ? (
            <motion.div
              key="pnl-celeb-claim"
              className="pnl-celeb-claim-wrap"
              initial={{ opacity: 0, y: 56 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 72 }}
              transition={{
                opacity: { duration: 0.35, ease: [0.33, 1, 0.28, 1] },
                y: { type: 'spring', stiffness: 220, damping: 28, mass: 0.9 }
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className="pnl-celeb-claim"
                onPointerDown={(e) => {
                  if (e.button !== 0) return
                  footerAction.onPress?.()
                }}
                onClick={() => beginSwipeOut(() => footerAction.onClick())}
              >
                {footerAction.label}
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </motion.div>
    </AnimatePresence>,
    document.body
  )
}

export default PnlCelebrationOverlay
