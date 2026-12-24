import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type TouchEvent as ReactTouchEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowLeft, BadgeCheck, Bell, Heart, MessageSquare, Pencil, Settings, UserCheck, UserPlus, Users, Wallet } from 'lucide-react'
import { useAppStore } from '../hooks/useAppStore'
import { useDiscoveryCatalog } from '../hooks/useDiscoveryCatalog'
import { CURRENT_USER_HANDLE, clearCurrentUserPositions, updateCurrentUserIdentity, type MarketId } from '../data/appStore'
import { resolveLocalClip } from '../data/localStemVideos'
import { useLpBook } from '../data/lpBook'
import { clearCurrentUserWagerFills } from '../data/discoveryStore'
import { requestConnect, disconnectSession, updateSessionProfile } from '../data/sessionStore'
import { useSession } from '../hooks/useSession'
import { buildMarketCatalog, type Market } from '../data/marketCatalog'
import type { OpenBet } from '../types/discovery'
import { getPromotionProgress } from '../utils/wagerPromotion'
import type { ProfileTrade } from '../data/profileMock'
import { tradeRecordsToProfileTrades } from '../utils/tradeHistory'
import { resolveHighlightMarketChart } from '../utils/profileChart'
import {
  coherentHighlightSeed,
  simulateCoherentHighlightFromChart
} from '../utils/simulateCoherentHighlight'
import { estimateTradeXp } from '../utils/tradeXp'
import { buildHomeArticles } from '../utils/homeArticles'
import { sumProfileSocialLikes } from '../utils/profileSocialLikes'
import { loadHoldersNotes, subscribeHoldersNotes } from '../data/holdersNotesStore'
import { onAvatarError, resolveProfileAvatar } from '../utils/avatarUrl'
import {
  PROFILE_GAMIFICATION,
  PROFILE_TIME_WINDOWS,
  type ProfileTimeWindow
} from '../data/profileConstants'
import { isFriendskiHandle } from '../data/profileRegistry'
import {
  LOOTBOX_OPEN_VIDEO_SRC
} from '../data/profileLootboxes'
import { useHomeMobileLayout } from '../hooks/useHomeMobileLayout'
import { playSfx } from '../audio/sfx'
import ProfileAnalyticsPanel from './profile/ProfileAnalyticsPanel'
import ProfileEquityChart from './profile/ProfileEquityChart'
import ProfileHighlightsGrid, { type ProfileHighlightRow } from './profile/ProfileHighlightsGrid'
import PnlCelebrationOverlay from './profile/PnlCelebrationOverlay'
import ProfileLootboxesStrip from './profile/ProfileLootboxesStrip'
import ProfileLootboxVideo from './profile/ProfileLootboxVideo'
import ProfilePositionsList, { type ProfilePosition } from './profile/ProfilePositionsList'
import ProfileTradeTape, { type ProfileLpActivity } from './profile/ProfileTradeTape'
import ProfileEditPopup from './profile/ProfileEditPopup'
import ProfileWalletPopup from './profile/ProfileWalletPopup'
import NotificationSettingsSection from './NotificationSettingsSection'
import './Panel.css'
import './ProfilePanel.css'

type ProfileMobileSection = 'profile' | 'activity'
type ProfileMobileTradingView = 'stats' | 'chart'

const DAY_MS = 24 * 60 * 60 * 1000
const GUEST_PEEK_MS = 6500
const GUEST_PEEK_PAUSE_MS = 10_000
const FOLLOWING_STORAGE_KEY = 'betski.following.v1'
const FOLLOWED_BY_STORAGE_KEY = 'betski.followed-by.v1'
const UNFOLLOWED_STORAGE_KEY = 'betski.unfollowed.v1'
const FOLLOW_BACK_MS = 1600

const readHandleList = (key: string): string[] => {
  try {
    const raw = localStorage.getItem(key)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter((h): h is string => typeof h === 'string') : []
  } catch {
    return []
  }
}

const writeHandleList = (key: string, handles: string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(handles))
  } catch {
    /* ignore quota / private mode */
  }
}

const theyFollowYouNow = (handle: string): boolean => {
  if (!handle) return false
  if (isFriendskiHandle(handle)) return true
  return readHandleList(FOLLOWED_BY_STORAGE_KEY).includes(handle)
}

const followingThemNow = (handle: string): boolean => {
  if (!handle) return false
  if (readHandleList(UNFOLLOWED_STORAGE_KEY).includes(handle)) return false
  if (isFriendskiHandle(handle)) return true
  return readHandleList(FOLLOWING_STORAGE_KEY).includes(handle)
}

/** Promotion progress reads the heaviest 5-odds band, not the whole book. */
const wagerToMarketPct = (
  openBets: OpenBet[] | undefined,
  promotionThreshold: number | undefined
): number | undefined => {
  if (!openBets?.length || !promotionThreshold) return undefined
  return Math.round(getPromotionProgress({ openBets, promotionThreshold }).pct)
}

