import type { Batch, OpenBet, Wager, WagerFill } from '../types/discovery'
import type { BatchPreviewItem } from '../types/discovery'
import { buildBatches, buildWagers, formatResolutionDate, formatTimeLeftFromTimestamp } from './discoveryMock'
import { CURRENT_USER_HANDLE } from './appStore'
import { getHolderThesis } from './holdersNotesStore'
import { resolveContentLink } from '../utils/resolveContentLink'
import { isPlaceholderThumbnail, needsThumbnailProxy, proxiedThumbnailUrl } from '../utils/thumbnailProxy'
import { clamp } from '../utils/math'
import { seedViralityTrack } from '../utils/viralityTrack'
import { getWindowStartValue } from '../utils/marketHistory'
import { coverStake, mergeWagerLedger, oddsForSide } from '../utils/wagerFills'
import { remapRetiredHandle } from './retiredHandles'
import { normalizeBundleMarketName } from '../utils/marketName'

const STORAGE_KEY = 'betski-discovery-catalog'

/**
 * Grid step for live chart points, matching the dense step in `buildMarketHistory`.
 * Ticks land every ~4s; committing a point each time would grow `batch.chart`
 * without bound and densify only the right edge of an otherwise 2-minute series.
 */
const LIVE_POINT_STEP_MS = 2 * 60 * 1000
/** Newborn markets print denser tape so the open→live draw is readable right away. */
const GENESIS_POINT_STEP_MS = 12 * 1000
const GENESIS_DENSE_POINTS = 12

export type DiscoveryCatalog = {
  version: 1
  seedId?: string
  batches: Batch[]
  wagers: Wager[]
}

type Listener = () => void
const listeners = new Set<Listener>()
let storageListenerAttached = false

const notify = () => {
  listeners.forEach((fn) => fn())
}

/** Stable snapshot for useSyncExternalStore. */
let cachedCatalog: DiscoveryCatalog | null = null
const CURRENT_DISCOVERY_SEED_ID = 'viral-markets-2026-12-15-no-blue-bands'

const isDiscoveryCatalog = (value: unknown): value is DiscoveryCatalog => {
  const catalog = value as DiscoveryCatalog | null
  return Boolean(
    catalog &&
      catalog.version === 1 &&
      catalog.seedId === CURRENT_DISCOVERY_SEED_ID &&
      Array.isArray(catalog.batches) &&
      Array.isArray(catalog.wagers)
  )
}

const parseDiscoveryCatalog = (raw: string | null): DiscoveryCatalog | null => {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!isDiscoveryCatalog(parsed)) return null
    return {
      ...parsed,
      batches: parsed.batches.map((batch) => ({
        ...batch,
        friendBuys: (batch.friendBuys ?? []).map((buy) => ({
          ...buy,
          handle: remapRetiredHandle(buy.handle)
        })),
        promotedFrom: batch.promotedFrom
          ? {
              ...batch.promotedFrom,
              lpOffers: (batch.promotedFrom.lpOffers ?? []).map((offer) => ({
                ...offer,
                handle: remapRetiredHandle(offer.handle)
              }))
            }
          : batch.promotedFrom
      })),
      wagers: parsed.wagers.map((wager) => ({
        ...wager,
        creatorHandle: remapRetiredHandle(wager.creatorHandle),
        friendBuys: (wager.friendBuys ?? []).map((buy) => ({
          ...buy,
          handle: remapRetiredHandle(buy.handle)
        }))
      }))
    }
  } catch {
    return null
  }
}

const attachStorageListener = () => {
  if (storageListenerAttached || typeof window === 'undefined') return
  storageListenerAttached = true
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY) return
    const next = parseDiscoveryCatalog(event.newValue)
    if (!next) return
    cachedCatalog = next
    notify()
  })
}

