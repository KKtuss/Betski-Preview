import { useRef, useState, useEffect, useLayoutEffect, useMemo, useCallback, type MutableRefObject } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Bookmark, Eye, Heart, MessageCircle, Send, Share2, Volume2, VolumeX, type LucideIcon } from 'lucide-react'
import { formatCompactNumber } from '../utils/formatCompact'
import { MOTION_ACTION_BUTTON } from '../utils/motionPresets'
import { NO_MEDIA } from '../utils/perfFlags'
import {
  MARKET_FADE_TRANSITION,
  MARKET_SWIPE_MS,
  MARKET_SWIPE_TRANSITION,
  marketFeedSwipeVariants,
  marketPanelFadeVariants
} from '../motion/marketSwipe'
import MediaCard, { applyClipMute, kickClipPlayback, type MediaSlide } from './MediaCard'
import { BetskiTrendArrow } from './shared/BetskiTrendArrow'
import { ViralityProgress } from './ViralityProgress'
import { useMarketSwipe } from './MarketSwipeFrame'
import { playStatsRollingRetrigger } from '../audio/sfx'
import RouletteStat from './shared/RouletteStat'
import type { MarketId } from '../data/appStore'
import { resolveLocalClip } from '../data/localStemVideos'
import { detectContentPlatform, resolveContentLink, type ContentPlatform } from '../utils/resolveContentLink'
import type { Market } from '../data/marketCatalog'
import { getAdjacentMarketId } from '../data/marketCatalog'
import { useHomeMobileLayout } from '../hooks/useHomeMobileLayout'
import { isIOS } from '../utils/deviceCapabilities'
import { searchMarkets } from '../utils/searchMarkets'
import { formatCompactUsd } from '../utils/formatCompact'
import {
  availableViralityMetrics,
  resolveViralityTrack,
  VIRALITY_METRIC_LABELS,
  viralityMixWeights
} from '../utils/viralityTrack'
import { formatMarketDisplayName } from '../utils/marketName'
import type { ViralityMetricKind } from '../types/discovery'
import { onAvatarError, resolveProfileAvatar } from '../utils/avatarUrl'
import { BatchPreviewCards } from './discovery/BatchPreviewCards'
import { EngineMiniSparkline } from '../charts/components/EngineMiniSparkline'
import { formatBandLabel, getPromotionProgress } from '../utils/wagerPromotion'
import './VideoContainer.css'

/** How long odds stay on the YES/NO buttons before flipping to side labels. */
const ACTION_ODDS_INTRO_MS = 2800
/** Metric importance carousel dwell before sliding to the next mix weight. */
const VIRALITY_WEIGHT_ROTATE_MS = 2000
const VIRALITY_WEIGHT_ICONS: Record<ViralityMetricKind, LucideIcon> = {
  views: Eye,
  likes: Heart,
  shares: Share2,
  comments: MessageCircle
}
const ACTION_FACE_SWAP = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -8 },
  transition: { duration: 0.3, ease: [0.22, 0.9, 0.28, 1] as const }
}
/** Bundle info, virality stats, logo, and uploader name share this hop fade. */
const HOP_FADE_EASE = [0.22, 0.9, 0.28, 1] as const
const HOP_FADE_OUT = { duration: 0.22, ease: HOP_FADE_EASE }
const HOP_FADE_IN = { duration: 0.28, ease: HOP_FADE_EASE }

const wrapIndex = (index: number, length: number) => {
  if (length <= 0) return 0
  return ((index % length) + length) % length
}

interface VideoContainerProps {
  market: Market
  livePrice: number
  priceChange: number
  longUsd: number
  shortUsd: number
  /** Avg fill (0–1) for YES / long; used for tiny PnL % under the $ amount. */
  longAvgEntry?: number
  /** Avg fill (0–1) for NO / short. */
  shortAvgEntry?: number
  onLongClick?: () => void
  onShortClick?: () => void
  onShareClick?: () => void
  /** Phone: the rotating metric-weight control opens the market stats sheet. */
  onViralityWeightsClick?: () => void
  /** When the trade panel has a side selected, the opposite rail icon shrinks. */
  selectedTradeSide?: 'long' | 'short' | null
  onPreviewChange?: (index: number) => void
  requestedIndex?: number | null
  onRequestedIndexHandled?: () => void
  onMediaResolved?: (previewId: string, patch: Partial<MediaSlide>) => void
  /** Vertical feed: -1 previous market, +1 next market. */
  onNavigateMarket?: (delta: -1 | 1) => void
  /** Jump to a market/wager from the search dropdown. */
  onOpenMarket?: (marketId: MarketId) => void
  /** Open a searched market already on YES/NO. */
  onOpenTrade?: (marketId: MarketId, side: 'yes' | 'no') => void
  /**
   * `swipe` = vertical market hop (default).
   * `fade` = soft crossfade (wager→market promote — same visual stage).
   */
  navStyle?: 'swipe' | 'fade'
}

const marketToSlides = (market: Market): MediaSlide[] => {
  if (market.type === 'legacy' && market.legacyVideoUrl) {
    return [
      {
        id: `${market.id}-main`,
        legacyMp4: market.legacyVideoUrl,
        thumbnailUrl: market.previews[0]?.thumbnailUrl,
        sourceUrl: market.legacyVideoUrl
      }
    ]
  }
  const previews = market.previews
  return previews.map((p) => ({
    id: p.id,
    sourceUrl: p.sourceUrl,
    thumbnailUrl: p.thumbnailUrl,
    videoUrl: resolveLocalClip(p.sourceUrl, p.videoUrl),
    embedUrl: (p as MediaSlide).embedUrl
  }))
}