const ProfilePanel = ({
  onShareTrade,
  viewingHandle = null,
  onBackToSelfProfile,
  onOpenMarket,
  onConnectWallet,
  onMessageUser
}: {
  onShareTrade?: (trade: {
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
  }) => void
  viewingHandle?: string | null
  onBackToSelfProfile?: () => void
  onOpenMarket?: (marketId: MarketId) => void
  onConnectWallet?: () => void
  onMessageUser?: (handle: string) => void
}) => {
  const appState = useAppStore()
  const session = useSession()
  const catalog = useDiscoveryCatalog()
  const holdersNotes = useSyncExternalStore(subscribeHoldersNotes, loadHoldersNotes, loadHoldersNotes)
  const markets = useMemo(() => buildMarketCatalog(), [catalog])
  const marketById = useMemo(() => new Map<string, Market>(markets.map((m) => [m.id, m])), [markets])
  const marketByName = useMemo(() => new Map<string, Market>(markets.map((m) => [m.name, m])), [markets])
  const marketThumb = (m: Market | undefined) => m?.previews.find((p) => p.thumbnailUrl)?.thumbnailUrl
  const selfHandle = session.user?.handle ?? CURRENT_USER_HANDLE
  const isGuestSelf = !viewingHandle && session.status !== 'authenticated'
  const dailyPodium = useMemo(() => {
    const cutoff = Date.now() - DAY_MS
    return Object.values(appState.users)
      .filter((u) => u.handle !== CURRENT_USER_HANDLE)
      .map((u) => {
        const pnl = u.trades.reduce((acc, t) => {
          if (t.side !== 'sell' || t.timestampMs < cutoff) return acc
          return acc + t.pnlUsd
        }, 0)
        return {
          handle: u.handle,
          displayName: u.displayName,
          avatar: resolveProfileAvatar(u.handle, u.avatar),
          pnl
        }
      })
      .sort((a, b) => b.pnl - a.pnl)
      .slice(0, 3)
  }, [appState.users])
  const [guestPeekIndex, setGuestPeekIndex] = useState(0)
  const [guestPeekHold, setGuestPeekHold] = useState(0)
  const guestPeekResumeAtRef = useRef(0)
  const guestPeekHandle = isGuestSelf ? dailyPodium[guestPeekIndex]?.handle : undefined
  const isSelf = !isGuestSelf && (!viewingHandle || viewingHandle === selfHandle)
  const profileUser = isGuestSelf
    ? appState.users[guestPeekHandle ?? '']
    : isSelf
      ? appState.users[selfHandle]
      : appState.users[viewingHandle ?? ''] ?? appState.users[CURRENT_USER_HANDLE]

  const isOtherProfile = !isSelf && !isGuestSelf
  const otherHandle = isOtherProfile
    ? (viewingHandle ?? profileUser?.handle ?? '').replace(/^@/, '')
    : ''
  const storedDisplayName =
    isSelf && session.user?.displayName
      ? session.user.displayName
      : (profileUser?.displayName ?? (isGuestSelf ? '' : CURRENT_USER_HANDLE))
  const storedAvatar = resolveProfileAvatar(
    profileUser?.handle ?? '',
    isSelf ? (session.user?.avatar ?? profileUser?.avatar) : profileUser?.avatar
  )
  const rawPfpSrc = storedAvatar
  const displayName = storedDisplayName
  const [editingProfile, setEditingProfile] = useState(false)
  const [walletOpen, setWalletOpen] = useState(false)
  const [profileTimeWindow, setProfileTimeWindow] = useState<ProfileTimeWindow>(isGuestSelf ? '1d' : '30d')
  const [followingThem, setFollowingThem] = useState(() => followingThemNow(otherHandle))
  const [theyFollowYou, setTheyFollowYou] = useState(() => theyFollowYouNow(otherHandle))
  const followBackTimerRef = useRef<number | null>(null)
  const [tapeView, setTapeView] = useState<'activity' | 'history'>('activity')
  const [lootboxVideoOpen, setLootboxVideoOpen] = useState(false)
  const isMobileLayout = useHomeMobileLayout()
  const [notifSettingsOpen, setNotifSettingsOpen] = useState(false)
  const [mobileSection, setMobileSection] = useState<ProfileMobileSection>('profile')
  const [mobileTradingView, setMobileTradingView] = useState<ProfileMobileTradingView>('stats')
  /** Which of the stacked mobile panels owns the main vertical slot. */
  const [mobileFocusPanel, setMobileFocusPanel] = useState<'trading' | 'highlights'>('trading')
  const [celebrationIndex, setCelebrationIndex] = useState<number | null>(null)
  /** Freeze the podium deck while celebrating so nav can’t drift if highlights recompute. */
  const [celebrationDeck, setCelebrationDeck] = useState<ProfileHighlightRow[] | null>(null)
  const mobileProfileSectionRef = useRef<HTMLDivElement>(null)
  const mobileActivitySectionRef = useRef<HTMLDivElement>(null)
  const panelSwipeStartY = useRef<number | null>(null)
  const guestPeekTouch = useRef<{ x: number; y: number } | null>(null)

  const highlightsExpanded = mobileFocusPanel === 'highlights'
  const [highlightsNeedOverlay, setHighlightsNeedOverlay] = useState(true)
  const tradingIntrinsicRef = useRef(220)
  const highlightsOverlay = isMobileLayout && highlightsNeedOverlay
  const highlightsFill = isMobileLayout && !highlightsNeedOverlay

  useLayoutEffect(() => {
    const section = mobileProfileSectionRef.current
    if (!section || !isMobileLayout) {
      setHighlightsNeedOverlay(false)
      return
    }
    const HIGHLIGHTS_FILL_MIN = 196
    const HIGHLIGHTS_FILL_ENTER = 228
    const STAGE_RATIO = 216 / 540
    const measure = () => {
      const card = section.querySelector('.profile-card') as HTMLElement | null
      const handle = section.querySelector('.profile-highlights-handle') as HTMLElement | null
      const trading = section.querySelector('.profile-trading--combined') as HTMLElement | null
      if (!card) return
      const gap = Number.parseFloat(getComputedStyle(section).rowGap) || 0
      const expanded = section.classList.contains('is-highlights-expanded')
      const anchor = expanded && trading ? trading : card
      const top = anchor.getBoundingClientRect().bottom - section.getBoundingClientRect().top + gap
      section.style.setProperty('--highlights-cover-top', `${Math.max(0, Math.round(top))}px`)
      if (handle) {
        const sheet = handle.closest('.profile-highlights-sheet')
        const sheetStyle = sheet ? getComputedStyle(sheet) : null
        const borderY = sheetStyle
          ? (Number.parseFloat(sheetStyle.borderTopWidth) || 0) + (Number.parseFloat(sheetStyle.borderBottomWidth) || 0)
          : 0
        section.style.setProperty('--highlights-bar', `${Math.round(handle.offsetHeight + borderY)}px`)
      }

      const loot = section.querySelector('.profile-lootboxes-panel') as HTMLElement | null
      const tradingTop = trading?.querySelector('.profile-trading-top') as HTMLElement | null
      const tradingCs = trading ? getComputedStyle(trading) : null
      const padY = tradingCs
        ? (Number.parseFloat(tradingCs.paddingTop) || 0) + (Number.parseFloat(tradingCs.paddingBottom) || 0)
        : 0
      const padX = tradingCs
        ? (Number.parseFloat(tradingCs.paddingLeft) || 0) + (Number.parseFloat(tradingCs.paddingRight) || 0)
        : 0
      const innerWidth = Math.max(0, (trading?.clientWidth || section.clientWidth) - padX)
      const stageH = Math.max(96, innerWidth * STAGE_RATIO)
      const socialH = (trading?.querySelector('.profile-analytics__social') as HTMLElement | null)?.offsetHeight ?? 0
      const kickerH =
        (trading?.querySelector('.profile-analytics__block-head') as HTMLElement | null)?.offsetHeight ?? 0
      const topH = tradingTop?.offsetHeight ?? 22
      const statsH = topH + padY + socialH + kickerH + stageH
      const chartH = topH + padY + 128
      const body = trading?.querySelector('.profile-trading-body') as HTMLElement | null
      const bodyVisible = Boolean(body && getComputedStyle(body).display !== 'none')
      if (trading && bodyVisible) {
        tradingIntrinsicRef.current = Math.max(statsH, chartH)
      }
      const tradingIntrinsic = trading ? tradingIntrinsicRef.current : 0
      const lootH = loot && getComputedStyle(loot).display !== 'none' ? loot.offsetHeight : 0
      const handleH = handle?.offsetHeight ?? 40
      const blocks = 1 + (lootH ? 1 : 0) + (trading ? 1 : 0) + 1
      if (expanded) return
      const leftover =
        section.clientHeight - card.scrollHeight - lootH - tradingIntrinsic - handleH - gap * Math.max(0, blocks - 1)
      setHighlightsNeedOverlay((prev) => {
        const next = leftover < (prev ? HIGHLIGHTS_FILL_ENTER : HIGHLIGHTS_FILL_MIN)
        return next === prev ? prev : next
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(section)
    const card = section.querySelector('.profile-card')
    if (card) observer.observe(card)
    const trading = section.querySelector('.profile-trading--combined')
    if (trading) observer.observe(trading)
    const scroller = section.querySelector('.profile-mobile-section-scroll')
    scroller?.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      scroller?.removeEventListener('scroll', measure)
    }
  }, [isMobileLayout, mobileSection, highlightsExpanded, isOtherProfile])

  const openGuestConnect = () => {
    if (onConnectWallet) onConnectWallet()
    else requestConnect({ kind: 'profile' })
  }

  const clearFollowBackTimer = () => {
    if (followBackTimerRef.current == null) return
    window.clearTimeout(followBackTimerRef.current)
    followBackTimerRef.current = null
  }

  useEffect(() => {
    setFollowingThem(followingThemNow(otherHandle))
    setTheyFollowYou(theyFollowYouNow(otherHandle))
    return () => clearFollowBackTimer()
  }, [otherHandle])

  useEffect(() => {
    if (!isSelf) {
      setEditingProfile(false)
      setWalletOpen(false)
    }
  }, [isSelf])

  useEffect(() => {
    if (!isMobileLayout) return
    if (isOtherProfile) {
      setMobileSection('profile')
      setMobileTradingView('chart')
      setMobileFocusPanel('trading')
      return
    }
    setMobileTradingView('stats')
    setMobileFocusPanel('trading')
  }, [isMobileLayout, isOtherProfile, otherHandle])

  const persistFollowing = (handle: string, on: boolean) => {
    const handles = new Set(readHandleList(FOLLOWING_STORAGE_KEY))
    if (on) handles.add(handle)
    else handles.delete(handle)
    writeHandleList(FOLLOWING_STORAGE_KEY, [...handles])
  }

  const persistFollowedBy = (handle: string) => {
    const handles = new Set(readHandleList(FOLLOWED_BY_STORAGE_KEY))
    handles.add(handle)
    writeHandleList(FOLLOWED_BY_STORAGE_KEY, [...handles])
  }

  const persistUnfollowed = (handle: string, on: boolean) => {
    const handles = new Set(readHandleList(UNFOLLOWED_STORAGE_KEY))
    if (on) handles.add(handle)
    else handles.delete(handle)
    writeHandleList(UNFOLLOWED_STORAGE_KEY, [...handles])
  }

  const toggleFollow = () => {
    if (!otherHandle) return
    if (session.status !== 'authenticated') {
      openGuestConnect()
      return
    }
    const next = !followingThem
    persistFollowing(otherHandle, next)
    persistUnfollowed(otherHandle, !next)
    setFollowingThem(next)
    if (!next) {
      clearFollowBackTimer()
      return
    }
    playSfx('friendRequest')
    if (theyFollowYouNow(otherHandle)) {
      setTheyFollowYou(true)
      return
    }
    clearFollowBackTimer()
    followBackTimerRef.current = window.setTimeout(() => {
      persistFollowedBy(otherHandle)
      setTheyFollowYou(true)
      followBackTimerRef.current = null
    }, FOLLOW_BACK_MS)
  }

  const messageUser = () => {
    if (!otherHandle) return
    if (onMessageUser) {
      onMessageUser(otherHandle)
      return
    }
    openGuestConnect()
  }

  const pauseGuestPeek = () => {
    guestPeekResumeAtRef.current = Date.now() + GUEST_PEEK_PAUSE_MS
    setGuestPeekHold((n) => n + 1)
  }

  const selectGuestPeek = (index: number) => {
    setGuestPeekIndex(index)
    pauseGuestPeek()
  }

  useEffect(() => {
    if (guestPeekIndex < dailyPodium.length) return
    setGuestPeekIndex(0)
  }, [dailyPodium.length, guestPeekIndex])

  useEffect(() => {
    if (!isGuestSelf || celebrationIndex != null || dailyPodium.length < 2) return
    let intervalId: number | undefined
    const wait = Math.max(0, guestPeekResumeAtRef.current - Date.now())
    const timeoutId = window.setTimeout(() => {
      intervalId = window.setInterval(() => {
        setGuestPeekIndex((i) => (i + 1) % dailyPodium.length)
      }, GUEST_PEEK_MS)
    }, wait)
    return () => {
      window.clearTimeout(timeoutId)
      if (intervalId != null) window.clearInterval(intervalId)
    }
  }, [isGuestSelf, celebrationIndex, dailyPodium.length, guestPeekHold])

  useEffect(() => {
    if (!isGuestSelf) return
    setCelebrationIndex(null)
    setCelebrationDeck(null)
  }, [guestPeekHandle, isGuestSelf])

  const setMobileSectionAndScrollTop = (section: ProfileMobileSection) => {
    setMobileSection(section)
    setMobileFocusPanel('trading')
    requestAnimationFrame(() => {
      const el = section === 'profile' ? mobileProfileSectionRef.current : mobileActivitySectionRef.current
      el?.scrollTo({ top: 0 })
    })
  }

  useEffect(() => {
    if (!isMobileLayout) setMobileFocusPanel('trading')
  }, [isMobileLayout])

  const onPanelSwipeStart = (e: ReactTouchEvent) => {
    panelSwipeStartY.current = e.touches[0]?.clientY ?? null
  }

  const onPanelSwipeEnd = (e: ReactTouchEvent) => {
    const startY = panelSwipeStartY.current
    panelSwipeStartY.current = null
    if (startY == null) return
    const endY = e.changedTouches[0]?.clientY
    if (endY == null) return
    const dy = endY - startY
    // Overlay swap is only for own profile on short phones.
    if (!highlightsOverlay) return
    // Swipe up → open highlights; swipe down → open trading.
    if (dy < -36) setMobileFocusPanel('highlights')
    if (dy > 36) setMobileFocusPanel('trading')
  }

  const onGuestPeekTouchStart = (e: ReactTouchEvent) => {
    guestPeekTouch.current = { x: e.touches[0]?.clientX ?? 0, y: e.touches[0]?.clientY ?? 0 }
  }

  const onGuestPeekTouchEnd = (e: ReactTouchEvent) => {
    const start = guestPeekTouch.current
    guestPeekTouch.current = null
    if (!isGuestSelf || !start || dailyPodium.length < 2) return
    const end = e.changedTouches[0]
    if (!end) return
    const dx = end.clientX - start.x
    const dy = end.clientY - start.y
    if (Math.abs(dx) < 48 || Math.abs(dx) <= Math.abs(dy)) return
    pauseGuestPeek()
    setGuestPeekIndex((i) =>
      dx < 0
        ? (i + 1) % dailyPodium.length
        : (i - 1 + dailyPodium.length) % dailyPodium.length
    )
  }

  const trades = useMemo<ProfileTrade[]>(() => {
    if (!isSelf) {
      return (profileUser?.trades ?? []).map((t) => {
        const m = marketByName.get(t.market)
        return {
          id: t.id,
          timestamp: t.timestamp,
          timestampMs: t.timestampMs,
          market: m?.name ?? t.market,
          marketId: m?.id,
          thumbnailUrl: marketThumb(m),
          side: t.side,
          price: t.price,
          sizeUsd: t.sizeUsd,
          pnlUsd: t.pnlUsd,
          pairId: t.pairId,
          outcome: t.outcome
        }
      })
    }

    return tradeRecordsToProfileTrades(appState.trades, (marketId) => {
      const m = marketById.get(marketId)
      return { name: m?.name, thumbnailUrl: marketThumb(m) }
    })
  }, [isSelf, profileUser?.trades, appState.trades, marketById, marketByName])

  const windowedTrades = useMemo(() => {
    const now    = Date.now()
    const DAY_MS = 24 * 60 * 60 * 1000
    const cutoff =
      profileTimeWindow === '1d'  ? now -  1 * DAY_MS
      : profileTimeWindow === '7d'  ? now -  7 * DAY_MS
      : profileTimeWindow === '30d' ? now - 30 * DAY_MS
      : 0
    return trades.filter(t => t.timestampMs >= cutoff)
  }, [trades, profileTimeWindow])

  const historyRows = useMemo(() => {
    const map = new Map<string, { buy?: ProfileTrade; sell?: ProfileTrade }>()
    for (const t of windowedTrades) {
      const cur = map.get(t.pairId) ?? {}
      if (t.side === 'buy') cur.buy = t
      else cur.sell = t
      map.set(t.pairId, cur)
    }
    const rows: {
      pairId: string
      market: string
      marketId?: string
      thumbnailUrl?: string
      outcome: 'YES' | 'NO'
      buyPrice: number
      sellPrice: number
      pnlUsd: number
      closedMs: number
    }[] = []
    for (const { buy, sell } of map.values()) {
      if (!buy || !sell) continue
      rows.push({
        pairId: buy.pairId,
        market: buy.market,
        marketId: buy.marketId,
        thumbnailUrl: buy.thumbnailUrl,
        outcome: buy.outcome,
        buyPrice: buy.price,
        sellPrice: sell.price,
        pnlUsd: sell.pnlUsd,
        closedMs: sell.timestampMs
      })
    }
    rows.sort((a, b) => b.closedMs - a.closedMs)
    return rows
  }, [windowedTrades])

  const topTradeHighlights = useMemo(() => {
    const map = new Map<string, { buy?: ProfileTrade; sell?: ProfileTrade }>()
    for (const t of trades) {
      const cur = map.get(t.pairId) ?? {}
      if (t.side === 'buy') cur.buy = t
      else cur.sell = t
      map.set(t.pairId, cur)
    }
    const rows: {
      pairId: string
      market: string
      marketId?: string
      thumbnailUrl?: string
      thumbnailUrls: string[]
      deckClips: { thumbnailUrl: string; videoUrl?: string; sourceUrl?: string }[]
      buyPrice: number
      sellPrice: number
      buyMs: number
      sellMs: number
      entrySizeUsd: number
      exitSizeUsd: number
      pnlUsd: number
      pnlPct: number
      outcome: 'YES' | 'NO'
      chart: { value: number; timestamp: number }[]
    }[] = []
    for (const [pairId, { buy, sell }] of map.entries()) {
      if (!buy || !sell) continue
      const market =
        (buy.marketId ? marketById.get(buy.marketId) : undefined) ?? marketByName.get(buy.market)
      const fromPreviews = (market?.previews ?? [])
        .map((p) => ({
          thumbnailUrl: p.thumbnailUrl,
          videoUrl: resolveLocalClip(p.sourceUrl, p.videoUrl),
          sourceUrl: p.sourceUrl
        }))
        .filter((p) => Boolean(p.thumbnailUrl))
        .slice(0, 5) as { thumbnailUrl: string; videoUrl?: string; sourceUrl?: string }[]
      const fallback = buy.thumbnailUrl ?? marketThumb(market)
      const legacyVideo = market?.legacyVideoUrl
      const baseClips =
        fromPreviews.length > 0
          ? fromPreviews
          : fallback
            ? [{ thumbnailUrl: fallback, videoUrl: legacyVideo }]
            : []
      const deckClips =
        baseClips.length === 0
          ? []
          : Array.from({ length: 5 }, (_, i) => baseClips[i % baseClips.length])
      const thumbnailUrls = deckClips.map((c) => c.thumbnailUrl)
      const chart = resolveHighlightMarketChart({
        chart: market?.chart,
        marketId: buy.marketId ?? market?.id,
        marketName: buy.market,
        yesOdds: market?.yesOdds,
        createdAtTimestamp: market?.createdAtTimestamp,
        resolutionTimestamp: market?.resolutionTimestamp
      })

      // Demo bridge: pick entry/exit as real prints on the market tape so the
      // sparkline stays organic (no hold-reshape). Remove once live fills match.
      const coherent = simulateCoherentHighlightFromChart(chart, {
        seed: coherentHighlightSeed(pairId, buy.marketId ?? market?.id),
        outcome: buy.outcome,
        preferWin: true,
        entryNotionalUsd: buy.sizeUsd,
        minMoveCents: 12
      })

      if (coherent) {
        rows.push({
          pairId,
          market: buy.market,
          marketId: buy.marketId ?? market?.id,
          thumbnailUrl: thumbnailUrls[0] ?? fallback,
          thumbnailUrls,
          deckClips,
          buyPrice: coherent.buyPrice,
          sellPrice: coherent.sellPrice,
          buyMs: coherent.buyMs,
          sellMs: coherent.sellMs,
          entrySizeUsd: coherent.entrySizeUsd,
          exitSizeUsd: coherent.exitSizeUsd,
          pnlUsd: coherent.pnlUsd,
          pnlPct: coherent.pnlPct,
          outcome: coherent.outcome,
          chart: coherent.chart
        })
        continue
      }

      // Real closed fills — chart pins snap onto nearby path prints only.
      const pnlPct = buy.price === 0 ? 0 : ((sell.price - buy.price) / buy.price) * 100
      rows.push({
        pairId,
        market: buy.market,
        marketId: buy.marketId ?? market?.id,
        thumbnailUrl: thumbnailUrls[0] ?? fallback,
        thumbnailUrls,
        deckClips,
        buyPrice: buy.price,
        sellPrice: sell.price,
        buyMs: buy.timestampMs,
        sellMs: sell.timestampMs,
        entrySizeUsd: buy.sizeUsd,
        exitSizeUsd: sell.sizeUsd,
        pnlUsd: sell.pnlUsd,
        pnlPct,
        outcome: buy.outcome,
        chart
      })
    }
    rows.sort((a, b) => b.pnlUsd - a.pnlUsd)

    // One podium card per market so left/right doesn’t feel like the “same” title with new numbers.
    const seenMarkets = new Set<string>()
    const unique: typeof rows = []
    for (const row of rows) {
      const key = row.marketId ?? row.market
      if (seenMarkets.has(key)) continue
      seenMarkets.add(key)
      unique.push(row)
      if (unique.length >= 3) break
    }

    return unique.map((row) => ({
      pairId: row.pairId,
      displayTitle: row.market,
      marketId: row.marketId,
      thumbnailUrl: row.thumbnailUrl,
      thumbnailUrls: row.thumbnailUrls,
      deckClips: row.deckClips,
      buyPrice: row.buyPrice,
      sellPrice: row.sellPrice,
      buyMs: row.buyMs,
      sellMs: row.sellMs,
      entrySizeUsd: row.entrySizeUsd,
      exitSizeUsd: row.exitSizeUsd,
      pnlUsd: row.pnlUsd,
      pnlPct: row.pnlPct,
      outcome: row.outcome,
      xpGained: estimateTradeXp({
        entrySizeUsd: row.entrySizeUsd,
        pnlUsd: row.pnlUsd,
        pnlPct: row.pnlPct,
        holdMs: Math.max(0, row.sellMs - row.buyMs)
      }),
      chart: row.chart
    }))
  }, [trades, marketById, marketByName])

  const allTimeEquity = useMemo(() => {
    if (isSelf) return appState.wallet.balanceUsd
    const startingBalance = 13501
    const totalPnl = trades.reduce((acc, t) => acc + t.pnlUsd, 0)
    return startingBalance + totalPnl
  }, [isSelf, appState.wallet.balanceUsd, trades])

  const socialLikes = useMemo(() => {
    const handle = profileUser?.handle
    if (!handle) return 0
    const articles = buildHomeArticles(markets, 6)
    return sumProfileSocialLikes(handle, markets, articles, holdersNotes.liked, holdersNotes.theses)
  }, [profileUser?.handle, markets, holdersNotes.liked, holdersNotes.theses])

  const socialStats = {
    followers: (profileUser?.followers ?? 8420) + (isOtherProfile && followingThem ? 1 : 0),
    following: profileUser?.following ?? 142,
    likes: socialLikes
  }

  const tradingStats = useMemo(() => {
    const sellTrades = windowedTrades.filter(t => t.side === 'sell')
    const pairCount  = sellTrades.length
    const totalPnl   = sellTrades.reduce((acc, t) => acc + t.pnlUsd, 0)
    const buyVolume  = windowedTrades.reduce((acc, t) => acc + (t.side === 'buy'  ? t.sizeUsd : 0), 0)
    const sellVolume = windowedTrades.reduce((acc, t) => acc + (t.side === 'sell' ? t.sizeUsd : 0), 0)
    const wins     = sellTrades.filter(t => t.pnlUsd > 0).length
    const winRate  = pairCount === 0 ? 0 : (wins / pairCount) * 100
    const avgPnl   = pairCount === 0 ? 0 : totalPnl / pairCount
    const bestTrade  = sellTrades.reduce((acc, t) => Math.max(acc, t.pnlUsd), Number.NEGATIVE_INFINITY)
    const worstTrade = sellTrades.reduce((acc, t) => Math.min(acc, t.pnlUsd), Number.POSITIVE_INFINITY)

    return {
      totalPnl,
      buyVolume,
      sellVolume,
      pairCount,
      winRate,
      avgPnl,
      bestTrade:  Number.isFinite(bestTrade)  ? bestTrade  : 0,
      worstTrade: Number.isFinite(worstTrade) ? worstTrade : 0,
    }
  }, [windowedTrades])

  const positions = useMemo<ProfilePosition[]>(() => {
    if (!isSelf) {
      return (profileUser?.positions ?? []).map((p) => {
        const market = marketById.get(p.marketId)
        const buyUsd = p.heldUsd / Math.max(1 + p.pnlPct / 100, 0.01)
        const kind = market?.type === 'wager' ? 'wager' as const : 'pool' as const
        return {
          id: p.id,
          marketId: p.marketId,
          market: market?.name ?? p.marketName,
          side: p.side,
          kind,
          buyUsd: Number(buyUsd.toFixed(0)),
          pnlUsd: Number((p.heldUsd - buyUsd).toFixed(0)),
          pnlPct: p.pnlPct,
          priceCents: p.fillPrice * 100,
          thumbnailUrl: marketThumb(market),
          toMarketPct:
            kind === 'wager'
              ? wagerToMarketPct(market?.openBets, market?.promotionThreshold)
              : undefined
        }
      })
    }

    const live = Object.values(appState.positions).map((pos) => {
      const market = marketById.get(pos.marketId)
      const odds = pos.side === 'long' ? market?.yesOdds ?? 50 : market?.noOdds ?? 50
      const currentPrice = odds / 100
      const buyUsd = pos.shares * pos.avgEntry
      const heldUsd = pos.shares * currentPrice
      const rawPnl = ((currentPrice - pos.avgEntry) / Math.max(pos.avgEntry, 0.001)) * 100
      const pnlPct = Number((pos.side === 'long' ? rawPnl : -rawPnl).toFixed(1))
      const kind = market?.type === 'wager' ? 'wager' as const : 'pool' as const
      return {
        id: pos.marketId,
        marketId: pos.marketId,
        market: market?.name ?? pos.marketName,
        side: pos.side === 'long' ? 'YES' as const : 'NO' as const,
        kind,
        buyUsd: Number(buyUsd.toFixed(0)),
        pnlUsd: Number((heldUsd - buyUsd).toFixed(0)),
        pnlPct,
        priceCents: odds,
        thumbnailUrl: marketThumb(market),
        toMarketPct:
          kind === 'wager'
            ? wagerToMarketPct(market?.openBets, market?.promotionThreshold)
            : undefined
      }
    })

    const fillWagerIds = new Set<string>()
    const fromFills: ProfilePosition[] = []
    for (const wager of catalog.wagers) {
      if (wager.hidden) continue
      const mine = (wager.fills ?? []).filter(
        (fill) => fill.handle === selfHandle && !fill.id.includes('-seed-')
      )
      if (mine.length === 0) continue
      fillWagerIds.add(wager.id)
      const market = marketById.get(wager.id)
      const toMarketPct =
        wagerToMarketPct(market?.openBets ?? wager.openBets, market?.promotionThreshold ?? wager.promotionThreshold) ?? 0
      const groups = new Map<string, ProfilePosition>()
      for (const fill of mine) {
        const key = `${wager.id}:${fill.side}`
        const line = fill.side === 'YES' ? fill.yesOdds : 100 - fill.yesOdds
        const prev = groups.get(key)
        if (prev) {
          prev.buyUsd += Math.round(fill.usdAmount)
          continue
        }
        groups.set(key, {
          id: key,
          marketId: wager.id,
          market: market?.name ?? wager.name,
          side: fill.side,
          kind: 'wager',
          buyUsd: Math.round(fill.usdAmount),
          pnlUsd: 0,
          pnlPct: 0,
          priceCents: line,
          thumbnailUrl: marketThumb(market),
          toMarketPct
        })
      }
      fromFills.push(...groups.values())
    }

    return [
      ...live.filter((p) => p.kind !== 'wager' || !fillWagerIds.has(p.marketId ?? '')),
      ...fromFills
    ]
  }, [isSelf, profileUser?.positions, appState.positions, marketById, catalog.wagers, selfHandle])

  const lpBook = useLpBook()
  const lpHandle = isSelf ? selfHandle : profileUser?.handle ?? null
  const lpPositions = useMemo(() => {
    if (!lpHandle) return []
    return lpBook.positions.filter((row) => row.handle === lpHandle && row.liquidityUsd > 0)
  }, [lpBook, lpHandle])
  const lpMarks = useMemo(
    () =>
      lpHandle
        ? lpBook.events
            .filter((event) => event.handle === lpHandle)
            .map((event) => ({ timestampMs: event.timestamp, pnlUsd: event.pnlUsd }))
        : [],
    [lpBook, lpHandle]
  )
  const lpPnl = lpPositions.reduce((sum, row) => sum + row.pnlUsd, 0)
  const positionsWithLp = useMemo<ProfilePosition[]>(() => {
    const cards: ProfilePosition[] = lpPositions.map((row) => {
      const market = marketById.get(row.marketId)
      const pnlPct = row.liquidityUsd > 0 ? (row.pnlUsd / row.liquidityUsd) * 100 : 0
      return {
        id: row.id,
        marketId: row.marketId,
        market: row.marketName,
        side: 'YES',
        kind: 'lp',
        buyUsd: row.liquidityUsd,
        pnlUsd: row.pnlUsd,
        pnlPct: Number(pnlPct.toFixed(1)),
        priceCents: row.bandLow,
        thumbnailUrl: marketThumb(market),
        sharePct: row.sharePct,
        feesUsd: row.feesUsd,
        bandLabel: `${Math.round(row.bandLow)}–${Math.round(row.bandHigh)}¢`
      }
    })
    const flagged = positions.map((position) => ({
      ...position,
      canProvideLiquidity: Boolean(
        isSelf && position.marketId && marketById.get(position.marketId)?.promotedFrom
      )
    }))
    return [...cards, ...flagged]
  }, [lpPositions, positions, marketById, isSelf])
  const lpActivity = useMemo<ProfileLpActivity[]>(() => {
    if (!lpHandle) return []
    const now = Date.now()
    const day = 24 * 60 * 60 * 1000
    const cutoff =
      profileTimeWindow === '1d' ? now - day
      : profileTimeWindow === '7d' ? now - 7 * day
      : profileTimeWindow === '30d' ? now - 30 * day
      : 0
    return lpBook.events
      .filter((event) => event.handle === lpHandle && event.timestamp >= cutoff)
      .map((event) => ({
        id: event.id,
        timestamp: new Date(event.timestamp).toLocaleTimeString('en-US', {
          hour12: false,
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        }),
        timestampMs: event.timestamp,
        market: event.marketName,
        thumbnailUrl: marketThumb(marketById.get(event.marketId)),
        kind: event.kind,
        usd: event.usd
      }))
  }, [lpBook, lpHandle, profileTimeWindow, marketById])

  const openLootbox = () => setLootboxVideoOpen(true)

  const openProfileEdit = () => {
    setEditingProfile(true)
    setNotifSettingsOpen(false)
    setWalletOpen(false)
  }

  const openWallet = () => {
    setWalletOpen(true)
    setEditingProfile(false)
    setNotifSettingsOpen(false)
  }

  const closeProfileEdit = () => setEditingProfile(false)

  const saveProfileName = (name: string) => {
    updateCurrentUserIdentity({ displayName: name })
    updateSessionProfile({ displayName: name })
    setEditingProfile(false)
  }

  const notificationSettingsButton = isSelf ? (
    <button
      type="button"
      className={`profile-edit-btn profile-notif-settings-btn${notifSettingsOpen ? ' is-active' : ''}`}
      onClick={() => {
        setEditingProfile(false)
        setWalletOpen(false)
        setNotifSettingsOpen((open) => !open)
      }}
      aria-label="Notification settings"
      title="Notification settings"
      aria-expanded={notifSettingsOpen}
      aria-controls="profile-notif-settings"
    >
      <span className="profile-notif-settings-icon" aria-hidden>
        <Bell size={13} strokeWidth={2} />
        <Settings size={8} strokeWidth={2.5} className="profile-notif-settings-gear" />
      </span>
    </button>
  ) : null

  const profileCard = (
    <div className="profile-card">
      {isSelf && (
        <div className="profile-card-actions">
          {notificationSettingsButton}
          <button
            type="button"
            className={`profile-edit-btn${editingProfile ? ' is-active' : ''}`}
            onClick={openProfileEdit}
            title="Edit profile"
            aria-label="Edit profile"
            aria-expanded={editingProfile}
            aria-controls="profile-edit-popup"
          >
            <Pencil size={13} strokeWidth={2} />
          </button>
        </div>
      )}
      {isGuestSelf && dailyPodium.length > 0 && (
        <span className="profile-guest-rank-chip">#{guestPeekIndex + 1} today</span>
      )}

      <div className="profile-avatar">
        {rawPfpSrc ? (
          <img className="profile-avatar-img" src={rawPfpSrc} alt="Profile" onError={onAvatarError} />
        ) : (
          <div className="profile-avatar-img profile-avatar-img--empty" aria-hidden />
        )}
      </div>

      <div className="profile-identity-name-row">
        <span className="profile-card-name">{displayName || '—'}</span>
        {displayName && <BadgeCheck className="profile-verified-icon" size={14} aria-hidden />}
      </div>

      <div className="profile-identity-meta">
        <span className="profile-trader-badge">{PROFILE_GAMIFICATION.badge}</span>
        <span className="profile-level">Level {PROFILE_GAMIFICATION.level}</span>
      </div>

      <div className="profile-xp-block">
        <div className="profile-xp-track" role="progressbar" aria-valuenow={PROFILE_GAMIFICATION.xpCurrent} aria-valuemin={0} aria-valuemax={PROFILE_GAMIFICATION.xpMax} aria-label="XP progress">
          <div
            className="profile-xp-fill"
            style={{ width: `${(PROFILE_GAMIFICATION.xpCurrent / PROFILE_GAMIFICATION.xpMax) * 100}%` }}
          />
        </div>
        <div className="profile-xp-label">
          {PROFILE_GAMIFICATION.xpCurrent.toLocaleString()} / {PROFILE_GAMIFICATION.xpMax.toLocaleString()} XP
        </div>
      </div>

      {isOtherProfile ? (
        <div className="profile-card-social-actions">
          <button
            type="button"
            className={`profile-social-action profile-social-action--follow${followingThem ? (theyFollowYou ? ' is-friendski' : ' is-on') : ''}`}
            onClick={toggleFollow}
            aria-pressed={followingThem}
          >
            {followingThem && theyFollowYou ? (
              <Users size={14} strokeWidth={2.2} />
            ) : followingThem ? (
              <UserCheck size={14} strokeWidth={2.2} />
            ) : (
              <UserPlus size={14} strokeWidth={2.2} />
            )}
            {followingThem && theyFollowYou ? 'Friendski' : followingThem ? 'Followed' : 'Follow'}
          </button>
          <button
            type="button"
            className="profile-social-action profile-social-action--message"
            onClick={messageUser}
          >
            <MessageSquare size={14} strokeWidth={2.2} />
            Message
          </button>
        </div>
      ) : (
        <div className="profile-social-stats">
          <div className="profile-social-stat">
            <Users className="profile-social-stat-ico" size={18} strokeWidth={1.9} />
            <div className="profile-social-stat-copy">
              <span className="profile-social-value">{socialStats.followers.toLocaleString()}</span>
              <span className="profile-social-label">Followers</span>
            </div>
          </div>
          <span className="profile-social-sep" aria-hidden />
          <div className="profile-social-stat">
            <UserPlus className="profile-social-stat-ico" size={18} strokeWidth={1.9} />
            <div className="profile-social-stat-copy">
              <span className="profile-social-value">{socialStats.following.toLocaleString()}</span>
              <span className="profile-social-label">Following</span>
            </div>
          </div>
          <span className="profile-social-sep" aria-hidden />
          <div className="profile-social-stat">
            <Heart className="profile-social-stat-ico" size={18} strokeWidth={1.9} />
            <div className="profile-social-stat-copy">
              <span className="profile-social-value">{socialStats.likes.toLocaleString()}</span>
              <span className="profile-social-label">Likes</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )

  const tradingStatsBody = (
    <ProfileAnalyticsPanel
      followers={socialStats.followers}
      following={socialStats.following}
      likes={socialStats.likes}
      totalPnl={tradingStats.totalPnl}
      balance={allTimeEquity}
      buyVolume={tradingStats.buyVolume}
      sellVolume={tradingStats.sellVolume}
      winRate={tradingStats.winRate}
      pairCount={tradingStats.pairCount}
      avgPnl={tradingStats.avgPnl}
      bestTrade={tradingStats.bestTrade}
      worstTrade={tradingStats.worstTrade}
      lpPnl={lpPnl}
      trades={trades}
      timeWindow={profileTimeWindow}
      onTimeWindowChange={setProfileTimeWindow}
      hideSocial
    />
  )

  const guestCtaInPanel = !isMobileLayout
  const guestCta = (
    <div
      className={`profile-guest-cta${isMobileLayout ? ' profile-guest-cta--banner' : ' profile-guest-cta--footer'}`}
    >
      <p className="profile-guest-cta-hook">
        <span>Quick look at our best traders.</span>
        <span>Can you be one of them?</span>
      </p>
      <p className="profile-guest-cta-body">
        Connect a wallet to trade and build your profile. You can keep browsing Betski as a guest. Login lets you place wagers, trade pools, gain XP, chat with other users and track your stats.
      </p>
      <div className="profile-guest-cta-btn-wrap">
        <img
          className="profile-guest-cta-mascot"
          src="/assets/connect-wallet-mascot.png"
          alt=""
          aria-hidden
        />
        <button type="button" className="profile-guest-cta-btn" onClick={openGuestConnect}>
          Connect wallet
        </button>
      </div>
    </div>
  )

  const desktopTradingCard = (
    <div className="profile-trading">
      <div className="profile-trading-top">
        <div className="profile-section-title">Analytics</div>
      </div>
      {tradingStatsBody}
    </div>
  )

  const tradingBlock = desktopTradingCard

  const mobileTradingBlock = (
    <div
      className={`profile-trading profile-trading--combined ${highlightsExpanded ? 'is-collapsed' : 'is-expanded'}`}
    >
      <div className="profile-trading-top">
        <div className="profile-section-title">Analytics</div>
        <div className="profile-trading-tabs" role="tablist" aria-label="Trading views">
          <motion.div
            className="profile-trading-tabs-thumb"
            animate={{ x: mobileTradingView === 'stats' ? '0%' : '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          />
          <button
            type="button"
            role="tab"
            aria-selected={mobileTradingView === 'stats'}
            className={`profile-trading-tab ${mobileTradingView === 'stats' ? 'active' : ''}`}
            onClick={() => setMobileTradingView('stats')}
          >
            Stats
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTradingView === 'chart'}
            className={`profile-trading-tab ${mobileTradingView === 'chart' ? 'active' : ''}`}
            onClick={() => setMobileTradingView('chart')}
          >
            Chart
          </button>
        </div>
      </div>
      <div className="profile-trading-body">
        {mobileTradingView === 'stats' ? (
          tradingStatsBody
        ) : (
          <ProfileEquityChart trades={trades} profileTimeWindow={profileTimeWindow} hideTitle lpMarks={lpMarks} />
        )}
      </div>
    </div>
  )

  const analyticsPanel = (
    <ProfileAnalyticsPanel
      followers={socialStats.followers}
      following={socialStats.following}
      likes={socialStats.likes}
      totalPnl={tradingStats.totalPnl}
      balance={allTimeEquity}
      buyVolume={tradingStats.buyVolume}
      sellVolume={tradingStats.sellVolume}
      winRate={tradingStats.winRate}
      pairCount={tradingStats.pairCount}
      avgPnl={tradingStats.avgPnl}
      bestTrade={tradingStats.bestTrade}
      worstTrade={tradingStats.worstTrade}
      lpPnl={lpPnl}
      trades={trades}
      timeWindow={profileTimeWindow}
      onTimeWindowChange={setProfileTimeWindow}
      embedded={isMobileLayout}
    />
  )

  const mobileOtherAnalytics = (
    <div
      className={`profile-trading profile-trading--combined profile-trading--analytics ${highlightsExpanded ? 'is-collapsed' : 'is-expanded'}`}
    >
      <div className="profile-trading-top">
        <div className="profile-section-title">Analytics</div>
        <div className="profile-trading-tabs" role="tablist" aria-label="Trading views">
          <motion.div
            className="profile-trading-tabs-thumb"
            animate={{ x: mobileTradingView === 'stats' ? '0%' : '100%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          />
          <button
            type="button"
            role="tab"
            aria-selected={mobileTradingView === 'stats'}
            className={`profile-trading-tab ${mobileTradingView === 'stats' ? 'active' : ''}`}
            onClick={() => setMobileTradingView('stats')}
          >
            Stats
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobileTradingView === 'chart'}
            className={`profile-trading-tab ${mobileTradingView === 'chart' ? 'active' : ''}`}
            onClick={() => setMobileTradingView('chart')}
          >
            Chart
          </button>
        </div>
      </div>
      <div className="profile-trading-body profile-trading-body--stacked">
        <div
          className={`profile-trading-pane${mobileTradingView === 'stats' ? '' : ' is-trading-pane-inactive'}`}
          aria-hidden={mobileTradingView !== 'stats'}
        >
          {analyticsPanel}
        </div>
        <div
          className={`profile-trading-pane${mobileTradingView === 'chart' ? '' : ' is-trading-pane-inactive'}`}
          aria-hidden={mobileTradingView !== 'chart'}
        >
          <ProfileEquityChart trades={trades} profileTimeWindow={profileTimeWindow} hideTitle lpMarks={lpMarks} />
        </div>
      </div>
    </div>
  )

  const socialStatsPanel = (
    <div className="profile-lootboxes-panel profile-social-panel">
      <div className="profile-section-title">Social Data</div>
      <div className="profile-social-panel-metrics">
        <div className="profile-social-metric">
          <span className="profile-social-metric-v">{socialStats.followers.toLocaleString()}</span>
          <span className="profile-social-metric-k">Followers</span>
        </div>
        <div className="profile-social-metric">
          <span className="profile-social-metric-v">{socialStats.following.toLocaleString()}</span>
          <span className="profile-social-metric-k">Following</span>
        </div>
        <div className="profile-social-metric">
          <span className="profile-social-metric-v">{socialStats.likes.toLocaleString()}</span>
          <span className="profile-social-metric-k">Likes</span>
        </div>
      </div>
    </div>
  )

  const lootboxesStrip = isGuestSelf
    ? null
    : isSelf
      ? <ProfileLootboxesStrip onOpenLootbox={openLootbox} />
      : socialStatsPanel

  const highlightsGrid = (
    <ProfileHighlightsGrid
      rows={topTradeHighlights}
      onSelectHighlight={(_row, place) => {
        setCelebrationDeck(topTradeHighlights)
        setCelebrationIndex(place - 1)
      }}
    />
  )

  const celebrationRows = celebrationDeck ?? topTradeHighlights
  const celebrationRow =
    celebrationIndex != null ? celebrationRows[celebrationIndex] ?? null : null

  const celebrationOverlay = celebrationRow ? (
    <PnlCelebrationOverlay
      row={celebrationRow}
      place={(celebrationIndex ?? 0) + 1}
      trader={{
        avatarUrl: rawPfpSrc,
        handle: profileUser?.handle ?? CURRENT_USER_HANDLE
      }}
      canGoPrev={(celebrationIndex ?? 0) > 0}
      canGoNext={(celebrationIndex ?? 0) < celebrationRows.length - 1}
      onPrev={() =>
        setCelebrationIndex((i) => (i != null && i > 0 ? i - 1 : i))
      }
      onNext={() =>
        setCelebrationIndex((i) =>
          i != null && i < celebrationRows.length - 1 ? i + 1 : i
        )
      }
      onClose={() => {
        setCelebrationIndex(null)
        setCelebrationDeck(null)
      }}
      onShare={(payload) => {
        onShareTrade?.(payload)
        setCelebrationIndex(null)
        setCelebrationDeck(null)
      }}
    />
  ) : null

  const mobileHighlightsSheet = (
    <div
      className={`profile-highlights-sheet ${highlightsExpanded ? 'is-expanded' : 'is-collapsed'}`}
      onTouchStart={onPanelSwipeStart}
      onTouchEnd={onPanelSwipeEnd}
    >
      <div className="profile-highlights-handle profile-panel-swipe-bar">
        <span className="profile-panel-grab" aria-hidden="true" />
        <button
          type="button"
          className="profile-panel-swipe-btn"
          aria-expanded={highlightsOverlay ? highlightsExpanded : true}
          aria-label={
            highlightsOverlay
              ? highlightsExpanded
                ? 'Show trading data'
                : 'Expand highlights'
              : 'Highlights'
          }
          onClick={() => {
            if (!highlightsOverlay) return
            setMobileFocusPanel((v) => (v === 'highlights' ? 'trading' : 'highlights'))
          }}
        >
          <span className="profile-section-title">Highlights</span>
        </button>
      </div>
      {highlightsGrid}
    </div>
  )
  const equityChart = (
    <ProfileEquityChart trades={trades} profileTimeWindow={profileTimeWindow} lpMarks={lpMarks} />
  )

  const tradeTape = (
    <ProfileTradeTape
      tapeView={tapeView}
      onTapeViewChange={setTapeView}
      windowedTrades={windowedTrades}
      historyRows={historyRows}
      lpActivity={lpActivity}
      onShareTrade={onShareTrade}
    />
  )

  const positionsList = (
    <ProfilePositionsList
      positions={positionsWithLp}
      onOpenMarket={onOpenMarket}
      onProvideLiquidity={onOpenMarket}
      onClearPositions={
        import.meta.env.DEV && isSelf
          ? () => {
              clearCurrentUserPositions()
              clearCurrentUserWagerFills()
            }
          : undefined
      }
    />
  )

  const profileEditPopup =
    isSelf && editingProfile ? (
      <ProfileEditPopup
        avatarUrl={storedAvatar}
        displayName={storedDisplayName}
        onClose={closeProfileEdit}
        onSave={saveProfileName}
      />
    ) : null

  const profileWalletPopup =
    isSelf && walletOpen && session.user ? (
      <ProfileWalletPopup
        user={session.user}
        onClose={() => setWalletOpen(false)}
        onLogout={() => disconnectSession()}
      />
    ) : null

  const notificationSettingsPopup =
    isSelf && notifSettingsOpen ? (
      <div
        className="profile-notif-settings-overlay"
        role="presentation"
        onClick={() => setNotifSettingsOpen(false)}
      >
        <div
          id="profile-notif-settings"
          className="profile-notif-settings-popup"
          role="dialog"
          aria-modal="true"
          aria-labelledby="notif-settings-heading"
          onClick={(e) => e.stopPropagation()}
        >
          <NotificationSettingsSection onClose={() => setNotifSettingsOpen(false)} />
        </div>
      </div>
    ) : null

  useEffect(() => {
    if (!notifSettingsOpen && !editingProfile && !walletOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (editingProfile) closeProfileEdit()
      if (walletOpen) setWalletOpen(false)
      if (notifSettingsOpen) setNotifSettingsOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [notifSettingsOpen, editingProfile, walletOpen])

  const peekKey = isGuestSelf ? guestPeekHandle ?? 'peek' : 'profile'
  const renderPeek = (slotClass: string, children: ReactNode) => (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={peekKey}
        className={`profile-peek-motion ${slotClass}`}
        initial={isGuestSelf ? { opacity: 0, x: 16 } : false}
        animate={{ opacity: 1, x: 0 }}
        exit={isGuestSelf ? { opacity: 0, x: -16 } : undefined}
        transition={{ duration: 0.22 }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  )

  return (
    <motion.div
      className={`panel profile-panel${isGuestSelf ? ' profile-panel--guest' : ''}`}
      initial={isMobileLayout ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: isMobileLayout ? 0 : 0.25 }}
      whileHover={{ scale: 1 }}
      onPointerDown={isGuestSelf ? pauseGuestPeek : undefined}
    >
      <div className="panel-header profile-header">
        <div className="profile-header-left">
          {!isSelf && !isGuestSelf && onBackToSelfProfile && (
            <button type="button" className="betski-back profile-back-btn" onClick={onBackToSelfProfile} aria-label="Back to your profile">
              <ArrowLeft size={20} strokeWidth={2} />
            </button>
          )}
          <div
            className="profile-title"
            style={{
              background: 'linear-gradient(135deg, #FF9966 0%, #FF5E62 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              backgroundClip: 'text'
            }}
          >
            PROFILE
          </div>
        </div>
        <div className="profile-header-right">
          {isGuestSelf && dailyPodium.length > 0 && (
            <div className="profile-guest-peek-dots" role="tablist" aria-label="Today's top profiles">
              {dailyPodium.map((trader, index) => (
                <button
                  key={trader.handle}
                  type="button"
                  role="tab"
                  aria-selected={index === guestPeekIndex}
                  className={`profile-guest-peek-dot${index === guestPeekIndex ? ' is-active' : ''}`}
                  onClick={() => selectGuestPeek(index)}
                  aria-label={`Place ${index + 1}: ${trader.displayName}`}
                >
                  <img src={trader.avatar} alt="" onError={onAvatarError} />
                  <span>{index + 1}</span>
                </button>
              ))}
            </div>
          )}
          <div className="time-selector" role="tablist" aria-label="Stats time window">
          {PROFILE_TIME_WINDOWS.map(({ id, label }) => {
            const active = profileTimeWindow === id
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`time-btn ${active ? 'active' : ''}`}
                onClick={() => setProfileTimeWindow(id)}
              >
                {label}
              </button>
            )
          })}
          </div>
          {isSelf ? (
            <button
              type="button"
              className={`profile-header-wallet-btn${walletOpen ? ' is-active' : ''}`}
              onClick={() => {
                if (walletOpen) setWalletOpen(false)
                else openWallet()
              }}
              title="Wallet"
              aria-label="Wallet"
              aria-expanded={walletOpen}
              aria-controls="profile-wallet-popup"
            >
              <Wallet size={16} strokeWidth={2} />
            </button>
          ) : null}
        </div>
      </div>

      <div
        className="panel-content profile-content"
        onTouchStart={isGuestSelf ? onGuestPeekTouchStart : undefined}
        onTouchEnd={isGuestSelf ? onGuestPeekTouchEnd : undefined}
      >
        {isGuestSelf && isMobileLayout ? guestCta : null}
        {isMobileLayout ? (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={peekKey}
              className="profile-peek-frame"
              initial={isGuestSelf ? { opacity: 0, x: 16 } : false}
              animate={{ opacity: 1, x: 0 }}
              exit={isGuestSelf ? { opacity: 0, x: -16 } : undefined}
              transition={{ duration: 0.22 }}
            >
            <div className="profile-mobile-nav" role="tablist" aria-label="Profile sections">
              <motion.div
                className="profile-mobile-nav-thumb"
                initial={false}
                animate={
                  mobileSection === 'profile'
                    ? { left: 2, width: 'calc(50% - 2px)' }
                    : { left: '50%', width: 'calc(50% - 2px)' }
                }
                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
              />
              <button
                type="button"
                role="tab"
                aria-selected={mobileSection === 'profile'}
                className={`profile-mobile-nav-btn ${mobileSection === 'profile' ? 'active' : ''}`}
                onClick={() => setMobileSectionAndScrollTop('profile')}
              >
                Profile
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileSection === 'activity'}
                className={`profile-mobile-nav-btn ${mobileSection === 'activity' ? 'active' : ''}`}
                onClick={() => setMobileSectionAndScrollTop('activity')}
              >
                Trades
              </button>
            </div>

            <div className="profile-mobile-body">
              <div
                ref={mobileProfileSectionRef}
                className={`profile-mobile-section profile-mobile-section--profile ${mobileSection === 'profile' ? 'is-active' : ''} ${highlightsExpanded ? 'is-highlights-expanded' : ''}${isOtherProfile && highlightsFill ? ' is-other-open' : ''}${highlightsFill ? ' is-highlights-fill' : ''}${highlightsOverlay ? ' is-highlights-overlay' : ''}`}
              >
                <div className="profile-mobile-section-scroll">
                  {profileCard}
                  {isOtherProfile ? mobileOtherAnalytics : (
                    <>
                      {lootboxesStrip}
                      {mobileTradingBlock}
                    </>
                  )}
                </div>
                {mobileHighlightsSheet}
              </div>
              <div
                ref={mobileActivitySectionRef}
                className={`profile-mobile-section profile-mobile-section--activity ${mobileSection === 'activity' ? 'is-active' : ''}`}
              >
                {positionsList}
                {tradeTape}
              </div>
            </div>
          </motion.div>
          </AnimatePresence>
        ) : (
          <div className="profile-grid">
            {renderPeek('profile-peek-motion--card', profileCard)}
            <div className="profile-center-stack">
              {renderPeek('profile-peek-motion--highlights', highlightsGrid)}
              <div className="profile-center-main">
                {isOtherProfile ? (
                  renderPeek('profile-peek-motion--trading', analyticsPanel)
                ) : isGuestSelf && guestCtaInPanel ? (
                  <div className="profile-guest-trading-stack">
                    {renderPeek('profile-peek-motion--trading', desktopTradingCard)}
                    {guestCta}
                  </div>
                ) : (
                  <>
                    {renderPeek('profile-peek-motion--trading', tradingBlock)}
                    {lootboxesStrip}
                  </>
                )}
              </div>
            </div>
            {renderPeek('profile-peek-motion--charts', equityChart)}
            {renderPeek('profile-peek-motion--tape', tradeTape)}
            {renderPeek('profile-peek-motion--positions', positionsList)}
          </div>
        )}
      </div>

      {notificationSettingsPopup}
      {profileEditPopup}
      {profileWalletPopup}
      {celebrationOverlay}

      <AnimatePresence>
        {lootboxVideoOpen && (
          <ProfileLootboxVideo
            videoSrc={LOOTBOX_OPEN_VIDEO_SRC}
            onClose={() => setLootboxVideoOpen(false)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  )
}

export default ProfilePanel