const hydrateFromStorage = async (): Promise<DiscoveryCatalog> => {
  if (typeof window === 'undefined') return seedDiscoveryCatalog()
  try {
    // Try to fetch from server API first for cross-browser persistence
    try {
      const res = await fetch('/api/discovery-catalog')
      if (res.ok) {
        const data = await res.text()
        const parsed = parseDiscoveryCatalog(data)
        if (parsed) {
          const merged = withSeededBatches(withSeededWagers(demoteSeededWagerBatches(tuneSavedCatalog(parsed))))
          if (merged !== parsed) saveDiscoveryCatalog(merged)
          else localStorage.setItem(STORAGE_KEY, data)
          return merged
        }
      }
    } catch (err) {
      console.error('API failed, falling back to localStorage:', err)
    }

    // Fall back to localStorage
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      const catalog = seedDiscoveryCatalog()
      localStorage.setItem(STORAGE_KEY, JSON.stringify(catalog))
      return catalog
    }
    const parsed = parseDiscoveryCatalog(raw)
    if (!parsed) {
      const catalog = seedDiscoveryCatalog()
      localStorage.setItem(STORAGE_KEY, JSON.stringify(catalog))
      return catalog
    }
    const merged = withSeededBatches(withSeededWagers(demoteSeededWagerBatches(tuneSavedCatalog(parsed))))
    if (merged !== parsed) saveDiscoveryCatalog(merged)
    return merged
  } catch {
    const catalog = seedDiscoveryCatalog()
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(catalog))
    }
    return catalog
  }
}

