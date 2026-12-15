import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  BarChart3,
  Bell,
  BellOff,
  BadgeCheck,
  ChevronDown,
  Link2,
  LogOut,
  MoreHorizontal,
  Newspaper,
  Coins,
  Image,
  Plus,
  Search,
  Send,
  Share2,
  Star,
  UserPlus,
  Users,
  X
} from 'lucide-react'
import MarketShareCard from './MarketShareCard'
import PnlStoryCard, { inferHoldWindow } from './PnlStoryCard'
import PnlCelebrationOverlay from './profile/PnlCelebrationOverlay'
import type { ProfileHighlightRow } from './profile/ProfileHighlightsGrid'
import {
  addDmChat,
  appendMessage,
  markChatRead,
  type SocialChat
} from '../data/socialStore'
import { useSocialStore } from '../hooks/useSocialStore'
import { SOCIAL_AUTHOR_AVATARS, type Message } from '../data/socialMock'
import { DEFAULT_AVATAR, normalizeAvatarUrl, onAvatarError, resolveProfileAvatar } from '../utils/avatarUrl'
import { resolveMarketShareData, resolveShareMarketId, resolveTradeShareVisuals } from '../utils/resolveMarketShareData'
import { getMarketById } from '../data/marketCatalog'
import type { ShareTradePayload } from '../types/layoutShare'
import { estimateTradeXp } from '../utils/tradeXp'
import { playSfx } from '../audio/sfx'
import { CURRENT_USER_HANDLE, type AppState, type FriendTrade, type UserProfile } from '../data/appStore'
import { FRIENDSKI_PROFILES, PROFILE_BY_HANDLE, PROFILE_SEEDS } from '../data/profileRegistry'
import { useAppStore } from '../hooks/useAppStore'
import { useDiscoveryCatalog } from '../hooks/useDiscoveryCatalog'
import { useNotifications } from '../hooks/useNotifications'
import type { AppNotification } from '../types/notifications'
import type { DiscoveryCatalog } from '../data/discoveryStore'
import './SocialsPanel.css'

type AttachPicker = 'friends' | 'bets' | 'pnls' | null

type GroupMember = {
  handle: string
  displayName: string
  avatar: string
  isSelf: boolean
}

type FriendShare = {
  handle: string
  displayName: string
  avatar: string
}

type OpenBetShare = {
  id: string
  marketId: string
  marketName: string
  side: 'YES' | 'NO'
  fillPrice: number
  heldUsd: number
  pnlPct: number
}

type PnlShareRow = {
  id: string
  market: string
  marketId?: string
  outcome: 'YES' | 'NO'
  buyPrice: number
  sellPrice: number
  pnlUsd: number
  pnlPct: number
  buyMs: number
  sellMs: number
  entrySizeUsd: number
  exitSizeUsd: number
}

const systemCategory = (chat: Chat): 'news' | 'watchlist' | null => {
  if (chat.kind !== 'system') return null
  return chat.systemIcon === 'alerts' ? 'watchlist' : 'news'
}

const notificationMarketId = (notification: AppNotification): string | undefined =>
  notification.target.kind === 'market' ? notification.target.marketId : undefined

const collectFriends = (
  chats: SocialChat[],
  users: Record<string, UserProfile>,
  excludeHandle?: string
): FriendShare[] => {
  const byHandle = new Map<string, FriendShare>()
  for (const profile of FRIENDSKI_PROFILES) {
    if (profile.handle === CURRENT_USER_HANDLE || profile.handle === excludeHandle) continue
    byHandle.set(profile.handle, {
      handle: profile.handle,
      displayName: profile.displayName,
      avatar: profile.avatar
    })
  }
  for (const chat of chats) {
    if (chat.kind !== 'dm') continue
    const handle = chat.title.replace(/^@/, '').trim()
    if (!handle || /\s/.test(handle)) continue
    if (handle === CURRENT_USER_HANDLE || handle === excludeHandle) continue
    if (byHandle.has(handle)) continue
    const user = users[handle]
    byHandle.set(handle, {
      handle,
      displayName: user?.displayName ?? handle,
      avatar: chat.avatar ?? user?.avatar ?? ''
    })
  }
  return [...byHandle.values()]
}

const collectMyOpenBets = (state: AppState, catalog: DiscoveryCatalog): OpenBetShare[] => {
  const rows: OpenBetShare[] = []
  const seen = new Set<string>()

  for (const pos of Object.values(state.positions)) {
    const live = resolveMarketShareData(pos.marketId)
    const mark = live ? live.yesOdds / 100 : pos.avgEntry
    const buyUsd = pos.shares * pos.avgEntry
    const rawPnl = ((mark - pos.avgEntry) / Math.max(pos.avgEntry, 0.001)) * 100
    const key = `${pos.marketId}:${pos.side === 'long' ? 'YES' : 'NO'}`
    seen.add(key)
    rows.push({
      id: `pos-${pos.marketId}`,
      marketId: pos.marketId,
      marketName: live?.title ?? pos.marketName,
      side: pos.side === 'long' ? 'YES' : 'NO',
      fillPrice: pos.avgEntry,
      heldUsd: Number(buyUsd.toFixed(0)),
      pnlPct: Number((pos.side === 'long' ? rawPnl : -rawPnl).toFixed(1))
    })
  }

  for (const wager of catalog.wagers) {
    if (wager.hidden) continue
    const mine = (wager.fills ?? []).filter(
      (fill) => fill.handle === CURRENT_USER_HANDLE && !fill.id.includes('-seed-')
    )
    if (mine.length === 0) continue
    const bySide = new Map<'YES' | 'NO', { usd: number; odds: number }>()
    for (const fill of mine) {
      const prev = bySide.get(fill.side)
      if (!prev) {
        bySide.set(fill.side, { usd: fill.usdAmount, odds: fill.yesOdds })
        continue
      }
      prev.usd += fill.usdAmount
    }
    for (const [side, agg] of bySide) {
      const key = `${wager.id}:${side}`
      if (seen.has(key)) continue
      seen.add(key)
      rows.push({
        id: `wager-${wager.id}-${side}`,
        marketId: wager.id,
        marketName: wager.name,
        side,
        fillPrice: (side === 'YES' ? agg.odds : 100 - agg.odds) / 100,
        heldUsd: Math.round(agg.usd),
        pnlPct: 0
      })
    }
  }

  return rows
}

const collectMyPnlRows = (user: UserProfile | undefined): PnlShareRow[] => {
  if (!user) return []
  const rows: PnlShareRow[] = []
  const buys = new Map<string, FriendTrade>()
  for (const trade of user.trades) {
    if (trade.side === 'buy') buys.set(trade.pairId, trade)
  }
  for (const sell of user.trades) {
    if (sell.side !== 'sell') continue
    const buy = buys.get(sell.pairId)
    if (!buy) continue
    rows.push({
      id: sell.id,
      market: sell.market,
      marketId: resolveShareMarketId({ title: sell.market }),
      outcome: sell.outcome,
      buyPrice: buy.price,
      sellPrice: sell.price,
      pnlUsd: sell.pnlUsd,
      pnlPct: buy.price === 0 ? 0 : ((sell.price - buy.price) / buy.price) * 100,
      buyMs: buy.timestampMs,
      sellMs: sell.timestampMs,
      entrySizeUsd: buy.sizeUsd,
      exitSizeUsd: sell.sizeUsd
    })
  }
  return rows.sort((a, b) => Math.abs(b.pnlUsd) - Math.abs(a.pnlUsd)).slice(0, 16)
}

type ChatFilter = 'all' | 'dms' | 'groups' | 'mentions'

interface Chat extends SocialChat {}

