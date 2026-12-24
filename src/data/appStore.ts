import { playSfx } from '../audio/sfx'
import { mulberry32 } from '../utils/random'
import { emitWagerFillNotification } from '../utils/notificationEmitter'
import { PROFILE_SEEDS, TREND_MARKETS } from './profileRegistry'
import { remapRetiredHandle } from './retiredHandles'
import { tradeRecordsToProfileTrades } from '../utils/tradeHistory'
import { resolveProfileAvatar } from '../utils/avatarUrl'

export type MarketId = string

export type TradeSide = 'YES' | 'NO'
export type PositionSide = 'long' | 'short'

export type Position = {
  marketId: MarketId
  marketName: string
  side: PositionSide
  shares: number
  avgEntry: number
}

export type TradeRecord = {
  id: string
  marketId: MarketId
  marketName: string
  side: PositionSide
  action: 'buy' | 'sell'
  outcome: TradeSide
  price: number
  usdAmount: number
  sharesAmount: number
  timestamp: number
  source: 'main' | 'discovery' | 'wager'
}

export type FriendPosition = {
  id: string
  marketId: MarketId
  marketName: string
  side: TradeSide
  fillPrice: number
  heldUsd: number
  pnlPct: number
}

export type FriendTrade = {
  id: string
  timestamp: string
  timestampMs: number
  market: string
  side: 'buy' | 'sell'
  price: number
  sizeUsd: number
  pnlUsd: number
  pairId: string
  outcome: TradeSide
}

export type UserProfile = {
  handle: string
  displayName: string
  avatar: string
  followers: number
  following: number
  markets: number
  positions: FriendPosition[]
  trades: FriendTrade[]
}

export type AppState = {
  version: 3
  wallet: { balanceUsd: number }
  positions: Record<MarketId, Position>
  trades: TradeRecord[]
  users: Record<string, UserProfile>
  ui: {
    selectedMarketId: MarketId | null
    viewingProfileHandle: string | null
  }
}

const STORAGE_KEY = 'betski-app-state-v3-highlight-swings-2026-08-04'
const LEGACY_STORAGE_KEY = 'betski-app-state-v2-profiles-2026-06-29'
const CURRENT_USER = 'BenBetski'

const WAGER_MARKETS = [
  'Doomsday going 3x more viral before EOW ?'
]

const RETIRED_WAGER_NAMES = new Set([
  'Blue Bands / Larp going 3x more viral in 2 months ?',
  'Merlin the Duck 5x more viral before end of World Cup ?',
  'Toy Story 10x more viral before EOM ?'
])

const scrubMarketLabel = (name: string) =>
  RETIRED_WAGER_NAMES.has(name) ? WAGER_MARKETS[WAGER_MARKETS.length - 1] : name

/** Every third seed pair is a wager. PnL stays on the pair; only the market changes. */
const marketForSeedIndex = (i: number, poolMarkets: string[]) =>
  i % 3 === 0
    ? WAGER_MARKETS[Math.floor(i / 3) % WAGER_MARKETS.length]
    : poolMarkets[i % poolMarkets.length]

/**
 * Older friend tapes are pool names only. Relabel the same pairs so pool and
 * wagering both have a line, without touching sizes or PnL.
 */
const splitPoolOnlyTrades = (trades: FriendTrade[]): FriendTrade[] => {
  if (trades.length === 0) return trades
  const wagerNames = new Set(WAGER_MARKETS)
  if (trades.some((t) => wagerNames.has(t.market))) return trades
  const pairOrder: string[] = []
  for (const t of trades) {
    if (!pairOrder.includes(t.pairId)) pairOrder.push(t.pairId)
  }
  const marketForPair = new Map<string, string>()
  pairOrder.forEach((pairId, idx) => {
    const seedIndex = pairOrder.length === 15 ? 14 - idx : idx
    marketForPair.set(pairId, marketForSeedIndex(seedIndex, TREND_MARKETS))
  })
  return trades.map((t) => ({ ...t, market: marketForPair.get(t.pairId) ?? t.market }))
}

