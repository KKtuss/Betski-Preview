import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { EASE_CEREMONY, gsap, useGSAP } from '../motion/gsapRuntime'
import type { OpenBet, Wager } from '../types/discovery'
import { useHomeMobileLayout } from '../hooks/useHomeMobileLayout'
import { formatCompactUsd } from '../utils/formatCompact'
import { clamp } from '../utils/math'
import { clusterUserLinePins, type UserLinePin } from '../utils/wagerFills'
import { isOddsInBand, type PromotionBand } from '../utils/wagerPromotion'
import { playSliderClick } from '../audio/sfx'
import type { CeremonyState } from '../motion/wagerCeremony'
import './LiquidityStrip.css'

const STRIP_RANGE = { min: 1, max: 99 }
const NEARBY_THRESHOLD = 3
/** Rough heights used to decide above/below placement vs sticky Discovery headers. */
const HOVER_TOOLTIP_EST_HEIGHT = 52
const FILL_CHOICE_EST_HEIGHT = 148

export const oddsToStripPercent = (odds: number) =>
  ((odds - STRIP_RANGE.min) / (STRIP_RANGE.max - STRIP_RANGE.min)) * 100

export type LiquidityFillChoiceState = {
  odds: number
  nearbyBets: OpenBet[]
  selectFill: (bet: OpenBet) => void
  selectCreate: () => void
  dismiss: () => void
}

export type LiquidityStripProps = {
  wager: Pick<Wager, 'openBets'>
  selectedOdds: number
  onSelect: (odds: number, fillTarget?: OpenBet) => void
  onHoverChange?: (odds: number | null) => void
  /** Taller strip for main-page wager view */
  size?: 'compact' | 'large'
  /**
   * When true, the nearby-bets panel is not rendered inside the strip —
   * parent should host it via onFillChoiceChange (e.g. wager footer swap).
   */
  externalFillChoice?: boolean
  onFillChoiceChange?: (state: LiquidityFillChoiceState | null) => void
  /** Skip the hover float when the parent already shows odds on a moving hint line. */
  hideHoverTooltip?: boolean
  /** Current user's locked / matched lines on this strip. */
  userPins?: UserLinePin[]
  /** Shade the odds window whose stacked volume counts toward promotion. */
  promotionBand?: PromotionBand
  /** Remount bars and stagger them L→R (vertical market hop). */
  revealKey?: string
  /** Live bond ceremony phase — drives dim / collapse of the book. */
  ceremonyPhase?: CeremonyState
  ceremonyPeakOdds?: number
  ceremonyLocked?: boolean
  ceremonyReducedMotion?: boolean
}

/** Nearby open-bet picker — used inline (desktop) or in the wager footer (phone). */
export const LiquidityFillChoicePanel = ({
  odds,
  nearbyBets,
  selectFill,
  selectCreate,
  variant = 'popover',
  placement = 'above'
}: {
  odds: number
  nearbyBets: OpenBet[]
  selectFill: (bet: OpenBet) => void
  selectCreate: () => void
  variant?: 'popover' | 'mobile' | 'footer'
  placement?: 'above' | 'below'
}) => (
  <div
    className={
      variant === 'footer'
        ? 'liquidity-fill-choice liquidity-fill-choice--footer'
        : variant === 'mobile'
          ? 'liquidity-fill-choice liquidity-fill-choice--mobile'
          : `liquidity-fill-choice${placement === 'below' ? ' liquidity-fill-choice--below' : ''}`
    }
    data-sheet-no-swipe
    onPointerDown={stopSheetSwipe}
    onTouchStart={stopSheetSwipe}
    onClick={(e) => e.stopPropagation()}
  >
    <div className="liquidity-fill-title">Nearby open bets</div>
    <div className="liquidity-fill-options" data-sheet-no-swipe>
      {nearbyBets.map((bet) => (
        <button
          key={bet.yesOdds}
          type="button"
          className="liquidity-fill-option"
          onClick={(e) => {
            e.stopPropagation()
            selectFill(bet)
          }}
        >
          <span className="liquidity-fill-odds">
            <span className="liquidity-fill-verb">Fill</span>
            <span className="liquidity-fill-yes">{bet.yesOdds}¢</span>
            <span className="liquidity-fill-slash">/</span>
            <span className="liquidity-fill-no">{100 - bet.yesOdds}¢</span>
          </span>
          <span className="liquidity-fill-vol">{formatCompactUsd(bet.volume)}</span>
        </button>
      ))}
    </div>
    <button
      type="button"
      className="liquidity-fill-option liquidity-fill-new"
      onClick={(e) => {
        e.stopPropagation()
        selectCreate()
      }}
    >
      <span className="liquidity-fill-odds">
        <span className="liquidity-fill-verb">Create</span>
        <span className="liquidity-fill-yes">{odds}¢</span>
        <span className="liquidity-fill-slash">/</span>
        <span className="liquidity-fill-no">{100 - odds}¢</span>
      </span>
    </button>
  </div>
)