interface SocialsPanelProps {
  chats?: Chat[]
  shareMarket?: {
    marketId?: string
    videoId: number
    title: string
    yesOdds: number
    chart: { value: number; timestamp: number }[]
    timeLeftLabel: string
    thumbnailVideoUrl?: string
    thumbnailFallbackSrc?: string
    thumbnailUrls?: string[]
    volume24h?: number
    holders?: number
    winRate?: number
    priceChange?: number
  }
  initialActiveChatId?: string
  pendingShare?: {
    key: string
    chatId: string
    market: NonNullable<Message['market']>
  }
  onPendingShareHandled?: () => void
  pendingShareText?: {
    key: string
    chatId: string
    text: string
  }
  onPendingShareTextHandled?: () => void
  pendingShareTrade?: {
    key: string
    chatId: string
    trade: NonNullable<Message['trade']>
  }
  onPendingShareTradeHandled?: () => void
  onOpenMarket?: (marketId: string) => void
  onChatRead?: (chatId: string) => void
  onAddFriend?: (handle: string) => string
  onViewProfile?: (handle: string) => void
}

const FILTER_TABS: { key: ChatFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'dms', label: 'DMs' },
  { key: 'groups', label: 'Groups' },
  { key: 'mentions', label: 'Mentions' }
]

const MARKET_OVERVIEW = [
  { label: 'Total Volume (24h)', value: '$7.01K', delta: '+18.4%' },
  { label: 'Active Traders', value: '4,693', delta: '+12.1%' },
  { label: 'Resolved / Migrated', value: '286', delta: '+9.4%' }
]

const resolveMessageMarket = (
  market: NonNullable<Message['market']>,
  shareFallback?: SocialsPanelProps['shareMarket']
) => {
  if (market.marketId) {
    const live = resolveMarketShareData(market.marketId)
    if (live) return { ...market, ...live }
  }
  return market.marketId ? market : { ...market, ...shareFallback }
}

type CatchUpMarket = {
  id: string
  sharedBy: string
  title: string
  marketId?: string
  yesOdds?: number
  timestamp: number
}

type CatchUpCall = {
  id: string
  handle: string
  label: string
  marketId?: string
  pnlUsd?: number
  side?: 'YES' | 'NO'
  timestamp: number
}

type ChatCatchUp = {
  markets: CatchUpMarket[]
  calls: CatchUpCall[]
  hasContent: boolean
}

const CALL_TEXT_PATTERN =
  /\b(long|short|in on|sized|added|took)\b.*\b(yes|no)\b|\b(yes|no)\b.*\b(looks good|moon|call|conviction)\b/i

const buildChatCatchUp = (
  messages: Message[],
  shareFallback?: SocialsPanelProps['shareMarket']
): ChatCatchUp => {
  const markets: CatchUpMarket[] = []
  const calls: CatchUpCall[] = []
  const seenMarketIds = new Set<string>()
  const seenCallIds = new Set<string>()

  for (const msg of [...messages].reverse()) {
    if (msg.type !== 'market' || !msg.market) continue
    const live = resolveMessageMarket(msg.market, shareFallback)
    const marketId = resolveShareMarketId({
      marketId: live.marketId ?? msg.market.marketId,
      videoId: live.videoId ?? msg.market.videoId,
      title: live.title ?? msg.market.title
    })
    const key = marketId ?? msg.id
    if (seenMarketIds.has(key)) continue
    seenMarketIds.add(key)
    markets.push({
      id: msg.id,
      sharedBy: msg.author === 'me' ? 'You' : (msg.authorLabel ?? 'Member'),
      title: live.title,
      marketId,
      yesOdds: live.yesOdds,
      timestamp: msg.timestamp
    })
    if (markets.length >= 3) break
  }

  for (const msg of [...messages].reverse()) {
    if (msg.type !== 'trade' || !msg.trade) continue
    if (msg.trade.pnlUsd <= 0) continue
    if (seenCallIds.has(msg.id)) continue
    seenCallIds.add(msg.id)
    calls.push({
      id: msg.id,
      handle: msg.author === 'me' ? 'You' : (msg.authorLabel ?? 'Trader'),
      label: msg.trade.title,
      marketId: resolveShareMarketId({
        marketId: msg.trade.marketId,
        title: msg.trade.title
      }),
      pnlUsd: msg.trade.pnlUsd,
      side: msg.trade.side,
      timestamp: msg.timestamp
    })
    if (calls.length >= 3) break
  }

  if (calls.length < 3) {
    for (const msg of [...messages].reverse()) {
      if (msg.type !== 'text' || !msg.text || msg.author === 'me') continue
      if (!CALL_TEXT_PATTERN.test(msg.text)) continue
      if (seenCallIds.has(msg.id)) continue
      seenCallIds.add(msg.id)
      calls.push({
        id: msg.id,
        handle: msg.authorLabel ?? 'Member',
        label: msg.text,
        timestamp: msg.timestamp
      })
      if (calls.length >= 3) break
    }
  }

  return {
    markets,
    calls,
    hasContent: markets.length > 0 || calls.length > 0
  }
}

const formatCatchUpSummary = (catchUp: ChatCatchUp) => {
  const parts: string[] = []
  if (catchUp.markets.length > 0) {
    parts.push(`${catchUp.markets.length} market${catchUp.markets.length === 1 ? '' : 's'}`)
  }
  if (catchUp.calls.length > 0) {
    parts.push(`${catchUp.calls.length} call${catchUp.calls.length === 1 ? '' : 's'}`)
  }
  return parts.join(' · ')
}

const normalizeChatHandle = (title: string) => title.replace(/^@/, '')

const profileHandleFromLabel = (label?: string) => {
  if (!label) return null
  const handle = label === 'You' ? CURRENT_USER_HANDLE : label.replace(/^@/, '').trim()
  return handle || null
}

const collectGroupMembers = (chat: SocialChat, messages: Message[]): GroupMember[] => {
  const byHandle = new Map<string, GroupMember>()
  const add = (raw: string) => {
    const handle = profileHandleFromLabel(raw)
    if (!handle || byHandle.has(handle)) return
    const seed = PROFILE_BY_HANDLE[handle]
    byHandle.set(handle, {
      handle,
      displayName: seed?.displayName ?? handle,
      avatar: resolveProfileAvatar(handle, seed?.avatar ?? SOCIAL_AUTHOR_AVATARS[raw]),
      isSelf: handle === CURRENT_USER_HANDLE
    })
  }

  add(CURRENT_USER_HANDLE)
  for (const msg of messages) {
    if (msg.authorLabel) add(msg.authorLabel)
  }
  for (const member of chat.members ?? []) {
    const normalized = normalizeAvatarUrl(member)
    const seed = PROFILE_SEEDS.find((profile) => normalizeAvatarUrl(profile.avatar) === normalized)
    if (seed) add(seed.handle)
  }
  return [...byHandle.values()].sort((a, b) => {
    if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1
    return a.displayName.localeCompare(b.displayName)
  })
}