const seedFriendTrades = (handle: string, markets: string[]): FriendTrade[] => {
  const rng = mulberry32(handle.split('').reduce((h, c) => h + c.charCodeAt(0), 0))
  const now = Date.now()
  const DAY_MS = 24 * 60 * 60 * 1000
  const HOUR_MS = 60 * 60 * 1000
  const fmt = (d: Date) =>
    d.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })

  const out: FriendTrade[] = []
  let price = 0.3 + rng() * 0.4
  for (let i = 14; i >= 0; i--) {
    const buyMs = now - i * DAY_MS - 3 * HOUR_MS
    const sellMs = now - i * DAY_MS - 1 * HOUR_MS
    const buyPrice = Math.max(0.1, Math.min(0.78, price))
    const buySizeUsd = 600 + rng() * 4200
    const shares = buySizeUsd / buyPrice
    // Bigger entry→exit swings so highlight charts read as clear wins/losses (not flat).
    const win = rng() > 0.28
    const move = win ? 0.12 + rng() * 0.28 : -(0.08 + rng() * 0.18)
    const sellPrice = Math.max(0.08, Math.min(0.92, buyPrice + move))
    const sellSizeUsd = shares * sellPrice
    const pairId = `${handle}-pair-${i}`
    const outcome: TradeSide = rng() > 0.5 ? 'YES' : 'NO'
    const market = marketForSeedIndex(i, markets)
    out.push(
      {
        id: `${handle}-sell-${i}`,
        timestamp: fmt(new Date(sellMs)),
        timestampMs: sellMs,
        market,
        side: 'sell',
        price: Number(sellPrice.toFixed(3)),
        sizeUsd: Number(sellSizeUsd.toFixed(0)),
        pnlUsd: Number((sellSizeUsd - buySizeUsd).toFixed(0)),
        pairId,
        outcome
      },
      {
        id: `${handle}-buy-${i}`,
        timestamp: fmt(new Date(buyMs)),
        timestampMs: buyMs,
        market,
        side: 'buy',
        price: Number(buyPrice.toFixed(3)),
        sizeUsd: Number(buySizeUsd.toFixed(0)),
        pnlUsd: 0,
        pairId,
        outcome
      }
    )
    price = Math.max(0.12, Math.min(0.78, sellPrice + (rng() - 0.5) * 0.05))
  }
  return out
}

const seedFriendPositions = (handle: string, markets: string[]): FriendPosition[] =>
  Array.from({ length: 4 }, (_, i) => {
    const side: TradeSide = i % 2 === 0 ? 'YES' : 'NO'
    const fill = 0.25 + i * 0.08
    const heldUsd = 200 + i * 120
    const pnlPct = side === 'YES' ? 8 + i * 3 : -(5 + i * 2)
    return {
      id: `${handle}-pos-${i}`,
      marketId: i % 2 === 0 ? `batch-${(i % 5) + 1}` : `wager-${(i % 4) + 1}`,
      marketName: markets[i % markets.length],
      side,
      fillPrice: Number(fill.toFixed(3)),
      heldUsd,
      pnlPct
    }
  })

export const seedAppState = (): AppState => {
  const users: Record<string, UserProfile> = {}
  for (const f of PROFILE_SEEDS) {
    users[f.handle] = {
      handle: f.handle,
      displayName: f.displayName,
      avatar: f.avatar,
      followers: f.followers,
      following: f.following,
      markets: f.markets,
      positions: f.handle === CURRENT_USER ? [] : seedFriendPositions(f.handle, TREND_MARKETS),
      trades: f.handle === CURRENT_USER ? [] : seedFriendTrades(f.handle, TREND_MARKETS)
    }
  }
  return {
    version: 3,
    wallet: { balanceUsd: 13501 },
    positions: {},
    trades: [],
    users,
    ui: {
      selectedMarketId: 'batch-1',
      viewingProfileHandle: null
    }
  }
}

const syncCurrentUserProfile = (state: AppState): AppState => {
  const profileTrades = tradeRecordsToProfileTrades(state.trades, (id) => ({
    name: state.positions[id]?.marketName ?? state.trades.find((t) => t.marketId === id)?.marketName
  }))
  const friendTrades: FriendTrade[] = profileTrades.map((t) => ({
    id: t.id,
    timestamp: t.timestamp,
    timestampMs: t.timestampMs,
    market: t.market,
    side: t.side,
    price: t.price,
    sizeUsd: t.sizeUsd,
    pnlUsd: t.pnlUsd,
    pairId: t.pairId,
    outcome: t.outcome
  }))

  const friendPositions: FriendPosition[] = Object.values(state.positions).map((pos) => ({
    id: `self-pos-${pos.marketId}`,
    marketId: pos.marketId,
    marketName: pos.marketName,
    side: pos.side === 'long' ? 'YES' : 'NO',
    fillPrice: pos.avgEntry,
    heldUsd: Number((pos.shares * pos.avgEntry).toFixed(0)),
    pnlPct: 0
  }))

  const base = state.users[CURRENT_USER] ?? seedAppState().users[CURRENT_USER]
  return {
    ...state,
    users: {
      ...state.users,
      [CURRENT_USER]: {
        ...base,
        avatar: resolveProfileAvatar(CURRENT_USER, base.avatar),
        positions: friendPositions,
        trades: friendTrades,
        markets: Math.max(base.markets, new Set(state.trades.map((t) => t.marketId)).size)
      }
    }
  }
}