const handleFromSourceUrl = (url?: string) => {
  if (!url) return undefined
  const tiktok = url.match(/tiktok\.com\/@([^/?#]+)/i)?.[1]
  if (tiktok) return tiktok
  const youtube = url.match(/youtube\.com\/@([^/?#]+)/i)?.[1]
  if (youtube) return youtube
  const instagram = url.match(/instagram\.com\/([^/?#]+)/i)?.[1]
  if (instagram && !['reel', 'reels', 'p', 'stories', 'tv'].includes(instagram.toLowerCase())) return instagram
  return undefined
}

const PlatformLogo = ({ platform }: { platform: ContentPlatform }) => {
  if (platform === 'tiktok') {
    return (
      <img className="video-source__logo video-source__logo--tiktok" src="/Stems/tiktok-logo.png" alt="" />
    )
  }
  if (platform === 'instagram') {
    return (
      <svg className="video-source__logo" viewBox="0 0 24 24" aria-hidden>
        <rect x="3.2" y="3.2" width="17.6" height="17.6" rx="5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <circle cx="12" cy="12" r="4.1" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <circle cx="17.35" cy="6.65" r="1.05" fill="currentColor" />
      </svg>
    )
  }
  if (platform === 'youtube') {
    return (
      <svg className="video-source__logo" viewBox="0 0 24 24" aria-hidden>
        <path
          fill="currentColor"
          fillRule="evenodd"
          d="M22.5 12.2s0-3.1-.4-4.5c-.22-.86-.9-1.54-1.76-1.76C18.9 5.5 12 5.5 12 5.5s-6.9 0-8.34.44c-.86.22-1.54.9-1.76 1.76C1.5 9.1 1.5 12.2 1.5 12.2s0 3.1.4 4.5c.22.86.9 1.54 1.76 1.76C5.1 18.9 12 18.9 12 18.9s6.9 0 8.34-.44c.86-.22 1.54-.9 1.76-1.76.4-1.4.4-4.5.4-4.5zM10 15.4V9l5.2 3.2L10 15.4z"
        />
      </svg>
    )
  }
  return null
}

function reelSeed(key: string): number {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function reelUnit(seed: number, salt: number): number {
  const x = Math.sin(seed + salt * 997) * 10000
  return x - Math.floor(x)
}

/**
 * Instagram does not publish saves or shares, so those counts stay blank.
 * Replies land around 7–13% of likes.
 */
function estimateInstagramReelStats(key: string, likes: number, views?: number) {
  const seed = reelSeed(key)
  const comments = Math.max(1, Math.round(likes * (0.07 + reelUnit(seed, 2) * 0.06)))
  const viewCap = views != null && views > likes ? views : Number.POSITIVE_INFINITY
  return {
    comments: Math.min(comments, Math.round(viewCap * 0.025))
  }
}

const VideoContainer = ({
  market,
  livePrice,
  longUsd,
  shortUsd,
  longAvgEntry,
  shortAvgEntry,
  onLongClick,
  onShortClick,
  onShareClick,
  onViralityWeightsClick,
  selectedTradeSide = null,
  onPreviewChange,
  requestedIndex,
  onRequestedIndexHandled,
  onMediaResolved,
  onNavigateMarket,
  onOpenMarket,
  onOpenTrade,
  navStyle = 'swipe'
}: VideoContainerProps) => {
  const swipe = useMarketSwipe()
  const hopKey = swipe?.hopKey ?? market.id
  const isPhone = useHomeMobileLayout()
  const slides = useMemo(() => marketToSlides(market), [market])
  const containerRef: MutableRefObject<HTMLDivElement | null> = useRef(null)
  /**
   * AnimatePresence mode="sync" remounts the feed page on each market hop.
   * React clears the old page's ref to `null` on exit — which can wipe the new
   * scroller ref and permanently kill horizontal swipe. Only adopt real nodes.
   */
  const setContainerRef = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    containerRef.current = node
  }, [])
  const mainStageRef = useRef<HTMLDivElement>(null)
  const stageRowRef = useRef<HTMLDivElement>(null)
  const searchShellRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const searchQueryRef = useRef('')
  const [searchExpanded, setSearchExpanded] = useState(false)
  const [currentIndex, setCurrentIndex] = useState(0)
  const [slideMeta, setSlideMeta] = useState<Record<string, Partial<MediaSlide>>>({})
  const [searchQuery, setSearchQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchHighlight, setSearchHighlight] = useState(0)
  const searchResults = useMemo(() => searchMarkets(searchQuery), [searchQuery])
  const searchSections = useMemo(() => {
    const markets = searchResults.filter((r) => r.type !== 'wager')
    const wagers = searchResults.filter((r) => r.type === 'wager')
    const sections: { label: 'Market' | 'Wager'; items: typeof searchResults }[] = []
    if (markets.length) sections.push({ label: 'Market', items: markets })
    if (wagers.length) sections.push({ label: 'Wager', items: wagers })
    return sections
  }, [searchResults])
  const orderedSearchResults = useMemo(
    () => searchSections.flatMap((s) => s.items),
    [searchSections]
  )
  const showSearchMenu = searchOpen && searchQuery.trim().length > 0
  searchQueryRef.current = searchQuery

  const openSearchField = useCallback(() => {
    setSearchExpanded(true)
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus({ preventScroll: true })
    })
  }, [])

  const collapseSearchChromeIfIdle = useCallback(() => {
    if (!searchQueryRef.current.trim()) setSearchExpanded(false)
  }, [])

  const closeSearch = useCallback(() => {
    setSearchOpen(false)
    setSearchHighlight(0)
  }, [])

  const shouldTapToExpandSearch = (pointerType: string) => {
    if (pointerType === 'touch' || pointerType === 'pen') return true
    if (isIOS()) return true
    return !window.matchMedia('(hover: hover) and (pointer: fine)').matches
  }

  const needsTapToExpandSearch = () =>
    isIOS() || !window.matchMedia('(hover: hover) and (pointer: fine)').matches

  const handleSearchChromePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!shouldTapToExpandSearch(e.pointerType)) return
    if (e.target instanceof Element && e.target.closest('input, textarea')) return
    openSearchField()
  }

  const pickSearchResult = useCallback(
    (marketId: MarketId, side?: 'yes' | 'no') => {
      if (side) onOpenTrade?.(marketId, side)
      else onOpenMarket?.(marketId)
      setSearchQuery('')
      searchQueryRef.current = ''
      setSearchExpanded(false)
      closeSearch()
    },
    [onOpenMarket, onOpenTrade, closeSearch]
  )

  useEffect(() => {
    setSearchHighlight(0)
  }, [searchQuery])

  useEffect(() => {
    if (!showSearchMenu) return
    const onPointerDown = (event: PointerEvent) => {
      const shell = searchShellRef.current
      if (!shell) return
      if (event.target instanceof Node && shell.contains(event.target)) return
      closeSearch()
      collapseSearchChromeIfIdle()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [showSearchMenu, closeSearch, collapseSearchChromeIfIdle])

  const [showPositions, setShowPositions] = useState(false)
  const [soundEnabled, setSoundEnabled] = useState(false)
  const soundEnabledRef = useRef(false)
  soundEnabledRef.current = soundEnabled

  const kickActiveClip = useCallback(() => {
    const el = containerRef.current?.querySelector(
      '.video-card.active video.video-element'
    ) as HTMLVideoElement | null
    if (!el) return
    void kickClipPlayback(el, !soundEnabledRef.current).catch(() => undefined)
  }, [])
  /** After intro, idle buttons show YES/NO or arrows; odds only on intro + hover. */
  const [actionIntroDone, setActionIntroDone] = useState(false)
  const [hoverLong, setHoverLong] = useState(false)
  const [hoverShort, setHoverShort] = useState(false)
  /** Sync direction before store updates re-render (avoids stale swipe axis). */
  const navDirRef = useRef<-1 | 1>(1)
  const [navDir, setNavDir] = useState<-1 | 1>(1)
  /** Hide pfp/handle/copy while hop position is locked; fade back in on settle. */
  const [overlayLocked, setOverlayLocked] = useState(false)
  /** Sync lock — store updates can re-render before setState flushes. */
  const overlayLockRef = useRef(false)
  const snapTimerRef = useRef<number | null>(null)
  const snapEndHandlerRef = useRef<(() => void) | null>(null)
  const isSnappingRef = useRef(false)
  const desiredCenterXRef = useRef<number | null>(null)
  const currentIndexRef = useRef(0)
  const marketNavCooldownRef = useRef(0)
  /** Absolute silence after a horizontal bundle step (notch flicks outlast idle re-arms). */
  const bundleWheelBlockUntilRef = useRef(0)
  /**
   * Absolute wheel silence after a hop. Idle-based re-arm failed: mouse notches
   * with gaps still fired one more hop in the old direction after a reverse.
   */
  const wheelBlockUntilRef = useRef(0)
  const feedSettlingRef = useRef(false)
  const settleTimerRef = useRef<number | null>(null)
  const overlaySwapTimerRef = useRef<number | null>(null)
  const hopNavRafRef = useRef<number | null>(null)
  /** Poster handle + platform logo stay on the outgoing clip until the hop settles. */
  const liveSourceRef = useRef<{ handle: string | undefined; platform: ContentPlatform; slideId: string | undefined }>({
    handle: undefined,
    platform: 'other',
    slideId: undefined
  })
  const sourceFrozenRef = useRef(liveSourceRef.current)
  const lastShownSourceRef = useRef(liveSourceRef.current)
  const liveViralityRef = useRef<ReturnType<typeof resolveViralityTrack> | null>(null)
  const viralityFrozenRef = useRef<ReturnType<typeof resolveViralityTrack> | null>(null)
  const lastShownViralityRef = useRef<ReturnType<typeof resolveViralityTrack> | null>(null)
  const liveWeightRef = useRef<{ kind: ViralityMetricKind; pct: number } | null>(null)
  const weightFrozenRef = useRef<{ kind: ViralityMetricKind; pct: number } | null>(null)
  const lastShownWeightRef = useRef<{ kind: ViralityMetricKind; pct: number } | null>(null)
  const sawVerticalLogoRef = useRef(false)
  const engageHopSyncRef = useRef(false)
  const onNavigateMarketRef = useRef(onNavigateMarket)
  onNavigateMarketRef.current = onNavigateMarket

  const WHEEL_BLOCK_AFTER_HOP_MS = MARKET_SWIPE_MS + 420
  /** One bundle step per flick — must outlast mouse-wheel notch gaps (~100–200ms). */
  const BUNDLE_WHEEL_BLOCK_MS = 700

  const overlayCreatorHandle = (
    market.creatorHandle ||
    market.legacyCreator ||
    'Betski'
  ).replace(/^@/, '')
  const virality = resolveViralityTrack(market)
  liveViralityRef.current = virality
  const selectedViralityMetrics = useMemo(
    () => availableViralityMetrics(virality.metrics),
    [virality.metrics]
  )
  const viralityWeightRows = useMemo(() => {
    const weights = viralityMixWeights(selectedViralityMetrics, virality.mix)
    return selectedViralityMetrics.map((kind) => ({
      kind,
      pct: Math.round((weights[kind] ?? 0) * 100)
    }))
  }, [selectedViralityMetrics, virality.mix])
  const [viralityWeightIndex, setViralityWeightIndex] = useState(0)
  const [hasViralityRoom, setHasViralityRoom] = useState(false)
  const selectedViralityKey = selectedViralityMetrics.join(',')

  useEffect(() => {
    setViralityWeightIndex(0)
  }, [market.id, selectedViralityKey])

  useEffect(() => {
    if (!isPhone || viralityWeightRows.length <= 1) return
    const id = window.setInterval(() => {
      setViralityWeightIndex((prev) => (prev + 1) % viralityWeightRows.length)
    }, VIRALITY_WEIGHT_ROTATE_MS)
    return () => window.clearInterval(id)
  }, [isPhone, viralityWeightRows.length, market.id, selectedViralityKey])

  const liveViralityWeight =
    viralityWeightRows.length > 0
      ? viralityWeightRows[viralityWeightIndex % viralityWeightRows.length]
      : null
  liveWeightRef.current = liveViralityWeight
  const viralityLocked = overlayLockRef.current || overlayLocked
  if (!viralityLocked) {
    lastShownViralityRef.current = virality
    lastShownWeightRef.current = liveViralityWeight
  }
  const displayVirality = viralityLocked
    ? (viralityFrozenRef.current ?? virality)
    : virality
  const activeViralityWeight = viralityLocked
    ? weightFrozenRef.current
    : liveViralityWeight
  const ActiveViralityWeightIcon = activeViralityWeight
    ? VIRALITY_WEIGHT_ICONS[activeViralityWeight.kind]
    : null

  const overlaySparkData = useMemo(() => {
    const fromChart = market.chart?.map((p) => p.value).filter((v) => Number.isFinite(v)) ?? []
    if (fromChart.length > 1) return fromChart
    const y = Number.isFinite(livePrice) ? livePrice : market.yesOdds
    return [y, y]
  }, [market.chart, market.yesOdds, livePrice])
  const overlayWagerPromo = useMemo(() => {
    if (market.type !== 'wager') return null
    const threshold = market.promotionThreshold
    if (threshold == null || threshold <= 0) return null
    return getPromotionProgress({
      openBets: market.openBets ?? [],
      promotionThreshold: threshold
    })
  }, [market.type, market.openBets, market.promotionThreshold])
  const overlaySparkRef = useRef<HTMLSpanElement>(null)
  const [overlaySparkWidth, setOverlaySparkWidth] = useState(120)
  useLayoutEffect(() => {
    const el = overlaySparkRef.current
    if (!el) return
    const update = () => {
      const w = Math.floor(el.getBoundingClientRect().width)
      if (w > 0) setOverlaySparkWidth((prev) => (prev === w ? prev : w))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [market.id, hopKey])
  const liveOverlay = useMemo(
    () => ({
      marketId: market.id,
      creator: `@${overlayCreatorHandle}`,
      avatar: resolveProfileAvatar(overlayCreatorHandle, market.legacyAvatar),
      description: formatMarketDisplayName(
        market.legacyDescription || market.question || market.name
      ),
      yesCents: livePrice,
      timeLeft: market.timeLeftLabel
    }),
    [
      market.id,
      market.creatorHandle,
      market.legacyCreator,
      market.legacyAvatar,
      market.legacyDescription,
      market.question,
      market.name,
      market.timeLeftLabel,
      overlayCreatorHandle,
      livePrice
    ]
  )
  const overlayLiveRef = useRef(liveOverlay)
  overlayLiveRef.current = liveOverlay
  /** Frozen copy for the whole lock window (survives sync store re-renders). */
  const overlayFrozenRef = useRef(liveOverlay)
  /** Last painted overlay — click-open hops freeze this, not the already-flipped live copy. */
  const lastShownOverlayRef = useRef(liveOverlay)
  /** Rendered overlay — never read live props while locked. */
  const [overlayView, setOverlayView] = useState(liveOverlay)

  // Keep copy fresh while idle; never touch it mid lock.
  useEffect(() => {
    if (overlayLockRef.current || overlayLocked) return
    overlayFrozenRef.current = liveOverlay
    lastShownOverlayRef.current = liveOverlay
    setOverlayView(liveOverlay)
  }, [overlayLocked, liveOverlay])

  const displayOverlay =
    overlayLockRef.current || overlayLocked ? overlayFrozenRef.current : overlayView

  const marketPeek = useMemo(() => {
    return {
      hasPrev: Boolean(getAdjacentMarketId(market.id, -1)),
      hasNext: Boolean(getAdjacentMarketId(market.id, 1))
    }
  }, [market.id])

  /**
   * Single-phase vertical swipe via AnimatePresence (exit + enter together).
   * Next (swipe up / ↓): current exits up, new enters from below.
   * Prev (swipe down / ↑): current exits down, new enters from above.
   */
  const requestMarketNavigate = useCallback((delta: -1 | 1): boolean => {
    const nav = onNavigateMarketRef.current
    if (!nav || feedSettlingRef.current) return false
    if (delta === 1 && !marketPeek.hasNext) return false
    if (delta === -1 && !marketPeek.hasPrev) return false
    const now = performance.now()
    if (now - marketNavCooldownRef.current < MARKET_SWIPE_MS) return false
    marketNavCooldownRef.current = now
    wheelBlockUntilRef.current = now + WHEEL_BLOCK_AFTER_HOP_MS

    // Pin direction BEFORE parent market id flips (store updates can re-render first).
    navDirRef.current = delta
    setNavDir(delta)
    feedSettlingRef.current = true
    // Freeze OLD copy in refs BEFORE nav — sync store re-render must not show NEW text.
    const frozen = { ...overlayLiveRef.current }
    overlayFrozenRef.current = frozen
    lastShownOverlayRef.current = frozen
    overlayLockRef.current = true
    setOverlayView(frozen)
    setOverlayLocked(true)
    sourceFrozenRef.current = { ...liveSourceRef.current }
    viralityFrozenRef.current = liveViralityRef.current
    weightFrozenRef.current = liveWeightRef.current
    sawVerticalLogoRef.current = true
    engageHopSyncRef.current = true
    if (settleTimerRef.current != null) window.clearTimeout(settleTimerRef.current)
    if (overlaySwapTimerRef.current != null) {
      window.clearTimeout(overlaySwapTimerRef.current)
      overlaySwapTimerRef.current = null
    }
    // Drop the live iframe this frame, then hop so AnimatePresence snapshots posters.
    if (hopNavRafRef.current != null) window.cancelAnimationFrame(hopNavRafRef.current)
    hopNavRafRef.current = window.requestAnimationFrame(() => {
      hopNavRafRef.current = null
      nav(delta)
      settleTimerRef.current = window.setTimeout(() => {
        feedSettlingRef.current = false
        settleTimerRef.current = null
        const next = { ...overlayLiveRef.current }
        overlayFrozenRef.current = next
        lastShownOverlayRef.current = next
        overlayLockRef.current = false
        setOverlayView(next)
        setOverlayLocked(false)
        setLogoIn(true)
        sourceFrozenRef.current = { ...liveSourceRef.current }
        window.requestAnimationFrame(() => {
          syncScrollEdgePadding()
          scrollToIndex(currentIndexRef.current, 'auto')
          syncMobileCardLayout(currentIndexRef.current)
          // New card mounts after the hop lock drops — start it before iOS drops the request.
          kickActiveClip()
          window.setTimeout(kickActiveClip, 120)
          window.setTimeout(kickActiveClip, 480)
        })
      }, MARKET_SWIPE_MS)
    })
    return true
  }, [marketPeek.hasNext, marketPeek.hasPrev, market.id, kickActiveClip])

  const prevHopKeyRef = useRef(hopKey)
  useLayoutEffect(() => {
    if (prevHopKeyRef.current === hopKey) return
    prevHopKeyRef.current = hopKey
    // Vertical swipe already froze the overlay before the market id flipped.
    if (overlayLockRef.current || feedSettlingRef.current) return

    overlayFrozenRef.current = { ...lastShownOverlayRef.current }
    overlayLockRef.current = true
    setOverlayView(overlayFrozenRef.current)
    setOverlayLocked(true)
    sourceFrozenRef.current = { ...lastShownSourceRef.current }
    viralityFrozenRef.current = lastShownViralityRef.current
    weightFrozenRef.current = lastShownWeightRef.current
    sawVerticalLogoRef.current = true
    engageHopSyncRef.current = true
    if (settleTimerRef.current != null) window.clearTimeout(settleTimerRef.current)
    if (overlaySwapTimerRef.current != null) {
      window.clearTimeout(overlaySwapTimerRef.current)
      overlaySwapTimerRef.current = null
    }
    settleTimerRef.current = window.setTimeout(() => {
      feedSettlingRef.current = false
      settleTimerRef.current = null
      const next = { ...overlayLiveRef.current }
      overlayFrozenRef.current = next
      lastShownOverlayRef.current = next
      overlayLockRef.current = false
      setOverlayView(next)
      setOverlayLocked(false)
      setLogoIn(true)
      sourceFrozenRef.current = { ...liveSourceRef.current }
      window.requestAnimationFrame(() => {
        kickActiveClip()
        window.setTimeout(kickActiveClip, 120)
        window.setTimeout(kickActiveClip, 480)
      })
    }, MARKET_SWIPE_MS)
  }, [hopKey, kickActiveClip])

  useEffect(() => {
    return () => {
      if (settleTimerRef.current != null) window.clearTimeout(settleTimerRef.current)
      if (overlaySwapTimerRef.current != null) window.clearTimeout(overlaySwapTimerRef.current)
      if (hopNavRafRef.current != null) window.cancelAnimationFrame(hopNavRafRef.current)
    }
  }, [])

  const mobileSwipeRef = useRef<{
    pointerId: number | null
    startX: number
    startY: number
    startScroll: number
    startIndex: number
    minScroll: number
    maxScroll: number
    axis: 'x' | 'y' | null
    lastX: number
    lastY: number
    lastT: number
    velocityX: number
    velocityY: number
    capturing: boolean
  } | null>(null)

  const isMobileMainScroller = () =>
    Boolean(containerRef.current?.closest('.layout--mobile-main'))

  const getSnapScrollBehavior = (): ScrollBehavior =>
    isMobileMainScroller() ? 'auto' : 'smooth'

  const clearSnapWait = () => {
    if (snapTimerRef.current != null) {
      window.clearTimeout(snapTimerRef.current)
      snapTimerRef.current = null
    }
    const pending = snapEndHandlerRef.current
    if (pending) {
      snapEndHandlerRef.current = null
      containerRef.current?.removeEventListener('scrollend', pending)
    }
  }

  const finishSnap = (layoutIndex?: number) => {
    clearSnapWait()
    isSnappingRef.current = false
    syncScrollEdgePadding()
    // Force a settle pin now that the carousel is at rest.
    syncMobileCardLayout(layoutIndex ?? currentIndexRef.current)
    mobileSwipeRef.current = null
  }

  const beginSnap = () => {
    isSnappingRef.current = true
    clearSnapWait()
  }

  const formatAmount = (value: number) => {
    const compact = new Intl.NumberFormat(undefined, {
      notation: 'compact',
      compactDisplay: 'short',
      maximumFractionDigits: value >= 1000 ? 1 : 0
    }).format(value)
    return compact.endsWith('.0') ? `$${compact.slice(0, -2)}` : `$${compact}`
  }

  const pnlPctSinceEntry = (side: 'long' | 'short', avgEntry?: number) => {
    if (avgEntry == null || avgEntry <= 0) return null
    const current = side === 'long' ? livePrice / 100 : (100 - livePrice) / 100
    return ((current - avgEntry) / avgEntry) * 100
  }

  const formatPnlPct = (pct: number) => {
    const abs = Math.abs(pct)
    const digits = abs >= 9.95 ? 0 : 1
    const n = abs.toFixed(digits)
    if (pct > 0.05) return `+${n}%`
    if (pct < -0.05) return `-${n}%`
    return `${(0).toFixed(1)}%`
  }

  const longPnlPct = pnlPctSinceEntry('long', longAvgEntry)
  const shortPnlPct = pnlPctSinceEntry('short', shortAvgEntry)

  const pnlClass = (pct: number) =>
    pct > 0.05 ? 'is-up' : pct < -0.05 ? 'is-down' : 'is-flat'

  const handleMediaResolved = useCallback(
    (id: string, patch: Partial<MediaSlide>) => {
      setSlideMeta((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))
      onMediaResolved?.(id, patch)
    },
    [onMediaResolved]
  )

  const activeSlideId = slides[currentIndex]?.id
  const activeSlide = activeSlideId ? slides[currentIndex] : undefined
  const activeEngage = activeSlideId ? slideMeta[activeSlideId] : undefined
  const sourceHandleRaw = activeEngage?.authorHandle || handleFromSourceUrl(activeSlide?.sourceUrl)
  const sourceHandle = sourceHandleRaw ? `@${sourceHandleRaw.replace(/^@/, '')}` : undefined
  const [sourceHandleGone, setSourceHandleGone] = useState(false)
  const [logoIn, setLogoIn] = useState(false)

  useEffect(() => {
    setSourceHandleGone(false)
    let cancelled = false
    let timer: number | null = null
    let video: HTMLVideoElement | null = null
    let retry: number | null = null
    const arm = () => {
      if (cancelled || timer != null) return
      timer = window.setTimeout(() => {
        if (!cancelled) setSourceHandleGone(true)
      }, 500)
    }
    const attach = () => {
      const next = containerRef.current?.querySelector(
        '.video-card.active video.video-element'
      ) as HTMLVideoElement | null
      if (!next) return false
      video = next
      if (!video.paused && video.readyState >= 2) arm()
      video.addEventListener('playing', arm)
      return true
    }
    if (!attach()) retry = window.setInterval(() => {
      if (attach() && retry != null) window.clearInterval(retry)
    }, 80)
    return () => {
      cancelled = true
      if (retry != null) window.clearInterval(retry)
      if (timer != null) window.clearTimeout(timer)
      video?.removeEventListener('playing', arm)
    }
  }, [activeSlideId])
  const sourcePlatform: ContentPlatform = activeSlide?.sourceUrl
    ? detectContentPlatform(activeSlide.sourceUrl)
    : 'other'
  liveSourceRef.current = {
    handle: sourceHandle,
    platform: sourcePlatform,
    slideId: activeSlideId
  }
  const sourceLocked = overlayLockRef.current || overlayLocked
  if (!sourceLocked) lastShownSourceRef.current = liveSourceRef.current
  const displaySource = sourceLocked
    ? sourceFrozenRef.current
    : liveSourceRef.current
  const logoKey = `${displaySource.platform}:${displaySource.slideId ?? ''}`

  useEffect(() => {
    if (displaySource.platform === 'other') {
      setLogoIn(false)
      return
    }
    if (overlayLocked) {
      sawVerticalLogoRef.current = true
      setLogoIn(false)
      return
    }
    if (sawVerticalLogoRef.current) {
      sawVerticalLogoRef.current = false
      setLogoIn(true)
      return
    }
    // Horizontal clip change: fade out, then fade back in place.
    setLogoIn(false)
    const id = window.setTimeout(() => setLogoIn(true), 320)
    return () => window.clearTimeout(id)
  }, [overlayLocked, logoKey, displaySource.platform])
  const igReelStats =
    sourcePlatform === 'instagram' && activeEngage?.likes != null
      ? estimateInstagramReelStats(
          activeSlide?.sourceUrl ?? activeSlideId ?? '',
          activeEngage.likes,
          activeEngage.views
        )
      : null

  const liveEngageRows = igReelStats
    ? [
        { key: 'likes', label: 'Likes', icon: Heart, value: activeEngage?.likes, filled: false, unmeasured: false },
        { key: 'comments', label: 'Comments', icon: MessageCircle, value: igReelStats.comments, filled: false, unmeasured: false },
        { key: 'saves', label: 'Saves', icon: Bookmark, value: null, filled: false, unmeasured: true },
        { key: 'shares', label: 'Shares', icon: Share2, value: null, filled: false, unmeasured: true }
      ]
    : [
        { key: 'likes', label: 'Likes', icon: Heart, value: activeEngage?.likes, filled: false, unmeasured: false },
        { key: 'comments', label: 'Comments', icon: MessageCircle, value: activeEngage?.comments, filled: false, unmeasured: false },
        { key: 'saves', label: 'Saves', icon: Bookmark, value: activeEngage?.saves, filled: false, unmeasured: false },
        { key: 'shares', label: 'Shares', icon: Share2, value: activeEngage?.shares, filled: false, unmeasured: false }
      ]
  const liveEngageRowsRef = useRef(liveEngageRows)
  liveEngageRowsRef.current = liveEngageRows
  const engageKey = activeSlideId ?? 'engage'
  const prevEngageKeyRef = useRef(engageKey)
  const sawVerticalLockRef = useRef(false)
  const engageFadingRef = useRef(false)
  const engageTimerRef = useRef<number | null>(null)
  const [shownEngageRows, setShownEngageRows] = useState(liveEngageRows)
  const [engageIn, setEngageIn] = useState(true)

  useEffect(() => {
    return () => {
      if (engageTimerRef.current != null) window.clearTimeout(engageTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (overlayLocked) {
      sawVerticalLockRef.current = true
      engageFadingRef.current = false
      if (engageTimerRef.current != null) window.clearTimeout(engageTimerRef.current)
      engageHopSyncRef.current = true
      setEngageIn(false)
      return
    }
    if (sawVerticalLockRef.current) {
      sawVerticalLockRef.current = false
      prevEngageKeyRef.current = engageKey
      setShownEngageRows(liveEngageRowsRef.current)
      engageHopSyncRef.current = true
      setEngageIn(true)
      return
    }
    if (prevEngageKeyRef.current !== engageKey) {
      prevEngageKeyRef.current = engageKey
      engageFadingRef.current = true
      engageHopSyncRef.current = false
      setEngageIn(false)
      if (engageTimerRef.current != null) window.clearTimeout(engageTimerRef.current)
      engageTimerRef.current = window.setTimeout(() => {
        engageTimerRef.current = null
        engageFadingRef.current = false
        setShownEngageRows(liveEngageRowsRef.current)
        setEngageIn(true)
      }, 180)
      return
    }
    if (engageFadingRef.current) return
    setShownEngageRows(liveEngageRowsRef.current)
  }, [overlayLocked, engageKey, igReelStats, activeEngage])

  useEffect(() => {
    const slide = slides[currentIndex]
    if (!slide?.sourceUrl || slideMeta[slide.id]?.likes != null) return
    const id = slide.id
    resolveContentLink(slide.sourceUrl).then((data) => {
      if (data.likes == null && data.saves == null && data.shares == null) return
      handleMediaResolved(id, {
        views: data.views,
        likes: data.likes,
        saves: data.saves,
        shares: data.shares,
        comments: data.comments,
        authorName: data.authorName,
        authorHandle: data.authorHandle,
        authorAvatarUrl: data.authorAvatarUrl
      })
    })
  }, [currentIndex, slides, slideMeta, handleMediaResolved])

  const getVideoCards = () => {
    const container = containerRef.current
    if (!container) return []
    return Array.from(container.querySelectorAll('.video-card')) as HTMLElement[]
  }

  const getControlRailOffset = () => {
    const container = containerRef.current
    if (!container) return 0
    const stageRow = container.closest('.video-stage-row') as HTMLElement | null
    const controls = stageRow?.querySelector('.container-controls') as HTMLElement | null
    if (!controls) return 0

    const isMobileMain = Boolean(container.closest('.layout--mobile-main'))
    if (isMobileMain) {
      return controls.offsetWidth + 6
    }

    // Desktop: keep a stable rail width so recentering the button column in the
    // card→panel gutter doesn't shift the video card.
    const pad = 3
    return controls.offsetWidth + pad * 2
  }

  const syncMobileCardLayout = (activeIndex?: number) => {
    // Keep YES/NO + overlays planted while the user is dragging videos or markets.
    if (mobileSwipeRef.current?.axis) return
    // Don't chase cards mid vertical market hop — overlay would slide with them.
    if (feedSettlingRef.current) return

    const container = containerRef.current
    const mainStage = mainStageRef.current
    const stageRow = stageRowRef.current
    if (!container || !mainStage || !stageRow) return

    const isMobileMain = Boolean(container.closest('.layout--mobile-main'))

    const cards = getVideoCards()
    const index = activeIndex ?? currentIndexRef.current
    const activeCard =
      (cards[index] as HTMLElement | undefined) ??
      (container.querySelector('.video-card.active') as HTMLElement | null)
    if (!activeCard) return

    const stageRect = mainStage.getBoundingClientRect()
    const rowRect = stageRow.getBoundingClientRect()
    const layoutWidth = activeCard.offsetWidth
    const layoutHeight = activeCard.offsetHeight
    if (layoutWidth < 8 || layoutHeight < 8) return

    // Plant chrome on the carousel rest slot (desired center + layout size).
    // Never use the moving card's visual.left — that made pfp / copy / YES-NO
    // ride the swipe, then snap back when the slide settled.
    const restCenterX = getDesiredCenterX()
    const layoutLeft = restCenterX - layoutWidth / 2
    const layoutRight = restCenterX + layoutWidth / 2
    const visual = activeCard.getBoundingClientRect()
    const restCenterY = visual.top + visual.height / 2
    const layoutTop = restCenterY - layoutHeight / 2
    const layoutBottom = restCenterY + layoutHeight / 2

    const visibleLeft = Math.max(layoutLeft, stageRect.left)
    const visibleRight = Math.min(layoutRight, stageRect.right)
    const visibleBottom = Math.min(layoutBottom, stageRect.bottom)
    const visibleWidth = Math.max(0, visibleRight - visibleLeft)

    // Desktop gets a slightly roomier inset; phone stays tight for SE widths.
    const edgeInset = isMobileMain ? 14 : 18
    const bottomInset = isMobileMain ? 12 : 16
    const engagementGutter = isMobileMain ? 52 : 56
    const controlGap = isMobileMain ? 4 : 1

    const overlayLeft = visibleLeft - stageRect.left + edgeInset
    const overlayBottom = Math.max(bottomInset, stageRect.bottom - visibleBottom + bottomInset)
    const overlayWidth = Math.max(120, visibleWidth - edgeInset * 2 - engagementGutter)

    mainStage.style.setProperty('--overlay-sync-left', `${overlayLeft}px`)
    mainStage.style.setProperty('--overlay-sync-bottom', `${overlayBottom}px`)
    mainStage.style.setProperty('--overlay-sync-width', `${overlayWidth}px`)
    mainStage.style.setProperty('--engage-bottom', `${overlayBottom}px`)
    mainStage.style.setProperty('--engage-left', `${layoutRight - stageRect.left - 54}px`)
    mainStage.style.setProperty('--player-sync-left', `${layoutLeft - stageRect.left}px`)
    mainStage.style.setProperty('--player-sync-top', `${layoutTop - stageRect.top}px`)
    mainStage.style.setProperty('--player-sync-width', `${layoutWidth}px`)
    mainStage.style.setProperty('--player-sync-height', `${layoutHeight}px`)

    const controlsEl = stageRow.querySelector('.container-controls') as HTMLElement | null
    const controlsWidth = controlsEl?.offsetWidth ?? (isMobileMain ? 68 : 56)
    // Center the rail inside the gutter between the card's right edge and the
    // stage edge — even padding card↔buttons and buttons↔panel.
    const gutterStart = visibleRight - (isMobileMain ? rowRect.left : stageRect.left)
    const gutterHostWidth = isMobileMain ? rowRect.width : stageRect.width
    const gutterWidth = Math.max(0, gutterHostWidth - gutterStart)
    const desiredControlsLeft =
      gutterStart + Math.max(controlGap, (gutterWidth - controlsWidth) / 2)
    const clampedControlsLeft = Math.min(
      Math.max(0, desiredControlsLeft),
      Math.max(0, gutterHostWidth - controlsWidth)
    )

    if (isMobileMain) {
      stageRow.style.setProperty('--mobile-controls-left', `${clampedControlsLeft}px`)
      if (controlsEl) {
        controlsEl.style.left = ''
        controlsEl.style.right = ''
      }
    } else {
      stageRow.style.removeProperty('--mobile-controls-left')
      if (controlsEl) {
        controlsEl.style.left = `${clampedControlsLeft}px`
        controlsEl.style.right = 'auto'
      }
    }

    const wrapper = container.closest('.video-container-wrapper') as HTMLElement | null
    if (wrapper) {
      const search = wrapper.querySelector('.video-search-bar') as HTMLElement | null
      const searchStyle = search ? getComputedStyle(search) : null
      const searchH = search
        ? search.offsetHeight +
          (parseFloat(searchStyle?.marginTop || '0') || 0) +
          (parseFloat(searchStyle?.marginBottom || '0') || 0)
        : 0
      const rail =
        parseFloat(getComputedStyle(wrapper).getPropertyValue('--video-mobile-rail')) || 68
      const leftInset =
        parseFloat(getComputedStyle(wrapper).getPropertyValue('--video-mobile-left-inset')) || 6
      const maxCardW = Math.max(0, wrapper.clientWidth - rail - leftInset)
      const cardH = maxCardW * (16 / 9)
      const dockReserve = 108
      const stageIfDock = wrapper.clientHeight - searchH - dockReserve
      const room = isMobileMain && cardH <= stageIfDock
      wrapper.classList.toggle('has-virality-room', room)
      setHasViralityRoom((prev) => (prev === room ? prev : room))
    }
  }

  const getDesiredCenterX = () => {
    const container = containerRef.current
    if (!container) return 0
    const rect = container.getBoundingClientRect()
    const railOffset = getControlRailOffset()
    if (railOffset > 0) {
      const wrapper = container.closest('.video-container-wrapper') as HTMLElement | null
      // Phone keeps a left inset so the card edge isn't clipped; desktop uses full lane.
      const leftInset = wrapper?.closest('.layout--mobile-main')
        ? parseFloat(getComputedStyle(wrapper).getPropertyValue('--video-mobile-left-inset')) || 6
        : 0
      return rect.left + leftInset + (rect.width - railOffset - leftInset) / 2
    }
    return desiredCenterXRef.current ?? rect.left + rect.width / 2
  }

  const computeDesiredCenterXFromFirstCard = (): number | null => {
    const container = containerRef.current
    if (!container) return null
    const railOffset = getControlRailOffset()
    if (railOffset > 0) {
      const rect = container.getBoundingClientRect()
      const wrapper = container.closest('.video-container-wrapper') as HTMLElement | null
      const leftInset = wrapper?.closest('.layout--mobile-main')
        ? parseFloat(getComputedStyle(wrapper).getPropertyValue('--video-mobile-left-inset')) || 6
        : 0
      return rect.left + leftInset + (rect.width - railOffset - leftInset) / 2
    }
    const cards = getVideoCards()
    const firstCard = cards[0]
    if (!firstCard) return null
    const firstRect = firstCard.getBoundingClientRect()
    return firstRect.left + container.scrollLeft + firstRect.width / 2
  }

  const getScrollLeftForIndex = (index: number) => {
    const container = containerRef.current
    const cards = getVideoCards()
    const card = cards[index]
    if (!container || !card) return 0
    const desiredCenterX = getDesiredCenterX()
    const cardRect = card.getBoundingClientRect()
    const cardCenterX = cardRect.left + cardRect.width / 2
    const delta = cardCenterX - desiredCenterX
    const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth)
    return Math.max(0, Math.min(container.scrollLeft + delta, maxScrollLeft))
  }

  /**
   * First/last cards need extra scroll-wrapper padding so they can actually
   * reach the desired center. Without trailing padding, the last slide clamps
   * left of center and the previous card peeks forever.
   */
  const syncScrollEdgePadding = () => {
    const container = containerRef.current
    const wrapper = container?.querySelector('.video-scroll-wrapper') as HTMLElement | null
    const cards = getVideoCards()
    if (!container || !wrapper || cards.length === 0) return

    const desiredCenterX = getDesiredCenterX()
    const containerRect = container.getBoundingClientRect()
    const centerInContainer = desiredCenterX - containerRect.left

    const first = cards[0]
    const last = cards[cards.length - 1]
    const firstMarginLeft = parseFloat(getComputedStyle(first).marginLeft) || 0
    const lastMarginRight = parseFloat(getComputedStyle(last).marginRight) || 0

    const paddingLeft = Math.max(0, centerInContainer - firstMarginLeft - first.offsetWidth / 2)
    const paddingRight = Math.max(
      0,
      container.clientWidth - centerInContainer - last.offsetWidth / 2 - lastMarginRight
    )

    const leftPx = `${Math.round(paddingLeft)}px`
    const rightPx = `${Math.round(paddingRight)}px`
    if (wrapper.style.paddingLeft !== leftPx) wrapper.style.paddingLeft = leftPx
    if (wrapper.style.paddingRight !== rightPx) wrapper.style.paddingRight = rightPx
  }

  const settleScroller = () => {
    if (isSnappingRef.current) return
    if (isMobileMainScroller()) return
    scrollToIndex(getNearestIndex(), getSnapScrollBehavior())
  }

  const scheduleSettle = () => {
    if (isSnappingRef.current || isMobileMainScroller()) return
    if (snapTimerRef.current != null) window.clearTimeout(snapTimerRef.current)
    snapTimerRef.current = window.setTimeout(() => {
      snapTimerRef.current = null
      settleScroller()
    }, 120)
  }

  const getNearestIndex = () => {
    const container = containerRef.current
    if (!container) return 0
    const cards = getVideoCards()
    if (cards.length === 0) return 0
    let nearestIndex = 0
    let nearestDistance = Number.POSITIVE_INFINITY
    const desiredCenterX = getDesiredCenterX()
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i]
      const cardRect = card.getBoundingClientRect()
      const cardCenterX = cardRect.left + cardRect.width / 2
      const distance = Math.abs(desiredCenterX - cardCenterX)
      if (distance < nearestDistance) {
        nearestDistance = distance
        nearestIndex = i
      }
    }
    return nearestIndex
  }

  const scrollToIndex = (index: number, behavior: ScrollBehavior = 'smooth') => {
    const container = containerRef.current
    if (!container) return
    syncScrollEdgePadding()
    const cards = getVideoCards()
    const card = cards[index]
    if (!card) return
    const desiredCenterX = getDesiredCenterX()
    const cardRect = card.getBoundingClientRect()
    const cardCenterX = cardRect.left + cardRect.width / 2
    const delta = cardCenterX - desiredCenterX
    const maxScrollLeft = container.scrollWidth - container.clientWidth
    const targetScrollLeft = Math.max(0, Math.min(container.scrollLeft + delta, maxScrollLeft))
    beginSnap()
    setCurrentIndex(index)
    onPreviewChange?.(index)
    if (behavior === 'auto') {
      // Instant scroll + sync in the same turn — no mid-frame settle jitter.
      container.scrollLeft = targetScrollLeft
      finishSnap(index)
    } else {
      container.scrollTo({ left: targetScrollLeft, behavior })
      const settle = () => finishSnap(index)
      snapEndHandlerRef.current = settle
      container.addEventListener('scrollend', settle)
      snapTimerRef.current = window.setTimeout(settle, 480)
    }
  }

  const scrollToIndexRef = useRef(scrollToIndex)
  scrollToIndexRef.current = scrollToIndex

  const stepPreview = (delta: -1 | 1, behavior?: ScrollBehavior) => {
    const n = slides.length
    if (n <= 1) return
    const from = currentIndexRef.current
    const next = wrapIndex(from + delta, n)
    const loops = next !== from + delta
    scrollToIndex(next, loops ? 'auto' : (behavior ?? getSnapScrollBehavior()))
  }

  const handleScroll = () => {
    if (isSnappingRef.current || mobileSwipeRef.current) return
    if (!isMobileMainScroller()) {
      const index = getNearestIndex()
      if (index !== currentIndex) {
        setCurrentIndex(index)
        onPreviewChange?.(index)
      }
      scheduleSettle()
    }
  }

  const releaseSwipeCapture = (pointerId: number | null) => {
    if (pointerId == null) return
    const el = stageRowRef.current
    if (!el) return
    try {
      if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId)
    } catch {
      // ignore
    }
  }

  /** Always land on a whole card — never leave the scroller mid-drag. */
  const commitMobileSwipe = (clientX?: number) => {
    const swipe = mobileSwipeRef.current
    const scroller = containerRef.current
    if (!swipe || !scroller) return

    const home = swipe.startScroll
    const cur = scroller.scrollLeft
    const spanNext = Math.max(0, swipe.maxScroll - home)
    const spanPrev = Math.max(0, home - swipe.minScroll)
    const towardNext = spanNext > 1 ? (cur - home) / spanNext : 0
    const towardPrev = spanPrev > 1 ? (home - cur) / spanPrev : 0

    const dx = clientX != null ? clientX - swipe.startX : swipe.lastX - swipe.startX
    const flickedNext = swipe.velocityX < -0.28
    const flickedPrev = swipe.velocityX > 0.28
    const COMMIT = 0.14
    const DISTANCE_PX = 36

    let target = swipe.startIndex
    const count = getVideoCards().length
    if (flickedNext || towardNext >= COMMIT || dx < -DISTANCE_PX) {
      target = wrapIndex(swipe.startIndex + 1, count)
    } else if (flickedPrev || towardPrev >= COMMIT || dx > DISTANCE_PX) {
      target = wrapIndex(swipe.startIndex - 1, count)
    }

    const pointerId = swipe.pointerId
    mobileSwipeRef.current = null
    releaseSwipeCapture(pointerId)

    // Incomplete swipe → smooth snap home; completed step → snap to neighbor.
    // Looping wraps jump instantly so we don't rewind through the whole bundle.
    scrollToIndex(target, target === swipe.startIndex ? 'smooth' : 'auto')
  }

  /** Vertical swipe → same page transition as ArrowUp / ArrowDown. */
  const commitVerticalMarketSwipe = (clientY?: number) => {
    const swipe = mobileSwipeRef.current
    if (!swipe) return
    const dy = clientY != null ? clientY - swipe.startY : swipe.lastY - swipe.startY
    const flickedUp = swipe.velocityY < -0.35
    const flickedDown = swipe.velocityY > 0.35
    const stageH =
      mainStageRef.current?.clientHeight || Math.round(window.innerHeight * 0.55)
    const DISTANCE_PX = Math.max(48, stageH * 0.12)
    const pointerId = swipe.pointerId
    mobileSwipeRef.current = null
    releaseSwipeCapture(pointerId)

    // Finger up → next (ArrowDown); finger down → previous (ArrowUp).
    if (flickedUp || dy < -DISTANCE_PX) {
      requestMarketNavigate(1)
    } else if (flickedDown || dy > DISTANCE_PX) {
      requestMarketNavigate(-1)
    }
  }

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMobileMainScroller()) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (feedSettlingRef.current) return
    const target = e.target as HTMLElement | null
    if (target?.closest('input, textarea, a, button')) return

    // Let a new swipe interrupt an in-progress snap (feels stuck otherwise).
    if (isSnappingRef.current) {
      clearSnapWait()
      isSnappingRef.current = false
    }

    const scroller = containerRef.current
    if (!scroller) return

    syncScrollEdgePadding()

    const startIndex = currentIndexRef.current
    // Lock to a true resting position before measuring neighbors.
    const homeScroll = getScrollLeftForIndex(startIndex)
    scroller.scrollLeft = homeScroll

    const prevScroll = startIndex > 0 ? getScrollLeftForIndex(startIndex - 1) : homeScroll
    const nextScroll =
      startIndex < getVideoCards().length - 1 ? getScrollLeftForIndex(startIndex + 1) : homeScroll

    mobileSwipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScroll: homeScroll,
      startIndex,
      minScroll: Math.min(homeScroll, prevScroll),
      maxScroll: Math.max(homeScroll, nextScroll),
      axis: null,
      lastX: e.clientX,
      lastY: e.clientY,
      lastT: performance.now(),
      velocityX: 0,
      velocityY: 0,
      // Delay capture until axis intent — keeps YES/NO taps clickable
      capturing: false
    }
  }

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const swipe = mobileSwipeRef.current
    if (!swipe || swipe.pointerId !== e.pointerId || isSnappingRef.current) return
    const scroller = containerRef.current
    if (!scroller) return

    const dx = e.clientX - swipe.startX
    const dy = e.clientY - swipe.startY

    if (!swipe.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      swipe.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
      swipe.capturing = true
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        // ignore
      }
    }

    const now = performance.now()
    const dt = Math.max(1, now - swipe.lastT)

    if (swipe.axis === 'y') {
      e.preventDefault()
      swipe.velocityY = (e.clientY - swipe.lastY) / dt
      swipe.lastY = e.clientY
      swipe.lastT = now
      // No finger-follow — commit uses the same settle animation as arrow up/down.
      return
    }

    if (swipe.axis !== 'x') return
    e.preventDefault()

    swipe.velocityX = (e.clientX - swipe.lastX) / dt
    swipe.lastX = e.clientX
    swipe.lastY = e.clientY
    swipe.lastT = now

    // Move ONLY the video scroller. Do not sync overlays/controls mid-drag —
    // that made YES/NO (and the whole chrome) slide with the card.
    const unclamped = swipe.startScroll - dx
    scroller.scrollLeft = Math.max(swipe.minScroll, Math.min(swipe.maxScroll, unclamped))
  }

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const swipe = mobileSwipeRef.current
    if (!swipe || swipe.pointerId !== e.pointerId) return
    const scroller = containerRef.current

    if (swipe.axis === 'y') {
      commitVerticalMarketSwipe(e.clientY)
      return
    }

    // Tap / no horizontal drag — release and let button onClick fire normally.
    if (swipe.axis !== 'x') {
      const pointerId = swipe.pointerId
      const homeIndex = swipe.startIndex
      const homeScroll = swipe.startScroll
      mobileSwipeRef.current = null
      releaseSwipeCapture(pointerId)
      if (scroller && Math.abs(scroller.scrollLeft - homeScroll) > 1) {
        scrollToIndex(homeIndex, 'smooth')
      }
      return
    }

    commitMobileSwipe(e.clientX)
  }

  const handleStagePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const swipe = mobileSwipeRef.current
    if (!swipe || swipe.pointerId !== e.pointerId) return
    const homeIndex = swipe.startIndex
    const pointerId = swipe.pointerId
    const wasVertical = swipe.axis === 'y'
    mobileSwipeRef.current = null
    releaseSwipeCapture(pointerId)
    if (wasVertical) {
      return
    }
    if (swipe.axis === 'x') scrollToIndex(homeIndex, 'smooth')
  }

  const handleStageLostPointerCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    const swipe = mobileSwipeRef.current
    if (!swipe || swipe.pointerId !== e.pointerId) return
    if (swipe.axis === 'x') commitMobileSwipe(swipe.lastX)
    else if (swipe.axis === 'y') commitVerticalMarketSwipe(swipe.lastY)
    else mobileSwipeRef.current = null
  }

  useEffect(() => {
    currentIndexRef.current = currentIndex
  }, [currentIndex])

  useEffect(() => {
    // After swipe/market change, cards may not have layout on the first paint.
    // Skip while a horizontal snap is in flight — finishSnap owns the settle pin.
    if (isSnappingRef.current) return
    const run = () => {
      if (isSnappingRef.current) return
      syncMobileCardLayout()
    }
    run()
    const raf = window.requestAnimationFrame(() => {
      run()
      window.requestAnimationFrame(run)
    })
    return () => window.cancelAnimationFrame(raf)
  }, [currentIndex, market.id, slides.length])

  useEffect(() => {
    setCurrentIndex(0)
    setSlideMeta({})
    onPreviewChange?.(0)
    if (containerRef.current) {
      containerRef.current.scrollLeft = 0
      mobileSwipeRef.current = null
    }
    window.requestAnimationFrame(() => {
      syncScrollEdgePadding()
      scrollToIndex(0, 'auto')
      syncMobileCardLayout(0)
    })
  }, [market.id])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const onScrollEnd = () => {
      if (isMobileMainScroller()) return
      scheduleSettle()
    }
    container.addEventListener('scrollend', onScrollEnd)
    return () => {
      container.removeEventListener('scrollend', onScrollEnd)
    }
  }, [slides.length, market.id])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let raf: number | null = null
    const recompute = () => {
      if (raf != null) window.cancelAnimationFrame(raf)
      raf = window.requestAnimationFrame(() => {
        // Don't recenter or re-pin chrome while a carousel snap is mid-flight.
        if (mobileSwipeRef.current || isSnappingRef.current) return
        syncScrollEdgePadding()
        const x = computeDesiredCenterXFromFirstCard()
        if (x == null) return
        desiredCenterXRef.current = x
        scrollToIndex(currentIndexRef.current, 'auto')
        syncMobileCardLayout()
      })
    }
    recompute()
    const observer = new ResizeObserver(recompute)
    observer.observe(container)
    if (mainStageRef.current) observer.observe(mainStageRef.current)
    const wrapper = container.closest('.video-container-wrapper')
    if (wrapper) observer.observe(wrapper)
    return () => {
      observer.disconnect()
      if (raf != null) window.cancelAnimationFrame(raf)
    }
  }, [slides.length])

  useEffect(() => {
    return () => {
      if (snapTimerRef.current != null) window.clearTimeout(snapTimerRef.current)
    }
  }, [])

  useEffect(() => {
    if (longUsd <= 0 && shortUsd <= 0) {
      setShowPositions(false)
      return
    }
    const interval = window.setInterval(() => {
      setShowPositions((current) => !current)
    }, 3200)
    return () => window.clearInterval(interval)
  }, [longUsd > 0, shortUsd > 0])

  // Fresh market → flash odds, then settle on side labels / arrows.
  useEffect(() => {
    setActionIntroDone(false)
    setHoverLong(false)
    setHoverShort(false)
    const timer = window.setTimeout(() => setActionIntroDone(true), ACTION_ODDS_INTRO_MS)
    return () => window.clearTimeout(timer)
  }, [market.id])

  const isWagerMarket = market.type === 'wager'

  useEffect(() => {
    if (requestedIndex == null) return
    if (requestedIndex < 0 || requestedIndex >= slides.length) {
      onRequestedIndexHandled?.()
      return
    }
    if (requestedIndex !== currentIndex) scrollToIndex(requestedIndex, getSnapScrollBehavior())
    onRequestedIndexHandled?.()
  }, [requestedIndex, slides.length])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.repeat) return

      if (e.key === 'ArrowRight' && slides.length > 1) {
        e.preventDefault()
        stepPreview(1)
      } else if (e.key === 'ArrowLeft' && slides.length > 1) {
        e.preventDefault()
        stepPreview(-1)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        requestMarketNavigate(1)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        requestMarketNavigate(-1)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [currentIndex, slides.length, requestMarketNavigate])

  useEffect(() => {
    const stage = stageRowRef.current
    if (!stage) return

    const onWheel = (e: WheelEvent) => {
      // Phone keeps touch-swipe axes; this mapping is desktop/trackpad only.
      if (isMobileMainScroller()) return

      // Own the event so overflow-x can't free-scroll the strip.
      e.preventDefault()
      e.stopPropagation()

      if (isSnappingRef.current || feedSettlingRef.current) return

      // Same gate as before: vertical wheel intent only (ignore mostly-horizontal pans).
      if (Math.abs(e.deltaY) < 18 || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return

      const card = (e.target as Element | null)?.closest?.('.video-card') as HTMLElement | null
      const overUpNext = Boolean(card && !card.classList.contains('active'))
      const now = performance.now()
      const n = getVideoCards().length
      // On the last clip there is no right-hand peek card, so "scroll forward under
      // the buttons" would otherwise hit the active card and market-hop. Keep a
      // narrow right rail as bundle scroll whenever the batch has multiple clips.
      const stageRect = stage.getBoundingClientRect()
      const inPeekRail = n > 1 && e.clientX >= stageRect.left + stageRect.width * 0.7
      const wantsBundleStep = overUpNext || inPeekRail

      if (wantsBundleStep) {
        // Peek / up-next rail: vertical wheel → one horizontal bundle step (loops).
        if (now < bundleWheelBlockUntilRef.current) return
        if (n <= 1) return

        bundleWheelBlockUntilRef.current = now + BUNDLE_WHEEL_BLOCK_MS
        // Wheel up → next clip, wheel down → previous; wrap past last → first.
        const dir: -1 | 1 = e.deltaY < 0 ? 1 : -1
        scrollToIndexRef.current(wrapIndex(currentIndexRef.current + dir, n), 'auto')
        return
      }

      // Active card (center / left): vertical wheel → next/prev market.
      if (!onNavigateMarket) return
      if (now < wheelBlockUntilRef.current) return

      requestMarketNavigate(e.deltaY > 0 ? 1 : -1)
    }

    stage.addEventListener('wheel', onWheel, { passive: false, capture: true })
    return () => {
      stage.removeEventListener('wheel', onWheel, { capture: true } as EventListenerOptions)
    }
  }, [onNavigateMarket, requestMarketNavigate, slides.length])

  return (
    <div className={`video-container-wrapper${showSearchMenu ? ' is-searching' : ''}`}>
      {NO_MEDIA ? (
        <div
          style={{
            position: 'fixed',
            top: 8,
            left: 8,
            zIndex: 99999,
            padding: '4px 8px',
            borderRadius: 4,
            fontSize: 11,
            fontFamily: 'ui-monospace, monospace',
            fontWeight: 700,
            letterSpacing: '0.04em',
            color: '#111',
            background: '#f5c542',
            pointerEvents: 'none',
          }}
          aria-hidden
        >
          NO MEDIA
        </div>
      ) : null}
      <div
        className={`video-search-shell${searchExpanded ? ' is-expanded' : ''}`}
        ref={searchShellRef}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <motion.div
          className="video-search-bar"
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.2 }}
          onPointerDown={handleSearchChromePointerDown}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!showSearchMenu) return
              const pick = orderedSearchResults[searchHighlight] ?? orderedSearchResults[0]
              if (pick) pickSearchResult(pick.id)
            }}
            className="search-form"
          >
            <button
              type="button"
              className="search-icon-btn"
              aria-label="Search"
              onClick={() => {
                if (needsTapToExpandSearch()) {
                  openSearchField()
                  return
                }
                searchInputRef.current?.focus({ preventScroll: true })
              }}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              </svg>
            </button>
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setSearchOpen(true)
                setSearchExpanded(true)
              }}
              onFocus={() => {
                setSearchExpanded(true)
                if (searchQuery.trim()) setSearchOpen(true)
              }}
              onBlur={(e) => {
                const shell = searchShellRef.current
                if (shell?.contains(e.relatedTarget as Node)) return
                if (!searchQueryRef.current.trim()) {
                  setSearchExpanded(false)
                  closeSearch()
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  closeSearch()
                  setSearchExpanded(false)
                  ;(e.target as HTMLInputElement).blur()
                  return
                }
                if (!showSearchMenu || orderedSearchResults.length === 0) return
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setSearchHighlight((i) => (i + 1) % orderedSearchResults.length)
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setSearchHighlight((i) => (i - 1 + orderedSearchResults.length) % orderedSearchResults.length)
                }
              }}
              placeholder={market.name}
              className="search-input"
              role="combobox"
              aria-expanded={showSearchMenu}
              aria-controls="video-search-results"
              aria-autocomplete="list"
              autoComplete="off"
            />
          </form>
        </motion.div>
        {showSearchMenu ? (
          <ul
            id="video-search-results"
            className="video-search-results"
            role="listbox"
            aria-label="Search results"
          >
            {searchResults.length === 0 ? (
              <li className="video-search-result video-search-result--empty" role="option" aria-disabled>
                No markets or wagers
              </li>
            ) : (
              searchSections.map((section) => {
                let sectionStart = 0
                for (const s of searchSections) {
                  if (s.label === section.label) break
                  sectionStart += s.items.length
                }
                return (
                <li key={section.label} className="video-search-section" role="presentation">
                  <div className="video-search-section-label">{section.label}</div>
                  <ul className="video-search-section-list" role="group" aria-label={section.label}>
                    {section.items.map((result, itemIndex) => {
                      const index = sectionStart + itemIndex
                      const chartData =
                        result.chart.length > 1
                          ? result.chart.map((p) => p.value)
                          : [result.yesOdds, result.yesOdds]
                      const positive = chartData[chartData.length - 1] >= chartData[0]
                      return (
                        <li key={result.id} role="presentation">
                          <div
                            role="option"
                            aria-selected={index === searchHighlight}
                            aria-label={`Open ${result.name}`}
                            tabIndex={-1}
                            className={`video-search-result${index === searchHighlight ? ' is-active' : ''}`}
                            onMouseEnter={() => setSearchHighlight(index)}
                            onClick={() => pickSearchResult(result.id)}
                          >
                            <BatchPreviewCards items={result.previews} interactive={false} />
                            <div className="video-search-result-info">
                              <div className="video-search-result-name">{result.name}</div>
                              <div className="video-search-result-odds">
                                {result.yesOdds.toFixed(1)}¢ YES {result.noOdds.toFixed(1)}¢ NO
                              </div>
                            </div>
                            <span className="video-search-result-spark" aria-hidden>
                              <EngineMiniSparkline data={chartData} positive={positive} width={56} height={22} />
                            </span>
                            <div className="video-search-result-vol">
                              <span className="video-search-result-vol-amt">
                                {formatCompactUsd(result.volume24h || result.volume)}
                              </span>
                              <span className="video-search-result-vol-label">Vol.</span>
                            </div>
                            <div className="video-search-result-pills">
                              <button
                                type="button"
                                className="video-search-pill video-search-pill--yes"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  pickSearchResult(result.id, 'yes')
                                }}
                                aria-label={`Buy YES on ${result.name}`}
                              >
                                <span className="video-search-pill-val">{Math.round(result.yesOdds)}¢</span>
                                <span className="video-search-pill-tag">YES</span>
                              </button>
                              <button
                                type="button"
                                className="video-search-pill video-search-pill--no"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  pickSearchResult(result.id, 'no')
                                }}
                                aria-label={`Buy NO on ${result.name}`}
                              >
                                <span className="video-search-pill-val">{Math.round(result.noOdds)}¢</span>
                                <span className="video-search-pill-tag">NO</span>
                              </button>
                            </div>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </li>
                )
              })
            )}
          </ul>
        ) : null}
      </div>

      <div
        className="video-stage-row"
        ref={stageRowRef}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerCancel}
        onLostPointerCapture={handleStageLostPointerCapture}
      >
        <div className="video-main-stage" ref={mainStageRef}>
          <AnimatePresence mode="sync" initial={false} custom={navDirRef.current}>
            <motion.div
              key={market.id}
              className="video-feed-page"
              custom={navDirRef.current}
              variants={navStyle === 'fade' ? marketPanelFadeVariants : marketFeedSwipeVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={navStyle === 'fade' ? MARKET_FADE_TRANSITION : MARKET_SWIPE_TRANSITION}
              onAnimationComplete={(definition) => {
                // Only re-arm after the incoming page lands — ignore exit completions.
                if (definition !== 'center') return
                if (feedSettlingRef.current) return
                syncScrollEdgePadding()
                scrollToIndex(currentIndexRef.current, 'auto')
                syncMobileCardLayout(currentIndexRef.current)
              }}
            >
              <div ref={setContainerRef} className="video-scroller" onScroll={handleScroll}>
                <div className="video-scroll-wrapper">
                  {slides.map((slide, index) => (
                    <MediaCard
                      key={slide.id}
                      slide={{ ...slide, ...slideMeta[slide.id] }}
                      isActive={index === currentIndex}
                      allowLivePlayer={!overlayLocked}
                      index={index}
                      currentIndex={currentIndex}
                      totalSlides={slides.length}
                      soundEnabled={soundEnabled}
                      onSoundChange={setSoundEnabled}
                      onMediaResolved={handleMediaResolved}
                    />
                  ))}
                </div>
              </div>
            </motion.div>
          </AnimatePresence>

          {displaySource.handle || displaySource.platform !== 'other' ? (
            <div className="video-source">
              <motion.span
                className="video-source__handle"
                initial={false}
                animate={{
                  opacity: overlayLocked || sourceHandleGone ? 0 : 1,
                  y: sourceHandleGone && !overlayLocked ? -16 : 0
                }}
                transition={overlayLocked ? HOP_FADE_OUT : HOP_FADE_IN}
              >
                {displaySource.handle ?? ''}
              </motion.span>
              {displaySource.platform !== 'other' ? (
                <motion.span
                  className="video-source__logo-slot"
                  initial={false}
                  animate={{ opacity: logoIn && !overlayLocked ? 1 : 0 }}
                  transition={overlayLocked || !logoIn ? HOP_FADE_OUT : HOP_FADE_IN}
                >
                  <span className="video-source__logo-slide">
                    <PlatformLogo platform={displaySource.platform} />
                  </span>
                </motion.span>
              ) : null}
            </div>
          ) : null}

          {/* Keep pfp / handle / copy planted on the stage — not inside the y-swipe page. */}
          <motion.div
            className="video-overlay-info"
            initial={false}
            animate={{
              opacity: overlayLocked ? 0 : 1,
              y: overlayLocked ? 12 : 0
            }}
            transition={overlayLocked ? HOP_FADE_OUT : HOP_FADE_IN}
          >
            <div className="creator-profile">
              <div className="creator-header">
                <div className="creator-avatar">
                  <img
                    key={`${displayOverlay.marketId}-${displayOverlay.avatar}`}
                    src={displayOverlay.avatar}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={onAvatarError}
                  />
                </div>
                <h3 className="creator-name">{displayOverlay.creator}</h3>
              </div>
              <div className="creator-details">
                <p className="market-description">{displayOverlay.description}</p>
                <p
                  className={`market-description--meta${
                    isWagerMarket && overlayWagerPromo ? ' market-description--meta--wager' : ''
                  }`}
                >
                  {isWagerMarket && overlayWagerPromo ? (
                    <>
                      <span className="market-description--meta-copy">
                        {formatBandLabel(overlayWagerPromo.band)} · {displayOverlay.timeLeft} left
                      </span>
                      <span className="market-description--meta-spark market-description--meta-promo">
                        <span className="market-description--meta-promo-need">
                          {overlayWagerPromo.remaining > 0 ? (
                            <>
                              {formatCompactUsd(overlayWagerPromo.remaining)}{' '}
                              <em>to market</em>
                            </>
                          ) : (
                            'Live'
                          )}
                        </span>
                        <span className="market-description--meta-promo-pct">
                          {Math.round(overlayWagerPromo.pct)}%
                        </span>
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="market-description--meta-copy">
                        <RouletteStat
                          value={displayOverlay.yesCents}
                          format={(v) => `${Number(v).toFixed(1)}¢`}
                          shuffleKey={overlayLocked ? displayOverlay.marketId : hopKey}
                          spinDir={navDir}
                          delayMs={30}
                          spinMs={760}
                        />
                        {' '}YES · {displayOverlay.timeLeft} left
                      </span>
                      <span ref={overlaySparkRef} className="market-description--meta-spark" aria-hidden>
                        <EngineMiniSparkline
                          data={overlaySparkData}
                          color="rgba(255, 255, 255, 0.92)"
                          strokeWidth={2.25}
                          width={Math.max(48, overlaySparkWidth)}
                          height={34}
                        />
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>
          </motion.div>

          <div className="video-engage">
            {shownEngageRows.map((row, index) => {
              const Icon = row.icon
              const hopEngage = overlayLocked || overlayLockRef.current || engageHopSyncRef.current
              const engageShown = overlayLocked || overlayLockRef.current
                ? false
                : engageHopSyncRef.current || engageIn
              return (
                <motion.div
                  key={row.key}
                  className="video-engage__item"
                  initial={false}
                  animate={{ opacity: engageShown ? 1 : 0, y: engageShown ? 0 : 8 }}
                  transition={
                    hopEngage
                      ? engageShown
                        ? HOP_FADE_IN
                        : HOP_FADE_OUT
                      : {
                          duration: engageIn ? 0.46 : 0.16,
                          delay: engageIn ? 0.04 + index * 0.045 : 0,
                          ease: engageIn ? [0.16, 0, 0.2, 1] : [0.4, 0, 1, 1]
                        }
                  }
                  aria-label={row.value != null ? `${row.label} ${row.value}` : row.label}
                >
                  <Icon size={26} strokeWidth={1.6} fill={row.filled ? 'currentColor' : 'none'} />
                  <span className="video-engage__count">
                    {row.value != null ? formatCompactNumber(row.value) : row.unmeasured ? '...' : ''}
                  </span>
                </motion.div>
              )
            })}
          </div>
        </div>

        <div className="container-controls-anchor">
        <motion.div
          className="container-controls"
          initial={{ x: 20, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.3 }}
        >
        <button
          type="button"
          className={`sound-toggle-button ${soundEnabled ? 'active' : ''}`}
          onClick={() => {
            const next = !soundEnabled
            setSoundEnabled(next)
            // iOS only treats play() from this tap as a user gesture — the effect runs too late.
            const el = containerRef.current?.querySelector(
              '.video-card.active video.video-element'
            ) as HTMLVideoElement | null
            if (!el) return
            applyClipMute(el, !next)
            void kickClipPlayback(el, !next).catch(() => undefined)
          }}
          aria-label={soundEnabled ? 'Mute' : 'Unmute'}
        >
          {soundEnabled ? <Volume2 size={20} /> : <VolumeX size={20} />}
        </button>
        <motion.button
          className={`action-button long-button${selectedTradeSide === 'short' ? ' is-opposite' : ''}`}
          onClick={() => onLongClick?.()}
          onHoverStart={() => {
            setHoverLong(true)
            playStatsRollingRetrigger(560)
          }}
          onHoverEnd={() => setHoverLong(false)}
          aria-label={isWagerMarket ? 'Yes' : 'Long'}
          aria-pressed={selectedTradeSide === 'long' ? true : selectedTradeSide === 'short' ? false : undefined}
          {...MOTION_ACTION_BUTTON}
        >
          <AnimatePresence mode="wait" initial={false}>
            {showPositions && longUsd > 0 ? (
              <motion.span
                key="long-position"
                className="market-action-face market-action-face--position"
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -5 }}
                transition={{ duration: 0.2 }}
              >
                <span className="position-amount">
                  <RouletteStat
                    value={longUsd}
                    format={(v) => formatAmount(Number(v))}
                    shuffleKey={hopKey}
                    spinDir={navDir}
                    spinMs={560}
                    staggerMs={90}
                  />
                </span>
                {longPnlPct != null && (
                  <span className={`position-pnl ${pnlClass(longPnlPct)}`}>
                    <RouletteStat
                      value={longPnlPct}
                      format={(v) => formatPnlPct(Number(v))}
                      shuffleKey={hopKey}
                      spinDir={navDir}
                      delayMs={50}
                      spinMs={520}
                      staggerMs={80}
                    />
                  </span>
                )}
              </motion.span>
            ) : (
              <motion.span
                key="long-main"
                className="market-action-face market-action-face--odds"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
              >
                <AnimatePresence mode="sync" initial={false}>
                  {!actionIntroDone ? (
                    <motion.span
                      key="long-odds"
                      className="market-action-swap market-action-odds"
                      {...ACTION_FACE_SWAP}
                    >
                      <RouletteStat
                        value={livePrice}
                        format={(v) => `${Number(v).toFixed(1)}¢`}
                        shuffleKey={hopKey}
                        spinDir={navDir}
                        spinMs={560}
                        staggerMs={90}
                      />
                    </motion.span>
                  ) : isWagerMarket ? (
                    <motion.span
                      key="long-side"
                      className="market-action-swap market-action-side"
                      {...ACTION_FACE_SWAP}
                    >
                      YES
                    </motion.span>
                  ) : (
                    <motion.span key="long-arrow" className="market-action-swap" {...ACTION_FACE_SWAP}>
                      <BetskiTrendArrow direction="up" className="market-action-icon" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.span>
            )}
          </AnimatePresence>
          <AnimatePresence initial={false}>
            {hoverLong ? (
              <motion.span
                key="long-odds-hover"
                className="market-action-face market-action-odds market-action-odds-cover"
                {...ACTION_FACE_SWAP}
              >
                <RouletteStat
                  value={livePrice}
                  format={(v) => `${Number(v).toFixed(1)}¢`}
                  shuffleKey={`${hopKey}-long-hover`}
                  spinDir={navDir}
                  spinMs={560}
                  staggerMs={90}
                />
              </motion.span>
            ) : null}
          </AnimatePresence>
        </motion.button>

        <motion.button
          className={`action-button short-button${selectedTradeSide === 'long' ? ' is-opposite' : ''}`}
          onClick={() => onShortClick?.()}
          onHoverStart={() => {
            setHoverShort(true)
            playStatsRollingRetrigger(560)
          }}
          onHoverEnd={() => setHoverShort(false)}
          aria-label={isWagerMarket ? 'No' : 'Short'}
          aria-pressed={selectedTradeSide === 'short' ? true : selectedTradeSide === 'long' ? false : undefined}
          {...MOTION_ACTION_BUTTON}
        >
          <AnimatePresence mode="wait" initial={false}>
            {showPositions && shortUsd > 0 ? (
              <motion.span
                key="short-position"
                className="market-action-face market-action-face--position"
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -5 }}
                transition={{ duration: 0.2 }}
              >
                <span className="position-amount">
                  <RouletteStat
                    value={shortUsd}
                    format={(v) => formatAmount(Number(v))}
                    shuffleKey={hopKey}
                    spinDir={navDir}
                    spinMs={560}
                    staggerMs={90}
                  />
                </span>
                {shortPnlPct != null && (
                  <span className={`position-pnl ${pnlClass(shortPnlPct)}`}>
                    <RouletteStat
                      value={shortPnlPct}
                      format={(v) => formatPnlPct(Number(v))}
                      shuffleKey={hopKey}
                      spinDir={navDir}
                      delayMs={50}
                      spinMs={520}
                      staggerMs={80}
                    />
                  </span>
                )}
              </motion.span>
            ) : (
              <motion.span
                key="short-main"
                className="market-action-face market-action-face--odds"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
              >
                <AnimatePresence mode="sync" initial={false}>
                  {!actionIntroDone ? (
                    <motion.span
                      key="short-odds"
                      className="market-action-swap market-action-odds"
                      {...ACTION_FACE_SWAP}
                    >
                      <RouletteStat
                        value={100 - livePrice}
                        format={(v) => `${Number(v).toFixed(1)}¢`}
                        shuffleKey={hopKey}
                        spinDir={navDir}
                        delayMs={40}
                        spinMs={560}
                        staggerMs={90}
                      />
                    </motion.span>
                  ) : isWagerMarket ? (
                    <motion.span
                      key="short-side"
                      className="market-action-swap market-action-side"
                      {...ACTION_FACE_SWAP}
                    >
                      NO
                    </motion.span>
                  ) : (
                    <motion.span key="short-arrow" className="market-action-swap" {...ACTION_FACE_SWAP}>
                      <BetskiTrendArrow direction="down" className="market-action-icon" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.span>
            )}
          </AnimatePresence>
          <AnimatePresence initial={false}>
            {hoverShort ? (
              <motion.span
                key="short-odds-hover"
                className="market-action-face market-action-odds market-action-odds-cover"
                {...ACTION_FACE_SWAP}
              >
                <RouletteStat
                  value={100 - livePrice}
                  format={(v) => `${Number(v).toFixed(1)}¢`}
                  shuffleKey={`${hopKey}-short-hover`}
                  spinDir={navDir}
                  delayMs={40}
                  spinMs={560}
                  staggerMs={90}
                />
              </motion.span>
            ) : null}
          </AnimatePresence>
        </motion.button>

        <motion.div className="share-controls" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
          {isPhone && viralityWeightRows.length > 0 ? (
            <motion.button
              type="button"
              className="video-virality-weight-slot"
              aria-live="polite"
              aria-label={
                activeViralityWeight
                  ? `Open market stats. ${VIRALITY_METRIC_LABELS[activeViralityWeight.kind]} weight ${activeViralityWeight.pct}%`
                  : 'Open market stats'
              }
              onClick={() => onViralityWeightsClick?.()}
              initial={false}
              animate={{ opacity: overlayLocked ? 0 : 1 }}
              transition={overlayLocked ? HOP_FADE_OUT : HOP_FADE_IN}
            >
              <AnimatePresence initial={false}>
                {activeViralityWeight && ActiveViralityWeightIcon ? (
                  <motion.div
                    key={activeViralityWeight.kind}
                    className={`video-virality-weight video-virality-weight--${activeViralityWeight.kind}`}
                    initial={{ opacity: 0, x: '-60%' }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: '60%' }}
                    transition={{ duration: 0.34, ease: [0.22, 0.9, 0.28, 1] }}
                  >
                    <ActiveViralityWeightIcon size={26} strokeWidth={2.25} aria-hidden />
                    <span className="video-virality-weight__pct">{activeViralityWeight.pct}%</span>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </motion.button>
          ) : null}
          <button type="button" className="share-icon-button" aria-label="Share" onClick={() => onShareClick?.()}>
            <Send size={26} strokeWidth={2.25} />
          </button>
        </motion.div>
      </motion.div>
        </div>
      </div>
      {isPhone && hasViralityRoom ? (
        <motion.div
          className="video-virality-dock"
          initial={false}
          animate={{ opacity: overlayLocked ? 0 : 1 }}
          transition={overlayLocked ? HOP_FADE_OUT : HOP_FADE_IN}
        >
          <div
            className="video-virality-dock-sheet"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <ViralityProgress
              track={displayVirality}
              mixWeights={false}
              shuffleKey={overlayLocked ? displayOverlay.marketId : hopKey}
            />
          </div>
        </motion.div>
      ) : null}
    </div>
  )
}

export default VideoContainer