const formatChatTime = (timestamp: number) => {
  const date = new Date(timestamp)
  return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`
}

/* Stable per-sender accent colors for group chats (Telegram-style). */
const AUTHOR_COLORS = [
  '#5AB0FF', '#2DD56E', '#FF9966', '#C792EA', '#F78C6C', '#56C7D6', '#F7B955', '#FF7A9C',
]
const authorColor = (label: string) => {
  let hash = 0
  for (let i = 0; i < label.length; i += 1) hash = (hash * 31 + label.charCodeAt(i)) >>> 0
  return AUTHOR_COLORS[hash % AUTHOR_COLORS.length]
}

const messageGroupKey = (msg: Message) =>
  msg.author === 'me' ? 'me' : msg.authorLabel ?? 'other'

const renderMessageText = (text: string): ReactNode => {
  const parts = text.split(/(\bYES\b|\bNO\b)/g)
  if (parts.length === 1) return text
  return parts.map((part, index) => {
    if (part === 'YES') {
      return (
        <span key={index} className="socials-inline-pill socials-inline-pill--yes">
          YES
        </span>
      )
    }
    if (part === 'NO') {
      return (
        <span key={index} className="socials-inline-pill socials-inline-pill--no">
          NO
        </span>
      )
    }
    return part
  })
}

const toProb = (price: number) => (price > 1.5 ? price / 100 : price)

/** Replay payload for a sent PnL. Prices are 0–1, the same as a highlight row. */
const tradeToHighlightRow = (trade: ShareTradePayload): ProfileHighlightRow => {
  const market = trade.marketId ? getMarketById(trade.marketId) : undefined
  const stored = [trade.thumbnailSrc, ...(trade.thumbnailUrls ?? [])].filter(
    (url): url is string => Boolean(url)
  )
  const fromCatalog = (market?.previews ?? []).map((preview) => preview.thumbnailUrl).filter(Boolean)
  const seen = new Set<string>()
  const thumbs: string[] = []
  for (const url of (stored.length > 0 ? stored : fromCatalog)) {
    if (seen.has(url)) continue
    seen.add(url)
    thumbs.push(url)
  }
  const deck = thumbs.slice(0, 5)
  const deckClips = deck.map((thumbnailUrl, index) => {
    const preview = market?.previews.find((item) => item.thumbnailUrl === thumbnailUrl)
    const isFront = index === deck.length - 1
    return {
      thumbnailUrl,
      videoUrl: isFront ? trade.videoUrl || preview?.videoUrl : preview?.videoUrl,
      sourceUrl: isFront ? trade.previewSourceUrl || preview?.sourceUrl : preview?.sourceUrl
    }
  })
  const chart = trade.chart ?? []
  const chartMax = chart.reduce((max, point) => Math.max(max, point.value), 0)
  const centChart =
    chartMax > 0 && chartMax <= 1.5 ? chart.map((point) => ({ ...point, value: point.value * 100 })) : chart
  const buyPrice = toProb(trade.entry)
  const sellPrice = toProb(trade.exit)
  const inferred =
    trade.buyMs == null || trade.sellMs == null
      ? inferHoldWindow(centChart, buyPrice * 100, sellPrice * 100)
      : null
  return {
    displayTitle: trade.title,
    marketId: trade.marketId,
    thumbnailUrl: deckClips[0]?.thumbnailUrl,
    thumbnailUrls: deckClips.map((clip) => clip.thumbnailUrl),
    deckClips,
    buyPrice,
    sellPrice,
    buyMs: trade.buyMs ?? inferred?.buyMs,
    sellMs: trade.sellMs ?? inferred?.sellMs,
    entrySizeUsd: trade.entrySizeUsd,
    exitSizeUsd: trade.exitSizeUsd,
    pnlUsd: trade.pnlUsd,
    pnlPct: trade.pnlPct,
    outcome: trade.side,
    xpGained:
      trade.xpGained ??
      estimateTradeXp({
        entrySizeUsd: trade.entrySizeUsd,
        pnlUsd: trade.pnlUsd,
        pnlPct: trade.pnlPct,
        holdMs: Math.max(
          0,
          (trade.sellMs ?? inferred?.sellMs ?? 0) - (trade.buyMs ?? inferred?.buyMs ?? 0)
        )
      }),
    chart: centChart
  }
}

const SocialsPanel = ({
  chats: providedChats,
  shareMarket,
  initialActiveChatId,
  pendingShare,
  onPendingShareHandled,
  pendingShareText,
  onPendingShareTextHandled,
  pendingShareTrade,
  onPendingShareTradeHandled,
  onOpenMarket,
  onChatRead,
  onAddFriend,
  onViewProfile
}: SocialsPanelProps) => {
  const socialState = useSocialStore()
  const appState = useAppStore()
  const catalog = useDiscoveryCatalog()
  const notificationState = useNotifications()
  const [activeChatId, setActiveChatId] = useState(() => initialActiveChatId ?? 'group-1')
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const [chatFilter, setChatFilter] = useState<ChatFilter>('all')
  const [tradeContextOpen, setTradeContextOpen] = useState(false)
  const handledPendingShareKeyRef = useRef<string | null>(null)
  const handledPendingShareTextKeyRef = useRef<string | null>(null)
  const handledPendingShareTradeKeyRef = useRef<string | null>(null)
  const [addFriendOpen, setAddFriendOpen] = useState(false)
  const [addFriendHandle, setAddFriendHandle] = useState('')
  const [groupInfoOpen, setGroupInfoOpen] = useState(false)
  const [mutedChats, setMutedChats] = useState<Record<string, boolean>>({})
  const [mobileChatOpen, setMobileChatOpen] = useState(false)
  const [attachMenuOpen, setAttachMenuOpen] = useState(false)
  const [pnlPlayback, setPnlPlayback] = useState<{
    row: ProfileHighlightRow
    handle: string
    avatarUrl: string
  } | null>(null)
  const [attachPicker, setAttachPicker] = useState<AttachPicker>(null)
  const composeRef = useRef<HTMLDivElement>(null)
  const photoInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!activeChatId) return
    markChatRead(activeChatId)
    onChatRead?.(activeChatId)
  }, [activeChatId, onChatRead])

  useEffect(() => {
    setTradeContextOpen(false)
    setAttachMenuOpen(false)
    setAttachPicker(null)
    setGroupInfoOpen(false)
    setPnlPlayback(null)
  }, [activeChatId])

  const chats: Chat[] = useMemo(
    () => providedChats ?? socialState.chats,
    [providedChats, socialState.chats]
  )

  const allMessages = socialState.messages

  const messages = useMemo(
    () => allMessages.filter((m) => m.chatId === activeChatId).sort((a, b) => a.timestamp - b.timestamp),
    [allMessages, activeChatId]
  )

  useEffect(() => {
    if (initialActiveChatId) {
      setActiveChatId(initialActiveChatId)
      setMobileChatOpen(true)
    } else {
      setMobileChatOpen(false)
    }
  }, [initialActiveChatId])

  const groupAuthorLabel = (chatId: string) => {
    const chat = chats.find((c) => c.id === chatId)
    return chat?.kind === 'group' ? 'You' : undefined
  }

  const flushPendingShare = (pending: NonNullable<SocialsPanelProps['pendingShare']>) => {
    if (handledPendingShareKeyRef.current === pending.key) return
    handledPendingShareKeyRef.current = pending.key
    onPendingShareHandled?.()
    appendMessage({
      id: `m-market-${pending.key}`,
      chatId: pending.chatId,
      author: 'me',
      authorLabel: groupAuthorLabel(pending.chatId),
      type: 'market',
      market: pending.market,
      timestamp: Date.now()
    })
    setActiveChatId(pending.chatId)
    setMobileChatOpen(true)
  }

  const flushPendingShareText = (pending: NonNullable<SocialsPanelProps['pendingShareText']>) => {
    if (handledPendingShareTextKeyRef.current === pending.key) return
    handledPendingShareTextKeyRef.current = pending.key
    onPendingShareTextHandled?.()
    appendMessage({
      id: `m-text-${pending.key}`,
      chatId: pending.chatId,
      author: 'me',
      authorLabel: groupAuthorLabel(pending.chatId),
      type: 'text',
      text: pending.text,
      timestamp: Date.now()
    })
    setActiveChatId(pending.chatId)
    setMobileChatOpen(true)
  }

  const flushPendingShareTrade = (pending: NonNullable<SocialsPanelProps['pendingShareTrade']>) => {
    if (handledPendingShareTradeKeyRef.current === pending.key) return
    handledPendingShareTradeKeyRef.current = pending.key
    onPendingShareTradeHandled?.()
    appendMessage({
      id: `m-trade-${pending.key}`,
      chatId: pending.chatId,
      author: 'me',
      authorLabel: groupAuthorLabel(pending.chatId),
      type: 'trade',
      trade: pending.trade,
      timestamp: Date.now()
    })
    setActiveChatId(pending.chatId)
    setMobileChatOpen(true)
  }

  useEffect(() => {
    if (!pendingShare) return
    flushPendingShare(pendingShare)
  }, [pendingShare])

  useEffect(() => {
    if (!pendingShareText) return
    flushPendingShareText(pendingShareText)
  }, [pendingShareText])

  useEffect(() => {
    if (!pendingShareTrade) return
    flushPendingShareTrade(pendingShareTrade)
  }, [pendingShareTrade])

  const displayChats = useMemo(() => {
    return chats.map((chat) => {
      const category = systemCategory(chat)
      if (category) {
        const items = notificationState.notifications.filter((n) => n.category === category)
        const latest = items.reduce<AppNotification | undefined>(
          (best, item) => (!best || item.createdAt > best.createdAt ? item : best),
          undefined
        )
        return {
          ...chat,
          subtitle: latest?.body ?? chat.subtitle,
          lastMessageAt: latest?.createdAt ?? Date.now() - 1000 * 60 * 60,
          unreadCount: items.filter((n) => !n.read).length
        }
      }

      const chatMessages = allMessages.filter((m) => m.chatId === chat.id)
      const lastMsg = chatMessages[chatMessages.length - 1]

      let dynamicSubtitle = chat.subtitle
      if (lastMsg) {
        if (lastMsg.type === 'text') {
          const text = lastMsg.text || ''
          if (lastMsg.author === 'me') {
            dynamicSubtitle = `You: ${text}`
          } else if (chat.kind === 'group' && lastMsg.authorLabel) {
            dynamicSubtitle = `${lastMsg.authorLabel}: ${text}`
          } else {
            dynamicSubtitle = text
          }
        } else if (lastMsg.type === 'market') {
          dynamicSubtitle =
            lastMsg.author === 'me'
              ? 'You shared a market'
              : `${lastMsg.authorLabel || 'Someone'} shared a market`
        } else if (lastMsg.type === 'trade') {
          dynamicSubtitle =
            lastMsg.author === 'me'
              ? 'You shared a trade'
              : `${lastMsg.authorLabel || 'Someone'} shared a trade`
        } else if (lastMsg.type === 'image') {
          dynamicSubtitle = lastMsg.author === 'me' ? 'You sent a photo' : 'Photo'
        } else if (lastMsg.type === 'contact') {
          const handle = lastMsg.contact?.handle ?? 'friend'
          dynamicSubtitle =
            lastMsg.author === 'me' ? `You shared @${handle}` : `Shared @${handle}`
        }
      }

      return {
        ...chat,
        subtitle: dynamicSubtitle,
        lastMessageAt: lastMsg?.timestamp ?? Date.now() - 1000 * 60 * 60
      }
    })
  }, [chats, allMessages, notificationState.notifications])

  const dmUnreadCount = useMemo(
    () => displayChats.filter((c) => c.kind === 'dm' && c.unreadCount > 0).length,
    [displayChats]
  )

  const filteredChats = useMemo(() => {
    const q = query.trim().toLowerCase()
    return displayChats.filter((chat) => {
      if (chatFilter === 'dms' && chat.kind !== 'dm') return false
      if (chatFilter === 'groups' && chat.kind !== 'group') return false
      if (chatFilter === 'mentions' && !chat.hasMention && chat.unreadCount === 0) return false
      if (q && !chat.title.toLowerCase().includes(q) && !chat.subtitle.toLowerCase().includes(q)) return false
      return true
    })
  }, [displayChats, query, chatFilter])

  const activeChat = displayChats.find((c) => c.id === activeChatId) ?? displayChats[0] ?? chats[0]
  const isGroupChat = activeChat?.kind === 'group'
  const isSystemChat = activeChat?.kind === 'system'
  const activeFeedCategory = activeChat ? systemCategory(activeChat) : null
  const feedItems = useMemo(() => {
    if (!activeFeedCategory) return []
    return notificationState.notifications
      .filter((n) => n.category === activeFeedCategory)
      .slice()
      .sort((a, b) => a.createdAt - b.createdAt)
  }, [activeFeedCategory, notificationState.notifications])
  const activeMessages = activeChat && !isSystemChat ? messages : []
  const groupMembers = useMemo(
    () => (activeChat?.kind === 'group' ? collectGroupMembers(activeChat, activeMessages) : []),
    [activeChat, activeMessages]
  )
  const groupMuted = Boolean(activeChat && mutedChats[activeChat.id])

  const openMemberProfile = (label?: string) => {
    const handle = profileHandleFromLabel(label)
    if (!handle) return
    setGroupInfoOpen(false)
    onViewProfile?.(handle)
  }

  const chatCatchUp = useMemo(
    () => buildChatCatchUp(activeMessages, shareMarket),
    [activeMessages, shareMarket]
  )
  const showCatchUp = activeChat?.kind === 'group'
  const catchUpSummary = formatCatchUpSummary(chatCatchUp)
  const dmExcludeHandle =
    activeChat?.kind === 'dm' ? normalizeChatHandle(activeChat.title) : undefined
  const friendsToShare = useMemo(
    () => collectFriends(chats, appState.users, dmExcludeHandle),
    [chats, appState.users, dmExcludeHandle]
  )
  const myOpenBets = useMemo(
    () => collectMyOpenBets(appState, catalog),
    [appState, catalog]
  )
  const pnlRows = useMemo(
    () => collectMyPnlRows(appState.users[CURRENT_USER_HANDLE]),
    [appState.users]
  )

  useEffect(() => {
    if (!attachMenuOpen && !attachPicker) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (composeRef.current?.contains(target)) return
      const modal = (event.target as HTMLElement | null)?.closest('.socials-modal, .socials-modal-backdrop')
      if (modal) return
      setAttachMenuOpen(false)
      setAttachPicker(null)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setAttachMenuOpen(false)
      setAttachPicker(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [attachMenuOpen, attachPicker])

  useEffect(() => {
    if (!groupInfoOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setGroupInfoOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [groupInfoOpen])

  const sendMessage = (textOverride?: string) => {
    const text = (textOverride ?? draft).trim()
    if (!text) return
    appendMessage({
      id: `m-${Date.now()}`,
      chatId: activeChat.id,
      author: 'me',
      authorLabel: isGroupChat ? 'You' : undefined,
      type: 'text',
      text,
      timestamp: Date.now()
    })
    setDraft('')
  }

  const closeAttach = () => {
    setAttachMenuOpen(false)
    setAttachPicker(null)
  }

  const shareFriend = (friend: FriendShare) => {
    appendMessage({
      id: `m-friend-${Date.now()}`,
      chatId: activeChat.id,
      author: 'me',
      authorLabel: isGroupChat ? 'You' : undefined,
      type: 'contact',
      contact: {
        handle: friend.handle,
        displayName: friend.displayName,
        avatar: friend.avatar
      },
      timestamp: Date.now()
    })
    playSfx('shill')
    closeAttach()
  }

  const shareOpenBet = (bet: OpenBetShare) => {
    const stamp = Date.now()
    const live = resolveMarketShareData(bet.marketId)
    appendMessage({
      id: `m-bet-caption-${stamp}`,
      chatId: activeChat.id,
      author: 'me',
      authorLabel: isGroupChat ? 'You' : undefined,
      type: 'text',
      text: `My ${bet.side} · $${Math.round(bet.heldUsd)}`,
      timestamp: stamp
    })
    appendMessage({
      id: `m-bet-card-${stamp}`,
      chatId: activeChat.id,
      author: 'me',
      authorLabel: isGroupChat ? 'You' : undefined,
      type: 'market',
      market: live
        ? {
            marketId: live.marketId,
            videoId: 0,
            title: live.title,
            yesOdds: live.yesOdds,
            chart: live.chart,
            timeLeftLabel: live.timeLeftLabel,
            thumbnailVideoUrl: live.thumbnailVideoUrl,
            thumbnailFallbackSrc: live.thumbnailFallbackSrc,
            thumbnailUrls: live.thumbnailUrls,
            volume24h: live.volume24h,
            holders: live.holders,
            winRate: live.winRate,
            priceChange: live.priceChange
          }
        : {
            marketId: bet.marketId,
            videoId: 0,
            title: bet.marketName,
            yesOdds: 50,
            chart: [],
            timeLeftLabel: '—'
          },
      timestamp: stamp + 1
    })
    playSfx('shill')
    closeAttach()
  }

  const sharePnl = (row: PnlShareRow) => {
    const visuals = resolveTradeShareVisuals({ marketId: row.marketId, title: row.market })
    const live = row.marketId ? resolveMarketShareData(row.marketId) : null
    const preview = row.marketId ? getMarketById(row.marketId)?.previews[0] : undefined
    const holdMs = Math.max(0, row.sellMs - row.buyMs)
    appendMessage({
      id: `m-pnl-${Date.now()}`,
      chatId: activeChat.id,
      author: 'me',
      authorLabel: isGroupChat ? 'You' : undefined,
      type: 'trade',
      trade: {
        marketId: row.marketId,
        title: row.market,
        side: row.outcome,
        entry: row.buyPrice,
        exit: row.sellPrice,
        pnlUsd: row.pnlUsd,
        pnlPct: row.pnlPct,
        chart: (live?.chart ?? []).map((point) => ({ value: point.value, timestamp: point.timestamp })),
        thumbnailUrls: visuals?.thumbnailUrls,
        thumbnailSrc: visuals?.thumbnailFallbackSrc,
        thumbnailFallbackSrc: visuals?.thumbnailFallbackSrc,
        videoUrl: preview?.videoUrl,
        previewSourceUrl: preview?.sourceUrl,
        buyMs: row.buyMs,
        sellMs: row.sellMs,
        entrySizeUsd: row.entrySizeUsd,
        exitSizeUsd: row.exitSizeUsd,
        xpGained: estimateTradeXp({
          entrySizeUsd: row.entrySizeUsd,
          pnlUsd: row.pnlUsd,
          pnlPct: row.pnlPct,
          holdMs
        }),
        traderHandle: CURRENT_USER_HANDLE,
        traderAvatar: resolveProfileAvatar(CURRENT_USER_HANDLE)
      },
      timestamp: Date.now()
    })
    playSfx('shill')
    closeAttach()
  }

  const sharePhoto = (file: File) => {
    if (!file.type.startsWith('image/')) return
    const reader = new FileReader()
    reader.onload = () => {
      const imageUrl = typeof reader.result === 'string' ? reader.result : ''
      if (!imageUrl) return
      appendMessage({
        id: `m-photo-${Date.now()}`,
        chatId: activeChat.id,
        author: 'me',
        authorLabel: isGroupChat ? 'You' : undefined,
        type: 'image',
        imageUrl,
        timestamp: Date.now()
      })
    }
    reader.readAsDataURL(file)
    closeAttach()
  }

  const submitAddFriend = () => {
    const handle = addFriendHandle.trim()
    if (!handle) return
    const newChatId = onAddFriend?.(handle) ?? addDmChat(handle)
    if (newChatId) {
      playSfx('friendRequest')
      setActiveChatId(newChatId)
      setMobileChatOpen(true)
    }
    setAddFriendHandle('')
    setAddFriendOpen(false)
  }

  const resolveAuthorAvatar = (msg: Message) => {
    if (msg.author === 'me') return resolveProfileAvatar('You', SOCIAL_AUTHOR_AVATARS.You)
    if (msg.authorLabel) return resolveProfileAvatar(msg.authorLabel, SOCIAL_AUTHOR_AVATARS[msg.authorLabel])
    if (activeChat.kind === 'dm' && activeChat.avatar) return normalizeAvatarUrl(activeChat.avatar)
    return activeChat.members?.[0] ? normalizeAvatarUrl(activeChat.members[0]) : DEFAULT_AVATAR
  }

  const renderChatAvatar = (chat: Chat) => {
    if (chat.kind === 'system') {
      return (
        <div className={`socials-system-icon socials-system-icon--${chat.systemIcon ?? 'news'}`}>
          {chat.systemIcon === 'alerts' ? <Bell size={22} strokeWidth={2} /> : <Newspaper size={22} strokeWidth={2} />}
        </div>
      )
    }
    if (chat.kind === 'group') {
      return (
        <div className="socials-avatar-presentoir">
          {chat.members?.slice(0, 3).map((member, index) => (
            <img key={index} src={normalizeAvatarUrl(member)} alt="" className="presentoir-img" onError={onAvatarError} />
          ))}
        </div>
      )
    }
    if (chat.avatar) {
      return <img src={normalizeAvatarUrl(chat.avatar)} alt="" className="socials-chat-img" onError={onAvatarError} />
    }
    return chat.title.slice(0, 1).toUpperCase()
  }

  if (!activeChat) {
    return (
      <div className="socials-shell socials-shell--empty">
        <div className="socials-left-head">
          <span className="socials-sidebar-title">SOCIALS</span>
        </div>
        <p className="socials-empty-copy">No conversations yet.</p>
      </div>
    )
  }

  return (
    <div className="socials-shell">
      {pnlPlayback ? (
        <PnlCelebrationOverlay
          row={pnlPlayback.row}
          place={2}
          hideNav
          trader={{ handle: pnlPlayback.handle, avatarUrl: pnlPlayback.avatarUrl }}
          onClose={() => setPnlPlayback(null)}
        />
      ) : null}
      {addFriendOpen && (
        <div className="socials-modal-backdrop" role="presentation" onClick={() => setAddFriendOpen(false)}>
          <div
            className="socials-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Add friendski"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="socials-modal-head">
              <div className="socials-modal-title">Add friendski</div>
              <button type="button" className="socials-modal-close" onClick={() => setAddFriendOpen(false)} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="socials-modal-body">
              <div className="socials-modal-row">
                <input
                  value={addFriendHandle}
                  onChange={(e) => setAddFriendHandle(e.target.value)}
                  placeholder="@username"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') submitAddFriend()
                  }}
                />
              </div>
              <div className="socials-modal-actions">
                <button type="button" className="socials-modal-btn ghost" onClick={() => setAddFriendOpen(false)}>
                  Cancel
                </button>
                <button type="button" className="socials-modal-btn primary" onClick={submitAddFriend}>
                  Add
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {groupInfoOpen && activeChat.kind === 'group' && (
        <div className="socials-modal-backdrop" role="presentation" onClick={() => setGroupInfoOpen(false)}>
          <div
            className="socials-modal socials-group-info"
            role="dialog"
            aria-modal="true"
            aria-label={`${activeChat.title} group info`}
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" className="socials-modal-close socials-group-info-close" onClick={() => setGroupInfoOpen(false)} aria-label="Close">
              <X size={18} />
            </button>
            <div className="socials-group-info-body">
              <div className="socials-group-info-hero">
                <div className="socials-group-info-hero-avatar">{renderChatAvatar(activeChat)}</div>
                <div className="socials-group-info-hero-copy">
                  <div className="socials-group-info-name">
                    {activeChat.title}
                  </div>
                  <div className="socials-group-info-count">
                    {groupMembers.length} member{groupMembers.length === 1 ? '' : 's'}
                    {groupMuted ? ' · muted' : ''}
                  </div>
                </div>
              </div>

              <div className="socials-group-info-actions" role="group" aria-label="Group settings">
                <button
                  type="button"
                  className={`socials-group-info-action${groupMuted ? ' is-on' : ''}`}
                  onClick={() =>
                    setMutedChats((prev) => ({ ...prev, [activeChat.id]: !prev[activeChat.id] }))
                  }
                >
                  {groupMuted ? <BellOff size={16} /> : <Bell size={16} />}
                  <span>{groupMuted ? 'Unmute' : 'Mute'}</span>
                </button>
                <button
                  type="button"
                  className="socials-group-info-action"
                  onClick={() => {
                    void navigator.clipboard?.writeText(`https://betski.app/g/${activeChat.id}`)
                  }}
                >
                  <Link2 size={16} />
                  <span>Invite</span>
                </button>
                <button
                  type="button"
                  className="socials-group-info-action is-danger"
                  onClick={() => {
                    setGroupInfoOpen(false)
                    setMobileChatOpen(false)
                  }}
                >
                  <LogOut size={16} />
                  <span>Leave</span>
                </button>
              </div>

              <div className="socials-group-info-members">
                <div className="socials-group-info-members-head">
                  <Users size={13} />
                  <span>
                    {groupMembers.length} member{groupMembers.length === 1 ? '' : 's'}
                  </span>
                </div>
                <ul className="socials-group-member-list">
                  {groupMembers.map((member) => (
                    <li key={member.handle}>
                      <button
                        type="button"
                        className="socials-group-member"
                        onClick={() => openMemberProfile(member.handle)}
                      >
                        <img
                          src={member.avatar}
                          alt=""
                          className="socials-group-member-avatar"
                          onError={onAvatarError}
                        />
                        <span className="socials-group-member-copy">
                          <span className="socials-group-member-name">
                            {member.displayName}
                            {member.isSelf ? <span className="socials-group-member-you">you</span> : null}
                          </span>
                          <span className="socials-group-member-handle">@{member.handle}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {attachPicker && (
        <div className="socials-modal-backdrop" role="presentation" onClick={closeAttach}>
          <div
            className="socials-modal socials-attach-picker"
            role="dialog"
            aria-modal="true"
            aria-label={
              attachPicker === 'friends'
                ? 'Share a friend'
                : attachPicker === 'bets'
                  ? 'Share an open bet'
                  : 'Share a closed trade'
            }
            onClick={(e) => e.stopPropagation()}
          >
            <div className="socials-modal-head">
              <div className="socials-modal-title">
                {attachPicker === 'friends'
                  ? 'Friends'
                  : attachPicker === 'bets'
                    ? 'Open bets'
                    : 'Closed trades'}
              </div>
              <button type="button" className="socials-modal-close" onClick={closeAttach} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="socials-attach-list">
              {attachPicker === 'friends' &&
                (friendsToShare.length === 0 ? (
                  <p className="socials-attach-empty">No friends to share yet.</p>
                ) : (
                  friendsToShare.map((friend) => (
                    <button
                      key={friend.handle}
                      type="button"
                      className="socials-attach-row socials-attach-row--friend"
                      onClick={() => shareFriend(friend)}
                    >
                      <img
                        src={resolveProfileAvatar(friend.handle, friend.avatar)}
                        alt=""
                        className="socials-attach-avatar"
                        onError={onAvatarError}
                      />
                      <span className="socials-attach-copy">
                        <span className="socials-attach-name">@{friend.handle}</span>
                        <span className="socials-attach-meta">{friend.displayName}</span>
                      </span>
                    </button>
                  ))
                ))}
              {attachPicker === 'bets' &&
                (myOpenBets.length === 0 ? (
                  <p className="socials-attach-empty">No open bets to share yet.</p>
                ) : (
                  myOpenBets.map((bet) => (
                    <button
                      key={bet.id}
                      type="button"
                      className="socials-attach-row socials-attach-row--bet"
                      onClick={() => shareOpenBet(bet)}
                    >
                      <span className="socials-attach-copy">
                        <span className="socials-attach-name">{bet.marketName}</span>
                        <span className="socials-attach-meta">${Math.round(bet.heldUsd)} open</span>
                      </span>
                      <span className={`socials-attach-side ${bet.side === 'YES' ? 'is-yes' : 'is-no'}`}>
                        {bet.side}
                      </span>
                      <span className={`socials-attach-stat ${bet.pnlPct >= 0 ? 'is-pos' : 'is-neg'}`}>
                        {bet.pnlPct >= 0 ? '+' : ''}
                        {bet.pnlPct.toFixed(1)}%
                      </span>
                    </button>
                  ))
                ))}
              {attachPicker === 'pnls' &&
                (pnlRows.length === 0 ? (
                  <p className="socials-attach-empty">No closed trades to share yet.</p>
                ) : (
                  pnlRows.map((row) => (
                    <button
                      key={row.id}
                      type="button"
                      className="socials-attach-row socials-attach-row--bet"
                      onClick={() => sharePnl(row)}
                    >
                      <span className="socials-attach-copy">
                        <span className="socials-attach-name">{row.market}</span>
                        <span className="socials-attach-meta">Closed</span>
                      </span>
                      <span className={`socials-attach-side ${row.outcome === 'YES' ? 'is-yes' : 'is-no'}`}>
                        {row.outcome}
                      </span>
                      <span className={`socials-attach-stat ${row.pnlUsd >= 0 ? 'is-pos' : 'is-neg'}`}>
                        {row.pnlUsd >= 0 ? '+' : '-'}${Math.abs(Math.round(row.pnlUsd))}
                      </span>
                    </button>
                  ))
                ))}
            </div>
          </div>
        </div>
      )}

      <div className={`socials-body${mobileChatOpen ? ' show-chat' : ''}`}>
        <div className="socials-left">
          <div className="socials-left-head">
            <span className="socials-sidebar-title">SOCIALS</span>
            <button
              type="button"
              className="socials-header-btn"
              onClick={() => {
                setAddFriendOpen(true)
              }}
              aria-label="Add friendski"
              title="Add friendski"
            >
              <UserPlus size={16} />
            </button>
          </div>

          <div className="socials-search">
            <Search size={15} />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search conversations" />
          </div>

          <div className="socials-filters" role="tablist" aria-label="Conversation filters">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={chatFilter === tab.key}
                className={`socials-filter${chatFilter === tab.key ? ' is-active' : ''}`}
                onClick={() => setChatFilter(tab.key)}
              >
                {tab.label}
                {tab.key === 'dms' && dmUnreadCount > 0 && (
                  <span className="socials-filter-badge">{dmUnreadCount}</span>
                )}
              </button>
            ))}
          </div>

          <div className="socials-chats">
            {filteredChats.map((chat) => (
              <button
                key={chat.id}
                type="button"
                className={`socials-chat ${chat.id === activeChat.id ? 'active' : ''}`}
                onClick={() => {
                  setActiveChatId(chat.id)
                  setMobileChatOpen(true)
                }}
              >
                <div className={`socials-chat-avatar ${chat.kind !== 'system' ? 'has-image' : ''}`}>
                  {renderChatAvatar(chat)}
                  {chat.online && chat.kind === 'dm' && <span className="socials-online-dot" aria-hidden="true" />}
                </div>
                <div className="socials-chat-meta">
                  <div className="socials-chat-row">
                    <span className="socials-chat-title">{chat.title}</span>
                  </div>
                  <div className="socials-chat-subtitle">{chat.subtitle}</div>
                </div>
                <div className="socials-chat-trailing">
                  <span className="socials-chat-time">{formatChatTime(chat.lastMessageAt)}</span>
                  {chat.unreadCount > 0 && (
                    <span className="socials-chat-unread">{chat.unreadCount}</span>
                  )}
                </div>
              </button>
            ))}
          </div>

          <div className="socials-snapshot">
            <div className="socials-snapshot-title">MARKET OVERVIEW</div>
            <div className="socials-snapshot-grid">
              {MARKET_OVERVIEW.map((item) => (
                <div key={item.label} className="socials-snapshot-item">
                  <span className="socials-snapshot-label">{item.label}</span>
                  <span className="socials-snapshot-value">{item.value}</span>
                  <span className="socials-snapshot-delta">{item.delta}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="socials-right">
          <div className="socials-chat-header">
            <button
              type="button"
              className="betski-back socials-chat-back"
              onClick={() => setMobileChatOpen(false)}
              aria-label="Back to chats"
            >
              <ArrowLeft size={20} strokeWidth={2} />
            </button>

            <button
              type="button"
              className={`socials-chat-header-main${activeChat.kind === 'system' ? '' : ' is-clickable'}`}
              disabled={activeChat.kind === 'system'}
              onClick={() => {
                if (activeChat.kind === 'dm') onViewProfile?.(normalizeChatHandle(activeChat.title))
                if (activeChat.kind === 'group') setGroupInfoOpen(true)
              }}
            >
              <div className="socials-chat-header-avatar">
                {renderChatAvatar(activeChat)}
              </div>
              <div className="socials-chat-header-copy">
                <div className="socials-chat-header-title-row">
                  <span className="socials-chat-header-title">{activeChat.title}</span>
                  {activeChat.kind !== 'group' && activeChat.verified && (
                    <BadgeCheck size={14} className="socials-verified-badge" aria-label="Verified" />
                  )}
                </div>
                <div className="socials-chat-header-subtitle">
                  {isSystemChat
                    ? activeChat.systemIcon === 'alerts'
                      ? 'Resolution and price alerts'
                      : 'Virality and market headlines'
                    : isGroupChat
                      ? `${groupMembers.length} member${groupMembers.length === 1 ? '' : 's'}${groupMuted ? ' · muted' : ''}`
                      : `${activeChat.online ? 'Active now' : 'Offline'} • Last seen 2m ago`}
                </div>
              </div>
            </button>

            <div className="socials-chat-header-actions">
              <button type="button" className="socials-icon-btn" aria-label="Favorite">
                <Star size={16} />
              </button>
              <button type="button" className="socials-icon-btn" aria-label="Share">
                <Share2 size={16} />
              </button>
              <button
                type="button"
                className="socials-icon-btn"
                aria-label={isGroupChat ? 'Group info' : 'More'}
                onClick={() => {
                  if (isGroupChat) setGroupInfoOpen(true)
                }}
              >
                <MoreHorizontal size={16} />
              </button>
            </div>
          </div>

          <div className="socials-conversation">
            {showCatchUp && (
              <div className={`socials-catchup${tradeContextOpen ? ' is-open' : ''}`}>
                <button
                  type="button"
                  className="socials-catchup-toggle"
                  onClick={() => setTradeContextOpen((open) => !open)}
                  aria-expanded={tradeContextOpen}
                  aria-label={tradeContextOpen ? 'Hide catch up' : 'Show catch up'}
                >
                  <span className="socials-catchup-toggle-main">
                    <BarChart3 size={14} />
                    <span className="socials-catchup-toggle-label">Catch up</span>
                    {!tradeContextOpen && chatCatchUp.hasContent && (
                      <span className="socials-catchup-toggle-summary">{catchUpSummary}</span>
                    )}
                  </span>
                  <ChevronDown
                    size={16}
                    className={`socials-catchup-chevron${tradeContextOpen ? ' is-open' : ''}`}
                    aria-hidden
                  />
                </button>

                {tradeContextOpen && (
                  <div className="socials-catchup-body">
                    {chatCatchUp.hasContent ? (
                      <>
                        {chatCatchUp.markets.length > 0 && (
                          <section className="socials-catchup-section">
                            <h4 className="socials-catchup-section-title">Markets & articles</h4>
                            <ul className="socials-catchup-list">
                              {chatCatchUp.markets.map((item) => (
                                <li key={item.id}>
                                  <button
                                    type="button"
                                    className="socials-catchup-item"
                                    onClick={() => item.marketId && onOpenMarket?.(item.marketId)}
                                    disabled={!item.marketId}
                                  >
                                    <span className="socials-catchup-item-title">{item.title}</span>
                                    <span className="socials-catchup-item-meta">
                                      {item.sharedBy}
                                      {item.yesOdds !== undefined ? ` · ${item.yesOdds.toFixed(1)}¢ YES` : ''}
                                    </span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </section>
                        )}
                        {chatCatchUp.calls.length > 0 && (
                          <section className="socials-catchup-section">
                            <h4 className="socials-catchup-section-title">Latest calls</h4>
                            <ul className="socials-catchup-list">
                              {chatCatchUp.calls.map((item) => (
                                <li key={item.id}>
                                  <button
                                    type="button"
                                    className="socials-catchup-item"
                                    onClick={() => item.marketId && onOpenMarket?.(item.marketId)}
                                    disabled={!item.marketId}
                                  >
                                    <span className="socials-catchup-item-title">{item.label}</span>
                                    <span className="socials-catchup-item-meta">
                                      {item.handle}
                                      {item.pnlUsd !== undefined
                                        ? ` · +$${Math.round(item.pnlUsd)} ${item.side ?? ''}`.trim()
                                        : ''}
                                    </span>
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </section>
                        )}
                      </>
                    ) : (
                      <p className="socials-catchup-empty">
                        No markets or calls shared yet — expand when you need a quick recap.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {isSystemChat ? (
              <div className="socials-messages socials-messages--feed">
                {feedItems.length === 0 ? (
                  <p className="socials-feed-empty">
                    {activeFeedCategory === 'watchlist'
                      ? 'No watchlist alerts yet.'
                      : 'No headlines in the news flow yet.'}
                  </p>
                ) : (
                  feedItems.map((item) => {
                    const marketId = notificationMarketId(item)
                    const live = marketId ? resolveMarketShareData(marketId) : null
                    return (
                      <article
                        key={item.id}
                        className={`socials-feed-card${activeFeedCategory === 'watchlist' ? ' is-alert' : ''}`}
                      >
                        <div className="socials-feed-card-head">
                          <span className="socials-feed-kicker">{item.title}</span>
                          <time className="socials-feed-time">{formatChatTime(item.createdAt)}</time>
                        </div>
                        <p className="socials-feed-body">{item.body}</p>
                        {live ? (
                          <div className="socials-embed">
                            <MarketShareCard
                              thumbnailVideoUrl={live.thumbnailVideoUrl}
                              thumbnailFallbackSrc={live.thumbnailFallbackSrc}
                              thumbnailUrls={live.thumbnailUrls}
                              title={live.title}
                              yesOdds={live.yesOdds}
                              chart={live.chart}
                              priceChange={live.priceChange}
                              volume24h={live.volume24h}
                              holders={live.holders}
                              winRate={live.winRate}
                              onViewMarket={() => onOpenMarket?.(live.marketId)}
                            />
                          </div>
                        ) : null}
                      </article>
                    )
                  })
                )}
              </div>
            ) : (
            <div className="socials-messages">
              {activeMessages.map((msg, index) => {
                const marketView =
                  msg.type === 'market' && msg.market
                    ? resolveMessageMarket(msg.market, shareMarket)
                    : null
                const sharedMarketId =
                  msg.type === 'market' && marketView
                    ? resolveShareMarketId({
                        marketId: marketView.marketId ?? msg.market?.marketId,
                        videoId: marketView.videoId ?? msg.market?.videoId,
                        title: marketView.title ?? msg.market?.title
                      })
                    : msg.type === 'trade'
                      ? resolveShareMarketId({
                          marketId: msg.trade?.marketId,
                          title: msg.trade?.title
                        })
                      : undefined

                const prev = activeMessages[index - 1]
                const next = activeMessages[index + 1]
                const groupKey = messageGroupKey(msg)
                const firstOfGroup = !prev || messageGroupKey(prev) !== groupKey
                const lastOfGroup = !next || messageGroupKey(next) !== groupKey
                const isMe = msg.author === 'me'
                const showAuthor = isGroupChat && !!msg.authorLabel && !isMe && firstOfGroup
                const timeLabel = formatChatTime(msg.timestamp)

                return (
                <div
                  key={msg.id}
                  className={[
                    'socials-message',
                    isMe ? 'me' : 'other',
                    firstOfGroup ? 'is-group-start' : '',
                    lastOfGroup ? 'is-group-end' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {!isMe &&
                    (lastOfGroup ? (
                      <button
                        type="button"
                        className="socials-msg-avatar-btn"
                        onClick={() => {
                          if (msg.authorLabel) openMemberProfile(msg.authorLabel)
                          else if (activeChat.kind === 'dm') openMemberProfile(activeChat.title)
                        }}
                        aria-label={
                          msg.authorLabel
                            ? `View @${profileHandleFromLabel(msg.authorLabel)}`
                            : 'View profile'
                        }
                      >
                        <img src={resolveAuthorAvatar(msg)} alt="" className="socials-msg-avatar" onError={onAvatarError} />
                      </button>
                    ) : (
                      <span className="socials-msg-avatar-spacer" aria-hidden="true" />
                    ))}
                  <div className="socials-message-stack">
                    {showAuthor && (
                      <button
                        type="button"
                        className="socials-author other"
                        style={{ color: authorColor(msg.authorLabel as string) }}
                        onClick={() => openMemberProfile(msg.authorLabel)}
                      >
                        {msg.authorLabel}
                      </button>
                    )}
                    {msg.type === 'text' ? (
                      <div className="socials-bubble">
                        <span className="socials-bubble-text">{renderMessageText(msg.text ?? '')}</span>
                        <span className="socials-bubble-time">{timeLabel}</span>
                      </div>
                    ) : msg.type === 'market' && marketView ? (
                      <div className="socials-embed">
                        <MarketShareCard
                          thumbnailVideoUrl={marketView.thumbnailVideoUrl}
                          thumbnailFallbackSrc={marketView.thumbnailFallbackSrc}
                          thumbnailUrls={marketView.thumbnailUrls}
                          title={marketView.title || 'Market'}
                          yesOdds={marketView.yesOdds ?? 50}
                          chart={marketView.chart ?? []}
                          priceChange={marketView.priceChange}
                          volume24h={marketView.volume24h}
                          holders={marketView.holders}
                          winRate={marketView.winRate}
                          onViewMarket={() => {
                            if (sharedMarketId) onOpenMarket?.(sharedMarketId)
                          }}
                        />
                      </div>
                    ) : msg.type === 'trade' && msg.trade ? (
                      <div className="socials-embed">
                        <PnlStoryCard
                          trade={msg.trade}
                          traderHandle={
                            msg.trade.traderHandle ??
                            (isMe ? CURRENT_USER_HANDLE : msg.authorLabel ?? 'trader')
                          }
                          traderAvatar={msg.trade.traderAvatar ?? resolveAuthorAvatar(msg)}
                          onOpen={() => {
                            setPnlPlayback({
                              row: tradeToHighlightRow(msg.trade!),
                              handle:
                                msg.trade!.traderHandle ??
                                (isMe ? CURRENT_USER_HANDLE : msg.authorLabel ?? 'trader'),
                              avatarUrl: msg.trade!.traderAvatar ?? resolveAuthorAvatar(msg)
                            })
                          }}
                        />
                      </div>
                    ) : msg.type === 'image' && msg.imageUrl ? (
                      <div className="socials-photo">
                        <img src={msg.imageUrl} alt="" />
                        <span className="socials-bubble-time">{timeLabel}</span>
                      </div>
                    ) : msg.type === 'contact' && msg.contact ? (
                      <button
                        type="button"
                        className="socials-contact-card"
                        onClick={() => onViewProfile?.(msg.contact!.handle)}
                      >
                        <img
                          src={resolveProfileAvatar(msg.contact.handle, msg.contact.avatar)}
                          alt=""
                          className="socials-contact-avatar"
                          onError={onAvatarError}
                        />
                        <span className="socials-contact-copy">
                          <span className="socials-contact-handle">@{msg.contact.handle}</span>
                          <span className="socials-contact-meta">
                            {msg.contact.displayName ?? 'Friendski'}
                          </span>
                        </span>
                        <span className="socials-bubble-time">{timeLabel}</span>
                      </button>
                    ) : null}
                  </div>
                  {isMe &&
                    (lastOfGroup ? (
                      <button
                        type="button"
                        className="socials-msg-avatar-btn"
                        onClick={() => openMemberProfile(CURRENT_USER_HANDLE)}
                        aria-label="View your profile"
                      >
                        <img src={resolveProfileAvatar('You', SOCIAL_AUTHOR_AVATARS.You)} alt="" className="socials-msg-avatar" onError={onAvatarError} />
                      </button>
                    ) : (
                      <span className="socials-msg-avatar-spacer" aria-hidden="true" />
                    ))}
                </div>
                )
              })}
            </div>
            )}
          </div>

          {!isSystemChat && (
          <div className="socials-compose" ref={composeRef}>
            <button
              type="button"
              className={`socials-compose-add${attachMenuOpen ? ' is-open' : ''}`}
              aria-label="Share friends, bets, PnLs, or photos"
              aria-expanded={attachMenuOpen}
              aria-haspopup="menu"
              onClick={() => {
                setAttachPicker(null)
                setAttachMenuOpen((open) => !open)
              }}
            >
              <Plus size={18} />
            </button>
            {attachMenuOpen && (
              <div className="socials-attach-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="socials-attach-item"
                  onClick={() => {
                    setAttachMenuOpen(false)
                    setAttachPicker('friends')
                  }}
                >
                  <Users size={16} />
                  <span>Friends</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="socials-attach-item"
                  onClick={() => {
                    setAttachMenuOpen(false)
                    setAttachPicker('bets')
                  }}
                >
                  <Coins size={16} />
                  <span>Bets</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="socials-attach-item"
                  onClick={() => {
                    setAttachMenuOpen(false)
                    setAttachPicker('pnls')
                  }}
                >
                  <span className="socials-attach-pnl-icon" aria-hidden>
                    +$
                  </span>
                  <span>PnLs</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="socials-attach-item"
                  onClick={() => photoInputRef.current?.click()}
                >
                  <Image size={16} />
                  <span>Photos</span>
                </button>
              </div>
            )}
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) sharePhoto(file)
              }}
            />
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Type a message..."
              onKeyDown={(e) => {
                if (e.key === 'Enter') sendMessage()
              }}
            />
            <button
              type="button"
              onClick={() => sendMessage()}
              className="socials-send"
              aria-label="Send"
              disabled={!draft.trim()}
            >
              <Send size={16} />
            </button>
          </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default SocialsPanel
