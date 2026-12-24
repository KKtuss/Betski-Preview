import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { ArrowLeft, Bell, ChevronDown, ChevronLeft, ChevronRight, Crown, TrendingUp } from 'lucide-react'
import { buildMarketCatalog } from '../data/marketCatalog'
import { useDiscoveryCatalog } from '../hooks/useDiscoveryCatalog'
import { useAppStore } from '../hooks/useAppStore'
import { useSession } from '../hooks/useSession'
import { useNotifications } from '../hooks/useNotifications'
import { getUnreadCount } from '../data/notificationStore'
import { CURRENT_USER_HANDLE, type MarketId } from '../data/appStore'
import { isFriendskiHandle } from '../data/profileRegistry'
import { remapRetiredHandle } from '../data/retiredHandles'
import { onAvatarError, resolveProfileAvatar } from '../utils/avatarUrl'
import { buildHomeArticles, type HomeArticle } from '../utils/homeArticles'
import { mixHomeFeed } from '../utils/mixHomeFeed'
import { LOOTBOX_LOCK_REST_SRC } from '../data/profileLootboxes'
import type { AppNotification } from '../types/notifications'
import HomeArticleReader from './HomeArticleReader'
import { BatchPreviewCards } from './discovery/BatchPreviewCards'
import { ViralityMetricIcons } from './shared/ViralityMetricIcons'
import { EngineMiniSparkline } from '../charts/components/EngineMiniSparkline'
import { useHomeMobileLayout } from '../hooks/useHomeMobileLayout'
import { formatDiscoveryTitle } from '../utils/discoveryFormat'
import DesktopOnlyGate from './DesktopOnlyGate'
import './Panel.css'
import './HomePanel.css'

const NotificationCenterPanel = lazy(() => import('./NotificationCenterPanel'))

export type HomePanelVariant = 'fullscreen' | 'rail'

type HomePanelProps = {
  variant?: HomePanelVariant
  onOpenMarket?: (marketId: MarketId) => void
  onOpenTrade?: (marketId: MarketId, side: 'yes' | 'no') => void
  onViewProfile?: (handle: string) => void
  onOpenNotification?: (notification: AppNotification) => void
  onCollapse?: () => void
  side?: 'left' | 'right'
  onToggleSide?: () => void
}