type Listener = () => void
const listeners = new Set<Listener>()

const notify = () => listeners.forEach((fn) => fn())

let cachedState: AppState | null = null

const readLegacyState = (): Partial<AppState> | null => {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY)
    if (!raw) return null
    return JSON.parse(raw) as Partial<AppState>
  } catch {
    return null
  }
}

const remapStoredUsers = (
  parsed: Record<string, UserProfile> | undefined
): Record<string, UserProfile> => {
  if (!parsed) return {}
  const users: Record<string, UserProfile> = {}
  for (const [key, user] of Object.entries(parsed)) {
    const handle = remapRetiredHandle(user.handle || key)
    const displayName = remapRetiredHandle(user.displayName || handle)
    users[handle] = {
      ...users[handle],
      ...user,
      handle,
      displayName
    }
  }
  return users
}

const mergeStoredUsers = (
  seeded: Record<string, UserProfile>,
  parsed: Record<string, UserProfile> | undefined
): Record<string, UserProfile> => {
  const stored = remapStoredUsers(parsed)
  const handles = new Set([...Object.keys(seeded), ...Object.keys(stored)])
  const users: Record<string, UserProfile> = {}

  for (const handle of handles) {
    const nextHandle = remapRetiredHandle(handle)
    const base = {
      ...seeded[nextHandle],
      ...seeded[handle],
      ...stored[nextHandle],
      ...stored[handle]
    }
    if (!base.handle && !seeded[nextHandle] && !stored[handle] && !stored[nextHandle]) continue
    const trades = (nextHandle === CURRENT_USER ? base.trades : splitPoolOnlyTrades(base.trades ?? [])).map(
      (trade) =>
        trade.market && RETIRED_WAGER_NAMES.has(trade.market) ? { ...trade, market: scrubMarketLabel(trade.market) } : trade
    )
    const positions = (base.positions ?? []).map((position) =>
      position.marketName && RETIRED_WAGER_NAMES.has(position.marketName)
        ? { ...position, marketName: scrubMarketLabel(position.marketName) }
        : position
    )
    users[nextHandle] = {
      ...users[nextHandle],
      ...base,
      handle: nextHandle,
      displayName: seeded[nextHandle]?.displayName ?? remapRetiredHandle(base.displayName || nextHandle),
      trades,
      positions,
      avatar: resolveProfileAvatar(nextHandle, seeded[nextHandle]?.avatar ?? base.avatar)
    }
  }

  return users
}

const hydrateFromStorage = (): AppState => {
  if (typeof window === 'undefined') return seedAppState()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const legacy = readLegacyState()
    if (!raw) {
      const seeded = seedAppState()
      const migrated: AppState = legacy
        ? {
            ...seeded,
            wallet: legacy.wallet ?? seeded.wallet,
            positions: legacy.positions ?? {},
            trades: legacy.trades ?? [],
            ui: { ...seeded.ui, ...legacy.ui }
          }
        : seeded
      const synced = syncCurrentUserProfile(migrated)
      localStorage.setItem(STORAGE_KEY, JSON.stringify(synced))
      return synced
    }
    const parsed = JSON.parse(raw) as AppState
    if (parsed?.version !== 3) {
      const seeded = seedAppState()
      return syncCurrentUserProfile({
        ...seeded,
        wallet: parsed.wallet ?? seeded.wallet,
        positions: parsed.positions ?? {},
        trades: parsed.trades ?? [],
        ui: { ...seeded.ui, ...parsed.ui }
      })
    }
    const seeded = seedAppState()
    const merged: AppState = {
      ...seeded,
      ...parsed,
      wallet: parsed.wallet ?? seeded.wallet,
      positions: Object.fromEntries(
        Object.entries(parsed.positions ?? {}).map(([id, position]) => [
          id,
          RETIRED_WAGER_NAMES.has(position.marketName)
            ? { ...position, marketName: scrubMarketLabel(position.marketName) }
            : position
        ])
      ),
      trades: (parsed.trades ?? []).map((trade) =>
        RETIRED_WAGER_NAMES.has(trade.marketName)
          ? { ...trade, marketName: scrubMarketLabel(trade.marketName) }
          : trade
      ),
      users: mergeStoredUsers(seeded.users, parsed.users),
      ui: { ...seeded.ui, ...parsed.ui }
    }
    const synced = syncCurrentUserProfile(merged)
    const storedHandles = Object.keys(parsed.users ?? {})
    const needsRewrite =
      storedHandles.some((handle) => remapRetiredHandle(handle) !== handle) ||
      JSON.stringify(parsed.users ?? {}).includes('betskuu.png') ||
      [...RETIRED_WAGER_NAMES].some((name) => raw.includes(name))
    if (needsRewrite) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(synced))
    }
    return synced
  } catch {
    return seedAppState()
  }
}

