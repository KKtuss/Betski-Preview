import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Check, Pencil, X } from 'lucide-react'
import type { OpenBet, Wager, WagerFill } from '../types/discovery'
import { useHomeMobileLayout } from '../hooks/useHomeMobileLayout'
import LiquidityStrip from './LiquidityStrip'
import { FillAnyTopUpCard, type FillAnyTopUpPrompt } from './FillAnyTopUpOverlay'
import { formatCompactUsd } from '../utils/formatCompact'
import { getSelectedLineFills, getUserLinePins, resolveQuickBuy } from '../utils/wagerFills'
import { formatBandLabel, getPromotionProgress } from '../utils/wagerPromotion'
import { ChartCountdownDisplay } from './chart/ChartCountdown'
import { useMarketSwipe } from './MarketSwipeFrame'
import { useWagerCeremony } from './market/WagerCeremonyProvider'
import RouletteStat, { rememberRouletteSlot } from './shared/RouletteStat'
import { StatLabelReel } from './shared/StatLabelReel'
import { ViralityProgress } from './ViralityProgress'
import { resolveViralityTrack } from '../utils/viralityTrack'
import { playSfx } from '../audio/sfx'
import './WagerHeatmapPanel.css'
import './Panel.css'

const DEFAULT_QUICK_FILL_AMOUNTS = [25, 50, 100, 250]
const QUICK_FILL_PRESETS_KEY = 'betski.heatmapQuickFill.v1'

const normalizeQuickFillAmount = (raw: string, fallback: number) => {
  const n = parseInt(raw.replace(/[^0-9]/g, ''), 10)
  if (!Number.isFinite(n) || n <= 0) return fallback
  return n
}

const loadQuickFillAmounts = (): number[] => {
  if (typeof window === 'undefined') return [...DEFAULT_QUICK_FILL_AMOUNTS]
  try {
    const raw = localStorage.getItem(QUICK_FILL_PRESETS_KEY)
    if (!raw) return [...DEFAULT_QUICK_FILL_AMOUNTS]
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed) || parsed.length !== DEFAULT_QUICK_FILL_AMOUNTS.length) {
      return [...DEFAULT_QUICK_FILL_AMOUNTS]
    }
    return parsed.map((value, index) =>
      normalizeQuickFillAmount(String(value ?? ''), DEFAULT_QUICK_FILL_AMOUNTS[index] ?? 25)
    )
  } catch {
    return [...DEFAULT_QUICK_FILL_AMOUNTS]
  }
}

const saveQuickFillAmounts = (amounts: number[]) => {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(QUICK_FILL_PRESETS_KEY, JSON.stringify(amounts))
  } catch {
    /* ignore quota / private mode */
  }
}

type WagerHeatmapPanelProps = {
  wager: Wager
  selectedOdds: number
  fillTarget?: OpenBet
  fills: WagerFill[]
  onSelectOdds: (odds: number, fillTarget?: OpenBet) => void
  onFillSide?: (side: 'YES' | 'NO', amount: number, odds: number, matchFillId?: string) => void
  /** Skip mount fade when parent MarketSwipeFrame already owns the hop. */
  suppressMountMotion?: boolean
  /** True while this wager's bond ceremony is playing on this panel. */
  ceremonyActive?: boolean
  /** Peak tick is pivoting into the open-price hairline. */
  ceremonyRotating?: boolean
}

