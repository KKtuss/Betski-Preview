import { useSyncExternalStore } from 'react'
import { CURRENT_USER_HANDLE } from './appStore'
import { remapRetiredHandle } from './retiredHandles'
import { buildMarketCatalog } from './marketCatalog'
import { resolveProfileAvatar } from '../utils/avatarUrl'

export type LpPosition = {
  id: string
  marketId: string
  marketName: string
  handle: string
  avatar?: string
  bandLow: number
  bandHigh: number
  liquidityUsd: number
  sharePct: number
  feesUsd: number
  pnlUsd: number
}

export type LpEvent = {
  id: string
  marketId: string
  marketName: string
  handle: string
  kind: 'add' | 'remove' | 'fee'
  usd: number
  pnlUsd: number
  timestamp: number
}

type LpBookState = {
  positions: LpPosition[]
  events: LpEvent[]
}

const STORAGE_KEY = 'betski-lp-book-v1'

const listeners = new Set<() => void>()
let state: LpBookState | null = null

const notify = () => {
  for (const listener of listeners) listener()
}

const hash = (value: string) => {
  let h = 0
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) >>> 0
  return h
}

const rebalance = (positions: LpPosition[], marketId: string) => {
  const rows = positions.filter((row) => row.marketId === marketId && row.liquidityUsd > 0)
  const total = rows.reduce((sum, row) => sum + row.liquidityUsd, 0) || 1
  for (const row of rows) row.sharePct = (row.liquidityUsd / total) * 100
}

const seedBook = (): LpBookState => {
  const now = Date.now()
  const day = 24 * 60 * 60 * 1000
  const markets = buildMarketCatalog().filter((market) => market.type !== 'wager')
  const positions: LpPosition[] = []
  const events: LpEvent[] = []
  const fallbackHandles = ['moggorrr', 'DeskWhale', 'ClipQueen', 'NovaTape']

  markets.forEach((market, marketIndex) => {
    const bandLow = market.promotedFrom?.startOdds ?? Math.max(2, market.yesOdds - 2)
    const bandHigh = market.promotedFrom?.endOdds ?? Math.min(98, market.yesOdds + 2)
    const offers = market.promotedFrom?.lpOffers?.length
      ? market.promotedFrom.lpOffers.slice(0, 8).map((offer) => ({
          handle: offer.handle,
          avatar: offer.avatar,
          stakeUsd: offer.stakeUsd
        }))
      : fallbackHandles.map((handle, index) => ({
          handle,
          avatar: undefined as string | undefined,
          stakeUsd: Math.max(800, 14000 - index * 2800 - (hash(market.id) % 900))
        }))

    offers.forEach((offer, index) => {
      const swing = hash(`${market.id}:${offer.handle}`) % 2 === 0 ? 1 : -1
      const feesUsd = Math.round(offer.stakeUsd * 0.035)
      const pnlUsd = Math.round(offer.stakeUsd * 0.06 * swing)
      const id = `${market.id}:${offer.handle}`
      positions.push({
        id,
        marketId: market.id,
        marketName: market.name,
        handle: offer.handle,
        avatar: resolveProfileAvatar(offer.handle, offer.avatar),
        bandLow,
        bandHigh,
        liquidityUsd: Math.round(offer.stakeUsd),
        sharePct: 0,
        feesUsd,
        pnlUsd
      })
      const addedAt = now - (18 - (marketIndex % 6)) * day - index * 3 * 60 * 60 * 1000
      events.push({
        id: `${id}:add`,
        marketId: market.id,
        marketName: market.name,
        handle: offer.handle,
        kind: 'add',
        usd: Math.round(offer.stakeUsd),
        pnlUsd: 0,
        timestamp: addedAt
      })
      events.push({
        id: `${id}:fee`,
        marketId: market.id,
        marketName: market.name,
        handle: offer.handle,
        kind: 'fee',
        usd: feesUsd,
        pnlUsd,
        timestamp: now - (2 + (index % 4)) * day
      })
    })
    rebalance(positions, market.id)
  })

  if (!positions.some((row) => row.handle === CURRENT_USER_HANDLE) && markets[0]) {
    const market = markets[0]
    const bandLow = market.promotedFrom?.startOdds ?? Math.max(2, market.yesOdds - 2)
    const bandHigh = market.promotedFrom?.endOdds ?? Math.min(98, market.yesOdds + 2)
    const id = `${market.id}:${CURRENT_USER_HANDLE}`
    positions.push({
      id,
      marketId: market.id,
      marketName: market.name,
      handle: CURRENT_USER_HANDLE,
      avatar: resolveProfileAvatar(CURRENT_USER_HANDLE),
      bandLow,
      bandHigh,
      liquidityUsd: 1800,
      sharePct: 0,
      feesUsd: 72,
      pnlUsd: 140
    })
    events.push(
      {
        id: `${id}:add`,
        marketId: market.id,
        marketName: market.name,
        handle: CURRENT_USER_HANDLE,
        kind: 'add',
        usd: 1800,
        pnlUsd: 0,
        timestamp: now - 12 * day
      },
      {
        id: `${id}:fee`,
        marketId: market.id,
        marketName: market.name,
        handle: CURRENT_USER_HANDLE,
        kind: 'fee',
        usd: 72,
        pnlUsd: 140,
        timestamp: now - 2 * day
      }
    )
    rebalance(positions, market.id)
  }

  return { positions, events }
}