export const subscribeAppState = (listener: Listener): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const loadAppState = (): AppState => {
  if (!cachedState) {
    cachedState = hydrateFromStorage()
  }
  return cachedState
}

let persistTimer: number | null = null

const writeToStorage = (): void => {
  if (typeof window === 'undefined' || !cachedState) return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedState))
  } catch {
    /* Quota / private-mode failures must not break the session. */
  }
}

/**
 * Serializing the whole state tree and writing it is synchronous disk I/O, which
 * lands mid-animation on market hops. Throttle it so interaction frames stay clear;
 * `flushPersist` guarantees nothing is lost when the page goes away.
 */
const schedulePersist = (): void => {
  if (typeof window === 'undefined' || persistTimer != null) return
  persistTimer = window.setTimeout(() => {
    persistTimer = null
    writeToStorage()
  }, 300)
}

const flushPersist = (): void => {
  if (typeof window === 'undefined') return
  if (persistTimer != null) {
    window.clearTimeout(persistTimer)
    persistTimer = null
  }
  writeToStorage()
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushPersist)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flushPersist()
  })
}

export const saveAppState = (state: AppState): void => {
  if (typeof window === 'undefined') return
  cachedState = state
  schedulePersist()
  notify()
}

export const getAppState = (): AppState => loadAppState()

export const updateAppState = (updater: (prev: AppState) => AppState): AppState => {
  const next = syncCurrentUserProfile(updater(loadAppState()))
  saveAppState(next)
  return next
}

export const CURRENT_USER_HANDLE = CURRENT_USER

export type ExecuteTradeParams = {
  marketId: MarketId
  marketName: string
  side: PositionSide
  action: 'buy' | 'sell'
  usdAmount: number
  price: number
  source?: TradeRecord['source']
  /** Skip buy/sell fill SFX when the caller already played a fill sound. */
  skipFillSfx?: boolean
}

