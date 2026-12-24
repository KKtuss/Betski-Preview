import type { ProfileHighlightRow } from '../components/profile/ProfileHighlightsGrid'
import type { Position } from './appStore'
import { loadAppState, settleResolvedPosition, creditWalletUsd } from './appStore'
import { buildMarketCatalog, getMarketById, type Market } from './marketCatalog'
import { resolveViralityTrack } from '../utils/viralityTrack'
import { markMarketResolved } from './notificationStore'

export type PendingResolution = {
  id: string
  marketId: string
  demo: boolean
  /** DEV overlay preview — does not settle a real position or credit the wallet. */
  test?: boolean
  yesWins: boolean
  /** 0 or 1 payout on the user's contract. */
  contractExit: number
  payoutUsd: number
  row: ProfileHighlightRow
}

type StoredDemo = {
  id: string
  marketId: string
  yesWins: boolean
  side: 'long' | 'short'
  shares: number
  avgEntry: number
  marketName: string
}

type Persist = {
  claimedIds: string[]
  demoSeeded: boolean
  demo: StoredDemo[]
}

const STORAGE_KEY = 'betski-resolution-inbox-v1'

const emptyPersist = (): Persist => ({
  claimedIds: [],
  demoSeeded: false,
  demo: []
})

const loadPersist = (): Persist => {
  if (typeof window === 'undefined') return emptyPersist()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyPersist()
    const parsed = JSON.parse(raw) as Partial<Persist>
    return {
      claimedIds: Array.isArray(parsed.claimedIds) ? parsed.claimedIds : [],
      demoSeeded: Boolean(parsed.demoSeeded),
      demo: Array.isArray(parsed.demo) ? parsed.demo : []
    }
  } catch {
    return emptyPersist()
  }
}

const savePersist = (next: Persist) => {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* quota */
  }
}

let forcedTest: PendingResolution[] = []
const inboxListeners = new Set<() => void>()

const notifyInbox = () => {
  inboxListeners.forEach((fn) => fn())
}

export const subscribeResolutionInbox = (fn: () => void) => {
  inboxListeners.add(fn)
  return () => {
    inboxListeners.delete(fn)
  }
}

/** DEV: queue two different PnLs (win then loss) without touching live positions. */
export const queueTestResolutions = (): PendingResolution[] => {
  const markets = buildMarketCatalog().filter((m) =>
    m.previews.some((p) => Boolean(p.thumbnailUrl))
  )
  const picks = (markets.length >= 2 ? markets : buildMarketCatalog()).slice(0, 2)
  const stamp = Date.now()
  forcedTest = picks.map((market, i) => {
    const yesWins = i === 0
    const built = buildResolutionRow(
      market,
      {
        side: 'long',
        shares: i === 0 ? 220 : 410,
        avgEntry: i === 0 ? 0.34 : 0.62,
        marketName: market.name
      },
      yesWins
    )
    return {
      id: `test-${stamp}-${market.id}`,
      demo: true,
      test: true,
      ...built,
      row: { ...built.row, pairId: `test-${stamp}-${market.id}` }
    }
  })
  notifyInbox()
  return forcedTest
}

export type ResolutionVerdict = {
  yesWins: boolean
  reason: 'goal' | 'timeline' | 'price'
}

/** Goal hit → 100% YES. Timeline without the goal → 0% YES. Extreme last print as backup. */
export const detectMarketResolution = (
  market: Market,
  now: number = Date.now()
): ResolutionVerdict | null => {
  const virality = resolveViralityTrack(
    {
      id: market.id,
      name: market.name,
      virality: market.virality,
      createdAtTimestamp: market.createdAtTimestamp,
      resolutionTimestamp: market.resolutionTimestamp
    },
    now
  )
  const goalHit = virality.progress >= 0.995
  const timeUp = market.resolutionTimestamp <= now
  const last = market.chart[market.chart.length - 1]?.value ?? market.yesOdds
  if (goalHit) return { yesWins: true, reason: 'goal' }
  if (timeUp) return { yesWins: false, reason: 'timeline' }
  if (last >= 99.5) return { yesWins: true, reason: 'price' }
  if (last <= 0.5) return { yesWins: false, reason: 'price' }
  return null
}

const deckFromMarket = (market: Market): NonNullable<ProfileHighlightRow['deckClips']> => {
  const clips = market.previews
    .filter((p) => Boolean(p.thumbnailUrl))
    .slice(0, 5)
    .map((p) => ({
      thumbnailUrl: p.thumbnailUrl,
      videoUrl: 'videoUrl' in p ? (p as { videoUrl?: string }).videoUrl : undefined,
      sourceUrl: p.sourceUrl
    }))
  if (clips.length === 0 && market.legacyVideoUrl) {
    return [{ thumbnailUrl: '', videoUrl: market.legacyVideoUrl }]
  }
  if (clips.length === 0) return []
  return Array.from({ length: 5 }, (_, i) => clips[i % clips.length])
}