const persist = () => {
  if (!state || typeof window === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    /* Ignore quota failures. */
  }
}

const load = (): LpBookState => {
  if (state) return state
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw) as LpBookState
        if (Array.isArray(parsed.positions) && parsed.positions.length > 0) {
          state = {
            positions: parsed.positions.map((row) => ({
              ...row,
              handle: remapRetiredHandle(row.handle)
            })),
            events: (parsed.events ?? []).map((row) => ({
              ...row,
              handle: remapRetiredHandle(row.handle)
            }))
          }
          return state
        }
      }
    } catch {
      /* Reseed below. */
    }
  }
  state = seedBook()
  persist()
  return state
}

const update = (recipe: (prev: LpBookState) => LpBookState) => {
  state = recipe(load())
  persist()
  notify()
}

export const subscribeLpBook = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const loadLpBook = (): LpBookState => load()

export const useLpBook = (): LpBookState =>
  useSyncExternalStore(subscribeLpBook, loadLpBook, loadLpBook)

export const lpPositionsForMarket = (marketId: string) =>
  load()
    .positions.filter((row) => row.marketId === marketId && row.liquidityUsd > 0)
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd)

export const lpPositionsForHandle = (handle: string) =>
  load().positions.filter((row) => row.handle === handle && row.liquidityUsd > 0)

export const lpEventsForHandle = (handle: string) =>
  load()
    .events.filter((event) => event.handle === handle)
    .sort((a, b) => b.timestamp - a.timestamp)

export const addLiquidity = (marketId: string, handle: string, usd: number) => {
  const amount = Math.round(usd)
  if (!(amount > 0)) return
  update((prev) => {
    const positions = prev.positions.map((row) => ({ ...row }))
    const events = [...prev.events]
    let row = positions.find((entry) => entry.marketId === marketId && entry.handle === handle)
    const sample = positions.find((entry) => entry.marketId === marketId)
    const earned = Math.max(1, Math.round(amount * 0.02))
    const now = Date.now()
    if (!row) {
      if (!sample) return prev
      row = {
        id: `${marketId}:${handle}`,
        marketId,
        marketName: sample.marketName,
        handle,
        avatar: resolveProfileAvatar(handle),
        bandLow: sample.bandLow,
        bandHigh: sample.bandHigh,
        liquidityUsd: 0,
        sharePct: 0,
        feesUsd: 0,
        pnlUsd: 0
      }
      positions.push(row)
    }
    row.liquidityUsd += amount
    row.feesUsd += earned
    row.pnlUsd += earned
    rebalance(positions, marketId)
    events.push(
      {
        id: `${row.id}:add:${now}`,
        marketId,
        marketName: row.marketName,
        handle,
        kind: 'add',
        usd: amount,
        pnlUsd: 0,
        timestamp: now
      },
      {
        id: `${row.id}:fee:${now}`,
        marketId,
        marketName: row.marketName,
        handle,
        kind: 'fee',
        usd: earned,
        pnlUsd: earned,
        timestamp: now + 1
      }
    )
    return { positions, events }
  })
}

export const removeLiquidity = (marketId: string, handle: string, usd: number) => {
  update((prev) => {
    const positions = prev.positions.map((row) => ({ ...row }))
    const events = [...prev.events]
    const row = positions.find((entry) => entry.marketId === marketId && entry.handle === handle)
    if (!row || row.liquidityUsd <= 0) return prev
    const amount = Math.min(row.liquidityUsd, Math.round(usd))
    if (!(amount > 0)) return prev
    const realized = Math.round((amount / row.liquidityUsd) * row.pnlUsd)
    row.liquidityUsd -= amount
    row.pnlUsd -= realized
    if (row.liquidityUsd < 1) {
      row.liquidityUsd = 0
      row.sharePct = 0
    }
    rebalance(positions, marketId)
    events.push({
      id: `${row.id}:remove:${Date.now()}`,
      marketId,
      marketName: row.marketName,
      handle,
      kind: 'remove',
      usd: amount,
      pnlUsd: realized,
      timestamp: Date.now()
    })
    return { positions, events }
  })
}