export const executeTrade = (params: ExecuteTradeParams): { ok: boolean; error?: string; tradeId?: string } => {
  const { marketId, marketName, side, action, usdAmount, price, source = 'main', skipFillSfx = false } = params
  if (usdAmount <= 0 || price <= 0) return { ok: false, error: 'Invalid amount' }

  const state = loadAppState()
  const sharesAmount = usdAmount / price
  const outcome: TradeSide = side === 'long' ? 'YES' : 'NO'
  const pos = state.positions[marketId]

  if (action === 'buy') {
    if (usdAmount > state.wallet.balanceUsd) return { ok: false, error: 'Insufficient balance' }
    const prevShares = pos?.shares ?? 0
    const prevAvg = pos?.avgEntry ?? price
    const newShares = prevShares + sharesAmount
    const newAvg = prevShares > 0 ? (prevAvg * prevShares + price * sharesAmount) / newShares : price
    const record: TradeRecord = {
      id: `trade-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      marketId,
      marketName,
      side,
      action,
      outcome,
      price,
      usdAmount,
      sharesAmount,
      timestamp: Date.now(),
      source
    }
    const next: AppState = syncCurrentUserProfile({
      ...state,
      wallet: { balanceUsd: state.wallet.balanceUsd - usdAmount },
      positions: {
        ...state.positions,
        [marketId]: { marketId, marketName, side, shares: newShares, avgEntry: newAvg }
      },
      trades: [record, ...state.trades]
    })
    saveAppState(next)
    if (!skipFillSfx) playSfx('buy')
    if (source === 'wager') {
      emitWagerFillNotification({
        wagerId: marketId,
        wagerName: marketName,
        side: outcome,
        usdAmount,
        price: price * 100
      })
    }
    return { ok: true, tradeId: record.id }
  }

  const held = pos?.shares ?? 0
  if (held <= 0) return { ok: false, error: 'No position' }
  const sellShares = Math.min(held, sharesAmount)
  const proceeds = sellShares * price
  const remaining = held - sellShares
  const nextPositions = { ...state.positions }
  if (remaining <= 0.0001) delete nextPositions[marketId]
  else nextPositions[marketId] = { ...pos!, shares: remaining }

  const record: TradeRecord = {
    id: `trade-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    marketId,
    marketName,
    side,
    action,
    outcome,
    price,
    usdAmount: proceeds,
    sharesAmount: sellShares,
    timestamp: Date.now(),
    source
  }
  const next: AppState = syncCurrentUserProfile({
    ...state,
    wallet: { balanceUsd: state.wallet.balanceUsd + proceeds },
    positions: nextPositions,
    trades: [record, ...state.trades]
  })
  saveAppState(next)
  const profitable =
    pos != null &&
    (side === 'long' ? price > pos.avgEntry : price < pos.avgEntry)
  if (remaining <= 0.0001 && profitable) playSfx('tpHit')
  else if (!skipFillSfx) playSfx('sell')
  return { ok: true, tradeId: record.id }
}

/** Close a resolved contract at 0 or 1. Unlike `executeTrade` sell, payout may be $0. */
export const settleResolvedPosition = (
  marketId: MarketId,
  exitPrice: number,
  opts?: { silent?: boolean }
): { ok: boolean; proceeds: number; error?: string } => {
  const state = loadAppState()
  const pos = state.positions[marketId]
  if (!pos || pos.shares <= 0) return { ok: false, proceeds: 0, error: 'No position' }
  const exit = Math.max(0, exitPrice)
  const proceeds = pos.shares * exit
  const outcome: TradeSide = pos.side === 'long' ? 'YES' : 'NO'
  const record: TradeRecord = {
    id: `trade-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    marketId,
    marketName: pos.marketName,
    side: pos.side,
    action: 'sell',
    outcome,
    price: exit,
    usdAmount: proceeds,
    sharesAmount: pos.shares,
    timestamp: Date.now(),
    source: 'main'
  }
  const nextPositions = { ...state.positions }
  delete nextPositions[marketId]
  saveAppState(
    syncCurrentUserProfile({
      ...state,
      wallet: { balanceUsd: state.wallet.balanceUsd + proceeds },
      positions: nextPositions,
      trades: [record, ...state.trades]
    })
  )
  if (!opts?.silent) {
    if (proceeds > 0) playSfx('tpHit')
    else playSfx('sell')
  }
  return { ok: true, proceeds }
}

export const creditWalletUsd = (usd: number): void => {
  if (!(usd > 0)) return
  updateAppState((state) => ({
    ...state,
    wallet: { balanceUsd: state.wallet.balanceUsd + usd }
  }))
}

/**
 * UI-only mutation. No trade or position data changed, so the current-user
 * profile re-derivation that `updateAppState` performs would be pure waste —
 * and this runs on every market hop.
 */
const updateUiState = (updater: (prev: AppState) => AppState): void => {
  saveAppState(updater(loadAppState()))
}

export const setSelectedMarketId = (marketId: MarketId | null): void => {
  updateUiState((s) => ({ ...s, ui: { ...s.ui, selectedMarketId: marketId } }))
}

export const setViewingProfileHandle = (handle: string | null): void => {
  updateUiState((s) => ({ ...s, ui: { ...s.ui, viewingProfileHandle: handle } }))
}

/** Prototype helper: wipe the signed-in user's open positions and buy/sell history. */
export const clearCurrentUserPositions = (): void => {
  updateAppState((state) => {
    const refundUsd = Object.values(state.positions).reduce(
      (sum, pos) => sum + pos.shares * pos.avgEntry,
      0
    )
    return {
      ...state,
      wallet: { balanceUsd: state.wallet.balanceUsd + refundUsd },
      positions: {},
      trades: []
    }
  })
}

export const getPositionForMarket = (marketId: MarketId): Position | undefined =>
  loadAppState().positions[marketId]

export const getWalletBalance = (): number => loadAppState().wallet.balanceUsd

export const getUserProfile = (handle: string): UserProfile | undefined => loadAppState().users[handle]

export const updateCurrentUserIdentity = (patch: { displayName?: string; avatar?: string }): void => {
  updateUiState((s) => {
    const handle = CURRENT_USER
    const user = s.users[handle]
    if (!user) return s
    const displayName = patch.displayName?.trim() || user.displayName
    const avatar = patch.avatar?.trim() || user.avatar
    if (displayName === user.displayName && avatar === user.avatar) return s
    return {
      ...s,
      users: {
        ...s.users,
        [handle]: { ...user, displayName, avatar }
      }
    }
  })
}