const fmtPnl = (v: number) => {
  const abs = Math.abs(v)
  const sign = v < 0 ? '-' : '+'
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`
  return `${sign}$${Math.round(abs)}`
}

const fmtPct = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`

const fmtVol = (v: number) => {
  if (v >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `$${(v / 1_000).toFixed(1)}K`
  return `$${Math.round(v)}`
}

const fmtFollowers = (v: number) => {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`
  if (v >= 1_000) return `${(v / 1_000).toFixed(1)}K`
  return `${Math.round(v)}`
}

const shortMarketName = (name: string, max = 22) =>
  name.length > max ? `${name.slice(0, max)}…` : name

type SpotlightReason = 'play' | 'followed' | 'crazy'

const SPOTLIGHT_KICKER: Record<SpotlightReason, string> = {
  play: 'BIG WIN',
  followed: 'MOST FOLLOWED',
  crazy: 'CRAZY PLAY'
}

/** Visual podium slots: #2 left, #1 center, #3 right. */
const WALLET_PODIUM_SLOTS = [1, 0, 2] as const
const WALLET_REVEAL_DELAY_S: Record<number, number> = { 3: 0.05, 2: 0.16, 1: 0.3 }
const WALLET_REVEAL_SPRING = { type: 'spring' as const, stiffness: 320, damping: 26 }
const WALLET_MORE_SCROLL_STEP = 116

/**
 * Side-toggle lockup traced from the reference pair.
 * One arrow is a 30px round stroke: tip (15,92), wings (94,15)/(94,169), tail (245,92)
 * inside a 260×184 box. The second arrow is that shape mirrored and shifted
 * by the measured offset (+87, +146), so the gap and stagger are the reference's.
 */
const SIDE_ARROW_PATH = 'M15 92 L94 15 M15 92 L94 169 M15 92 L245 92'

const SideRailArrows = ({ side }: { side: 'left' | 'right' }) => {
  const litId = `home-side-arrow-lit-${useId().replace(/:/g, '')}`
  const stroke = {
    strokeWidth: 30,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  return (
    <svg
      className="home-side-arrows"
      width={18.93}
      height={18}
      viewBox="0 0 347 330"
      fill="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={litId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF9966" />
          <stop offset="100%" stopColor="#FF5E62" />
        </linearGradient>
      </defs>
      <g className={side === 'left' ? 'is-lit' : 'is-dim'} stroke={side === 'left' ? `url(#${litId})` : 'currentColor'} {...stroke}>
        <path d={SIDE_ARROW_PATH} />
      </g>
      <g
        className={side === 'right' ? 'is-lit' : 'is-dim'}
        transform="translate(347 146) scale(-1 1)"
        stroke={side === 'right' ? `url(#${litId})` : 'currentColor'}
        {...stroke}
      >
        <path d={SIDE_ARROW_PATH} />
      </g>
    </svg>
  )
}

const HomePanel = ({
  variant = 'fullscreen',
  onOpenMarket,
  onOpenTrade,
  onViewProfile,
  onOpenNotification,
  onCollapse,
  side = 'left',
  onToggleSide,
}: HomePanelProps) => {
  const isRail = variant === 'rail'
  const isPhone = useHomeMobileLayout()
  const catalog = useDiscoveryCatalog()
  const appState = useAppStore()
  const session = useSession()
  const isGuest = session.status !== 'authenticated'
  const notifState = useNotifications()
  const unreadCount = useMemo(() => getUnreadCount(), [notifState.notifications])
  const [notifPanelOpen, setNotifPanelOpen] = useState(false)
  const notifSunsetId = `home-notif-sunset-${useId().replace(/:/g, '')}`
  const [openArticle, setOpenArticle] = useState<HomeArticle | null>(null)
  const [walletsMenuOpen, setWalletsMenuOpen] = useState(false)
  const [canScrollWalletsLeft, setCanScrollWalletsLeft] = useState(false)
  const [canScrollWalletsRight, setCanScrollWalletsRight] = useState(false)
  const walletsMoreTrackRef = useRef<HTMLDivElement>(null)
  const notifBtnRef = useRef<HTMLButtonElement>(null)
  const notifPopoverRef = useRef<HTMLDivElement>(null)
  const homePanelRef = useRef<HTMLDivElement>(null)
  const notifOpenedAtRef = useRef(0)
  const [notifPopoverPos, setNotifPopoverPos] = useState<{ top: number; right: number } | null>(null)

  const syncNotifPopoverPos = () => {
    const btn = notifBtnRef.current?.getBoundingClientRect()
    const panel = homePanelRef.current?.getBoundingClientRect()
    if (!btn) return
    const inset = 8
    const right = panel
      ? Math.round(Math.max(inset, window.innerWidth - panel.right + inset))
      : inset
    setNotifPopoverPos({
      top: Math.round(btn.bottom + 6),
      right
    })
  }

  useLayoutEffect(() => {
    if (!notifPanelOpen) return
    syncNotifPopoverPos()
    const updatePos = () => syncNotifPopoverPos()
    window.addEventListener('resize', updatePos)
    window.addEventListener('scroll', updatePos, true)
    return () => {
      window.removeEventListener('resize', updatePos)
      window.removeEventListener('scroll', updatePos, true)
    }
  }, [notifPanelOpen])

  useEffect(() => {
    if (!notifPanelOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (Date.now() - notifOpenedAtRef.current < 400) return
      const target = event.target as Node
      if (notifBtnRef.current?.contains(target)) return
      if (notifPopoverRef.current?.contains(target)) return
      setNotifPanelOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNotifPanelOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [notifPanelOpen])

  // Real markets — exclude legacy video captions, sort by total volume.
  const markets = useMemo(
    () =>
      buildMarketCatalog()
        .filter((m) => m.type !== 'legacy')
        .sort((a, b) => b.volume - a.volume),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalog],
  )

  // TOP PERFORMING WALLETS — ranked by cumulative PnL, excluding self.
  const walletStats = useMemo(
    () =>
      Object.values(appState.users)
        .filter((u) => remapRetiredHandle(u.handle) !== CURRENT_USER_HANDLE)
        .map((u) => {
          const sorted = [...u.trades].sort((a, b) => a.timestampMs - b.timestampMs)
          let running = 0
          let bought = 0
          const equity: number[] = []
          let bestPlay = { pnl: 0, market: '', size: 0 }
          let biggestPrint = { size: 0, market: '', pnl: 0 }
          for (const t of sorted) {
            if (t.side === 'buy') bought += t.sizeUsd
            if (t.side === 'sell') running += t.pnlUsd
            equity.push(running)
            if (t.sizeUsd > biggestPrint.size) {
              biggestPrint = { size: t.sizeUsd, market: t.market, pnl: t.pnlUsd }
            }
            if (t.side === 'sell' && t.pnlUsd > bestPlay.pnl) {
              bestPlay = { pnl: t.pnlUsd, market: t.market, size: Math.max(0, t.sizeUsd - t.pnlUsd) }
            }
          }
          const pnl = running
          const pnlPct = bought > 0 ? (pnl / bought) * 100 : 0
          const playMultiple = bestPlay.size > 0 ? bestPlay.pnl / bestPlay.size : 0
          const crazyScore = Math.max(biggestPrint.size, bestPlay.pnl * 1.4, playMultiple * 4_000)
          const handle = remapRetiredHandle(u.handle)
          return {
            ...u,
            handle,
            avatar: resolveProfileAvatar(handle, u.avatar),
            displayName: remapRetiredHandle(u.displayName),
            pnl,
            pnlPct,
            tradeCount: sorted.length,
            equity: equity.length >= 2 ? equity : [0, pnl || 1],
            bestPlay,
            biggestPrint,
            crazyScore
          }
        })
        .sort((a, b) => b.pnl - a.pnl)
        .filter((row, index, rows) => rows.findIndex((other) => other.handle === row.handle) === index),
    [appState.users],
  )
  const podiumWallets = WALLET_PODIUM_SLOTS.map((rankIndex) => {
    const wallet = walletStats[rankIndex]
    if (!wallet) return null
    return { wallet, place: rankIndex + 1 }
  }).filter((slot): slot is { wallet: (typeof walletStats)[number]; place: number } => slot != null)
  const moreWallets = walletStats.slice(3, 11).map((wallet, i) => ({ wallet, rank: i + 4 }))

  const updateWalletsMoreScroll = useCallback(() => {
    const el = walletsMoreTrackRef.current
    if (!el) {
      setCanScrollWalletsLeft(false)
      setCanScrollWalletsRight(false)
      return
    }
    const epsilon = 4
    setCanScrollWalletsLeft(el.scrollLeft > epsilon)
    setCanScrollWalletsRight(el.scrollLeft < el.scrollWidth - el.clientWidth - epsilon)
  }, [])

  useLayoutEffect(() => {
    if (!walletsMenuOpen || moreWallets.length === 0) return
    const el = walletsMoreTrackRef.current
    if (!el) return
    updateWalletsMoreScroll()
    const ro = new ResizeObserver(() => updateWalletsMoreScroll())
    ro.observe(el)
    window.addEventListener('resize', updateWalletsMoreScroll)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', updateWalletsMoreScroll)
    }
  }, [walletsMenuOpen, moreWallets.length, updateWalletsMoreScroll])

  const scrollWalletsMore = (direction: -1 | 1) => {
    walletsMoreTrackRef.current?.scrollBy({
      left: direction * WALLET_MORE_SCROLL_STEP,
      behavior: 'smooth'
    })
    requestAnimationFrame(updateWalletsMoreScroll)
    window.setTimeout(updateWalletsMoreScroll, 280)
  }

  const spotlightWallets = useMemo(() => {
    const podiumHandles = new Set(walletStats.slice(0, 3).map((w) => w.handle))
    const pool = walletStats.filter((w) => !podiumHandles.has(w.handle))
    const used = new Set<string>()
    type Spotlight = {
      wallet: (typeof walletStats)[number]
      reason: SpotlightReason
      kicker: string
      headline: string
      detail: string
    }
    const out: Spotlight[] = []
    const describe = (w: (typeof walletStats)[number], reason: SpotlightReason): Spotlight => {
      if (reason === 'followed') {
        return {
          wallet: w,
          reason,
          kicker: SPOTLIGHT_KICKER.followed,
          headline: `${fmtFollowers(w.followers)} followers watching this book`,
          detail: `${w.tradeCount} trades`
        }
      }
      if (reason === 'crazy') {
        const mkt = shortMarketName(w.biggestPrint.market || w.bestPlay.market || 'a longshot')
        return {
          wallet: w,
          reason,
          kicker: SPOTLIGHT_KICKER.crazy,
          headline: `Printed ${fmtVol(w.biggestPrint.size)} on ${mkt}`,
          detail: w.pnl >= 0 ? `${fmtPnl(w.pnl)} book` : fmtPnl(w.pnl)
        }
      }
      const mkt = shortMarketName(w.bestPlay.market || w.biggestPrint.market || 'a runner')
      return {
        wallet: w,
        reason,
        kicker: SPOTLIGHT_KICKER.play,
        headline: `Hit ${fmtPnl(w.bestPlay.pnl || w.pnl)} on ${mkt}`,
        detail: w.bestPlay.size > 0
          ? `${fmtVol(w.bestPlay.size)} → ${fmtVol(w.bestPlay.size + w.bestPlay.pnl)}`
          : `${w.tradeCount} trades`
      }
    }
    const take = (
      list: (typeof walletStats)[number][],
      reason: SpotlightReason
    ) => {
      for (const w of list) {
        if (used.has(w.handle)) continue
        used.add(w.handle)
        out.push(describe(w, reason))
        return
      }
    }
    take([...pool].sort((a, b) => b.bestPlay.pnl - a.bestPlay.pnl), 'play')
    take([...pool].sort((a, b) => b.followers - a.followers), 'followed')
    take([...pool].sort((a, b) => b.crazyScore - a.crazyScore), 'crazy')
    take([...pool].sort((a, b) => b.bestPlay.pnl - a.bestPlay.pnl), 'play')
    return out.slice(0, 4)
  }, [walletStats])

  const articles = useMemo(() => buildHomeArticles(markets, 6), [markets])

  // FRIENDSKIS ACTIVITY — recent trades across friendskis.
  const friendActivity = useMemo(() => {
    const now = Date.now()
    const fmtAgo = (ms: number) => {
      const d = now - ms
      const mins = Math.round(d / 60_000)
      if (mins < 60) return `${mins}m ago`
      const hrs = Math.round(d / 3_600_000)
      if (hrs < 24) return `${hrs}h ago`
      return `${Math.round(hrs / 24)}d ago`
    }
    type Item = {
      key: string
      timestampMs: number
      handle: string
      avatar: string
      action: string
      market: string
      outcome: string
      outcomeClass: 'pos' | 'neg' | 'yes' | 'no'
      amount: string
      timeAgo: string
      marketId?: MarketId
      isWager: boolean
    }
    const liveWagers = catalog.wagers.filter((w) => !w.hidden)
    const items: Item[] = []
    for (const user of Object.values(appState.users)) {
      const handle = remapRetiredHandle(user.handle)
      if (handle === CURRENT_USER_HANDLE) continue
      if (!isFriendskiHandle(handle)) continue
      for (const t of user.trades.slice(0, 4)) {
        const nameHash = t.id.split('').reduce((h, c) => h + c.charCodeAt(0), 0)
        const mkt = markets.find((m) => m.name === t.market)
        const namedWager = liveWagers.find((w) => w.name === t.market)
        const forceWager = !namedWager && mkt?.type !== 'wager' && liveWagers.length > 0 && nameHash % 3 === 0
        const wager = namedWager ?? (forceWager ? liveWagers[Math.abs(nameHash) % liveWagers.length] : undefined)
        const isWager = mkt?.type === 'wager' || Boolean(wager)
        const title = wager?.name ?? t.market
        const isSell = t.side === 'sell'
        const isProfit = t.pnlUsd > 0
        const action = isSell
          ? isProfit
            ? 'Took profit on'
            : 'Cut losses on'
          : isWager
            ? t.outcome === 'YES'
              ? 'Locked YES on'
              : 'Locked NO on'
            : t.outcome === 'YES'
              ? 'Placed a YES bet on'
              : 'Placed a NO bet on'
        const outcome = isSell
          ? `${isProfit ? '+' : '-'}${fmtVol(Math.abs(t.pnlUsd))}`
          : `${t.outcome} ${(t.price * 100).toFixed(1)}¢`
        const outcomeClass: Item['outcomeClass'] = isSell
          ? isProfit
            ? 'pos'
            : 'neg'
          : t.outcome === 'YES'
            ? 'yes'
            : 'no'
        const amount =
          isSell
            ? `${fmtVol(Math.max(0, t.sizeUsd - t.pnlUsd))} → ${fmtVol(t.sizeUsd)}`
            : fmtVol(t.sizeUsd)
        const marketShort = title.length > 24 ? title.slice(0, 24) + '…' : title
        items.push({
          key: t.id,
          timestampMs: t.timestampMs,
          handle,
          avatar: resolveProfileAvatar(handle, user.avatar),
          action,
          market: marketShort,
          outcome,
          outcomeClass,
          amount,
          timeAgo: fmtAgo(t.timestampMs),
          marketId: isWager ? wager?.id ?? mkt?.id : mkt?.id,
          isWager,
        })
      }
    }
    return items.sort((a, b) => b.timestampMs - a.timestampMs).slice(0, 8)
  }, [appState.users, catalog.wagers, markets])

  type FeedItem =
    | { kind: 'market'; id: string; market: (typeof markets)[number] }
    | { kind: 'article'; id: string; article: HomeArticle }
    | { kind: 'activity'; id: string; activity: (typeof friendActivity)[number] }
    | { kind: 'spotlight'; id: string; spotlight: (typeof spotlightWallets)[number] }

  const feedItems = useMemo(() => {
    const pool: FeedItem[] = [
      ...markets.slice(0, 8).map((market) => ({
        kind: 'market' as const,
        id: `market:${market.id}`,
        market
      })),
      ...articles.map((article) => ({
        kind: 'article' as const,
        id: `article:${article.id}`,
        article
      })),
      ...spotlightWallets.map((spotlight) => ({
        kind: 'spotlight' as const,
        id: `spotlight:${spotlight.reason}:${spotlight.wallet.handle}`,
        spotlight
      }))
    ]
    if (!isGuest) {
      pool.push(
        ...friendActivity.map((activity) => ({
          kind: 'activity' as const,
          id: `activity:${activity.key}`,
          activity
        }))
      )
    }
    const seed =
      pool.length * 2654435761 +
      markets.length * 97 +
      articles.length * 13 +
      friendActivity.length * 29 +
      spotlightWallets.length * 41
    return mixHomeFeed(pool, seed)
  }, [articles, friendActivity, isGuest, markets, spotlightWallets])

  return (
    <motion.div
      ref={homePanelRef}
      className={`panel home-panel home-panel--${variant}${notifPanelOpen ? ' home-panel--notif-open' : ''}`}
      style={{ height: '100%', minHeight: 0 }}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
    >
      {/* ── Header ── */}
      <div className="panel-header home-header">
        <div className="home-header-left">
          {isRail && (
            <button
              type="button"
              className="betski-back home-collapse-btn"
              onClick={onCollapse}
              aria-label="Hide feed"
            >
              <ArrowLeft size={20} strokeWidth={2} />
            </button>
          )}
          <div className="home-header-title-group">
            <span className="home-header-wordmark">HOME</span>
          </div>
        </div>
        <div className="home-header-actions">
          {!isGuest && (
            <div className="home-notif-anchor">
              <button
                ref={notifBtnRef}
                type="button"
                className={`home-notif-btn${unreadCount === 0 ? ' is-empty' : ''}${notifPanelOpen ? ' is-active' : ''}`}
                onClick={() => {
                  if (notifPanelOpen) {
                    setNotifPanelOpen(false)
                    return
                  }
                  notifOpenedAtRef.current = Date.now()
                  syncNotifPopoverPos()
                  setNotifPanelOpen(true)
                }}
                aria-label={unreadCount > 0 ? `${unreadCount} notifications` : 'Notifications'}
                aria-expanded={notifPanelOpen}
                aria-haspopup="dialog"
              >
                <svg className="home-notif-sunset-def" width="0" height="0" aria-hidden>
                  <defs>
                    <linearGradient id={notifSunsetId} x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#FF9966" />
                      <stop offset="100%" stopColor="#FF5E62" />
                    </linearGradient>
                  </defs>
                </svg>
                <Bell
                  size={18}
                  strokeWidth={2}
                  aria-hidden
                  {...(notifPanelOpen ? { stroke: `url(#${notifSunsetId})` } : {})}
                />
                {unreadCount > 0 ? <span className="home-notif-dot" aria-hidden /> : null}
              </button>
            </div>
          )}
          {isRail && onToggleSide && (
            <button
              type="button"
              className={`home-side-toggle is-${side === 'right' ? 'right' : 'left'}`}
              onClick={onToggleSide}
              title={side === 'left' ? 'Move feed to right' : 'Move feed to left'}
              aria-label={side === 'left' ? 'Feed on left. Move to right' : 'Feed on right. Move to left'}
            >
              <SideRailArrows side={side === 'right' ? 'right' : 'left'} />
            </button>
          )}
          {notifPanelOpen && !isGuest && createPortal(
            <div
              ref={notifPopoverRef}
              className="home-notif-popover"
              style={notifPopoverPos ?? { top: 48, right: 8 }}
            >
              <Suspense fallback={null}>
                {isPhone ? (
                  <DesktopOnlyGate tabLabel="Notifications" />
                ) : (
                  <NotificationCenterPanel
                    variant="popover"
                    onBack={() => setNotifPanelOpen(false)}
                    onOpenNotification={(notification) => {
                      setNotifPanelOpen(false)
                      onOpenNotification?.(notification)
                    }}
                  />
                )}
              </Suspense>
            </div>,
            document.body
          )}
        </div>
      </div>

      {/* ── Scrollable body ── */}
      <div className="panel-content home-content">
        <div className="home-scroll">

          {/* ── TOP PERFORMING WALLETS ── */}
          <section className="home-sect" aria-label="Top performing wallets">
            <div className="home-sect-head">
              <span className="home-sect-title">TOP PERFORMING WALLETS</span>
              {moreWallets.length > 0 && (
                <button
                  type="button"
                  className={`home-view-all home-wallets-more-toggle${walletsMenuOpen ? ' is-open' : ''}`}
                  onClick={() => setWalletsMenuOpen((open) => !open)}
                  aria-expanded={walletsMenuOpen}
                  aria-controls="home-wallets-more"
                >
                  View all
                  <ChevronDown size={12} strokeWidth={2.5} className="home-wallets-more-chevron" />
                </button>
              )}
            </div>
            <div className="home-wallets-podium" role="list" aria-label="Top three wallets">
              {podiumWallets.map(({ wallet: w, place }) => (
                <motion.div
                  key={w.handle}
                  className={`home-wallet-stage home-wallet-stage--place-${place}`}
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...WALLET_REVEAL_SPRING, delay: WALLET_REVEAL_DELAY_S[place] ?? 0 }}
                >
                  <button
                    type="button"
                    className={`home-wallet-card home-wallet-card--podium home-wallet-card--place-${place}`}
                    role="listitem"
                    onClick={() => onViewProfile?.(w.handle)}
                    aria-label={`Place ${place}: View ${w.handle}`}
                  >
                    {place === 1 ? (
                      <span className="home-wallet-crown" aria-hidden="true">
                        <Crown className="home-wallet-crown-icon" strokeWidth={2.2} />
                      </span>
                    ) : null}
                    <span className="home-wallet-avatar-wrap">
                      <img src={w.avatar} alt="" className="home-wallet-avatar" onError={onAvatarError} />
                    </span>
                    <span className="home-wallet-name">{w.handle}</span>
                    <span className="home-wallet-wagers">{w.tradeCount} trades</span>
                    <span className="home-wallet-pnl-row">
                      <span className={`home-wallet-pnl ${w.pnl >= 0 ? 'pos' : 'neg'}`}>
                        {fmtPnl(w.pnl)}
                      </span>
                      <span className={`home-wallet-pnl-pct ${w.pnlPct >= 0 ? 'pos' : 'neg'}`}>
                        {fmtPct(w.pnlPct)}
                      </span>
                    </span>
                    <EngineMiniSparkline data={w.equity} positive={w.pnl >= 0} width={96} height={22} />
                  </button>
                  <div className="home-wallet-podium-base" aria-hidden="true">
                    <div className="home-wallet-podium-block">
                      <div className="home-wallet-podium-face home-wallet-podium-face--top" />
                      <div className="home-wallet-podium-face home-wallet-podium-face--front">
                        <span className="home-wallet-podium-place">{place}</span>
                      </div>
                      <div className="home-wallet-podium-face home-wallet-podium-face--right" />
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
            {walletsMenuOpen && moreWallets.length > 0 ? (
              <div id="home-wallets-more" className="home-wallets-menu">
                <div
                  className={`home-wallets-menu-scroller${canScrollWalletsLeft ? ' can-scroll-left' : ''}${canScrollWalletsRight ? ' can-scroll-right' : ''}`}
                >
                  <button
                    type="button"
                    className={`home-wallets-scroll-btn home-wallets-scroll-btn--left${canScrollWalletsLeft ? '' : ' is-hidden'}`}
                    aria-label="Scroll top performers left"
                    onClick={() => scrollWalletsMore(-1)}
                  >
                    <ChevronLeft size={20} strokeWidth={2.4} />
                  </button>
                  <div
                    ref={walletsMoreTrackRef}
                    className="home-wallets-menu-track"
                    role="list"
                    aria-label="Ranks 4 and below"
                    onScroll={updateWalletsMoreScroll}
                  >
                  {moreWallets.map(({ wallet: w, rank }) => (
                    <button
                      key={w.handle}
                      type="button"
                      className="home-wallet-card home-wallet-card--more"
                      role="listitem"
                      onClick={() => onViewProfile?.(w.handle)}
                      aria-label={`Rank ${rank}: View ${w.handle}`}
                    >
                      <span className="home-wallets-menu-rank">#{rank}</span>
                      <span className="home-wallet-avatar-wrap">
                        <img src={w.avatar} alt="" className="home-wallet-avatar" onError={onAvatarError} />
                      </span>
                      <span className="home-wallet-name">{w.handle}</span>
                      <span className="home-wallet-wagers">{w.tradeCount} trades</span>
                      <span className={`home-wallet-pnl ${w.pnl >= 0 ? 'pos' : 'neg'}`}>
                        {fmtPnl(w.pnl)}
                      </span>
                      <EngineMiniSparkline data={w.equity} positive={w.pnl >= 0} width={84} height={18} />
                    </button>
                  ))}
                  </div>
                  <button
                    type="button"
                    className={`home-wallets-scroll-btn home-wallets-scroll-btn--right${canScrollWalletsRight ? '' : ' is-hidden'}`}
                    aria-label="Scroll top performers right"
                    onClick={() => scrollWalletsMore(1)}
                  >
                    <ChevronRight size={20} strokeWidth={2.4} />
                  </button>
                </div>
              </div>
            ) : null}
          </section>

          <div className="home-feed-stream" aria-label="Home feed">
            {feedItems.map((item, i) => (
              <motion.article
                key={item.id}
                className={`home-feed-item home-feed-item--${item.kind}${item.kind === 'spotlight' ? ` home-feed-item--${item.spotlight.reason}` : ''}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.22,
                  delay: 0.22 + Math.min(i * 0.03, 0.4),
                  ease: [0.22, 1, 0.36, 1]
                }}
              >
                {item.kind === 'market' ? (
                  (() => {
                    const m = item.market
                    const chartData =
                      m.chart.length > 1 ? m.chart.map((p) => p.value) : [m.yesOdds, m.yesOdds]
                    const positive = chartData[chartData.length - 1] >= chartData[0]
                    return (
                      <>
                        <span className="home-feed-kicker">MARKET</span>
                        <div
                        className="home-market-row"
                        role="button"
                        tabIndex={0}
                        onClick={() => onOpenMarket?.(m.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            onOpenMarket?.(m.id)
                          }
                        }}
                        aria-label={`Open ${m.name}`}
                      >
                        <BatchPreviewCards items={m.previews} interactive={false} />
                        <div className="home-market-info">
                          <div className="home-market-name">{formatDiscoveryTitle(m.name)}</div>
                          <div className="home-market-meta">
                            <span className="home-market-vol">
                              <span className="home-market-vol-amt">{fmtVol(m.volume24h)}</span>
                              <span className="home-market-vol-label">Vol</span>
                            </span>
                            <span className="home-market-meta-sep" aria-hidden>
                              ·
                            </span>
                            <span className="home-market-time">{m.timeLeftLabel}</span>
                            <span className="home-market-meta-sep" aria-hidden>
                              ·
                            </span>
                            <ViralityMetricIcons
                              metrics={m.virality}
                              className="virality-metric-icons--compact home-market-metric-icons"
                              size={10}
                            />
                            <span className="home-market-spark" aria-hidden>
                              <EngineMiniSparkline data={chartData} positive={positive} width={48} height={18} />
                            </span>
                          </div>
                        </div>
                        <div className="home-market-pills home-feed-trail">
                          <button
                            type="button"
                            className="home-price-pill home-price-pill--yes"
                            onClick={(e) => {
                              e.stopPropagation()
                              onOpenTrade?.(m.id, 'yes')
                            }}
                            aria-label={`Buy YES on ${m.name}`}
                          >
                            <span className="home-price-pill-val">{Math.round(m.yesOdds)}¢</span>
                            <span className="home-price-pill-tag">YES</span>
                          </button>
                          <button
                            type="button"
                            className="home-price-pill home-price-pill--no"
                            onClick={(e) => {
                              e.stopPropagation()
                              onOpenTrade?.(m.id, 'no')
                            }}
                            aria-label={`Buy NO on ${m.name}`}
                          >
                            <span className="home-price-pill-val">{Math.round(m.noOdds)}¢</span>
                            <span className="home-price-pill-tag">NO</span>
                          </button>
                        </div>
                      </div>
                      </>
                    )
                  })()
                ) : null}
                {item.kind === 'article' ? (
                  <>
                    <span className="home-feed-kicker">ARTICLE</span>
                    <button
                    type="button"
                    className="home-article-row"
                    onClick={() => setOpenArticle(item.article)}
                    aria-label={`Read ${item.article.title}`}
                  >
                    <img
                      src={item.article.thumbnailUrl || item.article.previews[0]?.thumbnailUrl || resolveProfileAvatar(item.article.authorHandle)}
                      alt=""
                      className="home-article-row-thumb"
                      onError={onAvatarError}
                    />
                    <span className="home-article-row-body">
                      <span className="home-article-row-tag">{item.article.category}</span>
                      <span className="home-article-row-title">{item.article.title}</span>
                      <span className="home-article-row-lede">{item.article.lede}</span>
                      <span className="home-article-row-time">{item.article.timeAgo} · {item.article.readMinutes} min read</span>
                    </span>
                    </button>
                  </>
                ) : null}
                {item.kind === 'activity' ? (
                  <>
                    <span className="home-feed-kicker">FRIENDSKI</span>
                    <div className="home-activity-row">
                    <button
                      type="button"
                      className="home-activity-avatar-btn"
                      onClick={() => onViewProfile?.(item.activity.handle)}
                      aria-label={`View ${item.activity.handle}`}
                    >
                      <img
                        src={item.activity.avatar}
                        alt=""
                        className="home-activity-avatar"
                        onError={onAvatarError}
                      />
                    </button>
                    <button
                      type="button"
                      className="home-activity-body"
                      onClick={() => item.activity.marketId && onOpenMarket?.(item.activity.marketId)}
                    >
                      <span className="home-activity-handle">{item.activity.handle}</span>
                      <span className="home-activity-action">{item.activity.action}</span>
                      <span className="home-activity-market">
                        {item.activity.isWager ? (
                          <span
                            className="home-activity-lock"
                            style={{ ['--lock-mask' as string]: `url("${LOOTBOX_LOCK_REST_SRC}")` }}
                            title="Wager"
                            aria-label="Wager"
                          />
                        ) : null}
                        <span className="home-activity-market-name">{item.activity.market}</span>
                      </span>
                    </button>
                    <div className="home-activity-side home-feed-trail">
                      <div className="home-activity-figures">
                        <span className={`home-activity-outcome home-activity-outcome--${item.activity.outcomeClass}`}>
                          {item.activity.outcome}
                        </span>
                        <span className="home-activity-amount">{item.activity.amount}</span>
                      </div>
                      <span className="home-activity-time">{item.activity.timeAgo}</span>
                    </div>
                  </div>
                  </>
                ) : null}
                {item.kind === 'spotlight' ? (
                  <>
                    <span className="home-feed-kicker">{item.spotlight.kicker}</span>
                    <button
                      type="button"
                      className={`home-spotlight home-spotlight--${item.spotlight.reason}`}
                      onClick={() => onViewProfile?.(item.spotlight.wallet.handle)}
                      aria-label={`${item.spotlight.kicker}: View ${item.spotlight.wallet.handle}`}
                    >
                      <span className="home-wallet-avatar-wrap">
                        <img
                          src={item.spotlight.wallet.avatar}
                          alt=""
                          className="home-wallet-avatar"
                          onError={onAvatarError}
                        />
                      </span>
                      <span className="home-spotlight-body">
                        <span className="home-spotlight-handle">{item.spotlight.wallet.handle}</span>
                        <span className="home-spotlight-headline">{item.spotlight.headline}</span>
                        <span className="home-spotlight-detail">{item.spotlight.detail}</span>
                      </span>
                      <span className="home-spotlight-side home-feed-trail">
                        <span className={`home-wallet-pnl ${item.spotlight.wallet.pnl >= 0 ? 'pos' : 'neg'}`}>
                          {fmtPnl(item.spotlight.wallet.pnl)}
                        </span>
                        <EngineMiniSparkline
                          data={item.spotlight.wallet.equity}
                          positive={item.spotlight.wallet.pnl >= 0}
                          width={56}
                          height={16}
                        />
                      </span>
                    </button>
                  </>
                ) : null}
              </motion.article>
            ))}
          </div>

          {/* ── Explore CTA ── */}
          <div className="home-explore-wrap">
            <button
              type="button"
              className="home-explore-cta"
              onClick={() => markets[0] && onOpenMarket?.(markets[0].id)}
            >
              <TrendingUp size={15} strokeWidth={2.2} className="home-explore-icon" />
              <span className="home-explore-label">Explore all markets</span>
            </button>
          </div>

        </div>
      </div>

      <HomeArticleReader
        article={openArticle}
        articles={articles}
        onSelectArticle={setOpenArticle}
        onClose={() => setOpenArticle(null)}
        onOpenMarket={onOpenMarket}
        onViewProfile={onViewProfile}
      />
    </motion.div>
  )
}

export default HomePanel