export const subscribeDiscoveryCatalog = (listener: Listener): (() => void) => {
  attachStorageListener()
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const seedDiscoveryCatalog = (): DiscoveryCatalog => ({
  version: 1,
  seedId: CURRENT_DISCOVERY_SEED_ID,
  batches: buildBatches(),
  wagers: buildWagers()
})

/** Latest bundles stay in a small 2x–4x band, whatever multiplier they were saved with. */
const RECENT_VIRALITY: { prefix: string; to: string; seed: string }[] = [
  { prefix: 'Pord going ', to: 'Pord going 2x more viral before EOW ?', seed: 'pord' },
  { prefix: 'Learning Chinese going ', to: 'Learning Chinese going 3x more viral before EOW ?', seed: 'learning-chinese' },
  { prefix: 'Clavicular going ', to: 'Clavicular going 3x more viral in 48 hours ?', seed: 'clavicular' },
  { prefix: 'Please Sir a Hamburger going ', to: 'Please Sir a Hamburger going 2x more viral before EOW ?', seed: 'please-sir-a-hamburger' },
  { prefix: 'Crane Climbing going ', to: 'Crane Climbing going 4x more viral before EOW ?', seed: 'crane-climbing' },
  { prefix: '3dDamien going ', to: '3dDamien going 3x more viral before EOW ?', seed: '3ddamien' },
  { prefix: 'Ruff House going ', to: 'Ruff House going 2x more viral before EOW ?', seed: 'ruff-house' },
  { prefix: 'Robrun going ', to: 'Robrun going 3x more viral before EOW ?', seed: 'wager-3' },
  { prefix: 'One more lawn going ', to: 'One more lawn going 4x more viral before EOW ?', seed: 'wager-5' }
]

const randomizeRecentVirality = (catalog: DiscoveryCatalog): DiscoveryCatalog => {
  let changed = false
  const retitle = <T extends { name: string; question?: string }>(entry: T): T => {
    const next = RECENT_VIRALITY.find((row) => entry.name.startsWith(row.prefix))
    if (!next || entry.name === next.to) return entry
    changed = true
    return {
      ...entry,
      name: next.to,
      ...(entry.question ? { question: next.to } : {}),
      virality: seedViralityTrack(next.seed, next.to)
    }
  }
  const next = {
    ...catalog,
    batches: catalog.batches.map(retitle),
    wagers: catalog.wagers.map(retitle)
  }
  return changed ? next : catalog
}

const DROOLING_NAME = 'Drooling cat going 2x more viral before EOM ?'
const CLAVICULAR_WINDOW_MS = 48 * 60 * 60 * 1000

const scaleViralityTo = (
  track: ReturnType<typeof seedViralityTrack> | undefined,
  multiplier: number,
  seed: string,
  name: string
) => {
  if (!track) return seedViralityTrack(seed, name)
  const byMetric = track.byMetric
    ? Object.fromEntries(
        Object.entries(track.byMetric).flatMap(([key, row]) =>
          row
            ? [[key, { start: row.start, goal: Math.max(row.start + 1, Math.round(row.start * multiplier)) }]]
            : []
        )
      )
    : undefined
  return {
    ...track,
    goal: Math.max(track.start + 1, Math.round(track.start * multiplier)),
    ...(byMetric ? { byMetric } : {})
  }
}

/** Drop removed bundles and apply one-off title / clock edits on the saved catalog. */
const tuneSavedCatalog = (catalog: DiscoveryCatalog): DiscoveryCatalog => {
  let changed = false
  const migrateTitle = <T extends { name: string; question?: string }>(entry: T): T => {
    const name = normalizeBundleMarketName(entry.name)
    const question =
      typeof entry.question === 'string' ? normalizeBundleMarketName(entry.question) : entry.question
    if (name === entry.name && question === entry.question) return entry
    changed = true
    return { ...entry, name, ...(typeof question === 'string' ? { question } : {}) }
  }
  const migrated = {
    ...catalog,
    batches: catalog.batches.map(migrateTitle),
    wagers: catalog.wagers.map(migrateTitle)
  }
  const named = randomizeRecentVirality(migrated)
  if (named !== migrated) changed = true
  const isRemoved = (name: string) =>
    name.startsWith('Merlin the Duck') || name.startsWith('Toy Story')
  const tune = <T extends {
    name: string
    question?: string
    resolutionTimestamp: number
    resolutionDateLabel: string
    timeLeftLabel: string
    virality?: ReturnType<typeof seedViralityTrack>
  }>(entry: T): T => {
    let next = entry
    if (next.name.startsWith('Drooling cat going ') && next.name !== DROOLING_NAME) {
      changed = true
      next = {
        ...next,
        name: DROOLING_NAME,
        ...(next.question ? { question: DROOLING_NAME } : {}),
        virality: scaleViralityTo(next.virality, 2, 'drooling-cat', DROOLING_NAME)
      }
    }
    if (next.name.startsWith('Clavicular going ')) {
      const hoursLeft = (next.resolutionTimestamp - Date.now()) / (60 * 60 * 1000)
      if (hoursLeft > 60) {
        changed = true
        const resolutionTimestamp = Date.now() + CLAVICULAR_WINDOW_MS
        next = {
          ...next,
          resolutionTimestamp,
          resolutionDateLabel: formatResolutionDate(resolutionTimestamp),
          timeLeftLabel: formatTimeLeftFromTimestamp(resolutionTimestamp)
        }
      } else if (hoursLeft > 0) {
        const timeLeftLabel = formatTimeLeftFromTimestamp(next.resolutionTimestamp)
        if (timeLeftLabel !== next.timeLeftLabel) {
          changed = true
          next = { ...next, timeLeftLabel }
        }
      }
    }
    return next
  }
  const batches = named.batches.filter((batch) => !isRemoved(batch.name)).map(tune)
  const wagers = named.wagers.filter((wager) => !isRemoved(wager.name)).map(tune)
  if (batches.length !== named.batches.length || wagers.length !== named.wagers.length) changed = true
  if (!changed) return catalog
  return { ...named, batches, wagers }
}

/**
 * A bundle that moved from the market list to the wager list keeps its clips
 * and clock, and leaves the market list.
 */
const demoteSeededWagerBatches = (catalog: DiscoveryCatalog): DiscoveryCatalog => {
  const seeded = buildWagers()
  const wagerNames = new Set(seeded.map((wager) => wager.name))
  const wagerNamesNormalized = new Set(seeded.map((wager) => normalizeBundleMarketName(wager.name)))
  const existing = new Set(catalog.wagers.map((wager) => wager.name))
  const existingNormalized = new Set(catalog.wagers.map((wager) => normalizeBundleMarketName(wager.name)))
  const moving = catalog.batches.filter((batch) => {
    const name = normalizeBundleMarketName(batch.name)
    const matchesWager = wagerNames.has(batch.name) || wagerNamesNormalized.has(name)
    const alreadyWager = existing.has(batch.name) || existingNormalized.has(name)
    return matchesWager && !alreadyWager
  })
  if (!moving.length) return catalog
  const ids = new Set(catalog.wagers.map((wager) => wager.id))
  const converted = moving.map((batch) => {
    let n = catalog.wagers.length + 1
    while (ids.has(`wager-${n}`)) n += 1
    const id = `wager-${n}`
    ids.add(id)
    const fresh = seeded.find((wager) => wager.name === batch.name) ?? seeded[0]
    return {
      ...fresh,
      id,
      previews: batch.previews.map((preview, index) => ({
        ...preview,
        id: `${id}-vid-${index + 1}`
      })),
      resolutionTimestamp: batch.resolutionTimestamp,
      resolutionDateLabel: batch.resolutionDateLabel,
      timeLeftLabel: batch.timeLeftLabel,
      createdAtTimestamp: batch.createdAtTimestamp ?? fresh.createdAtTimestamp,
      friendBuys: batch.friendBuys?.length ? batch.friendBuys : fresh.friendBuys,
      virality: batch.virality ?? fresh.virality
    }
  })
  const moved = new Set(moving.map((batch) => batch.name))
  return {
    ...catalog,
    batches: catalog.batches.filter((batch) => !moved.has(batch.name)),
    wagers: [...catalog.wagers, ...converted]
  }
}

/** Add content bundles that landed in code after this catalog was saved. */
const withSeededBatches = (catalog: DiscoveryCatalog): DiscoveryCatalog => {
  const seeded = buildBatches()
  const names = new Set(catalog.batches.map((batch) => batch.name))
  const ids = new Set(catalog.batches.map((batch) => batch.id))
  const missing = seeded
    .filter((batch) => !names.has(batch.name))
    .map((batch) => {
      if (!ids.has(batch.id)) {
        ids.add(batch.id)
        return batch
      }
      let n = catalog.batches.length + 1
      while (ids.has(`batch-${n}`)) n += 1
      const id = `batch-${n}`
      ids.add(id)
      return {
        ...batch,
        id,
        previews: batch.previews.map((preview, index) => ({
          ...preview,
          id: `${id}-vid-${index + 1}`
        }))
      }
    })
  if (!missing.length) return catalog
  return { ...catalog, batches: [...catalog.batches, ...missing] }
}

const withSeededWagers = (catalog: DiscoveryCatalog): DiscoveryCatalog => {
  const seeded = buildWagers()
  const names = new Set(catalog.wagers.map((wager) => wager.name))
  const ids = new Set(catalog.wagers.map((wager) => wager.id))
  const missing = seeded
    .filter((wager) => !names.has(wager.name))
    .map((wager) => {
      if (!ids.has(wager.id)) {
        ids.add(wager.id)
        return wager
      }
      let n = catalog.wagers.length + 1
      while (ids.has(`wager-${n}`)) n += 1
      const id = `wager-${n}`
      ids.add(id)
      return {
        ...wager,
        id,
        previews: wager.previews.map((preview, index) => ({
          ...preview,
          id: `${id}-vid-${index + 1}`
        }))
      }
    })
  if (!missing.length) return catalog
  return { ...catalog, wagers: [...catalog.wagers, ...missing] }
}

export const loadDiscoveryCatalog = (): DiscoveryCatalog => {
  attachStorageListener()
  if (!cachedCatalog) {
    // Start async hydration but return seed data immediately
    hydrateFromStorage().then(catalog => {
      cachedCatalog = catalog
      notify()
    })
    cachedCatalog = seedDiscoveryCatalog()
  }
  return cachedCatalog
}

export const saveDiscoveryCatalog = (catalog: DiscoveryCatalog): void => {
  if (typeof window === 'undefined') return
  const nextCatalog = { ...catalog, seedId: catalog.seedId ?? CURRENT_DISCOVERY_SEED_ID }
  cachedCatalog = nextCatalog
  localStorage.setItem(STORAGE_KEY, JSON.stringify(nextCatalog))

  // Also save to server for cross-browser persistence
  fetch('/api/discovery-catalog', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(nextCatalog)
  })
    .then(res => {
      if (!res.ok) {
        console.error('Server save failed with status:', res.status)
      }
    })
    .catch(err => console.error('Failed to save to server:', err))

  notify()
}

