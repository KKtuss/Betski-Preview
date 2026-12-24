import { Suspense, lazy, useState, useMemo, useEffect, useCallback, useRef } from 'react'
import { motion, AnimatePresence, LazyMotion, domAnimation } from 'framer-motion'
import VideoContainer from './VideoContainer'
import OrderbookPanel from './OrderbookPanel'
import { MarketSwipeScope } from './MarketSwipeFrame'
import BottomBar from './BottomBar'
import CollectionFlyOverlay from './CollectionFlyOverlay'
import MobileTradeSheet from './MobileTradeSheet'
import HomePanel from './HomePanel'
import NotificationToastStack from './NotificationToastStack'
import ResolutionInboxHost from './profile/ResolutionInboxOverlay'
import ResolutionInboxDevChip from './profile/ResolutionInboxDevChip'
import ConnectWalletSheet from './auth/ConnectWalletSheet'
import DesktopOnlyGate from './DesktopOnlyGate'
import MarketLiveSimulator from './MarketLiveSimulator'
import type { OpenBet, Wager } from '../types/discovery'
import type { AuthIntent } from '../types/session'
import type { PendingShare, PendingShareText, PendingShareTrade } from '../types/layoutShare'
import { useAppStoreSelector } from '../hooks/useAppStore'
import { useSession } from '../hooks/useSession'
import { useHashNavigation } from '../hooks/useHashNavigation'
import { useHomeMobileLayout } from '../hooks/useHomeMobileLayout'
import { useDiscoveryCatalogSelector } from '../hooks/useDiscoveryCatalog'
import { installSfxUnlock, playSfx, preloadSfx, setStatsRollHopSuppressed } from '../audio/sfx'
import SfxAdminChip from './SfxAdminChip'
import { useNotificationWatcher } from '../hooks/useNotificationWatcher'
import { useNotificationDemo } from '../hooks/useNotificationDemo'
import { useSocialStoreSelector } from '../hooks/useSocialStore'
import {
  executeTrade,
  setSelectedMarketId,
  setViewingProfileHandle,
  type MarketId
} from '../data/appStore'
import { addWager, applyWagerLiquidityBuy, ensureDiscoveryThumbnails, loadDiscoveryCatalog } from '../data/discoveryStore'
import {
  buildMarketCatalog,
  getAdjacentMarketId,
  getMarketById
} from '../data/marketCatalog'
import { startWagerPromotionEngine } from '../data/wagerPromotionEngine'
import { WagerCeremonyProvider } from './market/WagerCeremonyProvider'
import CeremonyChartsRules from './market/CeremonyChartsRules'
import CeremonyOrderbook from './market/CeremonyOrderbook'
import { buildMarketViewData } from '../utils/buildMarketViewData'
import { resolveViralityTrack } from '../utils/viralityTrack'
import { buildShareMarket } from '../utils/buildShareMarket'
import { consensusYesFromOpenBets, getWagerFills, resolveWagerQuickBuyMatch } from '../utils/wagerFills'
import { triggerCollectionFly } from '../utils/collectionFlyBus'
import { parseNotificationTargetRoute, resolveNotificationTarget } from '../utils/notificationEmitter'
import {
  findHolderForNotification,
  synthesizeFocusHolder
} from '../utils/notificationFocus'
import type { AppNotification, NotificationMarketFocus } from '../types/notifications'
import type { MarketHolder } from '../types/holders'
import { addDmChat, appendMessage, hasUnreadMessages, markChatRead } from '../data/socialStore'
import { setAuthResumeHandler, isAuthenticated, requestConnect } from '../data/sessionStore'
import './Layout.css'

const DiscoveryPanel = lazy(() => import('./DiscoveryPanel'))
const SocialsPanel = lazy(() => import('./SocialsPanel'))
const ProfilePanel = lazy(() => import('./ProfilePanel'))
const NotificationCenterPanel = lazy(() => import('./NotificationCenterPanel'))
const CreateWagerView = lazy(() =>
  import('./discovery/CreateWagerView').then((m) => ({ default: m.CreateWagerView }))
)