const WagerHeatmapPanel = ({
  wager,
  selectedOdds,
  fills,
  onSelectOdds,
  onFillSide,
  suppressMountMotion = false,
  ceremonyActive = false,
  ceremonyRotating = false
}: WagerHeatmapPanelProps) => {
  const swipe = useMarketSwipe()
  const ceremony = useWagerCeremony()
  const ceremonyPhaseClass =
    ceremonyActive && ceremony.phase !== 'idle' ? ` is-ceremony-${ceremony.phase}` : ''
  const hopKey = swipe?.hopKey ?? wager.id
  const hopDir = swipe?.dir ?? 1
  const isMobileLayout = useHomeMobileLayout()
  const hasMountedRef = useRef(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const interactiveRef = useRef<HTMLDivElement>(null)
  const [stripHoverOdds, setStripHoverOdds] = useState<number | null>(null)
  const [displayHoverOdds, setDisplayHoverOdds] = useState<number | null>(null)
  const [quickAmount, setQuickAmount] = useState(50)
  const [customAmount, setCustomAmount] = useState<string>('50')
  const [quickFillAmounts, setQuickFillAmounts] = useState<number[]>(() => loadQuickFillAmounts())
  const [draftQuickFillAmounts, setDraftQuickFillAmounts] = useState<string[]>(() =>
    loadQuickFillAmounts().map(String)
  )
  const [editingQuickFills, setEditingQuickFills] = useState(false)
  const [quickFlash, setQuickFlash] = useState<{ key: string; n: number } | null>(null)
  const amountDeltaSeq = useRef(0)
  const [amountDeltas, setAmountDeltas] = useState<{ id: number; text: string }[]>([])
  const [amountBump, setAmountBump] = useState(0)
  const [fillTopUp, setFillTopUp] = useState<FillAnyTopUpPrompt | null>(null)
  const [lineSelected, setLineSelected] = useState(false)
  // Only the heaviest 5-odds band counts toward the market, so the hero
  // number, the bar and the "to market" gap all read off that band.
  const promo = useMemo(() => getPromotionProgress(wager), [wager])
  const ceremonyBand = ceremonyActive && ceremony.subject ? ceremony.subject.band : promo.band
  // Pool bar fills to 100% on bond; freeze header figures so they don't jump
  // to "Live" / 100% and shove the countdown while WAGER MATCHING reels.
  const frozenHeaderRef = useRef<{
    volume: number
    remaining: number
    fillPct: number
  } | null>(null)
  if (ceremonyActive && !frozenHeaderRef.current) {
    frozenHeaderRef.current = {
      volume: promo.band.volume,
      remaining: promo.remaining,
      fillPct: promo.pct
    }
  }
  if (!ceremonyActive) frozenHeaderRef.current = null
  const headerVolume = frozenHeaderRef.current?.volume ?? promo.band.volume
  const headerRemaining = frozenHeaderRef.current?.remaining ?? promo.remaining
  const headerFillPct = frozenHeaderRef.current?.fillPct ?? promo.pct
  const fillPct = ceremonyActive && ceremony.subject ? 100 : promo.pct
  const poolGlow = Math.pow(Math.min(1, Math.max(0, fillPct / 100)), 2)
  const virality = useMemo(() => resolveViralityTrack(wager), [wager])
  const bandLocked = ceremonyActive && ceremony.atOrPast('lock')
  const stripLocked = ceremonyActive && ceremony.isLocked
  const forceFullMotion = ceremonyActive && !ceremony.reducedMotion
  /**
   * Roll four-column stats to 0 at collapse — same beat volume chrome leaves
   * fades — so they don't vanish earlier than the bar.
   */
  const zeroStrip =
    ceremonyActive &&
    ceremony.atOrPast('collapse')
  const stripShuffleKey = zeroStrip
    ? `ceremony-strip-zero:${ceremony.subject?.wagerId ?? wager.id}`
    : hopKey
  const stripLabels = [
    ['Goal', 'Volume'],
    ['Line', 'Change'],
    ['Friends', 'Buy txs'],
    ['Volume', 'Sell txs']
  ] as const
  /**
   * Keep the $ band figure on the heatmap through the whole bond. Chart payoff
   * inherits slot memory and rolls $→% only after axes have landed.
   */
  const heroValue = headerVolume
  const heroShuffleKey = hopKey
  const heroFormat = (v: number | string) => formatCompactUsd(Number(v))

  useEffect(() => {
    hasMountedRef.current = true
  }, [])

  useEffect(() => {
    setDisplayHoverOdds(null)
    setLineSelected(false)
    setFillTopUp(null)
  }, [wager.id])

  useEffect(() => {
    if (stripHoverOdds !== null) setDisplayHoverOdds(stripHoverOdds)
  }, [stripHoverOdds])

  const activeLineOdds = displayHoverOdds ?? selectedOdds
  const noLineOdds = 100 - activeLineOdds

  const handleSelectOdds = (odds: number, target?: OpenBet) => {
    setLineSelected(true)
    setDisplayHoverOdds(odds)
    onSelectOdds(odds, target)
  }

  const lineFills = useMemo(
    () => getSelectedLineFills(wager, fills, activeLineOdds),
    [wager, fills, activeLineOdds]
  )

  const selectedLineFills = useMemo(
    () => getSelectedLineFills(wager, fills, selectedOdds),
    [wager, fills, selectedOdds]
  )

  const yesAvailable = useMemo(
    () => lineFills.filter((fill) => fill.side === 'YES').reduce((sum, fill) => sum + fill.availableSize, 0),
    [lineFills]
  )

  const noAvailable = useMemo(
    () => lineFills.filter((fill) => fill.side === 'NO').reduce((sum, fill) => sum + fill.availableSize, 0),
    [lineFills]
  )

  const yesWagered = useMemo(
    () => lineFills.filter((fill) => fill.side === 'YES').reduce((sum, fill) => sum + fill.wageredSize, 0),
    [lineFills]
  )

  const noWagered = useMemo(
    () => lineFills.filter((fill) => fill.side === 'NO').reduce((sum, fill) => sum + fill.wageredSize, 0),
    [lineFills]
  )

  const friendCountAtLine = useMemo(() => {
    const handles = new Set(
      lineFills
        .filter((fill) => fill.counterpartyType === 'friend')
        .map((fill) => fill.counterpartyName.replace(/^@/, ''))
    )
    for (const buy of wager.friendBuys) {
      if (buy.oddsAt === activeLineOdds) handles.add(buy.handle.replace(/^@/, ''))
    }
    return handles.size
  }, [lineFills, wager.friendBuys, activeLineOdds])

  const lineVolume = useMemo(() => {
    const bet = wager.openBets.find((b) => b.yesOdds === activeLineOdds)
    return bet?.volume ?? 0
  }, [wager.openBets, activeLineOdds])

  // Seed shared hero + strip slots so payoff can roll stats→0 from the live
  // wager figures instead of flashing empty cells. Stop once the ignite zero
  // roll owns the slots.
  useLayoutEffect(() => {
    if (!ceremonyActive || zeroStrip) return
    rememberRouletteSlot('overview-hero', headerVolume, formatCompactUsd(headerVolume))
    rememberRouletteSlot(
      'overview-strip-0',
      wager.promotionThreshold,
      formatCompactUsd(wager.promotionThreshold)
    )
    rememberRouletteSlot('overview-strip-1', activeLineOdds, `${Math.round(activeLineOdds)}¢`)
    rememberRouletteSlot(
      'overview-strip-2',
      friendCountAtLine,
      Math.round(friendCountAtLine).toLocaleString()
    )
    rememberRouletteSlot('overview-strip-3', lineVolume, formatCompactUsd(lineVolume))
  }, [
    ceremonyActive,
    zeroStrip,
    headerVolume,
    wager.promotionThreshold,
    activeLineOdds,
    friendCountAtLine,
    lineVolume
  ])

  const lineDepthMax = Math.max(yesAvailable, noAvailable, 1)
  const yesDepthPct = Math.min(100, (yesAvailable / lineDepthMax) * 100)
  const noDepthPct = Math.min(100, (noAvailable / lineDepthMax) * 100)

  const handleFillSide = (side: 'YES' | 'NO', amount = quickAmount, matchFillId?: string) => {
    if (!lineSelected) return
    const bet = wager.openBets.find((b) => b.yesOdds === selectedOdds)
    setDisplayHoverOdds(null)
    onSelectOdds(selectedOdds, bet)
    onFillSide?.(side, amount, selectedOdds, matchFillId)
  }

  const requestFillSide = (side: 'YES' | 'NO') => {
    if (!lineSelected) return
    const amount = Math.max(0, Math.round(Number(customAmount) || quickAmount))
    if (amount <= 0) return
    const resolved = resolveQuickBuy({
      side,
      amount,
      yesOdds: selectedOdds,
      fills: selectedLineFills
    })
    if (resolved.kind === 'topup') {
      setFillTopUp({
        amount: resolved.amount,
        remaining: resolved.remaining,
        extra: resolved.extra,
        side,
        kind: 'line',
        lineOdds: selectedOdds,
        targetId: resolved.targetId
      })
      return
    }
    if (resolved.kind === 'match') {
      handleFillSide(side, resolved.amount, resolved.targetId)
      return
    }
    handleFillSide(side, resolved.amount)
  }

  const confirmFillTopUp = (useRemaining: boolean) => {
    if (!fillTopUp) return
    const amount = useRemaining ? fillTopUp.remaining : fillTopUp.amount
    setQuickAmount(amount)
    setCustomAmount(String(amount))
    const targetId = fillTopUp.targetId
    setFillTopUp(null)
    handleFillSide(fillTopUp.side, amount, targetId)
  }

  useEffect(() => {
    if (!fillTopUp) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFillTopUp(null)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [fillTopUp])

  const cancelQuickFillEditor = () => {
    setDraftQuickFillAmounts(quickFillAmounts.map(String))
    setEditingQuickFills(false)
  }

  const toggleQuickFillEditor = () => {
    if (editingQuickFills) {
      const next = draftQuickFillAmounts.map((value, index) =>
        normalizeQuickFillAmount(value, DEFAULT_QUICK_FILL_AMOUNTS[index] ?? 25)
      )
      setQuickFillAmounts(next)
      setDraftQuickFillAmounts(next.map(String))
      saveQuickFillAmounts(next)
      if (!next.includes(quickAmount)) {
        setQuickAmount(next[0] ?? 50)
        setCustomAmount(String(next[0] ?? 50))
      }
      setEditingQuickFills(false)
      return
    }
    setDraftQuickFillAmounts(quickFillAmounts.map(String))
    setEditingQuickFills(true)
  }

  const updateDraftQuickFill = (index: number, raw: string) => {
    setDraftQuickFillAmounts((prev) => {
      const next = [...prev]
      next[index] = raw.replace(/[^0-9]/g, '')
      return next
    })
  }

  const pulseQuickBtn = (key: string) => {
    setQuickFlash((prev) => ({ key, n: (prev?.n ?? 0) + 1 }))
  }

  const pulseAmountDelta = (text: string) => {
    const id = ++amountDeltaSeq.current
    setAmountDeltas((prev) => [...prev, { id, text }].slice(-3))
    setAmountBump(id)
  }

  const renderQuickLabel = (key: string, text: string) => {
    const pulse = quickFlash?.key === key ? quickFlash.n : 0
    return (
      <span key={pulse} className={pulse ? 'wager-heatmap-ticket-chip-hit' : undefined}>
        <span
          className="wager-heatmap-ticket-chip-label"
          onAnimationEnd={(event) => {
            if (event.animationName !== 'tf-quick-label') return
            setQuickFlash((prev) => (prev?.key === key && prev.n === pulse ? null : prev))
          }}
        >
          {text}
        </span>
      </span>
    )
  }

  const quickBuyTicket = (
    <div className={`wager-heatmap-ticket${editingQuickFills ? ' is-editing' : ''}${fillTopUp ? ' is-topup' : ''}`}>
      {fillTopUp ? (
        <FillAnyTopUpCard
          prompt={fillTopUp}
          onKeep={() => confirmFillTopUp(false)}
          onBump={() => confirmFillTopUp(true)}
        />
      ) : (
        <>
          <div className="wager-heatmap-ticket-input">
            <span
              className={`wager-heatmap-ticket-amount-hit${
                amountBump ? ` is-bump-${amountBump % 2}` : ''
              }`}
            >
              <span className="wager-heatmap-ticket-prefix" aria-hidden>
                $
              </span>
              <span className="wager-heatmap-ticket-value">
                <input
                  type="number"
                  value={customAmount}
                  style={{ width: `${Math.max(1, customAmount.length)}ch` }}
                  onChange={(e) => {
                    setCustomAmount(e.target.value)
                    const num = parseInt(e.target.value, 10)
                    if (!Number.isNaN(num)) setQuickAmount(num)
                  }}
                  className="wager-heatmap-ticket-field"
                  aria-label="Fill amount"
                  min={0}
                />
                {amountDeltas.length > 0 ? (
                  <span className="wager-heatmap-ticket-delta-anchor" aria-hidden>
                    <span className="wager-heatmap-ticket-delta-sizer">{customAmount}</span>
                    <span className="wager-heatmap-ticket-delta-stack">
                      {amountDeltas.map((delta, index) => (
                        <span
                          key={delta.id}
                          className="wager-heatmap-ticket-delta"
                          style={{
                            ['--tf-delta-rise' as string]: amountDeltas.length - 1 - index
                          }}
                          onAnimationEnd={(event) => {
                            if (event.animationName !== 'tf-amount-delta') return
                            setAmountDeltas((prev) => prev.filter((item) => item.id !== delta.id))
                          }}
                        >
                          {delta.text}
                        </span>
                      ))}
                    </span>
                  </span>
                ) : null}
              </span>
            </span>
            <span className="wager-heatmap-ticket-input-actions">
              {!editingQuickFills && (parseInt(customAmount, 10) || 0) > 0 ? (
                <button
                  type="button"
                  className="wager-heatmap-ticket-clear"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setCustomAmount('0')
                    setQuickAmount(0)
                  }}
                  aria-label="Clear fill amount"
                  title="Clear amount"
                >
                  <X size={13} strokeWidth={2.25} aria-hidden />
                </button>
              ) : null}
              <button
                type="button"
                className="wager-heatmap-ticket-edit"
                onClick={toggleQuickFillEditor}
                aria-label={editingQuickFills ? 'Save quick fill amounts' : 'Edit quick fill amounts'}
                title={editingQuickFills ? 'Save presets' : 'Edit presets'}
              >
                {editingQuickFills ? (
                  <Check size={14} strokeWidth={2.5} aria-hidden />
                ) : (
                  <Pencil size={13} strokeWidth={2.25} aria-hidden />
                )}
              </button>
            </span>
          </div>
          <div className="wager-heatmap-ticket-quick" role="group" aria-label="Quick fill amounts">
            {(editingQuickFills ? draftQuickFillAmounts : quickFillAmounts.map(String)).map(
              (amount, index) =>
                editingQuickFills ? (
                  <label
                    key={`edit-${index}`}
                    className="wager-heatmap-ticket-chip wager-heatmap-ticket-chip--edit"
                  >
                    <input
                      type="text"
                      inputMode="numeric"
                      value={amount}
                      onChange={(e) => updateDraftQuickFill(index, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          toggleQuickFillEditor()
                        }
                        if (e.key === 'Escape') {
                          e.preventDefault()
                          cancelQuickFillEditor()
                        }
                      }}
                      aria-label={`Quick fill preset ${index + 1}`}
                    />
                  </label>
                ) : (
                  <button
                    key={`preset-${index}-${amount}`}
                    type="button"
                    className={`wager-heatmap-ticket-chip${
                      quickFlash?.key === `fill-${index}` ? ' is-pulsing' : ''
                    }`}
                    onClick={() => {
                      const n = Number(amount)
                      if (!Number.isFinite(n) || n <= 0) return
                      const current = Math.max(0, parseInt(customAmount, 10) || 0)
                      const next = current + n
                      playSfx('amountAdd')
                      pulseQuickBtn(`fill-${index}`)
                      pulseAmountDelta(`+${n}`)
                      setQuickAmount(next)
                      setCustomAmount(String(next))
                    }}
                  >
                    {renderQuickLabel(`fill-${index}`, String(amount))}
                  </button>
                )
            )}
          </div>
          <div className="wager-heatmap-ticket-fills wager-heatmap-buyers">
            <button
              type="button"
              className="wager-line-fill-btn wager-line-fill-btn--no"
              onClick={() => requestFillSide('NO')}
              disabled={!lineSelected}
              title={lineSelected ? undefined : 'Select a line on the heatmap first'}
            >
              Fill any NO
            </button>
            <button
              type="button"
              className="wager-line-fill-btn wager-line-fill-btn--yes"
              onClick={() => requestFillSide('YES')}
              disabled={!lineSelected}
              title={lineSelected ? undefined : 'Select a line on the heatmap first'}
            >
              Fill any YES
            </button>
          </div>
        </>
      )}
    </div>
  )

  return (
    <motion.div
      ref={panelRef}
      className={`panel chart-panel chart-panel--open wager-heatmap-panel${ceremonyPhaseClass}${ceremonyRotating ? ' is-ceremony-rotating' : ''}${forceFullMotion ? ' is-ceremony-full-motion' : ''}`}
      initial={suppressMountMotion || hasMountedRef.current ? false : { opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        suppressMountMotion
          ? { duration: 0 }
          : { duration: 0.5, delay: 0.2 }
      }
      whileHover={
        ceremonyRotating || ceremonyActive
          ? undefined
          : { scale: 1, boxShadow: '0 12px 32px rgba(0, 0, 0, 0.5)' }
      }
    >
      <motion.div
        className="chart-header"
        initial={suppressMountMotion || hasMountedRef.current ? false : { opacity: 0 }}
        /* Always keep opacity under Framer at 1 during bond — `animate={false}`
           left the header unstyled / mid-tween and it read as missing. */
        animate={{ opacity: 1 }}
        transition={
          suppressMountMotion || ceremonyActive
            ? { duration: 0 }
            : { duration: 0.4, delay: 0.35 }
        }
      >
        <div className="chart-header-top">
          <div className="wager-heatmap-header-left">
            {/* Plain label only — never EyebrowReel here. Reel runs on the chart
                at payoff; a dual-line reel under overflow was blanking on trigger. */}
            <span
              className={`chart-eyebrow${ceremonyActive ? ' is-ceremony-eyebrow' : ''}`}
              aria-live="polite"
            >
              WAGER MATCHING
            </span>
          </div>
          <ChartCountdownDisplay
            resolutionTimestamp={wager.resolutionTimestamp}
            timeLeftLabel={wager.timeLeftLabel}
          />
        </div>
        <div className="chart-header-main">
          <div className="chart-price-row">
            <span className="chart-main-value">
              <RouletteStat
                value={heroValue}
                format={heroFormat}
                shuffleKey={heroShuffleKey}
                spinDir={hopDir}
                spinMs={800}
                slot="overview-hero"
              />
            </span>
            <span
              className={`wager-heatmap-band-chip${bandLocked ? ' is-locked' : ''}`}
              title={`Only volume inside a 5-odds window bonds a market. ${formatCompactUsd(ceremonyBand.volume)} of ${formatCompactUsd(wager.pool)} sits at ${formatBandLabel(ceremonyBand)}; it would open at ${ceremonyBand.peakOdds}¢.`}
            >
              {formatBandLabel(ceremonyBand)}
            </span>
          </div>
          <div className="wager-heatmap-bond-meta">
            <span className="wager-heatmap-bond-need">
              {headerRemaining > 0 ? (
                <>
                  <RouletteStat
                    value={headerRemaining}
                    format={(v) => formatCompactUsd(Number(v))}
                    shuffleKey={hopKey}
                    spinDir={hopDir}
                    delayMs={40}
                    spinMs={760}
                    slot="overview-aux"
                  />{' '}
                  <em>to market</em>
                </>
              ) : (
                'Live'
              )}
            </span>
            <span className="wager-heatmap-bond-pct">
              <RouletteStat
                value={Math.round(headerFillPct)}
                format={(v) => `${Math.round(Number(v))}%`}
                shuffleKey={hopKey}
                spinDir={hopDir}
                delayMs={70}
                spinMs={760}
                slot="overview-pct"
              />
            </span>
          </div>
        </div>
        <div className="wager-heatmap-pool-bar" aria-hidden="true">
          <motion.div
            className="wager-heatmap-pool-fill"
            animate={{ width: `${fillPct}%` }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            style={{ ['--pool-glow' as string]: poolGlow }}
          />
        </div>
      </motion.div>

      <div className="chart-frame">
        <div
          className="panel-content chart-content wager-heatmap-frame"
          ref={interactiveRef}
          onMouseLeave={isMobileLayout ? undefined : () => setDisplayHoverOdds(null)}
        >
          <div className="wager-heatmap-strip-wrap">
            <LiquidityStrip
              wager={wager}
              selectedOdds={selectedOdds}
              onSelect={handleSelectOdds}
              onHoverChange={setStripHoverOdds}
              size="large"
              userPins={getUserLinePins({ ...wager, fills })}
              promotionBand={ceremonyBand}
              revealKey={hopKey}
              ceremonyPhase={ceremonyActive ? ceremony.phase : 'idle'}
              ceremonyPeakOdds={ceremonyActive ? ceremony.subject?.openOdds : undefined}
              ceremonyLocked={stripLocked}
              ceremonyReducedMotion={ceremony.reducedMotion}
            />
          </div>

          {!isMobileLayout ? (
          <div className="wager-heatmap-axis">
            <div className="wager-line-depth" aria-hidden="true">
              <div className="wager-line-depth-side wager-line-depth-side--no">
                <motion.span
                  animate={{ width: `${noDepthPct}%` }}
                  transition={{ duration: 0.2 }}
                />
              </div>
              <div className="wager-line-depth-mid" />
              <div className="wager-line-depth-side wager-line-depth-side--yes">
                <motion.span
                  animate={{ width: `${yesDepthPct}%` }}
                  transition={{ duration: 0.2 }}
                />
              </div>
            </div>
            <div className="wager-heatmap-axis-meta">
              <span className="wager-heatmap-axis-odds wager-heatmap-axis-odds--no">
                {noLineOdds}¢ NO
              </span>
              <span className="wager-heatmap-axis-wagered">
                {formatCompactUsd(noWagered)} / {formatCompactUsd(yesWagered)}
              </span>
              <span className="wager-heatmap-axis-odds wager-heatmap-axis-odds--yes">
                {activeLineOdds}¢ YES
              </span>
            </div>
            {quickBuyTicket}
          </div>
          ) : (
            <>
              <div className="wager-heatmap-axis-meta">
                <span className="wager-heatmap-axis-odds wager-heatmap-axis-odds--no">
                  {noLineOdds}¢ NO
                </span>
                <span className="wager-heatmap-axis-wagered">
                  {formatCompactUsd(noWagered)} / {formatCompactUsd(yesWagered)}
                </span>
                <span className="wager-heatmap-axis-odds wager-heatmap-axis-odds--yes">
                  {activeLineOdds}¢ YES
                </span>
              </div>
              {quickBuyTicket}
            </>
          )}
        </div>
      </div>

      <div className="chart-stat-strip">
        <div className="chart-stat">
          <span className="chart-stat-value">
            <RouletteStat
              value={zeroStrip ? 0 : wager.promotionThreshold}
              format={(v) => formatCompactUsd(Number(v))}
              shuffleKey={stripShuffleKey}
              spinDir={hopDir}
              delayMs={40}
              spinMs={720}
              slot="overview-strip-0"
            />
          </span>
          {zeroStrip ? (
            <StatLabelReel
              key={`${stripShuffleKey}-0`}
              from={stripLabels[0][0]}
              to={stripLabels[0][1]}
              play={!ceremony.reducedMotion}
              delayMs={40}
            />
          ) : (
            <span className="chart-stat-label">{stripLabels[0][0]}</span>
          )}
        </div>
        <div className="chart-stat">
          <span className="chart-stat-value">
            <RouletteStat
              value={zeroStrip ? 0 : activeLineOdds}
              format={(v) =>
                zeroStrip ? `+${Number(v).toFixed(1)}%` : `${Math.round(Number(v))}¢`
              }
              shuffleKey={stripShuffleKey}
              spinDir={hopDir}
              delayMs={70}
              spinMs={720}
              slot="overview-strip-1"
            />
          </span>
          {zeroStrip ? (
            <StatLabelReel
              key={`${stripShuffleKey}-1`}
              from={stripLabels[1][0]}
              to={stripLabels[1][1]}
              play={!ceremony.reducedMotion}
              delayMs={70}
            />
          ) : (
            <span className="chart-stat-label">{stripLabels[1][0]}</span>
          )}
        </div>
        <div className="chart-stat">
          <span className="chart-stat-value">
            <RouletteStat
              value={zeroStrip ? 0 : friendCountAtLine}
              format={(v) => Math.round(Number(v)).toLocaleString()}
              shuffleKey={stripShuffleKey}
              spinDir={hopDir}
              delayMs={100}
              spinMs={720}
              slot="overview-strip-2"
            />
          </span>
          {zeroStrip ? (
            <StatLabelReel
              key={`${stripShuffleKey}-2`}
              from={stripLabels[2][0]}
              to={stripLabels[2][1]}
              play={!ceremony.reducedMotion}
              delayMs={100}
            />
          ) : (
            <span className="chart-stat-label">{stripLabels[2][0]}</span>
          )}
        </div>
        <div className="chart-stat">
          <span className="chart-stat-value">
            <RouletteStat
              value={zeroStrip ? 0 : lineVolume}
              format={(v) =>
                zeroStrip ? Math.round(Number(v)).toLocaleString() : formatCompactUsd(Number(v))
              }
              shuffleKey={stripShuffleKey}
              spinDir={hopDir}
              delayMs={130}
              spinMs={720}
              slot="overview-strip-3"
            />
          </span>
          {zeroStrip ? (
            <StatLabelReel
              key={`${stripShuffleKey}-3`}
              from={stripLabels[3][0]}
              to={stripLabels[3][1]}
              play={!ceremony.reducedMotion}
              delayMs={130}
            />
          ) : (
            <span className="chart-stat-label">{stripLabels[3][0]}</span>
          )}
        </div>
      </div>
      <ViralityProgress track={virality} spinMs={720} />
    </motion.div>
  )
}

export default WagerHeatmapPanel