export const updateDiscoveryCatalog = (
  updater: (prev: DiscoveryCatalog) => DiscoveryCatalog
): DiscoveryCatalog => {
  const next = updater(loadDiscoveryCatalog())
  saveDiscoveryCatalog(next)
  return next
}

const quantizeLiveOdds = (value: number) => Math.round(value * 2) / 2

export const advanceBatchMarketTick = (
  marketId: string,
  timestamp: number,
  rng: () => number
): void => {
  const catalog = loadDiscoveryCatalog()
  let changed = false

  const batches = catalog.batches.map((batch) => {
    if (batch.id !== marketId || batch.chart.length === 0) return batch

    const last = batch.chart[batch.chart.length - 1]
    if (timestamp <= last.timestamp) return batch

    const bondedTimestamp = batch.chart[0].timestamp
    const progressToClose =
      batch.resolutionTimestamp > bondedTimestamp
        ? clamp((timestamp - bondedTimestamp) / (batch.resolutionTimestamp - bondedTimestamp), 0, 1)
        : 0
    const closePressure = Math.pow(progressToClose, 1.35)
    const likelyDirection = last.value >= 50 ? 1 : -1
    const shouldPrint = rng() < 0.58 + closePressure * 0.18
    const eventMove = rng() < 0.11 + closePressure * 0.06
      ? likelyDirection * (1.2 + rng() * (3.2 + closePressure * 3.5))
      : 0
    const pullback = rng() < 0.16
      ? -likelyDirection * (0.5 + rng() * 1.7) * (1 - closePressure * 0.35)
      : 0
    const drift = likelyDirection * closePressure * 0.24
    const chop = (rng() - 0.5) * (0.75 - closePressure * 0.24)
    const nextValue = shouldPrint
      ? quantizeLiveOdds(clamp(last.value + eventMove + pullback + drift + chop, 1, 99))
      : last.value
    const stepMs =
      batch.chart.length < GENESIS_DENSE_POINTS ? GENESIS_POINT_STEP_MS : LIVE_POINT_STEP_MS
    const commitNewPoint = timestamp - last.timestamp >= stepMs
    // Quiet tick: same price, no new grid point → nothing visible changed.
    // Skip the array copy + subscriber notify that would re-render Layout.
    if (!commitNewPoint && nextValue === last.value) return batch

    // Never rewrite the open print. A one-point tape that mutated in place made
    // the whole "line" jump vertically instead of drawing to the right.
    const chart =
      batch.chart.length === 1 || commitNewPoint
        ? [...batch.chart, { value: nextValue, timestamp }]
        : [...batch.chart.slice(0, -1), { value: nextValue, timestamp }]
    const startVal = getWindowStartValue(chart, timestamp, 24 * 60 * 60 * 1000)
    const yesOdds = Math.round(nextValue)
    const volumeBump = Math.round(25 + rng() * 220 + Math.abs(nextValue - last.value) * 160)

    changed = true
    return {
      ...batch,
      chart,
      yesOdds,
      noOdds: 100 - yesOdds,
      priceChange: nextValue - startVal,
      volume: batch.volume + volumeBump,
      volume24h: batch.volume24h + volumeBump
    }
  })

  if (!changed) return
  cachedCatalog = { ...catalog, batches }
  notify()
}