const Layout = () => {
  const selectedMarketId = useAppStoreSelector((s) => s.ui.selectedMarketId ?? 'legacy-1')
  const walletBalanceUsd = useAppStoreSelector((s) => s.wallet.balanceUsd)
  const trades = useAppStoreSelector((s) => s.trades)
  const positions = useAppStoreSelector((s) => s.positions)
  const viewingProfileHandle = useAppStoreSelector((s) => s.ui.viewingProfileHandle)
  const session = useSession()
  // Re-render Layout only when the selected market's live tip changes — not on
  // unrelated catalog churn. getMarketById still reads the fresh catalog.
  const selectedMarketLiveTip = useDiscoveryCatalogSelector((catalog) => {
    const batch = catalog.batches.find((entry) => entry.id === selectedMarketId)
    if (batch) {
      const last = batch.chart[batch.chart.length - 1]
      return `b:${batch.id}:${batch.yesOdds}:${last?.timestamp ?? 0}:${last?.value ?? 0}:${batch.volume}`
    }
    const wager = catalog.wagers.find((entry) => entry.id === selectedMarketId)
    if (wager) {
      return `w:${wager.id}:${wager.pool}:${wager.openBets.length}:${wager.fills?.length ?? 0}`
    }
    return selectedMarketId
  })
  const liveWager = useDiscoveryCatalogSelector((catalog) =>
    selectedMarketId.startsWith('wager')
      ? catalog.wagers.find((entry) => entry.id === selectedMarketId)
      : undefined
  )
  const chats = useSocialStoreSelector((s) => s.chats)
  const { route, navigate } = useHashNavigation()
  useNotificationWatcher()
  useNotificationDemo()

  useEffect(() => {
    const uninstall = installSfxUnlock()
    preloadSfx()
    return uninstall
  }, [])

  useEffect(() => startWagerPromotionEngine(), [])
  const liveWalletBalance = session.status === 'authenticated' ? walletBalanceUsd : 0
  const isGuest = session.status !== 'authenticated'

  const [activeTab, setActiveTab] = useState<
    'main' | 'socials' | 'discovery' | 'profile' | 'notifications' | 'create'
  >(() => {
    const guest = !isAuthenticated()
    if (route.type === 'discovery') return 'discovery'
    if (route.type === 'socials') return guest ? 'main' : 'socials'
    if (route.type === 'profile') return 'profile'
    if (route.type === 'notifications') return guest ? 'main' : 'notifications'
    return 'main'
  })

  const [createWagerOpen, setCreateWagerOpen] = useState(false)
  const [pendingWager, setPendingWager] = useState<Wager | null>(null)
  const [homeFeedOpen, setHomeFeedOpenState] = useState(false)
  const setHomeFeedOpen = useCallback((open: boolean) => {
    setStatsRollHopSuppressed(open)
    setHomeFeedOpenState(open)
  }, [])
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false)
  const [mobileSheetPage, setMobileSheetPage] = useState<0 | 1 | 2>(1)
  const [mobileSheetRequest, setMobileSheetRequest] = useState(0)
  const openMobileSheet = useCallback((page: 0 | 1 | 2) => {
    setMobileSheetPage(page)
    setMobileSheetRequest((n) => n + 1)
    setMobileSheetOpen(true)
  }, [])
  const homeMobileLayout = useHomeMobileLayout()
  const [homeFeedSide, setHomeFeedSide] = useState<'left' | 'right'>('left')
  const [activeMode, setActiveMode] = useState<'orderbook' | 'long' | 'short' | 'share'>('orderbook')
  const [requestedPreviewIndex, setRequestedPreviewIndex] = useState<number | null>(null)
  const [socialsInitialChatId, setSocialsInitialChatId] = useState<string | null>(null)
  const [pendingShare, setPendingShare] = useState<PendingShare | null>(null)
  const [pendingShareText, setPendingShareText] = useState<PendingShareText | null>(null)
  const [pendingShareTrade, setPendingShareTrade] = useState<PendingShareTrade | null>(null)
  const [tradeMarketId, setTradeMarketId] = useState<MarketId | null>(null)
  const [outcomeSide, setOutcomeSide] = useState<'no' | 'yes'>('yes')
  const [chartNow] = useState(() => Date.now())
  const [wagerSelectedOdds, setWagerSelectedOdds] = useState(50)
  const marketNavDirRef = useRef<-1 | 1>(1)
  const [marketEntrySeq, setMarketEntrySeq] = useState(0)
  const [panelNavStyle, setPanelNavStyle] = useState<'swipe' | 'fade'>('swipe')
  const [wagerFillTarget, setWagerFillTarget] = useState<OpenBet | undefined>(undefined)
  const [wagerFillAmount, setWagerFillAmount] = useState<number | null>(null)
  const [selectedChartHolder, setSelectedChartHolder] = useState<MarketHolder | null>(null)
  const [marketFocus, setMarketFocus] = useState<(NotificationMarketFocus & { marketId: string }) | null>(
    null
  )
  const lastHolderToggleAt = useRef(0)
  const toggleChartHolder = useCallback((holder: MarketHolder | null) => {
    const now = Date.now()
    if (now - lastHolderToggleAt.current < 120) return
    lastHolderToggleAt.current = now
    setSelectedChartHolder((current) => {
      if (holder == null) return null
      if (current?.id === holder.id) return null
      return holder
    })
  }, [])

  const selectedMarket = useMemo(
    () => getMarketById(selectedMarketId) ?? buildMarketCatalog()[0],
    [selectedMarketId, trades.length, selectedMarketLiveTip]
  )

  const isWagerMarket = selectedMarket.type === 'wager'
  const marketTradeOpen =
    !isWagerMarket &&
    tradeMarketId === selectedMarketId &&
    (activeMode === 'long' || activeMode === 'short')
  const orderbookMode =
    activeMode === 'share' || isWagerMarket || marketTradeOpen ? activeMode : 'orderbook'
  const wagerFills = useMemo(
    () => (liveWager ? getWagerFills(liveWager, trades) : []),
    [liveWager, trades]
  )
  const wagerFillsRef = useRef(wagerFills)
  wagerFillsRef.current = wagerFills
  const liveWagerRef = useRef(liveWager)
  liveWagerRef.current = liveWager
  const marketHopKey = `${selectedMarketId}:${marketEntrySeq}`

  const openMarket = useCallback(
    (
      marketId: MarketId,
      opts?: { fade?: boolean; trade?: 'long' | 'short'; focus?: NotificationMarketFocus }
    ) => {
      setMarketEntrySeq((seq) => seq + 1)
      setPanelNavStyle(opts?.fade ? 'fade' : 'swipe')
      setSelectedMarketId(marketId)
      setOutcomeSide(opts?.trade === 'short' || opts?.focus?.side === 'NO' ? 'no' : 'yes')
      const market = getMarketById(marketId)
      setMarketFocus(opts?.focus ? { ...opts.focus, marketId } : null)
      if (opts?.trade) {
        setActiveMode(opts.trade)
        setTradeMarketId(marketId)
        if (homeMobileLayout) openMobileSheet(1)
      } else {
        setActiveMode(market?.type === 'wager' ? 'long' : 'orderbook')
        setTradeMarketId(market?.type === 'wager' ? marketId : null)
        if (homeMobileLayout && opts?.focus) openMobileSheet(1)
      }
      setWagerFillTarget(undefined)
      setActiveTab('main')
      if (opts?.trade && !homeMobileLayout) {
        setHomeFeedOpen(true)
        setHomeFeedSide('left')
      } else if (!opts?.trade && homeMobileLayout) {
        setHomeFeedOpen(false)
      }
      navigate({ type: 'main', marketId })
    },
    [navigate, homeMobileLayout, openMobileSheet]
  )

  const selectedMarketIdRef = useRef(selectedMarketId)
  selectedMarketIdRef.current = selectedMarketId

  const openAdjacentMarket = useCallback(
    (delta: -1 | 1) => {
      // Sync ref so rapid reverse hops don't read a stale React id.
      const nextId = getAdjacentMarketId(selectedMarketIdRef.current, delta)
      if (!nextId) return
      selectedMarketIdRef.current = nextId
      marketNavDirRef.current = delta
      const market = getMarketById(nextId)
      const nextMode = market?.type === 'wager' ? 'long' : 'orderbook'
      setMarketFocus(null)
      setActiveMode(nextMode)
      setTradeMarketId(market?.type === 'wager' ? nextId : null)
      setWagerFillTarget(undefined)
      setPanelNavStyle('swipe')
      setSelectedMarketId(nextId)
      setOutcomeSide('yes')
      // Feed hops should not dismiss an open home rail / collapse home.
      navigate({ type: 'main', marketId: nextId })
    },
    [navigate]
  )

  const openProfile = useCallback(
    (handle: string | null) => {
      setViewingProfileHandle(handle)
      setActiveTab('profile')
      navigate({ type: 'profile', handle: handle ?? undefined })
    },
    [navigate]
  )

  const requireAuth = useCallback((intent: AuthIntent, onAuthed: () => void) => {
    if (isAuthenticated()) {
      onAuthed()
      return
    }
    requestConnect(intent)
  }, [])

  const openHomeTrade = useCallback(
    (marketId: MarketId, side: 'yes' | 'no') => {
      const mode = side === 'yes' ? 'long' : 'short'
      requireAuth({ kind: 'trade', mode, marketId }, () => {
        openMarket(marketId, { trade: mode })
      })
    },
    [openMarket, requireAuth]
  )

  const openCreateWager = useCallback(() => {
    if (homeMobileLayout) {
      setHomeFeedOpen(false)
      setMobileSheetOpen(false)
      setActiveTab('create')
      return
    }
    requireAuth({ kind: 'create-wager' }, () => setCreateWagerOpen(true))
  }, [requireAuth, homeMobileLayout])

  const openSocials = useCallback((chatId?: string) => {
    requireAuth({ kind: 'socials', chatId }, () => {
      setHomeFeedOpen(false)
      setMobileSheetOpen(false)
      setActiveMode('orderbook')
      setTradeMarketId(null)
      setSocialsInitialChatId(chatId ?? null)
      setActiveTab('socials')
      navigate({ type: 'socials', chatId })
    })
  }, [requireAuth, navigate])

  const openNotifications = useCallback(() => {
    if (!isAuthenticated()) return
    setActiveTab('notifications')
    setHomeFeedOpen(false)
    navigate({ type: 'notifications' })
  }, [navigate])

  const handleOpenNotification = useCallback(
    (notification: AppNotification) => {
      const dest = parseNotificationTargetRoute(resolveNotificationTarget(notification))
      setHomeFeedOpen(false)
      setMobileSheetOpen(false)
      if (dest.chatId) setSocialsInitialChatId(dest.chatId)
      if (dest.marketId) {
        const resolved = resolveNotificationTarget(notification)
        openMarket(dest.marketId, {
          focus: resolved.kind === 'market' ? resolved.focus : undefined
        })
        return
      }
      if (dest.tab === 'profile') {
        openProfile(dest.handle ?? null)
        return
      }
      if (dest.tab === 'socials') {
        openSocials(dest.chatId)
        return
      }
      if (dest.tab === 'discovery') {
        setActiveTab('discovery')
        navigate({ type: 'discovery' })
        return
      }
      if (dest.tab === 'notifications') {
        openNotifications()
      }
    },
    [navigate, openMarket, openNotifications, openProfile, openSocials]
  )

  useEffect(() => {
    void ensureDiscoveryThumbnails()
  }, [])

  useEffect(() => {
    if (!isGuest || homeMobileLayout) return
    if (activeTab === 'socials' || activeTab === 'notifications') {
      setActiveTab('main')
      navigate({ type: 'main', marketId: selectedMarketIdRef.current })
    }
  }, [isGuest, activeTab, navigate, homeMobileLayout])

  useEffect(() => {
    if (route.type === 'main' && route.marketId) {
      setSelectedMarketId(route.marketId)
      setActiveTab('main')
    } else if (route.type === 'discovery') setActiveTab('discovery')
    else if (route.type === 'socials') {
      if (!isAuthenticated() && !homeMobileLayout) {
        navigate({ type: 'main', marketId: selectedMarketIdRef.current })
        setActiveTab('main')
        return
      }
      setActiveTab('socials')
      if (route.chatId) setSocialsInitialChatId(route.chatId)
    } else if (route.type === 'profile') {
      setActiveTab('profile')
      setViewingProfileHandle(route.handle ?? null)
    } else if (route.type === 'notifications') {
      if (!isAuthenticated() && !homeMobileLayout) {
        navigate({ type: 'main', marketId: selectedMarketIdRef.current })
        setActiveTab('main')
        return
      }
      setActiveTab('notifications')
    } else if (route.type === 'main') setActiveTab('main')
  }, [
    route.type,
    route.type === 'main' ? route.marketId : undefined,
    route.type === 'profile' ? route.handle : undefined,
    route.type === 'socials' ? route.chatId : undefined,
    session.status,
    homeMobileLayout
  ])

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (window.location.hash) return
    navigate({ type: 'main', marketId: selectedMarketId })
  }, [])

  const addFriendChat = (handle: string) => addDmChat(handle)

  const handleChatRead = useCallback((chatId: string) => {
    markChatRead(chatId)
  }, [])

  const handlePendingShareHandled = useCallback(() => setPendingShare(null), [])
  const handlePendingShareTextHandled = useCallback(() => setPendingShareText(null), [])
  const handlePendingShareTradeHandled = useCallback(() => setPendingShareTrade(null), [])

  const hasUnreadMessagesFlag = hasUnreadMessages()

  const effectiveMarketId =
    activeMode === 'long' || activeMode === 'short'
      ? tradeMarketId ?? selectedMarketId
      : selectedMarketId

  const effectiveMarket = useMemo(
    () => getMarketById(effectiveMarketId) ?? selectedMarket,
    [effectiveMarketId, selectedMarket]
  )

  const marketData = useMemo(
    () => buildMarketViewData(effectiveMarket, outcomeSide, chartNow),
    [effectiveMarket, outcomeSide, chartNow]
  )
  const viralityTrack = useMemo(
    () => resolveViralityTrack(effectiveMarket, chartNow),
    [effectiveMarket, chartNow]
  )

  useEffect(() => {
    if (marketFocus && marketFocus.marketId !== selectedMarketId) {
      setMarketFocus(null)
    }
  }, [selectedMarketId, marketFocus])

  useEffect(() => {
    if (marketFocus?.marketId === selectedMarketId && !isWagerMarket) return
    setSelectedChartHolder(null)
  }, [selectedMarketId, effectiveMarketId])

  useEffect(() => {
    if (!marketFocus || marketFocus.marketId !== selectedMarketId || isWagerMarket) return
    const found = findHolderForNotification(
      marketData.holdersYes,
      marketData.holdersNo,
      marketFocus
    )
    setSelectedChartHolder(found ?? synthesizeFocusHolder(marketFocus))
  }, [
    selectedMarketId,
    isWagerMarket,
    marketFocus,
    marketData.holdersYes,
    marketData.holdersNo
  ])

  const canonicalSeries = marketData.chartDataByWindow['1D']
  const livePrice = canonicalSeries?.length ? canonicalSeries[canonicalSeries.length - 1].value : marketData.basePrice
  const liveChartDataByWindow = marketData.chartDataByWindow
  const liveTradesMarketKey = `${effectiveMarketId}:${outcomeSide}`

  useEffect(() => {
    const wager = liveWagerRef.current
    if (!isWagerMarket || !wager) return
    const focus = marketFocus?.marketId === wager.id ? marketFocus : null
    const fills = wagerFillsRef.current
    const handle = focus?.handle?.replace(/^@/, '').toLowerCase()
    const byId = focus?.fillId ? fills.find((fill) => fill.id === focus.fillId) : undefined
    const byHandle = handle
      ? fills.filter((fill) => fill.handle.replace(/^@/, '').toLowerCase() === handle)
      : []
    const byHandleSide =
      focus?.side ? byHandle.filter((fill) => fill.side === focus.side) : byHandle
    const handleAtOdds =
      focus?.odds != null
        ? (byHandleSide.find((fill) => fill.yesOdds === focus.odds) ??
          byHandle.find((fill) => fill.yesOdds === focus.odds))
        : undefined
    const fillHit = byId ?? handleAtOdds ?? byHandleSide[0] ?? byHandle[0]
    const odds =
      fillHit?.yesOdds ??
      focus?.odds ??
      consensusYesFromOpenBets(wager.openBets)
    setWagerSelectedOdds(odds)
    setWagerFillTarget(wager.openBets.find((bet) => bet.yesOdds === odds))
    if (focus?.side === 'NO') setActiveMode('short')
    else setActiveMode('long')
    setTradeMarketId(wager.id)
  }, [selectedMarketId, isWagerMarket, liveWager?.id, marketFocus])

  const openTrade = (mode: 'long' | 'short') => {
    requireAuth({ kind: 'trade', mode, marketId: selectedMarketId }, () => {
      setTradeMarketId(selectedMarketId)
      setActiveMode(mode)
      if (homeMobileLayout) openMobileSheet(1)
    })
  }

  const closeMobileSheet = () => {
    setMobileSheetOpen(false)
    setActiveMode('orderbook')
    setTradeMarketId(null)
  }

  const longPos = positions[selectedMarketId]?.side === 'long' ? positions[selectedMarketId] : undefined
  const shortPos = positions[selectedMarketId]?.side === 'short' ? positions[selectedMarketId] : undefined
  const displayPrice = isWagerMarket ? wagerSelectedOdds : livePrice
  const displaySeries = liveChartDataByWindow['1D'] ?? marketData.chartDataByWindow['1D']
  const displayStartPrice = displaySeries?.[0]?.value
  const displayPriceChange =
    displayStartPrice && displayStartPrice > 0
      ? ((displayPrice - displayStartPrice) / displayStartPrice) * 100
      : 0
  /** Ticket price is the side you are buying. NO is the complement of the YES line. */
  const tradePriceCents = orderbookMode === 'short' ? 100 - displayPrice : displayPrice
  const tradeStartCents =
    displayStartPrice != null && displayStartPrice > 0
      ? orderbookMode === 'short'
        ? 100 - displayStartPrice
        : displayStartPrice
      : 0
  const tradePriceChange =
    tradeStartCents > 0 ? ((tradePriceCents - tradeStartCents) / tradeStartCents) * 100 : 0
  const longUsd = (longPos?.shares ?? 0) * (displayPrice / 100)
  const shortUsd = (shortPos?.shares ?? 0) * ((100 - displayPrice) / 100)

  const tradePos = tradeMarketId ? positions[tradeMarketId] : undefined
  const holdingShares =
    activeMode === 'long'
      ? tradePos?.side === 'long'
        ? tradePos.shares
        : 0
      : activeMode === 'short'
        ? tradePos?.side === 'short'
          ? tradePos.shares
          : 0
        : 0
  const tradeAvgEntry =
    activeMode === 'long' && tradePos?.side === 'long'
      ? tradePos.avgEntry
      : activeMode === 'short' && tradePos?.side === 'short'
        ? tradePos.avgEntry
        : undefined

  const shareMarketPayload = buildShareMarket({
    selectedMarket,
    liveChartDataByWindow,
    marketChartDataByWindow: marketData.chartDataByWindow,
    livePrice
  })

  const handleDiscoveryTrade = useCallback(
    (params: {
      marketId: MarketId
      marketName: string
      side: 'yes' | 'no'
      usdAmount: number
      price: number
      matchFillId?: string
      autoMatch?: boolean
      skipFillSfx?: boolean
    }): { ok: true; matched?: boolean } | { ok: false } => {
      if (!isAuthenticated()) {
        requestConnect({ kind: 'discovery-trade', payload: params })
        return { ok: false }
      }
      // A promoted market keeps its wager id, so the book itself is the source
      // of truth for which kind of trade this is.
      const wager = loadDiscoveryCatalog().wagers.find((entry) => entry.id === params.marketId)
      const isWager = Boolean(wager)
      const result = executeTrade({
        marketId: params.marketId,
        marketName: params.marketName,
        side: params.side === 'yes' ? 'long' : 'short',
        action: 'buy',
        usdAmount: params.usdAmount,
        price: params.price / 100,
        source: isWager ? 'wager' : 'discovery',
        skipFillSfx: params.skipFillSfx
      })
      if (!result.ok) return { ok: false }
      const bought = getMarketById(params.marketId)
      triggerCollectionFly(
        (bought?.previews ?? [])
          .map((preview) => preview.thumbnailUrl)
          .filter((url): url is string => Boolean(url))
      )
      if (!isWager) return { ok: true }
      const side = params.side === 'yes' ? 'YES' : 'NO'
      const yesOdds =
        params.side === 'yes' ? Math.round(params.price) : 100 - Math.round(params.price)
      const matchFillId =
        params.autoMatch === false
          ? undefined
          : params.matchFillId ??
            (wager
              ? resolveWagerQuickBuyMatch(wager, side, params.usdAmount, yesOdds)
              : undefined)
      const applied = applyWagerLiquidityBuy(params.marketId, yesOdds, params.usdAmount, side, {
        matchFillId,
        fillId: result.tradeId
      })
      return { ok: true, matched: applied.matched }
    },
    []
  )

  useEffect(() => {
    if (route.type !== 'connect') return
    if (isAuthenticated()) {
      navigate({ type: 'main', marketId: selectedMarketId })
      return
    }
    requestConnect({ kind: 'connect' })
  }, [route.type, navigate, selectedMarketId])

  useEffect(() => {
    setAuthResumeHandler((intent) => {
      if (!intent) return
      if (intent.kind === 'create-wager') {
        if (homeMobileLayout) setActiveTab('create')
        else setCreateWagerOpen(true)
      }
      if (intent.kind === 'profile') openProfile(null)
      if (intent.kind === 'socials') openSocials(intent.chatId)
      if (intent.kind === 'discovery-trade') handleDiscoveryTrade(intent.payload)
      if (intent.kind === 'trade') {
        const mode = intent.mode ?? 'long'
        setTradeMarketId(intent.marketId ?? selectedMarketId)
        setActiveMode(mode)
        if (homeMobileLayout) openMobileSheet(1)
      }
      if (window.location.hash.replace(/^#\/?/, '') === 'connect') {
        navigate({ type: 'main', marketId: selectedMarketId })
      }
    })
    return () => setAuthResumeHandler(null)
  }, [handleDiscoveryTrade, openProfile, openSocials, navigate, selectedMarketId, homeMobileLayout, openMobileSheet])

  const homePanelProps = {
    onOpenMarket: openMarket,
    onOpenTrade: openHomeTrade,
    onViewProfile: (handle: string) => openProfile(handle),
    onOpenNotification: handleOpenNotification,
    onCollapse: () => setHomeFeedOpen(false),
    side: homeFeedSide,
    onToggleSide: () => setHomeFeedSide((prev) => (prev === 'left' ? 'right' : 'left'))
  } as const

  const chartsRulesBlock = (
    <CeremonyChartsRules
      selectedMarketId={selectedMarketId}
      marketHopKey={marketHopKey}
      marketNavDir={marketNavDirRef.current}
      panelNavStyle={panelNavStyle}
      isWagerMarket={isWagerMarket}
      liveWager={liveWager}
      wagerSelectedOdds={wagerSelectedOdds}
      wagerFillTarget={wagerFillTarget}
      wagerFills={wagerFills}
      setWagerSelectedOdds={setWagerSelectedOdds}
      setWagerFillTarget={setWagerFillTarget}
      requireAuth={requireAuth}
      liveChartDataByWindow={liveChartDataByWindow}
      effectiveMarket={effectiveMarket}
      selectedChartHolder={selectedChartHolder}
      viralityTrack={viralityTrack}
      marketData={marketData}
    />
  )

  const videoBlock = (
    <MarketSwipeScope
      marketId={selectedMarketId}
      hopKey={marketHopKey}
      dir={marketNavDirRef.current}
      style={panelNavStyle}
    >
    <div className="video-stage">
      <div className="panel video-panel">
        <VideoContainer
          market={selectedMarket}
          livePrice={displayPrice}
          priceChange={displayPriceChange}
          longUsd={longUsd}
          shortUsd={shortUsd}
          longAvgEntry={longPos?.avgEntry}
          shortAvgEntry={shortPos?.avgEntry}
          onLongClick={() => openTrade('long')}
          onShortClick={() => openTrade('short')}
          selectedTradeSide={
            activeMode === 'long' || activeMode === 'short' ? activeMode : null
          }
          onShareClick={() => {
            setActiveMode('share')
            setTradeMarketId(selectedMarketId)
            setHomeFeedOpen(false)
            if (homeMobileLayout) openMobileSheet(1)
          }}
          onViralityWeightsClick={() => {
            setActiveMode((mode) => {
              if (mode === 'long' || mode === 'short') return mode
              return outcomeSide === 'no' ? 'short' : 'long'
            })
            setTradeMarketId(selectedMarketId)
            openMobileSheet(0)
          }}
          onNavigateMarket={openAdjacentMarket}
          onOpenMarket={openMarket}
          onOpenTrade={openHomeTrade}
          requestedIndex={requestedPreviewIndex}
          onRequestedIndexHandled={() => setRequestedPreviewIndex(null)}
          navStyle={panelNavStyle}
        />
      </div>
    </div>
    </MarketSwipeScope>
  )

  const orderbookBlock = (
    <CeremonyOrderbook
      selectedMarketId={selectedMarketId}
      marketHopKey={marketHopKey}
      marketNavDir={marketNavDirRef.current}
      panelNavStyle={panelNavStyle}
      isWagerMarket={isWagerMarket}
      liveWager={liveWager}
      activeMode={activeMode}
      wagerSelectedOdds={wagerSelectedOdds}
      wagerFillTarget={wagerFillTarget}
      wagerFills={wagerFills}
      focusFillId={isWagerMarket ? marketFocus?.fillId : undefined}
      focusHandle={isWagerMarket ? marketFocus?.handle : undefined}
      focusSide={isWagerMarket ? marketFocus?.side : undefined}
      walletBalance={liveWalletBalance}
      wagerFillAmount={wagerFillAmount}
      compact={homeMobileLayout}
      onBack={() => {
        setActiveMode('orderbook')
        setTradeMarketId(null)
        setWagerFillAmount(null)
      }}
      onSelectSide={(side) => {
        const wager = liveWager ?? undefined
        setActiveMode(side === 'yes' ? 'long' : 'short')
        if (wager) setTradeMarketId(wager.id)
      }}
      onExecuteTrade={handleDiscoveryTrade}
      shareTargets={chats
        .filter((c) => c.kind === 'dm' || c.kind === 'group')
        .map((c) => ({
          id: c.id,
          title: c.title,
          kind: c.kind as 'dm' | 'group',
          avatar: c.avatar,
          members: c.members
        }))}
      onShareWager={({ chatId, side, stake }: { chatId: string; side: string; stake: number }) => {
        const wager = liveWager
        if (!wager) return
        requireAuth({ kind: 'socials', chatId }, () => {
          const chat = chats.find((c) => c.id === chatId)
          const stamp = Date.now()
          appendMessage({
            id: `m-wager-invite-${stamp}`,
            chatId,
            author: 'me',
            authorLabel: chat?.kind === 'group' ? 'You' : undefined,
            type: 'text',
            text: `Take the other side of my $${Math.round(stake)} ${side}`,
            timestamp: stamp
          })
          appendMessage({
            id: `m-wager-card-${stamp}`,
            chatId,
            author: 'me',
            authorLabel: chat?.kind === 'group' ? 'You' : undefined,
            type: 'market',
            market: {
              ...shareMarketPayload,
              marketId: wager.id
            },
            timestamp: stamp + 1
          })
          playSfx('shill')
        })
      }}
      marketPanel={
        <OrderbookPanel
          activeMode={orderbookMode}
          currentPrice={tradePriceCents / 100}
          compact={homeMobileLayout}
          suppressMountMotion
          onBack={() => {
            setActiveMode('orderbook')
            setTradeMarketId(null)
          }}
          holdersYes={marketData.holdersYes}
          holdersNo={marketData.holdersNo}
          selectedHolderId={selectedChartHolder?.id ?? null}
          focusSide={marketFocus?.side}
          pinnedHolder={selectedChartHolder}
          onSelectHolder={toggleChartHolder}
          chartSeries={liveChartDataByWindow.MAX ?? liveChartDataByWindow['1D'] ?? []}
          onViewProfile={(handle) => openProfile(handle)}
          walletBalance={liveWalletBalance}
          holdingShares={holdingShares}
          marketTitle={effectiveMarket.name}
          liquidityUsd={effectiveMarket.volume}
          priceChange24h={tradePriceChange}
          avgEntry={tradeAvgEntry}
          onToggleSide={() => setActiveMode((mode) => (mode === 'short' ? 'long' : 'short'))}
          onTradeExecuted={(trade) => {
            if (!isAuthenticated()) {
              requestConnect({ kind: 'trade' })
              return
            }
            const mId = tradeMarketId ?? selectedMarketId
            const m = getMarketById(mId)
            const isWager = m?.type === 'wager'
            const result = executeTrade({
              marketId: mId,
              marketName: m?.name ?? 'Market',
              side: trade.side,
              action: trade.action,
              usdAmount: trade.usdAmount,
              price: trade.price,
              source: isWager ? 'wager' : 'main'
            })
            if (result.ok && isWager && trade.action === 'buy') {
              const sideCents = Math.round(trade.price * 100)
              const yesLineCents = trade.side === 'short' ? 100 - sideCents : sideCents
              applyWagerLiquidityBuy(
                mId,
                yesLineCents,
                trade.usdAmount,
                trade.side === 'long' ? 'YES' : 'NO',
                { fillId: result.tradeId }
              )
            }
            if (result.ok && trade.action === 'buy') {
              const thumbs = (m?.previews ?? [])
                .map((preview) => preview.thumbnailUrl)
                .filter((url): url is string => Boolean(url))
              triggerCollectionFly(thumbs)
            }
          }}
          shareTargets={chats.filter((c) => c.kind === 'dm' || c.kind === 'group') as Array<{
            id: string
            kind: 'dm' | 'group'
            title: string
          }>}
          onShareToChat={(chatId) => {
            requireAuth({ kind: 'socials', chatId }, () => {
              setSocialsInitialChatId(chatId)
              setPendingShare({
                key: `share-${Date.now()}-${Math.random().toString(16).slice(2)}`,
                chatId,
                market: shareMarketPayload
              })
              setActiveMode('orderbook')
              setTradeMarketId(null)
              setActiveTab('socials')
              navigate({ type: 'socials' })
            })
          }}
        />
      }
    />
  )

  const mobileActivityBlock = (
    <OrderbookPanel
      activeMode="orderbook"
      currentPrice={livePrice / 100}
      holdersYes={marketData.holdersYes}
      holdersNo={marketData.holdersNo}
      selectedHolderId={selectedChartHolder?.id ?? null}
      focusSide={marketFocus?.side}
      pinnedHolder={selectedChartHolder}
      onSelectHolder={toggleChartHolder}
      chartSeries={liveChartDataByWindow.MAX ?? liveChartDataByWindow['1D'] ?? []}
      onViewProfile={(handle) => openProfile(handle)}
      walletBalance={liveWalletBalance}
      compact={homeMobileLayout}
    />
  )

  const showHomeMobileFull = activeTab === 'main' && homeFeedOpen && homeMobileLayout
  const isMobileMain = activeTab === 'main' && homeMobileLayout && !showHomeMobileFull
  const isMobileSecondaryTab =
    homeMobileLayout && !isMobileMain && activeTab !== 'main'

  const socialsPanel = (
    <SocialsPanel
      chats={chats}
      onChatRead={handleChatRead}
      shareMarket={shareMarketPayload}
      initialActiveChatId={socialsInitialChatId ?? undefined}
      pendingShare={pendingShare ?? undefined}
      onPendingShareHandled={handlePendingShareHandled}
      pendingShareText={pendingShareText ?? undefined}
      onPendingShareTextHandled={handlePendingShareTextHandled}
      pendingShareTrade={pendingShareTrade ?? undefined}
      onPendingShareTradeHandled={handlePendingShareTradeHandled}
      onAddFriend={(handle) => addFriendChat(handle)}
      onOpenMarket={openMarket}
      onViewProfile={(handle) => openProfile(handle)}
    />
  )

  const discoveryPanel = (
    <DiscoveryPanel
      isVisible={activeTab === 'discovery'}
      onCreateWager={openCreateWager}
      injectWager={pendingWager}
      onWagerInjected={() => setPendingWager(null)}
      onOpenMarket={openMarket}
      onExecuteTrade={handleDiscoveryTrade}
      onViewProfile={(handle) => openProfile(handle)}
      walletBalance={liveWalletBalance}
    />
  )

  const profilePanel = (
    <ProfilePanel
      viewingHandle={viewingProfileHandle}
      onBackToSelfProfile={() => openProfile(null)}
      onConnectWallet={() => requestConnect({ kind: 'profile' })}
      onOpenMarket={openMarket}
      onMessageUser={(handle) => {
        requireAuth({ kind: 'socials' }, () => {
          openSocials(addDmChat(handle))
        })
      }}
      onShareTrade={(trade) => {
        requireAuth({ kind: 'socials', chatId: 'group-1' }, () => {
          const targetChatId = 'group-1'
          setSocialsInitialChatId(targetChatId)
          setPendingShare(null)
          setPendingShareText(null)
          setPendingShareTrade({ key: `trade-${Date.now()}`, chatId: targetChatId, trade })
          setActiveTab('socials')
          navigate({ type: 'socials' })
        })
      }}
    />
  )

  const handleBottomTabClick = useCallback(
    (tabId: string) => {
      setMobileSheetOpen(false)
      if (tabId === 'tab1') {
        setActiveTab('main')
        setHomeFeedOpen(!homeFeedOpen)
        navigate({ type: 'main', marketId: selectedMarketId })
        return
      }
      if (tabId === 'center') {
        // Phone Home is its own panel — Betski from Home (or other tabs) returns to main.
        // Already on main (desktop or phone): Betski opens wager creation.
        if (homeMobileLayout && (homeFeedOpen || activeTab !== 'main')) {
          setActiveTab('main')
          setHomeFeedOpen(false)
          navigate({ type: 'main', marketId: selectedMarketId })
          return
        }
        if (activeTab === 'main') {
          openCreateWager()
          return
        }
        setActiveTab('main')
        setHomeFeedOpen(false)
        navigate({ type: 'main', marketId: selectedMarketId })
        return
      }
      if (tabId === 'tab2') {
        setHomeFeedOpen(false)
        setActiveMode('orderbook')
        setTradeMarketId(null)
        setSocialsInitialChatId(null)
        setPendingShare(null)
        setActiveTab('discovery')
        navigate({ type: 'discovery' })
        return
      }
      if (tabId === 'tab3') {
        if (homeMobileLayout) {
          setHomeFeedOpen(false)
          setMobileSheetOpen(false)
          setActiveTab('socials')
          navigate({ type: 'socials' })
          return
        }
        openSocials()
        return
      }
      if (tabId === 'tab4') {
        setHomeFeedOpen(false)
        setActiveMode('orderbook')
        setTradeMarketId(null)
        setPendingShare(null)
        setSocialsInitialChatId(null)
        openProfile(null)
      }
    },
    [
      activeTab,
      homeFeedOpen,
      homeMobileLayout,
      navigate,
      openCreateWager,
      openProfile,
      openSocials,
      selectedMarketId
    ]
  )

  const bottomCurrentTab =
    activeTab === 'create'
      ? 'center'
      : activeTab === 'main'
        ? homeFeedOpen
          ? 'tab1'
          : 'center'
        : activeTab === 'discovery'
          ? 'tab2'
          : activeTab === 'socials'
            ? 'tab3'
            : 'tab4'

  return (
    <LazyMotion features={domAnimation} strict={false}>
    <WagerCeremonyProvider
      activeMarketId={selectedMarketId}
      isMarketTabActive={activeTab === 'main'}
    >
    <motion.div
      className={`layout${homeMobileLayout ? ' layout--mobile' : ''}${isMobileMain ? ' layout--mobile-main' : ''}${isMobileSecondaryTab ? ' layout--mobile-tab' : ''}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.5 }}
    >
      <SfxAdminChip />
      {import.meta.env.DEV && <ResolutionInboxDevChip />}
      <MarketLiveSimulator
        enabled={activeTab === 'main'}
        selectedMarketId={selectedMarketId}
        isBatchMarket={selectedMarket.type === 'batch'}
        livePrice={livePrice}
        marketKey={liveTradesMarketKey}
        seedTrades={marketData.recentTrades}
      />
      <Suspense fallback={null}>
      {showHomeMobileFull ? (
        <div className="mobile-tab-shell mobile-tab-shell--home">
          <HomePanel variant="fullscreen" {...homePanelProps} />
        </div>
      ) : isMobileMain ? (
        <main className="mobile-app">
          <section className="mobile-video-section" aria-label="Market video">
            {videoBlock}
          </section>
        </main>
      ) : isMobileSecondaryTab ? (
        <div className="mobile-tab-shell">
          {activeTab === 'discovery' ? (
            discoveryPanel
          ) : activeTab === 'profile' ? (
            profilePanel
          ) : (
            <DesktopOnlyGate
              tabLabel={
                activeTab === 'socials'
                  ? 'Socials'
                  : activeTab === 'notifications'
                    ? 'Notifications'
                    : 'Create wager'
              }
            />
          )}
        </div>
      ) : activeTab === 'main' ? (
        <>
          <motion.div
            className={`layout-left${homeFeedOpen && !homeMobileLayout && homeFeedSide === 'left' ? ' layout-home-feed' : ''}`}
            initial={{ x: -50, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.1 }}
          >
            <div
              className={`layout-column-body${homeFeedOpen && !homeMobileLayout && homeFeedSide === 'left' ? ' is-covered' : ''}`}
              aria-hidden={homeFeedOpen && !homeMobileLayout && homeFeedSide === 'left'}
            >
              {chartsRulesBlock}
            </div>
            {homeFeedOpen && !homeMobileLayout && homeFeedSide === 'left' ? (
              <div className="layout-column-cover">
                <HomePanel variant="rail" {...homePanelProps} />
              </div>
            ) : null}
          </motion.div>
          <motion.div
            className="layout-center"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.2 }}
          >
            {videoBlock}
          </motion.div>
          <motion.div
            className={`layout-right${homeFeedOpen && !homeMobileLayout && homeFeedSide === 'right' ? ' layout-home-feed' : ''}`}
            initial={{ x: 50, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.1 }}
          >
            <div
              className={`layout-column-body${homeFeedOpen && !homeMobileLayout && homeFeedSide === 'right' ? ' is-covered' : ''}`}
              aria-hidden={homeFeedOpen && !homeMobileLayout && homeFeedSide === 'right'}
            >
              {orderbookBlock}
            </div>
            {homeFeedOpen && !homeMobileLayout && homeFeedSide === 'right' ? (
              <div className="layout-column-cover">
                <HomePanel variant="rail" {...homePanelProps} />
              </div>
            ) : null}
          </motion.div>
        </>
      ) : activeTab === 'notifications' && !isGuest ? (
        <motion.div
          className="layout-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.25 }}
          style={{ gridColumn: '1 / -1' }}
        >
          <NotificationCenterPanel
            onBack={() => {
              setActiveTab('main')
              setHomeFeedOpen(true)
              navigate({ type: 'main', marketId: selectedMarketId })
            }}
            onOpenNotification={handleOpenNotification}
          />
        </motion.div>
      ) : activeTab === 'socials' && !isGuest ? (
        <motion.div
          className="layout-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.25 }}
          style={{ gridColumn: '1 / -1' }}
        >
          {socialsPanel}
        </motion.div>
      ) : activeTab === 'discovery' ? (
        <motion.div
          className="layout-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.25 }}
          style={{ gridColumn: '1 / -1' }}
        >
          {discoveryPanel}
        </motion.div>
      ) : activeTab === 'profile' ? (
        <motion.div
          className="layout-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.25 }}
          style={{ gridColumn: '1 / -1' }}
        >
          {profilePanel}
        </motion.div>
      ) : null}

      {(isMobileMain || showHomeMobileFull) && (
        <MobileTradeSheet
          open={mobileSheetOpen}
          initialPage={mobileSheetPage}
          pageRequest={mobileSheetRequest}
          onClose={closeMobileSheet}
          tradeLabel={
            activeMode === 'share'
              ? 'Share'
              : isWagerMarket
                ? (activeMode === 'short' ? 'Buy NO' : 'Buy YES')
                : activeMode === 'short'
                  ? 'Short'
                  : 'Long'
          }
          rules={chartsRulesBlock}
          trade={orderbookBlock}
          activity={mobileActivityBlock}
        />
      )}

      <BottomBar
        currentTab={bottomCurrentTab}
        hasUnreadMessages={!isGuest && hasUnreadMessagesFlag}
        socialsLocked={isGuest && !homeMobileLayout}
        onTabClick={handleBottomTabClick}
      />

      {!isGuest && <NotificationToastStack onOpenNotification={handleOpenNotification} />}
      {!isGuest && <ResolutionInboxHost />}

      <ConnectWalletSheet />

      <CollectionFlyOverlay />

      <AnimatePresence>
        {createWagerOpen && !homeMobileLayout && (
          <CreateWagerView
            onClose={() => setCreateWagerOpen(false)}
            onPublish={(w) => {
              addWager(w)
              setPendingWager(w)
              setCreateWagerOpen(false)
              setActiveTab('discovery')
              navigate({ type: 'discovery' })
            }}
          />
        )}
      </AnimatePresence>
      </Suspense>
    </motion.div>
    </WagerCeremonyProvider>
    </LazyMotion>
  )
}

export default Layout