const stopSheetSwipe = (e: React.PointerEvent | React.TouchEvent) => {
  e.stopPropagation()
}

type LiquidityFillChoiceOverlayProps = {
  state: LiquidityFillChoiceState
  /** Viewport coords of the selected odds line. */
  anchor: { x: number; y: number; stripTop: number }
}

const OVERLAY_INSET = 12
const OVERLAY_FALLBACK = { w: 228, h: 156 }

const viewportBox = () => {
  const vv = window.visualViewport
  const left = vv?.offsetLeft ?? 0
  const top = vv?.offsetTop ?? 0
  const width = vv?.width ?? window.innerWidth
  const height = vv?.height ?? window.innerHeight
  return {
    left: left + OVERLAY_INSET,
    top: top + OVERLAY_INSET,
    right: left + width - OVERLAY_INSET,
    bottom: top + height - OVERLAY_INSET
  }
}

/** Compact picker hanging under the selected odds line — portaled so overflow cannot clip it. */
export const LiquidityFillChoiceOverlay = ({ state, anchor }: LiquidityFillChoiceOverlayProps) => {
  const [catcherReady, setCatcherReady] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState(OVERLAY_FALLBACK)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') state.dismiss()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [state])

  useEffect(() => {
    const t = window.setTimeout(() => setCatcherReady(true), 280)
    return () => window.clearTimeout(t)
  }, [])

  useLayoutEffect(() => {
    const el = cardRef.current
    if (!el) return
    const measure = () => {
      setSize({ w: el.offsetWidth, h: el.offsetHeight })
    }
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    window.addEventListener('resize', measure)
    window.visualViewport?.addEventListener('resize', measure)
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', measure)
      window.visualViewport?.removeEventListener('resize', measure)
    }
  }, [state.nearbyBets.length, state.odds])

  const view = viewportBox()
  const width = Math.min(size.w, view.right - view.left)
  const height = size.h
  let left = anchor.x - width / 2
  left = Math.min(Math.max(left, view.left), view.right - width)
  const spaceBelow = view.bottom - (anchor.y + 8)
  const placeBelow = spaceBelow >= height || anchor.stripTop - view.top < height + 8
  let top = placeBelow ? anchor.y + 8 : anchor.stripTop - height - 8
  top = Math.min(Math.max(top, view.top), view.bottom - height)
  const caretX = Math.min(Math.max(anchor.x - left, 18), Math.max(18, width - 18))

  return createPortal(
    <>
      <div
        className="liquidity-fill-overlay liquidity-fill-overlay--anchored"
        onClick={catcherReady ? state.dismiss : undefined}
        data-sheet-no-swipe
      />
      <motion.div
        ref={cardRef}
        className={`liquidity-fill-choice-anchor${placeBelow ? '' : ' liquidity-fill-choice-anchor--above'}`}
        role="dialog"
        aria-label="Nearby open bets"
        style={{ left, top }}
        initial={{ opacity: 0, y: placeBelow ? -6 : 6, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: placeBelow ? -4 : 4, scale: 0.97 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
        data-sheet-no-swipe
        onPointerDown={stopSheetSwipe}
        onTouchStart={stopSheetSwipe}
      >
        <span className="liquidity-fill-caret" style={{ left: caretX }} aria-hidden />
        <LiquidityFillChoicePanel
          odds={state.odds}
          nearbyBets={state.nearbyBets}
          selectFill={state.selectFill}
          selectCreate={state.selectCreate}
          variant="popover"
          placement={placeBelow ? 'below' : 'above'}
        />
      </motion.div>
    </>,
    document.body
  )
}

const LiquidityStrip = ({
  wager,
  selectedOdds,
  onSelect,
  onHoverChange,
  size = 'compact',
  externalFillChoice = false,
  onFillChoiceChange,
  hideHoverTooltip = false,
  userPins,
  promotionBand,
  revealKey,
  ceremonyPhase = 'idle',
  ceremonyPeakOdds,
  ceremonyLocked = false,
  ceremonyReducedMotion = false
}: LiquidityStripProps) => {
  const isMobileLayout = useHomeMobileLayout()
  const containerRef = useRef<HTMLDivElement>(null)
  const stripRef = useRef<HTMLDivElement>(null)
  const [hoverOdds, setHoverOdds] = useState<number | null>(null)
  const [draftOdds, setDraftOdds] = useState(selectedOdds)
  const [showFillChoice, setShowFillChoice] = useState(false)
  const [stripDragging, setStripDragging] = useState(false)
  const sliderTickOddsRef = useRef(selectedOdds)
  const [overlayPlacement, setOverlayPlacement] = useState<'above' | 'below'>('above')
  const [fillAnchor, setFillAnchor] = useState<{ x: number; y: number; stripTop: number } | null>(null)
  const [openPinKey, setOpenPinKey] = useState<string | null>(null)
  const hostFillExternally = externalFillChoice && isMobileLayout
  /** Heatmap + phone: portal to body. Overflow-hidden panels clip the desktop popover. */
  const portalFillChoice = !hostFillExternally && (isMobileLayout || size === 'large')
  const draftOddsRef = useRef(draftOdds)
  draftOddsRef.current = draftOdds
  const stripGestureRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    axis: 'x' | 'y' | null
    dragging: boolean
  } | null>(null)

  useEffect(() => {
    setDraftOdds(selectedOdds)
    if (!stripDragging) sliderTickOddsRef.current = selectedOdds
  }, [selectedOdds, stripDragging])

  const pinClusters = useMemo(() => clusterUserLinePins(userPins ?? []), [userPins])
  const betsKey = wager.openBets.map((bet) => `${bet.yesOdds}:${bet.volume}`).join('|')

  useGSAP(
    () => {
      const strip = stripRef.current
      if (!strip) return
      const width = strip.clientWidth
      const collapsing = ceremonyPhase === 'collapse'
      const bookCleared = ceremonyPhase === 'ignite' || ceremonyPhase === 'payoff'
      const armed = ceremonyPhase === 'arm' || ceremonyPhase === 'lock'
      const reduced = ceremonyReducedMotion
      const peak = ceremonyPeakOdds
      const bars = gsap.utils.toArray<HTMLElement>(':scope > .liquidity-strip-bar', strip)
      const band = strip.querySelector<HTMLElement>('.liquidity-strip-band')

      bars.forEach((el) => {
        const leftPct = Number(el.dataset.left)
        const odds = Number(el.dataset.odds)
        const isPeak = el.dataset.peak === '1'
        const inBand = el.dataset.inBand === '1'
        const collapseTarget = Number(el.dataset.collapse)
        const dx = ((collapseTarget - leftPct) / 100) * width
        gsap.killTweensOf(el)
        gsap.set(el, { transformOrigin: '50% 100%', xPercent: -50 })

        if (bookCleared) {
          gsap.set(el, { x: dx, scaleY: 0, opacity: 0 })
          return
        }
        if (collapsing) {
          const travelDelay = reduced
            ? 0
            : inBand && peak != null
              ? Math.abs(odds - peak) * 0.04
              : 0
          gsap.to(el, {
            x: dx,
            duration: reduced ? 0.2 : 0.55,
            delay: travelDelay,
            ease: EASE_CEREMONY
          })
          gsap.to(el, {
            scaleY: isPeak ? 0.12 : 0,
            opacity: 0,
            duration: reduced ? 0.2 : 0.4,
            delay: reduced ? 0 : 0.38,
            ease: EASE_CEREMONY
          })
          return
        }

        const dim = armed && !inBand
        const reveal = Boolean(revealKey) && ceremonyPhase === 'idle'
        gsap.fromTo(
          el,
          reveal
            ? { x: 0, scaleY: 0, opacity: 0 }
            : { x: 0, scaleY: 1, opacity: dim ? 0.18 : 1 },
          {
            x: 0,
            scaleY: 1,
            opacity: dim ? 0.18 : 1,
            duration: reduced ? 0.2 : reveal ? 0.72 : 0.45,
            delay: reveal ? (leftPct / 100) * 0.55 : 0,
            ease: EASE_CEREMONY
          }
        )
      })

      if (band) {
        gsap.killTweensOf(band)
        const collapsingBand = collapsing || bookCleared
        gsap.to(band, {
          opacity: collapsingBand ? 0 : 1,
          duration: reduced ? 0.2 : collapsing ? 0.4 : 0.35,
          delay: reduced || !collapsing ? 0 : 0.35,
          ease: EASE_CEREMONY
        })
      }
    },
    {
      dependencies: [ceremonyPhase, ceremonyReducedMotion, ceremonyPeakOdds, revealKey, betsKey],
      revertOnUpdate: false
    }
  )

  useEffect(() => {
    if (!openPinKey) return
    const stillThere = pinClusters.some((cluster) => `${cluster.yesOdds}:${cluster.side}` === openPinKey)
    if (!stillThere) {
      setOpenPinKey(null)
      return
    }
    const t = window.setTimeout(() => setOpenPinKey(null), 3600)
    return () => window.clearTimeout(t)
  }, [openPinKey, pinClusters])

  useEffect(() => {
    if (ceremonyPhase === 'collapse' || ceremonyPhase === 'ignite' || ceremonyPhase === 'payoff') {
      setOpenPinKey(null)
    }
  }, [ceremonyPhase])

  const previewOdds = isMobileLayout ? draftOdds : hoverOdds

  const closeFillChoice = useCallback(() => {
    setShowFillChoice(false)
    if (!isMobileLayout) setHoverOdds(null)
  }, [isMobileLayout])

  useEffect(() => {
    onHoverChange?.(previewOdds)
  }, [previewOdds, onHoverChange])

  useEffect(() => {
    if (!showFillChoice || portalFillChoice) return
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null
      if (containerRef.current?.contains(target)) return
      // External footer panel lives outside the strip container.
      if (
        target instanceof Element &&
        (target.closest('.liquidity-fill-choice') ||
          target.closest('.liquidity-fill-overlay') ||
          target.closest('.liquidity-fill-choice-anchor'))
      ) {
        return
      }
      closeFillChoice()
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeFillChoice()
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [showFillChoice, closeFillChoice, portalFillChoice])

  const maxVol = useMemo(
    () => wager.openBets.reduce((m, b) => Math.max(m, b.volume), 0) || 1,
    [wager.openBets]
  )

  const handleMouseMove = (e: React.MouseEvent) => {
    if (showFillChoice) return
    const target = e.target as Element | null
    if (target?.closest('.liquidity-user-pin, .liquidity-user-pin-receipt')) return
    const rect = stripRef.current?.getBoundingClientRect()
    if (!rect) return
    const pct = clamp((e.clientX - rect.left) / rect.width, 0, 1)
    const odds = Math.round(STRIP_RANGE.min + pct * (STRIP_RANGE.max - STRIP_RANGE.min))
    setHoverOdds(odds)
    setOpenPinKey(null)
  }

  const handleMouseLeave = () => {
    if (showFillChoice) return
    setHoverOdds(null)
  }

  const handleContainerMouseLeave = (e: React.MouseEvent) => {
    const next = e.relatedTarget as Node | null
    if (next && containerRef.current?.contains(next)) return
    closeFillChoice()
  }

  const nearbyBets = useMemo(() => {
    const anchor = previewOdds ?? hoverOdds
    if (anchor === null) return []
    return wager.openBets.filter(
      (b) => Math.abs(b.yesOdds - anchor) <= NEARBY_THRESHOLD && b.yesOdds !== anchor
    )
  }, [previewOdds, hoverOdds, wager.openBets])

  const exactMatch = useMemo(() => {
    const anchor = previewOdds ?? hoverOdds
    if (anchor === null) return null
    return wager.openBets.find((b) => b.yesOdds === anchor) ?? null
  }, [previewOdds, hoverOdds, wager.openBets])

  const commitOdds = (odds: number) => {
    if (sliderTickOddsRef.current !== odds) {
      sliderTickOddsRef.current = odds
      playSliderClick()
    }
    setOpenPinKey(null)
    const nearby = wager.openBets.filter(
      (b) => Math.abs(b.yesOdds - odds) <= NEARBY_THRESHOLD && b.yesOdds !== odds
    )
    const exact = wager.openBets.find((b) => b.yesOdds === odds) ?? null
    if (nearby.length > 0 && !exact) {
      setDraftOdds(odds)
      setHoverOdds(odds)
      setShowFillChoice(true)
      return
    }
    onSelect(odds, exact ?? undefined)
    setDraftOdds(odds)
    setShowFillChoice(false)
    if (!isMobileLayout) setHoverOdds(null)
  }

  const choiceOdds = previewOdds ?? hoverOdds
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const onFillChoiceChangeRef = useRef(onFillChoiceChange)
  onFillChoiceChangeRef.current = onFillChoiceChange

  const hoverTooltipMeta =
    !hideHoverTooltip &&
    hoverOdds !== null &&
    !showFillChoice &&
    (exactMatch !== null || nearbyBets.length > 0)

  const needsOverlayPlacement =
    !isMobileLayout && (showFillChoice || Boolean(hoverTooltipMeta))

  useLayoutEffect(() => {
    if (!needsOverlayPlacement) {
      setOverlayPlacement('above')
      return
    }
    const el = containerRef.current
    const strip = stripRef.current
    if (!el || !strip) return

    const list = el.closest('.discovery-list')
    const needed = showFillChoice ? FILL_CHOICE_EST_HEIGHT : HOVER_TOOLTIP_EST_HEIGHT

    const measure = () => {
      const stripRect = strip.getBoundingClientRect()
      const stickyHead = list?.querySelector('.discovery-table-head')
      const panelHead = el.closest('.discovery-panel')?.querySelector('.discovery-header')
      const topBound = Math.max(
        stickyHead?.getBoundingClientRect().bottom ?? 0,
        panelHead?.getBoundingClientRect().bottom ?? 0,
        list?.getBoundingClientRect().top ?? 0
      )
      const spaceAbove = stripRect.top - topBound
      setOverlayPlacement(spaceAbove < needed ? 'below' : 'above')
    }

    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    window.addEventListener('resize', measure)
    list?.addEventListener('scroll', measure, { passive: true })
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', measure)
      list?.removeEventListener('scroll', measure)
    }
  }, [needsOverlayPlacement, showFillChoice, hoverOdds, choiceOdds])

  useLayoutEffect(() => {
    if (!portalFillChoice || !showFillChoice || choiceOdds === null) {
      setFillAnchor(null)
      return
    }
    const measure = () => {
      const strip = stripRef.current
      if (!strip) return
      const rect = strip.getBoundingClientRect()
      setFillAnchor({
        x: rect.left + (oddsToStripPercent(choiceOdds) / 100) * rect.width,
        y: rect.bottom,
        stripTop: rect.top
      })
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [portalFillChoice, showFillChoice, choiceOdds])

  useEffect(() => {
    const notify = onFillChoiceChangeRef.current
    if (!notify) return
    if (!showFillChoice || choiceOdds === null) {
      notify(null)
      return
    }
    const odds = choiceOdds
    notify({
      odds,
      nearbyBets,
      selectFill: (bet) => {
        onSelectRef.current(bet.yesOdds, bet)
        setDraftOdds(bet.yesOdds)
        setShowFillChoice(false)
      },
      selectCreate: () => {
        onSelectRef.current(odds)
        setDraftOdds(odds)
        setShowFillChoice(false)
      },
      dismiss: closeFillChoice
    })
  }, [showFillChoice, choiceOdds, nearbyBets, closeFillChoice])

  useEffect(() => {
    return () => onFillChoiceChangeRef.current?.(null)
  }, [])

  const handleClick = () => {
    if (isMobileLayout) return
    if (showFillChoice) {
      closeFillChoice()
      return
    }
    if (hoverOdds === null) return
    commitOdds(hoverOdds)
  }

  const oddsFromClientX = (clientX: number) => {
    const rect = stripRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return null
    const pct = clamp((clientX - rect.left) / rect.width, 0, 1)
    return Math.round(STRIP_RANGE.min + pct * (STRIP_RANGE.max - STRIP_RANGE.min))
  }

  const scrubOdds = (clientX: number) => {
    const odds = oddsFromClientX(clientX)
    if (odds == null) return
    if (sliderTickOddsRef.current !== odds) {
      sliderTickOddsRef.current = odds
      playSliderClick()
    }
    setDraftOdds(odds)
    setHoverOdds(odds)
    setShowFillChoice(false)
    setOpenPinKey(null)
  }

  const handleStripPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMobileLayout) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    stopSheetSwipe(e)
    stripGestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      axis: null,
      dragging: false
    }
  }

  const handleStripPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMobileLayout) return
    const gesture = stripGestureRef.current
    if (!gesture || gesture.pointerId !== e.pointerId) return
    const dx = e.clientX - gesture.startX
    const dy = e.clientY - gesture.startY
    if (!gesture.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      gesture.axis = Math.abs(dx) > Math.abs(dy) * 0.85 ? 'x' : 'y'
      if (gesture.axis === 'x') {
        gesture.dragging = true
        setStripDragging(true)
        e.currentTarget.setPointerCapture(e.pointerId)
      }
    }
    if (gesture.axis !== 'x') return
    e.preventDefault()
    scrubOdds(e.clientX)
  }

  const endStripGesture = (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    if (!isMobileLayout) return
    const gesture = stripGestureRef.current
    if (!gesture || gesture.pointerId !== e.pointerId) return
    stripGestureRef.current = null
    setStripDragging(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    if (!commit) return
    if (gesture.dragging && gesture.axis === 'x') {
      commitOdds(draftOddsRef.current)
      return
    }
    if (gesture.axis === 'y') return
    const odds = oddsFromClientX(e.clientX)
    if (odds != null) commitOdds(odds)
  }

  const openPin = pinClusters.find((cluster) => `${cluster.yesOdds}:${cluster.side}` === openPinKey)
  const pickingOdds =
    stripDragging || showFillChoice || (hoverOdds !== null && openPinKey === null)

  return (
    <div
      className={`liquidity-strip-container${size === 'large' ? ' liquidity-strip-container--large' : ''}${isMobileLayout ? ' liquidity-strip-container--mobile' : ''}${stripDragging ? ' is-scrubbing' : ''}${pickingOdds ? ' is-picking-odds' : ''}`}
      ref={containerRef}
      data-sheet-no-swipe={isMobileLayout ? true : undefined}
      onPointerDown={isMobileLayout ? stopSheetSwipe : undefined}
      onMouseLeave={isMobileLayout || portalFillChoice ? undefined : handleContainerMouseLeave}
    >
      <div
        ref={stripRef}
        className={`liquidity-strip${size === 'large' ? ' liquidity-strip--large' : ''}${isMobileLayout ? ' liquidity-strip--mobile' : ''}${ceremonyPhase !== 'idle' ? ` is-ceremony is-ceremony-${ceremonyPhase}` : ''}${ceremonyPhase !== 'idle' && !ceremonyReducedMotion ? ' is-ceremony-full-motion' : ''}${ceremonyLocked ? ' is-ceremony-locked' : ''}${pickingOdds ? ' is-picking-odds' : ''}`}
        onMouseMove={isMobileLayout || ceremonyLocked ? undefined : handleMouseMove}
        onMouseLeave={isMobileLayout || ceremonyLocked ? undefined : handleMouseLeave}
        onClick={ceremonyLocked ? undefined : handleClick}
        onPointerDown={isMobileLayout && !ceremonyLocked ? handleStripPointerDown : undefined}
        onPointerMove={isMobileLayout && !ceremonyLocked ? handleStripPointerMove : undefined}
        onPointerUp={isMobileLayout && !ceremonyLocked ? (e) => endStripGesture(e, true) : undefined}
        onPointerCancel={isMobileLayout && !ceremonyLocked ? (e) => endStripGesture(e, false) : undefined}
        data-sheet-no-swipe={isMobileLayout ? true : undefined}
        role="slider"
        aria-label="Select odds"
        aria-valuemin={1}
        aria-valuemax={99}
        aria-valuenow={isMobileLayout ? draftOdds : selectedOdds}
        aria-disabled={ceremonyLocked || undefined}
        style={ceremonyLocked ? { pointerEvents: 'none' } : undefined}
      >
        <div className="liquidity-strip-bg" />
        {promotionBand && promotionBand.volume > 0 && (
          <div
            className={`liquidity-strip-band${ceremonyPhase !== 'idle' ? ' is-ceremony' : ''}`}
            style={
              ceremonyPhase === 'collapse' ||
              ceremonyPhase === 'ignite' ||
              ceremonyPhase === 'payoff'
                ? {
                    left: `${oddsToStripPercent((ceremonyPeakOdds ?? promotionBand.peakOdds) - 0.5)}%`,
                    width: `${Math.max(1.2, oddsToStripPercent(0.5) - oddsToStripPercent(-0.5))}%`
                  }
                : {
                    left: `${oddsToStripPercent(promotionBand.startOdds - 0.5)}%`,
                    width: `${
                      oddsToStripPercent(promotionBand.endOdds + 0.5) -
                      oddsToStripPercent(promotionBand.startOdds - 0.5)
                    }%`
                  }
            }
            aria-hidden="true"
          />
        )}
        {wager.openBets.map((bet) => {
          const leftPct = oddsToStripPercent(bet.yesOdds)
          const heightPct = clamp((bet.volume / maxVol) * 100, 12, 100)
          const isSelected = bet.yesOdds === selectedOdds
          const lineOdds = previewOdds ?? selectedOdds
          const isNearby =
            previewOdds !== null && Math.abs(bet.yesOdds - lineOdds) <= NEARBY_THRESHOLD
          const inBand = promotionBand ? isOddsInBand(promotionBand, bet.yesOdds) : false
          const peak = ceremonyPeakOdds ?? promotionBand?.peakOdds
          const isPeak = peak != null && bet.yesOdds === peak
          const collapsing = ceremonyPhase === 'collapse'
          const collapseTarget = oddsToStripPercent(peak ?? bet.yesOdds)

          return (
            <div
              key={`${revealKey ?? 'bar'}-${bet.yesOdds}`}
              className={`liquidity-strip-bar ${isSelected ? 'selected' : ''} ${isNearby ? 'nearby' : ''} ${inBand ? 'in-band' : ''}${isPeak && collapsing ? ' is-peak' : ''}`}
              data-odds={bet.yesOdds}
              data-left={leftPct}
              data-peak={isPeak ? '1' : '0'}
              data-in-band={inBand ? '1' : '0'}
              data-collapse={collapseTarget}
              style={{
                left: `${leftPct}%`,
                height: `${heightPct}%`,
                ...(isPeak && collapsing ? { width: 8 } : null)
              }}
            />
          )
        })}
        <div
          className="liquidity-strip-selected"
          style={{ left: `${oddsToStripPercent(selectedOdds)}%` }}
        />
        {!isMobileLayout && hoverOdds !== null && (
          <div
            className="liquidity-strip-cursor"
            style={{ left: `${oddsToStripPercent(hoverOdds)}%` }}
          />
        )}
        {isMobileLayout && (
          <div
            className="liquidity-strip-cursor liquidity-strip-cursor--mobile"
            style={{ left: `${oddsToStripPercent(draftOdds)}%` }}
          />
        )}
        {(userPins ?? []).map((pin) =>
          pinClusters.some((cluster) => cluster.yesOdds === pin.yesOdds) ? null : (
            <motion.span
              key={`tick-${pin.yesOdds}-${pin.side}`}
              className={`liquidity-user-tick${pin.side === 'YES' ? ' is-yes' : ' is-no'}`}
              style={{ left: `${oddsToStripPercent(pin.yesOdds)}%` }}
              aria-hidden="true"
              initial={false}
              animate={{
                opacity:
                  ceremonyPhase === 'collapse' ||
                  ceremonyPhase === 'ignite' ||
                  ceremonyPhase === 'payoff'
                    ? 0
                    : 1
              }}
              transition={
                ceremonyReducedMotion
                  ? { duration: 0.2 }
                  : ceremonyPhase === 'collapse'
                    ? { duration: 0.4, delay: 0.38 }
                    : { duration: 0 }
              }
            />
          )
        )}
        {ceremonyPhase === 'ignite' || ceremonyPhase === 'payoff'
          ? null
          : pinClusters.map((cluster, index) => {
          const pinKey = `${cluster.yesOdds}:${cluster.side}`
          const extra = cluster.legs.length - 1
          const bet = wager.openBets.find((entry) => entry.yesOdds === cluster.yesOdds)
          const barPct = bet ? clamp((bet.volume / maxVol) * 100, 12, 100) : 0
          const leftPct = oddsToStripPercent(cluster.yesOdds)
          const tallBarCutoff = size === 'large' ? 82 : 66
          const showStem = barPct < tallBarCutoff
          const collapsing = ceremonyPhase === 'collapse'
          const hidePins = collapsing || pickingOdds
          const pinFade = {
            opacity: hidePins ? 0 : 1,
            transition: ceremonyReducedMotion
              ? { duration: 0.12 }
              : collapsing
                ? { duration: 0.4, delay: 0.38 }
                : { duration: 0.12 }
          }
          return (
            <span key={pinKey} className="liquidity-user-pin-wrap">
              {showStem ? (
                <motion.span
                  className="liquidity-user-pin-stem"
                  style={{ left: `${leftPct}%`, bottom: `${barPct}%` }}
                  aria-hidden="true"
                  initial={false}
                  animate={{ opacity: pinFade.opacity }}
                  transition={pinFade.transition}
                />
              ) : null}
              <motion.button
                type="button"
                className={`liquidity-user-pin${cluster.side === 'YES' ? ' is-yes' : ' is-no'}${cluster.matched ? ' is-matched' : ''}${
                  extra > 0 ? ' is-stack' : ''
                }${openPinKey === pinKey ? ' is-open' : ''}`}
                style={{
                  left: `${leftPct}%`,
                  zIndex: 7 + index,
                  pointerEvents: hidePins ? 'none' : 'auto'
                }}
                initial={false}
                animate={{ opacity: pinFade.opacity }}
                transition={pinFade.transition}
                aria-label={
                  extra > 0
                    ? `${cluster.legs.length} positions totaling ${formatCompactUsd(cluster.usdAmount)}`
                    : cluster.matched
                      ? `Matched ${formatCompactUsd(cluster.usdAmount)} ${cluster.side} at ${cluster.yesOdds} cents`
                      : `Locked ${formatCompactUsd(cluster.usdAmount)} ${cluster.side} at ${cluster.yesOdds} cents`
                }
                onPointerDown={(e) => {
                  e.stopPropagation()
                  stopSheetSwipe(e)
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  onSelect(cluster.yesOdds)
                  setDraftOdds(cluster.yesOdds)
                  setShowFillChoice(false)
                  setOpenPinKey((prev) => (prev === pinKey ? null : pinKey))
                }}
              >
                YOU · {formatCompactUsd(cluster.usdAmount)}
                {extra > 0 ? <span className="liquidity-user-pin-count">+{extra}</span> : null}
              </motion.button>
            </span>
          )
        })}
      </div>

      <AnimatePresence>
        {openPin && !pickingOdds ? (
          <motion.div
            key={`${openPin.yesOdds}:${openPin.side}:receipt`}
            className={`liquidity-user-pin-receipt${openPin.side === 'YES' ? ' is-yes' : ' is-no'}${openPin.matched ? ' is-matched' : ''}`}
            style={{ left: `${oddsToStripPercent(openPin.yesOdds)}%` }}
            initial={{ opacity: 0, y: 4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 2, scale: 0.97 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            role="status"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="liquidity-user-pin-receipt-status">
              {openPin.legs.length > 1
                ? `${openPin.legs.length} lines`
                : openPin.matched
                  ? 'matched'
                  : 'locked'}
            </div>
            {openPin.legs.length > 1 ? (
              <div className="liquidity-user-pin-receipt-legs">
                {openPin.legs
                  .slice()
                  .sort((a, b) => a.yesOdds - b.yesOdds)
                  .map((leg) => (
                    <div key={`${leg.yesOdds}:${leg.side}`} className="liquidity-user-pin-receipt-leg">
                      <span className={leg.side === 'YES' ? 'is-yes' : 'is-no'}>{leg.side}</span>
                      <span>{formatCompactUsd(leg.usdAmount)}</span>
                      <span>@ {leg.yesOdds}¢</span>
                    </div>
                  ))}
              </div>
            ) : (
              <>
                <div className="liquidity-user-pin-receipt-line">
                  <span>{openPin.side}</span>
                  <span>{formatCompactUsd(openPin.usdAmount)}</span>
                  <span>@ {openPin.yesOdds}¢</span>
                </div>
                <div className="liquidity-user-pin-receipt-wait">
                  {openPin.matched
                    ? `vs ${openPin.side === 'YES' ? 'NO' : 'YES'} at this line`
                    : `waiting for ${openPin.side === 'YES' ? 'NO' : 'YES'}`}
                </div>
              </>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>

      {!isMobileLayout && (
        <AnimatePresence>
          {hoverTooltipMeta && (
            <motion.div
              className={`liquidity-strip-tooltip liquidity-strip-tooltip--meta${overlayPlacement === 'below' ? ' liquidity-strip-tooltip--below' : ''}`}
              style={{ left: `${oddsToStripPercent(hoverOdds!)}%` }}
              initial={{ opacity: 0, y: overlayPlacement === 'below' ? -4 : 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: overlayPlacement === 'below' ? -4 : 4 }}
              transition={{ duration: 0.12 }}
            >
              {exactMatch ? (
                <span className="liquidity-tooltip-vol">
                  {formatCompactUsd(exactMatch.volume)} placed here
                </span>
              ) : (
                <span className="liquidity-tooltip-nearby">Click — nearby bets available</span>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      )}

      <AnimatePresence>
        {!hostFillExternally &&
          !portalFillChoice &&
          showFillChoice &&
          choiceOdds !== null && (
          <motion.div
            className={`liquidity-fill-choice-motion${overlayPlacement === 'below' ? ' liquidity-fill-choice-motion--below' : ''}`}
            style={{ left: `${oddsToStripPercent(choiceOdds)}%` }}
            initial={{ opacity: 0, y: overlayPlacement === 'below' ? -6 : 6, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: overlayPlacement === 'below' ? -4 : 4, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          >
            <LiquidityFillChoicePanel
              odds={choiceOdds}
              nearbyBets={nearbyBets}
              selectFill={(bet) => {
                onSelect(bet.yesOdds, bet)
                setDraftOdds(bet.yesOdds)
                setShowFillChoice(false)
              }}
              selectCreate={() => {
                onSelect(choiceOdds)
                setDraftOdds(choiceOdds)
                setShowFillChoice(false)
              }}
              variant="popover"
              placement={overlayPlacement}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {portalFillChoice &&
      showFillChoice &&
      choiceOdds !== null &&
      nearbyBets.length > 0 &&
      fillAnchor ? (
        <LiquidityFillChoiceOverlay
          anchor={fillAnchor}
          state={{
            odds: choiceOdds,
            nearbyBets,
            selectFill: (bet) => {
              onSelect(bet.yesOdds, bet)
              setDraftOdds(bet.yesOdds)
              setShowFillChoice(false)
            },
            selectCreate: () => {
              onSelect(choiceOdds)
              setDraftOdds(choiceOdds)
              setShowFillChoice(false)
            },
            dismiss: closeFillChoice
          }}
        />
      ) : null}
    </div>
  )
}

export default LiquidityStrip