export const addWager = (wager: Wager): DiscoveryCatalog =>
  updateDiscoveryCatalog((catalog) => {
    if (catalog.wagers.some((w) => w.id === wager.id)) return catalog
    return { ...catalog, wagers: [wager, ...catalog.wagers] }
  })

/** Record a quick-buy / liquidity fill against a wager's open-bet pool. */
export const applyWagerLiquidityBuy = (
  wagerId: string,
  yesPriceCents: number,
  usdAmount: number,
  side: 'YES' | 'NO' = 'YES',
  opts?: { matchFillId?: string; fillId?: string }
): { matched: boolean } => {
  let matched = false
  updateDiscoveryCatalog((catalog) => ({
    ...catalog,
    wagers: catalog.wagers.map((w) => {
      if (w.id !== wagerId) return w
      const yesOdds = Math.round(yesPriceCents)
      const stake = Math.round(usdAmount)
      let openBets: OpenBet[] = [...w.openBets]
      const hit = openBets.find((b) => b.yesOdds === yesOdds)
      if (hit) {
        openBets = openBets.map((b) =>
          b.yesOdds === yesOdds ? { ...b, volume: Math.round(b.volume + stake) } : b
        )
      } else {
        openBets = [...openBets, { yesOdds, volume: stake }].sort(
          (a, b) => a.yesOdds - b.yesOdds
        )
      }
      const pool = openBets.reduce((s, b) => s + b.volume, 0)
      let fills = mergeWagerLedger(w, w.fills)
      let matchedUsd = 0
      let pairedFillId: string | undefined
      if (opts?.matchFillId) {
        const target = fills.find((fill) => fill.id === opts.matchFillId)
        const remaining = target
          ? Math.max(0, Math.round(target.usdAmount) - Math.max(0, Math.round(target.matchedUsd ?? 0)))
          : 0
        const needFromThem = coverStake(stake, oddsForSide(side, yesOdds))
        if (target && target.side !== side && remaining > 0 && needFromThem > 0) {
          const roundingOver = needFromThem > remaining && needFromThem - remaining <= 1
          if (remaining >= needFromThem || roundingOver) {
            const takeFromThem = roundingOver ? remaining : needFromThem
            fills = fills.map((fill) => {
              if (fill.id !== opts.matchFillId) return fill
              return { ...fill, matchedUsd: Math.round(fill.usdAmount) - remaining + takeFromThem }
            })
            matchedUsd = stake
            pairedFillId = opts.matchFillId
          }
        }
      }
      matched = matchedUsd > 0
      const fill: WagerFill = {
        id: opts?.fillId ?? `fill-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        handle: CURRENT_USER_HANDLE,
        avatar: '/Stems/BetskiPEFFPEE.png',
        side,
        yesOdds,
        usdAmount: stake,
        matchedUsd,
        pairedFillId: matchedUsd > 0 ? pairedFillId : undefined,
        timestamp: Date.now(),
        thesis: getHolderThesis(wagerId) || undefined
      }
      return {
        ...w,
        openBets,
        pool,
        fills: [fill, ...fills.filter((entry) => entry.id !== fill.id)]
      }
    })
  }))
  return { matched }
}

/** Prototype helper: strip the signed-in user's wager-book buys and unwind matches. */
export const clearCurrentUserWagerFills = (): void => {
  updateDiscoveryCatalog((catalog) => ({
    ...catalog,
    wagers: catalog.wagers.map((w) => {
      const fills = mergeWagerLedger(w, w.fills)
      const mine = fills.filter((fill) => fill.handle === CURRENT_USER_HANDLE)
      if (mine.length === 0) return w

      const coverByTarget = new Map<string, number>()
      const myIds = new Set(mine.map((fill) => fill.id))
      for (const fill of mine) {
        if (!fill.pairedFillId || (fill.matchedUsd ?? 0) <= 0) continue
        const cover = coverStake(fill.matchedUsd ?? fill.usdAmount, oddsForSide(fill.side, fill.yesOdds))
        coverByTarget.set(fill.pairedFillId, (coverByTarget.get(fill.pairedFillId) ?? 0) + cover)
      }

      const volumeByOdds = new Map<number, number>()
      for (const fill of mine) {
        volumeByOdds.set(fill.yesOdds, (volumeByOdds.get(fill.yesOdds) ?? 0) + Math.round(fill.usdAmount))
      }

      const nextFills = fills
        .filter((fill) => !myIds.has(fill.id))
        .map((fill) => {
          const unwind = coverByTarget.get(fill.id) ?? 0
          const pointedAtMe = fill.pairedFillId && myIds.has(fill.pairedFillId)
          if (unwind <= 0 && !pointedAtMe) return fill
          const matchedUsd = Math.max(0, Math.round(fill.matchedUsd ?? 0) - unwind)
          return {
            ...fill,
            matchedUsd,
            pairedFillId: pointedAtMe ? undefined : fill.pairedFillId
          }
        })

      const openBets: OpenBet[] = w.openBets
        .map((bet) => {
          const take = volumeByOdds.get(bet.yesOdds) ?? 0
          if (take <= 0) return bet
          return { ...bet, volume: Math.max(0, Math.round(bet.volume - take)) }
        })
        .filter((bet) => bet.volume > 0)
      const pool = openBets.reduce((sum, bet) => sum + bet.volume, 0)

      return {
        ...w,
        openBets,
        pool,
        fills: nextFills
      }
    })
  }))
}

export const resetDiscoveryCatalog = (): DiscoveryCatalog => {
  thumbResolveCache.clear()
  failedRepairs.clear()
  hydrationPromise = null
  const catalog = seedDiscoveryCatalog()
  saveDiscoveryCatalog(catalog)
  return catalog
}

const thumbResolveCache = new Map<string, string>()

async function resolveThumbForSource(sourceUrl: string): Promise<string | null> {
  const cached = thumbResolveCache.get(sourceUrl)
  if (cached) return cached
  try {
    const resolved = await resolveContentLink(sourceUrl)
    if (resolved.thumbnailUrl && !isPlaceholderThumbnail(resolved.thumbnailUrl)) {
      thumbResolveCache.set(sourceUrl, resolved.thumbnailUrl)
      return resolved.thumbnailUrl
    }
  } catch {
    // keep stored thumbnail
  }
  return null
}

function normalizePreview(preview: BatchPreviewItem): { preview: BatchPreviewItem; needsResolve: boolean } {
  if (
    preview.thumbnailUrl &&
    needsThumbnailProxy(preview.thumbnailUrl) &&
    !preview.thumbnailUrl.startsWith('/api/')
  ) {
    return {
      preview: { ...preview, thumbnailUrl: proxiedThumbnailUrl(preview.thumbnailUrl) },
      needsResolve: false
    }
  }

  const sourceUrl = preview.sourceUrl?.trim()
  return {
    preview,
    needsResolve: Boolean(sourceUrl && isPlaceholderThumbnail(preview.thumbnailUrl))
  }
}

async function repairStaleCachedPreview(preview: BatchPreviewItem): Promise<BatchPreviewItem | null> {
  const thumb = preview.thumbnailUrl
  const sourceUrl = preview.sourceUrl?.trim()
  // Local disk cache paths do not exist on Vercel — re-resolve those.
  // Live /api/thumbnail-proxy URLs are verified by <img onError>, not proactive HEAD
  // (HEAD used to 405 on Vercel and overwrite good thumbs with the Betski placeholder).
  const needsVerify = thumb.startsWith('/cache/thumbnails/')

  if (needsVerify) {
    try {
      const res = await fetch(thumb, { method: 'HEAD', signal: AbortSignal.timeout(8000) })
      const type = res.headers.get('content-type') ?? ''
      if (res.ok && type.startsWith('image/')) return null
    } catch {
      // stale or unreachable — repair below
    }

    if (sourceUrl) {
      const resolved = await resolveThumbForSource(sourceUrl)
      if (resolved && !isPlaceholderThumbnail(resolved)) {
        return { ...preview, thumbnailUrl: resolved }
      }
    }

    // Keep the existing URL on transient failure — never force PLACEHOLDER into storage.
    return null
  }

  return null
}

async function hydratePreviews(
  previews: BatchPreviewItem[]
): Promise<{ previews: BatchPreviewItem[]; changed: boolean }> {
  let changed = false
  const next = await Promise.all(
    previews.map(async (preview) => {
      const repaired = await repairStaleCachedPreview(preview)
      if (repaired) {
        changed = true
        preview = repaired
      }

      const { preview: normalized, needsResolve } = normalizePreview(preview)
      if (normalized.thumbnailUrl !== preview.thumbnailUrl) changed = true

      if (!needsResolve) return normalized

      const sourceUrl = normalized.sourceUrl?.trim()
      if (!sourceUrl) return normalized

      const thumb = await resolveThumbForSource(sourceUrl)
      if (!thumb || thumb === normalized.thumbnailUrl) return normalized

      changed = true
      return { ...normalized, thumbnailUrl: thumb }
    })
  )
  return { previews: next, changed }
}

async function hydrateCatalogThumbnails(catalog: DiscoveryCatalog): Promise<DiscoveryCatalog | null> {
  let changed = false

  const batches = await Promise.all(
    catalog.batches.map(async (batch) => {
      const result = await hydratePreviews(batch.previews)
      if (result.changed) changed = true
      return result.changed ? { ...batch, previews: result.previews } : batch
    })
  )

  const wagers = await Promise.all(
    catalog.wagers.map(async (wager) => {
      const result = await hydratePreviews(wager.previews)
      if (result.changed) changed = true
      return result.changed ? { ...wager, previews: result.previews } : wager
    })
  )

  if (!changed) return null
  return { ...catalog, batches, wagers }
}

let hydrationPromise: Promise<void> | null = null
const failedRepairs = new Set<string>()

function catalogHasMissingThumbs(catalog: DiscoveryCatalog): boolean {
  const check = (previews: BatchPreviewItem[]) =>
    previews.some((p) => {
      if (!p.sourceUrl?.trim()) return false
      if (isPlaceholderThumbnail(p.thumbnailUrl)) return true
      // Dev-only disk cache paths are missing on Vercel static hosting.
      if (p.thumbnailUrl.startsWith('/cache/thumbnails/')) return true
      return false
    })
  return catalog.batches.some((b) => check(b.previews)) || catalog.wagers.some((w) => check(w.previews))
}

/** Resolve missing preview thumbnails once and persist — avoids refetch on every tab visit. */
export const ensureDiscoveryThumbnails = (): Promise<void> => {
  if (typeof window === 'undefined') return Promise.resolve()
  if (hydrationPromise) return hydrationPromise

  hydrationPromise = (async () => {
    try {
      const catalog = loadDiscoveryCatalog()
      if (!catalogHasMissingThumbs(catalog)) return
      const updated = await hydrateCatalogThumbnails(catalog)
      if (updated) saveDiscoveryCatalog(updated)
    } finally {
      hydrationPromise = null
    }
  })()

  return hydrationPromise
}

/** Re-fetch a single preview thumb after a load failure and persist it. */
export const repairPreviewThumbnail = async (previewId: string, sourceUrl: string): Promise<void> => {
  const url = sourceUrl.trim()
  if (!url || failedRepairs.has(previewId)) return

  thumbResolveCache.delete(url)
  const thumb = await resolveThumbForSource(url)
  if (!thumb || isPlaceholderThumbnail(thumb)) {
    failedRepairs.add(previewId)
    return
  }

  updateDiscoveryCatalog((catalog) => {
    let changed = false
    const patchPreviews = (previews: BatchPreviewItem[]) =>
      previews.map((preview) => {
        if (preview.id !== previewId) return preview
        changed = true
        return { ...preview, sourceUrl: url, thumbnailUrl: thumb }
      })

    if (!changed) return catalog
    return {
      ...catalog,
      batches: catalog.batches.map((batch) => ({ ...batch, previews: patchPreviews(batch.previews) })),
      wagers: catalog.wagers.map((wager) => ({ ...wager, previews: patchPreviews(wager.previews) }))
    }
  })
}

/**
 * Swap a wager for the market it became, in one write. A promoted market reuses
 * the wager's id, so this has to be atomic — an id must never resolve to both a
 * wager and a batch, or `getMarketById` would report the wrong `type`.
 */
const DEV_WAGER_SNAPSHOTS = new Map<string, Wager>()

export const commitWagerPromotion = (batch: Batch): void => {
  updateDiscoveryCatalog((prev) => {
    const prior = prev.wagers.find((wager) => wager.id === batch.id)
    if (import.meta.env.DEV && prior) {
      DEV_WAGER_SNAPSHOTS.set(batch.id, prior)
    }
    return {
      ...prev,
      wagers: prev.wagers.filter((wager) => wager.id !== batch.id),
      batches: [batch, ...prev.batches.filter((entry) => entry.id !== batch.id)]
    }
  })
}

/**
 * Dev only: put a promoted market back on the wager book so the bond ceremony
 * can be re-run. Prefers the frozen pre-commit snapshot when available.
 */
export const revertBatchToWager = (batchId: string): Wager | null => {
  if (!import.meta.env.DEV) return null
  const catalog = loadDiscoveryCatalog()
  const batch = catalog.batches.find((entry) => entry.id === batchId)
  if (!batch) return null

  const snapshot = DEV_WAGER_SNAPSHOTS.get(batchId)
  const wager: Wager = snapshot
    ? {
        ...snapshot,
        timeLeftLabel: formatTimeLeftFromTimestamp(snapshot.resolutionTimestamp)
      }
    : {
        id: batch.id,
        name: batch.name,
        question: batch.name,
        openBets: [
          {
            yesOdds: batch.promotedFrom?.peakOdds ?? batch.yesOdds,
            volume: Math.max(batch.promotedFrom?.bandVolume ?? Math.round(batch.volume * 0.35), 120)
          },
          {
            yesOdds: Math.max(3, (batch.promotedFrom?.peakOdds ?? batch.yesOdds) - 4),
            volume: 80
          },
          {
            yesOdds: Math.min(97, (batch.promotedFrom?.peakOdds ?? batch.yesOdds) + 4),
            volume: 60
          }
        ].sort((a, b) => a.yesOdds - b.yesOdds),
        pool: batch.volume,
        promotionThreshold: Math.max(
          Math.round((batch.promotedFrom?.bandVolume ?? batch.volume) * 1.15),
          500
        ),
        createdAtTimestamp: batch.createdAtTimestamp ?? Date.now() - 3_600_000,
        resolutionTimestamp: batch.resolutionTimestamp,
        resolutionDateLabel: batch.resolutionDateLabel,
        timeLeftLabel: batch.timeLeftLabel,
        previews: batch.previews,
        friendBuys: batch.friendBuys,
        creatorHandle: 'BenBetski',
        virality: batch.virality
      }

  updateDiscoveryCatalog((prev) => ({
    ...prev,
    batches: prev.batches.filter((entry) => entry.id !== batchId),
    wagers: [wager, ...prev.wagers.filter((entry) => entry.id !== batchId)]
  }))
  return wager
}