const buildResolutionChart = (
  chart: Market['chart'],
  entryCents: number,
  exitCents: number,
  buyMs: number,
  sellMs: number
): Market['chart'] => {
  const hold = Math.max(sellMs - buyMs, 4 * 60 * 60 * 1000)
  const t0 = buyMs - hold * 0.32
  const t1 = sellMs + hold * 0.1
  const src = chart.filter((p) => Number.isFinite(p.value) && Number.isFinite(p.timestamp))
  const count = 32
  const out: Market['chart'] = []

  for (let i = 0; i < count; i++) {
    const u = i / (count - 1)
    const timestamp = t0 + (t1 - t0) * u
    const holdU = Math.min(1, Math.max(0, (timestamp - buyMs) / hold))
    const ease = holdU * holdU * (3 - 2 * holdU)
    let marketV: number | null = null
    if (src.length >= 2) {
      let best = src[0]
      let bestD = Math.abs(src[0].timestamp - timestamp)
      for (const point of src) {
        const d = Math.abs(point.timestamp - timestamp)
        if (d < bestD) {
          best = point
          bestD = d
        }
      }
      marketV = best.value
    }
    const corridor = entryCents + (exitCents - entryCents) * ease
    let value = corridor
    if (timestamp <= buyMs) {
      value =
        entryCents +
        (marketV != null ? (marketV - entryCents) * 0.12 : Math.sin(u * 10) * 2.4)
    } else if (timestamp >= sellMs) {
      value = exitCents
    } else if (marketV != null) {
      const wiggle = (marketV - entryCents) * 0.18 * (1 - Math.abs(holdU - 0.5) * 1.5)
      value = corridor + wiggle
    }
    out.push({
      timestamp,
      value: Math.max(0.4, Math.min(99.6, value))
    })
  }

  if (out.length === 0) return chart

  const pin = (ts: number, v: number) => {
    let idx = 0
    let best = Math.abs(out[0]!.timestamp - ts)
    for (let i = 1; i < out.length; i++) {
      const d = Math.abs(out[i].timestamp - ts)
      if (d < best) {
        best = d
        idx = i
      }
    }
    out[idx] = { timestamp: ts, value: v }
  }
  pin(buyMs, entryCents)
  pin(sellMs, exitCents)
  return out.sort((a, b) => a.timestamp - b.timestamp)
}

export const buildResolutionRow = (
  market: Market,
  pos: Pick<Position, 'side' | 'shares' | 'avgEntry' | 'marketName'>,
  yesWins: boolean
): Omit<PendingResolution, 'id' | 'demo'> => {
  const outcome: 'YES' | 'NO' = pos.side === 'long' ? 'YES' : 'NO'
  const userWon = pos.side === 'long' ? yesWins : !yesWins
  const contractExit = userWon ? 1 : 0
  const pnlUsd = (contractExit - pos.avgEntry) * pos.shares
  const pnlPct =
    pos.avgEntry > 0 ? ((contractExit - pos.avgEntry) / pos.avgEntry) * 100 : 0
  const entryUsd = pos.shares * pos.avgEntry
  const payoutUsd = pos.shares * contractExit
  const deckClips = deckFromMarket(market)
  const thumbnailUrls = deckClips.map((c) => c.thumbnailUrl).filter(Boolean)
  const created = market.createdAtTimestamp ?? Date.now() - 3 * 86_400_000
  const sellMs = Math.min(Date.now(), market.resolutionTimestamp)
  const buyMs = Math.min(created + 3_600_000, sellMs - 2 * 86_400_000)
  const entryYesCents = pos.side === 'long' ? pos.avgEntry * 100 : (1 - pos.avgEntry) * 100
  const exitYesCents = yesWins ? 99.4 : 0.6
  return {
    marketId: market.id,
    yesWins,
    contractExit,
    payoutUsd,
    row: {
      pairId: `res-${market.id}`,
      displayTitle: pos.marketName || market.name,
      marketId: market.id,
      thumbnailUrl: thumbnailUrls[0],
      thumbnailUrls,
      deckClips,
      buyPrice: pos.avgEntry,
      sellPrice: contractExit,
      buyMs,
      sellMs,
      entrySizeUsd: entryUsd,
      exitSizeUsd: payoutUsd,
      pnlUsd,
      pnlPct,
      outcome,
      chart: buildResolutionChart(market.chart, entryYesCents, exitYesCents, buyMs, sellMs)
    }
  }
}

export const collectPendingResolutions = (now: number = Date.now()): PendingResolution[] => {
  // DEV chip (`queueTestResolutions`) is the only fake inbox. Production must
  // not auto-open "Settled" when the wallet is empty — deploy has no preview control.
  if (forcedTest.length > 0) return [...forcedTest]

  const persist = loadPersist()
  const claimed = new Set(persist.claimedIds)
  const state = loadAppState()
  const pending: PendingResolution[] = []

  for (const pos of Object.values(state.positions)) {
    if (claimed.has(pos.marketId)) continue
    const market = getMarketById(pos.marketId)
    if (!market) continue
    const verdict = detectMarketResolution(market, now)
    if (!verdict) continue
    const built = buildResolutionRow(market, pos, verdict.yesWins)
    pending.push({ id: pos.marketId, demo: false, ...built })
  }

  return pending
}

export const markResolutionsClaimed = (ids: string[]): void => {
  const persist = loadPersist()
  const claimed = new Set(persist.claimedIds)
  for (const id of ids) claimed.add(id)
  savePersist({ ...persist, claimedIds: [...claimed] })
}

export const claimPendingResolutions = (items: PendingResolution[]): number => {
  const claimedNow = new Set(items.map((item) => item.id))
  forcedTest = forcedTest.filter((item) => !claimedNow.has(item.id))
  notifyInbox()

  let credited = 0
  for (const item of items) {
    if (item.test) continue
    if (item.demo) {
      creditWalletUsd(item.payoutUsd)
      credited += item.payoutUsd
    } else {
      const result = settleResolvedPosition(item.marketId, item.contractExit, { silent: true })
      if (result.ok) credited += result.proceeds
      else creditWalletUsd(item.payoutUsd)
    }
    markMarketResolved(item.marketId)
  }
  markResolutionsClaimed(items.filter((item) => !item.test).map((item) => item.id))
  return credited
}
